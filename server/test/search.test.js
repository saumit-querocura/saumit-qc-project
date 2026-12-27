// Search with filters: every word must match, filters for who / where / when / status, thread replies included,
// and nothing from chats you're not in or notebooks not shared with you.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = 5200 + Math.floor(Math.random() * 90);
const BASE = `http://127.0.0.1:${PORT}/api`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agram-search-'));
let server, teamId, everyone, secret, task, log = '';
const tok = {}, uid = {};

async function call(who, method, url, body) {
  const res = await fetch(BASE + url, { method, headers: { 'Content-Type': 'application/json', 'X-Team': String(teamId || ''), ...(who ? { Authorization: `Bearer ${tok[who]}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}
const find = (who, params) => call(who, 'GET', `/search/all?${new URLSearchParams(params)}`);

before(async () => {
  server = spawn(process.execPath, ['--no-warnings', 'src/index.js'], { env: { ...process.env, PORT: String(PORT), QC_DATA_DIR: dataDir, QC_DIGEST: 'off', QC_BACKUPS: 'off', QC_VERIFY_EMAIL: 'off' }, stdio: ['ignore', 'pipe', 'pipe'] });
  server.stderr.on('data', (d) => { log += d; });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(BASE + '/health')).ok) break; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 100));
    if (i === 99) throw new Error('server did not start: ' + log);
  }
  const reg = async (key, name, invite) => {
    const r = await call(null, 'POST', '/auth/register', { name, email: `${key}@search.test`, password: 'mango river lantern', ...(invite ? { invite_code: invite } : {}) });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    tok[key] = r.data.token; uid[key] = r.data.user.id;
  };
  await reg('ada', 'Ada Admin');
  teamId = (await call('ada', 'POST', '/teams', { name: 'Finders', timezone: 'UTC' })).data.team.id;
  const code = (await call('ada', 'GET', '/bootstrap')).data.team.invite_code;
  await reg('ben', 'Ben Member', code);
  await reg('cy', 'Cy Member', code);
  everyone = (await call('ada', 'GET', '/conversations')).data.find((c) => c.kind === 'team').id;
  secret = (await call('ada', 'POST', '/conversations', { user_ids: [uid.ben] })).data.id;
  const root = (await call('ada', 'POST', `/conversations/${everyone}/messages`, { body: 'The invoice for Acme is ready' })).data;
  await call('ben', 'POST', `/conversations/${everyone}/messages`, { body: 'Lunch order: dosa for everyone' });
  await call('ben', 'POST', `/conversations/${everyone}/threads/${root.id}`, { body: 'Sent the Acme invoice to finance', client_key: 'r1' });
  await call('ada', 'POST', `/conversations/${secret}/messages`, { body: 'Acme invoice margins are tight' });
  task = (await call('ada', 'POST', '/tasks', { title: 'Chase the Acme invoice', description: 'They asked for a new PO number' })).data;
  await call('ada', 'POST', '/tasks', { title: 'Archive old invoices', status: 'done' });
  const nb = (await call('ada', 'POST', '/notebooks', { title: 'Finance', visibility: 'private' })).data;
  const nbId = nb.notebook?.id || nb.id;
  await call('ada', 'POST', `/notebooks/${nbId}/pages`, { title: 'Acme invoice process' });
});
after(() => { server?.kill('SIGTERM'); fs.rmSync(dataDir, { recursive: true, force: true }); });

test('every word must match, across messages, thread replies, tasks and pages', async () => {
  const r = await find('ada', { q: 'acme invoice' });
  assert.equal(r.status, 200);
  assert.equal(r.data.counts.messages, 3, 'the message, the thread reply and the private group');
  assert.equal(r.data.counts.tasks, 1);
  assert.equal(r.data.counts.pages, 1);
  assert.ok(r.data.results.messages.some((m) => m.thread_reply && /Sent the Acme invoice/.test(m.text)));
  assert.equal((await find('ada', { q: 'acme dosa' })).data.total, 0);
});

test('you only find what you can open', async () => {
  const cy = await find('cy', { q: 'acme invoice' });
  assert.equal(cy.data.counts.messages, 2, 'not the private chat between Ada and Ben');
  assert.equal(cy.data.counts.pages, 0, 'not a private notebook');
  assert.equal(cy.data.counts.tasks, 1, 'team tasks are visible to the team');
});

test('filters: who, where, when, status, and one type at a time', async () => {
  const fromBen = await find('ada', { q: 'acme', type: 'messages', from: uid.ben });
  assert.deepEqual(fromBen.data.results.messages.map((m) => m.text), ['Sent the Acme invoice to finance']);
  const inLeads = await find('ada', { q: 'invoice', type: 'messages', chat: secret });
  assert.equal(inLeads.data.results.messages.length, 1);
  assert.equal(inLeads.data.counts.tasks, 0, 'a chat filter only finds chat things');
  const open = await find('ada', { q: 'invoice', type: 'tasks', status: 'open' });
  assert.deepEqual(open.data.results.tasks.map((t) => t.title), ['Chase the Acme invoice']);
  const done = await find('ada', { q: 'invoice', type: 'tasks', status: 'done' });
  assert.deepEqual(done.data.results.tasks.map((t) => t.title), ['Archive old invoices']);
  const future = await find('ada', { q: 'invoice', after: '2999-01-01' });
  assert.equal(future.data.total, 0);
  const today = new Date().toISOString().slice(0, 10);
  assert.ok((await find('ada', { q: 'invoice', before: today, after: today })).data.total >= 4, 'the before day is included');
  const byNumber = await find('ada', { q: `#${task.id}`, type: 'tasks' });
  assert.equal(byNumber.data.results.tasks[0].task_id, task.id);
  const onlyFilter = await find('ada', { from: uid.ben, type: 'messages' });
  assert.equal(onlyFilter.data.counts.messages, 2, 'a filter alone lists everything from that person');
  assert.equal((await find('ada', { q: 'a' })).data.hint, 'Type at least two letters');
});

test('a likely typo gets a suggestion, made only of words the person can see', async () => {
  const typo = await find('ada', { q: 'acme invioce' });
  assert.equal(typo.data.total, 0);
  assert.equal(typo.data.suggest, 'acme invoice');
  assert.ok((await find('ada', { q: typo.data.suggest })).data.total > 0);
  assert.equal((await call('ada', 'GET', '/search?q=invioce')).data.suggest, 'invoice');
  assert.equal((await find('ada', { q: 'zzqxv' })).data.suggest, null, 'nothing close, nothing suggested');
  assert.equal((await find('ada', { q: 'acme invoice' })).data.suggest, undefined);
});
