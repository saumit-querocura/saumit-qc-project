// Browser / installed web app: register for push so notifications and calls arrive even when Agram is closed.
import { api, desktop } from './api.js';
import { isNativeAndroid, registerNativeAndroid, clearNativeAndroid, askNativeAndroid } from './android-notifications.js';

const b64 = (s) => { const pad = '='.repeat((4 - (s.length % 4)) % 4); const raw = atob((s + pad).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from([...raw].map((c) => c.charCodeAt(0))); };
export const pushSupported = () => !desktop && !isNativeAndroid() && typeof navigator !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && (location.protocol === 'https:' || location.hostname === 'localhost');

/** The marker is UI/delivery preference only, not an authentication or origin decision. */
export const isAndroidApp = () => isNativeAndroid() || (
  !desktop && typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).get('source') === 'android-app' &&
  !!window.matchMedia?.('(display-mode: standalone)').matches);

// Classification is routing preference only; sign-in and subscription ownership
// are still decided by the server. Apple home-screen apps also need this.
export const isPhonePushClient = () => isAndroidApp() ||
  (typeof navigator !== 'undefined' && (navigator.userAgentData?.mobile === true ||
    /Android|iPhone|iPod|iPad/i.test(navigator.userAgent || '') ||
    (/Mac/i.test(navigator.platform || '') && navigator.maxTouchPoints > 1)));

let done = false;
export async function showPushNotification(title, payload) {
  if (!pushSupported() || typeof Notification === 'undefined' || Notification.permission !== 'granted') return false;
  try {
    const reg = await navigator.serviceWorker.getRegistration() || await navigator.serviceWorker.register('./sw.js');
    const kind = payload.kind;
    const actions = kind === 'call' ? [{ action: 'answer', title: 'Answer' }]
      : kind === 'message' ? [{ action: 'open-chat', title: 'Open chat' }]
      : payload.event_type === 'assigned' ? [{ action: 'open-task', title: 'Open task' }] : [];
    await reg.showNotification(title || 'Agram', {
      body: String(payload.body || '').slice(0, 400),
      tag: payload.tag || '',
      icon: './icons/icon-192.png',
      badge: './icons/icon-192.png',
      requireInteraction: kind === 'call' || kind === 'reminder',
      actions,
      data: { ...payload, ...(isAndroidApp() ? { delivery: 'android' } : {}) },
    });
    return true;
  } catch { return false; }
}
/** Safe to call often: registers the service worker and (if notifications are allowed) this device for push. */
export async function enablePush() {
  if (isNativeAndroid()) return (await registerNativeAndroid()) === 'granted';
  if (!pushSupported() || done) return false;
  try {
    const reg = await navigator.serviceWorker.register('./sw.js');
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return false;
    const { key } = await api('/push/key');
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(key) });
    await api('/push/subscribe', { method: 'POST', body: { subscription: sub.toJSON(), client_kind: isAndroidApp() ? 'android' : isPhonePushClient() ? 'phone' : 'browser' } });
    done = true;
    return true;
  } catch (e) {
    console.warn('Push not available:', e?.message || e);
    return false;
  }
}

/** Ask for notification permission, then register for push. */
export async function askForNotifications() {
  if (isNativeAndroid()) return askNativeAndroid();
  if (typeof Notification === 'undefined') return 'unsupported';
  const p = await Notification.requestPermission();
  if (p === 'granted') { done = false; await enablePush(); }
  return p;
}

/** Stop push on this device (when signing out). */
export async function disablePush() {
  if (isNativeAndroid()) return clearNativeAndroid();
  try {
    const reg = pushSupported() && await navigator.serviceWorker.getRegistration();
    const sub = reg && await reg.pushManager.getSubscription();
    if (sub) { await api('/push/unsubscribe', { method: 'POST', body: { endpoint: sub.endpoint } }).catch(() => {}); await sub.unsubscribe(); }
  } catch { /* ignore */ }
  done = false;
}
