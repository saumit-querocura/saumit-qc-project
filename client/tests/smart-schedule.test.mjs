import test from 'node:test';
import assert from 'node:assert/strict';
import { interpretSchedule, toTeamInstant } from '../src/smart-schedule.js';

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
  assert.equal(parse('Schedule an event from 3pm to 4pm tomorrow').title, '');
});

test('leaves incomplete reminders unscheduled', () => {
  assert.deepEqual(parse('Remind me to call Ana sometime'), { kind: 'reminder', title: 'call Ana sometime', date: null, time: null, end: null });
});

test('does not mistake durations for clock times', () => {
  assert.deepEqual(parse('Spend 6 hours on X'), { kind: 'task', title: 'Spend 6 hours on X', date: null, time: null, end: null });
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
