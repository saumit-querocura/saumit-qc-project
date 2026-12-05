import { useEffect, useState } from 'react';
import { useStore } from '../store.jsx';
import { Avatar, Icon } from './ui.jsx';
import './workload-capacity.css';

const hours = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const fmt = (n) => `${hours.format(n)} h`;
const PAGE_SIZE = 15;
const dateLabel = (value) => new Date(value + 'T00:00:00Z').toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

export default function WorkloadCapacity() {
  const { api, subscribe, users, me, setRoute } = useStore();
  const [week, setWeek] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [revision, reload] = useState(0);
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [edit, setEdit] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [confirmation, setConfirmation] = useState('');

  useEffect(() => {
    let active = true, timer, request = 0;
    const load = () => {
      const id = ++request;
      api('/workload-capacity' + (week ? '?week_of=' + week : '')).then((result) => {
        if (active && request === id) { setData(result); setError(''); }
      }).catch((e) => { if (active && request === id) { setError(e.message); setData(null); } });
    };
    load();
    const off = subscribe((m) => {
      if (m.type.startsWith('task:') || m.type.startsWith('user:') || m.type.startsWith('project:') || m.type === 'capacity:changed') {
        clearTimeout(timer);
        timer = setTimeout(load, 300);
      }
    });
    return () => { active = false; clearTimeout(timer); off(); };
  }, [api, subscribe, week, revision]);

  const chooseWeek = (value) => {
    if (value === week || saving) return;
    setWeek(value); setError(''); setEdit(null); setSaveError(''); setConfirmation(''); setPage(0);
  };
  const loaded = data && (!week || week === data.week_of);
  const filtered = loaded ? data.people.filter((p) => p.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())) : [];
  const maxPage = Math.max(0, Math.ceil(filtered.length / PAGE_SIZE) - 1);
  const currentPage = Math.min(page, maxPage);

  async function save(e) {
    e.preventDefault();
    if (saving) return;
    setSaving(true); setSaveError(''); setConfirmation('');
    try {
      const result = await api('/workload-capacity/' + edit.userId, {
        method: 'PUT', body: { week_of: data.week_of, capacity_hours: edit.value === '' ? null : Number(edit.value) },
      });
      reload((n) => n + 1);
      setData((d) => d?.week_of !== result.week_of ? d : ({
        ...d, people: d.people.map((p) => p.user_id === result.user_id ? { ...p, capacity_hours: result.capacity_hours } : p),
      }));
      setEdit(null);
      setConfirmation(result.capacity_hours === null ? 'Availability cleared.' : 'Availability saved.');
    } catch (e) { setSaveError(e.message); }
    finally { setSaving(false); }
  }

  return <section className="panel capacity-panel" aria-labelledby="capacity-title">
    <div className="panel-h"><div><h2 className="h3" id="capacity-title">Weekly capacity</h2>
      <p className="hint">Compare scheduled estimates with the hours people have available.</p></div>
      <span className="tag plain"><Icon name="activity" size={13} /> Planning</span></div>
    <div className="panel-b capacity-body">
      <div className="capacity-toolbar">
        <div className="capacity-navigation" role="group" aria-label="Planning week">
          <button type="button" className="btn ghost sm" aria-label="Previous week" disabled={!loaded || saving} onClick={() => chooseWeek(data.previous_week)}>‹</button>
          <b aria-live="polite">{loaded ? `${dateLabel(data.week_of)} – ${dateLabel(data.week_end)}` : 'Loading week…'}</b>
          <button type="button" className="btn ghost sm" aria-label="Next week" disabled={!loaded || saving} onClick={() => chooseWeek(data.next_week)}>›</button>
          {loaded && <button type="button" className="btn ghost sm" disabled={saving || data.week_of === data.current_week} onClick={() => chooseWeek(data.current_week)}>This week</button>}
        </div>
        {loaded && data.people.length > PAGE_SIZE && <input aria-label="Find a team member" placeholder="Find a person" value={query} onChange={(e) => { setQuery(e.target.value); setPage(0); }} />}
      </div>
      {error && <div role="alert">{error} <button type="button" className="btn ghost sm" onClick={() => reload((n) => n + 1)}>Retry</button></div>}
      {loaded && <>
        <div className="capacity-overview">
          <span><b>{data.unassigned_tasks}</b> scheduled without an accepted assignee</span>
          <span><b>{data.unscheduled_tasks}</b> open without a start or due date</span>
        </div>
        <p className="hint">{data.can_edit
          ? 'Set each person’s availability for this week. Blank means not set; 0 means unavailable.'
          : 'Team members can view this plan. Workspace admins and managers set availability.'}</p>
        <p role="status" className="hint capacity-confirmation">{confirmation}</p>
        <ul className="capacity-people">
          {filtered.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE).map((p) => {
            const remaining = p.capacity_hours == null ? null : p.capacity_hours - p.allocated_hours;
            const overloaded = remaining != null && remaining < -0.000001;
            const person = users[p.user_id] || p;
            return <li className="capacity-person" key={p.user_id}>
              <button className="capacity-person-link btn ghost" type="button" title={p.name} onClick={() => setRoute({ view: 'person', id: p.user_id })}>
                <Avatar user={person} size={28} /><b>{p.name}{p.user_id === me.id ? ' (you)' : ''}</b>
              </button>
              <div className="capacity-amount">
                <span><b>{fmt(p.allocated_hours)}</b> {p.unestimated_tasks ? 'estimated so far' : 'allocated'} · {p.capacity_hours == null ? 'availability not set' : `${fmt(p.capacity_hours)} available`}</span>
                <span className="hint">{p.scheduled_tasks} scheduled · {p.unestimated_tasks} without estimates · {p.unscheduled_tasks} unscheduled</span>
              </div>
              <div className="capacity-state">
                {remaining != null && <b className={overloaded ? 'capacity-over' : ''}>{overloaded ? `${fmt(-remaining)} over` : p.unestimated_tasks ? `Up to ${fmt(Math.max(0, remaining))} open` : `${fmt(Math.max(0, remaining))} open`}</b>}
                {data.can_edit && edit?.userId !== p.user_id && <button type="button" className="btn ghost sm" disabled={saving} aria-label={`Edit availability for ${p.name}`} onClick={() => { setEdit({ userId: p.user_id, value: p.capacity_hours ?? '' }); setSaveError(''); setConfirmation(''); }}>{p.capacity_hours == null ? 'Set hours' : 'Edit hours'}</button>}
              </div>
              {data.can_edit && edit?.userId === p.user_id && <form className="capacity-edit" onSubmit={save}>
                <label>Available hours for {p.name} <input autoFocus aria-label={`Available hours for ${p.name}`} type="number" min="0" max="168" step="any" value={edit.value} disabled={saving} onChange={(e) => setEdit({ ...edit, value: e.target.value })} /></label>
                <button className="btn primary sm" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
                <button type="button" className="btn ghost sm" disabled={saving} onClick={() => { setEdit(null); setSaveError(''); }}>Cancel</button>
                {saveError && <span role="alert">{saveError}</span>}
              </form>}
            </li>;
          })}
        </ul>
        {!filtered.length && <p className="hint">No team members match.</p>}
        {maxPage > 0 && <div className="capacity-navigation">
          <button type="button" className="btn ghost sm" disabled={!currentPage || saving} onClick={() => setPage(currentPage - 1)}>Previous people</button>
          <span>Page {currentPage + 1} of {maxPage + 1}</span>
          <button type="button" className="btn ghost sm" disabled={currentPage === maxPage || saving} onClick={() => setPage(currentPage + 1)}>Next people</button>
        </div>}
        <details className="hint"><summary>How this is calculated</summary><p>This is a live plan, not a historical snapshot. It counts open, unarchived top-level tasks in their due week, or their start week if there’s no due date. Estimates are split equally among active, accepted assignees. Undated tasks and missing estimates don’t add hours. Hours shown are rounded.</p></details>
      </>}
    </div>
  </section>;
}
