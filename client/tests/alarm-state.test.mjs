import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alarmKey, addAlarm, removeAlarm, snoozeAlarm, nextAlarm, recentReminder, ALARM_SNOOZE_MS } from '../src/alarm-state.js';
test('IDs are isolated by server, account and team', () => {
  const a = alarmKey('s',1,2,3);
  assert.notEqual(a, alarmKey('s',1,4,3));
  assert.notEqual(a, alarmKey('s',2,2,3));
  assert.notEqual(a, alarmKey('t',1,2,3));
});
test('duplicate deliveries do not duplicate an alarm; concurrent alarms queue', () => {
  const a = {key:'a',wakeAt:100}, b={key:'b',wakeAt:101};
  const q = addAlarm(addAlarm(addAlarm([],a),a),b);
  assert.equal(q.length,2);
  assert.equal(nextAlarm(q,102).key,'a');
  assert.equal(nextAlarm(removeAlarm(q,'a'),102).key,'b');
});
test('snooze is exactly five minutes, other alarms continue, dismissal is final', () => {
  const q = snoozeAlarm([{key:'a',wakeAt:0},{key:'b',wakeAt:1}],'a',10);
  assert.equal(nextAlarm(q,10).key,'b');
  const r=removeAlarm(q,'b');
  assert.equal(nextAlarm(r,10+ALARM_SNOOZE_MS-1),null);
  assert.equal(nextAlarm(r,10+ALARM_SNOOZE_MS).key,'a');
  assert.equal(nextAlarm(removeAlarm(r,'a'),Infinity),null);
});
test('catch-up skips stale, read and ordinary notifications', () => {
  const now=Date.now(), n={type:'reminder',read:0,created_at:new Date(now-1000).toISOString()};
  assert.equal(recentReminder(n,now),true);
  assert.equal(recentReminder({...n,read:1},now),false);
  assert.equal(recentReminder({...n,type:'assigned'},now),false);
  assert.equal(recentReminder({...n,created_at:new Date(now-301000).toISOString()},now),false);
});
