// The Agram assistant's understanding: turns what someone says into an action, asking a short question when
// something is missing ("What's the message?", "Did you mean Rohan Gupta or Rohan Mehta?"). Pure: it never
// saves anything. The caller runs the returned action and reads `say` aloud.
import { interpretSchedule } from '../smart-schedule.js';
import { actionTitle, findWhen, readIntent, REPEAT_LABEL } from '../smart-intent.js';
import { readQuery, similarTasks } from '../smart-find.js';

// ---- names heard by a speech model: "Utantica" is Udantika, "Cavia" is Kavya ------------------------------
const sound = (w) => String(w || '').toLowerCase().normalize('NFKD').replace(/[^a-z]/g, '')
  .replace(/ph/g, 'f').replace(/[cq]/g, 'k').replace(/[dt]+/g, 't').replace(/[bp]+/g, 'p').replace(/[vw]+/g, 'v')
  .replace(/[sz]+/g, 's').replace(/[gj]+/g, 'g').replace(/y/g, 'i').replace(/(?<=[^aeiou])h/g, '').replace(/(.)\1+/g, '$1');
function distance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
const likeness = (a, b) => { const x = sound(a), y = sound(b); return x && y ? 1 - distance(x, y) / Math.max(x.length, y.length) : 0; };

/** People whose name sounds like what was heard, best first. */
export function matchPeople(heard, users = [], { me = null } = {}) {
  const words = String(heard || '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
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
const YES = /^(?:yes|yeah|yep|yup|sure|ok(?:ay)?|send(?: it)?|do it|go ahead|confirm|correct|right|please do|haan|ha|ji)\b/i;
const NO = /^(?:no|nope|nah|cancel|stop|never ?mind|forget it|don'?t|nahi)\b/i;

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
  const m = text.match(new RegExp(`\\b${word}\\s+((?:[\\p{L}.'-]+)(?:\\s*(?:,|and|&)\\s*[\\p{L}.'-]+)*)`, 'iu'));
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

const VIEWS = [[/messages?|chats?/, 'messages'], [/inbox|notifications?/, 'inbox'], [/calendar|events?|schedule/, 'events'], [/my day|today'?s plan/, 'myday'],
  [/my work|my tasks/, 'my'], [/board|team board|all tasks/, 'all'], [/notebooks?|notes/, 'notebooks'], [/files?|documents?/, 'files'], [/settings/, 'settings'],
  [/insights?|dashboard/, 'dashboard'], [/people|team/, 'team'], [/home/, 'home']];

export const HELP = 'You can say things like: “Remind me to call the bank at 5”, “Schedule a call with Kavya tomorrow at 3”, “Send a message to Rohan”, “Add a task to review the pricing page by Friday”, “What’s due today?” or “Mark the invoice task as done”.';

/**
 * respond(text, state, ctx) → { say, state, action? }
 * ctx: { users, me, conversations, tasks, now }. state carries a half-finished request between turns.
 */
export function respond(input, state = null, ctx) {
  const { users = [], me, conversations = [], tasks = [], now = new Date() } = ctx;
  const text = clean(input).replace(/^(?:ok(?:ay)?|so|um+|uh+|please)[,\s]+/i, '');
  if (!text) return { say: state ? state.ask : 'I’m listening.', state };
  if (NO.test(text) && (state || /^(?:cancel|stop|never ?mind|forget it)$/i.test(text))) return { say: 'Okay, cancelled.', state: null };

  // ---- finishing a half-done request ------------------------------------------------------------------------
  if (state) {
    if (state.need === 'person') {
      const pick = state.options ? state.options.find((u) => likeness(text, u.name) > 0.7 || likeness(text.split(/\s+/)[0], first(u)) > 0.75 || new RegExp(`\\b${first(u)}\\b`, 'i').test(text) || new RegExp(`\\b${u.name.split(' ').at(-1)}\\b`, 'i').test(text) || (/first|1st/.test(text) && u === state.options[0]) || (/second|2nd|other/.test(text) && u === state.options[1]))
        : matchPeople(text.replace(/^(?:to|it'?s|send it to)\s+/i, ''), users, { me });
      const found = Array.isArray(pick) ? pick : pick ? [pick] : [];
      if (found.length !== 1) return { say: found.length ? `Did you mean ${found.slice(0, 3).map((u) => u.name).join(' or ')}?` : 'I couldn’t find that person. Who should it go to?', state: { ...state, options: found.length ? found.slice(0, 3) : state.options } };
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
  if (/^(?:send|write)\s+(?:a\s+)?(?:quick\s+)?(?:message|msg|text)$|^message$/i.test(text)) return continueWith({ kind: 'message', who: '', body: '' }, ctx);
  const msg = text.match(/^(?:(?:can you |could you |please )?(?:send|write|drop)\s+(?:a\s+)?(?:quick\s+)?(?:message|msg|text|note|dm)\s+(?:to\s+)?|(?:message|text|ping|dm)\s+|tell\s+|let\s+)(.+)$/i);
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
  const isEventWord = /\b(?:call|meeting|meet|sync|catch-?up|standup|stand-up|huddle|demo|interview|review meeting|lunch|coffee)\b/i;
  const eventAsk = /^(?:(?:please |can you |could you )?(?:schedule|book|set up|setup|arrange|plan|organi[sz]e|put|add|create|start)\s+(?:a\s+|an\s+|the\s+)?(?:\w+\s+){0,2}?(?:call|meeting|sync|catch-?up|standup|stand-up|huddle|demo|interview|event|lunch|coffee)|(?:a\s+)?(?:call|meeting|sync)\s+with\b|meet\s+\p{L}+\s+(?:at|on|tomorrow|today))/iu.test(text);
  if (eventAsk) {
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
    return continueWith({ kind: 'event', title, people, unknown, date: sched.date || loose?.date || null, time: sched.time || loose?.time || null, end: explicitEnd ? sched.end : null, minutes }, ctx);
  }

  const reminder = /^(?:(?:can you |could you |please )?remind me|set (?:a |an )?(?:reminder|alarm)|alarm|don'?t let me forget)\b/i.test(text);
  if (reminder) {
    const r = interpretSchedule(text, { referenceDate: now });
    const what = cap(clean(r.title.replace(/^(?:me\s+)?(?:to|about|that)\s+/i, ''))) || 'Reminder';
    return continueWith({ kind: 'reminder', title: what, date: r.date, time: r.time }, ctx);
  }

  const taskAsk = text.match(/^(?:(?:please |can you |could you )?(?:add|create|make|new|put|log|note down|jot down)\s+(?:a\s+|an\s+)?(?:new\s+)?(?:task|to-?do|todo|item)(?:\s+(?:to|for|called|that says|:))?\s*|(?:to-?do|todo|task)\s*[:\-]\s*|i need to\s+|i have to\s+|i must\s+)(.+)$/i);
  const delegated = /^(?:ask|get|have|tell)\s+\S+\s+to\s+/i.test(text) || /^\S+\s+(?:needs to|has to|should|must)\s+/i.test(text);
  if (taskAsk || delegated) {
    const body = taskAsk ? taskAsk[1] : text;
    const intent = readIntent(body, { users, me });
    // A name the speech model mangled: "Ask Cavia to …"
    if (!intent.assignee_ids.length) {
      const asked = body.match(/^(?:ask|get|have|tell)\s+(\S+)\s+to\s+(.+)$/i) || body.match(/^(\S+)\s+(?:needs to|has to|should|must)\s+(.+)$/i);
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
    return { say: `Should I add “${cap(g2.title || tidy.text)}” as a task?`, state: { need: 'add-as-task', text, ask: 'Add it as a task?' } };
  }
  return { say: 'Sorry, I didn’t get that. ' + HELP.replace('You can say things like: ', 'Try: '), state: null };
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
