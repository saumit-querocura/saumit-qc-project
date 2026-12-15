// My Day planner, reminders, templates and saved views.
import { Router } from 'express';
import { db, now, tx, localDay, inTeam, currentTeamId, teamsDue, setTeamNext, NEVER, zonedTime } from '../db.js';
import { broadcast } from '../realtime.js';
import { hydrate, notify, getTask, setAssignees, setLabels, logActivity } from '../services.js';
import { requireRole } from '../auth.js';
import { canSeeTask, visibleSql, visibilityIssue } from '../task-access.js';

const r = Router();
const bad = (res, msg, code = 400) => res.status(code).json({ error: msg });
const isDay = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));

// ---- My Day -----------------------------------------------------------------
/** The client sends its own local date so "today" matches the person's day. */
function rollOver(userId, day) {
  // Unfinished tasks from the most recent earlier planned day carry over to today (once).
  const prev = db.prepare('SELECT MAX(day) d FROM my_day WHERE user_id = ? AND day < ?').get(userId, day).d;
  if (!prev) return;
  const already = db.prepare('SELECT COUNT(*) c FROM my_day WHERE user_id = ? AND day = ?').get(userId, day).c;
  if (already) return;
  const left = db.prepare(`SELECT m.task_id, m.position FROM my_day m JOIN tasks t ON t.id = m.task_id
    WHERE m.user_id = ? AND m.day = ? AND t.status <> 'done' ORDER BY m.position`).all(userId, prev);
  const ins = db.prepare('INSERT OR IGNORE INTO my_day (user_id, task_id, day, position, carried) VALUES (?, ?, ?, ?, 1)');
  left.forEach((x, i) => ins.run(userId, x.task_id, day, (i + 1) * 1024));
}

function dayList(userId, day) {
  const rows = db.prepare('SELECT task_id, position, carried FROM my_day WHERE user_id = ? AND day = ? ORDER BY position').all(userId, day);
  const tasks = Object.fromEntries(hydrate(rows.length ? db.prepare(`SELECT * FROM tasks t WHERE id IN (${rows.map(() => '?').join(',')}) AND ${visibleSql('t', userId)}`).all(...rows.map((x) => x.task_id)) : []).map((t) => [t.id, t]));
  return rows.filter((x) => tasks[x.task_id]).map((x) => ({ task_id: x.task_id, position: x.position, carried: !!x.carried }));
}

r.get('/my-day', (req, res) => {
  const day = req.query.day;
  if (!isDay(day)) return bad(res, 'day=YYYY-MM-DD is required');
  tx(() => rollOver(req.user.id, day));
  res.json({ day, items: dayList(req.user.id, day) });
});

r.post('/my-day', (req, res) => {
  const { day, task_id } = req.body || {};
  if (!isDay(day) || !getTask(Number(task_id)) || !canSeeTask(Number(task_id), req.user.id)) return bad(res, 'A valid day and task are required');
  const pos = db.prepare('SELECT COALESCE(MAX(position), 0) + 1024 p FROM my_day WHERE user_id = ? AND day = ?').get(req.user.id, day).p;
  db.prepare('INSERT OR IGNORE INTO my_day (user_id, task_id, day, position) VALUES (?, ?, ?, ?)').run(req.user.id, Number(task_id), day, pos);
  res.status(201).json({ day, items: dayList(req.user.id, day) });
});

r.patch('/my-day/order', (req, res) => {
  const { day, task_ids } = req.body || {};
  if (!isDay(day) || !Array.isArray(task_ids)) return bad(res, 'day and task_ids are required');
  const up = db.prepare('UPDATE my_day SET position = ? WHERE user_id = ? AND day = ? AND task_id = ?');
  tx(() => task_ids.forEach((id, i) => up.run((i + 1) * 1024, req.user.id, day, Number(id))));
  res.json({ day, items: dayList(req.user.id, day) });
});

r.delete('/my-day/:taskId', (req, res) => {
  const day = req.query.day;
  if (!isDay(day)) return bad(res, 'day=YYYY-MM-DD is required');
  db.prepare('DELETE FROM my_day WHERE user_id = ? AND day = ? AND task_id = ?').run(req.user.id, day, Number(req.params.taskId));
  res.json({ day, items: dayList(req.user.id, day) });
});

// ---- Reminders --------------------------------------------------------------
r.get('/reminders', (req, res) => {
  res.json(db.prepare(`SELECT r.*, t.title task_title FROM reminders r JOIN tasks t ON t.id = r.task_id WHERE r.user_id = ? AND r.sent_at IS NULL AND ${visibleSql('t', req.user.id)} ORDER BY r.remind_at`).all(req.user.id));
});

r.post('/reminders', (req, res) => {
  const { task_id, remind_at, note } = req.body || {};
  const when = new Date(remind_at);
  if (!canSeeTask(Number(task_id), req.user.id)) return bad(res, 'Task not found', 404);
  if (Number.isNaN(when.getTime())) return bad(res, 'Pick a valid date and time');
  if (when.getTime() < Date.now() - 60e3) return bad(res, 'Pick a time in the future');
  remindersChanged(currentTeamId());
  const info = db.prepare('INSERT INTO reminders (user_id, task_id, remind_at, note) VALUES (?, ?, ?, ?)').run(req.user.id, Number(task_id), when.toISOString(), String(note || '').slice(0, 200));
  res.status(201).json(db.prepare('SELECT * FROM reminders WHERE id = ?').get(Number(info.lastInsertRowid)));
});

r.delete('/reminders/:id', (req, res) => {
  db.prepare('DELETE FROM reminders WHERE id = ? AND user_id = ?').run(Number(req.params.id), req.user.id);
  res.json({ ok: true });
});

/** Called every 30 seconds by the server: deliver reminders that are due. */
// Each team's next reminder time is stored with the team, so the 30-second check only opens teams with one due.
export const remindersChanged = (teamId) => setTeamNext('reminder', teamId, 0);
export function deliverAllReminders() {
  for (const id of teamsDue('reminder')) {
    try {
      inTeam(id, () => {
        deliverDueReminders();
        const next = db.prepare('SELECT MIN(remind_at) m FROM reminders WHERE sent_at IS NULL').get().m;
        setTeamNext('reminder', id, Math.min(next ? new Date(next).getTime() : NEVER, deliverDeadlineReminders(), deliverEventReminders()));
      });
    } catch (e) { console.error(`Reminders for team ${id}:`, e); }
  }
}
export function deliverDueReminders() {
  const due = db.prepare(`SELECT r.*, t.title, t.status FROM reminders r JOIN tasks t ON t.id = r.task_id WHERE r.sent_at IS NULL AND r.remind_at <= ?`).all(now());
  for (const rem of due) {
    db.prepare('UPDATE reminders SET sent_at = ? WHERE id = ?').run(now(), rem.id);
    if (rem.status === 'done') continue;
    notify([rem.user_id], { actorId: null, taskId: rem.task_id, type: 'reminder', message: `Reminder: “${rem.title}”${rem.note ? `: ${rem.note}` : ''}` });
  }
  return due.length;
}

// ---- Reminders before a deadline (4 hours, 1 hour, 30 minutes, 5 minutes) ---------------------------------
// Worked out from the task as it is now, so moving the deadline, adding a time or changing who's assigned needs
// nothing else. A task with a date but no time counts as due at the end of the working day.
export const END_OF_DAY = '18:00';
const LATE = 10 * 60e3; // a reminder more than 10 minutes late (e.g. the server was off) is skipped, not sent stale
const inWords = (ms) => {
  const m = Math.max(1, Math.round(ms / 60e3));
  if (m < 60) return `${m} minute${m === 1 ? '' : 's'}`;
  const h = Math.round(m / 6) / 10;
  return `${String(h).replace(/\.0$/, '')} hour${h === 1 ? '' : 's'}`;
};
const clock = (hm) => { const [h, m] = hm.split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`; };
export const deadlineOf = (t) => zonedTime(t.due_date, t.due_time || END_OF_DAY);
/** Event times are stored as team-local wall-clock strings, like task deadlines. */
export function deliverEventReminders(at = Date.now()) {
  const events = db.prepare("SELECT id, title, creator_id, starts_at, updated_at, reminder_minutes FROM events WHERE starts_at >= ? AND reminder_minutes != '[]'").all(`${localDay(-2)}T00:00`);
  const sent = db.prepare('INSERT OR IGNORE INTO event_reminders_sent (event_id, minutes, starts_at) VALUES (?, ?, ?)');
  let next = NEVER;
  for (const event of events) {
    const start = zonedTime(event.starts_at.slice(0, 10), event.starts_at.slice(11, 16));
    if (at - start > LATE) continue;
    let offsets;
    try { offsets = JSON.parse(event.reminder_minutes); } catch { continue; }
    for (const minutes of offsets) {
      if (at >= start && minutes !== 0) continue;
      if (minutes === 0 && Date.parse(event.updated_at) >= start) continue;
      const fire = start - minutes * 60e3;
      if (fire > at) { next = Math.min(next, fire); continue; }
      if (at - fire > LATE || !sent.run(event.id, minutes, event.starts_at).changes) continue;
      const attendees = db.prepare("SELECT user_id FROM event_attendees WHERE event_id = ? AND status != 'declined'").all(event.id).map((r) => r.user_id);
      const recipients = [...new Set([event.creator_id, ...attendees].filter(Boolean))];
      if (recipients.length) notify(recipients, { actorId: null, taskId: null, type: 'reminder', link: `event:${event.id}`, message: `⏰ Event “${event.title}” starts ${minutes ? `in ${inWords(start - at)}` : 'now'} (${clock(event.starts_at.slice(11, 16))})` });
    }
  }
  return next;
}
/** Sends the ones that are due now; returns when the next one is due (or NEVER). */
export function deliverDeadlineReminders(at = Date.now()) {
  const tasks = db.prepare(`SELECT id, title, status, creator_id, due_date, due_time, due_reminders FROM tasks
    WHERE due_date IS NOT NULL AND status != 'done' AND due_reminders != '[]' AND due_date >= ?`).all(localDay(-1));
  const sent = db.prepare('INSERT OR IGNORE INTO due_reminders_sent (task_id, minutes, due_at) VALUES (?, ?, ?)');
  let next = NEVER;
  for (const t of tasks) {
    let mins = [];
    try { mins = JSON.parse(t.due_reminders); } catch { continue; }
    const due = deadlineOf(t), dueIso = new Date(due).toISOString();
    for (const m of mins) {
      const fire = due - m * 60e3;
      if (fire > at) { next = Math.min(next, fire); continue; }
      if (at - fire > LATE || at >= due) continue;
      if (!sent.run(t.id, m, dueIso).changes) continue; // already sent for this deadline
      // Everyone it's assigned to (unless they declined); nobody assigned: whoever created it
      let who = db.prepare("SELECT user_id FROM task_assignees WHERE task_id = ? AND state != 'declined'").all(t.id).map((r) => r.user_id);
      if (!who.length && t.creator_id) who = [t.creator_id];
      if (!who.length) continue;
      const when = t.due_time ? `at ${clock(t.due_time)}` : 'by the end of the day';
      notify(who, { actorId: null, taskId: t.id, type: 'reminder', message: `⏰ “${t.title}” is due in ${inWords(due - at)} (${when})` });
    }
  }
  return next;
}

// ---- Templates --------------------------------------------------------------
const TEMPLATE_FIELDS = ['title', 'description', 'priority', 'project_id', 'estimate_hours', 'label_ids', 'checklist', 'subtasks', 'due_in_days', 'recurrence'];

r.get('/templates', (_req, res) => {
  res.json(db.prepare('SELECT * FROM templates ORDER BY name').all().map((t) => ({ ...t, data: JSON.parse(t.data) })));
});

r.post('/templates', (req, res) => {
  const { name, from_task_id, data } = req.body || {};
  if (!String(name || '').trim()) return bad(res, 'Give the template a name');
  let d = {};
  if (from_task_id) {
    const t = getTask(Number(from_task_id));
    if (!t || !canSeeTask(t, req.user.id)) return bad(res, 'Task not found', 404);
    d = {
      title: t.title, description: t.description, priority: t.priority, project_id: t.project_id, estimate_hours: t.estimate_hours,
      label_ids: t.label_ids, recurrence: t.recurrence,
      checklist: db.prepare('SELECT text FROM checklist_items WHERE task_id = ? ORDER BY position, id').all(t.id).map((c) => c.text),
      subtasks: db.prepare(`SELECT title FROM tasks t WHERE parent_id = ? AND ${visibleSql('t', req.user.id)} ORDER BY position, id`).all(t.id).map((x) => x.title),
    };
  } else {
    d = Object.fromEntries(Object.entries(data || {}).filter(([k]) => TEMPLATE_FIELDS.includes(k)));
    if (!String(d.title || '').trim()) return bad(res, 'A template needs a task title');
  }
  const info = db.prepare('INSERT INTO templates (name, data, created_by) VALUES (?, ?, ?)').run(String(name).trim().slice(0, 80), JSON.stringify(d), req.user.id);
  const tpl = db.prepare('SELECT * FROM templates WHERE id = ?').get(Number(info.lastInsertRowid));
  broadcast('template:updated', { ...tpl, data: d });
  res.status(201).json({ ...tpl, data: d });
});

r.delete('/templates/:id', (req, res) => {
  const t = db.prepare('SELECT * FROM templates WHERE id = ?').get(Number(req.params.id));
  if (!t) return bad(res, 'Template not found', 404);
  if (t.created_by !== req.user.id && !['admin', 'manager'].includes(req.user.role)) return bad(res, 'Only the creator, a manager or an admin can delete this template', 403);
  db.prepare('DELETE FROM templates WHERE id = ?').run(t.id);
  broadcast('template:deleted', { id: t.id });
  res.json({ ok: true });
});

/** Create a real task (with checklist and subtasks) from a template. */
r.post('/templates/:id/use', (req, res) => {
  const o = req.body || {};
  if ('assignee_ids' in o && !Array.isArray(o.assignee_ids)) return bad(res, 'Choose a list of assignees');
  const visibility = o.visibility || 'team';
  const visErr = visibilityIssue(visibility, { task: null, user: req.user, assigneeIds: o.assignee_ids || [] });
  if (visErr) return bad(res, visErr);
  const clientKey = o.client_key ? String(o.client_key).slice(0, 80) : null;
  if (clientKey) {
    const existing = db.prepare('SELECT id, creator_id FROM tasks WHERE client_key = ?').get(clientKey);
    if (existing) {
      if (existing.creator_id !== req.user.id) return bad(res, 'Task creation key already in use', 409);
      return res.json(getTask(existing.id));
    }
  }
  const tpl = db.prepare('SELECT * FROM templates WHERE id = ?').get(Number(req.params.id));
  if (!tpl) return bad(res, 'Template not found', 404);
  const d = JSON.parse(tpl.data);
  const title = String(o.title || d.title || tpl.name).trim();
  const due = o.due_date || (Number.isInteger(d.due_in_days) ? localDay(d.due_in_days) : null);
  const id = tx(() => {
    const pos = db.prepare("SELECT COALESCE(MAX(position), 0) + 1024 p FROM tasks WHERE status = 'todo'").get().p;
    const info = db.prepare(`INSERT INTO tasks (title, description, status, priority, project_id, creator_id, due_date, estimate_hours, recurrence, position, client_key, visibility)
      VALUES (?, ?, 'todo', ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(title, d.description || '', d.priority || 'medium', o.project_id ?? d.project_id ?? null, req.user.id, due, d.estimate_hours ?? null, d.recurrence || null, pos, clientKey, visibility);
    const id = Number(info.lastInsertRowid);
    setLabels(id, d.label_ids || []);
    (d.checklist || []).forEach((text, i) => db.prepare('INSERT INTO checklist_items (task_id, text, position) VALUES (?, ?, ?)').run(id, text, i));
    (d.subtasks || []).forEach((st, i) => db.prepare('INSERT INTO tasks (title, parent_id, project_id, status, priority, creator_id, position, visibility) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(st, id, o.project_id ?? d.project_id ?? null, 'todo', 'medium', req.user.id, i, visibility));
    const { added } = setAssignees(id, o.assignee_ids || [], req.user.id);
    logActivity(id, req.user.id, 'created', { title, template: tpl.name });
    if (added.length) notify(added, { actorId: req.user.id, taskId: id, type: 'assigned', message: `${req.user.name} assigned you “${title}”` });
    return id;
  });
  const task = getTask(id);
  broadcast('task:created', task);
  for (const st of db.prepare('SELECT id FROM tasks WHERE parent_id = ?').all(id)) broadcast('task:created', getTask(st.id));
  res.status(201).json(task);
});

// ---- Saved views ------------------------------------------------------------
r.get('/views', (req, res) => {
  res.json(db.prepare('SELECT * FROM saved_views WHERE user_id = ? OR shared = 1 ORDER BY position, id').all(req.user.id).map((v) => ({ ...v, shared: !!v.shared, config: JSON.parse(v.config) })));
});

r.post('/views', (req, res) => {
  const { name, config, shared, icon } = req.body || {};
  if (!String(name || '').trim()) return bad(res, 'Give the view a name');
  if (shared && !['admin', 'manager'].includes(req.user.role)) return bad(res, 'Only managers and admins can share views with the team', 403);
  const pos = db.prepare('SELECT COALESCE(MAX(position), 0) + 1 p FROM saved_views').get().p;
  const info = db.prepare('INSERT INTO saved_views (user_id, name, icon, config, shared, position) VALUES (?, ?, ?, ?, ?, ?)').run(req.user.id, String(name).trim().slice(0, 60), icon || 'flag', JSON.stringify(config || {}), shared ? 1 : 0, pos);
  const v = db.prepare('SELECT * FROM saved_views WHERE id = ?').get(Number(info.lastInsertRowid));
  const out = { ...v, shared: !!v.shared, config: JSON.parse(v.config) };
  if (out.shared) broadcast('view:updated', out);
  res.status(201).json(out);
});

r.delete('/views/:id', (req, res) => {
  const v = db.prepare('SELECT * FROM saved_views WHERE id = ?').get(Number(req.params.id));
  if (!v) return bad(res, 'View not found', 404);
  if (v.user_id !== req.user.id && req.user.role !== 'admin') return bad(res, 'You can only delete your own views', 403);
  db.prepare('DELETE FROM saved_views WHERE id = ?').run(v.id);
  if (v.shared) broadcast('view:deleted', { id: v.id });
  res.json({ ok: true });
});

// ---- Project notes ----------------------------------------------------------
r.patch('/projects/:id/notes', requireRole('admin', 'manager'), (req, res) => {
  const p = db.prepare('SELECT * FROM projects WHERE id = ?').get(Number(req.params.id));
  if (!p) return bad(res, 'Project not found', 404);
  db.prepare('UPDATE projects SET notes = ? WHERE id = ?').run(String(req.body?.notes || '').slice(0, 20000), p.id);
  const np = db.prepare('SELECT * FROM projects WHERE id = ?').get(p.id);
  broadcast('project:updated', np);
  res.json(np);
});

export default r;
