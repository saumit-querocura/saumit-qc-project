// Agram's own slash commands. Each one reads its words with parse.js, says in plain words what it will do (the live
// preview under the message box), and then does it through Agram's own API as the person who typed it, so the same
// permissions, notifications, live updates and audit apply as when they click through the app.
import { readArgs, readReminder, readPoll, whenLabel } from './parse.js';

export class CommandError extends Error {
  constructor(message, { usage = null, status = 400 } = {}) { super(message); this.usage = usage; this.status = status; }
}
const PRIORITY_LABEL = { urgent: 'Urgent', high: 'High priority', medium: 'Medium priority', low: 'Low priority' };
const STATUS_LABEL = { backlog: 'Backlog', todo: 'To do', in_progress: 'In progress', review: 'In review', done: 'Done' };
const first = (name) => String(name || 'Someone').split(' ')[0];
const names = (ids, ctx) => ids.map((id) => ctx.users.find((u) => u.id === id)?.name || 'Someone');
const list = (items) => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);
const quote = (s, n = 80) => `“${String(s).length > n ? String(s).slice(0, n - 1) + '…' : s}”`;
const args = (rest, ctx) => readArgs(rest, ctx);
const label = (when, ctx) => whenLabel(when, ctx);
/** The same, inside a sentence: "today at 5:00 PM", "on Friday", "on Mon 21 Dec at 9:00 AM". */
const phrase = (when, ctx) => {
  const l = whenLabel(when, ctx);
  if (!l) return '';
  const m = l.match(/^(.*?)(?: (\d{1,2}:\d\d [AP]M))?$/);
  const day = /^(Today|Tomorrow|Yesterday)$/.test(m[1]) ? m[1].toLowerCase() : `on ${m[1]}`;
  return m[2] ? `${day} at ${m[2]}` : day;
};

/** The problems that stop a command, in words, from what was read (unknown people or projects). */
function problemsOf(a) {
  const out = [];
  for (const w of a.unknownPeople) out.push(`Nobody here is called @${w}. Pick them from the list as you type @.`);
  if (a.unknownProject) out.push(`There is no project called #${a.unknownProject}.`);
  return out;
}

// ---- task cards ---------------------------------------------------------------------------------
export function taskCard(t, ctx) {
  const who = names(t.assignee_ids || [], ctx);
  const due = t.due_date ? label({ date: t.due_date, time: t.due_time || null }, ctx) : null;
  const project = t.project_id ? ctx.projects.find((p) => p.id === t.project_id)?.name : null;
  const done = t.status === 'done';
  return {
    kind: 'task', title: t.title, status: t.status, ref: { task_id: t.id },
    text: t.description ? String(t.description).slice(0, 280) : '',
    fields: [
      { label: 'Owner', value: who.length ? list(who) : 'Nobody yet' },
      ...(due ? [{ label: 'Due', value: due }] : []),
      ...(t.priority && t.priority !== 'medium' ? [{ label: 'Priority', value: PRIORITY_LABEL[t.priority] }] : []),
      ...(project ? [{ label: 'Project', value: project }] : []),
      { label: 'Status', value: STATUS_LABEL[t.status] || t.status },
    ],
    actions: [
      done ? { id: 'reopen', label: 'Reopen' } : { id: 'done', label: 'Mark done', style: 'primary' },
      ...(!done && !(t.assignee_ids || []).length ? [{ id: 'take', label: 'I’ll take it' }] : []),
      { id: 'open', label: 'Open task', link: `task:${t.id}` },
    ],
    source: { type: 'agram', command: 'task' },
  };
}

/** A task named by #id, or by a few words of its title among open tasks (yours first). */
async function findTask(a, ctx, verb) {
  if (a.taskId) {
    try { return await ctx.api('GET', `/tasks/${a.taskId}`); } catch { throw new CommandError(`There is no task #${a.taskId} that you can see.`); }
  }
  const words = a.text.replace(/^(?:task|the)\s+/i, '').trim();
  if (words.length < 2) throw new CommandError(`Which task? Add its number, like #42, or a few words of its title.`);
  const found = (await ctx.api('GET', `/tasks?q=${encodeURIComponent(words)}&include_done=${verb === 'reopen' ? '1' : '0'}&parent=any`)) || [];
  const mine = found.filter((t) => (t.assignee_ids || []).includes(ctx.meId));
  const pool = mine.length ? mine : found;
  if (pool.length === 1) return pool[0];
  if (!pool.length) throw new CommandError(`No open task matches ${quote(words)}.`);
  const err = new CommandError(`${pool.length} tasks match ${quote(words)}. Which one?`);
  err.card = { kind: 'list', title: `Which task did you mean?`, items: pool.slice(0, 6).map((t) => ({ title: `#${t.id} ${t.title}`, meta: STATUS_LABEL[t.status], actions: [{ id: 'fill', label: 'Choose', fill: ctx.refill(t.id) }] })), actions: [] };
  throw err;
}

// ---- the commands ---------------------------------------------------------------------------------
export const BUILTINS = [
  {
    name: 'task', aliases: ['t', 'todo'], group: 'Tasks', icon: 'checklist',
    summary: 'Create a task and share it here',
    usage: '/task what [@who] [when] [!priority] [#project]',
    examples: ['/task Send the proposal @ravi friday 5pm !high', '/task Book venue #offsite next week'],
    preview(rest, ctx) {
      const a = args(rest, ctx);
      const problems = problemsOf(a);
      if (!a.text) return { ready: false, summary: 'Type what needs doing, then add @who, when, !priority or #project.', problems };
      const bits = [a.people.length ? `for ${list(names(a.people, ctx))}` : 'with no owner yet', a.when && `due ${phrase(a.when, ctx)}`, a.priority && PRIORITY_LABEL[a.priority].toLowerCase(), a.projectId && `in ${ctx.projects.find((p) => p.id === a.projectId)?.name}`].filter(Boolean);
      return { ready: !problems.length, summary: `Creates ${quote(a.text)} ${bits.join(' · ')}. Everyone here sees the card.`, problems };
    },
    async run(rest, ctx) {
      const a = args(rest, ctx);
      const problems = problemsOf(a);
      if (problems.length) throw new CommandError(problems[0]);
      if (!a.text) throw new CommandError('Say what the task is, like /task Send the proposal @ravi friday.', { usage: this.usage });
      const t = await ctx.api('POST', '/tasks', {
        title: a.text.slice(0, 300), assignee_ids: a.people, priority: a.priority || 'medium', project_id: a.projectId,
        due_date: a.when?.date || null, due_time: a.when?.time || null, client_key: ctx.key ? `cmd:${ctx.key}` : undefined,
      });
      return { visibility: 'in_channel', text: `New task: ${t.title}`, card: taskCard(t, ctx) };
    },
  },
  {
    name: 'remind', aliases: ['reminder', 'r'], group: 'Tasks', icon: 'bell',
    summary: 'Remind yourself or a teammate',
    usage: '/remind me|@who to what when',
    examples: ['/remind me to call the bank in 2h', '/remind @ravi to send the deck tomorrow 10am', '/remind #42 friday 9am'],
    preview(rest, ctx) {
      const a = args(rest, ctx), r = readReminder(a.text);
      const problems = problemsOf(a);
      if (!a.when) return { ready: false, summary: 'Add when: “in 2h”, “tomorrow 9am”, “friday”.', problems };
      if (a.taskId) return { ready: !problems.length, summary: `Reminds you about task #${a.taskId} ${phrase(a.when, ctx)}. Only you are notified.`, problems };
      if (!r.text) return { ready: false, summary: 'Say what to be reminded about.', problems };
      const others = a.people.filter((id) => id !== ctx.meId);
      if (others.length) return { ready: !problems.length, summary: `Gives ${list(names(others, ctx))} a task ${quote(r.text)} due ${phrase(a.when, ctx)}, with an alert 5 minutes before.`, problems };
      return { ready: !problems.length, summary: `Reminds you ${phrase(a.when, ctx)}: ${quote(r.text)}. Only you see this.`, problems };
    },
    async run(rest, ctx) {
      const a = args(rest, ctx), r = readReminder(a.text);
      const problems = problemsOf(a);
      if (problems.length) throw new CommandError(problems[0]);
      if (!a.when) throw new CommandError('When should I remind you? Add “in 2h”, “tomorrow 9am” or a day.', { usage: this.usage });
      if (a.when.at < Date.now() - 60e3) throw new CommandError('That time has already passed.');
      const at = new Date(a.when.at).toISOString();
      if (a.taskId) {
        const t = await findTask(a, ctx);
        await ctx.api('POST', '/reminders', { task_id: t.id, remind_at: at, note: r.text.slice(0, 200) });
        return { visibility: 'ephemeral', text: `I’ll remind you about ${quote(t.title)} ${phrase(a.when, ctx)}.`, card: null };
      }
      if (!r.text) throw new CommandError('What should the reminder say?', { usage: this.usage });
      const others = a.people.filter((id) => id !== ctx.meId);
      if (others.length) {
        const t = await ctx.api('POST', '/tasks', { title: capitalise(r.text).slice(0, 300), assignee_ids: others, due_date: a.when.date, due_time: a.when.time || '09:00', due_reminders: [5], client_key: ctx.key ? `cmd:${ctx.key}` : undefined });
        return { visibility: 'ephemeral', text: `${list(names(others, ctx).map(first))} will be reminded ${phrase({ ...a.when, time: a.when.time || '09:00' }, ctx)}: ${quote(t.title)}.`, card: taskCard(t, ctx) };
      }
      const t = await ctx.api('POST', '/tasks', { title: capitalise(r.text).slice(0, 300), assignee_ids: [ctx.meId], due_date: a.when.date, due_time: a.when.time, client_key: ctx.key ? `cmd:${ctx.key}` : undefined });
      await ctx.api('POST', '/reminders', { task_id: t.id, remind_at: at, note: '' });
      return { visibility: 'ephemeral', text: `Got it. I’ll remind you ${phrase(a.when, ctx)}: ${quote(t.title)}.`, card: { ...taskCard(t, ctx), actions: [{ id: 'open', label: 'Open task', link: `task:${t.id}` }] } };
    },
  },
  {
    name: 'done', aliases: ['complete', 'finish', 'close'], group: 'Tasks', icon: 'check',
    summary: 'Mark a task done',
    usage: '/done #task or a few words of its title',
    examples: ['/done #42', '/done proposal'],
    preview(rest, ctx) {
      const a = args(rest, ctx);
      if (a.taskId) return { ready: true, summary: `Marks task #${a.taskId} done.` };
      return a.text.length >= 2 ? { ready: true, summary: `Marks your open task matching ${quote(a.text)} done.` } : { ready: false, summary: 'Add the task’s number, like #42, or words from its title.' };
    },
    async run(rest, ctx) {
      const t = await findTask(args(rest, ctx), ctx, 'done');
      if (t.status === 'done') return { visibility: 'ephemeral', text: `${quote(t.title)} was already done.`, card: null };
      const fresh = await ctx.api('PATCH', `/tasks/${t.id}`, { status: 'done' });
      return { visibility: 'ephemeral', text: `Done: ${quote(fresh.title)}. Nice work.`, card: null, effect: 'confetti' };
    },
  },
  {
    name: 'assign', aliases: ['give'], group: 'Tasks', icon: 'user',
    summary: 'Give a task to someone',
    usage: '/assign #task @who',
    examples: ['/assign #42 @meera'],
    preview(rest, ctx) {
      const a = args(rest, ctx);
      const problems = problemsOf(a);
      if (!a.people.length) return { ready: false, summary: 'Add who should own it with @name.', problems };
      return { ready: !problems.length && (!!a.taskId || a.text.length >= 2), summary: `Gives ${a.taskId ? `task #${a.taskId}` : quote(a.text || '…')} to ${list(names(a.people, ctx))}. They are notified.`, problems };
    },
    async run(rest, ctx) {
      const a = args(rest, ctx);
      const problems = problemsOf(a);
      if (problems.length) throw new CommandError(problems[0]);
      if (!a.people.length) throw new CommandError('Who should own it? Add @name.', { usage: this.usage });
      const t = await findTask(a, ctx, 'assign');
      const fresh = await ctx.api('PATCH', `/tasks/${t.id}`, { assignee_ids: [...new Set([...(t.assignee_ids || []), ...a.people])] });
      return { visibility: 'ephemeral', text: `${list(names(a.people, ctx).map(first))} now ${a.people.length === 1 ? 'owns' : 'own'} ${quote(fresh.title)}.`, card: null };
    },
  },
  {
    name: 'due', aliases: ['deadline'], group: 'Tasks', icon: 'calendar',
    summary: 'Set when a task is due',
    usage: '/due #task when',
    examples: ['/due #42 friday 5pm'],
    preview(rest, ctx) {
      const a = args(rest, ctx);
      if (!a.when) return { ready: false, summary: 'Add when it is due, like “friday 5pm”.' };
      return { ready: !!a.taskId || a.text.length >= 2, summary: `Sets ${a.taskId ? `task #${a.taskId}` : quote(a.text || '…')} due ${phrase(a.when, ctx)}.` };
    },
    async run(rest, ctx) {
      const a = args(rest, ctx);
      if (!a.when) throw new CommandError('When is it due? Add a day or time.', { usage: this.usage });
      const t = await findTask(a, ctx, 'due');
      await ctx.api('PATCH', `/tasks/${t.id}`, { due_date: a.when.date, due_time: a.when.time || null });
      return { visibility: 'ephemeral', text: `${quote(t.title)} is now due ${phrase(a.when, ctx)}.`, card: null };
    },
  },
  {
    name: 'mytasks', aliases: ['tasks', 'today', 'agenda'], group: 'Tasks', icon: 'list',
    summary: 'See your open tasks, and tick them off here',
    usage: '/mytasks',
    examples: ['/mytasks'],
    preview: () => ({ ready: true, summary: 'Shows your overdue, due-today and next tasks. Only you see this.' }),
    async run(_rest, ctx) {
      const today = ctx.today;
      const mine = ((await ctx.api('GET', '/tasks?mine=1&include_done=0&parent=any')) || []).filter((t) => t.status !== 'done');
      const rank = (t) => (t.due_date && t.due_date < today ? 0 : t.due_date === today ? 1 : t.status === 'in_progress' ? 2 : t.due_date ? 3 : 4);
      mine.sort((x, y) => rank(x) - rank(y) || (x.due_date || '9').localeCompare(y.due_date || '9') || x.id - y.id);
      if (!mine.length) return { visibility: 'ephemeral', text: 'You have no open tasks. Enjoy the calm.', card: null };
      const overdue = mine.filter((t) => t.due_date && t.due_date < today).length, dueToday = mine.filter((t) => t.due_date === today).length;
      return {
        visibility: 'ephemeral', text: `${mine.length} open task${mine.length === 1 ? '' : 's'}`,
        card: {
          kind: 'list', title: `Your open tasks (${mine.length})`,
          text: [overdue && `${overdue} overdue`, dueToday && `${dueToday} due today`].filter(Boolean).join(' · '),
          items: mine.slice(0, 8).map((t) => ({
            title: t.title, ref: { task_id: t.id },
            meta: [t.due_date && (t.due_date < today ? `Overdue (${label({ date: t.due_date, time: t.due_time }, ctx)})` : `Due ${label({ date: t.due_date, time: t.due_time }, ctx)}`), STATUS_LABEL[t.status], t.priority === 'urgent' ? 'Urgent' : null].filter(Boolean).join(' · '),
            actions: [{ id: 'task_done', label: 'Done', value: String(t.id), style: 'primary' }, { id: 'plan_today', label: 'Plan today', value: String(t.id) }, { id: 'open', label: 'Open', link: `task:${t.id}` }],
          })),
          footer: mine.length > 8 ? `${mine.length - 8} more in My tasks` : '',
          actions: [],
        },
      };
    },
  },
  {
    name: 'plan', aliases: ['myday'], group: 'Tasks', icon: 'sun',
    summary: 'Add a task to your plan for today',
    usage: '/plan #task',
    examples: ['/plan #42'],
    preview(rest, ctx) {
      const a = args(rest, ctx);
      return a.taskId || a.text.length >= 2 ? { ready: true, summary: `Adds ${a.taskId ? `task #${a.taskId}` : quote(a.text)} to My Day ${a.when ? phrase(a.when, ctx) : 'today'}.` } : { ready: false, summary: 'Add the task’s number, like #42, or words from its title.' };
    },
    async run(rest, ctx) {
      const a = args(rest, ctx);
      const t = await findTask(a, ctx, 'plan');
      const day = a.when?.date || ctx.today;
      await ctx.api('POST', '/my-day', { day, task_id: t.id });
      return { visibility: 'ephemeral', text: `Added ${quote(t.title)} to My Day ${phrase({ date: day }, ctx)}.`, card: null };
    },
  },
  {
    name: 'poll', aliases: ['vote', 'survey'], group: 'Chat', icon: 'poll',
    summary: 'Ask the chat a quick question',
    usage: '/poll "Question?" option, option, … [--multi]',
    examples: ['/poll "Lunch on Friday?" Dosa, Pizza, Thali', '/poll Where should the offsite be? Goa | Ooty | Coorg --multi'],
    preview(rest) {
      const p = readPoll(rest);
      if (!p.question) return { ready: false, summary: 'Write the question, then the choices separated by commas.' };
      if (p.options.length < 2) return { ready: false, summary: `Asks ${quote(p.question)}. Add at least two choices, separated by commas.` };
      if (p.options.length > 10) return { ready: false, summary: 'A poll can have up to 10 choices.' };
      return { ready: true, summary: `Asks ${quote(p.question)} with ${p.options.length} choices${p.multi ? ', more than one allowed' : ''}. Everyone here can vote.` };
    },
    async run(rest, ctx) {
      const p = readPoll(rest);
      if (!p.question || p.options.length < 2) throw new CommandError('A poll needs a question and at least two choices.', { usage: this.usage });
      if (p.options.length > 10) throw new CommandError('A poll can have up to 10 choices.');
      return {
        visibility: 'in_channel', text: `Poll: ${p.question}`,
        card: { kind: 'poll', title: p.question, poll: { options: p.options.map((label) => ({ label, votes: [] })), multi: p.multi, closed: false, by: ctx.meId }, actions: [], source: { type: 'agram', command: 'poll' } },
      };
    },
  },
  {
    name: 'event', aliases: ['meet', 'meeting'], group: 'Calendar', icon: 'calendar',
    summary: 'Put an event on the calendar and invite people',
    usage: '/event what when [for 30m] [@who]',
    examples: ['/event Design review tomorrow 3pm for 45m @meera @ravi', '/event Team lunch friday 1pm'],
    preview(rest, ctx) {
      const a = args(rest, ctx);
      const problems = problemsOf(a);
      if (!a.text) return { ready: false, summary: 'Write what the event is, then when.', problems };
      if (!a.when?.time) return { ready: false, summary: `${quote(a.text)}: add a start time, like “tomorrow 3pm”.`, problems };
      const who = a.people.length ? names(a.people, ctx) : ctx.conversation.kind === 'team' ? [] : names(ctx.memberIds.filter((id) => id !== ctx.meId), ctx);
      return { ready: !problems.length, summary: `Adds ${quote(a.text)} ${phrase(a.when, ctx)} for ${a.minutes || 30} min${who.length ? `, inviting ${list(who.map(first))}` : ''}.`, problems };
    },
    async run(rest, ctx) {
      const a = args(rest, ctx);
      const problems = problemsOf(a);
      if (problems.length) throw new CommandError(problems[0]);
      if (!a.text || !a.when?.time) throw new CommandError('An event needs a title and a start time, like /event Review tomorrow 3pm.', { usage: this.usage });
      const end = ctx.wallAfter(a.when.at, a.minutes || 30);
      const invite = a.people.length ? a.people : ctx.conversation.kind === 'team' ? [] : ctx.memberIds.filter((id) => id !== ctx.meId);
      const e = await ctx.api('POST', '/events', { title: capitalise(a.text).slice(0, 200), starts_at: `${a.when.date}T${a.when.time}`, ends_at: end, attendee_ids: invite, reminder_minutes: [15] });
      return { visibility: 'in_channel', text: `Event: ${e.title}, ${label(a.when, ctx)}`, card: eventCard(e, ctx) };
    },
  },
  {
    name: 'note', aliases: ['page', 'doc'], group: 'Notebooks', icon: 'notebook',
    summary: 'Start a notebook page',
    usage: '/note title [first line…]',
    examples: ['/note Offsite ideas', '/note Retro notes: what went well'],
    preview(rest) {
      const t = splitNote(rest);
      return t.title ? { ready: true, summary: `Starts a page ${quote(t.title)} in your notebook “Notes from chat”. Only you can see it until you share it.` } : { ready: false, summary: 'Give the page a title.' };
    },
    async run(rest, ctx) {
      const { title, body } = splitNote(rest);
      if (!title) throw new CommandError('Give the page a title, like /note Offsite ideas.', { usage: this.usage });
      const page = await ctx.notePage(title, body);
      return { visibility: 'ephemeral', text: `Started ${quote(title)}.`, card: { kind: 'note', title, text: body ? body.slice(0, 280) : 'In your notebook “Notes from chat”.', fields: [], actions: [{ id: 'open', label: 'Open page', link: `page:${page.id}`, style: 'primary' }] } };
    },
  },
  {
    name: 'standup', aliases: ['update'], group: 'Tasks', icon: 'sun',
    summary: 'Draft your standup from your tasks',
    usage: '/standup',
    examples: ['/standup'],
    preview: () => ({ ready: true, summary: 'Drafts what you did, what’s next and what’s blocked. Only you see it until you post it.' }),
    async run(_rest, ctx) {
      const s = await ctx.api('GET', '/digest/standup');
      return { visibility: 'ephemeral', text: 'Your standup draft', card: { kind: 'standup', title: 'Your standup draft', text: String(s.text || '').split('\n').slice(1).join('\n').trim(), fields: [], actions: [{ id: 'post_standup', label: 'Post to this chat', style: 'primary' }] } };
    },
  },
  {
    name: 'search', aliases: ['find', 's'], group: 'Chat', icon: 'search',
    summary: 'Find tasks, messages, pages and people',
    usage: '/search words',
    examples: ['/search invoice'],
    preview(rest) { return rest.trim().length >= 2 ? { ready: true, summary: `Searches everything you can see for ${quote(rest.trim())}. Only you see the results.` } : { ready: false, summary: 'Type at least two letters.' }; },
    async run(rest, ctx) {
      const q = rest.trim();
      if (q.length < 2) throw new CommandError('Type at least two letters to search.');
      const r = await ctx.api('GET', `/search?q=${encodeURIComponent(q)}`);
      const items = [
        ...(r.tasks || []).slice(0, 4).map((t) => ({ title: `#${t.id} ${t.title}`, meta: `Task · ${STATUS_LABEL[t.status]}`, actions: [{ id: 'open', label: 'Open', link: `task:${t.id}` }] })),
        ...(r.pages || []).slice(0, 3).map((p) => ({ title: p.title || 'Untitled page', meta: 'Page', actions: [{ id: 'open', label: 'Open', link: `page:${p.id}` }] })),
        ...(r.messages || []).slice(0, 3).map((m) => ({ title: String(m.body || '').replace(/@\[([^\]]+)\]\(\d+\)/g, '@$1').slice(0, 120), meta: `Message from ${first(ctx.users.find((u) => u.id === m.user_id)?.name)}`, actions: [{ id: 'open', label: 'Go to chat', link: `chat:${m.conversation_id}` }] })),
        ...(r.people || []).slice(0, 3).map((p) => ({ title: p.name, meta: p.title || 'Teammate', actions: [] })),
      ];
      if (!items.length) return { visibility: 'ephemeral', text: `Nothing matches ${quote(q)}.`, card: null };
      return { visibility: 'ephemeral', text: `Results for ${quote(q)}`, card: { kind: 'list', title: `Results for ${quote(q)}`, items, actions: [] } };
    },
  },
  {
    name: 'shrug', group: 'Chat', icon: 'smile', summary: 'Send a message with ¯\\_(ツ)_/¯', usage: '/shrug [message]', examples: ['/shrug no idea'],
    preview: (rest) => ({ ready: true, summary: `Sends “${rest ? `${rest} ` : ''}¯\\_(ツ)_/¯”.` }),
    run: async (rest) => ({ visibility: 'in_channel', text: `${rest ? `${rest} ` : ''}¯\\_(ツ)_/¯`, plain: true }),
  },
  {
    name: 'me', group: 'Chat', icon: 'smile', summary: 'Say what you are doing, in the third person', usage: '/me action', examples: ['/me is grabbing chai'],
    preview: (rest, ctx) => (rest ? { ready: true, summary: `Sends “${first(ctx.userName)} ${rest}” as an action.` } : { ready: false, summary: 'Say what you are doing.' }),
    run: async (rest, ctx) => { if (!rest) throw new CommandError('Say what you are doing, like /me is grabbing chai.'); return { visibility: 'in_channel', text: `${first(ctx.userName)} ${rest}`, plain: true, emote: true }; },
  },
  { name: 'call', aliases: ['voice'], group: 'Calls', icon: 'phone', summary: 'Start a voice call with this chat', usage: '/call', examples: ['/call'], client: true },
  { name: 'video', aliases: ['vc'], group: 'Calls', icon: 'video', summary: 'Start a video call with this chat', usage: '/video', examples: ['/video'], client: true },
  { name: 'help', aliases: ['commands', 'h'], group: 'Help', icon: 'help', summary: 'See every command you can use here', usage: '/help [command]', examples: ['/help', '/help remind'], help: true },
];

export function eventCard(e, ctx) {
  const going = (e.attendee_statuses || []).filter((s) => s.status === 'accepted').length;
  const declined = (e.attendee_statuses || []).filter((s) => s.status === 'declined').length;
  const invited = (e.attendee_ids || []).length;
  const [date, time] = String(e.starts_at).split('T');
  const minutes = Math.round((ctx.instantOf(e.ends_at) - ctx.instantOf(e.starts_at)) / 60e3);
  return {
    kind: 'event', title: e.title, ref: { event_id: e.id },
    fields: [
      { label: 'When', value: `${whenLabel({ date, time }, ctx)} · ${minutes >= 60 ? `${+(minutes / 60).toFixed(1)} h` : `${minutes} min`}` },
      ...(e.location ? [{ label: 'Where', value: e.location }] : []),
      { label: 'Invited', value: invited ? `${list(names(e.attendee_ids, ctx).map(first))}` : 'Nobody yet' },
      ...(invited ? [{ label: 'Replies', value: `${going} going · ${declined} can’t make it · ${invited - going - declined} not yet` }] : []),
    ],
    state: { attendee_ids: e.attendee_ids || [], responses: Object.fromEntries((e.attendee_statuses || []).map((r) => [r.user_id, r.status])) },
    actions: [
      ...(invited ? [{ id: 'rsvp_yes', label: 'Going', style: 'primary' }, { id: 'rsvp_no', label: 'Can’t make it' }] : []),
      { id: 'open', label: 'Open event', link: `event:${e.id}` },
    ],
    source: { type: 'agram', command: 'event' },
  };
}

function splitNote(rest) {
  const s = String(rest || '').trim();
  const m = /^([^:\n]{1,150})(?::\s*|\n)([\s\S]*)$/.exec(s);
  return m ? { title: m[1].trim(), body: m[2].trim() } : { title: s.slice(0, 150), body: '' };
}
const capitalise = (s) => (s ? s[0].toLocaleUpperCase() + s.slice(1) : s);

export const builtinByName = new Map();
for (const c of BUILTINS) for (const n of [c.name, ...(c.aliases || [])]) builtinByName.set(n, c);
