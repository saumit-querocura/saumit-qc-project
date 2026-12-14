// Workflows end to end: plain-words summaries and problems, a dry run that changes nothing, task, message,
// form and "Run" triggers, waits, schedules, fill-ins like {task}, who may build them, and no loops.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = 5100 + Math.floor(Math.random() * 90);
const BASE = `http://127.0.0.1:${PORT}/api`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agram-workflows-'));
let server, log = '';
const tok = {}, uid = {};
let teamId, everyone;

async function call(who, method, url, body) {
  const res = await fetch(BASE + url, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Team': String(teamId || ''), ...(who ? { Authorization: `Bearer ${tok[who]}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}
const settle = (ms = 250) => new Promise((r) => setTimeout(r, ms));
async function until(fn, what, ms = 4000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
    await settle(80);
  }
}
const chatMessages = async () => (await call('ada', 'GET', `/conversations/${everyone}/messages`)).data;

before(async () => {
  server = spawn(process.execPath, ['--no-warnings', 'src/index.js'], {
    env: { ...process.env, PORT: String(PORT), QC_DATA_DIR: dataDir, QC_DIGEST: 'off', QC_BACKUPS: 'off', QC_VERIFY_EMAIL: 'off', QC_WORKFLOW_INTERVAL_MS: '100', QC_WORKFLOW_TIME_SCALE: '0.005', QC_SIGNUPS_PER_HOUR: '100' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stderr.on('data', (d) => { log += d; if (process.env.SHOW_LOG) process.stderr.write(d); });
  server.stdout.on('data', (d) => { if (process.env.SHOW_LOG) process.stdout.write(d); });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(BASE + '/health')).ok) break; } catch { /* not up yet */ }
    await settle(100);
    if (i === 99) throw new Error('server did not start: ' + log);
  }
  const reg = async (key, name, invite) => {
    const r = await call(null, 'POST', '/auth/register', { name, email: `${key}@flows.test`, password: 'mango river lantern', ...(invite ? { invite_code: invite } : {}) });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    tok[key] = r.data.token; uid[key] = r.data.user.id;
  };
  await reg('ada', 'Ada Admin');
  teamId = (await call('ada', 'POST', '/teams', { name: 'Flowers', timezone: 'Asia/Kolkata' })).data.team.id;
  const code = (await call('ada', 'GET', '/bootstrap')).data.team.invite_code;
  await reg('ben', 'Ben Member', code);
  everyone = (await call('ada', 'GET', '/conversations')).data.find((c) => c.kind === 'team').id;
});
after(() => { server?.kill('SIGTERM'); fs.rmSync(dataDir, { recursive: true, force: true }); });

test('the builder gets plain words, clear problems and a dry run that changes nothing', async () => {
  const draft = { trigger: { type: 'task_status', to: 'done' }, steps: [{ type: 'post_message', conversation_id: everyone, text: '🎉 {person} finished “{task}”' }, { type: 'comment', text: '' }] };
  const p = await call('ada', 'POST', '/workflows/preview', draft);
  assert.equal(p.status, 200);
  assert.equal(p.data.when, 'When a task moves to Done');
  assert.deepEqual(p.data.then, ['Post a message in Everyone', 'Add a comment to the task']);
  assert.deepEqual(p.data.problems.map((x) => x.message), ['Step 2: write the comment.']);
  assert.ok(p.data.variables.some((v) => v.token === 'task'));
  assert.match(p.data.dry_run.example, /moves to Done/);
  assert.match(p.data.dry_run.steps[0].text, /^Post in Everyone: “🎉 Ada Admin finished “Example task”/);
  assert.equal((await chatMessages()).length, 0, 'a dry run posts nothing');

  const none = await call('ada', 'POST', '/workflows/preview', { trigger: { type: 'manual' }, steps: [{ type: 'comment', text: 'hi' }] });
  assert.match(none.data.problems[0].message, /no task to comment on yet/);
  const sched = await call('ada', 'POST', '/workflows/preview', { trigger: { type: 'schedule', every: 'week', day: 1, time: '09:30' }, steps: [] });
  assert.equal(sched.data.when, 'Every Monday at 09:30');
  assert.ok(sched.data.next_run_at);
});

test('only admins and managers build workflows; a workflow with problems can be saved off but not on', async () => {
  const body = { name: 'Celebrate', trigger: { type: 'task_status', to: 'done' }, steps: [{ type: 'post_message', conversation_id: everyone, text: '' }], enabled: true };
  assert.equal((await call('ben', 'POST', '/workflows', body)).status, 403);
  const refused = await call('ada', 'POST', '/workflows', body);
  assert.equal(refused.status, 400);
  assert.equal(refused.data.error, 'Step 1: write the message.');
  const draft = await call('ada', 'POST', '/workflows', { ...body, enabled: false });
  assert.equal(draft.status, 201);
  assert.equal(draft.data.workflow.enabled, false);
  assert.equal((await call('ben', 'GET', '/workflows')).data.workflows.length, 1, 'everyone can see the team’s workflows');
  assert.equal((await call('ada', 'DELETE', `/workflows/${draft.data.workflow.id}`)).status, 200);
});

test('a task moving to Done posts in the chat with the fill-ins, marked as the workflow', async () => {
  const made = await call('ada', 'POST', '/workflows', {
    name: 'Celebrate finished work', emoji: '🎉', enabled: true,
    trigger: { type: 'task_status', to: 'done' },
    steps: [{ type: 'post_message', conversation_id: everyone, text: '🎉 {person} finished “{task}” ({priority} priority)' }],
  });
  assert.equal(made.status, 201, JSON.stringify(made.data));
  const task = (await call('ben', 'POST', '/tasks', { title: 'Ship the brochure', priority: 'high' })).data;
  await call('ben', 'PATCH', `/tasks/${task.id}`, { status: 'in_progress' });
  await settle();
  assert.equal((await chatMessages()).length, 0, 'not Done yet');
  await call('ben', 'PATCH', `/tasks/${task.id}`, { status: 'done' });
  const m = await until(async () => (await chatMessages()).find((x) => /Ship the brochure/.test(x.body)), 'the celebration');
  assert.equal(m.body, '🎉 Ben Member finished “Ship the brochure” (High priority)');
  assert.equal(m.data.app.name, 'Workflow · Celebrate finished work');
  const detail = await call('ada', 'GET', `/workflows/${made.data.workflow.id}`);
  assert.equal(detail.data.runs[0].status, 'done');
  assert.equal(detail.data.runs[0].log[0].text, 'Posted in Everyone');
  await call('ada', 'PATCH', `/workflows/${made.data.workflow.id}`, { enabled: false });
});

test('what a workflow does never starts another workflow', async () => {
  const a = await call('ada', 'POST', '/workflows', { name: 'Follow-up', enabled: true, trigger: { type: 'task_created' }, steps: [{ type: 'create_task', title: 'Follow up on {task}', assignee: 'person' }] });
  assert.equal(a.status, 201, JSON.stringify(a.data));
  const before = (await call('ada', 'GET', '/tasks')).data.length;
  await call('ben', 'POST', '/tasks', { title: 'Call the printer' });
  await until(async () => (await call('ada', 'GET', '/tasks')).data.some((t) => t.title === 'Follow up on Call the printer'), 'the follow-up');
  await settle(400);
  const tasks = (await call('ada', 'GET', '/tasks')).data;
  assert.equal(tasks.length, before + 2, 'one task by Ben, one follow-up, and no follow-up of the follow-up');
  assert.deepEqual(tasks.find((t) => t.title === 'Follow up on Call the printer').assignee_ids, [uid.ben]);
  await call('ada', 'DELETE', `/workflows/${a.data.workflow.id}`);
});

test('a message mentioning a word creates a task, comments on it and waits before nudging', async () => {
  const w = await call('ada', 'POST', '/workflows', {
    name: 'Help desk', enabled: true,
    trigger: { type: 'message_posted', conversation_id: everyone, contains: 'help, broken' },
    steps: [
      { type: 'create_task', title: 'Help {person}', description: 'They wrote: {message}', priority: 'high', due_in_days: 1 },
      { type: 'comment', text: 'From the chat: {message}' },
      { type: 'wait', amount: 1, unit: 'minutes' },
      { type: 'notify', to: 'people', user_ids: [uid.ada], text: 'Still open: {task}' },
    ],
  });
  assert.equal(w.status, 201, JSON.stringify(w.data));
  await call('ben', 'POST', `/conversations/${everyone}/messages`, { body: 'Lunch at 1?' });
  await call('ben', 'POST', `/conversations/${everyone}/messages`, { body: 'The printer is broken again' });
  const t = await until(async () => (await call('ada', 'GET', '/tasks')).data.find((x) => x.title === 'Help Ben Member'), 'the help task');
  assert.equal(t.priority, 'high');
  assert.equal(t.description, 'They wrote: The printer is broken again');
  assert.ok(t.due_date);
  const detail = await call('ada', 'GET', `/tasks/${t.id}`);
  assert.ok(detail.data.comments.some((c) => c.body === 'From the chat: The printer is broken again'));
  // The wait (1 minute, shortened for the test) then the notification
  const n = await until(async () => (await call('ada', 'GET', '/notifications')).data.find?.((x) => x.message === 'Still open: Help Ben Member')
    || (await call('ada', 'GET', '/notifications')).data.notifications?.find((x) => x.message === 'Still open: Help Ben Member'), 'the nudge after the wait', 6000);
  assert.equal(n.type, 'workflow');
  const runs = (await call('ada', 'GET', `/workflows/${w.data.workflow.id}`)).data.runs;
  assert.equal(runs.length, 1, 'only the message that mentioned a word started it');
  assert.equal(runs[0].status, 'done');
  assert.equal(runs[0].log.length, 4);
  await call('ada', 'DELETE', `/workflows/${w.data.workflow.id}`);
});

test('a form anyone can fill in turns answers into a task for the person who asked', async () => {
  const w = await call('ada', 'POST', '/workflows', {
    name: 'Design requests', emoji: '🎨', enabled: true,
    trigger: { type: 'form', title: 'Ask the design team', intro: 'Tell us what you need.', fields: [
      { id: 'what', label: 'What do you need?', type: 'short', required: true },
      { id: 'size', label: 'Size', type: 'choice', options: ['Small', 'Large'] },
      { id: 'when', label: 'Needed by', type: 'date' },
    ] },
    steps: [
      { type: 'create_task', title: '{What do you need?} ({Size})', assignee: 'user', user_id: uid.ada, description: 'Asked by {person}, needed by {Needed by}' },
      { type: 'notify', to: 'person', text: 'Got it! We are on “{What do you need?}”' },
    ],
  });
  assert.equal(w.status, 201, JSON.stringify(w.data));
  const form = await call('ben', 'GET', `/workflow-forms/${w.data.workflow.id}`);
  assert.equal(form.data.title, 'Ask the design team');
  assert.equal(form.data.fields.length, 3);
  assert.equal((await call('ben', 'POST', `/workflow-forms/${w.data.workflow.id}`, { answers: { size: 'Small' } })).data.error, 'Please answer “What do you need?”');
  assert.equal((await call('ben', 'POST', `/workflow-forms/${w.data.workflow.id}`, { answers: { what: 'A poster', size: 'Huge' } })).status, 400);
  assert.equal((await call('ben', 'POST', `/workflow-forms/${w.data.workflow.id}`, { answers: { what: 'A poster', size: 'Large', when: '2026-12-20' } })).status, 201);
  const t = await until(async () => (await call('ada', 'GET', '/tasks')).data.find((x) => x.title === 'A poster (Large)'), 'the request task');
  assert.deepEqual(t.assignee_ids, [uid.ada]);
  assert.equal(t.description, 'Asked by Ben Member, needed by 2026-12-20');
  await call('ada', 'PATCH', `/workflows/${w.data.workflow.id}`, { enabled: false });
  assert.equal((await call('ben', 'POST', `/workflow-forms/${w.data.workflow.id}`, { answers: { what: 'Another' } })).data.error, 'This form is closed for now');
});

test('a Run workflow can be started by anyone, and a schedule knows when it runs next', async () => {
  const w = await call('ada', 'POST', '/workflows', { name: 'Standup ping', enabled: true, trigger: { type: 'manual' }, steps: [{ type: 'post_message', conversation_id: everyone, text: 'Standup in 5 minutes, called by {person}' }] });
  const ran = await call('ben', 'POST', `/workflows/${w.data.workflow.id}/run`, {});
  assert.equal(ran.status, 200, JSON.stringify(ran.data));
  assert.equal(ran.data.run.status, 'done');
  assert.ok((await chatMessages()).some((m) => m.body === 'Standup in 5 minutes, called by Ben Member'));
  const s = await call('ada', 'POST', '/workflows', { name: 'Weekly review', enabled: true, trigger: { type: 'schedule', every: 'weekday', time: '09:00' }, steps: [{ type: 'post_message', conversation_id: everyone, text: 'Morning!' }] });
  const next = new Date(s.data.workflow.next_run_at);
  assert.ok(next > new Date());
  assert.ok(![0, 6].includes(new Date(next.getTime() + 330 * 60e3).getUTCDay()), 'a weekday in Kolkata');
  assert.equal(s.data.workflow.summary.when, 'Every weekday (Monday to Friday) at 09:00');
});
