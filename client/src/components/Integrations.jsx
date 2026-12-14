// Integrations & AI: connect an AI assistant over MCP, automation tools, GitHub, calendars and the API.
// A gallery of connectors, each with guided setup that does the work in place (creates the address, the link or
// the token), then a "Manage" area for everything already connected. Also exports the Home card.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, getServerUrl } from '../api.js';
import { useStore } from '../store.jsx';
import { Icon } from './ui.jsx';
import './integrations.css';

const EVENTS = ['task.created', 'task.updated', 'task.deleted', 'comment.created', 'event.created', 'event.updated', 'event.deleted', 'project.updated', 'project.deleted'];
const when = (iso) => (iso ? new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'never');
// The public address of this Agram server (from the server itself, so it is right in the web, Windows and Android apps)
let serverBase = null;
const publicBase = () => (serverBase || getServerUrl() || location.origin).replace(/\/+$/, '');
const mcpAddress = () => `${publicBase()}/mcp`;

export const PROMPTS = [
  'What’s due for me this week, and what should I do first?',
  'Turn these meeting notes into tasks and assign them to the right people.',
  'Summarise today’s team chat and post the decisions in our notebook.',
  'Move everything I didn’t finish today to tomorrow’s plan.',
  'Which tasks are overdue across the team, and who owns them?',
  'Draft a project brief page for the website relaunch.',
];

const CATEGORIES = [['all', 'All'], ['ai', 'AI assistants'], ['automation', 'Automation'], ['alerts', 'Alerts & code'], ['calendar', 'Calendars'], ['developer', 'Developers']];

// Each connector: a tile colour and short mark (not a logo), what it does, and which setup it uses.
const CONNECTORS = [
  { id: 'claude', name: 'Claude', cat: 'ai', color: '#d97757', mark: 'C', setup: 'mcp', blurb: 'Plan your day, update tasks and write notes from a chat with Claude.' },
  { id: 'chatgpt', name: 'ChatGPT', cat: 'ai', color: '#10a37f', mark: 'G', setup: 'mcp', blurb: 'Let ChatGPT find your work and act on it with your permissions.' },
  { id: 'claude-code', name: 'Claude Code', cat: 'ai', color: '#2b2a27', mark: '>_', setup: 'mcp', blurb: 'Create tasks and update progress right from your terminal.' },
  { id: 'cursor', name: 'Cursor', cat: 'ai', color: '#16161a', mark: 'Cu', setup: 'mcp', blurb: 'Link code changes to tasks and post updates while you build.' },
  { id: 'vscode', name: 'VS Code', cat: 'ai', color: '#0a64b8', mark: 'VS', setup: 'mcp', blurb: 'Use Agram from Copilot agent mode and other VS Code assistants.' },
  { id: 'mcp', name: 'Any MCP app', cat: 'ai', color: '#7c3aed', mark: 'MCP', setup: 'mcp', blurb: 'Any assistant that supports remote MCP servers with sign-in.' },
  { id: 'zapier', name: 'Zapier', cat: 'automation', color: '#ff4f00', mark: 'Z', setup: 'webhook', blurb: 'Start Zaps when tasks change; create tasks from 7,000+ apps.' },
  { id: 'make', name: 'Make', cat: 'automation', color: '#6d00cc', mark: 'M', setup: 'webhook', blurb: 'Build visual scenarios that react to your team’s work.' },
  { id: 'n8n', name: 'n8n', cat: 'automation', color: '#ea4b71', mark: 'n8n', setup: 'webhook', blurb: 'Self-hosted workflows with Agram events and the API.' },
  { id: 'github', name: 'GitHub', cat: 'alerts', color: '#24292f', mark: 'GH', setup: 'github', blurb: 'Pull requests, pushes, issues, releases and failed builds in a chat.' },
  { id: 'alerts', name: 'Alerts & bots', cat: 'alerts', color: '#d97706', mark: '!', setup: 'incoming', blurb: 'Uptime monitors, error trackers, forms and bots, posted into a chat.' },
  { id: 'slack-hooks', name: 'From Slack webhooks', cat: 'alerts', color: '#4a154b', mark: '#', setup: 'incoming', blurb: 'Tools that post to Slack work here too: paste the Agram address.' },
  { id: 'google', name: 'Google Calendar', cat: 'calendar', color: '#1a73e8', mark: '31', setup: 'calendar', blurb: 'Your deadlines and events next to the rest of your day.' },
  { id: 'outlook', name: 'Outlook', cat: 'calendar', color: '#0f6cbd', mark: 'O', setup: 'calendar', blurb: 'Subscribe in Outlook on the web or the desktop app.' },
  { id: 'apple', name: 'Apple Calendar', cat: 'calendar', color: '#ff3b30', mark: '◷', setup: 'calendar', blurb: 'On your iPhone, iPad and Mac, always up to date.' },
  { id: 'api', name: 'Agram API', cat: 'developer', color: '#0b2240', mark: '{ }', setup: 'token', blurb: 'Personal tokens and a documented REST API for your own tools.' },
  { id: 'webhooks', name: 'Custom webhooks', cat: 'developer', color: '#334155', mark: '↗', setup: 'webhook', blurb: 'Signed events sent to any address you choose.' },
];

const MCP_STEPS = {
  claude: (url) => <ol><li>In Claude, open <b>Settings → Connectors</b> and choose <b>Add custom connector</b>.</li><li>Name it <b>Agram</b>, paste <code data-no-tr>{url}</code> and choose <b>Add</b>.</li><li>Choose <b>Connect</b>. Agram opens: pick your team and approve.</li><li>In a chat, turn on Agram from the tools menu and ask away.</li></ol>,
  chatgpt: (url) => <ol><li>In ChatGPT, open <b>Settings → Connectors</b>. If you don’t see “Create”, turn on <b>Developer mode</b> under Advanced.</li><li>Create a connector named <b>Agram</b> with <code data-no-tr>{url}</code> and <b>OAuth</b> sign-in.</li><li>Agram opens: pick your team and approve.</li></ol>,
  'claude-code': (url) => <><ol><li>Run this in your terminal:</li></ol><CodeLine value={`claude mcp add --transport http agram ${url}`} /><ol start={2}><li>In Claude Code, type <code>/mcp</code>, choose <b>agram</b> and sign in.</li></ol></>,
  cursor: (url) => { const json = JSON.stringify({ mcpServers: { agram: { url } } }, null, 2); return <><ol><li>Open <b>Cursor Settings → MCP</b> and add a new server, or put this in <code>~/.cursor/mcp.json</code>:</li></ol><CodeBlock value={json} /><ol start={2}><li>Cursor asks you to sign in: approve in Agram.</li></ol></>; },
  vscode: (url) => { const json = JSON.stringify({ servers: { agram: { type: 'http', url } } }, null, 2); return <><ol><li>Run <b>MCP: Add Server</b> from the command palette and choose <b>HTTP</b>, or add this to <code>.vscode/mcp.json</code>:</li></ol><CodeBlock value={json} /><ol start={2}><li>Start the server and sign in when asked.</li></ol></>; },
  mcp: (url) => <ol><li>Add a remote MCP server with the address <code data-no-tr>{url}</code>.</li><li>Choose OAuth sign-in. Agram supports dynamic client registration and PKCE.</li><li>Apps that only take a token can use a personal API token in an <code>Authorization: Bearer</code> header.</li></ol>,
};
const WEBHOOK_STEPS = {
  zapier: <ol><li>Create a Zap with the trigger <b>Webhooks by Zapier → Catch Hook</b> and copy its address.</li><li>Paste it below and choose the events. Use <b>Send test</b> so Zapier can see a sample.</li><li>To create tasks from Zapier, use an <b>API request</b> step with a personal token (Developers → Agram API).</li></ol>,
  make: <ol><li>In a scenario, add <b>Webhooks → Custom webhook</b> and copy its address.</li><li>Paste it below, choose events and press <b>Send test</b> so Make learns the data.</li><li>Use the <b>HTTP</b> module with a personal token to create tasks or post messages.</li></ol>,
  n8n: <ol><li>Add a <b>Webhook</b> node (method POST) and copy the production URL.</li><li>Paste it below and choose events.</li><li>Check the <code>X-Agram-Signature</code> header with your secret in a Code node if you like.</li></ol>,
  webhooks: <ol><li>Agram POSTs JSON to your address: <code>{'{ id, type, created_at, team, data }'}</code>.</li><li>Check <code>X-Agram-Signature</code>: <code>sha256=HMAC(secret, timestamp + "." + body)</code> with <code>X-Agram-Timestamp</code>.</li><li>Answer with a 2xx within 10 seconds; failures are retried after 30 s, 5 min and 30 min.</li></ol>,
};

function useCopy() {
  const [copied, setCopied] = useState(null);
  const copy = useCallback((value, key = value) => { navigator.clipboard?.writeText(value).then(() => { setCopied(key); setTimeout(() => setCopied((c) => (c === key ? null : c)), 1800); }); }, []);
  return [copied, copy];
}
function CopyButton({ value, label = 'Copy', className = 'btn sm' }) {
  const [copied, copy] = useCopy();
  return <button type="button" className={className} onClick={() => copy(value)}><Icon name="copy" size={14} />{copied ? 'Copied' : label}</button>;
}
function CodeLine({ value }) { return <div className="int-code-row"><code data-no-tr>{value}</code><CopyButton value={value} /></div>; }
function CodeBlock({ value }) { return <div className="int-codeblock"><pre data-no-tr>{value}</pre><CopyButton value={value} /></div>; }
function ShowOnce({ title, value, note, children }) {
  return <div className="int-once" role="status"><b>{title}</b><CodeLine value={value} />{children}<span className="hint">{note || 'Copy it now: for your security it isn’t shown again.'}</span></div>;
}
const Tile = ({ c, size = 44 }) => <span className="int-tile" style={{ '--tile': c.color, width: size, height: size }} aria-hidden="true">{c.mark}</span>;

/** All integration data for the current team, loaded once and refreshed after changes. */
function useIntegrations() {
  const { team, isAdmin } = useStore();
  const [state, setState] = useState({ loaded: false, tokens: { personal: [], apps: [] }, calendar: null, incoming: [], webhooks: [], chats: [] });
  const load = useCallback(async () => {
    const [overview, tokens, calendar, incoming, webhooks, chats] = await Promise.all([
      api('/integrations/overview').catch(() => null),
      api('/integrations/tokens').catch(() => ({ personal: [], apps: [] })),
      api('/integrations/calendar').catch(() => null),
      api('/integrations/incoming').catch(() => []),
      isAdmin ? api('/integrations/webhooks').catch(() => []) : Promise.resolve([]),
      api('/conversations').then((l) => l.filter((c) => c.kind === 'team' || c.kind === 'group')).catch(() => []),
    ]);
    if (overview?.mcp_url) serverBase = overview.mcp_url.replace(/\/mcp$/, '');
    setState({ loaded: true, mcp: overview?.mcp_url || null, tokens, calendar, incoming, webhooks, chats });
  }, [isAdmin]);
  useEffect(() => { load(); }, [load, team.id]);
  return [state, load];
}

function statusOf(c, s, isAdmin) {
  if (!s.loaded) return null;
  const apps = s.tokens.apps;
  if (c.setup === 'mcp') {
    const match = apps.find((a) => a.name.toLowerCase().includes(c.name.toLowerCase().split(' ')[0]));
    if (c.id === 'mcp') return apps.length ? { on: true, text: `${apps.length} connected` } : null;
    return match ? { on: true, text: 'Connected' } : null;
  }
  if (c.setup === 'calendar') return s.calendar?.active ? { on: true, text: 'Link on' } : null;
  if (c.setup === 'github') return s.incoming.some((h) => h.kind === 'github') ? { on: true, text: 'Connected' } : null;
  if (c.setup === 'incoming') { const n = s.incoming.filter((h) => h.kind === 'generic').length; return n ? { on: true, text: `${n} address${n === 1 ? '' : 'es'}` } : null; }
  if (c.setup === 'webhook') { if (!isAdmin) return { on: false, text: 'Admins' }; const n = s.webhooks.length; return n ? { on: true, text: `${n} webhook${n === 1 ? '' : 's'}` } : null; }
  if (c.setup === 'token') { const n = s.tokens.personal.length; return n ? { on: true, text: `${n} token${n === 1 ? '' : 's'}` } : null; }
  return null;
}

// ---- Setup panel ------------------------------------------------------------------------------
function SetupPanel({ connector: c, state, reload, onClose }) {
  const { toast, isAdmin, team } = useStore();
  const panel = useRef(null);
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState(null);
  const [form, setForm] = useState({});
  useEffect(() => {
    const prev = document.activeElement;
    panel.current?.querySelector('button, a, input, select')?.focus();
    const key = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('keydown', key); prev?.focus?.(); };
  }, [onClose]);
  const run = async (fn) => { setBusy(true); try { await fn(); } catch (e) { toast?.(e.message || 'That did not work', 'error'); } finally { setBusy(false); } };
  const url = mcpAddress();
  const defaultChat = state.chats[0]?.id ? String(state.chats[0].id) : '';

  let body = null;
  if (c.setup === 'mcp') {
    body = <>
      <p className="int-lead">Connect once, then just ask. {c.name === 'Any MCP app' ? 'Your assistant' : c.name} works in Agram as you, with your permissions in the team you approve.</p>
      <label className="field">Agram MCP address<CodeLine value={url} /></label>
      <div className="int-steps">{MCP_STEPS[c.id]?.(url)}</div>
      <h4>Then try</h4>
      <ul className="int-prompts">{PROMPTS.slice(0, 4).map((p) => <li key={p}><span>“{p}”</span><CopyButton value={p} label="" className="btn sm icon-only" /></li>)}</ul>
      <p className="hint">It can never see your password, change security settings, manage the team or delete tasks, and every change it makes is recorded in the audit log.</p>
    </>;
  } else if (c.setup === 'webhook') {
    body = !isAdmin ? <p className="int-lead">Ask a team admin to connect {c.name}: webhooks send the whole team’s task activity, so only admins can set them up. You can still use a personal API token to create tasks from {c.name}.</p> : <>
      <p className="int-lead">Agram sends a signed message to {c.name} whenever tasks, comments, events or projects change.</p>
      <div className="int-steps">{WEBHOOK_STEPS[c.id] || WEBHOOK_STEPS.webhooks}</div>
      {made && <ShowOnce title="Signing secret" value={made.secret} note="Use it to check X-Agram-Signature. It isn’t shown again." />}
      <form className="int-form" onSubmit={(e) => { e.preventDefault(); run(async () => { const r = await api('/integrations/webhooks', { method: 'POST', body: { url: form.url, events: form.events?.length ? form.events : ['*'], description: c.name } }); setMade(r); setForm({}); reload(); }); }}>
        <label className="field int-wide">{c.name} address<input className="input" type="url" required placeholder="https://…" value={form.url || ''} onChange={(e) => setForm({ ...form, url: e.target.value })} data-no-tr /></label>
        <fieldset className="int-events int-wide"><legend>Events</legend>
          <label><input type="checkbox" checked={!form.events?.length} onChange={(e) => setForm({ ...form, events: e.target.checked ? [] : ['task.created'] })} /> All events</label>
          {!!form.events?.length && EVENTS.map((ev) => <label key={ev} data-no-tr><input type="checkbox" checked={form.events.includes(ev)} onChange={(e) => setForm({ ...form, events: e.target.checked ? [...form.events, ev] : form.events.filter((x) => x !== ev) })} /> {ev}</label>)}
        </fieldset>
        <button className="btn primary" disabled={busy}>Connect {c.name}</button>
      </form>
      {made && <button type="button" className="btn" disabled={busy} onClick={() => run(async () => { const r = await api(`/integrations/webhooks/${made.id}/test`, { method: 'POST' }); toast?.(r.ok ? `Test delivered to ${c.name}` : `Test failed: ${r.error || r.status}`, r.ok ? 'info' : 'error'); reload(); })}>Send test</button>}
    </>;
  } else if (c.setup === 'incoming' || c.setup === 'github') {
    const github = c.setup === 'github';
    body = <>
      <p className="int-lead">{github ? 'Your team sees pull requests, pushes, issues, releases and failed builds in the chat where you already talk about the code.' : 'Anything that can post to a Slack or Discord webhook can post into an Agram chat: monitoring, error tracking, forms, CRMs and bots.'}</p>
      {made ? <ShowOnce title="Your webhook address" value={made.url} note="Keep it private: anyone with the address can post into the chat.">
        {made.secret && <><span>Secret for GitHub:</span><CodeLine value={made.secret} /></>}
        {github ? <div className="int-steps"><ol><li>In GitHub, open the repository’s <b>Settings → Webhooks → Add webhook</b>.</li><li>Paste the address, set <b>Content type</b> to <b>application/json</b> and paste the secret.</li><li>Choose <b>Send me everything</b> or pick events, then <b>Add webhook</b>. GitHub sends a ping that appears in the chat.</li></ol></div>
          : <div className="int-actions"><button type="button" className="btn sm" disabled={busy} onClick={() => run(async () => { const r = await fetch(made.url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: `Hello from ${made.name}. This webhook works.` }) }); if (!r.ok) throw new Error('The test message could not be posted'); toast?.('Test message posted'); })}>Post a test message</button></div>}
      </ShowOnce> : <form className="int-form" onSubmit={(e) => { e.preventDefault(); run(async () => { const name = form.name || (github ? 'GitHub' : 'Alerts'); const r = await api('/integrations/incoming', { method: 'POST', body: { name, conversation_id: Number(form.chat || defaultChat), kind: github ? 'github' : 'generic' } }); setMade({ ...r, name }); reload(); }); }}>
        <label className="field">Name<input className="input" maxLength={60} placeholder={github ? 'GitHub' : 'e.g. Uptime alerts'} value={form.name || ''} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
        <label className="field">Post into<select className="input" required value={form.chat || defaultChat} onChange={(e) => setForm({ ...form, chat: e.target.value })} data-no-tr>
          {state.chats.map((ch) => <option key={ch.id} value={ch.id}>{ch.name || ch.title || 'Everyone'}</option>)}
        </select></label>
        <button className="btn primary" disabled={busy || !state.chats.length}>Create address</button>
      </form>}
      {!github && !made && <div className="int-steps"><ol><li>Create the address here.</li><li>In your tool, choose a Slack, Discord or custom webhook and paste it.</li><li>Messages arrive in the chat, marked with the name you chose.</li></ol></div>}
    </>;
  } else if (c.setup === 'calendar') {
    const link = made?.url;
    const add = {
      google: link && `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(made.webcal)}`,
      outlook: link && `https://outlook.live.com/calendar/0/addfromweb?url=${encodeURIComponent(link)}&name=${encodeURIComponent(`Agram · ${team.name}`)}`,
      apple: made?.webcal,
    }[c.id];
    body = <>
      <p className="int-lead">Your Agram deadlines and the events you’re invited to appear in {c.name} and stay up to date on their own.</p>
      {made ? <ShowOnce title="Your private calendar link" value={link} note="Anyone with the link can see these dates, so keep it private. Making a new link turns the old one off.">
        <div className="int-actions"><a className="btn primary" href={add} target="_blank" rel="noreferrer">Add to {c.name}</a></div>
      </ShowOnce> : <>
        <button type="button" className="btn primary" disabled={busy} onClick={() => run(async () => { setMade(await api('/integrations/calendar', { method: 'POST' })); reload(); })}>{state.calendar?.active ? 'Make a new link' : 'Get my calendar link'}</button>
        {state.calendar?.active && <p className="hint">A link is already on{state.calendar.last_used_at ? `, last read ${when(state.calendar.last_used_at)}` : ''}.</p>}
      </>}
      <div className="int-steps"><ol>{c.id === 'google' ? <><li>Choose <b>Add to Google Calendar</b> and confirm.</li><li>Google refreshes subscribed calendars every few hours.</li></> : c.id === 'outlook' ? <><li>Choose <b>Add to Outlook</b> (Outlook on the web), or in the desktop app use <b>Add calendar → From internet</b> with the link.</li></> : <><li>Choose <b>Add to Apple Calendar</b> on your iPhone, iPad or Mac, then <b>Subscribe</b>.</li></>}</ol></div>
      {state.calendar?.active && <button type="button" className="btn sm" disabled={busy} onClick={() => run(async () => { await api('/integrations/calendar', { method: 'DELETE' }); setMade(null); reload(); toast?.('Calendar link turned off'); })}>Turn the link off</button>}
    </>;
  } else if (c.setup === 'token') {
    const example = `curl -H "Authorization: Bearer YOUR_TOKEN" ${publicBase()}/api/tasks?mine=1`;
    body = <>
      <p className="int-lead">Use Agram from your own scripts and products. A token acts as you and only reaches your work, never your password, security settings or admin pages.</p>
      {made && <ShowOnce title={`Token “${made.name}”`} value={made.token} />}
      <form className="int-form" onSubmit={(e) => { e.preventDefault(); run(async () => { const r = await api('/integrations/tokens', { method: 'POST', body: { name: form.name, write: form.access === 'write', team_id: form.team === 'all' ? null : team.id, expires_in_days: form.days === 'never' ? null : Number(form.days || 90) } }); setMade(r); setForm({}); reload(); }); }}>
        <label className="field">Name<input className="input" required maxLength={80} placeholder="e.g. Reporting script" value={form.name || ''} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
        <label className="field">Access<select className="input" value={form.access || 'read'} onChange={(e) => setForm({ ...form, access: e.target.value })}><option value="read">Read only</option><option value="write">Read and make changes</option></select></label>
        <label className="field">Team<select className="input" value={form.team || 'this'} onChange={(e) => setForm({ ...form, team: e.target.value })}><option value="this">Only {team.name}</option><option value="all">All my teams</option></select></label>
        <label className="field">Expires<select className="input" value={form.days || '90'} onChange={(e) => setForm({ ...form, days: e.target.value })}><option value="30">In 30 days</option><option value="90">In 90 days</option><option value="365">In a year</option><option value="never">Never</option></select></label>
        <button className="btn primary" disabled={busy}>Create token</button>
      </form>
      <h4>Try it</h4>
      <CodeBlock value={example} />
      <p className="hint"><a href="/api/v1/openapi.json" target="_blank" rel="noreferrer">OpenAPI description</a> · Tasks, comments, chats, notebooks, events, search and My Day.</p>
    </>;
  }

  return <div className="int-sheet-layer" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <aside ref={panel} className="int-sheet" role="dialog" aria-modal="true" aria-labelledby="int-sheet-title" style={{ '--tile': c.color }}>
      <header className="int-sheet-head">
        <Tile c={c} size={52} />
        <div><h2 id="int-sheet-title">{c.name}</h2><p className="hint">{c.blurb}</p></div>
        <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}><Icon name="close" size={18} /></button>
      </header>
      <div className="int-sheet-body">{body}</div>
    </aside>
  </div>;
}

// ---- Manage what is connected -----------------------------------------------------------------
function Manage({ state, reload }) {
  const { toast, isAdmin } = useStore();
  const run = async (fn, done) => { try { await fn(); if (done) toast?.(done); reload(); } catch (e) { toast?.(e.message, 'error'); } };
  const { apps, personal } = state.tokens;
  const empty = !apps.length && !personal.length && !state.incoming.length && !state.webhooks.length && !state.calendar?.active;
  if (empty) return null;
  const chatName = (id) => state.chats.find((c) => c.id === id)?.name || 'a chat';
  return <section className="int-manage" aria-labelledby="int-manage-title">
    <h2 id="int-manage-title">Connected</h2>
    <ul className="int-list">
      {apps.map((a) => <li key={a.grant_id}><span className="int-dot on" aria-hidden="true" /><div><b>{a.name}</b><span className="hint">AI assistant · {a.scopes.includes('write') ? 'reads and makes changes' : 'reads only'} · last used {when(a.last_used_at)}</span></div>
        <button type="button" className="btn sm danger" onClick={() => run(() => api(`/integrations/tokens/${a.id}`, { method: 'DELETE' }), `${a.name} disconnected`)}>Disconnect</button></li>)}
      {state.calendar?.active && <li><span className="int-dot on" aria-hidden="true" /><div><b>Calendar link</b><span className="hint">Your deadlines and events · last read {when(state.calendar.last_used_at)}</span></div>
        <button type="button" className="btn sm danger" onClick={() => run(() => api('/integrations/calendar', { method: 'DELETE' }), 'Calendar link turned off')}>Turn off</button></li>}
      {state.incoming.map((h) => <li key={`in${h.id}`}><span className="int-dot on" aria-hidden="true" /><div><b>{h.name}</b><span className="hint">{h.kind === 'github' ? 'GitHub' : 'Webhook'} into {chatName(h.conversation_id)} · last used {when(h.last_used_at)}</span></div>
        <button type="button" className="btn sm danger" onClick={() => run(() => api(`/integrations/incoming/${h.id}`, { method: 'DELETE' }), `${h.name} removed`)}>Remove</button></li>)}
      {isAdmin && state.webhooks.map((w) => <li key={`wh${w.id}`}><span className={`int-dot ${w.active ? (w.consecutive_failures ? 'warn' : 'on') : ''}`} aria-hidden="true" /><div><b>{w.description || 'Webhook'}</b><span className="hint" data-no-tr>{w.url}</span><span className="hint">{w.events.includes('*') ? 'All events' : w.events.join(', ')} · {w.active ? 'On' : 'Paused'}{w.last_status != null ? ` · last answer ${w.last_status}` : ''}{w.consecutive_failures ? ` · ${w.consecutive_failures} failed in a row` : ''}</span></div>
        <div className="int-actions">
          <button type="button" className="btn sm" onClick={() => run(async () => { const r = await api(`/integrations/webhooks/${w.id}/test`, { method: 'POST' }); if (!r.ok) throw new Error(`Test failed: ${r.error || r.status}`); }, 'Test delivered')}>Send test</button>
          <button type="button" className="btn sm" onClick={() => run(() => api(`/integrations/webhooks/${w.id}`, { method: 'PATCH', body: { active: !w.active } }))}>{w.active ? 'Pause' : 'Turn on'}</button>
          <button type="button" className="btn sm danger" onClick={() => run(() => api(`/integrations/webhooks/${w.id}`, { method: 'DELETE' }), 'Webhook deleted')}>Delete</button>
        </div></li>)}
      {personal.map((t) => <li key={`t${t.id}`}><span className="int-dot on" aria-hidden="true" /><div><b>{t.name}</b><span className="hint">API token · {t.scopes.includes('write') ? 'read and write' : 'read only'} · ends in …{t.hint} · last used {when(t.last_used_at)}</span></div>
        <button type="button" className="btn sm danger" onClick={() => run(() => api(`/integrations/tokens/${t.id}`, { method: 'DELETE' }), 'Token revoked')}>Revoke</button></li>)}
    </ul>
  </section>;
}

// ---- The page -------------------------------------------------------------------------------
export default function Integrations() {
  const { isAdmin } = useStore();
  const [state, reload] = useIntegrations();
  const [cat, setCat] = useState('all');
  const [open, setOpen] = useState(null);
  const [copied, copy] = useCopy();
  const url = state.mcp || mcpAddress();
  const shown = useMemo(() => CONNECTORS.filter((c) => cat === 'all' || c.cat === cat), [cat]);
  const connectedCount = state.tokens.apps.length + state.incoming.length + state.webhooks.length + state.tokens.personal.length + (state.calendar?.active ? 1 : 0);

  return <div className="integrations">
    <section className="int-hero" aria-labelledby="int-hero-title">
      <div className="int-aurora" aria-hidden="true"><i /><i /><i /><i /></div>
      <div className="int-hero-copy">
        <p className="int-kicker"><Icon name="sparkle" size={14} /> Integrations & AI</p>
        <h2 id="int-hero-title">Your AI, working <em>inside your team’s work.</em></h2>
        <p>Connect Claude, ChatGPT or Cursor and ask it to plan your day, update tasks, catch up on chats and write notes. Bring in GitHub, your calendar and thousands of apps.</p>
        <div className="int-hero-url">
          <span className="int-hero-label">MCP address</span>
          <code data-no-tr>{url}</code>
          <button type="button" className="int-hero-copy-btn" onClick={() => copy(url, 'hero')}><Icon name="copy" size={14} />{copied === 'hero' ? 'Copied' : 'Copy'}</button>
        </div>
        <div className="int-hero-actions">
          <button type="button" className="int-hero-primary" onClick={() => setOpen(CONNECTORS[0])}>Connect Claude</button>
          <button type="button" className="int-hero-ghost" onClick={() => setOpen(CONNECTORS[1])}>Connect ChatGPT</button>
          {connectedCount > 0 && <span className="int-hero-count"><span className="int-dot on" aria-hidden="true" /> {connectedCount} connected</span>}
        </div>
      </div>
      <ul className="int-hero-prompts" aria-label="Things to ask your assistant">
        {PROMPTS.map((p, i) => <li key={p} style={{ '--i': i }}><button type="button" onClick={() => copy(p, p)} title="Copy">{copied === p ? 'Copied' : `“${p}”`}</button></li>)}
      </ul>
    </section>

    <div className="int-cats" role="tablist" aria-label="Kinds of integrations">
      {CATEGORIES.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={cat === id} className={cat === id ? 'on' : ''} onClick={() => setCat(id)}>{label}</button>)}
    </div>

    <div className="int-grid">
      {shown.map((c) => {
        const st = statusOf(c, state, isAdmin);
        return <button key={c.id} type="button" className={`int-connector ${st?.on ? 'is-on' : ''}`} style={{ '--tile': c.color }} onClick={() => setOpen(c)} aria-label={`${c.name}: ${st?.text || 'Set up'}`}>
          <Tile c={c} />
          <span className="int-connector-text"><b>{c.name}</b><span>{c.blurb}</span></span>
          <span className={`int-status ${st?.on ? 'on' : ''}`}>{st?.on && <span className="int-dot on" aria-hidden="true" />}{st?.text || 'Set up'}</span>
        </button>;
      })}
    </div>

    <Manage state={state} reload={reload} />

    <p className="hint int-foot">Assistants and apps act as you, with your permissions. They can never see your password, change security settings, manage the team or delete tasks, and every change they make is recorded in the team’s audit log. <a href="/integrations.html" target="_blank" rel="noreferrer">How integrations work</a></p>

    {open && <SetupPanel connector={open} state={state} reload={reload} onClose={() => setOpen(null)} />}
  </div>;
}

/** Home card: invites people to connect an assistant until they have, or until they dismiss it. */
export function IntegrationsPromo() {
  const { setRoute, me } = useStore();
  const key = `qc.intPromo.${me?.id}`;
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem(key) === 'off'; } catch { return false; } });
  const [connected, setConnected] = useState(null);
  useEffect(() => { if (!hidden) api('/integrations/tokens').then((t) => setConnected(t.apps)).catch(() => setConnected([])); }, [hidden]);
  if (hidden || connected === null) return null;
  const hide = () => { try { localStorage.setItem(key, 'off'); } catch { /* ignore */ } setHidden(true); };
  if (connected.length) {
    return <section className="soft-panel int-promo is-on" aria-label="Your AI assistant">
      <span className="int-promo-badge"><Icon name="sparkle" size={16} /></span>
      <div><b>{connected[0].name} is connected</b><span className="hint">Ask it: “{PROMPTS[0]}”</span></div>
      <button type="button" className="btn sm" onClick={() => setRoute({ view: 'integrations' })}>Integrations</button>
    </section>;
  }
  return <section className="int-promo" aria-labelledby="int-promo-title">
    <div className="int-aurora" aria-hidden="true"><i /><i /><i /></div>
    <button type="button" className="int-promo-close" aria-label="Hide this" onClick={hide}><Icon name="close" size={14} /></button>
    <p className="int-kicker"><Icon name="sparkle" size={13} /> New</p>
    <h2 id="int-promo-title">Bring your AI into Agram</h2>
    <p>Connect Claude, ChatGPT or Cursor, then just ask: “{PROMPTS[0]}”</p>
    <div className="int-promo-tiles" aria-hidden="true">{CONNECTORS.filter((c) => ['claude', 'chatgpt', 'cursor', 'github', 'google', 'zapier'].includes(c.id)).map((c) => <Tile key={c.id} c={c} size={30} />)}</div>
    <button type="button" className="int-hero-primary" onClick={() => setRoute({ view: 'integrations' })}>Connect in a minute</button>
  </section>;
}
