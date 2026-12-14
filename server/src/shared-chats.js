// Shared chats: one conversation between people from different organisations (Agram teams) and single guests.
//
// How it is stored
//   accounts.db        the registry: which chats exist, which organisations ("parties") are in each one, who from
//                      each party is a member, and the pending invites. A party is either a whole team or one guest
//                      who joined as themselves.
//   shared/<uid>.db    the conversation itself, in a neutral file that belongs to no single team, so no team's
//                      backup, export or deletion ever carries another organisation's messages by accident.
//   files/shared-<uid> files shared in the chat, encrypted at rest like team files.
// Everything stays in DATA_DIR, on the same server and in the same region as the teams themselves.
//
// Who controls what
//   Each organisation controls its own side: who from its team is in the chat, how long its people keep the history
//   (retention), whether files may be shared, and its own audit log. No organisation can see the other's directory,
//   tasks, emails or settings. Files are allowed only while every organisation allows them (the strictest wins).
//
// Retention, per party (null = keep)
//   * People in a party only see messages newer than their party's retention.
//   * A party's retention also erases its own people's messages for everyone once they are older than it.
//   * The shared copy of any message is erased once it is older than every party's retention.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { accounts, DATA_DIR, inTeam, getSetting, setSetting, db, now } from './db.js';

export const SHARED_DIR = path.join(DATA_DIR, 'shared');
fs.mkdirSync(SHARED_DIR, { recursive: true });
const PRAGMAS = 'PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA secure_delete = ON;';

accounts.exec(`
CREATE TABLE IF NOT EXISTS shared_chats (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uid TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  purpose TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_message_at TEXT
);
CREATE TABLE IF NOT EXISTS shared_parties (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id INTEGER NOT NULL REFERENCES shared_chats(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('team','guest')),
  team_id INTEGER REFERENCES teams(id) ON DELETE CASCADE,
  account_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  host INTEGER NOT NULL DEFAULT 0 CHECK (host IN (0,1)),
  status TEXT NOT NULL CHECK (status IN ('pending','active')),
  retention_days INTEGER CHECK (retention_days IS NULL OR (retention_days BETWEEN 1 AND 3650)),
  allow_files INTEGER NOT NULL DEFAULT 1 CHECK (allow_files IN (0,1)),
  requested_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  approved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK ((kind = 'team' AND team_id IS NOT NULL AND account_id IS NULL) OR (kind = 'guest' AND account_id IS NOT NULL AND team_id IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_shared_party_team ON shared_parties(chat_id, team_id) WHERE kind = 'team';
CREATE UNIQUE INDEX IF NOT EXISTS idx_shared_party_guest ON shared_parties(chat_id, account_id) WHERE kind = 'guest';
CREATE INDEX IF NOT EXISTS idx_shared_party_team_all ON shared_parties(team_id);
CREATE TABLE IF NOT EXISTS shared_members (
  chat_id INTEGER NOT NULL REFERENCES shared_chats(id) ON DELETE CASCADE,
  account_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  party_id INTEGER NOT NULL REFERENCES shared_parties(id) ON DELETE CASCADE,
  added_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  last_read_id INTEGER NOT NULL DEFAULT 0,
  joined_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (chat_id, account_id)
);
CREATE INDEX IF NOT EXISTS idx_shared_members_account ON shared_members(account_id);
CREATE TABLE IF NOT EXISTS shared_invites (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id INTEGER NOT NULL REFERENCES shared_chats(id) ON DELETE CASCADE,
  from_party_id INTEGER NOT NULL REFERENCES shared_parties(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL COLLATE NOCASE,
  note TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  expires_at TEXT NOT NULL,
  used_at TEXT,
  used_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_shared_invites_chat ON shared_invites(chat_id);
`);

// ---- the neutral conversation file -------------------------------------------------------------------------
function initChatSchema(d) {
  d.exec(`
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    author_id INTEGER,
    party_id INTEGER,
    kind TEXT NOT NULL DEFAULT 'text' CHECK (kind IN ('text','file','system')),
    body TEXT NOT NULL DEFAULT '',
    data TEXT NOT NULL DEFAULT '{}',
    client_key TEXT UNIQUE,
    reply_to_id INTEGER,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    edited_at TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_messages_created ON messages(created_at);
  CREATE INDEX IF NOT EXISTS idx_messages_party ON messages(party_id, created_at);
  CREATE TABLE IF NOT EXISTS reactions (
    message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
    account_id INTEGER NOT NULL,
    emoji TEXT NOT NULL,
    PRIMARY KEY (message_id, account_id, emoji)
  );
  CREATE TABLE IF NOT EXISTS files (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    message_id INTEGER NOT NULL UNIQUE REFERENCES messages(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    mime TEXT NOT NULL,
    size INTEGER NOT NULL,
    stored TEXT NOT NULL UNIQUE
  );
  -- What happened to the chat itself (who joined, left, changed a setting). Every member can read it.
  CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    party_id INTEGER,
    actor_id INTEGER,
    action TEXT NOT NULL,
    detail TEXT NOT NULL DEFAULT '{}'
  );`);
}
const CHAT_SCHEMA = 1;
const pool = new Map();
const MAX_OPEN = Number(process.env.QC_OPEN_SHARED || 200);
const validUid = (uid) => /^[a-f0-9]{32}$/.test(String(uid));
export const chatDbPath = (uid) => path.join(SHARED_DIR, `${uid}.db`);
export const chatFilesDir = (uid) => path.join(DATA_DIR, 'files', `shared-${uid}`);
export function chatDb(uid) {
  if (!validUid(uid)) throw new Error('Invalid shared chat');
  let d = pool.get(uid);
  if (d) { pool.delete(uid); pool.set(uid, d); return d; }
  d = new DatabaseSync(chatDbPath(uid));
  d.exec(PRAGMAS);
  if (d.prepare('PRAGMA user_version').get().user_version !== CHAT_SCHEMA) { initChatSchema(d); d.exec(`PRAGMA user_version = ${CHAT_SCHEMA}`); }
  pool.set(uid, d);
  for (const [old, od] of pool) {
    if (pool.size <= MAX_OPEN) break;
    if (old === uid) continue;
    try { od.close(); } catch { /* closed */ }
    pool.delete(old);
  }
  return d;
}
function closeChatDb(uid) {
  const d = pool.get(uid);
  if (d) { try { d.close(); } catch { /* closed */ } pool.delete(uid); }
}
/** Erase a chat completely: its conversation file, its files and its registry rows. */
export function eraseChat(chat) {
  closeChatDb(chat.uid);
  for (const ext of ['', '-wal', '-shm']) fs.rmSync(chatDbPath(chat.uid) + ext, { force: true });
  fs.rmSync(chatFilesDir(chat.uid), { recursive: true, force: true });
  accounts.prepare('DELETE FROM shared_chats WHERE id = ?').run(chat.id);
}
export function closeSharedChats() { for (const uid of [...pool.keys()]) closeChatDb(uid); }

// ---- organisation policy (kept in each team's own settings) ----------------------------------------------------
const ROLE_RANK = { member: 1, manager: 2, admin: 3 };
export const roleAtLeast = (role, min) => (ROLE_RANK[role] || 0) >= (ROLE_RANK[min] || 99);
export const POLICY_DEFAULTS = {
  enabled: true,            // people in this team can take part in shared chats
  who_can_invite: 'manager',// who may start a shared chat or invite people from outside (admin | manager | member)
  who_can_accept: 'admin',  // who may connect this team to another organisation's chat without an admin approving
  allow_guests: true,       // single guests (people joining as themselves) may join chats this team is in
  retention_days: null,     // how long this team's people keep shared chat history (null = keep)
  allow_files: true,        // this team allows files in its shared chats
  trusted_team_ids: [],     // organisations this team works with often: anyone here may connect to their chats without an approval
  blocked_team_ids: [],     // organisations this team won't share chats with: new invites between them are refused
  allowed_domains: [],      // when set, invites from this team may only go to these email domains
};
const ROLES = ['admin', 'manager', 'member'];
/** The policy of the team this code is running in. */
export function readPolicy() {
  const raw = getSetting('shared.policy', null);
  let p = {};
  try { p = raw ? JSON.parse(raw) : {}; } catch { p = {}; }
  return { ...POLICY_DEFAULTS, ...p };
}
export const policyOf = (teamId) => inTeam(teamId, readPolicy);
const DOMAIN = /^(?=.{3,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
/** Check and normalise a policy change; returns { policy } or { error }. */
export function cleanPolicy(input, current = POLICY_DEFAULTS) {
  const p = { ...current };
  const b = input || {};
  for (const k of ['enabled', 'allow_guests', 'allow_files']) if (b[k] !== undefined) {
    if (typeof b[k] !== 'boolean') return { error: `${k} must be true or false` };
    p[k] = b[k];
  }
  for (const k of ['who_can_invite', 'who_can_accept']) if (b[k] !== undefined) {
    if (!ROLES.includes(b[k])) return { error: `${k} must be admin, manager or member` };
    p[k] = b[k];
  }
  if (b.retention_days !== undefined) {
    const r = cleanRetention(b.retention_days);
    if (r === undefined) return { error: 'Keep history for 1 to 3,650 days, or always' };
    p.retention_days = r;
  }
  if (b.allowed_domains !== undefined) {
    const list = Array.isArray(b.allowed_domains) ? b.allowed_domains : String(b.allowed_domains).split(/[\s,]+/);
    const domains = [...new Set(list.map((x) => String(x).trim().toLowerCase().replace(/^@/, '')).filter(Boolean))];
    if (domains.length > 50) return { error: 'Add up to 50 domains' };
    const wrong = domains.find((x) => !DOMAIN.test(x));
    if (wrong) return { error: `“${wrong}” is not an email domain` };
    p.allowed_domains = domains;
  }
  for (const k of ['trusted_team_ids', 'blocked_team_ids']) if (b[k] !== undefined) {
    if (!Array.isArray(b[k])) return { error: `${k} must be a list` };
    const ids = [...new Set(b[k].map(Number))];
    if (ids.length > 500) return { error: 'Add up to 500 organisations' };
    if (ids.some((x) => !Number.isSafeInteger(x) || x <= 0)) return { error: `${k} must list organisations` };
    p[k] = ids;
  }
  // An organisation is either trusted or blocked, never both: the newer choice wins
  if (b.blocked_team_ids !== undefined) p.trusted_team_ids = p.trusted_team_ids.filter((x) => !p.blocked_team_ids.includes(x));
  else if (b.trusted_team_ids !== undefined) p.blocked_team_ids = p.blocked_team_ids.filter((x) => !p.trusted_team_ids.includes(x));
  return { policy: p };
}
/** Does either team refuse to share chats with the other? */
export const blockedBetween = (a, b) => a !== b && (policyOf(a).blocked_team_ids.includes(b) || policyOf(b).blocked_team_ids.includes(a));
export function savePolicy(p) { setSetting('shared.policy', JSON.stringify(p)); }
/** null keeps forever; a whole number of days 1..3650; undefined when invalid. */
export function cleanRetention(v) {
  if (v === null || v === '' || v === 0) return null;
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= 3650 ? n : undefined;
}

// ---- lookups ------------------------------------------------------------------------------------------------
export const chatById = (id) => accounts.prepare('SELECT * FROM shared_chats WHERE id = ?').get(Number(id)) || null;
export const partyById = (id) => accounts.prepare('SELECT * FROM shared_parties WHERE id = ?').get(Number(id)) || null;
export const partiesOf = (chatId) => accounts.prepare('SELECT * FROM shared_parties WHERE chat_id = ? ORDER BY host DESC, id').all(chatId);
export const activeParties = (chatId) => partiesOf(chatId).filter((p) => p.status === 'active');
export const membersOf = (chatId) => accounts.prepare('SELECT * FROM shared_members WHERE chat_id = ?').all(chatId);
export const teamName = (teamId) => accounts.prepare('SELECT name FROM teams WHERE id = ?').get(teamId)?.name || 'Former organisation';
export const accountById = (id) => accounts.prepare('SELECT id, name, email, color, avatar FROM users WHERE id = ?').get(id) || null;
export function partyName(p) {
  if (!p) return 'Former member';
  if (p.kind === 'team') return teamName(p.team_id);
  return accountById(p.account_id)?.name || 'Former guest';
}
/** The person's role in a team, or null when they no longer have access to it (removed, paused, needs 2FA…). */
export function teamRoleOf(accountId, teamId, teamAccess) {
  const r = teamAccess(accountId, teamId);
  return r.error ? null : r.user.role;
}
/**
 * May this person use this chat right now? Their party must be active and, for an organisation, they must still
 * have access to that team: leaving the team, being paused or failing its two-step policy closes the chat too.
 */
export function access(accountId, chatId, teamAccess, emailUnverified = null) {
  const chat = chatById(chatId);
  if (!chat) return null;
  const member = accounts.prepare('SELECT * FROM shared_members WHERE chat_id = ? AND account_id = ?').get(chat.id, accountId);
  if (!member) return null;
  const party = partyById(member.party_id);
  if (!party || party.status !== 'active') return null;
  let role = null;
  if (party.kind === 'team') {
    role = teamRoleOf(accountId, party.team_id, teamAccess);
    if (!role || !policyOf(party.team_id).enabled) return null;
  } else if (party.account_id !== accountId || (emailUnverified && emailUnverified(accountId))) return null;
  return { chat, member, party, role };
}
/** Files are allowed only while every organisation in the chat allows them. */
export const filesAllowed = (chatId) => activeParties(chatId).every((p) => p.allow_files);
const iso = (ms) => new Date(ms).toISOString();
export const cutoffFor = (party, at = Date.now()) => (party?.retention_days ? iso(at - party.retention_days * 864e5) : null);

// ---- invites -------------------------------------------------------------------------------------------------
export const hashToken = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
export const newToken = () => crypto.randomBytes(24).toString('base64url');
export const INVITE_DAYS = 7;
export const inviteByToken = (token) => (typeof token === 'string' && /^[A-Za-z0-9_-]{20,64}$/.test(token)
  ? accounts.prepare('SELECT * FROM shared_invites WHERE token_hash = ?').get(hashToken(token)) || null : null);
export const inviteState = (inv, at = Date.now()) => (inv.revoked_at ? 'revoked' : inv.used_at ? 'used' : Date.parse(inv.expires_at) < at ? 'expired' : 'open');
export const maskEmail = (e) => String(e).replace(/^(.)(.*)(@.*)$/, (_m, a, b, c) => `${a}${'•'.repeat(Math.min(b.length, 6))}${c}`);
export const emailDomain = (e) => String(e).toLowerCase().split('@')[1] || '';

// ---- the neutral event log, and each organisation's own audit log ---------------------------------------------
export function chatEvent(chat, { partyId = null, actorId = null, action, detail = {} }) {
  chatDb(chat.uid).prepare('INSERT INTO events (party_id, actor_id, action, detail) VALUES (?, ?, ?, ?)').run(partyId, actorId, action, JSON.stringify(detail).slice(0, 2000));
}
/** Write to the audit log of every organisation in the chat (or only the ones given), each in its own database. */
export function auditTeams(chat, req, action, detail = {}, onlyTeamIds = null) {
  const teams = new Set(partiesOf(chat.id).filter((p) => p.kind === 'team').map((p) => p.team_id));
  for (const t of onlyTeamIds || teams) {
    try {
      inTeam(t, () => {
        const ip = String(req?.ip || '').replace(/^::ffff:/, '').replace(/^(\d+\.\d+\.\d+)\.\d+$/, '$1.x');
        db.prepare('INSERT INTO audit_log (actor_id, actor_name, action, detail, ip) VALUES (?, ?, ?, ?, ?)')
          .run(req?.account?.id ?? null, req?.account?.name ?? null, action, JSON.stringify({ shared_chat: chat.name, shared_chat_id: chat.id, ...detail }).slice(0, 2000), ip);
      });
    } catch (e) { console.error('shared audit', e.message); }
  }
}

// ---- retention ---------------------------------------------------------------------------------------------
/**
 * Erase what no organisation may keep any more, and chats nobody is in. Runs hourly; safe to run any time.
 * Returns how many messages were erased.
 */
export function sweepSharedRetention(at = Date.now()) {
  let erased = 0;
  for (const chat of accounts.prepare('SELECT * FROM shared_chats').all()) {
    try {
      const parties = activeParties(chat.id);
      if (!parties.length) {
        // A chat nobody can open any more (every organisation left, or was deleted) is erased after a day of grace
        // for pending approvals.
        if (!partiesOf(chat.id).length || Date.parse(chat.created_at) < at - 864e5) { eraseChat(chat); continue; }
        continue;
      }
      // The host left by other means (its team was deleted): the longest-standing organisation takes over
      if (!parties.some((p) => p.host)) {
        const next = parties.find((p) => p.kind === 'team');
        if (next) accounts.prepare('UPDATE shared_parties SET host = 1 WHERE id = ?').run(next.id);
      }
      if (!fs.existsSync(chatDbPath(chat.uid))) continue;
      const d = chatDb(chat.uid);
      const doomed = new Set();
      // A party's retention erases its own people's messages for everyone
      for (const p of parties) {
        const cut = cutoffFor(p, at);
        if (cut) for (const m of d.prepare('SELECT id FROM messages WHERE party_id = ? AND created_at < ?').all(p.id, cut)) doomed.add(m.id);
      }
      // …and the shared copy goes once every party's retention has passed
      if (parties.every((p) => p.retention_days)) {
        const longest = Math.max(...parties.map((p) => p.retention_days));
        for (const m of d.prepare('SELECT id FROM messages WHERE created_at < ?').all(iso(at - longest * 864e5))) doomed.add(m.id);
      }
      if (doomed.size) erased += eraseMessages(chat, [...doomed]);
    } catch (e) { console.error(`Shared chat ${chat.id}:`, e.message); }
  }
  return erased;
}
/** Permanently erase messages (and their files) from a chat. */
export function eraseMessages(chat, ids) {
  if (!ids.length) return 0;
  const d = chatDb(chat.uid);
  let n = 0;
  for (let i = 0; i < ids.length; i += 500) {
    const part = ids.slice(i, i + 500);
    const q = part.map(() => '?').join(',');
    const files = d.prepare(`SELECT stored FROM files WHERE message_id IN (${q})`).all(...part);
    n += Number(d.prepare(`DELETE FROM messages WHERE id IN (${q})`).run(...part).changes);
    for (const f of files) fs.rmSync(path.join(chatFilesDir(chat.uid), path.basename(f.stored)), { force: true });
  }
  try { d.exec('PRAGMA wal_checkpoint(TRUNCATE)'); } catch { /* busy: the next checkpoint clears it */ }
  return n;
}

// ---- backups: each shared chat is snapshotted daily, next to the team backups ---------------------------------
const BACKUP_ROOT = process.env.QC_BACKUP_DIR || path.join(DATA_DIR, 'backups');
const KEEP = Number(process.env.QC_BACKUP_KEEP || 14);
export function backupSharedChats(at = Date.now()) {
  for (const chat of accounts.prepare('SELECT * FROM shared_chats').all()) {
    try {
      if (!fs.existsSync(chatDbPath(chat.uid))) continue;
      const dir = path.join(BACKUP_ROOT, 'shared', chat.uid);
      fs.mkdirSync(dir, { recursive: true });
      const existing = fs.readdirSync(dir).filter((f) => f.endsWith('.db')).sort();
      const newest = existing.length ? fs.statSync(path.join(dir, existing.at(-1))).mtimeMs : 0;
      if (at - newest < 23 * 3600e3) continue;
      const file = path.join(dir, `shared-${new Date(at).toISOString().replace(/[:.]/g, '-').slice(0, 19)}.db`);
      chatDb(chat.uid).exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
      for (const old of [...existing, path.basename(file)].sort().slice(0, -KEEP)) fs.rmSync(path.join(dir, old), { force: true });
    } catch (e) { console.error(`Shared chat backup ${chat.id}:`, e.message); }
  }
  // Backups of chats that no longer exist go too
  const root = path.join(BACKUP_ROOT, 'shared');
  try {
    const live = new Set(accounts.prepare('SELECT uid FROM shared_chats').all().map((c) => c.uid));
    for (const uid of fs.readdirSync(root)) if (!live.has(uid)) fs.rmSync(path.join(root, uid), { recursive: true, force: true });
  } catch { /* none yet */ }
}
export function startSharedChatSchedule() {
  if (process.env.QC_SHARED_SWEEP === 'off') return null;
  const run = () => { sweepSharedRetention(); if (process.env.QC_BACKUPS !== 'off') backupSharedChats(); };
  setTimeout(run, 5000).unref?.();
  const iv = setInterval(run, Number(process.env.QC_SHARED_SWEEP_MS || 3600e3));
  iv.unref?.();
  return iv;
}
export const newChatUid = () => crypto.randomBytes(16).toString('hex');
export { now };
