import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

test('advanced audit reports actual workspace metadata and scopes filters, downloads, and permissions', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'agram-audit-'));
  const port = 26100 + Math.floor(Math.random() * 1500);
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
    if (path.startsWith('/admin/audit-report') && token && team && res.status === 200) assert.equal(res.headers.get('cache-control'), 'private, no-store');
    assert.equal(res.status, status, `${method} ${path}: ${text}`);
    return res.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text;
  };
  const register = (name, code) => req('POST', '/auth/register', null, null, {
    name, email: `${name}@example.test`, password: 'lantern blossom cedar', ...(code && { invite_code: code }),
  }, 201);
  const workspace = async (token, name) => (await req('POST', '/teams', token, null, { name }, 201)).team;
  const op = (...args) => JSON.parse(execFileSync(process.execPath, ['--no-warnings', 'src/plan-operator.js', ...args], { env, encoding: 'utf8' }));
  const owner = await register('owner');
  const a = await workspace(owner.token, 'Audited team');
  const b = await workspace(owner.token, 'Different team');
  const invite = (await req('GET', '/bootstrap', owner.token, a)).team.invite_code;
  const member = await register('member', invite);
  const manager = await register('manager', invite);
  const stranger = await register('stranger');
  await req('PATCH', '/users/' + manager.user.id, owner.token, a, { role: 'manager' });
  const report = (who, team, query = '', status = 200) => req('GET', '/admin/audit-report' + query, who.token, team, undefined, status);
  const basicAudit = (...args) => req('GET', '/admin/audit', ...args);
  assert.equal((await report(owner, a, '', 403)).reason, 'plan_required');
  assert.ok((await basicAudit(owner.token, a)).length, 'basic audit still available before classifying a workspace');
  op('workspace', a.uid, 'teams-pro');
  assert.equal((await report(owner, a, '', 403)).reason, 'plan_required');
  op('workspace', a.uid, 'business');
  op('workspace', b.uid, 'enterprise');
  assert.equal((await report(stranger, a, '', 403)).reason, 'not_member');
  await report(manager, a, '', 403);
  await report(member, a, '/export.csv', 403);
  await report(manager, a, '/export.csv', 403);
  const settings = (team, body) => req('PATCH', '/team', owner.token, team, body);

  // Existing API actions generate the records which are queried and exported.
  await settings(a, { name: 'Renamed local' });
  await settings(a, { regenerate_invite: true });
  await settings(b, { name: 'Secret Other Workspace' });
  const found = await report(owner, a, '?actor=OWN&action=team.renamed');
  assert.equal(found.records.length, 1);
  assert.deepEqual(Object.keys(found.records[0]), ['id', 'at', 'actor_id', 'actor_name', 'action']);
  assert.equal(found.records[0].actor_name, 'owner');
  assert.equal(found.records[0].actor_id, owner.user.id);
  assert.equal((await report(owner, b, '?action=invite.regenerated')).records.length, 0);
  assert.equal((await report(owner, b, '?action=team.renamed')).records.length, 1);
  assert.equal((await report(owner, a, '?actor=' + owner.user.id + '&action=team.renamed')).records.length, 1);
  const date = found.records[0].at.slice(0, 10);
  assert.equal((await report(owner, a, `?from=${date}&to=${date}&action=team.renamed`)).records.length, 1);
  assert.equal((await report(owner, a, '?to=1900-01-01')).records.length, 0);
  await report(owner, a, '?from=2026-02-31', 400);
  await report(owner, a, '?from=2026-12-06&to=2026-12-01', 400);
  await report(owner, a, '?action=message.sent', 400);
  await report(owner, a, '?before=whoops', 400);
  await report(owner, a, '/export.csv?before=3', 400);

  sql = new DatabaseSync(join(dir, 'teams', a.id + '.db'));
  sql.exec("PRAGMA busy_timeout=5000");
  const insert = sql.prepare('INSERT INTO audit_log (actor_id, actor_name, action, detail, ip) VALUES (?, ?, ?, ?, ?)');
  insert.run(owner.user.id, ' \t=2+2', 'invite.regenerated', '{"secret":"private marker"}', '198.51.100.x');
  insert.run(owner.user.id, 'owner', 'message.sent', '{"body":"message marker"}', '');
  for (let i = 0; i < 51; i++) insert.run(owner.user.id, 'owner', 'invite.regenerated', '{}', '');
  const query = '?action=invite.regenerated';
  const first = await report(owner, a, query);
  assert.equal(first.records.length, 50);
  assert.ok(first.next_before);
  await settings(a, { regenerate_invite: true });
  const second = await report(owner, a, query + '&through=' + first.through + '&before=' + first.next_before);
  assert.equal(second.records.length, 3);
  assert.equal(second.next_before, null);
  assert.equal(new Set([...first.records, ...second.records].map((e) => e.id)).size, 53);
  const csv = await report(owner, a, '/export.csv' + query + '&through=' + first.through);
  assert.equal(csv.trim().split('\r\n').length, 54);
  assert.match(csv, /^event_id,timestamp_utc,actor_id,actor_name,action\r\n/);
  assert.match(csv, /"\x27 {2}=2\+2"/);
  assert.doesNotMatch(csv, /private marker|message marker|message.sent|198\.51\.100|Secret Other Workspace/);
  const exportsMade = await report(owner, a, '?action=audit_report.exported');
  assert.equal(exportsMade.records.length, 1);
  assert.equal(exportsMade.records[0].actor_id, owner.user.id);
  op('workspace', a.uid, 'teams');
  assert.equal((await report(owner, a, '', 403)).reason, 'plan_required');
  assert.equal((await report(owner, a, '/export.csv', 403)).reason, 'plan_required');
  assert.ok((await basicAudit(owner.token, a)).length);
});
