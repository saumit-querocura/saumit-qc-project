// Workflows: "When this happens (and only if…), Agram does these steps." Built by people who don't write code.
//
// A workflow has one trigger and up to 12 steps. Steps run in order as the person who made the workflow
// (their messages show "via Workflow · name"). Every run keeps a readable log, and a dry run ("Try it")
// describes in plain words what would happen without doing anything.
//
// Safety: what a workflow does never starts another workflow (no loops); each workflow runs at most
// RUNS_PER_HOUR times an hour; waits and schedules are woken by one timer that only opens teams with
// something due (accounts.workflow_wakeups).
import { Router } from 'express';
import { accounts, db, inTeam, currentTeam, currentTeamId, now, localDay, zonedTime, tzOffsetMinutes } from './db.js';
import { onTeamEvent, broadcast } from './realtime.js';
import { notify, getTask, audit } from './services.js';
import { postAppMessage, isMember } from './routes/collab.js';
import { createTaskAs, applyPatch } from './routes/tasks.js';

const MAX_WORKFLOWS = 60, MAX_STEPS = 12, RUNS_PER_HOUR = 100, MAX_TEXT = 2000, MAX_WAIT_DAYS = 30;

export const TRIGGERS = ['task_created', 'task_status', 'task_assigned', 'message_posted', 'schedule', 'member_joined', 'form', 'manual'];
export const STEPS = ['post_message', 'notify', 'create_task', 'update_task', 'comment', 'wait'];
const TASK_TRIGGERS = new Set(['task_created', 'task_status', 'task_assigned']);
const STATUS = { backlog: 'Backlog', todo: 'To do', in_progress: 'In progress', review: 'In review', done: 'Done' };
const PRIORITY = { low: 'Low', medium: 'Medium', high: 'High', urgent: 'Urgent' };
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

accounts.exec(`CREATE TABLE IF NOT EXISTS workflow_wakeups (team_id INTEGER PRIMARY KEY, next_at INTEGER NOT NULL)`);

// ---- small helpers ----------------------------------------------------------------------------------
const int = (v) => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : null);
const text = (v, max = MAX_TEXT) => String(v ?? '').replace(/\r\n/g, '\n').slice(0, max);
const parse = (s, fallback) => { try { return JSON.parse(s); } catch { return fallback; } };
const userName = (id) => db.prepare('SELECT name FROM users WHERE id = ?').get(id)?.name || 'someone';
const activeUser = (id) => db.prepare('SELECT id, name, role, active FROM users WHERE id = ? AND active = 1').get(id) || null;
const projectName = (id) => db.prepare('SELECT name FROM projects WHERE id = ?').get(id)?.name || null;
const chatName = (id) => {
  const c = db.prepare('SELECT kind, name FROM conversations WHERE id = ?').get(id);
  if (!c) return null;
  if (c.kind === 'team') return c.name || 'Everyone';
  if (c.name) return c.name;
  return db.prepare('SELECT u.name FROM conversation_members m JOIN users u ON u.id = m.user_id WHERE m.conversation_id = ? ORDER BY u.name').all(id).map((u) => u.name).join(', ') || 'a chat';
};
const list = (names) => (names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const fieldKey = (label) => String(label || '').trim().toLowerCase();

// ---- cleaning what the builder sends ----------------------------------------------------------------
function cleanTrigger(t = {}) {
  const type = TRIGGERS.includes(t.type) ? t.type : 'manual';
  const out = { type };
  if (['task_created', 'task_status'].includes(type)) {
    out.project_id = int(t.project_id);
    if (type === 'task_created') out.priority = PRIORITY[t.priority] ? t.priority : null;
    if (type === 'task_status') out.to = STATUS[t.to] ? t.to : 'done';
  }
  if (type === 'task_assigned') out.user_id = int(t.user_id);
  if (type === 'message_posted') { out.conversation_id = int(t.conversation_id); out.contains = text(t.contains, 200).trim(); }
  if (type === 'schedule') {
    out.every = ['day', 'weekday', 'week'].includes(t.every) ? t.every : 'weekday';
    out.time = /^([01]\d|2[0-3]):[0-5]\d$/.test(t.time) ? t.time : '09:00';
    out.day = Number.isInteger(Number(t.day)) && t.day >= 0 && t.day <= 6 ? Number(t.day) : 1;
  }
  if (type === 'form') {
    out.title = text(t.title, 120).trim();
    out.intro = text(t.intro, 600).trim();
    const seen = new Set();
    out.fields = (Array.isArray(t.fields) ? t.fields : []).slice(0, 15).map((f, i) => ({
      id: /^[a-z0-9_-]{1,20}$/i.test(f?.id || '') ? f.id : `f${i + 1}`,
      label: text(f?.label, 80).trim(),
      type: ['short', 'long', 'choice', 'date'].includes(f?.type) ? f.type : 'short',
      options: f?.type === 'choice' ? (Array.isArray(f.options) ? f.options : String(f.options || '').split(/\n|,/)).map((o) => text(o, 80).trim()).filter(Boolean).slice(0, 20) : [],
      required: !!f?.required,
    })).filter((f) => { const k = fieldKey(f.label); if (!k || seen.has(k)) return false; seen.add(k); return true; });
  }
  return out;
}
function cleanStep(s = {}) {
  const type = STEPS.includes(s.type) ? s.type : null;
  if (!type) return null;
  const out = { type };
  if (type === 'post_message') { out.conversation_id = int(s.conversation_id); out.text = text(s.text); }
  if (type === 'notify') {
    out.to = ['person', 'assignees', 'creator', 'people'].includes(s.to) ? s.to : 'people';
    out.user_ids = (Array.isArray(s.user_ids) ? s.user_ids : []).map(int).filter(Boolean).slice(0, 50);
    out.text = text(s.text, 500);
  }
  if (type === 'create_task') {
    out.title = text(s.title, 200);
    out.description = text(s.description);
    out.assignee = ['none', 'person', 'user'].includes(s.assignee) ? s.assignee : 'none';
    out.user_id = int(s.user_id);
    out.priority = PRIORITY[s.priority] ? s.priority : 'medium';
    out.project_id = int(s.project_id);
    out.due_in_days = Number.isInteger(Number(s.due_in_days)) && s.due_in_days !== '' && s.due_in_days !== null && Number(s.due_in_days) >= 0 && Number(s.due_in_days) <= 365 ? Number(s.due_in_days) : null;
  }
  if (type === 'update_task') {
    out.status = STATUS[s.status] ? s.status : null;
    out.priority = PRIORITY[s.priority] ? s.priority : null;
    out.add_user_id = int(s.add_user_id);
  }
  if (type === 'comment') out.text = text(s.text);
  if (type === 'wait') {
    out.amount = Math.max(1, Math.min(Number.isFinite(Number(s.amount)) ? Math.round(Number(s.amount)) : 1, 999));
    out.unit = ['minutes', 'hours', 'days'].includes(s.unit) ? s.unit : 'hours';
  }
  return out;
}
// QC_WORKFLOW_TIME_SCALE shrinks waits in tests (0.001 makes a minute 60 ms); it is never set in production
const SCALE = Number(process.env.QC_WORKFLOW_TIME_SCALE) || 1;
const waitLength = (s) => s.amount * { minutes: 60e3, hours: 3600e3, days: 864e5 }[s.unit];
const waitMs = (s) => waitLength(s) * SCALE;

// ---- what each part means, in plain words -------------------------------------------------------------
export function describeTrigger(t) {
  const proj = t.project_id ? ` in ${projectName(t.project_id) || 'a project'}` : '';
  switch (t.type) {
    case 'task_created': return `When a${t.priority ? ` ${PRIORITY[t.priority].toLowerCase()}-priority` : ''} task is created${proj}`;
    case 'task_status': return `When a task${proj} moves to ${STATUS[t.to]}`;
    case 'task_assigned': return t.user_id ? `When a task is given to ${userName(t.user_id)}` : 'When a task is given to someone';
    case 'message_posted': {
      const where = t.conversation_id ? ` in ${chatName(t.conversation_id) || 'a chat'}` : ' in any chat';
      return `When someone posts a message${where}${t.contains ? ` that mentions “${t.contains}”` : ''}`;
    }
    case 'schedule': return t.every === 'week' ? `Every ${DAYS[t.day]} at ${t.time}` : t.every === 'day' ? `Every day at ${t.time}` : `Every weekday (Monday to Friday) at ${t.time}`;
    case 'member_joined': return 'When someone new joins the team';
    case 'form': return `When someone fills in the form “${t.title || 'Untitled form'}”`;
    default: return 'When someone presses Run';
  }
}
export function describeStep(s) {
  switch (s.type) {
    case 'post_message': return `Post a message in ${s.conversation_id ? chatName(s.conversation_id) || 'a chat that no longer exists' : '…'}`;
    case 'notify': return `Send a notification to ${notifyWho(s)}`;
    case 'create_task': return `Create a task${s.title ? ` “${s.title}”` : ''}${s.assignee === 'person' ? ' for the person who started it' : s.assignee === 'user' && s.user_id ? ` for ${userName(s.user_id)}` : ''}`;
    case 'update_task': {
      const parts = [s.status && `move it to ${STATUS[s.status]}`, s.priority && `set priority to ${PRIORITY[s.priority]}`, s.add_user_id && `add ${userName(s.add_user_id)}`].filter(Boolean);
      return parts.length ? `Change the task: ${list(parts)}` : 'Change the task';
    }
    case 'comment': return 'Add a comment to the task';
    case 'wait': return `Wait ${plural(s.amount, s.unit.replace(/s$/, ''))}`;
    default: return 'A step';
  }
}
function notifyWho(s) {
  if (s.to === 'person') return 'the person who started it';
  if (s.to === 'assignees') return 'the people on the task';
  if (s.to === 'creator') return 'whoever created the task';
  return s.user_ids.length ? list(s.user_ids.map(userName)) : '…';
}

/** Problems that stop a workflow from being turned on, each with the step it belongs to (-1 = the trigger). */
export function problemsOf(trigger, steps, ownerId) {
  const out = [];
  const add = (step, message) => out.push({ step, message });
  if (trigger.type === 'form') {
    if (!trigger.title) add(-1, 'Give the form a title, so people know what it is for.');
    if (!trigger.fields.length) add(-1, 'Add at least one question to the form.');
    for (const f of trigger.fields) if (f.type === 'choice' && f.options.length < 2) add(-1, `The question “${f.label}” needs at least two choices.`);
  }
  if (trigger.type === 'message_posted' && trigger.conversation_id && !isMember(trigger.conversation_id, ownerId)) add(-1, 'You need to be in that chat to watch it.');
  if (['task_created', 'task_status'].includes(trigger.type) && trigger.project_id && !projectName(trigger.project_id)) add(-1, 'That project no longer exists. Pick another or any project.');
  if (trigger.type === 'task_assigned' && trigger.user_id && !activeUser(trigger.user_id)) add(-1, 'That person is no longer in the team.');
  if (!steps.length) add(0, 'Add at least one step: what should Agram do?');
  let hasTask = TASK_TRIGGERS.has(trigger.type);
  let didSomething = false;
  steps.forEach((s, i) => {
    const n = `Step ${i + 1}`;
    if (s.type === 'post_message') {
      if (!s.conversation_id) add(i, `${n}: pick the chat to post in.`);
      else if (!chatName(s.conversation_id)) add(i, `${n}: that chat no longer exists.`);
      else if (!isMember(s.conversation_id, ownerId)) add(i, `${n}: you need to be in that chat for the workflow to post there.`);
      if (!s.text.trim()) add(i, `${n}: write the message.`);
    }
    if (s.type === 'notify') {
      if (s.to === 'people' && !s.user_ids.length) add(i, `${n}: choose who gets the notification.`);
      if ((s.to === 'assignees' || s.to === 'creator') && !hasTask) add(i, `${n}: there's no task yet to take people from. Start from a task, or create one first.`);
      if (!s.text.trim()) add(i, `${n}: write what the notification says.`);
      for (const u of s.user_ids) if (!activeUser(u)) add(i, `${n}: someone you chose is no longer in the team.`);
    }
    if (s.type === 'create_task') {
      if (!s.title.trim()) add(i, `${n}: give the new task a title.`);
      if (s.assignee === 'user' && !activeUser(s.user_id)) add(i, `${n}: choose who the task is for.`);
      if (s.project_id && !projectName(s.project_id)) add(i, `${n}: that project no longer exists.`);
      hasTask = true;
    }
    if (s.type === 'update_task') {
      if (!hasTask) add(i, `${n}: there's no task to change yet. Start from a task, or create one in an earlier step.`);
      if (!s.status && !s.priority && !s.add_user_id) add(i, `${n}: choose what to change.`);
      if (s.add_user_id && !activeUser(s.add_user_id)) add(i, `${n}: that person is no longer in the team.`);
    }
    if (s.type === 'comment') {
      if (!hasTask) add(i, `${n}: there's no task to comment on yet. Start from a task, or create one in an earlier step.`);
      if (!s.text.trim()) add(i, `${n}: write the comment.`);
    }
    if (s.type === 'wait') {
      if (waitLength(s) > MAX_WAIT_DAYS * 864e5) add(i, `${n}: a wait can be up to ${MAX_WAIT_DAYS} days.`);
      if (i === steps.length - 1) add(i, `${n}: waiting at the end does nothing. Add a step after it, or remove it.`);
    } else didSomething = true;
  });
  if (steps.length && !didSomething) add(0, 'Add a step that does something besides waiting.');
  return out;
}

// ---- the words a person can drop into messages: {task}, {person}, {Your question} ---------------------
/** The fill-ins available for a trigger (shown as chips in the builder). */
export function variablesFor(trigger, steps = []) {
  const v = [];
  const add = (token, label) => v.push({ token, label });
  add('person', TASK_TRIGGERS.has(trigger.type) ? 'Who did it' : trigger.type === 'message_posted' ? 'Who posted' : trigger.type === 'member_joined' ? 'The new person' : trigger.type === 'form' ? 'Who filled it in' : trigger.type === 'schedule' ? 'The workflow’s owner' : 'Who ran it');
  if (TASK_TRIGGERS.has(trigger.type) || steps.some((s) => s.type === 'create_task')) {
    add('task', 'Task title'); add('task link', 'Link to the task'); add('status', 'Task status'); add('priority', 'Priority');
    add('due date', 'Due date'); add('assignees', 'People on the task'); add('project', 'Project');
  }
  if (trigger.type === 'message_posted') { add('message', 'The message'); add('chat', 'Chat name'); }
  if (trigger.type === 'form') for (const f of trigger.fields || []) add(f.label, `Answer: ${f.label}`);
  add('date', 'Today’s date'); add('team', 'Team name');
  return v;
}

function valuesFor(ctx) {
  const vals = { date: new Date(Date.now() + tzOffsetMinutes() * 60000).toISOString().slice(0, 10), team: currentTeam()?.name || 'the team' };
  vals.person = ctx.person_id ? userName(ctx.person_id) : 'someone';
  if (ctx.task_id) {
    const t = ctx.sample_task || getTask(ctx.task_id);
    if (t) {
      vals.task = t.title; vals['task link'] = `${publicBase()}/app?task=${t.id}`;
      vals.status = STATUS[t.status] || t.status; vals.priority = PRIORITY[t.priority] || t.priority;
      vals['due date'] = t.due_date || 'no due date';
      vals.assignees = list((t.assignee_ids || []).map(userName)) || 'nobody yet';
      vals.project = t.project_id ? projectName(t.project_id) || 'no project' : 'no project';
    }
  }
  if (ctx.message != null) vals.message = ctx.message;
  if (ctx.conversation_id) vals.chat = chatName(ctx.conversation_id) || 'the chat';
  for (const [k, v] of Object.entries(ctx.answers || {})) vals[fieldKey(k)] = v || '(left blank)';
  return vals;
}
const publicBase = () => (process.env.QC_PUBLIC_URL || '').replace(/\/+$/, '') || 'https://agram.work';
/** Replace {task}, {Your question} etc. Unknown words in braces are left as they are. */
export function fill(template, vals) {
  return String(template || '').replace(/\{([^{}\n]{1,80})\}/g, (all, name) => {
    const v = vals[fieldKey(name)];
    return v == null ? all : String(v);
  });
}

// ---- running ----------------------------------------------------------------------------------------
let running = 0; // > 0 while a workflow's steps run: what they cause never starts another workflow

const rowOut = (w, withDetail = false) => {
  const trigger = parse(w.trigger, { type: 'manual' }), steps = parse(w.steps, []);
  const owner = w.owner_id ? db.prepare('SELECT id, name, active FROM users WHERE id = ?').get(w.owner_id) : null;
  return {
    id: w.id, name: w.name, emoji: w.emoji, enabled: !!w.enabled, trigger, steps, template: w.template,
    owner: owner ? { id: owner.id, name: owner.name, active: !!owner.active } : null,
    summary: { when: describeTrigger(trigger), then: steps.map(describeStep) },
    run_count: w.run_count, last_run_at: w.last_run_at, last_status: w.last_status, next_run_at: w.next_run_at,
    created_at: w.created_at, updated_at: w.updated_at,
    ...(withDetail ? { problems: problemsOf(trigger, steps, w.owner_id), variables: variablesFor(trigger, steps) } : {}),
  };
};

function matches(trigger, ev) {
  const t = trigger;
  switch (ev.kind) {
    case 'task_created': return t.type === 'task_created' && (!t.project_id || t.project_id === ev.task.project_id) && (!t.priority || t.priority === ev.task.priority);
    case 'task_status': return t.type === 'task_status' && t.to === ev.task.status && (!t.project_id || t.project_id === ev.task.project_id);
    case 'task_assigned': return t.type === 'task_assigned' && (!t.user_id || ev.added.includes(t.user_id));
    case 'message_posted': {
      if (t.type !== 'message_posted' || (t.conversation_id && t.conversation_id !== ev.conversation_id)) return false;
      if (!t.contains) return true;
      const body = ev.message.toLowerCase();
      return t.contains.toLowerCase().split(',').map((w) => w.trim()).filter(Boolean).some((w) => body.includes(w));
    }
    case 'member_joined': return t.type === 'member_joined';
    default: return false;
  }
}

/** Start a run of this workflow with what happened (ctx). Returns the run id, or null when it was held back. */
function startRun(w, ctx, cause) {
  const hour = new Date(Date.now() - 3600e3).toISOString();
  if (db.prepare('SELECT COUNT(*) n FROM workflow_runs WHERE workflow_id = ? AND created_at >= ?').get(w.id, hour).n >= RUNS_PER_HOUR) {
    db.prepare("UPDATE workflows SET last_status = 'paused' WHERE id = ?").run(w.id);
    return null;
  }
  const info = db.prepare("INSERT INTO workflow_runs (workflow_id, status, cause, context) VALUES (?, 'running', ?, ?)").run(w.id, text(cause, 300), JSON.stringify(ctx));
  const runId = Number(info.lastInsertRowid);
  db.prepare('UPDATE workflows SET run_count = run_count + 1, last_run_at = ? WHERE id = ?').run(now(), w.id);
  continueRun(runId);
  return runId;
}

/** Do the steps of a run from where it is, until it ends or reaches a wait. */
function continueRun(runId) {
  const run = db.prepare('SELECT * FROM workflow_runs WHERE id = ?').get(runId);
  if (!run) return;
  const w = db.prepare('SELECT * FROM workflows WHERE id = ?').get(run.workflow_id);
  const log = parse(run.log, []);
  const ctx = parse(run.context, {});
  const finish = (status, extra = {}) => {
    db.prepare('UPDATE workflow_runs SET status = ?, log = ?, context = ?, step_index = ?, resume_at = ?, finished_at = ? WHERE id = ?')
      .run(status, JSON.stringify(log.slice(-40)), JSON.stringify(ctx), extra.step ?? run.step_index, extra.resume_at ?? null, status === 'waiting' ? null : now(), runId);
    if (w) db.prepare('UPDATE workflows SET last_status = ? WHERE id = ?').run(status === 'waiting' ? 'running' : status, w.id);
    broadcast('workflow:run', { workflow_id: run.workflow_id, run_id: runId, status });
  };
  if (!w) return finish('failed');
  const owner = activeUser(w.owner_id);
  if (!owner) { log.push({ ok: false, text: 'Stopped: the person who made this workflow is no longer in the team. An admin can take it over.' }); return finish('failed'); }
  const steps = parse(w.steps, []);
  running++;
  try {
    for (let i = run.step_index; i < steps.length; i++) {
      const s = steps[i];
      if (s.type === 'wait') {
        const at = new Date(Date.now() + waitMs(s)).toISOString();
        log.push({ ok: true, step: i, text: `Waiting ${plural(s.amount, s.unit.replace(/s$/, ''))}, until ${at}` });
        finish('waiting', { step: i + 1, resume_at: at });
        scheduleWakeup(currentTeamId());
        return;
      }
      try {
        log.push({ ok: true, step: i, text: doStep(s, ctx, owner, w) });
      } catch (e) {
        log.push({ ok: false, step: i, text: `${describeStep(s)}: ${e.message || 'it did not work'}` });
        return finish('failed', { step: i });
      }
    }
    finish('done', { step: steps.length });
  } finally { running--; }
}

function doStep(s, ctx, owner, w, dry = false) {
  const vals = valuesFor(ctx);
  const say = (t) => fill(t, vals).trim();
  const taskOf = () => {
    const t = ctx.sample_task || (ctx.task_id && getTask(ctx.task_id));
    if (!t) throw new Error('there is no task to work on');
    return t;
  };
  switch (s.type) {
    case 'post_message': {
      const body = say(s.text);
      if (!body) throw new Error('the message came out empty');
      const where = chatName(s.conversation_id) || 'a chat';
      if (dry) return `Post in ${where}: “${body}”`;
      postAppMessage(s.conversation_id, owner.id, body, { name: `Workflow · ${w.name}`.slice(0, 60) });
      return `Posted in ${where}`;
    }
    case 'notify': {
      let ids = s.to === 'person' ? [ctx.person_id] : s.to === 'assignees' ? taskOf().assignee_ids : s.to === 'creator' ? [taskOf().creator_id] : s.user_ids;
      ids = [...new Set(ids.filter(Boolean))].filter((id) => activeUser(id));
      const message = say(s.text) || `${w.name}`;
      if (!ids.length) return dry ? `Notify nobody yet (there's no one to send it to): “${message}”` : 'Nobody to notify, so nothing was sent';
      if (dry) return `Notify ${list(ids.map(userName))}: “${message}”`;
      // notify() skips the actor; a workflow notifying its own owner should still reach them
      notify(ids, { actorId: null, taskId: ctx.task_id || null, type: 'workflow', message: `${w.emoji ? `${w.emoji} ` : ''}${message}`.slice(0, 500), link: ctx.task_id ? `task:${ctx.task_id}` : null });
      return `Notified ${list(ids.map(userName))}`;
    }
    case 'create_task': {
      const title = say(s.title).slice(0, 200) || 'New task';
      const who = s.assignee === 'person' ? ctx.person_id : s.assignee === 'user' ? s.user_id : null;
      const assignees = who && activeUser(who) ? [who] : [];
      const due = s.due_in_days != null ? localDay(s.due_in_days) : null;
      const desc = `${say(s.description)}`.trim();
      const said = `Create task “${title}”${assignees.length ? ` for ${userName(assignees[0])}` : ''}${due ? `, due ${due}` : ''}${s.priority !== 'medium' ? `, ${PRIORITY[s.priority].toLowerCase()} priority` : ''}`;
      if (dry) {
        ctx.sample_task = { id: 0, title, status: 'todo', priority: s.priority, due_date: due, assignee_ids: assignees, project_id: s.project_id, creator_id: owner.id };
        ctx.task_id = ctx.task_id || -1;
        return said;
      }
      const { task } = createTaskAs(owner, { title, description: desc, priority: s.priority, project_id: s.project_id || null, due_date: due, assignee_ids: assignees });
      ctx.task_id = task.id;
      return `Created task “${task.title}”${assignees.length ? ` for ${userName(assignees[0])}` : ''}`;
    }
    case 'update_task': {
      const t = taskOf();
      const parts = [];
      if (s.status && s.status !== t.status) parts.push(`moved it to ${STATUS[s.status]}`);
      if (s.priority && s.priority !== t.priority) parts.push(`set priority to ${PRIORITY[s.priority]}`);
      const adding = s.add_user_id && activeUser(s.add_user_id) && !(t.assignee_ids || []).includes(s.add_user_id);
      if (adding) parts.push(`added ${userName(s.add_user_id)}`);
      if (dry) return parts.length ? `Change “${t.title}”: ${list(parts).replace(/^moved/, 'move').replace(/set priority/, 'set priority').replace(/added/, 'add')}` : `Leave “${t.title}” as it is (nothing to change)`;
      if (!parts.length) return `“${t.title}” already matched, nothing to change`;
      const patch = {};
      if (s.status && s.status !== t.status) patch.status = s.status;
      if (s.priority && s.priority !== t.priority) patch.priority = s.priority;
      if (adding) patch.assignee_ids = [...(t.assignee_ids || []), s.add_user_id];
      const out = applyPatch(t.id, patch, owner); // the same rules as the app: blockers, repeats, notifications
      if (out.error) throw new Error(out.error.replace(/\.$/, '').replace(/^./, (c) => c.toLowerCase()));
      return `Changed “${t.title}”: ${list(parts)}`;
    }
    case 'comment': {
      const t = taskOf();
      const body = say(s.text);
      if (!body) throw new Error('the comment came out empty');
      if (dry) return `Comment on “${t.title}”: “${body}”`;
      const info = db.prepare('INSERT INTO comments (task_id, user_id, body) VALUES (?, ?, ?)').run(t.id, owner.id, body.slice(0, 4000));
      broadcast('comment:created', db.prepare('SELECT * FROM comments WHERE id = ?').get(Number(info.lastInsertRowid)));
      return `Commented on “${t.title}”`;
    }
    default: throw new Error('this step is not known');
  }
}

/** What would happen, step by step, without doing anything. Uses a real recent task when there is one. */
export function dryRun(trigger, steps, owner, sample = {}) {
  const ctx = { person_id: owner.id, ...sample };
  if (TASK_TRIGGERS.has(trigger.type) && !ctx.task_id) {
    const t = db.prepare(`SELECT id FROM tasks WHERE archived_at IS NULL AND visibility = 'team' ${trigger.project_id ? 'AND project_id = ?' : ''} ORDER BY updated_at DESC LIMIT 1`).get(...(trigger.project_id ? [trigger.project_id] : []));
    const real = t && getTask(t.id);
    ctx.sample_task = real ? { ...real, ...(trigger.type === 'task_status' ? { status: trigger.to } : {}) } : { id: 0, title: 'Example task', status: trigger.to || 'todo', priority: trigger.priority || 'medium', assignee_ids: [owner.id], creator_id: owner.id, project_id: trigger.project_id };
    ctx.task_id = ctx.sample_task.id || -1;
  }
  if (trigger.type === 'message_posted') { ctx.message = sample.message ?? (trigger.contains ? `The printer isn't working again. ${trigger.contains.split(',')[0].trim().replace(/^./, (c) => c.toUpperCase())}!` : 'Hello everyone, quick question about the launch.'); ctx.conversation_id = trigger.conversation_id || null; }
  if (trigger.type === 'form') ctx.answers = Object.fromEntries((trigger.fields || []).map((f) => [f.label, sample.answers?.[f.label] ?? (f.type === 'choice' ? f.options[0] || 'a choice' : f.type === 'date' ? localDay(3) : `(their answer to “${f.label}”)`)]));
  const lines = [];
  const w = { name: 'Preview', emoji: '' };
  steps.forEach((s, i) => {
    if (s.type === 'wait') { lines.push({ step: i, ok: true, text: `Wait ${plural(s.amount, s.unit.replace(/s$/, ''))}, then carry on` }); return; }
    try { lines.push({ step: i, ok: true, text: doStep(s, ctx, owner, w, true) }); }
    catch (e) { lines.push({ step: i, ok: false, text: `${describeStep(s)}: ${e.message}` }); }
  });
  return { example: exampleOf(trigger, ctx), steps: lines };
}
function exampleOf(trigger, ctx) {
  switch (trigger.type) {
    case 'task_created': return `For example, ${userName(ctx.person_id)} creates “${ctx.sample_task?.title}”.`;
    case 'task_status': return `For example, “${ctx.sample_task?.title}” moves to ${STATUS[trigger.to]}.`;
    case 'task_assigned': return `For example, “${ctx.sample_task?.title}” is given to ${trigger.user_id ? userName(trigger.user_id) : 'someone'}.`;
    case 'message_posted': return `For example, someone writes “${ctx.message}”.`;
    case 'member_joined': return `For example, ${userName(ctx.person_id)} joins the team.`;
    case 'form': return 'For example, someone fills in the form with these answers.';
    case 'schedule': return `At the next ${describeTrigger(trigger).replace(/^Every /, '').toLowerCase()}.`;
    default: return 'When you press Run.';
  }
}

// ---- events from the rest of Agram --------------------------------------------------------------------
const kindsCache = new Map(); // teamId -> Set of trigger types with an enabled workflow
function enabledKinds(teamId) {
  let k = kindsCache.get(teamId);
  if (!k) { k = new Set(db.prepare('SELECT trigger FROM workflows WHERE enabled = 1').all().map((w) => parse(w.trigger, {}).type)); kindsCache.set(teamId, k); }
  return k;
}
const forget = (teamId) => kindsCache.delete(teamId);

function handleEvent(type, payload, teamId, fromWorkflow) {
  const kinds = enabledKinds(teamId);
  const events = [];
  if (type === 'task:created' || type === 'task:updated') {
    const t = payload;
    if (!t?.id) return;
    // Only teams with a workflow that watches tasks keep a record of where each task stood
    if (!kinds.has('task_created') && !kinds.has('task_status') && !kinds.has('task_assigned')) return;
    const prev = db.prepare('SELECT status, assignees FROM workflow_task_state WHERE task_id = ?').get(t.id);
    const assignees = (t.assignee_ids || []).slice().sort((a, b) => a - b);
    db.prepare('INSERT INTO workflow_task_state (task_id, status, assignees) VALUES (?, ?, ?) ON CONFLICT(task_id) DO UPDATE SET status = excluded.status, assignees = excluded.assignees')
      .run(t.id, t.status, assignees.join(','));
    if (fromWorkflow || t.archived_at) return;
    const before = prev ? prev.assignees.split(',').filter(Boolean).map(Number) : (type === 'task:created' ? [] : assignees);
    const added = assignees.filter((a) => !before.includes(a));
    const actor = db.prepare('SELECT user_id FROM activity WHERE task_id = ? ORDER BY id DESC LIMIT 1').get(t.id)?.user_id || t.creator_id;
    if (type === 'task:created') events.push({ kind: 'task_created', task: t, person_id: t.creator_id });
    if (type === 'task:updated' && prev && prev.status !== t.status) events.push({ kind: 'task_status', task: t, person_id: actor });
    if (type === 'task:created' && t.status !== 'todo' && t.status !== 'backlog') events.push({ kind: 'task_status', task: t, person_id: t.creator_id });
    if (added.length) events.push({ kind: 'task_assigned', task: t, added, person_id: actor });
  }
  if (fromWorkflow) return;
  if (type === 'message:new') {
    if (payload?.kind !== 'text' || payload?.data?.app || payload?.data?.command) return;
    events.push({ kind: 'message_posted', conversation_id: payload.conversation_id, message: String(payload.body || ''), person_id: payload.user_id });
  }
  if (type === 'member:joined') events.push({ kind: 'member_joined', person_id: payload.user_id });
  const wanted = events.filter((e) => kinds.has(e.kind));
  if (!wanted.length) return;
  const flows = db.prepare('SELECT * FROM workflows WHERE enabled = 1').all();
  for (const ev of wanted) {
    for (const w of flows) {
      const trigger = parse(w.trigger, {});
      if (!matches(trigger, ev)) continue;
      // Only chats the owner can read: a workflow never sees messages its owner couldn't
      if (ev.kind === 'message_posted' && !isMember(ev.conversation_id, w.owner_id)) continue;
      const ctx = { person_id: ev.person_id, ...(ev.task ? { task_id: ev.task.id } : {}), ...(ev.kind === 'message_posted' ? { message: ev.message, conversation_id: ev.conversation_id } : {}) };
      const cause = ev.task ? `${describeTrigger(trigger).replace(/^When /, '')}: “${ev.task.title}”` : ev.kind === 'message_posted' ? `${userName(ev.person_id)} wrote “${ev.message.slice(0, 80)}”` : `${userName(ev.person_id)} joined`;
      try { startRun(w, ctx, cause); } catch (e) { console.error(`Workflow ${w.id} failed to start:`, e.message); }
    }
  }
}

const WATCHED = new Set(['task:created', 'task:updated', 'message:new', 'member:joined']);
onTeamEvent((type, payload, teamId) => {
  if (!WATCHED.has(type)) return;
  const fromWorkflow = running > 0;
  // After the request has answered: a workflow never slows down or breaks what someone is doing
  setImmediate(() => { try { inTeam(teamId, () => handleEvent(type, payload, teamId, fromWorkflow)); } catch (e) { console.error('Workflow event failed:', e.message); } });
});

// ---- schedules and waits --------------------------------------------------------------------------------
/** The next moment a schedule fires after `from` (ms), on the team's clock. */
export function nextScheduleTime(t, from = Date.now()) {
  for (let d = 0; d <= 8; d++) {
    const day = localDay(d);
    const wd = new Date(`${day}T00:00:00Z`).getUTCDay();
    if (t.every === 'weekday' && (wd === 0 || wd === 6)) continue;
    if (t.every === 'week' && wd !== t.day) continue;
    const at = zonedTime(day, t.time);
    if (at > from) return at;
  }
  return null;
}
/** Remember the earliest thing due in this team, so the timer only opens teams with work to do. */
function scheduleWakeup(teamId) {
  if (!teamId) return;
  const sched = db.prepare("SELECT MIN(next_run_at) t FROM workflows WHERE enabled = 1 AND next_run_at IS NOT NULL").get().t;
  const wait = db.prepare("SELECT MIN(resume_at) t FROM workflow_runs WHERE status = 'waiting'").get().t;
  const next = [sched, wait].filter(Boolean).map((x) => Date.parse(x)).sort((a, b) => a - b)[0];
  if (next) accounts.prepare('INSERT INTO workflow_wakeups (team_id, next_at) VALUES (?, ?) ON CONFLICT(team_id) DO UPDATE SET next_at = excluded.next_at').run(teamId, next);
  else accounts.prepare('DELETE FROM workflow_wakeups WHERE team_id = ?').run(teamId);
}
function refreshSchedule(w) {
  const t = parse(w.trigger, {});
  const next = w.enabled && t.type === 'schedule' ? nextScheduleTime(t) : null;
  db.prepare('UPDATE workflows SET next_run_at = ? WHERE id = ?').run(next ? new Date(next).toISOString() : null, w.id);
}
/** Called by the server's timer: run what is due in every team that has something due. */
export function runDueWorkflows(at = Date.now()) {
  const teams = accounts.prepare('SELECT team_id FROM workflow_wakeups WHERE next_at <= ?').all(at).map((r) => r.team_id);
  for (const teamId of teams) {
    try {
      inTeam(teamId, () => {
        const iso = new Date(at).toISOString();
        for (const w of db.prepare('SELECT * FROM workflows WHERE enabled = 1 AND next_run_at IS NOT NULL AND next_run_at <= ?').all(iso)) {
          refreshSchedule(w); // the next one first, so a failing run can't make it fire again and again
          startRun(w, { person_id: w.owner_id }, describeTrigger(parse(w.trigger, {})));
        }
        for (const r of db.prepare("SELECT id FROM workflow_runs WHERE status = 'waiting' AND resume_at <= ? ORDER BY resume_at LIMIT 200").all(iso)) {
          db.prepare("UPDATE workflow_runs SET status = 'running', resume_at = NULL WHERE id = ?").run(r.id);
          continueRun(r.id);
        }
        scheduleWakeup(teamId);
      });
    } catch (e) {
      console.error(`Workflows in team ${teamId}:`, e.message);
      accounts.prepare('DELETE FROM workflow_wakeups WHERE team_id = ?').run(teamId);
    }
  }
}
export function startWorkflowTimer() {
  return setInterval(() => runDueWorkflows(), Number(process.env.QC_WORKFLOW_INTERVAL_MS) || 30e3);
}

// ---- API ---------------------------------------------------------------------------------------------
const canManage = (user) => ['admin', 'manager'].includes(user.role);
const bad = (res, error, code = 400, extra = {}) => res.status(code).json({ error, ...extra });

function snapshotTasks() {
  // So "moves to Done" and "is given to" know where every task stood before the first change
  db.exec(`INSERT OR REPLACE INTO workflow_task_state (task_id, status, assignees)
    SELECT t.id, t.status, COALESCE((SELECT group_concat(user_id, ',') FROM (SELECT user_id FROM task_assignees WHERE task_id = t.id ORDER BY user_id)), '')
    FROM tasks t WHERE t.archived_at IS NULL`);
}

function saveFrom(req, existing) {
  const b = req.body || {};
  const trigger = b.trigger !== undefined ? cleanTrigger(b.trigger) : parse(existing?.trigger, { type: 'manual' });
  const steps = b.steps !== undefined ? (Array.isArray(b.steps) ? b.steps : []).slice(0, MAX_STEPS).map(cleanStep).filter(Boolean) : parse(existing?.steps, []);
  const name = b.name !== undefined ? text(b.name, 80).trim() : existing?.name;
  const emoji = b.emoji !== undefined ? text(b.emoji, 8).trim() || null : existing?.emoji ?? null;
  const enabled = b.enabled !== undefined ? !!b.enabled : !!existing?.enabled;
  return { trigger, steps, name, emoji, enabled };
}

export function mountWorkflowRoutes(app) {
  const r = Router();

  r.get('/workflows', (req, res) => {
    const rows = db.prepare('SELECT * FROM workflows ORDER BY enabled DESC, updated_at DESC').all();
    res.json({ workflows: rows.map((w) => rowOut(w)), can_manage: canManage(req.user) });
  });

  r.get('/workflows/:id', (req, res) => {
    const w = db.prepare('SELECT * FROM workflows WHERE id = ?').get(int(req.params.id));
    if (!w) return bad(res, 'Workflow not found', 404);
    const runs = db.prepare('SELECT * FROM workflow_runs WHERE workflow_id = ? ORDER BY id DESC LIMIT 25').all(w.id)
      .map((x) => ({ id: x.id, status: x.status, cause: x.cause, log: parse(x.log, []), created_at: x.created_at, finished_at: x.finished_at, resume_at: x.resume_at }));
    res.json({ workflow: rowOut(w, true), runs, can_manage: canManage(req.user) });
  });

  /** Plain words, problems, fill-ins and a dry run for what's in the builder right now (nothing is saved). */
  r.post('/workflows/preview', (req, res) => {
    const { trigger, steps } = saveFrom(req, null);
    res.json({
      when: describeTrigger(trigger), then: steps.map(describeStep), problems: problemsOf(trigger, steps, req.user.id),
      variables: variablesFor(trigger, steps), dry_run: dryRun(trigger, steps, req.user, req.body?.sample || {}),
      next_run_at: trigger.type === 'schedule' ? new Date(nextScheduleTime(trigger)).toISOString() : null,
    });
  });

  r.post('/workflows', (req, res) => {
    if (!canManage(req.user)) return bad(res, 'Only admins and managers can make workflows', 403);
    if (db.prepare('SELECT COUNT(*) n FROM workflows').get().n >= MAX_WORKFLOWS) return bad(res, `A team can have up to ${MAX_WORKFLOWS} workflows`);
    const v = saveFrom(req, null);
    if (!v.name) return bad(res, 'Give the workflow a name');
    const problems = problemsOf(v.trigger, v.steps, req.user.id);
    if (v.enabled && problems.length) return bad(res, problems[0].message, 400, { problems });
    const info = db.prepare('INSERT INTO workflows (name, emoji, enabled, trigger, steps, owner_id, template) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(v.name, v.emoji, v.enabled ? 1 : 0, JSON.stringify(v.trigger), JSON.stringify(v.steps), req.user.id, text(req.body?.template, 40) || null);
    const w = db.prepare('SELECT * FROM workflows WHERE id = ?').get(Number(info.lastInsertRowid));
    refreshSchedule(w); snapshotTasks(); forget(currentTeamId()); scheduleWakeup(currentTeamId());
    audit(req, 'workflow.created', { id: w.id, name: w.name });
    broadcast('workflow:changed', { id: w.id });
    res.status(201).json({ workflow: rowOut(db.prepare('SELECT * FROM workflows WHERE id = ?').get(w.id), true) });
  });

  r.patch('/workflows/:id', (req, res) => {
    if (!canManage(req.user)) return bad(res, 'Only admins and managers can change workflows', 403);
    const existing = db.prepare('SELECT * FROM workflows WHERE id = ?').get(int(req.params.id));
    if (!existing) return bad(res, 'Workflow not found', 404);
    const v = saveFrom(req, existing);
    if (!v.name) return bad(res, 'Give the workflow a name');
    const owner = req.body?.take_over || !activeUser(existing.owner_id) ? req.user.id : existing.owner_id;
    const problems = problemsOf(v.trigger, v.steps, owner);
    if (v.enabled && problems.length) return bad(res, problems[0].message, 400, { problems });
    db.prepare('UPDATE workflows SET name = ?, emoji = ?, enabled = ?, trigger = ?, steps = ?, owner_id = ?, updated_at = ?, last_status = CASE WHEN ? = 1 AND last_status = \'paused\' THEN NULL ELSE last_status END WHERE id = ?')
      .run(v.name, v.emoji, v.enabled ? 1 : 0, JSON.stringify(v.trigger), JSON.stringify(v.steps), owner, now(), v.enabled ? 1 : 0, existing.id);
    const w = db.prepare('SELECT * FROM workflows WHERE id = ?').get(existing.id);
    refreshSchedule(w); if (v.enabled) snapshotTasks(); forget(currentTeamId()); scheduleWakeup(currentTeamId());
    audit(req, 'workflow.updated', { id: w.id, name: w.name, enabled: !!w.enabled });
    broadcast('workflow:changed', { id: w.id });
    res.json({ workflow: rowOut(db.prepare('SELECT * FROM workflows WHERE id = ?').get(w.id), true) });
  });

  r.delete('/workflows/:id', (req, res) => {
    if (!canManage(req.user)) return bad(res, 'Only admins and managers can delete workflows', 403);
    const w = db.prepare('SELECT * FROM workflows WHERE id = ?').get(int(req.params.id));
    if (!w) return bad(res, 'Workflow not found', 404);
    db.prepare('DELETE FROM workflows WHERE id = ?').run(w.id);
    forget(currentTeamId()); scheduleWakeup(currentTeamId());
    audit(req, 'workflow.deleted', { id: w.id, name: w.name });
    broadcast('workflow:changed', { id: w.id, deleted: true });
    res.json({ ok: true });
  });

  /** Run it now: a "Run" workflow for anyone, any other kind for admins and managers (to test it for real). */
  r.post('/workflows/:id/run', (req, res) => {
    const w = db.prepare('SELECT * FROM workflows WHERE id = ?').get(int(req.params.id));
    if (!w) return bad(res, 'Workflow not found', 404);
    const trigger = parse(w.trigger, {});
    if (trigger.type !== 'manual' && !canManage(req.user)) return bad(res, 'Only admins and managers can run this workflow by hand', 403);
    if (trigger.type === 'manual' && !w.enabled) return bad(res, 'This workflow is turned off');
    const problems = problemsOf(trigger, parse(w.steps, []), w.owner_id);
    if (problems.length) return bad(res, problems[0].message, 400, { problems });
    const ctx = { person_id: req.user.id };
    if (TASK_TRIGGERS.has(trigger.type)) {
      // Workflows only ever work on tasks the whole team can see: never on someone's private task.
      const tid = int(req.body?.task_id) || db.prepare("SELECT id FROM tasks WHERE archived_at IS NULL AND visibility = 'team' ORDER BY updated_at DESC LIMIT 1").get()?.id;
      if (!tid) return bad(res, 'Make a task first: this workflow works on a task.');
      if ((db.prepare('SELECT visibility FROM tasks WHERE id = ?').get(tid)?.visibility || 'team') !== 'team') return bad(res, 'Workflows only work on tasks the whole team can see.');
      ctx.task_id = tid;
    }
    if (trigger.type === 'message_posted') { ctx.message = text(req.body?.message || 'A test message', 500); ctx.conversation_id = trigger.conversation_id; }
    if (trigger.type === 'form') ctx.answers = Object.fromEntries(trigger.fields.map((f) => [f.label, text(req.body?.answers?.[f.label] ?? '', 2000)]));
    const runId = startRun(w, ctx, `${req.user.name} ran it`);
    if (!runId) return bad(res, 'This workflow has run a lot in the last hour, so it is resting. Try again later.', 429);
    const run = db.prepare('SELECT * FROM workflow_runs WHERE id = ?').get(runId);
    res.json({ run: { id: run.id, status: run.status, log: parse(run.log, []) } });
  });

  // ---- forms: any team member can open and fill one in ----
  r.get('/workflow-forms/:id', (req, res) => {
    const w = db.prepare('SELECT * FROM workflows WHERE id = ?').get(int(req.params.id));
    const t = w && parse(w.trigger, {});
    if (!w || t.type !== 'form') return bad(res, 'Form not found', 404);
    res.json({ id: w.id, name: w.name, emoji: w.emoji, open: !!w.enabled, title: t.title || w.name, intro: t.intro, fields: t.fields });
  });
  r.post('/workflow-forms/:id', (req, res) => {
    const w = db.prepare('SELECT * FROM workflows WHERE id = ?').get(int(req.params.id));
    const t = w && parse(w.trigger, {});
    if (!w || t.type !== 'form') return bad(res, 'Form not found', 404);
    if (!w.enabled) return bad(res, 'This form is closed for now');
    const given = req.body?.answers || {};
    const answers = {};
    for (const f of t.fields) {
      let v = text(given[f.id] ?? given[f.label] ?? '', f.type === 'long' ? 4000 : 500).trim();
      if (f.type === 'choice' && v && !f.options.includes(v)) return bad(res, `Pick one of the choices for “${f.label}”`);
      if (f.type === 'date' && v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) return bad(res, `“${f.label}” needs a date`);
      if (f.required && !v) return bad(res, `Please answer “${f.label}”`, 400, { field: f.id });
      answers[f.label] = v;
    }
    const runId = startRun(w, { person_id: req.user.id, answers }, `${req.user.name} filled in the form`);
    if (!runId) return bad(res, 'This form has had a lot of answers in the last hour. Try again later.', 429);
    res.status(201).json({ ok: true, message: 'Thanks, your answers were sent.' });
  });

  app.use('/api', r);
}
