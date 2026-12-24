import './task-risk-badge.css';

const percentFormatter = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });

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
    compactLabel = '—';
    explanation = 'Add a due date to measure schedule risk.';
  } else if (!Number.isFinite(score) || score < 0 || score > 100) {
    tone = 'unknown';
    label = 'Schedule unknown';
    compactLabel = '—';
    explanation = 'A schedule-risk score is not available for this task. Check the dates or refresh when online.';
  } else {
    // Whole numbers: "0.4%" suggests a precision the measure doesn't have
    const percent = (score > 0 && score < 1 ? '<1' : percentFormatter.format(Math.round(score))) + '%';
    tone = risk === 'overdue' ? 'overdue' : risk_level;
    const reason = {
      overdue: 'The deadline has passed.',
      critical: 'Progress is critically behind the time used.',
      high: 'Progress is well behind the time used.',
      watch: 'Progress is behind the time used.',
      on_track: 'Progress is keeping pace with the time used.',
    }[tone];
    // Plain words first; the pressure figure follows only when it adds something
    const word = { overdue: 'Overdue', critical: 'Far behind', high: 'Behind', watch: 'Slightly behind', on_track: 'On track' }[tone] || 'Schedule';
    label = tone === 'overdue' || tone === 'on_track' ? word : `${word} · ${percent}`;
    compactLabel = percent;
    explanation = [reason, `Schedule pressure ${percent}: this measures progress against time used, not the probability of failure.`].filter(Boolean).join(' ');
  }
  // Low pressure (or nothing to measure) stays as quiet text; colour is kept for when it matters
  const quiet = tone === 'unknown' || ((tone === 'watch' || tone === 'on_track') && score < 20);
  return (
    <span className={`task-risk-badge${compact ? ' compact' : ''}`} data-risk-tone={tone} data-risk-quiet={quiet ? '' : undefined} title={label + '. ' + explanation}>
      {compact ? <><span aria-hidden="true">{compactLabel}</span><span className="sr-only">{label}</span></> : label}
    </span>
  );
}
