// "When is this task?" No date, due by a date (and time), or runs from one date/time to another.
import { useState } from 'react';
import { Icon } from './ui.jsx';
import { addDays, toDateStr, todayStr } from '../lib.js';

const nextWeekday = (n) => { const d = new Date(); d.setDate(d.getDate() + ((n - d.getDay() + 7) % 7 || 7)); return toDateStr(d); };
export const modeOf = (v) => (v.start_date ? 'range' : v.due_date ? 'due' : 'none');

export function ScheduleEditor({ value, onChange, compact }) {
  const [mode, setMode] = useState(modeOf(value));
  const [times, setTimes] = useState(!!(value.due_time || value.start_time));
  const today = todayStr();
  const set = (patch) => onChange({ ...value, ...patch });
  const pick = (m) => {
    setMode(m);
    if (m === 'none') onChange({ ...value, start_date: null, start_time: null, due_date: null, due_time: null });
    if (m === 'due') onChange({ ...value, start_date: null, start_time: null, due_date: value.due_date || addDays(today, 1) });
    if (m === 'range') onChange({ ...value, start_date: value.start_date || today, due_date: value.due_date && value.due_date >= (value.start_date || today) ? value.due_date : addDays(value.start_date || today, 1) });
  };
  const quick = [['Today', today], ['Tomorrow', addDays(today, 1)], ['Friday', nextWeekday(5)], ['Next week', nextWeekday(1)]];
  return (
    <div className={`schedule ${compact ? 'compact' : ''}`}>
      <div className="seg sched-mode">
        <button type="button" className={mode === 'none' ? 'on' : ''} onClick={() => pick('none')}>No date</button>
        <button type="button" className={mode === 'due' ? 'on' : ''} onClick={() => pick('due')}><Icon name="flag" size={12} /> Due by</button>
        <button type="button" className={mode === 'range' ? 'on' : ''} onClick={() => pick('range')}><Icon name="calendar" size={12} /> From → to</button>
      </div>
      {mode === 'due' && (
        <div className="sched-row">
          <label className="sched-field"><span>Due</span><input type="date" className="input sm" value={value.due_date || ''} onChange={(e) => set({ due_date: e.target.value || null })} /></label>
          {times && <label className="sched-field"><span>by</span><input type="time" className="input sm" value={value.due_time || ''} onChange={(e) => set({ due_time: e.target.value || null })} /></label>}
          {!compact && <span className="sched-quick">{quick.map(([l, d]) => <button type="button" key={l} className={`chip-btn ${value.due_date === d ? 'on' : ''}`} onClick={() => set({ due_date: d })}>{l}</button>)}</span>}
        </div>
      )}
      {mode === 'range' && (
        <div className="sched-row">
          <label className="sched-field"><span>From</span><input type="date" className="input sm" value={value.start_date || ''} onChange={(e) => { const s = e.target.value || null; set({ start_date: s, ...(s && value.due_date && value.due_date < s ? { due_date: s } : {}) }); }} /></label>
          {times && <input type="time" className="input sm" aria-label="Start time" value={value.start_time || ''} onChange={(e) => set({ start_time: e.target.value || null })} />}
          <Icon name="chevron" size={14} />
          <label className="sched-field"><span>To</span><input type="date" className="input sm" min={value.start_date || undefined} value={value.due_date || ''} onChange={(e) => set({ due_date: e.target.value || null })} /></label>
          {times && <input type="time" className="input sm" aria-label="End time" value={value.due_time || ''} onChange={(e) => set({ due_time: e.target.value || null })} />}
        </div>
      )}
      {mode !== 'none' && (
        <button type="button" className="btn ghost sm sched-times" onClick={() => { if (times) set({ start_time: null, due_time: null }); setTimes(!times); }}>
          <Icon name="clock" size={12} /> {times ? 'Remove times' : 'Add times'}
        </button>
      )}
      {mode === 'range' && <span className="hint sched-hint">For work that takes place over a period, like a campaign, an event or a training session.</span>}
    </div>
  );
}
