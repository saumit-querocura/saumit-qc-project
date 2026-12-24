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
  // Team chats and the tools people move from (2.32.0, same source and version, CC0-1.0)
  googlechat: {title: "Google Chat",hex: "34A853",path: "M1.637 0C.733 0 0 .733 0 1.637v16.5c0 .904.733 1.636 1.637 1.636h3.955v3.323c0 .804.97 1.207 1.539.638l3.963-3.96h11.27c.903 0 1.636-.733 1.636-1.637V5.592L18.408 0Zm3.955 5.592h12.816v8.59H8.455l-2.863 2.863Z"},
  mattermost: {title: "Mattermost",hex: "0058CC",path: "M12.081 0C7.048-.034 2.339 3.125.637 8.153c-2.125 6.276 1.24 13.086 7.516 15.21 6.276 2.125 13.086-1.24 15.21-7.516 1.727-5.1-.172-10.552-4.311-13.557l.126 2.547c2.065 2.282 2.88 5.512 1.852 8.549-1.534 4.532-6.594 6.915-11.3 5.321-4.708-1.593-7.28-6.559-5.745-11.092 1.031-3.046 3.655-5.121 6.694-5.67l1.642-1.94A4.87 4.87 0 0 0 12.08 0zm3.528 1.094a.284.284 0 0 0-.123.024l-.004.001a.33.33 0 0 0-.109.071c-.145.142-.657.828-.657.828L13.6 3.4l-1.3 1.585-2.232 2.776s-1.024 1.278-.798 2.851c.226 1.574 1.396 2.34 2.304 2.648.907.307 2.302.408 3.438-.704 1.135-1.112 1.098-2.75 1.098-2.75l-.087-3.56-.07-2.05-.047-1.775s.01-.856-.02-1.057a.33.33 0 0 0-.035-.107l-.006-.012-.007-.011a.277.277 0 0 0-.229-.14z"},
  rocketdotchat: {title: "Rocket.Chat",hex: "F5455C",path: "M22.909 8.381c-.651-1.01-1.564-1.905-2.71-2.66-2.215-1.457-5.127-2.259-8.197-2.259-1.027 0-2.038.09-3.018.266a9.978 9.978 0 0 0-2.075-1.53C4.11.803 1.646 1.323.4 1.77a.598.598 0 0 0-.233.977c.879.907 2.332 2.698 1.974 4.327C.753 8.493 0 10.203 0 11.982c0 1.815.752 3.524 2.142 4.942.357 1.63-1.096 3.421-1.975 4.328a.597.597 0 0 0 .233.977c1.245.448 3.71.968 6.508-.427a10.031 10.031 0 0 0 2.075-1.53 17.06 17.06 0 0 0 3.018.265c3.071 0 5.983-.801 8.197-2.257 1.147-.755 2.06-1.65 2.71-2.661C23.633 14.493 24 13.28 24 12.017c.001-1.297-.366-2.508-1.091-3.636zM11.875 18.437c-1.328 0-2.594-.171-3.748-.48l-.844.81a7.716 7.716 0 0 1-1.556 1.154 6.118 6.118 0 0 1-2.2.621c.042-.074.079-.149.119-.224.844-1.553 1.073-2.948.683-4.186-1.382-1.086-2.212-2.476-2.212-3.99 0-3.476 4.369-6.294 9.757-6.294s9.757 2.818 9.757 6.294c.001 3.477-4.367 6.295-9.756 6.295zm-3.229-6.315c0 .788-.644 1.427-1.438 1.427a1.433 1.433 0 0 1-1.438-1.427c0-.788.644-1.426 1.438-1.426.794 0 1.438.638 1.438 1.426zm4.627 0c0 .788-.644 1.427-1.438 1.427a1.433 1.433 0 0 1-1.438-1.427c0-.788.644-1.426 1.438-1.426.794 0 1.438.638 1.438 1.426zm4.63 0c0 .788-.645 1.427-1.439 1.427a1.433 1.433 0 0 1-1.438-1.427c0-.788.644-1.426 1.438-1.426.794 0 1.438.638 1.438 1.426z"},
  trello: {title: "Trello",hex: "0052CC",path: "M21.147 0H2.853A2.86 2.86 0 000 2.853v18.294A2.86 2.86 0 002.853 24h18.294A2.86 2.86 0 0024 21.147V2.853A2.86 2.86 0 0021.147 0zM10.34 17.287a.953.953 0 01-.953.953h-4a.954.954 0 01-.954-.953V5.38a.953.953 0 01.954-.953h4a.954.954 0 01.953.953zm9.233-5.467a.944.944 0 01-.953.947h-4a.947.947 0 01-.953-.947V5.38a.953.953 0 01.953-.953h4a.954.954 0 01.953.953z"},
  asana: {title: "Asana",hex: "F06A6A",path: "M18.78 12.653c-2.882 0-5.22 2.336-5.22 5.22s2.338 5.22 5.22 5.22 5.22-2.34 5.22-5.22-2.336-5.22-5.22-5.22zm-13.56 0c-2.88 0-5.22 2.337-5.22 5.22s2.338 5.22 5.22 5.22 5.22-2.338 5.22-5.22-2.336-5.22-5.22-5.22zm12-6.525c0 2.883-2.337 5.22-5.22 5.22-2.882 0-5.22-2.337-5.22-5.22 0-2.88 2.338-5.22 5.22-5.22 2.883 0 5.22 2.34 5.22 5.22z"},
  jira: {title: "Jira",hex: "0052CC",path: "M11.571 11.513H0a5.218 5.218 0 0 0 5.232 5.215h2.13v2.057A5.215 5.215 0 0 0 12.575 24V12.518a1.005 1.005 0 0 0-1.005-1.005zm5.723-5.756H5.736a5.215 5.215 0 0 0 5.215 5.214h2.129v2.058a5.218 5.218 0 0 0 5.215 5.214V6.758a1.001 1.001 0 0 0-1.001-1.001zM23.013 0H11.455a5.215 5.215 0 0 0 5.215 5.215h2.129v2.057A5.215 5.215 0 0 0 24 12.483V1.005A1.001 1.001 0 0 0 23.013 0Z"},
  clickup: {title: "ClickUp",hex: "7B68EE",path: "M2 18.439l3.69-2.828c1.961 2.56 4.044 3.739 6.363 3.739 2.307 0 4.33-1.166 6.203-3.704L22 18.405C19.298 22.065 15.941 24 12.053 24 8.178 24 4.788 22.078 2 18.439zM12.04 6.15l-6.568 5.66-3.036-3.52L12.055 0l9.543 8.296-3.05 3.509z"},
  todoist: {title: "Todoist",hex: "E44332",path: "M21 0H3C1.35 0 0 1.35 0 3v3.858s3.854 2.24 4.098 2.38c.31.18.694.177 1.004 0 .26-.147 8.02-4.608 8.136-4.675.279-.161.58-.107.748-.01.164.097.606.348.84.48.232.134.221.502.013.622l-9.712 5.59c-.346.2-.69.204-1.048.002C3.478 10.907.998 9.463 0 8.882v2.02l4.098 2.38c.31.18.694.177 1.004 0 .26-.147 8.02-4.609 8.136-4.676.279-.16.58-.106.748-.008.164.096.606.347.84.48.232.133.221.5.013.62-.208.121-9.288 5.346-9.712 5.59-.346.2-.69.205-1.048.002C3.478 14.951.998 13.506 0 12.926v2.02l4.098 2.38c.31.18.694.177 1.004 0 .26-.147 8.02-4.609 8.136-4.676.279-.16.58-.106.748-.009.164.097.606.348.84.48.232.133.221.502.013.622l-9.712 5.59c-.346.199-.69.204-1.048.001C3.478 18.994.998 17.55 0 16.97V21c0 1.65 1.35 3 3 3h18c1.65 0 3-1.35 3-3V3c0-1.65-1.35-3-3-3z"},
  notion: {title: "Notion",hex: "000000",path: "M4.459 4.208c.746.606 1.026.56 2.428.466l13.215-.793c.28 0 .047-.28-.046-.326L17.86 1.968c-.42-.326-.981-.7-2.055-.607L3.01 2.295c-.466.046-.56.28-.374.466zm.793 3.08v13.904c0 .747.373 1.027 1.214.98l14.523-.84c.841-.046.935-.56.935-1.167V6.354c0-.606-.233-.933-.748-.887l-15.177.887c-.56.047-.747.327-.747.933zm14.337.745c.093.42 0 .84-.42.888l-.7.14v10.264c-.608.327-1.168.514-1.635.514-.748 0-.935-.234-1.495-.933l-4.577-7.186v6.952L12.21 19s0 .84-1.168.84l-3.222.186c-.093-.186 0-.653.327-.746l.84-.233V9.854L7.822 9.76c-.094-.42.14-1.026.793-1.073l3.456-.233 4.764 7.279v-6.44l-1.215-.139c-.093-.514.28-.887.747-.933zM1.936 1.035l13.31-.98c1.634-.14 2.055-.047 3.082.7l4.249 2.986c.7.513.934.653.934 1.213v16.378c0 1.026-.373 1.634-1.68 1.726l-15.458.934c-.98.047-1.448-.093-1.962-.747l-3.129-4.06c-.56-.747-.793-1.306-.793-1.96V2.667c0-.839.374-1.54 1.447-1.632z"},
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
  slack: { glyph: 'chat-hook', color: '#4a154b' },
  discord: { brand: 'discord' },
  teams: { glyph: 'chat-hook', color: '#4b53bc' },
  googlechat: { brand: 'googlechat' },
  mattermost: { brand: 'mattermost' },
  rocketchat: { brand: 'rocketdotchat' },
  trello: { brand: 'trello' },
  asana: { brand: 'asana' },
  jira: { brand: 'jira' },
  clickup: { brand: 'clickup' },
  todoist: { brand: 'todoist' },
  notion: { brand: 'notion' },
  monday: { glyph: 'plug', color: '#6161ff' },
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
  ical: { glyph: 'calendar', color: '#0891b2' },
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
  [/microsoft teams|\bteams\b/i, 'teams'], [/google chat/i, 'googlechat'], [/mattermost/i, 'mattermost'], [/rocket\.?chat/i, 'rocketchat'],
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
