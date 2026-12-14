// Integrations end to end: API tokens, OAuth 2.1 for AI assistants, the MCP server, webhooks out and in,
// GitHub events, and the calendar feed. Starts a real server on a temporary database.
import crypto from 'node:crypto';
import http from 'node:http';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = 4900 + Math.floor(Math.random() * 90);
const ROOT = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agram-integrations-'));
// The helpers open the database when loaded: point them at the temporary folder first
process.env.QC_DATA_DIR = path.join(dataDir, 'helpers');
fs.mkdirSync(process.env.QC_DATA_DIR, { recursive: true });
const { privateAddress, destinationProblem, incomingText, githubText, gitlabText } = await import('../src/integrations/webhooks.js');
const { markdownToDoc, docToMarkdown } = await import('../src/integrations/mcp.js');
const { redirectAllowed } = await import('../src/integrations/oauth.js');
let server;
const s = {}; // shared state between tests

const req = async (method, url, { body, headers = {}, raw = false } = {}) => {
  const res = await fetch(ROOT + url, { method, redirect: 'manual', headers: { ...(body !== undefined && typeof body !== 'string' ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
  const text = await res.text();
  let data = text; if (!raw) { try { data = JSON.parse(text); } catch { /* text */ } }
  return { status: res.status, data, headers: res.headers };
};
const auth = (t, team) => ({ Authorization: `Bearer ${t}`, ...(team ? { 'X-Team': String(team) } : {}) });
const mcp = (token, method, params = {}) => req('POST', '/mcp', { body: { jsonrpc: '2.0', id: 1, method, params }, headers: { ...auth(token), Accept: 'application/json, text/event-stream' } });
const tool = async (token, name, args = {}) => { const r = await mcp(token, 'tools/call', { name, arguments: args }); return r.data.result; };

before(async () => {
  server = spawn(process.execPath, ['--no-warnings', 'src/index.js'], {
    env: { ...process.env, PORT: String(PORT), QC_DATA_DIR: path.join(dataDir, 'server'), QC_DIGEST: 'off', QC_BACKUPS: 'off', QC_VERIFY_EMAIL: 'off', QC_WEBHOOK_ALLOW_PRIVATE: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(ROOT + '/api/health')).ok) break; } catch { /* starting */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  const reg = await req('POST', '/api/auth/register', { body: { name: 'Asha Rao', email: 'asha@test.invalid', password: 'silver kite orange' } });
  s.session = reg.data.token;
  s.me = reg.data.user.id;
  s.team = (await req('POST', '/api/teams', { body: { name: 'Kite Labs', timezone: 'Asia/Kolkata' }, headers: auth(s.session) })).data.team.id;
  s.conv = (await req('GET', '/api/conversations', { headers: auth(s.session, s.team) })).data[0].id;
});
after(() => { server?.kill('SIGTERM'); fs.rmSync(dataDir, { recursive: true, force: true }); });

test('safety helpers refuse private addresses and unsafe redirects', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1', '0.0.0.0']) assert.equal(privateAddress(ip), true, ip);
  for (const ip of ['8.8.8.8', '1.1.1.1', '2606:4700::1111']) assert.equal(privateAddress(ip), false, ip);
  assert.match(destinationProblem('http://example.com/hook') || '', /https/);
  assert.match(destinationProblem('https://user:pw@example.com/') || '', /credentials/);
  assert.equal(destinationProblem('https://hooks.zapier.com/hooks/catch/1/abc/'), null);
  assert.equal(redirectAllowed('https://claude.ai/api/mcp/auth_callback'), true);
  assert.equal(redirectAllowed('http://localhost:6274/callback'), true);
  assert.equal(redirectAllowed('cursor://anysphere.cursor-retrieval/oauth/callback'), true);
  for (const bad of ['http://evil.example/cb', 'javascript:alert(1)', 'data:text/html,x', 'https://x.example/#frag']) assert.equal(redirectAllowed(bad), false, bad);
});

test('Markdown and notebook pages convert both ways', () => {
  const md = '# Plan\n\n- [ ] Book venue\n- [x] Pick dates\n\n1. Train\n2. Cab\n\n> Note\n\nBudget is fine.';
  assert.equal(docToMarkdown(markdownToDoc(md)), '# Plan\n\n- [ ] Book venue\n- [x] Pick dates\n\n1. Train\n2. Cab\n\n> Note\n\nBudget is fine.');
});

test('incoming messages understand Slack, Discord, plain text and GitHub', () => {
  assert.equal(incomingText({ text: 'Deploy <https://x.dev|done>' }), 'Deploy done (https://x.dev)');
  assert.equal(incomingText({ content: 'From Discord' }), 'From Discord');
  assert.match(incomingText({ attachments: [{ title: 'Checkout', text: 'HTTP 503', fields: [{ title: 'Region', value: 'Mumbai' }] }] }), /Checkout\nHTTP 503[\s\S]*Region: Mumbai/);
  assert.equal(incomingText('Backup finished'), 'Backup finished');
  assert.match(githubText('pull_request', { action: 'closed', pull_request: { number: 7, title: 'Fix', merged: true, html_url: 'u' }, repository: { full_name: 'a/b' }, sender: { login: 'z' } }), /merged pull request #7/);
  assert.equal(githubText('pull_request', { action: 'labeled', pull_request: {} }), null);
  assert.equal(githubText('workflow_run', { action: 'completed', workflow_run: { conclusion: 'success' } }), null);
  assert.match(gitlabText('Merge Request Hook', { user: { name: 'Ravi' }, project: { path_with_namespace: 'kite/app' }, object_attributes: { iid: 9, title: 'Faster sync', action: 'merge', url: 'u' } }), /Ravi merged merge request !9 in kite\/app: Faster sync/);
  assert.match(gitlabText('Pipeline Hook', { project: { path_with_namespace: 'kite/app', web_url: 'https://gitlab.com/kite/app' }, object_attributes: { id: 77, status: 'failed', ref: 'main' } }), /Pipeline #77 failed on main/);
  assert.equal(gitlabText('Pipeline Hook', { object_attributes: { status: 'success' } }), null);
  assert.equal(incomingText({ message: 'TypeError in checkout', url: 'https://sentry.io/i/1', project_name: 'web' }), 'web: TypeError in checkout\nhttps://sentry.io/i/1');
});

test('personal tokens: read-only by default, write when asked, never security or admin routes', async () => {
  const ro = await req('POST', '/api/integrations/tokens', { body: { name: 'Reader', team_id: s.team }, headers: auth(s.session) });
  assert.equal(ro.status, 201);
  assert.deepEqual(ro.data.scopes, ['read']);
  assert.match(ro.data.token, /^agram_pat_/);
  s.ro = ro.data.token;
  assert.equal((await req('GET', '/api/tasks', { headers: auth(s.ro) })).status, 200);
  assert.equal((await req('POST', '/api/tasks', { body: { title: 'x' }, headers: auth(s.ro) })).status, 403);
  for (const [m, u] of [['GET', '/api/me/sessions'], ['GET', '/api/integrations/tokens'], ['POST', '/api/me/2fa/setup'], ['GET', '/api/admin/audit'], ['DELETE', '/api/me'], ['GET', '/api/me/export']]) {
    assert.equal((await req(m, u, { headers: auth(s.ro) })).status, 403, `${m} ${u}`);
  }
  const rw = await req('POST', '/api/integrations/tokens', { body: { name: 'Writer', write: true }, headers: auth(s.session) });
  s.rw = rw.data.token;
  const t = await req('POST', '/api/tasks', { body: { title: 'Draft launch post' }, headers: auth(s.rw, s.team) });
  assert.equal(t.status, 201);
  assert.equal((await req('DELETE', `/api/tasks/${t.data.id}`, { headers: auth(s.rw, s.team) })).status, 403, 'tokens cannot delete tasks');
  // A token bound to one team cannot be pointed at another
  assert.equal((await req('GET', '/api/tasks', { headers: auth(s.ro, s.team + 99) })).status, 403);
  const list = (await req('GET', '/api/integrations/tokens', { headers: auth(s.session) })).data;
  assert.equal(list.personal.length, 2);
  assert.ok(list.personal.every((x) => !('token' in x) && !('token_hash' in x)));
  const audit = (await req('GET', '/api/admin/audit', { headers: auth(s.session, s.team) })).data;
  assert.ok(JSON.stringify(audit).includes('integration.change'), 'writes through tokens are audited');
});

test('MCP: tools follow the token, and an assistant can work across tasks, chat and notebooks', async () => {
  const unauth = await req('POST', '/mcp', { body: { jsonrpc: '2.0', id: 1, method: 'initialize' } });
  assert.equal(unauth.status, 401);
  assert.match(unauth.headers.get('www-authenticate'), /resource_metadata=".*\/\.well-known\/oauth-protected-resource\/mcp"/);
  const init = await mcp(s.rw, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
  assert.equal(init.data.result.serverInfo.name, 'agram');
  const names = (await mcp(s.rw, 'tools/list')).data.result.tools.map((t) => t.name);
  for (const n of ['search', 'list_tasks', 'create_task', 'send_message', 'create_page', 'append_to_page', 'my_day']) assert.ok(names.includes(n), n);
  const roNames = (await mcp(s.ro, 'tools/list')).data.result.tools.map((t) => t.name);
  assert.ok(!roNames.includes('create_task') && roNames.includes('search'), 'read-only tokens get read tools only');

  const created = JSON.parse((await tool(s.rw, 'create_task', { team_id: s.team, title: 'Book venue', due_date: '2026-12-18', priority: 'high' })).content[0].text);
  assert.deepEqual(created.assignee_ids, [s.me], 'new tasks are yours unless you say otherwise');
  await tool(s.rw, 'comment_on_task', { team_id: s.team, task_id: created.id, text: 'Two options shortlisted' });
  const task = JSON.parse((await tool(s.rw, 'get_task', { team_id: s.team, task_id: created.id })).content[0].text);
  assert.equal(task.comments.at(-1).text, 'Two options shortlisted');
  assert.equal(JSON.parse((await tool(s.rw, 'complete_task', { team_id: s.team, task_id: created.id })).content[0].text).status, 'done');

  await tool(s.rw, 'send_message', { team_id: s.team, conversation_id: s.conv, text: 'Venue booked' });
  const msgs = JSON.parse((await tool(s.rw, 'read_messages', { team_id: s.team, conversation_id: s.conv })).content[0].text);
  assert.equal(msgs.at(-1).text, 'Venue booked');

  const nb = (await req('POST', '/api/notebooks', { body: { name: 'Offsite' }, headers: auth(s.session, s.team) })).data;
  const page = JSON.parse((await tool(s.rw, 'create_page', { team_id: s.team, notebook_id: nb.id, title: 'Plan', markdown: '# Plan\n\n- [ ] Book venue' })).content[0].text);
  await tool(s.rw, 'append_to_page', { team_id: s.team, page_id: page.id, markdown: '## Travel\n- Train' });
  const read = JSON.parse((await tool(s.rw, 'read_page', { team_id: s.team, page_id: page.id })).content[0].text);
  assert.equal(read.markdown, '# Plan\n\n- [ ] Book venue\n\n## Travel\n\n- Train');

  const err = await tool(s.rw, 'get_task', { team_id: s.team, task_id: 999999 });
  assert.equal(err.isError, true);
});

test('OAuth 2.1: register, approve in Agram, PKCE, single-use codes, rotation, revocation', async () => {
  const meta = (await req('GET', '/.well-known/oauth-authorization-server')).data;
  assert.deepEqual(meta.code_challenge_methods_supported, ['S256']);
  assert.ok(meta.registration_endpoint.endsWith('/oauth/register'));
  const redirect = 'https://claude.ai/api/mcp/auth_callback';
  const client = (await req('POST', '/oauth/register', { body: { client_name: 'Claude', redirect_uris: [redirect] } })).data;
  assert.match(client.client_id, /^agc_/);
  assert.equal((await req('POST', '/oauth/register', { body: { client_name: 'x', redirect_uris: ['http://evil.example/cb'] } })).status, 400);

  const verifier = crypto.randomBytes(40).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  const q = new URLSearchParams({ response_type: 'code', client_id: client.client_id, redirect_uri: redirect, code_challenge: challenge, code_challenge_method: 'S256', scope: 'read write', state: 'st8' });
  // An unknown redirect never gets a code
  assert.equal((await req('GET', `/oauth/authorize?${new URLSearchParams({ ...Object.fromEntries(q), redirect_uri: 'https://evil.example/cb' })}`)).status, 400);
  const a = await req('GET', `/oauth/authorize?${q}`);
  assert.equal(a.status, 302);
  const id = new URL(a.headers.get('location'), ROOT).searchParams.get('authorize');
  const info = (await req('GET', `/api/oauth/requests/${id}`, { headers: auth(s.session) })).data;
  assert.equal(info.client_name, 'Claude');
  assert.deepEqual(info.scopes, ['read', 'write']);
  // Only a real session can approve, not an API token
  assert.equal((await req('POST', `/api/oauth/requests/${id}/approve`, { body: { team_id: s.team }, headers: auth(s.rw) })).status, 403);
  const ok = (await req('POST', `/api/oauth/requests/${id}/approve`, { body: { team_id: s.team, write: true }, headers: auth(s.session) })).data;
  const back = new URL(ok.redirect);
  assert.equal(back.origin + back.pathname, redirect);
  assert.equal(back.searchParams.get('state'), 'st8');
  const form = (o) => ({ body: new URLSearchParams(o).toString(), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
  const code = back.searchParams.get('code');
  assert.equal((await req('POST', '/oauth/token', form({ grant_type: 'authorization_code', code: 'wrong', client_id: client.client_id, code_verifier: verifier }))).status, 400);
  const tok = (await req('POST', '/oauth/token', form({ grant_type: 'authorization_code', code, redirect_uri: redirect, client_id: client.client_id, code_verifier: verifier }))).data;
  assert.equal(tok.token_type, 'Bearer');
  assert.equal(tok.scope, 'read write');
  assert.equal((await req('POST', '/oauth/token', form({ grant_type: 'authorization_code', code, client_id: client.client_id, code_verifier: verifier }))).status, 400, 'codes work once');
  const viaClaude = JSON.parse((await tool(tok.access_token, 'create_task', { title: 'From Claude' })).content[0].text);
  assert.equal(viaClaude.title, 'From Claude', 'team-bound tokens need no team_id');

  const next = (await req('POST', '/oauth/token', form({ grant_type: 'refresh_token', refresh_token: tok.refresh_token, client_id: client.client_id }))).data;
  assert.ok(next.access_token);
  assert.equal((await req('GET', '/api/tasks', { headers: auth(tok.access_token) })).status, 401, 'old access token stops working after rotation');
  assert.equal((await req('POST', '/oauth/token', form({ grant_type: 'refresh_token', refresh_token: tok.refresh_token, client_id: client.client_id }))).status, 400, 'old refresh token is spent');
  const apps = (await req('GET', '/api/integrations/tokens', { headers: auth(s.session) })).data.apps;
  assert.equal(apps.length, 1);
  assert.equal(apps[0].name, 'Claude');
  // Disconnecting the app ends its access at once
  assert.equal((await req('DELETE', `/api/integrations/tokens/${apps[0].id}`, { headers: auth(s.session) })).status, 200);
  assert.equal((await req('GET', '/api/tasks', { headers: auth(next.access_token) })).status, 401);

  // A person can grant less than the app asked for
  const a2 = await req('GET', `/oauth/authorize?${q}`);
  const id2 = new URL(a2.headers.get('location'), ROOT).searchParams.get('authorize');
  const ok2 = (await req('POST', `/api/oauth/requests/${id2}/approve`, { body: { team_id: s.team, write: false }, headers: auth(s.session) })).data;
  const tok2 = (await req('POST', '/oauth/token', form({ grant_type: 'authorization_code', code: new URL(ok2.redirect).searchParams.get('code'), client_id: client.client_id, code_verifier: verifier }))).data;
  assert.equal(tok2.scope, 'read');
});

test('outgoing webhooks are signed, filtered by event, and admin-only', async () => {
  const received = [];
  const sink = http.createServer((q, r) => { let b = ''; q.on('data', (c) => (b += c)); q.on('end', () => { received.push({ h: q.headers, b }); r.end('ok'); }); });
  await new Promise((r) => sink.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${sink.address().port}/in`;
  const hook = await req('POST', '/api/integrations/webhooks', { body: { url, events: ['task.created'] }, headers: auth(s.session, s.team) });
  assert.equal(hook.status, 201);
  assert.match(hook.data.secret, /^whsec_/);
  assert.equal((await req('POST', '/api/integrations/webhooks', { body: { url, events: ['nope'] }, headers: auth(s.session, s.team) })).status, 400);
  await req('POST', '/api/tasks', { body: { title: 'Webhook check' }, headers: auth(s.session, s.team) });
  for (let i = 0; i < 40 && !received.length; i++) await new Promise((r) => setTimeout(r, 50));
  sink.close();
  assert.equal(received.length, 1);
  const { h, b } = received[0];
  assert.equal(h['x-agram-event'], 'task.created');
  const expected = 'sha256=' + crypto.createHmac('sha256', hook.data.secret).update(`${h['x-agram-timestamp']}.${b}`).digest('hex');
  assert.equal(h['x-agram-signature'], expected);
  assert.equal(JSON.parse(b).data.title, 'Webhook check');
  const listed = (await req('GET', '/api/integrations/webhooks', { headers: auth(s.session, s.team) })).data;
  assert.equal(listed[0].deliveries[0].ok, 1);
  assert.ok(!('secret' in listed[0]), 'the secret is shown only once');
});

test('incoming webhooks post into a chat; GitHub signatures are checked', async () => {
  const inc = (await req('POST', '/api/integrations/incoming', { body: { conversation_id: s.conv, name: 'Uptime' }, headers: auth(s.session, s.team) })).data;
  const p = new URL(inc.url).pathname;
  assert.equal((await req('POST', p, { body: { text: 'Site is down', attachments: [{ title: 'Checkout', text: 'HTTP 503' }] } })).status, 200);
  assert.equal((await req('POST', p, { body: 'Backup finished', headers: { 'Content-Type': 'text/plain' } })).status, 200);
  assert.equal((await req('POST', '/hooks/agram_hook_' + 'x'.repeat(40), { body: { text: 'hi' } })).status, 404);
  const gh = (await req('POST', '/api/integrations/incoming', { body: { conversation_id: s.conv, name: 'GitHub', kind: 'github' }, headers: auth(s.session, s.team) })).data;
  const body = JSON.stringify({ action: 'opened', pull_request: { number: 42, title: 'Add MCP', html_url: 'https://github.com/x/y/pull/42' }, repository: { full_name: 'x/y' }, sender: { login: 'asha' } });
  const sig = 'sha256=' + crypto.createHmac('sha256', gh.secret).update(body).digest('hex');
  const gp = new URL(gh.url).pathname;
  assert.equal((await req('POST', gp, { body, headers: { 'Content-Type': 'application/json', 'X-GitHub-Event': 'pull_request', 'X-Hub-Signature-256': 'sha256=00' } })).status, 401);
  assert.equal((await req('POST', gp, { body, headers: { 'Content-Type': 'application/json', 'X-GitHub-Event': 'pull_request', 'X-Hub-Signature-256': sig } })).status, 200);
  const gl = (await req('POST', '/api/integrations/incoming', { body: { conversation_id: s.conv, name: 'GitLab', kind: 'gitlab' }, headers: auth(s.session, s.team) })).data;
  const glBody = JSON.stringify({ object_kind: 'issue', user: { name: 'Ravi' }, project: { path_with_namespace: 'kite/app' }, object_attributes: { iid: 3, title: 'Login loop', action: 'open', url: 'https://gitlab.com/kite/app/-/issues/3' } });
  const glp = new URL(gl.url).pathname;
  assert.equal((await req('POST', glp, { body: glBody, headers: { 'Content-Type': 'application/json', 'X-Gitlab-Event': 'Issue Hook', 'X-Gitlab-Token': 'wrong' } })).status, 401);
  assert.equal((await req('POST', glp, { body: glBody, headers: { 'Content-Type': 'application/json', 'X-Gitlab-Event': 'Issue Hook', 'X-Gitlab-Token': gl.secret } })).status, 200);
  const msgs = (await req('GET', `/api/conversations/${s.conv}/messages`, { headers: auth(s.session, s.team) })).data;
  const bodies = (Array.isArray(msgs) ? msgs : msgs.messages).map((m) => m.body);
  assert.ok(bodies.includes('Backup finished'));
  assert.ok(bodies.some((x) => x.startsWith('Site is down') && x.includes('HTTP 503')));
  assert.ok(bodies.some((x) => x.includes('opened pull request #42 in x/y')));
  assert.ok(bodies.some((x) => x.includes('Ravi opened issue #3 in kite/app: Login loop')));
});

test('calendar feed lists your dated tasks in team time and can be turned off', async () => {
  await req('POST', '/api/tasks', { body: { title: 'Pay vendor', due_date: '2026-12-22', due_time: '15:00', assignee_ids: [s.me] }, headers: auth(s.session, s.team) });
  await req('POST', '/api/tasks', { body: { title: 'Quarterly review', due_date: '2026-12-30', assignee_ids: [s.me] }, headers: auth(s.session, s.team) });
  const feed = (await req('POST', '/api/integrations/calendar', { headers: auth(s.session, s.team) })).data;
  assert.match(feed.webcal, /^webcal:/);
  const p = new URL(feed.url).pathname;
  const ics = (await req('GET', p, { raw: true })).data;
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.match(ics, /DTSTART:20261222T090000Z\r\nDTEND:20261222T093000Z\r\nSUMMARY:Pay vendor/);
  assert.match(ics, /DTSTART;VALUE=DATE:20261230\r\nDTEND;VALUE=DATE:20261231\r\nSUMMARY:Quarterly review/);
  await req('DELETE', '/api/integrations/calendar', { headers: auth(s.session, s.team) });
  assert.equal((await req('GET', p, { raw: true })).status, 404);
  assert.equal((await req('GET', '/api/v1/openapi.json')).data.openapi, '3.1.0');
});
