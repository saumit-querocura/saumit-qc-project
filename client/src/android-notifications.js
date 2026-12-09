import { api, getToken, getServerUrl, newKey } from './api.js';

const bridge = () => typeof window !== 'undefined' && window.AgramAndroid;
export const isNativeAndroid = () => typeof bridge()?.postMessage === 'function';
let registered;

function request(action, value) {
  const native = bridge();
  if (!isNativeAndroid()) return Promise.resolve({ status: 'unsupported' });
  return new Promise(resolve => {
    const id = newKey();
    let timer;
    const done = result => {
      clearTimeout(timer);
      native.removeEventListener('message', onMessage);
      resolve(result);
    };
    const onMessage = e => {
      try {
        const data = JSON.parse(e.data);
        if (data.id === id) done(data);
      } catch { /* ignore unrelated messages */ }
    };
    native.addEventListener('message', onMessage);
    timer = setTimeout(() => done({ status: 'unavailable' }), action === 'request' ? 120_000 : 12_000);
    native.postMessage(JSON.stringify({ id, action, value }));
  });
}

export async function registerNativeAndroid() {
  if (!isNativeAndroid()) return 'unsupported';
  const session = getToken();
  // Never send an installation token to a manually overridden server.
  if (!session || getServerUrl() !== location.origin) return 'unavailable';
  if (registered?.session === session) return registered.promise;
  const promise = (async () => {
    const result = await request('token');
    if (result.status !== 'granted') return result.status;
    if (session !== getToken()) return 'unavailable';
    if (!result.value) return 'unavailable';
    const { binding, fetch_key: key } = await api('/push/android', { method: 'PUT', body: { token: result.value }, teamId: null, retries: 0 });
    if (session !== getToken()) return 'unavailable';
    // Lets the phone show the real words ("Priya: lunch at 1?"). Older Agram apps ignore it, so don't wait on it.
    if (key) void request('key', key);
    return (await request('bind', binding)).status;
  })().catch(() => 'unavailable');
  registered = { session, promise };
  return promise.finally(() => { if (registered?.promise === promise) registered = null; });
}

export async function nativeAndroidStatus() {
  const { status } = await request('status');
  return status === 'granted' ? registerNativeAndroid() : status;
}

export async function askNativeAndroid() {
  const { status } = await request('request');
  return status === 'granted' ? registerNativeAndroid() : status;
}

export function clearNativeAndroid() {
  if (!isNativeAndroid()) return;
  // Post synchronously, before the app clears its web session.
  void request('clear');
  if (getToken() && getServerUrl() === location.origin)
    void api('/push/android', { method: 'DELETE', teamId: null, retries: 0 }).catch(() => {});
}

export async function sendNativeAndroidTest() {
  if (await registerNativeAndroid() !== 'granted') throw new Error('Turn on Agram notifications on this device first.');
  await api('/push/android/test', { method: 'POST', teamId: null, retries: 0 });
}

if (isNativeAndroid()) {
  const refresh = () => { if (document.visibilityState === 'visible' && getToken()) void registerNativeAndroid(); };
  document.addEventListener('visibilitychange', refresh);
  window.addEventListener('online', refresh);
  setInterval(refresh, 10 * 60 * 1000);
}

// ---- Finer touches inside the Agram Android app ---------------------------------------------------------
const post = (action, extra = {}) => { try { bridge().postMessage(JSON.stringify({ id: newKey().replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40) || 'x', action, ...extra })); } catch { /* not in the app */ } };

/** A light tap on the phone, for moments like finishing a task or sending a message. */
export function haptic(kind = 'light') { if (isNativeAndroid()) post('haptic', { value: kind === 'success' ? 'success' : 'light' }); }

const MAX_SAVE = 20 * 1024 * 1024;
async function saveToPhone(href, name) {
  const blob = await (await fetch(href)).blob();
  if (blob.size > MAX_SAVE) throw new Error('too large');
  const data = await new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result).split(',')[1] || ''); r.onerror = reject; r.readAsDataURL(blob); });
  post('save', { name: String(name || 'download').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 120), mime: blob.type || 'application/octet-stream', value: data });
}

/**
 * Downloads: the app's web view ignores "save this file" links, so they are handed to Android instead, which
 * saves them to Downloads. Status and navigation bars: they follow Agram's light or dark look.
 */
export function startAndroidTouches() {
  if (!isNativeAndroid() || window.__agramTouches) return;
  window.__agramTouches = true;
  const native = HTMLAnchorElement.prototype.click;
  const takeOver = (a) => a.hasAttribute('download') && /^(blob:|data:)/.test(a.href || '');
  HTMLAnchorElement.prototype.click = function click() {
    if (!takeOver(this)) return native.call(this);
    saveToPhone(this.href, this.getAttribute('download') || this.download).catch(() => native.call(this));
  };
  document.addEventListener('click', (e) => {
    const a = e.target?.closest?.('a[download]');
    if (!a || !takeOver(a)) return;
    e.preventDefault();
    saveToPhone(a.href, a.getAttribute('download')).catch(() => {});
  }, true);
  const bars = () => {
    const bg = getComputedStyle(document.body).backgroundColor.match(/\d+/g);
    if (!bg || bg.length < 3) return;
    post('bars', { value: '#' + bg.slice(0, 3).map((n) => Number(n).toString(16).padStart(2, '0')).join('') });
  };
  new MutationObserver(bars).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-contrast'] });
  setTimeout(bars, 300);
}
