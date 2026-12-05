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

  await req('POST', '/tasks', owner.token, space, { title: 'Private task', assignee_ids: [owner.user.id] }, 201);
  await req('POST', '/tasks', owner.token, space, { title: 'Invalid assignee', assignee_ids: [outsider.user.id] }, 403);
  await req('POST', '/notebooks', owner.token, space, { title: 'Private notes', visibility: 'private' }, 201);
  await req('POST', '/events', owner.token, space, { title: 'Private event', starts_at: '2030-01-01T14:00', ends_at: '2030-01-01T14:30', attendee_ids: [] }, 201);
  await req('GET', '/journey/me', owner.token, space);
  const bootstrap = await req('GET', '/bootstrap', owner.token, shared);
  assert.equal(bootstrap.team.kind, 'team');
  assert.equal(bootstrap.workspace_plan.plan, null);
  await req('POST', '/teams/join', outsider.token, null, { code: bootstrap.team.invite_code });
  for (const path of ['/bootstrap', '/tasks', '/events', '/notebooks', '/journey/me']) {
    assert.equal((await req('GET', path, outsider.token, space, undefined, 403)).reason, 'not_member');
  }
  const outsiderHome = (await req('POST', '/teams/personal', outsider.token, null, {}, 201)).team;
  assert.notEqual(outsiderHome.id, space.id);
  assert.ok(!(await req('GET', '/bootstrap', outsider.token, outsiderHome)).teams.some(t => t.id === space.id));
});
