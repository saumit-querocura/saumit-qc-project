import { Router } from 'express';
import { currentTeam, db, teamTimeZone, tzOffsetMinutes, zonedTime } from '../db.js';
import { personalPlan } from '../plans.js';

const r = Router();
const DAY = 86400000;
const maxPreview = 5;
const topLevel = `t.parent_id IS NULL AND t.archived_at IS NULL
  AND NOT EXISTS (SELECT 1 FROM projects p WHERE p.id = t.project_id AND p.archived = 1)`;

r.get('/', (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  const space = currentTeam();
  // A Personal entitlement does not authorize reads from team data.
  if (space?.kind !== 'personal' || space.created_by !== req.user.id) {
    return res.status(403).json({ error: 'Open your own Personal space to view these insights.', reason: 'personal_space_required' });
  }
  if (!personalPlan(req.user.id).capabilities.personal_insights) {
    return res.status(403).json({ error: 'Personal insights are available with Personal Premium or verified Student access.', reason: 'plan_required' });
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
  });
});

export default r;
