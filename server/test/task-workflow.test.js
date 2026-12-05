import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

test('workspace workflow rules run once on real transitions and pause on downgrade', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'agram-workflows-'));
  const port = 20000 + Math.floor(Math.random() * 1500);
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
  const member = await register('member');
  const team = await workspace(owner.token, 'Production team');
  const other = await workspace(owner.token, 'Other team');
  const personal = (await req('POST', '/teams/personal', owner.token, null, {}, 201)).team;
  const boot = await req('GET', '/bootstrap', owner.token, team);
  await req('POST', '/teams/join', member.token, null, { code: boot.team.invite_code });
  const teamDb = new DatabaseSync(join(dir, 'teams', team.id + '.db'));
  databases.push(teamDb);
  const setPlan = plan => teamDb.prepare(`INSERT INTO workspace_plan (singleton, plan) VALUES (1, ?)
    ON CONFLICT(singleton) DO UPDATE SET plan=excluded.plan`).run(plan);
  const rule = '/task-workflows/review';
  const label = await req('POST', '/labels', owner.token, team, { name: 'Needs review' }, 201);
  const manual = await req('POST', '/labels', owner.token, team, { name: 'Keep this' }, 201);
  const config = { enabled: true, priority: 'high', label_id: label.id };
  await req('PUT', rule, owner.token, team, config, 403);
  await req('GET', '/task-workflows', owner.token, personal, undefined, 403);
  setPlan('teams-pro');
  await req('GET', '/task-workflows', member.token, team, undefined, 403);
  await req('PUT', rule, member.token, team, config, 403);
  await req('PUT', rule, owner.token, other, config, 403);
  await req('PUT', rule, owner.token, team, { ...config, label_id: 500 }, 400);
  await req('PUT', rule, owner.token, team, { ...config, priority: 'invalid' }, 400);
  await req('PUT', rule, owner.token, team, { ...config, priority: null, label_id: null }, 400);
  await req('PUT', '/task-workflows/invalid', owner.token, team, config, 400);
  await req('PUT', rule, owner.token, team, config);

  const task = (title, fields = {}, scope = team) => req('POST', '/tasks', owner.token, scope, { title, ...fields }, 201);
  const audit = async id => (await req('GET', '/tasks/' + id, owner.token, team)).activity.filter(x => x.type === 'workflow_rule');
  const alreadyReview = await task('Starts in review', { status: 'review' });
  assert.equal(alreadyReview.priority, 'medium');
  const noMove = await req('PATCH', '/tasks/' + alreadyReview.id, owner.token, team, { status: 'review' });
  assert.equal(noMove.priority, 'medium');
  assert.equal((await audit(noMove.id)).length, 0);
  const todo = await task('Move me', { label_ids: [manual.id] });
  const moved = await req('PATCH', '/tasks/' + todo.id, member.token, team, { status: 'review' });
  assert.equal(moved.status, 'review');
  assert.equal(moved.priority, 'high');
  assert.deepEqual(moved.label_ids.sort(), [label.id, manual.id].sort());
  assert.deepEqual((await audit(moved.id)).map(x => x.data), [{ status: 'review', priority: { from: 'medium', to: 'high' }, label: label.name }]);
  const edit = await req('PATCH', '/tasks/' + todo.id, member.token, team, { status: 'review', priority: 'urgent' });
  assert.equal(edit.priority, 'urgent');
  assert.equal((await audit(moved.id)).length, 1);
  const archived = await task('Archived');
  const archivedMove = await req('PATCH', '/tasks/' + archived.id, owner.token, team, { status: 'review', archived_at: true });
  assert.equal(archivedMove.priority, 'medium');
  const separate = await task('Unrelated workspace', {}, other);
  assert.equal((await req('PATCH', '/tasks/' + separate.id, owner.token, other, { status: 'review' })).priority, 'medium');

  setPlan('teams');
  const paused = await task('Paused');
  assert.equal((await req('PATCH', '/tasks/' + paused.id, owner.token, team, { status: 'review' })).priority, 'medium');
  assert.deepEqual(await req('GET', '/task-workflows', owner.token, team), { enabled: false, rules: [{ status: 'review', ...config }] });
  await req('PUT', rule, owner.token, team, { ...config, enabled: false }, 403);

  setPlan('business');
  const resumed = await task('Resumed');
  const bulk = await req('POST', '/tasks/bulk', owner.token, team, { ids: [resumed.id], changes: { status: 'review' } });
  assert.equal(bulk[0].priority, 'high');
  assert.equal((await audit(paused.id)).length, 0, 'no retroactive workflow on upgrade');
  await req('PUT', rule, owner.token, team, { ...config, enabled: false });
  const off = await task('Switched off');
  assert.equal((await req('PATCH', '/tasks/' + off.id, owner.token, team, { status: 'review' })).priority, 'medium');
  await req('PUT', rule, owner.token, team, config);
  await req('PUT', '/task-workflows/done', owner.token, team, config);
  const recurring = await task('Recurring checklist', { recurrence: 'weekly', due_date: '2030-01-08' });
  const done = await req('PATCH', '/tasks/' + recurring.id, owner.token, team, { status: 'done' });
  assert.equal(done.priority, 'high');
  const copy = teamDb.prepare("SELECT priority FROM tasks WHERE title = ? AND id <> ?").get(recurring.title, recurring.id);
  assert.equal(copy.priority, 'medium', 'rule does not change the next recurring task');
  await req('DELETE', '/labels/' + label.id, owner.token, team);
  assert.deepEqual((await req('GET', '/task-workflows', owner.token, team)).rules, ['done', 'review'].map(status => ({ status, ...config, label_id: null })));
});
