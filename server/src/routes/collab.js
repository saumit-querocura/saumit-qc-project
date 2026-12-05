// Messages, documents (task and chat attachments), call settings and daily progress.
import { Router, raw } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { db, DATA_DIR, currentTeamId, now, tx, purgeWal, sqlLocal, localDay, getSetting, setSetting } from '../db.js';
import { requireRole, teamAccess } from '../auth.js';
import { iceServersFor, relayHealth, relayConfigured } from '../relay.js';
import { sendToUserInTeam, sendToUser, sendCrossTeamMessage, broadcast } from '../realtime.js';
import { pushToUser } from '../push.js';
import { currentTeam } from '../db.js';
import { pageAccess, searchPages } from './notebooks.js';
import { seal, unseal } from '../security.js';
import { getTask, logActivity, broadcastTask, notify, extractMentions, hydrate, audit } from '../services.js';
import { journeyFor } from '../journey.js';

const r = Router();
r.get('/journey/me', (req, res) => res.json(journeyFor(req.user.id)));
const bad = (res, msg, code = 400) => res.status(code).json({ error: msg });
const MB = 1024 * 1024;
const MAX_FILE = Number(process.env.QC_MAX_FILE_MB || 25) * MB;
const TEAM_QUOTA = Number(process.env.QC_TEAM_STORAGE_MB || 2048) * MB;

// ---- files on disk: <data>/files/team-<id>/<random name> -------------------
export const filesDir = () => path.join(DATA_DIR, 'files', `team-${currentTeamId()}`);
export const filePath = (stored) => path.join(filesDir(), path.basename(stored));
/** Remove files on disk that no attachment row points to any more (after cascading deletes). */
export function sweepFiles() {
  const dir = filesDir();
  if (!fs.existsSync(dir)) return 0;
  const keep = new Set(db.prepare('SELECT stored FROM attachments').all().map((a) => a.stored));
  let n = 0;
  for (const f of fs.readdirSync(dir)) {
    if (keep.has(f)) continue;
    try { if (Date.now() - fs.statSync(path.join(dir, f)).mtimeMs > 60e3) { fs.rmSync(path.join(dir, f), { force: true }); n++; } } catch { /* gone */ }
  }
  return n;
}
export const removeTeamFiles = () => fs.rmSync(filesDir(), { recursive: true, force: true });
export const storageUsed = () => db.prepare('SELECT COALESCE(SUM(size), 0) s FROM attachments').get().s;

const SAFE_INLINE = /^image\/(png|jpeg|gif|webp)$/;
const cleanName = (n) => String(n || 'file').replace(/[\u0000-\u001f\\/:*?"<>|]+/g, '_').trim().slice(0, 180) || 'file';

/** Store an uploaded body (sent as application/octet-stream with X-File-Name / X-File-Type headers). */
export function saveUpload(req) {
  const buf = req.body;
  if (!Buffer.isBuffer(buf) || !buf.length) return { error: 'The file is empty' };
  if (buf.length > MAX_FILE) return { error: `Files can be up to ${MAX_FILE / MB} MB`, code: 413 };
  if (storageUsed() + buf.length > TEAM_QUOTA) return { error: `This team has used its ${Math.round(TEAM_QUOTA / MB / 1024)} GB of file storage. Delete some old files first.`, code: 413 };
  let name = 'file';
  try { name = decodeURIComponent(String(req.headers['x-file-name'] || 'file')); } catch { /* keep default */ }
  const mime = /^[\w.+-]+\/[\w.+-]+$/.test(String(req.headers['x-file-type'] || '')) ? String(req.headers['x-file-type']).toLowerCase() : 'application/octet-stream';
  const stored = `${Date.now().toString(36)}-${crypto.randomBytes(12).toString('hex')}`;
  fs.mkdirSync(filesDir(), { recursive: true });
  fs.writeFileSync(filePath(stored), seal(buf)); // encrypted at rest (AES-256-GCM with the server's data key)
  return { name: cleanName(name), mime, size: buf.length, stored };
}
export const upload = raw({ type: () => true, limit: MAX_FILE + 1024 });
const attachmentOut = (a) => ({ id: a.id, task_id: a.task_id, message_id: a.message_id, user_id: a.user_id, name: a.name, mime: a.mime, size: a.size, created_at: a.created_at });

// ---- task documents ----------------------------------------------------------
r.post('/tasks/:id/attachments', upload, (req, res) => {
  const id = Number(req.params.id);
  const t = getTask(id);
  if (!t) return bad(res, 'Task not found', 404);
  const uploadKey = req.get('X-Upload-Key') || null;
  if (uploadKey && !/^[a-zA-Z0-9-]{1,80}$/.test(uploadKey)) return bad(res, 'Invalid upload key');
  if (uploadKey) {
    const saved = db.prepare('SELECT * FROM attachments WHERE task_id = ? AND user_id = ? AND upload_key = ?').get(id, req.user.id, uploadKey);
    if (saved) return res.json(attachmentOut(saved));
  }
  const f = saveUpload(req);
  if (f.error) return bad(res, f.error, f.code);
  const info = db.prepare('INSERT INTO attachments (task_id, user_id, name, mime, size, stored, upload_key) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, req.user.id, f.name, f.mime, f.size, f.stored, uploadKey);
  logActivity(id, req.user.id, 'file_added', { name: f.name });
  broadcastTask(id);
  res.status(201).json(attachmentOut(db.prepare('SELECT * FROM attachments WHERE id = ?').get(Number(info.lastInsertRowid))));
});

/** Who may open an attachment: anyone in the team for task files; only chat members for chat files. */
function canSee(a, userId) {
  if (a.task_id) return true;
  if (a.page_id) return !!pageAccess(a.page_id, userId);
  const m = db.prepare('SELECT conversation_id FROM messages WHERE id = ?').get(a.message_id);
  return !!m && isMember(m.conversation_id, userId);
}

r.get('/attachments/:id', (req, res) => {
  const a = db.prepare('SELECT * FROM attachments WHERE id = ?').get(Number(req.params.id));
  if (!a || !canSee(a, req.user.id)) return bad(res, 'File not found', 404);
  const p = filePath(a.stored);
  if (!fs.existsSync(p)) return bad(res, 'That file is missing on the server', 410);
  const inline = req.query.inline === '1' && SAFE_INLINE.test(a.mime);
  res.setHeader('Content-Type', inline ? a.mime : 'application/octet-stream');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(a.name)}`);
  res.setHeader('Cache-Control', 'private, max-age=3600');
  let body;
  try { body = unseal(fs.readFileSync(p)); } catch { return bad(res, 'That file could not be decrypted on this server', 500); }
  res.setHeader('Content-Length', String(body.length));
  res.end(body);
});

r.delete('/attachments/:id', (req, res) => {
  const a = db.prepare('SELECT * FROM attachments WHERE id = ?').get(Number(req.params.id));
  if (!a || !canSee(a, req.user.id)) return bad(res, 'File not found', 404);
  const task = a.task_id ? db.prepare('SELECT creator_id FROM tasks WHERE id = ?').get(a.task_id) : null;
  if (a.user_id !== req.user.id && task?.creator_id !== req.user.id && !['admin', 'manager'].includes(req.user.role)) return bad(res, 'Only whoever added it, the task creator or a manager can delete this file', 403);
  db.prepare('DELETE FROM attachments WHERE id = ?').run(a.id);
  fs.rmSync(filePath(a.stored), { force: true });
  purgeWal();
  if (a.task_id) { logActivity(a.task_id, req.user.id, 'file_removed', { name: a.name }); broadcastTask(a.task_id); }
  res.json({ ok: true });
});

// ---- conversations -----------------------------------------------------------
/** The team-wide chat everyone is in. Created on first use. */
function teamChat() {
  let c = db.prepare("SELECT * FROM conversations WHERE kind = 'team'").get();
  if (!c) {
    db.prepare("INSERT INTO conversations (kind, name) VALUES ('team', 'Everyone')").run();
    c = db.prepare("SELECT * FROM conversations WHERE kind = 'team'").get();
  }
  return c;
}
function isMember(convId, userId) {
  const c = db.prepare('SELECT kind FROM conversations WHERE id = ?').get(convId);
  if (!c) return false;
  if (c.kind === 'team') return !!db.prepare('SELECT 1 FROM users WHERE id = ? AND active = 1').get(userId);
  return !!db.prepare('SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?').get(convId, userId);
}
const memberIds = (c) => (c.kind === 'team'
  ? db.prepare('SELECT id FROM users WHERE active = 1').all().map((u) => u.id)
  : db.prepare('SELECT user_id FROM conversation_members WHERE conversation_id = ?').all(c.id).map((m) => m.user_id));
const readPointer = (convId, userId) => db.prepare('SELECT last_read_id FROM conversation_members WHERE conversation_id = ? AND user_id = ?').get(convId, userId)?.last_read_id || 0;

function messageOut(m) {
  const data = JSON.parse(m.data || '{}');
  const file = m.kind === 'file' ? db.prepare('SELECT * FROM attachments WHERE message_id = ?').get(m.id) : null;
  const reactions = {};
  for (const r2 of db.prepare('SELECT emoji, user_id FROM message_reactions WHERE message_id = ? ORDER BY rowid').all(m.id)) (reactions[r2.emoji] ||= []).push(r2.user_id);
  const reply = m.reply_to_id ? db.prepare('SELECT id, user_id, kind, body FROM messages WHERE id = ? AND conversation_id = ?').get(m.reply_to_id, m.conversation_id) : null;
  return { id: m.id, conversation_id: m.conversation_id, user_id: m.user_id, kind: m.kind, body: m.body, data, created_at: m.created_at, edited_at: m.edited_at, reply_to_id: m.reply_to_id, reply: reply || null, file: file ? attachmentOut(file) : null, reactions };
}
function conversationOut(c, userId) {
  const last = db.prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY id DESC LIMIT 1').get(c.id);
  const read = readPointer(c.id, userId);
  const unread = db.prepare('SELECT COUNT(*) n FROM messages WHERE conversation_id = ? AND id > ? AND (user_id IS NULL OR user_id <> ?)').get(c.id, read, userId).n;
  // How far each member has read (for "Seen"), in direct and group chats
  const reads = c.kind === 'team' ? {} : Object.fromEntries(db.prepare('SELECT user_id, last_read_id FROM conversation_members WHERE conversation_id = ?').all(c.id).map((x) => [x.user_id, x.last_read_id]));
  return { id: c.id, kind: c.kind, name: c.name, member_ids: memberIds(c), created_by: c.created_by, last_message: last ? messageOut(last) : null, last_message_at: c.last_message_at || c.created_at, unread, last_read_id: read, reads };
}
/** Push an event to every member of a conversation who is looking at this team. */
const toMembers = (c, type, payload) => memberIds(c).forEach((u) => sendToUserInTeam(u, type, payload));

r.get('/conversations', (req, res) => {
  teamChat();
  const list = db.prepare(`SELECT c.* FROM conversations c WHERE c.kind = 'team' OR EXISTS (SELECT 1 FROM conversation_members m WHERE m.conversation_id = c.id AND m.user_id = ?)
    ORDER BY COALESCE(c.last_message_at, c.created_at) DESC`).all(req.user.id);
  res.json(list.map((c) => conversationOut(c, req.user.id)));
});

/** Start a chat: one other person = a direct chat (reused if it exists); more = a group. */
r.post('/conversations', (req, res) => {
  const others = [...new Set((req.body?.user_ids || []).map(Number))].filter((u) => u && u !== req.user.id);
  if (!others.length) return bad(res, 'Choose who to message');
  if (others.length > 50) return bad(res, 'Groups can have up to 50 people');
  const valid = db.prepare(`SELECT id FROM users WHERE active = 1 AND id IN (${others.map(() => '?').join(',')})`).all(...others).map((u) => u.id);
  if (valid.length !== others.length) return bad(res, 'Someone you chose is not in this team');
  let c;
  if (others.length === 1) {
    const key = [req.user.id, others[0]].sort((a, b) => a - b).join(':');
    c = db.prepare('SELECT * FROM conversations WHERE direct_key = ?').get(key);
    if (!c) {
      tx(() => {
        const id = Number(db.prepare("INSERT INTO conversations (kind, direct_key, created_by) VALUES ('direct', ?, ?)").run(key, req.user.id).lastInsertRowid);
        [req.user.id, others[0]].forEach((u) => db.prepare('INSERT INTO conversation_members (conversation_id, user_id) VALUES (?, ?)').run(id, u));
        c = db.prepare('SELECT * FROM conversations WHERE id = ?').get(id);
      });
    }
  } else {
    const name = String(req.body?.name || '').trim().slice(0, 60) || null;
    tx(() => {
      const id = Number(db.prepare("INSERT INTO conversations (kind, name, created_by) VALUES ('group', ?, ?)").run(name, req.user.id).lastInsertRowid);
      [req.user.id, ...others].forEach((u) => db.prepare('INSERT INTO conversation_members (conversation_id, user_id) VALUES (?, ?)').run(id, u));
      c = db.prepare('SELECT * FROM conversations WHERE id = ?').get(id);
    });
    toMembers(c, 'conversation:updated', { id: c.id });
  }
  res.status(201).json(conversationOut(c, req.user.id));
});

r.patch('/conversations/:id', (req, res) => {
  const c = db.prepare('SELECT * FROM conversations WHERE id = ?').get(Number(req.params.id));
  if (!c || !isMember(c.id, req.user.id)) return bad(res, 'Chat not found', 404);
  if (c.kind !== 'group') return bad(res, 'Only group chats can be renamed or changed');
  const { name, add_user_ids } = req.body || {};
  if (name !== undefined) db.prepare('UPDATE conversations SET name = ? WHERE id = ?').run(String(name).trim().slice(0, 60) || null, c.id);
  for (const u of (add_user_ids || []).map(Number)) {
    if (db.prepare('SELECT 1 FROM users WHERE id = ? AND active = 1').get(u)) db.prepare('INSERT OR IGNORE INTO conversation_members (conversation_id, user_id) VALUES (?, ?)').run(c.id, u);
  }
  toMembers(c, 'conversation:updated', { id: c.id });
  res.json(conversationOut(db.prepare('SELECT * FROM conversations WHERE id = ?').get(c.id), req.user.id));
});

r.post('/conversations/:id/leave', (req, res) => {
  const c = db.prepare('SELECT * FROM conversations WHERE id = ?').get(Number(req.params.id));
  if (!c || c.kind !== 'group') return bad(res, 'Only group chats can be left');
  db.prepare('DELETE FROM conversation_members WHERE conversation_id = ? AND user_id = ?').run(c.id, req.user.id);
  toMembers(c, 'conversation:updated', { id: c.id });
  res.json({ ok: true });
});

r.get('/conversations/:id/messages', (req, res) => {
  const id = Number(req.params.id);
  if (!isMember(id, req.user.id)) return bad(res, 'Chat not found', 404);
  const before = Number(req.query.before) || Number.MAX_SAFE_INTEGER;
  const limit = Math.min(Number(req.query.limit) || 50, 200);
  const rows = db.prepare('SELECT * FROM messages WHERE conversation_id = ? AND id < ? ORDER BY id DESC LIMIT ?').all(id, before, limit);
  res.json(rows.reverse().map(messageOut));
});

function postMessage(c, userId, { kind = 'text', body = '', data = {}, clientKey = null, replyToId = null }) {
  if (clientKey) {
    const dup = db.prepare('SELECT * FROM messages WHERE client_key = ?').get(clientKey);
    if (dup) return dup;
  }
  const info = db.prepare('INSERT INTO messages (conversation_id, user_id, kind, body, data, client_key, reply_to_id) VALUES (?, ?, ?, ?, ?, ?, ?)').run(c.id, userId, kind, body, JSON.stringify(data), clientKey, replyToId);
  db.prepare('UPDATE conversations SET last_message_at = ? WHERE id = ?').run(now(), c.id);
  if (userId) db.prepare('INSERT INTO conversation_members (conversation_id, user_id, last_read_id) VALUES (?, ?, ?) ON CONFLICT(conversation_id, user_id) DO UPDATE SET last_read_id = excluded.last_read_id').run(c.id, userId, Number(info.lastInsertRowid));
  return db.prepare('SELECT * FROM messages WHERE id = ?').get(Number(info.lastInsertRowid));
}
// Message delivery is acknowledged independently of optional realtime and push work.
function messageSideEffect(channel, messageId, effect) {
  try { effect(); } catch (error) {
    console.warn('Chat notification failed', { channel, messageId, code: error?.code || error?.name });
  }
}

function announce(c, m, out = messageOut(m)) {
  messageSideEffect('realtime', m.id, () => toMembers(c, 'message:new', out));
  const recipients = memberIds(c).filter((uid) => uid !== m.user_id);
  for (const uid of recipients) messageSideEffect('team activity', m.id, () => sendToUser(uid, 'team:activity', { team_id: currentTeamId() }));
  if (m.kind === 'call' || !m.user_id) return;
  const team = currentTeam();
  const who = db.prepare('SELECT name FROM users WHERE id = ?').get(m.user_id)?.name || 'Someone';
  const conversation = c.kind === 'team' ? 'Everyone' : c.kind === 'group' ? c.name || 'Group chat' : null;
  const where = conversation ? ` in ${conversation}` : '';
  const text = m.kind === 'file' ? `📎 ${m.body}` : m.body.replace(/@\[([^\]]+)\]\(\d+\)/g, '@$1');
  const allowed = new Map();
  const canReceive = id => {
    if (!allowed.has(id)) allowed.set(id, !teamAccess(id, team