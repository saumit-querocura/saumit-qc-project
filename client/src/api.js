// Connection to the QueroCura Tasks team server.
// In the browser the UI is served by the server itself (same origin).
// In the desktop app the server URL is chosen on the sign-in screen and remembered.

const isFile = typeof location !== 'undefined' && location.protocol === 'file:';
const safeGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const safeSet = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* ignore */ } };

export const desktop = typeof window !== 'undefined' ? window.qcDesktop || null : null;

export function getServerUrl() {
  const saved = safeGet('qc.server');
  if (saved) return saved.replace(/\/+$/, '');
  if (isFile || desktop) return 'http://localhost:4300';
  return location.origin;
}
export function setServerUrl(url) { safeSet('qc.server', url ? url.replace(/\/+$/, '') : null); }

export const getToken = () => safeGet('qc.token');
export const setToken = (t) => safeSet('qc.token', t);

export class ApiError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

export async function api(path, { method = 'GET', body, raw } = {}) {
  let res;
  try {
    res = await fetch(getServerUrl() + '/api' + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(getToken() ? { Authorization: 'Bearer ' + getToken() } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(`Can't reach the team server at ${getServerUrl()}`, 0);
  }
  if (raw) return res;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && getToken()) window.dispatchEvent(new Event('qc:signed-out'));
    throw new ApiError(data.error || `Request failed (${res.status})`, res.status);
  }
  return data;
}

/** Live connection: reconnects automatically with backoff. */
export function connectRealtime(onMessage, onStatus) {
  let ws;
  let closed = false;
  let delay = 1000;
  const open = () => {
    const url = getServerUrl().replace(/^http/, 'ws') + '/ws?token=' + encodeURIComponent(getToken() || '');
    ws = new WebSocket(url);
    ws.onopen = () => { delay = 1000; onStatus?.(true); };
    ws.onmessage = (e) => { try { onMessage(JSON.parse(e.data)); } catch { /* ignore */ } };
    ws.onclose = (e) => {
      onStatus?.(false);
      if (closed || e.code === 4001) return;
      setTimeout(open, delay);
      delay = Math.min(delay * 2, 15000);
    };
  };
  open();
  return () => { closed = true; ws?.close(); };
}
