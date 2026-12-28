// Connection to the Agram team server.
// In the browser the UI is served by the server itself (same origin).
// In the desktop app the server address is built in at build time (VITE_XFACTOR_SERVER): every app connects to
// the Agram cloud server. An address saved by an older version (for example "localhost" on a computer that used
// to host the team) is ignored and forgotten.

const isFile = typeof location !== 'undefined' && location.protocol === 'file:';
const safeGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const safeSet = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* ignore */ } };

export const desktop = typeof window !== 'undefined' ? window.qcDesktop || null : null;
export const BUILT_IN_SERVER = (import.meta.env.VITE_XFACTOR_SERVER || '').replace(/\/+$/, '');

export function getServerUrl() {
  if ((isFile || desktop) && BUILT_IN_SERVER) {
    if (safeGet('qc.server')) safeSet('qc.server', null);
    return BUILT_IN_SERVER;
  }
  const saved = safeGet('qc.server');
  if (saved) return saved.replace(/\/+$/, '');
  if (isFile || desktop) return 'http://localhost:4300';
  return location.origin;
}
export function setServerUrl(url) { safeSet('qc.server', url ? url.replace(/\/+$/, '') : null); }

export const getToken = () => safeGet('qc.token');
export const setToken = (t) => safeSet('qc.token', t);
/** The team this window is showing. Every request says which team it is for. It is kept per window, so a link opened
 *  in a second tab can show another team; the saved one is where the next window starts. */
let openTeam = Number(safeGet('qc.team')) || null;
export const getTeamId = () => openTeam;
export const setTeamId = (id) => { openTeam = Number(id) || null; safeSet('qc.team', openTeam ? String(openTeam) : null); };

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
export async function api(path, { method = 'GET', body, raw, retries, teamId = getTeamId(), teamEvents = true } = {}) {
  const safe = method === 'GET' || method === 'PATCH' || method === 'PUT' || method === 'DELETE' || !!body?.client_key;
  const attempts = 1 + (retries ?? (safe ? 3 : 0));
  let res;
  // The device knows it has no internet: don't wait for retries (offline changes go to the outbox at once)
  if (typeof navigator !== 'undefined' && navigator.onLine === false && !raw) throw new ApiError("You're offline", 0);
  for (let i = 0; i < attempts; i++) {
    try {
      res = await fetch(getServerUrl() + '/api' + path, {
        method,
        headers: { 'Content-Type': 'application/json', ...(getToken() ? { Authorization: 'Bearer ' + getToken() } : {}), ...(teamId ? { 'X-Team': String(teamId) } : {}) },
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
    if (teamEvents && res.status === 403 && ['not_member', 'deactivated'].includes(data.reason)) window.dispatchEvent(new CustomEvent('qc:team-lost', { detail: data }));
    if (teamEvents && data.reason === 'no_team') window.dispatchEvent(new CustomEvent('qc:team-lost', { detail: data }));
    if (teamEvents && data.reason === 'verify_email') window.dispatchEvent(new CustomEvent('qc:verify-email', { detail: data }));
    if (teamEvents && data.reason === 'needs_2fa') window.dispatchEvent(new CustomEvent('qc:needs-2fa', { detail: data }));
    const err = new ApiError(data.error || `Request failed (${res.status})`, res.status);
    err.reason = data.reason;
    err.data = data;
    throw err;
  }
  return data;
}

const authHeaders = () => ({ ...(getToken() ? { Authorization: 'Bearer ' + getToken() } : {}), ...(getTeamId() ? { 'X-Team': String(getTeamId()) } : {}) });

/** Upload a file (raw body) with progress. Resolves with the server's JSON reply. */
export function uploadFile(path, file, onProgress, { clientKey, teamId = getTeamId() } = {}) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', getServerUrl() + '/api' + path);
    if (getToken()) xhr.setRequestHeader('Authorization', 'Bearer ' + getToken());
    if (teamId) xhr.setRequestHeader('X-Team', String(teamId));
    if (clientKey) xhr.setRequestHeader('X-Upload-Key', clientKey);
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.setRequestHeader('X-File-Name', encodeURIComponent(file.name || 'file'));
    xhr.setRequestHeader('X-File-Type', file.type || 'application/octet-stream');
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    xhr.onload = () => {
      let data = {};
      try { data = JSON.parse(xhr.responseText); } catch { /* not JSON */ }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data);
      else reject(new ApiError(data.error || (xhr.status === 413 ? 'That file is too large' : `Upload failed (${xhr.status})`), xhr.status));
    };
    xhr.onerror = () => reject(new ApiError("Couldn't upload: check your connection and try again", 0));
    xhr.send(file);
  });
}

/** Use the attachment ACL with explicit workspace scope and no cached preview data. */
export async function fetchAttachment(id, { teamId = getTeamId(), signal, inline = false } = {}) {
  if (!Number.isSafeInteger(Number(id)) || Number(id) <= 0 || !teamId) throw new ApiError('File is no longer available.', 404);
  const res = await fetch(`${getServerUrl()}/api/attachments/${Number(id)}${inline ? '?inline=1' : ''}`, {
    headers: { ...(getToken() ? { Authorization: 'Bearer ' + getToken() } : {}), 'X-Team': String(teamId) },
    cache: 'no-store', signal,
  });
  if (!res.ok) throw new ApiError('Could not open this file.', res.status);
  return res;
}

const blobCache = new Map();
/** Fetch a file the app is allowed to see (it needs the sign-in header) as a local object URL. */
export async function fileUrl(id, inline = false) {
  const key = `${getTeamId()}:${id}:${inline ? 1 : 0}`;
  if (blobCache.has(key)) return blobCache.get(key);
  const res = await fetch(`${getServerUrl()}/api/attachments/${id}${inline ? '?inline=1' : ''}`, { headers: authHeaders() });
  if (!res.ok) throw new ApiError((await res.json().catch(() => ({}))).error || 'Could not open the file', res.status);
  const url = URL.createObjectURL(await res.blob());
  blobCache.set(key, url);
  return url;
}
export async function downloadFile(file, options) {
  const response = await fetchAttachment(file.id, options);
  const url = URL.createObjectURL(await response.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

let liveSocket = null;
/** Send a message over the live connection (used for call signalling). Returns false when offline. */
export function sendRealtime(msg) {
  if (liveSocket?.readyState !== 1) return false;
  liveSocket.send(JSON.stringify(msg));
  return true;
}

/** Live connection: reconnects automatically with backoff, and when the network comes back. */
export function connectRealtime(onMessage, onStatus, { crossTeamChat = false } = {}) {
  let ws;
  let closed = false;
  let delay = 1000;
  let timer = null;
  // On the web the page and the server are always the same version, so the session travels beside the address, never in
  // it. The installed apps may be newer than the server they reach, so they keep the older way (it is encrypted too).
  let beside = !isFile && !desktop && getServerUrl() === location.origin;
  const open = () => {
    clearTimeout(timer);
    if (closed) return;
    const url = getServerUrl().replace(/^http/, 'ws') + '/ws?' + (beside ? '' : 'token=' + encodeURIComponent(getToken() || '') + '&') + 'team=' + (getTeamId() || '') + (crossTeamChat ? '&cross_team_chat=1' : '');
    ws = beside ? new WebSocket(url, ['agram', 'agram.session.' + (getToken() || '')]) : new WebSocket(url);
    liveSocket = ws;
    ws.onopen = () => { delay = 1000; onStatus?.(true); };
    ws.onmessage = (e) => { try { onMessage(JSON.parse(e.data)); } catch { /* ignore */ } };
    ws.onclose = (e) => {
      onStatus?.(false);
      if (closed || e.code === 4003) return;
      if (e.code === 4001) {
        // Refused. Ask who is signed in: a session that has ended shows the sign-in page (api() does that); one that is
        // fine means this server doesn't know the newer way yet, so use the older one.
        if (beside && getToken()) { beside = false; api('/me').then(() => { if (!closed) open(); }, () => {}); }
        else if (getToken()) api('/me').catch(() => {});
        return;
      }
      timer = setTimeout(open, delay);
      delay = Math.min(delay * 2, 15000);
    };
  };
  const online = () => { if (ws?.readyState !== 1) { delay = 1000; open(); } };
  window.addEventListener('online', online);
  open();
  return () => { closed = true; clearTimeout(timer); window.removeEventListener('online', online); ws?.close(); };
}
