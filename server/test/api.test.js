import crypto from 'node:crypto';
// End-to-end API tests: starts a real server on a temporary database.
//   npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = 4600 + Math.floor(Math.random() * 300);
const BASE = `http://127.0.0.1:${PORT}/api`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xfactor-test-'));
let server;
const tokens = {};
const ids = {};

async function call(who, method, url, body, team = ids.team) {
  const res = await fetch(BASE + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(team ? { 'X-Team': String(team) } : {}), ...(who && tokens[who] ? { Authorization: `Bearer ${tokens[who]}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

before(async () => {
  server = spawn(process.execPath, ['--no-warnings', 'src/index.js'], {
    env: { ...process.env, PORT: String(PORT), QC_DATA_DIR: dataDir, QC_DIGEST: 'off', QC_BACKUPS: 'off', QC_REMINDER_INTERVAL_MS: '300', QC_PUSH_TEST_LOG: path.join(dataDir, 'push.log'), QC_MAIL_TEST_LOG: path.join(dataDir, 'mail.log'), QC_PUBLIC_URL: 'https://xf.example.com', QC_OPS_TOKEN: 'ops-token-for-tests-0123456789', QC_VERIFY_EMAIL: 'off' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  server.stderr.on('data', (d) => { log += d; if (process.env.SHOW_LOG) process.stderr.write(d); });
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(BASE + '/health')).ok) return; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server did not start: ' + log);
});

after(() => {
  server?.kill('SIGTERM');
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('anyone can sign up and create a team (becoming its admin); others join with the invite code', async () => {
  const a = await call(null, 'POST', '/auth/register', { name: 'Ada Admin', email: 'ada@x.com', password: 'mango river lantern' });
  assert.equal(a.status, 201);
  assert.deepEqual(a.data.teams, [], 'a new account starts without a team');
  tokens.ada = a.data.token;
  ids.ada = a.data.user.id;
  assert.equal((await call('ada', 'GET', '/bootstrap', undefined, null)).data.reason, 'no_team');
  // (once someone is in exactly one team, older apps that don't say which team get that team)
  const created = await call('ada', 'POST', '/teams', { name: 'Clinic Crew', timezone: 'America/Sao_Paulo' }, null);
  assert.equal(created.status, 201);
  assert.equal(created.data.team.role, 'admin');
  ids.team = created.data.team.id;

  const boot = await call('ada', 'GET', '/bootstrap');
  assert.equal(boot.data.me.role, 'admin');
  assert.equal(boot.data.team.name, 'Clinic Crew');
  assert.equal(boot.data.team.timezone, 'America/Sao_Paulo');
  const code = boot.data.team.invite_code;
  assert.ok(code);

  const wrong = await call(null, 'POST', '/auth/register', { name: 'Ben', email: 'ben@x.com', password: 'mango river lantern', invite_code: 'NOPE' });
  assert.equal(wrong.status, 403);

  for (const [key, name] of [['ben', 'Ben Builder'], ['cy', 'Cy Carer']]) {
    const r = await call(null, 'POST', '/auth/register', { name, email: `${key}@x.com`, password: 'mango river lantern', invite_code: code });
    assert.equal(r.status, 201);
    assert.equal(r.data.joined, ids.team);
    assert.equal(r.data.teams[0].role, 'member');
    tokens[key] = r.data.token;
    ids[key] = r.data.user.id;
  }
  const dup = await call(null, 'POST', '/auth/register', { name: 'Ben again', email: 'BEN@x.com', password: 'mango river lantern', invite_code: code });
  assert.equal(dup.status, 409);
});

test('a notification failure cannot turn a saved chat message into a server error', async () => {
  const dm = await call('ada', 'POST', '/conversations', { user_ids: [ids.ben] });
  assert.equal(dm.status, 201);
  const url = `/conversations/${dm.data.id}/messages`;
  const pushLog = path.join(dataDir, 'push.log');
  const backup = pushLog + '.saved';
  if (fs.existsSync(pushLog)) fs.renameSync(pushLog, backup);
  fs.mkdirSync(pushLog); // Fault injection in the test server's push sink only.
  const payload = { body: 'Chat delivery test', client_key: 'chat-push-failure-test' };
  try {
    const sent = await call('ada', 'POST', url, payload);
    const received = await call('ben', 'GET', url);
    assert.equal(received.data.filter(m => m.body === payload.body).length, 1);
    assert.equal(sent.status, 201, JSON.stringify(sent.data));
    const retried = await call('ada', 'POST', url, payload);
    assert.equal(retried.data.id, sent.data.id);
    assert.equal((await call('ben', 'GET', url)).data.filter(m => m.body === payload.body).length, 1);
    await call('ada', 'DELETE', `/messages/${sent.data.id}`);
  } finally {
    fs.rmdirSync(pushLog);
    if (fs.existsSync(backup)) fs.renameSync(backup, pushLog);
  }
});

test('requests without a valid session are rejected', async () => {
  assert.equal((await call(null, 'GET', '/tasks')).status, 401);
  const bad = await fetch(BASE + '/tasks', { headers: { Authorization: 'Bearer garbage' } });
  assert.equal(bad.status, 401);
});

test('team events can be scheduled, edited, filtered, and removed by their creator', async () => {
  const body = { title: 'Planning session', starts_at: '2027-01-12T10:00', ends_at: '2027-01-12T11:00', location: 'Room 2', attendee_ids: [ids.ben] };
  const made = await call('ada', 'POST', '/events', body);
  assert.equal(made.status, 201);
  assert.deepEqual(made.data.attendee_ids, [ids.ben]);
  assert.ok((await call('ben', 'GET', '/notifications')).data.some((n) => n.type === 'event' && n.link === `event:${made.data.id}`));
  const id = made.data.id;
  assert.equal((await call('ben', 'GET', `/events/${id}`)).data.title, 'Planning session');
  assert.ok((await call('ben', 'GET', '/events?from=2027-01-12T00:00&to=2027-01-13T00:00')).data.some((e) => e.id === id));
  assert.equal((await call('ben', 'PATCH', `/events/${id}`, { title: 'Changed' })).status, 403);
  assert.equal((await call('ada', 'PATCH', `/events/${id}`, { ends_at: '2027-01-12T09:00' })).status, 400);
  const updated = await call('ada', 'PATCH', `/events/${id}`, { title: 'Planning and review', attendee_ids: [] });
  assert.equal(updated.status, 200);
  assert.deepEqual(updated.data.attendee_ids, []);
  assert.equal((await call('ada', 'DELETE', `/events/${id}`)).status, 200);
  assert.ok(!(await call('ada', 'GET', '/events?from=2027-01-12T00:00&to=2027-01-13T00:00')).data.some((e) => e.id === id));
});

test('invitees respond and personal leave is visible with owner controls', async () => {
  const made = await call('ada', 'POST', '/events', { title: 'Review', starts_at: '2027-02-08T10:00', ends_at: '2027-02-08T11:00', attendee_ids: [ids.ben] });
  const id = made.data.id;
  assert.equal(made.data.attendee_statuses[0].status, 'pending');
  assert.equal((await call('cy', 'PATCH', `/events/${id}/response`, { status: 'accepted' })).status, 403);
  assert.equal((await call('ben', 'PATCH', `/events/${id}/response`, { status: 'declined' })).data.attendee_statuses[0].status, 'declined');
  assert.equal((await call('ada', 'PATCH', `/events/${id}`, { title: 'Review again' })).data.attendee_statuses[0].status, 'declined');
  const leave = await call('ben', 'POST', '/events/leave', { starts_on: '2027-02-08', ends_on: '2027-02-10', label: 'Out of office' });
  assert.equal(leave.status, 201);
  assert.ok((await call('cy', 'GET', '/events/leave?from=2027-02-08&to=2027-02-11')).data.some((x) => x.id === leave.data.id));
  assert.equal((await call('cy', 'DELETE', `/events/leave/${leave.data.id}`)).status, 403);
  assert.equal((await call('ben', 'DELETE', `/events/leave/${leave.data.id}`)).status, 200);
});

test('events reject wall-clock times skipped by daylight saving', async () => {
  const created = await call('ada', 'POST', '/teams', { name: 'New York team', timezone: 'America/New_York' });
  assert.equal(created.status, 201);
  const result = await call('ada', 'POST', '/events', { title: 'Gap', starts_at: '2027-03-14T02:30', ends_at: '2027-03-14T03:30', attendee_ids: [] }, created.data.team.id);
  assert.equal(result.status, 400);
});

test('assigning someone else creates a pending assignment and notifies them', async () => {
  const t = await call('ada', 'POST', '/tasks', { title: 'Prepare clinic report', assignee_ids: [ids.ben], assign_note: 'Use the Q4 numbers please' });
  assert.equal(t.status, 201);
  ids.report = t.data.id;
  assert.deepEqual(t.data.assignee_ids, [ids.ben]);
  assert.equal(t.data.assignments[0].state, 'pending');
  assert.equal(t.data.assignments[0].assigned_by, ids.ada);

  const notes = await call('ben', 'GET', '/notifications');
  assert.ok(notes.data.some((n) => n.type === 'assigned' && n.task_id === ids.report));
  const detail = await call('ben', 'GET', `/tasks/${ids.report}`);
  assert.ok(detail.data.comments.some((c) => c.body.includes('Use the Q4 numbers')), 'hand-over note posted as a comment');
});

test('self-assignment is accepted automatically', async () => {
  const t = await call('cy', 'POST', '/tasks', { title: 'My own thing', assignee_ids: [ids.cy] });
  assert.equal(t.data.assignments[0].state, 'accepted');
});

test('assignee can accept; assigner is told', async () => {
  const r = await call('ben', 'POST', `/tasks/${ids.report}/accept`);
  assert.equal(r.status, 200);
  assert.equal(r.data.assignments.find((a) => a.user_id === ids.ben).state, 'accepted');
  const notes = await call('ada', 'GET', '/notifications');
  assert.ok(notes.data.some((n) => n.type === 'accepted' && n.task_id === ids.report));
  assert.equal((await call('cy', 'POST', `/tasks/${ids.report}/accept`)).status, 404, 'only assignees can accept');
});

test('declining needs a reason, removes the assignment and tells the assigner', async () => {
  const t = await call('ada', 'POST', '/tasks', { title: 'Weekend shift cover', assignee_ids: [ids.cy] });
  assert.equal((await call('cy', 'POST', `/tasks/${t.data.id}/decline`, {})).status, 400);
  const r = await call('cy', 'POST', `/tasks/${t.data.id}/decline`, { reason: 'On leave that week' });
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.assignee_ids, []);
  const notes = await call('ada', 'GET', '/notifications');
  assert.ok(notes.data.some((n) => n.type === 'declined' && n.message.includes('On leave')));
  const declined = await call('ada', 'GET', '/tasks/declined');
  assert.ok(declined.data.some((item) => item.task_id === t.data.id && item.reason === 'On leave that week'));
});

test('nudge notifies assignees and is limited to once an hour', async () => {
  const first = await call('ada', 'POST', `/tasks/${ids.report}/nudge`, {});
  assert.equal(first.status, 200);
  assert.equal(first.data.nudged, 1);
  assert.equal((await call('ada', 'POST', `/tasks/${ids.report}/nudge`, {})).status, 429);
  const notes = await call('ben', 'GET', '/notifications');
  assert.ok(notes.data.some((n) => n.type === 'nudge'));
});

test('retrying a create with the same client_key never duplicates', async () => {
  const body = { title: 'Idempotent task', client_key: 'abc-123' };
  const a = await call('ben', 'POST', '/tasks', body);
  const b = await call('ben', 'POST', '/tasks', body);
  assert.equal(a.status, 201);
  assert.equal(b.status, 200);
  assert.equal(a.data.id, b.data.id);
  const all = await call('ben', 'GET', '/tasks?q=Idempotent');
  assert.equal(all.data.length, 1);
});

test('dependencies block completion and reject cycles', async () => {
  const a = await call('ada', 'POST', '/tasks', { title: 'Step A' });
  const b = await call('ada', 'POST', '/tasks', { title: 'Step B' });
  assert.equal((await call('ada', 'POST', `/tasks/${b.data.id}/dependencies`, { blocked_by_id: a.data.id })).status, 201);
  assert.equal((await call('ada', 'POST', `/tasks/${a.data.id}/dependencies`, { blocked_by_id: b.data.id })).status, 409);
  assert.equal((await call('ada', 'PATCH', `/tasks/${b.data.id}`, { status: 'done' })).status, 409);
  assert.equal((await call('ada', 'PATCH', `/tasks/${a.data.id}`, { status: 'done' })).status, 200);
  assert.equal((await call('ada', 'PATCH', `/tasks/${b.data.id}`, { status: 'done' })).status, 200);
});

test('completing a repeating task creates the next one', async () => {
  const t = await call('ada', 'POST', '/tasks', { title: 'Weekly sync', due_date: '2030-01-07', recurrence: 'weekly', assignee_ids: [ids.ada] });
  await call('ada', 'PATCH', `/tasks/${t.data.id}`, { status: 'done' });
  const list = await call('ada', 'GET', '/tasks?q=Weekly%20sync');
  const next = list.data.find((x) => x.status === 'todo');
  assert.ok(next);
  assert.equal(next.due_date, '2030-01-14');
  assert.deepEqual(next.assignee_ids, [ids.ada]);
});

test('validation and permissions', async () => {
  assert.equal((await call('ben', 'POST', '/tasks', { title: '   ' })).status, 400);
  assert.equal((await call('ben', 'POST', '/tasks', { title: 'x', priority: 'mega' })).status, 400);
  assert.equal((await call('ben', 'POST', '/tasks', { title: 'x', due_date: 'tomorrow' })).status, 400);
  assert.equal((await call('ben', 'DELETE', `/tasks/${ids.report}`)).status, 403, 'members cannot delete others’ tasks');
  assert.equal((await call('ben', 'POST', '/projects', { name: 'Nope' })).status, 403);
  assert.equal((await call('ben', 'GET', '/admin/status')).status, 403);
  const raw = await fetch(BASE + '/tasks', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokens.ben}` }, body: '{bad json' });
  assert.equal(raw.status, 400);
});

test('summaries, digest and standup are generated', async () => {
  const s = await call('ada', 'GET', `/tasks/${ids.report}/summary`);
  assert.equal(s.status, 200);
  assert.ok(s.data.lines.length > 0);
  const d = await call('ada', 'GET', '/digest?period=7d');
  assert.equal(d.status, 200);
  assert.ok(d.data.summary.length > 0);
  const su = await call('ben', 'GET', '/digest/standup');
  assert.match(su.data.text, /Today:/);
});

test('admin can take a backup and the database passes its integrity check', async () => {
  const b = await call('ada', 'POST', '/admin/backup');
  assert.equal(b.status, 200);
  assert.ok(b.data.backups.length >= 1);
  const st = await call('ada', 'GET', '/admin/status');
  assert.equal(st.data.integrity_ok, true);
});

test('test notification reaches the user', async () => {
  await call('cy', 'POST', '/notifications/test');
  const n = await call('cy', 'GET', '/notifications');
  assert.ok(n.data.some((x) => x.type === 'test'));
});

test('profile photo: valid images are saved, other content is refused', async () => {
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const ok = await call('ben', 'PATCH', '/me', { avatar: png });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.avatar, png);
  assert.equal((await call('ben', 'PATCH', '/me', { avatar: 'data:text/html;base64,PHNjcmlwdD4=' })).status, 400);
  assert.equal((await call('ben', 'PATCH', '/me', { avatar: 'javascript:alert(1)' })).status, 400);
  const cleared = await call('ben', 'PATCH', '/me', { avatar: null });
  assert.equal(cleared.data.avatar, null);
});

test('My Day: plan, reorder, remove, and unfinished tasks carry over to the next day', async () => {
  const a = await call('ben', 'POST', '/tasks', { title: 'Plan A', assignee_ids: [ids.ben] });
  const b = await call('ben', 'POST', '/tasks', { title: 'Plan B', assignee_ids: [ids.ben] });
  const c = await call('ben', 'POST', '/tasks', { title: 'Plan C', assignee_ids: [ids.ben] });
  for (const t of [a, b, c]) assert.equal((await call('ben', 'POST', '/my-day', { day: '2030-03-04', task_id: t.data.id })).status, 201);
  const ordered = await call('ben', 'PATCH', '/my-day/order', { day: '2030-03-04', task_ids: [c.data.id, a.data.id, b.data.id] });
  assert.deepEqual(ordered.data.items.map((i) => i.task_id), [c.data.id, a.data.id, b.data.id]);
  await call('ben', 'DELETE', `/my-day/${b.data.id}?day=2030-03-04`);
  await call('ben', 'PATCH', `/tasks/${a.data.id}`, { status: 'done' });
  const next = await call('ben', 'GET', '/my-day?day=2030-03-05');
  assert.deepEqual(next.data.items.map((i) => i.task_id), [c.data.id], 'only the unfinished, still-planned task carries over');
  assert.equal(next.data.items[0].carried, true);
  const other = await call('cy', 'GET', '/my-day?day=2030-03-04');
  assert.equal(other.data.items.length, 0, 'My Day is personal');
});

test('reminders are delivered as notifications when due', async () => {
  assert.equal((await call('cy', 'POST', '/reminders', { task_id: ids.report, remind_at: '2001-01-01T00:00:00Z' })).status, 400);
  const r = await call('cy', 'POST', '/reminders', { task_id: ids.report, remind_at: new Date(Date.now() + 500).toISOString(), note: 'call the clinic' });
  assert.equal(r.status, 201);
  assert.equal((await call('cy', 'GET', '/reminders')).data.length, 1);
  await new Promise((res) => setTimeout(res, 1500));
  const n = await call('cy', 'GET', '/notifications');
  assert.ok(n.data.some((x) => x.type === 'reminder' && x.message.includes('call the clinic')));
  assert.equal((await call('cy', 'GET', '/reminders')).data.length, 0, 'delivered reminders are no longer pending');
});

test('templates: save a task as a template and create from it with checklist and subtasks', async () => {
  const src = await call('ada', 'POST', '/tasks', { title: 'Onboard new patient', priority: 'high', checklist: ['Welcome call', 'Send forms'] });
  await call('ada', 'POST', '/tasks', { title: 'Book first visit', parent_id: src.data.id });
  const tpl = await call('ada', 'POST', '/templates', { name: 'Patient onboarding', from_task_id: src.data.id });
  assert.equal(tpl.status, 201);
  assert.deepEqual(tpl.data.data.checklist, ['Welcome call', 'Send forms']);
  assert.deepEqual(tpl.data.data.subtasks, ['Book first visit']);
  const made = await call('ben', 'POST', `/templates/${tpl.data.id}/use`, { title: 'Onboard Ana Souza', assignee_ids: [ids.cy] });
  assert.equal(made.status, 201);
  assert.equal(made.data.priority, 'high');
  assert.equal(made.data.checklist_total, 2);
  const detail = await call('ben', 'GET', `/tasks/${made.data.id}`);
  assert.equal(detail.data.subtasks.length, 1);
  assert.equal(made.data.assignments[0].state, 'pending');
  assert.equal((await call('cy', 'DELETE', `/templates/${tpl.data.id}`)).status, 403, 'members cannot delete others’ templates');
});

test('saved views: personal by default, sharing needs a manager', async () => {
  const mine = await call('ben', 'POST', '/views', { name: 'My urgent', config: { priority: 'urgent' } });
  assert.equal(mine.status, 201);
  assert.equal((await call('ben', 'POST', '/views', { name: 'Team', config: {}, shared: true })).status, 403);
  const shared = await call('ada', 'POST', '/views', { name: 'Overdue (team)', config: { due: 'overdue' }, shared: true });
  assert.equal(shared.status, 201);
  const cyViews = await call('cy', 'GET', '/views');
  assert.deepEqual(cyViews.data.map((v) => v.name), ['Overdue (team)'], 'others see shared views, not personal ones');
  assert.equal((await call('cy', 'DELETE', `/views/${mine.data.id}`)).status, 403);
});

test('project notes: managers can edit', async () => {
  const p = await call('ada', 'POST', '/projects', { name: 'Clinic launch' });
  assert.equal((await call('ben', 'PATCH', `/projects/${p.data.id}/notes`, { notes: 'x' })).status, 403);
  const n = await call('ada', 'PATCH', `/projects/${p.data.id}/notes`, { notes: 'Goal: open on 1 March' });
  assert.equal(n.data.notes, 'Goal: open on 1 March');
});

test('CSV import creates tasks, matches people, projects and dates; members cannot import', async () => {
  assert.equal((await call('ben', 'POST', '/import', { rows: [{ title: 'x' }] })).status, 403);
  const r = await call('ada', 'POST', '/import', { rows: [
    { title: 'Imported one', assignee: 'ben@x.com', project: 'Imported project', due: '25/12/2030', priority: 'High', status: 'In progress', labels: 'ops; admin' },
    { title: 'Imported two', assignee: 'Nobody Known', due: '2030-12-31', priority: 'Alta', status: 'Concluído' },
    { title: '' },
  ] });
  assert.equal(r.status, 201);
  assert.equal(r.data.created, 2);
  assert.equal(r.data.skipped.length, 2);
  const list = await call('ada', 'GET', '/tasks?q=Imported');
  const one = list.data.find((t) => t.title === 'Imported one');
  assert.equal(one.due_date, '2030-12-25');
  assert.equal(one.priority, 'high');
  assert.equal(one.status, 'in_progress');
  assert.deepEqual(one.assignee_ids, [ids.ben]);
  assert.equal(one.assignments[0].state, 'accepted');
  assert.equal(one.label_ids.length, 2);
  const two = list.data.find((t) => t.title === 'Imported two');
  assert.equal(two.priority, 'high', 'Portuguese priority');
  assert.equal(two.status, 'done', 'Portuguese status with accent');
  const boot = await call('ada', 'GET', '/bootstrap');
  assert.ok(boot.data.projects.some((p) => p.name === 'Imported project'));
});

test('health reports the server version', async () => {
  const h = await call(null, 'GET', '/health');
  assert.match(h.data.version, /^\d+\.\d+\.\d+$/);
});

test('resetting or changing a password signs out existing sessions', async () => {
  const code = (await call('ada', 'GET', '/bootstrap')).data.team.invite_code;
  const r = await call(null, 'POST', '/auth/register', { name: 'Dee Device', email: 'dee@x.com', password: 'mango river lantern', invite_code: code });
  tokens.dee = r.data.token;
  assert.equal((await call('dee', 'GET', '/me')).status, 200);
  const reset = await call('ada', 'POST', `/users/${r.data.user.id}/reset-password`);
  assert.equal((await call('dee', 'GET', '/me')).status, 401, 'old session revoked after admin reset');
  const login = await call(null, 'POST', '/auth/login', { email: 'dee@x.com', password: reset.data.temporary_password });
  tokens.dee = login.data.token;
  const changed = await call('dee', 'PATCH', '/me', { current_password: reset.data.temporary_password, new_password: 'brandnew123' });
  assert.ok(changed.data.token, 'the device that changed the password gets a fresh session');
  assert.equal((await call('dee', 'GET', '/me')).status, 401, 'previous token no longer works');
  tokens.dee = changed.data.token;
  assert.equal((await call('dee', 'GET', '/me')).status, 200);
  assert.equal(changed.data.token_version, undefined, 'internal fields are not exposed');
});

test('sign-in rate limit is per visitor behind the local tunnel, not shared by everyone', async () => {
  const attempt = (ip) => fetch(BASE + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip }, body: JSON.stringify({ email: 'nobody@x.com', password: 'wrong' }) });
  let last;
  for (let i = 0; i < 31; i++) last = await attempt('203.0.113.7');
  assert.equal(last.status, 429, 'one visitor hammering sign-in is slowed down');
  assert.equal((await attempt('198.51.100.9')).status, 404, 'another visitor is not affected');
  const h = await fetch(BASE + '/health');
  assert.equal(h.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(h.headers.get('x-powered-by'), null);
});

test('signing in without an account points to sign-up, but nobody can check a long list of emails', async () => {
  const attempt = async (email, ip = '203.0.113.50') => {
    const r = await fetch(BASE + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip }, body: JSON.stringify({ email, password: 'wrong' }) });
    return { status: r.status, ...(await r.json()) };
  };
  const unknown = await attempt('brand-new@x.com');
  assert.equal(unknown.status, 404);
  assert.equal(unknown.reason, 'no_account');
  const known = await attempt('ada@x.com');
  assert.equal(known.status, 401, 'a wrong password on a real account stays a sign-in problem');
  assert.equal(known.reason, undefined);
  assert.equal((await attempt('not-an-email')).status, 401);
  for (let i = 0; i < 19; i++) await attempt(`list-${i}@x.com`);
  const capped = await attempt('list-20@x.com');
  assert.deepEqual([capped.status, capped.error, capped.reason], [401, known.error, undefined], 'past the limit the answer is the same as for a real account');
  assert.equal((await attempt('brand-new@x.com', '198.51.100.50')).status, 404, 'other visitors are not affected');
});

test('deleting a task erases it with its subtasks, comments, time, reminders and notifications', async () => {
  const t = await call('ada', 'POST', '/tasks', { title: 'Secret plan', assignee_ids: [ids.ben] });
  const sub = await call('ada', 'POST', '/tasks', { title: 'Secret step', parent_id: t.data.id });
  await call('ben', 'POST', `/tasks/${t.data.id}/comments`, { body: 'very private words' });
  await call('ben', 'POST', `/tasks/${t.data.id}/time`, { minutes: 15 });
  await call('ben', 'POST', '/reminders', { task_id: t.data.id, remind_at: new Date(Date.now() + 864e5).toISOString() });
  assert.ok((await call('ben', 'GET', '/notifications')).data.some((n) => n.task_id === t.data.id));

  assert.equal((await call('cy', 'DELETE', `/tasks/${t.data.id}`)).status, 403, 'only creator / managers / admins');
  assert.equal((await call('ada', 'DELETE', `/tasks/${t.data.id}`)).status, 200);
  assert.equal((await call('ada', 'GET', `/tasks/${t.data.id}`)).status, 404);
  assert.equal((await call('ada', 'GET', `/tasks/${sub.data.id}`)).status, 404, 'subtasks go too');
  assert.ok(!(await call('ben', 'GET', '/notifications')).data.some((n) => n.task_id === t.data.id), 'notifications go too');
  assert.ok(!(await call('ada', 'GET', '/activity?limit=200')).data.some((a) => a.task_id === t.data.id), 'history goes too');

  // Nothing recoverable left in the database file itself
  const { DatabaseSync } = await import('node:sqlite');
  const raw = Buffer.concat([`teams/${ids.team}.db`, `teams/${ids.team}.db-wal`].map((f) => path.join(dataDir, f)).filter(fs.existsSync).map((f) => fs.readFileSync(f)));
  assert.ok(raw.length > 10000, 'read the real team database');
  assert.ok(!raw.includes('very private words'), 'deleted comment text is overwritten on disk');
  assert.ok(DatabaseSync);
});

test('time entries, notifications and projects can be deleted permanently', async () => {
  const t = await call('ben', 'POST', '/tasks', { title: 'Timed work' });
  await call('ben', 'POST', `/tasks/${t.data.id}/time`, { minutes: 20 });
  const entry = (await call('ben', 'GET', `/tasks/${t.data.id}`)).data.time_entries[0];
  assert.equal((await call('cy', 'DELETE', `/tasks/${t.data.id}/time/${entry.id}`)).status, 403);
  assert.equal((await call('ben', 'DELETE', `/tasks/${t.data.id}/time/${entry.id}`)).status, 200);
  assert.equal((await call('ben', 'GET', `/tasks/${t.data.id}`)).data.time_entries.length, 0);

  await call('ada', 'POST', '/notifications/test');
  const mine = (await call('ada', 'GET', '/notifications')).data;
  assert.ok(mine.length > 0);
  assert.equal((await call('ben', 'DELETE', `/notifications/${mine[0].id}`)).status, 200);
  assert.equal((await call('ada', 'GET', '/notifications')).data.length, mine.length, "you can't delete someone else's");
  await call('ada', 'DELETE', `/notifications/${mine[0].id}`);
  assert.equal((await call('ada', 'GET', '/notifications')).data.length, mine.length - 1);
  assert.equal((await call('ada', 'DELETE', '/notifications')).data.unread, 0);
  assert.equal((await call('ada', 'GET', '/notifications')).data.length, 0);

  const keep = await call('ada', 'POST', '/projects', { name: 'Keep tasks' });
  const kt = await call('ada', 'POST', '/tasks', { title: 'Survivor', project_id: keep.data.id });
  await call('ada', 'DELETE', `/projects/${keep.data.id}`);
  const survivor = (await call('ada', 'GET', `/tasks/${kt.data.id}`)).data;
  assert.equal(survivor.project_id, null);

  const wipe = await call('ada', 'POST', '/projects', { name: 'Wipe all' });
  const wt = await call('ada', 'POST', '/tasks', { title: 'Goner', project_id: wipe.data.id });
  assert.equal((await call('ben', 'DELETE', `/projects/${wipe.data.id}?with_tasks=1`)).status, 403);
  const r = await call('ada', 'DELETE', `/projects/${wipe.data.id}?with_tasks=1`);
  assert.equal(r.data.deleted_tasks, 1);
  assert.equal((await call('ada', 'GET', `/tasks/${wt.data.id}`)).status, 404);
});

test('admins can remove a person from the team, optionally with their comments', async () => {
  const boot = await call('ada', 'GET', '/bootstrap');
  const reg = await call(null, 'POST', '/auth/register', { name: 'Eve Exit', email: 'eve@x.com', password: 'mango river lantern', invite_code: boot.data.team.invite_code });
  tokens.eve = reg.data.token;
  const eve = reg.data.user.id;
  const t = await call('ada', 'POST', '/tasks', { title: 'Shared work', assignee_ids: [eve, ids.ben] });
  await call('eve', 'POST', `/tasks/${t.data.id}/comments`, { body: 'eve was here' });

  assert.equal((await call('ben', 'DELETE', `/users/${eve}`)).status, 403);
  assert.equal((await call('ada', 'DELETE', `/users/${ids.ada}`)).status, 400, 'not yourself');
  assert.equal((await call('ada', 'DELETE', `/users/${eve}?delete_comments=1`)).status, 200);

  assert.equal((await call('eve', 'GET', '/bootstrap')).status, 403, 'they can no longer open the team');
  assert.equal((await call('eve', 'GET', '/me')).data.teams.length, 0, 'their account remains, without this team');
  const task = (await call('ada', 'GET', `/tasks/${t.data.id}`)).data;
  assert.deepEqual(task.assignee_ids, [ids.ben], 'removed from tasks, which stay');
  assert.equal(task.comments.length, 0, 'their comments are gone');
  assert.ok(!(await call('ada', 'GET', '/bootstrap')).data.users.some((u) => u.id === eve), 'gone from the team list');
});

test('admins can replace all backups with one fresh backup', async () => {
  await call('ada', 'POST', '/admin/backup');
  await call('ada', 'POST', '/admin/backup');
  assert.equal((await call('ben', 'POST', '/admin/backups/purge')).status, 403);
  const r = await call('ada', 'POST', '/admin/backups/purge');
  assert.equal(r.status, 200);
  assert.ok(r.data.removed >= 2);
  assert.equal(r.data.backups.length, 1);
});

test('teams are completely separate, and one person can be in several', async () => {
  const z = await call(null, 'POST', '/auth/register', { name: 'Zed Other', email: 'zed@x.com', password: 'mango river lantern' });
  tokens.zed = z.data.token;
  const other = (await call('zed', 'POST', '/teams', { name: 'Other Co' }, null)).data.team.id;
  const secret = await call('zed', 'POST', '/tasks', { title: 'Other Co secret' }, other);
  assert.equal(secret.status, 201);

  // Ada cannot reach Other Co at all, even with its id or its task ids
  assert.equal((await call('ada', 'GET', '/bootstrap', undefined, other)).status, 403);
  assert.equal((await call('ada', 'GET', `/tasks/${secret.data.id}`, undefined, other)).status, 403);
  const mine = (await call('ada', 'GET', '/tasks?parent=any')).data;
  assert.ok(!mine.some((t) => t.title === 'Other Co secret'), 'never mixed into another team');

  // Ben joins Other Co too: one account, two teams, different roles
  const code = (await call('zed', 'GET', '/bootstrap', undefined, other)).data.team.invite_code;
  const preview = await call(null, 'GET', `/invites/${code}`, undefined, null);
  assert.equal(preview.data.name, 'Other Co');
  assert.equal(preview.data.invite_code, undefined, 'invite preview never reveals the code');
  assert.equal((await call('ben', 'GET', '/bootstrap', undefined, null)).data.team.name, 'Clinic Crew', 'one team: chosen automatically');
  const j = await call('ben', 'POST', '/teams/join', { code }, null);
  assert.equal((await call('ben', 'GET', '/bootstrap', undefined, null)).data.reason, 'no_team', 'two teams: the app must say which');
  assert.equal(j.status, 200);
  assert.deepEqual(j.data.teams.map((t) => t.name).sort(), ['Clinic Crew', 'Other Co']);
  assert.equal((await call('ben', 'GET', '/bootstrap', undefined, other)).data.me.role, 'member');
  assert.ok((await call('ben', 'GET', '/tasks?parent=any', undefined, other)).data.some((t) => t.title === 'Other Co secret'));

  // A profile change shows in both teams; the job title stays per team
  await call('ben', 'PATCH', '/me', { name: 'Ben B. Builder', title: 'Volunteer' }, other);
  const inClinic = (await call('ada', 'GET', '/bootstrap')).data.users.find((u) => u.id === ids.ben);
  const inOther = (await call('zed', 'GET', '/bootstrap', undefined, other)).data.users.find((u) => u.id === ids.ben);
  assert.equal(inClinic.name, 'Ben B. Builder');
  assert.equal(inOther.title, 'Volunteer');
  assert.notEqual(inClinic.title, 'Volunteer');

  // Admins of one team cannot reset the password of someone who is also in another team
  assert.equal((await call('zed', 'POST', `/users/${ids.ben}/reset-password`, undefined, other)).status, 403);
  // Notifications say which team they came from
  await call('zed', 'POST', '/tasks', { title: 'For Ben', assignee_ids: [ids.ben] }, other);
  const counts = (await call('ben', 'GET', '/teams', undefined, null)).data;
  assert.ok(counts.find((t) => t.id === other).unread >= 1);

  // Leaving and deleting
  assert.equal((await call('ben', 'POST', '/team/leave', undefined, other)).status, 200);
  assert.equal((await call('ben', 'GET', '/bootstrap', undefined, other)).status, 403);
  assert.equal((await call('zed', 'DELETE', '/team', { confirm_name: 'wrong' }, other)).status, 400);
  assert.equal((await call('zed', 'DELETE', '/team', { confirm_name: 'Other Co' }, other)).status, 200);
  assert.ok(!fs.existsSync(path.join(dataDir, 'teams', `${other}.db`)), 'its database file is gone');
  assert.equal((await call('zed', 'GET', '/teams', undefined, null)).data.length, 0);
});

test('team branding: admins set logo, colours and name; values are checked', async () => {
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const r = await call('ada', 'PATCH', '/team', { name: 'Clinic Crew', brand: { logo: png, primary: '#AA3366', sidebar: '#101820', app_name: 'Crew Tasks', font: 'classic', corners: 'sharp' } });
  assert.equal(r.status, 200);
  assert.equal(r.data.brand.primary, '#aa3366');
  assert.equal(r.data.brand.app_name, 'Crew Tasks');
  assert.equal((await call('ben', 'GET', '/bootstrap')).data.team.brand.logo, png, 'every member gets the look');
  assert.equal((await call('ben', 'PATCH', '/team', { brand: { primary: '#000000' } })).status, 403);
  assert.equal((await call('ada', 'PATCH', '/team', { brand: { primary: 'red; background:url(x)' } })).status, 400);
  assert.equal((await call('ada', 'PATCH', '/team', { brand: { logo: 'data:image/svg+xml;base64,PHN2Zz4=' } })).status, 400);
  assert.equal((await call('ada', 'PATCH', '/team', { timezone: 'Mars/Olympus' })).status, 400);
  const cleared = await call('ada', 'PATCH', '/team', { brand: { logo: '' } });
  assert.equal(cleared.data.brand.logo, undefined, 'an empty value removes it');
  assert.equal(cleared.data.brand.primary, '#aa3366', 'other choices are kept');
});

test('progress: from checklist, set by hand, and done is 100%', async () => {
  const t = await call('ben', 'POST', '/tasks', { title: 'Progress task', checklist: ['a', 'b', 'c', 'd'] });
  assert.equal(t.data.progress_pct, 0);
  const d = (await call('ben', 'GET', `/tasks/${t.data.id}`)).data;
  await call('ben', 'PATCH', `/tasks/${t.data.id}/checklist/${d.checklist[0].id}`, { done: true });
  let now = (await call('ben', 'GET', `/tasks/${t.data.id}`)).data;
  assert.equal(now.progress_pct, 25);
  assert.equal(now.progress_source, 'checklist');
  assert.equal((await call('ben', 'PATCH', `/tasks/${t.data.id}`, { progress: 140 })).status, 400);
  now = (await call('ben', 'PATCH', `/tasks/${t.data.id}`, { progress: 60 })).data;
  assert.equal(now.progress_pct, 60);
  assert.equal(now.progress_source, 'manual');
  now = (await call('ben', 'PATCH', `/tasks/${t.data.id}`, { status: 'done' })).data;
  assert.equal(now.progress_pct, 100);
  // That counted as progress on one task today
  const p = (await call('ben', 'GET', '/progress/me')).data;
  assert.ok(p.days[p.today].includes(t.data.id));
});

test('moving a deadline records why and tells whoever delegated it', async () => {
  const t = await call('ada', 'POST', '/tasks', { title: 'Quarterly report', due_date: '2026-12-05', assignee_ids: [ids.ben] });
  await call('ben', 'POST', `/tasks/${t.data.id}/accept`);
  const moved = await call('ben', 'PATCH', `/tasks/${t.data.id}`, { due_date: '2026-12-12', due_reason: 'Waiting for the finance numbers' });
  assert.equal(moved.status, 200);
  assert.equal(moved.data.deadline_changes, 1);
  const detail = (await call('ada', 'GET', `/tasks/${t.data.id}`)).data;
  assert.deepEqual([detail.deadline_history[0].from, detail.deadline_history[0].to, detail.deadline_history[0].reason, detail.deadline_history[0].later], ['2026-12-05', '2026-12-12', 'Waiting for the finance numbers', true]);
  const n = (await call('ada', 'GET', '/notifications')).data.find((x) => x.type === 'deadline' && x.task_id === t.data.id);
  assert.ok(n, 'the delegator is notified');
  assert.match(n.message, /extended the deadline/);
  assert.match(n.message, /finance numbers/);
});

test('a task can be transferred from one person to another', async () => {
  const t = await call('ada', 'POST', '/tasks', { title: 'Call the supplier', assignee_ids: [ids.ben] });
  assert.equal((await call('cy', 'POST', `/tasks/${t.data.id}/transfer`, { to_user_id: ids.cy })).status, 403, 'not yours to hand on');
  const r = await call('ben', 'POST', `/tasks/${t.data.id}/transfer`, { to_user_id: ids.cy, note: 'Cy knows them better' });
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.assignee_ids, [ids.cy]);
  assert.equal(r.data.assignments[0].state, 'pending', 'the new person still accepts it');
  const forCy = (await call('cy', 'GET', '/notifications')).data.find((x) => x.task_id === t.data.id);
  assert.match(forCy.message, /handed “Call the supplier” over to you: “Cy knows them better”/);
  assert.ok((await call('ada', 'GET', '/notifications')).data.some((x) => x.task_id === t.data.id && /moved from Ben/.test(x.message)), 'the delegator hears about it');
});

test('documents: attach to a task, download, delete; files never outlive their task', async () => {
  const t = await call('ben', 'POST', '/tasks', { title: 'Contract review' });
  const up = (name, type, body, who = 'ben', url = `/tasks/${t.data.id}/attachments`) => fetch(BASE + url, { method: 'POST', headers: { Authorization: `Bearer ${tokens[who]}`, 'X-Team': String(ids.team), 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(name), 'X-File-Type': type }, body });
  const res = await up('Contrato final.pdf', 'application/pdf', Buffer.from('%PDF-1.4 hello'));
  assert.equal(res.status, 201);
  const a = await res.json();
  assert.equal(a.name, 'Contrato final.pdf');
  assert.equal((await call('ben', 'GET', `/tasks/${t.data.id}`)).data.attachments.length, 1);
  const dl = await fetch(`${BASE}/attachments/${a.id}`, { headers: { Authorization: `Bearer ${tokens.cy}`, 'X-Team': String(ids.team) } });
  assert.equal(dl.status, 200);
  assert.equal(await dl.text(), '%PDF-1.4 hello');
  assert.equal(dl.headers.get('content-type'), 'application/octet-stream', 'never rendered as a page');
  assert.equal((await fetch(`${BASE}/attachments/${a.id}`)).status, 401);
  assert.equal((await call('cy', 'DELETE', `/attachments/${a.id}`)).status, 403);
  const dir = path.join(dataDir, 'files', `team-${ids.team}`);
  assert.equal(fs.readdirSync(dir).length, 1);
  const big = await up('huge.bin', 'application/octet-stream', Buffer.alloc(26 * 1024 * 1024));
  assert.equal(big.status, 413);
  await call('ben', 'DELETE', `/tasks/${t.data.id}`);
  // the sweeper keeps files younger than a minute (an upload may be in flight), so age the file and sweep again
  for (const f of fs.readdirSync(dir)) fs.utimesSync(path.join(dir, f), new Date(Date.now() - 120e3), new Date(Date.now() - 120e3));
  const t2 = await call('ben', 'POST', '/tasks', { title: 'Sweep trigger' });
  await call('ben', 'DELETE', `/tasks/${t2.data.id}`);
  assert.equal(fs.readdirSync(dir).length, 0, 'the file is gone from disk');
});

test('messages: team chat, direct chats, groups, unread counts and privacy', async () => {
  const list = (await call('ben', 'GET', '/conversations')).data;
  const everyone = list.find((c) => c.kind === 'team');
  assert.ok(everyone, 'everyone has the team chat');
  const dm = (await call('ada', 'POST', '/conversations', { user_ids: [ids.ben] })).data;
  assert.equal((await call('ben', 'POST', '/conversations', { user_ids: [ids.ada] })).data.id, dm.id, 'a direct chat is reused');
  const sent = await call('ada', 'POST', `/conversations/${dm.id}/messages`, { body: 'Hi Ben, got a minute?', client_key: 'k-1' });
  assert.equal(sent.status, 201);
  assert.ok((await call('ben', 'GET', '/teams', undefined, null)).data.find((t) => t.id === ids.team).chat_unread > 0, 'the team switcher counts unread chat in another team');
  assert.equal((await call('ada', 'POST', `/conversations/${dm.id}/messages`, { body: 'Hi Ben, got a minute?', client_key: 'k-1' })).data.id, sent.data.id, 'retries do not duplicate');
  let ben = (await call('ben', 'GET', '/conversations')).data.find((c) => c.id === dm.id);
  assert.equal(ben.unread, 1);
  assert.equal((await call('cy', 'GET', `/conversations/${dm.id}/messages`)).status, 404, 'others cannot read a direct chat');
  assert.equal((await call('ben', 'POST', `/conversations/${everyone.id}/messages`, { body: 'Wrong chat', reply_to_id: sent.data.id })).status, 400);
  assert.equal((await call('ben', 'POST', `/conversations/${dm.id}/messages`, { body: 'Bad target', reply_to_id: 'oops' })).status, 400);
  const reply = await call('ben', 'POST', `/conversations/${dm.id}/messages`, { body: 'Sure', reply_to_id: sent.data.id, client_key: 'reply-k-1' });
  assert.equal(reply.status, 201);
  assert.equal(reply.data.reply.body, sent.data.body);
  assert.equal((await call('ben', 'POST', `/conversations/${dm.id}/messages`, { body: 'Sure', reply_to_id: sent.data.id, client_key: 'reply-k-1' })).data.id, reply.data.id);
  assert.equal((await call('ada', 'POST', `/conversations/${dm.id}/messages`, { body: 'Hijack', client_key: 'reply-k-1' })).status, 409);
  await call('ben', 'POST', `/conversations/${dm.id}/read`);
  ben = (await call('ben', 'GET', '/conversations')).data.find((c) => c.id === dm.id);
  assert.equal(ben.unread, 0);
  assert.equal((await call('ada', 'DELETE', `/messages/${sent.data.id}`)).status, 200);
  const loadedReply = (await call('ben', 'GET', `/conversations/${dm.id}/messages`)).data.find((x) => x.id === reply.data.id);
  assert.equal(loadedReply.reply_to_id, sent.data.id);
  assert.equal(loadedReply.reply, null, 'deleted target remains a safe placeholder');
  const group = (await call('ada', 'POST', '/conversations', { user_ids: [ids.ben, ids.cy], name: 'Launch crew' })).data;
  assert.equal(group.kind, 'group');
  assert.deepEqual(group.member_ids.sort(), [ids.ada, ids.ben, ids.cy].sort());
  const m = (await call('cy', 'POST', `/conversations/${group.id}/messages`, { body: 'Ready!' })).data;
  assert.equal((await call('ben', 'DELETE', `/messages/${m.id}`)).status, 403);
  assert.equal((await call('cy', 'DELETE', `/messages/${m.id}`)).status, 200);
  assert.equal((await call('ada', 'GET', `/conversations/${group.id}/messages`)).data.length, 0, 'deleted for everyone');
});

test('calls: ringing, joining and passing connection messages between the two people', async () => {
  const open = (who) => new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws?token=${tokens[who]}&team=${ids.team}`);
    ws.inbox = [];
    ws.onmessage = (e) => ws.inbox.push(JSON.parse(e.data));
    ws.onopen = () => resolve(ws);
    ws.onerror = reject;
  });
  const waitFor = async (ws, type) => {
    for (let i = 0; i < 50; i++) { const m = ws.inbox.find((x) => x.type === type); if (m) { ws.inbox.splice(ws.inbox.indexOf(m), 1); return m.payload; } await new Promise((r) => setTimeout(r, 40)); }
    throw new Error(`no ${type}`);
  };
  const a = await open('ada'), b = await open('ben'), c = await open('cy');
  a.send(JSON.stringify({ type: 'call:start', call_id: 'test-call-0001', to: [ids.ben], video: true }));
  const ring = await waitFor(b, 'call:incoming');
  assert.equal(ring.from, ids.ada);
  assert.equal(ring.video, true);
  b.send(JSON.stringify({ type: 'call:join', call_id: 'test-call-0001' }));
  assert.deepEqual((await waitFor(b, 'call:joined')).peers, [ids.ada]);
  await waitFor(a, 'call:peer-joined');
  b.send(JSON.stringify({ type: 'call:signal', call_id: 'test-call-0001', to: ids.ada, data: { sdp: 'offer' } }));
  assert.deepEqual((await waitFor(a, 'call:signal')).data, { sdp: 'offer' });
  b.send(JSON.stringify({ type: 'call:hand', call_id: 'test-call-0001', active: true }));
  assert.deepEqual(await waitFor(a, 'call:hand'), { call_id: 'test-call-0001', from: ids.ben, active: true });
  assert.equal((await waitFor(b, 'call:hand')).active, true);
  b.send(JSON.stringify({ type: 'call:hand', call_id: 'test-call-0001', active: false }));
  assert.equal((await waitFor(a, 'call:hand')).active, false);
  // Someone not in the call cannot inject messages
  c.send(JSON.stringify({ type: 'call:signal', call_id: 'test-call-0001', to: ids.ada, data: { sdp: 'evil' } }));
  await new Promise((r) => setTimeout(r, 200));
  assert.ok(!a.inbox.some((x) => x.type === 'call:signal'));
  a.send(JSON.stringify({ type: 'call:leave', call_id: 'test-call-0001' }));
  assert.equal((await waitFor(b, 'call:ended')).reason, 'ended');
  // The call is noted in their direct chat
  await new Promise((r) => setTimeout(r, 100));
  const dm = (await call('ben', 'GET', '/conversations')).data.find((x) => x.kind === 'direct' && x.member_ids.includes(ids.ada));
  assert.equal(dm.last_message.kind, 'call');
  assert.equal(dm.last_message.data.missed, false);
  [a, b, c].forEach((w) => w.close());
  assert.ok((await call('ada', 'GET', '/calls/config')).data.iceServers.length >= 1);
});

test('search finds tasks, messages, files and people, but never chats you are not in', async () => {
  await call('ada', 'POST', '/tasks', { title: 'Zebra campaign launch' });
  const dm = (await call('ada', 'POST', '/conversations', { user_ids: [ids.ben] })).data;
  await call('ada', 'POST', `/conversations/${dm.id}/messages`, { body: 'the zebra budget is approved' });
  const forBen = (await call('ben', 'GET', '/search?q=zebra')).data;
  assert.ok(forBen.tasks.some((t) => t.title === 'Zebra campaign launch'));
  assert.ok(forBen.messages.some((m) => m.body.includes('zebra budget')));
  const forCy = (await call('cy', 'GET', '/search?q=zebra')).data;
  assert.equal(forCy.messages.length, 0, "Cy can't find a private chat between Ada and Ben");
  assert.ok((await call('cy', 'GET', '/search?q=Ben')).data.people.some((p) => p.id === ids.ben));
  assert.equal((await call('cy', 'GET', '/search?q=%25')).status, 200, 'wildcards are treated as text');
});

test('chat: reactions, seen receipts, @mentions notify, files list', async () => {
  const group = (await call('ada', 'POST', '/conversations', { user_ids: [ids.ben, ids.cy], name: 'Design' })).data;
  const m = (await call('ada', 'POST', `/conversations/${group.id}/messages`, { body: `@[Cy Carer](${ids.cy}) can you check the logo?` })).data;
  const n = (await call('cy', 'GET', '/notifications')).data.find((x) => x.type === 'mention' && x.link === `chat:${group.id}`);
  assert.ok(n, 'mentioned person is notified with a link to the chat');
  assert.match(n.message, /mentioned you in Design: “@Cy Carer can you check the logo\?”/);
  let r = (await call('ben', 'POST', `/messages/${m.id}/reactions`, { emoji: '👍' })).data;
  assert.deepEqual(r.reactions, { '👍': [ids.ben] });
  r = (await call('ben', 'POST', `/messages/${m.id}/reactions`, { emoji: '👍' })).data;
  assert.deepEqual(r.reactions, {}, 'tapping again removes it');
  assert.equal((await call('ben', 'POST', `/messages/${m.id}/reactions`, { emoji: '<script>' })).status, 400);
  await call('cy', 'POST', `/conversations/${group.id}/read`);
  const seen = (await call('ada', 'GET', '/conversations')).data.find((c) => c.id === group.id);
  assert.equal(seen.reads[ids.cy], m.id, 'Ada can see Cy has read it');
  const files = (await call('ben', 'GET', '/files')).data;
  assert.ok(Array.isArray(files.files) && files.quota > 0);
});

test('Journey awards verified task XP once, including after reopening', async () => {
  const before = await call('ada', 'GET', '/journey/me');
  assert.equal(before.status, 200);
  const made = await call('ada', 'POST', '/tasks', { title: 'Journey test', priority: 'high', due_date: '2030-01-01' });
  assert.equal(made.status, 201);
  const done = await call('ada', 'PATCH', `/tasks/${made.data.id}`, { status: 'done' });
  assert.equal(done.status, 200);
  const earned = await call('ada', 'GET', '/journey/me');
  assert.equal(earned.status, 200);
  assert.ok(earned.data.xp >= before.data.xp + 45);
  assert.ok(earned.data.achievements.some((a) => a.id === 'first' && a.unlocked_at));
  await call('ada', 'PATCH', `/tasks/${made.data.id}`, { status: 'todo' });
  await call('ada', 'PATCH', `/tasks/${made.data.id}`, { status: 'done' });
  const again = await call('ada', 'GET', '/journey/me');
  assert.equal(again.data.xp, earned.data.xp);
  assert.equal(again.data.tasks_done, earned.data.tasks_done);
});

test('schedule risk follows elapsed time and progress', async () => {
  const today = (await call('ada', 'GET', '/progress/me')).data.today;
  const soon = new Date(Date.parse(today + 'T12:00:00Z') + 864e5).toISOString().slice(0, 10);
  const start = new Date(Date.parse(today + 'T12:00:00Z') - 4 * 864e5).toISOString().slice(0, 10);
  const t = await call('ada', 'POST', '/tasks', { title: 'Big report', start_date: start, due_date: soon, assignee_ids: [ids.ada] });
  assert.equal(t.data.risk, 'at_risk');
  assert.ok(t.data.risk_score >= 60 && t.data.risk_score <= 100);
  const ok = await call('ada', 'PATCH', `/tasks/${t.data.id}`, { progress: 80 });
  assert.equal(ok.data.risk, null, 'work caught up with the elapsed schedule');
});

test('push: devices register, and people without Agram open get notified (messages, tasks, calls)', async (t) => {
  assert.match((await call('cy', 'GET', '/push/key', undefined, null)).data.key, /^[A-Za-z0-9_-]{60,}$/);
  assert.equal((await call('cy', 'POST', '/push/subscribe', { subscription: { endpoint: 'http://evil', keys: {} } }, null)).status, 400);
  assert.equal((await call('cy', 'POST', '/push/subscribe', { subscription: { endpoint: 'https://push.example.com/abc', keys: { p256dh: 'x', auth: 'y' } } }, null)).status, 200);
  const log = path.join(dataDir, 'push.log');
  fs.writeFileSync(log, '');
  const pushed = () => fs.readFileSync(log, 'utf8').split('\n').slice(0, -1)
    .filter(Boolean).map((line) => JSON.parse(line)).filter(p => p.userId === ids.cy);
  const waitFor = async (find, description) => {
    const deadline = Date.now() + 5000;
    do {
      const value = find();
      if (value) return value;
      await new Promise(resolve => setTimeout(resolve, 25));
    } while (Date.now() < deadline);
    assert.fail(`Timed out waiting for ${description}`);
  };
  const open = who => {
    const inbox = [];
    const socket = new WebSocket(`ws://127.0.0.1:${PORT}/ws?token=${tokens[who]}&team=${ids.team}`);
    socket.addEventListener('message', e => inbox.push(JSON.parse(e.data)));
    t.after(() => socket.close());
    return { inbox, socket };
  };
  const sentTask = async title => {
    const r = await call('ada', 'POST', '/tasks', { title, assignee_ids: [ids.cy] });
    assert.equal(r.status, 201, JSON.stringify(r.data));
  };
  // The write acknowledgment may arrive before notification side effects have completed.
  await sentTask('Push me');
  const dm = await call('ada', 'POST', '/conversations', { user_ids: [ids.cy] });
  assert.ok(dm.status === 200 || dm.status === 201, JSON.stringify(dm.data));
  const send = async body => {
    const r = await call('ada', 'POST', `/conversations/${dm.data.id}/messages`, { body });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    return r.data.id;
  };
  const messagePush = body => p => p.payload.kind === 'message' &&
    p.payload.body === body && p.payload.conversation_id === dm.data.id;
  const taskPush = title => p => p.payload.kind === 'notification' && p.payload.body.includes(title);

  await send('Are you there?');
  await waitFor(() => pushed().find(taskPush('Push me')), 'offline task push');
  await waitFor(() => pushed().find(messagePush('Are you there?')), 'offline chat push');

  // With Agram open on this team, realtime delivery replaces browser push.
  const ada = open('ada');
  const cyOnline = open('cy');
  await waitFor(() => cyOnline.inbox.some(e => e.type === 'presence' && e.payload.online.includes(ids.cy)),
    'recipient to be registered as online');
  const second = await send('Second one');
  await waitFor(() => cyOnline.inbox.some(e => e.type === 'message:new' && e.payload.id === second),
    'online chat delivery');

  const phone = { endpoint: 'https://push.example.com/android', keys: { p256dh: 'x', auth: 'y' } };
  assert.equal((await call('cy', 'POST', '/push/subscribe', { subscription: phone, client_kind: 'android' }, null)).status, 200);
  // Opening the shared Agram site in Chrome does not demote the installed app's registration.
  assert.equal((await call('cy', 'POST', '/push/subscribe', { subscription: phone }, null)).status, 200);
  await send('Reach the phone as well');
  await sentTask('Android assignment');
  await waitFor(() => pushed().find(p => p.delivery === 'android' && messagePush('Reach the phone as well')(p)),
    'Android-only chat push');
  await waitFor(() => pushed().find(p => p.delivery === 'android' && taskPush('Android assignment')(p)),
    'Android-only task push');
  assert.ok(!pushed().some(messagePush('Second one')), 'browser push is suppressed for the realtime message');
  assert.equal((await call('cy', 'POST', '/push/unsubscribe', { endpoint: phone.endpoint }, null)).status, 200);

  // Wait for server-confirmed disconnect, not an arbitrary sleep after closing a socket.
  ada.inbox.length = 0;
  cyOnline.socket.close();
  await waitFor(() => ada.inbox.some(e => e.type === 'presence' && !e.payload.online.includes(ids.cy)),
    'recipient to be registered as offline');
  const callId = 'push-call-0001';
  ada.socket.send(JSON.stringify({ type: 'call:start', call_id: callId, to: [ids.cy], video: false }));
  const ringPush = await waitFor(() => pushed().find(p => p.payload.kind === 'call' && p.payload.call_id === callId),
    'offline call push');
  assert.match(ringPush.payload.title, /Ada Admin is calling you/);
  const cyReopened = open('cy');
  await waitFor(() => cyReopened.inbox.some(e => e.type === 'call:incoming' && e.payload.call_id === callId),
    'the incoming call to ring when the recipient reopens Agram');
  ada.socket.send(JSON.stringify({ type: 'call:leave', call_id: callId }));
});

test('tasks can be due by a date and time, or run from one time to another', async () => {
  const a = await call('ada', 'POST', '/tasks', { title: 'Send invoice', priority: 'urgent', due_date: '2026-12-10', due_time: '17:00' });
  assert.deepEqual([a.data.priority, a.data.due_date, a.data.due_time, a.data.start_date], ['urgent', '2026-12-10', '17:00', null]);
  const b = await call('ada', 'POST', '/tasks', { title: 'Training session', start_date: '2026-12-11', start_time: '14:00', due_date: '2026-12-11', due_time: '16:30' });
  assert.deepEqual([b.data.start_date, b.data.start_time, b.data.due_date, b.data.due_time], ['2026-12-11', '14:00', '2026-12-11', '16:30']);
  assert.equal((await call('ada', 'POST', '/tasks', { title: 'Backwards', start_date: '2026-12-12', due_date: '2026-12-11' })).status, 400);
  assert.equal((await call('ada', 'POST', '/tasks', { title: 'Bad time', due_date: '2026-12-11', due_time: '25:99' })).status, 400);
  const c = await call('ada', 'PATCH', `/tasks/${a.data.id}`, { due_time: null });
  assert.equal(c.data.due_time, null);
});

test('a call in one team reaches you while you are looking at another team', async () => {
  const side = (await call('ada', 'POST', '/teams', { name: 'Side Project' }, null)).data.team.id;
  const open = (who, team) => new Promise((resolve) => { const w = new WebSocket(`ws://127.0.0.1:${PORT}/ws?token=${tokens[who]}&team=${team}`); w.inbox = []; w.onmessage = (e) => w.inbox.push(JSON.parse(e.data)); w.onopen = () => resolve(w); });
  const adaOnSide = await open('ada', side);
  const ben = await open('ben', ids.team);
  ben.send(JSON.stringify({ type: 'call:start', call_id: 'cross-team-0001', to: [ids.ada], video: false }));
  await new Promise((r) => setTimeout(r, 300));
  const offer = adaOnSide.inbox.find((m) => m.type === 'call:elsewhere');
  assert.ok(offer, 'offered to switch teams');
  assert.equal(offer.payload.team_id, ids.team);
  assert.match(offer.payload.caller, /Ben/);
  ben.send(JSON.stringify({ type: 'call:leave', call_id: 'cross-team-0001' }));
  adaOnSide.close(); ben.close();
});

test('starter packs give a new team a ready-made first project', async () => {
  const list = (await call('ada', 'GET', '/starters')).data;
  assert.ok(list.length >= 5 && list.some((s) => s.key === 'marketing'));
  const t = (await call('ada', 'POST', '/teams', { name: 'Starter Co', starter: 'event' }, null)).data.team.id;
  const tasks = (await call('ada', 'GET', '/tasks', undefined, t)).data;
  assert.equal(tasks.length, 6);
  assert.ok(tasks.every((x) => x.assignee_ids[0] === ids.ada && x.project_id));
  assert.ok(tasks.some((x) => x.checklist_total > 0 && x.due_date));
  assert.equal((await call('ben', 'POST', '/team/starter', { key: 'software' })).status, 403, 'members cannot add packs');
  assert.equal((await call('ada', 'POST', '/team/starter', { key: 'nope' })).status, 400);
});

test('forgotten password: emailed one-hour link, works once, signs out other devices', async () => {
  const log = path.join(dataDir, 'mail.log');
  fs.writeFileSync(log, '');
  assert.equal((await call(null, 'GET', '/health', undefined, null)).data.password_reset, true);
  assert.equal((await call(null, 'POST', '/auth/forgot', { email: 'nobody@nowhere.test' }, null)).status, 200, 'same answer for unknown emails');
  assert.equal(fs.readFileSync(log, 'utf8').trim(), '', 'but nothing is sent');
  const old = tokens.cy;
  await call(null, 'POST', '/auth/forgot', { email: 'cy@x.com' }, null);
  await new Promise((r) => setTimeout(r, 100));
  const mail = JSON.parse(fs.readFileSync(log, 'utf8').trim().split('\n')[0]);
  assert.equal(mail.to, 'cy@x.com');
  const link = mail.text.match(/https:\/\/xf\.example\.com\/\?reset=([\w-]+)/);
  assert.ok(link, 'link uses the configured public address');
  assert.equal((await call(null, 'POST', '/auth/reset', { token: link[1], password: 'short' }, null)).status, 400);
  const r = await call(null, 'POST', '/auth/reset', { token: link[1], password: 'brand-new-pass' }, null);
  assert.equal(r.status, 200);
  tokens.cy = r.data.token;
  assert.equal((await call(null, 'POST', '/auth/reset', { token: link[1], password: 'again-again' }, null)).status, 400, 'a link works only once');
  assert.equal((await fetch(BASE + '/me', { headers: { Authorization: `Bearer ${old}` } })).status, 401, 'old sessions are signed out');
  assert.equal((await call(null, 'POST', '/auth/login', { email: 'cy@x.com', password: 'brand-new-pass' }, null)).status, 200);
  // Sign out everywhere keeps this device signed in
  const fresh = (await call('cy', 'POST', '/me/sign-out-everywhere', undefined, null)).data.token;
  assert.equal((await fetch(BASE + '/me', { headers: { Authorization: `Bearer ${tokens.cy}` } })).status, 401);
  tokens.cy = fresh;
  assert.equal((await call('cy', 'GET', '/me', undefined, null)).status, 200);
});

test('people can delete their own account (and teams only they belong to)', async () => {
  const boot = await call('ada', 'GET', '/bootstrap');
  const reg = await call(null, 'POST', '/auth/register', { name: 'Gina Gone', email: 'gina@x.com', password: 'mango river lantern', invite_code: boot.data.team.invite_code });
  tokens.gina = reg.data.token;
  const solo = (await call('gina', 'POST', '/teams', { name: 'Gina Solo' }, null)).data.team.id;
  await call('gina', 'POST', '/tasks', { title: 'Gina secret plan' }, solo);
  const dm = (await call('gina', 'POST', '/conversations', { user_ids: [ids.ada] })).data;
  await call('gina', 'POST', `/conversations/${dm.id}/messages`, { body: 'gina was here' });
  const everyone = (await call('ada', 'GET', '/conversations')).data.find(c => c.kind === 'team');
  const original = (await call('ada', 'POST', `/conversations/${everyone.id}/messages`, { body: 'Team message that remains' })).data;
  const thread = `/conversations/${everyone.id}/threads/${original.id}`;
  assert.equal((await call('gina', 'POST', thread, { body:'Gina’s thread reply', client_key:'gina-test-1' })).status, 201);
  assert.equal((await call('ada', 'POST', thread, { body:'A teammate reply', client_key:'ada-test-1' })).status, 201);
  const exported = (await call('gina','GET','/me/export',undefined,null)).data.teams.flatMap(t => t.chat_thread_replies_sent);
  assert.deepEqual(exported.map(r => r.body), ['Gina’s thread reply']);
  assert.equal(exported[0].client_key, undefined);
  const plan = (await call('gina', 'GET', '/me/deletion', undefined, null)).data.teams;
  assert.deepEqual(plan.map((t) => [t.name, t.action]).sort(), [['Clinic Crew', 'leave'], ['Gina Solo', 'delete_team']]);
  assert.equal((await call('gina', 'DELETE', '/me', { password: 'wrong' }, null)).status, 403);
  assert.equal((await call('gina', 'DELETE', '/me', { password: 'mango river lantern', erase_content: true }, null)).status, 200);
  assert.equal((await call('gina', 'GET', '/me', undefined, null)).status, 401, 'signed out');
  assert.equal((await call(null, 'POST', '/auth/login', { email: 'gina@x.com', password: 'mango river lantern' }, null)).status, 404, 'account gone');
  assert.ok(!fs.existsSync(path.join(dataDir, 'teams', `${solo}.db`)), 'her solo team is erased');
  assert.equal((await call('ada', 'GET', `/conversations/${dm.id}/messages`)).data.length, 0, 'her messages are erased');
  assert.deepEqual((await call('ada', 'GET', thread)).data.replies.map(r => r.body), ['A teammate reply']);
  assert.ok(!(await call('ada', 'GET', '/bootstrap')).data.users.some((u) => u.name === 'Gina Gone'));
  // The only admin of a team with other people must hand over first
  const z = await call(null, 'POST', '/auth/register', { name: 'Zoe Boss', email: 'zoe@x.com', password: 'mango river lantern' });
  tokens.zoe = z.data.token;
  const zt = (await call('zoe', 'POST', '/teams', { name: 'Zoe Inc' }, null)).data.team.id;
  const zc = (await call('zoe', 'GET', '/bootstrap', undefined, zt)).data.team.invite_code;
  await call('ben', 'POST', '/teams/join', { code: zc }, null);
  const r = await call('zoe', 'DELETE', '/me', { password: 'mango river lantern' }, null);
  assert.equal(r.status, 409);
  assert.match(r.data.error, /Zoe Inc/);
});

test('admins can check email setup and send themselves a test email', async () => {
  const st = (await call('ada', 'GET', '/admin/email')).data;
  assert.equal(st.enabled, true);
  assert.equal(st.public_url, 'https://xf.example.com');
  assert.equal(JSON.stringify(st).includes('PASS'), false);
  assert.equal((await call('ben', 'POST', '/admin/email/test')).status, 403);
  const log = path.join(dataDir, 'mail.log');
  fs.writeFileSync(log, '');
  assert.equal((await call('ada', 'POST', '/admin/email/test')).status, 200);
  assert.equal(JSON.parse(fs.readFileSync(log, 'utf8').trim()).to, 'ada@x.com');
  assert.equal((await call('ada', 'POST', '/admin/email/test')).status, 502, 'limited to one every 30 s');
});

test('comments: threaded replies notify the thread, and comments take reactions', async () => {
  const t = await call('ada', 'POST', '/tasks', { title: 'Threaded task', assignee_ids: [ids.ben] });
  const top = (await call('ben', 'POST', `/tasks/${t.data.id}/comments`, { body: 'Should we use the blue logo?' })).data;
  const reply = await call('ada', 'POST', `/tasks/${t.data.id}/comments`, { body: 'Yes, the blue one', parent_id: top.id });
  assert.equal(reply.data.parent_id, top.id);
  const nested = await call('ben', 'POST', `/tasks/${t.data.id}/comments`, { body: 'Great', parent_id: reply.data.id });
  assert.equal(nested.data.parent_id, top.id, 'replies to replies stay in one thread');
  assert.ok((await call('ben', 'GET', '/notifications')).data.some((n) => /replied on “Threaded task”: “Yes, the blue one”/.test(n.message)));
  const r = await call('cy', 'POST', `/tasks/${t.data.id}/comments/${top.id}/reactions`, { emoji: '👍' });
  assert.deepEqual(r.data.reactions, { '👍': [ids.cy] });
  assert.equal((await call('cy', 'POST', `/tasks/${t.data.id}/comments/${top.id}/reactions`, { emoji: 'x' })).status, 400);
  const d = (await call('ada', 'GET', `/tasks/${t.data.id}`)).data;
  assert.deepEqual(d.comments.find((c) => c.id === top.id).reactions, { '👍': [ids.cy] });
  await call('ben', 'DELETE', `/tasks/${t.data.id}/comments/${top.id}`);
  assert.equal((await call('ada', 'GET', `/tasks/${t.data.id}`)).data.comments.length, 0, 'deleting a comment removes its replies');
});

test('catch-up: description points and tidy suggestion, and adding many checklist items at once', async () => {
  const t = await call('ada', 'POST', '/tasks', { title: 'Desc task', description: 'call the printer guy\nbuy paper\nsend teh invoice' });
  const s = (await call('ada', 'GET', `/tasks/${t.data.id}/summary`)).data;
  assert.deepEqual(s.description.points.map((p) => p.text), ['Call the printer guy', 'Buy paper', 'Send teh invoice']);
  assert.equal(s.description.tidy, 'Call the printer guy\nBuy paper\nSend the invoice');
  assert.ok(s.lines.some((l) => /lists 3 points/.test(l)));
  const r = await call('ada', 'POST', `/tasks/${t.data.id}/checklist`, { items: [{ text: 'Call the printer guy' }, { text: 'Buy paper', done: true }] });
  assert.equal(r.status, 201);
  assert.equal(r.data.length, 2);
  const s2 = (await call('ada', 'GET', `/tasks/${t.data.id}/summary`)).data;
  assert.deepEqual(s2.description.points.map((p) => p.on_checklist), [true, true, false]);
  assert.ok(s2.lines.some((l) => /1 not on the checklist yet/.test(l)));
});

test('notebooks: private, shared with chosen people, or whole team; pages, conflicts, history, images, search', async () => {
  const doc = (text, extra = []) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }, ...extra] }] });
  // Private: only Ada
  const mine = (await call('ada', 'POST', '/notebooks', { title: 'My journal', icon: '🌱', visibility: 'private', first_page: { title: 'Day 1', content: doc('secret plans') } })).data;
  assert.ok(mine.first_page_id);
  assert.equal((await call('ben', 'GET', `/notebooks/${mine.id}`)).status, 404);
  assert.equal((await call('ben', 'GET', `/pages/${mine.first_page_id}`)).status, 404);
  // Shared with Ben (edit) and Cy (view)
  const shared = (await call('ada', 'POST', '/notebooks', { title: 'Launch plan', visibility: 'people', members: [{ user_id: ids.ben, role: 'edit' }, { user_id: ids.cy, role: 'view' }] })).data;
  assert.ok((await call('ben', 'GET', '/notifications')).data.some((n) => /shared the notebook “Launch plan”/.test(n.message) && n.link === `page:${shared.first_page_id}`));
  const benList = (await call('ben', 'GET', '/notebooks')).data.notebooks.map((n) => n.title);
  assert.ok(benList.includes('Launch plan') && !benList.includes('My journal'));
  const pg = (await call('ben', 'GET', `/pages/${shared.first_page_id}`)).data;
  assert.equal(pg.access, 'edit');
  const saved = await call('ben', 'PATCH', `/pages/${pg.id}`, { title: 'Kick-off', content: doc('Hello ', [{ type: 'mention', attrs: { id: ids.ada, label: 'Ada' } }]), base_version: pg.version });
  assert.equal(saved.status, 200);
  assert.equal(saved.data.version, pg.version + 1);
  assert.ok((await call('ada', 'GET', '/notifications')).data.some((n) => /mentioned you in “Kick-off”/.test(n.message)));
  assert.equal((await call('cy', 'PATCH', `/pages/${pg.id}`, { content: doc('nope') })).status, 403, 'viewers cannot edit');
  // Someone else saved in between: a conflict, not a silent overwrite
  const conflict = await call('ada', 'PATCH', `/pages/${pg.id}`, { content: doc('old copy'), base_version: pg.version });
  assert.equal(conflict.status, 409);
  assert.equal(conflict.data.page.title, 'Kick-off');
  // History: Ada's save after Ben's keeps Ben's text as a version, which can be restored
  await call('ada', 'PATCH', `/pages/${pg.id}`, { content: doc('Ada rewrote it'), base_version: saved.data.version });
  const versions = (await call('ada', 'GET', `/pages/${pg.id}/versions`)).data;
  assert.ok(versions.length >= 1);
  const restored = (await call('ada', 'POST', `/pages/${pg.id}/versions/${versions[0].id}/restore`)).data;
  assert.match(JSON.stringify(restored.content), /Hello /);
  // Subpages, move, duplicate, delete
  const sub = (await call('ben', 'POST', `/notebooks/${shared.id}/pages`, { title: 'Budget', parent_id: pg.id })).data;
  assert.equal(sub.parent_id, pg.id);
  assert.equal((await call('ben', 'POST', `/pages/${pg.id}/move`, { parent_id: sub.id })).status, 400, 'no page inside itself');
  const copy = (await call('ben', 'POST', `/pages/${sub.id}/duplicate`)).data;
  assert.equal(copy.title, 'Budget (copy)');
  assert.equal((await call('ben', 'DELETE', `/pages/${copy.id}`)).status, 200);
  // Images: only people who can open the notebook can see them
  const img = await fetch(`${BASE}/pages/${pg.id}/images`, { method: 'POST', headers: { Authorization: `Bearer ${tokens.ben}`, 'X-Team': String(ids.team), 'Content-Type': 'application/octet-stream', 'X-File-Name': 'pic.png', 'X-File-Type': 'image/png' }, body: Buffer.from([137, 80, 78, 71, 1, 2, 3]) }).then((x) => x.json());
  assert.ok(img.id);
  const getImg = (who) => fetch(`${BASE}/attachments/${img.id}?inline=1`, { headers: { Authorization: `Bearer ${tokens[who]}`, 'X-Team': String(ids.team) } }).then((x) => x.status);
  assert.equal(await getImg('cy'), 200);
  // Only the owner changes sharing; removing Cy hides it from Cy
  assert.equal((await call('ben', 'PATCH', `/notebooks/${shared.id}`, { visibility: 'team' })).status, 403);
  await call('ada', 'PATCH', `/notebooks/${shared.id}`, { members: [{ user_id: ids.ben, role: 'edit' }] });
  assert.equal((await call('cy', 'GET', `/notebooks/${shared.id}`)).status, 404);
  assert.equal(await getImg('cy'), 404);
  // Whole team, view only for members
  const team = (await call('ben', 'POST', '/notebooks', { title: 'Team handbook', visibility: 'team', team_role: 'view' })).data;
  assert.equal((await call('cy', 'GET', `/notebooks/${team.id}`)).data.access, 'view');
  assert.equal((await call('ada', 'GET', `/notebooks/${team.id}`)).data.access, 'edit', 'admins look after team notebooks');
  // Search respects access
  const s1 = (await call('cy', 'GET', '/search?q=secret')).data.pages;
  assert.equal(s1.length, 0);
  const s2 = (await call('ada', 'GET', '/search?q=secret')).data.pages;
  assert.equal(s2[0].title, 'Day 1');
  // Favourites, then permanent delete
  assert.equal((await call('ada', 'POST', `/pages/${mine.first_page_id}/favourite`)).data.favourite, true);
  assert.equal((await call('ada', 'GET', '/notebooks')).data.favourites[0].id, mine.first_page_id);
  assert.equal((await call('ben', 'DELETE', `/notebooks/${shared.id}`)).status, 403);
  assert.equal((await call('ada', 'DELETE', `/notebooks/${shared.id}`)).status, 200);
  assert.equal((await call('ben', 'GET', `/pages/${pg.id}`)).status, 404);
});

test('download my data: everything about me in every team, nothing secret, and not too often', async () => {
  const r = await call('ada', 'GET', '/me/export', undefined, null);
  assert.equal(r.status, 200);
  assert.match(r.data.account.email, /@/);
  assert.equal(r.data.account.password_hash, undefined);
  assert.equal(r.data.account.token_version, undefined);
  assert.ok(r.data.teams.length >= 1);
  for (const t of r.data.teams) for (const k of ['tasks', 'comments', 'messages_sent', 'notifications', 'files_uploaded', 'notebooks_owned']) assert.ok(Array.isArray(t[k]), k);
  assert.ok(r.data.teams.some((t) => t.tasks.length > 0 && t.comments.length > 0 && t.messages_sent.length > 0));
  assert.equal((await call('ada', 'GET', '/me/export', undefined, null)).status, 429);
});

test('operator status: hidden without the token, counts only with it', async () => {
  const get = (auth) => fetch(`${BASE}/ops/status`, { headers: auth ? { Authorization: `Bearer ${auth}` } : {} });
  assert.equal((await get()).status, 404);
  assert.equal((await get('wrong-token-wrong-token-wrong')).status, 404);
  assert.equal((await get(tokens.ada)).status, 404, 'a normal sign-in is not enough');
  const r = await get('ops-token-for-tests-0123456789');
  assert.equal(r.status, 200);
  const s = await r.json();
  assert.ok(s.accounts > 0 && s.teams > 0 && s.version);
  assert.ok(Array.isArray(s.checks) && s.checks.some((c) => c.what === 'Off-site backups' && !c.ok));
  assert.ok(!JSON.stringify(s).includes('@example'), 'no email addresses or names');
});

// RFC 6238 code from a base32 secret (what an authenticator app shows)
function totp(secret, offset = 0) {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0, value = 0; const bytes = [];
  for (const ch of secret.replace(/=+$/, '')) { value = (value << 5) | A.indexOf(ch); bits += 5; if (bits >= 8) { bytes.push((value >>> (bits - 8)) & 255); bits -= 8; } }
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000) + offset));
  const h = crypto.createHmac('sha1', Buffer.from(bytes)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}

test('passwords: the most common ones and your own name or email are refused', async () => {
  for (const pw of ['password123', 'Password@123', '12345678', 'india@123', 'qqqqqqqq', 'hari.k-2026']) {
    const r = await call(null, 'POST', '/auth/register', { name: 'Hari K', email: 'hari.k-2026@x.com', password: pw });
    assert.equal(r.status, 400, pw);
  }
});

test('devices: each sign-in is listed, can be signed out on its own, and sign-out ends it', async () => {
  const s1 = await call(null, 'POST', '/auth/login', { email: 'ada@x.com', password: 'mango river lantern' }, null);
  const other = s1.data.token;
  const list = (await call('ada', 'GET', '/me/sessions', undefined, null)).data;
  assert.ok(list.length >= 2 && list.some((s) => s.current));
  assert.ok(list.every((s) => !/\d+\.\d+\.\d+\.\d+$/.test(s.ip)), 'addresses are shortened');
  const otherSid = list.find((s) => !s.current && s.created_at === list.filter((x) => !x.current).map((x) => x.created_at).sort().at(-1)).id;
  assert.equal((await call('ada', 'DELETE', `/me/sessions/${otherSid}`, undefined, null)).status, 200);
  const after = await fetch(`${BASE}/me`, { headers: { Authorization: `Bearer ${other}` } });
  assert.equal(after.status, 401, 'that device is signed out');
  assert.equal((await call('ada', 'GET', '/me', undefined, null)).status, 200, 'this one is not');
});

test('two-step sign-in: set up with an authenticator, sign in with a code once, recovery codes, team policy', async () => {
  const reg = await call(null, 'POST', '/auth/register', { name: 'Tara Two', email: 'tara@x.com', password: 'blue kite morning', invite_code: (await call('ada', 'GET', '/bootstrap')).data.team.invite_code });
  tokens.tara = reg.data.token;
  assert.equal((await call('tara', 'POST', '/me/2fa/setup', { password: 'nope' }, null)).status, 403);
  const setup = (await call('tara', 'POST', '/me/2fa/setup', { password: 'blue kite morning' }, null)).data;
  assert.match(setup.otpauth, /^otpauth:\/\/totp\/Agram(:|%3A)tara%40x\.com\?secret=[A-Z2-7]+&issuer=Agram/);
  assert.equal((await call('tara', 'POST', '/me/2fa/enable', { code: '000000' }, null)).status, 400);
  const on = (await call('tara', 'POST', '/me/2fa/enable', { code: totp(setup.secret) }, null)).data;
  assert.equal(on.recovery_codes.length, 10);
  assert.equal((await call('tara', 'GET', '/me', undefined, null)).data.two_factor, true);
  // Password alone is not enough any more
  const step1 = (await call(null, 'POST', '/auth/login', { email: 'tara@x.com', password: 'blue kite morning' }, null)).data;
  assert.equal(step1.two_factor, true);
  assert.equal(step1.token, undefined);
  assert.equal((await call(null, 'POST', '/auth/2fa', { ticket: step1.ticket, code: '123456' }, null)).status, 401);
  // The current code was already used to turn it on, so use the next one (allowed: one step of drift).
  // Keep the exact code string, so the replay check below doesn't depend on the clock between the two calls.
  const usedCode = totp(setup.secret, 1);
  const ok = await call(null, 'POST', '/auth/2fa', { ticket: step1.ticket, code: usedCode }, null);
  assert.equal(ok.status, 200);
  assert.ok(ok.data.token);
  tokens.tara = ok.data.token;
  const again = (await call(null, 'POST', '/auth/login', { email: 'tara@x.com', password: 'blue kite morning' }, null)).data;
  assert.equal((await call(null, 'POST', '/auth/2fa', { ticket: again.ticket, code: usedCode }, null)).status, 401, 'a code works once');
  const rec = await call(null, 'POST', '/auth/2fa', { ticket: again.ticket, code: on.recovery_codes[0].toLowerCase() }, null);
  assert.equal(rec.status, 200);
  assert.equal(rec.data.used_recovery_code, true);
  const third = (await call(null, 'POST', '/auth/login', { email: 'tara@x.com', password: 'blue kite morning' }, null)).data;
  assert.equal((await call(null, 'POST', '/auth/2fa', { ticket: third.ticket, code: on.recovery_codes[0] }, null)).status, 401, 'a recovery code works once');
  assert.equal((await call(null, 'POST', '/auth/2fa', { ticket: 'forged.ticket.value', code: '123456' }, null)).status, 401);
  // Team policy: an admin without two-step can't require it; with it, members without it are stopped
  assert.equal((await call('ada', 'PATCH', '/team', { require_2fa: true })).status, 400);
  const adaSetup = (await call('ada', 'POST', '/me/2fa/setup', { password: 'mango river lantern' }, null)).data;
  const adaCodes = (await call('ada', 'POST', '/me/2fa/enable', { code: totp(adaSetup.secret) }, null)).data.recovery_codes;
  tokens.ada = (await call(null, 'POST', '/auth/2fa', { ticket: (await call(null, 'POST', '/auth/login', { email: 'ada@x.com', password: 'mango river lantern' }, null)).data.ticket, code: totp(adaSetup.secret, 1) }, null)).data.token;
  assert.equal((await call('ada', 'PATCH', '/team', { require_2fa: true })).status, 200);
  const blocked = await call('ben', 'GET', '/bootstrap');
  assert.equal(blocked.status, 403);
  assert.equal(blocked.data.reason, 'needs_2fa');
  assert.equal((await call('tara', 'GET', '/bootstrap')).status, 200);
  // The audit log saw it
  const log = (await call('ada', 'GET', '/admin/audit')).data;
  assert.ok(log.some((e) => e.action === 'policy.2fa_required' && e.actor_name === 'Ada Admin'));
  assert.ok(log.some((e) => e.action === 'member.joined' && e.detail.user === 'Tara Two'));
  assert.equal((await call('tara', 'GET', '/admin/audit')).status, 403);
  // Back to normal for the other tests; Ada turns two-step off with a code
  await call('ada', 'PATCH', '/team', { require_2fa: false });
  assert.equal((await call('ada', 'POST', '/me/2fa/disable', { password: 'mango river lantern', code: '000000' }, null)).status, 403);
  assert.equal((await call('ada', 'POST', '/me/2fa/disable', { password: 'mango river lantern', code: adaCodes[3] }, null)).status, 200);
  assert.equal((await call('ben', 'GET', '/bootstrap')).status, 200);
});

test('a sign-in from a new kind of device emails the person', async () => {
  await call(null, 'POST', '/auth/register', { name: 'Lila Login', email: 'lila@x.com', password: 'quiet orange harbour' }, null);
  const before = fs.existsSync(path.join(dataDir, 'mail.log')) ? fs.readFileSync(path.join(dataDir, 'mail.log'), 'utf8').split('\n').length : 0;
  await fetch(`${BASE}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.20.30.40', 'User-Agent': 'Mozilla/5.0 (Linux; Android 14) Chrome/130.0 Mobile Safari/537.36' }, body: JSON.stringify({ email: 'lila@x.com', password: 'quiet orange harbour' }) });
  await new Promise((r) => setTimeout(r, 300));
  const lines = fs.readFileSync(path.join(dataDir, 'mail.log'), 'utf8').trim().split('\n').slice(before - 1).map((l) => JSON.parse(l));
  const alert = lines.find((m) => m.subject === 'New sign-in to your Agram account' && m.to === 'lila@x.com');
  assert.ok(alert, 'alert sent');
  assert.match(alert.text, /Chrome on Android/);
  assert.match(alert.text, /IST/);
  assert.match(alert.text, /10\.20\.30\.x/, 'the address is shortened');
});

test('files are encrypted on the server disk and come back unchanged', async () => {
  const t = await call('ada', 'POST', '/tasks', { title: 'Secret file task' });
  const secret = Buffer.from('PAN ABCDE1234F · Aadhaar 1234 5678 9012 · confidential salary sheet');
  const up = await fetch(`${BASE}/tasks/${t.data.id}/attachments`, { method: 'POST', headers: { Authorization: `Bearer ${tokens.ada}`, 'X-Team': String(ids.team), 'Content-Type': 'application/octet-stream', 'X-File-Name': 'salaries.txt', 'X-File-Type': 'text/plain' }, body: secret }).then((r) => r.json());
  const dir = path.join(dataDir, 'files', `team-${ids.team}`);
  const onDisk = fs.readdirSync(dir).map((f) => fs.readFileSync(path.join(dir, f)));
  assert.ok(onDisk.length > 0);
  assert.ok(onDisk.every((b) => !b.includes(Buffer.from('ABCDE1234F'))), 'no plain text on disk');
  assert.ok(onDisk.some((b) => b.subarray(0, 4).toString() === 'XFS1'));
  const back = Buffer.from(await (await fetch(`${BASE}/attachments/${up.id}`, { headers: { Authorization: `Bearer ${tokens.ada}`, 'X-Team': String(ids.team) } })).arrayBuffer());
  assert.ok(back.equals(secret));
  assert.ok(fs.existsSync(path.join(dataDir, '.data-key')), 'the key lives outside the databases');
});

test('locked notebook pages: the server keeps only the sealed copy, and history of the readable text is removed', async () => {
  const nb = (await call('ada', 'POST', '/notebooks', { title: 'HR', visibility: 'private', first_page: { title: 'Salaries', content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Ravi 12 lakh' }] }] } } })).data;
  const pg = (await call('ada', 'GET', `/pages/${nb.first_page_id}`)).data;
  await call('ada', 'PATCH', `/pages/${pg.id}`, { content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Ravi 13 lakh' }] }] }, base_version: pg.version });
  const sealed = { v: 1, salt: crypto.randomBytes(16).toString('base64'), iv: crypto.randomBytes(12).toString('base64'), data: crypto.randomBytes(64).toString('base64'), iter: 310000, hint: 'the usual' };
  assert.equal((await call('ada', 'PATCH', `/pages/${pg.id}`, { locked: { ...sealed, iter: 10 } })).status, 400);
  const locked = (await call('ada', 'PATCH', `/pages/${pg.id}`, { locked: sealed })).data;
  assert.equal(locked.locked, true);
  assert.deepEqual(locked.content, { type: 'doc', content: [] });
  assert.equal(locked.lock.hint, 'the usual');
  assert.equal((await call('ada', 'GET', `/pages/${pg.id}/versions`)).data.length, 0, 'no readable history left');
  assert.equal((await call('ada', 'GET', '/search?q=lakh')).data.pages.length, 0, 'not searchable');
  const exp = (await call('ada', 'GET', '/me/export', undefined, null)).data;
  assert.ok(!JSON.stringify(exp).includes('lakh'));
  const open = (await call('ada', 'PATCH', `/pages/${pg.id}`, { locked: null, content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'unlocked again' }] }] } })).data;
  assert.equal(open.locked, false);
  assert.equal(open.lock, null);
});

test('India: compliance starter with GST/TDS dates that repeat, and the team calendar of working days and holidays', async () => {
  const r = await call('ada', 'POST', '/team/starter', { key: 'india_compliance' });
  assert.equal(r.status, 201);
  const tasks = (await call('ada', 'GET', '/tasks')).data.filter((t) => t.project_id === r.data.project_id);
  const g = tasks.find((t) => t.title.startsWith('File GSTR-3B'));
  assert.ok(g, 'GSTR-3B task');
  assert.equal(g.due_date.slice(8), '20');
  assert.equal(g.recurrence, 'monthly');
  const adv = tasks.find((t) => t.title.startsWith('Pay advance tax'));
  assert.match(adv.due_date, /-(06|09|12|03)-15$/);
  assert.equal(adv.recurrence, 'quarterly');
  assert.equal(tasks.find((t) => t.title.startsWith('File income-tax')).recurrence, 'yearly');
  // Calendar
  assert.deepEqual((await call('ada', 'GET', '/team/calendar')).data.work_days, [1, 2, 3, 4, 5]);
  assert.equal((await call('ben', 'PUT', '/team/calendar', { work_days: [1], holidays: [] })).status, 403);
  assert.equal((await call('ada', 'PUT', '/team/calendar', { work_days: [], holidays: [] })).status, 400);
  const cal = (await call('ada', 'PUT', '/team/calendar', { work_days: [1, 2, 3, 4, 5, 6], holidays: [{ date: '2027-01-26', name: 'Republic Day' }, { date: '2026-08-15', name: 'Independence Day' }] })).data;
  assert.deepEqual(cal.work_days, [1, 2, 3, 4, 5, 6]);
  assert.equal(cal.holidays[0].name, 'Independence Day', 'sorted by date');
  assert.deepEqual((await call('ben', 'GET', '/bootstrap')).data.calendar, cal);
  // Repeating every quarter / year works for any task
  const q = (await call('ada', 'POST', '/tasks', { title: 'Board meeting', due_date: '2026-12-15', recurrence: 'quarterly' })).data;
  await call('ada', 'PATCH', `/tasks/${q.id}`, { status: 'done' });
  assert.ok((await call('ada', 'GET', '/tasks')).data.some((t) => t.title === 'Board meeting' && t.due_date === '2027-03-15' && t.status !== 'done'));
});

test('two-step sign-in by email: no app needed', async () => {
  const lastCode = (to) => {
    const m = fs.readFileSync(path.join(dataDir, 'mail.log'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((x) => x.to === to && /is your Agram code$/.test(x.subject)).at(-1);
    return m?.subject.slice(0, 6);
  };
  const reg = await call(null, 'POST', '/auth/register', { name: 'Esha Email', email: 'esha@x.com', password: 'green paper window' }, null);
  tokens.esha = reg.data.token;
  assert.equal((await call('esha', 'POST', '/me/2fa/email/start', { password: 'nope' }, null)).status, 403);
  const start = await call('esha', 'POST', '/me/2fa/email/start', { password: 'green paper window' }, null);
  assert.equal(start.status, 200);
  assert.equal(start.data.email_hint, 'es•••@x.com');
  assert.equal((await call('esha', 'POST', '/me/2fa/email/enable', { code: '000000' }, null)).status, 400);
  assert.equal((await call('esha', 'POST', '/me/2fa/email/enable', { code: lastCode('esha@x.com') }, null)).status, 200);
  const me = (await call('esha', 'GET', '/me', undefined, null)).data;
  assert.equal(me.two_factor, true);
  assert.deepEqual(me.two_factor_methods, ['email']);
  // Signing in: the password alone sends a code by email
  const step1 = (await call(null, 'POST', '/auth/login', { email: 'esha@x.com', password: 'green paper window' }, null)).data;
  assert.equal(step1.two_factor, true);
  assert.equal(step1.emailed, true);
  assert.deepEqual(step1.methods, ['email']);
  const code = lastCode('esha@x.com');
  assert.match(code, /^\d{6}$/);
  assert.equal((await call(null, 'POST', '/auth/2fa/resend', { ticket: step1.ticket }, null)).status, 429, 'not too often');
  const ok = await call(null, 'POST', '/auth/2fa', { ticket: step1.ticket, code }, null);
  assert.equal(ok.status, 200);
  assert.ok(ok.data.token);
  tokens.esha = ok.data.token;
  const again = (await call(null, 'POST', '/auth/login', { email: 'esha@x.com', password: 'green paper window' }, null)).data;
  assert.equal(again.emailed, true, 'a code from moments ago still counts as sent');
  assert.equal((await call(null, 'POST', '/auth/2fa', { ticket: again.ticket, code }, null)).status, 401, 'a code works once');
  // Turning it off needs the password and a fresh emailed code
  await new Promise((r) => setTimeout(r, 30_100));
  assert.equal((await call('esha', 'POST', '/me/2fa/code', undefined, null)).status, 200);
  assert.equal((await call('esha', 'POST', '/me/2fa/disable', { password: 'green paper window', code: lastCode('esha@x.com') }, null)).status, 200);
  assert.equal((await call('esha', 'GET', '/me', undefined, null)).data.two_factor, false);
});

test('a message can carry a send effect everyone sees; unknown effects are ignored', async () => {
  const dm = (await call('ada', 'POST', '/conversations', { user_ids: [ids.ben] })).data;
  const fx = await call('ada', 'POST', `/conversations/${dm.id}/messages`, { body: 'We shipped it!', effect: 'fireworks' });
  assert.equal(fx.status, 201);
  assert.equal(fx.data.data.effect, 'fireworks');
  const plain = await call('ada', 'POST', `/conversations/${dm.id}/messages`, { body: 'and again', effect: '<script>' });
  assert.equal(plain.data.data.effect, undefined);
  const seen = (await call('ben', 'GET', `/conversations/${dm.id}/messages`)).data;
  const list = Array.isArray(seen) ? seen : seen.messages;
  assert.equal(list.find((m) => m.id === fx.data.id).data.effect, 'fireworks');
});
