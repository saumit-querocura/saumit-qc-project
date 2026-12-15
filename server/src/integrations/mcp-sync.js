/**
 * Two-way sync for assistants connected over MCP.
 *
 * Agram already tells each open window what changed (realtime.js). This module listens to the same
 * events and keeps, for each person who has an assistant connected, a short list of what changed:
 * which task, chat, page, event or notification, and how. It keeps only kinds and ids, never content.
 * Assistants then read each changed thing through Agram's own API as the person, so a change to
 * something they cannot open never reaches them (see the get_changes tool and resource
 * subscriptions in mcp.js).
 *
 * Events meant for one person (a chat message, a notebook page, a notification) are kept for that
 * person only. Events Agram sends to the whole team (tasks, events, comments) are kept once per team.
 * Lists live in memory: after a restart, a cursor from before it asks the assistant to start over.
 */
import crypto from 'node:crypto';

export const BOOT = crypto.randomBytes(6).toString('base64url');
const KEEP = Number(process.env.QC_MCP_SYNC_KEEP || 500); // changes kept per person and per team
const ACTIVE_MS = 24 * 3600_000; // keep lists only for people whose assistant was used in the last day
let seq = 0;

const lists = new Map(); // `${teamId}:${userId}` (userId 0: the whole team) -> { entries: [], dropped: seq }
const active = new Map(); // `${teamId}:${userId}` -> last time their assistant was used
const watchers = new Set(); // fn(teamId, userId, entries): live sessions and waiting get_changes calls

const key = (teamId, userId) => `${teamId}:${userId}`;

/** Say that this person's assistant is in use, so their changes are kept from now on. */
export function noteActive(teamId, userId) {
  if (!teamId || !userId) return;
  active.set(key(teamId, userId), Date.now());
}

function isActive(teamId, userId) {
  const at = active.get(key(teamId, userId));
  if (at && Date.now() - at < ACTIVE_MS) return true;
  if (at) { active.delete(key(teamId, userId)); lists.delete(key(teamId, userId)); }
  return false;
}
function teamActive(teamId) {
  for (const k of active.keys()) {
    const [t, u] = k.split(':').map(Number);
    if (t === teamId && isActive(t, u)) return true;
  }
  lists.delete(key(teamId, 0));
  return false;
}

/** What an Agram event means for sync: which thing changed and how. Unknown events mean nothing. */
export function translate(type, p) {
  if (!p || typeof p !== 'object') return [];
  const n = (v) => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : null);
  const one = (kind, id, change, extra = {}) => (n(id) ? [{ kind, id: n(id), change, ...extra }] : []);
  switch (type) {
    case 'task:created': return one('task', p.id, 'created');
    case 'task:updated': return one('task', p.id, 'updated');
    case 'task:deleted': return one('task', p.id, 'deleted');
    case 'comment:created': return one('task', p.task_id, 'commented');
    case 'comment:deleted': return one('task', p.task_id, 'comment_removed');
    case 'event:created': return one('event', p.id, 'created');
    case 'event:updated': return one('event', p.id, 'updated');
    case 'event:deleted': return one('event', p.id, 'deleted');
    case 'message:new': return one('chat', p.conversation_id, 'new_message', n(p.id) ? { message_id: n(p.id) } : {});
    case 'message:updated': return one('chat', p.conversation_id, p.deleted_at ? 'message_removed' : 'message_changed', n(p.id) ? { message_id: n(p.id) } : {});
    case 'thread:changed': return one('chat', p.conversation_id, 'thread_reply', n(p.root_id) ? { message_id: n(p.root_id) } : {});
    case 'conversation:updated': return one('chat', p.id, 'updated');
    case 'notebook:page': return one('page', p.id, 'updated', n(p.notebook_id) ? { notebook_id: n(p.notebook_id) } : {});
    case 'notebook:changed':
      if (n(p.deleted_page)) return one('page', p.deleted_page, 'deleted', { notebook_id: n(p.id) });
      return one('notebook', p.id, p.deleted ? 'deleted' : 'updated');
    case 'notification': return one('inbox', p.id, 'new', n(p.task_id) ? { task_id: n(p.task_id) } : {});
    default: return [];
  }
}

function record(teamId, userId, changes) {
  if (!changes.length) return;
  const list = lists.get(key(teamId, userId)) || { entries: [], dropped: 0 };
  const at = new Date().toISOString();
  const added = changes.map((c) => ({ seq: ++seq, at, ...c }));
  list.entries.push(...added);
  while (list.entries.length > KEEP) list.dropped = list.entries.shift().seq;
  lists.set(key(teamId, userId), list);
  for (const fn of watchers) { try { fn(teamId, userId, added); } catch (e) { console.error('MCP sync watcher failed:', e.message); } }
}

/** A team-wide event (tasks, events, comments): kept once for the team while anyone there uses an assistant. */
export function onTeamChange(type, payload, teamId) {
  const changes = translate(type, payload);
  if (changes.length && teamActive(Number(teamId))) record(Number(teamId), 0, changes);
}

/** An event for one person (their chats, pages, notifications): kept only for them, only while their assistant is in use. */
export function onUserChange(userId, type, payload, teamId) {
  const changes = translate(type, payload);
  if (changes.length && isActive(Number(teamId), Number(userId))) record(Number(teamId), Number(userId), changes);
}

export const cursorFor = (s = seq) => `${BOOT}.${s}`;
export const latestCursor = () => cursorFor(seq);

/**
 * What changed for this person in this team after a cursor, oldest first.
 * `reset` means the cursor is from before a restart or too old: start again from the lists.
 */
export function changesSince(teamId, userId, cursor, max = 200) {
  let after = 0;
  if (cursor) {
    const [boot, s] = String(cursor).split('.');
    if (boot !== BOOT || !/^\d+$/.test(s || '')) return { reset: true, changes: [], cursor: latestCursor() };
    after = Number(s);
  }
  const team = lists.get(key(teamId, 0)) || { entries: [], dropped: 0 };
  const mine = lists.get(key(teamId, userId)) || { entries: [], dropped: 0 };
  if (cursor && (after < team.dropped || after < mine.dropped)) return { reset: true, changes: [], cursor: latestCursor() };
  const all = [...team.entries, ...mine.entries].filter((e) => e.seq > after).sort((a, b) => a.seq - b.seq);
  const page = all.slice(0, max);
  return { reset: false, changes: page, more: all.length > page.length, cursor: page.length ? cursorFor(page[page.length - 1].seq) : (cursor ? cursorFor(after) : latestCursor()) };
}

/** Follow new changes as they happen. Returns a function that stops following. */
export function watch(fn) {
  watchers.add(fn);
  return () => watchers.delete(fn);
}

/** Wait (up to ms) for a change for this person, or until the signal aborts. Resolves true if one came. */
export function waitForChange(teamId, userId, ms, signal) {
  return new Promise((resolve) => {
    let stop = () => {};
    const done = (v) => { stop(); clearTimeout(t); signal?.removeEventListener?.('abort', onAbort); resolve(v); };
    const onAbort = () => done(false);
    const t = setTimeout(() => done(false), ms);
    t.unref?.();
    stop = watch((t2, u) => { if (t2 === teamId && (u === 0 || u === userId)) done(true); });
    signal?.addEventListener?.('abort', onAbort, { once: true });
  });
}

/** Tests only. */
export function _resetSync() { lists.clear(); active.clear(); watchers.clear(); }

/** The MCP resources a change touches, for resource subscriptions. */
export function urisFor(teamId, change) {
  const b = `agram://team/${teamId}`;
  switch (change.kind) {
    case 'task': return [`${b}/task/${change.id}`, `${b}/my-day`];
    case 'chat': return [`${b}/chat/${change.id}`];
    case 'page': return [`${b}/page/${change.id}`];
    case 'event': return [`${b}/event/${change.id}`];
    case 'inbox': return [`${b}/inbox`];
    default: return [];
  }
}

/** agram://team/7/task/12 → { team_id: 7, kind: 'task', id: 12 }; anything else → null. */
export function parseUri(uri) {
  const m = /^agram:\/\/team\/(\d{1,12})\/(my-day|inbox|task|chat|page|event)(?:\/(\d{1,12}))?$/.exec(String(uri || ''));
  if (!m) return null;
  const needsId = !['my-day', 'inbox'].includes(m[2]);
  if (needsId !== !!m[3]) return null;
  return { team_id: Number(m[1]), kind: m[2], ...(m[3] ? { id: Number(m[3]) } : {}) };
}
