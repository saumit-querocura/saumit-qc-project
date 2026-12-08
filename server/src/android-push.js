// Installed Android push bypasses browser push entirely. The provider (Google's FCM) sees only a generic alert
// type and routing IDs, never a sender, message, or team name. The phone then asks this server for the words to
// show ("Rohan: are we still on for 4?") with a key only that installation holds, which never passes through FCM.
import { createSign, randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { accounts } from './db.js';
import './security.js'; // create the sessions table before the foreign key

accounts.exec(`
CREATE TABLE IF NOT EXISTS android_push_devices (
  session_id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  binding TEXT NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS android_push_notes (
  id TEXT PRIMARY KEY,
  binding TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_android_push_notes_age ON android_push_notes(created_at);
`);
if (!accounts.prepare('PRAGMA table_info(android_push_devices)').all().some((c) => c.name === 'fetch_key')) {
  accounts.exec("ALTER TABLE android_push_devices ADD COLUMN fetch_key TEXT NOT NULL DEFAULT ''");
}

const b64 = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const find = accounts.prepare('SELECT session_id, binding, token FROM android_push_devices WHERE session_id = ?');
const del = accounts.prepare('DELETE FROM android_push_devices WHERE session_id = ? AND binding = ?');
// The Firebase service account: a path to its JSON file, the JSON itself, or the JSON in base64 (one line, which
// is what fits in AWS Parameter Store / an environment variable).
export function parseCredentials(raw) {
  const value = String(raw || '').trim();
  if (!value) return null;
  let text;
  if (value.startsWith('{')) text = value;
  else if (value.length < 4096 && existsSync(value)) text = readFileSync(value, 'utf8');
  else text = Buffer.from(value, 'base64').toString('utf8');
  const json = JSON.parse(text);
  if (/^[a-z][a-z0-9-]{4,29}$/.test(json.project_id) &&
      typeof json.client_email === 'string' && typeof json.private_key === 'string') return json;
  throw new Error('not a Firebase service account');
}
const config = (() => {
  if (!process.env.QC_ANDROID_FCM_CREDENTIALS) return null;
  try { return parseCredentials(process.env.QC_ANDROID_FCM_CREDENTIALS); } catch { /* never print credentials or their contents */ }
  console.error('Android push disabled: invalid Firebase service account configuration.');
  return null;
})();
export const androidPushConfigured = () => !!config;
// On for everyone once the Firebase key is set. QC_ANDROID_FCM_ACCOUNTS can narrow it to listed account IDs
// (for trying a change on a few phones first) or turn it off ("none").
export function androidPushReady(userId) {
  if (!config || process.env.QC_PUSH === 'off' || !Number.isSafeInteger(userId) || userId < 1) return false;
  const scope = (process.env.QC_ANDROID_FCM_ACCOUNTS || 'all').trim();
  if (scope === 'all' || scope === '') return true;
  if (scope === 'none' || scope === 'off') return false;
  const ids = scope.split(',').map(id => id.trim());
  return ids.every(id => /^[1-9]\d*$/.test(id)) && ids.includes(String(userId));
}
const sessionUser = accounts.prepare('SELECT user_id FROM sessions WHERE id = ?');

/** Register this installation. Returns { binding, key }: the binding travels in each push; the key never does. */
export function registerAndroidPush(sid, token) {
  if (!sid || typeof token !== 'string' || !/^[A-Za-z0-9_:.-]{20,1024}$/.test(token) ||
      !androidPushReady(sessionUser.get(sid)?.user_id)) return null;
  const previous = accounts.prepare('SELECT * FROM android_push_devices WHERE session_id = ?').get(sid);
  if (previous?.token === token && previous.fetch_key) return { binding: previous.binding, key: previous.fetch_key };
  // An FCM installation may be re-used after sign-out. A fresh binding prevents
  // an already queued push for an older account or token from being displayed.
  const binding = randomBytes(24).toString('base64url');
  const key = randomBytes(24).toString('base64url');
  accounts.prepare('INSERT OR REPLACE INTO android_push_devices (session_id, token, binding, fetch_key) VALUES (?, ?, ?, ?)').run(sid, token, binding, key);
  return { binding, key };
}
/** Does this person have the Agram Android app set up for notifications? (Then their phone needs no browser push.) */
export function hasNativeAndroid(userId) {
  if (!androidPushReady(userId)) return false;
  return !!accounts.prepare(`SELECT 1 FROM android_push_devices d JOIN sessions s ON s.id = d.session_id
    WHERE s.user_id = ? AND s.created_at > strftime('%Y-%m-%dT%H:%M:%fZ','now','-30 days') LIMIT 1`).get(userId);
}

// ---- the words to show, kept here for the phone to fetch (one day at most, deleted once read) -----------------
const DAY = 86400e3;
function keepNote(binding, payload) {
  const title = String(payload.title || '').replace(/\s+/g, ' ').trim().slice(0, 140);
  const body = String(payload.body || '').replace(/\s+/g, ' ').trim().slice(0, 400);
  if (!title && !body) return null;
  const id = randomBytes(16).toString('base64url');
  const now = Date.now();
  accounts.prepare('DELETE FROM android_push_notes WHERE created_at < ?').run(now - DAY);
  accounts.prepare('INSERT INTO android_push_notes (id, binding, title, body, created_at) VALUES (?, ?, ?, ?, ?)').run(id, binding, title, body, now);
  return id;
}
const same = (a, b) => typeof a === 'string' && typeof b === 'string' && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
/** The phone asks for a notification's words with its binding, its private key and the note id. */
export function readAndroidNote({ binding, key, id } = {}) {
  if (![binding, key, id].every((v) => typeof v === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(v))) return null;
  const device = accounts.prepare('SELECT fetch_key FROM android_push_devices WHERE binding = ?').get(binding);
  if (!device || !same(device.fetch_key, key)) return null;
  const note = accounts.prepare('SELECT title, body, created_at FROM android_push_notes WHERE id = ? AND binding = ?').get(id, binding);
  if (!note || Date.now() - note.created_at > DAY) return null;
  accounts.prepare('DELETE FROM android_push_notes WHERE id = ?').run(id);
  return { title: note.title, body: note.body };
}
export function removeAndroidPush(sid) {
  const device = sid && find.get(sid);
  if (device) del.run(sid, device.binding);
}

export function nativeMessage(payload, binding) {
  const kind = payload.event_type === 'assigned' ? 'assignment'
    : ['call', 'message', 'reminder', 'test'].includes(payload.kind) ? payload.kind : 'notification';
  const data = { kind, binding };
  for (const key of ['team_id', 'call_id', 'conversation_id', 'task_id', 'view', 'tag']) {
    const value = String(payload[key] ?? '');
    if (/^[A-Za-z0-9_-]{1,96}$/.test(value)) data[key] = value;
  }
  if (/^(chat|event|page):[A-Za-z0-9_-]{1,80}$/.test(payload.link || '')) data.link = payload.link;
  return data;
}

let cached;
let refresh;
async function getAccessToken() {
  if (cached?.expires > Date.now() + 90_000) return cached.token;
  if (!refresh) refresh = (async () => {
    const endpoint = 'https://oauth2.googleapis.com/token';
    const now = Math.floor(Date.now() / 1000);
    const claim = b64({ alg: 'RS256', typ: 'JWT' }) + '.' + b64({
      iss: config.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: endpoint, iat: now, exp: now + 3600,
    });
    const assertion = claim + '.' + createSign('RSA-SHA256').update(claim).sign(config.private_key, 'base64url');
    const res = await fetch(endpoint, {
      method: 'POST', signal: AbortSignal.timeout(8000),
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
    });
    const data = await res.json();
    if (!res.ok || !data.access_token) throw new Error('FCM authentication failed');
    cached = { token: data.access_token, expires: Date.now() + Number(data.expires_in || 3600) * 1000 };
    return cached.token;
  })().finally(() => { refresh = null; });
  return refresh;
}

async function send(device, payload, ttl) {
  let note = null;
  try { note = payload.kind === 'test' ? null : keepNote(device.binding, payload); } catch { /* the phone falls back to a plain alert */ }
  try {
    const access = await getAccessToken();
    const res = await fetch(`https://fcm.googleapis.com/v1/projects/${config.project_id}/messages:send`, {
      method: 'POST', signal: AbortSignal.timeout(8000),
      headers: { Authorization: 'Bearer ' + access, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: {
        token: device.token, data: { ...nativeMessage(payload, device.binding), ...(note ? { note } : {}) },
        android: { priority: 'HIGH', ttl: `${Math.min(3600, Math.max(0, ttl))}s` },
      } }),
    });
    if (res.ok) return true;
    const data = await res.json().catch(() => ({}));
    if (data.error?.details?.some(d => d.errorCode === 'UNREGISTERED')) del.run(device.session_id, device.binding);
    if (res.status === 401) cached = null;
  } catch { /* The app inbox still works when native transport is unavailable. */ }
  return false;
}

export function sendAndroidPush(userId, payload, ttl = 3600) {
  if (!androidPushReady(userId)) return;
  const devices = accounts.prepare(`
    SELECT d.* FROM android_push_devices d
    JOIN sessions s ON s.id = d.session_id WHERE s.user_id = ?
    AND s.created_at > strftime('%Y-%m-%dT%H:%M:%fZ','now','-30 days')
    ORDER BY s.last_seen_at DESC LIMIT 10
  `).all(userId);
  for (const device of devices) void send(device, payload, ttl);
}

export async function testAndroidPush(sid) {
  const d = sid && find.get(sid);
  return !!(d && androidPushReady(sessionUser.get(sid)?.user_id) &&
    await send(d, { kind: 'test', tag: 'agram-native-test' }, 60));
}
