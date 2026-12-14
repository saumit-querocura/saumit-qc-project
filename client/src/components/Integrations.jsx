// Settings → Integrations & AI: connect an AI assistant (MCP), see connected apps, the calendar feed, incoming
// webhooks into a chat, outgoing webhooks (admins) and personal API tokens.
import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useStore } from '../store.jsx';
import { Icon } from './ui.jsx';
import './integrations.css';

const EVENTS = ['task.created', 'task.updated', 'task.deleted', 'comment.created', 'event.created', 'event.updated', 'event.deleted', 'project.updated', 'project.deleted'];
const when = (iso) => (iso ? new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'never');

function Copy({ value, label = 'Copy' }) {
  const [done, setDone] = useState(false);
  return <button type="button" className="btn sm" onClick={() => { navigator.clipboard?.writeText(value).then(() => { setDone(true); setTimeout(() => setDone(false), 1800); }); }}>
    <Icon name="copy" size={14} />{done ? 'Copied' : label}
  </button>;
}

/** A value shown once (token, secret, URL), with a copy button and a reminder that it won't be shown again. */
function ShowOnce({ title, value, note, extra }) {
  return <div className="int-once" role="status">
    <b>{title}</b>
    <div className="int-code-row"><code data-no-tr>{value}</code><Copy value={value} /></div>
    {extra}
    <span className="hint">{note || 'Copy it now: for your security it is not shown again.'}</span>
  </div>;
}

const ASSISTANTS = [
  ['claude', 'Claude', (url) => <ol><li>In Claude, open <b>Settings → Connectors</b> and choose <b>Add custom connector</b>.</li><li>Name it <b>Agram</b> and paste the address above.</li><li>Choose <b>Connect</b>, then approve in Agram.</li></ol>],
  ['chatgpt', 'ChatGPT', (url) => <ol><li>In ChatGPT, open <b>Settings → Connectors</b> (turn on developer mode under Advanced if you need to).</li><li>Create a connector named <b>Agram</b> with the address above and OAuth sign-in.</li><li>Approve in Agram when it opens.</li></ol>],
  ['claude-code', 'Claude Code', (url) => <><p>Run this in your terminal, then type <code>/mcp</code> in Claude Code to sign in:</p><div className="int-code-row"><code data-no-tr>{`claude mcp add --transport http agram ${url}`}</code><Copy value={`claude mcp add --transport http agram ${url}`} /></div></>],
  ['cursor', 'Cursor & VS Code', (url) => { const json = JSON.stringify({ mcpServers: { agram: { url } } }, null, 2); return <><p>Add Agram to your MCP settings (<code>.cursor/mcp.json</code>, or <b>MCP: Add Server</b> in VS Code), then sign in when asked:</p><pre className="int-pre" data-no-tr>{json}</pre><Copy value={json} label="Copy settings" /></>; }],
  ['other', 'Other apps', () => <p>Any app that supports remote MCP servers with OAuth can connect with the address above. Apps that only take a token can use a personal API token from the bottom of this page in an <code>Authorization: Bearer</code> header.</p>],
];

export default function Integrations() {
  const { team, toast, isAdmin } = useStore();
  const [overview, setOverview] = useState(null);
  const [tokens, setTokens] = useState({ personal: [], apps: [] });
  const [assistant, setAssistant] = useState('claude');
  const [calendar, setCalendar] = useState(null);
  const [calendarUrl, setCalendarUrl] = useState(null);
  const [incoming, setIncoming] = useState([]);
  const [chats, setChats] = useState([]);
  const [newHook, setNewHook] = useState({ name: '', conversation_id: '', kind: 'generic' });
  const [createdHook, setCreatedHook] = useState(null);
  const [webhooks, setWebhooks] = useState([]);
  const [newWebhook, setNewWebhook] = useState({ url: '', events: ['*'], description: '' });
  const [createdWebhook, setCreatedWebhook] = useState(null);
  const [newToken, setNewToken] = useState({ name: '', write: false, team: 'this', days: '' });
  const [createdToken, setCreatedToken] = useState(null);
  const [busy, setBusy] = useState(false);

  const fail = (e) => toast?.(e.message || 'That did not work', 'error');
  const loadTokens = () => api('/integrations/tokens').then(setTokens).catch(() => {});
  const loadIncoming = () => api('/integrations/incoming').then(setIncoming).catch(() => {});
  const loadWebhooks = () => (isAdmin ? api('/integrations/webhooks').then(setWebhooks).catch(() => {}) : null);
  useEffect(() => {
    api('/integrations/overview').then(setOverview).catch(fail);
    loadTokens(); loadIncoming(); loadWebhooks();
    api('/integrations/calendar').then(setCalendar).catch(() => {});
    api('/conversations').then((list) => setChats(list.filter((c) => c.kind === 'team' || c.kind === 'group'))).catch(() => {});
  }, [team.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (fn) => { setBusy(true); try { await fn(); } catch (e) { fail(e); } finally { setBusy(false); } };
  const mcpUrl = overview?.mcp_url || `${location.origin}/mcp`;
  const guide = ASSISTANTS.find(([id]) => id === assistant);

  return <div className="integrations">
    <section className="int-card int-hero" aria-labelledby="int-ai">
      <div className="int-head"><span className="int-badge"><Icon name="sparkle" size={18} /></span><div>
        <h3 id="int-ai">Connect your AI assistant</h3>
        <p className="hint">Let Claude, ChatGPT, Cursor or another assistant find your work, plan your day, update tasks, catch up on chats and write notebook pages for you. It acts as you, with your permissions, and you can disconnect it at any time.</p>
      </div></div>
      <label className="field">Agram MCP address<div className="int-code-row"><code data-no-tr>{mcpUrl}</code><Copy value={mcpUrl} /></div></label>
      <div className="int-tabs" role="tablist" aria-label="Choose your assistant">
        {ASSISTANTS.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={assistant === id} className={assistant === id ? 'on' : ''} onClick={() => setAssistant(id)}>{label}</button>)}
      </div>
      <div className="int-steps" role="tabpanel">{guide?.[2](mcpUrl)}</div>
      <p className="hint">When you connect, Agram asks which team the assistant may use and whether it may make changes or only read. Every change it makes is recorded in the team’s audit log.</p>
      <h4>Connected apps</h4>
      {tokens.apps.length ? <ul className="int-list">{tokens.apps.map((a) => <li key={a.grant_id}>
        <div><b>{a.name}</b><span className="hint">{a.scopes.includes('write') ? 'Can read and make changes' : 'Can read'} · connected {when(a.connected_at)} · last used {when(a.last_used_at)}</span></div>
        <button type="button" className="btn sm danger" onClick={() => run(async () => { await api(`/integrations/tokens/${a.id}`, { method: 'DELETE' }); toast?.(`${a.name} disconnected`); loadTokens(); })}>Disconnect</button>
      </li>)}</ul> : <p className="hint">No apps connected yet.</p>}
    </section>

    <section className="int-card" aria-labelledby="int-cal">
      <div className="int-head"><span className="int-badge"><Icon name="calendar" size={18} /></span><div>
        <h3 id="int-cal">Your calendar</h3>
        <p className="hint">See your Agram deadlines and events in Google Calendar, Outlook or Apple Calendar. The link is private to you and this team.</p>
      </div></div>
      {calendarUrl ? <ShowOnce title="Your calendar link" value={calendarUrl.url} extra={<div className="int-actions">
        <a className="btn sm" href={`https://calendar.google.com/calendar/r?cid=${encodeURIComponent(calendarUrl.webcal)}`} target="_blank" rel="noreferrer">Add to Google Calendar</a>
        <a className="btn sm" href={calendarUrl.webcal}>Open in Apple or Outlook</a>
      </div>} note="Calendars refresh this link every few hours. Anyone with the link can see these dates, so keep it private." /> : null}
      <div className="int-actions">
        <button type="button" className="btn sm primary" disabled={busy} onClick={() => run(async () => { setCalendarUrl(await api('/integrations/calendar', { method: 'POST' })); setCalendar({ active: true }); })}>{calendar?.active ? 'Make a new link' : 'Get calendar link'}</button>
        {calendar?.active && <button type="button" className="btn sm" disabled={busy} onClick={() => run(async () => { await api('/integrations/calendar', { method: 'DELETE' }); setCalendar({ active: false }); setCalendarUrl(null); toast?.('Calendar link turned off'); })}>Turn off</button>}
      </div>
      {calendar?.active && !calendarUrl && <p className="hint">A link is active{calendar.last_used_at ? `, last read ${when(calendar.last_used_at)}` : ''}. Making a new link turns the old one off.</p>}
    </section>

    <section className="int-card" aria-labelledby="int-in">
      <div className="int-head"><span className="int-badge"><Icon name="chat" size={18} /></span><div>
        <h3 id="int-in">Post into a chat from other apps</h3>
        <p className="hint">Get alerts, form entries, deploys and GitHub activity in a chat. Works with any tool that can post to a Slack or Discord webhook: just paste this address instead.</p>
      </div></div>
      {createdHook && <ShowOnce title={`Webhook address for ${createdHook.name}`} value={createdHook.url} extra={createdHook.secret ? <div className="int-github"><span>In GitHub: repository <b>Settings → Webhooks → Add webhook</b>. Paste the address, choose <b>application/json</b>, and use this secret:</span><div className="int-code-row"><code data-no-tr>{createdHook.secret}</code><Copy value={createdHook.secret} /></div></div> : <span className="hint">Try it: <code data-no-tr>{`curl -X POST -H "Content-Type: application/json" -d '{"text":"Hello from my app"}' ${createdHook.url}`}</code></span>} />}
      <form className="int-form" onSubmit={(e) => { e.preventDefault(); run(async () => { const r = await api('/integrations/incoming', { method: 'POST', body: { ...newHook, conversation_id: Number(newHook.conversation_id) } }); setCreatedHook({ ...r, name: newHook.name }); setNewHook({ name: '', conversation_id: '', kind: 'generic' }); loadIncoming(); }); }}>
        <label className="field">Name<input className="input" required maxLength={60} placeholder="e.g. GitHub or Uptime alerts" value={newHook.name} onChange={(e) => setNewHook({ ...newHook, name: e.target.value })} /></label>
        <label className="field">Chat<select className="input" required value={newHook.conversation_id} onChange={(e) => setNewHook({ ...newHook, conversation_id: e.target.value })} data-no-tr>
          <option value="">Choose a chat</option>{chats.map((c) => <option key={c.id} value={c.id}>{c.name || c.title || 'Everyone'}</option>)}
        </select></label>
        <label className="field">Type<select className="input" value={newHook.kind} onChange={(e) => setNewHook({ ...newHook, kind: e.target.value })}>
          <option value="generic">Any app (Slack-style)</option><option value="github">GitHub</option>
        </select></label>
        <button className="btn primary sm" disabled={busy}>Create address</button>
      </form>
      {incoming.length > 0 && <ul className="int-list">{incoming.map((h) => <li key={h.id}>
        <div><b>{h.name}</b><span className="hint">{h.kind === 'github' ? 'GitHub' : 'Any app'} · into {chats.find((c) => c.id === h.conversation_id)?.name || 'a chat'} · last used {when(h.last_used_at)} · ends in …{h.hint}</span></div>
        <button type="button" className="btn sm danger" onClick={() => run(async () => { await api(`/integrations/incoming/${h.id}`, { method: 'DELETE' }); loadIncoming(); })}>Remove</button>
      </li>)}</ul>}
    </section>

    {isAdmin && <section className="int-card" aria-labelledby="int-out">
      <div className="int-head"><span className="int-badge"><Icon name="link" size={18} /></span><div>
        <h3 id="int-out">Send events to other apps (webhooks)</h3>
        <p className="hint">Connect Zapier, Make, n8n or your own systems: Agram sends a signed message to your address when tasks, comments, events or projects change. Only admins can manage these.</p>
      </div></div>
      {createdWebhook && <ShowOnce title="Signing secret" value={createdWebhook.secret} note="Use it to check the X-Agram-Signature header: sha256 HMAC of “timestamp.body”. It is not shown again." />}
      <form className="int-form" onSubmit={(e) => { e.preventDefault(); run(async () => { const r = await api('/integrations/webhooks', { method: 'POST', body: newWebhook }); setCreatedWebhook(r); setNewWebhook({ url: '', events: ['*'], description: '' }); loadWebhooks(); }); }}>
        <label className="field int-wide">Address<input className="input" type="url" required placeholder="https://hooks.zapier.com/…" value={newWebhook.url} onChange={(e) => setNewWebhook({ ...newWebhook, url: e.target.value })} data-no-tr /></label>
        <label className="field">Description<input className="input" maxLength={120} placeholder="e.g. Zapier: new tasks to Sheets" value={newWebhook.description} onChange={(e) => setNewWebhook({ ...newWebhook, description: e.target.value })} /></label>
        <fieldset className="int-events"><legend>Events</legend>
          <label><input type="checkbox" checked={newWebhook.events.includes('*')} onChange={(e) => setNewWebhook({ ...newWebhook, events: e.target.checked ? ['*'] : [] })} /> All events</label>
          {!newWebhook.events.includes('*') && EVENTS.map((ev) => <label key={ev} data-no-tr><input type="checkbox" checked={newWebhook.events.includes(ev)} onChange={(e) => setNewWebhook({ ...newWebhook, events: e.target.checked ? [...newWebhook.events, ev] : newWebhook.events.filter((x) => x !== ev) })} /> {ev}</label>)}
        </fieldset>
        <button className="btn primary sm" disabled={busy}>Add webhook</button>
      </form>
      {webhooks.length > 0 && <ul className="int-list">{webhooks.map((w) => <li key={w.id}>
        <div><b data-no-tr>{w.url}</b><span className="hint">{w.description ? `${w.description} · ` : ''}{w.events.includes('*') ? 'All events' : w.events.join(', ')} · {w.active ? 'On' : 'Paused'}{w.last_status != null ? ` · last answer ${w.last_status}` : ''}{w.consecutive_failures ? ` · ${w.consecutive_failures} failed in a row` : ''}</span></div>
        <div className="int-actions">
          <button type="button" className="btn sm" onClick={() => run(async () => { const r = await api(`/integrations/webhooks/${w.id}/test`, { method: 'POST' }); toast?.(r.ok ? `Test delivered (${r.status})` : `Test failed: ${r.error || r.status}`, r.ok ? undefined : 'error'); loadWebhooks(); })}>Send test</button>
          <button type="button" className="btn sm" onClick={() => run(async () => { await api(`/integrations/webhooks/${w.id}`, { method: 'PATCH', body: { active: !w.active } }); loadWebhooks(); })}>{w.active ? 'Pause' : 'Turn on'}</button>
          <button type="button" className="btn sm danger" onClick={() => run(async () => { await api(`/integrations/webhooks/${w.id}`, { method: 'DELETE' }); loadWebhooks(); })}>Delete</button>
        </div>
      </li>)}</ul>}
    </section>}

    <section className="int-card" aria-labelledby="int-tokens">
      <div className="int-head"><span className="int-badge"><Icon name="lock" size={18} /></span><div>
        <h3 id="int-tokens">Personal API tokens</h3>
        <p className="hint">For scripts and tools that use Agram’s API. A token acts as you. It can only reach your work (never your password, security settings or admin pages), and every change it makes is recorded in the audit log. <a href={overview?.openapi_url || '/api/v1/openapi.json'} target="_blank" rel="noreferrer">API description (OpenAPI)</a></p>
      </div></div>
      {createdToken && <ShowOnce title={`Token “${createdToken.name}”`} value={createdToken.token} />}
      <form className="int-form" onSubmit={(e) => { e.preventDefault(); run(async () => { const r = await api('/integrations/tokens', { method: 'POST', body: { name: newToken.name, write: newToken.write, team_id: newToken.team === 'this' ? team.id : null, expires_in_days: newToken.days ? Number(newToken.days) : null } }); setCreatedToken(r); setNewToken({ name: '', write: false, team: 'this', days: '' }); loadTokens(); }); }}>
        <label className="field">Name<input className="input" required maxLength={80} placeholder="e.g. Reporting script" value={newToken.name} onChange={(e) => setNewToken({ ...newToken, name: e.target.value })} /></label>
        <label className="field">Access<select className="input" value={newToken.write ? 'write' : 'read'} onChange={(e) => setNewToken({ ...newToken, write: e.target.value === 'write' })}>
          <option value="read">Read only</option><option value="write">Read and make changes</option>
        </select></label>
        <label className="field">Team<select className="input" value={newToken.team} onChange={(e) => setNewToken({ ...newToken, team: e.target.value })}>
          <option value="this">Only {team.name}</option><option value="all">All my teams</option>
        </select></label>
        <label className="field">Expires<select className="input" value={newToken.days} onChange={(e) => setNewToken({ ...newToken, days: e.target.value })}>
          <option value="30">In 30 days</option><option value="90">In 90 days</option><option value="365">In a year</option><option value="">Never</option>
        </select></label>
        <button className="btn primary sm" disabled={busy}>Create token</button>
      </form>
      {tokens.personal.length > 0 && <ul className="int-list">{tokens.personal.map((t) => <li key={t.id}>
        <div><b>{t.name}</b><span className="hint">{t.scopes.includes('write') ? 'Read and write' : 'Read only'} · ends in …{t.hint} · created {when(t.created_at)} · last used {when(t.last_used_at)}</span></div>
        <button type="button" className="btn sm danger" onClick={() => run(async () => { await api(`/integrations/tokens/${t.id}`, { method: 'DELETE' }); loadTokens(); })}>Revoke</button>
      </li>)}</ul>}
    </section>
  </div>;
}
