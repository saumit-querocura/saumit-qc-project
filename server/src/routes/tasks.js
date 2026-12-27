import { Router } from 'express';
import { db, now, tx, localDay, purgeWal, setTeamNext, currentTeamId } from '../db.js';
import { broadcast } from '../realtime.js';
import { allowedDelegates, assertDelegation, workspacePlan } from '../plans.js';
import { awardTaskCompletion, awardTeamPlayer, awardDailyPlan, recordPausedCompletion, recordPausedFocus } from '../journey.js';
import { sweepFiles } from './collab.js';
import { applyTaskWorkflow } from '../task-workflow.js';
import { nextWeeklyRepeat, validWeekInterval } from '../task-repeat.js';
import {
  hydrate, getTask, getTaskDetail, logActivity, notify, taskAudience, setAssignees, setLabels,
  createsCycle, userName, extractMentions, addPeriod, broadcastTask, delegatorsOf,
} from '../services.js';
import {
  VISIBILITIES, visibleSql, canSeeTask, visibilityIssue, forgetForOthers, taskAudience as whoCanSee,
} from '../task-access.js';

const r = Router();

const STATUSES = ['backlog', 'todo', 'in_progress', 'review', 'done'];
const PRIORITIES = ['low', 'medium', 'high', 'urgent'];
const STATUS_LABEL = { backlog: 'Backlog', todo: 'To do', in_progress: 'In progress', review: 'In review', done: 'Done' };
const EDITABLE = ['archived_at', 'title', 'description', 'status', 'priority', 'project_id', 'parent_id', 'start_date', 'due_date', 'estimate_hours', 'recurrence', 'repeat_weeks', 'position', 'progress', 'start_time', 'due_time', 'due_reminders'];
/** Reminders before the deadline that people can switch on, in minutes before it. */
export const DUE_REMINDERS = [240, 60, 30, 5];
const cleanReminders = (v) => JSON.stringify([...new Set(v.map(Number))].sort((a, b) => b - a));
/** The reminder check runs again soon, so changes to deadlines and reminders take effect at once. */
const remindersMayHaveChanged = (b) => { if (['due_date', 'due_time', 'due_reminders', 'status'].some((k) => k in b)) setTeamNext('reminder', currentTeamId(), 0); };

function bad(res, msg, code = 400) {
  return res.status(code).json({ error: msg });
}

function validate(body, partial) {
  if (!partial || 'title' in body) {
    if (!body.title || !String(body.title).trim()) return 'A task needs a title';
    if (String(body.title).length > 300) return 'Title is too long';
  }
  if ('assignee_ids' in body && !Array.isArray(body.assignee_ids)) return 'Choose a list of assignees';
  if ('visibility' in body && !VISIBILITIES.includes(body.visibility)) return 'Choose who can see this task: the team, only you, or you and the people assigned';
  if ('status' in body && !STATUSES.includes(body.status)) return 'Unknown status';
  if ('priority' in body && !PRIORITIES.includes(body.priority)) return 'Unknown priority';
  if ('recurrence' in body && body.recurrence && !['daily', 'weekly', 'monthly', 'quarterly', 'yearly'].includes(body.recurrence)) return 'Unknown repeat option';
  if (body.repeat_weeks != null && !validWeekInterval(body.repeat_weeks)) return 'Choose a whole interval from 2 to 52 weeks';
  if (body.repeat_weeks != null && body.recurrence) return 'Choose either an interval or a basic repeat';

  for (const k of ['due_date', 'start_date']) {
    if (body[k] && !/^\d{4}-\d{2}-\d{2}$/.test(body[k])) return `Invalid ${k.replace('_', ' ')}`;
  }
  for (const k of ['start_time', 'due_time']) {
    if (body[k] && !/^([01]\d|2[0-3]):[0-5]\d$/.test(body[k])) return `Invalid ${k.replace('_', ' ')}`;
  }
  const sd = body.start_date, dd = body.due_date;
  if (sd && dd && (sd > dd || (sd === dd && body.start_time && body.due_time && body.start_time >= body.due_time))) return 'The end has to be after the start';
  if ('progress' in body && body.progress !== null && !(Number.isInteger(body.progress) && body.progress >= 0 && body.progress <= 100)) return 'Progress must be a whole number from 0 to 100';
  if ('due_reason' in body && String(body.due_reason || '').length > 500) return 'Keep the reason under 500 characters';
  if ('due_reminders' in body && !(Array.isArray(body.due_reminders) && body.due_reminders.length <= DUE_REMINDERS.length && body.due_reminders.every((m) => DUE_REMINDERS.includes(Number(m))))) return 'Choose reminders from 4 hours, 1 hour, 30 minutes or 5 minutes before the deadline';
  return null;
}

// Settings updates opt into one repeat mode atomically. Leaving the old column
// null prevents an older server from silently turning the interval into weekly repeats.
function normalizeRepeat(body) {
  if (body.repeat_weeks != null) body.recurrence = null;
  else if ('recurrence' in body) body.repeat_weeks = null;
}

function repeatIssue(body, before = {}) {
  if (body.repeat_weeks != null && !workspacePlan().capabilities.advanced_repeat) {
    return { error: 'Custom intervals require Personal Premium, verified Student, or Teams Pro and above.', code: 403 };
  }
  const active = { ...before, ...body };
  const scheduleEdited = ['repeat_weeks', 'start_date', 'due_date'].some(key => key in body);
  if (active.repeat_weeks != null && scheduleEdited && !nextWeeklyRepeat(active, localDay())) {
    return { error: 'Choose valid start and due dates that the repeating task can continue from.', code: 400 };
  }
  return null;
}

// A task someone can't see doesn't exist for them: every /:id route answers "not found".
r.param('id', (req, res, next, raw) => {
  const id = Number(raw);
  if (!Number.isSafeInteger(id) || id <= 0 || !canSeeTask(id, req.user.id)) return bad(res, 'Task not found', 404);
  next();
});

// ---- list -----------------------------------------------------------------
r.get('/declined', (req, res) => {
  const rows = db.prepare(`SELECT a.id, a.task_id, a.user_id, a.data, a.created_at, t.title, u.name AS person FROM activity a JOIN tasks t ON t.id = a.task_id LEFT JOIN users u ON u.id = a.user_id WHERE a.type = 'declined' AND ${visibleSql('t', req.user.id)} ORDER BY a.created_at DESC LIMIT 1000`).all();
  res.json(rows.map((row) => ({ ...row, reason: JSON.parse(row.data || '{}').reason || '' })));
});
r.get('/', (req, res) => {
  const { status, assignee, project, label, q, parent, mine, due_from, due_to, include_done, archived } = req.query;
  const where = [archived === '1' ? 't.archived_at IS NOT NULL' : 't.archived_at IS NULL', visibleSql('t', req.user.id)];
  if (['team', 'private', 'assigned'].includes(req.query.visibility)) where.push(`t.visibility = '${req.query.visibility}'`);
  if (archived !== '1') where.push('(t.parent_id IS NULL OR EXISTS (SELECT 1 FROM tasks parent WHERE parent.id = t.parent_id AND parent.archived_at IS NULL))');
  const args = [];
  if (parent === 'any') { /* include subtasks */ } else if (parent) { where.push('t.parent_id = ?'); args.push(Number(parent)); } else where.push('t.parent_id IS NULL');
  if (status) { const s = String(status).split(','); where.push(`t.status IN (${s.map(() => '?').join(',')})`); args.push(...s); }
  if (include_done === '0') where.push("t.status <> 'done'");
  if (project === 'none') where.push('t.project_id IS NULL');
  else if (project) { where.push('t.project_id = ?'); args.push(Number(project)); }
  if (assignee === 'none') where.push('NOT EXISTS (SELECT 1 FROM task_assignees a WHERE a.task_id = t.id)');
  else if (assignee || mine) { where.push('EXISTS (SELECT 1 FROM task_assignees a WHERE a.task_id = t.id AND a.user_id = ?)'); args.push(mine ? req.user.id : Number(assignee)); }
  if (label) { where.push('EXISTS (SELECT 1 FROM task_labels l WHERE l.task_id = t.id AND l.label_id = ?)'); args.push(Number(label)); }
  if (q) { where.push('(t.title LIKE ? OR t.description LIKE ? OR CAST(t.id AS TEXT) = ?)'); args.push(`%${q}%`, `%${q}%`, String(q).replace('#', '')); }
  if (due_from) { where.push('t.due_date >= ?'); args.push(due_from); }
  if (due_to) { where.push('t.due_date <= ?'); args.push(due_to); }
  const sql = `SELECT t.* FROM tasks t ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY t.position, t.id LIMIT 10000`;
  res.json(hydrate(db.prepare(sql).all(...args)));
});

// ---- create ---------------------------------------------------------------
/** Post an optional hand-over note as a comment that @mentions the new assignees. */
function postAssignNote(taskId, user, note, userIds) {
  const text = String(note || '').trim().slice(0, 2000);
  if (!text || !userIds.length) return;
  const names = db.prepare(`SELECT id, name FROM users WHERE id IN (${userIds.map(() => '?').join(',')})`).all(...userIds);
  const body = `${names.map((u) => `@[${u.name}](${u.id})`).join(' ')} ${text}`;
  const info = db.prepare('INSERT INTO comments (task_id, user_id, body) VALUES (?, ?, ?)').run(taskId, user.id, body);
  broadcast('comment:created', db.prepare('SELECT * FROM comments WHERE id = ?').get(Number(info.lastInsertRowid)));
}

/**
 * Create a task as this person: the same checks, notifications and live updates as the app.
 * Returns { task, existing }. Throws an Error with .status for a request that isn't valid.
 * Used by the route below and by workflows.
 */
export function createTaskAs(user, b) {
  const fail = (message, status = 400) => Object.assign(new Error(message), { status });
  const err = validate(b, false);
  if (err) throw fail(err);
  // Idempotency: a retried request with the same client_key returns the task created the first time.
  const clientKey = b.client_key ? String(b.client_key).slice(0, 80) : null;
  if (clientKey) {
    const existing = db.prepare('SELECT id FROM tasks WHERE client_key = ?').get(clientKey);
    if (existing && canSeeTask(existing.id, user.id)) return { task: getTask(existing.id), existing: true };
    if (existing) throw fail('That request was already used. Try again');
  }
  normalizeRepeat(b);
  const issue = repeatIssue(b);
  if (issue) throw fail(issue.error, issue.code);
  // Who sees it: a subtask follows its main task; otherwise the team unless the maker chose otherwise.
  let visibility = b.visibility || 'team';
  if (b.parent_id) {
    const parent = db.prepare('SELECT id, creator_id, visibility FROM tasks WHERE id = ?').get(Number(b.parent_id));
    if (!parent || !canSeeTask(parent, user.id)) throw fail('Task not found', 404);
    visibility = parent.visibility || 'team';
  }
  const visErr = visibilityIssue(visibility, { task: null, user, assigneeIds: b.assignee_ids || [] });
  if (visErr) throw fail(visErr);
  const status = b.status || 'todo';
  const maxPos = db.prepare('SELECT COALESCE(MAX(position), 0) p FROM tasks WHERE status = ?').get(status).p;
  const id = tx(() => {
    const info = db.prepare(`INSERT INTO tasks (title, description, status, priority, project_id, parent_id, creator_id, start_date, due_date, estimate_hours, recurrence, position, completed_at, client_key, repeat_weeks, visibility)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      String(b.title).trim(), b.description || '', status, b.priority || 'medium', b.project_id || null, b.parent_id || null,
      user.id, b.start_date || null, b.due_date || null, b.estimate_hours ?? null, b.recurrence || null, maxPos + 1024,
      status === 'done' ? now() : null, clientKey, b.repeat_weeks ?? null, visibility
    );
    const id = Number(info.lastInsertRowid);
    if (status === 'done') recordPausedCompletion(id);
    if (b.start_time || b.due_time) db.prepare('UPDATE tasks SET start_time = ?, due_time = ? WHERE id = ?').run(b.start_time || null, b.due_time || null, id);
    if (b.due_reminders?.length) db.prepare('UPDATE tasks SET due_reminders = ? WHERE id = ?').run(cleanReminders(b.due_reminders), id);
    const { added } = setAssignees(id, b.assignee_ids || [], user.id);
    setLabels(id, b.label_ids || []);
    (b.checklist || []).forEach((text, i) => db.prepare('INSERT INTO checklist_items (task_id, text, position) VALUES (?, ?, ?)').run(id, text, i));
    logActivity(id, user.id, 'created', { title: b.title });
    if (added.length) {
      awardTeamPlayer(user.id, added);
      logActivity(id, user.id, 'assigned', { user_ids: added });
      notify(added, { actorId: user.id, taskId: id, type: 'assigned', message: `${user.name} assigned you “${b.title}”${b.assign_note ? `: “${String(b.assign_note).trim().slice(0, 80)}”` : ''}` });
      postAssignNote(id, user, b.assign_note, added.filter((u) => u !== user.id));
    }
    return id;
  });
  const task = getTask(id);
  broadcast('task:created', task);
  if (task.parent_id) broadcastTask(task.parent_id);
  remindersMayHaveChanged(b);
  return { task, existing: false };
}

r.post('/', (req, res) => {
  try {
    const { task, existing } = createTaskAs(req.user, req.body || {});
    res.status(existing ? 200 : 201).json(task);
  } catch (e) {
    if (e.status) return bad(res, e.message, e.status);
    throw e;
  }
});

// ---- bulk -----------------------------------------------------------------
r.post('/bulk', (req, res) => {
  const { changes = {}, action } = req.body || {};
  if (!Array.isArray(req.body?.ids) || !req.body.ids.length) return bad(res, 'No tasks selected');
  // Only tasks this person can see: the rest are left alone, as if they weren't asked for.
  const ids = req.body.ids.map(Number).filter((id) => Number.isSafeInteger(id) && id > 0 && canSeeTask(id, req.user.id));
  if (!ids.length) return bad(res, 'Task not found', 404);
  if (action === 'delete') {
    if (!['admin', 'manager'].includes(req.user.role)) return bad(res, 'Only admins and managers can bulk delete', 403);
    const gone = ids.flatMap((id) => [id, ...db.prepare('SELECT id FROM tasks WHERE parent_id = ?').all(id).map((x) => x.id)]).map((id) => ({ id, audience: whoCanSee(id) }));
    tx(() => ids.forEach((id) => db.prepare('DELETE FROM tasks WHERE id = ?').run(Number(id))));
    purgeWal();
    sweepFiles();
    gone.forEach(({ id, audience }) => broadcast('task:deleted', audience ? { id, audience } : { id }));
    return res.json({ ok: true });
  }
  if ('archived_at' in changes) changes.archived_at = changes.archived_at ? now() : null;
  const err = validate(changes, true);
  if (err) return bad(res, err);
  if ('due_reminders' in changes) changes.due_reminders = cleanReminders(changes.due_reminders);
  if (changes.assignee_ids) {
    const before = db.prepare('SELECT user_id FROM task_assignees WHERE task_id = ?');
    for (const id of ids) assertDelegation(changes.assignee_ids, req.user.id, before.all(Number(id)).map(x => x.user_id));
  }
  normalizeRepeat(changes);
  // Validate repeat schedule for every target before any writes (bulk otherwise
  // skips failed tasks; a plan denial should not look like a successful update).
  const getBefore = db.prepare('SELECT * FROM tasks WHERE id = ?');
  for (const id of ids) {
    const before = getBefore.get(Number(id));
    if (!before) continue;
    const issue = repeatIssue(changes, before);
    if (issue) return bad(res, issue.error, issue.code);
  }
  const results = ids.map((id) => applyPatch(Number(id), changes, req.user)).filter((x) => !x.error);
  remindersMayHaveChanged(changes);
  res.json(results.map((x) => x.task));
});

// ---- detail ---------------------------------------------------------------
r.get('/:id', (req, res) => {
  const t = getTaskDetail(Number(req.params.id), req.user.id);
  if (!t) return bad(res, 'Task not found', 404);
  res.json(t);
});

export function applyPatch(id, b, user) {
  const before = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
  if (!before) return { error: 'Task not found', code: 404 };
  const issue = repeatIssue(b, before);
  if (issue) return issue;
  const priorRisk = b.status === 'done' && before.status !== 'done' ? getTask(id)?.risk_score || 0 : 0;

  if (b.status === 'done' && before.status !== 'done') {
    const open = db.prepare(`SELECT t.id, t.title, t.creator_id, t.visibility FROM task_dependencies d JOIN tasks t ON t.id = d.blocked_by_id WHERE d.task_id = ? AND t.status <> 'done'`).all(id);
    if (open.length) return { error: canSeeTask(open[0], user.id) ? `Blocked by #${open[0].id} “${open[0].title}”. Finish it first.` : 'Blocked by a task you can’t see. Ask whoever made this task about it.', code: 409 };
  }
  if (b.parent_id && Number(b.parent_id) === id) return { error: 'A task cannot be its own parent' };
  // Who sees it: only its maker changes that, and a subtask always follows its main task.
  let visibility = null;
  if (b.parent_id && Number(b.parent_id) !== before.parent_id) {
    const parent = db.prepare('SELECT id, creator_id, visibility FROM tasks WHERE id = ?').get(Number(b.parent_id));
    if (!parent || !canSeeTask(parent, user.id)) return { error: 'Task not found', code: 404 };
    if ((parent.visibility || 'team') !== (before.visibility || 'team')) {
      if (before.creator_id !== user.id) return { error: 'Only the person who made this task can move it under a task with different viewers', code: 403 };
      visibility = parent.visibility || 'team';
    }
  }
  if ('visibility' in b && b.visibility !== (before.visibility || 'team')) {
    const assigneeIds = 'assignee_ids' in b ? b.assignee_ids : db.prepare('SELECT user_id FROM task_assignees WHERE task_id = ?').all(id).map((x) => x.user_id);
    const err = visibilityIssue(b.visibility, { task: { ...before, parent_id: 'parent_id' in b ? b.parent_id : before.parent_id }, user, assigneeIds });
    if (err) return { error: err, code: before.creator_id !== user.id ? 403 : 400 };
    visibility = b.visibility;
  }
  const audienceBefore = visibility ? whoCanSee(id) : null;

  let spawned = null, withdrawn = null;
  tx(() => {
    if (visibility) {
      // The task and everything under it, so a private task's subtasks stay private too.
      db.prepare(`WITH RECURSIVE tree(id) AS (SELECT ? UNION SELECT t.id FROM tasks t JOIN tree ON t.parent_id = tree.id)
        UPDATE tasks SET visibility = ?, updated_at = ? WHERE id IN (SELECT id FROM tree)`).run(id, visibility, now());
      logActivity(id, user.id, 'visibility', { from: before.visibility || 'team', to: visibility });
    }
    const sets = [];
    const args = [];
    for (const k of EDITABLE) {
      if (k in b) { sets.push(`${k} = ?`); args.push(b[k] === '' ? null : b[k]); }
    }
    if ('status' in b && b.status !== before.status) {
      sets.push('completed_at = ?');
      args.push(b.status === 'done' ? now() : null);
    }
    if (sets.length) {
      sets.push('updated_at = ?');
      args.push(now(), id);
      db.prepare(`UPDATE tasks SET ${sets.join(', ')} WHERE id = ?`).run(...args);
    }

    // activity for meaningful field changes
    // A moved deadline is recorded with its reason, and whoever handed the task out is told.
    if ('due_date' in b && (b.due_date || null) !== (before.due_date || null)) {
      const reason = String(b.due_reason || '').trim().slice(0, 500);
      const from = before.due_date || null, to = b.due_date || null;
      logActivity(id, user.id, 'deadline_changed', { from, to, reason, later: !!(from && to && to > from) });
      const fmt = (d) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : 'no date');
      if (from) {
        const verb = !to ? 'removed the deadline of' : to > from ? 'extended the deadline of' : 'brought forward the deadline of';
        notify(delegatorsOf(id), {
          actorId: user.id, taskId: id, type: 'deadline',
          message: `${user.name} ${verb} “${b.title || before.title}”: ${fmt(from)} → ${fmt(to)}${reason ? `. Reason: “${reason}”` : ' (no reason given)'}`,
        });
      }
    }
    if ('progress' in b && (b.progress ?? null) !== (before.progress ?? null)) {
      logActivity(id, user.id, 'progress', { from: before.progress, to: b.progress });
    }
    for (const k of ['title', 'status', 'priority', 'project_id', 'estimate_hours', 'recurrence', 'repeat_weeks', 'description']) {
      if (k in b && (b[k] ?? null) !== (before[k] ?? null) && !(b[k] === '' && before[k] == null)) {
        logActivity(id, user.id, 'changed', { field: k, from: k === 'description' ? undefined : before[k], to: k === 'description' ? undefined : b[k] });
      }
    }

    if ('assignee_ids' in b) {
      const { added, removed } = setAssignees(id, b.assignee_ids, user.id);
      const title = b.title || before.title;
      if (added.length) {
        awardTeamPlayer(user.id, added);
        logActivity(id, user.id, 'assigned', { user_ids: added });
        notify(added, { actorId: user.id, taskId: id, type: 'assigned', message: `${user.name} assigned you “${title}”${b.assign_note ? `: “${String(b.assign_note).trim().slice(0, 80)}”` : ''}` });
        postAssignNote(id, user, b.assign_note, added.filter((u) => u !== user.id));
      }
      if (removed.length) logActivity(id, user.id, 'unassigned', { user_ids: removed });
    }
    if ('label_ids' in b) setLabels(id, b.label_ids);

    // Undoing "done" on a repeating task takes back the next copy, unless someone has already touched it
    if (b.undo_next && before.status === 'done' && 'status' in b && b.status !== 'done') {
      const next = db.prepare("SELECT * FROM tasks WHERE id = ? AND status = 'todo' AND archived_at IS NULL").get(Number(b.undo_next));
      const log = next ? db.prepare('SELECT type, data FROM activity WHERE task_id = ?').all(next.id) : [];
      const mine = log.some((a) => a.type === 'created' && JSON.parse(a.data || '{}').recurring_from === id);
      const touched = log.some((a) => !['created', 'assigned'].includes(a.type)) || db.prepare('SELECT 1 FROM comments WHERE task_id = ?').get(next?.id ?? 0);
      if (mine && !touched) {
        withdrawn = { id: next.id, audience: whoCanSee(next.id) };
        db.prepare('UPDATE tasks SET recurrence = ?, repeat_weeks = ? WHERE id = ?').run(next.recurrence, next.repeat_weeks, id);
        db.prepare('DELETE FROM tasks WHERE id = ?').run(next.id);
      }
    }

    if ('status' in b && b.status !== before.status) {
      const title = b.title || before.title;
      notify(taskAudience(id), {
        actorId: user.id, taskId: id, type: 'status',
        message: `${user.name} moved “${title}” to ${STATUS_LABEL[b.status]}`,
      });
      // Unblock notifications
      if (b.status === 'done') {
        awardTaskCompletion(before, user.id, priorRisk);
        awardDailyPlan(id);
        const dependents = db.prepare('SELECT task_id FROM task_dependencies WHERE blocked_by_id = ?').all(id).map((d) => d.task_id);
        for (const dep of dependents) {
          const stillBlocked = db.prepare(`SELECT 1 FROM task_dependencies d JOIN tasks t ON t.id = d.blocked_by_id WHERE d.task_id = ? AND t.status <> 'done'`).get(dep);
          if (!stillBlocked) {
            const dt = db.prepare('SELECT title FROM tasks WHERE id = ?').get(dep);
            notify(taskAudience(dep), { actorId: user.id, taskId: dep, type: 'unblocked', message: `“${dt.title}” is unblocked and ready to start` });
          }
        }
        // Recurring task: spawn the next occurrence
        const cur = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
        let nextDates = null;
        if (cur.repeat_weeks != null) {
          const allowed = workspacePlan().capabilities.advanced_repeat;
          nextDates = allowed ? nextWeeklyRepeat(cur, localDay()) : null;
          if (!nextDates) logActivity(id, user.id, 'repeat_paused', { reason: allowed ? 'schedule' : 'plan', weeks: cur.repeat_weeks });
        } else if (cur.recurrence) {
          nextDates = {
            startDate: cur.start_date ? addPeriod(cur.start_date, cur.recurrence) : null,
            dueDate: addPeriod(cur.due_date || localDay(), cur.recurrence),
          };
        }
        if (nextDates) {
          const info = db.prepare(`INSERT INTO tasks (title, description, status, priority, project_id, creator_id, start_date, due_date, estimate_hours, recurrence, position, repeat_weeks, visibility)
            VALUES (?, ?, 'todo', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(cur.title, cur.description, cur.priority, cur.project_id, cur.creator_id,
            nextDates.startDate, nextDates.dueDate, cur.estimate_hours, cur.recurrence, cur.position, cur.repeat_weeks, cur.visibility || 'team');
          spawned = Number(info.lastInsertRowid);
          // The next one keeps its times of day and its reminders
          db.prepare('UPDATE tasks SET start_time = ?, due_time = ?, due_reminders = ? WHERE id = ?').run(cur.start_time, cur.due_time, cur.due_reminders || '[]', spawned);
          const assignees = db.prepare('SELECT user_id FROM task_assignees WHERE task_id = ?').all(id).map((a) => a.user_id);
          setAssignees(spawned, allowedDelegates(assignees, user.id), user.id);
          setLabels(spawned, db.prepare('SELECT label_id FROM task_labels WHERE task_id = ?').all(id).map((l) => l.label_id));
          db.prepare('UPDATE tasks SET recurrence = NULL, repeat_weeks = NULL WHERE id = ?').run(id);
          logActivity(spawned, user.id, 'created', { title: cur.title, recurring_from: id });
        }
      }
      // The rule affects only the task that actually moved, not a new recurring copy.
      applyTaskWorkflow(id, b.status, user.id);
    }
  });
  if (visibility) {
    // Windows that could show it before and can't now drop it; everyone who can see it now gets it.
    const after = whoCanSee(id);
    const subtree = db.prepare('WITH RECURSIVE tree(id) AS (SELECT ? UNION SELECT t.id FROM tasks t JOIN tree ON t.parent_id = tree.id) SELECT id FROM tree').all(id).map((x) => x.id);
    subtree.forEach(forgetForOthers);
    if (after) {
      const lost = (audienceBefore ?? db.prepare('SELECT id FROM users').all().map((u) => u.id)).filter((u) => !after.includes(u));
      if (lost.length) subtree.forEach((sid) => broadcast('task:deleted', { id: sid, audience: lost }));
    }
    subtree.forEach((sid) => broadcast('task:created', getTask(sid)));
  }
  const task = broadcastTask(id);
  if (spawned) broadcast('task:created', getTask(spawned));
  if (withdrawn) broadcast('task:deleted', withdrawn.audience ? withdrawn : { id: withdrawn.id });
  if (before.parent_id) broadcastTask(before.parent_id);
  if (b.parent_id && b.parent_id !== before.parent_id) broadcastTask(Number(b.parent_id));
  return { task, next_task_id: spawned };
}

r.patch('/:id', (req, res) => {
  const b = req.body || {};
  if ('archived_at' in b) b.archived_at = b.archived_at ? now() : null;
  const err = validate(b, true);
  if (err) return bad(res, err);
  if ('due_reminders' in b) b.due_reminders = cleanReminders(b.due_reminders);
  normalizeRepeat(b);
  const out = applyPatch(Number(req.params.id), b, req.user);
  if (out.error) return bad(res, out.error, out.code || 400);
  remindersMayHaveChanged(b);
  res.json(out.next_task_id ? { ...out.task, next_task_id: out.next_task_id } : out.task);
});

r.delete('/:id', (req, res) => {
  const id = Number(req.params.id);
  const t = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
  if (!t) return bad(res, 'Task not found', 404);
  if (t.creator_id !== req.user.id && !['admin', 'manager'].includes(req.user.role)) return bad(res, 'Only the creator, a manager or an admin can delete this task', 403);
  // Subtasks, checklist, comments, time, reminders, My Day entries and notifications go with it (ON DELETE CASCADE).
  const subIds = db.prepare('SELECT id FROM tasks WHERE parent_id = ?').all(id).map((x) => x.id);
  const audiences = new Map([id, ...subIds].map((x) => [x, whoCanSee(x)]));
  db.prepare('DELETE FROM tasks WHERE id = ?').run(id);
  purgeWal();
  sweepFiles();
  for (const [x, audience] of audiences) broadcast('task:deleted', audience ? { id: x, audience } : { id: x });
  if (t.parent_id) broadcastTask(t.parent_id);
  res.json({ ok: true });
});

// ---- transfer: hand a task from one person to another ----------------------
r.post('/:id/transfer', (req, res) => {
  const id = Number(req.params.id);
  const t = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
  if (!t) return bad(res, 'Task not found', 404);
  const current = db.prepare('SELECT user_id FROM task_assignees WHERE task_id = ?').all(id).map((r2) => r2.user_id);
  const to = Number(req.body?.to_user_id);
  const from = Number(req.body?.from_user_id) || (current.includes(req.user.id) ? req.user.id : current.length === 1 ? current[0] : null);
  const note = String(req.body?.note || '').trim().slice(0, 300);
  if (!from || !current.includes(from)) return bad(res, 'Choose who the task is moving from');
  if (!to || to === from) return bad(res, 'Choose someone else to transfer it to');
  const target = db.prepare('SELECT * FROM users WHERE id = ? AND active = 1').get(to);
  if (!target) return bad(res, 'That person is not in this team');
  const allowed = from === req.user.id || t.creator_id === req.user.id || ['admin', 'manager'].includes(req.user.role)
    || db.prepare('SELECT 1 FROM task_assignees WHERE task_id = ? AND user_id = ? AND assigned_by = ?').get(id, from, req.user.id);
  if (!allowed) return bad(res, 'Only the person doing it, whoever assigned it, or a manager can transfer this task', 403);
  assertDelegation([to], req.user.id);
  const fromName = userName(from);
  tx(() => {
    setAssignees(id, [...current.filter((u) => u !== from && u !== to), to], req.user.id);
    db.prepare('UPDATE tasks SET updated_at = ? WHERE id = ?').run(now(), id);
    logActivity(id, req.user.id, 'transferred', { from, to, note });
  });
  const said = note ? `: “${note}”` : '';
  notify([to], { actorId: req.user.id, taskId: id, type: 'assigned', message: from === req.user.id ? `${req.user.name} handed “${t.title}” over to you${said}` : `${req.user.name} transferred “${t.title}” from ${fromName} to you${said}` });
  if (from !== req.user.id) notify([from], { actorId: req.user.id, taskId: id, type: 'status', message: `${req.user.name} transferred “${t.title}” from you to ${target.name}${said}` });
  notify(delegatorsOf(id).filter((u) => u !== to && u !== from), { actorId: req.user.id, taskId: id, type: 'status', message: `“${t.title}” moved from ${fromName} to ${target.name}${said}` });
  broadcastTask(id);
  res.json(getTask(id));
});

// ---- assignment workflow --------------------------------------------------
r.post('/:id/accept', (req, res) => {
  const id = Number(req.params.id);
  const a = db.prepare('SELECT * FROM task_assignees WHERE task_id = ? AND user_id = ?').get(id, req.user.id);
  if (!a) return bad(res, 'This task is not assigned to you', 404);
  if (a.state !== 'accepted') {
    db.prepare("UPDATE task_assignees SET state = 'accepted', responded_at = ? WHERE task_id = ? AND user_id = ?").run(now(), id, req.user.id);
    const t = db.prepare('SELECT title FROM tasks WHERE id = ?').get(id);
    logActivity(id, req.user.id, 'accepted', {});
    if (a.assigned_by) notify([a.assigned_by], { actorId: req.user.id, taskId: id, type: 'accepted', message: `${req.user.name} accepted “${t.title}”` });
  }
  res.json(broadcastTask(id));
});

r.post('/:id/decline', (req, res) => {
  const id = Number(req.params.id);
  const reason = String(req.body?.reason || '').trim().slice(0, 1000);
  if (!reason) return bad(res, 'Please say why, so the person who assigned it can plan around it');
  const a = db.prepare('SELECT * FROM task_assignees WHERE task_id = ? AND user_id = ?').get(id, req.user.id);
  if (!a) return bad(res, 'This task is not assigned to you', 404);
  const t = db.prepare('SELECT title, creator_id FROM tasks WHERE id = ?').get(id);
  tx(() => {
    db.prepare('DELETE FROM task_assignees WHERE task_id = ? AND user_id = ?').run(id, req.user.id);
    const target = a.assigned_by || t.creator_id;
    const body = `${target && target !== req.user.id ? `@[${userName(target)}](${target}) ` : ''}I can't take this on: ${reason}`;
    const info = db.prepare('INSERT INTO comments (task_id, user_id, body) VALUES (?, ?, ?)').run(id, req.user.id, body);
    broadcast('comment:created', db.prepare('SELECT * FROM comments WHERE id = ?').get(Number(info.lastInsertRowid)));
    logActivity(id, req.user.id, 'declined', { reason });
    if (target) notify([target], { actorId: req.user.id, taskId: id, type: 'declined', message: `${req.user.name} declined “${t.title}”: ${reason.slice(0, 80)}` });
  });
  res.json(broadcastTask(id));
});

r.post('/:id/nudge', (req, res) => {
  const id = Number(req.params.id);
  const t = db.prepare('SELECT title, status FROM tasks WHERE id = ?').get(id);
  if (!t) return bad(res, 'Task not found', 404);
  if (t.status === 'done') return bad(res, 'This task is already done');
  const recent = db.prepare(`SELECT 1 FROM activity WHERE task_id = ? AND user_id = ? AND type = 'nudged' AND created_at > ?`).get(id, req.user.id, new Date(Date.now() - 3600e3).toISOString());
  if (recent) return bad(res, 'You already nudged about this task in the last hour', 429);
  const targets = db.prepare('SELECT user_id FROM task_assignees WHERE task_id = ? AND user_id <> ?').all(id, req.user.id).map((x) => x.user_id);
  if (!targets.length) return bad(res, 'Nobody else is assigned to nudge');
  const msg = String(req.body?.message || '').trim().slice(0, 140);
  logActivity(id, req.user.id, 'nudged', { user_ids: targets });
  notify(targets, { actorId: req.user.id, taskId: id, type: 'nudge', message: `${req.user.name} nudged you about “${t.title}”${msg ? `: ${msg}` : ''}` });
  res.json({ ok: true, nudged: targets.length });
});

// ---- checklist ------------------------------------------------------------
r.post('/:id/checklist', (req, res) => {
  const id = Number(req.params.id);
  // Several at once (e.g. points taken from the description): { items: [{ text, done }] }
  if (Array.isArray(req.body?.items)) {
    const items = req.body.items.map((x) => ({ text: String(x?.text ?? x ?? '').trim().slice(0, 500), done: x?.done ? 1 : 0 })).filter((x) => x.text).slice(0, 50);
    if (!items.length) return bad(res, 'Add at least one checklist item');
    if (!db.prepare('SELECT 1 FROM tasks WHERE id = ?').get(id)) return bad(res, 'Task not found', 404);
    let p = db.prepare('SELECT COALESCE(MAX(position), 0) p FROM checklist_items WHERE task_id = ?').get(id).p;
    const ins = db.prepare('INSERT INTO checklist_items (task_id, text, done, position) VALUES (?, ?, ?, ?)');
    db.exec('BEGIN');
    try { for (const x of items) ins.run(id, x.text, x.done, ++p); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
    broadcastTask(id);
    return res.status(201).json(db.prepare('SELECT * FROM checklist_items WHERE task_id = ? ORDER BY position').all(id));
  }
  const text = String(req.body?.text || '').trim();
  if (!text) return bad(res, 'Checklist item needs text');
  const pos = db.prepare('SELECT COALESCE(MAX(position), 0) + 1 p FROM checklist_items WHERE task_id = ?').get(id).p;
  const info = db.prepare('INSERT INTO checklist_items (task_id, text, position) VALUES (?, ?, ?)').run(id, text, pos);
  broadcastTask(id);
  res.status(201).json(db.prepare('SELECT * FROM checklist_items WHERE id = ?').get(Number(info.lastInsertRowid)));
});

r.patch('/:id/checklist/:itemId', (req, res) => {
  const { text, done } = req.body || {};
  const item = db.prepare('SELECT * FROM checklist_items WHERE id = ? AND task_id = ?').get(Number(req.params.itemId), Number(req.params.id));
  if (!item) return bad(res, 'Item not found', 404);
  db.prepare('UPDATE checklist_items SET text = ?, done = ? WHERE id = ?').run(text ?? item.text, done === undefined ? item.done : done ? 1 : 0, item.id);
  if (done === true && !item.done) logActivity(item.task_id, req.user.id, 'checklist_done', { text: item.text });
  broadcastTask(item.task_id);
  res.json({ ok: true });
});

r.delete('/:id/checklist/:itemId', (req, res) => {
  db.prepare('DELETE FROM checklist_items WHERE id = ? AND task_id = ?').run(Number(req.params.itemId), Number(req.params.id));
  broadcastTask(Number(req.params.id));
  res.json({ ok: true });
});

// ---- comments -------------------------------------------------------------
r.post('/:id/comments', (req, res) => {
  const id = Number(req.params.id);
  const body = String(req.body?.body || '').trim();
  if (!body) return bad(res, 'Comment is empty');
  if (body.length > 10000) return bad(res, 'That comment is too long');
  const task = db.prepare('SELECT title FROM tasks WHERE id = ?').get(id);
  if (!task) return bad(res, 'Task not found', 404);
  // A reply goes under a top-level comment on the same task (replies to replies join the same thread)
  let parent = null;
  if (req.body?.parent_id) {
    parent = db.prepare('SELECT * FROM comments WHERE id = ? AND task_id = ?').get(Number(req.body.parent_id), id);
    if (!parent) return bad(res, 'The comment you are replying to was deleted');
    if (parent.parent_id) parent = db.prepare('SELECT * FROM comments WHERE id = ?').get(parent.parent_id);
  }
  const info = db.prepare('INSERT INTO comments (task_id, user_id, body, parent_id) VALUES (?, ?, ?, ?)').run(id, req.user.id, body, parent?.id || null);
  const comment = { ...db.prepare('SELECT * FROM comments WHERE id = ?').get(Number(info.lastInsertRowid)), reactions: {} };
  const mentioned = extractMentions(body);
  notify(mentioned, { actorId: req.user.id, taskId: id, type: 'mention', message: `${req.user.name} mentioned you on “${task.title}”` });
  // People in the thread hear about the reply; everyone else on the task gets the usual "commented"
  const thread = parent ? [parent.user_id, ...db.prepare('SELECT DISTINCT user_id FROM comments WHERE parent_id = ?').all(parent.id).map((r) => r.user_id)].filter((u) => u && !mentioned.includes(u)) : [];
  if (thread.length) notify(thread, { actorId: req.user.id, taskId: id, type: 'comment', message: `${req.user.name} replied on “${task.title}”: “${body.replace(/@\[([^\]]+)\]\(\d+\)/g, '@$1').slice(0, 80)}”` });
  notify(taskAudience(id).filter((u) => !mentioned.includes(u) && !thread.includes(u)), { actorId: req.user.id, taskId: id, type: 'comment', message: `${req.user.name} commented on “${task.title}”` });
  broadcast('comment:created', comment);
  broadcastTask(id);
  res.status(201).json(comment);
});

const COMMENT_EMOJI = ['👍', '❤️', '😂', '🎉', '👀', '✅', '🙏', '😮'];
/** Toggle an emoji reaction on a comment. */
r.post('/:id/comments/:cid/reactions', (req, res) => {
  const c = db.prepare('SELECT * FROM comments WHERE id = ? AND task_id = ?').get(Number(req.params.cid), Number(req.params.id));
  if (!c) return bad(res, 'Comment not found', 404);
  const emoji = String(req.body?.emoji || '');
  if (!COMMENT_EMOJI.includes(emoji)) return bad(res, 'Unknown reaction');
  const had = db.prepare('SELECT 1 FROM comment_reactions WHERE comment_id = ? AND user_id = ? AND emoji = ?').get(c.id, req.user.id, emoji);
  if (had) db.prepare('DELETE FROM comment_reactions WHERE comment_id = ? AND user_id = ? AND emoji = ?').run(c.id, req.user.id, emoji);
  else db.prepare('INSERT INTO comment_reactions (comment_id, user_id, emoji) VALUES (?, ?, ?)').run(c.id, req.user.id, emoji);
  const reactions = {};
  for (const r2 of db.prepare('SELECT emoji, user_id FROM comment_reactions WHERE comment_id = ? ORDER BY rowid').all(c.id)) (reactions[r2.emoji] ||= []).push(r2.user_id);
  broadcast('comment:created', { id: c.id, task_id: c.task_id });
  res.json({ id: c.id, reactions });
});

r.delete('/:id/comments/:cid', (req, res) => {
  const c = db.prepare('SELECT * FROM comments WHERE id = ?').get(Number(req.params.cid));
  if (!c) return bad(res, 'Comment not found', 404);
  if (c.user_id !== req.user.id && req.user.role !== 'admin') return bad(res, 'You can only delete your own comments', 403);
  db.prepare('DELETE FROM comments WHERE id = ?').run(c.id);
  purgeWal();
  broadcast('comment:deleted', { id: c.id, task_id: c.task_id });
  broadcastTask(c.task_id);
  res.json({ ok: true });
});

// Restrict new premium actions only in an explicitly Personal workspace. Dates,
// prior time and dependencies can still be read or removed on downgrade.
const personalFeature = (flag, label) => (_req, res, next) => {
  const scope = workspacePlan();
  if (scope.kind !== 'personal' || scope.capabilities[flag]) return next();
  return res.status(403).json({ reason: 'plan_required', feature: flag, error: `${label} is available on Personal Premium and verified Student plans.` });
};

// ---- dependencies ---------------------------------------------------------
r.post('/:id/dependencies', personalFeature('task_dependencies', 'Adding task dependencies'), (req, res) => {
  const id = Number(req.params.id);
  const blocker = Number(req.body?.blocked_by_id);
  if (!blocker || blocker === id) return bad(res, 'Pick a different task');
  if (!canSeeTask(blocker, req.user.id)) return bad(res, 'Task not found', 404);
  if (createsCycle(id, blocker)) return bad(res, 'That would create a circular dependency', 409);
  db.prepare('INSERT OR IGNORE INTO task_dependencies (task_id, blocked_by_id) VALUES (?, ?)').run(id, blocker);
  logActivity(id, req.user.id, 'dependency_added', { blocked_by_id: blocker });
  broadcastTask(id);
  res.status(201).json({ ok: true });
});

r.delete('/:id/dependencies/:bid', (req, res) => {
  const id = Number(req.params.id);
  db.prepare('DELETE FROM task_dependencies WHERE task_id = ? AND blocked_by_id = ?').run(id, Number(req.params.bid));
  logActivity(id, req.user.id, 'dependency_removed', { blocked_by_id: Number(req.params.bid) });
  broadcastTask(id);
  res.json({ ok: true });
});

// ---- time tracking --------------------------------------------------------
r.post('/:id/timer/start', personalFeature('time_tracking', 'Time tracking'), (req, res) => {
  const id = Number(req.params.id);
  tx(() => {
    const running = db.prepare('SELECT * FROM time_entries WHERE user_id = ? AND ended_at IS NULL').all(req.user.id);
    running.forEach((e) => db.prepare('UPDATE time_entries SET ended_at = ? WHERE id = ?').run(now(), e.id));
    const entry = db.prepare('INSERT INTO time_entries (task_id, user_id, started_at) VALUES (?, ?, ?)').run(id, req.user.id, now());
    recordPausedFocus(Number(entry.lastInsertRowid));
    running.forEach((e) => broadcastTask(e.task_id));
  });
  const t = db.prepare('SELECT status FROM tasks WHERE id = ?').get(id);
  if (t && ['backlog', 'todo'].includes(t.status)) applyPatch(id, { status: 'in_progress' }, req.user);
  else broadcastTask(id);
  res.json(db.prepare('SELECT * FROM time_entries WHERE user_id = ? AND ended_at IS NULL').get(req.user.id));
});

r.delete('/:id/time/:entryId', (req, res) => {
  const e = db.prepare('SELECT * FROM time_entries WHERE id = ? AND task_id = ?').get(Number(req.params.entryId), Number(req.params.id));
  if (!e) return bad(res, 'Time entry not found', 404);
  if (e.user_id !== req.user.id && req.user.role !== 'admin') return bad(res, 'You can only delete your own time entries', 403);
  db.prepare('DELETE FROM time_entries WHERE id = ?').run(e.id);
  purgeWal();
  broadcastTask(e.task_id);
  res.json({ ok: true });
});

r.post('/:id/time', personalFeature('time_tracking', 'Time tracking'), (req, res) => {
  const id = Number(req.params.id);
  const minutes = Number(req.body?.minutes);
  if (!minutes || minutes <= 0 || minutes > 24 * 60) return bad(res, 'Enter between 1 minute and 24 hours');
  const end = new Date();
  const start = new Date(end.getTime() - minutes * 60000);
  db.prepare('INSERT INTO time_entries (task_id, user_id, started_at, ended_at, note) VALUES (?, ?, ?, ?, ?)').run(id, req.user.id, start.toISOString(), end.toISOString(), req.body?.note || '');
  logActivity(id, req.user.id, 'time_logged', { minutes });
  broadcastTask(id);
  res.status(201).json({ ok: true });
});

export default r;
