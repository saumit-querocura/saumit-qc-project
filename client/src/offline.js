// Working without internet: the last copy of the team's tasks is kept on this device (IndexedDB), so X-factor
// opens and shows your work offline, and changes made offline wait in an "outbox" and are sent, in order,
// as soon as the connection is back. The server ignores repeats (client keys), so nothing is done twice.
import { api, ApiError } from './api.js';

// ---- a tiny IndexedDB key/value store (falls back to memory if the browser blocks storage) ----------------
const mem = new Map();
let dbp = null;
function idb() {
  if (dbp) return dbp;
  dbp = new Promise((resolve) => {
    try {
      const req = indexedDB.open('x-factor', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('kv');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
  return dbp;
}
async function tx(mode, fn) {
  const db = await idb();
  if (!db) return fn(null);
  return new Promise((resolve) => {
    const t = db.transaction('kv', mode);
    const out = fn(t.objectStore('kv'));
    t.oncomplete = () => resolve(typeof IDBRequest !== 'undefined' && out instanceof IDBRequest ? out.result : out);
    t.onerror = () => resolve(undefined);
  });
}
export const kvGet = async (k) => { const r = await tx('readonly', (s) => (s ? s.get(k) : null)); return r === null ? mem.get(k) : r; };
export const kvSet = (k, v) => tx('readwrite', (s) => (s ? s.put(v, k) : mem.set(k, v)));
export const kvDel = (k) => tx('readwrite', (s) => (s ? s.delete(k) : mem.delete(k)));
/** Signing out: nothing of this person's work stays on the device. */
export async function clearOfflineData() {
  mem.clear();
  const db = await idb();
  if (db) await new Promise((r) => { const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').clear(); t.oncomplete = r; t.onerror = r; });
}

export const isNetworkError = (e) => e instanceof ApiError ? e.status === 0 : !!e && /reach|network|fetch/i.test(String(e.message));

// ---- snapshot of the open team ---------------------------------------------------------------------------
const snapKey = (teamId) => `snap:${teamId}`;
export const saveSnapshot = (teamId, snap) => kvSet(snapKey(teamId), { ...snap, saved_at: new Date().toISOString() });
export const loadSnapshot = (teamId) => kvGet(snapKey(teamId));

// ---- outbox -------------------------------------------------------------------------------------------------
// Each item: { key, team, method, path, body, label, kind, ref, at }
const listeners = new Set();
let items = null;
let flushing = false;
const load = async () => { if (!items) items = (await kvGet('outbox')) || []; return items; };
const persist = () => kvSet('outbox', items);
const emit = (ev) => listeners.forEach((fn) => fn(ev));
export const onOutbox = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export async function outboxItems(team = null) { const l = await load(); return team ? l.filter((x) => x.team === team) : [...l]; }

/** Keep a change to send later. `kind` and `ref` let screens show it (e.g. a chat message waiting to go). */
export async function queue(item) {
  await load();
  const entry = { key: item.key || `${Date.now()}-${Math.random().toString(36).slice(2)}`, at: Date.now(), ...item };
  // Two edits of the same task while offline: only the newest values need sending
  if (entry.method === 'PATCH' && entry.kind === 'task') {
    const prev = items.find((x) => x.method === 'PATCH' && x.path === entry.path && x.team === entry.team);
    if (prev) { prev.body = { ...prev.body, ...entry.body }; await persist(); emit({ type: 'queued', item: prev, count: items.length }); return prev; }
  }
  items.push(entry);
  await persist();
  emit({ type: 'queued', item: entry, count: items.length });
  return entry;
}

/** Send everything waiting, oldest first. Stops at the first network failure; drops changes the server refuses. */
export async function flushOutbox(currentTeam) {
  if (flushing) return { sent: 0 };
  flushing = true;
  let sent = 0;
  const failed = [];
  try {
    await load();
    for (const item of [...items]) {
      if (item.team !== currentTeam) continue; // other teams sync when they are opened
      try {
        const result = await api(item.path, { method: item.method, body: item.body, retries: 0 });
        items = items.filter((x) => x.key !== item.key);
        await persist();
        sent++;
        emit({ type: 'sent', item, result, count: items.length });
      } catch (e) {
        if (isNetworkError(e)) break;
        items = items.filter((x) => x.key !== item.key);
        await persist();
        failed.push({ item, error: e.message });
        emit({ type: 'failed', item, error: e.message, count: items.length });
      }
    }
  } finally { flushing = false; }
  if (sent || failed.length) emit({ type: 'flushed', sent, failed, count: items.length });
  return { sent, failed };
}
