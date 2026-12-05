import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';

test('one authorized early-access reset revokes all previous devices, not data or fresh sessions', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'agram-reauth-'));
  const port = 28900 + Math.floor(Math.random() * 900);
  const base = 'http://127.0.0.1:' + port;
  const env = { ...process.env, QC_DATA_DIR: dir, PORT: String(port), QC_VERIFY_EMAIL: 'off', QC_PUSH: 'off',
    QC_DIGEST: 'off', QC_BACKUPS: 'off', QC_EARLY_ACCESS_PLAN_SELECTION: 'on' };
  const app = spawn(process.execPath, ['--no-warnings', 'src/index.js'], { env, stdio: ['ignore', 'ignore', 'pipe'] });
  let errors = '', ws, db;
  app.stderr.on('data', x => { errors += x; });
  t.after(async () => {
    ws?.close();
    db?.close();
    if (app.exitCode == null && app.signalCode == null) await new Promise(r => { app.once('exit', r); app.kill(); });
    rmSync(dir, { recursive: true, force: true });
  });
  let up = false;
  for (let i = 0; i < 100; i++) {
    if (app.exitCode != null) break;
    try { if ((await fetch(base + '/api/health')).ok) { up = true; break; } } catch {}
    await new Promise(r => setTimeout(r, 50));
  }
  assert.ok(up, errors);
  const req = async (method, path, { token, team, body, expected = 200 } = {}) => {
    const r = await fetch(base + '/api' + path, { method, headers: {
      'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }), ...(team && { 'X-Team': String(team) }),
    }, ...(body && { body: JSON.stringify(body) }) });
    const data = await r.json();
    assert.equal(r.status, expected, JSON.stringify(data));
    return data;
  };
  const password = 'willow violet river copper';
  const make = (name) => req('POST', '/auth/register', { body: { name, email: name + '@example.test', password }, expected: 201 });
  const login = (name) => req('POST', '/auth/login', { body: { email: name + '@example.test', password } });
  const call = (...args) => JSON.parse(execFileSync(process.execPath, ['--no-warnings', 'src/early-access-session-reset.js', ...args], { env, encoding: 'utf8' }));
  const apply = '--acknowledge-client-offline-queue-risk';
  const a = await make('alpha'), b = await make('beta'), second = await login('alpha');
  const team = (await req('POST', '/teams', { token: a.token, body: { name: 'Unchanged workspace' }, expected: 201 })).team;
  const task = await req('POST', '/tasks', { token: a.token, team: team.id, body: { title: 'Keep this task' }, expected: 201 });
  ws = new WebSocket(base.replace('http', 'ws') + '/ws?token=' + encodeURIComponent(a.token) + '&team=' + team.id);
  await new Promise((r, reject) => { ws.addEventListener('open', r, { once: true }); ws.addEventListener('error', reject, { once: true }); });
  const closed = new Promise(r => ws.addEventListener('close', event => r(event), { once: true }));

  db = new DatabaseSync(join(dir, 'accounts.db'));
  const secret = db.prepare("SELECT value FROM settings WHERE key='jwt_secret'").get().value;
  assert.deepEqual(call('--preview'), { accounts: 2, sessions: 3, applied: false, already_applied: false, preview: true });
  const reject = spawnSync(process.execPath, ['--no-warnings', 'src/early-access-session-reset.js', '--apply', apply],
    { env: { ...env, QC_EARLY_ACCESS_PLAN_SELECTION: 'off' }, encoding: 'utf8' });
  assert.notEqual(reject.status, 0);
  await req('GET', '/me/sessions', { token: a.token });
  assert.deepEqual(call('--apply', apply), { accounts: 2, sessions: 3, applied: true, already_applied: false, preview: false });
  for (const prior of [a, b, second]) await req('GET', '/me/sessions', { token: prior.token, expected: 401 });
  ws.send(JSON.stringify({ type: 'chat:typing', conversation_id: 1 }));
  const disconnect = await closed;
  assert.equal(disconnect.code, 4001);
  assert.equal(disconnect.reason, 'early-access-reset');
  assert.equal(db.prepare("SELECT value FROM settings WHERE key='jwt_secret'").get().value, secret);

  const fresh = await login('alpha');
  const freshB = await login('beta');
  const again = call('--apply', apply);
  assert.equal(again.applied, false);
  assert.equal(again.already_applied, true);
  const tasks = await req('GET', '/tasks', { token: fresh.token, team: team.id });
  assert.ok(tasks.some(item => item.id === task.id && item.title === 'Keep this task'));
  const sessions = await req('GET', '/me/sessions', { token: freshB.token });
  assert.equal(sessions.length, 1);
});
