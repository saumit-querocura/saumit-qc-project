// Slash commands end to end: reading what people type, Agram's own commands, cards with buttons, polls,
// app commands from a team's own tools (signed, Slack-compatible), admin settings and the run log.
import crypto from 'node:crypto';
import http from 'node:http';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Node's fetch refuses ports browsers block (5060 and 5061 are SIP), so stay below them
const PORT = 5000 + Math.floor(Math.random() * 58);
const ROOT = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agram-commands-'));
process.env.QC_DATA_DIR = path.join(dataDir, 'helpers');
fs.mkdirSync(process.env.QC_DATA_DIR, { recursive: true });
const { splitCommand, readArgs, readWhen, whenLabel, readPoll, readReminder } = await import('../src/commands/parse.js');
const { normaliseAppResponse, cleanCard, fromSlack } = await import('../src/commands/cards.js');

let server, receiver;
const s = {};
const inbox = []; // what the test app received
let appAnswer = () => ({ text: 'ok' });

const req = async (method, url, { body, headers = {} } = {}) => {
  const res = await fetch(ROOT + url, { method, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let data = text; try { data = JSON.parse(text); } catch { /* text */ }
  return { status: res.status, data };
};
const as = (who) => ({ Authorization: `Bearer ${s[who]}`, 'X-Team': String(s.team) });
const run = (who, text, conv = s.conv) => req('POST', `/api/conversations/${conv}/commands`, { body: { text, client_key: crypto.randomUUID() }, headers: as(who) });

before(async () => {
  receiver = http.createServer((rq, rs) => {
    let raw = '';
    rq.on('data', (c) => { raw += c; });
    rq.on('end', () => {
      const entry = { headers: rq.headers, raw, body: JSON.parse(raw) };
      inbox.push(entry);
      const out = appAnswer(entry);
      if (out === null) { rs.writeHead(200); rs.end(); return; }
      if (out === 'fail') { rs.writeHead(500); rs.end('nope'); return; }
      rs.writeHead(200, { 'Content-Type': 'application/json' });
      rs.end(JSON.stringify(out));
    });
  });
  await new Promise((r) => receiver.listen(0, '127.0.0.1', r));
  s.appUrl = `http://127.0.0.1:${receiver.address().port}/slash`;

  server = spawn(process.execPath, ['--no-warnings', 'src/index.js'], {
    env: { ...process.env, PORT: String(PORT), QC_DATA_DIR: path.join(dataDir, 'server'), QC_DIGEST: 'off', QC_BACKUPS: 'off', QC_VERIFY_EMAIL: 'off', QC_WEBHOOK_ALLOW_PRIVATE: '1', QC_PUBLIC_URL: ROOT },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stderr.on('data', (d) => { if (process.env.DEBUG) process.stderr.write(d); });
  // The whole suite runs files side by side, so a busy machine can take well over 6 seconds to start a server.
  let up = false;
  for (let i = 0; i < 300 && !up; i++) {
    if (server.exitCode != null) break;
    try { up = (await fetch(ROOT + '/api/health')).ok; } catch { /* starting */ }
    if (!up) await new Promise((r) => setTimeout(r, 100));
  }
  assert.ok(up, `the test server did not start on port ${PORT}`);
  const a = await req('POST', '/api/auth/register', { body: { name: 'Asha Rao', email: 'asha@test.invalid', password: 'silver kite orange' } });
  s.asha = a.data.token; s.ashaId = a.data.user.id;
  s.team = (await req('POST', '/api/teams', { body: { name: 'Kite Labs', timezone: 'Asia/Kolkata' }, headers: { Authorization: `Bearer ${s.asha}` } })).data.team.id;
  const boot = await req('GET', '/api/bootstrap', { headers: as('asha') });
  const r = await req('POST', '/api/auth/register', { body: { name: 'Ravi Kumar', email: 'ravi@test.invalid', password: 'silver kite orange', invite_code: boot.data.team.invite_code } });
  s.ravi = r.data.token; s.raviId = r.data.user.id;
  s.conv = (await req('GET', '/api/conversations', { headers: as('asha') })).data.find((c) => c.kind === 'team').id;
  s.project = (await req('POST', '/api/projects', { body: { name: 'Website' }, headers: as('asha') })).data.id;
});
after(() => { server?.kill('SIGTERM'); receiver?.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

// ---- reading what people type ----------------------------------------------------------------------
const NOW = Date.parse('2026-12-14T05:30:00Z'); // Monday 11:00 in India
const TZ = 'Asia/Kolkata';
const ctx = { users: [{ id: 1, name: 'Asha Rao', active: 1 }, { id: 2, name: 'Ravi Kumar', active: 1 }, { id: 3, name: 'Ravindra Shah', active: 1 }], projects: [{ id: 7, name: 'Website' }, { id: 8, name: 'Mobile App' }], meId: 1, now: NOW, timeZone: TZ };

test('commands are told apart from messages that only start with a slash', () => {
  assert.deepEqual(splitCommand('/task Fix login'), { name: 'task', rest: 'Fix login' });
  assert.deepEqual(splitCommand('/Help'), { name: 'help', rest: '' });
  for (const t of ['//not a command', '/usr/bin is a path', '/a/b', 'hello /task', '/ task', '/123']) assert.equal(splitCommand(t), null, t);
});

test('people, projects, priority and dates are read from plain words', () => {
  const a = readArgs('Fix login @ravi tomorrow 5pm !high #website', ctx);
  assert.equal(a.text, 'Fix login');
  assert.deepEqual(a.people, [2]);
  assert.equal(a.projectId, 7);
  assert.equal(a.priority, 'high');
  assert.equal(a.when.date, '2026-12-15');
  assert.equal(a.when.time, '17:00');
  assert.equal(whenLabel(a.when, { now: NOW, timeZone: TZ }), 'Tomorrow 5:00 PM');
  const later = readArgs('Fix login day after tomorrow 3pm', ctx);
  assert.deepEqual([later.text, later.when.date, later.when.time], ['Fix login', '2026-12-16', '15:00']);
  assert.equal(readArgs('Fix login #"mobile app" the day after tomorrow', ctx).when.date, '2026-12-16');
  assert.equal(readArgs('Ship it #"mobile app" @me', ctx).projectId, 8);
  assert.deepEqual(readArgs('Ship it @me', ctx).people, [1]);
  assert.deepEqual(readArgs('Ask @nobody', ctx).unknownPeople, ['nobody']);
  assert.equal(readArgs('Fix #42 now', ctx).taskId, 42);
  // The little words that led into a person, a date or a project don't stay in the title
  assert.equal(readArgs('Fix login page for @ravi tomorrow 5pm !high #website', ctx).text, 'Fix login page');
  assert.equal(readArgs('for @ravi: write the deck by friday', ctx).text, 'write the deck');
  assert.equal(readArgs('Ship it on monday', ctx).text, 'Ship it');
  assert.equal(readArgs('Plan offsite for the team', ctx).text, 'Plan offsite for the team');
  assert.equal(readArgs('Standup tomorrow 10am for 15m', ctx).minutes, 15);
  assert.equal(readWhen('pay rent on 1st jan', { now: NOW, timeZone: TZ }).when.date, '2027-01-01');
  assert.equal(readWhen('call mom in 2h', { now: NOW, timeZone: TZ }).when.time, '13:00');
  assert.equal(readWhen('sat down with the team', { now: NOW, timeZone: TZ }).when, null, 'a short weekday alone is not a date');
  assert.equal(readWhen('review on friday', { now: NOW, timeZone: TZ }).when.date, '2026-12-18');
});

test('polls and reminders read naturally', () => {
  assert.deepEqual(readPoll('Lunch? Pizza, Thai, Biryani'), { question: 'Lunch?', options: ['Pizza', 'Thai', 'Biryani'], multi: false });
  assert.deepEqual(readPoll('"Which day works" Mon | Tue --multi').options, ['Mon', 'Tue']);
  assert.equal(readPoll('Coffee or tea?').options.length, 0, 'a question alone has no options yet');
  assert.deepEqual(readPoll('Offsite? Goa or Coorg').options, ['Goa', 'Coorg']);
  assert.deepEqual(readReminder('me to call the bank'), { me: true, text: 'call the bank' });
});

test('app answers in Agram or Slack format are cleaned and never trusted', () => {
  assert.deepEqual(normaliseAppResponse('Deployed'), { visibility: 'ephemeral', text: 'Deployed', card: null, replace: false, remove: false });
  const slack = normaliseAppResponse({ response_type: 'in_channel', blocks: [
    { type: 'header', text: { type: 'plain_text', text: 'Deploy #12' } },
    { type: 'section', text: { type: 'mrkdwn', text: 'Ready to ship' }, fields: [{ type: 'mrkdwn', text: '*Env*\nprod' }] },
    { type: 'actions', elements: [{ type: 'button', action_id: 'ship', text: { type: 'plain_text', text: 'Ship' }, style: 'primary', value: '12' }, { type: 'button', text: { type: 'plain_text', text: 'Docs' }, url: 'https://example.com/docs' }] },
  ] });
  assert.equal(slack.visibility, 'in_channel');
  assert.equal(slack.card.title, 'Deploy #12');
  assert.equal(slack.card.actions[0].id, 'ship');
  assert.equal(slack.card.actions[1].url, 'https://example.com/docs');
  const sneaky = cleanCard({ kind: 'task', title: 'x', actions: [{ id: 'a', label: 'A', url: 'javascript:alert(1)' }, { id: 'b', label: 'B', link: 'task:1' }], poll: { options: [] } });
  assert.equal(sneaky.kind, 'app', 'apps cannot pretend to be Agram cards');
  assert.equal(sneaky.actions[0].url, undefined);
  assert.equal(sneaky.actions[1].link, undefined);
  assert.equal(sneaky.poll, undefined);
  assert.ok(fromSlack({ attachments: [{ title: 'Build', text: 'failed', color: 'danger' }] }).title === 'Build');
});

// ---- the server ---------------------------------------------------------------------------------
test('everyone sees the commands they can use, with usage and examples', async () => {
  const r = await req('GET', '/api/commands', { headers: as('ravi') });
  assert.equal(r.status, 200);
  const names = r.data.commands.map((c) => c.name);
  for (const n of ['task', 'remind', 'done', 'assign', 'due', 'mytasks', 'plan', 'poll', 'event', 'note', 'standup', 'search', 'shrug', 'me', 'call', 'video', 'help']) assert.ok(names.includes(n), n);
  const task = r.data.commands.find((c) => c.name === 'task');
  assert.ok(task.usage.startsWith('/task'));
  assert.ok(task.examples.length > 0);
});

test('the preview says what will happen before anything is sent', async () => {
  const p = await req('POST', '/api/commands/preview', { body: { conversation_id: s.conv, text: '/task Fix login @ravi tomorrow 5pm !high #website' }, headers: as('asha') });
  assert.equal(p.status, 200);
  assert.equal(p.data.ready, true);
  assert.match(p.data.summary, /Fix login/);
  assert.match(p.data.summary, /Ravi/);
  const unknown = await req('POST', '/api/commands/preview', { body: { conversation_id: s.conv, text: '/tsak x' }, headers: as('asha') });
  assert.equal(unknown.data.unknown, true);
  assert.ok(unknown.data.suggestions.includes('task'));
  const none = await req('GET', '/api/tasks', { headers: as('asha') });
  assert.ok(!JSON.stringify(none.data).includes('Fix login'), 'previews create nothing');
});

test('/task posts a live task card, and its buttons work for everyone in the chat', async () => {
  const r = await run('asha', '/task Fix login @ravi tomorrow 5pm !high #website');
  assert.equal(r.status, 200);
  assert.equal(r.data.ok, true);
  const card = r.data.message.data.card;
  assert.equal(card.kind, 'task');
  assert.equal(card.title, 'Fix login');
  const task = (await req('GET', `/api/tasks/${card.ref.task_id}`, { headers: as('asha') })).data;
  assert.equal(task.priority, 'high');
  assert.equal(task.project_id, s.project);
  assert.deepEqual(task.assignee_ids, [s.raviId]);
  assert.ok(task.due_date);
  s.taskMsg = r.data.message.id; s.taskId = task.id;

  const press = await req('POST', `/api/messages/${s.taskMsg}/actions`, { body: { action_id: 'done' }, headers: as('ravi') });
  assert.equal(press.data.ok, true);
  assert.equal(press.data.message.data.card.status, 'done');
  assert.equal(press.data.effect, 'confetti');
  assert.equal((await req('GET', `/api/tasks/${s.taskId}`, { headers: as('asha') })).data.status, 'done');
  const edit = await req('PATCH', `/api/messages/${s.taskMsg}`, { body: { body: 'changed' }, headers: as('asha') });
  assert.equal(edit.status, 400, 'command cards are not edited as text');
});

test('sending the same command twice (a retry) makes one task', async () => {
  const key = crypto.randomUUID();
  const one = await req('POST', `/api/conversations/${s.conv}/commands`, { body: { text: '/task Only once', client_key: key }, headers: as('asha') });
  const two = await req('POST', `/api/conversations/${s.conv}/commands`, { body: { text: '/task Only once', client_key: key }, headers: as('asha') });
  assert.equal(one.data.message.id, two.data.message.id);
  const list = (await req('GET', '/api/tasks?q=Only%20once', { headers: as('asha') })).data;
  assert.equal((list.tasks || list).filter((t) => t.title === 'Only once').length, 1);
});

test('/done finds a task by words, and asks which one when several match', async () => {
  await run('asha', '/task Write blog post @me');
  await run('asha', '/task Write release notes @me');
  const many = await run('asha', '/done write');
  assert.equal(many.data.ok, false);
  assert.ok(many.data.ephemeral.card.items.length >= 2);
  assert.ok(many.data.ephemeral.card.items[0].actions[0].fill.startsWith('/done #'));
  const one = await run('asha', '/done blog post');
  assert.equal(one.data.ok, true);
});

test('/poll posts a poll; votes switch for single choice and only the starter closes it', async () => {
  const r = await run('asha', '/poll Lunch? Pizza, Thai, Biryani');
  const id = r.data.message.id;
  assert.equal(r.data.message.data.card.poll.options.length, 3);
  await req('POST', `/api/messages/${id}/actions`, { body: { action_id: 'vote', value: 0 }, headers: as('ravi') });
  const v = await req('POST', `/api/messages/${id}/actions`, { body: { action_id: 'vote', value: 2 }, headers: as('ravi') });
  const opts = v.data.message.data.card.poll.options;
  assert.deepEqual(opts.map((o) => o.votes.length), [0, 0, 1]);
  const bad = await req('POST', `/api/messages/${id}/actions`, { body: { action_id: 'vote', value: 9 }, headers: as('ravi') });
  assert.equal(bad.data.ok, false);
  const notTheirs = await req('POST', `/api/messages/${id}/actions`, { body: { action_id: 'close' }, headers: as('ravi') });
  assert.equal(notTheirs.data.ok, false);
  const closed = await req('POST', `/api/messages/${id}/actions`, { body: { action_id: 'close' }, headers: as('asha') });
  assert.equal(closed.data.message.data.card.poll.closed, true);
  const late = await req('POST', `/api/messages/${id}/actions`, { body: { action_id: 'vote', value: 1 }, headers: as('ravi') });
  assert.equal(late.data.ok, false);
});

test('private replies: /mytasks, /remind me, /help and an unknown command', async () => {
  await run('ravi', '/task Update the FAQ @me');
  const mine = await run('ravi', '/mytasks');
  assert.equal(mine.data.ok, true);
  assert.equal(mine.data.message, null, 'only Ravi sees it');
  assert.ok(mine.data.ephemeral.card);
  const rem = await run('asha', '/remind me to call the bank tomorrow 9am');
  assert.equal(rem.data.ok, true);
  assert.match(rem.data.ephemeral.text, /call the bank/i);
  assert.match(rem.data.ephemeral.text, /tomorrow at 9:00 AM/);
  const help = await run('ravi', '/help remind');
  assert.match(help.data.ephemeral.text, /\/remind/);
  const typo = await run('ravi', '/tsak something');
  assert.equal(typo.data.unknown, true);
  assert.ok(typo.data.ephemeral.card.actions.some((a) => a.fill?.startsWith('/task')));
});

test('buttons on private replies are signed for the person who ran the command', async () => {
  await run('ravi', '/task Check analytics @me');
  const mine = await run('ravi', '/mytasks');
  const item = mine.data.ephemeral.card.items.find((i) => i.title === 'Check analytics');
  const forged = await req('POST', '/api/commands/actions', { body: { token: mine.data.ephemeral.card.token, action_id: 'task_done', value: item.ref.task_id }, headers: as('asha') });
  assert.equal(forged.data.ok, false, 'someone else cannot use Ravi’s buttons');
  const ok = await req('POST', '/api/commands/actions', { body: { token: mine.data.ephemeral.card.token, action_id: 'task_done', value: item.ref.task_id }, headers: as('ravi') });
  assert.equal(ok.data.ok, true, JSON.stringify(ok.data));
  assert.equal((await req('GET', `/api/tasks/${item.ref.task_id}`, { headers: as('ravi') })).data.status, 'done');
});

test('/me and /shrug post plain messages', async () => {
  const me = await run('asha', '/me is grabbing chai');
  assert.equal(me.data.message.body, 'Asha is grabbing chai');
  assert.equal(me.data.message.data.emote, true);
  const shrug = await run('ravi', '/shrug no idea');
  assert.match(shrug.data.message.body, /¯\\_\(ツ\)_\/¯/);
});

test('/event posts an invite with RSVP buttons', async () => {
  const r = await run('asha', '/event Design review @ravi tomorrow 3pm for 45m');
  assert.equal(r.data.ok, true, JSON.stringify(r.data.ephemeral));
  const card = r.data.message.data.card;
  assert.equal(card.kind, 'event');
  const yes = await req('POST', `/api/messages/${r.data.message.id}/actions`, { body: { action_id: 'rsvp_yes' }, headers: as('ravi') });
  assert.equal(yes.data.ok, true, JSON.stringify(yes.data));
  const ev = (await req('GET', `/api/events/${card.ref.event_id}`, { headers: as('asha') })).data;
  assert.equal(ev.starts_at.slice(11, 16), '15:00');
});

test('admins can turn a command off or limit it to managers', async () => {
  const members = await req('PATCH', '/api/integrations/commands/builtin/poll', { body: { roles: 'managers' }, headers: as('ravi') });
  assert.equal(members.status, 403, 'only admins change settings');
  await req('PATCH', '/api/integrations/commands/builtin/poll', { body: { roles: 'managers' }, headers: as('asha') });
  const refused = await run('ravi', '/poll Tea? yes, no');
  assert.equal(refused.data.ok, false);
  assert.match(refused.data.ephemeral.text, /managers/);
  assert.ok(!(await req('GET', '/api/commands', { headers: as('ravi') })).data.commands.some((c) => c.name === 'poll'));
  await req('PATCH', '/api/integrations/commands/builtin/poll', { body: { roles: 'all', enabled: false }, headers: as('asha') });
  assert.match((await run('asha', '/poll Tea? yes, no')).data.ephemeral.text, /turned off/);
  await req('PATCH', '/api/integrations/commands/builtin/poll', { body: { enabled: true }, headers: as('asha') });
  assert.equal((await req('PATCH', '/api/integrations/commands/builtin/help', { body: { enabled: false }, headers: as('asha') })).status, 400);
});

test('a team’s own app adds a command: signed requests, private and public answers, Slack format', async () => {
  const bad = await req('POST', '/api/integrations/commands', { body: { name: 'task', app_name: 'X', url: s.appUrl }, headers: as('asha') });
  assert.equal(bad.status, 400, 'cannot take one of Agram’s names');
  const made = await req('POST', '/api/integrations/commands', { body: { name: 'deploy', app_name: 'Deploy Bot', description: 'Ship a service', usage_hint: '[service]', url: s.appUrl }, headers: as('asha') });
  assert.equal(made.status, 201);
  assert.ok(made.data.secret.startsWith('agcs_'));
  s.appSecret = made.data.secret; s.appId = made.data.id;
  const listed = (await req('GET', '/api/commands', { headers: as('ravi') })).data.commands.find((c) => c.name === 'deploy');
  assert.equal(listed.source.name, 'Deploy Bot');
  assert.equal(listed.usage, '/deploy [service]');

  appAnswer = () => ({ text: 'Deploying web…' });
  const priv = await run('ravi', '/deploy web');
  assert.equal(priv.data.ok, true);
  assert.equal(priv.data.message, null);
  assert.equal(priv.data.ephemeral.text, 'Deploying web…');
  const got = inbox.at(-1);
  assert.equal(got.body.command, '/deploy');
  assert.equal(got.body.text, 'web');
  assert.equal(got.body.user_name, 'Ravi Kumar');
  assert.ok(got.body.response_url.startsWith(`${ROOT}/hooks/commands/agram_resp_`));
  const ts = got.headers['x-agram-timestamp'];
  assert.equal(got.headers['x-agram-signature'], 'sha256=' + crypto.createHmac('sha256', s.appSecret).update(`${ts}.${got.raw}`).digest('hex'));

  appAnswer = () => ({ response_type: 'in_channel', blocks: [{ type: 'section', text: { type: 'mrkdwn', text: 'Ready to ship web' } }, { type: 'actions', elements: [{ type: 'button', action_id: 'ship', text: { type: 'plain_text', text: 'Ship' }, value: 'web' }] }] });
  const pub = await run('ravi', '/deploy web');
  const msg = pub.data.message;
  assert.equal(msg.data.app.name, 'Deploy Bot');
  assert.equal(msg.data.card.kind, 'app');
  assert.equal(msg.data.card.actions[0].id, 'ship');

  appAnswer = (e) => ({ replace_original: true, text: `Shipped ${e.body.action.value} by ${e.body.user.name}` });
  const pressed = await req('POST', `/api/messages/${msg.id}/actions`, { body: { action_id: 'ship' }, headers: as('asha') });
  assert.equal(pressed.data.ok, true, JSON.stringify(pressed.data));
  assert.equal(inbox.at(-1).body.type, 'action');
  assert.equal(pressed.data.message.id, msg.id);
  assert.equal(pressed.data.message.body, 'Shipped web by Asha Rao');

  appAnswer = () => null;
  const quiet = await run('ravi', '/deploy api');
  assert.match(quiet.data.ephemeral.text, /Sent \/deploy to Deploy Bot/);
  const later = await req('POST', new URL(inbox.at(-1).body.response_url).pathname, { body: { response_type: 'in_channel', text: 'api is live' } });
  assert.equal(later.status, 200);
  const msgs = (await req('GET', `/api/conversations/${s.conv}/messages`, { headers: as('asha') })).data;
  assert.ok(JSON.stringify(msgs).includes('api is live'));
  const fake = await req('POST', '/hooks/commands/agram_resp_' + 'x'.repeat(32), { body: { text: 'hi' } });
  assert.equal(fake.status, 410);

  appAnswer = () => 'fail';
  const down = await run('ravi', '/deploy web');
  assert.equal(down.data.ok, false);
  assert.match(down.data.ephemeral.text, /Deploy Bot answered with an error \(500\)/);
});

test('app commands can be limited, paused and removed; admins see the run log', async () => {
  await req('PATCH', `/api/integrations/commands/${s.appId}`, { body: { roles: 'admins' }, headers: as('asha') });
  assert.match((await run('ravi', '/deploy web')).data.ephemeral.text, /admins/);
  await req('PATCH', `/api/integrations/commands/${s.appId}`, { body: { roles: 'all', active: false }, headers: as('asha') });
  assert.match((await run('ravi', '/deploy web')).data.ephemeral.text, /paused/);
  const overview = await req('GET', '/api/integrations/commands', { headers: as('asha') });
  assert.ok(overview.data.runs.some((r) => r.command === 'deploy' && r.source === 'app'));
  assert.ok(overview.data.usage_7d.some((u) => u.command === 'task'));
  assert.equal(overview.data.apps[0].secret, undefined, 'the secret is shown once only');
  assert.equal((await req('GET', '/api/integrations/commands', { headers: as('ravi') })).status, 403);
  assert.equal((await req('DELETE', `/api/integrations/commands/${s.appId}`, { headers: as('asha') })).data.ok, true);
  assert.equal((await run('ravi', '/deploy web')).data.unknown, true);
});

test('commands most used show first, and only chat members can run commands there', async () => {
  const r = await req('GET', '/api/commands', { headers: as('asha') });
  assert.equal(r.data.recent[0], 'task');
  assert.equal((await req('POST', '/api/conversations/999999/commands', { body: { text: '/task x' }, headers: as('asha') })).status, 404);
});
