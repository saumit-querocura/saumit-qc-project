import { Router } from 'express';
import { requireRole } from '../auth.js';
import { db, localDay } from '../db.js';
import { workspacePlan } from '../plans.js';
import { broadcast } from '../realtime.js';
import { visibleSql } from '../task-access.js';

const r = Router();
const needsPlan = (res) => res.status(403).json({ error: 'Weekly capacity planning is available on Teams Pro, Business and Enterprise.', reason: 'plan_required' });
r.use((_req, res, next) => {
  if (!workspacePlan().capabilities.workload_capacity) return needsPlan(res);
  next();
});

const parseDay = (value) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const d = new Date(value + 'T00:00:00Z');
  return Number.isFinite(+d) && d.toISOString().slice(0, 10) === value ? d : null;
};
const day = (d) => d.toISOString().slice(0, 10);
const shift = (d, n) => new Date(+d + n * 864e5);
const monday = (d) => shift(d, -((d.getUTCDay() + 6) % 7));
const estimateKnown = (h) => typeof h === 'number' && Number.isFinite(h) && h >= 0;

r.get('/', (req, res) => {
  const current = monday(parseDay(localDay()));
  const week = req.query.week_of === undefined ? current : parseDay(req.query.week_of);
  if (!week || week.getUTCDay() !== 1 || week.getUTCFullYear() < 1000 || week.getUTCFullYear() > 9998) {
    return res.status(400).json({ error: 'Choose a Monday for the planning week.' });
  }
  const weekOf = day(week), weekEnd = day(shift(week, 6));
  const people = db.prepare(`SELECT u.id AS user_id, u.name, c.hours AS capacity_hours
    FROM users u LEFT JOIN workload_capacity c ON c.user_id = u.id AND c.week_of = ?
    WHERE u.active = 1 ORDER BY u.name COLLATE NOCASE, u.id`).all(weekOf)
    .map((u) => ({ ...u, allocated_hours: 0, scheduled_tasks: 0, unestimated_tasks: 0, unscheduled_tasks: 0 }));
  const byUser = new Map(people.map((u) => [u.user_id, u]));
  // Count a live task only once, in its due week (or start week if no due date).
  // Top-level work only: including its subtasks would often double-count a task's estimate.
  const rows = db.prepare(`WITH open AS (
      SELECT t.id, t.estimate_hours, COALESCE(NULLIF(t.due_date, ''), NULLIF(t.start_date, '')) AS scheduled_on
      FROM tasks t LEFT JOIN projects p ON p.id = t.project_id
      WHERE t.parent_id IS NULL AND t.archived_at IS NULL AND t.status <> 'done' AND COALESCE(p.archived, 0) = 0
        AND ${visibleSql('t', req.user.id)}
    ), assigned AS (
      SELECT a.task_id, a.user_id FROM task_assignees a JOIN users u ON u.id = a.user_id
      WHERE a.state = 'accepted' AND u.active = 1
    )
    SELECT o.*, a.user_id, COUNT(a.user_id) OVER (PARTITION BY o.id) AS team_size
    FROM open o LEFT JOIN assigned a ON a.task_id = o.id
    WHERE o.scheduled_on IS NULL OR o.scheduled_on BETWEEN ? AND ? ORDER BY o.id`).iterate(weekOf, weekEnd);
  let unassigned = 0, unscheduled = 0, lastUnscheduled = null;
  for (const t of rows) {
    if (!t.scheduled_on) {
      // An unscheduled shared task is one item in the team backlog.
      // Count it below using the first row of each task rather than per assignment.
      if (t.user_id !== null) byUser.get(t.user_id).unscheduled_tasks++;
    } else if (!t.team_size) {
      unassigned++;
    } else {
      const p = byUser.get(t.user_id);
      p.scheduled_tasks++;
      if (estimateKnown(t.estimate_hours)) p.allocated_hours += t.estimate_hours / t.team_size;
      else p.unestimated_tasks++;
    }
    if (!t.scheduled_on && t.id !== lastUnscheduled) {
      unscheduled++;
      lastUnscheduled = t.id;
    }
  }
  return res.json({
    week_of: weekOf, week_end: weekEnd, current_week: day(current),
    previous_week: day(shift(week, -7)), next_week: day(shift(week, 7)),
    can_edit: ['admin', 'manager'].includes(req.user.role),
    people, unassigned_tasks: unassigned, unscheduled_tasks: unscheduled,
  });
});

r.put('/:userId', requireRole('admin', 'manager'), (req, res) => {
  const userId = Number(req.params.userId);
  const { week_of: weekOf, capacity_hours: hours } = req.body || {};
  const week = parseDay(weekOf);
  if (!week || week.getUTCDay() !== 1 || week.getUTCFullYear() < 1000 || week.getUTCFullYear() > 9998) {
    return res.status(400).json({ error: 'Choose a Monday for the planning week.' });
  }
  if (hours !== null && (typeof hours !== 'number' || !Number.isFinite(hours) || hours < 0 || hours > 168)) {
    return res.status(400).json({ error: 'Enter availability from 0 to 168 hours in a week, or leave it blank.' });
  }
  if (!Number.isSafeInteger(userId) || !db.prepare('SELECT 1 FROM users WHERE id = ? AND active = 1').get(userId)) {
    return res.status(404).json({ error: 'This person is not active in this workspace.' });
  }
  // Serialize entitlement re-check with writes from the separate host operator process.
  db.exec('BEGIN IMMEDIATE');
  try {
    if (!workspacePlan().capabilities.workload_capacity) {
      db.exec('ROLLBACK');
      return needsPlan(res);
    }
    if (hours === null) db.prepare('DELETE FROM workload_capacity WHERE week_of = ? AND user_id = ?').run(weekOf, userId);
    else db.prepare(`INSERT INTO workload_capacity (week_of, user_id, hours) VALUES (?, ?, ?)
      ON CONFLICT (week_of, user_id) DO UPDATE SET hours = excluded.hours`).run(weekOf, userId, hours);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  broadcast('capacity:changed', { week_of: weekOf });
  return res.json({ user_id: userId, week_of: weekOf, capacity_hours: hours });
});

export default r;
