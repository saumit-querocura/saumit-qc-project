// API tokens: personal access tokens, OAuth access/refresh tokens (for AI assistants and apps) and calendar feed links.
// Only a SHA-256 hash of each token is stored; the token itself is shown once. A token acts as its person, with their
// permissions in the team, and only reaches the work routes listed below: never sign-in, security, admin or billing.
import crypto from 'node:crypto';
import { accounts, now } from '../db.js';

accounts.exec(`
  CREATE TABLE IF NOT EXISTS api_tokens (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK(kind IN ('personal','oauth_access','oauth_refresh','calendar')),
    name TEXT NOT NULL DEFAULT '',
    token_hash TEXT NOT NULL UNIQUE,
    hint TEXT NOT NULL DEFAULT '',
    scopes TEXT NOT NULL DEFAULT 'read',
    team_id INTEGER,
    client_id TEXT,
    grant_id TEXT,
    created_at TEXT NOT NULL,
    last_used_at TEXT,
    expires_at TEXT,
    revoked_at TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_api_tokens_user ON api_tokens(user_id, kind);
  CREATE INDEX IF NOT EXISTS idx_api_tokens_grant ON api_tokens(grant_id);
  CREATE TABLE IF NOT EXISTS oauth_clients (
    client_id TEXT PRIMARY KEY,
    client_name TEXT NOT NULL,
    redirect_uris TEXT NOT NULL,
    client_uri TEXT,
    created_at TEXT NOT NULL,
    last_used_at TEXT
  );
  CREATE TABLE IF NOT EXISTS oauth_requests (
    id TEXT PRIMARY KEY,
    client_id TEXT NOT NULL,
    redirect_uri TEXT NOT NULL,
    scopes TEXT NOT NULL,
    state TEXT,
    code_challenge TEXT NOT NULL,
    resource TEXT,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS oauth_codes (
    code_hash TEXT PRIMARY KEY,
    client_id TEXT NOT NULL,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    team_id INTEGER,
    redirect_uri TEXT NOT NULL,
    scopes TEXT NOT NULL,
    code_challenge TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );
`);

const PREFIX = { personal: 'agram_pat_', oauth_access: 'agram_oat_', oauth_refresh: 'agram_ort_', calendar: 'agram_cal_' };
export const SCOPES = ['read', 'write'];
export const hashToken = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');
export const isApiToken = (token) => typeof token === 'string' && /^agram_(pat|oat)_[A-Za-z0-9_-]{30,}$/.test(token);

/** Clean a requested scope list: "read" is always included; "write" only when asked for. */
export function normaliseScopes(input) {
  const asked = Array.isArray(input) ? input : String(input || 'read').split(/[\s,]+/);
  const mapped = asked.map((s) => String(s).replace(/^agram[.:]/, '').trim().toLowerCase());
  return ['read', ...(mapped.includes('write') ? ['write'] : [])];
}

/** Make a new token. Returns { token, row }: the token text is only ever returned here. */
export function issueToken({ userId, kind, name = '', scopes = ['read'], teamId = null, clientId = null, grantId = null, ttlSeconds = null }) {
  const token = PREFIX[kind] + crypto.randomBytes(30).toString('base64url');
  const expires = ttlSeconds ? new Date(Date.now() + ttlSeconds * 1000).toISOString() : null;
  const info = accounts.prepare(`INSERT INTO api_tokens (user_id, kind, name, token_hash, hint, scopes, team_id, client_id, grant_id, created_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(userId, kind, String(name).slice(0, 80), hashToken(token), token.slice(-4),
    normaliseScopes(scopes).join(' '), teamId, clientId, grantId, now(), expires);
  return { token, row: accounts.prepare('SELECT * FROM api_tokens WHERE id = ?').get(Number(info.lastInsertRowid)) };
}

/** The live token row for a token of the given kinds, or null (unknown, revoked or expired). */
export function findToken(token, kinds) {
  if (!token) return null;
  const row = accounts.prepare('SELECT * FROM api_tokens WHERE token_hash = ?').get(hashToken(token));
  if (!row || !kinds.includes(row.kind) || row.revoked_at) return null;
  if (row.expires_at && row.expires_at < new Date().toISOString()) return null;
  return row;
}

const lastTouch = new Map();
/** Account + token for an API token, or null. Marks the token used (at most once a minute). */
export function verifyApiToken(token) {
  const row = findToken(token, ['personal', 'oauth_access']);
  if (!row) return null;
  const account = accounts.prepare('SELECT * FROM users WHERE id = ?').get(row.user_id);
  if (!account) return null;
  const t = Date.now();
  if ((lastTouch.get(row.id) || 0) < t - 60000) {
    lastTouch.set(row.id, t);
    accounts.prepare('UPDATE api_tokens SET last_used_at = ? WHERE id = ?').run(now(), row.id);
  }
  return { account, token: row };
}

export const hasScope = (row, scope) => String(row?.scopes || '').split(' ').includes(scope);

export function revokeToken(userId, id) {
  const row = accounts.prepare('SELECT * FROM api_tokens WHERE id = ? AND user_id = ?').get(id, userId);
  if (!row) return false;
  // Revoking one half of an app's grant ends the whole grant (access and refresh tokens together)
  if (row.grant_id) accounts.prepare('UPDATE api_tokens SET revoked_at = ? WHERE grant_id = ? AND revoked_at IS NULL').run(now(), row.grant_id);
  else accounts.prepare('UPDATE api_tokens SET revoked_at = ? WHERE id = ?').run(now(), id);
  return true;
}

// An app that was removed on its own side (in Claude, say) may never tell Agram, so "connected" is only claimed
// while the app has really been in touch. After this long without contact it is shown as not in use.
export const LIVE_FOR = 30 * 60e3;

/** What a person sees in Settings: their tokens and connected apps, never the token text. */
export function listTokens(userId) {
  const rows = accounts.prepare(`SELECT t.*, c.client_name FROM api_tokens t LEFT JOIN oauth_clients c ON c.client_id = t.client_id
    WHERE t.user_id = ? AND t.revoked_at IS NULL AND (t.expires_at IS NULL OR t.expires_at > ?) ORDER BY t.created_at DESC`).all(userId, new Date().toISOString());
  const personal = rows.filter((r) => r.kind === 'personal').map(({ id, name, hint, scopes, team_id, created_at, last_used_at }) => ({ id, name, hint, scopes: scopes.split(' '), team_id, created_at, last_used_at }));
  // One entry per allowed app. Tokens are replaced every hour, so its dates come from all of the grant's tokens.
  const history = accounts.prepare('SELECT MIN(created_at) first, MAX(created_at) renewed, MAX(last_used_at) used FROM api_tokens WHERE grant_id = ?');
  const apps = new Map();
  for (const r of rows.filter((x) => x.kind === 'oauth_refresh' || x.kind === 'oauth_access')) {
    if (apps.has(r.grant_id)) continue;
    const h = history.get(r.grant_id);
    const seen = [h.renewed, h.used].filter(Boolean).sort().pop();
    apps.set(r.grant_id, { id: r.id, grant_id: r.grant_id, name: r.client_name || r.name || 'App', scopes: r.scopes.split(' '), team_id: r.team_id,
      connected_at: h.first, last_used_at: h.used, last_seen_at: seen, live: Date.parse(seen) > Date.now() - LIVE_FOR });
  }
  return { personal, apps: [...apps.values()] };
}

// ---- What a token may reach (paths under /api) ------------------------------------------------
const READ = [
  /^\/bootstrap$/, /^\/teams$/, /^\/me$/, /^\/tasks(\/\d+(\/summary)?)?$/, /^\/tasks\/declined$/,
  /^\/conversations$/, /^\/conversations\/\d+\/(messages|search)$/, /^\/notebooks(\/\d+)?$/, /^\/pages\/\d+$/,
  /^\/search(\/all)?$/, /^\/my-day$/, /^\/events(\/\d+)?$/, /^\/notifications$/, /^\/activity$/, /^\/dashboard$/,
  /^\/digest(\/standup)?$/, /^\/files$/, /^\/commands$/, /^\/decisions$/, /^\/team\/calendar$/, /^\/reminders$/,
  /^\/conversations\/\d+\/threads\/\d+$/, /^\/workflows(\/\d+)?$/, /^\/workflow-forms\/\d+$/,
];
const WRITE = [
  ['POST', /^\/tasks$/], ['PATCH', /^\/tasks\/\d+$/],
  ['POST', /^\/tasks\/\d+\/(comments|checklist|accept|decline|transfer|time|dependencies|nudge)$/],
  ['PATCH', /^\/tasks\/\d+\/checklist\/\d+$/], ['DELETE', /^\/tasks\/\d+\/checklist\/\d+$/],
  ['POST', /^\/projects$/], ['PATCH', /^\/projects\/\d+$/],
  ['POST', /^\/conversations\/\d+\/(messages|read)$/], ['PATCH', /^\/messages\/\d+$/], ['POST', /^\/messages\/\d+\/reactions$/],
  ['POST', /^\/notebooks$/], ['POST', /^\/notebooks\/\d+\/pages$/], ['PATCH', /^\/pages\/\d+$/],
  ['POST', /^\/my-day$/], ['PATCH', /^\/my-day\/order$/], ['DELETE', /^\/my-day\/\d+$/],
  ['POST', /^\/events$/], ['PATCH', /^\/events\/\d+$/], ['PATCH', /^\/events\/\d+\/response$/],
  ['POST', /^\/conversations\/\d+\/commands$/], ['POST', /^\/commands\/(preview|actions)$/], ['POST', /^\/messages\/\d+\/actions$/],
  ['POST', /^\/decisions$/], ['POST', /^\/notifications\/read$/], ['POST', /^\/reminders$/], ['DELETE', /^\/reminders\/\d+$/],
  // Start a direct or group chat, reply in a thread, run a "Run" workflow or fill in a form: the routes keep their own checks
  ['POST', /^\/conversations$/], ['POST', /^\/conversations\/\d+\/threads\/\d+$/],
  ['POST', /^\/workflows\/\d+\/run$/], ['POST', /^\/workflow-forms\/\d+$/],
];

/** Can this token make this request? Returns null when allowed, or an error message. */
export function tokenMayRequest(row, method, path) {
  const m = method.toUpperCase();
  if (m === 'GET' || m === 'HEAD') return READ.some((re) => re.test(path)) ? null : 'This is not available to API tokens';
  if (!WRITE.some(([wm, re]) => wm === m && re.test(path))) return 'This is not available to API tokens';
  if (!hasScope(row, 'write')) return 'This token can only read. Create one with write access to make changes.';
  return null;
}
