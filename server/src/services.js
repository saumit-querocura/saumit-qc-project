import { db, now } from './db.js';
import { broadcast, sendToUser } from './realtime.js';
import { currentTeam } from './db.js';
import { pushToUser } from './push.js';
import { assertDelegation } from './plans.js';
import { taskRisk } from './risk.js';
import { canSeeTask, onlyThoseWhoSee, visibleSql, accessError, PRIVATE_ASSIGN_MESSAGE } from './task-access.js';

const placeholders = (n) => Array(n).fill('?').join(',');

/** Attach assignees, labels and progress counters to a list of task rows. */
export function hydrate(rows) {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const ph = placeholders(ids.length);
  const by = (list, key) => list.reduce((m, r) => ((m[r[key]] ||= []).push(r), m), {});

  const assignees = by(db.prepare(`SELECT task_id, user_id, state, assigned_by, assigned_at, responded_at FROM task_assignees WHERE task_id IN (${ph}) ORDER BY assigned_at`).all(...ids), 'task_id');
  const labels = by(db.prepare(`SELECT task_id, label_id FROM task_labels WHERE task_id IN (${ph})`).all(...ids), 'task_id');
  const blockers = by(
    db.prepare(`SELECT d.task_id, d.blocked_by_id, t.status FROM task_dependencies d JOIN tasks t ON t.id = d.blocked_by_id WHERE d.task_id IN (${ph})`).all(...ids),
    'task_id'
  );
  const counts = (sql) => Object.fromEntries(db.prepare(sql.replace('$IDS', ph)).all(...ids).map((r) => [r.k, r]));
  const checklist = counts(`SELECT task_id k, COUNT(*) total, SUM(done) done FROM checklist_items WHERE task_id IN ($IDS) GROUP BY task_id`);
  const subtasks = counts(`SELECT parent_id k, COUNT(*) total, SUM(status = 'done') done FROM tasks WHERE parent_id IN ($IDS) GROUP BY parent_id`);
  const comments = counts(`SELECT task_id k, COUNT(*) total FROM comments WHERE task_id IN ($IDS) GROUP BY task_id`);
  const files = counts(`SELECT task_id k, COUNT(*) total FROM attachments WHERE task_id IN ($IDS) GROUP BY task_id`);
  const moves = counts(`SELECT task_id k, COUNT(*) total FROM activity WHERE type = 'deadline_changed' AND task_id IN ($IDS) GROUP BY task_id`);
  const time = counts(
    `SELECT task_id k, SUM((julianday(COALESCE(ended_at, strftime('%Y-%m-%dT%H:%M:%fZ','now'))) - julianday(started_at)) * 1440) minutes FROM time_entries WHERE task_id IN ($IDS) GROUP BY task_id`
  );

  return rows.map((t) => withRisk({
    ...t,
    assignee_ids: (assignees[t.id] || []).map((a) => a.user_id),
    due_reminders: (() => { try { return JSON.parse(t.due_reminders || '[]'); } catch { return []; } })(),
    assignments: (assignees[t.id] || []).map(({ task_id, ...a }) => a),
    label_ids: (labels[t.id] || []).map((l) => l.label_id),
    blocked_by: (blockers[t.id] || []).map((b) => ({ id: b.blocked_by_id, done: b.status === 'done' })),
    is_blocked: (blockers[t.id] || []).some((b) => b.status !== 'done'),
    checklist_total: checklist[t.id]?.total || 0,
    checklist_done: checklist[t.id]?.done || 0,
    subtask_total: subtasks[t.id]?.total || 0,
    subtask_done: subtasks[t.id]?.done || 0,
    comment_count: comments[t.id]?.total || 0,
    tracked_minutes: Math.round(time[t.id]?.minutes || 0),
    attachment_count: files[t.id]?.total || 0,
    deadline_changes: moves[t.id]?.total || 0,
    ...progressOf(t, checklist[t.id], subtasks[t.id]),
  }));
}

/** Derived schedule risk; completion and overdue stay distinct states. */
export function riskOf(t) { return taskRisk(t).risk; }
const withRisk = (t) => ({ ...t, ...taskRisk(t) });

const STATUS_PROGRESS = { backlog: 0, todo: 0, in_progress: 30, review: 85, done: 100 };
/**
 * How far along a task is, 0–100: done is 100; a percentage someone set by hand wins next;
 * otherwise the share of checklist items and subtasks finished; otherwise a rough figure from its status.
 */
export function progressOf(t, cl, st) {
  if (t.status === 'done') return { progress_pct: 100, progress_source: 'done' };
  if (t.progress !== null && t.progress !== undefined) return { progress_pct: t.progress, progress_source: 'manual' };
  const total = (cl?.total || 0) + (st?.total || 0);
  if (total) return { progress_pct: Math.round((((cl?.done || 0) + (st?.done || 0)) / total) * 100), progress_source: 'checklist' };
  return { progress_pct: STATUS_PROGRESS[t.status] ?? 0, progress_source: 'status' };
}

/** People who handed this task out: whoever assigned each assignee, and its creator. */
export function delegatorsOf(taskId) {
  const t = db.prepare('SELECT creator_id FROM tasks WHERE id = ?').get(taskId);
  const by = db.prepare('SELECT DISTINCT assigned_by FROM task_assignees WHERE task_id = ? AND assigned_by IS NOT NULL').all(taskId).map((r) => r.assigned_by);
  return [...new Set([...by, t?.creator_id].filter(Boolean))];
}

export function getTask(id) {
  const row = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
  return row ? hydrate([row])[0] : null;
}

/**
 * A task with everything around it, as `viewerId` sees it: a main task, subtask or linked task
 * they can't see is left out (its title would say what a private task is about).
 */
export function getTaskDetail(id, viewerId = null) {
  const task = getTask(id);
  if (!task) return null;
  if (viewerId != null && !canSeeTask(task, viewerId)) return null;
  const seen = viewerId == null ? '1' : visibleSql('t', viewerId);
  task.checklist = db.prepare('SELECT * FROM checklist_items WHERE task_id = ? ORDER BY position, id').all(id).map((c) => ({ ...c, done: !!c.done }));
  task.subtasks = hydrate(db.prepare(`SELECT * FROM tasks t WHERE t.parent_id = ? AND ${seen} ORDER BY t.position, t.id`).all(id));
  const reacts = {};
  for (const r of db.prepare('SELECT r.comment_id, r.emoji, r.user_id FROM comment_reactions r JOIN comments c ON c.id = r.comment_id WHERE c.task_id = ? ORDER BY r.rowid').all(id)) ((reacts[r.comment_id] ||= {})[r.emoji] ||= []).push(r.user_id);
  task.comments = db.prepare('SELECT * FROM comments WHERE task_id = ? ORDER BY created_at, id').all(id).map((c) => ({ ...c, reactions: reacts[c.id] || {} }));
  task.activity = db.prepare('SELECT * FROM activity WHERE task_id = ? ORDER BY created_at DESC, id DESC LIMIT 100').all(id).map((a) => ({ ...a, data: JSON.parse(a.data) }));
  task.blocking = db.prepare(`SELECT t.id, t.title, t.status FROM task_dependencies d JOIN tasks t ON t.id = d.task_id WHERE d.blocked_by_id = ? AND ${seen}`).all(id);
  // A blocker they can't see still blocks: it shows without its title.
  task.blocked_by_tasks = db.prepare(`SELECT t.id, CASE WHEN ${seen} THEN t.title ELSE NULL END title, t.status, CASE WHEN ${seen} THEN 0 ELSE 1 END hidden FROM task_dependencies d JOIN tasks t ON t.id = d.blocked_by_id WHERE d.task_id = ?`).all(id);
  task.time_entries = db.prepare('SELECT * FROM time_entries WHERE task_id = ? ORDER BY started_at DESC').all(id);
  task.parent = task.parent_id ? db.prepare(`SELECT t.id, t.title FROM tasks t WHERE t.id = ? AND ${seen}`).get(task.parent_id) || null : null;
  task.attachments = db.prepare('SELECT id, task_id, user_id, name, mime, size, created_at FROM attachments WHERE task_id = ? ORDER BY id DESC').all(id);
  task.deadline_history = task.activity.filter((a) => a.type === 'deadline_changed').map((a) => ({ id: a.id, user_id: a.user_id, at: a.created_at, ...a.data }));
  return task;
}

export function logActivity(taskId, userId, type, data = {}) {
  const info = db.prepare('INSERT INTO activity (task_id, user_id, type, data) VALUES (?, ?, ?, ?)').run(taskId, userId, type, JSON.stringify(data));
  const entry = { id: Number(info.lastInsertRowid), task_id: taskId, user_id: userId, type, data, created_at: now() };
  broadcast('activity', entry);
  return entry;
}

/** Create notifications for the given users (skipping the actor) and push them live. */
export function notify(userIds, { actorId, taskId, type, message, link = null }) {
  // Nobody hears about a task they can't open (a mention on a private task, say).
  const unique = (taskId ? onlyThoseWhoSee(taskId, [...new Set(userIds)]) : [...new Set(userIds)]).filter((u) => u && u !== actorId);
  const stmt = db.prepare('INSERT INTO notifications (user_id, actor_id, task_id, type, message, link) VALUES (?, ?, ?, ?, ?, ?)');
  for (const uid of unique) {
    const info = stmt.run(uid, actorId, taskId, type, message, link);
    // Tagged with the team, so a person looking at another team still gets the desktop notification.
    const team = currentTeam();
    sendToUser(uid, 'notification', {
      id: Number(info.lastInsertRowid), user_id: uid, actor_id: actorId, task_id: taskId, type, message, link, read: 0, created_at: now(),
      team_id: team?.id, team_name: team?.name,
    });
    // Not in Agram right now? A system notification on their phone or computer instead.
    const title = { assigned: 'New task for you', mention: 'You were mentioned', nudge: 'Friendly nudge', deadline: 'Deadline changed', reminder: 'Reminder', digest: 'Your morning brief', declined: 'Task declined', accepted: 'Task accepted', status: 'Task update', notebook: 'Shared with you', workflow: 'Workflow' }[type] || 'Agram';
    pushToUser(uid, { kind: type === 'reminder' ? 'reminder' : 'notification', ...(type === 'assigned' ? { event_type: 'assigned' } : {}), title: `${title} · ${team?.name || 'Agram'}`, body: message, team_id: team?.id, task_id: taskId, link, view: type === 'digest' ? 'digest' : 'inbox', tag: `n-${team?.id}-${Number(info.lastInsertRowid)}` });
  }
}

export function taskAudience(taskId) {
  const t = db.prepare('SELECT creator_id FROM tasks WHERE id = ?').get(taskId);
  const assignees = db.prepare('SELECT user_id FROM task_assignees WHERE task_id = ?').all(taskId).map((r) => r.user_id);
  return [...assignees, t?.creator_id].filter(Boolean);
}

export function setAssignees(taskId, userIds, actorId) {
  const before = db.prepare('SELECT user_id FROM task_assignees WHERE task_id = ?').all(taskId).map((r) => r.user_id);
  const next = [...new Set((userIds || []).map(Number))];
  assertDelegation(next, actorId, before);
  const task = db.prepare('SELECT creator_id, visibility FROM tasks WHERE id = ?').get(taskId);
  if (task?.visibility === 'private' && next.some((u) => u !== task.creator_id)) throw accessError(PRIVATE_ASSIGN_MESSAGE);
  const added = next.filter((u) => !before.includes(u));
  const removed = before.filter((u) => !next.includes(u));
  const del = db.prepare('DELETE FROM task_assignees WHERE task_id = ? AND user_id = ?');
  const ins = db.prepare('INSERT OR IGNORE INTO task_assignees (task_id, user_id, assigned_by, state, responded_at) VALUES (?, ?, ?, ?, ?)');
  removed.forEach((u) => del.run(taskId, u));
  // Assigning yourself needs no acceptance; assigning someone else waits for them to accept.
  added.forEach((u) => (u === actorId ? ins.run(taskId, u, actorId, 'accepted', new Date().toISOString()) : ins.run(taskId, u, actorId, 'pending', null)));
  return { added, removed };
}

export function setLabels(taskId, labelIds) {
  db.prepare('DELETE FROM task_labels WHERE task_id = ?').run(taskId);
  const ins = db.prepare('INSERT OR IGNORE INTO task_labels (task_id, label_id) VALUES (?, ?)');
  [...new Set((labelIds || []).map(Number))].forEach((l) => ins.run(taskId, l));
}

/** Would adding "taskId is blocked by blockerId" create a dependency cycle? */
export function createsCycle(taskId, blockerId) {
  // Walk everything blockerId depends on; if we reach taskId, it's a cycle.
  const seen = new Set();
  const stack = [blockerId];
  const q = db.prepare('SELECT blocked_by_id FROM task_dependencies WHERE task_id = ?');
  while (stack.length) {
    const cur = stack.pop();
    if (cur === taskId) return true;
    if (seen.has(cur)) continue;
    seen.add(cur);
    q.all(cur).forEach((r) => stack.push(r.blocked_by_id));
  }
  return false;
}

export function userName(id) {
  return db.prepare('SELECT name FROM users WHERE id = ?').get(id)?.name || 'Someone';
}

export const MENTION_RE = /@\[([^\]]+)\]\((\d+)\)/g;
export function extractMentions(text) {
  return [...String(text).matchAll(MENTION_RE)].map((m) => Number(m[2]));
}

export function addPeriod(dateStr, recurrence) {
  const d = new Date(dateStr + (dateStr.length === 10 ? 'T00:00:00Z' : ''));
  if (recurrence === 'daily') d.setUTCDate(d.getUTCDate() + 1);
  if (recurrence === 'weekly') d.setUTCDate(d.getUTCDate() + 7);
  if (recurrence === 'monthly') d.setUTCMonth(d.getUTCMonth() + 1);
  if (recurrence === 'quarterly') d.setUTCMonth(d.getUTCMonth() + 3);
  if (recurrence === 'yearly') d.setUTCFullYear(d.getUTCFullYear() + 1);
  return d.toISOString().slice(0, 10);
}

export function broadcastTask(id) {
  const t = getTask(id);
  if (t) broadcast('task:updated', t);
  return t;
}

/**
 * Record a security event for the team's admins (Settings → Audit log). Kept for a year.
 * `req` gives who and from where (the end of the address is hidden).
 */
export function audit(req, action, detail = {}) {
  try {
    const ip = String(req?.ip || '').replace(/^::ffff:/, '').replace(/^(\d+\.\d+\.\d+)\.\d+$/, '$1.x');
    db.prepare('INSERT INTO audit_log (actor_id, actor_name, action, detail, ip) VALUES (?, ?, ?, ?, ?)').run(req?.user?.id ?? req?.account?.id ?? null, req?.user?.name ?? req?.account?.name ?? null, action, JSON.stringify(detail).slice(0, 2000), ip);
    if (Math.random() < 0.02) db.prepare("DELETE FROM audit_log WHERE at < strftime('%Y-%m-%dT%H:%M:%fZ','now','-365 days')").run();
  } catch (e) { console.error('audit', e.message); }
}
