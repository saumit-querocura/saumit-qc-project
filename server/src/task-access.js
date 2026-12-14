// Who can see a task.
//
//   team      everyone in the workspace (the default, as before)
//   private   only the person who made it
//   assigned  only the person who made it, the people it is assigned to, and whoever assigned them
//
// Admins and managers follow the same rule: a private task is private from them too. The one
// exception is a full backup an admin downloads (Settings → Backups), which has to hold every
// row to be able to restore the workspace.
//
// Every place that reads tasks for a person goes through visibleSql() or canSeeTask(), and live
// updates, notifications, webhooks and workflows go through audienceOf(). Subtasks take their
// parent's visibility, so a private task's subtasks are private too.
import { db } from './db.js';

export const VISIBILITIES = ['team', 'private', 'assigned'];
export const RESTRICTED = new Set(['private', 'assigned']);

const uidOf = (userId) => {
  const n = Number(userId);
  return Number.isSafeInteger(n) && n > 0 ? n : -1;
};

/**
 * A SQL condition that is true for the tasks this person can see. `alias` is the tasks table's
 * name or alias in the query. The person's id is checked to be a whole number and written into
 * the SQL, so it adds no parameters and can be dropped into any existing query.
 */
export function visibleSql(alias = 't', userId) {
  const a = /^[A-Za-z_][A-Za-z0-9_]*$/.test(alias) ? alias : 't';
  const u = uidOf(userId);
  return `(COALESCE(${a}.visibility, 'team') = 'team' OR ${a}.creator_id = ${u} OR (${a}.visibility = 'assigned' AND EXISTS (SELECT 1 FROM task_assignees vis_a WHERE vis_a.task_id = ${a}.id AND (vis_a.user_id = ${u} OR vis_a.assigned_by = ${u}))))`;
}

/** The same rule for a task that may be missing: a task_id column that is NULL counts as visible. */
export function visibleOrNoTaskSql(alias, userId) {
  const a = /^[A-Za-z_][A-Za-z0-9_]*$/.test(alias) ? alias : 't';
  return `(${a}.id IS NULL OR ${visibleSql(a, userId)})`;
}

/** Can this person see this task? Takes an id or a task row. Missing tasks are not visible. */
export function canSeeTask(task, userId) {
  const row = typeof task === 'object' && task ? task : db.prepare('SELECT id, creator_id, visibility FROM tasks WHERE id = ?').get(Number(task));
  if (!row) return false;
  const visibility = row.visibility || 'team';
  if (visibility === 'team') return true;
  const u = uidOf(userId);
  if (row.creator_id === u) return true;
  if (visibility !== 'assigned') return false;
  return !!db.prepare('SELECT 1 FROM task_assignees WHERE task_id = ? AND (user_id = ? OR assigned_by = ?)').get(row.id, u, u);
}

/**
 * Everyone who can see a restricted task, or null for a task the whole team can see
 * (and for a task that no longer exists, whose callers pass the audience themselves).
 */
export function taskAudience(taskId) {
  const row = db.prepare('SELECT id, creator_id, visibility FROM tasks WHERE id = ?').get(Number(taskId));
  if (!row || !RESTRICTED.has(row.visibility || 'team')) return null;
  const ids = new Set(row.creator_id ? [row.creator_id] : []);
  if (row.visibility === 'assigned') {
    for (const a of db.prepare('SELECT user_id, assigned_by FROM task_assignees WHERE task_id = ?').all(row.id)) {
      ids.add(a.user_id);
      if (a.assigned_by) ids.add(a.assigned_by);
    }
  }
  return [...ids];
}

/** Keep only the people who can see this task. */
export function onlyThoseWhoSee(taskId, userIds) {
  const audience = taskAudience(taskId);
  if (!audience) return userIds;
  const set = new Set(audience);
  return userIds.filter((u) => set.has(Number(u)));
}

const TASK_ID_OF = {
  'task:created': (p) => p?.id,
  'task:updated': (p) => p?.id,
  'task:deleted': (p) => p?.id,
  activity: (p) => p?.task_id,
  'comment:created': (p) => p?.task_id,
  'comment:deleted': (p) => p?.task_id,
};

/**
 * Who a live event may reach: null means the whole team; a list means only those people
 * (no team webhooks or team workflows). Used by realtime.broadcast for every event.
 */
export function audienceOf(type, payload) {
  const pick = TASK_ID_OF[type];
  if (!pick) return null;
  if (Array.isArray(payload?.audience)) return payload.audience;
  if (payload && 'visibility' in payload && !RESTRICTED.has(payload.visibility || 'team')) return null;
  const id = Number(pick(payload));
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  return taskAudience(id);
}

/** An error the API shows to the person as it is (400 by default). */
export function accessError(message, status = 400, reason = 'task_visibility') {
  return Object.assign(new Error(message), { status, expose: true, reason });
}

export const PRIVATE_ASSIGN_MESSAGE = 'A private task can only be assigned to you. To share it with the people you assign, choose “Only me and the people assigned”';

/** Check a visibility change. Returns an error message, or null when it is allowed. */
export function visibilityIssue(next, { task, user, assigneeIds }) {
  if (!VISIBILITIES.includes(next)) return 'Choose who can see this task: the team, only you, or you and the people assigned';
  if (task && task.creator_id !== user.id && next !== (task.visibility || 'team')) return 'Only the person who made this task can change who sees it';
  if (task?.parent_id && next !== (db.prepare('SELECT visibility FROM tasks WHERE id = ?').get(task.parent_id)?.visibility || 'team')) {
    return 'A subtask follows its main task. Change who sees the main task instead';
  }
  if (next === 'private' && (assigneeIds || []).some((u) => Number(u) !== user.id && Number(u) !== task?.creator_id)) {
    return PRIVATE_ASSIGN_MESSAGE;
  }
  return null;
}

/**
 * After a task became more private: take it out of other people's My Day, reminders and inbox,
 * so nothing about it stays in front of people who can no longer open it.
 */
export function forgetForOthers(taskId) {
  const audience = taskAudience(taskId);
  if (!audience) return;
  const keep = audience.length ? audience.join(',') : '-1';
  // The ids come from the database as whole numbers.
  for (const table of ['my_day', 'reminders', 'notifications']) {
    try { db.prepare(`DELETE FROM ${table} WHERE task_id = ? AND user_id NOT IN (${keep})`).run(Number(taskId)); } catch { /* older databases may lack a table */ }
  }
}
