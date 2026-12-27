import FoldlingDock from '../components/FoldlingDock.jsx';
import { createPortal } from 'react-dom';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { useStore } from '../store.jsx';
import { AvatarStack, Icon } from '../components/ui.jsx';
import { interpretSchedule, teamReferenceDate, toTeamInstant } from '../smart-schedule.js';
import { clockText } from '../lib.js';
import { EventComposer } from './EventComposer.jsx';

import CalendarWeek, { MiniMonth, useTeamClock } from './CalendarWeek.jsx';
import { calendarRangeLabel, dateFromString, dateOf, dayEventTime, eventColour, timeFromMinutes, inCalendarDay, localDate, shiftDate, stamp, timeOf, weekOf } from './calendar-dates.js';
import './calendar-workspace.css';

const dayLabel = (day, options) => dateFromString(day).toLocaleDateString(undefined, options);
const dayCount = (n, singular, plural = singular + 's') => `${n} ${n === 1 ? singular : plural}`;
const blank = (date) => ({ title: '', description: '', location: '', starts_at: stamp(date, '09:00'), ends_at: stamp(date, '10:00'), attendee_ids: [], reminder_minutes: [] });
const overlaps = (a, b) => a.starts_at < b.ends_at && b.starts_at < a.ends_at;
const teamToday = (timeZone) => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date()).map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
};
const shiftWall = (wall, minutes) => new Date(Date.parse(`${wall}Z`) + minutes * 60000).toISOString().slice(0, 16);
const editable = (event, me) => !event.id || event.creator_id === me.id || ['admin', 'manager'].includes(me.role);

export default function Events({ draft, onDraftUsed }) {
  const { taskList, userList, me, team, route, subscribe, toast, setOpenTaskId, setRoute } = useStore();
  const [events, setEvents] = useState([]);
  const [loadState, setLoadState] = useState(null);
  const fetchSequence = useRef(0);
  const agendaTitle = useRef(null);
  const [leave, setLeave] = useState([]);
  // Your own Google, Outlook or Apple calendars, read-only and visible only to you
  const [external, setExternal] = useState({ events: [], calendars: [] });
  const [leaveDates, setLeaveDates] = useState(null);
  const [view, setView] = useState(() => window.matchMedia('(max-width: 820px)').matches ? 'day' : 'month');
  const [messageSource, setMessageSource] = useState(null);
  const [editing, setEditing] = useState(null);
  const [smartText, setSmartText] = useState('');
  const manual = useRef({ title: false, start: false, end: false });
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState('');
  const dismiss = () => { setSaveError(''); setEditing(null); setMessageSource(null); if (route.view === 'events' && route.id) setRoute({ view: 'events' }, 'replace'); };
  const [month, setMonth] = useState(() => new Date(`${teamToday(team.timezone || 'UTC')}T12:00`));
  useEffect(() => {
    if (!route.id) return;
    api(`/events/${route.id}`).then((event) => { setMonth(new Date(`${dateOf(event.starts_at)}T12:00`)); setEditing(event); }).catch((error) => toast(error.message, 'error'));
  }, [route.id, toast]);
  useEffect(() => {
    if (!draft) return;
    const day = teamToday(team.timezone || 'UTC');
    const source = draft.source;
    const smart = source?.smart;
    // A message was already read (title, time, guests); a typed draft is read here.
    const parsed = smart
      ? { title: smart.title, date: smart.start?.slice(0, 10) || null, time: smart.start?.slice(11) || null, end: smart.end }
      : interpretSchedule(draft.text, { mode: 'event', referenceDate: teamReferenceDate(team.timezone), timeZone: team.timezone });
    const valid = parsed.date && parsed.time && parsed.end && parsed.end > `${parsed.date}T${parsed.time}` && toTeamInstant(parsed.date, parsed.time, team.timezone) && toTeamInstant(dateOf(parsed.end), timeOf(parsed.end), team.timezone);
    manual.current = { title: false, start: false, end: false };
    setSaveError('');
    setMessageSource(source);
    const guests = (smart?.attendee_ids || draft.attendee_ids || []).filter((id) => id !== me.id);
    setEditing({ ...blank(day), title: parsed.title.slice(0, 200),
      ...(guests.length ? { attendee_ids: guests } : {}),
      ...(source && !source.restricted ? { description: source.description.slice(0, 4000) } : {}),
      ...(draft.text || source ? { starts_at: valid ? stamp(parsed.date, parsed.time) : '', ends_at: valid ? parsed.end : '' } : {}),
    });
    setSmartText(smart ? '' : draft.text);
    onDraftUsed?.();
  }, [draft]);
  // A phone has no room for seven columns of text: its month is a grid of dates with the chosen day underneath
  const [small, setSmall] = useState(() => window.matchMedia('(max-width: 820px)').matches);
  useEffect(() => {
    const q = window.matchMedia('(max-width: 820px)'), on = () => setSmall(q.matches);
    q.addEventListener('change', on);
    return () => q.removeEventListener('change', on);
  }, []);
  const clock = useTeamClock(team.timezone || 'UTC');
  const start = new Date(month.getFullYear(), month.getMonth(), 1);
  const first = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-01`;
  const earlier = new Date(start.getFullYear(), start.getMonth() - 1, 1);
  const from = `${earlier.getFullYear()}-${String(earlier.getMonth() + 1).padStart(2, '0')}-01T00:00`;
  const later = new Date(start.getFullYear(), start.getMonth() + 2, 1);
  const to = `${later.getFullYear()}-${String(later.getMonth() + 1).padStart(2, '0')}-01T00:00`;
  const rangeKey = `${team.id}:${from}`;
  const refresh = (quiet = false) => {
    const seq = ++fetchSequence.current;
    if (!quiet) setLoadState({ key:rangeKey, status:'loading' });
    Promise.allSettled([
      api(`/events?from=${from}&to=${to}`, {teamId:team.id}),
      api(`/events/leave?from=${from.slice(0, 10)}&to=${to.slice(0, 10)}`, {teamId:team.id}),
      api(`/calendars/events?from=${from}&to=${to}`, {teamId:team.id}),
    ]).then(([ev, lv, ext])=>{
      if (seq !== fetchSequence.current) return;
      if (ext.status === 'fulfilled') setExternal({ events: (ext.value.events || []).map((e) => ({ ...e, external: true })), calendars: ext.value.calendars || [] });
      if (ev.status === 'fulfilled') setEvents(ev.value);
      if (lv.status === 'fulfilled') setLeave(lv.value);
      setLoadState({key:rangeKey, status:ev.status === 'fulfilled' && lv.status === 'fulfilled' ? 'ready' : 'error'});
    });
  };
  useEffect(() => { setEvents([]); setLeave([]); setExternal({ events: [], calendars: [] }); refresh(); return () => { fetchSequence.current++; }; }, [rangeKey, to]);
  useEffect(() => subscribe((m) => {
    if (!m.type.startsWith('event:')) return;
    if (m.type.startsWith('event:leave-')) { refresh(true); return; }
    setEvents((old) => {
      const next = old.filter((e) => e.id !== m.payload.id);
      if (m.type !== 'event:deleted' && m.payload.starts_at < to && m.payload.ends_at > from) next.push(m.payload);
      return next.sort((a, b) => a.starts_at.localeCompare(b.starts_at));
    });
  }), [subscribe, from, to, team.id]);
  const days = useMemo(() => {
    const offset = (start.getDay() + 6) % 7;
    return Array.from({ length: Math.ceil((offset + new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate()) / 7) * 7 }, (_, i) => {
      const d = new Date(start.getFullYear(), start.getMonth(), 1 + i - offset);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    });
  }, [first]);
  const selected = localDate(month);
  const today = teamToday(team.timezone || 'UTC');
  const week = weekOf(month);
  const visibleDays = view === 'month' ? days : view === 'day' ? [selected] : view === 'work-week' ? week.slice(0,5) : week;
  const relevantTasks = useMemo(() => taskList.filter(t => !t.archived_at && t.status !== 'done' && t.due_date), [taskList]);
  const cachedDay = (day) => {
    const tomorrow = localDate(shiftDate(dateFromString(day),1,'day'));
    const entries = [...events, ...external.events].filter(e => inCalendarDay(e,day,tomorrow)).sort((a, b) => a.starts_at.localeCompare(b.starts_at));
    const busy = entries.filter((e) => !e.free && !(e.external && e.all_day));
    const absences = leave.filter(item => item.starts_on <= day && item.ends_on >= day);
    const tasks = relevantTasks.filter(t => t.due_date === day);
    const clipped = (item) => ({
      starts_at: item.starts_at < stamp(day,'00:00') ? stamp(day,'00:00') : item.starts_at,
      ends_at: item.ends_at > stamp(tomorrow,'00:00') ? stamp(tomorrow,'00:00') : item.ends_at,
    });
    const collision = busy.some((e, i) => busy.slice(i+1).some(other=>overlaps(clipped(e),clipped(other)))) ||
      busy.some(e=>tasks.some(t=>(t.start_date || t.start_time) && overlaps(clipped(e), clipped({starts_at:stamp(t.start_date || t.due_date,t.start_time || '00:00'), ends_at:stamp(t.due_date,t.due_time || '23:59')}))));
    return { entries, absences, tasks, collision };
  };
  const dayData = new Map([...new Set([...visibleDays,...(view==='day' ? week : [])])].map(day=>[day,cachedDay(day)]));
  const conflicts = editing ? [
    ...events.filter((e) => e.id !== editing.id && overlaps(e, editing)).map((e) => ({ key: `e${e.id}`, label: e.title })),
    ...external.events.filter((e) => !e.free && !e.all_day && overlaps(e, editing)).map((e) => ({ key: e.id, label: `${e.title} (${e.calendar})` })),
    ...taskList.filter((t) => !t.archived_at && t.status !== 'done' && t.due_date && (t.start_date || t.start_time) && overlaps({ starts_at: stamp(t.start_date || t.due_date, t.start_time || '00:00'), ends_at: stamp(t.due_date, t.due_time || '23:59') }, editing)).map((t) => ({ key: `t${t.id}`, label: `Task: ${t.title}` })),
  ] : [];
  const canEdit = editing && editable(editing, me);
  const openNew = (date, time) => { setMessageSource(null); manual.current = { title: false, start: false, end: false }; setSmartText(''); 
    if (!time) { setEditing(blank(date)); return; }
    const until = shiftWall(stamp(date, time), 60);
    setEditing({ ...blank(date), starts_at: stamp(date, time), ends_at: until });
  };
  const updateSmartText = (text) => {
    setSaveError('');
    setSmartText(text);
    const parsed = interpretSchedule(text, { mode: 'event', referenceDate: teamReferenceDate(team.timezone), timeZone: team.timezone });
    const valid = parsed.date && parsed.time && parsed.end && toTeamInstant(parsed.date, parsed.time, team.timezone) && toTeamInstant(dateOf(parsed.end), timeOf(parsed.end), team.timezone);
    setEditing((old) => ({ ...old,
      title: manual.current.title ? old.title : parsed.title.slice(0, 200),
      starts_at: manual.current.start ? old.starts_at : (text || messageSource) ? valid ? stamp(parsed.date, parsed.time) : '' : blank(teamToday(team.timezone || 'UTC')).starts_at,
      ends_at: manual.current.end ? old.ends_at : (text || messageSource) ? valid ? parsed.end : '' : blank(teamToday(team.timezone || 'UTC')).ends_at,
    }));
  };
  const save = async (e) => {
    e.preventDefault();
    if (busy || !canEdit) return;
    setSaveError('');
    if (editing.starts_at >= editing.ends_at) { setSaveError('The event must end after it starts.'); return; }
    setBusy(true);
    try {
      const saved = await api(`/events${editing.id ? `/${editing.id}` : ''}`, { method: editing.id ? 'PATCH' : 'POST', body: editing });
      setEvents((old) => [...old.filter((event) => event.id !== saved.id), saved].sort((a, b) => a.starts_at.localeCompare(b.starts_at)));
      const day = new Date(`${dateOf(saved.starts_at)}T12:00`);
      if (Number.isFinite(day.getTime())) setMonth(day);
      dismiss();
      toast(editing.id ? 'Event updated' : 'Event scheduled', 'success');
    } catch (err) { setSaveError(err.message); }
    finally { setBusy(false); }
  };
  const move = async (event, date, time) => {
    if (!editable(event, me)) return;
    const duration = Date.parse(`${event.ends_at}Z`) - Date.parse(`${event.starts_at}Z`);
    const starts_at = stamp(date, time || timeOf(event.starts_at));
    if (starts_at === event.starts_at) return;
    const ends_at = new Date(Date.parse(`${starts_at}Z`) + duration).toISOString().slice(0, 16);
    try { await api(`/events/${event.id}`, { method: 'PATCH', body: { starts_at, ends_at } }); } catch (e) { toast(e.message, 'error'); }
  };
  const shift = (n) => setMonth(old => shiftDate(old,n,view));
  const openDay = (day) => {
    setMonth(dateFromString(day));
    setView('day');
    requestAnimationFrame(()=>agendaTitle.current?.focus({preventScroll:true}));
  };
  const removeLeave = (item) => {
    if (!confirm('Remove this leave?')) return;
    api(`/events/leave/${item.id}`, {method:'DELETE'}).then(()=>refresh(true)).catch(e=>toast(e.message,'error'));
  };
  const agenda = dayData.get(selected);
  const rangePending = loadState?.key !== rangeKey || loadState.status === 'loading';
  const rangeError = loadState?.key === rangeKey && loadState.status === 'error';
  const displayPeriod = view === 'month' ? start.toLocaleDateString(undefined,{month:'long',year:'numeric'}) :
    view === 'day' ? dayLabel(selected,{weekday:'long',month:'long',day:'numeric'}) : calendarRangeLabel(visibleDays[0],visibleDays.at(-1));
  const leaveLabel = (item) => `${userList.find(u=>u.id === item.user_id)?.name || 'Teammate'}: ${item.label}`;
  const leaveItem = (item) => item.user_id === me.id ?
    <button key={`leave-${item.id}`} className="events-leave" onClick={()=>removeLeave(item)} title="Remove your leave"><Icon name="moon" size={14} />{leaveLabel(item)}</button> :
    <span key={`leave-${item.id}`} className="events-leave"><Icon name="moon" size={14} />{leaveLabel(item)}</span>;
  const eventOpen = (event) => setEditing({ ...event });
  const dragOver = e => e.preventDefault();
  const drop = (e, day) => {
    e.preventDefault();
    const id = Number(e.dataTransfer.getData('application/x-event'));
    const event = events.find(v => v.id === id);
    if (event) move(event, day);
  };
  // Times as the person writes them: "9:30 am – 10:30 am", or "From…" and "Until…" when it runs over midnight
  const spanText = (event, day) => dayEventTime(event, day).replace(/\d{2}:\d{2}/g, (t) => clockText(t)).replace('–', ' – ');
  const renderEvent = (event, day, full = false) => {
    const time = event.all_day ? 'All day' : spanText(event, day);
    const short = event.all_day || dateOf(event.starts_at) < day ? '' : clockText(timeOf(event.starts_at)).replace(/:00/, '');
    const colour = { '--c': event.external ? event.color : eventColour(event.title) };
    const past = event.ends_at <= stamp(today, timeFromMinutes(clock));
    if (event.external) {
      return <div key={event.id} role="note" className={`${full ? 'agenda-item' : 'cal-pill'} calendar-external ${past ? 'is-past' : ''}`} style={colour}
        title={`${time}: ${event.title} · ${event.calendar} (only you see this)`}>
        {full ? <><span className="agenda-time">{time}</span><span className="agenda-card"><strong>{event.title}</strong><small>{[event.location, event.calendar].filter(Boolean).join(' · ')}</small></span></>
          : <><strong>{event.title}</strong>{short && <span>{short}</span>}</>}
      </div>;
    }
    const status = event.attendee_statuses?.find(a=>a.user_id === me.id)?.status;
    const names = (event.attendee_ids || []).filter(id => id !== me.id);
    return <button key={`event-${event.id}`} type="button" draggable={editable(event, me)} onDragStart={e=>e.dataTransfer.setData('application/x-event',String(event.id))}
      className={`${full ? 'agenda-item' : 'cal-pill'} ${past ? 'is-past' : ''} ${status === 'declined' ? 'is-declined' : ''}`} style={colour} onClick={()=>eventOpen(event)} title={`${time}: ${event.title}`}>
      {full ? <><span className="agenda-time">{time}</span>
        <span className="agenda-card"><strong>{event.title}</strong>{event.location && <small>{event.location}</small>}{status==='declined' && <small>Declined</small>}{names.length > 0 && <AvatarStack ids={names} size={24} />}</span></>
        : <><strong>{event.title}</strong>{short && <span>{short}</span>}</>}
    </button>;
  };
  const renderTask = (task, full = false) => <button key={`task-${task.id}`} type="button" className={full ? 'agenda-item is-task' : 'cal-pill is-task'} onClick={()=>setOpenTaskId(task.id)} title={task.title}>
    {full ? <><span className="agenda-time">{task.due_time ? `Due ${clockText(task.due_time)}` : 'No due time'}</span><span className="agenda-card"><i aria-hidden="true" /><strong>{task.title}</strong></span></>
      : <><i aria-hidden="true" /><strong>{task.title}</strong></>}
  </button>;
  const timeline = agenda ? [
    ...agenda.entries.map(e=>({ time:dateOf(e.starts_at) < selected ? '00:00' : timeOf(e.starts_at), node:renderEvent(e,selected,true) })),
    ...agenda.tasks.map(t=>({ time:t.due_time || '24:00', node:renderTask(t,true) })),
    // Only between things: on an empty day the picture says it all
    ...(selected === today && agenda.entries.length + agenda.tasks.length ? [{ time: timeFromMinutes(clock), node: <div key="now" className="agenda-now"><span>{clockText(timeFromMinutes(clock))}</span><i aria-hidden="true" /></div> }] : []),
  ].sort((a,b)=>a.time.localeCompare(b.time)) : [];
  const respond = async (status) => { try { const updated = await api(`/events/${editing.id}/response`, { method: 'PATCH', body: { status } }); setEditing(updated); } catch (e) { toast(e.message, 'error'); } };
  const markLeave = async (e) => { e.preventDefault(); try { await api('/events/leave', { method: 'POST', body: leaveDates }); setLeaveDates(null); refresh(); } catch (err) { toast(err.message, 'error'); } };
  const agendaPanel = agenda && <section className="events-calendar events-view-day agenda-surface" aria-label="Team events calendar">
      {view === 'day' && <div className="agenda-week" role="group" aria-label="Choose a day this week">
        {week.map(day=>{
          const d = dayData.get(day);
          const count = d.entries.length+d.tasks.length;
          return <button key={day} type="button" aria-pressed={day===selected} aria-current={day===today ? 'date':undefined}
            aria-label={`${dayLabel(day,{weekday:'long',month:'long',day:'numeric'})}${count ? ', '+dayCount(count,'item') : ''}`} onClick={()=>setMonth(dateFromString(day))}>
            <span>{dayLabel(day,{weekday:'short'})}</span><strong>{Number(day.slice(-2))}</strong><i aria-hidden="true" data-busy={count>0 || undefined} />
          </button>;
        })}
      </div>}
      <div className="agenda-heading"><div><h3 ref={agendaTitle} tabIndex={-1}>Day agenda</h3>
        <span>{rangePending ? 'Loading calendar…' : [dayCount(agenda.entries.length,'event'),dayCount(agenda.tasks.length,'task due','tasks due')].join(' · ')}</span></div>
        {agenda.collision && <span className="events-conflict"><Icon name="clock" size={13} /> Time clash</span>}
      </div>
      {agenda.absences.length > 0 && <div className="agenda-leave" aria-label="Out of office">{agenda.absences.map(leaveItem)}</div>}
      <div className="agenda-timeline" onDragOver={dragOver} onDrop={e=>drop(e,selected)}>
        {timeline.length ? timeline.map(item=>item.node) : !rangePending && !rangeError && <div className="agenda-clear">
          <Icon name="calendar" size={22} /><b>Nothing scheduled</b><span>No events or tasks due on this day.</span>
        </div>}
      </div>
    </section>;
  const miniMonth = <MiniMonth month={month} days={days} selected={selected} today={today} countFor={(day)=>{ const d = cachedDay(day); return d.entries.length + d.tasks.length; }} onPick={(day)=>setMonth(dateFromString(day))} />;
  return <div className="content events-page" data-cal-view={view}>
    <section className="events-toolbar calendar-mast" aria-label="Calendar controls">
      <div className="calendar-period"><h2 aria-live="polite">{displayPeriod}</h2><span className="calendar-zone"><Icon name="clock" size={14} /> Times in {team.timezone || 'UTC'}</span></div>
      <div className="calendar-controls">
        <div className="calendar-step" role="group" aria-label="Move through calendar">
          <button className="btn ghost" onClick={() => shift(-1)} aria-label="Previous period"><Icon name="left" size={17} /></button>
          <button className="btn ghost" onClick={() => setMonth(dateFromString(today))}>Today</button>
          <button className="btn ghost" onClick={() => shift(1)} aria-label="Next period"><Icon name="chevron" size={17} /></button>
        </div>
        <div className="calendar-views" role="group" aria-label="Choose view">
          {[['day','Day'],['week','Week'],['work-week','Work week'],['month','Month']].map(([id,name])=><button key={id} type="button" aria-pressed={view===id} onClick={()=>setView(id)}>{name}</button>)}
        </div>
        <select className="select" aria-label="Calendar view" value={view} onChange={e=>setView(e.target.value)}><option value="day">Day</option><option value="week">Week</option><option value="work-week">Work week</option><option value="month">Month</option></select>
      </div>
      <div className="calendar-actions">
        <button className="btn ghost" onClick={()=>setLeaveDates({starts_on:selected,ends_on:selected,label:'Out of office'})}><Icon name="moon" size={16} /> Mark leave</button>
        <button className="btn primary events-schedule-trigger" onClick={()=>openNew(selected)}><Icon name="plus" size={16} /> Schedule event</button>
      </div>
    </section>
    <div className="calendar-mine" aria-label="Your other calendars">
      {external.calendars.length ? <>
        {external.calendars.map((c) => <span key={c.id} className="calendar-mine-chip" title={c.last_error ? `Couldn’t read it: ${c.last_error}` : undefined}><i style={{ background: c.color }} aria-hidden="true" />{c.name}{c.last_error ? ' ⚠' : ''}</span>)}
        <span className="calendar-mine-note">Only you see these</span>
        <button type="button" className="btn ghost sm" onClick={() => setRoute({ view: 'integrations', connector: 'ical' })}>Manage</button>
      </> : <button type="button" className="btn ghost sm" onClick={() => setRoute({ view: 'integrations', connector: 'google' })}><Icon name="calendar" size={14} /> See your Google or Outlook calendar here</button>}
    </div>
    {rangeError && <div className="calendar-load-note" role="alert">Some calendar entries couldn’t be loaded. <button className="btn ghost sm" onClick={()=>refresh()}>Try again</button></div>}
    {view === 'day' ? <div className="cal-day">{agendaPanel}
      {miniMonth}
    </div> : view === 'month' && small ? <div className="cal-phone-month">{miniMonth}{agendaPanel}
    </div> : view !== 'month' ? <CalendarWeek key={visibleDays[0]+view} view={view} days={visibleDays} today={today} timeZone={team.timezone || 'UTC'} dataFor={(day)=>dayData.get(day)}
      leaveItem={leaveItem} canMove={(event)=>editable(event,me)} onOpenEvent={eventOpen} onOpenTask={(task)=>setOpenTaskId(task.id)} onOpenDay={openDay} onNew={openNew} onMove={move} />
    : <section key={first} className="calendar-grid-frame" aria-label="Team events calendar" tabIndex={0}>
      <div className={`events-calendar events-view-${view}`}>
        {visibleDays.slice(0,7).map(day=><b key={day} className="events-dow">{dayLabel(day,{weekday:'short'})}</b>)}
        {visibleDays.map(day=>{
          const {entries,absences,tasks,collision} = dayData.get(day);
          const combined = [...absences.map(leaveItem),...entries.map(event=>renderEvent(event,day)),...tasks.map(t=>renderTask(t))];
          const preview = combined.slice(0,3);
          const remaining = combined.length-preview.length;
          return <div key={day} className={`events-day ${day===today ? 'today':''} ${!day.startsWith(first.slice(0,7)) ? 'other':''} ${[0,6].includes(dateFromString(day).getDay()) ? 'weekend':''}`} onDragOver={dragOver} onDrop={e=>drop(e,day)}>
            <div className="calendar-cell-head"><button className="events-day-number" onClick={()=>openNew(day)} aria-label={`${new Date(day + 'T00:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}, schedule an event`} aria-current={day===today?'date':undefined}>{Number(day.slice(-2))}</button>
              {collision && <span className="events-conflict" title="Time clash"><Icon name="clock" size={13} /><span>Clash</span></span>}
            </div>
            {preview}
            {remaining > 0 && <button className="calendar-more" aria-label={`Show ${dayCount(remaining,'more item')} on ${day}`} onClick={()=>openDay(day)}>+{remaining} more</button>}
          </div>;
        })}
      </div>
    </section>}
    <FoldlingDock id="calendar-margin" />
    {leaveDates && createPortal(<div className="events-modal-back" onClick={() => setLeaveDates(null)}><form className="events-modal" onClick={(e) => e.stopPropagation()} onSubmit={markLeave}><h2>Mark personal leave</h2><label>From<input required type="date" value={leaveDates.starts_on} onChange={(e) => setLeaveDates({ ...leaveDates, starts_on: e.target.value })} /></label><label>Through<input required type="date" value={leaveDates.ends_on} onChange={(e) => setLeaveDates({ ...leaveDates, ends_on: e.target.value })} /></label><label>Label<input maxLength={100} value={leaveDates.label} onChange={(e) => setLeaveDates({ ...leaveDates, label: e.target.value })} /></label><div className="events-actions"><button type="button" className="btn" onClick={() => setLeaveDates(null)}>Cancel</button><button className="btn primary">Save leave</button></div></form></div>, document.body)}
    {editing && <EventComposer event={editing} canEdit={canEdit} timeZone={team.timezone || 'UTC'} people={userList} me={me}
      smartText={smartText} updateSmartText={updateSmartText} conflicts={conflicts} busy={busy} saveError={saveError}
      messageSource={!editing.id ? messageSource : null}
      onCopyMessage={messageSource?.restricted && !editing.description ? () => {
        // The title and time were already read; this only adds the full private message as details.
        if (!editing.title) { manual.current.title = false; updateSmartText(messageSource.headline.slice(0, 200)); }
        setEditing(old => ({ ...old, description: messageSource.description.slice(0, 4000) }));
      } : null}
      close={dismiss} save={save} respond={respond} remove={async () => {
        if (!confirm('Delete this event?')) return;
        try { await api(`/events/${editing.id}`, { method: 'DELETE' }); dismiss(); } catch (e) { setSaveError(e.message); }
      }} update={(values) => {
        if ('title' in values) manual.current.title = true;
        if ('starts_at' in values) manual.current.start = true;
        if ('ends_at' in values) manual.current.end = true;
        setSaveError('');
        setEditing((old) => ({ ...old, ...values }));
      }} />}
  </div>;
}
