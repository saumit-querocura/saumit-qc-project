import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

test('weekly capacity counts actual open assignments, keeps unknowns distinct and enforces roles and plans', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'agram-capacity-'));
  const port = 24500 + Math.floor(Math.random() * 1500);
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
  const owner = await register('owner');
  const a = await workspace(owner.token, 'Planning');
  const b = await workspace(owner.token, 'Different workspace');
  const invite = (await req('GET', '/bootstrap', owner.token, a)).team.invite_code;
  const member = await register('member', invite);
  const lead = await register('lead', invite);
  const outsider = await register('outsider');
  await req('PATCH', `/users/${lead.user.id}`, owner.token, a, { role: 'manager' });
  const load = (who, team, week, status = 200) => req('GET', '/workload-capacity' + (week ? '?week_of=' + week : ''), who.token, team, undefined, status);
  const update = (who, team, user, week, hours, status = 200) => req('PUT', '/workload-capacity/' + user.id, who.token, team,
    { week_of: week, capacity_hours: hours }, status);
  const selected = '2026-12-07', next = '2026-12-14';
  assert.equal((await load(owner, a, selected, 403)).reason, 'plan_required');
  op('workspace', a.uid, 'teams');
  assert.equal((await load(owner, a, selected, 403)).reason, 'plan_required');
  assert.equal((await update(owner, a, owner.user, selected, 20, 403)).reason, 'plan_required');
  op('workspace', a.uid, 'teams-pro');
  op('workspace', b.uid, 'business');
  assert.equal((await load(outsider, a, selected, 403)).reason, 'not_member');
  assert.equal((await update(outsider, a, owner.user, selected, 20, 403)).reason, 'not_member');
  assert.equal((await load(owner, a)).week_of, (await load(owner, a)).current_week);
  await load(owner, a, '2026-12-08', 400);
  await load(owner, a, '2026-02-30', 400);
  assert.equal((await load(member, a, selected)).can_edit, false);
  await update(member, a, member.user, selected, 3, 403);
  await update(lead, a, outsider.user, selected, 3, 404);
  await update(lead, a, member.user, selected, '3', 400);
  await update(lead, a, member.user, selected, -3, 400);
  assert.equal((await update(lead, a, member.user, selected, 3.5)).capacity_hours, 3.5);
  await update(owner, a, owner.user, selected, 0);
  await update(owner, b, owner.user, selected, 42);

  const task = (body) => req('POST', '/tasks', owner.token, a, body, 201);
  const shared = await task({ title: 'Shared', assignee_ids: [owner.user.id, member.user.id],
    start_date: '2026-12-02', due_date: '2026-12-07', estimate_hours: 12 });
  await task({ title: 'Unknown', assignee_ids: [owner.user.id], due_date: '2026-12-13' });
  await task({ title: 'Explicit zero', assignee_ids: [owner.user.id], due_date: '2026-12-13', estimate_hours: 0 });
  await task({ title: 'Starting only', assignee_ids: [owner.user.id], start_date: '2026-12-11', estimate_hours: 1.25 });
  const undated = await task({ title: 'Undated', assignee_ids: [owner.user.id, member.user.id], estimate_hours: 100 });
  await task({ title: 'Unassigned', due_date: '2026-12-10', estimate_hours: 55 });
  await task({ title: 'Completed', status: 'done', assignee_ids: [owner.user.id], due_date: '2026-12-08', estimate_hours: 36 });
  await task({ title: 'Subtask', parent_id: shared.id, assignee_ids: [owner.user.id], due_date: '2026-12-11', estimate_hours: 25 });
  await task({ title: 'Next week', assignee_ids: [owner.user.id], due_date: next, estimate_hours: 18 });
  const archived = await task({ title: 'Archived', assignee_ids: [owner.user.id], due_date: '2026-12-13', estimate_hours: 40 });
  sql = new DatabaseSync(join(dir, 'teams', a.id + '.db'));
  sql.exec('PRAGMA busy_timeout=5000');
  sql.prepare('UPDATE tasks SET archived_at = ? WHERE id = ?').run('2026-12-01', archived.id);
  sql.prepare("UPDATE task_assignees SET state = 'accepted' WHERE task_id = ? AND user_id = ?").run(shared.id, member.user.id);
  sql.prepare("UPDATE task_assignees SET state = 'accepted' WHERE task_id = ? AND user_id = ?").run(undated.id, member.user.id);
  sql.prepare("INSERT INTO task_assignees (task_id, user_id, state) VALUES (?, ?, 'pending')").run(shared.id, lead.user.id);
  const read = await load(member, a, selected);
  const byId = (x, who = owner) => x.people.find((p) => p.user_id === who.user.id);
  assert.equal(read.unassigned_tasks, 1);
  assert.equal(read.unscheduled_tasks, 1);
  assert.equal(read.week_end, '2026-12-13');
  assert.equal(read.next_week, next);
  assert.deepEqual(byId(read), {
    user_id: owner.user.id, name: 'owner', capacity_hours: 0, allocated_hours: 7.25,
    scheduled_tasks: 4, unestimated_tasks: 1, unscheduled_tasks: 1,
  });
  assert.equal(byId(read, member).capacity_hours, 3.5);
  assert.equal(byId(read, member).allocated_hours, 6);
  assert.equal(byId(read, lead).allocated_hours, 0);
  assert.equal(byId(read, lead).capacity_hours, null);
  const separate = byId(await load(owner, b, selected));
  assert.equal(separate.allocated_hours, 0);
  assert.equal(separate.capacity_hours, 42);
  const upcoming = byId(await load(owner, a, next));
  assert.equal(upcoming.capacity_hours, null);
  assert.equal(upcoming.allocated_hours, 18);
  assert.equal((await update(lead, a, member.user, selected, null)).capacity_hours, null);
  assert.equal(byId(await load(owner, a, selected), member).capacity_hours, null);
  op('workspace', a.uid, 'enterprise');
  assert.equal((await load(owner, a, selected)).can_edit, true);
  op('workspace', a.uid, 'teams');
  assert.equal((await load(owner, a, selected, 403)).reason, 'plan_required');
});
