import { useEffect, useState } from 'react';
import { useStore } from '../store.jsx';
import { Icon } from './ui.jsx';
import './personal-insights.css';

const dateFormat = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const date = (d) => {
  const value = new Date(d + 'T00:00:00Z');
  return Number.isFinite(+value) ? dateFormat.format(value) : d;
};
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function duration(seconds) {
  if (!seconds) return '0 min';
  if (seconds < 60) return '<1 min';
  const minutes = Math.floor(seconds / 60);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

export default function PersonalInsights({ teamId }) {
  const { api, subscribe, setOpenTaskId } = useStore();
  const [days, setDays] = useState(7);
  const [state, setState] = useState({ data: null, error: '' });
  const [revision, reload] = useState(0);

  useEffect(() => {
    let alive = true, refresh, request = 0;
    const load = () => {
      const id = ++request;
      api('/personal-insights?days=' + days, { teamId }).then((data) => {
        if (alive && request === id) setState({ data, error: '' });
      }).catch((error) => {
        if (alive && request === id) setState({ data: null, error: error.message });
      });
    };
    load();
    const unsubscribe = subscribe((message) => {
      if (message.type.startsWith('task:') || message.type.startsWith('project:') || message.type === 'team:updated') {
        clearTimeout(refresh);
        refresh = setTimeout(load, 400);
      }
    });
    return () => { alive = false; clearTimeout(refresh); unsubscribe(); };
  }, [api, days, revision, subscribe, teamId]);

  const select = (n) => {
    if (days !== n) { setState({ data: null, error: '' }); setDays(n); }
  };
  const { data, error } = state;

  return <section className="panel personal-insights" aria-labelledby="personal-insights-title">
    <div className="panel-h">
      <div>
        <h2 className="h3" id="personal-insights-title">Personal insights</h2>
        <p className="hint">Private to your Personal space.</p>
      </div>
      <div className="personal-insights-switch" role="group" aria-label="Completion and tracked time period">
        <button type="button" className={`btn sm ${days === 7 ? 'primary' : 'ghost'}`} aria-pressed={days === 7} onClick={() => select(7)}>7 days</button>
        <button type="button" className={`btn sm ${days === 30 ? 'primary' : 'ghost'}`} aria-pressed={days === 30} onClick={() => select(30)}>30 days</button>
      </div>
    </div>
    <div className="panel-b personal-insights-body">
      {error && <div role="alert">{error} <button type="button" className="btn ghost sm" onClick={() => { setState({ data: null, error: '' }); reload((n) => n + 1); }}>Retry</button></div>}
      {!data && !error && <p className="hint" role="status">Loading your insights…</p>}
      {data && <>
        <p className="hint" aria-live="polite">
          {date(data.window.from)} – {date(data.window.through)} ({data.window.timezone}), including today.
        </p>
        <dl className="personal-insights-metrics">
          <Metric label="Completed" value={data.completed} hint="Tasks in this period" />
          <Metric label="Tracked time" value={duration(data.tracked_seconds)} hint={plural(data.logged_sessions, 'logged session')} />
          <Metric label="Due next 7 days" value={data.due_next_7} hint={`Through ${date(data.deadlines.through)}`} />
          <Metric label="Overdue" value={data.overdue} hint="Open tasks due before today" alert={data.overdue > 0} />
        </dl>
        <div className="personal-insights-deadlines">
          <DeadlineList title="Overdue" items={data.overdue_tasks} total={data.overdue} empty="No overdue tasks." onOpen={setOpenTaskId} />
          <DeadlineList title="Coming up" items={data.upcoming_tasks} total={data.due_next_7} empty="Nothing due in the next 7 days." onOpen={setOpenTaskId} />
        </div>
        <details className="hint">
          <summary>What’s counted?</summary>
          <p>Task counts exclude subtasks and archived work. Completed counts use tasks still marked complete, not a historical snapshot. Tracked time counts the part of finished sessions within this period. Running timers and time tracked in teams are not included.</p>
        </details>
      </>}
    </div>
  </section>;
}

function Metric({ label, value, hint, alert = false }) {
  return <div className="personal-insights-metric">
    <dt>{label}</dt><dd className={alert ? 'personal-insights-alert' : undefined}>{value}</dd>
    <dd className="hint">{hint}</dd>
  </div>;
}

function DeadlineList({ title, items, total, empty, onOpen }) {
  return <section className="personal-insights-list">
    <h3>{title}</h3>
    {items.length ? <ul>
      {items.map((task) => <li key={task.id}>
        <button className="btn ghost sm" type="button" onClick={() => onOpen(task.id)}>
          <span>{task.title}</span><time className="hint" dateTime={task.due_date}><Icon name="calendar" size={12} />{date(task.due_date)}</time>
        </button>
      </li>)}
    </ul> : <p className="hint">{empty}</p>}
    {total > items.length && <p className="hint">Showing {items.length} of {plural(total, 'task')}.</p>}
  </section>;
}
