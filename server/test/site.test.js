// The website at the public address's front page; the app at /app (and at "/" on the office network).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = 5800 + Math.floor(Math.random() * 300);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xf-site-'));
const client = path.join(dir, 'client');
let server;
const get = (p, host = 'agram.example.in') => new Promise((resolve, reject) => {
  http.get({ host: '127.0.0.1', port: PORT, path: p, headers: { Host: host } }, (res) => {
    let body = ''; res.on('data', (d) => { body += d; }); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
  }).on('error', reject);
});

before(async () => {
  fs.mkdirSync(path.join(client, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(client, 'index.html'), '<title>APP</title>');
  fs.writeFileSync(path.join(client, 'home.html'), '<title>SITE</title>');
  fs.writeFileSync(path.join(client, 'assets', 'a.js'), 'x');
  fs.mkdirSync(path.join(client, 'templates'));
  for (const file of ['robots.txt', 'about.html', 'sitemap.xml', 'weekly-team-planning-template.html', 'templates/agram-weekly-team-plan.txt']) fs.copyFileSync(new URL('../../client/public/' + file, import.meta.url), path.join(client,file));
  server = spawn(process.execPath, ['--no-warnings', 'src/index.js'], { env: { ...process.env, PORT: String(PORT), QC_DATA_DIR: path.join(dir, 'data'), QC_CLIENT_DIR: client, QC_DIGEST: 'off', QC_BACKUPS: 'off', QC_PUBLIC_URL: 'https://agram.example.in', QC_VERIFY_EMAIL: 'off' }, stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { try { if ((await get('/api/health')).status === 200) return; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 100)); }
  throw new Error('server did not start');
});
after(async () => { await new Promise((r) => { server.once('exit', r); server.kill('SIGTERM'); }); fs.rmSync(dir, { recursive: true, force: true }); });

test('visitors to the public address see the website; the app is at /app', async () => {
  const home = await get('/');
  assert.match(home.body, /SITE/);
  assert.equal(home.headers['x-agram-page'], 'site');
  const appPage = await get('/app');
  assert.match(appPage.body, /APP/);
  assert.equal(appPage.headers['x-agram-page'], 'app');
  assert.equal(appPage.headers['x-robots-tag'], 'noindex');
  assert.match(appPage.headers['permissions-policy'], /microphone=\(self\)/);
  assert.equal((await get('/index.html')).headers.location, '/');
  const r = await get('/home.html');
  assert.equal(r.status, 301);
  assert.equal(r.headers.location, '/');
});

test('links for the app still open the app', async () => {
  for (const p of ['/?reset=abc', '/?join=ABCD1234', '/join/ABCD1234', '/app?signup=1', '/anything/else']) assert.match((await get(p)).body, /APP/, p);
  const slash = await get('/app/?signup=1');
  assert.equal(slash.status, 301);
  assert.equal(slash.headers.location, '/app?signup=1');
});

test('any public domain shows the website; the office network (IPs, computer names, .local) gets the app', async () => {
  for (const host of ['laptop-n88.tail37cd2d.ts.net', 'www.agram.example.in']) assert.match((await get('/', host)).body, /SITE/, host);
  for (const host of [`127.0.0.1:${PORT}`, `192.168.1.20:${PORT}`, 'localhost', 'desktop-abc:4300', 'office-pc.local', '[::1]']) assert.match((await get('/', host)).body, /APP/, host);
});

test("strangers on the public address never learn a team's name; the office network still can", async () => {
  const post = (p, body, token) => new Promise((resolve, reject) => {
    const data = JSON.stringify(body);
    const r = http.request({ host: '127.0.0.1', port: PORT, path: p, method: 'POST', headers: { Host: `127.0.0.1:${PORT}`, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data), ...(token ? { Authorization: `Bearer ${token}` } : {}) } }, (res) => {
      let b = ''; res.on('data', (d) => { b += d; }); res.on('end', () => resolve(JSON.parse(b || '{}')));
    });
    r.on('error', reject); r.end(data);
  });
  const reg = await post('/api/auth/register', { name: 'Founder', email: 'f@x.in', password: 'silver kite orange' });
  await post('/api/teams', { name: 'Secret Founding Team' }, reg.token);
  const pub = JSON.parse((await get('/api/health', 'agram.example.in')).body);
  assert.equal(pub.team, null);
  assert.equal(pub.team_id, null);
  assert.ok(!JSON.stringify(pub).includes('Secret'));
  const lan = JSON.parse((await get('/api/health', `192.168.1.20:${PORT}`)).body);
  assert.equal(lan.team, 'Secret Founding Team', 'older desktop apps on the office network still find their team');
});

test('built files keep long caching; the API is untouched', async () => {
  assert.match((await get('/assets/a.js')).headers['cache-control'], /immutable/);
  const api = await get('/api/nope');
  assert.equal(api.status, 401);
  assert.doesNotMatch(api.body, /APP|SITE/);
});

test('campaign landing is public, canonical aliases preserve attribution, and app links stay noindex', async () => {
  const query = '?utm_source=linkedin&utm_medium=organic_social&utm_campaign=one_real_project';
  const landing = await get('/' + query);
  assert.equal(landing.headers['x-agram-page'], 'site');
  assert.equal(landing.headers['x-robots-tag'], undefined);
  for (const alias of ['/home.html', '/index.html']) {
    const r = await get(alias + query);
    assert.equal(r.status, 301);
    assert.equal(r.headers.location, '/' + query);
  }
  for (const p of ['/?reset=abc&utm_source=linkedin', '/?join=1234&utm_source=linkedin', '/?signup=1', '/?future_app_action=1', '/index.html?reset=abc', '/home.html?join=1234', '/app'+query]) {
    const r = await get(p);
    assert.equal(r.headers['x-robots-tag'], 'noindex', p);
    assert.match(r.body, /APP/, p);
  }
  assert.match((await get('/' + query, 'localhost')).body, /APP/);
});

test('search crawlers receive the public site, while API and app remain separate', async () => {
  for (const agent of ['Googlebot', 'bingbot', 'OAI-SearchBot']) {
    const fetchAs = p => fetch('http://127.0.0.1:' + PORT + p, { headers:{host:'agram.example.in','user-agent':agent} });
    const rules = await (await fetchAs('/robots.txt')).text();
    assert.match(rules,/User-agent: \*/);
    assert.match(rules,/Disallow: \/api\//);
    assert.doesNotMatch(rules,/Disallow: \/app/);
    const app = await fetchAs('/app');
    assert.equal(app.headers.get('x-robots-tag'), 'noindex');
    const about = await fetchAs('/about.html');
    assert.equal(about.status, 200);
    assert.equal(about.headers.get('x-robots-tag'), null);
    assert.match(await about.text(), /<h1>What is Agram\?<\/h1>/);
  }
});

test('weekly planning resource remains publicly discoverable and downloadable', async () => {
  const sitemap = await get('/sitemap.xml');
  assert.equal(sitemap.status, 200);
  assert.match(sitemap.headers['content-type'], /xml/);
  assert.equal([...sitemap.body.matchAll(/<loc>/g)].length, 10);
  assert.match(sitemap.body, /weekly-team-planning-template\.html<\/loc>/);
  const guide = await get('/weekly-team-planning-template.html');
  assert.equal(guide.status, 200);
  assert.match(guide.body, /href="\/templates\/agram-weekly-team-plan\.txt"/);
  const template = await get('/templates/agram-weekly-team-plan.txt');
  assert.equal(template.status, 200);
  assert.match(template.headers['content-type'], /text\/plain/);
  assert.match(template.body, /weekly/i);
  assert.doesNotMatch(template.body, /<!doctype html>/i);
});
