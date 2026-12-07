// What the speech model actually wrote for 32 everyday commands, spoken by five English voices (US and British)
// and three Indian voices, through the app's own speech settings (Whisper base and small). The assistant must
// do exactly the right thing for nearly all of them; this keeps it from quietly getting worse.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { respond } from '../src/assistant/brain.js';
import { detectWake } from '../src/assistant/wake.js';
import { tidyTranscript } from '../src/assistant/speech-fixes.js';

const { corpus, heard } = JSON.parse(fs.readFileSync(new URL('./fixtures/spoken-commands.json', import.meta.url)));
const NAMES = ['Priya Sharma', 'Udantika Dhar', 'Aditya Rao', 'Shreya Iyer', 'Venkatesh Rao', 'Lakshmi Nair', 'Kavita Joshi', 'Siddharth Mehta', 'Ananya Das', 'Harpreet Kaur', 'Arjun Nair', 'Rohan Gupta', 'Meera Iyer'];
const users = NAMES.map((name, i) => ({ id: i + 1, name, email: `u${i}@x.test` }));
const me = users[0];
const HINT = `${NAMES.join(', ')}. Hey Agram, schedule a call. Schedule a meeting. Remind me. Send a message.`;
const ctx = () => ({ users, me, now: new Date('2026-12-07T11:00:00'), conversations: [{ id: 10, kind: 'team', name: 'Everyone' }],
  tasks: [{ id: 2, title: 'Send the invoice', status: 'todo', assignee_ids: [1], due_date: '2026-12-09' }, { id: 3, title: 'Prepare the pitch deck', status: 'todo', assignee_ids: [1], due_date: '2026-12-10' }],
  events: [{ id: 5, title: 'Call with Lakshmi', starts_at: '2026-12-07T18:00', ends_at: '2026-12-07T18:30', attendee_ids: [6] }, { id: 9, title: 'Design review', starts_at: '2026-12-08T10:00', ends_at: '2026-12-08T11:00', attendee_ids: [3] }] });
const idOf = (first) => users.find((u) => u.name.startsWith(first))?.id;
function right(r, exp) {
  const a = r.action, st = r.state;
  if (exp.event) { const e = a?.event; return !!e && e.starts_at === exp.event[0] && JSON.stringify([...e.attendee_ids].sort()) === JSON.stringify(exp.event[1].map(idOf).sort()); }
  if (exp.reminder) return a?.type === 'reminder' && a.date === exp.reminder[0] && a.time === exp.reminder[1];
  if (exp.ask_body) return st?.need === 'body' && st.to?.user?.id === idOf(exp.ask_body);
  if (exp.message) { const m = st?.need === 'confirm' && st.action?.type === 'message' ? st.action : null; return !!m && (exp.message === 'everyone' ? !!m.to.conversation : m.to.user?.id === idOf(exp.message)); }
  if (exp.task) { const t = a?.task; return !!t && t.assignee_ids[0] === (exp.task[0] === 'me' ? me.id : idOf(exp.task[0])) && (t.due_date || null) === exp.task[1]; }
  if (exp.edit) return a?.type === 'edit' && a.changes?.starts_at === exp.edit;
  if (exp.delete) return st?.need === 'confirm' && st.action?.type === 'delete-event' && st.action.id === exp.delete;
  if (exp.done) return a?.type === 'done' && a.task?.id === exp.done;
  if (exp.assign) return a?.type === 'assign' && a.task?.id === exp.assign[0] && a.user?.id === idOf(exp.assign[1]);
  return a?.type === exp.type;
}
function score(filter) {
  let ok = 0, n = 0; const misses = [];
  for (const [key, raw] of Object.entries(heard)) {
    if (!filter(key)) continue;
    const { said, expect } = corpus[Number(key.split('/')[1].slice(0, 2))];
    let t = tidyTranscript(raw, HINT); const w = detectWake(t); if (w) t = w.rest;
    const good = right(respond(t, null, ctx()), expect);
    n++; if (good) ok++; else misses.push(`${key}: "${raw}" (said "${said}")`);
  }
  return { rate: ok / n, ok, n, misses };
}

test('typed, every command does exactly the right thing', () => {
  for (const { said, expect } of corpus) { const w = detectWake(said); assert.ok(right(respond(w ? w.rest : said, null, ctx()), expect), said); }
});

test('spoken in English voices, at least 95% do exactly the right thing', () => {
  const r = score((k) => !k.includes('hi_IN'));
  assert.ok(r.rate >= 0.95, `${r.ok}/${r.n}\n${r.misses.join('\n')}`);
});

test('spoken in Indian voices (synthetic, far harder than real speakers), no worse than before', () => {
  const r = score((k) => k.includes('hi_IN'));
  assert.ok(r.rate >= 0.17, `${r.ok}/${r.n}`);
});
