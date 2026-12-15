import { Router } from 'express';
import { currentTeam, db, teamTimeZone, tzOffsetMinutes, zonedTime } from '../db.js';
import { personalPlan } from '../plans.js';
import { taskRisk } from '../risk.js';
import { progressOf } from '../services.js';
import { visibleSql } from '../task-access.js';

const r = Router();
const DAY = 86400000;
const maxPreview = 5;
const topLevelBase = `t.parent_id IS NULL AND t.archived_at IS NULL
  AND NOT EXISTS (SELECT 1 FROM projects p WHERE p.id = t.project_id AND p.archived = 1)`;
/** Live top-level work this person can see (private tasks of others are left out). */
const topLevelFor = (userId) => `${topLevelBase} AND ${visibleSql('t', userId)}`;

const dateValue = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return false;
  const d = new Date(value + 'T00:00:00Z');
  return Number.isFinite(+d) && d.toISOString().slice(0, 10) === value;
};
const validTime = (value) => /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(value);
const hoursKnown = (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0;

// Keep at most a few rows per lane. Count the complete open snapshot, not
// just whichever tasks are in the UI or in the selected activity period.
function keepPreview(rows, row, order) {
  rows.push(row);
  rows.sort(order);
  if (rows.length > maxPreview) rows.pop();
}

function scheduleRisk(asOf, timezone, userId) {
  const topLevel = topLevelFor(userId);
  const counts = { open: 0, overdue: 0, at_risk: 0, watch: 0, on_track: 0,
    needs_dates: 0, missing_due_date: 0, missing_estimate: 0, invalid_schedule: 0, with_gaps: 0 };
  const overdue = [], atRisk = [], gaps = [];
  const byDeadline = (a, b) => a.deadline - b.deadline || a.id - b.id;
  const byRisk = (a, b) => b.score - a.score || byDeadline(a, b);
  const byGap = (a, b) => Number(b.missing_due_date) - Number(a.missing_due_date)
    || Number(b.invalid_schedule) - Number(a.invalid_schedule) || a.id - b.id;
  const rows = db.prepare(`WITH open AS MATERIALIZED (
      SELECT t.id, t.title, t.status, t.created_at, t.due_date, t.due_time, t.start_date, t.start_time,
        t.estimate_hours, t.progress
      FROM tasks t WHERE ${topLevel} AND t.status <> 'done'
    ), steps AS (
      SELECT c.task_id, COUNT(*) AS total, SUM(c.done) AS done
      FROM checklist_items c JOIN open o ON o.id = c.task_id AND o.progress IS NULL GROUP BY c.task_id
    ), children AS (
      SELECT t.parent_id, COUNT(*) AS total, SUM(t.status = 'done') AS done
      FROM tasks t JOIN open o ON o.id = t.parent_id AND o.progress IS NULL GROUP BY t.parent_id
    )
    SELECT o.*, steps.total AS steps_total, steps.done AS steps_done,
      children.total AS children_total, children.done AS children_done
    FROM open o LEFT JOIN steps ON steps.task_id = o.id LEFT JOIN children ON children.parent_id = o.id`).iterate();

  for (const task of rows) {
    counts.open++;
    const missing_due_date = !dateValue(task.due_date);
    const missing_estimate = !hoursKnown(task.estimate_hours);
    const dueTime = task.due_time || '18:00';
    const startTime = task.start_time || '09:00';
    const deadline = !missing_due_date && validTime(dueTime) ? zonedTime(task.due_date, dueTime, timezone) : NaN;
    const start = task.start_date
      ? dateValue(task.start_date) && validTime(startTime) ? zonedTime(task.start_date, startTime, timezone) : NaN
      : Date.parse(task.created_at);
    const passed = Number.isFinite(deadline) && deadline <= asOf;
    // An already-passed deadline needs attention even if the task was only entered later.
    // Creation is merely a scoring fallback, not an invalid date the user set.
    const invalid_schedule = !missing_due_date && (!Number.isFinite(deadline) || !Number.isFinite(start)
      || (deadline <= start && (!passed || !!task.start_date)));
    counts.missing_due_date += Number(missing_due_date);
    counts.missing_estimate += Number(missing_estimate);
    counts.invalid_schedule += Number(invalid_schedule);
    const row = { id: task.id, title: task.title, missing_due_date, missing_estimate, invalid_schedule };
    if (missing_due_date || missing_estimate || invalid_schedule) {
      counts.with_gaps++;
      keepPreview(gaps, row, byGap);
    }
    if (passed) {
      counts.overdue++;
      keepPreview(overdue, { ...row, deadline }, byDeadline);
      continue;
    }
    if (missing_due_date || invalid_schedule) {
      counts.needs_dates++;
      continue;
    }
    const p = progressOf(task, { total: task.steps_total, done: task.steps_done },
      { total: task.children_total, done: task.children_done });
    const progress = Math.max(0, Math.min(100, Number(p.progress_pct) || 0));
    const risk = taskRisk({ ...task, progress_pct: progress }, asOf);
    if (risk.risk === 'at_risk') {
      counts.at_risk++;
      const elapsed = Math.max(0, Math.min(100, (asOf - start) / (deadline - start) * 100));
      keepPreview(atRisk, { ...row, deadline, score: risk.risk_score, level: risk.risk_level,
        elapsed_pct: Math.round(elapsed), progress_pct: progress, progress_source: p.progress_source,
        uses_creation_time: !task.start_date }, byRisk);
    } else if (risk.risk_level === 'watch') counts.watch++;
    else counts.on_track++;
  }
  return { counts, overdue_tasks: overdue, at_risk_tasks: atRisk, gap_tasks: gaps };
}

r.get('/', (req, res) => {
  const topLevel = topLevelFor(req.user.id);
  res.set('Cache-Control', 'private, no-store');
  const space = currentTeam();
  // A Personal entitlement does not authorize reads from team data.
  if (space?.kind !== 'personal' || space.created_by !== req.user.id) {
    return res.status(403).json({ error: 'Open your own Personal space to view these insights.', reason: 'personal_space_required' });
  }
  if (!personalPlan(req.user.id).capabilities.personal_insights) {
    return res.status(403).json({ error: 'Personal insights are available with Personal Premium or eligible Student access.', reason: 'plan_required' });
  }
  const period = req.query.days ?? '7';
  if (!['7', '30'].includes(period) || Object.keys(req.query).some((key) => key !== 'days')) {
    return res.status(400).json({ error: 'Choose either 7 or 30 days.' });
  }

  const tz = teamTimeZone();
  const asOf = new Date();
  const dateAtOffset = (offset) => new Date(+asOf + tzOffsetMinutes(asOf, tz) * 60000 + offset * DAY).toISOString().slice(0, 10);
  const today = dateAtOffset(0);
  const first = dateAtOffset(1 - Number(period));
  const dueThrough = dateAtOffset(6);
  const sinceUtc = new Date(zonedTime(first, '00:00', tz)).toISOString();
  const asOfUtc = asOf.toISOString();

  const { completed } = db.prepare(`SELECT COUNT(*) AS completed
    FROM tasks t WHERE ${topLevel} AND t.status = 'done' AND t.completed_at BETWEEN ? AND ?`).get(sinceUtc, asOfUtc);
  const open = db.prepare(`SELECT
      COUNT(CASE WHEN t.due_date < ? THEN 1 END) AS overdue,
      COUNT(CASE WHEN t.due_date BETWEEN ? AND ? THEN 1 END) AS due_next_7
    FROM tasks t WHERE ${topLevel} AND t.status <> 'done' AND t.due_date = date(t.due_date) AND t.due_date <= ?`)
    .get(today, today, dueThrough, dueThrough);

  // Only count finished entries owned by this person and overlapping the window.
  // Clip sessions that began before the period; running timers are not counted.
  const time = db.prepare(`SELECT COUNT(*) AS sessions, COALESCE(SUM(
    MAX(0, unixepoch(MIN(ended_at, ?), 'subsec') - unixepoch(MAX(started_at, ?), 'subsec'))
  ), 0) AS seconds FROM time_entries
    WHERE user_id = ? AND ended_at > ? AND ended_at <= ? AND started_at < ended_at
      AND unixepoch(started_at, 'subsec') IS NOT NULL AND unixepoch(ended_at, 'subsec') IS NOT NULL`)
    .get(asOfUtc, sinceUtc, req.user.id, sinceUtc, asOfUtc);

  const preview = (overdue) => db.prepare(`SELECT t.id, t.title, t.due_date FROM tasks t
    WHERE ${topLevel} AND t.status <> 'done' AND t.due_date = date(t.due_date)
      AND ${overdue ? 't.due_date < ?' : 't.due_date BETWEEN ? AND ?'}
    ORDER BY t.due_date, t.id LIMIT ?`).all(...(overdue ? [today] : [today, dueThrough]), maxPreview);

  return res.json({
    window: { days: Number(period), from: first, through: today, timezone: tz, as_of: asOfUtc },
    deadlines: { from: today, through: dueThrough },
    completed, overdue: open.overdue, due_next_7: open.due_next_7,
    tracked_seconds: Math.round(time.seconds), logged_sessions: time.sessions,
    overdue_tasks: preview(true), upcoming_tasks: preview(false),
    schedule_risk: scheduleRisk(+asOf, tz, req.user.id),
  });
});

export default r;
