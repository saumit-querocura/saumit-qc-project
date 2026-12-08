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
