import { useId, useState } from 'react';
import './task-repeat.css';

const basicOptions = [
  ['', 'Never'], ['daily', 'Daily'], ['weekly', 'Weekly'], ['monthly', 'Monthly'],
  ['quarterly', 'Every 3 months'], ['yearly', 'Yearly'],
];

export default function TaskRepeat({ task, enabled, onChange }) {
  const headingId = useId();
  const [editor, setEditor] = useState(false);
  const [weeks, setWeeks] = useState('');
  const [busy, setBusy] = useState(false);
  const current = task.repeat_weeks != null ? 'custom' : task.recurrence || '';
  const valid = /^\d+$/.test(weeks) && Number(weeks) >= 2 && Number(weeks) <= 52;
  async function save(changes) {
    setBusy(true);
    try {
      await onChange(changes);
      setEditor(false);
    } catch { /* the task store rolls back and surfaces the error */ }
    finally { setBusy(false); }
  }
  const showEditor = enabled && editor;
  const paused = current === 'custom' && !enabled;
  const preview = showEditor && valid ? Number(weeks) : task.repeat_weeks;
  return <section className="rep-settings" aria-label="Task repetition">
    <div className="prow">
      <span id={headingId}>Repeat</span>
      <select className="bare-input" aria-labelledby={headingId} disabled={busy} value={showEditor ? 'custom' : current} onChange={e => {
        if (e.target.value === 'custom') {
          setWeeks(String(task.repeat_weeks ?? 2));
          setEditor(true);
        } else if (e.target.value === current) {
          setEditor(false);
        } else void save({ recurrence: e.target.value || null, repeat_weeks: null });
      }}>
        {basicOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        {(enabled || current === 'custom') && <option disabled={!enabled} value="custom">{task.repeat_weeks ? `Every ${task.repeat_weeks} weeks` : 'Custom week interval…'}</option>}
      </select>
    </div>
    {enabled && current === 'custom' && !showEditor && <button className="btn sm ghost" type="button" disabled={busy} onClick={() => { setWeeks(String(task.repeat_weeks)); setEditor(true); }}>Edit interval</button>}
    {showEditor && <div className="rep-editor">
      <label className="field">Weeks between repeats
        <input className="input sm" type="number" min="2" max="52" step="1" inputMode="numeric" value={weeks} onChange={e => setWeeks(e.target.value)} disabled={busy} />
      </label>
      <div className="rep-actions">
        <button className="btn sm primary" type="button" disabled={busy || !valid}
          onClick={() => void save({ recurrence: null, repeat_weeks: Number(weeks) })}>{busy ? 'Saving…' : 'Save interval'}</button>
        <button className="btn sm ghost" type="button" disabled={busy} onClick={() => setEditor(false)}>Cancel</button>
      </div>
    </div>}
    {paused ? <p className="hint rep-notice">Every {task.repeat_weeks} weeks is saved but paused on this plan. Completing this task won’t create the next one.</p>
      : preview ? <p className="hint rep-notice">When completed, the next copy’s schedule moves by {preview} weeks. {task.status === 'done' && 'This task is already done; reopen it before using this interval.'}</p>
        : current && <p className="hint rep-notice">The next copy is created when this one is completed.</p>}
  </section>;
}
