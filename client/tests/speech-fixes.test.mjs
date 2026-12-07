import test from 'node:test';
import assert from 'node:assert/strict';
import { respond } from '../src/assistant/brain.js';
import { normalizeSpeech, tidyTranscript } from '../src/assistant/speech-fixes.js';
import { detectWake } from '../src/assistant/wake.js';

// Real transcripts: Whisper hearing Indian-English voices, mishearings and all.
const users = ['Priya Sharma', 'Udantika Dhar', 'Aditya Rao', 'Shreya Iyer', 'Venkatesh Rao', 'Lakshmi Nair', 'Kavita Joshi', 'Siddharth Mehta', 'Ananya Das', 'Harpreet Kaur']
  .map((name, i) => ({ id: i + 1, name, email: `${name.split(' ')[0].toLowerCase()}@x.test` }));
const byName = (n) => users.find((u) => u.name.startsWith(n)).id;
const ctx = { users, me: users[0], conversations: [{ id: 10, kind: 'team' }], tasks: [], now: new Date('2026-12-07T11:00:00'),
  events: [{ id: 5, title: 'Call with Lakshmi', starts_at: '2026-12-07T18:00', ends_at: '2026-12-07T18:30', attendee_ids: [6] }] };
const say = (t) => respond(t, null, ctx);

test('Indian English as Whisper mishears it', () => {
  let e = say('Shadyul, a call with Udantika at 6 p.m.').action.event;
  assert.deepEqual([e.starts_at, e.attendee_ids], ['2026-12-07T18:00', [byName('Udantika')]]);
  e = say('Schedule tomorrow with Udantika at 6 p.m.').action.event;
  assert.equal(e.starts_at, '2026-12-08T18:00');
  for (const heard of ['Move my call with Lakshmi 24PM.', 'Move my call with Lakshmi 240m.']) assert.equal(say(heard).action?.changes?.starts_at, '2026-12-07T16:00', heard);
  for (const heard of ['Ask Vantesh to fix the login bug by Friday.', 'Ask Vikatesh to fix the login bug by Friday.']) {
    const t = say(heard).action.task;
    assert.deepEqual([t.assignee_ids, t.title, t.due_date], [[byName('Venkatesh')], 'Fix the login bug', '2026-12-11'], heard);
  }
  assert.equal(say('But did I miss?').action?.type, 'catchup');
  assert.equal(normalizeSpeech('Thank you for watching.'), '');
});

test('"shed-yool" however Whisper writes it is "schedule"', () => {
  const heard = { 'Should you a call with Udantika at 6 pm.': '2026-12-07T18:00', 'Should you call with Udantika at 6 p.m.': '2026-12-07T18:00',
    "Should you'll a meeting with Kavita tomorrow at 5.": '2026-12-08T17:00', 'Should your call with Shreya at 4.': '2026-12-07T16:00',
    'Shetty will a call with Udantika at 6 p.m.': '2026-12-07T18:00', 'Shadul, a call with Udantika at 6 p.m.': '2026-12-07T18:00',
    'Shady will recall with Udantika at 6 p.m.': '2026-12-07T18:00', 'Shreya will call with Aditya at 4.': '2026-12-07T16:00',
    'Schedule a call with Udantika 860m.': '2026-12-07T18:00', 'Schedule a call with Udantika 8.6 p.m.': '2026-12-07T18:00' };
  for (const [t, at] of Object.entries(heard)) assert.equal(say(t).action?.event?.starts_at, at, t);
  for (const t of ['Shadula College here.', 'Shannul, a call mid-stay.']) assert.match(say(t).say, /When should the call be/, t);
  assert.equal(say('Shreya, call me back').action?.type, undefined);
});

test('English only: Hindi words are not commands, and "haan"/"nahi" are not yes/no', () => {
  assert.ok(say('Kal shaam 5 baje Kavita ke saath call schedule karo').unsure);
  const first = say('Tell Ananya that the deck is ready');
  assert.notEqual(respond('haan', first.state, ctx).action?.type, 'message');
  assert.equal(respond('yes', first.state, ctx).action?.type, 'message');
});

test('what the speech model repeats or copies from its hint is dropped', () => {
  assert.equal(tidyTranscript('Send a message to Arjun. Send a message to Arjun. Send a message to Arjun.'), 'Send a message to Arjun.');
  assert.equal(tidyTranscript('Schedule a call at 6 pm at 6 pm at 6 pm with Kavya'), 'Schedule a call at 6 pm with Kavya');
  assert.equal(tidyTranscript('Priya Sharma, Udantika Dhar.', 'Priya Sharma, Udantika Dhar, Arjun Nair. Hey Agram, schedule a call.'), '');
  assert.equal(tidyTranscript('[Music]'), '');
  assert.equal(tidyTranscript('Remind me to call mom at 5'), 'Remind me to call mom at 5');
});

test('wake words as Whisper writes an Indian-English "Hey Agram"', () => {
  for (const heard of ['He Igram.', 'Here Agram.', 'Heya Agram']) assert.ok(detectWake(heard), heard);
  for (const heard of ['He agreed to the program', 'Here are the grams', 'Are you there?', 'He is great']) assert.equal(detectWake(heard), null, heard);
});

test('as the browser heard it: capitals, plurals and "the"', () => {
  const e = say('schedule a Call at 6 p.m. with Kavita').action?.event;
  assert.deepEqual([e?.title, e?.attendee_ids], ['Call with Kavita', [byName('Kavita')]]);
  assert.match(say('Send the messages to Aditya').say, /What’s the message for Aditya/);
  assert.match(say('schedule a, Siddharth at 4').say + (say('schedule a, Siddharth at 4').action?.event?.title || ''), /Siddharth/);
});
