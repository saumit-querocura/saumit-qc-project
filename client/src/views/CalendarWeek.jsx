// The week with its hours: meetings stand where they happen, a line shows the time now,
// an empty spot schedules something at that hour, and your own meetings can be dragged to another time.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Icon } from '../components/ui.jsx';
import { clockText } from '../lib.js';
import { dateFromString, dateOf, eventColour, minutesOf, shiftDate, sideBySide, stamp, timeFromMinutes, timeOf, localDate } from './calendar-dates.js';

const HOUR = 54;                 // height of one hour
const SNAP = 15;                 // dragging and clicking land on quarter hours
const DAY = 24 * 60;
const label = (day, options) => dateFromString(day).toLocaleDateString(undefined, options);

/** The team's clock, as minutes since midnight; ticks twice a minute. */
export function useTeamClock(timeZone) {
  const read = () => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).map((x) => [x.type, x.value]));
    return Number(p.hour) * 60 + Number(p.minute);
  };
  const [now, setNow] = useState(read);
  useEffect(() => { setNow(read()); const t = setInterval(() => setNow(read()), 30000); return () => clearInterval(t); }, [timeZone]); // eslint-disable-line react-hooks/exhaustive-deps
  return now;
}

export default function CalendarWeek({ days, today, timeZone, dataFor, leaveItem, canMove, onOpenEvent, onOpenTask, onOpenDay, onNew, onMove, view }) {
  const scroller = useRef(null);
  const now = useTeamClock(timeZone);
  const [target, setTarget] = useState(null); // where a dragged meeting would land
  const start = useRef(null);
  if (start.current === null) start.current = days.includes(today) ? Math.max(0, Math.min(now - 90, 15 * 60)) : 8 * 60;
  useLayoutEffect(() => { 
    const el = scroller.current;
    if (!el) return;
    el.scrollTop = (start.current / 60) * HOUR;
    // On a phone the week is wider than the screen: bring today into view
    const head = el.querySelector('.cal-week-head[aria-current]');
    if (head && el.scrollWidth > el.clientWidth) el.scrollLeft = head.offsetLeft - el.clientWidth / 2;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const spot = (e, grab = 0) => {
    const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
    return Math.max(0, Math.min(DAY - SNAP, Math.round(((y / HOUR) * 60 - grab) / SNAP) * SNAP));
  };
  const drag = useRef(null);
  const columns = { gridTemplateColumns: `var(--cal-hours) repeat(${days.length}, minmax(0, 1fr))` };

  const whole = new Map(), timed = new Map();
  for (const day of days) {
    const { entries, tasks, absences } = dataFor(day);
    const next = localDate(shiftDate(dateFromString(day), 1, 'day'));
    const all = [], hours = [];
    for (const e of entries) {
      const from = dateOf(e.starts_at) < day ? 0 : minutesOf(timeOf(e.starts_at));
      const to = e.ends_at >= stamp(next, '00:00') ? DAY : minutesOf(timeOf(e.ends_at));
      if (e.all_day || (from === 0 && to === DAY)) all.push({ event: e });
      else hours.push({ event: e, key: `e${e.id}`, from, to: Math.max(to, from + 25), real: to });
    }
    for (const t of tasks) {
      if (!t.due_time) { all.push({ task: t }); continue; }
      const to = Math.max(25, minutesOf(t.due_time));
      hours.push({ task: t, key: `t${t.id}`, from: to - 25, to });
    }
    whole.set(day, { all, absences });
    timed.set(day, sideBySide(hours));
  }
  const anyWhole = days.some((d) => whole.get(d).all.length || whole.get(d).absences.length);

  const eventPill = (e) => (e.external
    ? <div key={e.id} role="note" className="cal-pill calendar-external" style={{ '--c': e.color }} title={`${e.title} · ${e.calendar} (only you see this)`}><strong>{e.title}</strong></div>
    : <button key={e.id} type="button" className="cal-pill" style={{ '--c': eventColour(e.title) }} onClick={() => onOpenEvent(e)} title={e.title}><strong>{e.title}</strong></button>);
  const taskPill = (t) => <button key={`t${t.id}`} type="button" className="cal-pill is-task" onClick={() => onOpenTask(t)} title={t.title}><i aria-hidden="true" /><strong>{t.title}</strong></button>;

  return <section className="cal-week" aria-label="Team events calendar" data-days={days.length} data-view={view}>
    <div className="cal-week-scroll" ref={scroller} tabIndex={0} role="group" aria-label="Hours of the day">
      <div className="cal-week-top">
        <div className="cal-week-heads" style={columns}>
          <span aria-hidden="true" />
          {days.map((day) => <button key={day} type="button" className="cal-week-head" onClick={() => onOpenDay(day)} aria-current={day === today ? 'date' : undefined}
            aria-label={label(day, { weekday: 'long', day: 'numeric', month: 'long' })}>
            <span>{label(day, { weekday: 'short' })}</span><b>{Number(day.slice(-2))}</b>
            {dataFor(day).collision && <span className="events-conflict" title="Time clash"><Icon name="clock" size={13} /></span>}
          </button>)}
        </div>
        {anyWhole && <div className="cal-week-whole" style={columns}>
          <span className="cal-week-side">All day</span>
          {days.map((day) => <div key={day}>{whole.get(day).absences.map(leaveItem)}{whole.get(day).all.map((x) => (x.event ? eventPill(x.event) : taskPill(x.task)))}</div>)}
        </div>}
      </div>
      <div className="cal-week-body" style={{ ...columns, height: 24 * HOUR, '--hour': `${HOUR}px` }}>
        <div className="cal-week-hours" aria-hidden="true">{Array.from({ length: 23 }, (_, i) => <span key={i} style={{ top: (i + 1) * HOUR }}>{clockText(`${i + 1}:00`).replace(/:00/, '')}</span>)}</div>
        {days.map((day) => {
          const weekend = [0, 6].includes(dateFromString(day).getDay());
          return <div key={day} className={`cal-week-day ${day === today ? 'is-today' : ''} ${weekend ? 'is-weekend' : ''}`}
            onClick={(e) => { if (e.target === e.currentTarget) onNew(day, timeFromMinutes(Math.floor(((e.clientY - e.currentTarget.getBoundingClientRect().top) / HOUR) * 2) * 30)); }}
            onDragOver={(e) => { if (!drag.current) return; e.preventDefault(); const from = spot(e, drag.current.grab); if (target?.day !== day || target.from !== from) setTarget({ day, from }); }}
            onDrop={(e) => { e.preventDefault(); const d = drag.current; drag.current = null; setTarget(null); if (d) onMove(d.event, day, timeFromMinutes(spot(e, d.grab))); }}>
            {target?.day === day && drag.current && <div className="cal-drop" aria-hidden="true" style={{ top: (target.from / 60) * HOUR, height: (Math.min(drag.current.length, DAY - target.from) / 60) * HOUR }}>{clockText(timeFromMinutes(target.from))}</div>}
            {timed.get(day).map((x) => {
              const place = { top: (x.from / 60) * HOUR + 1, height: ((x.to - x.from) / 60) * HOUR - 3, insetInlineStart: `calc(${(x.column / x.columns) * 100}% + 2px)`, width: `calc(${100 / x.columns}% - 5px)` };
              if (x.task) return <button key={x.key} type="button" className="cal-block is-task" style={place} onClick={() => onOpenTask(x.task)} title={x.task.title}><strong>{x.task.title}</strong></button>;
              const e = x.event, time = `${clockText(timeFromMinutes(x.from))} – ${clockText(timeFromMinutes(x.real % DAY))}`;
              const length = x.to - x.from, narrow = x.columns > 1;
              const inner = <><strong className={length < 75 ? 'one-line' : ''}>{e.title}</strong>{length >= 45 && <span>{narrow ? clockText(timeFromMinutes(x.from)) : time}</span>}{length >= 75 && e.location && <span>{e.location}</span>}</>;
              const past = day < today || (day === today && x.to <= now);
              if (e.external) return <div key={x.key} role="note" className={`cal-block calendar-external ${past ? 'is-past' : ''}`} style={{ ...place, '--c': e.color }} title={`${time}: ${e.title} · ${e.calendar} (only you see this)`}>{inner}</div>;
              const move = canMove(e);
              return <button key={x.key} type="button" className={`cal-block ${past ? 'is-past' : ''}`} style={{ ...place, '--c': eventColour(e.title) }} title={`${time}: ${e.title}`} aria-label={`${time}: ${e.title}`}
                draggable={move} onClick={() => onOpenEvent(e)} onDragEnd={() => { drag.current = null; setTarget(null); }}
                onDragStart={(ev) => {
                  ev.dataTransfer.setData('application/x-event', String(e.id));
                  drag.current = { event: e, grab: ((ev.clientY - ev.currentTarget.getBoundingClientRect().top) / HOUR) * 60, length: x.real - x.from };
                }}>{inner}</button>;
            })}
            {day === today && <div className="cal-now" style={{ top: (now / 60) * HOUR }} aria-hidden="true"><i /></div>}
          </div>;
        })}
      </div>
    </div>
  </section>;
}

/** A small month beside the day: jump to any date, with dots on the busy ones. */
export function MiniMonth({ month, days, selected, today, countFor, onPick }) {
  const inMonth = localDate(month).slice(0, 7);
  return <aside className="cal-mini" aria-label="Choose a date">
    <h3>{month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h3>
    <div className="cal-mini-grid">
      {days.slice(0, 7).map((d) => <span key={d} aria-hidden="true">{label(d, { weekday: 'narrow' })}</span>)}
      {days.map((d) => <button key={d} type="button" className={d.startsWith(inMonth) ? '' : 'other'} aria-pressed={d === selected} aria-current={d === today ? 'date' : undefined}
        aria-label={label(d, { day: 'numeric', month: 'long', year: 'numeric' })} onClick={() => onPick(d)}>{Number(d.slice(-2))}<i aria-hidden="true" data-n={Math.min(3, countFor(d)) || undefined} /></button>)}
    </div>
  </aside>;
}
