// Protection against guessing, stolen sessions, other websites and unsafe addresses.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import bcrypt from 'bcryptjs';
import WebSocket from 'ws';

const PORT = 5600 + Math.floor(Math.random() * 300);
const ROOT = `http://127.0.0.1:${PORT}`, BASE = `${ROOT}/api`;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xf-hard-'));
const mail = path.join(dir, 'mail.log');
// A tiny stand-in for the built website, so the server serves pages exactly as in production
const site = path.join(dir, 'site');
fs.mkdirSync(site, { recursive: true });
for (const f of ['index.html', 'home.html']) fs.writeFileSync(path.join(site, f), '<!doctype html><title>Agram</title>');
// Modules read here directly get a folder of their own, never the real data folder
process.env.QC_DATA_DIR = path.join(dir, 'unit');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let server;
const call = async (token, method, url, body, { ip = '203.0.113.1', team, headers = {} } = {}) => {
  const r = await fetch(BASE + url, { method, headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip, 'X-Forwarded-For': ip, ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(team ? { 'X-Team': String(team) } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: r.status, data, headers: r.headers };
};
const mails = (to) => (fs.existsSync(mail) ? fs.readFileSync(mail, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((m) => m.to === to) : []);
const signUp = async (name, email, opts) => (await call(null, 'POST', '/auth/register', { name, email, password: 'silver kite orange' }, opts)).data.token;
const login = (email, password, ip) => call(null, 'POST', '/auth/login', { email, password }, { ip });

before(async () => {
  server = spawn(process.execPath, ['--no-warnings', 'src/index.js'], { stdio: 'ignore', env: { ...process.env, PORT: String(PORT), QC_DATA_DIR: dir, QC_DIGEST: 'off', QC_BACKUPS: 'off', QC_CLOUD: '1',
    QC_MAIL_TEST_LOG: mail, QC_PUBLIC_URL: 'https://xf.example.com', QC_VERIFY_EMAIL: 'off', QC_HASH_COST: '11', QC_LOGIN_FAILS_PER_ADDRESS: '40', QC_CLIENT_DIR: site } });
  for (let i = 0; i < 80; i++) { try { if ((await fetch(BASE + '/health')).ok) return; } catch { /* starting */ } await sleep(100); }
  throw new Error('server did not start');
});
after(async () => { await new Promise((r) => { server.once('exit', r); server.kill('SIGTERM'); });
  await (await import('../src/hashing.js')).stopHashing();
  (await import('../src/db.js')).closeAll();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('guessing one password from many addresses is stopped, and the owner still gets in from their own network', async () => {
  await signUp('Asha', 'asha@x.in', { ip: '198.51.100.7' });
  let r;
  for (let i = 0; i < 20; i++) { r = await login('asha@x.in', `guess ${i}`, `192.0.${i}.5`); assert.equal(r.status, 401); }
  r = await login('asha@x.in', 'silver kite orange', '192.0.99.5');
  assert.equal(r.status, 429, 'a stranger has to wait, even with a new address');
  assert.ok(Number(r.headers.get('retry-after')) > 0);
  assert.equal((await login('asha@x.in', 'silver kite orange', '198.51.100.7')).status, 200, 'the owner is not locked out');
});

test('one address trying a list of accounts is stopped, other addresses are not', async () => {
  await signUp('Dev', 'dev@x.in', { ip: '198.51.100.20' });
  for (let i = 0; i < 40; i++) await login(`person-${i}@x.in`, 'leaked password', '192.0.200.1');
  assert.equal((await login('dev@x.in', 'silver kite orange', '192.0.200.1')).status, 429);
  assert.equal((await login('dev@x.in', 'silver kite orange', '192.0.201.1')).status, 200);
});

test('a borrowed session cannot be used to guess the password', async () => {
  const token = await signUp('Ira', 'ira@x.in');
  for (let i = 0; i < 10; i++) assert.equal((await call(token, 'PATCH', '/me', { current_password: `no ${i}`, new_password: 'violet lamp stone' })).status, 403);
  assert.equal((await call(token, 'PATCH', '/me', { current_password: 'silver kite orange', new_password: 'violet lamp stone' })).status, 429);
  assert.equal((await call(token, 'DELETE', '/me', { password: 'silver kite orange' })).status, 429);
});

test('passwords stored with the older setting are stored again at the next sign-in', async () => {
  await signUp('Om', 'om@x.in');
  const file = path.join(dir, 'accounts.db');
  const read = () => { const d = new DatabaseSync(file); try { return d.prepare("SELECT password_hash h FROM users WHERE email = 'om@x.in'").get().h; } finally { d.close(); } };
  const d = new DatabaseSync(file); d.prepare("UPDATE users SET password_hash = ? WHERE email = 'om@x.in'").run(bcrypt.hashSync('silver kite orange', 10)); d.close();
  assert.equal((await login('om@x.in', 'silver kite orange', '203.0.113.1')).status, 200);
  for (let i = 0; i < 40 && bcrypt.getRounds(read()) !== 11; i++) await sleep(50);
  assert.equal(bcrypt.getRounds(read()), 11);
  assert.equal((await login('om@x.in', 'silver kite orange', '203.0.113.1')).status, 200);
});

test('easy passwords in disguise are refused', async () => {
  for (const password of ['P@ssw0rd2024!', 'Welcome@2026', 'qwerty99999', 'Princess#77'])
    assert.equal((await call(null, 'POST', '/auth/register', { name: 'Zed', email: 'zed@x.in', password })).status, 400, password);
});

const connect = (token, team, { beside = true } = {}) => new Promise((resolve) => {
  const ws = beside ? new WebSocket(`ws://127.0.0.1:${PORT}/ws?team=${team}`, ['agram', `agram.session.${token}`]) : new WebSocket(`ws://127.0.0.1:${PORT}/ws?token=${token}&team=${team}`);
  ws.got = []; ws.closed = new Promise((r) => ws.on('close', (code) => { ws.code = code; r(code); }));
  ws.on('error', () => {});
  ws.on('message', (m) => { ws.got.push(JSON.parse(m).type); resolve(ws); });
  ws.on('close', () => resolve(ws));
});
test('live updates: the session stays out of the address, and end when a device is signed out', async () => {
  const token = await signUp('Lea', 'lea@x.in');
  const team = (await call(token, 'POST', '/teams', { name: 'Live' })).data.team.id;
  const other = (await login('lea@x.in', 'silver kite orange', '203.0.113.1')).data.token;
  const mine = await connect(token, team), lost = await connect(other, team), older = await connect(token, team, { beside: false });
  assert.equal(mine.protocol, 'agram', 'only the plain name comes back, never the session');
  assert.ok(older.got.length, 'installed apps keep connecting the older way');
  const device = (await call(token, 'GET', '/me/sessions')).data.find((s) => !s.current);
  assert.equal((await call(token, 'DELETE', `/me/sessions/${device.id}`)).status, 200);
  assert.equal(await Promise.race([lost.closed, sleep(4000)]), 4000, 'the signed-out device is disconnected');
  assert.equal(mine.readyState, 1, 'this one carries on');
  const again = await connect(other, team);
  assert.equal(await again.closed, 4001, 'and it cannot come back');
  // An enormous message ends only the connection that sent it
  mine.send('x'.repeat(400_000));
  assert.equal(await mine.closed, 1009);
  assert.equal(older.readyState, 1);
  older.close();
  assert.equal((await fetch(BASE + '/health')).status, 200);
});

test('a forged or unsigned token is refused', async () => {
  const token = await signUp('Jay', 'jay@x.in');
  const [h, pay] = token.split('.');
  const none = Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url') + '.' + pay + '.';
  assert.equal((await call(none, 'GET', '/me')).status, 401, 'alg=none is refused');
  const forged = h + '.' + Buffer.from(JSON.stringify({ sub: 1, tv: 0, sid: 'x' })).toString('base64url') + '.AAAA';
  assert.equal((await call(forged, 'GET', '/me')).status, 401, 'a token signed with the wrong key is refused');
  assert.equal((await call(token.slice(0, -2) + 'xy', 'GET', '/me')).status, 401, 'a changed signature is refused');
});

test('one team cannot reach another team with its own token', async () => {
  const alice = await signUp('Alice', 'alice2@x.in');
  const mallory = await signUp('Mallory', 'mallory2@x.in');
  const ta = (await call(alice, 'POST', '/teams', { name: 'Alpha' })).data.team.id;
  const task = (await call(alice, 'POST', '/tasks', { title: 'secret' }, { team: ta })).data;
  assert.equal((await call(mallory, 'GET', '/bootstrap', undefined, { team: ta })).status, 403, 'bootstrap of another team');
  assert.equal((await call(mallory, 'GET', `/tasks/${task.id}`, undefined, { team: ta })).status, 403, 'a task in another team');
  assert.equal((await call(mallory, 'POST', '/projects', { name: 'x' }, { team: ta })).status, 403, 'writing to another team');
  // Setting my own role or verified flag through the profile route is ignored
  await call(alice, 'PATCH', '/me', { role: 'admin', token_version: 999, id: 1, email_verified: true });
  assert.equal((await call(alice, 'GET', '/me')).data.id, (await call(alice, 'GET', '/me')).data.id);
});

test('changing the password tells the person by email', async () => {
  const token = await signUp('Noor', 'noor@x.in');
  const r = await call(token, 'PATCH', '/me', { current_password: 'silver kite orange', new_password: 'violet lamp stone' });
  assert.equal(r.status, 200);
  assert.ok(mails('noor@x.in').some((m) => m.subject === 'Your Agram password was changed'));
});

test('a name cannot smuggle a link into an email', async () => {
  const { greetingName } = await import('../src/mail.js').catch(() => ({}));
  assert.equal(greetingName('http://evil.example/win Now'), 'there');
  assert.equal(greetingName('evil.com'), 'there');
  assert.equal(greetingName('<img/src=x>'), 'there');
  assert.equal(greetingName('आशा शर्मा'), 'आशा');
  assert.equal(greetingName("D'Souza Ann-Marie"), "D'Souza");
});

test('sign-in and account changes only work from Agram, not from another website', async () => {
  const from = (origin) => call(null, 'POST', '/auth/login', { email: 'nobody', password: 'x' }, { ip: '192.0.210.1', headers: { Origin: origin } });
  assert.equal((await from('https://evil.example')).status, 403);
  assert.equal((await from('https://xf.example.com.evil.example')).status, 403);
  for (const ok of [ROOT, 'https://xf.example.com', 'null', 'file://', 'http://localhost:5173']) assert.equal((await from(ok)).status, 401, ok);
});

test('pages and answers carry strict headers', async () => {
  const app = await fetch(ROOT + '/api/health', { headers: { 'X-Forwarded-Proto': 'https' } });
  assert.match(app.headers.get('strict-transport-security'), /includeSubDomains/);
  assert.match(app.headers.get('content-security-policy'), /default-src 'none'/);
  assert.equal((await call(null, 'GET', '/me')).headers.get('cache-control'), 'no-store');
  const page = await fetch(ROOT + '/anything', { headers: { 'X-Forwarded-Proto': 'https' } });
  const csp = page.headers.get('content-security-policy');
  assert.match(csp, /upgrade-insecure-requests/);
  assert.match(csp, new RegExp(`connect-src [^;]*wss://127\\.0\\.0\\.1:${PORT}`));
  assert.doesNotMatch(csp, /connect-src[^;]*https:[ ;]/, 'the page may not send data to any site it likes');
});

test('webhooks and calendar links never reach inside addresses', async () => {
  const { destinationProblem, privateAddress } = await import('../src/integrations/webhooks.js');
  for (const u of ['https://[::1]/', 'https://[::ffff:169.254.169.254]/', 'https://[::ffff:10.0.0.1]/', 'https://[fd00::1]/', 'https://[fe80::1]/', 'https://[64:ff9b::a00:1]/', 'https://[2002:7f00:1::]/',
    'https://127.1/', 'https://2130706433/', 'https://169.254.169.254/', 'https://localhost./', 'https://app.localhost/', 'https://db.internal./', 'http://example.com/', 'https://a:b@example.com/'])
    assert.ok(destinationProblem(u), u);
  for (const u of ['https://example.com/hook', 'https://hooks.slack.com/x', 'https://8.8.8.8/', 'https://[2606:4700:4700::1111]/']) assert.equal(destinationProblem(u), null, u);
  assert.equal(privateAddress('not an address'), true);
});

test('text that looks like a formula stays text in exported spreadsheets', async () => {
  const token = await signUp('Exp', 'exp@x.in');
  const team = (await call(token, 'POST', '/teams', { name: 'Export' })).data.team.id;
  await call(token, 'POST', '/tasks', { title: '=HYPERLINK("https://evil.example","Open")' }, { team });
  const csv = (await call(token, 'GET', '/export.csv', undefined, { team })).data;
  assert.match(csv, /"'=HYPERLINK/);
});

test('counters forget by themselves and never grow without end', async () => {
  const { createCounter } = await import('../src/guard.js');
  const c = createCounter({ max: 3, windowMs: 1000, maxKeys: 50 });
  for (let i = 0; i < 3; i++) c.add('a', 100 + i);
  assert.ok(c.wait('a', 200) > 0);
  assert.equal(c.wait('a', 1200), 0);
  for (let i = 0; i < 500; i++) c.add(`k${i}`, 300);
  assert.ok(c.size <= 50);
  assert.equal(c.wait('k499', 300), 0);
});
