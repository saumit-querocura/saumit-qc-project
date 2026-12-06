import test from 'node:test';
import assert from 'node:assert/strict';
import { readMessage, readIntent, actionTitle, findWhen } from '../src/smart-intent.js';

const users = [
  { id: 1, name: 'Priya Sharma', email: 'priya@x.test' }, { id: 2, name: 'Arjun Nair', email: 'arjun@x.test' },
  { id: 3, name: 'Rohan Gupta', email: 'rohan@x.test' }, { id: 4, name: 'Kavya Reddy', email: 'kavya@x.test' },
  { id: 5, name: 'Meera Iyer', email: 'meera@x.test' },
];
const me = users[0];
const ref = new Date('2026-12-07T11:00:00'); // a Monday morning
const read = (user_id, body, extra = {}) => readMessage({ user_id, body }, { users, me, members: [1, 2, 3, 4, 5], referenceDate: ref, ...extra });

test('a request becomes a clean task with owner, deadline and urgency', () => {
  const r = read(1, '@[Rohan Gupta](3) pls call back the Pune expo leads by EOD, urgent');
  assert.equal(r.title, 'Call back the Pune expo leads');
  assert.deepEqual(r.assignee_ids, [3]);
  assert.equal(r.due_date, '2026-12-07');
  assert.equal(r.due_time, '18:00');
  assert.equal(r.priority, 'urgent');
});

test('a request to me is mine; greetings, "can you" and "thanks" leave the title', () => {
  const r = read(2, 'Hey Priya, can you please send the GST invoice to Kaveri by Friday 5pm? Thanks!');
  assert.equal(r.title, 'Send the GST invoice to Kaveri');
  assert.deepEqual(r.assignee_ids, [1]);
  assert.deepEqual([r.due_date, r.due_time], ['2026-12-11', '17:00']);
});

test('a greeting is not a date, and news is not assigned to anyone', () => {
  const r = read(2, 'Morning all! Kaveri Sarees approved the festive banner 🎉');
  assert.equal(r.title, 'Kaveri Sarees approved the festive banner');
  assert.equal(r.due_date, null);
  assert.deepEqual(r.assignee_ids, []);
});

test('"at 3" in a working chat means 3 pm, and an event lasts an hour by default', () => {
  const r = read(1, 'Brilliant work, team. Quick call at 3 to walk through the launch checklist?', { mode: 'event' });
  assert.equal(r.title, 'Quick call to walk through the launch checklist');
  assert.equal(r.start, '2026-12-07T15:00');
  assert.equal(r.end, '2026-12-07T16:00');
});

test('events invite the people in a group chat and in a direct chat', () => {
  assert.deepEqual(read(1, 'Quick sync tomorrow 4pm', { mode: 'event', group: true, members: [1, 3, 4] }).attendee_ids, [3, 4]);
  assert.deepEqual(read(3, 'Can we talk tomorrow at 11am?', { mode: 'event', direct: true, members: [1, 3] }).attendee_ids, [3]);
  // The whole-team chat invites only who wrote it or was named.
  assert.deepEqual(read(2, 'Design review tomorrow from 3pm to 4pm', { mode: 'event' }).attendee_ids, [2]);
});

test('typed @name, #label and the first line win over later lines', () => {
  const r = read(1, 'Review @Rohan #copy\nPlease bring the draft.');
  assert.equal(r.title, 'Review');
  assert.deepEqual(r.assignee_ids, [3]);
  assert.deepEqual(r.label_names, ['copy']);
});

test('repeats and day-of-month deadlines', () => {
  const weekly = read(3, 'Reminder: weekly sync every Monday 10am');
  assert.equal(weekly.title, 'Sync');
  assert.equal(weekly.recurrence, 'weekly');
  assert.deepEqual([weekly.due_date, weekly.due_time], ['2026-12-14', '10:00']);
  const tds = read(5, "Don't forget to submit the TDS return before 7th");
  assert.equal(tds.title, 'Submit the TDS return');
  assert.equal(tds.due_date, '2027-01-07');
});

test('typed phrases name the owner, urgency and repeat in plain words', () => {
  assert.deepEqual(readIntent('Ask Rohan to send invoice by Friday', { users, me }), { assignee_ids: [3], attendee_ids: [], priority: null, recurrence: null, weekday: null, found: [], text: 'send invoice by Friday' });
  const kavya = readIntent('Kavya: fix mobile menu asap', { users, me });
  assert.deepEqual([kavya.text, kavya.assignee_ids, kavya.priority], ['fix mobile menu', [4], 'urgent']);
  assert.equal(readIntent('Update the team board weekly', { users, me }).recurrence, 'weekly');
  assert.deepEqual(readIntent('Call with Arjun and Meera tomorrow 4pm', { users, me, mode: 'event' }).attendee_ids, [2, 5]);
  // A priority word inside a sentence sets urgency but stays in the title.
  assert.equal(readIntent('Fix urgent bug in login', { users, me }).text, 'Fix urgent bug in login');
  // Words that only look like names are left alone.
  assert.deepEqual(readIntent('Review: pricing page', { users, me }).assignee_ids, []);
});

test('things that are not deadlines stay in the title', () => {
  assert.equal(findWhen('Notes from Monday', ref), null);
  assert.equal(findWhen('Salaries for March', ref), null);
  assert.equal(findWhen('Took 2 hours', ref), null);
  assert.equal(actionTitle('Could you please share the deck with the client? Thanks 🙏'), 'Share the deck with the client');
  assert.equal(actionTitle("Let’s do a quick call"), 'Quick call');
});

test('a meeting noun first means an event; notes about a meeting are a task', async () => {
  const { looksLikeMeeting } = await import('../src/smart-intent.js');
  for (const t of ['Call with Arjun tomorrow 4pm', 'Team sync at 10am', 'Quick catch-up with Kavya', 'Client demo Friday 3pm']) assert.ok(looksLikeMeeting(t), t);
  for (const t of ['Meeting notes for Monday', 'Plan meeting notes tomorrow', 'Call back the Pune leads', 'Send the call recording']) assert.ok(!looksLikeMeeting(t), t);
});

test('a request to me with a deadline is offered as a task; news, my own messages and requests to others are not', async () => {
  const { requestForMe } = await import('../src/smart-intent.js');
  const opts = { users, me, members: [1, 2, 3, 4, 5], referenceDate: ref };
  const m = (user_id, body) => ({ user_id, body, kind: 'text' });
  assert.equal(requestForMe(m(2, '@[Priya Sharma](1) can you send the deck to Kaveri by Friday?'), opts)?.title, 'Send the deck to Kaveri');
  assert.equal(requestForMe(m(2, 'Priya, please file the TDS return before 7th'), opts)?.due_date, '2027-01-07');
  assert.equal(requestForMe(m(2, 'Kaveri approved the banner today 🎉'), opts), null);
  assert.equal(requestForMe(m(1, 'Can you send the deck by Friday?'), opts), null);
  assert.equal(requestForMe(m(2, '@[Rohan Gupta](3) can you send the deck by Friday?'), opts), null);
  assert.equal(requestForMe(m(2, 'Priya can you look at this when free?'), opts), null);
});
