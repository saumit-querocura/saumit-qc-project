import test from 'node:test';
import assert from 'node:assert/strict';
import { interpretSchedule } from '../src/smart-schedule.js';
import { findWhen, readIntent } from '../src/smart-intent.js';
import { nextRank } from '../src/lib.js';

const at = new Date(2026, 11, 27, 10, 0); // Sunday 27 December 2026, 10:00
const read = (text, timeZone = 'Asia/Kolkata') => { const { title, date, time, end } = interpretSchedule(text, { referenceDate: at, timeZone }); return { title, date, time, end }; };
const is = (text, title, date, time = null, end = null) => assert.deepEqual(read(text), { title, date, time, end }, text);

test('"day after tomorrow" is two days away, with or without a time, and leaves the title', () => {
  is('Call the printer day after tomorrow 3-4pm', 'Call the printer', '2026-12-29', '15:00', '2026-12-29T16:00');
  is('Call the printer day after tomorrow at 3pm', 'Call the printer', '2026-12-29', '15:00');
  is('Call the printer the day after tomorrow', 'Call the printer', '2026-12-29');
  is('Call the printer tomorrow 3pm', 'Call the printer', '2026-12-28', '15:00');
  assert.equal(findWhen('please call the printer day after tomorrow 3pm', at).date, '2026-12-29');
  assert.match(findWhen('please call the printer day after tomorrow 3pm', at).text, /^day after tomorrow/);
});

test('everyday date phrases', () => {
  is('Send report in 2 weeks', 'Send report', '2027-01-10');
  is('Send report in 3 days', 'Send report', '2026-12-30');
  is('Send report next Friday 5pm', 'Send report', '2027-01-01', '17:00');
  is('Send report end of month', 'Send report', '2026-12-31');
});

test('5/1 is 5 January, except for teams in the United States', () => {
  is('Send report 5/1/2027', 'Send report', '2027-01-05');
  is('Send report 1/25/2027', 'Send report', '2027-01-25'); // only one way to read it
  is('Send report 2027-01-05', 'Send report', '2027-01-05');
  assert.equal(read('Send report 5/1/2027', 'America/New_York').date, '2027-05-01');
  assert.equal(read('Send report 5/1/2027', 'America/Sao_Paulo').date, '2027-01-05');
});

test('Hindi dates, in Devanagari and in English letters, anywhere in the sentence', () => {
  is('रिपोर्ट भेजना कल शाम 5 बजे', 'रिपोर्ट भेजना', '2026-12-28', '17:00');
  is('कल शाम 5 बजे रिपोर्ट भेजना', 'रिपोर्ट भेजना', '2026-12-28', '17:00');
  is('रिपोर्ट परसों तक भेजना', 'रिपोर्ट भेजना', '2026-12-29');
  is('शुक्रवार को सुबह साढ़े १० बजे कॉल करना', 'कॉल करना', '2027-01-01', '10:30');
  is('पौने 5 बजे कॉल', 'कॉल', '2026-12-27', '16:45');
  is('बिल भरना 5 जनवरी', 'बिल भरना', '2027-01-05');
  is('बिल भरना 2 हफ़्ते में', 'बिल भरना', '2027-01-10');
  is('report bhejna kal shaam 5 baje', 'report bhejna', '2026-12-28', '17:00');
  assert.equal(readIntent('हर सोमवार रिपोर्ट भेजना').recurrence, 'weekly');
  assert.deepEqual([findWhen('रिपोर्ट कल शाम 5 बजे तक भेज देना', at).date, findWhen('रिपोर्ट कल शाम 5 बजे तक भेज देना', at).time], ['2026-12-28', '17:00']);
});

test('words that only look like Hindi dates stay in the title', () => {
  for (const text of ['कल की मीटिंग के नोट्स भेजना', 'शुभ शाम सबको', 'Ask Kal to call', 'Buy a do it yourself kit', 'Pay char dham trip']) is(text, text, null);
});

test('Up next: something urgent next week waits behind something due tomorrow', () => {
  const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const t = (due, priority, status = 'todo') => ({ due_date: due === null ? null : day(due), priority, status });
  const order = [t(-1, 'low'), t(0, 'medium'), t(2, 'urgent'), t(1, 'medium'), t(9, 'urgent'), t(9, 'medium'), t(null, 'medium')];
  assert.deepEqual([...order].reverse().sort((a, b) => nextRank(a) - nextRank(b)), order);
  assert.ok(nextRank(t(null, 'urgent')) < nextRank(t(1, 'medium')), 'urgent without a date still comes up early');
});
