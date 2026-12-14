// Agram's MCP server (Model Context Protocol, Streamable HTTP at /mcp). It lets a person's AI assistant read and work
// in Agram for them: find and update tasks, catch up on chats, write notebook pages, plan the day. Every tool calls
// Agram's own API with the person's token, so the assistant has exactly their permissions, the same checks run,
// teammates see changes live, and each change is recorded in the team's audit log as made through the app.
import { z } from 'zod';
// The MCP SDK loads on the first assistant request, so it never slows down server start
let sdk = null;
const loadSdk = async () => (sdk ||= Promise.all([import('@modelcontextprotocol/sdk/server/mcp.js'), import('@modelcontextprotocol/sdk/server/streamableHttp.js')])
  .then(([m, t]) => ({ McpServer: m.McpServer, StreamableHTTPServerTransport: t.StreamableHTTPServerTransport })));
import { verifyApiToken, hasScope } from './tokens.js';
import { baseUrl } from './oauth.js';
import { accounts } from '../db.js';

const VERSION = '1.0.0';
const INSTRUCTIONS = `Agram is a team work app: tasks with owners and deadlines, team chat, notebooks (shared notes) and events.
You act as the signed-in person, with their permissions. Prefer reading before writing. When the person is in several teams,
call list_teams first and pass team_id. Dates are YYYY-MM-DD and times HH:MM in the team's time zone. Confirm before
making changes that affect other people (assigning work, messaging a chat) unless the person clearly asked for it.`;

// ---- small helpers ------------------------------------------------------------------------------
const text = (value) => ({ content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 1) }] });
const fail = (message) => ({ content: [{ type: 'text', text: message }], isError: true });
const clip = (s, n = 600) => (s && String(s).length > n ? String(s).slice(0, n) + '…' : s ?? null);
const today = () => new Date().toISOString().slice(0, 10);

function taskBrief(t) {
  if (!t) return null;
  return { id: t.id, title: t.title, status: t.status, priority: t.priority, start_date: t.start_date || null, due_date: t.due_date || null,
    due_time: t.due_time || null, project_id: t.project_id || null, assignee_ids: t.assignee_ids || [], progress: t.progress ?? null,
    description: clip(t.description, 400), archived: !!t.archived_at };
}

/** Plain text of a notebook page (TipTap JSON) as light Markdown, so an assistant can read it. */
export function docToMarkdown(node, depth = 0) {
  if (!node) return '';
  const kids = (n) => (n.content || []).map((c) => docToMarkdown(c, depth)).join('');
  const inline = (n) => (n.content || []).map((c) => (c.type === 'text' ? c.text : c.type === 'hardBreak' ? '\n' : c.type === 'mention' ? `@${c.attrs?.label || c.attrs?.id}` : inline(c))).join('');
  switch (node.type) {
    case 'doc': return (node.content || []).map((c) => docToMarkdown(c, depth)).join('\n').replace(/\n{3,}/g, '\n\n').trim();
    case 'heading': return `${'#'.repeat(node.attrs?.level || 2)} ${inline(node)}\n`;
    case 'paragraph': return `${inline(node)}\n`;
    case 'bulletList': return (node.content || []).map((li) => `${'  '.repeat(depth)}- ${docToMarkdown({ type: 'doc', content: li.content }, depth + 1)}\n`).join('');
    case 'orderedList': return (node.content || []).map((li, i) => `${'  '.repeat(depth)}${i + 1}. ${docToMarkdown({ type: 'doc', content: li.content }, depth + 1)}\n`).join('');
    case 'taskList': return (node.content || []).map((li) => `${'  '.repeat(depth)}- [${li.attrs?.checked ? 'x' : ' '}] ${docToMarkdown({ type: 'doc', content: li.content }, depth + 1)}\n`).join('');
    case 'blockquote': case 'callout': return kids(node).split('\n').filter(Boolean).map((l) => `> ${l}`).join('\n') + '\n';
    case 'codeBlock': return '```\n' + inline(node) + '\n```\n';
    case 'horizontalRule': return '---\n';
    case 'table': return (node.content || []).map((row) => '| ' + (row.content || []).map((cell) => docToMarkdown({ type: 'doc', content: cell.content }).replace(/\n/g, ' ')).join(' | ') + ' |').join('\n') + '\n';
    default: return node.content ? kids(node) : node.text || '';
  }
}

/** Light Markdown (headings, lists, checkboxes, quotes, paragraphs) to a notebook page document. */
export function markdownToDoc(md) {
  const t = (s) => (s ? [{ type: 'text', text: s }] : undefined);
  const para = (s) => ({ type: 'paragraph', ...(s ? { content: t(s) } : {}) });
  const blocks = [];
  let list = null;
  const flush = () => { if (list) { blocks.push(list); list = null; } };
  for (const raw of String(md || '').replace(/\r/g, '').split('\n')) {
    const line = raw.replace(/\s+$/, '');
    let m;
    if (!line.trim()) { flush(); continue; }
    if ((m = line.match(/^(#{1,3})\s+(.*)$/))) { flush(); blocks.push({ type: 'heading', attrs: { level: m[1].length }, content: t(m[2]) }); continue; }
    if ((m = line.match(/^\s*[-*]\s+\[( |x|X)\]\s+(.*)$/))) {
      if (list?.type !== 'taskList') { flush(); list = { type: 'taskList', content: [] }; }
      list.content.push({ type: 'taskItem', attrs: { checked: m[1].toLowerCase() === 'x' }, content: [para(m[2])] }); continue;
    }
    if ((m = line.match(/^\s*[-*•]\s+(.*)$/))) {
      if (list?.type !== 'bulletList') { flush(); list = { type: 'bulletList', content: [] }; }
      list.content.push({ type: 'listItem', content: [para(m[1])] }); continue;
    }
    if ((m = line.match(/^\s*\d+[.)]\s+(.*)$/))) {
      if (list?.type !== 'orderedList') { flush(); list = { type: 'orderedList', content: [] }; }
      list.content.push({ type: 'listItem', content: [para(m[1])] }); continue;
    }
    if ((m = line.match(/^>\s?(.*)$/))) { flush(); blocks.push({ type: 'blockquote', content: [para(m[1])] }); continue; }
    if (/^-{3,}$/.test(line)) { flush(); blocks.push({ type: 'horizontalRule' }); continue; }
    flush(); blocks.push(para(line));
  }
  flush();
  return { type: 'doc', content: blocks.length ? blocks : [para('')] };
}

/** Calls Agram's own API as the person (same checks, notifications and live updates as the app). */
function apiClient(req, token, account, tokenRow) {
  const port = req.socket?.localPort || process.env.PORT || 4300;
  const teamsOf = () => accounts.prepare("SELECT t.id, t.name, t.kind FROM memberships m JOIN teams t ON t.id = m.team_id WHERE m.user_id = ? AND (t.kind = 'team' OR t.created_by = m.user_id) ORDER BY t.name").all(account.id);
  const pickTeam = (teamId) => {
    if (tokenRow.team_id) return tokenRow.team_id;
    if (teamId) return Number(teamId);
    const teams = teamsOf();
    if (teams.length === 1) return teams[0].id;
    throw new Error(`You are in ${teams.length} teams. Call list_teams and pass team_id.`);
  };
  const call = async (method, path, { body, query, teamId } = {}) => {
    const url = new URL(`http://127.0.0.1:${port}/api${path}`);
    for (const [k, v] of Object.entries(query || {})) if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
    const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json', 'X-Agram-Via': 'mcp' };
    if (path !== '/teams') headers['X-Team'] = String(pickTeam(teamId));
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const r = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(20000) });
    const data = await r.json().catch(() => null);
    if (!r.ok) throw new Error(data?.error || `Agram answered ${r.status}`);
    return data;
  };
  return { call, teamsOf, pickTeam, meId: account.id };
}

const teamArg = { team_id: z.number().int().optional().describe('Team to work in (from list_teams). Optional when you are in one team.') };
const RO = { readOnlyHint: true, openWorldHint: false };
const RW = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };

/** Build the tool set for one request (write tools only for tokens that may write). */
export function buildServer({ api, canWrite, McpServer }) {
  const server = new McpServer({ name: 'agram', version: VERSION, title: 'Agram' }, { instructions: INSTRUCTIONS });
  const tool = (name, description, schema, annotations, run) => server.registerTool(name, { description, inputSchema: schema, annotations }, async (args) => {
    try { return text(await run(args || {})); } catch (e) { return fail(e.message || 'Something went wrong'); }
  });

  tool('list_teams', 'List the Agram teams (workspaces) you belong to.', {}, RO, async () => api.teamsOf());

  tool('who_am_i', 'Your name, and the people and projects in a team (use their ids when assigning work).', teamArg, RO, async ({ team_id }) => {
    const b = await api.call('GET', '/bootstrap', { teamId: team_id });
    return { me: { id: b.me?.id, name: b.me?.name, role: b.me?.role }, team: { id: b.team?.id, name: b.team?.name, timezone: b.team?.timezone },
      people: (b.users || []).filter((u) => u.active !== false).map((u) => ({ id: u.id, name: u.name, title: u.title || null, role: u.role })),
      projects: (b.projects || []).map((p) => ({ id: p.id, name: p.name })) };
  });

  tool('my_day', 'What you have planned for a day, plus tasks of yours that are due or overdue.', { ...teamArg, day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('YYYY-MM-DD, default today') }, RO, async ({ team_id, day }) => {
    const d = day || today();
    const [plan, mine] = await Promise.all([api.call('GET', '/my-day', { teamId: team_id, query: { day: d } }), api.call('GET', '/tasks', { teamId: team_id, query: { mine: 1, due_to: d } })]);
    return { day: d, planned: (plan.items || []).map((i) => taskBrief(i.task || i)), due_or_overdue: (mine || []).filter((t) => t.status !== 'done').map(taskBrief) };
  });

  tool('list_tasks', 'Find tasks. Filter by yours, status, project, due dates or text.', {
    ...teamArg,
    mine: z.boolean().optional().describe('Only tasks assigned to you'),
    status: z.enum(['backlog', 'todo', 'in_progress', 'review', 'done']).optional(),
    project_id: z.number().int().optional(),
    assignee_id: z.number().int().optional(),
    due_from: z.string().optional().describe('YYYY-MM-DD'),
    due_to: z.string().optional().describe('YYYY-MM-DD'),
    text: z.string().optional().describe('Words in the title or description'),
    include_done: z.boolean().optional(),
    limit: z.number().int().min(1).max(200).optional(),
  }, RO, async (a) => {
    const list = await api.call('GET', '/tasks', { teamId: a.team_id, query: { mine: a.mine ? 1 : undefined, status: a.status, project: a.project_id, assignee: a.assignee_id, due_from: a.due_from, due_to: a.due_to, q: a.text, include_done: a.include_done ? 1 : undefined } });
    return (list || []).slice(0, a.limit || 50).map(taskBrief);
  });

  tool('get_task', 'Everything about one task: details, checklist, comments and activity.', { ...teamArg, task_id: z.number().int() }, RO, async ({ team_id, task_id }) => {
    const t = await api.call('GET', `/tasks/${task_id}`, { teamId: team_id });
    return { ...taskBrief(t), description: t.description || null,
      checklist: (t.checklist || t.checklist_items || []).map((c) => ({ id: c.id, text: c.text, done: !!c.done })),
      comments: (t.comments || []).slice(-30).map((c) => ({ id: c.id, by: c.user_name || c.author_name || c.user_id, at: c.created_at, text: clip(c.body, 800) })) };
  });

  tool('search', 'Search tasks, messages, notebook pages, files, people and projects at once.', { ...teamArg, query: z.string().min(2) }, RO, async ({ team_id, query }) => {
    const r = await api.call('GET', '/search', { teamId: team_id, query: { q: query } });
    return { tasks: (r.tasks || []).map(taskBrief), messages: (r.messages || []).map((m) => ({ id: m.id, conversation_id: m.conversation_id, from: m.user_name || m.user_id, at: m.created_at, text: clip(m.body, 300) })),
      pages: (r.pages || []).map((p) => ({ id: p.id, notebook_id: p.notebook_id, title: p.title })), people: (r.people || []).map((p) => ({ id: p.id, name: p.name })),
      projects: (r.projects || []).map((p) => ({ id: p.id, name: p.name })), files: (r.files || []).map((f) => ({ id: f.id, name: f.name || f.filename, task_id: f.task_id || null })) };
  });

  tool('list_conversations', 'Your chats: team chat, groups and direct messages, newest first.', teamArg, RO, async ({ team_id }) => {
    const list = await api.call('GET', '/conversations', { teamId: team_id });
    return (list || []).map((c) => ({ id: c.id, kind: c.kind, name: c.name || c.title || null, unread: c.unread ?? 0, last_message_at: c.last_message_at || null }));
  });

  tool('read_messages', 'Recent messages in a chat (use list_conversations for ids).', { ...teamArg, conversation_id: z.number().int(), limit: z.number().int().min(1).max(200).optional() }, RO, async ({ team_id, conversation_id, limit }) => {
    const r = await api.call('GET', `/conversations/${conversation_id}/messages`, { teamId: team_id });
    const list = Array.isArray(r) ? r : r?.messages || [];
    return list.slice(-(limit || 40)).map((m) => ({ id: m.id, from: m.user_name || m.author_name || m.user_id, at: m.created_at, text: clip(m.body, 1500), kind: m.kind }));
  });

  tool('list_notebooks', 'Notebooks you can open, with their pages.', teamArg, RO, async ({ team_id }) => {
    const list = await api.call('GET', '/notebooks', { teamId: team_id });
    return (Array.isArray(list) ? list : list?.notebooks || []).map((n) => ({ id: n.id, name: n.name || n.title, access: n.access || n.visibility || null, can_edit: n.can_edit ?? null }));
  });

  tool('read_notebook', 'The pages in one notebook.', { ...teamArg, notebook_id: z.number().int() }, RO, async ({ team_id, notebook_id }) => {
    const n = await api.call('GET', `/notebooks/${notebook_id}`, { teamId: team_id });
    return { id: n.id, name: n.name || n.title, can_edit: n.can_edit ?? null, pages: (n.pages || []).map((p) => ({ id: p.id, title: p.title, parent_id: p.parent_id || null, locked: !!p.locked })) };
  });

  tool('read_page', 'Read a notebook page as Markdown. Locked pages are encrypted and cannot be read.', { ...teamArg, page_id: z.number().int() }, RO, async ({ team_id, page_id }) => {
    const p = await api.call('GET', `/pages/${page_id}`, { teamId: team_id });
    if (p.locked) return { id: p.id, title: p.title, locked: true, note: 'This page is locked with a passphrase. Only people with the passphrase can read it in Agram.' };
    const doc = typeof p.content === 'string' ? JSON.parse(p.content) : p.content;
    return { id: p.id, notebook_id: p.notebook_id, title: p.title, version: p.version, markdown: docToMarkdown(doc) };
  });

  tool('list_events', 'Calendar events between two dates.', { ...teamArg, from: z.string().describe('YYYY-MM-DD'), to: z.string().describe('YYYY-MM-DD') }, RO, async ({ team_id, from, to }) => {
    const list = await api.call('GET', '/events', { teamId: team_id, query: { from: `${from}T00:00`, to: `${to}T23:59` } });
    return (Array.isArray(list) ? list : list?.events || []).map((e) => ({ id: e.id, title: e.title, starts_at: e.starts_at, ends_at: e.ends_at, location: e.location || null, attendee_ids: e.attendee_ids || [] }));
  });

  tool('team_digest', 'A summary of what changed in the team and what needs attention.', teamArg, RO, async ({ team_id }) => api.call('GET', '/digest', { teamId: team_id }));

  if (!canWrite) return server;

  tool('create_task', 'Create a task. Assign it with assignee_ids (from who_am_i). Dates are YYYY-MM-DD.', {
    ...teamArg,
    title: z.string().min(1).max(300),
    description: z.string().max(20000).optional(),
    assignee_ids: z.array(z.number().int()).max(20).optional().describe('Leave out to assign it to yourself'),
    due_date: z.string().optional(), due_time: z.string().optional().describe('HH:MM'), start_date: z.string().optional(),
    priority: z.enum(['low', 'medium', 'high', 'urgent']).optional(),
    status: z.enum(['backlog', 'todo', 'in_progress', 'review', 'done']).optional(),
    project_id: z.number().int().optional(),
  }, RW, async ({ team_id, ...b }) => taskBrief(await api.call('POST', '/tasks', { teamId: team_id, body: { ...b, assignee_ids: b.assignee_ids?.length ? b.assignee_ids : [api.meId] } })));

  tool('update_task', 'Change a task: title, description, status, priority, dates, project, assignees or progress.', {
    ...teamArg, task_id: z.number().int(),
    title: z.string().max(300).optional(), description: z.string().max(20000).optional(),
    status: z.enum(['backlog', 'todo', 'in_progress', 'review', 'done']).optional(),
    priority: z.enum(['low', 'medium', 'high', 'urgent']).optional(),
    due_date: z.string().nullable().optional(), due_time: z.string().nullable().optional(), start_date: z.string().nullable().optional(),
    project_id: z.number().int().nullable().optional(), assignee_ids: z.array(z.number().int()).max(20).optional(),
    progress: z.number().int().min(0).max(100).optional(),
  }, RW, async ({ team_id, task_id, ...b }) => taskBrief(await api.call('PATCH', `/tasks/${task_id}`, { teamId: team_id, body: b })));

  tool('complete_task', 'Mark a task done.', { ...teamArg, task_id: z.number().int() }, RW, async ({ team_id, task_id }) => taskBrief(await api.call('PATCH', `/tasks/${task_id}`, { teamId: team_id, body: { status: 'done' } })));

  tool('archive_task', 'Archive a task (it can be restored in Agram).', { ...teamArg, task_id: z.number().int() }, RW, async ({ team_id, task_id }) => taskBrief(await api.call('PATCH', `/tasks/${task_id}`, { teamId: team_id, body: { archived_at: new Date().toISOString() } })));

  tool('comment_on_task', 'Add a comment to a task. Use @Name to mention someone.', { ...teamArg, task_id: z.number().int(), text: z.string().min(1).max(8000) }, RW, async ({ team_id, task_id, text: body }) => {
    const c = await api.call('POST', `/tasks/${task_id}/comments`, { teamId: team_id, body: { body } });
    return { id: c.id, task_id, text: c.body };
  });

  tool('add_checklist_item', 'Add an item to a task’s checklist.', { ...teamArg, task_id: z.number().int(), text: z.string().min(1).max(500) }, RW, async ({ team_id, task_id, text: t }) => api.call('POST', `/tasks/${task_id}/checklist`, { teamId: team_id, body: { text: t } }));

  tool('send_message', 'Send a message to a chat you are in (use list_conversations for ids).', { ...teamArg, conversation_id: z.number().int(), text: z.string().min(1).max(8000) }, RW, async ({ team_id, conversation_id, text: body }) => {
    const m = await api.call('POST', `/conversations/${conversation_id}/messages`, { teamId: team_id, body: { body } });
    return { id: m.id, conversation_id, sent: true };
  });

  tool('create_page', 'Create a notebook page from Markdown (headings, lists, - [ ] checkboxes, quotes).', { ...teamArg, notebook_id: z.number().int(), title: z.string().min(1).max(200), markdown: z.string().max(100000).optional() }, RW, async ({ team_id, notebook_id, title, markdown }) => {
    const p = await api.call('POST', `/notebooks/${notebook_id}/pages`, { teamId: team_id, body: { title, content: markdownToDoc(markdown || '') } });
    return { id: p.id, notebook_id, title: p.title };
  });

  tool('append_to_page', 'Add Markdown to the end of a notebook page.', { ...teamArg, page_id: z.number().int(), markdown: z.string().min(1).max(100000) }, RW, async ({ team_id, page_id, markdown }) => {
    const p = await api.call('GET', `/pages/${page_id}`, { teamId: team_id });
    if (p.locked) throw new Error('This page is locked with a passphrase and cannot be changed here.');
    const doc = typeof p.content === 'string' ? JSON.parse(p.content) : p.content;
    const add = markdownToDoc(markdown).content;
    const next = { type: 'doc', content: [...(doc?.content || []), ...add] };
    const saved = await api.call('PATCH', `/pages/${page_id}`, { teamId: team_id, body: { content: next, base_version: p.version } });
    return { id: saved.id, title: saved.title, version: saved.version };
  });

  tool('create_event', 'Create a calendar event. Times are YYYY-MM-DDTHH:MM in the team time zone.', {
    ...teamArg, title: z.string().min(1).max(200), starts_at: z.string(), ends_at: z.string(),
    description: z.string().max(5000).optional(), location: z.string().max(200).optional(), attendee_ids: z.array(z.number().int()).max(200).optional(),
  }, RW, async ({ team_id, attendee_ids, ...b }) => api.call('POST', '/events', { teamId: team_id, body: { ...b, attendee_ids: attendee_ids || [] } }));

  tool('plan_my_day', 'Add a task to your plan for a day (My Day).', { ...teamArg, task_id: z.number().int(), day: z.string().optional().describe('YYYY-MM-DD, default today') }, RW, async ({ team_id, task_id, day }) => {
    const r = await api.call('POST', '/my-day', { teamId: team_id, body: { task_id, day: day || today() } });
    return { day: r.day, planned: (r.items || []).length };
  });

  return server;
}

/** Express handlers for /mcp. Only Agram API tokens (OAuth from an assistant, or a personal token) are accepted. */
export function mountMcp(app) {
  const unauthorized = (req, res) => {
    res.set('WWW-Authenticate', `Bearer resource_metadata="${baseUrl(req)}/.well-known/oauth-protected-resource/mcp", scope="read write"`);
    res.status(401).json({ jsonrpc: '2.0', error: { code: -32001, message: 'Sign in to Agram to connect this assistant' }, id: null });
  };
  app.post('/mcp', async (req, res) => {
    const h = req.headers.authorization || '';
    const token = h.startsWith('Bearer ') ? h.slice(7) : '';
    const found = verifyApiToken(token);
    if (!found) return unauthorized(req, res);
    try {
      const { McpServer, StreamableHTTPServerTransport } = await loadSdk();
      const api = apiClient(req, token, found.account, found.token);
      const server = buildServer({ api, canWrite: hasScope(found.token, 'write'), McpServer });
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      res.on('close', () => { transport.close(); server.close(); });
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (e) {
      console.error('MCP request failed:', e.message);
      if (!res.headersSent) res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Agram could not handle this request' }, id: null });
    }
  });
  const notAllowed = (req, res) => res.status(405).set('Allow', 'POST').json({ jsonrpc: '2.0', error: { code: -32000, message: 'Use POST for MCP requests' }, id: null });
  app.get('/mcp', (req, res) => {
    const h = req.headers.authorization || '';
    if (!verifyApiToken(h.startsWith('Bearer ') ? h.slice(7) : '')) return unauthorized(req, res);
    notAllowed(req, res);
  });
  app.delete('/mcp', notAllowed);
}
