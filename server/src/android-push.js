// Installed Android push bypasses browser push entirely. The provider sees only
// a generic alert type and routing IDs, never a sender, message, or team name.
import { createSign, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { accounts } from './db.js';
import './security.js'; // create the sessions table before the foreign key

accounts.exec(`
CREATE TABLE IF NOT EXISTS android_push_devices (
  session_id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  binding TEXT NOT NULL UNIQUE
);
`);

const b64 = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const find = accounts.prepare('SELECT session_id, binding, token FROM android_push_devices WHERE session_id = ?');
const del = accounts.prepare('DELETE FROM android_push_devices WHERE session_id = ? AND binding = ?');
const config = (() => {
  if (!process.env.QC_ANDROID_FCM_CREDENTIALS) return null;
  try {
    const value = JSON.parse(readFileSync(process.env.QC_ANDROID_FCM_CREDENTIALS, 'utf8'));
    if (/^[a-z][a-z0-9-]{4,29}$/.test(value.project_id) &&
        typeof value.client_email === 'string' && typeof value.private_key === 'string') return value;
  } catch { /* never print credentials or their contents */ }
  console.error('Android push disabled: invalid Firebase service account configuration.');
  return null;
})();
// A configured sender does not enable delivery. Start with explicit account IDs
// for device qualification; use "all" only after the pilot is verified.
export function androidPushReady(userId) {
  if (!config || process.env.QC_PUSH === 'off' || !Number.isSafeInteger(userId) || userId < 1) return false;
  const scope = (process.env.QC_ANDROID_FCM_ACCOUNTS || '').trim();
  if (scope === 'all') return true;
  const ids = scope.split(',').map(id => id.trim());
  return ids.every(id => /^[1-9]\d*$/.test(id)) && ids.includes(String(userId));
}
const sessionUser = accounts.prepare('SELECT user_id FROM sessions WHERE id = ?');

export function registerAndroidPush(sid, token) {
  if (!sid || typeof token !== 'string' || !/^[A-Za-z0-9_:.-]{20,1024}$/.test(token) ||
      !androidPushReady(sessionUser.get(sid)?.user_id)) return null;
  const previous = find.get(sid);
  if (previous?.token === token) return previous.binding;
  // An FCM installation may be re-used after sign-out. A fresh binding prevents
  // an already queued push for an older account or token from being displayed.
  const binding = randomBytes(24).toString('base64url');
  accounts.prepare('INSERT OR REPLACE INTO android_push_devices (session_id, token, binding) VALUES (?, ?, ?)').run(sid, token, binding);
  return binding;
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
  try {
    const access = await getAccessToken();
    const res = await fetch(`https://fcm.googleapis.com/v1/projects/${config.project_id}/messages:send`, {
      method: 'POST', signal: AbortSignal.timeout(8000),
      headers: { Authorization: 'Bearer ' + access, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: {
        token: device.token, data: nativeMessage(payload, device.binding),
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
