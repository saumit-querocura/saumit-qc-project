// Settings → Working days & holidays (admins). Many Indian teams work Monday to Saturday, and every team has
// its own holiday list; Agram uses both to warn about deadlines on days off.
import { useEffect, useState } from 'react';
import { useStore } from '../store.jsx';
import { api } from '../api.js';
import { Icon } from './ui.jsx';
import { NATIONAL, SUGGESTED, dayName } from '../holidays.js';

const ORDER = [1, 2, 3, 4, 5, 6, 0];
const fmt = (d) => new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

export function CalendarSettings() {
  const { calendar, toast } = useStore();
  const [work, setWork] = useState(calendar?.work_days || [1, 2, 3, 4, 5]);
  const [list, setList] = useState(calendar?.holidays || []);
  const [add, setAdd] = useState({ date: '', name: '' });
  const [suggest, setSuggest] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setWork(calendar?.work_days || [1, 2, 3, 4, 5]); setList(calendar?.holidays || []); }, [calendar]);
  const year = new Date().getFullYear();
  // In December people are planning the year ahead
  const suggestYear = new Date().getMonth() === 11 && SUGGESTED[year + 1] ? year + 1 : year;
  const dirty = JSON.stringify(work) !== JSON.stringify(calendar?.work_days) || JSON.stringify(list) !== JSON.stringify(calendar?.holidays);
  const put = (items) => setList((l) => { const m = new Map(l.map((h) => [h.date, h])); for (const h of items) m.set(h.date, h); return [...m.values()].sort((a, b) => a.date.localeCompare(b.date)); });
  const save = async () => {
    setBusy(true);
    try { await api('/team/calendar', { method: 'PUT', body: { work_days: work, holidays: list } }); toast('Working days and holidays saved', 'success'); } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  const upcoming = list.filter((h) => h.date >= `${year}-01-01`);
  return (
    <section className="panel">
      <div className="panel-h"><h2 className="h3">Working days & holidays</h2><span className="tag accent">Admins</span></div>
      <div className="panel-b" style={{ display: 'grid', gap: 14 }}>
        <span className="hint">Agram warns when a deadline falls on a day off, and marks holidays on the calendar.</span>
        <div className="field">Working days
          <div className="seg wd-seg">
            {ORDER.map((d) => <button key={d} type="button" className={work.includes(d) ? 'on' : ''} onClick={() => setWork((w) => (w.includes(d) ? w.filter((x) => x !== d) : [...w, d].sort()))}>{dayName(d).slice(0, 3)}</button>)}
          </div>
          <span className="hint" style={{ fontWeight: 500 }}>{work.length === 6 && !work.includes(0) ? 'Monday to Saturday' : work.length === 5 && !work.includes(0) && !work.includes(6) ? 'Monday to Friday' : `${work.length} days a week`}</span>
        </div>
        <div className="field">Holidays
          <div className="hol-list">
            {upcoming.map((h) => (
              <div key={h.date} className="hol-row"><span className="hol-date">{fmt(h.date)}</span><b>{h.name}</b>
                <button className="icon-btn" aria-label={`Remove ${h.name}`} onClick={() => setList((l) => l.filter((x) => x.date !== h.date))}><Icon name="close" size={12} /></button></div>
            ))}
            {!upcoming.length && <span className="hint">No holidays yet.</span>}
          </div>
          <div className="hol-add">
            <input className="input sm" type="date" value={add.date} onChange={(e) => setAdd({ ...add, date: e.target.value })} aria-label="Holiday date" />
            <input className="input sm" placeholder="Name, e.g. Onam" value={add.name} maxLength={60} onChange={(e) => setAdd({ ...add, name: e.target.value })} />
            <button className="btn sm" disabled={!add.date || !add.name.trim()} onClick={() => { put([{ date: add.date, name: add.name.trim() }]); setAdd({ date: '', name: '' }); }}><Icon name="plus" size={12} /> Add</button>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button className="btn sm ghost" onClick={() => put([year, year + 1].flatMap((y) => NATIONAL.map(([md, name]) => ({ date: `${y}-${md}`, name }))))}>🇮🇳 Add India's national holidays</button>
            {SUGGESTED[suggestYear] && <button className="btn sm ghost" onClick={() => setSuggest(SUGGESTED[suggestYear].map(([date, name]) => ({ date, name, on: true })))}>🪔 Suggest festival dates for {suggestYear}</button>}
          </div>
          {suggest && (
            <div className="hol-suggest">
              <b>Check these against your official holiday list.</b>
              <span className="hint">Festival dates follow the lunar calendar and differ between states. Correct any date, untick what you don't take off, then add them.</span>
              {suggest.map((h, i) => (
                <label key={i} className="hol-row">
                  <input type="checkbox" checked={h.on} onChange={(e) => setSuggest((l) => l.map((x, j) => (j === i ? { ...x, on: e.target.checked } : x)))} />
                  <input className="input sm" type="date" value={h.date} onChange={(e) => setSuggest((l) => l.map((x, j) => (j === i ? { ...x, date: e.target.value } : x)))} aria-label={`${h.name} date`} />
                  <span>{h.name}</span>
                </label>
              ))}
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="btn sm primary" onClick={() => { put(suggest.filter((x) => x.on && x.date).map(({ date, name }) => ({ date, name }))); setSuggest(null); }}>Add {suggest.filter((x) => x.on).length} holidays</button>
                <button className="btn sm ghost" onClick={() => setSuggest(null)}>Cancel</button>
              </div>
            </div>
          )}
        </div>
        <div><button className="btn primary" disabled={!dirty || busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</button></div>
      </div>
    </section>
  );
}
