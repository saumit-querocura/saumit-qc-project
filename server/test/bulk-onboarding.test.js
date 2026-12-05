import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

test('bulk onboarding is scoped, opt-in, expiring, and audit logged', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'agram-onboarding-'));
  const port = 17500 + Math.floor(Math.random() * 1500);
  const base = `http://127.0.0.1:${port}`;
  const env = { ...process.env, QC_DATA_DIR: dir, PORT: String(port), QC_VERIFY_EMAIL: 'off', QC_PUBLIC_URL: 'https://agram.example.test',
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

  const owner = await register('owner');
  const member = await register('member');
  const lead = await register('lead');
  const outsider = await register('outsider');
  const invitee = await register('invitee');
  const a = await workspace(owner.token, 'Operating workspace');
  const b = await workspace(owner.token, 'Other workspace');
  const generic = (await req('GET', '/bootstrap', owner.token, a)).team.invite_code;
  await req('POST', '/teams/join', member.token, null, { code: generic });
  await req('POST', '/teams/join', lead.token, null, { code: generic });
  await req('PATCH', `/users/${lead.user.id}`, owner.token, a, { role: 'manager' });
  await req('PATCH', `/users/${member.user.id}`, owner.token, a, { active: false });

  const admin = '/team/bulk-invites';
  const preview = (body, who = owner, team = a, status = 200) => req('POST', admin + '/preview', who.token, team, body, status);
  const create = (emails, status = 201) => req('POST', admin, owner.token, a, { emails, role: 'admin', team_id: b.id }, status);
  const accept = (code, who, status = 200, team = b) => req('POST', '/teams/bulk-invite/redeem', who.token, team, { code, role: 'admin', team_id: b.id }, status);
  const data = { emails: 'email\nINVITEE@example.test; invitee@example.test,member@example.test,not-an-email,owner@example.test' };
  await preview(data, owner, a, 403);
  op('workspace', a.uid, 'teams-pro');
  await preview(data, owner, a, 403);
  op('workspace', a.uid, 'business');
  op('workspace', b.uid, 'enterprise');
  await preview(data, lead, a, 403);
  await preview(data, outsider, a, 403);
  await preview({ emails: 'user@example.test,'.repeat(201) }, owner, a, 400);
  assert.deepEqual((await preview(data)).rows.map(row => row.status), ['ready', 'duplicate', 'paused', 'invalid', 'member']);
  await create(data.emails, 400);
  assert.deepEqual((await req('GET', admin, owner.token, a)).invites, []);
  const issued = await create('INVITEE@example.test,invitee@example.test,someday@example.test');
  assert.equal(issued.invites.length, 2);
  const one = issued.invites[0], two = issued.invites[1];
  assert.deepEqual((await create('invitee@example.test', 200)).invites, []);
  assert.equal((await req('GET', '/teams', invitee.token)).length, 0);
  assert.equal((await req('GET', admin, owner.token, b)).invites.length, 0);
  assert.equal((await req('GET', admin, owner.token, a)).invites[0].code, undefined);
  await req('DELETE', `${admin}/${one.id}`, owner.token, b);
  await req('POST', '/teams/bulk-invite/preview', outsider.token, null, { code: one.code }, 404);
  assert.equal((await req('POST', '/teams/bulk-invite/preview', invitee.token, b, { code: one.code })).name, a.name);
  await accept(one.code, outsider, 404);
  assert.equal((await accept(one.code, invitee, 403)).reason, 'verify_email');
  const sendCode = who => req('POST', '/teams/bulk-invite/verify-email/send', who.token, null, { code: one.code });
  await req('POST', '/teams/bulk-invite/verify-email/send', outsider.token, null, { code: one.code }, 404);
  await sendCode(invitee);
  const sent = readFileSync(env.QC_MAIL_TEST_LOG, 'utf8').trim().split('\n').map(JSON.parse).at(-1);
  assert.equal(sent.to, 'invitee@example.test');
  await req('POST', '/teams/bulk-invite/verify-email', invitee.token, null, { code: one.code, verification_code: sent.subject.slice(0, 6) });


  accounts = new DatabaseSync(join(dir, 'accounts.db'));
  accounts.exec('PRAGMA busy_timeout=5000');
  const persisted = accounts.prepare('SELECT token_hash FROM bulk_workspace_invites WHERE id = ?').get(one.id);
  assert.notEqual(persisted.token_hash, one.code);
  assert.match(persisted.token_hash, /^[a-f0-9]{64}$/);
  accounts.prepare('UPDATE bulk_workspace_invites SET expires_at=0 WHERE id=?').run(two.id);
  await accept(two.code, outsider, 404);
  op('workspace', a.uid, 'teams');
  await accept(one.code, invitee, 404);
  op('workspace', a.uid, 'enterprise');

  const race = await Promise.allSettled([accept(one.code, invitee), accept(one.code, invitee)]);
  assert.equal(race.filter(item => item.status === 'fulfilled').length, 1);
  assert.equal(race.find(item => item.status === 'fulfilled').value.team.id, a.id);
  const joined = await req('GET', '/bootstrap', invitee.token, a);
  assert.equal(joined.me.role, 'member');
  await req('GET', '/bootstrap', invitee.token, b, undefined, 403);
  await accept(one.code, invitee, 404);
  assert.equal((await preview({ emails: 'invitee@example.test' })).rows[0].status, 'member');

  const revoked = (await create('outsider@example.test')).invites[0];
  await req('DELETE', `${admin}/${revoked.id}`, owner.token, a);
  await accept(revoked.code, outsider, 404);
  const expiring = (await create('outsider@example.test')).invites[0];
  accounts.prepare('UPDATE bulk_workspace_invites SET expires_at = 0 WHERE id = ?').run(expiring.id);
  await accept(expiring.code, outsider, 404);
  const later = (await create('outsider@example.test')).invites[0];
  const otherCode = (await req('GET', '/bootstrap', owner.token, a)).team.invite_code;
  await req('POST', '/teams/join', outsider.token, null, { code: otherCode });
  await req('PATCH', `/users/${outsider.user.id}`, owner.token, a, { active: false });
  await req('POST', '/teams/bulk-invite/verify-email/send', outsider.token, null, { code: later.code });
  const laterMail = readFileSync(env.QC_MAIL_TEST_LOG, 'utf8').trim().split('\n').map(JSON.parse).at(-1);
  await req('POST', '/teams/bulk-invite/verify-email', outsider.token, null, { code: later.code, verification_code: laterMail.subject.slice(0, 6) });
  assert.match((await accept(later.code, outsider, 403)).error, /must be restored/);
  await req('GET', '/bootstrap', outsider.token, a, undefined, 403);
  await req('DELETE', `/users/${outsider.user.id}`, owner.token, a);
  await accept(later.code, outsider, 404);

  sql = new DatabaseSync(join(dir, 'teams', a.id + '.db'));
  const audits = sql.prepare("SELECT action, detail FROM audit_log WHERE action LIKE 'bulk_invites.%'").all();
  assert.equal(audits.filter(row => row.action === 'bulk_invites.accepted').length, 1);
  assert.equal(audits.filter(row => row.action === 'bulk_invites.revoked').length, 1);
  assert.equal(audits.filter(row => row.action === 'bulk_invites.created').length, 4);
  assert.ok(!JSON.stringify(audits).includes('@example.test'));
});
