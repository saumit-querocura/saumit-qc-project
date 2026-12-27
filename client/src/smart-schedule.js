import * as chrono from 'chrono-node';
import { expandDayAfter, hindiWhen, monthFirst } from './date-words.js';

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
export function interpretSchedule(input, { referenceDate = new Date(), mode = 'task', timeZone = null } = {}) {
  const raw = String(input || '').trim();
  // Hindi puts the date anywhere in the sentence; read it from there, and leave the title as typed if it can't be used
  const hindi = hindiWhen(raw, referenceDate);
  if (hindi?.rest) {
    const read = interpretSchedule(`${hindi.rest} ${hindi.english}`, { referenceDate, mode, timeZone });
    return read.date ? read : { ...read, title: raw };
  }
  const clockWord = '(?:\\d{1,2}(?::\\d{2})?\\s*(?:a\\.?m\\.?|p\\.?m\\.?)|(?:[01]?\\d|2[0-3]):[0-5]\\d)';
  const betweenTimes = new RegExp(`\\bbetween\\s+(${clockWord})\\s+and\\s+(${clockWord})`, 'i');
  const normalized = expandDayAfter(raw, referenceDate).replace(betweenTimes, 'from $1 to $2');
  const duration = normalized.match(/\bfor\s+(\d+(?:\.\d+)?)\s*(minutes?|mins?|hours?|hrs?)\b/i);
  const durationMinutes = duration ? Number(duration[1]) * (/^h/i.test(duration[2]) ? 60 : 1) : 0;
  const usableDuration = durationMinutes >= 1 && durationMinutes <= 1440;
  // An event noun must be the object of the scheduling verb, not a modifier in "meeting notes".
  const eventObject = /^(?:schedule|book|plan|create|add)\s+(?:(?:an?|the|team|design|project|client)\s+){0,3}(?:event|meeting|call|sync|appointment|session|workshop)\b(?=\s*(?:$|[.!?,;:]|(?:with|about|for|at|on|tomorrow|today|tonight|next|this|from|between|in)\b|\d))/i.test(normalized);
  const parseText = usableDuration && (mode === 'event' || eventObject) ? normalized.replace(duration[0], '') : normalized;
  // A month on its own ("send April invoices today") names a period; look past it to a real date.
  const found = (monthFirst(timeZone) ? chrono : chrono.en.GB).parse(parseText, referenceDate, { forwardDate: true });
  const periodOnly = (r) => r.start.isCertain('month') && !r.start.isCertain('day') && !r.start.isCertain('weekday') && !r.start.isCertain('hour');
  const result = found.find((r) => !periodOnly(r)) || found[0];
  const betweenEvent = /^(?:team\s+)?(?:event|meeting|call|sync|appointment|session|workshop)\s+between\b/i.test(raw);
  const eventIntent = mode === 'event' || eventObject || (/^(?:schedule|book|plan|create|add)\b/i.test(normalized) && (/\bfrom\b.+\b(?:to|until)\b/i.test(normalized) || Boolean(result?.end))) || (betweenEvent && Boolean(result?.end));
  const reminderPrefix = /^(?:(?:(?:could|can|would)\s+you\s+)?(?:please\s+)?remind\s+me|set\s+(?:me\s+)?(?:an?\s+)?(?:reminder|alarm)|remember\s+to|(?:notify|alert)\s+me)\b/i;
  const reminderIntent = !eventIntent && reminderPrefix.test(raw);
  const kind = eventIntent ? 'event' : reminderIntent ? 'reminder' : 'task';
  const explicitClock = /\b\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)\b|\b(?:[01]?\d|2[0-3]):[0-5]\d\b|\b(?:noon|midnight|tonight)\b|\bin\s+\d+\s+(?:minutes?|hours?)\b/i.test(result?.text || '');
  const hasTime = Boolean(result?.start.isCertain('hour') && explicitClock);
  const incompleteRange = /\b(?:from|between)\b[^.!?]*\b(?:to|until|and)\s*$/i.test(raw);
  const naturalEnd = result?.end?.isCertain('hour') ? result.end.date() : eventIntent && usableDuration && result?.start.isCertain('hour') ? new Date(result.start.date().getTime() + durationMinutes * 60_000) : eventIntent && mode === 'event' && hasTime && !incompleteRange ? new Date(result.start.date().getTime() + 60 * 60_000) : null;
  const hasRange = Boolean(naturalEnd);
  const durationOnly = /^\d+\s*(?:hours?|hrs?|minutes?|mins?|days?)\b/i.test(result?.text || '');
  const tail = result ? parseText.slice(result.index + result.text.length).trim() : '';
  const safeTaskTail = /^(?:(?:please|thanks|thank you)\b)?[\s.,!?;:]*$/i.test(tail);
  // In a task title, a month on its own names a period, not a deadline: "File GSTR-3B for November",
  // "Salaries for March 2027". So does "from <day>" without an end: "Notes from Monday". Neither is read as a date.
  const certain = (unit) => !!result?.start.isCertain(unit);
  const monthOnly = !!result && certain('month') && !certain('day') && !certain('weekday') && !certain('hour');
  const leadIn = result ? parseText.slice(0, result.index) : '';
  const pastFrom = !!result && !result.end && (/\b(?:from|since)\s*$/i.test(leadIn) || /^(?:from|since)\b/i.test(result.text));
  const periodReference = kind === 'task' && (monthOnly || pastFrom);
  const canUse = result && !durationOnly && !periodReference && (kind !== 'task' || safeTaskTail) && (kind === 'task' ? (!result.start.isCertain('hour') || hasTime) : hasTime) && (kind !== 'event' || hasRange);
  let title = canUse ? clean(parseText.slice(0, result.index) + ' ' + parseText.slice(result.index + result.text.length)) : raw;
  if (canUse && kind === 'task') title = clean(title.replace(/\s+(?:please|thanks|thank you)$/i, ''));
  if (canUse) title = clean(title.replace(/\b(?:at|by|before|on|from|between|until|to|for|due)$/i, ''));
  if (kind === 'reminder') title = clean(title.replace(reminderPrefix, '').replace(/^\s*(?:to|about|for)\b/i, ''));
  if (kind === 'event' && canUse) {
    const originalTitle = title;
    title = clean(title.replace(duration?.[0] || /$^/, '').replace(/^(?:schedule|book|plan|create|add)\s+(?:(?:an?|the)\s+)?(?:event\s*)?/i, '').replace(/^(?:an?\s+)?event\b/i, ''));
    if (!title) title = /\b(?:meeting|call|sync|appointment|session|workshop)\b/i.exec(originalTitle)?.[0] || 'Event';
  }
  if (!canUse) return { kind, title, date: null, time: null, end: null };
  const start = parts(result.start.date());
  const end = hasRange ? parts(naturalEnd) : null;
  return { kind, title, date: start.date, time: hasTime ? start.time : null, end: end ? `${end.date}T${end.time}` : null };
}

const shiftDay = (day, amount) => {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
};

/** Explicit schedule controls win over natural language. A task range fills both endpoints. */
export function resolveTaskSchedule({ natural, shortcutDueDate = null, when = {} }) {
  if (when.touched) return { start_date: when.start_date || null, start_time: when.start_date ? when.start_time || null : null, due_date: when.due_date || null, due_time: when.due_time || null };
  if (natural.kind === 'task' && natural.end) {
    const endDate = natural.end.slice(0, 10);
    const span = Math.round((Date.parse(`${endDate}T12:00:00Z`) - Date.parse(`${natural.date}T12:00:00Z`)) / 864e5);
    return { start_date: shortcutDueDate ? shiftDay(shortcutDueDate, -span) : natural.date, start_time: natural.time, due_date: shortcutDueDate || endDate, due_time: natural.end.slice(11, 16) };
  }
  return { start_date: when.start_date || null, start_time: when.start_date ? when.start_time || null : null, due_date: shortcutDueDate || natural.date || when.due_date || null, due_time: natural.time || when.due_time || null };
}
