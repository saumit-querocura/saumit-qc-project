// Integrations & AI: connect an AI assistant over MCP, automation tools, GitHub, calendars and the API.
// A gallery of connectors, each with guided setup that does the work in place (creates the address, the link or
// the token), then a "Manage" area for everything already connected. Also exports the Home card.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, getServerUrl } from '../api.js';
import { useStore } from '../store.jsx';
import { Icon } from './ui.jsx';
import { ConnectorLogo } from './ConnectorLogo.jsx';
import ImportCsv from './ImportCsv.jsx';
import { lookFor, tileColor } from './connector-marks.js';
import { prefersLessMotion } from '../section-transition.js';
import './integrations.css';

const EVENTS = ['task.created', 'task.updated', 'task.deleted', 'comment.created', 'event.created', 'event.updated', 'event.deleted', 'project.updated', 'project.deleted'];
const when = (iso) => (iso ? new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : 'never');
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

const CATEGORIES = [['all', 'All'], ['ai', 'AI assistants'], ['chat', 'Team chats'], ['move', 'Move to Agram'], ['automation', 'Automation'], ['alerts', 'Code & alerts'], ['forms', 'Forms & sheets'], ['calendar', 'Calendars'], ['developer', 'Developers']];

// Each connector: its brand mark (from Simple Icons, when the brand allows it) or a lettered tile, what it does,
// and which setup it uses. `how` gives tool-specific steps for chat webhooks.
const CONNECTORS = [
  { id: 'claude', name: 'Claude', cat: 'ai', brand: 'claude', setup: 'mcp', blurb: 'Plan your day, update tasks and write notes from a chat with Claude.' },
  { id: 'chatgpt', name: 'ChatGPT', cat: 'ai', color: '#10a37f', mark: 'G', setup: 'mcp', blurb: 'Let ChatGPT find your work and act on it with your permissions.' },
  { id: 'claude-code', name: 'Claude Code', cat: 'ai', brand: 'anthropic', setup: 'mcp', blurb: 'Create tasks and update progress right from your terminal.' },
  { id: 'gemini', name: 'Gemini CLI', cat: 'ai', brand: 'googlegemini', setup: 'mcp', blurb: 'Google’s Gemini in your terminal, working with your Agram tasks.' },
  { id: 'cursor', name: 'Cursor', cat: 'ai', brand: 'cursor', setup: 'mcp', blurb: 'Link code changes to tasks and post updates while you build.' },
  { id: 'vscode', name: 'VS Code', cat: 'ai', color: '#0a64b8', mark: 'VS', setup: 'mcp', blurb: 'Use Agram from Copilot agent mode and other VS Code assistants.' },
  { id: 'copilot', name: 'GitHub Copilot', cat: 'ai', brand: 'githubcopilot', setup: 'mcp', blurb: 'Copilot agent mode can read and update your tasks as it works.' },
  { id: 'windsurf', name: 'Windsurf', cat: 'ai', brand: 'windsurf', setup: 'mcp', blurb: 'Cascade picks up the task, then reports back in Agram.' },
  { id: 'zed', name: 'Zed', cat: 'ai', brand: 'zedindustries', setup: 'mcp', blurb: 'Zed’s agent panel with your team’s tasks and notes in reach.' },
  { id: 'jetbrains', name: 'JetBrains AI', cat: 'ai', brand: 'jetbrains', setup: 'mcp', blurb: 'AI Assistant in IntelliJ, PyCharm and friends, connected to Agram.' },
  { id: 'mistral', name: 'Le Chat', cat: 'ai', brand: 'mistralai', setup: 'mcp', blurb: 'Mistral’s Le Chat with Agram as a custom connector.' },
  { id: 'raycast', name: 'Raycast', cat: 'ai', brand: 'raycast', setup: 'mcp', blurb: 'Ask Raycast AI about your work from anywhere on your Mac.' },
  { id: 'mcp', name: 'Any MCP app', cat: 'ai', color: '#7c3aed', mark: 'MCP', setup: 'mcp', blurb: 'Any assistant that supports remote MCP servers with sign-in.' },
  { id: 'slack', name: 'Slack', cat: 'chat', setup: 'webhook', format: 'slack', blurb: 'Post new tasks, finished work, comments and events into a Slack channel.' },
  { id: 'teams', name: 'Microsoft Teams', cat: 'chat', setup: 'webhook', format: 'teams', blurb: 'Send Agram updates to a Teams channel as tidy cards.' },
  { id: 'discord', name: 'Discord', cat: 'chat', brand: 'discord', setup: 'webhook', format: 'discord', blurb: 'Keep a Discord channel up to date with your team’s work.' },
  { id: 'googlechat', name: 'Google Chat', cat: 'chat', brand: 'googlechat', setup: 'webhook', format: 'googlechat', blurb: 'Share task and event updates in a Google Chat space.' },
  { id: 'mattermost', name: 'Mattermost', cat: 'chat', brand: 'mattermost', setup: 'webhook', format: 'slack', blurb: 'Updates in your own Mattermost, through its incoming webhooks.' },
  { id: 'rocketchat', name: 'Rocket.Chat', cat: 'chat', brand: 'rocketdotchat', setup: 'webhook', format: 'slack', blurb: 'Updates in a Rocket.Chat channel, through an incoming integration.' },
  { id: 'trello', name: 'Trello', cat: 'move', brand: 'trello', setup: 'import', blurb: 'Bring boards over with their lists, labels, members, due dates and checklists.' },
  { id: 'asana', name: 'Asana', cat: 'move', brand: 'asana', setup: 'import', blurb: 'Move projects with sections, assignees, tags and finished work.' },
  { id: 'jira', name: 'Jira', cat: 'move', brand: 'jira', setup: 'import', blurb: 'Import issues with status, priority, labels, estimates and their keys.' },
  { id: 'clickup', name: 'ClickUp', cat: 'move', brand: 'clickup', setup: 'import', blurb: 'Import tasks with statuses, assignees, priorities and time estimates.' },
  { id: 'todoist', name: 'Todoist', cat: 'move', brand: 'todoist', setup: 'import', blurb: 'Bring projects over with sections, notes, priorities and dates.' },
  { id: 'notion', name: 'Notion', cat: 'move', brand: 'notion', setup: 'import', blurb: 'Turn a Notion task database into Agram tasks.' },
  { id: 'monday', name: 'monday.com', cat: 'move', setup: 'import', blurb: 'Move boards with people, status, dates and timelines.' },
  { id: 'spreadsheet', name: 'Any spreadsheet', cat: 'move', brand: 'googlesheets', setup: 'import', blurb: 'Excel, Google Sheets or Linear: save as CSV and match the columns.' },
  { id: 'zapier', name: 'Zapier', cat: 'automation', brand: 'zapier', setup: 'webhook', blurb: 'Start Zaps when tasks change; create tasks from 7,000+ apps.' },
  { id: 'make', name: 'Make', cat: 'automation', brand: 'make', setup: 'webhook', blurb: 'Build visual scenarios that react to your team’s work.' },
  { id: 'n8n', name: 'n8n', cat: 'automation', brand: 'n8n', setup: 'webhook', blurb: 'Self-hosted workflows with Agram events and the API.' },
  { id: 'ifttt', name: 'IFTTT', cat: 'automation', brand: 'ifttt', setup: 'incoming', blurb: 'Applets that post into a chat: weather, smart home, RSS and more.',
    how: <ol><li>Create an Applet. For <b>Then</b>, choose <b>Webhooks → Make a web request</b>.</li><li>URL: the address above · Method: <b>POST</b> · Content type: <b>application/json</b>.</li><li>Body: <code>{'{"text": "{{EventName}}: {{Value1}}"}'}</code> (use the ingredients you like).</li></ol> },
  { id: 'github', name: 'GitHub', cat: 'alerts', brand: 'github', setup: 'github', blurb: 'Pull requests, pushes, issues, releases and failed builds in a chat.' },
  { id: 'gitlab', name: 'GitLab', cat: 'alerts', brand: 'gitlab', setup: 'gitlab', blurb: 'Merge requests, pushes, issues, releases and failed pipelines in a chat.' },
  { id: 'grafana', name: 'Grafana', cat: 'alerts', brand: 'grafana', setup: 'incoming', blurb: 'Alerts from your dashboards, straight into the team chat.',
    how: <ol><li>In Grafana, open <b>Alerting → Contact points → Add contact point</b>.</li><li>Choose the <b>Slack</b> integration and paste the address above as <b>Webhook URL</b>.</li><li>Use <b>Test</b>, then add the contact point to a notification policy.</li></ol> },
  { id: 'sentry', name: 'Sentry', cat: 'alerts', brand: 'sentry', setup: 'incoming', blurb: 'New errors and regressions where your team can pick them up.',
    how: <ol><li>In Sentry, open your project’s <b>Settings → Legacy integrations → WebHooks</b>.</li><li>Paste the address above and save.</li><li>Create an alert rule with the action <b>Send a notification via WebHooks</b>.</li></ol> },
  { id: 'datadog', name: 'Datadog', cat: 'alerts', brand: 'datadog', setup: 'incoming', blurb: 'Monitors and incidents posted to the people who fix them.',
    how: <ol><li>In Datadog, open <b>Integrations → Webhooks</b> and add a webhook named <b>agram</b> with the address above.</li><li>Set the payload to <code>{'{"text": "$EVENT_TITLE $LINK"}'}</code>.</li><li>Mention <code>@webhook-agram</code> in a monitor’s message.</li></ol> },
  { id: 'netlify', name: 'Netlify', cat: 'alerts', brand: 'netlify', setup: 'incoming', blurb: 'Deploy started, succeeded or failed, in the project chat.',
    how: <ol><li>In Netlify, open <b>Project configuration → Notifications → Slack integration</b>.</li><li>Choose the deploy events and paste the address above as the <b>Slack incoming webhook URL</b>.</li></ol> },
  { id: 'jenkins', name: 'Jenkins', cat: 'alerts', brand: 'jenkins', setup: 'incoming', blurb: 'Build results from your pipelines, posted to the team.',
    how: <><ol><li>Install the <b>HTTP Request</b> plugin, then add a step at the end of your pipeline:</li></ol><CodeBlock value={`httpRequest url: env.AGRAM_WEBHOOK, httpMode: 'POST', contentType: 'APPLICATION_JSON',\n  requestBody: '{"text": "' + env.JOB_NAME + ' #' + env.BUILD_NUMBER + ': ' + currentBuild.currentResult + ' ' + env.BUILD_URL + '"}'`} /><p className="hint">Keep the address above in a Jenkins credential and expose it as AGRAM_WEBHOOK.</p></> },
  { id: 'discord-style', name: 'Discord-style webhooks', cat: 'alerts', brand: 'discord', setup: 'incoming', blurb: 'Tools that post to a Discord webhook can post here instead.',
    how: <ol><li>Wherever your tool asks for a <b>Discord webhook URL</b>, paste the address above.</li><li>Agram reads <code>content</code> and embeds, and shows them as one message.</li></ol> },
  { id: 'slack-hooks', name: 'Slack-style webhooks', cat: 'alerts', color: '#4a154b', mark: '#', setup: 'incoming', blurb: 'Tools that post to Slack work here too: paste the Agram address.',
    how: <ol><li>Wherever your tool asks for a <b>Slack incoming webhook URL</b>, paste the address above.</li><li>Agram reads <code>text</code>, blocks and attachments, and keeps links readable.</li></ol> },
  { id: 'alerts', name: 'Uptime & other alerts', cat: 'alerts', color: '#d97706', mark: '!', setup: 'incoming', blurb: 'Uptime monitors, status pages, bots and anything that can POST JSON or text.' },
  { id: 'googleforms', name: 'Google Forms', cat: 'forms', brand: 'googleforms', setup: 'incoming', blurb: 'Every new form response posted to a chat, ready to act on.', script: 'forms' },
  { id: 'googlesheets', name: 'Google Sheets', cat: 'forms', brand: 'googlesheets', setup: 'token', blurb: 'Pull your team’s tasks into a sheet for reports and charts.', script: 'sheets' },
  { id: 'google', name: 'Google Calendar', cat: 'calendar', brand: 'googlecalendar', setup: 'calendar', blurb: 'Your deadlines and events next to the rest of your day.' },
  { id: 'outlook', name: 'Outlook', cat: 'calendar', color: '#0f6cbd', mark: 'O', setup: 'calendar', blurb: 'Subscribe in Outlook on the web or the desktop app.' },
  { id: 'apple', name: 'Apple Calendar', cat: 'calendar', brand: 'apple', setup: 'calendar', blurb: 'On your iPhone, iPad and Mac, always up to date.' },
  { id: 'ical', name: 'Any iCal calendar', cat: 'calendar', setup: 'subscribe', blurb: 'See another calendar’s events in Agram, from any app with an .ics address.' },
  { id: 'api', name: 'Agram API', cat: 'developer', color: '#0b2240', mark: '{ }', setup: 'token', blurb: 'Personal tokens and a documented REST API for your own tools.' },
  { id: 'postman', name: 'Postman', cat: 'developer', brand: 'postman', setup: 'token', blurb: 'Import the Agram API and try every request in a minute.', script: 'postman' },
  { id: 'openapi', name: 'OpenAPI & SDKs', cat: 'developer', brand: 'swagger', setup: 'token', blurb: 'Generate a client in any language from the OpenAPI description.', script: 'openapi' },
  { id: 'webhooks', name: 'Custom webhooks', cat: 'developer', color: '#334155', mark: '↗', setup: 'webhook', blurb: 'Signed events sent to any address you choose.' },
];

const MCP_STEPS = {
  claude: (url) => <ol><li>In Claude, open <b>Settings → Connectors</b> and choose <b>Add custom connector</b>.</li><li>Name it <b>Agram</b>, paste <code data-no-tr>{url}</code> and choose <b>Add</b>.</li><li>Choose <b>Connect</b>. Agram opens: pick your team and approve.</li><li>In a chat, turn on Agram from the tools menu and ask away.</li></ol>,
  chatgpt: (url) => <ol><li>In ChatGPT, open <b>Settings → Connectors</b>. If you don’t see “Create”, turn on <b>Developer mode</b> under Advanced.</li><li>Create a connector named <b>Agram</b> with <code data-no-tr>{url}</code> and <b>OAuth</b> sign-in.</li><li>Agram opens: pick your team and approve.</li></ol>,
  'claude-code': (url) => <><ol><li>Run this in your terminal:</li></ol><CodeLine value={`claude mcp add --transport http agram ${url}`} /><ol start={2}><li>In Claude Code, type <code>/mcp</code>, choose <b>agram</b> and sign in.</li></ol></>,
  cursor: (url) => { const json = JSON.stringify({ mcpServers: { agram: { url } } }, null, 2); return <><ol><li>Open <b>Cursor Settings → MCP</b> and add a new server, or put this in <code>~/.cursor/mcp.json</code>:</li></ol><CodeBlock value={json} /><ol start={2}><li>Cursor asks you to sign in: approve in Agram.</li></ol></>; },
  vscode: (url) => { const json = JSON.stringify({ servers: { agram: { type: 'http', url } } }, null, 2); return <><ol><li>Run <b>MCP: Add Server</b> from the command palette and choose <b>HTTP</b>, or add this to <code>.vscode/mcp.json</code>:</li></ol><CodeBlock value={json} /><ol start={2}><li>Start the server and sign in when asked.</li></ol></>; },
  copilot: (url) => { const json = JSON.stringify({ servers: { agram: { type: 'http', url } } }, null, 2); return <><ol><li>In VS Code, add Agram to <code>.vscode/mcp.json</code> (or <b>MCP: Add Server → HTTP</b>):</li></ol><CodeBlock value={json} /><ol start={2}><li>Open Copilot Chat in <b>Agent</b> mode, start the server and sign in.</li></ol></>; },
  gemini: (url) => { const json = JSON.stringify({ mcpServers: { agram: { httpUrl: url } } }, null, 2); return <><ol><li>Add Agram to <code>~/.gemini/settings.json</code>:</li></ol><CodeBlock value={json} /><ol start={2}><li>Start <code>gemini</code> and run <code>/mcp auth agram</code> to sign in.</li></ol></>; },
  windsurf: (url) => { const json = JSON.stringify({ mcpServers: { agram: { serverUrl: url } } }, null, 2); return <><ol><li>Open <b>Windsurf Settings → Cascade → MCP servers → View raw config</b> and add:</li></ol><CodeBlock value={json} /><ol start={2}><li>Refresh the servers and sign in when asked.</li></ol></>; },
  zed: (url) => { const json = JSON.stringify({ context_servers: { agram: { url } } }, null, 2); return <><ol><li>Open Zed’s <b>Agent Panel → Settings → Add custom server</b>, or add to <code>settings.json</code>:</li></ol><CodeBlock value={json} /><ol start={2}><li>Sign in when Zed asks.</li></ol></>; },
  jetbrains: (url) => <ol><li>In your JetBrains IDE, open <b>Settings → Tools → AI Assistant → Model Context Protocol (MCP)</b>.</li><li>Add a server with the address <code data-no-tr>{url}</code> (HTTP).</li><li>Sign in when asked, then use it from the AI Assistant chat.</li></ol>,
  mistral: (url) => <ol><li>In Le Chat, open <b>Intelligence → Connectors → Add connector → Custom MCP connector</b>.</li><li>Name it <b>Agram</b> and paste <code data-no-tr>{url}</code>.</li><li>Choose <b>Connect</b> and approve in Agram.</li></ol>,
  raycast: (url) => <ol><li>In Raycast, run <b>Install Server</b> (MCP) and choose <b>HTTP</b>.</li><li>Name it <b>Agram</b> and paste <code data-no-tr>{url}</code>.</li><li>Mention <b>@agram</b> in Raycast AI and sign in the first time.</li></ol>,
  mcp: (url) => <ol><li>Add a remote MCP server with the address <code data-no-tr>{url}</code>.</li><li>Choose OAuth sign-in. Agram supports dynamic client registration and PKCE.</li><li>Apps that only take a token can use a personal API token in an <code>Authorization: Bearer</code> header.</li></ol>,
};
const FORMAT_LABEL = { slack: 'Slack-style', discord: 'Discord', teams: 'Teams card', googlechat: 'Google Chat' };
const WEBHOOK_STEPS = {
  slack: <ol><li>Open <b>api.slack.com/apps</b>, create an app for your workspace and turn on <b>Incoming Webhooks</b>.</li><li>Choose <b>Add New Webhook to Workspace</b>, pick the channel and copy the address.</li><li>Paste it below and press <b>Send test</b>.</li></ol>,
  teams: <ol><li>In the Teams channel, open <b>⋯ → Workflows</b> and choose <b>Post to a channel when a webhook request is received</b>.</li><li>Pick the team and channel, finish, and copy the address it shows.</li><li>Paste it below and press <b>Send test</b>.</li></ol>,
  discord: <ol><li>In Discord, open <b>Server Settings → Integrations → Webhooks → New Webhook</b>.</li><li>Choose the channel and press <b>Copy Webhook URL</b>.</li><li>Paste it below and press <b>Send test</b>.</li></ol>,
  googlechat: <ol><li>In the Google Chat space, open the space name → <b>Apps &amp; integrations → Webhooks → Add webhook</b>.</li><li>Name it <b>Agram</b>, save and copy the address. (Google Workspace accounts only.)</li><li>Paste it below and press <b>Send test</b>.</li></ol>,
  mattermost: <ol><li>In Mattermost, open <b>Integrations → Incoming Webhooks → Add Incoming Webhook</b>.</li><li>Choose the channel, save and copy the address.</li><li>Paste it below and press <b>Send test</b>.</li></ol>,
  rocketchat: <ol><li>In Rocket.Chat, open <b>Administration → Integrations → New → Incoming</b>.</li><li>Turn it on, choose the channel, save and copy the <b>Webhook URL</b>.</li><li>Paste it below and press <b>Send test</b>.</li></ol>,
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
// Every connector's logo (or Agram's own glyph where a brand doesn't allow its mark) comes from connector-marks.js
const colorOf = (c) => tileColor(lookFor({ id: c.id, name: c.name }));
const Tile = ({ c, size = 44 }) => <ConnectorLogo c={c} size={size} />;
// A small logo with the status dot on its corner, for the Connected list
const Badge = ({ dot = 'on', ...logo }) => <span className="conn-stack"><ConnectorLogo size={30} {...logo} /><span className={`int-dot ${dot}`} aria-hidden="true" /></span>;

// Where each calendar app keeps the private address of a calendar
const SUBSCRIBE_STEPS = {
  google: <ol><li>In Google Calendar on a computer, open <b>Settings</b> and choose your calendar under <b>Settings for my calendars</b>.</li><li>In <b>Integrate calendar</b>, copy <b>Secret address in iCal format</b>.</li></ol>,
  outlook: <ol><li>In Outlook on the web, open <b>Settings → Calendar → Shared calendars</b>.</li><li>Under <b>Publish a calendar</b>, choose the calendar and <b>Can view all details</b>, then <b>Publish</b> and copy the <b>ICS</b> link.</li></ol>,
  apple: <ol><li>On a Mac, open Calendar, Control-click the calendar and choose <b>Share Calendar → Public Calendar</b>.</li><li>Copy the <b>webcal://</b> address it shows.</li></ol>,
  ical: <ol><li>In your calendar app, find the calendar’s private <b>iCal</b>, <b>ICS</b> or <b>webcal</b> address.</li><li>Paste it below. Agram reads it every 15 minutes.</li></ol>,
};

/** Calendars from other apps shown inside Agram's calendar, only to you. */
function SubscribeCalendars({ provider, name, reload, first = false }) {
  const { toast } = useStore();
  const [list, setList] = useState(null);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api('/calendars').then(setList).catch(() => setList([])), []);
  useEffect(() => { load(); }, [load]);
  const add = async (e) => {
    e.preventDefault();
    setBusy(true);
    try { const c = await api('/calendars', { method: 'POST', body: { url } }); setUrl(''); toast?.(`${c.name} now shows in your Agram calendar`); load(); reload?.(); }
    catch (err) { toast?.(err.message, 'error'); } finally { setBusy(false); }
  };
  return <section className="int-subscribe" aria-labelledby={`sub-${provider}`}>
    <h4 id={`sub-${provider}`}>{first ? 'See another calendar in Agram' : `And the other way: see ${name} in Agram`}</h4>
    <p className="hint">Its events show in Agram’s calendar next to your team’s, so clashes are easy to spot. Only you see them, and Agram never changes that calendar.</p>
    <div className="int-steps">{SUBSCRIBE_STEPS[provider] || SUBSCRIBE_STEPS.ical}</div>
    <form className="int-form" onSubmit={add}>
      <label className="field int-wide">Calendar address<input className="input" required placeholder="https://… or webcal://…" value={url} onChange={(e) => setUrl(e.target.value)} data-no-tr /></label>
      <button className="btn primary" disabled={busy || !url.trim()}>{busy ? 'Checking…' : 'Show in Agram'}</button>
    </form>
    {!!list?.length && <ul className="int-calendars">{list.map((c) => <li key={c.id}>
      <i style={{ background: c.color }} aria-hidden="true" />
      <div><b>{c.name}</b><span className="hint">{c.last_error ? `Couldn’t read it: ${c.last_error}` : `Events: ${c.event_count} · from ${c.host}`}</span></div>
      <button type="button" className="btn sm danger" onClick={async () => { await api(`/calendars/${c.id}`, { method: 'DELETE' }).catch(() => {}); load(); reload?.(); }} aria-label={`Stop showing ${c.name}`}>Remove</button>
    </li>)}</ul>}
  </section>;
}

/** All integration data for the current team, loaded once and refreshed after changes. */
function useIntegrations() {
  const { team, isAdmin, subscribe } = useStore();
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
  // Someone may have just disconnected Agram inside Claude: look again when they come back to this window
  useEffect(() => {
    const again = () => { if (!document.hidden) load(); };
    const stop = subscribe((m) => { if (m.type === 'integrations:changed') load(); });
    const timer = setInterval(again, 60000);
    window.addEventListener('focus', again);
    document.addEventListener('visibilitychange', again);
    return () => { stop?.(); clearInterval(timer); window.removeEventListener('focus', again); document.removeEventListener('visibilitychange', again); };
  }, [load, subscribe]);
  return [state, load];
}

function statusOf(c, s, isAdmin) {
  if (!s.loaded) return null;
  const apps = s.tokens.apps.filter((a) => a.live);
  if (c.setup === 'mcp') {
    const match = apps.find((a) => a.name.toLowerCase().includes(c.name.toLowerCase().split(' ')[0]));
    if (c.id === 'mcp') return apps.length ? { on: true, text: `${apps.length} connected` } : null;
    return match ? { on: true, text: 'Connected' } : null;
  }
  if (c.setup === 'calendar') return s.calendar?.active ? { on: true, text: 'Link on' } : null;
  if (c.setup === 'github' || c.setup === 'gitlab') return s.incoming.some((h) => h.kind === c.setup) ? { on: true, text: 'Connected' } : null;
  if (c.setup === 'incoming') { const n = s.incoming.filter((h) => h.kind === 'generic' && h.name.toLowerCase() === c.name.toLowerCase()).length; return n ? { on: true, text: `${n} address${n === 1 ? '' : 'es'}` } : null; }
  if (c.setup === 'webhook') { if (!isAdmin) return { on: false, text: 'Admins' }; const n = c.id === 'webhooks' ? s.webhooks.length : s.webhooks.filter((w) => (w.description || '').toLowerCase() === c.name.toLowerCase()).length; return n ? { on: true, text: `${n} webhook${n === 1 ? '' : 's'}` } : null; }
  if (c.setup === 'token') { const n = s.tokens.personal.length; return n ? { on: true, text: `${n} token${n === 1 ? '' : 's'}` } : null; }
  return null;
}

// ---- Setup panel ------------------------------------------------------------------------------
function SetupPanel({ connector: c, state, reload, onClose, leaving }) {
  const { toast, isAdmin, canManage, team } = useStore();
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
  } else if (c.setup === 'import') {
    body = canManage ? <ImportCsv /> : <p className="int-lead">Ask a team admin or manager to import from {c.name}: imported tasks are shared with the whole team.</p>;
  } else if (c.setup === 'webhook') {
    body = !isAdmin ? <p className="int-lead">Ask a team admin to connect {c.name}: webhooks send the whole team’s task activity, so only admins can set them up. You can still use a personal API token to create tasks from {c.name}.</p> : <>
      <p className="int-lead">{c.format ? `Agram posts a short message in ${c.name} when a task is added, moves along or is done, when someone comments, and when an event is planned. Private tasks are never posted.` : `Agram sends a signed message to ${c.name} whenever tasks, comments, events or projects change.`}</p>
      <div className="int-steps">{WEBHOOK_STEPS[c.id] || WEBHOOK_STEPS.webhooks}</div>
      {c.format && <div className="int-preview" aria-label={`How it looks in ${c.name}`}><b>✅ Done: Send the April invoices</b><span>Completed by Asha · Open in Agram</span></div>}
      {made?.secret && <ShowOnce title="Signing secret" value={made.secret} note="Use it to check X-Agram-Signature. It isn’t shown again." />}
      <form className="int-form" onSubmit={(e) => { e.preventDefault(); run(async () => { const r = await api('/integrations/webhooks', { method: 'POST', body: { url: form.url, events: form.events?.length ? form.events : ['*'], description: c.name, ...(c.format ? { format: c.format } : {}) } }); setMade(r); setForm({}); reload(); }); }}>
        <label className="field int-wide">{c.name} address<input className="input" type="url" required placeholder="https://…" value={form.url || ''} onChange={(e) => setForm({ ...form, url: e.target.value })} data-no-tr /></label>
        <fieldset className="int-events int-wide"><legend>Events</legend>
          <label><input type="checkbox" checked={!form.events?.length} onChange={(e) => setForm({ ...form, events: e.target.checked ? [] : ['task.created'] })} /> All events</label>
          {!!form.events?.length && EVENTS.map((ev) => <label key={ev} data-no-tr><input type="checkbox" checked={form.events.includes(ev)} onChange={(e) => setForm({ ...form, events: e.target.checked ? [...form.events, ev] : form.events.filter((x) => x !== ev) })} /> {ev}</label>)}
        </fieldset>
        <button className="btn primary" disabled={busy}>Connect {c.name}</button>
      </form>
      {made && <button type="button" className="btn" disabled={busy} onClick={() => run(async () => { const r = await api(`/integrations/webhooks/${made.id}/test`, { method: 'POST' }); toast?.(r.ok ? `Test delivered to ${c.name}` : `Test failed: ${r.error || r.status}`, r.ok ? 'info' : 'error'); reload(); })}>Send test</button>}
    </>;
  } else if (c.setup === 'incoming' || c.setup === 'github' || c.setup === 'gitlab') {
    const code = c.setup === 'incoming' ? null : c.setup; // 'github' | 'gitlab'
    const lead = code ? `Your team sees ${code === 'github' ? 'pull requests' : 'merge requests'}, pushes, issues, releases and failed ${code === 'github' ? 'builds' : 'pipelines'} in the chat where you already talk about the code.`
      : `${c.blurb} Messages arrive in the chat you choose, marked with the name you give it.`;
    const codeSteps = code === 'github'
      ? <ol><li>In GitHub, open the repository’s (or organisation’s) <b>Settings → Webhooks → Add webhook</b>.</li><li>Paste the address, set <b>Content type</b> to <b>application/json</b> and paste the secret.</li><li>Choose <b>Send me everything</b> or pick events, then <b>Add webhook</b>. GitHub sends a ping that appears in the chat.</li></ol>
      : <ol><li>In GitLab, open the project’s <b>Settings → Webhooks → Add new webhook</b>.</li><li>Paste the address and put the secret in <b>Secret token</b>.</li><li>Tick <b>Push</b>, <b>Merge request</b>, <b>Issues</b>, <b>Comments</b>, <b>Pipeline</b> and <b>Releases</b> events, then <b>Add webhook</b> and <b>Test</b>.</li></ol>;
    const formsScript = made && c.script === 'forms' ? `// Extensions → Apps Script in your form. Run once to authorise, then add a trigger:
// Triggers → Add trigger → onFormSubmit → From form → On form submit
function onFormSubmit(e) {
  const lines = e.response.getItemResponses().map((r) => r.getItem().getTitle() + ': ' + r.getResponse());
  UrlFetchApp.fetch('${made.url}', {
    method: 'post', contentType: 'application/json',
    payload: JSON.stringify({ text: 'New response to ' + FormApp.getActiveForm().getTitle() + '\\n' + lines.join('\\n') }),
  });
}` : null;
    const genericSteps = c.how || <ol><li>Create the address here.</li><li>In your tool, choose a Slack, Discord or custom webhook and paste it.</li><li>Messages arrive in the chat, marked with the name you chose. JSON with <code>text</code>, or plain text, works.</li></ol>;
    body = <>
      <p className="int-lead">{lead}</p>
      {made ? <ShowOnce title="Your webhook address" value={made.url} note="Keep it private: anyone with the address can post into the chat.">
        {made.secret && <><span>{code === 'gitlab' ? 'Secret token' : 'Secret'} for {c.name}:</span><CodeLine value={made.secret} /></>}
        {!code && !c.script && <div className="int-actions"><button type="button" className="btn sm" disabled={busy} onClick={() => run(async () => { const r = await fetch(made.url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: `Hello from ${made.name}. This webhook works.` }) }); if (!r.ok) throw new Error('The test message could not be posted'); toast?.('Test message posted'); })}>Post a test message</button></div>}
      </ShowOnce> : <form className="int-form" onSubmit={(e) => { e.preventDefault(); run(async () => { const name = form.name || c.name; const r = await api('/integrations/incoming', { method: 'POST', body: { name, conversation_id: Number(form.chat || defaultChat), kind: code || 'generic' } }); setMade({ ...r, name }); reload(); }); }}>
        <label className="field">Name<input className="input" maxLength={60} placeholder={c.name} value={form.name || ''} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
        <label className="field">Post into<select className="input" required value={form.chat || defaultChat} onChange={(e) => setForm({ ...form, chat: e.target.value })} data-no-tr>
          {state.chats.map((ch) => <option key={ch.id} value={ch.id}>{ch.name || ch.title || 'Everyone'}</option>)}
        </select></label>
        <button className="btn primary" disabled={busy || !state.chats.length}>Create address</button>
      </form>}
      {formsScript ? <><h4>Add this script to your form</h4><CodeBlock value={formsScript} /></> : c.script === 'forms' ? <div className="int-steps"><ol><li>Create the address here.</li><li>We’ll give you a short Apps Script to paste into your form; it posts each new response.</li></ol></div> : null}
      {!formsScript && c.script !== 'forms' && <><h4>{made ? 'Now, in ' + c.name : 'How it works'}</h4><div className="int-steps">{code ? codeSteps : genericSteps}</div></>}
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
      <SubscribeCalendars provider={c.id} name={c.name} reload={reload} />
    </>;
  } else if (c.setup === 'subscribe') {
    body = <SubscribeCalendars provider="ical" name="another calendar" reload={reload} first />;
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
      <h4>{c.script === 'sheets' ? 'Add this to your sheet' : c.script === 'postman' ? 'In Postman' : c.script === 'openapi' ? 'Generate a client' : 'Try it'}</h4>
      {c.script === 'sheets' ? <><div className="int-steps"><ol><li>Create a read-only token above (choose <b>Read only</b>).</li><li>In your sheet, open <b>Extensions → Apps Script</b>, paste this, put your token in place of <code>YOUR_TOKEN</code> and run <b>agramTasks</b>.</li><li>Add a time-driven trigger to refresh it every hour.</li></ol></div>
        <CodeBlock value={`function agramTasks() {
  const res = UrlFetchApp.fetch('${publicBase()}/api/tasks?include_done=1', {
    headers: { Authorization: 'Bearer YOUR_TOKEN' },
  });
  const tasks = JSON.parse(res.getContentText());
  const rows = tasks.map((t) => [t.id, t.title, t.status, t.priority, t.due_date || '', (t.assignees || []).map((a) => a.name).join(', ')]);
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Agram') || SpreadsheetApp.getActiveSpreadsheet().insertSheet('Agram');
  sheet.clearContents();
  sheet.getRange(1, 1, 1, 6).setValues([['ID', 'Task', 'Status', 'Priority', 'Due', 'Assigned to']]);
  if (rows.length) sheet.getRange(2, 1, rows.length, 6).setValues(rows);
}`} /></>
      : c.script === 'postman' ? <div className="int-steps"><ol><li>In Postman choose <b>Import</b> and paste the link below. Postman builds a collection with every request.</li><li>Open the collection’s <b>Authorization</b> tab, choose <b>Bearer Token</b> and paste a token from above.</li><li>Send <b>List tasks</b> to see your work.</li></ol><CodeLine value={`${publicBase()}/api/v1/openapi.json`} /></div>
      : c.script === 'openapi' ? <><div className="int-steps"><ol><li>Use any OpenAPI generator with the description below, for example:</li></ol></div><CodeBlock value={`npx @openapitools/openapi-generator-cli generate \\\n  -i ${publicBase()}/api/v1/openapi.json -g typescript-fetch -o ./agram-client`} /><CodeLine value={`${publicBase()}/api/v1/openapi.json`} /></>
      : <CodeBlock value={example} />}
      <p className="hint"><a href="/api/v1/openapi.json" target="_blank" rel="noreferrer">OpenAPI description</a> · Tasks, comments, chats, notebooks, events, search and My Day.</p>
    </>;
  }

  return <div className={`int-sheet-layer ${leaving ? 'is-leaving' : ''}`} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <aside ref={panel} className="int-sheet" role="dialog" aria-modal="true" aria-labelledby="int-sheet-title" style={{ '--tile': colorOf(c) }}>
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
  const { personal } = state.tokens;
  const apps = state.tokens.apps.filter((a) => a.live), quiet = state.tokens.apps.filter((a) => !a.live);
  const empty = !apps.length && !personal.length && !state.incoming.length && !state.webhooks.length && !state.calendar?.active;
  const quietList = quiet.length > 0 && <section className="int-manage int-quiet" aria-labelledby="int-quiet-title">
    <h2 id="int-quiet-title">Not connected</h2>
    <p className="hint">These assistants haven’t used Agram for a while. If you still use one, it connects again by itself. If you removed it, remove its access here too.</p>
    <ul className="int-list">
      {quiet.map((a) => <li key={a.grant_id}><Badge name={a.name} fallback="mcp" dot="off" /><div><b>{a.name}</b><span className="hint">Last used {when(a.last_seen_at)}</span></div>
        <button type="button" className="btn sm danger" onClick={() => run(() => api(`/integrations/tokens/${a.id}`, { method: 'DELETE' }), `${a.name} removed`)}>Remove access</button></li>)}
    </ul>
  </section>;
  if (empty) return quietList || null;
  const chatName = (id) => state.chats.find((c) => c.id === id)?.name || 'a chat';
  return <><section className="int-manage" aria-labelledby="int-manage-title">
    <h2 id="int-manage-title">Connected</h2>
    <ul className="int-list">
      {apps.map((a) => <li key={a.grant_id}><Badge name={a.name} fallback="mcp" /><div><b>{a.name}</b><span className="hint">AI assistant · {a.scopes.includes('write') ? 'reads and makes changes' : 'reads only'} · last used {when(a.last_used_at)}</span></div>
        <button type="button" className="btn sm danger" onClick={() => run(() => api(`/integrations/tokens/${a.id}`, { method: 'DELETE' }), `${a.name} disconnected`)}>Disconnect</button></li>)}
      {state.calendar?.active && <li><Badge id="feed" /><div><b>Calendar link</b><span className="hint">Your deadlines and events · last read {when(state.calendar.last_used_at)}</span></div>
        <button type="button" className="btn sm danger" onClick={() => run(() => api('/integrations/calendar', { method: 'DELETE' }), 'Calendar link turned off')}>Turn off</button></li>}
      {state.incoming.map((h) => <li key={`in${h.id}`}><Badge id={h.kind === 'github' || h.kind === 'gitlab' ? h.kind : undefined} name={h.name} fallback="slack-hooks" /><div><b>{h.name}</b><span className="hint">{h.kind === 'github' ? 'GitHub' : 'Webhook'} into {chatName(h.conversation_id)} · last used {when(h.last_used_at)}</span></div>
        <button type="button" className="btn sm danger" onClick={() => run(() => api(`/integrations/incoming/${h.id}`, { method: 'DELETE' }), `${h.name} removed`)}>Remove</button></li>)}
      {isAdmin && state.webhooks.map((w) => <li key={`wh${w.id}`}><Badge name={w.description} url={w.url} fallback="webhooks" dot={w.active ? (w.consecutive_failures ? 'warn' : 'on') : 'off'} /><div><b>{w.description || 'Webhook'}</b><span className="hint" data-no-tr>{w.url}</span><span className="hint">{w.format && w.format !== 'agram' ? `${FORMAT_LABEL[w.format] || w.format} messages · ` : ''}{w.events.includes('*') ? 'All events' : w.events.join(', ')} · {w.active ? 'On' : 'Paused'}{w.last_status != null ? ` · last answer ${w.last_status}` : ''}{w.consecutive_failures ? ` · ${w.consecutive_failures} failed in a row` : ''}</span></div>
        <div className="int-actions">
          <button type="button" className="btn sm" onClick={() => run(async () => { const r = await api(`/integrations/webhooks/${w.id}/test`, { method: 'POST' }); if (!r.ok) throw new Error(`Test failed: ${r.error || r.status}`); }, 'Test delivered')}>Send test</button>
          <button type="button" className="btn sm" onClick={() => run(() => api(`/integrations/webhooks/${w.id}`, { method: 'PATCH', body: { active: !w.active } }))}>{w.active ? 'Pause' : 'Turn on'}</button>
          <button type="button" className="btn sm danger" onClick={() => run(() => api(`/integrations/webhooks/${w.id}`, { method: 'DELETE' }), 'Webhook deleted')}>Delete</button>
        </div></li>)}
      {personal.map((t) => <li key={`t${t.id}`}><Badge id="token" /><div><b>{t.name}</b><span className="hint">API token · {t.scopes.includes('write') ? 'read and write' : 'read only'} · ends in …{t.hint} · last used {when(t.last_used_at)}</span></div>
        <button type="button" className="btn sm danger" onClick={() => run(() => api(`/integrations/tokens/${t.id}`, { method: 'DELETE' }), 'Token revoked')}>Revoke</button></li>)}
    </ul>
  </section>{quietList}</>;
}


// ---- Slash commands (admins) ------------------------------------------------------------------------
const WHO = [['all', 'Everyone'], ['managers', 'Managers and admins'], ['admins', 'Admins only']];
const SIGN_SAMPLE = `// Node: check that a slash command really came from Agram
import crypto from 'node:crypto';
function fromAgram(req, rawBody, secret) {
  const ts = req.headers['x-agram-timestamp'];
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false;
  const want = 'sha256=' + crypto.createHmac('sha256', secret).update(ts + '.' + rawBody).digest('hex');
  return crypto.timingSafeEqual(Buffer.from(want), Buffer.from(req.headers['x-agram-signature'] || ''));
}
// Answer within 5 seconds with JSON: { "text": "…" } (only the person sees it) or
// { "visibility": "in_channel", "card": { "title", "text", "fields", "actions": [{ "id", "label" }] } }.
// Slack's { response_type, blocks } works too. Later answers go to body.response_url.`;

function SlashCommandsAdmin() {
  const { toast } = useStore();
  const [data, setData] = useState(null);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name: '', app_name: '', url: '', description: '', usage_hint: '', roles: 'all' });
  const [secret, setSecret] = useState(null);
  const load = useCallback(() => api('/integrations/commands').then(setData).catch(() => setData(false)), []);
  useEffect(() => { load(); }, [load]);
  const changed = () => { load(); window.dispatchEvent(new Event('agram:commands-changed')); };
  const run = async (fn, done) => { try { const out = await fn(); if (done) toast?.(done); changed(); return out; } catch (e) { toast?.(e.message, 'error'); return null; } };
  if (!data) return null;
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const add = async (e) => {
    e.preventDefault();
    const out = await run(() => api('/integrations/commands', { method: 'POST', body: form }), `/${form.name.replace(/^\//, '')} added`);
    if (out) { setSecret({ name: out.name, value: out.secret }); setAdding(false); setForm({ name: '', app_name: '', url: '', description: '', usage_hint: '', roles: 'all' }); }
  };
  return <section className="int-slash" aria-labelledby="int-slash-title">
    <h2 id="int-slash-title">Slash commands</h2>
    <p className="hint">Everyone types / in a chat to make tasks, polls, reminders and more. Choose who can use each one, and add commands from your own tools.</p>
    {data.usage_7d?.length > 0 && <p className="int-slash-usage">Most used this week: {data.usage_7d.slice(0, 5).map((u) => <span key={u.command} className="chip" data-no-tr>/{u.command} · {u.n}</span>)}</p>}
    <ul className="int-list int-slash-builtins">
      {data.builtins.map((c) => <li key={c.name}>
        <span className={`int-dot ${c.enabled ? 'on' : ''}`} aria-hidden="true" />
        <div><b data-no-tr>/{c.name}</b><span className="hint">{c.summary}</span></div>
        <div className="int-actions">
          <select aria-label={`Who can use /${c.name}`} value={c.roles} disabled={!c.enabled} onChange={(e) => run(() => api(`/integrations/commands/builtin/${c.name}`, { method: 'PATCH', body: { roles: e.target.value } }))}>
            {WHO.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          {c.name !== 'help' && <button type="button" className="btn sm" onClick={() => run(() => api(`/integrations/commands/builtin/${c.name}`, { method: 'PATCH', body: { enabled: !c.enabled } }), `/${c.name} turned ${c.enabled ? 'off' : 'on'}`)}>{c.enabled ? 'Turn off' : 'Turn on'}</button>}
        </div>
      </li>)}
    </ul>

    <h3>Commands from your apps</h3>
    {secret && <ShowOnce title={`Signing secret for /${secret.name}`} value={secret.value} note="Your app uses this to check that requests come from Agram. Copy it now: it isn’t shown again." />}
    {data.apps.length > 0 && <ul className="int-list">
      {data.apps.map((a) => <li key={a.id}>
        <Badge name={a.app_name} url={a.url} fallback="app" dot={a.active ? (a.last_error ? 'warn' : 'on') : 'off'} />
        <div><b data-no-tr>/{a.name}</b><span className="hint">{a.app_name}{a.description ? ` · ${a.description}` : ''}</span>
          <span className="hint" data-no-tr>{a.url}</span>
          <span className="hint">{WHO.find(([v]) => v === a.roles)?.[1]} · {a.active ? 'On' : 'Paused'} · used {a.runs_7d || 0} times this week · last used {when(a.last_used_at)}{a.last_error ? ` · last problem: ${a.last_error}` : ''}</span></div>
        <div className="int-actions">
          <button type="button" className="btn sm" onClick={() => run(() => api(`/integrations/commands/${a.id}`, { method: 'PATCH', body: { active: !a.active } }))}>{a.active ? 'Pause' : 'Turn on'}</button>
          <button type="button" className="btn sm" onClick={async () => { const out = await run(() => api(`/integrations/commands/${a.id}/secret`, { method: 'POST' }), 'New secret made'); if (out) setSecret({ name: a.name, value: out.secret }); }}>New secret</button>
          <button type="button" className="btn sm danger" onClick={() => { if (window.confirm(`Remove /${a.name}? People won’t be able to use it any more.`)) run(() => api(`/integrations/commands/${a.id}`, { method: 'DELETE' }), `/${a.name} removed`); }}>Remove</button>
        </div>
      </li>)}
    </ul>}
    {!adding ? <button type="button" className="btn" onClick={() => setAdding(true)}><Icon name="plus" size={14} /> Add a command</button> :
      <form className="int-form int-slash-form" onSubmit={add}>
        <label>Command<input required placeholder="deploy" value={form.name} onChange={set('name')} pattern="/?[a-zA-Z][a-zA-Z0-9_-]{1,31}" data-no-tr /></label>
        <label>App name<input required placeholder="Deploy Bot" value={form.app_name} onChange={set('app_name')} maxLength={60} /></label>
        <label className="wide">Address Agram sends the command to<input required type="url" placeholder="https://tools.example.com/agram/deploy" value={form.url} onChange={set('url')} data-no-tr /></label>
        <label>What it does<input placeholder="Ship a service to production" value={form.description} onChange={set('description')} maxLength={120} /></label>
        <label>What to type after it<input placeholder="[service] [--env prod]" value={form.usage_hint} onChange={set('usage_hint')} maxLength={80} data-no-tr /></label>
        <label>Who can use it<select value={form.roles} onChange={set('roles')}>{WHO.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        <div className="int-actions wide"><button type="submit" className="btn primary">Add command</button><button type="button" className="btn ghost" onClick={() => setAdding(false)}>Cancel</button></div>
        <details className="wide"><summary>How your app answers</summary><CodeBlock value={SIGN_SAMPLE} /></details>
      </form>}

    {data.runs.length > 0 && <details className="int-slash-log"><summary>Recent commands ({data.runs.length})</summary>
      <ul className="int-list">{data.runs.slice(0, 30).map((r) => <li key={r.id}><span className={`int-dot ${r.ok ? 'on' : 'warn'}`} aria-hidden="true" />
        <div><b data-no-tr>/{r.command}</b><span className="hint">{r.user} · {r.kind === 'action' ? 'pressed a button' : r.kind === 'response' ? 'app answered later' : 'ran it'} · {when(r.at)}{r.ms != null ? ` · ${r.ms} ms` : ''}{r.error && r.error !== 'refused' ? ` · ${r.error}` : r.error === 'refused' ? ' · not allowed' : ''}</span></div></li>)}</ul>
    </details>}
  </section>;
}

// ---- The page -------------------------------------------------------------------------------
export default function Integrations() {
  const { isAdmin } = useStore();
  const [state, reload] = useIntegrations();
  const [cat, setCat] = useState('all');
  const [open, setOpen] = useState(null);
  const [leaving, setLeaving] = useState(false);
  const leaveTimer = useRef(0);
  // The panel slides away before it goes (straight away with "Less motion")
  const close = useCallback(() => {
    if (prefersLessMotion()) { setOpen(null); return; }
    setLeaving(true);
    clearTimeout(leaveTimer.current);
    leaveTimer.current = setTimeout(() => { setOpen(null); setLeaving(false); }, 190);
  }, []);
  useEffect(() => () => clearTimeout(leaveTimer.current), []);
  const openConnector = useCallback((c) => { clearTimeout(leaveTimer.current); setLeaving(false); setOpen(c); }, []);
  const { route } = useStore();
  useEffect(() => { const c = route?.connector && CONNECTORS.find((x) => x.id === route.connector); if (c) { setCat(c.cat); openConnector(c); } }, [route?.connector, openConnector]);
  const [copied, copy] = useCopy();
  const url = state.mcp || mcpAddress();
  const shown = useMemo(() => CONNECTORS.filter((c) => cat === 'all' || c.cat === cat), [cat]);
  const connectedCount = state.tokens.apps.filter((a) => a.live).length + state.incoming.length + state.webhooks.length + state.tokens.personal.length + (state.calendar?.active ? 1 : 0);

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
          <button type="button" className="int-hero-primary" onClick={() => openConnector(CONNECTORS[0])}>Connect Claude</button>
          <button type="button" className="int-hero-ghost" onClick={() => openConnector(CONNECTORS[1])}>Connect ChatGPT</button>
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

    <div className="int-grid" key={cat}>
      {shown.map((c, i) => {
        const st = statusOf(c, state, isAdmin);
        return <button key={c.id} type="button" className={`int-connector ${st?.on ? 'is-on' : ''}`} style={{ '--tile': colorOf(c), '--i': i }} onClick={() => openConnector(c)} aria-label={`${c.name}: ${st?.text || 'Set up'}`}>
          <Tile c={c} />
          <span className="int-connector-text"><b>{c.name}</b><span>{c.blurb}</span></span>
          <span className={`int-status ${st?.on ? 'on' : ''}`}>{st?.on && <span className="int-dot on" aria-hidden="true" />}{st?.text || 'Set up'}</span>
        </button>;
      })}
    </div>

    <Manage state={state} reload={reload} />

    {isAdmin && <SlashCommandsAdmin />}

    <p className="hint int-foot">Assistants and apps act as you, with your permissions. They can never see your password, change security settings, manage the team or delete tasks, and every change they make is recorded in the team’s audit log. <a href="/integrations.html" target="_blank" rel="noreferrer">How integrations work</a></p>
    <p className="hint int-credits">Logos are trademarks of their owners, shown to say Agram works with their products. Brand marks from <a href="https://simpleicons.org" target="_blank" rel="noreferrer">Simple Icons</a>; the Jenkins logo is by the Jenkins project (CC BY-SA 3.0).</p>

    {open && <SetupPanel key={open.id} connector={open} state={state} reload={reload} onClose={close} leaving={leaving} />}
  </div>;
}

/** Home card: invites people to connect an assistant until they have, or until they dismiss it. */
export function IntegrationsPromo() {
  const { setRoute, me, subscribe } = useStore();
  const key = `qc.intPromo.${me?.id}`;
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem(key) === 'off'; } catch { return false; } });
  const [connected, setConnected] = useState(null);
  useEffect(() => {
    if (hidden) return undefined;
    const load = () => api('/integrations/tokens').then((t) => setConnected(t.apps)).catch(() => setConnected([]));
    const again = () => { if (!document.hidden) load(); };
    load();
    const stop = subscribe((m) => { if (m.type === 'integrations:changed') load(); });
    window.addEventListener('focus', again);
    return () => { stop?.(); window.removeEventListener('focus', again); };
  }, [hidden, subscribe]);
  // Allowed but quiet: neither "connected" nor in need of the invitation to connect
  if (hidden || connected === null || (connected.length && !connected.some((a) => a.live))) return null;
  const hide = () => { try { localStorage.setItem(key, 'off'); } catch { /* ignore */ } setHidden(true); };
  const live = connected.find((a) => a.live);
  if (live) {
    return <section className="soft-panel int-promo is-on" aria-label="Your AI assistant">
      <ConnectorLogo name={live.name} fallback="mcp" size={34} />
      <div><b>{live.name} is connected</b><span className="hint">Ask it: “{PROMPTS[0]}”</span></div>
      <button type="button" className="btn sm" onClick={() => setRoute({ view: 'integrations' })}>Integrations</button>
    </section>;
  }
  return <section className="int-promo" aria-labelledby="int-promo-title">
    <div className="int-aurora" aria-hidden="true"><i /><i /><i /></div>
    <button type="button" className="int-promo-close" aria-label="Hide this" onClick={hide}><Icon name="close" size={14} /></button>
    <p className="int-kicker"><Icon name="sparkle" size={13} /> New</p>
    <h2 id="int-promo-title">Bring your AI into Agram</h2>
    <p>Connect Claude, ChatGPT or Cursor, then just ask: “{PROMPTS[0]}”</p>
    <div className="int-promo-tiles" aria-hidden="true">{CONNECTORS.filter((c) => ['claude', 'chatgpt', 'gemini', 'cursor', 'github', 'google', 'zapier'].includes(c.id)).map((c, i) => <span key={c.id} style={{ '--i': i, display: 'contents' }}><Tile c={c} size={30} /></span>)}</div>
    <button type="button" className="int-hero-primary" onClick={() => setRoute({ view: 'integrations' })}>Connect in a minute</button>
  </section>;
}
