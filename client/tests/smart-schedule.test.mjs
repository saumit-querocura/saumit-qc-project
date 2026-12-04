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

test('understands casual shorthand, dates before the title and precise end-of-day deadlines', () => {
  assert.deepEqual(parse('By tmrw @ 5pm pls, send the deck'), {kind:'task',title:'send the deck',date:'2026-12-05',time:'17:00',end:null});
  assert.deepEqual(parse('Finish report by end of day tomorrow'), {kind:'task',title:'Finish report',date:'2026-12-05',time:'23:59',end:null});
  assert.deepEqual(parse('Send deck around 3:30p on the 14th'), {kind:'task',title:'Send deck',date:'2026-12-14',time:'15:30',end:null});
  assert.deepEqual(parse('Send proposal on Friday to Maya'), {kind:'task',title:'Send proposal to Maya',date:'2026-12-04',time:null,end:null});
});

test('reads start and due in either order and keeps date-only ranges date-only', () => {
  for (const text of ['Draft launch plan from next Monday through Wednesday', 'Draft launch plan start Monday, due Wednesday', 'Draft launch plan due Wednesday, start Monday']) {
    const natural = parse(text);
    assert.equal(natural.title,'Draft launch plan',text);
    assert.deepEqual(resolveTaskSchedule({natural}), {start_date:'2026-12-07',start_time:null,due_date:'2026-12-09',due_time:null},text);
  }
  assert.equal(parse('Draft launch plan from Dec 8 to Jan 11').end,'2027-01-11');
  assert.equal(parse('Draft launch plan Dec 12–14').end,'2026-12-14');
  assert.equal(parse('Submit by 08/12').date,'2026-12-08');
});

test('understands Hindi numerals, dates, clock ranges and Hinglish without altering the title', () => {
  assert.deepEqual(parse('कल शाम ६ बजे तक रिपोर्ट जमा करो'), {kind:'task',title:'रिपोर्ट जमा करो',date:'2026-12-05',time:'18:00',end:null});
  assert.deepEqual(parse('कलाकार के साथ कल शाम ५ बजे'), {kind:'task',title:'कलाकार के साथ',date:'2026-12-05',time:'17:00',end:null});
  assert.deepEqual(parse('Design review kal shaam 3 se 4 baje tak','event'), {kind:'event',title:'Design review',date:'2026-12-05',time:'15:00',end:'2026-12-05T16:00'});
  assert.deepEqual(parse('Invoice भेजो aaj 2 ghante baad'), {kind:'task',title:'Invoice भेजो',date:'2026-12-04',time:'12:00',end:null});
  assert.deepEqual(parse('kal se parso tak report'), {kind:'task',title:'report',date:'2026-12-05',time:null,end:'2026-12-06'});
  assert.equal(parse('Kal 3 baje meeting','event').time,null);
});

test('reads localized date and time phrases in several languages', () => {
  for (const [input, title, time, end] of [
    ['Enviar informe mañana a las 18:00','Enviar informe','18:00','19:00'],
    ['Réunion demain de 14h à 16h','Réunion','14:00','16:00'],
    ['Besprechung morgen von 14 Uhr bis 16 Uhr','Besprechung','14:00','16:00'],
    ['Reunião amanhã às 15:30','Reunião','15:30','16:30'],
    ['大会 明日 14時から16時','大会','14:00','16:00'],
    ['明天14点到16点产品会','产品会','14:00','16:00'],
  ]) {
    assert.deepEqual(parse(input,'event'),{kind:'event',title,date:'2026-12-05',time,end:`2026-12-05T${end}`},input);
  }
});

test('converts explicit time zones to the workspace clock and handles overnight', () => {
  assert.equal(interpretSchedule('Call tomorrow at 14:00 UTC', {referenceDate,timeZone:'Asia/Kolkata',mode:'event'}).time, '19:30');
  assert.equal(interpretSchedule('Call tomorrow at 23:00 UTC', {referenceDate,timeZone:'Asia/Kolkata',mode:'event'}).date, '2026-12-06');
  assert.equal(parse('Ops check tomorrow from 10pm to 1am','event').end,'2026-12-06T01:00');
});

test('leaves uncertain or quoted wording alone', () => {
  for (const input of ['Review “tomorrow at 3pm” wording','Monday test cases','Check logs in 14h of footage','Submit at 10 or 11 tomorrow','Review around 4','Roadmap due sometime','Compare 2026-Q2 and 2027-Q1']) {
    const result = parse(input);
    assert.equal(result.date,null,input);
    assert.equal(result.title,input,input);
  }
  const issue = interpretSchedule('report tomorrow at 6 please', {referenceDate,diagnostics:true});
  assert.equal(issue.issue,'clarify-time');
  assert.equal(interpretSchedule('Meeting tmrw from 3pm to', {referenceDate,diagnostics:true,mode:'event'}).issue,'incomplete-range');
});

test('reads common Bengali, Tamil and Telugu phrases and casual durations', () => {
  for (const [text, title] of [
    ['রিপোর্ট আগামীকাল বিকেল ৫টায়','রিপোর্ট'],
    ['அறிக்கை நாளை மாலை ௫ மணிக்கு','அறிக்கை'],
    ['రిపోర్ట్ రేపు సాయంత్రం ౫ గంటలకు','రిపోర్ట్'],
  ]) assert.deepEqual(parse(text),{kind:'task',title,date:'2026-12-05',time:'17:00',end:null},text);
  assert.equal(parse('Submit in half an hour').time,'10:30');
  assert.equal(parse('Call tomorrow at 14:00 for 45m','event').end,'2026-12-05T14:45');
});
