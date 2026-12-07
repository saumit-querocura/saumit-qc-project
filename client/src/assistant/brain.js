// The Agram assistant's understanding: turns what someone says into an action, asking a short question when
// something is missing ("What's the message?", "Did you mean Rohan Gupta or Rohan Mehta?"). Pure: it never
// saves anything. The caller runs the returned action and reads `say` aloud.
import { interpretSchedule } from '../smart-schedule.js';
import { actionTitle, findWhen, readIntent, REPEAT_LABEL } from '../smart-intent.js';
import { readQuery, similarTasks } from '../smart-find.js';
import { normalizeSpeech } from './speech-fixes.js';

// ---- names heard by a speech model: "Utantica" is Udantika, "Cavia" is Kavya ------------------------------
const sound = (w) => String(w || '').toLowerCase().normalize('NFKD').replace(/[^a-z]/g, '')
  .replace(/ph/g, 'f').replace(/c(?=[eiy])/g, 's').replace(/[cq]/g, 'k').replace(/[dt]+/g, 't').replace(/[bp]+/g, 'p').replace(/[vw]+/g, 'v')
  .replace(/[sz]+/g, 's').replace(/[gj]+/g, 'g').replace(/y/g, 'i').replace(/(?<=[^aeiou])h/g, '').replace(/(.)\1+/g, '$1');
function distance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
// Indian accents and speech models blur vowels ("Vantesh" for Venkatesh, "Sidarth" for Siddharth), so the
// consonants alone count too, a little less.
const skeleton = (w) => sound(w).replace(/^([aeiou])[aeiou]*/, '$1').replace(/(?<=.)[aeiou]+/g, '').replace(/(.)\1+/g, '$1');
const near = (x, y) => (x && y ? 1 - distance(x, y) / Math.max(x.length, y.length) : 0);
const likeness = (a, b) => {
  const plain = near(sound(a), sound(b));
  const x = skeleton(a), y = skeleton(b);
  return Math.max(plain, x.length >= 3 && y.length >= 3 ? near(x, y) * 0.92 : 0);
};

/** People whose name sounds like what was heard, best first. */
export function matchPeople(heard, users = [], { me = null } = {}) {
  const words = String(heard || '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  // A name said in full ("Rohan Gupta") is that person, even when another Rohan sounds close.
  const said = words.join(' ').toLowerCase().replace(/[^\p{L} ]/gu, '');
  const exact = users.filter((u) => u.active !== false && u.id !== me?.id && u.name.toLowerCase() === said);
  if (exact.length === 1) return exact;
  const scored = users.filter((u) => u.active !== false && u.id !== me?.id).map((u) => {
    const parts = u.name.split(/\s+/);
    const full = likeness(words.join(''), parts.join(''));
    const first = likeness(words[0], parts[0]);
    const both = words.length > 1 && parts.length > 1 ? (first + likeness(words.at(-1), parts.at(-1))) / 2 : 0;
    return { user: u, score: Math.max(full, words.length === 1 ? first : both, first * 0.92) };
  }).filter((m) => m.score >= 0.72).sort((a, b) => b.score - a.score);
  if (!scored.length) return [];
  const best = scored[0].score;
  return scored.filter((m) => best - m.score < 0.08).map((m) => m.user);
}

const clean = (s) => String(s || '').replace(/[“”"]/g, '').replace(/\s+/g, ' ').replace(/^[\s,.;:!?-]+|[\s,.;:!?-]+$/g, '').trim();
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const first = (u) => u.name.split(' ')[0];
const listNames = (us) => us.length < 2 ? us.map(first).join('') : `${us.slice(0, -1).map(first).join(', ')} and ${first(us.at(-1))}`;
const YES = /^(?:yes|yeah|yep|yup|sure|ok(?:ay)?|send(?: it)?|do it|go ahead|confirm|correct|right|please do)\b/i;
const NO = /^(?:no|nope|nah|cancel|stop|never ?mind|forget it|don'?t)\b/i;

function spokenTime(date, time) {
  const d = new Date(`${date}T${time || '12:00'}:00`);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const diff = Math.round((new Date(`${date}T00:00:00`) - today) / 864e5);
  const day = diff === 0 ? 'today' : diff === 1 ? 'tomorrow' : d.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
  return time ? `${day} at ${d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }).replace(':00', '')}` : day;
}

const withoutWhenText = (text, when) => text.replace(when.text, ' ').replace(/\s+(?:at|on|by|for|from)\s*$/i, '').replace(/\s+/g, ' ').trim();

// Pull "with Arjun and Kavya" out of a sentence; names that sound close count.
function peopleAfter(word, text, users, me) {
  // Each name may be one word or two ("Kavya" or "Kavya Reddy").
  const NAME = String.raw`[\p{L}.'-]+(?:\s+(?!(?:and|or|at|on|to|for|from|by|in|the|a|an|tomorrow|today|tonight|next|this|about|regarding|saying|that)\b)[\p{L}.'-]+)?`;
  const m = text.match(new RegExp(String.raw`\b${word}\s+(${NAME}(?:\s*(?:,|and|&)\s*${NAME})*)`, 'iu'));
  if (!m) return { people: [], unknown: [], text };
  const people = [], unknown = [];
  const stop = /^(?:the|a|an|my|our|team|everyone|at|on|from|to|by|tomorrow|today|tonight|next|this|for|about|regarding|in)$/i;
  let used = '', consumed = 0;
  for (const chunk of m[1].split(/\s*(?:,|\band\b|&)\s*/i)) {
    const words = chunk.split(/\s+/).filter((w) => !stop.test(w));
    if (!words.length) break;
    // Try two words (first and last name), then one.
    const two = words.length > 1 ? matchPeople(words.slice(0, 2).join(' '), users, { me }) : [];
    const one = two.length === 1 ? two : matchPeople(words[0], users, { me });
    const nameWords = two.length === 1 ? 2 : 1;
    if (one.length === 1) people.push(one[0]); else if (one.length > 1) unknown.push({ heard: words[0], options: one }); else break;
    used += ` ${chunk.split(/\s+/).slice(0, nameWords).join(' ')}`;
    consumed++;
    if (chunk.split(/\s+/).length > nameWords) break; // the name ended mid-chunk ("Kavya tomorrow")
  }
  // Remove "with <names>" (keeping whatever followed the last name, e.g. "tomorrow at 3").
  if (!consumed) return { people, unknown, text };
  const names = used.trim().split(/\s+/);
  const re = new RegExp(`\\b${word}\\s+${names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('(?:\\s*(?:,|and|&)\\s*|\\s+)')}\\b`, 'iu');
  return { people, unknown, text: text.replace(re, ' ').replace(/\s+/g, ' ').trim() };
}

const COMMAND = '(?:remind|add|create|schedule|set up|book|send|tell|message|text|let|mark|ask|put|make a|cancel|move)\\b';
const pad2 = (n) => String(n).padStart(2, '0');
function plusMinutes(wall, mins) {
  const d = new Date(`${wall}:00`); d.setMinutes(d.getMinutes() + mins);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}
// A date and/or time from a short phrase: "5 pm", "tomorrow", "Friday at 3", "next Monday morning".
function whenOf(phrase, now) {
  const w = interpretSchedule(`do it ${phrase}`, { referenceDate: now });
  const loose = findWhen(phrase, now);
  let date = w.date || loose?.date || null, time = w.time || loose?.time || null;
  const bare = !time && phrase.match(/^(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?$/i);
  if (bare && Number(bare[1]) <= 23) {
    let h = Number(bare[1]); if (bare[3] ? /p/i.test(bare[3]) && h < 12 : h >= 1 && h <= 7) h += 12;
    time = `${pad2(h)}:${bare[2] || '00'}`;
  }
  if (!date && time) {
    const d = new Date(now); if (`${pad2(d.getHours())}:${pad2(d.getMinutes())}` > time) d.setDate(d.getDate() + 1);
    date = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }
  return date ? { date, time } : null;
}
// "at 5" / "at 3:30" with no am/pm, inside a longer sentence: working hours (1–7 means afternoon).
function bareHour(text) {
  const m = text.match(/\bat\s+(\d{1,2})(?::(\d{2}))?\b(?!\s*(?:a\.?m|p\.?m|o'?clock in the morning))/i);
  if (!m || Number(m[1]) > 23) return null;
  let h = Number(m[1]); if (h >= 1 && h <= 7) h += 12;
  return { time: `${pad2(h)}:${m[2] || '00'}`, text: m[0] };
}
function fillBareTime(date, time, text, now) {
  if (time) {
    // "at 4:30" with no am/pm during the working day means the afternoon, as a bare "at 4" does.
    const m = text.match(/\b(?:at|by|to|from|till|until)\s+([1-7]):([0-5]\d)\b(?!\s*(?:a\.?m|p\.?m|in the morning))/i);
    if (!m || time !== `0${m[1]}:${m[2]}`) return { date, time };
    const pm = `${pad2(Number(m[1]) + 12)}:${m[2]}`;
    const n = new Date(now), today = `${n.getFullYear()}-${pad2(n.getMonth() + 1)}-${pad2(n.getDate())}`;
    const named = /\b(?:tomorrow|today|tonight|monday|tuesday|wednesday|thursday|friday|saturday|sunday|next|on\s+\d|\d{1,2}(?:st|nd|rd|th)?\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec))/i.test(text);
    // The morning time had already gone, so it was put on tomorrow; this afternoon it still is today.
    const day = !named && `${pad2(n.getHours())}:${pad2(n.getMinutes())}` < pm ? today : date;
    return { date: day, time: pm };
  }
  const b = bareHour(text);
  if (!b) return { date, time };
  if (date) return { date, time: b.time };
  const d = new Date(now); if (/\btomorrow\b/i.test(text)) d.setDate(d.getDate() + 1);
  else if (`${pad2(d.getHours())}:${pad2(d.getMinutes())}` > b.time) d.setDate(d.getDate() + 1);
  return { date: `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`, time: b.time };
}

// An upcoming event or an open task, named the way people say it: "my call with Kavya", "the invoice task".
function findThing(phrase, { events = [], tasks = [], users = [], me }) {
  const want = phrase.replace(/\b(?:task|to-?do)\b/gi, '').replace(/\s+/g, ' ').trim();
  const isEvent = /\b(?:call|meeting|sync|event|catch-?up|standup|stand-up|review|demo|interview|lunch)\b/i.test(phrase);
  const people = peopleAfter('with', want, users, me).people;
  const score = (title) => Math.max(likeness(want, title), similarTasks(want, [{ title, status: 'todo' }]).length ? 0.9 : 0,
    want.split(/\s+/).filter((w) => w.length > 2).every((w) => title.toLowerCase().includes(w.toLowerCase().replace(/s$/, ''))) ? 0.85 : 0);
  const ev = events.map((e) => ({ kind: 'event', item: e, s: (people.length && people.every((p) => e.attendee_ids?.includes(p.id) || e.title.includes(first(p))) ? 0.95 : 0) || score(e.title) }));
  const ts = isEvent ? [] : tasks.filter((t) => t.status !== 'done' && !t.archived_at).map((t) => ({ kind: 'task', item: t, s: score(t.title) }));
  const best = [...ev, ...ts].filter((x) => x.s >= 0.6).sort((a, b) => b.s - a.s);
  return best[0] || null;
}

const VIEWS = [[/messages?|chats?/, 'messages'], [/inbox|notifications?/, 'inbox'], [/calendar|events?|schedule/, 'events'], [/my day|today'?s plan/, 'myday'],
  [/my work|my tasks/, 'my'], [/board|team board|all tasks/, 'all'], [/notebooks?|notes/, 'notebooks'], [/files?|documents?/, 'files'], [/settings/, 'settings'],
  [/insights?|dashboard/, 'dashboard'], [/people|team/, 'team'], [/home/, 'home']];

export const HELP = 'You can say things like: “Remind me to call the bank at 5”, “Schedule a call with Kavya tomorrow at 3”, “Send a message to Rohan”, “Add a task to review the pricing page by Friday”, “What’s due today?”, “What did I miss?”, “Move my call with Kavya to 4”, “Give the invoice task to Arjun” or “Mark the invoice task as done”. After I do something you can say “undo”, “move it to Friday” or “invite Meera too”.';

/**
 * respond(text, state, ctx) → { say, state, action? }
 * ctx: { users, me, conversations, tasks, now }. state carries a half-finished request between turns.
 */
// Names a speech model split or glued: "with you dantika" (Udantika), "Ask an Anya" (Ananya), "to sit earth"
// (Siddharth), "with VenkatesHat4" (Venkatesh at 4). After a word that's followed by a name ("with", "to",
// "ask"…), up to four words are tried together and compared by sound with the team's first names.
const BEFORE_NAME = /^(?:with|to|ask|tell|and|&|message|text|ping|from|invite|cc|for|assign|remind)$/i;
const NOT_NAME = /^(?:the|a|an|my|our|me|us|everyone|team|all|at|on|by|in|for|from|to|tomorrow|today|tonight|next|this|saying|that|about|regarding|and|or|is|was|be|do|call|meeting|task|message|\d.*)$/i;
export function repairNames(text, users = [], me = null) {
  const people = users.filter((u) => u.active !== false && u.id !== me?.id).map((u) => ({ u, first: u.name.split(/\s+/)[0], full: u.name.replace(/\s+/g, '') }));
  if (!people.length) return text;
  const words = String(text).split(/\s+/);
  const bare = (w) => w.replace(/[^\p{L}\d:]/gu, '');
  const best = (heard) => {
    let top = null;
    // Names starting with an "oo" sound are often written "you…": "you dantika" is Udantika.
    const variants = [heard, heard.replace(/^you/i, 'u')];
    for (const p of people) {
      const sc = Math.max(...variants.map((h) => Math.max(likeness(h, p.first), likeness(h, p.full) - 0.02)));
      if (!top || sc > top.sc) top = { p, sc };
    }
    return top;
  };
  for (let i = 1; i < words.length; i++) {
    if (!BEFORE_NAME.test(bare(words[i - 1])) && !/,$/.test(words[i - 1])) continue;
    if (!bare(words[i]) || people.some((p) => bare(words[i]).toLowerCase() === p.first.toLowerCase())) continue;
    // A name glued to "at 4": "VenkatesHat4", "Venkateshet", "Venkateshad".
    const glued = bare(words[i]).match(/^(\p{L}{3,}?)(?:h?[ae][td])(\d{1,2}(?::\d{2})?)?$/iu);
    if (glued) {
      const g = best(glued[1]);
      const whole = best(bare(words[i]));
      if (g && g.sc >= 0.85 && g.sc > (whole?.sc || 0) + 0.05) { words[i] = `${g.p.first} at${glued[2] ? ` ${glued[2]}` : ''}`; continue; }
    }
    // "Ask an Ananya": a stray article before a name.
    if (/^(?:a|an|the)$/i.test(bare(words[i])) && words[i + 1]) {
      const nx = best(bare(words[i + 1]));
      if (nx && nx.sc >= 0.8) { words.splice(i, 1); }
    }
    let pick = null;
    for (let n = 1; n <= 4 && i + n <= words.length; n++) {
      const span = words.slice(i, i + n).map(bare);
      if (span.some((w, k) => !w || (k > 0 && NOT_NAME.test(w)) || (k === 0 && NOT_NAME.test(w) && !/^(?:an|a)$/i.test(w)))) break;
      const b = best(span.join(''));
      if (b && b.sc >= (n === 1 ? 0.8 : 0.84) && (!pick || b.sc > pick.sc)) pick = { ...b, n };
    }
    // Only a real improvement: a single word that already matches is left for the usual matching.
    if (pick && pick.n > 1) {
      const trail = words[i + pick.n - 1].match(/[,.;:!?]+$/)?.[0] || '';
      words.splice(i, pick.n, pick.p.first + trail);
    }
  }
  return words.join(' ');
}

export function respond(input, state = null, ctx) {
  const { users = [], me, conversations = [], tasks = [], now = new Date() } = ctx;
  // Speech models write "5 p.m."; the trailing full stop would otherwise be lost and "p.m" misread.
  // Common mishearings put right; a dictated message body is kept exactly as said.
  if (!(state && state.need === 'body')) input = normalizeSpeech(input, { isExact: (w) => users.some((u) => u.name.split(/\s+/).some((p) => p.toLowerCase() === w.toLowerCase())) });
  if (!(state && state.need === 'body')) input = repairNames(input, users, me);
  const text = clean(String(input || '').replace(/\b(\d{1,2}(?::\d{2})?)\s*([ap])\.\s?m\.?/gi, '$1 $2m')).replace(/^(?:ok(?:ay)?|so|um+|uh+|please)[,\s]+/i, '');
  if (!text) return { say: state ? state.ask : 'I’m listening.', state };
  if (NO.test(text) && (state || /^(?:cancel|stop|never ?mind|forget it)$/i.test(text))) return { say: 'Okay, cancelled.', state: null };

  // ---- finishing a half-done request ------------------------------------------------------------------------
  if (state) {
    if (state.need === 'person') {
      const pick = state.options ? state.options.find((u) => likeness(text, u.name) > 0.7 || likeness(text.split(/\s+/)[0], first(u)) > 0.75 || new RegExp(`\\b${first(u)}\\b`, 'i').test(text) || new RegExp(`\\b${u.name.split(' ').at(-1)}\\b`, 'i').test(text) || (/first|1st/.test(text) && u === state.options[0]) || (/second|2nd|other/.test(text) && u === state.options[1]))
        : matchPeople(text.replace(/^(?:to|it'?s|send it to)\s+/i, ''), users, { me });
      const found = Array.isArray(pick) ? pick : pick ? [pick] : [];
      if (found.length !== 1) return { say: found.length ? `Did you mean ${found.slice(0, 3).map((u) => u.name).join(' or ')}?` : 'I couldn’t find that person. Who should it go to?', state: { ...state, options: found.length ? found.slice(0, 3) : state.options } };
      if (state.kind === 'assign') return { say: `Gave “${state.task.title}” to ${first(found[0])}.`, state: null, action: { type: 'assign', task: state.task, user: found[0] } };
      return continueWith({ ...state, ...state.fill(found[0]), need: null, options: null }, ctx);
    }
    if (state.need === 'body') return continueWith(state.kind === 'task' ? { ...state, title: cap(actionTitle(text)), need: null } : { ...state, body: cap(String(input).trim().replace(/^["“]|["”]$/g, '')), need: null }, ctx);
    if (state.need === 'time') {
      const kind = state.kind === 'event' ? 'event' : 'task';
      const w = interpretSchedule(`${kind === 'event' ? 'schedule meeting' : 'do it'} ${text}`, { mode: kind === 'event' ? 'event' : 'task', referenceDate: now });
      const loose = findWhen(text, now);
      let date = w.date || loose?.date, time = w.time || loose?.time;
      const bare = !time && text.match(/\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?\b/i);
      if (bare && Number(bare[1]) <= 23) {
        let h = Number(bare[1]); if (bare[3] ? /p/i.test(bare[3]) && h < 12 : h >= 1 && h <= 7) h += 12;
        time = `${String(h).padStart(2, '0')}:${bare[2] || '00'}`;
        if (!date) { const d = new Date(now); if (/tomorrow/i.test(text)) d.setDate(d.getDate() + 1); else if (`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` > time) d.setDate(d.getDate() + 1); date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
      }
      if (!date || !time) return { say: 'Sorry, what time? For example “tomorrow at 4 pm”.', state };
      if (state.kind === 'move-reminder') return { say: `Moved “${state.last.label}” to ${spokenTime(date, time)}.`, state: null, action: { type: 'edit', last: state.last, changes: { due_date: date, due_time: time } } };
      return continueWith({ ...state, date, time, end: w.end || null, need: null }, ctx);
    }
    if (state.need === 'confirm') {
      if (YES.test(text)) return { say: state.doneSay, state: null, action: state.action };
      if (state.kind === 'message' && !NO.test(text)) return continueWith({ ...state, body: cap(text), need: null }, ctx); // a corrected message
      return { say: 'Okay, I won’t.', state: null };
    }
    if (state.need === 'which-task') {
      const t = state.options.find((o) => likeness(text, o.title) > 0.6 || o.title.toLowerCase().includes(text.toLowerCase()) || (/first|1st/.test(text) && o === state.options[0]) || (/second|2nd/.test(text) && o === state.options[1]));
      if (!t) return { say: `Which one: ${state.options.map((o) => `“${o.title}”`).join(' or ')}?`, state };
      return { say: `Marked “${t.title}” as done.`, state: null, action: { type: 'done', task: t } };
    }
    if (state.need === 'add-as-task') {
      if (YES.test(text)) return respond(`add a task ${state.text}`, null, ctx);
      // Anything else: treat it as a new request.
    }
  }

  // ---- two requests in one breath: "Remind me to call mom at 5 and add a task to buy milk" ----------------------
  const split = text.match(new RegExp(`^(.{6,}?)(?:,\\s*|\\s+)(?:and then|then|and also|also|and)\\s+(${COMMAND}.+)$`, 'i'));
  if (split) {
    const first = respond(split[1], null, ctx);
    if (!first.state) return { ...first, then: split[2] };
  }

  // ---- about the thing I just did: "undo", "move it to 5", "invite Arjun too", "make it urgent" -----------------
  const last = ctx.last;
  if (last) {
    if (/^(?:undo(?: that| it)?|cancel (?:that|it)|delete (?:that|it)|remove (?:that|it)|take (?:that|it) back|scratch that|revert(?: that)?)$/i.test(text)) {
      return { say: `Undone: ${last.label}.`, state: null, action: { type: 'undo', last } };
    }
    const move = text.match(/^(?:(?:actually|no|wait)[,\s]+)?(?:move|change|push|shift|reschedule|make|set|put)\s+(?:it|that|this)(?:\s+(?:to|for|till|until|at|on))?\s+(.+)$/i)
      || text.match(/^(?:actually|no|wait)[,\s]+(?:make it\s+|at\s+|on\s+)?(.+)$/i);
    if (move && /\b(?:urgent|high|low|important|asap)\b/i.test(move[1]) && last.kind !== 'event') {
      const priority = /urgent|asap/i.test(move[1]) ? 'urgent' : /low/i.test(move[1]) ? 'low' : 'high';
      return { say: `Made “${last.label}” ${priority}.`, state: null, action: { type: 'edit', last, changes: { priority } } };
    }
    if (move) {
      const when = whenOf(move[1], now);
      if (when) {
        if (last.kind === 'event') {
          const mins = last.minutes || 60;
          const start = `${when.date}T${when.time || last.starts_at.slice(11)}`;
          return { say: `Moved “${last.label}” to ${spokenTime(when.date, when.time || last.starts_at.slice(11))}.`, state: null,
            action: { type: 'edit', last, changes: { starts_at: start, ends_at: plusMinutes(start, mins) } } };
        }
        if (last.kind === 'task' || last.kind === 'reminder') {
          if (last.kind === 'reminder' && !when.time) return { say: 'What time should I remind you?', state: { kind: 'move-reminder', need: 'time', last, ask: 'What time?' } };
          return { say: `Moved “${last.label}” to ${spokenTime(when.date, when.time)}.`, state: null,
            action: { type: 'edit', last, changes: { due_date: when.date, due_time: when.time || null } } };
        }
      }
    }
    const invite = text.match(/^(?:also\s+)?(?:invite|add)\s+(.+?)(?:\s+(?:too|as well|also|to (?:it|that|the (?:call|meeting|event))))?$/i);
    if (invite && last.kind === 'event') {
      const { people } = peopleAfter('with', `with ${invite[1]}`, users, me);
      if (people.length) return { say: `Invited ${listNames(people)} too.`, state: null, action: { type: 'edit', last, changes: { attendee_ids: [...new Set([...(last.attendee_ids || []), ...people.map((p) => p.id)])] } } };
    }
    const give = text.match(/^(?:assign|give|hand)\s+(?:it|that|this)\s+(?:over\s+)?to\s+(.+)$/i);
    if (give && (last.kind === 'task' || last.kind === 'reminder')) {
      const who = matchPeople(give[1], users, { me });
      if (who.length === 1) return { say: `Gave “${last.label}” to ${first(who[0])}.`, state: null, action: { type: 'assign', task: { id: last.id, assignee_ids: last.assignee_ids || [me?.id] }, user: who[0] } };
    }
  }

  // ---- catching up --------------------------------------------------------------------------------------------
  const from = text.match(/^(?:any|did i get any|are there any|read(?: me)?)\s+(?:new\s+|unread\s+)?messages?\s+from\s+(.+)$/i);
  if (from) { const who = matchPeople(from[1], users, { me }); return { say: '', state: null, action: { type: 'catchup', from: who[0] || null, heard: from[1] } }; }
  if (/^(?:what did i miss|catch me up|what'?s new|anything new|any (?:new |unread )?(?:messages|updates|notifications)|read (?:me )?my (?:new )?messages|did i get any messages)\b/i.test(text)) {
    return { say: '', state: null, action: { type: 'catchup' } };
  }

  // ---- changing existing work by name: "move my call with Kavya to 4", "cancel the design review",
  //      "give the invoice task to Arjun", "push the GST invoice to Friday" -------------------------------------
  const resched = text.match(/^(?:move|reschedule|push|shift|postpone|change|delay|bring forward)\s+(?:my\s+|the\s+|our\s+)?(.+?)\s+(?:to|till|until|for|by)\s+(.+)$/i);
  if (resched) {
    const target = findThing(resched[1], ctx);
    const when = whenOf(resched[2], now);
    if (target && when) {
      if (target.kind === 'event') {
        const e = target.item, mins = Math.max(15, Math.round((new Date(`${e.ends_at}:00`) - new Date(`${e.starts_at}:00`)) / 60000) || 60);
        const start = `${when.date}T${when.time || e.starts_at.slice(11)}`;
        return { say: `Moved “${e.title}” to ${spokenTime(when.date, when.time || e.starts_at.slice(11))}.`, state: null, action: { type: 'edit', last: { kind: 'event', id: e.id, label: e.title }, changes: { starts_at: start, ends_at: plusMinutes(start, mins) } } };
      }
      return { say: `Moved “${target.item.title}” to ${spokenTime(when.date, when.time)}.`, state: null, action: { type: 'edit', last: { kind: 'task', id: target.item.id, label: target.item.title }, changes: { due_date: when.date, due_time: when.time || null } } };
    }
    if (!target && /\b(?:call|meeting|sync|event|task)\b/i.test(resched[1])) return { say: `I couldn’t find “${resched[1]}”.`, state: null };
  }
  const drop = text.match(/^(?:cancel|call off|delete|remove|scrap)\s+(?:my\s+|the\s+|our\s+)?(.+)$/i);
  if (drop && !/^(?:that|it|this)$/i.test(drop[1])) {
    const target = findThing(drop[1], ctx);
    if (target) {
      const label = target.item.title;
      const action = target.kind === 'event' ? { type: 'delete-event', id: target.item.id } : { type: 'delete-task', id: target.item.id };
      return { say: `${target.kind === 'event' ? 'Cancel' : 'Delete'} “${label}”${target.kind === 'event' ? ` (${spokenTime(target.item.starts_at.slice(0, 10), target.item.starts_at.slice(11))})` : ''}?`,
        state: { need: 'confirm', action, doneSay: `${target.kind === 'event' ? 'Cancelled' : 'Deleted'} “${label}”.`, ask: 'Are you sure?' } };
    }
  }
  const handover = text.match(/^(?:assign|give|hand(?: over)?|transfer|reassign|pass)\s+(?:the\s+)?(.+?)\s+(?:task\s+)?to\s+(\S+(?:\s+\S+)?)$/i);
  if (handover && !/^(?:it|that|this)$/i.test(handover[1])) {
    const target = findThing(handover[1], { ...ctx, events: [] });
    const who = matchPeople(handover[2], users, { me });
    if (target && who.length === 1) return { say: `Gave “${target.item.title}” to ${first(who[0])}.`, state: null, action: { type: 'assign', task: target.item, user: who[0] } };
    if (target && who.length > 1) return { say: `Did you mean ${who.slice(0, 3).map((u) => u.name).join(' or ')}?`, state: { need: 'person', options: who.slice(0, 3), ask: 'Which person?', kind: 'assign', task: target.item, fill: (u) => ({ user: u }) } };
  }

  // ---- what can you do / thanks -----------------------------------------------------------------------------
  if (/^(?:help|what can you do|how does this work|what do you do)\b/i.test(text)) return { say: HELP, state: null };
  if (/^(?:thanks?|thank you|cheers|great|awesome|perfect|cool)\b/i.test(text)) return { say: 'Anytime.', state: null };

  // ---- navigation ------------------------------------------------------------------------------------------
  const nav = text.match(/^(?:open|go to|show(?: me)?|take me to|switch to)\s+(?:the\s+|my\s+)?(.+)$/i);
  if (nav && !/\b(?:tasks? (?:due|for)|overdue|due)\b/i.test(nav[1])) {
    const hit = VIEWS.find(([re]) => re.test(nav[1].toLowerCase()));
    if (hit) return { say: `Opening ${hit[1] === 'myday' ? 'My Day' : nav[1]}.`, state: null, action: { type: 'open', view: hit[1] } };
  }

  // ---- send a message --------------------------------------------------------------------------------------
  if (/^(?:send|write)\s+(?:a\s+|an\s+|the\s+)?(?:quick\s+)?(?:messages?|msg|text)$|^message$/i.test(text)) return continueWith({ kind: 'message', who: '', body: '' }, ctx);
  const msg = text.match(/^(?:(?:can you |could you |please )?(?:send|write|drop)\s+(?:a\s+|an\s+|the\s+)?(?:quick\s+)?(?:messages?|msg|text|note|dm)\s+(?:to\s+)?|(?:message|text|ping|dm)\s+|tell\s+|let\s+)(.+)$/i);
  if (msg) {
    let rest = msg[1];
    const letKnow = /^let\s/i.test(text);
    // "<who> (saying|that|:) <body>"
    const parts = rest.match(/^(.+?)(?:\s*[,:]\s*|\s+(?:saying|that says|that|to say|know that|know|and say|and tell (?:him|her|them))\s+)(.+)$/i);
    let who = parts ? parts[1] : rest, body = parts ? parts[2] : '';
    if (letKnow) who = who.replace(/\s+know$/i, '');
    if (!parts && /^tell\s/i.test(text)) { const t = rest.match(/^(\S+(?:\s+\S+)?)\s+(.+)$/); if (t && matchPeople(t[1].split(' ')[0], users, { me }).length) { who = t[1].split(' ')[0]; body = rest.slice(who.length).trim(); } }
    if (/^to\s+(\S+)\s+(.+)$/i.test(body)) { /* "tell X to do Y" → message "Can you do Y?" */ }
    const toDo = body.match(/^to\s+(.+)$/i);
    if (/^tell\s/i.test(text) && toDo) body = `Can you ${toDo[1].replace(/[.?!]+$/, '')}?`;
    return continueWith({ kind: 'message', who: clean(who), body: cap(clean(body)) }, ctx);
  }

  // ---- mark done -------------------------------------------------------------------------------------------
  const done = text.match(/^(?:mark|tick off|check off|complete|finish|close)\s+(?:the\s+)?(.+?)(?:\s+(?:task))?(?:\s+(?:as|is|was)\s+(?:done|complete|completed|finished))?$/i)
    || text.match(/^(?:i(?:'ve| have)?\s+)?(?:done|finished|completed)\s+(?:with\s+)?(?:the\s+)?(.+?)(?:\s+task)?$/i);
  if (done) {
    const want = done[1].replace(/\s+task$/i, '');
    const open = tasks.filter((t) => t.status !== 'done' && !t.archived_at);
    let found = similarTasks(want, open, { limit: 3 });
    if (!found.length) found = open.filter((t) => t.title.toLowerCase().includes(want.toLowerCase())).slice(0, 3);
    if (!found.length) {
      const keys = want.toLowerCase().replace(/'s\b/g, '').split(/\s+/).filter((w) => w.length > 2 && !/^(?:the|task|one|that|this)$/.test(w)).map((w) => w.replace(/s$/, ''));
      found = keys.length ? open.filter((t) => keys.every((k) => t.title.toLowerCase().includes(k))).slice(0, 3) : [];
    }
    if (!found.length) found = open.map((t) => ({ t, s: likeness(want, t.title) })).filter((x) => x.s > 0.55).sort((a, b) => b.s - a.s).slice(0, 3).map((x) => x.t);
    // Every important word sounds like a word in the title: "the inverse" is "Send the invoice".
    if (!found.length) {
      const keys = want.toLowerCase().split(/\s+/).filter((w) => w.length > 3 && !/^(?:task|that|this|done)$/.test(w));
      if (keys.length) found = open.filter((t) => keys.every((k) => t.title.toLowerCase().split(/\s+/).some((w) => likeness(k, w) >= 0.7))).slice(0, 3);
    }
    const mine = found.filter((t) => t.assignee_ids?.includes(me?.id));
    const pick = mine.length === 1 ? mine : found;
    if (!pick.length) return { say: `I couldn’t find an open task called “${want}”.`, state: null };
    if (pick.length > 1) return { say: `Which one: ${pick.slice(0, 2).map((t) => `“${t.title}”`).join(' or ')}?`, state: { need: 'which-task', options: pick.slice(0, 2), ask: 'Which task?' } };
    return { say: `Marked “${pick[0].title}” as done.`, state: null, action: { type: 'done', task: pick[0] } };
  }

  // ---- questions about work --------------------------------------------------------------------------------
  if (/^(?:what(?:'s| is| do i have)?|what all|do i have|any|show me|how many|anything)\b/i.test(text) && /\b(?:due|on|plate|today|tomorrow|overdue|week|meetings?|events?|calls?|schedule|left|pending|tasks?)\b/i.test(text)) {
    if (/\b(?:meetings?|events?|calls?|calendar|schedule)\b/i.test(text)) {
      const when = /\btomorrow\b/i.test(text) ? 1 : 0;
      return { say: '', state: null, action: { type: 'events', day: when } };
    }
    const q = /\b(?:on my plate|today|left|pending)\b/i.test(text) && !/\b(?:tomorrow|overdue|week)\b/i.test(text) ? 'my due today' : `my ${text}`;
    const asked = readQuery(q, { users, me, today: now });
    const hits = asked ? tasks.filter(asked.test) : [];
    const overdue = tasks.filter((t) => t.status !== 'done' && !t.archived_at && t.assignee_ids?.includes(me?.id) && t.due_date && t.due_date < `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`);
    const label = asked?.label?.replace(/^Mine · |· Mine$/g, '').replace('Mine', 'for you') || 'for you';
    const what = label.toLowerCase().replace(/\s*·\s*/g, ', ').trim();
    let say = hits.length ? `${hits.length === 1 ? 'One task' : `${hits.length} tasks`} ${what}: ${hits.slice(0, 3).map((t) => t.title).join('; ')}${hits.length > 3 ? `, and ${hits.length - 3} more` : ''}.`
      : `Nothing ${what}.`;
    if (q === 'my due today' && overdue.length) say += ` Also ${overdue.length} overdue: ${overdue.slice(0, 2).map((t) => t.title).join('; ')}.`;
    return { say, state: null, action: { type: 'show', tasks: hits.slice(0, 8) } };
  }

  // ---- reminder, event or task -----------------------------------------------------------------------------
  const isEventWord = /\b(?:call|meeting|meet|sync|catch[- ]?up|standup|stand-up|huddle|demo|interview|review|discussion|session|presentation|workshop|walkthrough|lunch|coffee)\b/i;
  const eventAsk = /^(?:(?:please |can you |could you )?(?:schedule|book|set up|setup|arrange|plan|organi[sz]e|put|add|create|start)\s+(?:a\s+|an\s+|the\s+)?(?:\w+\s+){0,2}?(?:call|meeting|sync|catch-?up|standup|stand-up|huddle|demo|interview|event|lunch|coffee|catch\s+up|review|discussion|session|presentation|workshop|walkthrough|one-on-one|1:1|chat)|(?:a\s+)?(?:call|meeting|sync)\s+with\b|meet\s+\p{L}+\s+(?:at|on|tomorrow|today))/iu.test(text);
  // "Add a task to review…" is a task, whatever it's about.
  const saysTask = /^(?:(?:please |can you |could you )?(?:add|create|make|put|new|log|note down|jot down)\s+(?:a\s+|an\s+)?(?:new\s+)?(?:task|to-?do|todo|item|reminder)\b)/i.test(text);
  if (eventAsk && !saysTask) {
    const { people, unknown, text: t2 } = peopleAfter('with', text, users, me);
    const kindWord = (t2.match(isEventWord) || ['meeting'])[0].toLowerCase();
    const sched = interpretSchedule(t2.replace(/\bfrom\s+(\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)?)(?!\s*(?:to|until|till|-|–))/i, 'at $1'), { mode: 'event', referenceDate: now });
    const loose = sched.date ? null : findWhen(t2, now);
    const titleBase = cap(clean((sched.date ? sched.title : (loose ? withoutWhenText(t2, loose) : t2))
      .replace(/^(?:please\s+|can you\s+|could you\s+)*(?:schedule|book|set up|setup|arrange|plan|organi[sz]e|put|add|create|start)\s+(?:a\s+|an\s+|the\s+)?/i, '')
      .replace(/\s+(?:for|at|on|from)\s*$/i, ''))) || cap(kindWord);
    const title = people.length ? `${titleBase} with ${listNames(people)}` : titleBase;
    const explicitEnd = /\b(?:to|until|till|and)\s+\d|\d\s*[-–]\s*\d|\bfor\s+\d+\s*(?:min|hour|hr)/i.test(t2);
    const minutes = /\b(?:call|sync|huddle|standup|stand-up|catch-?up|coffee)\b/i.test(kindWord) ? 30 : 60;
    const at = fillBareTime(sched.date || loose?.date || null, sched.time || loose?.time || null, t2, now);
    const cleanTitle = at.time && !sched.time ? title.replace(/\s+at\s+\d{1,2}(?::\d{2})?\b/i, '').replace(/\s+(?:tomorrow|today)\b/i, '') : title;
    return continueWith({ kind: 'event', title: cleanTitle, people, unknown, date: at.date, time: at.time, end: explicitEnd ? sched.end : null, minutes }, ctx);
  }

  const reminder = /^(?:(?:can you |could you |please )?remind me|set (?:a |an )?(?:reminder|alarm)|alarm|don'?t let me forget)\b/i.test(text);
  if (reminder) {
    const r = interpretSchedule(text, { referenceDate: now });
    const at = fillBareTime(r.date, r.time, text, now);
    let what = cap(clean(r.title.replace(/^(?:me\s+)?(?:to|about|that)\s+/i, ''))) || 'Reminder';
    if (at.time && !r.time) what = cap(clean(what.replace(/\s+at\s+\d{1,2}(?::\d{2})?\b.*$/i, '').replace(/\s+(?:tomorrow|today)\b/i, '')));
    return continueWith({ kind: 'reminder', title: what, date: at.date, time: at.time }, ctx);
  }

  const taskAsk = text.match(/^(?:(?:please |can you |could you )?(?:add|create|make|new|put|log|note down|jot down)\s+(?:a\s+|an\s+)?(?:new\s+)?(?:task|to-?do|todo|item)(?:\s+(?:to|for|called|that says|:))?\s*|(?:to-?do|todo|task)\s*[:\-]\s*|i need to\s+|i have to\s+|i must\s+)(.+)$/i);
  const delegated = /^(?:ask|get|have|tell)\s+\S+(?:\s+(?!to\b)\S+)?\s+to\s+/i.test(text) || /^\S+\s+(?:needs to|has to|should|must)\s+/i.test(text);
  if (taskAsk || delegated) {
    const body = taskAsk ? taskAsk[1] : text;
    // "Add a task for Harpreet" — whose task we know; ask what it is.
    const onlyFor = taskAsk && /\bfor\s*$/i.test(text.slice(0, text.length - body.length)) ? matchPeople(body, users, { me }) : [];
    if (onlyFor.length === 1 && body.split(/\s+/).length <= 2) return { say: `What’s the task for ${first(onlyFor[0])}?`, state: { kind: 'task', title: '', owners: [onlyFor[0].id], need: 'body', ask: 'What’s the task?' } };
    const intent = readIntent(body, { users, me });
    // A name the speech model mangled: "Ask Cavia to …"
    if (!intent.assignee_ids.length) {
      const asked = body.match(/^(?:ask|get|have|tell)\s+(\S+(?:\s+(?!to\b)\S+)?)\s+to\s+(.+)$/i) || body.match(/^(\S+)\s+(?:needs to|has to|should|must)\s+(.+)$/i);
      if (asked) { const p = matchPeople(asked[1], users, { me }); if (p.length === 1) { const again = readIntent(asked[2], { users, me }); Object.assign(intent, again, { assignee_ids: [p[0].id], priority: again.priority || intent.priority }); } }
    }
    const s = interpretSchedule(intent.text, { referenceDate: now });
    const title = cap(clean(actionTitle(s.title || intent.text)));
    return continueWith({ kind: 'task', title, owners: intent.assignee_ids, date: s.date, time: s.time, priority: intent.priority, recurrence: intent.recurrence }, ctx);
  }

  // ---- anything else that sounds like a to-do ---------------------------------------------------------------
  const guess = interpretSchedule(text, { referenceDate: now });
  if (text.split(/\s+/).length >= 2 && (guess.date || /^(?:buy|call|email|send|pay|book|finish|review|prepare|submit|check|fix|update|write|draft|share|order|pick up|collect)\b/i.test(text))) {
    const tidy = readIntent(text, { users, me });
    const g2 = interpretSchedule(tidy.text, { referenceDate: now });
    return { say: `Should I add “${cap(g2.title || tidy.text)}” as a task?`, state: { need: 'add-as-task', text, ask: 'Add it as a task?' }, unsure: true };
  }
  return { say: 'Sorry, I didn’t get that. ' + HELP.replace('You can say things like: ', 'Try: '), state: null, unsure: true };
}

// Fill the next missing piece, or finish.
function continueWith(s, ctx) {
  const { users = [], me, conversations = [] } = ctx;
  if (s.kind === 'message') {
    if (!s.to) {
      const who = (s.who || '').replace(/^(?:to|the)\s+/i, '');
      if (!who) return ask(s, 'person', 'Who should I send it to?', (u) => ({ to: { user: u } }));
      if (/^(?:everyone|the team|team|all|everybody|whole team)$/i.test(who)) {
        const team = conversations.find((c) => c.kind === 'team');
        if (team) s = { ...s, to: { conversation: team, label: 'everyone' } };
      } else {
        const group = conversations.find((c) => c.kind === 'group' && c.name && likeness(who.replace(/\s*(?:group|chat)$/i, ''), c.name) > 0.75);
        if (group) s = { ...s, to: { conversation: group, label: `the ${group.name} chat` } };
        else {
          const found = matchPeople(who.split(/\s+/).slice(0, 2).join(' '), users, { me });
          const one = found.length > 1 ? matchPeople(who.split(/\s+/)[0], users, { me }) : found;
          if (one.length === 1) s = { ...s, to: { user: one[0] } };
          else if (one.length > 1) return { say: `Did you mean ${one.slice(0, 3).map((u) => u.name).join(' or ')}?`, state: { ...s, need: 'person', options: one.slice(0, 3), ask: 'Which person?', fill: (u) => ({ to: { user: u } }) } };
          else return ask(s, 'person', `I couldn’t find “${who}”. Who should I send it to?`, (u) => ({ to: { user: u } }));
        }
      }
    }
    const label = s.to.user ? first(s.to.user) : s.to.label;
    if (!s.body) return { say: `What’s the message for ${label}?`, state: { ...s, need: 'body', ask: 'What’s the message?' } };
    const action = { type: 'message', to: s.to, body: s.body };
    return { say: `Send to ${label}: “${s.body}”?`, state: { ...s, need: 'confirm', action, doneSay: `Sent to ${label}.`, ask: 'Send it?' } };
  }
  if (s.kind === 'event') {
    if (s.unknown?.length) {
      const [u, ...rest] = s.unknown;
      return { say: `Which ${u.heard}: ${u.options.slice(0, 3).map((o) => o.name).join(' or ')}?`, state: { ...s, unknown: rest, need: 'person', options: u.options.slice(0, 3), ask: `Which ${u.heard}?`, fill: (p) => ({ people: [...s.people, p], title: s.title.includes(first(p)) ? s.title : `${s.title}${s.people.length ? ' and' : ' with'} ${first(p)}` }) } };
    }
    if (!s.date || !s.time) return { say: `When should the ${/call/i.test(s.title) ? 'call' : 'meeting'} be?`, state: { ...s, need: 'time', ask: 'When?' } };
    const startsAt = `${s.date}T${s.time}`;
    let endsAt = s.end;
    if (!endsAt || endsAt <= startsAt) { const d = new Date(`${startsAt}:00`); d.setMinutes(d.getMinutes() + (s.minutes || 60)); endsAt = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; }
    const invite = s.people.length ? ` and invited ${listNames(s.people)}` : '';
    return { say: `Scheduled “${s.title}” ${spokenTime(s.date, s.time)}${invite}.`, state: null,
      action: { type: 'event', event: { title: s.title, starts_at: startsAt, ends_at: endsAt, attendee_ids: s.people.map((p) => p.id), reminder_minutes: [15], description: '', location: '' } } };
  }
  if (s.kind === 'reminder') {
    if (!s.date || !s.time) return { say: `When should I remind you to ${s.title.toLowerCase()}?`, state: { ...s, need: 'time', ask: 'When?' } };
    return { say: `Okay, I’ll remind you ${spokenTime(s.date, s.time)}: ${s.title.toLowerCase()}.`, state: null, action: { type: 'reminder', title: s.title, date: s.date, time: s.time } };
  }
  if (s.kind === 'task') {
    if (!s.title || s.title.length < 2) return { say: 'What’s the task?', state: { ...s, need: 'body', ask: 'What’s the task?' } };
    const owners = s.owners?.length ? s.owners : me ? [me.id] : [];
    const forWhom = owners.length && owners[0] !== me?.id ? ` for ${listNames(owners.map((id) => users.find((u) => u.id === id)).filter(Boolean))}` : '';
    const when = s.date ? `, due ${spokenTime(s.date, s.time)}` : '';
    const rep = s.recurrence ? `, repeating ${REPEAT_LABEL[s.recurrence]}` : '';
    return { say: `Added “${s.title}”${forWhom}${when}${rep}.`, state: null,
      action: { type: 'task', task: { title: s.title, assignee_ids: owners, due_date: s.date || null, due_time: s.time || null, priority: s.priority || 'medium', status: 'todo', description: '', ...(s.recurrence ? { recurrence: s.recurrence } : {}), label_ids: [], label_names: [], due_reminders: [] } } };
  }
  return { say: HELP, state: null };
}
function ask(s, need, say, fill) { return { say, state: { ...s, need, fill, ask: say } }; }
