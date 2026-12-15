import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

test('custom recurrence is entitlement-gated, preserves schedule and pauses without a next copy', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'agram-repeat-'));
  const port = 22500 + Math.floor(Math.random() * 1500);
  const base = `http://127.0.0.1:${port}`;
  const env = { ...process.env, QC_DATA_DIR: dir, PORT: String(port), QC_VERIFY_EMAIL: 'off',
    QC_PUSH: 'off', QC_DIGEST: 'off', QC_BACKUPS: 'off', QC_MAIL_TEST_LOG: join(dir, 'outbox') };
  const app = spawn(process.execPath, ['--no-warnings', 'src/index.js'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = '';
  app.stderr.on('data', x => { stderr += x; });
  app.stdout.resume();
  const databases = [];
  t.after(async () => {
    for (const database of databases) database.close();
    if (app.exitCode == null && app.signalCode == null) {
      await new Promise(resolve => { app.once('exit', resolve); app.kill(); });
    }
    rmSync(dir, { recursive: true, force: true });
  });
  let up = false;
  for (let i = 0; i < 75; i++) {
    if (app.exitCode != null) break;
    try { if ((await fetch(base + '/api/health')).ok) { up = true; break; } } catch { /* initializing */ }
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.ok(up, 'server starts: ' + stderr);
  const req = async (method, path, token, team, body, status = 200) => {
    const res = await fetch(base + '/api' + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }),
        ...(team && { 'X-Team': String(team.id || team) }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await res.text();
    assert.equal(res.status, status, `${method} ${path}: ${text}`);
    return res.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text;
  };
  const register = (name, code) => req('POST', '/auth/register', null, null, {
    name, email: `${name}@example.test`, password: 'lantern blossom cedar', ...(code && { invite_code: code }),
  }, 201);
  const workspace = async (token, name) => (await req('POST', '/teams', token, null, { name }, 201)).team;

  const owner = await register('owner');
  const workspaceTeam = await workspace(owner.token, 'Team workspace');
  const personal = (await req('POST', '/teams/personal', owner.token, null, { timezone: 'Asia/Kolkata' }, 201)).team;
  const accounts = new DatabaseSync(join(dir, 'accounts.db'));
  const workspaceDb = new DatabaseSync(join(dir, 'teams', workspaceTeam.id + '.db'));
  // Wait for the server's own writes like the server does, instead of failing at once with "database is locked".
  for (const database of [accounts, workspaceDb]) database.exec('PRAGMA busy_timeout = 5000;');
  databases.push(accounts, workspaceDb);
  // The server may hold a write lock for a moment; wait for it instead of failing.
  for (const db of [accounts, workspaceDb]) db.exec('PRAGMA busy_timeout=5000');
  const setPersonal = plan => accounts.prepare(`INSERT INTO account_plans(user_id, plan, updated_at) VALUES(?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(user_id) DO UPDATE SET plan=excluded.plan`).run(owner.user.id, plan);
  const teamPlan = plan => workspaceDb.prepare(`INSERT INTO workspace_plan(singleton, plan) VALUES(1, ?)
    ON CONFLICT(singleton) DO UPDATE SET plan=excluded.plan`).run(plan);
  const create = (body, scope = personal, status = 201) => req('POST', '/tasks', owner.token, scope, { title: 'Repeat me', ...body }, status);
  const patch = (id, body, status = 200, scope = personal) => req('PATCH', '/tasks/' + id, owner.token, scope, body, status);
  const all = (scope = personal) => req('GET', '/tasks', owner.token, scope);
  const assertCap = async (expected, scope = personal) => assert.equal(
    (await req('GET', '/bootstrap', owner.token, scope)).workspace_plan.capabilities.advanced_repeat, expected);

  await assertCap(false);
  await create({ repeat_weeks: 2 }, personal, 403);
  const weekly = await create({ title: 'Basic weekly', recurrence: 'weekly', due_date: '2030-01-05' });
  await patch(weekly.id, { repeat_weeks: 2 }, 403);
  await patch(weekly.id, { status: 'done' });
  assert.equal((await all()).find(t => t.title === weekly.title && t.id !== weekly.id).due_date, '2030-01-12');

  setPersonal('personal');
  await assertCap(true);
  for (const invalid of [1, 53, '2', true, 2.5, { weeks: 2 }]) {
    await create({ repeat_weeks: invalid }, personal, 400);
  }
  await create({ recurrence: 'weekly', repeat_weeks: 2 }, personal, 400);
  await create({ repeat_weeks: 2, due_date: '2027-02-29' }, personal, 400);
  await create({ repeat_weeks: 52, due_date: '9999-12-30' }, personal, 400);
  const custom = await create({
    title: 'Leap-day interval', repeat_weeks: 2, start_date: '2028-02-27', due_date: '2028-02-29',
    start_time: '08:15', due_time: '10:45', due_reminders: [60, 5], assignee_ids: [owner.user.id],
  });
  assert.equal(custom.recurrence, null);
  await patch(custom.id, { start_date: '2028-03-01' }, 400);
  await patch(custom.id, { status: 'done' });
  await patch(custom.id, { status: 'done' });
  await patch(custom.id, { status: 'todo' });
  await patch(custom.id, { status: 'done' });
  const chain = (await all()).filter(t => t.title === custom.title);
  assert.equal(chain.length, 2, 'one completion creates at most one occurrence even across reopening');
  const next = chain.find(t => t.id !== custom.id);
  assert.deepEqual(
    [next.status, next.repeat_weeks, next.start_date, next.due_date, next.start_time, next.due_time, next.due_reminders, next.assignee_ids],
    ['todo', 2, '2028-03-12', '2028-03-14', '08:15', '10:45', [60, 5], [owner.user.id]],
  );
  assert.equal(chain.find(t => t.id === custom.id).repeat_weeks, null);

  const preDowngrade = await create({ title: 'Later interval', due_date: '2030-01-05' });
  const scheduled = await patch(preDowngrade.id, { repeat_weeks: 4 });
  assert.equal(scheduled.repeat_weeks, 4);
  setPersonal('free');
  await assertCap(false);
  await req('POST','/tasks/bulk',owner.token,personal,{ ids: [scheduled.id], changes: { repeat_weeks: 2 } },403);
  const paused = await patch(scheduled.id, { status: 'done' });
  assert.equal(paused.repeat_weeks, 4);
  const detail = await req('GET', '/tasks/' + paused.id, owner.token, personal);
  assert.deepEqual(detail.activity.find(a => a.type === 'repeat_paused').data, { reason: 'plan', weeks: 4 });
  assert.equal((await all()).filter(x => x.title === paused.title).length, 1);

  accounts.prepare(`INSERT INTO student_verifications(user_id,status,submitted_at,verified_until)
    VALUES (?, 'approved', '2025-01-01', '2099-01-01')`).run(owner.user.id);
  await assertCap(true);
  assert.equal((await all()).filter(x => x.title === paused.title).length, 1, 'upgrade does not backfill');
  await patch(paused.id, { status: 'todo' });
  await patch(paused.id, { status: 'done' });
  assert.equal((await all()).find(t => t.title === paused.title && t.id !== paused.id).due_date, '2030-02-02');
  accounts.prepare("UPDATE student_verifications SET verified_until='2025-01-01' WHERE user_id=?").run(owner.user.id);
  await assertCap(false);
  await create({ repeat_weeks: 2 }, personal, 403);

  await assertCap(false, workspaceTeam);
  await create({ repeat_weeks: 2 }, workspaceTeam, 403);
  teamPlan('teams');
  await assertCap(true, workspaceTeam);
  const workspaceTask = await create({ start_date: '2030-12-29', repeat_weeks: 2, title: 'Year crossing' }, workspaceTeam);
  await req('POST','/tasks/bulk',owner.token,workspaceTeam,{ ids: [workspaceTask.id], changes: { status: 'done' } });
  assert.equal((await all(workspaceTeam)).find(t => t.id !== workspaceTask.id).start_date, '2031-01-12');
  teamPlan('teams-pro');
  await assertCap(true, workspaceTeam);
  const removed = await create({ repeat_weeks: 2 }, workspaceTeam);
  teamPlan(null);
  await assertCap(false, workspaceTeam);
  const basic = await patch(removed.id, { recurrence: 'daily', due_date: '2030-02-22' }, 200, workspaceTeam);
  assert.equal(basic.repeat_weeks, null);
  assert.equal(basic.recurrence, 'daily');
});
