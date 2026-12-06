import {test} from 'node:test';
import assert from 'node:assert/strict';
import {dateFromString, dayEventTime, inCalendarDay, localDate, shiftDate, weekOf} from '../src/views/calendar-dates.js';

test('month steps clamp instead of skipping February', ()=>{
  assert.equal(localDate(shiftDate(dateFromString('2031-01-31'),1,'month')),'2031-02-28');
  assert.equal(localDate(shiftDate(dateFromString('2032-01-31'),1,'month')),'2032-02-29');
  assert.deepEqual(weekOf(dateFromString('2031-01-31'),5), ['2031-01-27','2031-01-28','2031-01-29','2031-01-30','2031-01-31']);
});

test('an event ending at midnight belongs to the previous date only', ()=>{
  const event={starts_at:'2031-01-30T23:00',ends_at:'2031-01-31T00:00'};
  assert.equal(inCalendarDay(event,'2031-01-30','2031-01-31'),true);
  assert.equal(inCalendarDay(event,'2031-01-31','2031-02-01'),false);
  assert.equal(dayEventTime(event,'2031-01-30'),'From 23:00');
});
