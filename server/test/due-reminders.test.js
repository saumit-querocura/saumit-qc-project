// Reminders before a deadline: 4 hours, 1 hour, 30 minutes and 5 minutes, each optional.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = 6100 + Math.floor(Math.random() * 300);
const BASE = `http://127.0.0.1:${PORT}/api`;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xf-due-'));
let server, admin, ben, team, benId;
const call = async (token, method, url, body) => {
  const r = await fetch(BASE + url, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(team ? { 'X-Team': String(team) } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, data: await r.json().catch(() => ({})) };
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// A deadline `mins` minutes from now, on a UTC team clock: { due_date, due_time }
const dueIn = (mins) => { const d = new Date(Date.now() + mins * 60e3); return { due_date: d.toISOString().slice(0, 10), due_time: d.toISOString().slice(11, 16) }; };
const reminders = async (token) => (await call(token, 'GET', '/notifications')).data.filter((n) => n.type === 'reminder');

before(async () => {
  server = spawn(process.execPath, ['--no-warnings', 'src/index.js'], { env: { ...process.env, PORT: String(PORT), QC_DATA_DIR: dir, QC_DIGEST: 'off', QC_BACKUPS: 'off', QC_VERIFY_EMAIL: 'off', QC_REMINDER_INTERVAL_MS: '250' }, stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { try { if ((await fetch(BASE + '/health')).ok) break; } catch { /* starting */ } await sleep(100); }
  admin = (await call(null, 'POST', '/auth/register', { name: 'Asha', email: 'asha@x.in', password: 'silver kite orange' })).data.token;
  team = (await call(admin, 'POST', '/teams', { name: 'Due Co', timezone: 'UTC' })).data.team.id;
  const code = (await call(admin, 'GET', '/bootstrap')).data.team.invite_code;
  const reg = await call(null, 'POST', '/auth/register', { name: 'Ben', email: 'ben@x.in', password: 'river bright mango', invite_code: code });
  ben = reg.data.token; benId = reg.data.user.id;
});
after(async () => { await new Promise((r) => { server.once('exit', r); server.kill('SIGTERM'); }); fs.rmSync(dir, { recursive: true, force: true }); });

test('only the four choices are accepted, and they come back sorted', async () => {
  const bad = await call(admin, 'POST', '/tasks', { title: 'x', ...dueIn(600), due_reminders: [15] });
  assert.equal(bad.status, 400);
  const t = (await call(admin, 'POST', '/tasks', { title: 'Choices', ...dueIn(600), due_reminders: [5, 240, 30] })).data;
  assert.deepEqual(t.due_reminders, [240, 30, 5]);
  const off = (await call(admin, 'PATCH', `/tasks/${t.id}`, { due_reminders: [] })).data;
  assert.deepEqual(off.due_reminders, []);
  assert.deepEqual((await call(admin, 'POST', '/tasks', { title: 'None', ...dueIn(600) })).data.due_reminders, [], 'off unless chosen');
});

test('a reminder arrives once, to the people assigned, with the time left', async () => {
  // Due in 25 minutes with "30 minutes before" and "4 hours before" on: the 30-minute one is due now; the
  // 4-hour one passed hours ago and is skipped rather than sent late; "5 minutes before" isn't due yet.
  const t = (await call(admin, 'POST', '/tasks', { title: 'Send GST invoices', ...dueIn(25), assignee_ids: [benId], due_reminders: [240, 30, 5] })).data;
  await sleep(1200);
  const got = (await reminders(ben)).filter((n) => n.task_id === t.id);
  assert.equal(got.length, 1);
  assert.match(got[0].message, /“Send GST invoices” is due in 2[45] minutes \(at \d{1,2}:\d\d [ap]m\)/);
  assert.equal((await reminders(admin)).filter((n) => n.task_id === t.id).length, 0, 'the creator is not reminded when someone is assigned');
  await sleep(800);
  assert.equal((await reminders(ben)).filter((n) => n.task_id === t.id).length, 1, 'not repeated');
  // Moving the deadline brings its reminders back
  await call(admin, 'PATCH', `/tasks/${t.id}`, dueIn(26));
  await sleep(1200);
  assert.equal((await reminders(ben)).filter((n) => n.task_id === t.id).length, 2);
});

test('nobody assigned: the creator is reminded; finished tasks are not', async () => {
  const mine = (await call(admin, 'POST', '/tasks', { title: 'Call the bank', ...dueIn(55), due_reminders: [60] })).data;
  const done = (await call(admin, 'POST', '/tasks', { title: 'Already done', status: 'done', ...dueIn(55), due_reminders: [60] })).data;
  await sleep(1200);
  const list = await reminders(admin);
  assert.equal(list.filter((n) => n.task_id === mine.id).length, 1);
  assert.match(list.find((n) => n.task_id === mine.id).message, /due in (5[45] minutes|0\.9 hours|1 hour)/);
  assert.equal(list.filter((n) => n.task_id === done.id).length, 0);
});

test('a date without a time counts as due at 6 pm', async () => {
  const today = new Date().toISOString().slice(0, 10);
  const t = (await call(admin, 'POST', '/tasks', { title: 'End of day', due_date: today, due_reminders: [5] })).data;
  assert.deepEqual(t.due_reminders, [5]);
  // Whether it fires depends on the clock; it must never fire after 18:00 or long before 17:55
  await sleep(800);
  const fired = (await reminders(admin)).some((n) => n.task_id === t.id);
  const mins = new Date().getUTCHours() * 60 + new Date().getUTCMinutes();
  if (fired) assert.ok(mins >= 17 * 60 + 55 && mins < 18 * 60 + 5, 'fired only around 17:55');
});

test('event reminders reach the creator and attendees exactly once', async () => {
  const start = dueIn(14);
  const end = dueIn(74);
  const created = await call(admin, 'POST', '/events', { title: 'Team sync', starts_at: `${start.due_date}T${start.due_time}`, ends_at: `${end.due_date}T${end.due_time}`, attendee_ids: [benId], reminder_minutes: [15] });
  assert.equal(created.status, 201);
  assert.deepEqual(created.data.reminder_minutes, [15]);
  await sleep(1200);
  for (const token of [admin, ben]) {
    const found = (await reminders(token)).filter((n) => n.link === `event:${created.data.id}`);
    assert.equal(found.length, 1);
    assert.match(found[0].message, /Team sync/);
  }
  await sleep(800);
  assert.equal((await reminders(ben)).filter((n) => n.link === `event:${created.data.id}`).length, 1);
  // Shift the original wall times, rather than computing from a clock
  // that can cross a minute while waiting for the first reminder.
  const oneMinuteEarlier = ({ due_date, due_time }) => new Date(Date.parse(`${due_date}T${due_time}:00Z`) - 60_000).toISOString().slice(0,16);
  const moved = oneMinuteEarlier(start), movedEnd = oneMinuteEarlier(end);
  const changed = await call(admin, 'PATCH', `/events/${created.data.id}`, { starts_at: moved, ends_at: movedEnd });
  assert.equal(changed.status, 200);
  await sleep(1200);
  assert.equal((await reminders(ben)).filter((n) => n.link === `event:${created.data.id}`).length, 2, 'moving the event creates a reminder for the new start');
});

test('event reminder settings are validated', async () => {
  const start = dueIn(120), end = dueIn(180);
  const bad = await call(admin, 'POST', '/events', { title: 'Bad reminder', starts_at: `${start.due_date}T${start.due_time}`, ends_at: `${end.due_date}T${end.due_time}`, attendee_ids: [], reminder_minutes: [7] });
  assert.equal(bad.status, 400);
});

test('past events do not create surprise at-start alarms', async () => {
  const start = dueIn(-1), end = dueIn(59);
  const made = await call(admin, 'POST', '/events', { title: 'Already started', starts_at: `${start.due_date}T${start.due_time}`, ends_at: `${end.due_date}T${end.due_time}`, attendee_ids: [], reminder_minutes: [0] });
  assert.equal(made.status, 201);
  await sleep(900);
  assert.equal((await reminders(admin)).filter((n) => n.link === `event:${made.data.id}`).length, 0);
});
