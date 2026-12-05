import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

async function fixture(t, extras = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'agram-early-access-plans-'));
  const port = 31200 + Math.floor(Math.random() * 3000);
  const base = `http://127.0.0.1:${port}`;
  const env = { ...process.env, QC_DATA_DIR: dir, PORT: String(port), QC_VERIFY_EMAIL: 'off',
    QC_PUSH: 'off', QC_DIGEST: 'off', QC_BACKUPS: 'off', QC_MAIL_TEST_LOG: join(dir, 'outbox.jsonl'), ...extras };
  let app, accounts;
  const stop = async () => {
    if (app?.exitCode == null && app?.signalCode == null && app) {
      await new Promise((resolve) => { app.once('exit', resolve); app.kill(); });
    }
  };
  const start = async (enabled) => {
    app = spawn(process.execPath, ['--no-warnings', 'src/index.js'], {
      env: { ...env, QC_EARLY_ACCESS_PLAN_SELECTION: enabled ? 'on' : '' }, stdio: ['ignore', 'ignore', 'pipe'],
    });
    let stderr = '';
    app.stderr.on('data', (out) => { stderr += out; });
    for (let i = 0; i < 100; i++) {
      if (app.exitCode != null) break;
      try { if ((await fetch(base + '/api/health')).ok) return; } catch { /* initialize */ }
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
    assert.fail('Server did not start: ' + stderr);
  };
  const req = async (method, path, { user, team, body, status = 200 } = {}) => {
    const response = await fetch(base + '/api' + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(user && { Authorization: 'Bearer ' + user.token }),
        ...(team !== undefined && { 'X-Team': String(team.id ?? team) }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const result = await response.json();
    assert.equal(response.status, status, `${method} ${path}: ${JSON.stringify(result)}`);
    return result;
  };
  const register = (name, invite_code) => req('POST', '/auth/register', { body: {
    name, email: name + '@example.test', password: 'quiet lantern willow', ...(invite_code && { invite_code }),
  }, status: 201 });
  const op = (...args) => JSON.parse(execFileSync(process.execPath, ['--no-warnings', 'src/plan-operator.js', ...args], { env, encoding: 'utf8' }));
  t.after(async () => { accounts?.close(); await stop(); rmSync(dir, { recursive: true, force: true }); });
  return { req, register, env, op, start, stop, db: () => {
    if (!accounts) {
      accounts = new DatabaseSync(join(dir, 'accounts.db'));
      accounts.exec('PRAGMA busy_timeout=5000');
    }
    return accounts;
  } };
}

test('early-access choices preserve real plans, gate workspace admin changes, and do not verify students', async (t) => {
  const { req, register, op, start, stop, db } = await fixture(t);
  await start(false);
  const owner = await register('owner');
  op('personal', String(owner.user.id), 'personal');
  const { team } = await req('POST', '/teams', { user: owner, body: { name: 'The workspace' }, status: 201 });
  const b = await req('GET', '/bootstrap', { user: owner, team });
  const invite = b.team.invite_code;
  const member = await register('member', invite);
  const manager = await register('manager', invite);
  const outsider = await register('outsider');
  await req('PATCH', '/users/' + manager.user.id, { user: owner, team, body: { role: 'manager' } });
  op('workspace', team.uid, 'teams-pro');

  const plans = (user, team, status) => req('GET', '/plans/me', { user, team, status });
  const pickPersonal = (user, plan, team, status) => req('PATCH', '/plans/personal', { user, team, body: { plan }, status });
  const pickWorkspace = (user, team, plan, status) => req('PATCH', '/plans/workspace', { user, team, body: { plan }, status });
  const disabled = await plans(owner, team);
  assert.deepEqual(disabled.selection, { enabled: false, required: false, may_change_workspace: false });
  assert.equal(disabled.personal.plan, 'personal');
  assert.equal(disabled.workspace.plan, 'teams-pro');
  assert.equal((await pickPersonal(owner, 'free', undefined, 403)).reason, 'plan_selection_disabled');
  assert.equal((await pickWorkspace(owner, team, 'enterprise', 403)).reason, 'plan_selection_disabled');

  await stop();
  await start(true);
  await plans(null, undefined, 401);
  await pickPersonal(null, 'personal', undefined, 401);
  const initial = await plans(owner);
  assert.equal(initial.workspace, null, 'no account-scope implicit workspace');
  assert.equal(initial.personal.plan, 'personal', 'existing baseline intact until choice');
  assert.equal(initial.offer.billing, false);
  assert.deepEqual(initial.selection, { enabled: true, required: true, may_change_workspace: false });
  assert.equal((await plans(owner, team)).workspace.plan, 'teams-pro');
  assert.equal((await plans(owner, team)).selection.may_change_workspace, true);
  assert.equal((await plans(member, team)).selection.may_change_workspace, false);
  assert.equal((await plans(manager, team)).selection.may_change_workspace, false);
  assert.equal((await plans(outsider, team, 403)).reason, 'not_member');
  assert.equal((await plans(owner, 'bad-id', 400)).reason, 'invalid_workspace');
  assert.equal((await pickWorkspace(owner, undefined, 'enterprise', 409)).reason, 'workspace_required');
  assert.equal((await pickWorkspace(member, team, 'enterprise', 403)).reason, 'admin_required');
  assert.equal((await pickWorkspace(manager, team, 'enterprise', 403)).reason, 'admin_required');
  assert.equal((await pickWorkspace(outsider, team, 'enterprise', 403)).reason, 'not_member');
  await pickWorkspace(owner, team, 'student', 400);
  await pickPersonal(owner, 'enterprise', undefined, 400);
  await req('PATCH', '/plans/personal', { user: owner, status: 400, body: { plan: 'student', user_id: outsider.user.id } });

  const student = await pickPersonal(owner, 'student');
  assert.equal(student.personal.plan, 'student');
  assert.equal(student.personal.capabilities.personal_insights, true);
  assert.equal(student.selection.required, false);
  assert.equal(student.workspace, null);
  assert.equal(db().prepare('SELECT COUNT(*) AS c FROM student_verifications WHERE user_id = ?').get(owner.user.id).c, 0);
  assert.equal((await req('GET', '/me', { user: owner })).student_verification?.eligible || false, false);
  assert.equal((await plans(outsider)).selection.required, true);
  assert.equal((await plans(outsider)).personal.plan, 'free');

  const { team: personal } = await req('POST', '/teams/personal', { user: owner, body: {}, status: 201 });
  assert.equal((await plans(owner, personal)).workspace.plan, 'student');
  assert.equal((await req('GET', '/personal-insights', { user: owner, team: personal })).completed, 0);
  assert.equal((await pickWorkspace(owner, personal, 'enterprise', 409)).reason, 'workspace_required');

  const elite = await pickWorkspace(owner, team, 'enterprise');
  assert.equal(elite.workspace.plan, 'enterprise');
  assert.equal(elite.selection.required, false);
  assert.equal(elite.selection.may_change_workspace, true);
  assert.equal(elite.workspace.capabilities.advanced_audit, true);
  assert.equal((await req('GET', '/journey/me', { user: member, team })).enabled, false);
  const record = await req('POST', '/tasks', { user: owner, team, body: { title: 'Preserve me' }, status: 201 });
  const lower = await pickWorkspace(owner, team, 'teams');
  assert.equal(lower.workspace.plan, 'teams');
  assert.equal(lower.workspace.capabilities.advanced_audit, false);
  assert.equal((await req('GET', '/journey/me', { user: member, team })).enabled, true);
  assert.equal((await req('GET', '/tasks/' + record.id, { user: owner, team })).title, 'Preserve me');
  assert.equal((await req('GET', '/admin/audit-report', { user: owner, team, status: 403 })).reason, 'plan_required');

  db().prepare('UPDATE teams SET require_2fa = 1 WHERE id = ?').run(team.id);
  assert.equal((await pickWorkspace(owner, team, 'business', 403)).reason, 'needs_2fa');
  assert.equal((await pickPersonal(owner, 'free', team)).workspace, null, 'account-only update never uses an inaccessible workspace');
  db().prepare('UPDATE teams SET require_2fa = 0 WHERE id = ?').run(team.id);
  assert.equal((await plans(owner, team)).workspace.plan, 'teams');
  assert.equal((await req('GET', '/personal-insights', { user: owner, team: personal, status: 403 })).reason, 'plan_required');

  // Killing selection keeps normal choices and team plans, but turns off
  // provisional Student access without silently creating proof.
  await pickPersonal(owner, 'student');
  await pickPersonal(outsider, 'personal');
  await stop();
  await start(false);
  assert.equal((await plans(owner, team)).workspace.plan, 'teams');
  assert.equal((await plans(owner)).personal.plan, 'free');
  assert.equal((await plans(outsider)).personal.plan, 'personal');
  assert.equal(db().prepare('SELECT COUNT(*) AS c FROM student_verifications').get().c, 0);
  await stop();
  await start(true);
  assert.equal((await plans(owner)).personal.plan, 'student');
  assert.equal((await plans(owner)).selection.required, false);
});

test('enabled plan selection keeps the existing email confirmation requirement', async (t) => {
  const { req, register, env, start } = await fixture(t, { QC_VERIFY_EMAIL: 'on', QC_PUBLIC_URL: 'https://plans.example.test' });
  await start(true);
  const user = await register('email-proof');
  assert.equal(user.verify_email, true);
  assert.equal((await req('GET', '/plans/me', { user, status: 403 })).reason, 'verify_email');
  assert.equal((await req('PATCH', '/plans/personal', { user, body: { plan: 'student' }, status: 403 })).reason, 'verify_email');
  const code = readFileSync(env.QC_MAIL_TEST_LOG, 'utf8').trim().split('\n').map(JSON.parse)
    .find((record) => /is your Agram code$/.test(record.subject)).subject.slice(0, 6);
  await req('POST', '/me/verify-email', { user, body: { code } });
  assert.equal((await req('GET', '/plans/me', { user })).selection.required, true);
  assert.equal((await req('PATCH', '/plans/personal', { user, body: { plan: 'student' } })).personal.plan, 'student');
});
