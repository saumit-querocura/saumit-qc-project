import test from 'node:test';
import assert from 'node:assert/strict';
import { eventColour, minutesOf, sideBySide, timeFromMinutes } from '../src/views/calendar-dates.js';

const at = (id, from, to) => ({ id, from: minutesOf(from), to: minutesOf(to) });
const places = (list) => Object.fromEntries(sideBySide(list).map((x) => [x.id, `${x.column}/${x.columns}`]));

test('meetings at the same time stand side by side, others use the full width', () => {
  assert.deepEqual(places([at('a', '09:00', '10:00'), at('b', '11:00', '12:30'), at('c', '12:00', '13:00')]), { a: '0/1', b: '0/2', c: '1/2' });
  // One that ends as the next starts is not a clash
  assert.deepEqual(places([at('a', '09:00', '10:00'), at('b', '10:00', '11:00')]), { a: '0/1', b: '0/1' });
  // A freed column is used again
  assert.deepEqual(places([at('long', '09:00', '12:00'), at('b', '09:30', '10:00'), at('c', '10:30', '11:00')]), { long: '0/2', b: '1/2', c: '1/2' });
  assert.deepEqual(sideBySide([]), []);
});

test('times and colours', () => {
  assert.equal(timeFromMinutes(minutesOf('16:45')), '16:45');
  assert.equal(eventColour('Weekly planning'), eventColour(' weekly Planning '));
  assert.match(eventColour(''), /^#/);
});
