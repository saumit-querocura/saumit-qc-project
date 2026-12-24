import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('Google sign-up requires state, creates a verified account, and consumes its ticket once', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agram-google-'));
  const port = 6100 + Math.floor(Math.random() * 500);
  const base = `http://127.0.0.1:${port}`;
  const mock = path.join(dir, 'mock-google.mjs');
  fs.writeFileSync(mock, `const original = globalThis.fetch;
globalThis.fetch = (url, options) => {
  if (url === 'https://oauth2.googleapis.com/token') return Promise.resolve(new Response(JSON.stringify({access_token:'test-access-token'}), {status:200}));
  if (url === 'https://openidconnect.googleapis.com/v1/userinfo') return Promise.resolve(new Response(JSON.stringify({sub:'google-user-1',email:'google@example.test',email_verified:true,name:'Google User'}), {status:200}));
  return original(url, options);
};`);
  const server = spawn(process.execPath, ['--import', mock, '--no-warnings', 'src/index.js'], {
    env: { ...process.env, PORT: String(port), QC_DATA_DIR: dir, QC_DIGEST: 'off', QC_BACKUPS: 'off', QC_PUBLIC_URL: 'https://agram.example.test', QC_GOOGLE_CLIENT_ID: 'test-client', QC_GOOGLE_CLIENT_SECRET: 'test-secret', QC_VERIFY_EMAIL: 'off' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  server.stderr.on('data', d => { log += d; });
  try {
    let up = false;
    for (let i = 0; i < 200 && !up; i++) { // up to 20 s: shared CI machines can be slow to start a process
      try { up = (await fetch(`${base}/api/health`)).ok; } catch { /* starting */ }
      if (!up) await new Promise(r => setTimeout(r, 100));
    }
    assert.ok(up, `server did not start: ${log}`);
    assert.equal((await (await fetch(`${base}/api/health`)).json()).google_sign_in, true);
    const start = await fetch(`${base}/api/auth/google/start`, { redirect: 'manual' });
    assert.equal(start.status, 302, log);
    const state = new URL(start.headers.get('location')).searchParams.get('state');
    const cookie = start.headers.get('set-cookie').split(';')[0];
    const wrong = await fetch(`${base}/api/auth/google/callback?state=wrong&code=good`, { headers: { cookie }, redirect: 'manual' });
    assert.match(wrong.headers.get('location'), /google_error=/);
    const callback = await fetch(`${base}/api/auth/google/callback?state=${state}&code=good`, { headers: { cookie }, redirect: 'manual' });
    assert.equal(callback.headers.get('location'), '/app?google=1');
    const ticket = callback.headers.get('set-cookie').split(';')[0];
    const complete = await fetch(`${base}/api/auth/google/complete`, { method: 'POST', headers: { cookie: ticket } });
    assert.equal(complete.status, 200, log);
    const result = await complete.json();
    assert.equal(result.user.email_verified, true);
    assert.equal(result.user.email, 'google@example.test');
    assert.ok(result.token);
    assert.equal((await fetch(`${base}/api/auth/google/complete`, { method: 'POST', headers: { cookie: ticket } })).status, 401);
    assert.equal((await fetch(`${base}/api/auth/google/start`, { redirect: 'manual' })).status, 302);
    // An old team invite never stops someone from signing in; signing up with one says so
    assert.equal((await fetch(`${base}/api/auth/google/start?invite=DEADBEEF&from=login`, { redirect: 'manual' })).status, 302);
    assert.equal((await fetch(`${base}/api/auth/google/start?invite=DEADBEEF`, { redirect: 'manual' })).status, 403);
  } finally {
    server.kill('SIGTERM');
    await new Promise(r => server.once('exit', r));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
