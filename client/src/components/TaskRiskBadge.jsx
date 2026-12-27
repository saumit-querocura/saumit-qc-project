import './task-risk-badge.css';

/** The reason in plain words: "62% of the time has passed and this is 30% done." */
export function riskReason({ status, due_date, risk, risk_score: score, risk_level, progress_pct }) {
  if (status === 'done' || !due_date || !Number.isFinite(score)) return '';
  if (risk === 'overdue') return 'The deadline has passed.';
  if (risk_level === 'on_track') return 'Progress is keeping pace with the time used.';
  const done = Math.max(0, Math.min(100, Number(progress_pct) || 0));
  const used = Math.round(done + (score * (100 - done)) / 100); // the score measures time used beyond progress
  return done > 0 ? `${used}% of the time has passed and this is ${done}% done.` : `${used}% of the time has passed and this hasn’t been started.`;
}

// The API hydrates tasks with the canonical schedule-pressure score using the
// workspace timezone and the same progress used by Personal Insights.
export default function TaskRiskBadge({ task, compact = false }) {
  const { status, due_date, risk, risk_score: score, risk_level } = task;
  let tone, label, compactLabel, explanation;
  if (status === 'done') {
    tone = 'complete';
    label = 'Completed';
    compactLabel = 'Done';
    explanation = 'This task is complete; schedule risk no longer applies.';
  } else if (!due_date) {
    tone = 'unknown';
    label = 'No due date';
    compactLabel = '';
    explanation = 'Add a due date to measure schedule risk.';
  } else if (!Number.isFinite(score) || score < 0 || score > 100) {
    tone = 'unknown';
    label = 'Schedule unknown';
    compactLabel = '';
    explanation = 'A schedule-risk score is not available for this task. Check the dates or refresh when online.';
  } else {
    tone = risk === 'overdue' ? 'overdue' : risk_level;
    // Words only: a percentage here was mistaken for the task's progress
    label = { overdue: 'Overdue', critical: 'Far behind', high: 'Behind', watch: 'Slightly behind', on_track: 'On track' }[tone] || 'Schedule';
    compactLabel = tone === 'on_track' ? '' : label;
    explanation = riskReason(task);
  }
  // Low pressure (or nothing to measure) stays as quiet text; colour is kept for when it matters
  const quiet = tone === 'unknown' || tone === 'on_track';
  // Small spaces (calendar, timeline) only mention what needs attention
  if (compact && !compactLabel) return <span className="sr-only">{label}</span>;
  return (
    <span className={`task-risk-badge${compact ? ' compact' : ''}`} data-risk-tone={tone} data-risk-quiet={quiet ? '' : undefined} title={label + '. ' + explanation}>
      {compact ? <><span aria-hidden="true">{compactLabel}</span><span className="sr-only">{label}</span></> : label}
    </span>
  );
}
