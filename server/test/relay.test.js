// Call relays: several providers at once, short-lived per-person logins, failover, and the relay-only policy.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { coturnLogin } from '../src/relay.js';

const PORT = 5500 + Math.floor(Math.random() * 300);
const BASE = `http://127.0.0.1:${PORT}/api`;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xf-relay-'));
let server, fake, fakeUrl;
const seen = [];
let cfDown = false;
const call = async (token, method, url, body, team) => {
  const r = await fetch(BASE + url, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(team ? { 'X-Team': String(team) } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, data: await r.json().catch(() => ({})) };
};

before(async () => {
  // A stand-in for Cloudflare's TURN API
  fake = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => {
      seen.push({ url: req.url, auth: req.headers.authorization, body: JSON.parse(body || '{}') });
      if (cfDown) { res.writeHead(503); return res.end(); }
      if (req.headers.authorization !== 'Bearer cf-token' || !req.url.startsWith('/turn/keys/key123/credentials/generate-ice-servers')) { res.writeHead(401); return res.end(); }
      res.writeHead(201, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ iceServers: [
        { urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.cloudflare.com:53'] },
        { urls: ['turn:turn.cloudflare.com:3478?transport=udp', 'turn:turn.cloudflare.com:53?transport=udp', 'turns:turn.cloudflare.com:443?transport=tcp'], username: 'cfuser', credential: 'cfpass' },
      ] }));
    });
  });
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  fakeUrl = `http://127.0.0.1:${fake.address().port}`;
  server = spawn(process.execPath, ['--no-warnings', 'src/index.js'], { env: { ...process.env, PORT: String(PORT), QC_DATA_DIR: dir, QC_DIGEST: 'off', QC_BACKUPS: 'off', QC_VERIFY_EMAIL: 'off', QC_PUBLIC_URL: 'https://xf.example.com',
    QC_CF_TURN_KEY_ID: 'key123', QC_CF_TURN_TOKEN: 'cf-token', QC_CF_TURN_API: fakeUrl, QC_TURN_URL: 'turn:relay.example.in:3478,turns:relay.example.in:5349', QC_TURN_SECRET: 'coturn-secret', QC_TURN_TTL: '3600' }, stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { try { if ((await fetch(BASE + '/health')).ok) return; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 100)); }
  throw new Error('server did not start');
});
after(async () => { await new Promise((r) => { server.once('exit', r); server.kill('SIGTERM'); }); fake.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test("coturn logins follow coturn's shared-secret scheme and expire", () => {
  const l = coturnLogin('s3cret', 't1-u2', 600, 1_700_000_000_000);
  assert.equal(l.username, '1700000600:t1-u2');
  assert.equal(l.credential, crypto.createHmac('sha1', 's3cret').update('1700000600:t1-u2').digest('base64'));
});

test('each person gets every relay with their own short-lived login; keys stay on the server', async () => {
  const admin = await call(null, 'POST', '/auth/register', { name: 'Asha Admin', email: 'asha@x.in', password: 'silver kite orange' });
  const team = (await call(admin.data.token, 'POST', '/teams', { name: 'Relay Co' })).data.team.id;
  const code = (await call(admin.data.token, 'GET', '/bootstrap', undefined, team)).data.team.invite_code;
  const member = await call(null, 'POST', '/auth/register', { name: 'Ravi', email: 'ravi@x.in', password: 'river bright mango', invite_code: code });

  const a = (await call(admin.data.token, 'GET', '/calls/config', undefined, team)).data;
  assert.equal(a.relay, true);
  assert.equal(a.relay_only, false);
  const urls = a.iceServers.flatMap((s) => [].concat(s.urls));
  assert.ok(urls.includes('turns:turn.cloudflare.com:443?transport=tcp'));
  assert.ok(urls.includes('turns:relay.example.in:5349'));
  assert.ok(!urls.some((u) => /:53\?/.test(u)), 'port 53 addresses are dropped');
  const co = a.iceServers.find((s) => [].concat(s.urls).includes('turn:relay.example.in:3478'));
  assert.match(co.username, /^\d+:t\d+-u\d+$/);
  assert.ok(Number(co.username.split(':')[0]) - Date.now() / 1000 <= 3600 + 5);
  assert.ok(!JSON.stringify(a).includes('cf-token') && !JSON.stringify(a).includes('coturn-secret'));
  assert.ok(a.iceServers.every((s) => !('provider' in s)));
  assert.deepEqual(a.providers.map((p) => [p.name, p.ok]), [['cloudflare', true], ['coturn', true]]);
  assert.equal(seen.at(-1).body.ttl, 3600);

  const m = (await call(member.data.token, 'GET', '/calls/config', undefined, team)).data;
  assert.equal(m.providers, undefined, 'only admins see provider health');
  assert.notEqual(m.iceServers.find((s) => [].concat(s.urls).includes('turn:relay.example.in:3478')).username, co.username);
  // Cached: asking again doesn't call Cloudflare again
  const before = seen.length;
  await call(member.data.token, 'GET', '/calls/config', undefined, team);
  assert.equal(seen.length, before);

  // Relay-only policy: admins only, audited, and visible to everyone
  assert.equal((await call(member.data.token, 'PUT', '/calls/policy', { relay_only: true }, team)).status, 403);
  assert.equal((await call(admin.data.token, 'PUT', '/calls/policy', { relay_only: true }, team)).status, 200);
  assert.equal((await call(member.data.token, 'GET', '/calls/config', undefined, team)).data.relay_only, true);
  const log = (await call(admin.data.token, 'GET', '/admin/audit', undefined, team)).data;
  assert.ok(JSON.stringify(log).includes('policy.calls_relay_only'));
  globalThis.__ctx = { admin: admin.data.token, team };
});

test('if one provider fails, calls still get the others', async () => {
  cfDown = true;
  const other = await call(null, 'POST', '/auth/register', { name: 'Nisha', email: 'nisha@x.in', password: 'green paper lamp' });
  const code = (await call(globalThis.__ctx.admin, 'GET', '/bootstrap', undefined, globalThis.__ctx.team)).data.team.invite_code;
  await call(other.data.token, 'POST', '/teams/join', { code });
  const c = (await call(globalThis.__ctx.admin, 'GET', '/calls/config', undefined, globalThis.__ctx.team)).data; // admin is cached
  assert.equal(c.relay, true);
  const n = await call(other.data.token, 'GET', '/calls/config', undefined, globalThis.__ctx.team);
  const urls = (n.data.iceServers || []).flatMap((s) => [].concat(s.urls));
  assert.ok(urls.includes('turn:relay.example.in:3478'));
  assert.ok(!urls.some((u) => u.includes('cloudflare.com') && u.startsWith('turn')));
  cfDown = false;
});
