// Connector logos: one place that says how every connector looks, wherever it shows up in Agram
// (the gallery, the setup panel, the Connected list, the approval screen, the Home card and "via …" in chats).
//
// Brand marks come from Simple Icons (https://simpleicons.org, v16.41.0). Most are CC0-1.0; the Jenkins logo is
// CC BY-SA 3.0 by the Jenkins project and the GitHub Copilot mark is MIT, so the app credits them in the
// Integrations footer. The marks are trademarks of their owners and are shown only to say that Agram works with
// their products: never recoloured beyond the brand's own colour, never altered.
//
// Brands that asked Simple Icons to stop distributing their logos (OpenAI/ChatGPT, Microsoft for VS Code and
// Outlook, Slack) don't get a copied logo from anywhere else. They get an Agram-drawn glyph instead, which says
// what the connector does (an assistant, code, a calendar, a chat hook) without imitating anyone's mark.
import { BRANDS } from './brandIcons.js';

// Marks added after brandIcons.js was generated (same source and version)
export const EXTRA_BRANDS = {
  claudecode: { title: 'Claude Code', hex: 'D97757', path: 'M21 10.5h3v3h-3v3h-1.5v3H18v-3h-1.5v3H15v-3H9v3H7.5v-3H6v3H4.5v-3H3v-3H0v-3h3v-6h18Zm-15 0h1.5v-3H6Zm10.5 0H18v-3h-1.5z' },
  modelcontextprotocol: { title: 'Model Context Protocol', hex: '000000', path: 'M13.85 0a4.16 4.16 0 0 0-2.95 1.217L1.456 10.66a.835.835 0 0 0 0 1.18.835.835 0 0 0 1.18 0l9.442-9.442a2.49 2.49 0 0 1 3.541 0 2.49 2.49 0 0 1 0 3.541L8.59 12.97l-.1.1a.835.835 0 0 0 0 1.18.835.835 0 0 0 1.18 0l.1-.098 7.03-7.034a2.49 2.49 0 0 1 3.542 0l.049.05a2.49 2.49 0 0 1 0 3.54l-8.54 8.54a1.96 1.96 0 0 0 0 2.755l1.753 1.753a.835.835 0 0 0 1.18 0 .835.835 0 0 0 0-1.18l-1.753-1.753a.266.266 0 0 1 0-.394l8.54-8.54a4.185 4.185 0 0 0 0-5.9l-.05-.05a4.16 4.16 0 0 0-2.95-1.218c-.2 0-.401.02-.6.048a4.17 4.17 0 0 0-1.17-3.552A4.16 4.16 0 0 0 13.85 0m0 3.333a.84.84 0 0 0-.59.245L6.275 10.56a4.186 4.186 0 0 0 0 5.902 4.186 4.186 0 0 0 5.902 0L19.16 9.48a.835.835 0 0 0 0-1.18.835.835 0 0 0-1.18 0l-6.985 6.984a2.49 2.49 0 0 1-3.54 0 2.49 2.49 0 0 1 0-3.54l6.983-6.985a.835.835 0 0 0 0-1.18.84.84 0 0 0-.59-.245' },
};

export const brandMark = (key) => (key && (EXTRA_BRANDS[key] || BRANDS[key])) || null;

// Agram's own glyphs (24 × 24, drawn with strokes in currentColor) for connectors without a usable brand mark
export const GLYPHS = {
  // A chat bubble with a spark: an AI assistant
  assistant: '<path d="M5.5 4.5h13a2.5 2.5 0 0 1 2.5 2.5v8a2.5 2.5 0 0 1-2.5 2.5h-5.7L8.5 21v-3.5h-3A2.5 2.5 0 0 1 3 15V7a2.5 2.5 0 0 1 2.5-2.5Z"/><path class="fill" d="m12 7.6 1 2.6 2.6 1-2.6 1-1 2.6-1-2.6-2.6-1 2.6-1Z"/>',
  // A window with angle brackets: a code editor
  code: '<rect x="2.5" y="4" width="19" height="16" rx="3"/><path d="M2.5 8h19"/><path d="m9.5 11.5-2.5 2.5 2.5 2.5M14.5 11.5l2.5 2.5-2.5 2.5"/>',
  // A chat bubble with an arrow coming in: tools that post into a chat
  'chat-hook': '<path d="M5.5 4.5h13a2.5 2.5 0 0 1 2.5 2.5v8a2.5 2.5 0 0 1-2.5 2.5h-5.7L8.5 21v-3.5h-3A2.5 2.5 0 0 1 3 15V7a2.5 2.5 0 0 1 2.5-2.5Z"/><path d="M7.5 11h8m-3-3 3 3-3 3"/>',
  // A heartbeat line: monitors and alerts
  pulse: '<path d="M2.5 12.5h4l2.2-5.5 4.3 11 2.4-5.5h6.1"/>',
  // A calendar page
  calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/><path d="M7.5 14h2M11 14h2M14.5 14h2M7.5 17.5h2M11 17.5h2"/>',
  // Curly braces: the API
  braces: '<path d="M9 4c-2 0-3 1-3 3v2.3c0 1.5-.9 2.7-2.5 2.7 1.6 0 2.5 1.2 2.5 2.7V17c0 2 1 3 3 3M15 4c2 0 3 1 3 3v2.3c0 1.5.9 2.7 2.5 2.7-1.6 0-2.5 1.2-2.5 2.7V17c0 2-1 3-3 3"/>',
  // A dot sending an arrow out: outgoing webhooks
  webhook: '<circle cx="6.5" cy="17.5" r="3"/><path d="M9 15.5c3.5-1.6 6-4.4 8.4-9.4"/><path d="m13.6 7.4 3.8-1.3 1.4 3.8"/><circle class="fill" cx="18.5" cy="17.5" r="1.6"/>',
  // A key: personal API tokens
  key: '<circle cx="8" cy="15.5" r="4.5"/><path d="m11.3 12.2 8.7-8.7M16.5 7l2.5 2.5M14 9.5l2 2"/>',
  // A lightning bolt: an Agram workflow
  bolt: '<path d="M13.5 2.5 5 13.5h6l-1 8 8.5-11h-6Z"/>',
  // A plug: anything else that connects
  plug: '<path d="M9 3v5M15 3v5M6.5 8h11v3.5a5.5 5.5 0 0 1-11 0Z"/><path d="M12 17v4"/>',
};

// Connector looks by id: the gallery's own connectors
export const LOOKS = {
  claude: { brand: 'claude' },
  chatgpt: { glyph: 'assistant', color: '#10a37f' },
  'claude-code': { brand: 'claudecode' },
  gemini: { brand: 'googlegemini' },
  cursor: { brand: 'cursor' },
  vscode: { glyph: 'code', color: '#0a64b8' },
  copilot: { brand: 'githubcopilot' },
  windsurf: { brand: 'windsurf' },
  zed: { brand: 'zedindustries' },
  jetbrains: { brand: 'jetbrains' },
  mistral: { brand: 'mistralai' },
  raycast: { brand: 'raycast' },
  mcp: { brand: 'modelcontextprotocol' },
  zapier: { brand: 'zapier' },
  make: { brand: 'make' },
  n8n: { brand: 'n8n' },
  ifttt: { brand: 'ifttt' },
  github: { brand: 'github' },
  gitlab: { brand: 'gitlab' },
  grafana: { brand: 'grafana' },
  sentry: { brand: 'sentry' },
  datadog: { brand: 'datadog' },
  netlify: { brand: 'netlify' },
  jenkins: { brand: 'jenkins' },
  'discord-style': { brand: 'discord' },
  'slack-hooks': { glyph: 'chat-hook', color: '#4a154b' },
  alerts: { glyph: 'pulse', color: '#d97706' },
  googleforms: { brand: 'googleforms' },
  googlesheets: { brand: 'googlesheets' },
  google: { brand: 'googlecalendar' },
  outlook: { glyph: 'calendar', color: '#0f6cbd' },
  apple: { brand: 'apple' },
  postman: { brand: 'postman' },
  openapi: { brand: 'swagger' },
  api: { glyph: 'braces', color: '#0b2240' },
  webhooks: { glyph: 'webhook', color: '#334155' },
  token: { glyph: 'key', color: '#475569' },
  feed: { glyph: 'calendar', color: '#0e7490' },
  workflow: { glyph: 'bolt', color: '#7c3aed' },
  app: { glyph: 'plug', color: '#6d5dfc' },
};

// Names and addresses people and apps actually use, most specific first. An AI app names itself when it
// registers ("Claude", "Visual Studio Code", "cursor-vscode"…); a hook keeps the name it was given.
const BY_NAME = [
  [/^workflow\b/i, 'workflow'],
  [/claude[\s-]?code/i, 'claude-code'], [/claude|anthropic/i, 'claude'], [/chat\s?gpt|openai/i, 'chatgpt'],
  [/copilot/i, 'copilot'], [/visual studio code|vs\s?code/i, 'vscode'], [/cursor/i, 'cursor'], [/gemini/i, 'gemini'],
  [/windsurf|codeium|cascade/i, 'windsurf'], [/\bzed\b/i, 'zed'], [/jetbrains|intellij|pycharm|webstorm|goland|rider|phpstorm/i, 'jetbrains'],
  [/mistral|le chat/i, 'mistral'], [/raycast/i, 'raycast'], [/zapier/i, 'zapier'], [/\bmake\b|integromat/i, 'make'], [/\bn8n\b/i, 'n8n'],
  [/ifttt/i, 'ifttt'], [/github/i, 'github'], [/gitlab/i, 'gitlab'], [/grafana/i, 'grafana'], [/sentry/i, 'sentry'], [/datadog/i, 'datadog'],
  [/netlify/i, 'netlify'], [/jenkins/i, 'jenkins'], [/discord/i, 'discord-style'], [/slack/i, 'slack-hooks'],
  [/google forms?/i, 'googleforms'], [/google sheets?|spreadsheet/i, 'googlesheets'], [/google calendar/i, 'google'], [/outlook/i, 'outlook'],
  [/apple calendar|ical/i, 'apple'], [/postman/i, 'postman'], [/openapi|swagger/i, 'openapi'],
  [/uptime|status ?page|pingdom|pagerduty|opsgenie|monitor|alert/i, 'alerts'], [/\bmcp\b|model context/i, 'mcp'],
];
const BY_HOST = [
  [/(^|\.)zapier\.com$/i, 'zapier'], [/(^|\.)make\.com$|integromat/i, 'make'], [/n8n/i, 'n8n'], [/(^|\.)ifttt\.com$/i, 'ifttt'],
  [/(^|\.)netlify\.(com|app)$/i, 'netlify'], [/(^|\.)github\.com$/i, 'github'], [/(^|\.)gitlab\./i, 'gitlab'],
  [/(^|\.)pipedream\.net$/i, 'webhooks'], [/(^|\.)googleusercontent\.com$|script\.google\.com$/i, 'googlesheets'],
];

/** Which gallery connector a name (or an address) belongs to, or null when nothing fits. */
export function connectorIdFor(name, url) {
  const n = String(name || '');
  for (const [re, id] of BY_NAME) if (re.test(n)) return id;
  let host = '';
  try { host = url ? new URL(url).hostname : ''; } catch { host = ''; }
  for (const [re, id] of BY_HOST) if (host && re.test(host)) return id;
  return null;
}

/** The look for a connector id, a name or an address; `fallback` names the glyph look to use when nothing fits. */
export function lookFor({ id, name, url, fallback = 'app' } = {}) {
  return LOOKS[id] || LOOKS[connectorIdFor(name, url)] || LOOKS[fallback] || LOOKS.app;
}

/** The tile colour for a look: the brand's own colour, or the glyph's. */
export const tileColor = (look) => { const b = brandMark(look?.brand); return b ? `#${b.hex}` : look?.color || '#6d5dfc'; };

/** Whether a colour is light enough to need a dark mark on it. */
export const isLight = (hex) => {
  const v = String(hex || '').replace('#', '');
  if (!/^[0-9a-f]{6}$/i.test(v)) return false;
  const n = parseInt(v, 16);
  return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) > 170;
};

/** Whether a colour is so dark that a tile in it needs a ring to show on a dark background. */
export const isVeryDark = (hex) => {
  const v = String(hex || '').replace('#', '');
  if (!/^[0-9a-f]{6}$/i.test(v)) return false;
  const n = parseInt(v, 16);
  return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) < 48;
};

// On the approval screen an app names itself, so anyone could call their app "Claude". A brand logo there would
// lend the brand's trust to a stranger: it is shown only when the app also sends people back to that brand's own
// web address. Every other app gets the plain MCP mark.
const OWN_HOSTS = {
  claude: /(^|\.)claude\.(ai|com)$/i, chatgpt: /(^|\.)(chatgpt|openai)\.com$/i, mistral: /(^|\.)mistral\.ai$/i,
  cursor: /(^|\.)cursor\.(com|sh)$|^anysphere\./i, vscode: /(^|\.)vscode\.dev$/i, copilot: /(^|\.)(vscode\.dev|github\.com)$/i,
  windsurf: /(^|\.)(windsurf|codeium)\.com$/i, raycast: /(^|\.)raycast\.com$/i, zapier: /(^|\.)zapier\.com$/i, make: /(^|\.)make\.com$/i,
};
/** The connector id to show for an app asking for access, or 'mcp' when its name can't be confirmed by where it returns. */
export function verifiedConnectorId(name, redirectHost) {
  const id = connectorIdFor(name);
  const host = String(redirectHost || '').replace(/:\d+$/, '');
  return id && OWN_HOSTS[id]?.test(host) ? id : 'mcp';
}
