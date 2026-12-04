import * as chrono from 'chrono-node';

const pad = (n) => String(n).padStart(2, '0');
const parts = (date) => ({ date: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`, time: `${pad(date.getHours())}:${pad(date.getMinutes())}` });
const clean = (text) => text.replace(/\s+/g, ' ').replace(/^[\s,;:–-]+|[\s,;:–-]+$/g, '').trim();
const zoneParts = (date, timeZone) => Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(date).filter((p) => p.type !== 'literal').map((p) => [p.type, Number(p.value)]));

export function teamReferenceDate(timeZone, now = new Date()) {
  const p = zoneParts(now, timeZone || 'UTC');
  return new Date(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
}

export function toTeamInstant(date, time, timeZone = 'UTC') {
  const [year, month, day] = date.split('-').map(Number);
  const [hour, minute] = time.split(':').map(Number);
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  const offset = (instant) => { const p = zoneParts(new Date(instant), timeZone); return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - instant; };
  let instant = wall - offset(wall);
  instant = wall - offset(instant);
  const actual = zoneParts(new Date(instant), timeZone);
  return actual.year === year && actual.month === month && actual.day === day && actual.hour === hour && actual.minute === minute ? new Date(instant) : null;
}

/** Interpret a draft without saving it. Missing or uncertain times stay in the title. */
export function interpretSchedule(input, { referenceDate = new Date(), mode = 'task' } = {}) {
  const raw = String(input || '').trim();
  const eventIntent = mode === 'event' || /^(?:schedule|book|plan|create|add)\b.*(?:\b(?:event|meeting|call)\b|\bfrom\b.+\bto\b)/i.test(raw);
  const reminderIntent = !eventIntent && /^(?:please\s+)?remind\s+me\b/i.test(raw);
  const kind = eventIntent ? 'event' : reminderIntent ? 'reminder' : 'task';
  const result = chrono.parse(raw, referenceDate, { forwardDate: true })[0];
  const explicitClock = /\b\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)\b|\b(?:[01]?\d|2[0-3]):[0-5]\d\b|\b(?:noon|midnight)\b|\bin\s+\d+\s+(?:minutes?|hours?)\b/i.test(result?.text || '');
  const hasTime = Boolean(result?.start.isCertain('hour') && explicitClock);
  const hasRange = Boolean(result?.end?.isCertain('hour'));
  const durationOnly = /^\d+\s*(?:hours?|hrs?|minutes?|mins?|days?)\b/i.test(result?.text || '');
  const canUse = result && !durationOnly && (kind === 'task' ? (!result.start.isCertain('hour') || hasTime) : hasTime) && (kind !== 'event' || hasRange);
  let title = canUse ? clean(raw.slice(0, result.index) + ' ' + raw.slice(result.index + result.text.length)) : raw;
  if (kind === 'reminder') title = clean(title.replace(/^(?:please\s+)?remind\s+me\s+(?:to\s+)?/i, ''));
  if (kind === 'event' && canUse) title = clean(title.replace(/^(?:schedule|book|plan|create|add)\s+(?:(?:an?|the)\s+)?(?:event\s*)?/i, '').replace(/^(?:an?\s+)?event\b/i, ''));
  if (!canUse) return { kind, title, date: null, time: null, end: null };
  const start = parts(result.start.date());
  const end = hasRange ? parts(result.end.date()) : null;
  return { kind, title, date: start.date, time: hasTime ? start.time : null, end: end ? `${end.date}T${end.time}` : null };
}
