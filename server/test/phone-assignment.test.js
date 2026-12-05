// Exercises assignment delivery on a separate phone even with a desktop socket open.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const until = async (check, description) => {
  for (let i = 0; i < 100; i++) {
    let value;
    try { value = await check(); } catch (e) { if (!['ENOENT','ECONNREFUSED'].includes(e.code || e.cause?.code)) throw e; }
    if (value) return value;
    await pause(30);
  }
  assert.fail(description);
};

test('first assignments and reassignments notify phone subscriptions while desktop is in another team', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'agram-phone-assign-'));
  const log = join(dir, 'push.jsonl');
  const port = 12600 + Math.floor(Math.random() * 1600);
  const addr = '127.0.0.1:' + port;
  const server = spawn(process.execPath, ['--no-warnings', 'src/index.js'], {
    env: { ...process.env, HOST: '127.0.0.1', PORT: String(port), QC_DATA_DIR: dir, QC_PUSH_TEST_LOG: log,
      QC_PUSH: 'on', QC_VERIFY_EMAIL: 'off', QC_DIGEST: 'off', QC_BACKUPS: 'off' },
    stdio: 'ignore',
  });
  let desktop;
  t.after(async () => {
    desktop?.close();
    if (server.exitCode === null && server.signalCode === null) {
      await new Promise(resolve => { server.once('exit', resolve); server.kill(); });
    }
    rmSync(dir, { recursive: true, force: true });
  });
  const call = async (method, route, body, token, team) => {
    const res = await fetch('http://' + addr + '/api' + route, {
      method, headers: { 'Content-Type': 'application/json',
        ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(team ? { 'X-Team': String(team) } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const data = await res.json();
    assert.ok(res.ok, `${method} ${route}: ${res.status} ${data.error || ''}`);
    return data;
  };
  await until(() => call('GET', '/health'), 'local server startup');
  const lead = await call('POST', '/auth/register', { name: 'Lead', email: 'lead@example.com', password: 'daisy willow sunset' });
  const project = (await call('POST', '/teams', { name: 'Product' }, lead.token)).team.id;
  const invite = (await call('GET', '/bootstrap', undefined, lead.token, project)).team.invite_code;
  const person = await call('POST', '/auth/register', { name: 'Member', email: 'member@example.com', password: 'opal meadow morning', invite_code: invite });
  const other = (await call('POST', '/teams', { name: 'Other team' }, person.token)).team.id;
  for (const client_kind of ['phone', 'android', 'browser']) {
    const subscription = { endpoint: `https://push.example.com/${client_kind}`, keys: { p256dh: 'fixture', auth: 'fixture' } };
    await call('POST', '/push/subscribe', { subscription, client_kind }, person.token);
    if (client_kind !== 'browser') await call('POST', '/push/subscribe', { subscription }, person.token);
  }
  const live = [];
  await new Promise((resolve, reject) => {
    desktop = new WebSocket(`ws://${addr}/ws?token=${person.token}&team=${other}`);
    desktop.onmessage = e => live.push(JSON.parse(e.data));
    desktop.onopen = resolve;
    desktop.onerror = reject;
  });
  const assignment = async id => {
    await until(() => live.some(m => m.type === 'notification' && m.payload?.task_id === id && m.payload?.type === 'assigned'), 'desktop received assignment in another team');
    const record = await until(() => readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line))
      .find(p => p.userId === person.user.id && p.payload.event_type === 'assigned' && p.payload.task_id === id),
    'phone push was selected');
    assert.deepEqual([...record.targets].sort(), ['android', 'phone']);
    assert.equal(record.payload.team_id, project);
    assert.match(record.payload.title, /New task for you/);
  };
  const a = await call('POST', '/tasks', { title: 'Prepare slides', assignee_ids: [person.user.id] }, lead.token, project);
  await assignment(a.id);
  const b = await call('POST', '/tasks', { title: 'Check slides' }, lead.token, project);
  await call('PATCH', '/tasks/' + b.id, { assignee_ids: [person.user.id] }, lead.token, project);
  await assignment(b.id);
});

test('phone assignment notification offers Open task and opens the correct workspace and task', async () => {
  const handlers = {};
  const shown = [];
  const opened = [];
  runInNewContext(readFileSync(new URL('../../client/public/sw.js', import.meta.url), 'utf8'), {
    URL, URLSearchParams, self: {
      location: { origin: 'https://agram.example' },
      clients: { matchAll: async () => [], openWindow: async href => opened.push(href) },
      registration: { scope: 'https://agram.example/', showNotification: async (...args) => shown.push(args) },
      addEventListener: (name, handler) => { handlers[name] = handler; },
    },
  });
  const run = (name, props) => new Promise((resolve, reject) =>
    handlers[name]({ ...props, waitUntil: p => p.then(resolve, reject) }));
  await run('push', { data: { json: () => ({ title: 'New task for you', kind: 'notification',
    event_type: 'assigned', delivery: 'android', team_id: 11, task_id: 7, tag: 'n-11-4' }) } });
  assert.equal(shown.length, 1);
  const [title, options] = shown[0];
  assert.equal(title, 'New task for you');
  assert.equal(options.actions[0].title, 'Open task');
  assert.equal(options.renotify, false);
  await run('notificationclick', { notification: { data: options.data, close() {} } });
  const link = new URL(opened[0]);
  assert.equal(link.pathname, '/app');
  assert.equal(link.searchParams.get('team'), '11');
  assert.equal(link.searchParams.get('task'), '7');
  assert.equal(link.searchParams.get('source'), 'android-app');
});
