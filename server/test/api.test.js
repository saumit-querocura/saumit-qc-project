// End-to-end API tests: starts a real server on a temporary database.
//   npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = 4600 + Math.floor(Math.random() * 300);
const BASE = `http://127.0.0.1:${PORT}/api`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xfactor-test-'));
let server;
const tokens = {};
const ids = {};

async function call(who, method, url, body) {
  const res = await fetch(BASE + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(who && tokens[who] ? { Authorization: `Bearer ${tokens[who]}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

before(async () => {
  server = spawn(process.execPath, ['--no-warnings', 'src/index.js'], {
    env: { ...process.env, PORT: String(PORT), QC_DATA_DIR: dataDir, QC_DIGEST: 'off', QC_BACKUPS: 'off' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  server.stderr.on('data', (d) => (log += d));
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(BASE + '/health')).ok) return; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server did not start: ' + log);
});

after(() => {
  server?.kill('SIGTERM');
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('first account becomes admin; others need the invite code', async () => {
  const a = await call(null, 'POST', '/auth/register', { name: 'Ada Admin', email: 'ada@x.com', password: 'password1' });
  assert.equal(a.status, 201);
  assert.equal(a.data.user.role, 'admin');
  tokens.ada = a.data.token;
  ids.ada = a.data.user.id;

  const boot = await call('ada', 'GET', '/bootstrap');
  const code = boot.data.team.invite_code;
  assert.ok(code);

  const wrong = await call(null, 'POST', '/auth/register', { name: 'Ben', email: 'ben@x.com', password: 'password1', invite_code: 'NOPE' });
  assert.equal(wrong.status, 403);

  for (const [key, name] of [['ben', 'Ben Builder'], ['cy', 'Cy Carer']]) {
    const r = await call(null, 'POST', '/auth/register', { name, email: `${key}@x.com`, password: 'password1', invite_code: code });
    assert.equal(r.status, 201);
    assert.equal(r.data.user.role, 'member');
    tokens[key] = r.data.token;
    ids[key] = r.data.user.id;
  }
  const dup = await call(null, 'POST', '/auth/register', { name: 'Ben again', email: 'BEN@x.com', password: 'password1', invite_code: code });
  assert.equal(dup.status, 409);
});

test('requests without a valid session are rejected', async () => {
  assert.equal((await call(null, 'GET', '/tasks')).status, 401);
  const bad = await fetch(BASE + '/tasks', { headers: { Authorization: 'Bearer garbage' } });
  assert.equal(bad.status, 401);
});

test('assigning someone else creates a pending assignment and notifies them', async () => {
  const t = await call('ada', 'POST', '/tasks', { title: 'Prepare clinic report', assignee_ids: [ids.ben], assign_note: 'Use the Q4 numbers please' });
  assert.equal(t.status, 201);
  ids.report = t.data.id;
  assert.deepEqual(t.data.assignee_ids, [ids.ben]);
  assert.equal(t.data.assignments[0].state, 'pending');
  assert.equal(t.data.assignments[0].assigned_by, ids.ada);

  const notes = await call('ben', 'GET', '/notifications');
  assert.ok(notes.data.some((n) => n.type === 'assigned' && n.task_id === ids.report));
  const detail = await call('ben', 'GET', `/tasks/${ids.report}`);
  assert.ok(detail.data.comments.some((c) => c.body.includes('Use the Q4 numbers')), 'hand-over note posted as a comment');
});

test('self-assignment is accepted automatically', async () => {
  const t = await call('cy', 'POST', '/tasks', { title: 'My own thing', assignee_ids: [ids.cy] });
  assert.equal(t.data.assignments[0].state, 'accepted');
});

test('assignee can accept; assigner is told', async () => {
  const r = await call('ben', 'POST', `/tasks/${ids.report}/accept`);
  assert.equal(r.status, 200);
  assert.equal(r.data.assignments.find((a) => a.user_id === ids.ben).state, 'accepted');
  const notes = await call('ada', 'GET', '/notifications');
  assert.ok(notes.data.some((n) => n.type === 'accepted' && n.task_id === ids.report));
  assert.equal((await call('cy', 'POST', `/tasks/${ids.report}/accept`)).status, 404, 'only assignees can accept');
});

test('declining needs a reason, removes the assignment and tells the assigner', async () => {
  const t = await call('ada', 'POST', '/tasks', { title: 'Weekend shift cover', assignee_ids: [ids.cy] });
  assert.equal((await call('cy', 'POST', `/tasks/${t.data.id}/decline`, {})).status, 400);
  const r = await call('cy', 'POST', `/tasks/${t.data.id}/decline`, { reason: 'On leave that week' });
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.assignee_ids, []);
  const notes = await call('ada', 'GET', '/notifications');
  assert.ok(notes.data.some((n) => n.type === 'declined' && n.message.includes('On leave')));
});

test('nudge notifies assignees and is limited to once an hour', async () => {
  const first = await call('ada', 'POST', `/tasks/${ids.report}/nudge`, {});
  assert.equal(first.status, 200);
  assert.equal(first.data.nudged, 1);
  assert.equal((await call('ada', 'POST', `/tasks/${ids.report}/nudge`, {})).status, 429);
  const notes = await call('ben', 'GET', '/notifications');
  assert.ok(notes.data.some((n) => n.type === 'nudge'));
});

test('retrying a create with the same client_key never duplicates', async () => {
  const body = { title: 'Idempotent task', client_key: 'abc-123' };
  const a = await call('ben', 'POST', '/tasks', body);
  const b = await call('ben', 'POST', '/tasks', body);
  assert.equal(a.status, 201);
  assert.equal(b.status, 200);
  assert.equal(a.data.id, b.data.id);
  const all = await call('ben', 'GET', '/tasks?q=Idempotent');
  assert.equal(all.data.length, 1);
});

test('dependencies block completion and reject cycles', async () => {
  const a = await call('ada', 'POST', '/tasks', { title: 'Step A' });
  const b = await call('ada', 'POST', '/tasks', { title: 'Step B' });
  assert.equal((await call('ada', 'POST', `/tasks/${b.data.id}/dependencies`, { blocked_by_id: a.data.id })).status, 201);
  assert.equal((await call('ada', 'POST', `/tasks/${a.data.id}/dependencies`, { blocked_by_id: b.data.id })).status, 409);
  assert.equal((await call('ada', 'PATCH', `/tasks/${b.data.id}`, { status: 'done' })).status, 409);
  assert.equal((await call('ada', 'PATCH', `/tasks/${a.data.id}`, { status: 'done' })).status, 200);
  assert.equal((await call('ada', 'PATCH', `/tasks/${b.data.id}`, { status: 'done' })).status, 200);
});

test('completing a repeating task creates the next one', async () => {
  const t = await call('ada', 'POST', '/tasks', { title: 'Weekly sync', due_date: '2030-01-07', recurrence: 'weekly', assignee_ids: [ids.ada] });
  await call('ada', 'PATCH', `/tasks/${t.data.id}`, { status: 'done' });
  const list = await call('ada', 'GET', '/tasks?q=Weekly%20sync');
  const next = list.data.find((x) => x.status === 'todo');
  assert.ok(next);
  assert.equal(next.due_date, '2030-01-14');
  assert.deepEqual(next.assignee_ids, [ids.ada]);
});

test('validation and permissions', async () => {
  assert.equal((await call('ben', 'POST', '/tasks', { title: '   ' })).status, 400);
  assert.equal((await call('ben', 'POST', '/tasks', { title: 'x', priority: 'mega' })).status, 400);
  assert.equal((await call('ben', 'POST', '/tasks', { title: 'x', due_date: 'tomorrow' })).status, 400);
  assert.equal((await call('ben', 'DELETE', `/tasks/${ids.report}`)).status, 403, 'members cannot delete others’ tasks');
  assert.equal((await call('ben', 'POST', '/projects', { name: 'Nope' })).status, 403);
  assert.equal((await call('ben', 'GET', '/admin/status')).status, 403);
  const raw = await fetch(BASE + '/tasks', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokens.ben}` }, body: '{bad json' });
  assert.equal(raw.status, 400);
});

test('summaries, digest and standup are generated', async () => {
  const s = await call('ada', 'GET', `/tasks/${ids.report}/summary`);
  assert.equal(s.status, 200);
  assert.ok(s.data.lines.length > 0);
  const d = await call('ada', 'GET', '/digest?period=7d');
  assert.equal(d.status, 200);
  assert.ok(d.data.summary.length > 0);
  const su = await call('ben', 'GET', '/digest/standup');
  assert.match(su.data.text, /Today:/);
});

test('admin can take a backup and the database passes its integrity check', async () => {
  const b = await call('ada', 'POST', '/admin/backup');
  assert.equal(b.status, 200);
  assert.ok(b.data.backups.length >= 1);
  const st = await call('ada', 'GET', '/admin/status');
  assert.equal(st.data.integrity_ok, true);
});

test('test notification reaches the user', async () => {
  await call('cy', 'POST', '/notifications/test');
  const n = await call('cy', 'GET', '/notifications');
  assert.ok(n.data.some((x) => x.type === 'test'));
});

test('profile photo: valid images are saved, other content is refused', async () => {
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const ok = await call('ben', 'PATCH', '/me', { avatar: png });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.avatar, png);
  assert.equal((await call('ben', 'PATCH', '/me', { avatar: 'data:text/html;base64,PHNjcmlwdD4=' })).status, 400);
  assert.equal((await call('ben', 'PATCH', '/me', { avatar: 'javascript:alert(1)' })).status, 400);
  const cleared = await call('ben', 'PATCH', '/me', { avatar: null });
  assert.equal(cleared.data.avatar, null);
});
