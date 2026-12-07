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
  const r = talk('Schedule a call from 6 p.m. with Utantica.', 'confirm');
  assert.deepEqual(r.action.event, { title: 'Call with Udantika', starts_at: '2026-12-07T18:00', ends_at: '2026-12-07T18:30', attendee_ids: [6], reminder_minutes: [15], description: '', location: '' });
  const m = talk('Schedule a meeting with Arjun and Meera tomorrow 3 to 4 pm about the launch.', 'yes').action.event;
  assert.equal(m.title, 'Meeting about the launch with Arjun and Meera');
  assert.deepEqual([m.starts_at, m.ends_at, m.attendee_ids], ['2026-12-08T15:00', '2026-12-08T16:00', [2, 5]]);
  const asked = talk('Set up a call with Kavya.');
  assert.equal(asked.say, 'When should the call be?');
  assert.equal(talk('Set up a call with Kavya.', 'tomorrow at 11', 'yes').action.event.starts_at, '2026-12-08T11:00');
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
  assert.deepEqual(talk('Remind me to call the bank at 5 p.m.').action, { type: 'reminder', title: 'Call the bank', date: '2026-12-07', time: '17:00' });
  const t = talk('Ask Cavia to fix the mobile menu by tomorrow, urgent.').action.task;
  assert.deepEqual([t.title, t.assignee_ids, t.due_date, t.priority], ['Fix the mobile menu', [4], '2026-12-08', 'urgent']);
  assert.equal(talk("Mark the print vendor's task is done.").action.task.id, 1);
  assert.match(talk("What's on my plate today?").say, /^One task due today: Compare print vendors/);
  assert.equal(talk('Buy milk tomorrow', 'yes').action.task.title, 'Buy milk');
  assert.equal(talk('Open my calendar').action.view, 'events');
  assert.match(talk('Can you pass me the water bottle please?').say, /^Sorry/);
});

test('it remembers what it just did: undo, move it, invite more people, urgency, reassign', () => {
  const lastEvent = { kind: 'event', id: 60, label: 'Call with Udantika', starts_at: '2026-12-07T18:00', minutes: 30, attendee_ids: [6] };
  const lastTask = { kind: 'task', id: 7, label: 'Buy milk', assignee_ids: [1] };
  const say = (text, last) => respond(text, null, { ...ctx, last });
  assert.deepEqual(say('Move it to 7 pm', lastEvent).action.changes, { starts_at: '2026-12-07T19:00', ends_at: '2026-12-07T19:30' });
  assert.deepEqual(say('Actually make it tomorrow', lastEvent).action.changes, { starts_at: '2026-12-08T18:00', ends_at: '2026-12-08T18:30' });
  assert.deepEqual(say('Invite Arjun too', lastEvent).action.changes, { attendee_ids: [6, 2] });
  assert.equal(say('Undo that', lastEvent).action.type, 'undo');
  assert.deepEqual(say('Make it urgent', lastTask).action.changes, { priority: 'urgent' });
  assert.equal(say('Assign it to Kavya', lastTask).action.user.id, 4);
});

test('two requests in one sentence', () => {
  const r = respond('Remind me to call mom at 5 and add a task to buy milk tomorrow', null, ctx);
  assert.deepEqual(r.action, { type: 'reminder', title: 'Call mom', date: '2026-12-07', time: '17:00' });
  assert.equal(r.then, 'add a task to buy milk tomorrow');
  const m = respond('Schedule a meeting with Arjun and Meera tomorrow at 3 and tell Kavya that the deck is ready', null, ctx);
  assert.equal(m.action, undefined);
  const c = respond('confirm', m.state, ctx);
  assert.deepEqual([c.action.event.title, c.action.event.starts_at, c.action.event.attendee_ids], ['Meeting with Arjun and Meera', '2026-12-08T15:00', [2, 5]]);
  assert.equal(c.then, 'tell Kavya that the deck is ready');
});

test('existing work by name: reschedule, cancel (with a check), reassign; catching up', () => {
  const events = [{ id: 50, title: 'Call with Kavya', starts_at: '2026-12-07T18:00', ends_at: '2026-12-07T18:30', attendee_ids: [4] },
    { id: 51, title: 'Design review', starts_at: '2026-12-08T15:00', ends_at: '2026-12-08T16:00', attendee_ids: [2, 5] }];
  const tasks = [{ id: 1, title: 'Send GST invoice to Kaveri', status: 'todo', assignee_ids: [1] }, { id: 2, title: 'Compare print vendors in Mumbai', status: 'todo', assignee_ids: [1] }];
  const c = { ...ctx, events, tasks };
  const talkC = (...turns) => { let state = null, last; for (const t of turns) { last = respond(t, state, c); state = last.state; } return last; };
  assert.deepEqual(talkC('Move my call with Kavya to 4 pm').action.changes, { starts_at: '2026-12-07T16:00', ends_at: '2026-12-07T16:30' });
  assert.deepEqual(talkC('Push the GST invoice to Friday').action.changes, { due_date: '2026-12-11', due_time: null });
  assert.equal(talkC('Cancel the design review').action, undefined);
  assert.deepEqual(talkC('Cancel the design review', 'yes').action, { type: 'delete-event', id: 51 });
  const g = talkC('Give the print vendors task to Arjun').action;
  assert.deepEqual([g.type, g.task.id, g.user.id], ['assign', 2, 2]);
  assert.deepEqual(talkC('What did I miss?').action, { type: 'catchup' });
  assert.equal(talkC('Any messages from Cavia?').action.from.id, 4);
});

test('named event previews time, zone, full names, and requires a fresh confirmation after edits', () => {
  const c = { ...ctx, timezone: 'Asia/Kolkata' };
  const draft = respond('Schedule a design review with Kavya Reddy tomorrow at 4:30 p.m.', null, c);
  assert.equal(draft.action, undefined);
  assert.match(draft.say, /Design review.*tomorrow at 4:30 pm to 5:30 pm.*India time.*Kavya Reddy/i);
  assert.equal(respond('yes but not tomorrow', draft.state, c).action, undefined);
  const edit = respond('yes, but move it to 5 pm', draft.state, c);
  assert.equal(edit.action, undefined);
  assert.equal(respond('confirm', edit.state, c).action.event.starts_at, '2026-12-08T17:00');
  assert.equal(respond('cancel', draft.state, c).action, undefined);
  assert.equal(talk('Add a task to review the pricing page tomorrow').action?.type, 'task');
});

test('an unknown or ambiguous guest is not silently dropped or guessed', () => {
  const q = talk('Schedule a design review with Kavya and Zebedee tomorrow at 4 pm');
  assert.equal(q.state.need, 'person');
  assert.match(q.say, /Zebedee/);
  assert.equal(q.action, undefined);
  assert.deepEqual(talk('Schedule a call with Rohan tomorrow at 4 pm', 'Rohan Mehta', 'confirm').action.event.attendee_ids, [7]);
  assert.equal(talk('Schedule a call with Rohan tomorrow at 4 pm', 'Rohan').action, undefined);
});
