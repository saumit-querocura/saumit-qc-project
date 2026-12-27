import { zonedTime } from './db.js';

/** Below this, a task is simply on track: a new one with nine days to go isn't behind because an hour passed. */
export const WATCH_FROM = 25;

/** Schedule pressure, not a probability of failure. Inputs are absolute milliseconds. */
export function calculateTaskRisk(start, deadline, at, progress) {
  if (![start, deadline, at, progress].every(Number.isFinite) || deadline <= start || progress < 0 || progress > 100) throw new Error('Invalid task parameters');
  if (progress === 100) return 0;
  if (at >= deadline) return 100;
  if (at <= start) return 0;
  const elapsed = ((at - start) / (deadline - start)) * 100;
  return Math.min(100, Math.max(0, ((elapsed - progress) / (100 - progress)) * 100));
}

export function taskRisk(t, at = Date.now()) {
  if (t.status === 'done' || !t.due_date) return { risk: null, risk_score: null, risk_level: null };
  const deadline = zonedTime(t.due_date, t.due_time || '18:00');
  const start = t.start_date ? zonedTime(t.start_date, t.start_time || '09:00') : Date.parse(t.created_at);
  const progress = Math.max(0, Math.min(100, Number(t.progress_pct) || 0));
  if (!Number.isFinite(deadline) || !Number.isFinite(start)) return { risk: null, risk_score: null, risk_level: null };
  const score = deadline <= start ? (at >= deadline ? 100 : 0) : calculateTaskRisk(start, deadline, at, progress);
  const risk_score = Math.round(score * 10) / 10;
  const risk_level = score >= 80 ? 'critical' : score >= 60 ? 'high' : score >= WATCH_FROM ? 'watch' : 'on_track';
  return { risk: at >= deadline ? 'overdue' : score >= 60 ? 'at_risk' : null, risk_score, risk_level };
}
