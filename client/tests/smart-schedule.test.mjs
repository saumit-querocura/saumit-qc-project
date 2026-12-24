import test from 'node:test';
import assert from 'node:assert/strict';
import { interpretSchedule, resolveTaskSchedule, toTeamInstant } from '../src/smart-schedule.js';

const referenceDate = new Date('2026-12-04T10:00:00');
const parse = (text, mode = 'task') => interpretSchedule(text, { referenceDate, mode });

test('extracts a due time from a plain-language task', () => {
  assert.deepEqual(parse('Do X at 6 PM'), { kind: 'task', title: 'Do X', date: '2026-12-04', time: '18:00', end: null });
});

test('recognizes a personal reminder and keeps its task title', () => {
  assert.deepEqual(parse('Remind me to do X task at 7PM'), { kind: 'reminder', title: 'do X task', date: '2026-12-04', time: '19:00', end: null });
});

test('recognizes an event range in varied word order', () => {
  assert.deepEqual(parse('Schedule team sync tomorrow from 3pm to 4pm'), { kind: 'event', title: 'team sync', date: '2026-12-05', time: '15:00', end: '2026-12-05T16:00' });
  assert.equal(parse('Schedule an event from 3pm to 4pm tomorrow').title, 'Event');
});

test('gives generic event titles a name and single-time events a one-hour duration', () => {
  assert.deepEqual(parse('Schedule an event from 3pm to 4pm tomorrow', 'event'), { kind: 'event', title: 'Event', date: '2026-12-05', time: '15:00', end: '2026-12-05T16:00' });
  assert.deepEqual(parse('Coffee with Ana tomorrow at 2pm', 'event'), { kind: 'event', title: 'Coffee with Ana', date: '2026-12-05', time: '14:00', end: '2026-12-05T15:00' });
});

test('leaves incomplete reminders unscheduled', () => {
  assert.deepEqual(parse('Remind me to call Ana sometime'), { kind: 'reminder', title: 'call Ana sometime', date: null, time: null, end: null });
});

test('does not mistake durations for clock times', () => {
  assert.deepEqual(parse('Spend 6 hours on X'), { kind: 'task', title: 'Spend 6 hours on X', date: null, time: null, end: null });
  assert.deepEqual(parse('Discuss Friday plans'), { kind: 'task', title: 'Discuss Friday plans', date: null, time: null, end: null });
  assert.deepEqual(parse('Prepare 6 PM agenda'), { kind: 'task', title: 'Prepare 6 PM agenda', date: null, time: null, end: null });
  assert.deepEqual(parse('Plan workshop materials tomorrow'), { kind: 'task', title: 'Plan workshop materials', date: '2026-12-05', time: null, end: null });
  assert.equal(parse('Plan session notes tomorrow').kind, 'task');
  assert.equal(parse('Plan meeting notes tomorrow').kind, 'task');
  assert.equal(parse('Plan workshop logistics tomorrow').kind, 'task');
  assert.equal(parse('Create session handouts tomorrow').kind, 'task');
});

test('does not silently choose morning for a bare hour', () => {
  assert.deepEqual(parse('Remind me to call Ana at 6'), { kind: 'reminder', title: 'call Ana at 6', date: null, time: null, end: null });
  assert.deepEqual(parse('Do X at 6'), { kind: 'task', title: 'Do X at 6', date: null, time: null, end: null });
});

test('does not keep a time from a partial event range', () => {
  assert.deepEqual(parse('Schedule team sync tomorrow from 3pm to'), { kind: 'event', title: 'Schedule team sync tomorrow from 3pm to', date: null, time: null, end: null });
});

test('converts a team wall-clock reminder to an absolute instant', () => {
  assert.equal(toTeamInstant('2026-12-04', '19:00', 'Asia/Kolkata').toISOString(), '2026-12-04T13:30:00.000Z');
  assert.equal(toTeamInstant('2026-03-08', '02:30', 'America/New_York'), null);
});

test('recognizes common reminder requests without shortcut syntax', () => {
  assert.deepEqual(parse('Set a reminder to call Ana tomorrow at 9am'), { kind: 'reminder', title: 'call Ana', date: '2026-12-05', time: '09:00', end: null });
  assert.deepEqual(parse('Remind me about the invoice tomorrow at 9am'), { kind: 'reminder', title: 'the invoice', date: '2026-12-05', time: '09:00', end: null });
  assert.equal(parse('Remember to call Ana tomorrow at 9am').kind, 'reminder');
  assert.deepEqual(parse('Could you please remind me to call Ana tomorrow at 9am'), { kind: 'reminder', title: 'call Ana', date: '2026-12-05', time: '09:00', end: null });
  assert.deepEqual(parse('Set an alarm for taking meds tomorrow at 9am'), { kind: 'reminder', title: 'taking meds', date: '2026-12-05', time: '09:00', end: null });
});

test('removes deadline prepositions and understands tonight', () => {
  assert.deepEqual(parse('Finish report by 6pm tomorrow'), { kind: 'task', title: 'Finish report', date: '2026-12-05', time: '18:00', end: null });
  assert.deepEqual(parse('Do X at 6 tonight'), { kind: 'task', title: 'Do X', date: '2026-12-04', time: '18:00', end: null });
  assert.equal(parse('Submit report before next Friday').title, 'Submit report');
});

test('recognizes schedule verbs with time ranges written several ways', () => {
  assert.deepEqual(parse('Schedule a design review next Tuesday from 2pm until 3:30pm'), { kind: 'event', title: 'design review', date: '2026-12-08', time: '14:00', end: '2026-12-08T15:30' });
  assert.deepEqual(parse('Schedule team sync tomorrow 3–4pm'), { kind: 'event', title: 'team sync', date: '2026-12-05', time: '15:00', end: '2026-12-05T16:00' });
  assert.deepEqual(parse('Team sync between 3pm and 4pm tomorrow'), { kind: 'event', title: 'Team sync', date: '2026-12-05', time: '15:00', end: '2026-12-05T16:00' });
  assert.deepEqual(parse('Schedule team sync in 2 hours for 30 minutes'), { kind: 'event', title: 'team sync', date: '2026-12-04', time: '12:00', end: '2026-12-04T12:30' });
  assert.deepEqual(parse('Schedule team sync for 30 minutes in 2 hours'), { kind: 'event', title: 'team sync', date: '2026-12-04', time: '12:00', end: '2026-12-04T12:30' });
  assert.deepEqual(parse('Plan report for 2 hours'), { kind: 'task', title: 'Plan report for 2 hours', date: null, time: null, end: null });
  assert.equal(parse('Schedule work on report for 2 hours').kind, 'task');
  assert.equal(parse('Plan report tomorrow for 2 hours').title, 'Plan report tomorrow for 2 hours');
});

test('fills task start and due fields from a natural-language work interval', () => {
  const natural = parse('Work on report tomorrow from 2pm to 4pm');
  assert.equal(natural.kind, 'task');
  assert.deepEqual(resolveTaskSchedule({ natural, when: {} }), { start_date: '2026-12-05', start_time: '14:00', due_date: '2026-12-05', due_time: '16:00' });
  assert.deepEqual(resolveTaskSchedule({ natural, when: { touched: true, start_date: null, start_time: null, due_date: '2026-12-06', due_time: '17:00' } }), { start_date: null, start_time: null, due_date: '2026-12-06', due_time: '17:00' });
  const overnight = parse('Work on report from 10pm to 1am tomorrow');
  assert.deepEqual(resolveTaskSchedule({ natural: overnight, shortcutDueDate: '2026-12-10', when: {} }), { start_date: '2026-12-09', start_time: '22:00', due_date: '2026-12-10', due_time: '01:00' });
  const between = parse('Work on report tomorrow between 2pm and 4pm');
  assert.equal(between.kind, 'task');
  assert.deepEqual(resolveTaskSchedule({ natural: between, when: {} }), { start_date: '2026-12-05', start_time: '14:00', due_date: '2026-12-05', due_time: '16:00' });
});

test('accepts a polite word after a clear deadline without changing the title', () => {
  assert.deepEqual(parse('Finish report tomorrow at 6pm please'), { kind: 'task', title: 'Finish report', date: '2026-12-05', time: '18:00', end: null });
});

test('a month on its own in a task names a period, not a deadline', () => {
  for (const title of ['File GSTR-3B for November', 'Pay salaries for March', 'Prepare invoice for December', 'Plan Diwali sale for October 2027', 'Close the books for March 2027']) {
    assert.deepEqual(parse(title), { kind: 'task', title, date: null, time: null, end: null }, title);
  }
});

test('"from <day>" without an end is a reference, not a deadline', () => {
  assert.deepEqual(parse('Meeting notes from Monday'), { kind: 'task', title: 'Meeting notes from Monday', date: null, time: null, end: null });
  assert.deepEqual(parse('Follow up on leads since Friday'), { kind: 'task', title: 'Follow up on leads since Friday', date: null, time: null, end: null });
});

test('real deadlines with a day still work', () => {
  assert.deepEqual(parse('Book venue for 5 March'), { kind: 'task', title: 'Book venue', date: '2027-03-05', time: null, end: null });
  assert.equal(parse('Send the deck due tomorrow at 4pm').title, 'Send the deck');
  assert.equal(parse('Call Rohan tomorrow at 5pm').date, '2026-12-05');
  assert.equal(parse('File GSTR-1 by Friday').title, 'File GSTR-1');
});

test('a month named in the task does not hide a real date after it', () => {
  const at = new Date('2026-12-21T09:00:00');
  assert.deepEqual(interpretSchedule('Urgent: send April invoices today', { referenceDate: at }), { kind: 'task', title: 'Urgent: send April invoices', date: '2026-12-21', time: null, end: null });
  assert.equal(interpretSchedule('March report due Friday', { referenceDate: at }).date, '2026-12-25');
  assert.equal(interpretSchedule('Salaries for March 2027', { referenceDate: at }).date, null, 'a month alone is still a period');
});
