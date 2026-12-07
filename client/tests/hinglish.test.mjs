import test from 'node:test';
import assert from 'node:assert/strict';
import { respond } from '../src/assistant/brain.js';
import { normalizeSpeech, romanize } from '../src/assistant/hinglish.js';
import { detectWake } from '../src/assistant/wake.js';

// Real transcripts: Whisper hearing Indian voices (Hindi, Hinglish and Indian English), mishearings and all.
const users = ['Priya Sharma', 'Udantika Dhar', 'Aditya Rao', 'Shreya Iyer', 'Venkatesh Rao', 'Lakshmi Nair', 'Kavita Joshi', 'Siddharth Mehta', 'Ananya Das', 'Harpreet Kaur']
  .map((name, i) => ({ id: i + 1, name, email: `${name.split(' ')[0].toLowerCase()}@x.test` }));
const byName = (n) => users.find((u) => u.name.startsWith(n)).id;
const ctx = { users, me: users[0], conversations: [{ id: 10, kind: 'team' }], tasks: [], now: new Date('2026-12-07T11:00:00'),
  events: [{ id: 5, title: 'Call with Lakshmi', starts_at: '2026-12-07T18:00', ends_at: '2026-12-07T18:30', attendee_ids: [6] }] };
const say = (t) => respond(t, null, ctx);

test('Hinglish: call with someone, verb last', () => {
  for (const heard of ['Kal shaam 5 baje Kavita ke saath kaur schedule karo.', 'kal shaam, 5 B. Kavita ke saath, Kall schedule karo.', 'Kalsham 5th Bajay Kavita, Kaur Shidulkaru.', 'Kal shaam paanch baje Kavita ke saath call rakho']) {
    const { event } = say(heard).state?.action || {};
    assert.ok(event, heard);
    assert.equal(event.starts_at, '2026-12-08T17:00', heard);
    assert.deepEqual(event.attendee_ids, [byName('Kavita')], heard);
  }
});

test('Hinglish: reminders, messages, tasks, questions', () => {
  const r = say('Mujhe kal subah nau baje bijli ka bill bharna yaad dilana.').action;
  assert.deepEqual([r.type, r.date, r.time, r.title], ['reminder', '2026-12-08', '09:00', 'Bijli ka bill bharna']);
  assert.equal(say('Mujakal subahan 9 baje bhejree kaa bhel bharanaa yaad dilaanaa.').action.time, '09:00');
  let m = say('Siddharth kao message bhijaok ki meeting saadhe chaar baje hai.');
  assert.match(m.say, /Send to Siddharth: “Meeting at 4:30 hai”\?/);
  m = say('Siddharth, Messe, Veyo, Ki Meeting, Sarhachar, Bajhe.');
  assert.match(m.say, /^Send to Siddharth/);
  assert.match(say('Ananya, Kau, Bholu, ki, Dekta, yaar hai.').say, /^Send to Ananya: “Dekta yaar hai”/);
  const t = say('Harpreet ke liye task banao, shukravaar tak invoice bhejna hai.').action.task;
  assert.deepEqual([t.assignee_ids, t.due_date], [[byName('Harpreet')], '2026-12-11']);
  assert.match(say('Harpreet Kiliye Task Banau.').say, /What’s the task for Harpreet\?/);
  for (const q of ['Aaj kya kya baaki hai?', 'today kyaa kyaa baakhee hai?', 'Today what is the rest?']) assert.equal(say(q).action?.type, 'show', q);
  assert.equal(say('Maine kya miss kiya?').action?.type, 'catchup');
});

test('Indian English as Whisper mishears it', () => {
  let e = say('Shadyul, a call with Udantika at 6 p.m.').state?.action.event;
  assert.deepEqual([e.starts_at, e.attendee_ids], ['2026-12-07T18:00', [byName('Udantika')]]);
  e = say('Schedule tomorrow with Udantika at 6 p.m.').state?.action.event;
  assert.equal(e.starts_at, '2026-12-08T18:00');
  for (const heard of ['Move my call with Lakshmi 24PM.', 'Move my call with Lakshmi 240m.']) assert.equal(say(heard).action?.changes?.starts_at, '2026-12-07T16:00', heard);
  for (const heard of ['Ask Vantesh to fix the login bug by Friday.', 'Ask Vikatesh to fix the login bug by Friday.']) {
    const t = say(heard).action.task;
    assert.deepEqual([t.assignee_ids, t.title, t.due_date], [[byName('Venkatesh')], 'Fix the login bug', '2026-12-11'], heard);
  }
  assert.equal(normalizeSpeech('Thank you for watching.'), '');
});

test('Hindi script is read too, and yes/no in Hindi', () => {
  assert.equal(romanize('कल शाम पांच बजे'), 'kal shaam paanch baje');
  const e = say('कल शाम पांच बजे कविता के साथ कॉल शेड्यूल करो').state?.action?.event;
  assert.equal(e?.starts_at, '2026-12-08T17:00');
  const first = say('Tell Ananya that the deck is ready');
  assert.equal(respond('haan bhej do', first.state, ctx).action?.type, 'message');
  assert.match(respond('nahi', first.state, ctx).say, /cancelled/);
});

test('wake greetings Indian speakers use', () => {
  for (const heard of ['He Igram.', 'Here Agram.', 'Hai Agram', 'Arey Agram, kal ka plan?', 'Oye Agram']) assert.ok(detectWake(heard), heard);
  for (const heard of ['He agreed to the program', 'Here are the grams', 'Are you there?', 'He is great']) assert.equal(detectWake(heard), null, heard);
});

test('plain English is left alone', () => {
  for (const s of ['Add 5 minutes to the call', 'Remind me to call the bank at 5', 'Send the 8-9 pm slot', 'Pay rent today']) assert.equal(normalizeSpeech(s).replace('today', 'today'), s);
});

test('"shed-yool" however Whisper writes it is "schedule"', () => {
  const heard = { 'Should you a call with Udantika at 6 pm.': '2026-12-07T18:00', 'Should you call with Udantika at 6 p.m.': '2026-12-07T18:00',
    "Should you'll a meeting with Kavita tomorrow at 5.": '2026-12-08T17:00', 'Should your call with Shreya at 4.': '2026-12-07T16:00',
    'Shetty will a call with Udantika at 6 p.m.': '2026-12-07T18:00', 'Shadul, a call with Udantika at 6 p.m.': '2026-12-07T18:00',
    'Shady will recall with Udantika at 6 p.m.': '2026-12-07T18:00', 'Shreya will call with Aditya at 4.': '2026-12-07T16:00',
    'Schedule a call with Udantika 860m.': '2026-12-07T18:00', 'Schedule a call with Udantika 8.6 p.m.': '2026-12-07T18:00' };
  for (const [t, at] of Object.entries(heard)) assert.equal(say(t).state?.action?.event?.starts_at, at, t);
  for (const t of ['Shadula College here.', 'Shannul, a call mid-stay.', 'Schedule call with.']) assert.match(say(t).say, /When should the call be/, t);
  // A teammate's name followed by a call is not a mishearing.
  assert.equal(say('Shreya, call me back').action?.type, undefined);
});

test('named Hinglish events and Hindi half-hours become reviewable drafts', () => {
  const named = say('Kal shaam 4:30 baje design review schedule karo');
  assert.equal(named.action, undefined);
  assert.equal(named.state.action.event.title, 'Design review');
  assert.equal(named.state.action.event.starts_at, '2026-12-08T16:30');
  const hindi = say('कल शाम साढ़े चार बजे कविता के साथ कॉल शेड्यूल करो');
  assert.equal(hindi.state.action.event.starts_at, '2026-12-08T16:30');
  assert.deepEqual(respond('haan kar do', hindi.state, ctx).action.event.attendee_ids, [byName('Kavita')]);
});
