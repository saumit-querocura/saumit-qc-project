import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

test('scoped plans do not grant membership or leak or retroactively award Journey', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'agram-plans-'));
  const port = 13500 + Math.floor(Math.random() * 1500);
  const base = `http://127.0.0.1:${port}`;
  const env = { ...process.env, QC_DATA_DIR: dir, PORT: String(port), QC_VERIFY_EMAIL: 'off',
    QC_PUSH: 'off', QC_DIGEST: 'off', QC_BACKUPS: 'off', QC_MAIL_TEST_LOG: join(dir, 'outbox') };
  const app = spawn(process.execPath, ['--no-warnings', 'src/index.js'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = '';
  app.stderr.on('data', x => { stderr += x; });
  app.stdout.resume();
  let sql, accounts, ws;
  t.after(async () => {
    if (ws) ws.close();
    sql?.close();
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
  const op = (...args) => JSON.parse(execFileSync(process.execPath, ['--no-warnings', 'src/plan-operator.js', ...args], { env, encoding: 'utf8' }));
  const journey = (person, team) => req('GET', '/journey/me', person.token, team);
  const task = (who, team, body, status = 201) => req('POST', '/tasks', who.token, team, body, status);
  const patch = (who, team, id, body, status = 200) => req('PATCH', `/tasks/${id}`, who.token, team, body, status);

  const owner = await register('owner');
  const a = await workspace(owner.token, 'Department A');
  const b = await workspace(owner.token, 'Department B');
  const adminBootstrap = await req('GET', '/bootstrap', owner.token, a);
  const member = await register('member', adminBootstrap.team.invite_code);
  const lead = await register('lead', adminBootstrap.team.invite_code);
  const outsider = await register('outsider');
  const otherInvite = (await req('GET', '/bootstrap', owner.token, b)).team.invite_code;
  await req('POST', '/teams/join', member.token, null, { code: otherInvite });
  await req('POST', '/teams/join', lead.token, null, { code: otherInvite });
  await req('PATCH', `/users/${lead.user.id}`, owner.token, a, { role: 'manager' });

  // Existing workspaces remain unchanged until explicitly provisioned.
  assert.equal(adminBootstrap.workspace_plan.plan, null);
  assert.equal(adminBootstrap.workspace_plan.capabilities.journey, true);
  await task(member, a, { title: 'Legacy delegation remains', assignee_ids: [owner.user.id] });
  assert.equal((await req('GET', '/plans/me', outsider.token, a, undefined, 403)).reason, 'not_member');

  const plans = (person, team) => req('GET', '/plans/me', person.token, team);
  assert.equal((await plans(outsider)).personal.plan, 'free');
  assert.equal((await plans(outsider)).workspace, null);
  assert.equal(op('personal', String(member.user.id), 'personal').plan, 'personal');
  assert.equal((await plans(member, a)).personal.plan, 'personal');

  accounts = new DatabaseSync(join(dir, 'accounts.db'));
  accounts.exec('PRAGMA busy_timeout=5000');
  const student = accounts.prepare("INSERT OR REPLACE INTO student_verifications (user_id,status,verified_until,submitted_at) VALUES (?,?,?,strftime('%Y-%m-%dT%H:%M:%fZ','now'))");
  student.run(member.user.id, 'pending', '2099-01-01T00:00:00Z');
  assert.equal((await plans(member, a)).personal.plan, 'personal');
  student.run(member.user.id, 'approved', '2099-01-01T00:00:00Z');
  assert.equal((await plans(member, a)).personal.plan, 'student');
  student.run(member.user.id, 'approved', '2000-01-01T00:00:00Z');
  assert.equal((await plans(member, a)).personal.plan, 'personal');
  assert.throws(() => op('personal', String(member.user.id), 'student'), /requires verified enrollment/);

  assert.equal(op('workspace', a.uid, 'teams').plan, 'teams');
  assert.equal(op('workspace', b.uid, 'teams').plan, 'teams');
  assert.equal((await plans(member, a)).offer.billing, false);
  assert.equal((await plans(member, a)).workspace.capabilities.workspace_branding, false);
  assert.equal((await task(member, a, { title: 'Do not delegate to admin', assignee_ids: [owner.user.id] }, 403)).reason, 'delegation_policy');
  await task(member, a, { title: 'Do not delegate to lead', assignee_ids: [lead.user.id] }, 403);
  await task(member, a, { title: 'No cross-workspace delegate', assignee_ids: [outsider.user.id] }, 403);
  await task(member, b, { title: 'Lead is only member here', assignee_ids: [lead.user.id] });
  await task(lead, a, { title: 'Lead assigns self', assignee_ids: [lead.user.id] });
  const kept = await task(member, a, { title: 'First eligible task', assignee_ids: [member.user.id] });
  await patch(member, a, kept.id, { status: 'done' });
  const before = await journey(member, a);
  const otherBefore = await journey(member, b);
  assert.ok(before.xp > 0 && before.enabled);

  await patch(member, a, kept.id, { assignee_ids: [lead.user.id] }, 403);
  await req('POST', `/tasks/${kept.id}/transfer`, member.token, a, { to_user_id: lead.user.id }, 403);
  await req('POST', '/tasks/bulk', member.token, a, { ids: [kept.id], changes: { assignee_ids: [lead.user.id] } }, 403);
  const template = await req('POST', '/templates', member.token, a, { name: 'Template', data: { title: 'Template task' } }, 201);
  await req('POST', `/templates/${template.id}/use`, member.token, a, { assignee_ids: [lead.user.id] }, 403);
  const imported = await req('POST', '/import', owner.token, a, { rows: [{ title: 'Import keeps work', assignee: 'lead@example.test' }] }, 201);
  assert.equal(imported.created, 1);
  // Admins may hand work to managers and other admins; members still can't (above).
  assert.deepEqual(imported.skipped, []);
  await task(owner, a, { title: 'Admin delegates to lead', assignee_ids: [lead.user.id] });

  const starting = await task(member, a, { title: 'Focus spans a switch' });
  await req('POST', `/tasks/${starting.id}/timer/start`, member.token, a, {});
  sql = new DatabaseSync(join(dir, 'teams', a.id + '.db'));
  sql.exec('PRAGMA busy_timeout=5000');

  for (const plan of ['teams-pro', 'business', 'enterprise']) {
    assert.equal(op('workspace', a.uid, plan).plan, plan);
    assert.deepEqual(await journey(member, a), { enabled: false });
    assert.equal((await plans(member, a)).workspace.capabilities.journey, false);
    assert.equal((await plans(member, b)).workspace.capabilities.journey, true);
  }
  await req('PATCH', '/team', member.token, a, { brand: { primary: '#123456' } }, 403);
  await req('PATCH', '/team', owner.token, a, { brand: { primary: '#123456' } });
  const noAward = await task(member, a, { title: 'Completed in Enterprise' });
  await patch(member, a, noAward.id, { status: 'done' });
  const noCreateAward = await task(member, a, { title: 'Directly completed in Enterprise', status: 'done' });
  assert.equal(sql.prepare('SELECT SUM(amount) points FROM xp_events WHERE user_id = ?').get(member.user.id).points, before.xp);
  const exportCsv = await req('GET', '/export.csv', member.token, a);
  assert.match(exportCsv, /Completed in Enterprise/);
  assert.doesNotMatch(exportCsv, /Journey|Rank|XP/);

  const wsEvent = await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('workspace:plan snapshot missing')), 2500);
    ws = new WebSocket(`${base.replace('http:', 'ws:')}/ws?team=${a.id}&token=${member.token}`);
    ws.onerror = reject;
    ws.onmessage = e => {
      const msg = JSON.parse(e.data);
      if (msg.type === 'workspace:plan') { clearTimeout(timeout); resolve(msg.payload); }
    };
  });
  assert.equal(wsEvent.plan, 'enterprise');
  assert.equal(wsEvent.capabilities.journey, false);
  ws.close();

  op('workspace', a.uid, 'teams');
  assert.equal((await journey(member, a)).xp, before.xp);
  assert.equal((await req('GET', '/bootstrap', member.token, a)).team.brand.primary, '#123456');
  assert.equal((await req('PATCH', '/team', owner.token, a, { brand: { primary: '#004455' } }, 403)).reason, 'plan_required');
  await req('PATCH', '/team', owner.token, a, { name: 'New name is not branding' });
  for (const taskId of [noAward.id, noCreateAward.id]) {
    await patch(member, a, taskId, { status: 'todo' });
    await patch(member, a, taskId, { status: 'done' });
  }
  sql.prepare("UPDATE time_entries SET started_at = '2000-01-01T00:00:00Z' WHERE user_id = ? AND ended_at IS NULL").run(member.user.id);
  assert.deepEqual(await req('POST', '/timer/stop', member.token, a, {}), { ok: true, focus_awarded: false });
  assert.equal((await journey(member, a)).xp, before.xp);
  const eligible = await task(member, a, { title: 'Earn again after returning to Teams' });
  await patch(member, a, eligible.id, { status: 'done' });
  assert.ok((await journey(member, a)).xp > before.xp);
  assert.equal((await journey(member, b)).xp, otherBefore.xp, 'XP stays in its eligible workspace');
  assert.equal(op('workspace', a.uid, 'legacy').plan, null);
});
