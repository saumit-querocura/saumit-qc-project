import { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import { useStore } from '../store.jsx';
import { Icon } from '../components/ui.jsx';

const stamp = (date, time) => `${date}T${time}`;
const dateOf = (value) => value?.slice(0, 10) || '';
const timeOf = (value) => value?.slice(11, 16) || '';
const blank = (date) => ({ title: '', description: '', location: '', starts_at: stamp(date, '09:00'), ends_at: stamp(date, '10:00'), attendee_ids: [] });
const overlaps = (a, b) => a.starts_at < b.ends_at && b.starts_at < a.ends_at;
const teamToday = (timeZone) => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date()).map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
};
const editable = (event, me) => !event.id || event.creator_id === me.id || ['admin', 'manager'].includes(me.role);

export default function Events() {
  const { taskList, userList, me, team, subscribe, toast, setOpenTaskId } = useStore();
  const [events, setEvents] = useState([]);
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);
  const [month, setMonth] = useState(() => new Date(`${teamToday(team.timezone || 'UTC')}T12:00`));
  const start = new Date(month.getFullYear(), month.getMonth(), 1);
  const end = new Date(month.getFullYear(), month.getMonth() + 1, 1);
  const first = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-01`;
  const after = `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, '0')}-01`;
  const earlier = new Date(start.getFullYear(), start.getMonth() - 1, 1);
  const from = `${earlier.getFullYear()}-${String(earlier.getMonth() + 1).padStart(2, '0')}-01T00:00`;
  const later = new Date(start.getFullYear(), start.getMonth() + 2, 1);
  const to = `${later.getFullYear()}-${String(later.getMonth() + 1).padStart(2, '0')}-01T00:00`;
  useEffect(() => { api(`/events?from=${from}&to=${to}`).then(setEvents).catch((e) => toast(e.message, 'error')); }, [from, to, toast]);
  useEffect(() => subscribe((m) => {
    if (!m.type.startsWith('event:')) return;
    setEvents((old) => {
      const next = old.filter((e) => e.id !== m.payload.id);
      if (m.type !== 'event:deleted' && m.payload.starts_at < to && m.payload.ends_at > from) next.push(m.payload);
      return next.sort((a, b) => a.starts_at.localeCompare(b.starts_at));
    });
  }), [subscribe, from, to]);
  const days = useMemo(() => {
    const offset = (start.getDay() + 6) % 7;
    return Array.from({ length: Math.ceil((offset + new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate()) / 7) * 7 }, (_, i) => {
      const d = new Date(start.getFullYear(), start.getMonth(), 1 + i - offset);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    });
  }, [first]);
  const conflicts = editing ? [
    ...events.filter((e) => e.id !== editing.id && overlaps(e, editing)).map((e) => ({ key: `e${e.id}`, label: e.title })),
    ...taskList.filter((t) => !t.archived_at && t.status !== 'done' && t.due_date && (t.start_date || t.start_time) && overlaps({ starts_at: stamp(t.start_date || t.due_date, t.start_time || '00:00'), ends_at: stamp(t.due_date, t.due_time || '23:59') }, editing)).map((t) => ({ key: `t${t.id}`, label: `Task: ${t.title}` })),
  ] : [];
  const canEdit = editing && editable(editing, me);
  const save = async (e) => {
    e.preventDefault();
    if (editing.starts_at >= editing.ends_at) { toast('The event must end after it starts', 'error'); return; }
    setBusy(true);
    try {
      await api(`/events${editing.id ? `/${editing.id}` : ''}`, { method: editing.id ? 'PATCH' : 'POST', body: editing });
      setEditing(null);
    } catch (err) { toast(err.message, 'error'); }
    finally { setBusy(false); }
  };
  const move = async (event, date) => {
    if (!editable(event, me)) return;
    const duration = Date.parse(`${event.ends_at}Z`) - Date.parse(`${event.starts_at}Z`);
    const starts_at = stamp(date, timeOf(event.starts_at));
    const ends_at = new Date(Date.parse(`${starts_at}Z`) + duration).toISOString().slice(0, 16);
    try { await api(`/events/${event.id}`, { method: 'PATCH', body: { starts_at, ends_at } }); } catch (e) { toast(e.message, 'error'); }
  };
  const shift = (n) => setMonth(new Date(start.getFullYear(), start.getMonth() + n, 1));
  return <div className="content events-page">
    <div className="events-toolbar"><button className="btn" onClick={() => shift(-1)} aria-label="Previous month">‹</button><h2>{start.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h2><button className="btn" onClick={() => shift(1)} aria-label="Next month">›</button><button className="btn" onClick={() => setMonth(new Date(`${teamToday(team.timezone || 'UTC')}T12:00`))}>Today</button><span className="hint">Times in {team.timezone || 'UTC'}</span><span className="spacer" /><button className="btn primary" onClick={() => setEditing(blank(teamToday(team.timezone || 'UTC')))}><Icon name="plus" size={15} /> Schedule event</button></div>
    <div className="events-calendar" role="grid" aria-label="Team events calendar">
      {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day) => <b key={day} className="events-dow">{day}</b>)}
      {days.map((day) => {
        const entries = events.filter((e) => dateOf(e.starts_at) <= day && dateOf(e.ends_at) >= day);
        const tasks = taskList.filter((t) => !t.archived_at && t.status !== 'done' && t.due_date === day);
        const collision = entries.some((e, i) => entries.some((other, j) => j !== i && overlaps(e, other))) || entries.some((e) => tasks.some((t) => (t.start_date || t.start_time) && overlaps(e, { starts_at: stamp(t.start_date || t.due_date, t.start_time || '00:00'), ends_at: stamp(t.due_date, t.due_time || '23:59') })));
        return <div key={day} className={`events-day ${dateOf(first) === day ? 'first' : ''} ${!day.startsWith(first.slice(0, 7)) ? 'other' : ''} ${collision ? 'conflict' : ''}`} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const id = Number(e.dataTransfer.getData('application/x-event')); const event = events.find((v) => v.id === id); if (event) move(event, day); }}>
          <button className="events-day-number" onClick={() => setEditing(blank(day))} aria-label={`Schedule event on ${day}`}>{Number(day.slice(-2))}</button>{collision && <span className="events-conflict" title="Overlapping tasks or events">Time clash</span>}
          {entries.map((event) => <button key={event.id} draggable={editable(event, me)} onDragStart={(e) => e.dataTransfer.setData('application/x-event', String(event.id))} className="events-chip" onClick={() => setEditing({ ...event })} title={`${timeOf(event.starts_at)} ${event.title}`}>{timeOf(event.starts_at)} {event.title}</button>)}
          {tasks.slice(0, 2).map((task) => <button key={task.id} className="events-task" onClick={() => setOpenTaskId(task.id)} title={task.title}>✓ {task.title}</button>)}
        </div>;
      })}
    </div>
    {editing && <div className="events-modal-back" onClick={() => setEditing(null)}><form className="events-modal" onClick={(e) => e.stopPropagation()} onSubmit={save} aria-label={editing.id ? 'Edit event' : 'Schedule event'}>
      <h2>{editing.id ? canEdit ? 'Edit event' : 'Event details' : 'Schedule event'}</h2>
      <fieldset disabled={!canEdit} className="events-fields">
      <label>Title<input required maxLength={200} value={editing.title} onChange={(e) => setEditing({ ...editing, title: e.target.value })} /></label>
      <div className="events-times"><label>Starts<input required type="datetime-local" value={editing.starts_at} onChange={(e) => setEditing({ ...editing, starts_at: e.target.value })} /></label><label>Ends<input required type="datetime-local" value={editing.ends_at} onChange={(e) => setEditing({ ...editing, ends_at: e.target.value })} /></label></div>
      <label>Location or link<input maxLength={300} value={editing.location} onChange={(e) => setEditing({ ...editing, location: e.target.value })} /></label>
      <label>Details<textarea rows={3} maxLength={4000} value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })} /></label>
      <fieldset><legend>Invite teammates</legend><div className="events-attendees">{userList.filter((u) => u.active && u.id !== me.id).map((u) => <label key={u.id}><input type="checkbox" checked={editing.attendee_ids.includes(u.id)} onChange={(e) => setEditing({ ...editing, attendee_ids: e.target.checked ? [...editing.attendee_ids, u.id] : editing.attendee_ids.filter((id) => id !== u.id) })} />{u.name}</label>)}</div></fieldset>
      </fieldset>
      {conflicts.length > 0 && <div className="events-warning" role="alert"><b>Time clash</b> with {conflicts.slice(0, 3).map((c) => c.label).join(', ')}{conflicts.length > 3 ? ` and ${conflicts.length - 3} more` : ''}. You can still save this event.</div>}
      <div className="events-actions">{editing.id && canEdit && <button type="button" className="btn" onClick={async () => { if (!confirm('Delete this event?')) return; try { await api(`/events/${editing.id}`, { method: 'DELETE' }); setEditing(null); } catch (e) { toast(e.message, 'error'); } }}>Delete</button>}<span className="spacer" /><button type="button" className="btn" onClick={() => setEditing(null)}>{canEdit ? 'Cancel' : 'Close'}</button>{canEdit && <button className="btn primary" disabled={busy}>Save event</button>}</div>
    </form></div>}
  </div>;
}
