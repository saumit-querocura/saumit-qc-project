import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

test('custom fields are tiered, permission-scoped, typed and non-destructive', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'agram-fields-'));
  const port = 13500 + Math.floor(Math.random() * 1500);
  const base = `http://127.0.0.1:${port}`;
  const env = { ...process.env, QC_DATA_DIR: dir, PORT: String(port), QC_VERIFY_EMAIL: 'off',
    QC_PUSH: 'off', QC_DIGEST: 'off', QC_BACKUPS: 'off', QC_MAIL_TEST_LOG: join(dir, 'outbox') };
  const app = spawn(process.execPath, ['--no-warnings', 'src/index.js'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = '';
  app.stderr.on('data', x => { stderr += x; });
  app.stdout.resume();
  let sql;
  t.after(async () => {
    sql?.close();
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
  const op = (...args) => JSON.parse(execFileSync(process.execPath, ['--no-warnings', 'src/plan-operator.js', ...args], { env, encoding: 'utf8' }));
  const task = (who, team, body) => req('POST', '/tasks', who.token, team, body, 201);
  const patch = (who, team, id, body) => req('PATCH', `/tasks/${id}`, who.token, team, body);
  const definitions = '/task-fields/definitions';
  const owner = await register('owner');
  const team = await workspace(owner.token, 'Operations');
  const other = await workspace(owner.token, 'Finance');
  const { team: bootstrapTeam } = await req('GET', '/bootstrap', owner.token, team);
  const member = await register('member', bootstrapTeam.invite_code);
  const lead = await register('lead', bootstrapTeam.invite_code);
  const unrelated = await register('unrelated', bootstrapTeam.invite_code);
  const outsider = await register('outsider');
  await req('PATCH', `/users/${lead.user.id}`, owner.token, team, { role: 'manager' });

  const provision = (team, plan) => op('workspace', team.uid, plan);
  const list = (who, team, status = 200) => req('GET', definitions, who.token, team, undefined, status);
  const add = (who, team, body, status = 201) => req('POST', definitions, who.token, team, body, status);
  const change = (who, team, field, body, status = 200) => req('PATCH', definitions + '/' + field.id, who.token, team, body, status);
  const values = (who, team, task, status = 200) => req('GET', `/task-fields/tasks/${task.id}`, who.token, team, undefined, status);
  const save = (who, team, task, field, value, status = 200) => req('PUT', `/task-fields/tasks/${task.id}/${field.id}`, who.token, team, { value }, status);

  assert.equal((await list(owner, team, 403)).reason, 'plan_required');
  provision(team, 'teams');
  assert.equal((await list(owner, team, 403)).reason, 'plan_required');
  provision(team, 'teams-pro');
  provision(other, 'enterprise');
  assert.equal((await req('GET', '/bootstrap', owner.token, team)).workspace_plan.capabilities.custom_task_fields, true);
  assert.equal((await list(outsider, team, 403)).reason, 'not_member');
  assert.equal(await list(member, team).then(v => v.length), 0);
  await add(member, team, { name: 'Restricted', type: 'text' }, 403);
  await add(lead, team, { name: 'Restricted', type: 'text' }, 403);

  const note = await add(owner, team, { name: 'Client note', type: 'text' });
  const cost = await add(owner, team, { name: 'Cost', type: 'number' });
  const due = await add(owner, team, { name: 'Review date', type: 'date' });
  const done = await add(owner, team, { name: 'Signed off', type: 'checkbox' });
  const phase = await add(owner, team, { name: 'Phase', type: 'select', options: ['Draft', 'Filed'] });
  await add(owner, team, { name: 'phase', type: 'text' }, 409);
  await add(owner, team, { name: 'Invalid dropdown', type: 'select', options: ['Same ', 'same'] }, 400);
  await change(member, team, phase, { archived: true }, 403);
  await change(owner, team, phase, { type: 'text' }, 400);
  await change(owner, team, phase, { options: ['Filed'] }, 400);
  assert.deepEqual((await change(owner, team, phase, { options: ['Filed', 'Draft', 'Reviewed'] })).options, ['Filed', 'Draft', 'Reviewed']);

  const one = await task(owner, team, { title: 'Team task', assignee_ids: [member.user.id] });
  const two = await task(owner, other, { title: 'Other workspace task' });
  assert.equal(one.id, two.id, 'the test covers a real cross-workspace ID collision');
  assert.equal((await values(unrelated, team, one)).can_edit, false);
  await save(unrelated, team, one, note, 'Unauthorized', 403);
  await save(outsider, team, one, note, 'Not a member', 403);
  await save(owner, other, two, note, 'Cross-tenant write', 404);
  assert.deepEqual((await values(owner, other, two)).values, {});
  await values(owner, team, { id: '1x' }, 404);

  await save(member, team, one, note, 'Review contract');
  await save(lead, team, one, cost, 0);
  await save(member, team, one, due, '2028-02-29');
  await save(member, team, one, done, false);
  await save(member, team, one, phase, 'Reviewed');
  await save(member, team, one, due, '2026-02-29', 400);
  await save(member, team, one, done, 'false', 400);
  await save(member, team, one, phase, 'Unknown', 400);
  await save(member, team, one, cost, '0', 400);
  await save(member, team, one, note, 'x'.repeat(2001), 400);
  const persisted = { [note.id]: 'Review contract', [cost.id]: 0, [due.id]: '2028-02-29', [done.id]: false, [phase.id]: 'Reviewed' };
  assert.deepEqual((await values(member, team, one)).values, persisted);

  await change(owner, team, done, { archived: true });
  await save(member, team, one, done, null, 409);
  assert.equal((await values(member, team, one)).values[done.id], false);
  provision(team, 'teams');
  await values(member, team, one, 403);
  await save(member, team, one, done, null, 403);
  await change(owner, team, done, { archived: false }, 403);
  provision(team, 'business');
  assert.deepEqual((await values(member, team, one)).values, persisted);
  await change(owner, team, done, { archived: false });
  await save(member, team, one, done, null);
  assert.equal(Object.hasOwn((await values(member, team, one)).values, done.id), false);
  await patch(owner, team, one.id, { archived_at: true });
  await save(owner, team, one, cost, 21, 403);
  await req('DELETE', `/tasks/${one.id}`, owner.token, team);
  await values(owner, team, one, 404);

  sql = new DatabaseSync(join(dir, 'teams', `${team.id}.db`));
  assert.equal(sql.prepare('SELECT count(*) n FROM task_custom_values WHERE task_id = ?').get(one.id).n, 0);
});
