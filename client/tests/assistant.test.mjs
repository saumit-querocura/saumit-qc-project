import test from 'node:test';
import assert from 'node:assert/strict';
import { respond, matchPeople } from '../src/assistant/brain.js';
import { detectWake } from '../src/assistant/wake.js';

const users = [['Priya Sharma', 1], ['Arjun Nair', 2], ['Rohan Gupta', 3], ['Kavya Reddy', 4], ['Meera Iyer', 5], ['Udantika Dhar', 6], ['Rohan Mehta', 7]]
  .map(([name, id]) => ({ id, name, email: `${name.split(' ')[0].toLowerCase()}@x.test` }));
const me = users[0];
const ctx = { users, me, now: new Date('2026-12-07T11:00:00'),
  conversations: [{ id: 10, kind: 'team', name: 'Everyone' }, { id: 11, kind: 'group', name: 'Diwali launch' }],
  tasks: [{ id: 1, title: 'Compare print vendors in Mumbai', status: 'todo', assignee_ids: [1], due_date: '2026-12-07' }] };
const talk = (...turns) => { let state = null, last; for (const t of turns) { last = respond(t, state, ctx); state = last.state; } return last; };

test('wake words as a speech model writes them', () => {
  for (const heard of ['Hey Agram', 'Hey, Agram.', 'AIGram', 'Hey a gram', 'Agram', 'Hey Agram, remind me to call mom']) assert.ok(detectWake(heard), heard);
  assert.equal(detectWake('Hey Agram, remind me to call mom at 5').rest, 'remind me to call mom at 5');
  for (const heard of ['Hey everyone', 'A program update', 'Instagram stories', 'Can you pass me the water bottle?', 'Hey Arjun', 'Agra trip']) assert.equal(detectWake(heard), null, heard);
});

test('every way of saying it, as Whisper actually wrote it ("uh-grum", "ah-gram", "ugrum"…), and look-alikes that must not wake', () => {
  // Real transcripts of synthesized speech for each pronunciation.
  const said = ['Hey, Igram.', 'Hey you groom!', 'Hey, your groom.', 'Hey, Agrum.', 'Hey all grown.', 'Hey, a Grim.', "Hey, ol' Graham.",
    'Okay, I grim.', 'Hi, Eggroom.', 'Hailgram.', 'Hello, Agram.', 'Hey, orgrum, remind me to call mom.', 'Ugrum', 'AIGram'];
  for (const heard of said) assert.ok(detectWake(heard), heard);
  assert.equal(detectWake('Hey, orgrum, remind me to call mom.').rest, 'remind me to call mom.');
  const decoys = ['Hey program!', 'Instagram', 'I agree with you.', 'A grand total.', 'Hey grandma.', 'Hey Graham.', 'Agra is beautiful.',
    'upgrade the plan.', 'Hey, a Grimlin.', 'Hey everyone.', 'The diagram is ready', 'Telegram me the file', 'Hey, a grand idea'];
  for (const heard of decoys) assert.equal(detectWake(heard), null, heard);
});

test('names misheard by speech recognition still find the right person', () => {
  assert.deepEqual(matchPeople('Utantica', users).map((u) => u.id), [6]);
  assert.deepEqual(matchPeople('Cavia', users).map((u) => u.id), [4]);
  assert.deepEqual(matchPeople('Rohan', users).map((u) => u.id).sort(), [3, 7]);
});

test('a call is scheduled with an invite; 30 minutes unless an end is given', () => {
  const r = talk('Schedule a call from 6 p.m. with Utantica.');
  assert.deepEqual(r.action.event, { title: 'Call with Udantika', starts_at: '2026-12-07T18:00', ends_at: '2026-12-07T18:30', attendee_ids: [6], reminder_minutes: [15], description: '', location: '' });
  const m = talk('Schedule a meeting with Arjun and Meera tomorrow 3 to 4 pm about the launch.').action.event;
  assert.equal(m.title, 'Meeting about the launch with Arjun and Meera');
  assert.deepEqual([m.starts_at, m.ends_at, m.attendee_ids], ['2026-12-08T15:00', '2026-12-08T16:00', [2, 5]]);
  const asked = talk('Set up a call with Kavya.');
  assert.equal(asked.say, 'When should the call be?');
  assert.equal(talk('Set up a call with Kavya.', 'tomorrow at 11').action.event.starts_at, '2026-12-08T11:00');
});

test('sending a message asks who, what, and confirms', () => {
  assert.equal(talk('Send a message to Rohan.').say, 'Did you mean Rohan Gupta or Rohan Mehta?');
  assert.equal(talk('Send a message to Rohan.', 'Rohan Gupta').say, 'What’s the message for Rohan?');
  assert.equal(talk('Send a message to Rohan.', 'Gupta', 'The invoice is ready.').say, 'Send to Rohan: “The invoice is ready.”?');
  const sent = talk('Send a message to Rohan.', 'Gupta', 'The invoice is ready.', 'yes');
  assert.deepEqual([sent.action.type, sent.action.to.user.id, sent.action.body], ['message', 3, 'The invoice is ready.']);
  assert.equal(talk('Send a message', 'Meera', 'Lunch at 1?', 'no').action, undefined);
  assert.equal(talk('Tell Cavia that the client approved the banner.', 'send it').action.to.user.id, 4);
  assert.equal(talk('Message the Diwali launch group saying great work everyone', 'yes').action.to.conversation.id, 11);
});

test('reminders, tasks, done and questions', () => {
  assert.deepEqual(talk('Remind me to pay the electricity bill tomorrow at 9am.').action, { type: 'reminder', title: 'Pay the electricity bill', date: '2026-12-08', time: '09:00' });
  assert.equal(talk('Remind me to call mom.').say, 'When should I remind you to call mom?');
  const t = talk('Ask Cavia to fix the mobile menu by tomorrow, urgent.').action.task;
  assert.deepEqual([t.title, t.assignee_ids, t.due_date, t.priority], ['Fix the mobile menu', [4], '2026-12-08', 'urgent']);
  assert.equal(talk("Mark the print vendor's task is done.").action.task.id, 1);
  assert.match(talk("What's on my plate today?").say, /^One task due today: Compare print vendors/);
  assert.equal(talk('Buy milk tomorrow', 'yes').action.task.title, 'Buy milk');
  assert.equal(talk('Open my calendar').action.view, 'events');
  assert.match(talk('Can you pass me the water bottle please?').say, /^Sorry/);
});
