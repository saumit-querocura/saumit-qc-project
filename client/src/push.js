// Browser / installed web app: register for push so notifications and calls arrive even when X-factor is closed.
import { api, desktop } from './api.js';

const b64 = (s) => { const pad = '='.repeat((4 - (s.length % 4)) % 4); const raw = atob((s + pad).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from([...raw].map((c) => c.charCodeAt(0))); };
export const pushSupported = () => !desktop && typeof navigator !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && (location.protocol === 'https:' || location.hostname === 'localhost');

let done = false;
/** Safe to call often: registers the service worker and (if notifications are allowed) this device for push. */
export async function enablePush() {
  if (!pushSupported() || done) return false;
  try {
    const reg = await navigator.serviceWorker.register('./sw.js');
    if (Notification.permission !== 'granted') return false;
    const { key } = await api('/push/key');
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(key) });
    await api('/push/subscribe', { method: 'POST', body: { subscription: sub.toJSON() } });
    done = true;
    return true;
  } catch (e) {
    console.warn('Push not available:', e?.message || e);
    return false;
  }
}

/** Ask for notification permission, then register for push. */
export async function askForNotifications() {
  if (typeof Notification === 'undefined') return 'unsupported';
  const p = await Notification.requestPermission();
  if (p === 'granted') { done = false; await enablePush(); }
  return p;
}

/** Stop push on this device (when signing out). */
export async function disablePush() {
  try {
    const reg = pushSupported() && await navigator.serviceWorker.getRegistration();
    const sub = reg && await reg.pushManager.getSubscription();
    if (sub) { await api('/push/unsubscribe', { method: 'POST', body: { endpoint: sub.endpoint } }).catch(() => {}); await sub.unsubscribe(); }
  } catch { /* ignore */ }
  done = false;
}
