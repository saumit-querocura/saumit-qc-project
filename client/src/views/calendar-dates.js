export const dateOf = (value) => value?.slice(0, 10) || '';
export const timeOf = (value) => value?.slice(11, 16) || '';
export const stamp = (date, time) => `${date}T${time}`;
export const dateFromString = (day) => new Date(stamp(day, '12:00'));
export const localDate = (d) => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
export function shiftDate(date, step, view) {
  const d = new Date(date);
  if (view === 'month') {
    const target = new Date(d.getFullYear(), d.getMonth() + step, 1, 12);
    target.setDate(Math.min(d.getDate(), new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate()));
    return target;
  }
  d.setDate(d.getDate() + step * (view === 'day' ? 1 : 7));
  return d;
}
export function weekOf(date, length = 7) {
  const monday = new Date(date);
  monday.setDate(monday.getDate() - (monday.getDay()+6)%7);
  return Array.from({length}, (_,i)=>localDate(shiftDate(monday,i,'day')));
}
// Wall-clock timestamps belong to the workspace; a midnight end is exclusive.
export function inCalendarDay(event, day, tomorrow) {
  return event.starts_at < stamp(tomorrow,'00:00') && event.ends_at > stamp(day,'00:00');
}
export function dayEventTime(event, day) {
  const start = dateOf(event.starts_at) < day ? '' : timeOf(event.starts_at);
  const end = dateOf(event.ends_at) > day ? '' : timeOf(event.ends_at);
  return start && end ? `${start}–${end}` : start ? `From ${start}` : end ? `Until ${end}` : 'Continues';
}
export function calendarRangeLabel(start, end) {
  const a = dateFromString(start), b = dateFromString(end);
  const f = new Intl.DateTimeFormat(undefined, {month:'short',day:'numeric',year:'numeric'});
  return f.formatRange ? f.formatRange(a,b) : `${f.format(a)} – ${f.format(b)}`;
}

/** Minutes since midnight of an "HH:MM" time. */
export const minutesOf = (time) => { const [h, m] = String(time || '0:0').split(':').map(Number); return h * 60 + m; };
export const timeFromMinutes = (n) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;

/** Entries that overlap share the width of the day: each gets a column and the number of columns beside it. */
export function sideBySide(items) {
  const sorted = [...items].sort((a, b) => a.from - b.from || b.to - a.to);
  const out = [];
  let group = [], groupEnd = -1;
  const close = () => {
    const columns = Math.max(0, ...group.map((x) => x.column)) + 1;
    for (const x of group) out.push({ ...x, columns });
    group = [];
  };
  for (const item of sorted) {
    if (item.from >= groupEnd) { close(); groupEnd = -1; }
    const taken = new Set(group.filter((x) => x.to > item.from).map((x) => x.column));
    let column = 0;
    while (taken.has(column)) column++;
    group.push({ ...item, column });
    groupEnd = Math.max(groupEnd, item.to);
  }
  close();
  return out;
}

/** The same meeting keeps the same colour every week. */
export const EVENT_COLOURS = ['#f0563f', '#f58220', '#d99a00', '#1fa463', '#2b86d9', '#9457d1', '#d6478f'];
export function eventColour(title) {
  let n = 7;
  for (const c of String(title || '').trim().toLowerCase()) n = (n * 31 + c.codePointAt(0)) >>> 0;
  return EVENT_COLOURS[n % EVENT_COLOURS.length];
}
