import assert from 'node:assert/strict';
import { get as httpGet } from 'node:http';
import { readFileSync } from 'node:fs';

const origin = process.argv[2];
assert.ok(origin, 'Pass the Agram origin to check');
const version = JSON.parse(readFileSync(new URL('../server/package.json', import.meta.url), 'utf8')).version;
const query = 'utm_source=linkedin&utm_medium=organic_social&utm_campaign=one_real_project';
const expectedPages = [
  'about.html', 'small-team-project-management.html', 'turn-chat-into-tasks.html',
  'campus-event-planning.html', 'weekly-team-planning-template.html',
];
const download = '/templates/agram-weekly-team-plan.txt';
const fetchResponse = (url) => {
  if (!process.env.AGRAM_SMOKE_HOST) return fetch(url, {
    redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(10000),
  });
  assert.equal(url.protocol, 'http:', 'Host override is for the local HTTP image check');
  assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname), 'Host override requires loopback');
  return new Promise((resolve, reject) => {
    httpGet(url, {
      headers: { Host: process.env.AGRAM_SMOKE_HOST, 'Cache-Control': 'no-cache' },
      signal: AbortSignal.timeout(10000),
    }, (response) => {
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.once('error', reject);
      response.once('end', () => resolve(new Response(Buffer.concat(chunks), {
        status: response.statusCode, headers: response.headers,
      })));
    }).once('error', reject);
  });
};

const get = async (pathname) => {
  const res = await fetchResponse(new URL(pathname, origin));
  assert.equal(res.status, 200, pathname);
  return res;
};

const health = await (await get('/api/health')).json();
assert.equal(health.ok, true, 'healthy API');
assert.equal(health.version, version, 'expected server version');
const landing = await get('/?' + query);
assert.equal(landing.headers.get('x-agram-page'), 'site', 'LinkedIn must land on the public site');
assert.match(await landing.text(), /<title>Agram: tasks, chat, calls and notebooks for teams in India<\/title>/i);
const sitemap = await get('/sitemap.xml');
assert.match(sitemap.headers.get('content-type') ?? '', /xml/);
const urls = Array.from((await sitemap.text()).matchAll(/<loc>([^<]+)<\/loc>/g), ([, url]) => new URL(url).pathname);
for (const page of expectedPages) {
  assert.ok(urls.includes('/' + page), page + ' in sitemap');
  const response = await get('/' + page);
  assert.notEqual(response.headers.get('x-agram-page'), 'app', page + ' must not render the app');
  assert.match(await response.text(), /<link[^>]*rel="canonical"[^>]*href="https:\/\/agram\.querocura\.com\/[^"]+"/i, page);
}
assert.ok(!urls.includes('/app'), 'private app absent from sitemap');
const file = await get(download);
assert.match(file.headers.get('content-type') ?? '', /^text\/plain\b/i);
assert.match(await file.text(), /weekly team plan/i);
const app = await get('/app');
assert.equal(app.headers.get('x-agram-page'), 'app');
assert.match(app.headers.get('x-robots-tag') ?? '', /noindex/i);
console.log('Agram public checks passed: expected version, campaign landing, sitemap, five guides, planner and app noindex.');
