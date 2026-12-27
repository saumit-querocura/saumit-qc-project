// Reading a slash command: which command, and what its words mean (people, a project, a task, how urgent, when).
// Nothing here touches the database, so the same reading powers the live preview while someone types and the real
// run when they press Enter: what the preview says is exactly what happens.

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const pad = (n) => String(n).padStart(2, '0');
const squash = (s) => String(s || '').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').replace(/\s+([,.;:!?])/g, '$1').trim();
const tidy = (s) => squash(s).replace(/^[\s,;:–—-]+|[\s,;:–—-]+$/g, '').trim();
const capital = (s) => (s ? s[0].toLocaleUpperCase() + s.slice(1) : s);

/** "/task Fix login" → { name: 'task', rest: 'Fix login' }. "//like this" and plain text are not commands. */
export function splitCommand(text) {
  const m = /^\/([a-z][a-z0-9_-]{0,31})(?=\s|$)\s*([\s\S]*)$/i.exec(String(text || '').trim());
  return m ? { name: m[1].toLowerCase(), rest: m[2].trim() } : null;
}

// ---- time zones (no libraries: Intl gives the local wall clock of any instant) ------------------
const fmtCache = new Map();
function wall(instant, timeZone) {
  let f = fmtCache.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'long', hourCycle: 'h23' });
    fmtCache.set(timeZone, f);
  }
  const p = Object.fromEntries(f.formatToParts(new Date(instant)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}`, weekday: WEEKDAYS.indexOf(p.weekday.toLowerCase()) };
}
/** The instant when a team's wall clock shows this date and time. */
export function wallToInstant(date, time, timeZone) {
  const [y, mo, d] = date.split('-').map(Number), [h, mi] = (time || '00:00').split(':').map(Number);
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const offset = (at) => { const w = wall(at, timeZone); const [wy, wm, wd] = w.date.split('-').map(Number); const [wh, wmi] = w.time.split(':').map(Number); return Date.UTC(wy, wm - 1, wd, wh, wmi) - at; };
  let at = guess - offset(guess);
  at = guess - offset(at);
  return at;
}
export function addDays(date, n) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const weekdayOf = (date) => new Date(`${date}T00:00:00Z`).getUTCDay();

/** "Today 5:00 PM", "Tomorrow", "Friday 9:30 AM", "Mon 21 Dec". */
export function whenLabel(when, { now = Date.now(), timeZone = 'UTC' } = {}) {
  if (!when) return '';
  const today = wall(now, timeZone).date;
  const gap = Math.round((Date.parse(`${when.date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 864e5);
  const d = new Date(`${when.date}T00:00:00Z`);
  const day = gap === 0 ? 'Today' : gap === 1 ? 'Tomorrow' : gap === -1 ? 'Yesterday' : gap > 1 && gap < 7 ? capital(WEEKDAYS[d.getUTCDay()])
    : `${capital(WEEKDAYS[d.getUTCDay()]).slice(0, 3)} ${d.getUTCDate()} ${capital(MONTHS[d.getUTCMonth()]).slice(0, 3)}${d.getUTCFullYear() !== Number(today.slice(0, 4)) ? ` ${d.getUTCFullYear()}` : ''}`;
  if (!when.time) return day;
  const [h, m] = when.time.split(':').map(Number);
  return `${day} ${((h + 11) % 12) + 1}:${pad(m)} ${h < 12 ? 'AM' : 'PM'}`;
}

// ---- dates and times in words ----------------------------------------------------------------
const MON = MONTHS.map((m) => m.slice(0, 3)).join('|');
const WD = '(sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)(?:day|nesday|sday|urday|day)?';
const PREP = '(?:\\b(?:on|by|at|due|before|until|till|from)\\s+)?';
const TIME = '(?:(?:at|@|by)\\s+)?(?:(noon|midday|midnight)|(\\d{1,2})(?::([0-5]\\d))?\\s*(am|pm|a\\.m\\.|p\\.m\\.)|([01]?\\d|2[0-3]):([0-5]\\d)|at\\s+(\\d{1,2})(?![\\d:]))';
const PARTS = { morning: '09:00', afternoon: '14:00', evening: '18:00', tonight: '20:00', night: '20:00', eod: '18:00' };

function readTime(m) {
  if (!m) return null;
  if (m[1]) return m[1].toLowerCase() === 'midnight' ? '00:00' : '12:00';
  if (m[2]) {
    let h = Number(m[2]) % 12;
    if (/^p/i.test(m[4])) h += 12;
    return Number(m[2]) > 12 ? null : `${pad(h)}:${m[3] || '00'}`;
  }
  if (m[5]) return `${pad(Number(m[5]))}:${m[6]}`;
  if (m[7]) { const h = Number(m[7]); if (h > 23) return null; return `${pad(h >= 1 && h <= 7 ? h + 12 : h)}:00`; }
  return null;
}
const monthIndex = (w) => MONTHS.findIndex((m) => m.startsWith(w.toLowerCase().slice(0, 3)));

/**
 * Finds when something should happen in free text. Returns { when, rest } where when = { date, time|null, at }
 * (at = the instant, in milliseconds) and rest is the text without the words that said when.
 */
export function readWhen(text, { now = Date.now(), timeZone = 'UTC' } = {}) {
  let s = ` ${text} `;
  const local = wall(now, timeZone);
  let date = null, time = null, at = null;
  const take = (re, fn) => {
    const m = re.exec(s);
    if (!m) return false;
    if (fn(m) === false) return false;
    s = s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length);
    return true;
  };
  // "in 2 hours", "in 30m", "in 3 days", "in a week"
  take(/\bin\s+(an?|half an|\d+(?:\.\d+)?)\s*(m|mins?|minutes?|h|hrs?|hours?|d|days?|w|wks?|weeks?)\b/i, (m) => {
    const n = /^half/i.test(m[1]) ? 0.5 : /^an?$/i.test(m[1]) ? 1 : Number(m[1]);
    const unit = m[2][0].toLowerCase();
    if (unit === 'm' || unit === 'h') {
      at = now + n * (unit === 'm' ? 60e3 : 3600e3);
      const w = wall(at, timeZone); date = w.date; time = w.time;
    } else date = addDays(local.date, Math.round(n * (unit === 'w' ? 7 : 1)));
  });
  const weekday = (m) => {
    const want = WEEKDAYS.findIndex((w) => w.startsWith(m[1].toLowerCase().slice(0, 3)));
    if (want < 0) return false;
    date = addDays(local.date, ((want - local.weekday + 7) % 7) || 7);
    if (m[2]) time = PARTS[m[2].toLowerCase()];
  };
  if (!date) {
    const dayWords = [
      [new RegExp(`${PREP}\\b(today|tonight|eod|end of (?:the )?day)\\b`, 'i'), (m) => { date = local.date; const k = m[1].toLowerCase(); if (k === 'tonight') time = PARTS.tonight; if (k !== 'today' && k !== 'tonight') time = PARTS.eod; }],
      [new RegExp(`${PREP}\\b(?:the\\s+)?day after (?:tomorrow|tmrw|tmr)(?:\\s+(morning|afternoon|evening|night))?\\b`, 'i'), (m) => { date = addDays(local.date, 2); if (m[1]) time = PARTS[m[1].toLowerCase()]; }],
      [new RegExp(`${PREP}\\b(tomorrow|tmrw|tmr|tomorow)(?:\\s+(morning|afternoon|evening|night))?\\b`, 'i'), (m) => { date = addDays(local.date, 1); if (m[2]) time = PARTS[m[2].toLowerCase()]; }],
      [new RegExp(`${PREP}\\b(?:eow|end of (?:the )?week)\\b`, 'i'), () => { date = addDays(local.date, (5 - local.weekday + 7) % 7 || 0); time = PARTS.eod; }],
      [new RegExp(`${PREP}\\bnext week\\b`, 'i'), () => { date = addDays(local.date, ((1 - local.weekday + 7) % 7) || 7); }],
      // Full weekday names anywhere ("friday"); short ones only after on/by/next/this, so "sat down" stays a phrase
      [new RegExp(`(?:\\b(?:on|by|due|before|until|till|from)\\s+|\\b(?:next|this)\\s+)?\\b(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\\b(?:\\s+(morning|afternoon|evening|night))?`, 'i'), weekday],
      [new RegExp(`(?:\\b(?:on|by|due|before|until|till|from|next|this)\\s+)${WD}\\b(?:\\s+(morning|afternoon|evening|night))?`, 'i'), (m) => {
        const want = WEEKDAYS.findIndex((w) => w.startsWith(m[1].toLowerCase().slice(0, 3)));
        if (want < 0) return false;
        date = addDays(local.date, ((want - local.weekday + 7) % 7) || 7);
        if (m[2]) time = PARTS[m[2].toLowerCase()];
      }],
      [new RegExp(`${PREP}\\b(\\d{4})-(\\d{2})-(\\d{2})\\b`, 'i'), (m) => { const d = `${m[1]}-${m[2]}-${m[3]}`; if (new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) !== d) return false; date = d; }],
      [new RegExp(`${PREP}\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MON})[a-z]*\\.?(?:\\s+(\\d{4}))?\\b`, 'i'), (m) => { date = pickDate(Number(m[1]), monthIndex(m[2]), m[3], local.date); return !!date; }],
      [new RegExp(`${PREP}\\b(${MON})[a-z]*\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?\\b`, 'i'), (m) => { date = pickDate(Number(m[2]), monthIndex(m[1]), m[3], local.date); return !!date; }],
    ];
    for (const [re, fn] of dayWords) if (take(re, fn)) break;
  }
  if (!at) {
    take(new RegExp(`(?:^|\\s)${TIME}(?=[\\s,.;!?]|$)`, 'i'), (m) => { const t = readTime(m); if (!t) return false; time = t; });
    if (!time) take(/\b(?:in the\s+|this\s+)?(morning|afternoon|evening)\b/i, (m) => { time = PARTS[m[1].toLowerCase()]; });
  }
  if (!date && !time) return { when: null, rest: text };
  if (!date) date = time > local.time ? local.date : addDays(local.date, 1); // just a time: the next time the clock shows it
  if (!at) at = wallToInstant(date, time || '00:00', timeZone);
  return { when: { date, time: time || null, at }, rest: s.replace(/\s+/g, ' ').trim() };
}
function pickDate(day, month, year, today) {
  if (month < 0 || day < 1 || day > 31) return null;
  let y = year ? Number(year) : Number(today.slice(0, 4));
  let d = `${y}-${pad(month + 1)}-${pad(day)}`;
  if (new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) !== d) return null;
  if (!year && d < today) { y += 1; d = `${y}-${pad(month + 1)}-${pad(day)}`; }
  return d;
}

/** "for 30 minutes", "for 1h", "for 1.5 hours" → minutes. */
export function readDuration(text) {
  const m = /\bfor\s+(\d+(?:\.\d+)?|an?|half an)\s*(m|mins?|minutes?|h|hrs?|hours?)\b/i.exec(text);
  if (!m) return { minutes: null, rest: text };
  const n = /^half/i.test(m[1]) ? 0.5 : /^an?$/i.test(m[1]) ? 1 : Number(m[1]);
  const minutes = Math.round(n * (/^h/i.test(m[2]) ? 60 : 1));
  return { minutes: minutes > 0 && minutes <= 24 * 60 ? minutes : null, rest: (text.slice(0, m.index) + ' ' + text.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trim() };
}

// ---- people, projects, tasks, urgency ----------------------------------------------------------
/** A teammate from one word: their first name, full name without spaces, or email name. Only one match counts. */
export function findPerson(word, users = []) {
  const w = String(word || '').toLowerCase().replace(/[^\p{L}\p{N}._-]/gu, '');
  if (w.length < 2) return null;
  const active = users.filter((u) => u.active !== false && u.active !== 0);
  const exact = active.filter((u) => u.name.toLowerCase().replace(/\s+/g, '') === w || u.email?.toLowerCase().split('@')[0] === w);
  if (exact.length === 1) return exact[0];
  const first = active.filter((u) => u.name.toLowerCase().split(/\s+/)[0] === w);
  if (first.length === 1) return first[0];
  const starts = active.filter((u) => u.name.toLowerCase().split(/\s+/).some((part) => part.startsWith(w)));
  return starts.length === 1 && w.length >= 3 ? starts[0] : null;
}
export function findProject(word, projects = []) {
  const w = String(word || '').toLowerCase().replace(/[-_]+/g, ' ').trim();
  if (!w) return null;
  const live = projects.filter((p) => !p.archived);
  const norm = (p) => p.name.toLowerCase().replace(/[-_]+/g, ' ');
  const exact = live.filter((p) => norm(p) === w || norm(p).replace(/\s+/g, '') === w.replace(/\s+/g, ''));
  if (exact.length === 1) return exact[0];
  const starts = live.filter((p) => norm(p).startsWith(w));
  return starts.length === 1 ? starts[0] : null;
}
const PRIORITY_WORDS = { urgent: 'urgent', asap: 'urgent', high: 'high', important: 'high', medium: 'medium', normal: 'medium', low: 'low' };

/**
 * Everything a command's words can say. ctx: { users, projects, meId, now, timeZone }.
 * Returns { text, people, unknownPeople, taskId, projectId, unknownProject, priority, when, minutes }.
 */
export function readArgs(input, ctx = {}) {
  let s = ` ${String(input || '')} `;
  const out = { people: [], unknownPeople: [], taskId: null, projectId: null, unknownProject: null, priority: null, when: null, minutes: null };
  const addPerson = (id) => { if (id && !out.people.includes(id)) out.people.push(id); };
  // Mentions picked from the list: @[Name](id)
  s = s.replace(/@\[([^\]]+)\]\((\d+)\)/g, (_, _n, id) => { addPerson(Number(id)); return ' '; });
  // Typed mentions: @me, @ravi
  s = s.replace(/(^|\s)@([\p{L}\p{N}._-]+)/gu, (all, lead, word) => {
    if (/^(me|myself)$/i.test(word)) { addPerson(ctx.meId); return lead; }
    const u = findPerson(word, ctx.users || []);
    if (u) addPerson(u.id); else out.unknownPeople.push(word);
    return lead;
  });
  // A task by number: #123
  s = s.replace(/(^|\s)#(\d{1,9})\b/, (_, lead, id) => { out.taskId = Number(id); return lead; });
  // A project: #website or #"Website relaunch"
  s = s.replace(/(^|\s)#(?:"([^"]+)"|([\p{L}\p{N}_-][\p{L}\p{N}._-]*))/u, (all, lead, quoted, word) => {
    const p = findProject(quoted || word, ctx.projects || []);
    if (p) out.projectId = p.id; else out.unknownProject = quoted || word;
    return lead;
  });
  // Urgency: !urgent, !high, !low, !!! and !!
  s = s.replace(/(^|\s)(!{2,3}|!(urgent|asap|high|important|medium|normal|low))(?=\s|$)/i, (_, lead, all, word) => {
    out.priority = word ? PRIORITY_WORDS[word.toLowerCase()] : all.length === 3 ? 'urgent' : 'high';
    return lead;
  });
  const d = readDuration(s);
  out.minutes = d.minutes; s = d.rest;
  const w = readWhen(s, ctx);
  out.when = w.when; s = w.rest;
  out.text = dropDanglingWords(tidy(s), out);
  return out;
}

/**
 * Once "@ravi", "tomorrow" or "#website" are lifted out, the little words that led into them are left hanging:
 * "Fix login page for @Ravi tomorrow" → "Fix login page for". Trim those from the ends, never from the middle.
 */
const DANGLING = /\s+(?:for|to|by|on|at|in|due|with|and|before|until|assign(?:ed)?(?:\s+to)?)$/i;
function dropDanglingWords(text, found) {
  if (!found.people.length && !found.when && !found.projectId && !found.unknownProject && !found.minutes && !found.unknownPeople.length) return text;
  let t = ` ${text}`;
  for (let i = 0; i < 4 && DANGLING.test(t); i += 1) t = t.replace(DANGLING, '');
  if (found.people.length) t = t.replace(/^\s*(?:for|assign(?:ed)?\s+to)\s*[:,–—-]?\s+/i, ' ');
  return tidy(t) || text;
}

/** /remind's words: "me to call Ravi", "@ravi to send the deck", "to stretch" → who and what. */
export function readReminder(text) {
  let s = squash(text);
  let me = false;
  s = s.replace(/^(?:me|myself)\b\s*/i, () => { me = true; return ''; });
  s = s.replace(/^(?:to|that|about|for)\s+/i, '');
  return { me, text: tidy(s) };
}

/** /poll's words: `"Lunch?" Pizza, Dosa` or `Lunch? Pizza | Dosa` or `Lunch | Pizza | Dosa`, with --multi for several choices. */
export function readPoll(text) {
  let s = String(text || '');
  const flags = { multi: false };
  s = s.replace(/(^|\s)--?multi(?:ple)?\b/gi, (_, lead) => { flags.multi = true; return lead; }).trim();
  let question = '', rest = '';
  let m;
  if ((m = /^["“]([^"”]+)["”]\s*([\s\S]*)$/.exec(s))) { question = m[1]; rest = m[2]; }
  else if ((m = /^([^?|\n]+\?)\s*([\s\S]*)$/.exec(s))) { question = m[1]; rest = m[2]; }
  else { const parts = s.split(/\s*[|\n]\s*/); question = parts.shift() || ''; rest = parts.join('|'); }
  const options = [...new Set(rest.split(/[|,\n]/.test(rest) ? /\s*[|,\n]\s*/ : /\s+or\s+/i).map(tidy).filter(Boolean).map((o) => o.slice(0, 80)))];
  return { question: tidy(question).slice(0, 200), options, ...flags };
}
