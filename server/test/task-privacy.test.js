// Private tasks and tasks only the assigner and the people assigned can see: the server keeps them
// out of every list, search, board, digest, export, live update and the AI assistants' change feed,
// for other members and for admins alike. Admins can also hand tasks to other admins.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('private and assigned-only tasks stay with the people allowed to see them', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'agram-privacy-'));
  const port = 15100 + Math.floor(Math.random() * 1500);
  const base = `http://127.0.0.1:${port}`;
  const env = { ...process.env, QC_DATA_DIR: dir, PORT: String(port), QC_VERIFY_EMAIL: 'off',
    QC_PUSH: 'off', QC_DIGEST: 'off', QC_BACKUPS: 'off', QC_MAIL_TEST_LOG: join(dir, 'outbox'),
    QC_MCP_PER_MINUTE: '5000', QC_MCP_WRITES_PER_MINUTE: '5000' };
  const app = spawn(process.execPath, ['--no-warnings', 'src/index.js'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = '';
  app.stderr.on('data', x => { stderr += x; });
  app.stdout.resume();
  const sockets = [];
  t.after(async () => {
    for (const s of sockets) s.close();
    if (app.exitCode == null && app.signalCode == null) {
      await new Promise(resolve => { app.once('exit', resolve); app.kill(); });
    }
    rmSync(dir, { recursive: true, force: true });
  });
  let up = false;
  for (let i = 0; i < 100; i++) {
    if (app.exitCode != null) break;
    try { if ((await fetch(base + '/api/health')).ok) { up = true; break; } } catch { /* starting */ }
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.ok(up, 'server starts: ' + stderr);

  const send = async (method, path, token, team, body) => {
    const res = await fetch(base + '/api' + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }),
        ...(team && { 'X-Team': String(team.id || team) }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await res.text();
    return { status: res.status, text, data: res.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text };
  };
  const req = async (method, path, token, team, body, status = 200) => {
    const r = await send(method, path, token, team, body);
    assert.equal(r.status, status, `${method} ${path}: ${r.text}`);
    return r.data;
  };
  const register = (name, code) => req('POST', '/auth/register', null, null, {
    name, email: `${name}@example.test`, password: 'lantern blossom cedar', ...(code && { invite_code: code }),
  }, 201);
  const op = (...args) => JSON.parse(execFileSync(process.execPath, ['--no-warnings', 'src/plan-operator.js', ...args], { env, encoding: 'utf8' }));

  const owner = await register('owner');
  const team = (await req('POST', '/teams', owner.token, null, { name: 'Lantern Works' }, 201)).team;
  const code = (await req('GET', '/bootstrap', owner.token, team)).team.invite_code;
  const admin2 = await register('admintwo', code);
  const mina = await register('mina', code);
  const ravi = await register('ravi', code);
  await req('PATCH', `/users/${admin2.user.id}`, owner.token, team, { role: 'admin' });

  const as = (who) => ({
    get: (path, status) => req('GET', path, who.token, team, undefined, status),
    post: (path, body, status = 201) => req('POST', path, who.token, team, body, status),
    patch: (path, body, status = 200) => req('PATCH', path, who.token, team, body, status),
    raw: (method, path, body) => send(method, path, who.token, team, body),
  });
  const openSocket = (who) => new Promise((resolve, reject) => {
    const ws = new WebSocket(`${base.replace('http:', 'ws:')}/ws?team=${team.id}&token=${who.token}`);
    ws.inbox = [];
    ws.onmessage = e => { try { ws.inbox.push(JSON.parse(e.data)); } catch { /* not JSON */ } };
    ws.onopen = () => resolve(ws);
    ws.onerror = reject;
    sockets.push(ws);
  });
  // Task events carry the task's id; comments and activity carry their own id and the task's as task_id.
  const sawTask = (ws, id) => ws.inbox.some(m => (/^task:/.test(m.type) && m.payload?.id === id) || (/^comment:|^activity$/.test(m.type) && m.payload?.task_id === id));
  const settle = () => new Promise(resolve => setTimeout(resolve, 400));

  // An AI assistant connected by Ravi, to prove the change feed leaves the private task out.
  const raviToken = (await req('POST', '/integrations/tokens', ravi.token, null, { name: 'Ravi AI', write: true, team_id: team.id }, 201)).token;
  const mcp = async (token, name, args = {}) => {
    const res = await fetch(base + '/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) });
    const out = await res.json();
    assert.ok(!out.result?.isError, out.result?.content?.[0]?.text || JSON.stringify(out));
    return JSON.parse(out.result.content[0].text);
  };
  const feed0 = await mcp(raviToken, 'get_changes', { team_id: team.id });

  const minaSocket = await openSocket(mina);
  const raviSocket = await openSocket(ravi);
  const ownerSocket = await openSocket(owner);

  // ── Only me ────────────────────────────────────────────────────────────────
  const SECRET = /surprise for the offsite|butterscotch|pancake notes/i;
  const secret = await as(mina).post('/tasks', { title: 'Pancake surprise for the offsite', description: 'butterscotch', visibility: 'private' });
  assert.equal(secret.visibility, 'private');
  assert.equal(secret.creator_id, mina.user.id);
  const sub = await as(mina).post('/tasks', { title: 'Pancake batter shopping', parent_id: secret.id });
  assert.equal(sub.visibility, 'private', 'a subtask follows its main task');
  assert.equal((await as(mina).post('/tasks', { title: 'Pancake toppings', parent_id: secret.id, visibility: 'team' })).visibility, 'private', 'a subtask cannot be more open than its main task');
  await as(mina).post('/tasks', { title: 'Pancake with Ravi', visibility: 'private', assignee_ids: [ravi.user.id] }, 400);
  await as(mina).post(`/tasks/${secret.id}/comments`, { body: 'pancake notes' });
  await as(mina).post('/my-day', { day: '2026-12-15', task_id: secret.id });
  await settle();

  assert.ok(sawTask(minaSocket, secret.id), 'the person who made it gets live updates');
  assert.ok(!sawTask(raviSocket, secret.id), 'another member gets no live update');
  assert.ok(!sawTask(ownerSocket, secret.id), 'an admin gets no live update');

  assert.ok((await as(mina).get('/tasks')).some(x => x.id === secret.id));
  for (const who of [ravi, owner, admin2]) {
    const view = as(who);
    assert.ok(!(await view.get('/tasks')).some(x => x.id === secret.id || x.id === sub.id), 'not in the task list');
    await view.get(`/tasks/${secret.id}`, 404);
    await view.get(`/tasks/${sub.id}`, 404);
    await view.patch(`/tasks/${secret.id}`, { title: 'Peek' }, 404);
    await view.patch(`/tasks/${secret.id}`, { visibility: 'team' }, 404);
    await view.post('/tasks', { title: 'Sneaky subtask', parent_id: secret.id }, 404);
    await view.post('/my-day', { day: '2026-12-15', task_id: secret.id }, 400);
    const looks = await Promise.all([
      view.raw('GET', '/search?q=pancake'), view.raw('GET', '/search/all?q=pancake'), view.raw('GET', '/dashboard'),
      view.raw('GET', '/export.csv'), view.raw('GET', '/activity'), view.raw('GET', '/files'), view.raw('GET', '/notifications'),
      view.raw('GET', '/digest?period=today'), view.raw('GET', `/digest/standup?user=${mina.user.id}`),
      view.raw('GET', '/my-day?day=2026-12-15'), view.raw('GET', '/tasks/declined'), view.raw('GET', '/workload-capacity'),
    ]);
    // Search answers repeat the query words, so look for the task's own text rather than the word searched for.
    for (const r of looks) {
      assert.ok(!SECRET.test(r.text), `${who.user.name} must not see the private task: ${r.text.slice(0, 300)}`);
    }
  }
  assert.ok(SECRET.test((await as(mina).raw('GET', '/search?q=pancake')).text), 'the person who made it can search for it');

  const feed1 = await mcp(raviToken, 'get_changes', { team_id: team.id, cursor: feed0.cursor });
  assert.ok(!SECRET.test(JSON.stringify(feed1)) && !/pancake/i.test(JSON.stringify(feed1)), 'the AI change feed leaves the private task out');
  assert.ok(!SECRET.test(JSON.stringify(await mcp(raviToken, 'search', { team_id: team.id, query: 'pancake' }))), 'AI search leaves it out');

  // Only the person who made it changes who can see it.
  const shared = await as(mina).patch(`/tasks/${secret.id}`, { visibility: 'team' });
  assert.equal(shared.visibility, 'team');
  assert.equal((await as(ravi).get(`/tasks/${sub.id}`)).visibility, 'team', 'subtasks follow the main task');
  await as(ravi).patch(`/tasks/${secret.id}`, { visibility: 'private' }, 403);
  await as(owner).patch(`/tasks/${secret.id}`, { visibility: 'private' }, 403);
  await as(mina).patch(`/tasks/${secret.id}`, { visibility: 'private' });
  await as(ravi).get(`/tasks/${secret.id}`, 404);
  await as(mina).patch(`/tasks/${secret.id}`, { assignee_ids: [ravi.user.id] }, 400);

  // ── Only me and the people assigned ─────────────────────────────────────────
  const offer = await as(owner).post('/tasks', { title: 'Draft the board seat letter', visibility: 'assigned', assignee_ids: [admin2.user.id] });
  assert.equal(offer.visibility, 'assigned');
  await settle();
  assert.ok(!sawTask(raviSocket, offer.id) && !sawTask(minaSocket, offer.id), 'members get no live update');
  assert.equal((await as(admin2).get(`/tasks/${offer.id}`)).title, 'Draft the board seat letter');
  assert.ok((await as(admin2).get('/notifications')).some(n => n.task_id === offer.id), 'the person assigned is told');
  for (const who of [mina, ravi]) {
    await as(who).get(`/tasks/${offer.id}`, 404);
    assert.ok(!/board seat/i.test((await as(who).raw('GET', '/search/all?q=board')).text));
    assert.ok(!/board seat/i.test((await as(who).raw('GET', '/dashboard')).text));
  }
  // A member can keep a task between themselves and the person they assign.
  const brief = await as(mina).post('/tasks', { title: 'Quiet budget brief', visibility: 'assigned' });
  await as(mina).patch(`/tasks/${brief.id}`, { assignee_ids: [ravi.user.id] });
  assert.equal((await as(ravi).get(`/tasks/${brief.id}`)).title, 'Quiet budget brief');
  await as(owner).get(`/tasks/${brief.id}`, 404);
  await as(admin2).get(`/tasks/${brief.id}`, 404);
  await as(ravi).patch(`/tasks/${brief.id}`, { visibility: 'team' }, 403);

  // A private task made more open reaches the team; made private again, it leaves their My Day.
  const open = await as(mina).post('/tasks', { title: 'Open later', visibility: 'private' });
  await as(mina).patch(`/tasks/${open.id}`, { visibility: 'team' });
  await as(ravi).post('/my-day', { day: '2026-12-16', task_id: open.id });
  assert.equal((await as(ravi).get('/my-day?day=2026-12-16')).items.length, 1);
  await as(mina).patch(`/tasks/${open.id}`, { visibility: 'private' });
  assert.equal((await as(ravi).get('/my-day?day=2026-12-16')).items.length, 0);

  // ── Admins hand tasks to other admins, also on a paid plan ──────────────────
  assert.equal(op('workspace', team.uid, 'teams').plan, 'teams');
  await as(owner).post('/tasks', { title: 'Admin to admin', assignee_ids: [admin2.user.id] });
  await as(admin2).post('/tasks', { title: 'Back to the first admin', assignee_ids: [owner.user.id] });
  assert.equal((await as(mina).post('/tasks', { title: 'Member to admin', assignee_ids: [admin2.user.id] }, 403)).reason, 'delegation_policy');
  await as(mina).post('/tasks', { title: 'Member to member', assignee_ids: [ravi.user.id] });
});
