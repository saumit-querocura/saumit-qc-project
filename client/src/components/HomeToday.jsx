import { useEffect, useState } from 'react';
import { useStore } from '../store.jsx';
import { api } from '../api.js';
import { Icon } from './ui.jsx';
import './home-today.css';

const clock = (hhmm) => {
  if (!hhmm) return '';
  const [h, m] = hhmm.split(':').map(Number);
  return new Date(2000, 0, 1, h, m).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
};

/** Today in time order: my events and the tasks due today. One glance answers "what's on?" */
export default function HomeToday({ today, tasks }) {
  const { teamId, setOpenTaskId, setRoute } = useStore();
  const [events, setEvents] = useState(null);
  useEffect(() => {
    let live = true;
    api(`/events?from=${today}T00:00&to=${today}T23:59`, { teamId })
      .then((list) => { if (live) setEvents(Array.isArray(list) ? list : []); })
      .catch(() => { if (live) setEvents([]); });
    return () => { live = false; };
  }, [today, teamId]);
  const items = [
    ...(events || []).map((e) => ({ key: `e${e.id}`, kind: 'event', at: e.starts_at.slice(11, 16), end: e.ends_at?.slice(0, 10) === today ? e.ends_at.slice(11, 16) : '', title: e.title, open: () => setRoute({ view: 'events', id: e.id }) })),
    // Deadlines with a time of day belong on the timeline; the rest are already in Up next.
    ...tasks.filter((t) => t.due_date === today && t.due_time && t.status !== 'done').map((t) => ({ key: `t${t.id}`, kind: 'task', at: t.due_time, title: t.title, open: () => setOpenTaskId(t.id) })),
  ].sort((a, b) => (a.at || '99').localeCompare(b.at || '99'));
  const untimed = tasks.filter((t) => t.due_date === today && !t.due_time && t.status !== 'done').length;
  const now = new Date();
  const nowAt = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  return (
    <section className="soft-panel home-today" aria-labelledby="home-today-title">
      <header className="soft-h">
        <h2 id="home-today-title">Today</h2>
        <button className="btn ghost sm" onClick={() => setRoute({ view: 'events' })}>Calendar <Icon name="chevron" size={13} /></button>
      </header>
      {events === null ? <p className="muted small home-today-empty">Loading…</p>
        : items.length ? <ol className="home-today-list">
          {items.map((item) => (
            <li key={item.key} data-kind={item.kind} data-past={item.at && (item.end || item.at) < nowAt ? '' : undefined}>
              <button type="button" onClick={item.open}>
                <span className="ht-time">{item.at ? clock(item.at) : item.kind === 'task' ? 'Due' : 'All day'}{item.end ? <small>{clock(item.end)}</small> : null}</span>
                <span className="ht-mark" aria-hidden="true" />
                <span className="ht-title">{item.title}<small>{item.kind === 'event' ? 'Event' : 'Task due'}</small></span>
              </button>
            </li>
          ))}
        </ol>
        : <p className="muted small home-today-empty">{untimed ? 'No meetings or timed deadlines today.' : 'Nothing scheduled today. A clear run at your top task.'}</p>}
      {untimed > 0 && events !== null && <button type="button" className="home-today-more" onClick={() => setRoute({ view: 'myday' })}>
        {untimed === 1 ? '1 more task due today' : `${untimed} more tasks due today`} <Icon name="chevron" size={12} /></button>}
    </section>
  );
}
