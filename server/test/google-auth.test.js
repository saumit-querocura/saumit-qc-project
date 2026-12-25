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

    // The Android and Windows apps: Google opens in the browser, which shows a code to type into the app
    const post = async (route, body) => {
      const r = await fetch(`${base}/api/auth/google/app/${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      return { status: r.status, body: await r.json() };
    };
    const inBrowser = async (url) => {
      const r = await fetch(`${base}/api/auth/google/callback?state=${new URL(url).searchParams.get('state')}&code=good`, { redirect: 'manual' });
      const html = await r.text();
      return { status: r.status, headers: r.headers, html, code: html.match(/class="code">(\d{3} \d{3})</)?.[1] };
    };
    assert.equal((await post('start', { invite: 'DEADBEEF' })).status, 403);
    assert.equal((await post('start', { invite: 'DEADBEEF', from: 'login' })).status, 200);
    const app = (await post('start', {})).body;
    assert.match(app.url, /^https:\/\/accounts\.google\.com\//);
    assert.ok(!app.url.includes(app.handoff), 'the app secret never reaches the browser');
    assert.equal((await post('complete', { handoff: app.handoff, code: '000000' })).status, 409);
    const page = await inBrowser(app.url);
    assert.equal(page.status, 200, log);
    assert.equal(page.headers.get('cache-control'), 'no-store');
    assert.ok(page.code && !page.html.includes(app.handoff));
    assert.equal(page.headers.get('set-cookie').includes('agram_google_ticket'), false);
    // The code alone, or with another app's secret, opens nothing
    assert.equal((await post('complete', { code: page.code })).status, 410);
    const other = (await post('start', {})).body;
    assert.equal((await post('complete', { handoff: other.handoff, code: page.code })).status, 409);
    const signedIn = await post('complete', { handoff: app.handoff, code: page.code });
    assert.equal(signedIn.status, 200, log);
    assert.equal(signedIn.body.user.email, 'google@example.test');
    assert.ok(signedIn.body.token);
    assert.equal((await post('complete', { handoff: app.handoff, code: page.code })).status, 410, 'works once');
    assert.equal((await inBrowser(app.url)).code, undefined, 'the Google link works once');
    // Five wrong codes end the attempt, even if the right one follows
    const guessed = await inBrowser(other.url);
    const wrongCode = guessed.code === '111 111' ? '222222' : '111111';
    const answers = [];
    for (let i = 0; i < 5; i++) answers.push((await post('complete', { handoff: other.handoff, code: wrongCode })).status);
    assert.deepEqual(answers, [401, 401, 401, 401, 410]);
    assert.equal((await post('complete', { handoff: other.handoff, code: guessed.code })).status, 410);
  } finally {
    server.kill('SIGTERM');
    await new Promise(r => server.once('exit', r));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
