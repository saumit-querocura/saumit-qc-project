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
