import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { useStore } from '../store.jsx';
import { Icon } from '../components/ui.jsx';
import { interpretSchedule, teamReferenceDate, toTeamInstant } from '../smart-schedule.js';

const stamp = (date, time) => `${date}T${time}`;
const dateOf = (value) => value?.slice(0, 10) || '';
const timeOf = (value) => value?.slice(11, 16) || '';
const blank = (date) => ({ title: '', description: '', location: '', starts_at: stamp(date, '09:00'), ends_at: stamp(date, '10:00'), attendee_ids: [], reminder_minutes: [] });
const overlaps = (a, b) => a.starts_at < b.ends_at && b.starts_at < a.ends_at;
const teamToday = (timeZone) => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date()).map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
};
const editable = (event, me) => !event.id || event.creator_id === me.id || ['admin', 'manager'].includes(me.role);

export default function Events({ draft, onDraftUsed }) {
  const { taskList, userList, me, team, route, subscribe, toast, setOpenTaskId } = useStore();
  const [events, setEvents] = useState([]);
  const [leave, setLeave] = useState([]);
  const [leaveDates, setLeaveDates] = useState(null);
  const [view, setView] = useState('month');
  const [editing, setEditing] = useState(null);
  const [smartText, setSmartText] = useState('');
  const manual = useRef({ title: false, start: false, end: false });
  const [busy, setBusy] = useState(false);
  const [month, setMonth] = useState(() => new Date(`${teamToday(team.timezone || 'UTC')}T12:00`));
  useEffect(() => {
    if (!route.id) return;
    api(`/events/${route.id}`).then((event) => { setMonth(new Date(`${dateOf(event.starts_at)}T12:00`)); setEditing(event); }).catch((error) => toast(error.message, 'error'));
  }, [route.id, toast]);
  useEffect(() => {
    if (!draft) return;
    const day = teamToday(team.timezone || 'UTC');
    const parsed = interpretSchedule(draft.text, { mode: 'event', referenceDate: teamReferenceDate(team.timezone), timeZone: team.timezone });
    const valid = parsed.date && parsed.time && parsed.end && toTeamInstant(parsed.date, parsed.time, team.timezone) && toTeamInstant(dateOf(parsed.end), timeOf(parsed.end), team.timezone);
    manual.current = { title: false, start: false, end: false };
    setEditing({ ...blank(day), title: parsed.title, ...(draft.text ? { starts_at: valid ? stamp(parsed.date, parsed.time) : '', ends_at: valid ? parsed.end : '' } : {}) });
    setSmartText(draft.text);
    onDraftUsed?.();
  }, [draft]);
  const start = new Date(month.getFullYear(), month.getMonth(), 1);
  const end = new Date(month.getFullYear(), month.getMonth() + 1, 1);
  const first = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-01`;
  const after = `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, '0')}-01`;
  const earlier = new Date(start.getFullYear(), start.getMonth() - 1, 1);
  const from = `${earlier.getFullYear()}-${String(earlier.getMonth() + 1).padStart(2, '0')}-01T00:00`;
  const later = new Date(start.getFullYear(), start.getMonth() + 2, 1);
  const to = `${later.getFullYear()}-${String(later.getMonth() + 1).padStart(2, '0')}-01T00:00`;
  const refresh = () => { api(`/events?from=${from}&to=${to}`).then(setEvents).catch((e) => toast(e.message, 'error')); api(`/events/leave?from=${from.slice(0, 10)}&to=${to.slice(0, 10)}`).then(setLeave).catch((e) => toast(e.message, 'error')); };
  useEffect(refresh, [from, to, toast]);
  useEffect(() => subscribe((m) => {
    if (!m.type.startsWith('event:')) return;
    if (m.type.startsWith('event:leave-')) { refresh(); return; }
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
  const visibleDays = useMemo(() => {
    if (view === 'month') return days;
    const anchor = new Date(month.getFullYear(), month.getMonth(), month.getDate());
    const offset = (anchor.getDay() + 6) % 7;
    if (view !== 'day') anchor.setDate(anchor.getDate() - offset);
    return Array.from({ length: view === 'day' ? 1 : view === 'work-week' ? 5 : 7 }, (_, i) => { const d = new Date(anchor); d.setDate(d.getDate() + i); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
  }, [days, view, month]);
  const conflicts = editing ? [
    ...events.filter((e) => e.id !== editing.id && overlaps(e, editing)).map((e) => ({ key: `e${e.id}`, label: e.title })),
    ...taskList.filter((t) => !t.archived_at && t.status !== 'done' && t.due_date && (t.start_date || t.start_time) && overlaps({ starts_at: stamp(t.start_date || t.due_date, t.start_time || '00:00'), ends_at: stamp(t.due_date, t.due_time || '23:59') }, editing)).map((t) => ({ key: `t${t.id}`, label: `Task: ${t.title}` })),
  ] : [];
  const canEdit = editing && editable(editing, me);
  const openNew = (date) => { manual.current = { title: false, start: false, end: false }; setSmartText(''); setEditing(blank(date)); };
  const updateSmartText = (text) => {
    setSmartText(text);
    const parsed = interpretSchedule(text, { mode: 'event', referenceDate: teamReferenceDate(team.timezone), timeZone: team.timezone });
    const valid = parsed.date && parsed.time && parsed.end && toTeamInstant(parsed.date, parsed.time, team.timezone) && toTeamInstant(dateOf(parsed.end), timeOf(parsed.end), team.timezone);
    setEditing((old) => ({ ...old,
      title: manual.current.title ? old.title : parsed.title,
      starts_at: manual.current.start ? old.starts_at : text ? valid ? stamp(parsed.date, parsed.time) : '' : blank(teamToday(team.timezone || 'UTC')).starts_at,
      ends_at: manual.current.end ? old.ends_at : text ? valid ? parsed.end : '' : blank(teamToday(team.timezone || 'UTC')).ends_at,
    }));
  };
  const save = async (e) => {
    e.preventDefault();
    if (![editing.starts_at, editing.ends_at].every(value => value && toTeamInstant(dateOf(value), timeOf(value), team.timezone || 'UTC'))) {
      toast(`Choose a valid start and end in ${team.timezone || 'UTC'}`, 'error'); return;
    }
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
  const shift = (n) => { const d = new Date(month); if (view === 'month') d.setMonth(d.getMonth() + n); else d.setDate(d.getDate() + n * (view === 'day' ? 1 : 7)); setMonth(d); };
  const respond = async (status) => { try { const updated = await api(`/events/${editing.id}/response`, { method: 'PATCH', body: { status } }); setEditing(updated); } catch (e) { toast(e.message, 'error'); } };
  const markLeave = async (e) => { e.preventDefault(); try { await api('/events/leave', { method: 'POST', body: leaveDates }); setLeaveDates(null); refresh(); } catch (err) { toast(err.message, 'error'); } };
  return <div className="content events-page">
    <div className="events-toolbar"><button className="btn" onClick={() => shift(-1)} aria-label="Previous period">‹</button><h2>{view === 'month' ? start.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) : `${visibleDays[0]}${visibleDays.length > 1 ? ` – ${visibleDays.at(-1)}` : ''}`}</h2><button className="btn" onClick={() => shift(1)} aria-label="Next period">›</button><button className="btn" onClick={() => setMonth(new Date(`${teamToday(team.timezone || 'UTC')}T12:00`))}>Today</button><select aria-label="Calendar view" value={view} onChange={(e) => setView(e.target.value)}><option value="day">Day</option><option value="week">Week</option><option value="work-week">Work week</option><option value="month">Month</option></select><span className="hint">Times in {team.timezone || 'UTC'}</span><span className="spacer" /><button className="btn" onClick={() => { const day = teamToday(team.timezone || 'UTC'); setLeaveDates({ starts_on: day, ends_on: day, label: 'Out of office' }); }}>Mark leave</button><button className="btn primary" onClick={() => openNew(teamToday(team.timezone || 'UTC'))}><Icon name="plus" size={15} /> Schedule event</button></div>
    <div className={`events-calendar events-view-${view}`} role="grid" aria-label="Team events calendar">
      {(view === 'day' ? [new Date(`${visibleDays[0]}T12:00`).toLocaleDateString(undefined, { weekday: 'short' })] : view === 'work-week' ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']).map((day) => <b key={day} className="events-dow">{day}</b>)}
      {visibleDays.map((day) => {
        const entries = events.filter((e) => dateOf(e.starts_at) <= day && dateOf(e.ends_at) >= day);
        const absences = leave.filter((item) => item.starts_on <= day && item.ends_on >= day);
        const tasks = taskList.filter((t) => !t.archived_at && t.status !== 'done' && t.due_date === day);
        const collision = entries.some((e, i) => entries.some((other, j) => j !== i && overlaps(e, other))) || entries.some((e) => tasks.some((t) => (t.start_date || t.start_time) && overlaps(e, { starts_at: stamp(t.start_date || t.due_date, t.start_time || '00:00'), ends_at: stamp(t.due_date, t.due_time || '23:59') })));
        return <div key={day} className={`events-day ${dateOf(first) === day ? 'first' : ''} ${day === teamToday(team.timezone || 'UTC') ? 'today' : ''} ${!day.startsWith(first.slice(0, 7)) ? 'other' : ''} ${collision ? 'conflict' : ''}`} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const id = Number(e.dataTransfer.getData('application/x-event')); const event = events.find((v) => v.id === id); if (event) move(event, day); }}>
          <button className="events-day-number" onClick={() => openNew(day)} aria-label={`Schedule event on ${day}`}>{Number(day.slice(-2))}</button>{collision && <span className="events-conflict" title="Overlapping tasks or events">Time clash</span>}
          {absences.map((item) => <button key={`leave-${item.id}`} className="events-leave" onClick={() => item.user_id === me.id && confirm('Remove this leave?') && api(`/events/leave/${item.id}`, { method: 'DELETE' }).then(refresh).catch((e) => toast(e.message, 'error'))} title={`${userList.find((u) => u.id === item.user_id)?.name || 'Teammate'}: ${item.label}`}>◌ {userList.find((u) => u.id === item.user_id)?.name || 'Teammate'}: {item.label}</button>)}
          {entries.map((event) => <button key={event.id} draggable={editable(event, me)} onDragStart={(e) => e.dataTransfer.setData('application/x-event', String(event.id))} className="events-chip" onClick={() => setEditing({ ...event })} title={`${timeOf(event.starts_at)} ${event.title}`}>{timeOf(event.starts_at)} {event.title}{event.attendee_statuses?.find((a) => a.user_id === me.id)?.status === 'declined' ? ' · Declined' : ''}</button>)}
          {tasks.slice(0, 2).map((task) => <button key={task.id} className="events-task" onClick={() => setOpenTaskId(task.id)} title={task.title}>✓ {task.title}</button>)}
        </div>;
      })}
    </div>
    {leaveDates && <div className="events-modal-back" onClick={() => setLeaveDates(null)}><form className="events-modal" onClick={(e) => e.stopPropagation()} onSubmit={markLeave}><h2>Mark personal leave</h2><label>From<input required type="date" value={leaveDates.starts_on} onChange={(e) => setLeaveDates({ ...leaveDates, starts_on: e.target.value })} /></label><label>Through<input required type="date" value={leaveDates.ends_on} onChange={(e) => setLeaveDates({ ...leaveDates, ends_on: e.target.value })} /></label><label>Label<input maxLength={100} value={leaveDates.label} onChange={(e) => setLeaveDates({ ...leaveDates, label: e.target.value })} /></label><div className="events-actions"><button type="button" className="btn" onClick={() => setLeaveDates(null)}>Cancel</button><button className="btn primary">Save leave</button></div></form></div>}
    {editing && <div className="events-modal-back" onClick={() => setEditing(null)}><form className="events-modal" onClick={(e) => e.stopPropagation()} onSubmit={save} aria-label={editing.id ? 'Edit event' : 'Schedule event'}>
      <h2>{editing.id ? canEdit ? 'Edit event' : 'Event details' : 'Schedule event'}</h2>
      {editing.id && <div className="events-responses"><strong>Invitations</strong>{editing.attendee_statuses?.map((a) => <span key={a.user_id}>{userList.find((u) => u.id === a.user_id)?.name || 'Teammate'}: {a.status}</span>)}{editing.attendee_ids?.includes(me.id) && <div className="events-actions"><button type="button" className="btn" onClick={() => respond('accepted')}>Accept</button><button type="button" className="btn" onClick={() => respond('declined')}>Decline</button></div>}</div>}
      <fieldset disabled={!canEdit} className="events-fields">
      {!editing.id && <label>Describe it naturally<input aria-label="Describe the event" value={smartText} placeholder="Review कल शाम ३ से ४ बजे तक" onChange={(e) => updateSmartText(e.target.value)} /><small className="hint">Try a date, a range, or a start time and duration. A single clear start defaults to one hour.</small></label>}
      <label>Title<input required maxLength={200} value={editing.title} onChange={(e) => { manual.current.title = true; setEditing({ ...editing, title: e.target.value }); }} /></label>
      {!editing.id && smartText.trim() && <div className="smart-schedule-preview" role="status">
        <div><strong>Event timing</strong><span>{editing.starts_at && editing.ends_at
          ? `${editing.starts_at.replace('T', ' ')} → ${editing.ends_at.replace('T', ' ')}`
          : 'Add a clear start and end, or set them below.'}</span><small>{team.timezone || 'UTC'} · Review before saving</small></div>
      </div>}
      <div className="events-times"><label>Starts<input required type="datetime-local" value={editing.starts_at} onChange={(e) => { manual.current.start = true; setEditing({ ...editing, starts_at: e.target.value }); }} /></label><label>Ends<input required type="datetime-local" value={editing.ends_at} onChange={(e) => { manual.current.end = true; setEditing({ ...editing, ends_at: e.target.value }); }} /></label></div>
      <fieldset><legend>Remind everyone</legend><div className="events-attendees">{[[1440, '1 day before'], [240, '4 hours before'], [60, '1 hour before'], [30, '30 minutes before'], [15, '15 minutes before'], [5, '5 minutes before'], [0, 'At start']].map(([minutes, label]) => <label key={minutes}><input type="checkbox" checked={(editing.reminder_minutes || []).includes(minutes)} onChange={(e) => setEditing({ ...editing, reminder_minutes: e.target.checked ? [...(editing.reminder_minutes || []), minutes] : (editing.reminder_minutes || []).filter((n) => n !== minutes) })} />{label}</label>)}</div></fieldset>
      <label>Location or link<input maxLength={300} value={editing.location} onChange={(e) => setEditing({ ...editing, location: e.target.value })} /></label>
      <label>Details<textarea rows={3} maxLength={4000} value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })} /></label>
      <fieldset><legend>Invite teammates</legend><div className="events-attendees">{userList.filter((u) => u.active && u.id !== me.id).map((u) => <label key={u.id}><input type="checkbox" checked={editing.attendee_ids.includes(u.id)} onChange={(e) => setEditing({ ...editing, attendee_ids: e.target.checked ? [...editing.attendee_ids, u.id] : editing.attendee_ids.filter((id) => id !== u.id) })} />{u.name}</label>)}</div></fieldset>
      </fieldset>
      {conflicts.length > 0 && <div className="events-warning" role="alert"><b>Time clash</b> with {conflicts.slice(0, 3).map((c) => c.label).join(', ')}{conflicts.length > 3 ? ` and ${conflicts.length - 3} more` : ''}. You can still save this event.</div>}
      <div className="events-actions">{editing.id && canEdit && <button type="button" className="btn" onClick={async () => { if (!confirm('Delete this event?')) return; try { await api(`/events/${editing.id}`, { method: 'DELETE' }); setEditing(null); } catch (e) { toast(e.message, 'error'); } }}>Delete</button>}<span className="spacer" /><button type="button" className="btn" onClick={() => setEditing(null)}>{canEdit ? 'Cancel' : 'Close'}</button>{canEdit && <button className="btn primary" disabled={busy}>Save event</button>}</div>
    </form></div>}
  </div>;
}
