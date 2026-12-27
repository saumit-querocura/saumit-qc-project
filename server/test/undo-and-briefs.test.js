// Undoing "done" on a repeating task, and morning briefs that never pile up.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = 6800 + Math.floor(Math.random() * 150);
const BASE = `http://127.0.0.1:${PORT}/api`;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agram-undo-'));
let server, token, team, me;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const call = async (method, url, body, as = token) => {
  const r = await fetch(BASE + url, { method, headers: { 'Content-Type': 'application/json', ...(as ? { Authorization: `Bearer ${as}` } : {}), ...(team ? { 'X-Team': String(team) } : {}) }, body: body && JSON.stringify(body) });
  return { status: r.status, data: await r.json().catch(() => ({})) };
};
const start = async (env = {}) => {
  server = spawn(process.execPath, ['--no-warnings', 'src/index.js'], { env: { ...process.env, PORT: String(PORT), QC_DATA_DIR: dir, QC_DIGEST: 'off', QC_PUSH: 'off', QC_BACKUPS: 'off', QC_VERIFY_EMAIL: 'off', ...env }, stdio: 'ignore' });
  for (let i = 0; i < 100; i++) { try { if ((await fetch(BASE + '/health')).ok) return; } catch { /* starting */ } await sleep(100); }
  throw new Error('server did not start');
};
const stop = () => new Promise((r) => { server.once('exit', r); server.kill('SIGTERM'); });
const named = async (title) => (await call('GET', '/tasks')).data.filter((t) => t.title === title);

before(async () => {
  await start();
  const reg = await call('POST', '/auth/register', { name: 'Asha', email: 'asha@x.in', password: 'silver kite orange' });
  token = reg.data.token; me = reg.data.user.id;
  team = (await call('POST', '/teams', { name: 'Undo Co', timezone: 'UTC' })).data.team.id;
});
after(async () => { await stop(); fs.rmSync(dir, { recursive: true, force: true }); });

test('undo reopens a repeating task, takes back the next copy and keeps the repeat', async () => {
  const t = (await call('POST', '/tasks', { title: 'Send invoices', due_date: '2030-01-07', recurrence: 'weekly', assignee_ids: [me] })).data;
  const done = (await call('PATCH', `/tasks/${t.id}`, { status: 'done' })).data;
  assert.ok(done.next_task_id);
  assert.equal((await named('Send invoices')).length, 2);
  const back = (await call('PATCH', `/tasks/${t.id}`, { status: 'todo', undo_next: done.next_task_id })).data;
  assert.equal(back.status, 'todo');
  assert.equal(back.recurrence, 'weekly');
  assert.equal(back.completed_at, null);
  assert.deepEqual((await named('Send invoices')).map((x) => x.id), [t.id]);
});

test('undo leaves the next copy alone once someone has used it, and never removes another task', async () => {
  const t = (await call('POST', '/tasks', { title: 'Water plants', due_date: '2030-01-07', recurrence: 'weekly' })).data;
  const next = (await call('PATCH', `/tasks/${t.id}`, { status: 'done' })).data.next_task_id;
  await call('PATCH', `/tasks/${next}`, { priority: 'high' });
  await call('PATCH', `/tasks/${t.id}`, { status: 'todo', undo_next: next });
  assert.equal((await named('Water plants')).length, 2);
  const other = (await call('POST', '/tasks', { title: 'Unrelated' })).data;
  await call('PATCH', `/tasks/${t.id}`, { status: 'done' });
  await call('PATCH', `/tasks/${t.id}`, { status: 'todo', undo_next: other.id });
  assert.equal((await named('Unrelated')).length, 1);
  const plain = (await call('PATCH', `/tasks/${other.id}`, { status: 'done' })).data;
  assert.equal('next_task_id' in plain, false);
});

test('a morning brief replaces the last one, and a person with an empty day gets none', async () => {
  const code = (await call('GET', '/bootstrap')).data.team.invite_code;
  const idle = (await call('POST', '/auth/register', { name: 'Ben', email: 'ben@x.in', password: 'river bright mango', invite_code: code }, null)).data;
  const briefs = async (as) => (await call('GET', '/notifications', undefined, as)).data.filter((n) => n.type === 'digest');
  await stop();
  const files = fs.readdirSync(dir, { recursive: true }).map((f) => path.join(dir, String(f))).filter((f) => f.endsWith('.db'));
  const open = files.map((f) => new DatabaseSync(f));
  const has = (d, name) => d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);
  const teamDb = open.find((d) => has(d, 'notifications') && d.prepare("SELECT 1 FROM tasks WHERE title = 'Send invoices'").get());
  for (const u of [me, idle.user.id]) for (const day of [1, 2, 3]) teamDb.prepare("INSERT INTO notifications (user_id, type, message) VALUES (?, 'digest', ?)").run(u, `Old brief ${day}`);
  for (const [k, v] of [['digest_last_sent', '2000-01-01'], ['digest_hour', '0'], ['digest_weekdays', '0']]) teamDb.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(k, v);
  open.find((d) => has(d, 'teams')).prepare('UPDATE teams SET next_digest_at = 0').run();
  open.forEach((d) => d.close());
  await start({ QC_DIGEST: 'on' });
  await sleep(500);
  const mine = await briefs(token);
  assert.equal(mine.length, 1);
  assert.match(mine[0].message, /^Good morning! .*on your plan/);
  assert.equal((await briefs(idle.token)).length, 0);
});
