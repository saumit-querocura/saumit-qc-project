// Email check at sign-up: new accounts confirm their address with an emailed code before using teams.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const PORT = 5200 + Math.floor(Math.random() * 300);
const BASE = `http://127.0.0.1:${PORT}/api`;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xf-verify-'));
const mail = path.join(dir, 'mail.log');
let server;
const call = async (token, method, url, body, team) => {
  const r = await fetch(BASE + url, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(team ? { 'X-Team': String(team) } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, data: await r.json().catch(() => ({})) };
};
const codeFor = (to) => fs.readFileSync(mail, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((m) => m.to === to && /is your X-factor code$/.test(m.subject)).at(-1)?.subject.slice(0, 6);
const start = async (extra = {}) => {
  server = spawn(process.execPath, ['--no-warnings', 'src/index.js'], { env: { ...process.env, PORT: String(PORT), QC_DATA_DIR: dir, QC_DIGEST: 'off', QC_BACKUPS: 'off', QC_MAIL_TEST_LOG: mail, QC_PUBLIC_URL: 'https://xf.example.com', ...extra }, stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { try { if ((await fetch(BASE + '/health')).ok) return; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 100)); }
  throw new Error('server did not start');
};
const stop = () => new Promise((r) => { server.once('exit', r); server.kill('SIGTERM'); });
before(() => start());
after(async () => { await stop(); fs.rmSync(dir, { recursive: true, force: true }); });

test('new accounts confirm their email with a code before they can create or open a team', async () => {
  const reg = await call(null, 'POST', '/auth/register', { name: 'Vijay Verify', email: 'vijay@x.in', password: 'silver kite orange' });
  assert.equal(reg.status, 201);
  assert.equal(reg.data.verify_email, true);
  assert.equal(reg.data.email_hint, 'vi•••@x.in');
  assert.equal(reg.data.user.email_verified, false);
  const tok = reg.data.token;
  const blocked = await call(tok, 'POST', '/teams', { name: 'Vijay & Sons' });
  assert.equal(blocked.status, 403);
  assert.equal(blocked.data.reason, 'verify_email');
  assert.equal((await call(tok, 'POST', '/me/verify-email', { code: '000000' })).status, 400);
  assert.equal((await call(tok, 'POST', '/me/verify-email/send')).status, 429, 'not too often');
  const ok = await call(tok, 'POST', '/me/verify-email', { code: codeFor('vijay@x.in') });
  assert.equal(ok.status, 200);
  assert.equal((await call(tok, 'GET', '/me')).data.email_verified, true);
  const t = await call(tok, 'POST', '/teams', { name: 'Vijay & Sons' });
  assert.equal(t.status, 201);
  // Someone who joins with an invite can't open the team until they confirm too
  const code = (await call(tok, 'GET', '/bootstrap', undefined, t.data.team.id)).data.team.invite_code;
  const r2 = await call(null, 'POST', '/auth/register', { name: 'Meena', email: 'meena@x.in', password: 'river bright mango', invite_code: code });
  const boot = await call(r2.data.token, 'GET', '/bootstrap', undefined, t.data.team.id);
  assert.equal(boot.status, 403);
  assert.equal(boot.data.reason, 'verify_email');
  await call(r2.data.token, 'POST', '/me/verify-email', { code: codeFor('meena@x.in') });
  assert.equal((await call(r2.data.token, 'GET', '/bootstrap', undefined, t.data.team.id)).status, 200);
});

test('accounts from before the check count as confirmed, and servers without email skip it', async () => {
  // Simulate an older account: no email_verified column yet, then restart
  await stop();
  const db = new DatabaseSync(path.join(dir, 'accounts.db'));
  db.exec("INSERT INTO users (email, name, password_hash) VALUES ('old@x.in', 'Old Timer', 'x')");
  db.exec('ALTER TABLE users DROP COLUMN email_verified');
  db.close();
  await start({ QC_PUBLIC_URL: '' }); // no public address: this server can't send email
  const reg = await call(null, 'POST', '/auth/register', { name: 'No Mail', email: 'nomail@x.in', password: 'quiet harbour lamp' });
  assert.equal(reg.data.verify_email, undefined);
  assert.equal((await call(reg.data.token, 'POST', '/teams', { name: 'No Mail Co' })).status, 201);
  const check = new DatabaseSync(path.join(dir, 'accounts.db'));
  assert.equal(check.prepare("SELECT email_verified FROM users WHERE email = 'old@x.in'").get().email_verified, 1);
  check.close();
});
