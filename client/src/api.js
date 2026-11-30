// Connection to the X-factor team server.
// In the browser the UI is served by the server itself (same origin).
// In the desktop app the server address is built in at build time (VITE_XFACTOR_SERVER),
// so people can install and start straight away; it can still be changed on the sign-in screen.

const isFile = typeof location !== 'undefined' && location.protocol === 'file:';
const safeGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const safeSet = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* ignore */ } };

export const desktop = typeof window !== 'undefined' ? window.qcDesktop || null : null;
export const BUILT_IN_SERVER = (import.meta.env.VITE_XFACTOR_SERVER || '').replace(/\/+$/, '');

export function getServerUrl() {
  const saved = safeGet('qc.server');
  if (saved) return saved.replace(/\/+$/, '');
  if (isFile || desktop) return BUILT_IN_SERVER || 'http://localhost:4300';
  return location.origin;
}
export function setServerUrl(url) { safeSet('qc.server', url ? url.replace(/\/+$/, '') : null); }

export const getToken = () => safeGet('qc.token');
export const setToken = (t) => safeSet('qc.token', t);
/** The team this window is showing. Every request says which team it is for. */
export const getTeamId = () => Number(safeGet('qc.team')) || null;
export const setTeamId = (id) => safeSet('qc.team', id ? String(id) : null);

export class ApiError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const newKey = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

/**
 * Calls the API. Network failures are retried automatically (with backoff) for requests that are
 * safe to repeat: reads, updates, deletes, and creates that carry a client_key (the server
 * de-duplicates those). Other creates are not retried, so nothing is ever posted twice.
 */
export async function api(path, { method = 'GET', body, raw, retries } = {}) {
  const safe = method === 'GET' || method === 'PATCH' || method === 'PUT' || method === 'DELETE' || !!body?.client_key;
  const attempts = 1 + (retries ?? (safe ? 3 : 0));
  let res;
  for (let i = 0; i < attempts; i++) {
    try {
      res = await fetch(getServerUrl() + '/api' + path, {
        method,
        headers: { 'Content-Type': 'application/json', ...(getToken() ? { Authorization: 'Bearer ' + getToken() } : {}), ...(getTeamId() ? { 'X-Team': String(getTeamId()) } : {}) },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      // Retry gateway hiccups (server restarting behind a proxy) for safe requests
      if (safe && [502, 503, 504].includes(res.status) && i < attempts - 1) { await sleep(600 * 2 ** i); continue; }
      break;
    } catch {
      if (i === attempts - 1) throw new ApiError(`Can't reach the team server at ${getServerUrl()}. Check your connection.`, 0);
      await sleep(600 * 2 ** i);
    }
  }
  if (raw) return res;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && getToken()) window.dispatchEvent(new Event('qc:signed-out'));
    // Removed from this team (or it was deleted): go back to choosing a team
    if (res.status === 403 && ['not_member', 'deactivated'].includes(data.reason)) window.dispatchEvent(new CustomEvent('qc:team-lost', { detail: data }));
    if (data.reason === 'no_team') window.dispatchEvent(new CustomEvent('qc:team-lost', { detail: data }));
    const err = new ApiError(data.error || `Request failed (${res.status})`, res.status);
    err.reason = data.reason;
    throw err;
  }
  return data;
}

/** Live connection: reconnects automatically with backoff, and when the network comes back. */
export function connectRealtime(onMessage, onStatus) {
  let ws;
  let closed = false;
  let delay = 1000;
  let timer = null;
  const open = () => {
    clearTimeout(timer);
    if (closed) return;
    const url = getServerUrl().replace(/^http/, 'ws') + '/ws?token=' + encodeURIComponent(getToken() || '') + '&team=' + (getTeamId() || '');
    ws = new WebSocket(url);
    ws.onopen = () => { delay = 1000; onStatus?.(true); };
    ws.onmessage = (e) => { try { onMessage(JSON.parse(e.data)); } catch { /* ignore */ } };
    ws.onclose = (e) => {
      onStatus?.(false);
      if (closed || e.code === 4001 || e.code === 4003) return;
      timer = setTimeout(open, delay);
      delay = Math.min(delay * 2, 15000);
    };
  };
  const online = () => { if (ws?.readyState !== 1) { delay = 1000; open(); } };
  window.addEventListener('online', online);
  open();
  return () => { closed = true; clearTimeout(timer); window.removeEventListener('online', online); ws?.close(); };
}
