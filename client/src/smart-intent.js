// Reads what a person means, not just what they typed: who it's for, how urgent it is, whether it
// repeats, and when, from a typed task or from a chat message. Nothing here saves anything: callers
// show the result as an editable draft.
import * as chrono from 'chrono-node';
import { expandDayAfter, expandHindiRepeat, hindiWhen, monthFirst } from './date-words.js';

const MENTION = /@\[([^\]]+)\]\((\d+)\)/g;
const EMOJI = /[\p{Extended_Pictographic}\u{1F3FB}-\u{1F3FF}\u{FE0F}\u{200D}]/gu;
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const pad = (n) => String(n).padStart(2, '0');
const dayOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const timeOf = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const squash = (s) => s.replace(/[’‘]/g, "'").replace(/\s+/g, ' ').replace(/\s+([,.;:!?])/g, '$1').trim();
const tidyEnds = (s) => squash(s).replace(/^[\s,;:–—-]+|[\s,;:–—-]+$/g, '').trim();
const capital = (s) => s ? s[0].toLocaleUpperCase() + s.slice(1) : s;
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A teammate named by a single word: first name, name without spaces, or email name. Only an unambiguous match counts. */
export function findPerson(word, users = []) {
  const w = String(word || '').toLowerCase().replace(/[^\p{L}\p{N}._-]/gu, '');
  if (w.length < 2) return null;
  const active = users.filter((u) => u.active !== false);
  const exact = active.filter((u) => u.name.toLowerCase().replace(/\s+/g, '') === w || u.email?.toLowerCase().split('@')[0] === w);
  if (exact.length === 1) return exact[0];
  const byFirst = active.filter((u) => u.name.toLowerCase().split(/\s+/)[0] === w);
  return byFirst.length === 1 ? byFirst[0] : null;
}

const PRIORITY = [
  ['low', /\b(?:low[- ]priority|no rush|not urgent|whenever (?:you|u) (?:can|get (?:a )?(?:chance|time))|when you get (?:a )?chance)\b/i],
  ['urgent', /\b(?:urgent(?:ly)?|asap|a\.s\.a\.p\.?|immediately|right away|top priority|emergency)\b/i],
  ['high', /\b(?:important|high[- ]priority|priority)\b/i],
];
const PRIORITY_EDGE = /^(?:\(?(?:urgent|asap|important|high priority|low priority)\)?\s*[:!–—-]+\s*|\[(?:urgent|asap|important)\]\s*)|\s*(?:[,–—-]\s*)?\(?\b(?:urgent(?:ly)?|asap|a\.s\.a\.p\.?|right away|immediately|no rush|(?:it'?s\s+)?not urgent|low priority|high priority|top priority)\b\)?[.!]*$/i;

const REPEAT = /\b(?:every|each)\s+(day|weekday|morning|evening|night|week|fortnight|month|quarter|year|(?:mon|tues|wednes|thurs|fri|satur|sun)day)s?\b|\b(daily|weekly|monthly|quarterly|yearly|annually|every single day)\b/i;
function repeatOf(m) {
  const w = (m[1] || m[2]).toLowerCase();
  if (/day$/.test(w) && WEEKDAYS.includes(w)) return { recurrence: 'weekly', weekday: WEEKDAYS.indexOf(w) };
  if (/^(?:day|weekday|morning|evening|night|daily|every single day)$/.test(w)) return { recurrence: 'daily' };
  if (/^(?:week|weekly|fortnight)$/.test(w)) return { recurrence: 'weekly' };
  if (/^(?:month|monthly)$/.test(w)) return { recurrence: 'monthly' };
  if (/^(?:quarter|quarterly)$/.test(w)) return { recurrence: 'quarterly' };
  return { recurrence: 'yearly' };
}

// Ways of asking that carry no meaning in a task title.
const ASK = [
  /^(?:hi|hey|hello|hii+|yo|dear)\b[^,.!?]{0,30}[,.!]\s*/i,
  /^(?:gentle\s+)?reminder\s*(?:[:–—-]|to|that)\s*/i,
  /^(?:fyi|pfa|psa|note)\s*[:–—-]\s*/i,
  /^(?:(?:can|could|would|will)\s+(?:you|u|we|someone|anyone|somebody)\s+)(?:please\s+|pls\s+|plz\s+|kindly\s+)?(?:also\s+)?/i,
  /^(?:please|pls|plz|kindly)\s+(?:do\s+)?/i,
  /^(?:i|we)\s+(?:will\s+)?(?:need|have|got)\s+(?:you\s+)?to\s+/i,
  /^(?:you|we)\s+(?:need|have|should|must)\s+(?:to\s+)?/i,
  /^(?:i'?d|i would|we'?d)\s+like\s+(?:you\s+)?to\s+/i,
  /^(?:i|we)\s+want\s+(?:you\s+)?to\s+/i,
  /^(?:it'?d|it would) be (?:great|nice|good) if (?:you|we) (?:could|can)\s+/i,
  /^let'?s\s+/i,
  /^(?:do|have|set up|setup|schedule|book|arrange)\s+(?:a|an|the)\s+(?=(?:quick\s+|short\s+|team\s+)?(?:call|meeting|sync|catch-?up|review|chat|huddle|standup|stand-up)\b)/i,
  /^(?:don'?t|do not)\s+forget\s+to\s+/i,
  /^(?:remember|make sure|be sure)\s+(?:to\s+)?/i,
  /^(?:need|needs|have|has)\s+to\s+/i,
  /^(?:todo|to do|to-do|action|action item|task)\s*[:–—-]\s*/i,
];
const TAIL = /(?:[,\s]+(?:please|pls|plz|thanks|thank you|thx|ty|ok|okay|right|na|yaar|ji)\b)*[\s?!.…]*$/i;

/** Strip greetings, polite wrappers and sign-offs from a request so it reads like a task title. */
export function actionTitle(text) {
  let s = squash(String(text || '').replace(EMOJI, ' '));
  for (let i = 0; i < 4; i++) {
    const before = s;
    for (const re of ASK) s = s.replace(re, '');
    s = s.replace(TAIL, '').trim();
    if (s === before) break;
  }
  s = s.replace(/\s+(?:for me|for us)$/i, '');
  s = s.replace(/^(?:the\s+)?(?:we|i)\s+should\s+/i, '');
  s = tidyEnds(s);
  if (s.length > 90) s = s.slice(0, 90).replace(/\s+\S*$/, '') + '…';
  return capital(s);
}

/** People, urgency and repetition written in plain words. `text` comes back without the words that were understood. */
export function readIntent(input, { users = [], me = null, mode = 'task' } = {}) {
  let text = expandHindiRepeat(squash(String(input || '')));
  const out = { assignee_ids: [], attendee_ids: [], priority: null, recurrence: null, weekday: null, found: [] };
  const person = (w) => { const u = findPerson(w, users); return u && u.id !== me?.id ? u : u; };
  // "Ask Rohan to …", "Tell Priya to …", "Get Arjun to …", "Remind Meera to …"
  let m = text.match(/^(?:please\s+)?(?:ask|tell|get|have|remind|request)\s+(@?[\p{L}][\p{L}.'-]*)\s+to\s+(.+)$/iu);
  if (m && person(m[1].replace(/^@/, ''))) { out.assignee_ids.push(person(m[1].replace(/^@/, '')).id); text = m[2]; }
  // "Rohan: …", "Rohan, can you …", "Rohan to …", "Rohan will …"
  m = !out.assignee_ids.length && text.match(/^@?([\p{L}][\p{L}.'-]*)\s*(?:[:,–—-]\s*|\s+(?:to|will|should|needs? to|has to|must|pls|please)\s+)(.+)$/iu);
  if (m && person(m[1]) && !/^(?:i|we|you|team|all|guys|folks|everyone)$/i.test(m[1])) {
    const u = person(m[1]);
    if (mode === 'event') out.attendee_ids.push(u.id); else out.assignee_ids.push(u.id);
    text = /^(?:to|will|should|needs? to|has to|must)\b/i.test(text.slice(m[1].length).trim()) ? m[2] : m[2];
  }
  // "Assign to Rohan: …" / "… assign to Rohan" / "… for Rohan" (only at the very end)
  m = text.match(/^(?:assign(?:ed)?|give)\s+(?:this\s+)?to\s+@?([\p{L}][\p{L}.'-]*)\s*[:,–—-]?\s*(.+)$/iu);
  if (m && person(m[1])) { out.assignee_ids.push(person(m[1]).id); text = m[2]; }
  m = text.match(/^(.+?)\s*[,–—-]?\s+(?:assign(?:ed)?\s+to|owner\s*:?)\s+@?([\p{L}][\p{L}.'-]*)\s*$/iu);
  if (m && person(m[2])) { out.assignee_ids.push(person(m[2]).id); text = m[1]; }
  // Events: "… with Arjun and Kavya" invites them; the words stay in the title.
  if (mode === 'event') {
    const w = text.match(/\bwith\s+((?:@?[\p{L}][\p{L}.'-]*)(?:\s*(?:,|and|&)\s*@?[\p{L}][\p{L}.'-]*)*)/iu);
    if (w) for (const n of w[1].split(/\s*(?:,|and|&)\s*/i)) { const u = person(n.replace(/^@/, '')); if (u && u.id !== me?.id) out.attendee_ids.push(u.id); }
  }
  // Urgency
  for (const [level, re] of PRIORITY) if (re.test(text)) { out.priority = level; break; }
  if (out.priority) { const t = tidyEnds(text.replace(PRIORITY_EDGE, ' ')); if (t) text = t; }
  // Repetition
  const repeats = [...text.matchAll(new RegExp(REPEAT.source, 'gi'))];
  if (repeats.length) {
    const best = repeats.map(repeatOf).find((x) => x.weekday != null) || repeatOf(repeats[0]);
    Object.assign(out, best);
    for (const r of repeats) text = text.replace(r[0], ' ');
    if (best.weekday != null) text = `${text} ${WEEKDAYS[best.weekday]}`;
    text = tidyEnds(text.replace(/\s+(?:on|at)\s*$/i, ''));
  }
  out.assignee_ids = [...new Set(out.assignee_ids)];
  out.attendee_ids = [...new Set(out.attendee_ids)];
  out.text = text;
  return out;
}

const DAYPART = [[/\b(?:eod|end of (?:the )?day|cob|close of business)\b/i, '18:00'], [/\bmorning\b/i, '10:00'], [/\b(?:noon|lunch(?:time)?)\b/i, '12:00'],
  [/\bafternoon\b/i, '15:00'], [/\bevening\b/i, '18:00'], [/\btonight\b/i, '20:00']];
const CLOCK = /\b\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)|\b(?:[01]?\d|2[0-3]):[0-5]\d\b|\b(?:noon|midnight)\b|\bin\s+\d+\s+(?:minutes?|mins?|hours?|hrs?)\b/i;

/**
 * Find the first real date in free text (chat messages are rarely tidy): "so 29 Oct morning", "by EOD",
 * "tomorrow 3–4pm". Months on their own, durations and "from Monday" without an end are periods, not dates.
 */
export function findWhen(text, referenceDate = new Date(), timeZone = null) {
  const src = String(text || '');
  const found = findEnglishWhen(src, referenceDate, timeZone);
  if (found) return found;
  const hindi = hindiWhen(src, referenceDate);
  const read = hindi && findEnglishWhen(`by ${hindi.english}`, referenceDate, timeZone);
  return read ? { ...read, index: hindi.index, text: hindi.text } : null;
}
const DAY_AFTER = /\b(?:the\s+)?day\s+after\s+(?:tomorrow|tmrw|tmr)\b/i;
function findEnglishWhen(src, referenceDate, timeZone) {
  // Read as a full date, then handed back in the words the person typed
  const typed = src.match(DAY_AFTER)?.[0];
  if (typed) {
    const date = expandDayAfter(typed, referenceDate);
    const read = findEnglishWhen(src.replace(DAY_AFTER, date), referenceDate, timeZone);
    return read?.text.includes(date) ? { ...read, text: read.text.replace(date, typed) } : read;
  }
  const eod = src.match(/\b(?:by\s+)?(?:eod|end of (?:the )?day|cob|close of business)\b/i);
  for (const res of (monthFirst(timeZone) ? chrono : chrono.en.GB).parse(src, referenceDate, { forwardDate: true })) {
    const c = (u) => res.start.isCertain(u);
    if (/^\d+\s*(?:hours?|hrs?|minutes?|mins?|days?|weeks?)\b/i.test(res.text)) continue;
    // A greeting ("Morning all!") or a part of the day on its own is not a date.
    if (/^(?:this\s+)?(?:morning|afternoon|evening|night|tonight)$/i.test(res.text.trim()) && !/\b(?:by|before|this|tomorrow|today)\s*$/i.test(src.slice(0, res.index))) continue;
    // "at 3" in a working conversation means 3 pm, today if that's still ahead.
    const bare = res.text.trim().match(/^(?:at\s+)?(\d{1,2})(?::(\d{2}))?$/i);
    if (bare) {
      let h = Number(bare[1]); const mins = Number(bare[2] || 0);
      if (h > 23 || mins > 59) continue;
      if (h >= 1 && h <= 7) h += 12;
      const d = new Date(referenceDate); d.setHours(h, mins, 0, 0);
      if (d <= referenceDate) d.setDate(d.getDate() + 1);
      return { date: dayOf(d), time: timeOf(d), end: null, index: res.index, text: res.text };
    }
    if (c('month') && !c('day') && !c('weekday') && !c('hour')) continue;
    const lead = src.slice(0, res.index);
    if (!res.end && /\b(?:from|since|last|ago)\s*$/i.test(lead)) continue;
    if (/\bago\b/i.test(src.slice(res.index + res.text.length, res.index + res.text.length + 5))) continue;
    if (/^(?:now|today)$/i.test(res.text.trim()) && !c('hour') && !/\b(?:by|before|due|today itself)\b/i.test(lead.slice(-12) + res.text)) {
      // "today" in passing ("Booking page is live today") is not a deadline; "by today" is.
      if (!/\b(?:by|before|due)\s*$/i.test(lead)) continue;
    }
    const start = res.start.date();
    const window = src.slice(res.index, res.index + res.text.length + 14);
    let time = c('hour') && CLOCK.test(res.text) ? timeOf(start) : null;
    if (!time) for (const [re, t] of DAYPART) if (re.test(window) || re.test(res.text)) { time = t; break; }
    const end = res.end?.isCertain('hour') ? res.end.date() : null;
    // Pull in a trailing "morning", "evening" or "EOD" so it leaves the title too.
    const extra = src.slice(res.index + res.text.length).match(/^\s*(?:in the\s+)?(?:morning|afternoon|evening|night|eod|end of (?:the )?day)\b/i);
    return { date: dayOf(start), time, end: end ? `${dayOf(end)}T${timeOf(end)}` : null, index: res.index, text: res.text + (extra ? extra[0] : '') };
  }
  if (eod) return { date: dayOf(referenceDate), time: '18:00', end: null, index: eod.index, text: eod[0] };
  // "before 7th", "by the 15th": the next time that day of the month comes round.
  const ord = src.match(/\b(?:by|before|on|due|till|until)\s+(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)\b/i);
  if (ord && Number(ord[1]) >= 1 && Number(ord[1]) <= 31) {
    const d = new Date(referenceDate); d.setHours(12, 0, 0, 0);
    if (d.getDate() >= Number(ord[1])) d.setMonth(d.getMonth() + 1, 1);
    d.setDate(Math.min(Number(ord[1]), new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
    const phrase = ord[0].replace(/^\w+\s+/, '');
    return { date: dayOf(d), time: null, end: null, index: ord.index + ord[0].indexOf(phrase), text: phrase };
  }
  return null;
}

/** Remove a found date phrase and the little words that pointed at it ("by", "on", "at", "so"). */
export function withoutWhen(text, when) {
  if (!when) return text;
  const at = text.indexOf(when.text);
  if (at < 0) return text;
  const before = text.slice(0, at).replace(/(?:[,\s]+(?:so|by|before|on|at|for|due|until|till|from|around|latest|by latest))+\s*$/i, '');
  const after = text.slice(at + when.text.length).replace(/^\s*(?:itself|latest|at the latest|sharp)\b/i, '');
  return tidyEnds(`${before} ${after}`);
}

const nextWeekday = (from, weekday) => { const d = new Date(from); d.setDate(d.getDate() + ((weekday - d.getDay() + 7) % 7 || 7)); return dayOf(d); };

const GREETING = /^(?:(?:good\s+)?(?:morning|afternoon|evening|night)|hi+|hey+|hello|namaste|thanks?(?: you)?(?: all| everyone| team| so much)?|thx|ty|ok(?:ay)?|cool|great|noted|sure|done|yes|no|haha+|lol|👍)(?:\s+(?:all|everyone|team|guys|folks|everybody|people|ji))?[\s!.,]*$/i;
const ASK_CUE = /\b(?:can you|could you|would you|will you|please|pls|plz|kindly|need to|needs to|have to|has to|must|should|let'?s|remember to|don'?t forget|make sure|reminder|todo|to do|action|by|before|deadline|due|asap|urgent|tomorrow|today|tonight|eod)\b|\?$|(?:^|\s)[@#][\p{L}]/iu;

/**
 * Turn a chat message into a ready-to-create draft. `members` are the conversation's people; `restricted` is a
 * private chat, where only the short derived title (never the full message) is filled in.
 */
export function readMessage(message, { users = [], me = null, members = [], direct = false, group = false, mode = 'task', referenceDate = new Date(), timeZone = null } = {}) {
  const raw = String(message?.body || '');
  const authorId = message?.user_id ?? null;
  const mentioned = [];
  // A mention that opens a sentence is an address ("@Morgan can you…"); elsewhere it's part of the sentence.
  const plain = raw.replace(/(^|[\n.!?]\s*)@\[([^\]]+)\]\((\d+)\)[,:]?\s*/g, (_, lead, _n, id) => { mentioned.push(Number(id)); return lead; })
    .replace(MENTION, (_, name, id) => { mentioned.push(Number(id)); return name.split(/\s+/)[0]; });
  const sentences = plain.split(/\n+|(?<=[.!?])\s+(?=[\p{Lu}\p{N}@"'“])/u).map((s) => s.trim()).filter(Boolean)
    .filter((s) => !GREETING.test(s.replace(EMOJI, '').trim()));
  const pick = sentences.find((s) => ASK_CUE.test(s)) || sentences[0] || plain.trim();
  const intent = readIntent(actionTitle(pick.replace(EMOJI, ' ')), { users, me, mode });
  // Words like "#label", "!high" and "@name" typed in plain text still work.
  const tokens = { labels: [], people: [] };
  let text = intent.text.split(/\s+/).filter((tok) => {
    if (/^#[\p{L}\p{N}_-]+$/u.test(tok)) { tokens.labels.push(tok.slice(1)); return false; }
    if (/^@[\p{L}][\p{L}.'-]*$/u.test(tok)) { const u = findPerson(tok.slice(1), users); if (u) { tokens.people.push(u.id); return false; } }
    if (/^!(?:urgent|high|low|u|h|l)$/i.test(tok)) { intent.priority = { u: 'urgent', urgent: 'urgent', h: 'high', high: 'high', l: 'low', low: 'low' }[tok.slice(1).toLowerCase()]; return false; }
    return true;
  }).join(' ');
  const whenHere = findWhen(text, referenceDate, timeZone);
  const when = whenHere || findWhen(sentences.join('. '), referenceDate, timeZone);
  if (whenHere) text = withoutWhen(text, whenHere);
  // Urgency anywhere in the message counts, even outside the sentence we used for the title.
  if (!intent.priority) for (const [level, re] of PRIORITY) if (re.test(plain)) { intent.priority = level; break; }
  let title = actionTitle(text);
  if (!title) title = actionTitle(pick) || actionTitle(plain);
  const people = [...new Set([...mentioned, ...tokens.people, ...intent.assignee_ids].filter((id) => users.some((u) => u.id === id)))];
  const others = members.filter((id) => id !== me?.id);
  const addressedToYou = /\b(?:you|u|your)\b/i.test(plain) || ASK_CUE.test(pick);
  let assignee_ids = people.filter((id) => id !== authorId || id === me?.id);
  if (!assignee_ids.length) {
    if (authorId != null && authorId !== me?.id && addressedToYou) assignee_ids = me ? [me.id] : [];
    else if (authorId === me?.id && direct && others.length === 1) assignee_ids = [others[0]];
  }
  // A call planned in a small group chat is for that group; in the whole-team chat only the people named.
  const attendee_ids = [...new Set([...people, ...intent.attendee_ids, ...(authorId !== me?.id && authorId != null ? [authorId] : []), ...(direct || (group && !people.length) ? others : [])])]
    .filter((id) => id !== me?.id && users.some((u) => u.id === id));
  let due_date = when?.date || null;
  let due_time = when?.time || null;
  if (!due_date && intent.weekday != null) due_date = nextWeekday(referenceDate, intent.weekday);
  let start = null, end = null;
  if (when?.date && when.time) {
    start = `${when.date}T${when.time}`;
    end = when.end || (() => { const d = new Date(`${when.date}T${when.time}`); d.setMinutes(d.getMinutes() + 60); return `${dayOf(d)}T${timeOf(d)}`; })();
  }
  const found = [
    due_date && (mode === 'event' ? (start ? 'time' : 'date') : 'due date'),
    assignee_ids.length && mode !== 'event' && 'owner',
    attendee_ids.length && mode === 'event' && 'guests',
    intent.priority && intent.priority !== 'medium' && 'urgency',
    intent.recurrence && 'repeat',
    tokens.labels.length && 'labels',
  ].filter(Boolean);
  return {
    title: title.slice(0, 200), due_date, due_time, start, end,
    assignee_ids, attendee_ids, priority: intent.priority, recurrence: intent.recurrence, label_names: tokens.labels, found,
  };
}

/** "Call with Arjun at 4", "Team sync tomorrow 10am": a meeting noun first means an event, not a to-do. */
export const looksLikeMeeting = (text) => /^(?:(?:a|an|the)\s+)?(?:(?:quick|short|team|weekly|daily|monthly|client|design|sales|project|1:1|one[- ]on[- ]one|intro|kick-?off)\s+){0,2}(?:call(?=\s+(?:with|about|re|regarding|at|on|for|tomorrow|today|tonight|next|this|from|\d)\b|\s*$)|(?:meeting|sync|catch-?up|standup|stand-up|huddle|demo|interview|lunch|coffee|review meeting|kick-?off)\b(?!\s+(?:notes|minutes|agenda|recording|summary|deck|invite)\b))/i.test(String(text || '').trim());

export const REPEAT_LABEL = { daily: 'every day', weekly: 'every week', monthly: 'every month', quarterly: 'every quarter', yearly: 'every year' };
export { escape as escapeRegExp };

/**
 * Is this chat message someone asking *me* to do something by a date? Cheap word checks first; the full read
 * only runs on likely requests. Returns the read draft, or null.
 */
export function requestForMe(message, { users = [], me = null, members = [], direct = false, referenceDate = new Date(), timeZone = null } = {}) {
  if (!me || !message || message.kind !== 'text' || message.user_id === me.id) return null;
  const body = String(message.body || '');
  if (body.length < 8 || body.length > 600) return null;
  const toMe = body.includes(`](${me.id})`) || direct || new RegExp(`\\b${me.name.split(' ')[0]}\\b`, 'i').test(body);
  if (!toMe || !ASK_CUE.test(body)) return null;
  const read = readMessage(message, { users, me, members, direct, referenceDate, timeZone });
  if (!read.due_date || !read.assignee_ids.includes(me.id) || read.title.length < 4) return null;
  return read;
}
