import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

test('personal spaces are owner-only, idempotent, and separate from existing teams', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'agram-plans-'));
  const port = 13500 + Math.floor(Math.random() * 1500);
  const base = `http://127.0.0.1:${port}`;
  const env = { ...process.env, QC_DATA_DIR: dir, PORT: String(port), QC_VERIFY_EMAIL: 'off',
    QC_PUSH: 'off', QC_DIGEST: 'off', QC_BACKUPS: 'off', QC_MAIL_TEST_LOG: join(dir, 'outbox') };
  const app = spawn(process.execPath, ['--no-warnings', 'src/index.js'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = '';
  app.stderr.on('data', x => { stderr += x; });
  app.stdout.resume();
  let accounts;
  t.after(async () => {
    accounts?.close();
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
  const outsider = await register('outsider');
  const shared = await workspace(owner.token, 'Existing team');
  const { team: space } = await req('POST', '/teams/personal', owner.token, null, { timezone: 'UTC' }, 201);
  assert.equal(space.kind, 'personal');
  assert.equal(space.members, 1);
  assert.equal((await req('POST', '/teams/personal', owner.token)).team.id, space.id);
  const ownerBootstrap = await req('GET', '/bootstrap', owner.token, space);
  assert.equal(ownerBootstrap.team.invite_code, undefined);
  assert.equal(ownerBootstrap.workspace_plan.kind, 'personal');
  assert.equal(ownerBootstrap.workspace_plan.plan, 'free');
  assert.equal(ownerBootstrap.workspace_plan.capabilities.journey, true);
  assert.equal(ownerBootstrap.users.length, 1);
  assert.equal((await req('PATCH', '/team', owner.token, space, { name: 'My space', kind: 'team' })).kind, 'personal');
  await req('PATCH', '/team', owner.token, space, { regenerate_invite: true }, 403);

  // Verify private codes cannot be previewed or redeemed, regardless of how a client got one.
  accounts = new DatabaseSync(join(dir, 'accounts.db'));
  const { invite_code: privateCode } = accounts.prepare('SELECT invite_code FROM teams WHERE id = ?').get(space.id);
  assert.throws(() => accounts.prepare('INSERT INTO memberships (team_id, user_id) VALUES (?, ?)').run(space.id, outsider.user.id), /owner-only/);
  await req('GET', '/invites/' + privateCode, null, null, undefined, 404);
  await req('POST', '/teams/join', outsider.token, null, { code: privateCode }, 404);
  await req('POST', '/auth/register', null, null, {
    name: 'Invitee', email: 'invitee@example.test', password: 'lantern blossom cedar', invite_code: privateCode,
  }, 403);

  const privateTask = await req('POST', '/tasks', owner.token, space, { title: 'Private task', assignee_ids: [owner.user.id] }, 201);
  const blocker = await req('POST', '/tasks', owner.token, space, { title: 'Private blocker' }, 201);
  const path = '/tasks/' + privateTask.id;
  const addDependency = (status) => req('POST', path + '/dependencies', owner.token, space, { blocked_by_id: blocker.id }, status);
  const logTime = (status) => req('POST', path + '/time', owner.token, space, { minutes: 35 }, status);
  assert.equal(ownerBootstrap.workspace_plan.capabilities.timeline, false);
  assert.equal((await addDependency(403)).reason, 'plan_required');
  assert.equal((await logTime(403)).reason, 'plan_required');
  assert.equal((await req('POST', path + '/timer/start', owner.token, space, {}, 403)).reason, 'plan_required');

  accounts.prepare(`INSERT INTO account_plans (user_id, plan, updated_at) VALUES (?, 'personal', ?)
    ON CONFLICT(user_id) DO UPDATE SET plan='personal'`).run(owner.user.id, new Date().toISOString());
  assert.equal((await req('GET', '/bootstrap', owner.token, space)).workspace_plan.capabilities.timeline, true);
  await addDependency(201);
  await logTime(201);
  await req('POST', path + '/timer/start', owner.token, space, {});
  accounts.prepare("UPDATE account_plans SET plan='free' WHERE user_id=?").run(owner.user.id);
  await req('POST', '/timer/stop', owner.token, space, {});
  const afterDowngrade = await req('GET', path, owner.token, space);
  assert.ok(afterDowngrade.time_entries.length >= 2, 'existing time logs survive a downgrade');
  assert.equal(afterDowngrade.blocked_by_tasks[0].id, blocker.id, 'existing dependency survives a downgrade');
  await req('DELETE', path + '/dependencies/' + blocker.id, owner.token, space, {});
  await req('DELETE', path + '/time/' + afterDowngrade.time_entries[0].id, owner.token, space, {});
  const expires = new Date(Date.now() + 86400000).toISOString();
  accounts.prepare("INSERT INTO student_verifications (user_id,status,verified_until,submitted_at) VALUES (?,'approved',?,?)").run(owner.user.id, expires, new Date().toISOString());
  assert.equal((await req('GET', '/bootstrap', owner.token, space)).workspace_plan.plan, 'student');
  await logTime(201);
  accounts.prepare("UPDATE student_verifications SET verified_until=? WHERE user_id=?").run(new Date(0).toISOString(),owner.user.id);
  await logTime(403);
  await req('POST', '/tasks', owner.token, space, { title: 'Invalid assignee', assignee_ids: [outsider.user.id] }, 403);
  await req('POST', '/notebooks', owner.token, space, { title: 'Private notes', visibility: 'private' }, 201);
  await req('POST', '/events', owner.token, space, { title: 'Private event', starts_at: '2030-01-01T14:00', ends_at: '2030-01-01T14:30', attendee_ids: [] }, 201);
  await req('GET', '/journey/me', owner.token, space);
  const bootstrap = await req('GET', '/bootstrap', owner.token, shared);
  assert.equal(bootstrap.team.kind, 'team');
  assert.equal(bootstrap.workspace_plan.plan, null);
  const sharedTask = await req('POST', '/tasks', owner.token, shared, { title: 'Legacy time entry' }, 201);
  await req('POST', '/tasks/' + sharedTask.id + '/time', owner.token, shared, { minutes: 15 }, 201);
  await req('POST', '/teams/join', outsider.token, null, { code: bootstrap.team.invite_code });
  for (const path of ['/bootstrap', '/tasks', '/events', '/notebooks', '/journey/me']) {
    assert.equal((await req('GET', path, outsider.token, space, undefined, 403)).reason, 'not_member');
  }
  const outsiderHome = (await req('POST', '/teams/personal', outsider.token, null, {}, 201)).team;
  assert.notEqual(outsiderHome.id, space.id);
  assert.ok(!(await req('GET', '/bootstrap', outsider.token, outsiderHome)).teams.some(t => t.id === space.id));
});
