import { scheduleCandidates, scheduleText } from './schedule-language.js';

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

const remainder = /^(?:(?:please|thanks|thank you|sharp|at the latest|pls|plz)\b|(?:तक|को|बजे|धन्यवाद)(?![\p{L}\p{M}])|\b(?:tak|ko|baje|kripya)\b|[\s.,!?;:])*$/iu;
const clock = /\b\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)\b|\b(?:[01]?\d|2[0-3]):[0-5]\d\b|\b(?:noon|midnight|tonight|this (?:morning|afternoon|evening))\b|\bin\s+\d+\s+(?:min(?:ute)?s?|hours?|hrs?)\b|\b(?:[01]?\d|2[0-3])\s*(?:h(?:[0-5]\d)?|Uhr)\b|\b(?:a las|às|alle)\s+(?:1[3-9]|2[0-3])\b|(?:\d{1,2}\s*(?:時|点|點)|(?:午前|午後|上午|下午|晚上)\s*\d)/iu;
const finalGlue = /(?:\s+|^)(?:at|by|before|on|from|between|until|to|@|due\s+on|due\s+by|due|deadline(?:\s+is)?|as of|desde|hasta|para|à|le|am|um|bis|se|ko|tak|से|को|तक)\s*$/iu;
const initialGlue = /^(?:\s*(?:please|pls|plz)\s*[,;:]\s*|\s*[,;:–—-]\s*|\s*(?:tak|ko|baje|तक|को|बजे)(?![\p{L}\p{M}])\s*)+/iu;
const dateEvidence = (r, text) => ['day','month','year','weekday'].some(k => r.isCertain(k)) || /\b(?:today|tomorrow|tonight|hoy|mañana|demain|morgen|heute|domani|hoje|amanhã)\b/i.test(text);
const isPartial = text => /\b(?:from|between|desde|entre|von)\b[^.!?]*\b(?:to|until|and|hasta|bis|y)\s*$/i.test(text) || /(?:\d\s*h?|\bUhr)\s+(?:à|bis|hasta|às)\s*$/iu.test(text) || /(?:\d\s*[-–—]|\b(?:at|by|from|between|until|to|a las))\s*$/i.test(text);
const withZone = (date, offset, timeZone) => {
  if (!offset || !timeZone) return parts(date);
  const p = zoneParts(date, timeZone);
  return { date: `${p.year}-${pad(p.month)}-${pad(p.day)}`, time: `${pad(p.hour)}:${pad(p.minute)}` };
};

/** Parse a draft locally without scheduling anything. Keep guesses in the preview, not in saved fields. */
export function interpretSchedule(input, { referenceDate = new Date(), mode = 'task', timeZone, diagnostics = false } = {}) {
  const raw = String(input || '').trim();
  const eventObject = /^(?:schedule|book|plan|create|add)\s+(?:(?:an?|the|team|design|project|client)\s+){0,3}(?:event|meeting|call|sync|appointment|session|workshop)\b(?=\s*(?:$|[.!?,;:]|(?:with|about|for|at|on|tomorrow|today|tonight|next|this|from|between|in)\b|\d))/i.test(raw);
  const reminderPrefix = /^(?:(?:(?:could|can|would)\s+you\s+)?(?:please\s+)?remind\s+me|set\s+(?:me\s+)?(?:an?\s+)?(?:reminder|alarm)|remember\s+to|(?:notify|alert)\s+me)\b/i;
  const normalized = scheduleText(raw, referenceDate);
  const text = normalized.text;
  const duration = text.match(/\b(?:for|lasting)\s+(\d+(?:\.\d+)?)\s*(minutes?|mins?|hours?|hrs?)\b/i);
  const durationMinutes = duration ? Number(duration[1]) * (/^h/i.test(duration[2]) ? 60 : 1) : 0;
  const usableDuration = durationMinutes >= 1 && durationMinutes <= 1440;
  const mask = (s, at, length) => s.slice(0, at) + ' '.repeat(length) + s.slice(at + length);
  // A title like Review “Friday at 3pm” may be talking about the phrase, not setting a deadline.
  let parseText = text.replace(/"[^"]*"|“[^”]*”|‘[^’]*’|\`[^\`]*\`/g, m => ' '.repeat(m.length));
  if (usableDuration && (mode === 'event' || eventObject)) parseText = mask(parseText, duration.index, duration[0].length);
  const candidates = scheduleCandidates(parseText, referenceDate);
  const betweenEvent = /^(?:team\s+)?(?:event|meeting|call|sync|appointment|session|workshop)\s+between\b/i.test(raw);
  const eventIntent = mode === 'event' || eventObject || (/^(?:schedule|book|plan|create|add)\b/i.test(raw) && (candidates.some(r => r.end) || /\bfrom\b.+\b(?:to|until)\b/i.test(raw))) || (betweenEvent && candidates.some(r => r.end));
  const kind = eventIntent ? 'event' : reminderPrefix.test(raw) ? 'reminder' : 'task';
  const empty = (issue) => {
    let title = raw;
    if (kind === 'reminder') title = clean(raw.replace(reminderPrefix, '').replace(/^\s*(?:to|about|for)\b/i, ''));
    return { kind, title, date: null, time: null, end: null, ...(issue ? { issue } : {}) };
  };
  if (isPartial(raw)) return empty(diagnostics ? 'incomplete-range' : null);
  let ambiguous = false;
  for (const result of candidates) {
    const { start, end } = result;
    const [from, to] = normalized.span(result.index, result.text.length);
    const before = raw.slice(0, from).trim();
    const after = raw.slice(to).trim();
    const early = !before || /^(?:by|before|on|at|from|between|due(?:\s+by)?|deadline(?:\s+is)?|para|hasta|desde|le|à|bis|am)$/i.test(before);
    const bounded = /^[,;:–—]/.test(after) || /[,:;–—]$/.test(before);
    const explicitLead = ((/\bon\s*$/i.test(before) || /^on\s/i.test(result.text)) && /^(?:to|for|with)\s+\S/i.test(after)) || /\b(?:by|before|due(?:\s+by|\s+on)?|deadline(?:\s+is)?|from|between|desde|hasta|para|bis)\s*$/i.test(before);
    if (/\b(?:not|except|instead of|rather than)\s*(?:on\s+)?$/i.test(before)) continue;
    if (/^\d+\s*(?:hours?|hrs?|minutes?|mins?|days?)\b/i.test(result.text) || /^\d+\s*(?:h|m)$/i.test(result.text.trim())) continue;
    if (kind === 'task' && !remainder.test(after) && !early && !bounded && !explicitLead) continue;
    if (kind === 'task' && !before && !bounded && !end && !remainder.test(after) && /^(?:(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*)$/i.test(result.text)) continue;
    const explicitTime = /\b(?:at|by|from)\s+(?:1[3-9]|2[0-3])\b/i.test(result.text) || clock.test(result.text) || /(?:^|\s)(?:a|à|um|às|a las)\s*(?:1[3-9]|2[0-3])(?:\s|$)/i.test(result.text);
    const hasTime = Boolean(start.isCertain('hour') && explicitTime);
    if (start.isCertain('hour') && !hasTime) { ambiguous = true; continue; }
    if (!hasTime && !dateEvidence(start, result.text)) continue;
    if (end && Boolean(end.isCertain('hour')) !== hasTime) { ambiguous = true; continue; }
    if ((kind === 'reminder' || kind === 'event') && !hasTime) { ambiguous = true; continue; }
    // Several clearly separated clocks/dates may describe alternatives, not a single appointment.
    if (/^\s*(?:or|and\/or|या|oder|ou|o)\s+/iu.test(after) || /(?:\s|^)(?:or|and\/or|या|oder|ou|o)\s*$/iu.test(before)) { ambiguous = true; continue; }
    // If Chrono missed the first endpoint of a written range, don't silently save its second endpoint.
    if (!end && /\b(?:from|between|desde|entre|von)\b[\s\S]+\b(?:to|until|and|hasta|bis|y)\s*$/i.test(before)) { ambiguous = true; continue; }

    const startDate = start.date();
    const endDate = end ? end.date()
      : kind === 'event' && (mode === 'event' || usableDuration) ? new Date(startDate.getTime() + (usableDuration ? durationMinutes : 60) * 60_000) : null;
    if (endDate && (endDate < startDate || (hasTime && +endDate === +startDate))) { ambiguous = true; continue; }
    if (kind === 'event' && !endDate) continue;
    // Remove only the consumed schedule (and an explicit event length), never translate the actual task name.
    const cuts = [[from, to]];
    if (usableDuration && kind === 'event') cuts.push(normalized.span(duration.index, duration[0].length));
    cuts.sort((a, b) => a[0] - b[0]);
    let title = '', startAt = 0;
    for (const [a, b] of cuts) {
      if (a < startAt) continue;
      title += raw.slice(startAt, a).replace(initialGlue, '').trimEnd().replace(finalGlue, '') + ' ';
      startAt = b;
    }
    const last = raw.slice(startAt).replace(initialGlue, '');
    if (!remainder.test(last)) title += last;
    title = clean(title);
    if (kind === 'reminder') title = clean(title.replace(reminderPrefix, '').replace(/^\s*(?:to|about|for)\b/i, ''));
    if (kind === 'event') {
      const originalTitle = title;
      title = clean(title.replace(/^(?:schedule|book|plan|create|add)\s+(?:(?:an?|the)\s+)?(?:event\s*)?/i, '').replace(/^(?:an?\s+)?event\b/i, ''));
      if (!title) title = /\b(?:meeting|call|sync|appointment|session|workshop)\b/i.exec(originalTitle)?.[0] || 'Event';
    } else if (!title && kind === 'task') title = raw;
    const actualStart = withZone(startDate, start.isCertain('timezoneOffset'), timeZone);
    const actualEnd = endDate ? withZone(endDate, (end || start).isCertain('timezoneOffset') || start.isCertain('timezoneOffset'), timeZone) : null;
    return { kind, title, date: actualStart.date, time: hasTime ? actualStart.time : null, end: actualEnd ? actualEnd.date + (hasTime ? `T${actualEnd.time}` : '') : null };
  }
  // Preserve old unparsed-task semantics; callers can still select dates manually.
  return empty(ambiguous && diagnostics ? 'clarify-time' : null);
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
    return { start_date: shortcutDueDate ? shiftDay(shortcutDueDate, -span) : natural.date, start_time: natural.time, due_date: shortcutDueDate || endDate, due_time: natural.end.slice(11, 16) || null };
  }
  return { start_date: when.start_date || null, start_time: when.start_date ? when.start_time || null : null, due_date: shortcutDueDate || natural.date || when.due_date || null, due_time: natural.time || when.due_time || null };
}
