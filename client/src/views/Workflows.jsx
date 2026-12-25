// Workflows: "When this happens, Agram does these steps." Built by clicking, read in plain words, tried before
// it's turned on. The server explains (summary, problems, an example run); this screen arranges it clearly.
import OrbitBuddy from '../components/OrbitBuddy.jsx';
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { useStore } from '../store.jsx';
import { timeAgo } from '../lib.js';
import { Icon, Modal } from '../components/ui.jsx';
import { GuideHint, GuideNudge, HowItWorksButton } from '../components/HowItWorks.jsx';
import './workflows.css';

// ---- what people can pick, in their words ---------------------------------------------------------------
export const TRIGGERS = [
  { type: 'task_status', icon: 'check', title: 'A task moves to a status', hint: 'For example when work is marked Done or goes to review.', group: 'Tasks' },
  { type: 'task_created', icon: 'plus', title: 'A task is created', hint: 'Any new task, or only urgent ones, or only in one project.', group: 'Tasks' },
  { type: 'task_assigned', icon: 'user', title: 'A task is given to someone', hint: 'When someone is added to a task, or one particular person.', group: 'Tasks' },
  { type: 'message_posted', icon: 'chat', title: 'Someone posts in a chat', hint: 'Any message, or only ones that mention words like “help”.', group: 'Chats' },
  { type: 'form', icon: 'checklist', title: 'Someone fills in a form', hint: 'Make a short form for requests. Each answer starts the workflow.', group: 'People' },
  { type: 'member_joined', icon: 'adduser', title: 'Someone joins the team', hint: 'Welcome people and set up their first tasks.', group: 'People' },
  { type: 'schedule', icon: 'clock', title: 'On a schedule', hint: 'Every day, every weekday, or once a week at a set time.', group: 'Time' },
  { type: 'manual', icon: 'play', title: 'When someone presses Run', hint: 'A button anyone in the team can press, like a shortcut.', group: 'Time' },
];
export const STEP_TYPES = [
  { type: 'post_message', icon: 'chat', title: 'Post a message', hint: 'In a chat, shown as from you via this workflow.' },
  { type: 'notify', icon: 'bell', title: 'Send a notification', hint: 'To chosen people, the task’s people, or whoever started it.' },
  { type: 'create_task', icon: 'checklist', title: 'Create a task', hint: 'With a title, who it’s for, a due date and priority.' },
  { type: 'update_task', icon: 'edit', title: 'Change the task', hint: 'Move it, change its priority, or add someone to it.' },
  { type: 'comment', icon: 'comment', title: 'Comment on the task', hint: 'Leave a note on the task for everyone on it.' },
  { type: 'wait', icon: 'clock', title: 'Wait', hint: 'Pause for minutes, hours or days, then carry on.' },
];
const trigOf = (type) => TRIGGERS.find((t) => t.type === type) || TRIGGERS.at(-1);
const stepOf = (type) => STEP_TYPES.find((t) => t.type === type) || STEP_TYPES[0];
const STATUSES = [['backlog', 'Backlog'], ['todo', 'To do'], ['in_progress', 'In progress'], ['review', 'In review'], ['done', 'Done']];
const PRIORITIES = [['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['urgent', 'Urgent']];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const EMOJIS = ['⚡', '🎉', '👋', '🚨', '📝', '☀️', '🆘', '⏰', '📅', '✅', '📣', '🎨'];

const blankStep = (type, ctx) => ({
  post_message: { type, conversation_id: ctx.everyone, text: '' },
  notify: { type, to: 'people', user_ids: [ctx.me], text: '' },
  create_task: { type, title: '', description: '', assignee: 'none', user_id: null, priority: 'medium', project_id: null, due_in_days: null },
  update_task: { type, status: 'done', priority: null, add_user_id: null },
  comment: { type, text: '' },
  wait: { type, amount: 1, unit: 'days' },
}[type]);
const blankTrigger = (type) => ({
  task_status: { type, to: 'done', project_id: null },
  task_created: { type, project_id: null, priority: null },
  task_assigned: { type, user_id: null },
  message_posted: { type, conversation_id: null, contains: '' },
  form: { type, title: '', intro: '', fields: [{ id: 'f1', label: 'What do you need?', type: 'short', required: true }] },
  member_joined: { type },
  schedule: { type, every: 'weekday', time: '09:30', day: 1 },
  manual: { type },
}[type]);

/** Ready-made ideas: a filled-in draft to look over, change and turn on. Nothing is saved until Save. */
export function templates(ctx) {
  return [
    { key: 'celebrate', emoji: '🎉', name: 'Celebrate finished work', blurb: 'When a task is done, cheer in the team chat.',
      trigger: { type: 'task_status', to: 'done', project_id: null },
      steps: [{ type: 'post_message', conversation_id: ctx.everyone, text: '🎉 {person} just finished “{task}”. Nice work!' }] },
    { key: 'welcome', emoji: '👋', name: 'Welcome new teammates', blurb: 'Say hello and make a setup task when someone joins.',
      trigger: { type: 'member_joined' },
      steps: [
        { type: 'post_message', conversation_id: ctx.everyone, text: '👋 Welcome to {team}, {person}! Say hi, everyone.' },
        { type: 'create_task', title: 'Help {person} get set up', description: 'Accounts, a buddy, and a first small task.', assignee: 'user', user_id: ctx.me, priority: 'medium', project_id: null, due_in_days: 2 },
      ] },
    { key: 'requests', emoji: '📝', name: 'Request form', blurb: 'People ask for help with a form; each answer becomes a task.',
      trigger: { type: 'form', title: 'Ask for help', intro: 'Tell us what you need and we’ll pick it up.', fields: [
        { id: 'what', label: 'What do you need?', type: 'short', required: true },
        { id: 'urgency', label: 'How urgent is it?', type: 'choice', options: ['Whenever', 'This week', 'Today'], required: true },
        { id: 'by', label: 'Needed by', type: 'date', required: false },
      ] },
      steps: [
        { type: 'create_task', title: '{What do you need?}', description: 'Asked by {person}. Urgency: {How urgent is it?}. Needed by {Needed by}.', assignee: 'user', user_id: ctx.me, priority: 'medium', project_id: null, due_in_days: null },
        { type: 'notify', to: 'person', user_ids: [], text: 'Thanks! We got your request: “{What do you need?}”' },
      ] },
    { key: 'urgent', emoji: '🚨', name: 'Flag urgent tasks', blurb: 'When an urgent task is created, tell the right people at once.',
      trigger: { type: 'task_created', priority: 'urgent', project_id: null },
      steps: [{ type: 'notify', to: 'people', user_ids: [ctx.me], text: '🚨 Urgent: “{task}” from {person}' }] },
    { key: 'standup', emoji: '☀️', name: 'Daily standup prompt', blurb: 'Every weekday morning, ask what everyone is working on.',
      trigger: { type: 'schedule', every: 'weekday', time: '09:30', day: 1 },
      steps: [{ type: 'post_message', conversation_id: ctx.everyone, text: '☀️ Good morning! What are you working on today, and is anything in your way?' }] },
    { key: 'helpdesk', emoji: '🆘', name: 'Help desk from chat', blurb: 'Messages saying “help” or “broken” become tasks so nothing is missed.',
      trigger: { type: 'message_posted', conversation_id: ctx.everyone, contains: 'help, broken, bug' },
      steps: [
        { type: 'create_task', title: 'Help {person}', description: 'They wrote in {chat}: {message}', assignee: 'user', user_id: ctx.me, priority: 'high', project_id: null, due_in_days: 1 },
        { type: 'comment', text: 'Started from this message: {message}' },
      ] },
    { key: 'review', emoji: '⏰', name: 'Nudge stuck reviews', blurb: 'Two days after a task goes to review, remind its people.',
      trigger: { type: 'task_status', to: 'review', project_id: null },
      steps: [{ type: 'wait', amount: 2, unit: 'days' }, { type: 'notify', to: 'assignees', user_ids: [], text: 'Is “{task}” still waiting for review?' }] },
    { key: 'wrapup', emoji: '📅', name: 'Friday wrap-up', blurb: 'Every Friday afternoon, ask the team for their wins of the week.',
      trigger: { type: 'schedule', every: 'week', day: 5, time: '16:00' },
      steps: [{ type: 'post_message', conversation_id: ctx.everyone, text: '📅 It’s Friday! Share one win from this week, big or small.' }] },
  ];
}

// ---- small pieces -------------------------------------------------------------------------------------
function Choice({ label, value, onChange, options, hint, id }) {
  return (
    <label className="wf-field" htmlFor={id}>
      <span className="wf-label">{label}</span>
      <select id={id} className="select" value={value ?? ''} onChange={(e) => onChange(e.target.value === '' ? null : e.target.value)}>
        {options.map(([v, l]) => <option key={String(v)} value={v ?? ''}>{l}</option>)}
      </select>
      {hint && <small className="wf-hint">{hint}</small>}
    </label>
  );
}
const num = (v) => (v == null || v === '' ? null : Number(v));

/** A text box with tappable fill-ins under it: {task}, {person}, the form's questions… */
function FillText({ label, value, onChange, variables, long, placeholder, id, max = 2000 }) {
  const ref = useRef(null);
  const caret = useRef(null);
  const [all, setAll] = useState(false);
  const shown = all ? variables || [] : (variables || []).slice(0, 6);
  // Put the cursor after the inserted fill-in in the same update that shows it. Doing it a frame later could undo a
  // selection the person (or a test) made in between, so the next thing typed would land in the wrong place.
  useLayoutEffect(() => {
    if (caret.current == null || !ref.current) return;
    const p = caret.current; caret.current = null;
    ref.current.focus(); ref.current.setSelectionRange(p, p);
  });
  const insert = (token) => {
    const el = ref.current, v = value || '';
    const at = el ? el.selectionStart ?? v.length : v.length, end = el ? el.selectionEnd ?? at : at;
    const next = `${v.slice(0, at)}{${token}}${v.slice(end)}`.slice(0, max);
    caret.current = Math.min(at + token.length + 2, next.length);
    onChange(next);
  };
  const Tag = long ? 'textarea' : 'input';
  return (
    <div className="wf-field">
      <label className="wf-label" htmlFor={id}>{label}</label>
      <Tag id={id} ref={ref} className={long ? 'textarea' : 'input'} rows={long ? 3 : undefined} maxLength={max} value={value || ''} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      {variables?.length > 0 && <div className="wf-fills" role="group" aria-label={`Fill-ins for ${label}`}>
        <span className="wf-fills-label">Insert:</span><GuideHint id="workflows" card={3} className="wf-fills-hint" />
        {shown.map((v) => <button key={v.token} type="button" className="wf-fill" title={`Adds {${v.token}}`} onClick={() => insert(v.token)}>{v.label}</button>)}
        {variables.length > 6 && <button type="button" className="wf-fill wf-fill-more" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Fewer' : `${variables.length - 6} more`}</button>}
      </div>}
    </div>
  );
}

function PeoplePicker({ label, value, onChange, users, id }) {
  const chosen = new Set(value || []);
  return (
    <fieldset className="wf-field wf-people" id={id}>
      <legend className="wf-label">{label}</legend>
      <div className="wf-people-list">
        {users.map((u) => (
          <label key={u.id} className={`wf-person ${chosen.has(u.id) ? 'on' : ''}`}>
            <input type="checkbox" checked={chosen.has(u.id)} onChange={(e) => onChange(e.target.checked ? [...chosen, u.id] : [...chosen].filter((x) => x !== u.id))} />
            {u.name}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

// ---- the "When" card ----------------------------------------------------------------------------------
function TriggerSettings({ t, set, data }) {
  const { chats, people, projects } = data;
  const projectOpts = [[null, 'Any project'], ...projects.map((p) => [p.id, p.name])];
  switch (t.type) {
    case 'task_status': return <div className="wf-grid">
      <Choice id="wf-t-to" label="Moves to" value={t.to} onChange={(v) => set({ to: v || 'done' })} options={STATUSES} />
      <Choice id="wf-t-proj" label="In" value={t.project_id} onChange={(v) => set({ project_id: num(v) })} options={projectOpts} />
    </div>;
    case 'task_created': return <div className="wf-grid">
      <Choice id="wf-t-prio" label="Priority" value={t.priority} onChange={(v) => set({ priority: v })} options={[[null, 'Any priority'], ...PRIORITIES]} />
      <Choice id="wf-t-proj" label="In" value={t.project_id} onChange={(v) => set({ project_id: num(v) })} options={projectOpts} />
    </div>;
    case 'task_assigned': return <Choice id="wf-t-user" label="Given to" value={t.user_id} onChange={(v) => set({ user_id: num(v) })} options={[[null, 'Anyone'], ...people.map((u) => [u.id, u.name])]} />;
    case 'message_posted': return <div className="wf-grid">
      <Choice id="wf-t-chat" label="In" value={t.conversation_id} onChange={(v) => set({ conversation_id: num(v) })} options={[[null, 'Any chat you’re in'], ...chats]} />
      <label className="wf-field" htmlFor="wf-t-words"><span className="wf-label">Only if it mentions <em>(optional)</em><GuideHint id="workflows" card={2} /></span>
        <input id="wf-t-words" className="input" value={t.contains || ''} maxLength={200} placeholder="help, broken, bug" onChange={(e) => set({ contains: e.target.value })} />
        <small className="wf-hint">Separate words with commas. Leave empty for every message.</small></label>
    </div>;
    case 'schedule': return <div className="wf-grid">
      <Choice id="wf-t-every" label="Every" value={t.every} onChange={(v) => set({ every: v || 'weekday' })} options={[['day', 'Day'], ['weekday', 'Weekday (Mon–Fri)'], ['week', 'Week']]} />
      {t.every === 'week' && <Choice id="wf-t-day" label="On" value={t.day} onChange={(v) => set({ day: Number(v) })} options={DAYS.map((d, i) => [i, d])} />}
      <label className="wf-field" htmlFor="wf-t-time"><span className="wf-label">At</span>
        <input id="wf-t-time" type="time" className="input" value={t.time} onChange={(e) => set({ time: e.target.value || '09:00' })} />
        <small className="wf-hint">In the team’s time zone.</small></label>
    </div>;
    case 'form': return <FormDesigner t={t} set={set} />;
    case 'member_joined': return <p className="wf-note">Starts as soon as someone accepts an invite. <b>{'{person}'}</b> is the new teammate.</p>;
    default: return <p className="wf-note">Once it’s on, a <b>Run</b> button appears on this workflow for everyone in the team.</p>;
  }
}

function FormDesigner({ t, set }) {
  const fields = t.fields || [];
  const put = (i, patch) => set({ fields: fields.map((f, j) => (j === i ? { ...f, ...patch } : f)) });
  const nextId = () => { let n = fields.length + 1; while (fields.some((f) => f.id === `f${n}`)) n++; return `f${n}`; };
  return (
    <div className="wf-form-design">
      <div className="wf-grid">
        <label className="wf-field" htmlFor="wf-form-title"><span className="wf-label">Form title</span>
          <input id="wf-form-title" className="input" maxLength={120} value={t.title || ''} placeholder="Ask the design team" onChange={(e) => set({ title: e.target.value })} /></label>
        <label className="wf-field" htmlFor="wf-form-intro"><span className="wf-label">A line under the title <em>(optional)</em></span>
          <input id="wf-form-intro" className="input" maxLength={600} value={t.intro || ''} placeholder="Tell us what you need." onChange={(e) => set({ intro: e.target.value })} /></label>
      </div>
      <div className="wf-label">Questions</div>
      <ol className="wf-questions">
        {fields.map((f, i) => (
          <li key={f.id} className="wf-question">
            <input className="input" aria-label={`Question ${i + 1}`} maxLength={80} value={f.label} placeholder="Question" onChange={(e) => put(i, { label: e.target.value })} />
            <select className="select" aria-label={`Answer type for question ${i + 1}`} value={f.type} onChange={(e) => put(i, { type: e.target.value, options: e.target.value === 'choice' ? (f.options?.length ? f.options : ['Option 1', 'Option 2']) : [] })}>
              <option value="short">Short answer</option><option value="long">Long answer</option><option value="choice">Pick one</option><option value="date">Date</option>
            </select>
            <label className="wf-check"><input type="checkbox" checked={!!f.required} onChange={(e) => put(i, { required: e.target.checked })} /> Required</label>
            <button type="button" className="icon-btn" aria-label={`Remove question ${i + 1}`} onClick={() => set({ fields: fields.filter((_, j) => j !== i) })}><Icon name="trash" size={15} /></button>
            {f.type === 'choice' && <label className="wf-options"><span className="wf-hint">Choices, separated by commas</span><input className="input" aria-label={`Choices for question ${i + 1}`} value={(f.options || []).join(', ')} placeholder="Small, Medium, Large"
              onChange={(e) => put(i, { options: e.target.value.split(',').map((x) => x.trimStart()) })} /></label>}
          </li>
        ))}
      </ol>
      {fields.length < 15 && <button type="button" className="btn sm" onClick={() => set({ fields: [...fields, { id: nextId(), label: '', type: 'short', required: false }] })}><Icon name="plus" size={13} /> Add a question</button>}
      <small className="wf-hint">Answers can go into the steps below: tap a question under “Insert”.</small>
    </div>
  );
}

// ---- a step card ----------------------------------------------------------------------------------------
function StepSettings({ s, set, data, variables, index }) {
  const { chats, people, projects } = data;
  const id = (k) => `wf-s${index}-${k}`;
  switch (s.type) {
    case 'post_message': return <>
      <Choice id={id('chat')} label="Post in" value={s.conversation_id} onChange={(v) => set({ conversation_id: num(v) })} options={[[null, 'Choose a chat…'], ...chats]} />
      <FillText id={id('text')} label="Message" long value={s.text} onChange={(v) => set({ text: v })} variables={variables} placeholder="🎉 {person} finished “{task}”" />
    </>;
    case 'notify': return <>
      <Choice id={id('to')} label="Send to" value={s.to} onChange={(v) => set({ to: v || 'people' })} options={[['people', 'People I choose'], ['person', 'Whoever started it'], ['assignees', 'The people on the task'], ['creator', 'Whoever created the task']]} />
      {s.to === 'people' && <PeoplePicker id={id('people')} label="Who" value={s.user_ids} onChange={(v) => set({ user_ids: v })} users={people} />}
      <FillText id={id('text')} label="What it says" value={s.text} max={500} onChange={(v) => set({ text: v })} variables={variables} placeholder="Is “{task}” still waiting?" />
    </>;
    case 'create_task': return <>
      <FillText id={id('title')} label="Task title" value={s.title} max={200} onChange={(v) => set({ title: v })} variables={variables} placeholder="Help {person}" />
      <div className="wf-grid">
        <Choice id={id('who')} label="For" value={s.assignee === 'user' ? `u${s.user_id}` : s.assignee} onChange={(v) => (v?.startsWith('u') ? set({ assignee: 'user', user_id: Number(v.slice(1)) }) : set({ assignee: v || 'none', user_id: null }))}
          options={[['none', 'Nobody yet'], ['person', 'Whoever started it'], ...people.map((u) => [`u${u.id}`, u.name])]} />
        <Choice id={id('due')} label="Due" value={s.due_in_days} onChange={(v) => set({ due_in_days: num(v) })} options={[[null, 'No due date'], [0, 'The same day'], [1, 'The next day'], [2, 'In 2 days'], [3, 'In 3 days'], [7, 'In a week'], [14, 'In 2 weeks']]} />
        <Choice id={id('prio')} label="Priority" value={s.priority} onChange={(v) => set({ priority: v || 'medium' })} options={PRIORITIES} />
        <Choice id={id('proj')} label="Project" value={s.project_id} onChange={(v) => set({ project_id: num(v) })} options={[[null, 'No project'], ...projects.map((p) => [p.id, p.name])]} />
      </div>
      <FillText id={id('desc')} label="Details (optional)" long value={s.description} onChange={(v) => set({ description: v })} variables={variables} />
    </>;
    case 'update_task': return <div className="wf-grid">
      <Choice id={id('status')} label="Move it to" value={s.status} onChange={(v) => set({ status: v })} options={[[null, 'Leave as it is'], ...STATUSES]} />
      <Choice id={id('prio')} label="Priority" value={s.priority} onChange={(v) => set({ priority: v })} options={[[null, 'Leave as it is'], ...PRIORITIES]} />
      <Choice id={id('add')} label="Add a person" value={s.add_user_id} onChange={(v) => set({ add_user_id: num(v) })} options={[[null, 'Nobody'], ...people.map((u) => [u.id, u.name])]} />
    </div>;
    case 'comment': return <FillText id={id('text')} label="Comment" long value={s.text} onChange={(v) => set({ text: v })} variables={variables} placeholder="Started from this message: {message}" />;
    case 'wait': return <div className="wf-grid wf-wait">
      <label className="wf-field" htmlFor={id('amount')}><span className="wf-label">For</span>
        <input id={id('amount')} type="number" min={1} max={999} className="input" value={s.amount} onChange={(e) => set({ amount: Math.max(1, Number(e.target.value) || 1) })} /></label>
      <Choice id={id('unit')} label="&nbsp;" value={s.unit} onChange={(v) => set({ unit: v || 'hours' })} options={[['minutes', 'Minutes'], ['hours', 'Hours'], ['days', 'Days']]} />
      <small className="wf-hint">Then the next step runs. Up to 30 days.</small>
    </div>;
    default: return null;
  }
}

function Chooser({ items, onPick, onCancel, title }) {
  return (
    <div className="wf-chooser" role="group" aria-label={title}>
      <div className="wf-chooser-head"><b>{title}</b>{onCancel && <button type="button" className="btn ghost sm" onClick={onCancel}>Cancel</button>}</div>
      <div className="wf-chooser-grid">
        {items.map((it) => (
          <button key={it.type} type="button" className="wf-option" onClick={() => onPick(it.type)}>
            <span className="wf-option-ico"><Icon name={it.icon} size={17} /></span>
            <span><b>{it.title}</b><small>{it.hint}</small></span>
          </button>
        ))}
      </div>
    </div>
  );
}

// ---- the builder ----------------------------------------------------------------------------------------
function Builder({ initial, onClose, onSaved, data }) {
  const { toast } = useStore();
  const [w, setW] = useState(() => ({ name: '', emoji: '⚡', enabled: false, trigger: null, steps: [], ...initial }));
  const [picking, setPicking] = useState(initial.trigger ? null : 'trigger'); // 'trigger' | index to add a step at
  const [preview, setPreview] = useState(null);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(!initial.id);
  const update = (patch) => { setW((x) => ({ ...x, ...patch })); setDirty(true); };
  const setTrigger = (patch) => update({ trigger: { ...w.trigger, ...patch } });
  const setStep = (i, patch) => update({ steps: w.steps.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  const move = (i, d) => { const s = [...w.steps]; [s[i], s[i + d]] = [s[i + d], s[i]]; update({ steps: s }); };

  // Plain words, problems and an example run, from the server, as the person edits
  const seq = useRef(0);
  useEffect(() => {
    if (!w.trigger) { setPreview(null); return undefined; }
    const n = ++seq.current;
    const t = setTimeout(() => api('/workflows/preview', { method: 'POST', body: { trigger: w.trigger, steps: w.steps } })
      .then((p) => { if (n === seq.current) setPreview(p); }).catch(() => {}), 300);
    return () => clearTimeout(t);
  }, [w.trigger, w.steps]);

  const problems = preview?.problems || [];
  // Task fill-ins only where there is a task: started from one, or made in an earlier step
  const TASK_TOKENS = new Set(['task', 'task link', 'status', 'priority', 'due date', 'assignees', 'project']);
  const varsAt = (i) => {
    const hasTask = ['task_created', 'task_status', 'task_assigned'].includes(w.trigger?.type) || w.steps.slice(0, i).some((s) => s.type === 'create_task');
    return (preview?.variables || []).filter((v) => hasTask || !TASK_TOKENS.has(v.token));
  };
  const stepProblems = (i) => problems.filter((p) => p.step === i).map((p) => p.message.replace(/^Step \d+: /, ''));
  const save = async (enable = w.enabled) => {
    if (!w.name.trim()) { toast('Give the workflow a name first', 'error'); document.getElementById('wf-name')?.focus(); return; }
    setSaving(true);
    try {
      const body = { name: w.name, emoji: w.emoji, enabled: enable, trigger: w.trigger, steps: w.steps, template: w.template };
      const out = w.id ? await api(`/workflows/${w.id}`, { method: 'PATCH', body }) : await api('/workflows', { method: 'POST', body });
      setW((x) => ({ ...x, id: out.workflow.id, enabled: out.workflow.enabled }));
      setDirty(false);
      toast(enable ? 'Saved and turned on' : 'Saved. It’s off until you turn it on.', 'success');
      onSaved(out.workflow);
    } catch (e) { toast(e.message, 'error'); } finally { setSaving(false); }
  };
  const close = () => { if (dirty && !window.confirm('Leave without saving your changes?')) return; onClose(); };
  const trig = w.trigger && trigOf(w.trigger.type);

  return (
    <div className="wf-builder">
      <header className="wf-bar">
        <button type="button" className="btn ghost sm" onClick={close}><Icon name="left" size={14} /> All workflows</button>
        <div className="wf-title-edit">
          <select className="wf-emoji" aria-label="Workflow icon" value={w.emoji || '⚡'} onChange={(e) => update({ emoji: e.target.value })}>
            {EMOJIS.map((e) => <option key={e} value={e}>{e}</option>)}
          </select>
          <input id="wf-name" className="wf-name" aria-label="Workflow name" maxLength={80} placeholder="Name this workflow" value={w.name} onChange={(e) => update({ name: e.target.value })} />
        </div>
        <div className="wf-bar-actions">
          <span className={`wf-state ${w.enabled ? 'on' : ''}`}>{w.enabled ? 'On' : 'Off'}</span>
          <button type="button" className="btn" disabled={saving || !w.trigger} onClick={() => save(w.enabled)}>{saving ? 'Saving…' : 'Save'}</button>
          {!w.enabled
            ? <button type="button" className="btn primary" disabled={saving || !w.trigger || problems.length > 0} title={problems.length ? 'Fix the items under “Before it can go on” first' : ''} onClick={() => save(true)}><Icon name="bolt" size={14} /> Save and turn on</button>
            : <button type="button" className="btn" disabled={saving} onClick={() => save(false)}>Turn off</button>}
        </div>
      </header>

      <div className="wf-build-grid">
        <section className="wf-flow" aria-label="Workflow steps">
          {/* WHEN */}
          <div className="wf-node wf-when">
            <div className="wf-node-tag"><span>When</span> this happens<GuideHint id="workflows" card={1} /></div>
            {picking === 'trigger' || !w.trigger
              ? <Chooser title="What starts this workflow?" items={TRIGGERS} onCancel={w.trigger ? () => setPicking(null) : null}
                  onPick={(type) => { update({ trigger: blankTrigger(type) }); setPicking(w.steps.length ? null : 0); }} />
              : <>
                  <div className="wf-node-head">
                    <span className="wf-node-ico"><Icon name={trig.icon} size={17} /></span>
                    <b>{trig.title}</b>
                    <button type="button" className="btn ghost sm" onClick={() => setPicking('trigger')}>Change</button>
                  </div>
                  <TriggerSettings t={w.trigger} set={setTrigger} data={data} />
                  {problems.filter((p) => p.step === -1).map((p) => <p key={p.message} className="wf-problem" role="alert"><Icon name="flag" size={13} /> {p.message}</p>)}
                </>}
          </div>

          {w.trigger && <>
            <div className="wf-link" aria-hidden="true"><span>then Agram does</span></div>
            {w.steps.map((s, i) => {
              const meta = stepOf(s.type), probs = stepProblems(i);
              return (
                <Fragment key={i}>
                  {picking === i && <Chooser title={`Add step ${i + 1}`} items={STEP_TYPES} onCancel={() => setPicking(null)} onPick={(type) => { update({ steps: [...w.steps.slice(0, i), blankStep(type, data.ctx), ...w.steps.slice(i)] }); setPicking(null); }} />}
                  <div className={`wf-node wf-step ${s.type === 'wait' ? 'is-wait' : ''} ${probs.length ? 'has-problem' : ''}`}>
                    <div className="wf-node-head">
                      <span className="wf-num">{i + 1}</span>
                      <span className="wf-node-ico"><Icon name={meta.icon} size={16} /></span>
                      <b>{meta.title}</b>
                      <span className="wf-step-tools">
                        <button type="button" className="icon-btn" aria-label={`Move step ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)}><Icon name="chevron" size={14} style={{ transform: 'rotate(-90deg)' }} /></button>
                        <button type="button" className="icon-btn" aria-label={`Move step ${i + 1} down`} disabled={i === w.steps.length - 1} onClick={() => move(i, 1)}><Icon name="chevron" size={14} style={{ transform: 'rotate(90deg)' }} /></button>
                        <button type="button" className="icon-btn" aria-label={`Remove step ${i + 1}`} onClick={() => update({ steps: w.steps.filter((_, j) => j !== i) })}><Icon name="trash" size={14} /></button>
                      </span>
                    </div>
                    {preview?.then?.[i] && <p className="wf-says">{preview.then[i]}</p>}
                    <StepSettings s={s} index={i} set={(patch) => setStep(i, patch)} data={data} variables={s.type === 'wait' || s.type === 'update_task' ? null : varsAt(i)} />
                    {probs.map((m) => <p key={m} className="wf-problem" role="alert"><Icon name="flag" size={13} /> {m}</p>)}
                  </div>
                  {i < w.steps.length - 1 && picking !== i + 1 && <button type="button" className="wf-insert" aria-label={`Add a step after step ${i + 1}`} onClick={() => setPicking(i + 1)}><Icon name="plus" size={12} /></button>}
                </Fragment>
              );
            })}
            {picking === w.steps.length
              ? <Chooser title={w.steps.length ? `Add step ${w.steps.length + 1}` : 'What should Agram do first?'} items={STEP_TYPES} onCancel={w.steps.length ? () => setPicking(null) : null}
                  onPick={(type) => { update({ steps: [...w.steps, blankStep(type, data.ctx)] }); setPicking(null); }} />
              : w.steps.length < 12 && <button type="button" className="wf-add" onClick={() => setPicking(w.steps.length)}><Icon name="plus" size={15} /> Add a step</button>}
          </>}
        </section>

        <aside className="wf-explain" aria-label="In plain words">
          <div className="wf-panel">
            <h3>In plain words</h3>
            {!preview ? <p className="wf-muted">Pick what starts it, and this will read back what your workflow does.</p> : <>
              <p className="wf-sentence"><b>{preview.when}</b>{preview.then.length ? ', Agram will:' : '…'}</p>
              {preview.then.length > 0 && <ol className="wf-sentence-steps">{preview.then.map((t, i) => <li key={i}>{t}</li>)}</ol>}
              {preview.next_run_at && <p className="wf-muted">Next time: {new Date(preview.next_run_at).toLocaleString([], { weekday: 'long', hour: 'numeric', minute: '2-digit' })}</p>}
            </>}
          </div>
          {preview && <div className={`wf-panel ${problems.length ? 'wf-todo' : 'wf-ready'}`}>
            <h3>{problems.length ? 'Before it can go on' : 'Ready to go'}</h3>
            {problems.length
              ? <ul className="wf-checklist">{problems.map((p) => <li key={p.message}><Icon name="flag" size={13} /> {p.message}</li>)}</ul>
              : <p><Icon name="check" size={14} /> Everything is filled in. {w.enabled ? 'It’s on.' : 'Press “Save and turn on” when you’re happy.'}</p>}
          </div>}
          {preview?.dry_run?.steps?.length > 0 && <div className="wf-panel wf-try">
            <h3>Example run<GuideHint id="workflows" card={4} /></h3>
            <p className="wf-muted">{preview.dry_run.example} Nothing is sent: this only shows what would happen.</p>
            <ol className="wf-try-steps">
              {preview.dry_run.steps.map((s) => <li key={s.step} className={s.ok ? '' : 'bad'}><span className="wf-try-mark" aria-hidden="true"><Icon name={s.ok ? 'check' : 'close'} size={12} /></span>{s.text}</li>)}
            </ol>
          </div>}
          <div className="wf-panel wf-tips">
            <h3>Good to know</h3>
            <ul>
              <li>Words in <b>{'{curly brackets}'}</b>, like <code>{'{task}'}</code>, are filled in when it runs. Use the <b>Insert</b> buttons under a text box.</li>
              <li>Messages and tasks are made as you, marked “via Workflow”.</li>
              <li>What a workflow does never starts another workflow, so it can’t loop.</li>
            </ul>
          </div>
        </aside>
      </div>
    </div>
  );
}

// ---- history ------------------------------------------------------------------------------------------
const STATUS_WORDS = { done: ['check', 'Done'], failed: ['close', 'Didn’t finish'], waiting: ['clock', 'Waiting'], running: ['activity', 'Running'] };
function History({ id, onClose }) {
  const [d, setD] = useState(null);
  useEffect(() => { api(`/workflows/${id}`).then(setD).catch(() => setD({ runs: [] })); }, [id]);
  return (
    <Modal title={d?.workflow ? `${d.workflow.emoji || '⚡'} ${d.workflow.name}: history` : 'History'} onClose={onClose} wide>
      {!d ? <p role="status">Loading…</p> : !d.runs.length ? <p className="wf-muted">It hasn’t run yet. Runs show here with every step, as they happen.</p> : (
        <ol className="wf-runs">
          {d.runs.map((r) => {
            const [icon, word] = STATUS_WORDS[r.status] || ['activity', r.status];
            return (
              <li key={r.id} className={`wf-run is-${r.status}`}>
                <div className="wf-run-head"><span className="wf-run-state"><Icon name={icon} size={13} /> {word}</span><span>{r.cause}</span><time dateTime={r.created_at}>{timeAgo(r.created_at)}</time></div>
                <ul>{r.log.map((l, i) => <li key={i} className={l.ok ? '' : 'bad'}>{l.text}</li>)}</ul>
                {r.status === 'waiting' && r.resume_at && <p className="wf-muted">Carries on {new Date(r.resume_at).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}.</p>}
              </li>
            );
          })}
        </ol>
      )}
    </Modal>
  );
}

// ---- filling in a form ----------------------------------------------------------------------------------
export function WorkflowForm({ id, onDone }) {
  const { toast } = useStore();
  const [f, setF] = useState(null);
  const [answers, setAnswers] = useState({});
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api(`/workflow-forms/${id}`).then(setF).catch((e) => setF({ error: e.message })); }, [id]);
  if (!f) return <p role="status" className="wf-muted">Loading the form…</p>;
  if (f.error) return <div className="wf-formcard"><h2>Form not found</h2><p className="wf-muted">{f.error}</p><button className="btn" onClick={onDone}>Back</button></div>;
  if (sent) return <div className="wf-formcard wf-sent"><span className="wf-big-ico"><Icon name="check" size={26} /></span><h2>Thanks, it’s sent</h2><p className="wf-muted">The team has your answers.</p>
    <div className="wf-form-actions"><button className="btn" onClick={() => { setAnswers({}); setSent(false); }}>Send another</button><button className="btn primary" onClick={onDone}>Done</button></div></div>;
  const submit = async (e) => {
    e.preventDefault(); setBusy(true);
    try { await api(`/workflow-forms/${id}`, { method: 'POST', body: { answers } }); setSent(true); }
    catch (err) { toast(err.message, 'error'); if (err.data?.field) document.getElementById(`wff-${err.data.field}`)?.focus(); }
    finally { setBusy(false); }
  };
  return (
    <form className="wf-formcard" onSubmit={submit}>
      <span className="wf-form-emoji" aria-hidden="true">{f.emoji || '📝'}</span>
      <h2>{f.title}</h2>
      {f.intro && <p className="wf-muted">{f.intro}</p>}
      {!f.open && <p className="wf-problem">This form is closed for now.</p>}
      {f.fields.map((q) => (
        <label key={q.id} className="wf-field" htmlFor={`wff-${q.id}`}>
          <span className="wf-label">{q.label}{q.required && <span className="wf-req" aria-label="required"> *</span>}</span>
          {q.type === 'long' ? <textarea id={`wff-${q.id}`} className="textarea" rows={4} required={q.required} value={answers[q.id] || ''} onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })} />
            : q.type === 'choice' ? <select id={`wff-${q.id}`} className="select" required={q.required} value={answers[q.id] || ''} onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })}>
                <option value="">Choose…</option>{q.options.map((o) => <option key={o} value={o}>{o}</option>)}</select>
              : <input id={`wff-${q.id}`} className="input" type={q.type === 'date' ? 'date' : 'text'} required={q.required} value={answers[q.id] || ''} onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })} />}
        </label>
      ))}
      <div className="wf-form-actions"><button type="button" className="btn ghost" onClick={onDone}>Cancel</button><button className="btn primary" disabled={busy || !f.open}>{busy ? 'Sending…' : 'Send'}</button></div>
    </form>
  );
}

// ---- the page -------------------------------------------------------------------------------------------
function FlowSentence({ w }) {
  return (
    <div className="wf-card-flow">
      <p className="wf-chip-when">{w.summary.when}</p>
      {w.summary.then.length > 0 && <ol className="wf-card-steps">{w.summary.then.map((t, i) => <li key={i}>{t}</li>)}</ol>}
    </div>
  );
}

export default function Workflows() {
  const { route, setRoute, toast, users, projects, me, conversationList, loadConversations } = useStore();
  const [list, setList] = useState(null);
  const [canManage, setCanManage] = useState(false);
  const [editing, setEditing] = useState(null);
  const [history, setHistory] = useState(null);
  const load = useCallback(() => api('/workflows').then((d) => { setList(d.workflows); setCanManage(d.can_manage); }).catch((e) => { setList([]); toast(e.message, 'error'); }), [toast]);
  useEffect(() => { load(); loadConversations?.().catch?.(() => {}); }, [load]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const h = (e) => { if (['workflow:changed', 'workflow:run'].includes(e.detail?.type)) load(); };
    window.addEventListener('qc:team-event', h);
    return () => window.removeEventListener('qc:team-event', h);
  }, [load]);

  const people = useMemo(() => Object.values(users || {}).filter((u) => u.active !== false && u.active !== 0).sort((a, b) => a.name.localeCompare(b.name)), [users]);
  const everyone = (conversationList || []).find((c) => c.kind === 'team')?.id || null;
  const chats = useMemo(() => (conversationList || []).map((c) => [c.id, c.kind === 'team' ? (c.name || 'Everyone') : c.name || (c.member_ids || []).filter((id) => id !== me.id).map((id) => users[id]?.name).filter(Boolean).join(', ') || 'Chat']), [conversationList, users, me]);
  const data = { chats, people, projects: Object.values(projects || {}).filter((p) => !p.archived), ctx: { everyone, me: me.id } };
  const ideas = templates(data.ctx);

  if (route.form) return <div className="wf-page"><WorkflowForm id={route.form} onDone={() => setRoute({ view: 'workflows' })} /></div>;
  if (editing) return <div className="wf-page wide"><Builder initial={editing} data={data} onClose={() => { setEditing(null); load(); }} onSaved={() => load()} /></div>;

  const toggle = async (w) => {
    try { await api(`/workflows/${w.id}`, { method: 'PATCH', body: { enabled: !w.enabled } }); toast(w.enabled ? `“${w.name}” is off` : `“${w.name}” is on`, 'success'); load(); }
    catch (e) { toast(e.message, 'error'); if (!w.enabled) setEditing(w); }
  };
  const run = async (w) => {
    try { const r = await api(`/workflows/${w.id}/run`, { method: 'POST', body: {} }); toast(r.run.status === 'failed' ? `It stopped: ${r.run.log.at(-1)?.text || 'see history'}` : `Ran “${w.name}”`, r.run.status === 'failed' ? 'error' : 'success'); load(); }
    catch (e) { toast(e.message, 'error'); }
  };
  const remove = async (w) => {
    if (!window.confirm(`Delete “${w.name}”? Its history goes too.`)) return;
    try { await api(`/workflows/${w.id}`, { method: 'DELETE' }); load(); } catch (e) { toast(e.message, 'error'); }
  };
  const copyForm = (w) => { const url = `${location.origin}/app?form=${w.id}`; navigator.clipboard?.writeText(url).then(() => toast('Form link copied', 'success'), () => toast(url, 'info')); };

  return (
    <div className="wf-page">
      <GuideNudge id="workflows" />
      <section className="wf-hero">
        <OrbitBuddy kind="board" still className="folling-cameo" />
        <div>
          <h2>Let Agram do the routine steps</h2>
          <p>A workflow is a small rule: <b>when</b> something happens, Agram <b>does</b> the steps you choose. No code, and you can try it before it goes on.</p>
          <HowItWorksButton id="workflows" className="btn sm wf-guide-btn" />
        </div>
        <ol className="wf-how" aria-label="How a workflow works">
          <li><span className="wf-how-n">1</span><b>When</b><small>A task moves, someone posts, a form is sent, or it’s 9:30 on a weekday</small></li>
          <li><span className="wf-how-n">2</span><b>Check</b><small>Only if it matches what you chose, like “urgent” or “mentions help”</small></li>
          <li><span className="wf-how-n">3</span><b>Do</b><small>Post a message, notify people, create or change a task, wait</small></li>
        </ol>
      </section>

      {list && list.length > 0 && <section className="wf-section">
        <div className="wf-section-head"><h3>Your team’s workflows</h3>{canManage && <button className="btn primary sm" onClick={() => setEditing({})}><Icon name="plus" size={13} /> New workflow</button>}</div>
        <ul className="wf-cards">
          {list.map((w) => (
            <li key={w.id} className={`wf-card ${w.enabled ? 'on' : ''}`}>
              <div className="wf-card-top">
                <span className="wf-card-emoji" aria-hidden="true">{w.emoji || '⚡'}</span>
                <b className="wf-card-name">{w.name}</b>
                {canManage ? <button type="button" role="switch" aria-checked={w.enabled} aria-label={`${w.name}: ${w.enabled ? 'on' : 'off'}`} className={`wf-switch ${w.enabled ? 'on' : ''}`} onClick={() => toggle(w)}><span /></button>
                  : <span className={`wf-state ${w.enabled ? 'on' : ''}`}>{w.enabled ? 'On' : 'Off'}</span>}
              </div>
              <FlowSentence w={w} />
              <div className="wf-card-meta">
                {w.run_count ? <span>Ran {w.run_count === 1 ? 'once' : `${w.run_count} times`}{w.last_run_at ? `, last ${timeAgo(w.last_run_at)}` : ''}</span> : <span>Hasn’t run yet</span>}
                {w.last_status === 'failed' && <span className="wf-bad"><Icon name="flag" size={12} /> Last run didn’t finish</span>}
                {w.last_status === 'paused' && <span className="wf-bad">Resting: it ran a lot in the last hour</span>}
                {w.owner && !w.owner.active && <span className="wf-bad">Its maker left the team. Open it and save to take it over.</span>}
                {w.enabled && w.next_run_at && <span>Next: {new Date(w.next_run_at).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}</span>}
              </div>
              <div className="wf-card-actions">
                {w.trigger.type === 'manual' && w.enabled && <button className="btn primary sm" onClick={() => run(w)}><Icon name="play" size={12} /> Run</button>}
                {w.trigger.type === 'form' && w.enabled && <><button className="btn primary sm" onClick={() => setRoute({ view: 'workflows', form: w.id })}>Open form</button><button className="btn sm" onClick={() => copyForm(w)}><Icon name="link" size={12} /> Copy link</button></>}
                {canManage && <button className="btn sm" onClick={() => setEditing(w)}><Icon name="edit" size={12} /> Edit</button>}
                <button className="btn sm ghost" onClick={() => setHistory(w.id)}><Icon name="timeline" size={12} /> History</button>
                {canManage && <button className="btn sm ghost" aria-label={`Delete ${w.name}`} onClick={() => remove(w)}><Icon name="trash" size={12} /></button>}
              </div>
            </li>
          ))}
        </ul>
      </section>}

      {canManage ? <section className="wf-section">
        <div className="wf-section-head"><h3>{list?.length ? 'More ideas' : 'Start from an idea'}</h3>{!list?.length && <button className="btn primary sm" onClick={() => setEditing({})}><Icon name="plus" size={13} /> Start from scratch</button>}</div>
        <p className="wf-muted">Each idea opens ready to look over. Change anything, try it, then turn it on.</p>
        <ul className="wf-ideas">
          {ideas.map((t) => (
            <li key={t.key}>
              <button type="button" className="wf-idea" onClick={() => setEditing({ name: t.name, emoji: t.emoji, trigger: t.trigger, steps: t.steps, template: t.key })}>
                <span className="wf-idea-emoji" aria-hidden="true">{t.emoji}</span>
                <b>{t.name}</b>
                <small>{t.blurb}</small>
                <span className="wf-idea-trig"><Icon name={trigOf(t.trigger.type).icon} size={12} /> {trigOf(t.trigger.type).title}</span>
              </button>
            </li>
          ))}
        </ul>
      </section> : list && !list.length && <section className="wf-section wf-empty"><p>Your team has no workflows yet. Admins and managers can make them here.<GuideHint id="workflows" card={5} /></p></section>}
      {history && <History id={history} onClose={() => setHistory(null)} />}
    </div>
  );
}
