// Messages, documents (task and chat attachments), call settings and daily progress.
import { Router, raw } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { db, DATA_DIR, currentTeamId, now, tx, purgeWal, sqlLocal, localDay, getSetting, setSetting } from '../db.js';
import { requireRole, teamAccess } from '../auth.js';
import { iceServersFor, relayHealth, relayConfigured } from '../relay.js';
import { callTimeToday, currentLimits } from '../call-budget.js';
import { sendToUserInTeam, sendToUser, sendCrossTeamMessage, broadcast, emitLocalEvent } from '../realtime.js';
import { pushToUser } from '../push.js';
import { currentTeam } from '../db.js';
import { pageAccess, searchPages } from './notebooks.js';
import { suggestSearch } from '../search.js';
import { seal, unseal } from '../security.js';
import { getTask, logActivity, broadcastTask, notify, extractMentions, hydrate, audit } from '../services.js';
import { canSeeTask, visibleSql } from '../task-access.js';
import { journeyFor } from '../journey.js';

const r = Router();
r.get('/journey/me', (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  res.json(journeyFor(req.user.id));
});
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
  if (!t || !canSeeTask(t, req.user.id)) return bad(res, 'Task not found', 404);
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

/** Who may open an attachment: whoever can see the task for task files; only chat members for chat files. */
function canSee(a, userId) {
  if (a.task_id) return canSeeTask(a.task_id, userId);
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
export function isMember(convId, userId) {
  const c = db.prepare('SELECT kind FROM conversations WHERE id = ?').get(convId);
  if (!c) return false;
  if (c.kind === 'team') return !!db.prepare('SELECT 1 FROM users WHERE id = ? AND active = 1').get(userId);
  return !!db.prepare('SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?').get(convId, userId);
}
const memberIds = (c) => (c.kind === 'team'
  ? db.prepare('SELECT id FROM users WHERE active = 1').all().map((u) => u.id)
  : db.prepare('SELECT user_id FROM conversation_members WHERE conversation_id = ?').all(c.id).map((m) => m.user_id));
const readPointer = (convId, userId) => db.prepare('SELECT last_read_id FROM conversation_members WHERE conversation_id = ? AND user_id = ?').get(convId, userId)?.last_read_id || 0;

const threadCount = id => db.prepare('SELECT COUNT(*) n FROM chat_thread_replies WHERE root_id = ?').get(id).n;
function messageOut(m) {
  const data = JSON.parse(m.data || '{}');
  const file = m.kind === 'file' ? db.prepare('SELECT * FROM attachments WHERE message_id = ?').get(m.id) : null;
  const reactions = {};
  for (const r2 of db.prepare('SELECT emoji, user_id FROM message_reactions WHERE message_id = ? ORDER BY rowid').all(m.id)) (reactions[r2.emoji] ||= []).push(r2.user_id);
  const reply = m.reply_to_id ? db.prepare('SELECT id, user_id, kind, body FROM messages WHERE id = ? AND conversation_id = ?').get(m.reply_to_id, m.conversation_id) : null;
  return { id: m.id, conversation_id: m.conversation_id, user_id: m.user_id, kind: m.kind, body: m.body, data, created_at: m.created_at, edited_at: m.edited_at, reply_to_id: m.reply_to_id, reply: reply || null, thread_count: threadCount(m.id), file: file ? attachmentOut(file) : null, reactions };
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

export const MESSAGE_EFFECTS = ['confetti', 'fireworks', 'hearts', 'balloons', 'sparkles', 'rangoli'];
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
  messageSideEffect('workflows', m.id, () => emitLocalEvent('message:new', out));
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
    if (!allowed.has(id)) allowed.set(id, !teamAccess(id, team.id).error);
    return allowed.get(id);
  };
  const alert = { team_id:team.id, team_name:team.name, conversation_id:c.id, conversation,
    message_id:m.id, sender:who, preview:text.slice(0,200) };
  let delivered = new Set();
  messageSideEffect('cross-team alert', m.id, () => { delivered = sendCrossTeamMessage(recipients, alert, canReceive); });
  for (const u of recipients) {
    messageSideEffect('push', m.id, () => {
      if (!canReceive(u)) return;
      pushToUser(u, { kind:'message', title:`${who}${where}`, body:alert.preview, team_id:team.id, team_name:team.name, conversation_id:c.id, tag:`chat-${team.id}-${c.id}` }, { teamId:team.id, androidOnly:delivered.has(u) });
    });
  }
}

r.post('/conversations/:id/messages', (req, res) => {
  const c = db.prepare('SELECT * FROM conversations WHERE id = ?').get(Number(req.params.id));
  if (!c || !isMember(c.id, req.user.id)) return bad(res, 'Chat not found', 404);
  const body = String(req.body?.body || '').trim();
  if (!body) return bad(res, 'Write a message first');
  if (body.length > 8000) return bad(res, 'That message is too long');
  const clientKey = req.body?.client_key ? String(req.body.client_key).slice(0, 64) : null;
  const duplicate = clientKey && db.prepare('SELECT * FROM messages WHERE client_key = ?').get(clientKey);
  if (duplicate) {
    if (duplicate.conversation_id !== c.id || duplicate.user_id !== req.user.id) return bad(res, 'Message key already used', 409);
    return res.json(messageOut(duplicate));
  }
  let replyToId = null;
  if (req.body?.reply_to_id != null) {
    replyToId = Number(req.body.reply_to_id);
    if (!Number.isSafeInteger(replyToId) || replyToId <= 0 || !db.prepare('SELECT 1 FROM messages WHERE id = ? AND conversation_id = ?').get(replyToId, c.id)) return bad(res, 'Reply target not found', 400);
  }
  const { m, out } = tx(() => {
    // An optional send effect (confetti, fireworks…) that everyone in the chat sees when the message arrives
    const effect = MESSAGE_EFFECTS.includes(req.body?.effect) ? req.body.effect : null;
    const m = postMessage(c, req.user.id, { body, clientKey, replyToId, data: effect ? { effect } : {} });
    return { m, out: messageOut(m) };
  });
  res.status(201).json(out);
  messageSideEffect('fan-out', m.id, () => announce(c, m, out));
  // @mentions reach the person's Inbox, independently of the send acknowledgment.
  messageSideEffect('mention', m.id, () => {
    const members = new Set(memberIds(c));
    const mentioned = [...new Set(extractMentions(body))].filter((u) => members.has(u) && u !== req.user.id);
    if (!mentioned.length) return;
    const where = c.kind === 'team' ? 'Everyone' : c.kind === 'group' ? (c.name || 'a group chat') : 'a direct message';
    const text = body.replace(/@\[([^\]]+)\]\(\d+\)/g, '@$1');
    notify(mentioned, { actorId: req.user.id, taskId: null, type: 'mention', message: `${req.user.name} mentioned you in ${where}: “${text.slice(0, 120)}${text.length > 120 ? '…' : ''}”`, link: `chat:${c.id}` });
  });
});

// Threads are separate from the transcript, its read pointer and its push fan-out.
function threadRoot(req, res) {
  res.set('Cache-Control', 'private, no-store');
  const id = Number(req.params.id), root = Number(req.params.root);
  if (!Number.isSafeInteger(root) || root < 1 || !isMember(id, req.user.id)) {
    bad(res, 'Thread not found', 404); return null;
  }
  const result = db.prepare("SELECT id, conversation_id, user_id, kind, body, created_at FROM messages WHERE id = ? AND conversation_id = ? AND kind IN ('text', 'file')").get(root, id);
  if (!result) bad(res, 'Thread not found', 404);
  return result || null;
}
// Only the root author and people who already replied are notified of unread
// side replies. Merely reading a discussion does not subscribe someone.
r.get('/conversations/:id/unread-replies', (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  const id = Number(req.params.id), me = req.user.id;
  if (!isMember(id, me)) return bad(res, 'Chat not found', 404);
  const before = req.query.before === undefined ? Number.MAX_SAFE_INTEGER : Number(req.query.before);
  if (!Number.isSafeInteger(before) || before < 1) return bad(res, 'Invalid reply cursor');
  const rows = db.prepare(`SELECT m.id AS root_id, SUBSTR(m.body,1,160) AS preview,
      COUNT(*) AS unread, MAX(reply.id) AS latest_id
    FROM messages m
    JOIN chat_thread_replies reply ON reply.root_id = m.id
    LEFT JOIN chat_thread_reads seen ON seen.root_id = m.id AND seen.user_id = ?
    WHERE m.conversation_id = ? AND reply.id > COALESCE(seen.last_read_id,0)
      AND (reply.user_id IS NULL OR reply.user_id != ?)
      AND (m.user_id = ? OR EXISTS (
        SELECT 1 FROM chat_thread_replies prior WHERE prior.root_id=m.id AND prior.user_id=? AND prior.id<reply.id
      ))
    GROUP BY m.id HAVING MAX(reply.id) < ?
    ORDER BY latest_id DESC LIMIT 16`).all(me, id, me, me, me, before);
  const threads = rows.slice(0,15);
  res.json({ threads, next: rows.length > 15 ? threads.at(-1).latest_id : null });
});
const threadPath = '/conversations/:id/threads/:root';
const replyFields = 'id, root_id, user_id, body, created_at, edited_at';
const findThreadReply = (root, reply) => db.prepare(`SELECT ${replyFields} FROM chat_thread_replies WHERE root_id = ? AND id = ?`).get(root, Number(reply));
function threadChanged(root, changes) {
  const c = db.prepare('SELECT * FROM conversations WHERE id = ?').get(root.conversation_id);
  messageSideEffect('thread', root.id, () => toMembers(c, 'thread:changed', {
    conversation_id: c.id, root_id: root.id, count: threadCount(root.id), ...changes,
  }));
}
r.get(threadPath, (req, res) => {
  const root = threadRoot(req, res);
  if (!root) return;
  const before = req.query.before === undefined ? Number.MAX_SAFE_INTEGER : Number(req.query.before);
  if (!Number.isSafeInteger(before) || before < 1) return bad(res, 'Invalid reply cursor');
  const rows = db.prepare(`SELECT ${replyFields} FROM chat_thread_replies WHERE root_id = ? AND id < ? ORDER BY id DESC LIMIT 41`).all(root.id, before);
  const replies = rows.slice(0, 40).reverse();
  return res.json({ root, replies, next: rows.length > 40 ? replies[0].id : null, count: threadCount(root.id) });
});
r.post(threadPath + '/read', (req, res) => {
  const root = threadRoot(req, res);
  if (!root) return;
  const through = req.body?.through;
  if (!Number.isSafeInteger(through) || through < 1) return bad(res, 'Invalid reply position');
  if (!findThreadReply(root.id, through)) return bad(res, 'Reply not found', 404);
  db.prepare(`INSERT INTO chat_thread_reads (root_id,user_id,last_read_id) VALUES (?,?,?)
    ON CONFLICT(root_id,user_id) DO UPDATE SET last_read_id = MAX(last_read_id,excluded.last_read_id)`).run(root.id, req.user.id, through);
  res.json({ ok:true });
  messageSideEffect('thread read', root.id, () => sendToUserInTeam(req.user.id, 'thread:read', { conversation_id:root.conversation_id, root_id:root.id }));
});
r.post(threadPath, (req, res) => {
  const root = threadRoot(req, res);
  if (!root) return;
  const body = typeof req.body?.body === 'string' ? req.body.body.trim() : '';
  const key = req.body?.client_key;
  if (!body || body.length > 8000) return bad(res, 'Write a reply of up to 8,000 characters');
  if (typeof key !== 'string' || !/^[a-zA-Z0-9-]{1,64}$/.test(key)) return bad(res, 'Invalid reply key');
  const existing = db.prepare(`SELECT ${replyFields} FROM chat_thread_replies WHERE root_id = ? AND user_id = ? AND client_key = ?`).get(root.id, req.user.id, key);
  if (existing) {
    if (existing.body !== body) return bad(res, 'That reply key has already been used', 409);
    return res.json({ ...existing, count:threadCount(root.id) });
  }
  const inserted = db.prepare('INSERT INTO chat_thread_replies (root_id,user_id,body,client_key) VALUES (?,?,?,?)').run(root.id, req.user.id, body, key);
  const reply = findThreadReply(root.id, inserted.lastInsertRowid);
  res.status(201).json({ ...reply, count:threadCount(root.id) });
  threadChanged(root, { reply });
});
r.patch(threadPath + '/:reply', (req, res) => {
  const root = threadRoot(req, res);
  if (!root) return;
  const reply = findThreadReply(root.id, req.params.reply);
  if (!reply) return bad(res, 'Reply not found', 404);
  if (reply.user_id !== req.user.id) return bad(res, 'You can only edit your own replies', 403);
  const body = typeof req.body?.body === 'string' ? req.body.body.trim() : '';
  if (!body || body.length > 8000) return bad(res, 'Write a reply of up to 8,000 characters');
  db.prepare('UPDATE chat_thread_replies SET body = ?, edited_at = ? WHERE id = ?').run(body, now(), reply.id);
  const updated = findThreadReply(root.id, reply.id);
  res.json(updated);
  threadChanged(root, { reply: updated, edited: true });
});
r.delete(threadPath + '/:reply', (req, res) => {
  const root = threadRoot(req, res);
  if (!root) return;
  const reply = findThreadReply(root.id, req.params.reply);
  if (!reply) return bad(res, 'Reply not found', 404);
  if (reply.user_id !== req.user.id && req.user.role !== 'admin') return bad(res, 'You can only delete your own replies', 403);
  db.prepare('DELETE FROM chat_thread_replies WHERE id = ?').run(reply.id);
  purgeWal();
  res.json({ ok: true, count:threadCount(root.id) });
  threadChanged(root, { deleted_id: reply.id });
});

r.post('/conversations/:id/files', upload, (req, res) => {
  const c = db.prepare('SELECT * FROM conversations WHERE id = ?').get(Number(req.params.id));
  if (!c || !isMember(c.id, req.user.id)) return bad(res, 'Chat not found', 404);
  const f = saveUpload(req);
  if (f.error) return bad(res, f.error, f.code);
  let m;
  tx(() => {
    m = postMessage(c, req.user.id, { kind: 'file', body: f.name });
    db.prepare('INSERT INTO attachments (message_id, user_id, name, mime, size, stored) VALUES (?, ?, ?, ?, ?, ?)').run(m.id, req.user.id, f.name, f.mime, f.size, f.stored);
  });
  const out = messageOut(m);
  res.status(201).json(out);
  messageSideEffect('fan-out', m.id, () => announce(c, m, out));
});

r.post('/conversations/:id/read', (req, res) => {
  const id = Number(req.params.id);
  if (!isMember(id, req.user.id)) return bad(res, 'Chat not found', 404);
  const last = Number(req.body?.last_id) || db.prepare('SELECT COALESCE(MAX(id), 0) m FROM messages WHERE conversation_id = ?').get(id).m;
  db.prepare('INSERT INTO conversation_members (conversation_id, user_id, last_read_id) VALUES (?, ?, ?) ON CONFLICT(conversation_id, user_id) DO UPDATE SET last_read_id = MAX(last_read_id, excluded.last_read_id)').run(id, req.user.id, last);
  const c = db.prepare('SELECT * FROM conversations WHERE id = ?').get(id);
  if (c.kind !== 'team') toMembers(c, 'conversation:read', { conversation_id: id, user_id: req.user.id, last_id: last });
  res.json({ ok: true });
});

r.patch('/messages/:id', (req, res) => {
  const m = db.prepare('SELECT * FROM messages WHERE id = ?').get(Number(req.params.id));
  if (!m || m.user_id !== req.user.id || m.kind !== 'text') return bad(res, 'You can only edit your own messages', 403);
  if (JSON.parse(m.data || '{}').card) return bad(res, 'Cards from slash commands can’t be edited. Delete it and run the command again.');
  const body = String(req.body?.body || '').trim();
  if (!body) return bad(res, 'A message cannot be empty');
  db.prepare('UPDATE messages SET body = ?, edited_at = ? WHERE id = ?').run(body.slice(0, 8000), now(), m.id);
  const c = db.prepare('SELECT * FROM conversations WHERE id = ?').get(m.conversation_id);
  const fresh = messageOut(db.prepare('SELECT * FROM messages WHERE id = ?').get(m.id));
  toMembers(c, 'message:updated', fresh);
  res.json(fresh);
});

/** Delete a message permanently (and its file). Your own, or any message for team admins. */
r.delete('/messages/:id', (req, res) => {
  const m = db.prepare('SELECT * FROM messages WHERE id = ?').get(Number(req.params.id));
  if (!m || !isMember(m.conversation_id, req.user.id)) return bad(res, 'Message not found', 404);
  if (m.user_id !== req.user.id && req.user.role !== 'admin') return bad(res, 'You can only delete your own messages', 403);
  const file = db.prepare('SELECT stored FROM attachments WHERE message_id = ?').get(m.id);
  db.prepare('DELETE FROM messages WHERE id = ?').run(m.id);
  if (file) fs.rmSync(filePath(file.stored), { force: true });
  purgeWal();
  toMembers(db.prepare('SELECT * FROM conversations WHERE id = ?').get(m.conversation_id), 'message:deleted', { id: m.id, conversation_id: m.conversation_id });
  res.json({ ok: true });
});

const EMOJI = ['👍', '❤️', '😂', '🎉', '👀', '✅', '🙏', '😮'];
/** Toggle an emoji reaction on a message. */
r.post('/messages/:id/reactions', (req, res) => {
  const m = db.prepare('SELECT * FROM messages WHERE id = ?').get(Number(req.params.id));
  if (!m || !isMember(m.conversation_id, req.user.id)) return bad(res, 'Message not found', 404);
  const emoji = String(req.body?.emoji || '');
  if (!EMOJI.includes(emoji)) return bad(res, 'Unknown reaction');
  const had = db.prepare('SELECT 1 FROM message_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?').get(m.id, req.user.id, emoji);
  if (had) db.prepare('DELETE FROM message_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?').run(m.id, req.user.id, emoji);
  else db.prepare('INSERT INTO message_reactions (message_id, user_id, emoji) VALUES (?, ?, ?)').run(m.id, req.user.id, emoji);
  const out = messageOut(m);
  toMembers(db.prepare('SELECT * FROM conversations WHERE id = ?').get(m.conversation_id), 'message:updated', out);
  res.json(out);
});

/** The chats this person can read (for search and the files list). */
export const myConversationIds = (userId) => db.prepare(`SELECT id FROM conversations WHERE kind = 'team' OR id IN (SELECT conversation_id FROM conversation_members WHERE user_id = ?)`).all(userId).map((c) => c.id);
const like = (q) => `%${q.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;

// Search only the selected conversation, including history not currently loaded.
const searchHit = m => ({
  id: m.id, user_id: m.user_id, kind: m.kind, created_at: m.created_at, body: m.body,
});
r.get('/conversations/:id/search', (req, res) => {
  res.set('Cache-Control', 'no-store');
  const id = Number(req.params.id);
  if (!isMember(id, req.user.id)) return bad(res, 'Chat not found', 404);
  const { q: rawQuery, before: rawCursor, sender, kind, from, through } = req.query;
  if ([rawQuery, rawCursor, sender, kind, from, through].some(v => v !== undefined && typeof v !== 'string')) return bad(res, 'Invalid search filters');
  const q = (rawQuery || '').trim();
  const dateOk = value => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const ms = Date.parse(value + 'T00:00:00.000Z');
    return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === value;
  };
  const userId = sender === undefined ? null : Number(sender);
  if (sender !== undefined && (!/^\d+$/.test(sender) || !Number.isSafeInteger(userId) || userId < 1)) return bad(res, 'Invalid sender');
  if (kind !== undefined && !['text', 'file'].includes(kind)) return bad(res, 'Invalid message type');
  if ((from !== undefined && !dateOk(from)) || (through !== undefined && !dateOk(through)) || (from && through && from > through)) return bad(res, 'Invalid date range');
  if (q.length === 1 || q.length > 100 || (!q && ![sender, kind, from, through].some(Boolean))) return bad(res, 'Enter 2 to 100 characters or choose a filter');
  const before = rawCursor === undefined ? Number.MAX_SAFE_INTEGER : Number(rawCursor);
  if (!Number.isSafeInteger(before) || before < 1) return bad(res, 'Invalid search cursor');
  const clauses = ["conversation_id = ?", "id < ?", "kind IN ('text', 'file')"];
  const args = [id, before];
  if (q) { clauses.push("body LIKE ? ESCAPE '\\'"); args.push(like(q)); }
  if (sender) { clauses.push('user_id = ?'); args.push(userId); }
  if (kind) { clauses.push('kind = ?'); args.push(kind); }
  if (from) { clauses.push('created_at >= ?'); args.push(from); }
  if (through) { clauses.push('substr(created_at, 1, 10) <= ?'); args.push(through); }
  const rows = db.prepare(`SELECT id, user_id, kind, created_at, body FROM messages
    WHERE ${clauses.join(' AND ')} ORDER BY id DESC LIMIT 21`).all(...args);
  const page = rows.slice(0, 20);
  return res.json({ messages: page.map(searchHit), next: rows.length > 20 ? page.at(-1).id : null });
});

r.get('/conversations/:id/messages/:messageId/context', (req, res) => {
  res.set('Cache-Control', 'no-store');
  const id = Number(req.params.id);
  if (!isMember(id, req.user.id)) return bad(res, 'Chat not found', 404);
  const target = db.prepare('SELECT id, user_id, kind, created_at, body FROM messages WHERE conversation_id = ? AND id = ?').get(id, Number(req.params.messageId));
  if (!target) return bad(res, 'Message not found', 404);
  const earlier = db.prepare(`SELECT id, user_id, kind, created_at, body FROM messages
    WHERE conversation_id = ? AND id < ? AND kind IN ('text', 'file') ORDER BY id DESC LIMIT 2`).all(id, target.id);
  const later = db.prepare(`SELECT id, user_id, kind, created_at, body FROM messages
    WHERE conversation_id = ? AND id > ? AND kind IN ('text', 'file') ORDER BY id LIMIT 2`).all(id, target.id);
  return res.json({ messages: [...earlier.reverse(), target, ...later].map(searchHit) });
});

// A Decision trail is a private follow-up list, not a conversation artifact.
// Never copy source text into a record or attach source metadata to a shared task.
const decisionId = (value) => Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;
const personalDecision = (req) => db.prepare('SELECT * FROM decision_marks WHERE id=? AND owner_id=?').get(decisionId(req.params.id), req.user.id);
function decisionSource(messageId, replyId, userId) {
  const root = db.prepare("SELECT id, conversation_id, kind, body, user_id, created_at FROM messages WHERE id=? AND kind IN ('text','file')").get(messageId);
  if (!root || (!replyId && root.kind !== 'text') || !isMember(root.conversation_id, userId)) return null;
  if (!replyId) return { ...root, reply_id:null };
  const reply = findThreadReply(root.id,replyId);
  return reply ? { ...reply, conversation_id:root.conversation_id, reply_id:reply.id } : null;
}
// A linked task that has since become private to someone else shows without its title.
const decisionFields = (owner) => `SELECT d.id,d.title,d.resolved,d.created_at,d.task_id,CASE WHEN ${visibleSql('t', owner)} THEN t.title END task_title,CASE WHEN ${visibleSql('t', owner)} THEN t.status END task_status
  FROM decision_marks d LEFT JOIN tasks t ON t.id=d.task_id`;
const decisionOut = (id, owner) => db.prepare(decisionFields(owner) + ' WHERE d.id=? AND d.owner_id=?').get(id,owner);
r.get('/decisions', (req,res) => {
  res.set('Cache-Control','no-store');
  res.json(db.prepare(decisionFields(req.user.id) + ' WHERE d.owner_id=? ORDER BY d.id DESC LIMIT 250').all(req.user.id));
});
r.post('/decisions', (req,res) => {
  res.set('Cache-Control','no-store');
  const message = decisionId(req.body?.message_id);
  const reply = req.body?.reply_id == null ? 0 : decisionId(req.body.reply_id);
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  if (!message || reply === null || !title || title.length > 140) return bad(res,'Add a decision title of up to 140 characters.');
  if (!decisionSource(message,reply,req.user.id)) return bad(res,'Message not found',404);
  const existing = db.prepare('SELECT id FROM decision_marks WHERE owner_id=? AND message_id=? AND reply_id=?').get(req.user.id,message,reply);
  if (existing) return res.json(decisionOut(existing.id,req.user.id));
  if (db.prepare('SELECT COUNT(*) n FROM decision_marks WHERE owner_id=?').get(req.user.id).n >= 250) return bad(res,'Remove a decision before saving another.',409);
  const inserted = db.prepare('INSERT INTO decision_marks(owner_id,message_id,reply_id,title) VALUES (?,?,?,?)').run(req.user.id,message,reply,title);
  res.status(201).json(decisionOut(Number(inserted.lastInsertRowid),req.user.id));
});
r.get('/decisions/:id/source', (req,res) => {
  res.set('Cache-Control','no-store');
  const row = personalDecision(req);
  const source = row && decisionSource(row.message_id,row.reply_id,req.user.id);
  if (!source) return bad(res,'The original message is no longer available.',404);
  res.json({ body:source.body,user_id:source.user_id,created_at:source.created_at,conversation_id:source.conversation_id,thread_reply:Boolean(source.reply_id) });
});
r.patch('/decisions/:id', (req,res) => {
  res.set('Cache-Control','no-store');
  const row = personalDecision(req);
  if (!row) return bad(res,'Decision not found',404);
  const patch = req.body || {};
  if (!Object.hasOwn(patch,'resolved') && !Object.hasOwn(patch,'task_id')) return bad(res,'Choose a task or status to update.');
  const task = Object.hasOwn(patch,'task_id') ? patch.task_id : row.task_id;
  const resolved = Object.hasOwn(patch,'resolved') ? patch.resolved : Boolean(row.resolved);
  if (typeof resolved !== 'boolean' || (task !== null && (!Number.isSafeInteger(task) || task < 1))) return bad(res,'Invalid task or status.');
  if (task !== null && !canSeeTask(task, req.user.id)) return bad(res,'Task not found',404);
  db.prepare('UPDATE decision_marks SET task_id=?,resolved=? WHERE id=? AND owner_id=?').run(task,Number(resolved),row.id,req.user.id);
  res.json(decisionOut(row.id,req.user.id));
});
r.delete('/decisions/:id', (req,res) => {
  res.set('Cache-Control','no-store');
  const row = personalDecision(req);
  if (!row) return bad(res,'Decision not found',404);
  db.prepare('DELETE FROM decision_marks WHERE id=? AND owner_id=?').run(row.id,req.user.id);
  res.status(204).end();
});

/** One search over tasks, messages, documents, people and projects. */
r.get('/search', (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 100);
  if (q.length < 2) return res.json({ tasks: [], messages: [], files: [], people: [], projects: [], pages: [] });
  const L = like(q);
  const convs = myConversationIds(req.user.id);
  const inConvs = convs.length ? `IN (${convs.map(() => '?').join(',')})` : 'IN (NULL)';
  const num = /^#?\d+$/.test(q) ? Number(q.replace('#', '')) : -1;
  const tasks = hydrate(db.prepare(`SELECT * FROM tasks t WHERE (id = ? OR title LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\') AND ${visibleSql('t', req.user.id)} ORDER BY (status = 'done'), (id = ?) DESC, updated_at DESC LIMIT 12`).all(num, L, L, num));
  const messages = db.prepare(`SELECT m.* FROM messages m WHERE m.kind = 'text' AND m.conversation_id ${inConvs} AND m.body LIKE ? ESCAPE '\\' ORDER BY m.id DESC LIMIT 12`).all(...convs, L).map(messageOut);
  const files = db.prepare(`SELECT a.*, t.title task_title, m.conversation_id FROM attachments a LEFT JOIN tasks t ON t.id = a.task_id LEFT JOIN messages m ON m.id = a.message_id
    WHERE a.name LIKE ? ESCAPE '\\' AND ((a.task_id IS NOT NULL AND ${visibleSql('t', req.user.id)}) OR m.conversation_id ${inConvs}) ORDER BY a.id DESC LIMIT 12`).all(L, ...convs).map((a) => ({ ...attachmentOut(a), task_title: a.task_title, conversation_id: a.conversation_id }));
  const people = db.prepare(`SELECT id, name, email, title, color, avatar, role, active FROM users WHERE active = 1 AND (name LIKE ? ESCAPE '\\' OR email LIKE ? ESCAPE '\\' OR title LIKE ? ESCAPE '\\') ORDER BY name LIMIT 8`).all(L, L, L);
  const projects = db.prepare(`SELECT id, name, color, description FROM projects WHERE name LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\' ORDER BY archived, name LIMIT 8`).all(L, L);
  const pages = searchPages(q, req.user);
  const none = ![tasks, messages, files, people, projects, pages].some((list) => list.length);
  res.json({ tasks, messages, files, people, projects, pages, ...(none ? { suggest: suggestSearch(q, req.user) } : {}) });
});

/** Every document this person can see: attached to tasks, or shared in their chats. */
r.get('/files', (req, res) => {
  const convs = myConversationIds(req.user.id);
  const inConvs = convs.length ? `IN (${convs.map(() => '?').join(',')})` : 'IN (NULL)';
  const q = String(req.query.q || '').trim();
  const where = q ? `AND a.name LIKE ? ESCAPE '\\'` : '';
  const rows = db.prepare(`SELECT a.*, t.title task_title, t.project_id, m.conversation_id FROM attachments a LEFT JOIN tasks t ON t.id = a.task_id LEFT JOIN messages m ON m.id = a.message_id
    WHERE ((a.task_id IS NOT NULL AND ${visibleSql('t', req.user.id)}) OR m.conversation_id ${inConvs}) ${where} ORDER BY a.id DESC LIMIT 500`).all(...convs, ...(q ? [like(q)] : []));
  res.json({ files: rows.map((a) => ({ ...attachmentOut(a), task_title: a.task_title, project_id: a.project_id, conversation_id: a.conversation_id })), used: storageUsed(), quota: TEAM_QUOTA });
});

/** "Typing…" in a chat (sent over the live connection). */
export function relayTyping(userId, convId) {
  const c = db.prepare('SELECT * FROM conversations WHERE id = ?').get(Number(convId));
  if (!c || !isMember(c.id, userId)) return;
  memberIds(c).filter((u) => u !== userId).forEach((u) => sendToUserInTeam(u, 'chat:typing', { conversation_id: c.id, user_id: userId }));
}

// ---- calls -----------------------------------------------------------------
/** STUN plus every working relay (see relay.js), with short-lived logins made for this person. */
const relayOnly = () => getSetting('relay_only', '0') === '1';
r.get('/calls/config', async (req, res) => {
  const budget = currentLimits();
  let ice = (await iceServersFor(`t${currentTeamId()}-u${req.user.id}`)).map(({ provider, ...s }) => s);
  // This month's relay traffic is used up: until the 1st, calls connect directly only (most do anyway).
  if (!budget.relay_open) ice = ice.filter((x) => ![].concat(x.urls || []).some((u) => /^turns?:/.test(u)));
  const isAdmin = req.user.role === 'admin';
  res.json({
    iceServers: ice,
    relay: ice.some((x) => [].concat(x.urls || []).some((u) => /^turns?:/.test(u))),
    relay_only: relayOnly() && budget.relay_open,
    call_time: callTimeToday(req.user.id),
    ...(isAdmin ? { providers: relayHealth() } : {}),
  });
});
/** Admins: send every call through the relay. Nobody in a call then sees anyone else's internet address. */
r.put('/calls/policy', requireRole('admin'), (req, res) => {
  const on = !!req.body?.relay_only;
  if (on && !relayConfigured()) return bad(res, 'Set up a call relay on the server first (see the setup guide), or calls could not connect.');
  if (on !== relayOnly()) { setSetting('relay_only', on ? '1' : '0'); audit(req, on ? 'policy.calls_relay_only' : 'policy.calls_direct_allowed'); broadcast('calls:policy', { relay_only: on }); }
  res.json({ relay_only: on });
});

/** Record a call in its chat (called by the realtime layer). */
export function logCall(convId, userId, data) {
  const c = db.prepare('SELECT * FROM conversations WHERE id = ?').get(convId);
  if (!c) return;
  const m = postMessage(c, userId, { kind: 'call', body: data.video ? 'Video call' : 'Voice call', data });
  announce(c, m);
}
export { relayConfigured };
export { isMember as isConversationMember, memberIds as conversationMemberIds };
export const conversationById = (id) => db.prepare('SELECT * FROM conversations WHERE id = ?').get(Number(id));
export const directChatWith = (a, b) => {
  const key = [a, b].sort((x, y) => x - y).join(':');
  let c = db.prepare('SELECT * FROM conversations WHERE direct_key = ?').get(key);
  if (!c) {
    const id = Number(db.prepare("INSERT INTO conversations (kind, direct_key, created_by) VALUES ('direct', ?, ?)").run(key, a).lastInsertRowid);
    [a, b].forEach((u) => db.prepare('INSERT INTO conversation_members (conversation_id, user_id) VALUES (?, ?)').run(id, u));
    c = db.prepare('SELECT * FROM conversations WHERE id = ?').get(id);
  }
  return c;
};

// ---- daily progress ----------------------------------------------------------
// "Progress" on a task = finishing it, moving its status on, raising its %, ticking a checklist item,
// finishing a subtask, adding a document or logging at least 5 minutes on it.
const PROGRESS_TYPES = ['checklist_done', 'time_logged', 'file_added'];
r.get('/progress/me', (req, res) => {
  const days = Math.min(Number(req.query.days) || 60, 366);
  const since = localDay(-(days - 1));
  const mod = sqlLocal();
  const rows = db.prepare(`
    SELECT date(a.created_at, ?) d, COALESCE(t.parent_id, a.task_id) tid FROM activity a JOIN tasks t ON t.id = a.task_id
    WHERE a.user_id = ? AND date(a.created_at, ?) >= ? AND (
      a.type IN (${PROGRESS_TYPES.map(() => '?').join(',')})
      OR (a.type = 'changed' AND json_extract(a.data, '$.field') = 'status' AND json_extract(a.data, '$.to') IN ('in_progress', 'review', 'done'))
      OR (a.type = 'progress' AND COALESCE(json_extract(a.data, '$.to'), 0) > COALESCE(json_extract(a.data, '$.from'), 0))
    )
    UNION
    SELECT date(e.started_at, ?) d, COALESCE(t.parent_id, e.task_id) tid FROM time_entries e JOIN tasks t ON t.id = e.task_id
    WHERE e.user_id = ? AND date(e.started_at, ?) >= ? AND (julianday(COALESCE(e.ended_at, ?)) - julianday(e.started_at)) * 1440 >= 5
  `).all(mod, req.user.id, mod, since, ...PROGRESS_TYPES, mod, req.user.id, mod, since, now());
  const byDay = {};
  for (const row of rows) (byDay[row.d] ||= new Set()).add(row.tid);
  res.json({ today: localDay(), days: Object.fromEntries(Object.entries(byDay).map(([d, s]) => [d, [...s]])) });
});

/**
 * A message posted by a connected app (an incoming webhook such as GitHub or a monitoring tool) on behalf of the
 * person who connected it. It shows as theirs, marked with the app's name, and reaches everyone like any message.
 */
export function postAppMessage(convId, userId, body, app) {
  const c = db.prepare('SELECT * FROM conversations WHERE id = ?').get(Number(convId));
  if (!c) throw new Error('That chat no longer exists');
  if (!isMember(c.id, userId)) throw new Error('The person who connected this app is no longer in the chat');
  const text = String(body || '').trim().slice(0, 8000);
  if (!text) throw new Error('Nothing to post');
  const { m, out } = tx(() => {
    const m = postMessage(c, userId, { body: text, data: { app: { name: String(app?.name || 'App').slice(0, 60) } } });
    return { m, out: messageOut(m) };
  });
  messageSideEffect('fan-out', m.id, () => announce(c, m, out));
  return out;
}

export default r;

/**
 * A message from a slash command: the person's own message carrying an interactive card (a task, a poll, an
 * event, or an app's reply with buttons). `body` is the plain-text version for search, previews and push.
 */
export function postCommandMessage(convId, userId, body, data, clientKey = null) {
  const c = db.prepare('SELECT * FROM conversations WHERE id = ?').get(Number(convId));
  if (!c || !isMember(c.id, userId)) throw new Error('Chat not found');
  const text = String(body || '').trim().slice(0, 8000) || 'Shared a card';
  const { m, out } = tx(() => {
    const m = postMessage(c, userId, { body: text, data, clientKey });
    return { m, out: messageOut(m) };
  });
  messageSideEffect('fan-out', m.id, () => announce(c, m, out));
  return out;
}

/** Replace a message's card (after a vote, an RSVP or an app's update) and show the change to everyone in the chat. */
export function updateMessageData(messageId, update, body = null) {
  const m = db.prepare('SELECT * FROM messages WHERE id = ?').get(Number(messageId));
  if (!m) return null;
  const data = typeof update === 'function' ? update(JSON.parse(m.data || '{}')) : update;
  db.prepare('UPDATE messages SET data = ?, body = COALESCE(?, body) WHERE id = ?').run(JSON.stringify(data), body == null ? null : String(body).slice(0, 8000), m.id);
  const fresh = messageOut(db.prepare('SELECT * FROM messages WHERE id = ?').get(m.id));
  toMembers(db.prepare('SELECT * FROM conversations WHERE id = ?').get(m.conversation_id), 'message:updated', fresh);
  return fresh;
}
export const messageRow = (id) => db.prepare('SELECT * FROM messages WHERE id = ?').get(Number(id)) || null;
export const outMessage = (m) => messageOut(m);
