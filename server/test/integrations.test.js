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
import { DatabaseSync } from 'node:sqlite';

const PORT = 4900 + Math.floor(Math.random() * 90);
const ROOT = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agram-integrations-'));
// The helpers open the database when loaded: point them at the temporary folder first
process.env.QC_DATA_DIR = path.join(dataDir, 'helpers');
fs.mkdirSync(process.env.QC_DATA_DIR, { recursive: true });
const { privateAddress, destinationProblem, incomingText, githubText, gitlabText } = await import('../src/integrations/webhooks.js');
const { markdownToDoc, docToMarkdown, withMentions, apiErrorMessage, takeToolCall, cursor } = await import('../src/integrations/mcp.js');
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
    env: { ...process.env, PORT: String(PORT), QC_DATA_DIR: path.join(dataDir, 'server'), QC_DIGEST: 'off', QC_BACKUPS: 'off', QC_VERIFY_EMAIL: 'off', QC_WEBHOOK_ALLOW_PRIVATE: '1', QC_MCP_PER_MINUTE: '5000', QC_MCP_WRITES_PER_MINUTE: '5000' },
    stdio: ['ignore', 'pipe', process.env.SHOW_SERVER ? 'inherit' : 'pipe'],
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
  assert.equal(msgs.messages.at(-1).text, 'Venue booked');
  assert.equal(msgs.messages.at(-1).from, 'Asha Rao', 'messages show names, not ids');

  const nb = (await req('POST', '/api/notebooks', { body: { name: 'Offsite' }, headers: auth(s.session, s.team) })).data;
  const page = JSON.parse((await tool(s.rw, 'create_page', { team_id: s.team, notebook_id: nb.id, title: 'Plan', markdown: '# Plan\n\n- [ ] Book venue' })).content[0].text);
  await tool(s.rw, 'append_to_page', { team_id: s.team, page_id: page.id, markdown: '## Travel\n- Train' });
  const read = JSON.parse((await tool(s.rw, 'read_page', { team_id: s.team, page_id: page.id })).content[0].text);
  assert.equal(read.markdown, '# Plan\n\n- [ ] Book venue\n\n## Travel\n\n- Train');

  const err = await tool(s.rw, 'get_task', { team_id: s.team, task_id: 999999 });
  assert.equal(err.isError, true);
});

test('MCP helpers: mentions, error words, cursors and fair-use limits', () => {
  const people = [{ id: 2, name: 'Ravi Kumar' }, { id: 3, name: 'Mina Das' }, { id: 4, name: 'Ravi Shah' }, { id: 5, name: 'Zoë' }];
  assert.equal(withMentions('@Mina can you check? cc @Ravi Kumar', people), '@[Mina Das](3) can you check? cc @[Ravi Kumar](2)');
  assert.equal(withMentions('@Ravi please', people), '@Ravi please', 'a first name two people share is left alone');
  assert.equal(withMentions('@Zoë and @[Mina Das](3) and @Nobody and mail@mina.example', people), '@[Zoë](5) and @[Mina Das](3) and @Nobody and mail@mina.example');
  assert.equal(withMentions('@Minato is new', people), '@Minato is new', 'only whole names');
  assert.match(apiErrorMessage(403, { error: 'This token can only read. Create one…', reason: 'token_scope' }), /can only read.*reconnect/i);
  assert.match(apiErrorMessage(403, { error: 'This is not available to API tokens', reason: 'token_scope' }), /in the Agram app/);
  assert.match(apiErrorMessage(404, { error: 'Chat not found' }), /^Chat not found\. It may not exist, or you may not have access/);
  assert.match(apiErrorMessage(429, {}, '12'), /Wait 12 seconds/);
  assert.match(apiErrorMessage(500, { error: 'SQLITE_BUSY at /srv/agram/db' }), /^Agram had a problem/, 'internal details never reach the assistant');
  assert.equal(cursor.read(cursor.make({ o: 40 }), 'o'), 40);
  for (const bad of ['nope', cursor.make({ o: -1 }), cursor.make({ b: 3 })]) assert.throws(() => cursor.read(bad, 'o'), /cursor is not valid/);
  const t0 = 1_000_000;
  for (let i = 0; i < 30; i++) assert.equal(takeToolCall('limits', true, t0), 0);
  assert.ok(takeToolCall('limits', true, t0 + 1000) > 0, 'writes stop after 30 a minute');
  assert.equal(takeToolCall('limits', false, t0 + 1000), 0, 'reads still work');
  for (let i = 0; i < 89; i++) takeToolCall('limits', false, t0 + 2000);
  assert.equal(takeToolCall('limits', false, t0 + 2000), 58, 'and stop after 120 calls, saying how long to wait');
  assert.equal(takeToolCall('limits', true, t0 + 60_000), 0, 'a new minute starts fresh');
});

test('MCP: chats, threads, mentions, paging, My Day, events and workflows', async () => {
  const j = (r) => { assert.ok(!r.isError, r.content?.[0]?.text); return JSON.parse(r.content[0].text); };
  const code = (await req('GET', '/api/bootstrap', { headers: auth(s.session, s.team) })).data.team.invite_code;
  const join = async (name, email) => {
    const r = await req('POST', '/api/auth/register', { body: { name, email, password: 'silver kite orange' } });
    await req('POST', '/api/teams/join', { body: { code }, headers: auth(r.data.token) });
    return { token: r.data.token, id: r.data.user.id };
  };
  s.ravi = await join('Ravi Kumar', 'ravi@test.invalid');
  s.mina = await join('Mina Das', 'mina@test.invalid');
  const who = j(await tool(s.rw, 'who_am_i', { team_id: s.team }));
  assert.equal(who.team.timezone, 'Asia/Kolkata');
  assert.deepEqual(who.people.map((p) => p.name).sort(), ['Asha Rao', 'Mina Das', 'Ravi Kumar']);

  // A mention by name notifies the person, as it would from the app
  const sent = j(await tool(s.rw, 'send_message', { team_id: s.team, conversation_id: s.conv, text: '@Ravi Kumar can you confirm the venue?' }));
  assert.equal(sent.text, '@Ravi Kumar can you confirm the venue?');
  const inbox = (await req('GET', '/api/notifications', { headers: auth(s.ravi.token, s.team) })).data;
  assert.ok(inbox.some((n) => n.type === 'mention' && /Asha Rao mentioned you/.test(n.message)), 'Ravi is notified');

  // Threads and reactions
  j(await tool(s.rw, 'reply_in_thread', { team_id: s.team, conversation_id: s.conv, message_id: sent.id, text: 'Confirming by Friday' }));
  const thread = j(await tool(s.rw, 'read_thread', { team_id: s.team, conversation_id: s.conv, message_id: sent.id }));
  assert.equal(thread.replies.at(-1).text, 'Confirming by Friday');
  assert.equal(thread.replies.at(-1).from, 'Asha Rao');
  assert.equal(j(await tool(s.rw, 'react_to_message', { team_id: s.team, message_id: sent.id, emoji: '👍' })).reacted, true);
  const chat = j(await tool(s.rw, 'read_messages', { team_id: s.team, conversation_id: s.conv }));
  const withThread = chat.messages.find((m) => m.id === sent.id);
  assert.equal(withThread.thread_replies, 1);
  assert.deepEqual(withThread.reactions, { '👍': 1 });
  assert.equal((await tool(s.rw, 'react_to_message', { team_id: s.team, message_id: sent.id, emoji: '🤖' })).isError, true, 'only the chat’s own reactions');

  // Paging back through a chat
  const page1 = j(await tool(s.rw, 'read_messages', { team_id: s.team, conversation_id: s.conv, limit: 1 }));
  assert.equal(page1.messages.length, 1);
  const page2 = j(await tool(s.rw, 'read_messages', { team_id: s.team, conversation_id: s.conv, limit: 1, cursor: page1.next_cursor }));
  assert.ok(page2.messages[0].id < page1.messages[0].id);
  assert.match((await tool(s.rw, 'read_messages', { team_id: s.team, conversation_id: s.conv, cursor: 'garbage' })).content[0].text, /cursor is not valid/);

  // Direct messages: the chat is named after the other person
  const dm = j(await tool(s.rw, 'message_person', { team_id: s.team, person_id: s.ravi.id, text: 'Quick one about the budget' }));
  const chats = j(await tool(s.rw, 'list_conversations', { team_id: s.team }));
  assert.equal(chats.find((c) => c.id === dm.conversation_id).name, 'Ravi Kumar');
  assert.equal(j(await tool(s.rw, 'message_person', { team_id: s.team, person_id: s.ravi.id, text: 'And the dates' })).conversation_id, dm.conversation_id, 'the same direct chat is reused');

  // Tasks: open ones by default, in pages, with names
  for (const title of ['Print badges', 'Order lanyards', 'Book photographer']) j(await tool(s.rw, 'create_task', { team_id: s.team, title, assignee_ids: [s.ravi.id], due_date: '2026-12-20' }));
  const first = j(await tool(s.rw, 'list_tasks', { team_id: s.team, assignee_id: s.ravi.id, limit: 2 }));
  assert.equal(first.total, 3);
  assert.deepEqual(first.tasks[0].assignees, ['Ravi Kumar']);
  const rest = j(await tool(s.rw, 'list_tasks', { team_id: s.team, assignee_id: s.ravi.id, limit: 2, cursor: first.next_cursor }));
  assert.equal(rest.tasks.length, 1);
  assert.equal(rest.next_cursor, null);
  const open = j(await tool(s.rw, 'list_tasks', { team_id: s.team, mine: true }));
  assert.ok(!open.tasks.some((t) => t.title === 'Book venue'), 'done tasks are left out unless asked for');
  assert.ok(j(await tool(s.rw, 'list_tasks', { team_id: s.team, mine: true, include_done: true })).tasks.some((t) => t.title === 'Book venue'));
  assert.equal((await tool(s.rw, 'create_task', { team_id: s.team, title: 'Bad date', due_date: '20/12/2026' })).isError, true, 'dates are checked');

  // Checklist, search and My Day
  const badge = first.tasks.find((t) => t.title === 'Print badges') || rest.tasks[0];
  const item = j(await tool(s.rw, 'add_checklist_item', { team_id: s.team, task_id: badge.id, text: 'Get names list' }));
  j(await tool(s.rw, 'check_checklist_item', { team_id: s.team, task_id: badge.id, item_id: item.id }));
  assert.equal(j(await tool(s.rw, 'get_task', { team_id: s.team, task_id: badge.id })).checklist[0].done, true);
  const found = j(await tool(s.rw, 'search', { team_id: s.team, query: 'lanyards' }));
  assert.equal(found.tasks[0].title, 'Order lanyards');
  assert.ok(found.counts.tasks >= 1);
  assert.equal(j(await tool(s.rw, 'search', { team_id: s.team, query: 'venue', type: 'messages' })).messages[0].from, 'Asha Rao');
  j(await tool(s.rw, 'plan_my_day', { team_id: s.team, task_id: badge.id, day: '2026-12-15' }));
  const day = j(await tool(s.rw, 'my_day', { team_id: s.team, day: '2026-12-15' }));
  assert.equal(day.planned[0].title, 'Print badges');

  // Notebooks list their titles
  const nb = (await req('POST', '/api/notebooks', { body: { title: 'Launch notes' }, headers: auth(s.session, s.team) })).data;
  const books = j(await tool(s.rw, 'list_notebooks', { team_id: s.team }));
  assert.deepEqual(books.find((n) => n.id === nb.id), { id: nb.id, title: 'Launch notes', access: 'owner', pages: 1, last_edit: books.find((n) => n.id === nb.id).last_edit });
  assert.equal(j(await tool(s.rw, 'read_notebook', { team_id: s.team, notebook_id: nb.id })).title, 'Launch notes');

  // Events: answer an invitation
  const ev = (await req('POST', '/api/events', { body: { title: 'Venue walk-through', starts_at: '2026-12-16T10:00', ends_at: '2026-12-16T11:00', attendee_ids: [s.me] }, headers: auth(s.ravi.token, s.team) })).data;
  assert.equal(j(await tool(s.rw, 'list_events', { team_id: s.team, from: '2026-12-16', to: '2026-12-16' }))[0].your_answer, 'pending');
  j(await tool(s.rw, 'respond_to_event', { team_id: s.team, event_id: ev.id, answer: 'accepted' }));
  const evs = j(await tool(s.rw, 'list_events', { team_id: s.team, from: '2026-12-16', to: '2026-12-16' }));
  assert.equal(evs[0].your_answer, 'accepted');
  assert.equal(evs[0].organiser, 'Ravi Kumar');
  assert.equal((await tool(s.rw, 'create_event', { team_id: s.team, title: 'Backwards', starts_at: '2026-12-16T11:00', ends_at: '2026-12-16T10:00' })).isError, true);

  // Workflows: list, and start a "Run" workflow
  const wf = (await req('POST', '/api/workflows', { body: { name: 'Standup ping', enabled: true, trigger: { type: 'manual' }, steps: [{ type: 'post_message', conversation_id: s.conv, text: 'Standup in 5 minutes, called by {person}' }] }, headers: auth(s.session, s.team) })).data.workflow;
  const flows = j(await tool(s.rw, 'list_workflows', { team_id: s.team }));
  assert.equal(flows.find((w) => w.id === wf.id).starts, 'manual');
  const run = j(await tool(s.rw, 'run_workflow', { team_id: s.team, workflow_id: wf.id }));
  assert.ok(run.run_id);
  const after = j(await tool(s.rw, 'read_messages', { team_id: s.team, conversation_id: s.conv, limit: 5 }));
  assert.ok(after.messages.some((m) => /Standup in 5 minutes, called by Asha Rao/.test(m.text)));

  // Prompts are offered, and the one that writes only to connections that may write
  const prompts = (await mcp(s.rw, 'prompts/list')).data.result.prompts.map((p) => p.name);
  for (const n of ['plan_my_day', 'catch_up', 'weekly_review', 'notes_to_tasks']) assert.ok(prompts.includes(n), n);
  assert.ok(!(await mcp(s.ro, 'prompts/list')).data.result.prompts.some((p) => p.name === 'notes_to_tasks'));
  const tools = (await mcp(s.rw, 'tools/list')).data.result.tools;
  assert.ok(tools.every((t) => t.title && t.annotations), 'every tool has a title and hints');
});

test('MCP: a connection never sees more than its person, in any team', async () => {
  // Mina is in the team but not in Asha and Ravi's direct chat
  const minaTok = (await req('POST', '/api/integrations/tokens', { body: { name: 'Mina AI', write: true, team_id: s.team }, headers: auth(s.mina.token) })).data.token;
  const dmId = (await req('GET', '/api/conversations', { headers: auth(s.session, s.team) })).data.find((c) => c.kind === 'direct').id;
  const peek = await tool(minaTok, 'read_messages', { conversation_id: dmId });
  assert.equal(peek.isError, true);
  assert.match(peek.content[0].text, /may not have access/);
  assert.equal((await tool(minaTok, 'send_message', { conversation_id: dmId, text: 'hi' })).isError, true);
  assert.ok(!(JSON.parse((await tool(minaTok, 'list_conversations', {})).content[0].text)).some((c) => c.id === dmId), 'the chat is not listed');
  const minaSearch = JSON.parse((await tool(minaTok, 'search', { query: 'budget', type: 'messages' })).content[0].text);
  assert.equal(minaSearch.messages.length, 0, 'search only finds what Mina can open');

  // A connection approved for one team lists only that team and refuses another
  const teams = JSON.parse((await tool(minaTok, 'list_teams')).content[0].text);
  assert.deepEqual(teams.map((t) => t.id), [s.team]);
  assert.match((await tool(minaTok, 'list_tasks', { team_id: s.team + 1 })).content[0].text, /only works in the team chosen/);

  // Someone from another organisation can't reach this team at all
  const out = await req('POST', '/api/auth/register', { body: { name: 'Olu Bello', email: 'olu@other.invalid', password: 'silver kite orange' } });
  const otherTeam = (await req('POST', '/api/teams', { body: { name: 'Other Org' }, headers: auth(out.data.token) })).data.team.id;
  const outTok = (await req('POST', '/api/integrations/tokens', { body: { name: 'Olu AI', write: true }, headers: auth(out.data.token) })).data.token;
  assert.ok(!JSON.parse((await tool(outTok, 'list_teams')).content[0].text).some((t) => t.id === s.team));
  for (const [name, args] of [['list_tasks', {}], ['read_messages', { conversation_id: s.conv }], ['who_am_i', {}], ['send_message', { conversation_id: s.conv, text: 'hello' }]]) {
    const r = await tool(outTok, name, { team_id: s.team, ...args });
    assert.equal(r.isError, true, name);
  }
  assert.equal(JSON.parse((await tool(outTok, 'who_am_i', { team_id: otherTeam })).content[0].text).team.name, 'Other Org');

  // Shared chats with other organisations and guests stay closed to every token
  for (const tok of [minaTok, outTok, s.rw]) assert.equal((await req('GET', '/api/shared-chats', { headers: auth(tok, s.team) })).status, 403);

  // Tokens still can't reach admin, security or deleting routes, even with the new chat and workflow routes open
  assert.equal((await req('DELETE', `/api/workflows/1`, { headers: auth(s.rw, s.team) })).status, 403);
  assert.equal((await req('POST', '/api/workflows', { body: { name: 'x' }, headers: auth(s.rw, s.team) })).status, 403);
  // Read-only connections get no write tools, and the API refuses writes from them anyway
  const ro = (await mcp(s.ro, 'tools/list')).data.result.tools.map((t) => t.name);
  for (const n of ['send_message', 'message_person', 'reply_in_thread', 'run_workflow', 'submit_form', 'respond_to_event']) assert.ok(!ro.includes(n), n);
  assert.equal((await req('POST', `/api/conversations/${s.conv}/threads/1`, { body: { body: 'x', client_key: 'k1' }, headers: auth(s.ro) })).status, 403);
});

test('MCP sync helpers: what each event means, cursors, restarts and retry-safe writes', async () => {
  const sync = await import('../src/integrations/mcp-sync.js');
  const { once } = await import('../src/integrations/mcp.js');
  sync._resetSync();
  assert.deepEqual(sync.translate('task:updated', { id: 4, title: 'x' }), [{ kind: 'task', id: 4, change: 'updated' }]);
  assert.deepEqual(sync.translate('comment:created', { id: 9, task_id: 4 }), [{ kind: 'task', id: 4, change: 'commented' }]);
  assert.deepEqual(sync.translate('message:new', { id: 30, conversation_id: 2, body: 'secret' }), [{ kind: 'chat', id: 2, change: 'new_message', message_id: 30 }]);
  assert.deepEqual(sync.translate('presence', { online: [1] }), []);
  assert.deepEqual(sync.translate('task:updated', { id: 'x' }), []);
  // Nothing is kept for people without an assistant in use
  sync.onUserChange(5, 'message:new', { id: 1, conversation_id: 2 }, 1);
  const start = sync.latestCursor();
  assert.equal(sync.changesSince(1, 5, start).changes.length, 0);
  sync.noteActive(1, 5);
  sync.onUserChange(5, 'message:new', { id: 2, conversation_id: 2 }, 1);
  sync.onUserChange(6, 'message:new', { id: 3, conversation_id: 8 }, 1); // someone else's chat
  sync.onTeamChange('task:created', { id: 7 }, 1);
  sync.onTeamChange('task:created', { id: 70 }, 2); // another team
  const got = sync.changesSince(1, 5, start);
  assert.deepEqual(got.changes.map((c) => `${c.kind}:${c.id}`), ['chat:2', 'task:7']);
  assert.equal(sync.changesSince(1, 5, got.cursor).changes.length, 0);
  assert.equal(sync.changesSince(1, 5, 'another-boot.3').reset, true, 'a cursor from before a restart starts over');
  assert.equal(sync.changesSince(1, 5, 'nonsense').reset, true);
  assert.deepEqual(sync.urisFor(7, { kind: 'task', id: 3 }), ['agram://team/7/task/3', 'agram://team/7/my-day']);
  assert.deepEqual(sync.parseUri('agram://team/7/chat/3'), { team_id: 7, kind: 'chat', id: 3 });
  for (const bad of ['agram://team/7/chat', 'agram://team/7/my-day/2', 'agram://team/x/task/1', 'https://x/task/1']) assert.equal(sync.parseUri(bad), null, bad);
  // A change made with a request_id happens once; a failed one can be tried again
  let made = 0;
  const a = await once(1, 'create_task', 'req-12345678', async () => ({ id: ++made }));
  const b = await once(1, 'create_task', 'req-12345678', async () => ({ id: ++made }));
  assert.equal(made, 1); assert.equal(b.id, a.id); assert.equal(b.repeated_request, true);
  await assert.rejects(once(1, 'send_message', 'req-failing1', async () => { throw new Error('down'); }));
  assert.deepEqual(await once(1, 'send_message', 'req-failing1', async () => ({ ok: 1 })), { ok: 1 });
  assert.equal((await once(2, 'create_task', 'req-12345678', async () => ({ id: 99 }))).id, 99, 'another connection is separate');
  sync._resetSync();
});

test('MCP two-way sync: what changed, waiting for changes, retry-safe writes and no overwriting', async () => {
  const j = (r) => { assert.ok(!r.isError, r.content?.[0]?.text); return JSON.parse(r.content[0].text); };
  const T = s.team;
  const minaTok = (await req('POST', '/api/integrations/tokens', { body: { name: 'Mina sync', write: true, team_id: T }, headers: auth(s.mina.token) })).data.token;
  const asha0 = j(await tool(s.rw, 'get_changes', { team_id: T }));
  const mina0 = j(await tool(minaTok, 'get_changes', {}));
  assert.ok(asha0.cursor && asha0.changes.length === 0);

  // Ravi works in Agram: a task for Asha, a team chat message, and a direct message to Asha that Mina must never see
  const task = (await req('POST', '/api/tasks', { body: { title: 'Sync the roadmap', assignee_ids: [s.me] }, headers: auth(s.ravi.token, T) })).data;
  await req('POST', `/api/conversations/${s.conv}/messages`, { body: { body: 'Roadmap is ready' }, headers: auth(s.ravi.token, T) });
  const dm = (await req('POST', '/api/conversations', { body: { user_ids: [s.me] }, headers: auth(s.ravi.token, T) })).data;
  await req('POST', `/api/conversations/${dm.id}/messages`, { body: { body: 'Private salary note' }, headers: auth(s.ravi.token, T) });

  const asha1 = j(await tool(s.rw, 'get_changes', { team_id: T, cursor: asha0.cursor }));
  const t1 = asha1.changes.find((c) => c.kind === 'task' && c.id === task.id);
  assert.equal(t1.task.title, 'Sync the roadmap');
  assert.ok(t1.what.includes('created'));
  const teamChat = asha1.changes.find((c) => c.kind === 'chat' && c.id === s.conv);
  assert.ok(teamChat.messages.some((m) => m.text === 'Roadmap is ready' && m.from === 'Ravi Kumar'));
  assert.ok(asha1.changes.some((c) => c.kind === 'chat' && c.id === dm.id), 'Asha sees her own direct message');
  assert.equal(j(await tool(s.rw, 'get_changes', { team_id: T, cursor: asha1.cursor })).changes.length, 0, 'nothing twice');

  const mina1 = j(await tool(minaTok, 'get_changes', { cursor: mina0.cursor }));
  assert.ok(!JSON.stringify(mina1).includes('Private salary note'), 'Mina never sees a chat she is not in');
  assert.ok(!mina1.changes.some((c) => c.kind === 'chat' && c.id === dm.id));
  assert.ok(mina1.changes.some((c) => c.kind === 'task' && c.id === task.id), 'team tasks reach everyone in the team');

  // Waiting: the call returns as soon as Ravi comments
  const waiting = tool(s.rw, 'get_changes', { team_id: T, cursor: asha1.cursor, wait_seconds: 10 });
  await new Promise((r) => setTimeout(r, 300));
  const started = Date.now();
  await req('POST', `/api/tasks/${task.id}/comments`, { body: { body: 'Added the Q3 dates' }, headers: auth(s.ravi.token, T) });
  const asha2 = j(await waiting);
  assert.ok(Date.now() - started < 5000);
  const commented = asha2.changes.find((c) => c.kind === 'task' && c.id === task.id);
  assert.ok(commented.what.includes('commented'));
  assert.equal(commented.latest_comment.text, 'Added the Q3 dates');
  assert.equal(j(await tool(s.rw, 'get_changes', { team_id: T, cursor: 'old.1' })).reset, true);

  // Retry-safe: the same request_id makes one task
  const first = j(await tool(s.rw, 'create_task', { team_id: T, title: 'Book the venue', request_id: 'venue-0001-abcd' }));
  const again = j(await tool(s.rw, 'create_task', { team_id: T, title: 'Book the venue', request_id: 'venue-0001-abcd' }));
  assert.equal(again.id, first.id); assert.equal(again.repeated_request, true);
  const venues = j(await tool(s.rw, 'list_tasks', { team_id: T, query: 'Book the venue' }));
  assert.equal(venues.tasks.filter((t) => t.title === 'Book the venue').length, 1);

  // No overwriting: a stale expected_updated_at changes nothing and returns the newer task
  const read = j(await tool(s.rw, 'get_task', { team_id: T, task_id: task.id }));
  assert.ok(read.updated_at);
  await new Promise((r) => setTimeout(r, 5));
  await req('PATCH', `/api/tasks/${task.id}`, { body: { title: 'Sync the 2027 roadmap' }, headers: auth(s.ravi.token, T) });
  const stale = j(await tool(s.rw, 'update_task', { team_id: T, task_id: task.id, title: 'Mine', expected_updated_at: read.updated_at }));
  assert.equal(stale.changed, false);
  assert.equal(stale.task.title, 'Sync the 2027 roadmap');
  const fresh = j(await tool(s.rw, 'update_task', { team_id: T, task_id: task.id, priority: 'high', expected_updated_at: stale.task.updated_at }));
  assert.equal(fresh.priority, 'high');

  // Page edits keep formatting, refuse unclear or stale edits, and appends survive someone else's save
  const notebook = j(await tool(s.rw, 'list_notebooks', { team_id: T }))[0];
  const page = j(await tool(s.rw, 'create_page', { team_id: T, notebook_id: notebook.id, title: 'Sync notes', markdown: '# Plan\nShip on Friday\n- owner: Asha\n- owner: Asha' }));
  const p0 = j(await tool(s.rw, 'read_page', { team_id: T, page_id: page.id }));
  const edited = j(await tool(s.rw, 'edit_page', { team_id: T, page_id: page.id, find: 'Friday', replace: 'Monday', base_version: p0.version }));
  assert.equal(edited.replaced, 1);
  assert.match((await tool(s.rw, 'edit_page', { team_id: T, page_id: page.id, find: 'owner: Asha', replace: 'owner: Ravi' })).content[0].text, /appear 2 times/);
  assert.match((await tool(s.rw, 'edit_page', { team_id: T, page_id: page.id, find: 'Plan', replace: 'Goal', base_version: p0.version })).content[0].text, /newer version/);
  assert.match((await tool(s.rw, 'edit_page', { team_id: T, page_id: page.id, find: 'not on the page', replace: 'x' })).content[0].text, /not on the page/);
  j(await tool(s.rw, 'append_to_page', { team_id: T, page_id: page.id, markdown: 'Budget agreed' }));
  const p1 = j(await tool(s.rw, 'read_page', { team_id: T, page_id: page.id }));
  assert.match(p1.markdown, /Ship on Monday/); assert.match(p1.markdown, /Budget agreed/);
});

test('MCP live sessions: subscribe to a task and hear the moment it changes; sessions belong to one connection', async () => {
  const T = s.team;
  const H = (tok, sid) => ({ ...auth(tok), Accept: 'application/json, text/event-stream', ...(sid ? { 'Mcp-Session-Id': sid } : {}) });
  const post = (tok, sid, body) => req('POST', '/mcp', { body, headers: H(tok, sid) });
  const init = await post(s.rw, null, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'test', version: '1' } } });
  const sid = init.headers.get('mcp-session-id');
  assert.ok(sid && sid.length > 20, 'a session id');
  assert.equal(init.data.result.capabilities.resources.subscribe, true);
  assert.equal((await post(s.rw, sid, { jsonrpc: '2.0', method: 'notifications/initialized' })).status, 202);

  const task = (await req('POST', '/api/tasks', { body: { title: 'Watch me', assignee_ids: [s.me] }, headers: auth(s.ravi.token, T) })).data;
  const uri = `agram://team/${T}/task/${task.id}`;
  const templates = (await post(s.rw, sid, { jsonrpc: '2.0', id: 2, method: 'resources/templates/list' })).data.result.resourceTemplates.map((t) => t.uriTemplate);
  assert.ok(templates.includes('agram://team/{team_id}/task/{task_id}'));
  const readIt = (await post(s.rw, sid, { jsonrpc: '2.0', id: 3, method: 'resources/read', params: { uri } })).data.result;
  assert.equal(JSON.parse(readIt.contents[0].text).title, 'Watch me');
  assert.deepEqual((await post(s.rw, sid, { jsonrpc: '2.0', id: 4, method: 'resources/subscribe', params: { uri } })).data.result, {});

  // Open the stream, then Ravi changes the task in Agram
  const ac = new AbortController();
  const stream = await fetch(`${ROOT}/mcp`, { headers: { ...auth(s.rw), Accept: 'text/event-stream', 'Mcp-Session-Id': sid }, signal: ac.signal });
  assert.equal(stream.status, 200);
  assert.match(stream.headers.get('content-type'), /text\/event-stream/);
  const reader = stream.body.getReader();
  let seen = '';
  const heard = (async () => {
    const dec = new TextDecoder();
    while (!seen.includes('notifications/resources/updated')) { const { value, done } = await reader.read(); if (done) break; seen += dec.decode(value); }
  })();
  await new Promise((r) => setTimeout(r, 200));
  const patched = await req('PATCH', `/api/tasks/${task.id}`, { body: { title: 'Watch me now' }, headers: auth(s.ravi.token, T) });
  assert.equal(patched.status, 200, JSON.stringify(patched.data));
  await Promise.race([heard, new Promise((_, no) => setTimeout(() => no(new Error('no update arrived')), 5000))]);
  assert.ok(seen.includes(uri), 'the update names the task');
  ac.abort();

  // Mina can't use Asha's session, or follow a chat she is not in
  const minaTok = (await req('POST', '/api/integrations/tokens', { body: { name: 'Mina live', write: true }, headers: auth(s.mina.token) })).data.token;
  assert.equal((await post(minaTok, sid, { jsonrpc: '2.0', id: 5, method: 'tools/list' })).status, 404);
  assert.equal((await fetch(`${ROOT}/mcp`, { headers: { ...auth(minaTok), Accept: 'text/event-stream', 'Mcp-Session-Id': sid } })).status, 404);
  const minaInit = await post(minaTok, null, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
  const minaSid = minaInit.headers.get('mcp-session-id');
  const dmId = (await req('GET', '/api/conversations', { headers: auth(s.session, T) })).data.find((c) => c.kind === 'direct').id;
  const refused = await post(minaTok, minaSid, { jsonrpc: '2.0', id: 6, method: 'resources/subscribe', params: { uri: `agram://team/${T}/chat/${dmId}` } });
  assert.ok(refused.data.error, 'cannot follow a chat she is not in');
  assert.ok((await post(minaTok, minaSid, { jsonrpc: '2.0', id: 7, method: 'resources/read', params: { uri: `agram://team/${T}/chat/${dmId}` } })).data.error);

  // Ending a session, and a removed token ends its sessions
  assert.equal((await req('DELETE', '/mcp', { headers: H(minaTok, minaSid) })).status, 200);
  assert.equal((await post(minaTok, minaSid, { jsonrpc: '2.0', id: 8, method: 'tools/list' })).status, 404);
  assert.equal((await req('GET', '/mcp', { headers: H(s.rw) })).status, 405, 'a stream needs a session');
  // Clients without sessions still work exactly as before
  assert.ok((await mcp(s.rw, 'tools/list')).data.result.tools.some((t) => t.name === 'get_changes'));
});

test('OAuth: tokens are only issued for this server (RFC 8707 resource)', async () => {
  const redirect = 'https://claude.ai/api/mcp/auth_callback';
  const client = (await req('POST', '/oauth/register', { body: { client_name: 'Resource test', redirect_uris: [redirect] } })).data.client_id;
  const go = (resource) => req('GET', `/oauth/authorize?${new URLSearchParams({ client_id: client, redirect_uri: redirect, response_type: 'code', code_challenge: 'a'.repeat(43), code_challenge_method: 'S256', state: 's1', ...(resource ? { resource } : {}) })}`);
  const evil = await go('https://evil.example/mcp');
  assert.equal(evil.status, 302);
  assert.match(evil.headers.get('location'), /^https:\/\/claude\.ai\/.*error=invalid_target/);
  for (const ok of [`${ROOT}/mcp`, ROOT, undefined]) assert.match((await go(ok)).headers.get('location'), /^\/app\?authorize=/, String(ok));
  assert.equal((await go(`${ROOT}/somewhere-else`)).headers.get('location').includes('invalid_target'), true);
  const tok = await req('POST', '/oauth/token', { body: { grant_type: 'authorization_code', client_id: client, code: 'x', resource: 'https://evil.example/' } });
  assert.equal(tok.data.error, 'invalid_target');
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

  // Quiet for a while: still allowed, but no longer called connected
  const appsNow = async () => (await req('GET', '/api/integrations/tokens', { headers: auth(s.session) })).data.apps;
  assert.equal((await appsNow())[0].live, true);
  const age = (sql) => {
    const store = new DatabaseSync(path.join(dataDir, 'server', 'accounts.db')); // the running server's own database
    try { store.prepare(`UPDATE api_tokens SET ${sql} WHERE client_id = ?`).run(client.client_id); } finally { store.close(); }
  };
  age("created_at = '2020-01-01T00:00:00.000Z', last_used_at = '2020-01-02T00:00:00.000Z'");
  assert.deepEqual((await appsNow()).map((x) => [x.live, x.last_seen_at.slice(0, 10)]), [[false, '2020-01-02']]);
  // The next real use makes it connected again
  assert.equal((await req('GET', '/api/tasks', { headers: auth(tok2.access_token) })).status, 200);
  assert.equal((await appsNow())[0].live, true);
  // Disconnected from the app's own side with a token that has run out: the whole connection ends
  age("expires_at = CASE kind WHEN 'oauth_access' THEN '2020-01-01T00:00:00.000Z' ELSE expires_at END");
  assert.equal((await req('POST', '/oauth/revoke', form({ token: tok2.access_token, client_id: 'agc_someone_else' }))).status, 200);
  assert.equal((await appsNow()).length, 1, 'another app cannot end it');
  assert.equal((await req('POST', '/oauth/revoke', form({ token: tok2.access_token }))).status, 200);
  assert.equal((await appsNow()).length, 0);
  assert.equal((await req('POST', '/oauth/token', form({ grant_type: 'refresh_token', refresh_token: tok2.refresh_token, client_id: client.client_id }))).status, 400);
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

test('chat apps get readable messages: format from the address, Slack, Discord, Teams and Google Chat', async () => {
  const { detectFormat, describe, render, _resetSeen } = await import('../src/integrations/chat-formats.js');
  assert.equal(detectFormat('https://hooks.slack.com/services/T/B/x'), 'slack');
  assert.equal(detectFormat('https://discord.com/api/webhooks/1/abc'), 'discord');
  assert.equal(detectFormat('https://discord.com/channels/1'), 'agram');
  assert.equal(detectFormat('https://acme.webhook.office.com/webhookb2/x'), 'teams');
  assert.equal(detectFormat('https://prod-12.westus.logic.azure.com/workflows/x'), 'teams');
  assert.equal(detectFormat('https://chat.googleapis.com/v1/spaces/A/messages?key=k'), 'googlechat');
  assert.equal(detectFormat('https://hooks.zapier.com/x'), 'agram');
  _resetSeen();
  const look = { user: (id) => ({ 1: 'Ravi', 2: 'Asha' })[id], project: (id) => (id === 5 ? 'Launch' : null), task: (id) => (id === 9 ? { title: 'Ship the deck' } : null) };
  const link = (p) => 'https://agram.work' + p;
  const created = describe('task.created', { id: 9, title: 'Ship the deck', status: 'todo', priority: 'urgent', due_date: '2026-03-02', project_id: 5, creator_id: 1, assignee_ids: [2] }, 1, { look, link });
  assert.equal(created.title, 'New task: Ship the deck');
  assert.match(created.text, /Added by Ravi\nDue Mon 2 Mar · Urgent · Launch · Asha/);
  assert.equal(created.url, 'https://agram.work/app?task=9');
  assert.equal(describe('task.updated', { id: 9, title: 'Ship the deck', status: 'todo' }, 1, { look, link }), null, 'an edit that keeps the status is not news');
  const moved = describe('task.updated', { id: 9, title: 'Ship the deck', status: 'review', assignee_ids: [2] }, 1, { look, link });
  assert.equal(moved.title, 'Ship the deck → In review');
  assert.match(moved.text, /Moved from To do · Asha/);
  assert.equal(describe('task.updated', { id: 9, title: 'Ship the deck', status: 'done', assignee_ids: [2] }, 1, { look, link }).title, '✅ Done: Ship the deck');
  assert.equal(describe('task.updated', { id: 77, title: 'Old', status: 'review' }, 1, { look, link }), null, 'unknown earlier status: stay quiet');
  assert.match(describe('task.updated', { id: 78, title: 'Old', status: 'done' }, 1, { look, link }).title, /Done: Old/);
  assert.equal(describe('task.created', { id: 10, parent_id: 9, title: 'sub' }, 1, { look, link }), null);
  assert.equal(describe('comment.created', { task_id: 9, user_id: 1, body: 'Looks good' }, 1, { look, link }).title, '💬 Ravi on Ship the deck');
  assert.equal(describe('comment.created', { task_id: 404, user_id: 1, body: 'x' }, 1, { look, link }), null);
  assert.match(describe('event.created', { title: 'Standup', starts_at: '2026-03-02T09:30', ends_at: '2026-03-02T09:45', location: 'Room 2' }, 1, { look, link }).text, /Mon 2 Mar, 09:30–09:45 · Room 2/);
  assert.equal(describe('task.deleted', { id: 9 }, 1, { look, link }).title, 'Task removed: Ship the deck');
  assert.equal(describe('project.updated', { id: 5 }, 1, { look, link }), null);
  const m = { title: 'A <b> & c', text: 'line', url: 'https://agram.work/app?task=1', color: 1 };
  const slack = render('slack', m);
  assert.equal(slack.blocks[0].text.text, '*<https://agram.work/app?task=1|A &lt;b&gt; &amp; c>*\nline');
  assert.match(slack.text, /A <b> & c/);
  const discord = render('discord', m);
  assert.deepEqual(discord.allowed_mentions, { parse: [] }, 'never pings @everyone');
  assert.equal(discord.embeds[0].url, m.url);
  const teams = render('teams', m);
  assert.equal(teams.attachments[0].contentType, 'application/vnd.microsoft.card.adaptive');
  assert.equal(teams.attachments[0].content.actions[0].url, m.url);
  assert.equal(render('googlechat', m).text, '*<https://agram.work/app?task=1|A b & c>*\nline');
  assert.equal(render('agram', m), null);
});

test('a Slack-style hook gets readable messages, only for real news, without a secret', async () => {
  const received = [];
  const sink = http.createServer((q, r) => { let b = ''; q.on('data', (c) => (b += c)); q.on('end', () => { received.push(JSON.parse(b)); r.end('ok'); }); });
  await new Promise((r) => sink.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${sink.address().port}/slack`;
  const hook = await req('POST', '/api/integrations/webhooks', { body: { url, format: 'slack', events: ['task.created', 'task.updated', 'comment.created'] }, headers: auth(s.session, s.team) });
  assert.equal(hook.status, 201);
  assert.equal(hook.data.format, 'slack');
  assert.ok(!('secret' in hook.data), 'a chat app has no use for the signing secret');
  const wait = async (n) => { for (let i = 0; i < 60 && received.length < n; i++) await new Promise((r) => setTimeout(r, 50)); };
  assert.ok((await req('POST', `/api/integrations/webhooks/${hook.data.id}/test`, { headers: auth(s.session, s.team) })).data.ok);
  await wait(1);
  assert.match(received[0].blocks[0].text.text, /Agram is connected/);
  const task = (await req('POST', '/api/tasks', { body: { title: 'Chat news check' }, headers: auth(s.session, s.team) })).data;
  await wait(2);
  assert.match(received[1].text, /New task: Chat news check/);
  await req('PATCH', `/api/tasks/${task.id}`, { body: { description: 'only an edit' }, headers: auth(s.session, s.team) });
  await req('PATCH', `/api/tasks/${task.id}`, { body: { status: 'done' }, headers: auth(s.session, s.team) });
  await wait(3);
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(received.length, 3, 'the plain edit was not posted');
  assert.match(received[2].text, /✅ Done: Chat news check/);
  await req('POST', `/api/tasks/${task.id}/comments`, { body: { body: 'Nice work' }, headers: auth(s.session, s.team) });
  await wait(4);
  sink.close();
  assert.match(received[3].text, /on Chat news check\nNice work/);
  await req('DELETE', `/api/integrations/webhooks/${hook.data.id}`, { headers: auth(s.session, s.team) });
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

test('other calendars: iCalendar events, time zones, repeats, exceptions and moved meetings', async () => {
  const { parseIcs, expand, zoneOf, msToWall } = await import('../src/integrations/ical-import.js');
  const ics = [
    'BEGIN:VCALENDAR', 'X-WR-CALNAME:Work (Google)',
    'BEGIN:VTIMEZONE', 'TZID:Asia/Kolkata', 'BEGIN:STANDARD', 'DTSTART:19700101T000000', 'TZOFFSETFROM:+0530', 'TZOFFSETTO:+0530', 'END:STANDARD', 'END:VTIMEZONE',
    'BEGIN:VEVENT', 'UID:standup', 'SUMMARY:Standup', 'DTSTART;TZID=Asia/Kolkata:20250303T093000', 'DTEND;TZID=Asia/Kolkata:20250303T094500',
    'RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR;COUNT=6', 'EXDATE;TZID=Asia/Kolkata:20250305T093000', 'BEGIN:VALARM', 'TRIGGER:-PT10M', 'SUMMARY:not an event', 'END:VALARM', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:standup', 'RECURRENCE-ID;TZID=Asia/Kolkata:20250307T093000', 'SUMMARY:Standup (moved)', 'DTSTART;TZID=Asia/Kolkata:20250307T110000', 'DTEND;TZID=Asia/Kolkata:20250307T111500', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:trip', 'SUMMARY:Offsite\\, Goa', 'DTSTART;VALUE=DATE:20250310', 'DTEND;VALUE=DATE:20250312', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:review', 'SUMMARY:Monthly review', 'LOCATION:Room 4', 'DTSTART;TZID=India Standard Time:20250128T160000', 'DURATION:PT1H', 'RRULE:FREQ=MONTHLY;BYDAY=-1FR', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:gone', 'SUMMARY:Cancelled', 'STATUS:CANCELLED', 'DTSTART:20250304T050000Z', 'DTEND:20250304T060000Z', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:utc', 'SUMMARY:Call with ', ' Lisbon', 'DTSTART:20250304T120000Z', 'DTEND:20250304T130000Z', 'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
  const cal = parseIcs(ics);
  assert.equal(cal.name, 'Work (Google)');
  assert.equal(cal.events.length, 6, 'the alarm is not an event');
  const tz = 'Asia/Kolkata';
  const from = Date.UTC(2025, 2, 1), to = Date.UTC(2025, 3, 1);
  const got = expand(cal.events, from, to, tz).map((o) => [o.title, o.allDay ? new Date(o.start).toISOString().slice(0, 10) : msToWall(o.start, tz), msToWall(o.end, tz).slice(11)]);
  const standups = got.filter(([t]) => t.startsWith('Standup'));
  assert.deepEqual(standups, [
    ['Standup', '2025-03-03T09:30', '09:45'], ['Standup (moved)', '2025-03-07T11:00', '11:15'], ['Standup', '2025-03-10T09:30', '09:45'], ['Standup', '2025-03-12T09:30', '09:45'], ['Standup', '2025-03-14T09:30', '09:45'],
  ], 'six repeats: 5 March skipped, 7 March moved');
  assert.ok(got.some(([t, d]) => t === 'Offsite, Goa' && d === '2025-03-10'));
  assert.ok(got.some(([t, d, e]) => t === 'Monthly review' && d === '2025-03-28T16:00' && e === '17:00'), 'last Friday of March, Outlook zone name');
  assert.ok(got.some(([t, d]) => t === 'Call with Lisbon' && d === '2025-03-04T17:30'), 'folded line and UTC time');
  assert.ok(!got.some(([t]) => t === 'Cancelled'));
  assert.equal(zoneOf('India Standard Time', 'UTC'), 'Asia/Kolkata');
  assert.equal(zoneOf('/mozilla.org/20050126_1/Europe/London', 'UTC'), 'Europe/London');
  assert.equal(zoneOf('Nowhere/Strange', 'Asia/Kolkata'), 'Asia/Kolkata');
  // New York changes its clocks on 9 March 2025: a 9:00 meeting stays at 9:00 there
  const ny = parseIcs('BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:ny\nSUMMARY:NY\nDTSTART;TZID=America/New_York:20250306T090000\nDTEND;TZID=America/New_York:20250306T093000\nRRULE:FREQ=DAILY;UNTIL=20250311T235959Z\nEND:VEVENT\nEND:VCALENDAR');
  assert.deepEqual(expand(ny.events, from, to, tz).map((o) => msToWall(o.start, 'America/New_York')), ['2025-03-06T09:00', '2025-03-07T09:00', '2025-03-08T09:00', '2025-03-09T09:00', '2025-03-10T09:00', '2025-03-11T09:00']);
});

test('other calendars: add a calendar address, see its events in team time, only you, then remove it', async () => {
  const body = 'BEGIN:VCALENDAR\r\nX-WR-CALNAME:Personal\r\nBEGIN:VEVENT\r\nUID:dentist\r\nSUMMARY:Dentist\r\nDTSTART:20300304T043000Z\r\nDTEND:20300304T053000Z\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n';
  let hits = 0;
  const cal = http.createServer((q, r) => { hits++; if (q.url === '/old') { r.writeHead(302, { Location: '/private.ics' }); return r.end(); } if (q.url === '/private.ics') { r.writeHead(200, { 'Content-Type': 'text/calendar' }); return r.end(body); } r.writeHead(404); r.end(); });
  await new Promise((r) => cal.listen(0, '127.0.0.1', r));
  const addr = `http://127.0.0.1:${cal.address().port}`;
  const h = auth(s.session, s.team);
  assert.equal((await req('POST', '/api/calendars', { body: { url: `${addr}/missing.ics` }, headers: h })).status, 400);
  assert.equal((await req('POST', '/api/calendars', { body: { url: 'ftp://example.com/x.ics' }, headers: h })).status, 400);
  const made = await req('POST', '/api/calendars', { body: { url: `${addr}/old` }, headers: h });
  assert.equal(made.status, 201, JSON.stringify(made.data));
  assert.equal(made.data.name, 'Personal');
  assert.equal(made.data.event_count, 1);
  assert.ok(!('url' in made.data) && !('url_sealed' in made.data), 'the private address is never sent back');
  const list = await req('GET', '/api/calendars/events?from=2030-03-01T00:00&to=2030-04-01T00:00', { headers: h });
  assert.equal(list.status, 200);
  const team = (await req('GET', '/api/team', { headers: h })).data;
  const ev = list.data.events.find((e) => e.title === 'Dentist');
  assert.ok(ev, JSON.stringify(list.data));
  assert.equal(ev.calendar, 'Personal');
  if ((team.timezone || team.team?.timezone) === 'Asia/Kolkata') assert.equal(ev.starts_at, '2030-03-04T10:00');
  const before = hits;
  await req('GET', '/api/calendars/events?from=2030-03-01T00:00&to=2030-04-01T00:00', { headers: h });
  assert.equal(hits, before, 'read again from memory within 15 minutes');
  assert.equal((await req('GET', '/api/calendars/events?from=bad&to=2030-04-01T00:00', { headers: h })).status, 400);
  assert.equal((await req('DELETE', `/api/calendars/${made.data.id}`, { headers: h })).status, 200);
  assert.equal((await req('GET', '/api/calendars', { headers: h })).data.length, 0);
  cal.close();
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
