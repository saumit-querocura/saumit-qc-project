// Web push: system notifications (messages, assignments, mentions, incoming calls) for people who don't have
// Agram open. Standard VAPID web push, so no outside notification service or account is needed.
import webpush from 'web-push';
import { appendFileSync } from 'node:fs';
import { accounts, accountSetting, setAccountSetting } from './db.js';
import { isUserConnected } from './realtime.js';
import { hasNativeAndroid, sendAndroidPush } from './android-push.js';

accounts.exec(`
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  client_kind TEXT NOT NULL DEFAULT 'browser',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_push_user ON push_subscriptions(user_id);
`);
if (!accounts.prepare('PRAGMA table_info(push_subscriptions)').all().some(c => c.name === 'client_kind')) {
  accounts.exec("ALTER TABLE push_subscriptions ADD COLUMN client_kind TEXT NOT NULL DEFAULT 'browser'");
}

if (!accountSetting('vapid_public')) {
  const k = webpush.generateVAPIDKeys();
  setAccountSetting('vapid_public', k.publicKey);
  setAccountSetting('vapid_private', k.privateKey);
}
webpush.setVapidDetails(process.env.QC_VAPID_SUBJECT || 'mailto:admin@example.com', accountSetting('vapid_public'), accountSetting('vapid_private'));

export const vapidPublicKey = () => accountSetting('vapid_public');

export function saveSubscription(userId, sub, clientKind) {
  const endpoint = String(sub?.endpoint || '');
  const p256dh = String(sub?.keys?.p256dh || '');
  const auth = String(sub?.keys?.auth || '');
  if (!/^https:\/\//.test(endpoint) || endpoint.length > 1000 || !p256dh || !auth) return false;
  const kind = ['android', 'phone'].includes(clientKind) ? clientKind : 'browser';
  // Chrome and its installed TWA may share this subscription. A browser tab for the
  // same account shouldn't undo delivery to a device registered by the installed app.
  accounts.prepare(`INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, client_kind) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh,
      auth = excluded.auth, client_kind = CASE
        WHEN push_subscriptions.user_id = excluded.user_id AND push_subscriptions.client_kind = 'android' THEN 'android'
        WHEN push_subscriptions.user_id = excluded.user_id AND push_subscriptions.client_kind = 'phone' AND excluded.client_kind = 'browser' THEN 'phone'
        ELSE excluded.client_kind END`).run(userId, endpoint, p256dh, auth, kind);
  // Keep the newest 10 devices per person
  accounts.prepare('DELETE FROM push_subscriptions WHERE user_id = ? AND id NOT IN (SELECT id FROM push_subscriptions WHERE user_id = ? ORDER BY id DESC LIMIT 10)').run(userId, userId);
  return true;
}
export const removeSubscription = (userId, endpoint) => accounts.prepare('DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?').run(userId, String(endpoint || ''));
export const hasPush = (userId) => !!accounts.prepare('SELECT 1 FROM push_subscriptions WHERE user_id = ?').get(userId);

/** An open desktop window must not silence a separately installed Android device. */
export function pushToUser(userId, payload, { always = false, ttl = 86400, urgency = 'normal', teamId = null, androidOnly = false } = {}) {
  if (process.env.QC_PUSH === 'off') return;
  const mobileOnly = androidOnly || (!always && isUserConnected(userId, teamId));
  // With the Agram Android app set up, the phone gets its alerts from Agram itself, not a second copy from Chrome.
  const native = hasNativeAndroid(userId);
  const subs = (mobileOnly
    ? accounts.prepare("SELECT * FROM push_subscriptions WHERE user_id = ? AND (client_kind = 'android' OR (? = 1 AND client_kind = 'phone'))")
        .all(userId, Number(!androidOnly && payload.event_type === 'assigned'))
    : accounts.prepare('SELECT * FROM push_subscriptions WHERE user_id = ?').all(userId))
    .filter((s) => !(native && (s.client_kind === 'android' || s.client_kind === 'phone')));
  if (process.env.QC_PUSH_TEST_LOG) {
    if (!mobileOnly || subs.length) appendFileSync(process.env.QC_PUSH_TEST_LOG,
      `${JSON.stringify({ userId, payload, targets: [...new Set(subs.map(s => s.client_kind))],
        ...(mobileOnly && subs.some(s => s.client_kind === 'android') ? { delivery: 'android' } : {}) })}\n`);
    return;
  }
  sendAndroidPush(userId, payload, ttl);
  for (const s of subs) {
    const body = JSON.stringify({ ...payload, body: String(payload.body || '').slice(0, 400),
      ...(s.client_kind !== 'browser' ? { delivery: s.client_kind } : {}) });
    webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, { TTL: ttl, urgency, ...(/^[A-Za-z0-9_-]{1,32}$/.test(payload.topic || '') ? { topic: payload.topic } : {}) })
      .catch((e) => {
        // The browser unsubscribed or the device is gone: forget it
        if (e?.statusCode === 404 || e?.statusCode === 410) accounts.prepare('DELETE FROM push_subscriptions WHERE id = ?').run(s.id);
      });
  }
}
