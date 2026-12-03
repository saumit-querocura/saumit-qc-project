// A reminder is unique per server, account and team; notification IDs are team-local.
export const alarmKey = (server, user, team, id) => JSON.stringify([server, String(user), String(team), String(id)]);
export const ALARM_SNOOZE_MS = 5 * 60_000;
export const ALARM_CATCHUP_MS = 5 * 60_000;
export function recentReminder(n, now = Date.now()) {
  const created = Date.parse(n.created_at);
  return n.type === 'reminder' && !n.read && Number.isFinite(created) && created <= now + 60_000 && now - created <= ALARM_CATCHUP_MS;
}
export function addAlarm(queue, alarm) {
  return queue.some(a => a.key === alarm.key) ? queue : [...queue, alarm];
}
export function removeAlarm(queue, key) {
  return queue.filter(a => a.key !== key);
}
export function snoozeAlarm(queue, key, now = Date.now()) {
  return queue.map(a => a.key === key ? { ...a, wakeAt: now + ALARM_SNOOZE_MS } : a);
}
export function nextAlarm(queue, now = Date.now()) {
  return queue.filter(a => a.wakeAt <= now).sort((a,b) => a.wakeAt - b.wakeAt)[0] || null;
}
