// Slash commands: the list a person can use in a chat, the live preview while they type, running a command,
// the buttons on the cards commands post, and commands that a team's own tools add (app commands).
//
// App commands work like Slack's: Agram POSTs the command to the app's https address (signed with the app's
// secret), the app answers within a few seconds with text or a card, privately or for the whole chat, and can
// answer again later through a one-time response address. Buttons on an app's card are sent back to the app the
// same way. Apps may answer in Slack's format, so existing Slack slash command tools work with Agram unchanged.
import express from 'express';
import crypto from 'node:crypto';
import { accounts, db, now, currentTeamId, currentTeam, teamTimeZone, inTeam, localDay } from '../db.js';
import { BUILTINS, builtinByName, CommandError, taskCard, eventCard } from './builtins.js';
import { splitCommand, wallToInstant } from './parse.js';
import { cleanCard, normaliseAppResponse, cardText } from './cards.js';
import { safePost, signPayload, destinationProblem } from '../integrations/webhooks.js';
import { baseUrl } from '../integrations/oauth.js';
import { hashToken } from '../integrations/tokens.js';
import { markdownToDoc } from '../integrations/mcp.js';
import { postCommandMessage, updateMessageData, messageRow, outMessage, isConversationMember, conversationMemberIds, conversationById } from '../routes/collab.js';
import { sendToUserInTeam } from '../realtime.js';
import { audit } from '../services.js';

accounts.exec(`
  CREATE TABLE IF NOT EXISTS app_commands (
    id INTEGER PRIMARY KEY,
    team_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    app_name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    usage_hint TEXT NOT NULL DEFAULT '',
    url TEXT NOT NULL,
    secret TEXT NOT NULL,
    roles TEXT NOT NULL DEFAULT 'all',
    active INTEGER NOT NULL DEFAULT 1,
    created_by INTEGER,
    created_at TEXT NOT NULL,
    last_used_at TEXT,
    last_status INTEGER,
    last_error TEXT,
    UNIQUE(team_id, name)
  );
  CREATE TABLE IF NOT EXISTS command_settings (
    team_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    roles TEXT NOT NULL DEFAULT 'all',
    PRIMARY KEY (team_id, name)
  );
  CREATE TABLE IF NOT EXISTS command_runs (
    id INTEGER PRIMARY KEY,
    team_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    conversation_id INTEGER,
    command TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT 'agram',
    app_command_id INTEGER,
    kind TEXT NOT NULL DEFAULT 'run',
    ok INTEGER NOT NULL DEFAULT 1,
    ms INTEGER,
    error TEXT,
    at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_command_runs_team ON command_runs(team_id, id);
  CREATE INDEX IF NOT EXISTS idx_command_runs_user ON command_runs(team_id, user_id, id);
  CREATE TABLE IF NOT EXISTS command_responses (
    token_hash TEXT PRIMARY KEY,
    team_id INTEGER NOT NULL,
    app_command_id INTEGER NOT NULL,
    conversation_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    message_id INTEGER,
    uses_left INTEGER NOT NULL DEFAULT 5,
    expires_at TEXT NOT NULL
  );
`);

const bad = (res, msg, code = 400, extra = {}) => res.status(code).json({ error: msg, ...extra });
const ROLES = ['all', 'managers', 'admins'];
const roleAllows = (roles, role) => roles === 'all' || (roles === 'managers' && ['admin', 'manager'].includes(role)) || (roles === 'admins' && role === 'admin');
const ROLE_WORDS = { managers: 'team managers and admins', admins: 'team admins' };
export const APP_NAME_RE = /^[a-z][a-z0-9_-]{1,31}$/;
const RESPONSE_TTL = 30 * 60e3;
const APP_TIMEOUT = 5000;

// ---- what each person may use --------------------------------------------------------------------
const settingsFor = (teamId) => Object.fromEntries(accounts.prepare('SELECT name, enabled, roles FROM command_settings WHERE team_id = ?').all(teamId).map((s) => [s.name, s]));
const appCommandsOf = (teamId) => accounts.prepare('SELECT * FROM app_commands WHERE team_id = ? ORDER BY name').all(teamId);

/** Why this person can't use a command, or null when they can. */
function refusal(spec, setting, role) {
  if (setting && !setting.enabled) return `An admin turned off /${spec.name} in this team.`;
  const roles = setting?.roles || 'all';
  if (!roleAllows(roles, role)) return `Only ${ROLE_WORDS[roles]} can use /${spec.name} here.`;
  return null;
}
const builtinOut = (c) => ({ name: c.name, aliases: c.aliases || [], summary: c.summary, usage: c.usage, examples: c.examples || [], group: c.group, icon: c.icon, client: !!c.client, source: { type: 'agram' } });
const appOut = (a) => ({ name: a.name, aliases: [], summary: a.description || `Runs ${a.app_name}`, usage: `/${a.name}${a.usage_hint ? ` ${a.usage_hint}` : ''}`, examples: [], group: 'Apps', icon: 'app', client: false, source: { type: 'app', name: a.app_name } });

/** Every command this person can use in this team, and the ones they use most (most recent first). */
export function commandsFor(user) {
  const teamId = currentTeamId();
  const settings = settingsFor(teamId);
  const builtins = BUILTINS.filter((c) => !refusal(c, settings[c.name], user.role)).map(builtinOut);
  const apps = appCommandsOf(teamId).filter((a) => a.active && roleAllows(a.roles, user.role)).map(appOut);
  const runs = accounts.prepare("SELECT command, at FROM command_runs WHERE team_id = ? AND user_id = ? AND kind = 'run' AND ok = 1 ORDER BY id DESC LIMIT 200").all(teamId, user.id);
  const score = new Map();
  const t = Date.now();
  for (const r of runs) score.set(r.command, (score.get(r.command) || 0) + 1 / (1 + (t - Date.parse(r.at)) / 864e5));
  const recent = [...score.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => name).slice(0, 5);
  return { commands: [...builtins, ...apps], recent };
}

/** The command a name refers to, for this person: { spec } for Agram's own, { app } for a team's app, or { refused }. */
function resolve(name, user) {
  const teamId = currentTeamId();
  const spec = builtinByName.get(name);
  if (spec) {
    const why = refusal(spec, settingsFor(teamId)[spec.name], user.role);
    return why ? { refused: why, name: spec.name } : { spec, name: spec.name };
  }
  const app = accounts.prepare('SELECT * FROM app_commands WHERE team_id = ? AND name = ?').get(teamId, name);
  if (app) {
    if (!app.active) return { refused: `/${name} is paused. A team admin can turn it back on in Integrations.`, name };
    if (!roleAllows(app.roles, user.role)) return { refused: `Only ${ROLE_WORDS[app.roles]} can use /${name} here.`, name };
    return { app, name };
  }
  return null;
}

/** Names close to a mistyped one ("/tsak" → /task). */
function closest(name, user) {
  const all = commandsFor(user).commands.flatMap((c) => [c.name, ...c.aliases].map((n) => [n, c.name]));
  const dist = (a, b) => {
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[a.length][b.length];
  };
  return [...new Set(all.filter(([n]) => n.startsWith(name.slice(0, 2)) || dist(n, name) <= 2).sort((a, b) => dist(a[0], name) - dist(b[0], name)).map(([, real]) => real))].slice(0, 3);
}

// ---- running Agram's own commands ---------------------------------------------------------------
/** Everything a command needs: who, where, the team's people and projects, and Agram's API as this person. */
function contextFor(req, c, { key = null, refill = null } = {}) {
  const tz = teamTimeZone();
  const port = req.socket?.localPort || process.env.PORT || 4300;
  const teamId = currentTeamId();
  const api = async (method, path, body) => {
    const r = await fetch(`http://127.0.0.1:${port}/api${path}`, {
      method, signal: AbortSignal.timeout(15000),
      headers: { Authorization: req.headers.authorization || '', 'X-Team': String(teamId), 'X-Agram-Via': 'command', Accept: 'application/json', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await r.json().catch(() => null);
    if (!r.ok) throw new CommandError(data?.error || `Agram answered ${r.status}`, { status: r.status });
    return data;
  };
  const instantOf = (local) => wallToInstant(local.slice(0, 10), local.slice(11, 16), tz);
  const localOf = (instant) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(instant)).map((x) => [x.type, x.value]));
    return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
  };
  return {
    api, key, refill: refill || ((id) => `/done #${id}`),
    meId: req.user.id, userName: req.user.name, role: req.user.role,
    conversation: c, memberIds: c ? conversationMemberIds(c) : [],
    users: db.prepare('SELECT id, name, email, active FROM users').all(),
    projects: db.prepare('SELECT id, name, archived FROM projects').all(),
    now: Date.now(), timeZone: tz, today: localDay(),
    instantOf, wallAfter: (at, minutes) => localOf(at + minutes * 60e3),
    async notePage(title, body) {
      const content = body ? markdownToDoc(body) : undefined;
      const { notebooks = [] } = await api('GET', '/notebooks');
      const mine = notebooks.find((n) => n.owner_id === req.user.id && n.title === 'Notes from chat');
      if (!mine) {
        const nb = await api('POST', '/notebooks', { title: 'Notes from chat', icon: '💬', visibility: 'private', first_page: { title, ...(content ? { content } : {}) } });
        return { id: nb.first_page_id };
      }
      return api('POST', `/notebooks/${mine.id}/pages`, { title, ...(content ? { content } : {}) });
    },
  };
}

function helpCard(user, only = null) {
  const { commands } = commandsFor(user);
  if (only) {
    const c = commands.find((x) => x.name === only || x.aliases.includes(only));
    if (!c) return { text: `There is no /${only} here. Type / to see every command.`, card: null };
    return {
      text: `/${c.name}: ${c.summary}`,
      card: { kind: 'help', title: `/${c.name}`, text: c.summary, fields: [{ label: 'How to use it', value: c.usage }, ...(c.examples.length ? [{ label: 'For example', value: c.examples.join('\n') }] : []), ...(c.aliases.length ? [{ label: 'Also works as', value: c.aliases.map((a) => `/${a}`).join(' ') }] : []), ...(c.source.type === 'app' ? [{ label: 'From', value: c.source.name }] : [])], actions: [{ id: 'fill', label: `Try /${c.name}`, fill: `/${c.name} `, style: 'primary' }] },
    };
  }
  const groups = new Map();
  for (const c of commands) (groups.get(c.group) || groups.set(c.group, []).get(c.group)).push(c);
  return {
    text: `${commands.length} commands`,
    card: { kind: 'help', title: 'Slash commands', text: 'Type / in any chat. Tab completes, Enter runs, and the line under the box says what will happen before you send.', fields: [...groups.entries()].map(([g, list]) => ({ label: g, value: list.map((c) => `/${c.name}  ${c.summary}`).join('\n') })), actions: [] },
  };
}

// ---- signed tokens for buttons on private (ephemeral) replies ------------------------------------
const KEY = crypto.randomBytes(32);
export const signRef = (obj) => { const body = Buffer.from(JSON.stringify({ ...obj, x: Date.now() + 2 * 3600e3 })).toString('base64url'); return `${body}.${crypto.createHmac('sha256', KEY).update(body).digest('base64url')}`; };
export function readRef(token) {
  const [body, mac] = String(token || '').split('.');
  if (!body || !mac) return null;
  const want = crypto.createHmac('sha256', KEY).update(body).digest('base64url');
  if (mac.length !== want.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(want))) return null;
  const out = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  return out.x > Date.now() ? out : null;
}

// ---- app commands ---------------------------------------------------------------------------------
function newResponseUrl(req, { app, conversationId, userId, messageId = null }) {
  const token = 'agram_resp_' + crypto.randomBytes(24).toString('base64url');
  accounts.prepare('DELETE FROM command_responses WHERE expires_at < ?').run(now());
  accounts.prepare('INSERT INTO command_responses (token_hash, team_id, app_command_id, conversation_id, user_id, message_id, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(hashToken(token), currentTeamId(), app.id, conversationId, userId, messageId, new Date(Date.now() + RESPONSE_TTL).toISOString());
  return `${baseUrl(req)}/hooks/commands/${token}`;
}

/** Sends a command or a button press to an app and returns its cleaned answer (or an error in words). */
async function callApp(app, payload) {
  const body = JSON.stringify(payload);
  const ts = String(Math.floor(Date.now() / 1000));
  const r = await safePost(app.url, body, {
    'X-Agram-Event': payload.type, 'X-Agram-Delivery': 'cmd_' + crypto.randomBytes(10).toString('hex'), 'X-Agram-Timestamp': ts, 'X-Agram-Signature': signPayload(app.secret, ts, body),
  }, { readBody: true, timeout: APP_TIMEOUT });
  accounts.prepare('UPDATE app_commands SET last_used_at = ?, last_status = ?, last_error = ? WHERE id = ?').run(now(), r.status, r.ok ? null : (r.error || `HTTP ${r.status}`).slice(0, 200), app.id);
  if (!r.ok) return { error: r.status ? `${app.app_name} answered with an error (${r.status}).` : `${app.app_name} didn’t answer: ${r.error || 'no connection'}.` };
  let parsed = r.body;
  if (/json/i.test(r.type) || /^\s*[{[]/.test(r.body || '')) { try { parsed = JSON.parse(r.body); } catch { return { error: `${app.app_name} sent an answer Agram couldn’t read.` }; } }
  return { answer: normaliseAppResponse(parsed) };
}
const appPeople = (req, c) => ({
  team: { id: currentTeamId(), name: currentTeam()?.name }, user: { id: req.user.id, name: req.user.name },
  conversation: { id: c.id, kind: c.kind, name: c.kind === 'team' ? 'Everyone' : c.name || null },
  // Slack-style names too, so tools written for Slack read them without changes
  team_id: String(currentTeamId()), user_id: String(req.user.id), user_name: req.user.name, channel_id: String(c.id), channel_name: c.kind === 'team' ? 'everyone' : c.name || c.kind,
});
const appSource = (app) => ({ type: 'app', app_command_id: app.id, app_name: app.app_name, command: app.name });

/** Posts or returns an app's answer. Returns { message, ephemeral }. */
function deliverAppAnswer(req, c, app, answer, { replaceMessageId = null } = {}) {
  if (!answer) return { ephemeral: null, message: null };
  const card = answer.card ? { ...answer.card, kind: 'app', source: appSource(app) } : null;
  if (answer.replace && replaceMessageId) {
    const m = messageRow(replaceMessageId);
    const data = JSON.parse(m?.data || '{}');
    if (m && data.card?.source?.app_command_id === app.id) {
      const message = updateMessageData(m.id, { ...data, card: card || { kind: 'app', title: '', text: answer.text, fields: [], actions: [], source: appSource(app) } }, answer.text || cardText(card));
      return { message, ephemeral: null };
    }
  }
  if (answer.visibility === 'in_channel') {
    const message = postCommandMessage(c.id, req.user.id, answer.text || cardText(card, `/${app.name}`), { card, app: { name: app.app_name }, command: { name: app.name, by: 'app' } });
    return { message, ephemeral: null };
  }
  return { message: null, ephemeral: { text: answer.text, card: card ? { ...card, token: card.actions.length ? signRef({ k: 'app', a: app.id, c: c.id, u: req.user.id }) : undefined } : null, from: app.app_name } };
}

// ---- recording ----------------------------------------------------------------------------------
function record(req, { conversationId, command, source = 'agram', appId = null, kind = 'run', ok = true, ms = null, error = null }) {
  try {
    accounts.prepare('INSERT INTO command_runs (team_id, user_id, conversation_id, command, source, app_command_id, kind, ok, ms, error, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(currentTeamId(), req.user.id, conversationId, command, source, appId, kind, ok ? 1 : 0, ms, error ? String(error).slice(0, 300) : null, now());
    if (Math.random() < 0.01) accounts.prepare("DELETE FROM command_runs WHERE at < strftime('%Y-%m-%dT%H:%M:%fZ','now','-180 days')").run();
  } catch (e) { console.error('command log', e.message); }
}

const hits = new Map();
function tooFast(userId) {
  const t = Date.now(), e = hits.get(userId);
  if (!e || t - e.start > 60e3) { hits.set(userId, { start: t, n: 1 }); if (hits.size > 5000) hits.clear(); return false; }
  return ++e.n > 40;
}

// ---- the whole run ----------------------------------------------------------------------------------
const reply = (text, card = null, tone = 'info') => ({ text, card: card ? { ...cleanCard(card, { trusted: true }), ...(card.token ? { token: card.token } : {}) } : null, tone });
function signCard(card, c, user, kind) {
  if (!card) return card;
  const needs = (card.actions || []).some((a) => !a.link && !a.url && !a.fill) || (card.items || []).some((i) => (i.actions || []).some((a) => !a.link && !a.url && !a.fill));
  return needs ? { ...card, token: signRef({ k: kind, c: c.id, u: user.id }) } : card;
}

export async function runCommand(req, c, text, key = null) {
  const started = Date.now();
  const cmd = splitCommand(text);
  if (!cmd) return { ok: false, unknown: true, ephemeral: reply('Commands start with / and a name, like /task. Type / to see them all.', null, 'error') };
  if (key) {
    const dup = db.prepare('SELECT * FROM messages WHERE client_key = ?').get(`cmd:${key}`);
    if (dup && dup.conversation_id === c.id && dup.user_id === req.user.id) return { ok: true, command: cmd.name, message: outMessage(dup), ephemeral: null };
  }
  const found = resolve(cmd.name, req.user);
  if (!found) {
    const near = closest(cmd.name, req.user);
    return { ok: false, unknown: true, command: cmd.name, ephemeral: reply(`/${cmd.name} isn’t a command here.${near.length ? ` Did you mean ${near.map((n) => `/${n}`).join(' or ')}?` : ''}`,
      { kind: 'unknown', title: '', text: '', fields: [], actions: [...near.map((n) => ({ id: 'fill', label: `Use /${n}`, fill: `/${n} ${cmd.rest}`.trim() + ' ' })), { id: 'send_text', label: 'Send as a message' }] }, 'error') };
  }
  if (found.refused) { record(req, { conversationId: c.id, command: found.name, ok: false, error: 'refused' }); return { ok: false, command: found.name, ephemeral: reply(found.refused, null, 'error') }; }
  if (tooFast(req.user.id)) return { ok: false, command: found.name, ephemeral: reply('That’s a lot of commands in a minute. Wait a moment and try again.', null, 'error') };

  // A team's own app
  if (found.app) {
    const app = found.app;
    const payload = { type: 'command', command: `/${app.name}`, text: cmd.rest, ...appPeople(req, c), response_url: newResponseUrl(req, { app, conversationId: c.id, userId: req.user.id }), trigger_id: crypto.randomBytes(8).toString('hex'), issued_at: now() };
    const r = await callApp(app, payload);
    record(req, { conversationId: c.id, command: app.name, source: 'app', appId: app.id, ok: !r.error, ms: Date.now() - started, error: r.error });
    if (r.error) return { ok: false, command: app.name, ephemeral: reply(r.error, null, 'error') };
    if (!r.answer) return { ok: true, command: app.name, ephemeral: { text: `Sent /${app.name} to ${app.app_name}.`, card: null, tone: 'info', from: app.app_name } };
    const out = deliverAppAnswer(req, c, app, r.answer);
    return { ok: true, command: app.name, ...out };
  }

  const spec = found.spec;
  if (spec.client) return { ok: false, command: spec.name, client: true, ephemeral: reply(`/${spec.name} runs in the Agram app. Open this chat there and try again.`, null, 'error') };
  if (spec.help) {
    const h = helpCard(req.user, splitCommand(`/${cmd.rest}`)?.name || null);
    record(req, { conversationId: c.id, command: spec.name, ms: Date.now() - started });
    return { ok: true, command: spec.name, ephemeral: reply(h.text, h.card) };
  }
  const ctx = contextFor(req, c, { key, refill: (id) => `/${cmd.name} #${id} ${cmd.rest.replace(/(^|\s)(?!#|@|!)[^\s]+/g, (w) => (/\b(?:today|tomorrow|tonight|in|at|on|by|next|for|\d)/i.test(w) ? w : '')).trim()}`.replace(/\s+/g, ' ').trim() });
  try {
    const out = await spec.run(cmd.rest, ctx);
    record(req, { conversationId: c.id, command: spec.name, ms: Date.now() - started });
    if (out.visibility === 'in_channel') {
      const card = out.card ? cleanCard(out.card, { trusted: true }) : null;
      const data = { command: { name: spec.name, by: 'agram' }, ...(card ? { card } : {}), ...(out.emote ? { emote: true } : {}) };
      let message;
      try {
        message = postCommandMessageKeyed(c.id, req.user.id, out.text || cardText(card), data, key);
      } catch (e) { return { ok: false, command: spec.name, ephemeral: reply(e.message, null, 'error') }; }
      return { ok: true, command: spec.name, message, ephemeral: null, effect: out.effect || null };
    }
    return { ok: true, command: spec.name, message: null, ephemeral: reply(out.text, signCard(out.card, c, req.user, 'agram')), effect: out.effect || null };
  } catch (e) {
    const known = e instanceof CommandError;
    record(req, { conversationId: c.id, command: spec.name, ok: false, ms: Date.now() - started, error: e.message });
    if (!known) console.error(`/${spec.name} failed:`, e);
    if (e.card) return { ok: false, command: spec.name, ephemeral: reply(e.message, e.card, 'info') };
    return { ok: false, command: spec.name, ephemeral: { ...reply(known ? e.message : 'Something went wrong running that command. Please try again.', null, 'error'), usage: e.usage || spec.usage } };
  }
}
function postCommandMessageKeyed(convId, userId, body, data, key) {
  return postCommandMessage(convId, userId, body, data, key ? `cmd:${key}` : null);
}

/** What a command will do, in words, without doing it. */
export function previewCommand(req, c, text) {
  const cmd = splitCommand(text);
  if (!cmd) return { ready: false, summary: '' };
  const found = resolve(cmd.name, req.user);
  if (!found) return { ready: false, unknown: true, summary: `/${cmd.name} isn’t a command here.`, suggestions: closest(cmd.name, req.user) };
  if (found.refused) return { ready: false, summary: found.refused, refused: true };
  if (found.app) return { ready: true, command: found.app.name, summary: `Sends this to ${found.app.app_name}${cmd.rest ? '' : ''}. ${found.app.description || ''}`.trim(), source: { type: 'app', name: found.app.app_name } };
  const spec = found.spec;
  if (spec.client) return { ready: true, command: spec.name, summary: spec.summary + '.', client: true };
  if (spec.help) return { ready: true, command: spec.name, summary: 'Shows every command you can use here. Only you see it.' };
  try {
    return { command: spec.name, problems: [], ...spec.preview(cmd.rest, contextFor(req, c)) };
  } catch (e) { return { ready: false, command: spec.name, summary: e.message }; }
}

// ---- buttons on cards ---------------------------------------------------------------------------
/** A press on a card in the chat (everyone sees the same card). Returns { message, ephemeral }. */
async function pressPosted(req, m, actionId, value) {
  const data = JSON.parse(m.data || '{}');
  const card = data.card;
  if (!card) throw new CommandError('This message has no buttons.');
  const c = conversationById(m.conversation_id);
  if (card.source?.type === 'app') {
    const app = accounts.prepare('SELECT * FROM app_commands WHERE id = ? AND team_id = ?').get(card.source.app_command_id, currentTeamId());
    if (!app || !app.active) throw new CommandError('The app that posted this card is no longer connected.');
    const action = (card.actions || []).find((a) => a.id === actionId);
    if (!action) throw new CommandError('That button is no longer on the card.');
    const r = await callApp(app, { type: 'action', action: { id: action.id, value: action.value ?? null, label: action.label }, message: { id: m.id, text: m.body, card }, ...appPeople(req, c), response_url: newResponseUrl(req, { app, conversationId: c.id, userId: req.user.id, messageId: m.id }), trigger_id: crypto.randomBytes(8).toString('hex'), issued_at: now() });
    record(req, { conversationId: c.id, command: app.name, source: 'app', appId: app.id, kind: 'action', ok: !r.error, error: r.error });
    if (r.error) throw new CommandError(r.error);
    return deliverAppAnswer(req, c, app, r.answer, { replaceMessageId: m.id });
  }
  const ctx = contextFor(req, c);
  record(req, { conversationId: c.id, command: card.source?.command || card.kind, kind: 'action' });
  if (card.kind === 'task') {
    const id = card.ref?.task_id;
    let t;
    if (actionId === 'done') t = await ctx.api('PATCH', `/tasks/${id}`, { status: 'done' });
    else if (actionId === 'reopen') t = await ctx.api('PATCH', `/tasks/${id}`, { status: 'todo' });
    else if (actionId === 'take') { const cur = await ctx.api('GET', `/tasks/${id}`); t = await ctx.api('PATCH', `/tasks/${id}`, { assignee_ids: [...new Set([...(cur.assignee_ids || []), req.user.id])] }); }
    else if (actionId === 'refresh') t = await ctx.api('GET', `/tasks/${id}`);
    else throw new CommandError('Unknown button.');
    const message = updateMessageData(m.id, { ...data, card: cleanCard(taskCard(t, ctx), { trusted: true }) });
    return { message, ephemeral: null, effect: actionId === 'done' ? 'confetti' : null };
  }
  if (card.kind === 'poll') {
    const poll = card.poll;
    if (actionId === 'close' || actionId === 'reopen') {
      if (poll.by !== req.user.id && req.user.role !== 'admin') throw new CommandError('Only whoever started the poll can close it.');
      return { message: updateMessageData(m.id, (d) => ({ ...d, card: { ...d.card, poll: { ...d.card.poll, closed: actionId === 'close' } } })), ephemeral: null };
    }
    if (actionId !== 'vote') throw new CommandError('Unknown button.');
    if (poll.closed) throw new CommandError('This poll is closed.');
    const i = Number(value);
    if (!Number.isInteger(i) || i < 0 || i >= poll.options.length) throw new CommandError('That choice is not in the poll.');
    const message = updateMessageData(m.id, (d) => {
      const options = d.card.poll.options.map((o, j) => {
        const has = o.votes.includes(req.user.id);
        if (j === i) return { ...o, votes: has ? o.votes.filter((u) => u !== req.user.id) : [...o.votes, req.user.id] };
        return d.card.poll.multi ? o : { ...o, votes: o.votes.filter((u) => u !== req.user.id) };
      });
      return { ...d, card: { ...d.card, poll: { ...d.card.poll, options } } };
    });
    return { message, ephemeral: null };
  }
  if (card.kind === 'event') {
    const id = card.ref?.event_id;
    if (actionId === 'rsvp_yes' || actionId === 'rsvp_no') await ctx.api('PATCH', `/events/${id}/response`, { status: actionId === 'rsvp_yes' ? 'accepted' : 'declined' });
    else if (actionId !== 'refresh') throw new CommandError('Unknown button.');
    const e = await ctx.api('GET', `/events/${id}`);
    return { message: updateMessageData(m.id, { ...data, card: cleanCard(eventCard(e, ctx), { trusted: true }) }), ephemeral: null };
  }
  throw new CommandError('This card has no buttons that work any more.');
}

/** A press on a private reply (only the person who ran the command has it). */
async function pressPrivate(req, ref, actionId, value, card) {
  const c = conversationById(ref.c);
  if (!c || !isConversationMember(c.id, req.user.id)) throw new CommandError('Chat not found', { status: 404 });
  if (ref.k === 'app') {
    const app = accounts.prepare('SELECT * FROM app_commands WHERE id = ? AND team_id = ?').get(ref.a, currentTeamId());
    if (!app || !app.active) throw new CommandError('That app is no longer connected.');
    const action = (card?.actions || []).find((a) => a.id === actionId) || { id: actionId, value };
    const r = await callApp(app, { type: 'action', action: { id: actionId, value: value ?? action.value ?? null, label: action.label || null }, message: null, ...appPeople(req, c), response_url: newResponseUrl(req, { app, conversationId: c.id, userId: req.user.id }), trigger_id: crypto.randomBytes(8).toString('hex'), issued_at: now() });
    record(req, { conversationId: c.id, command: app.name, source: 'app', appId: app.id, kind: 'action', ok: !r.error, error: r.error });
    if (r.error) throw new CommandError(r.error);
    return deliverAppAnswer(req, c, app, r.answer);
  }
  const ctx = contextFor(req, c);
  record(req, { conversationId: c.id, command: actionId, kind: 'action' });
  if (actionId === 'task_done') {
    const t = await ctx.api('PATCH', `/tasks/${Number(value)}`, { status: 'done' });
    return { ephemeral: reply(`Done: “${t.title}”.`), done: String(value), effect: 'confetti' };
  }
  if (actionId === 'plan_today') {
    const t = await ctx.api('GET', `/tasks/${Number(value)}`);
    await ctx.api('POST', '/my-day', { day: ctx.today, task_id: t.id });
    return { ephemeral: reply(`Added “${t.title}” to My Day.`), planned: String(value) };
  }
  if (actionId === 'post_standup') {
    const s = await ctx.api('GET', '/digest/standup');
    const message = postCommandMessage(c.id, req.user.id, s.text, { command: { name: 'standup', by: 'agram' } });
    return { message, ephemeral: null };
  }
  throw new CommandError('Unknown button.');
}

// ---- routes ---------------------------------------------------------------------------------------
const sessionOnly = (req, res, next) => (req.apiToken ? bad(res, 'Manage integrations in the Agram app', 403) : next());
const admin = (req, res, next) => (req.user.role === 'admin' ? next() : bad(res, 'Only team admins can manage slash commands', 403));
const memberChat = (req, res, id) => {
  const c = conversationById(id);
  if (!c || !isConversationMember(c.id, req.user.id)) { bad(res, 'Chat not found', 404); return null; }
  return c;
};
const appCommandOut = (a, withRuns = false) => ({
  id: a.id, name: a.name, app_name: a.app_name, description: a.description, usage_hint: a.usage_hint, url: a.url, roles: a.roles, active: !!a.active,
  created_at: a.created_at, last_used_at: a.last_used_at, last_status: a.last_status, last_error: a.last_error,
  ...(withRuns ? { runs_7d: accounts.prepare("SELECT COUNT(*) n FROM command_runs WHERE app_command_id = ? AND at >= ?").get(a.id, new Date(Date.now() - 7 * 864e5).toISOString()).n } : {}),
});

/** Team routes (after teamScope). */
export function mountCommandRoutes(app) {
  app.get('/api/commands', (req, res) => { res.set('Cache-Control', 'private, no-store'); res.json(commandsFor(req.user)); });

  app.post('/api/commands/preview', (req, res) => {
    const c = memberChat(req, res, Number(req.body?.conversation_id));
    if (!c) return;
    res.json(previewCommand(req, c, String(req.body?.text || '').slice(0, 4000)));
  });

  app.post('/api/conversations/:id/commands', async (req, res) => {
    const c = memberChat(req, res, Number(req.params.id));
    if (!c) return;
    const text = String(req.body?.text || '').trim();
    if (!text || text.length > 4000) return bad(res, 'Write a command of up to 4,000 characters');
    const key = typeof req.body?.client_key === 'string' && /^[\w-]{1,64}$/.test(req.body.client_key) ? req.body.client_key : null;
    try { res.json(await runCommand(req, c, text, key)); }
    catch (e) { console.error('command', e); bad(res, 'Something went wrong running that command', 500); }
  });

  app.post('/api/messages/:id/actions', async (req, res) => {
    const m = messageRow(Number(req.params.id));
    if (!m || !isConversationMember(m.conversation_id, req.user.id)) return bad(res, 'Message not found', 404);
    const actionId = String(req.body?.action_id || '').slice(0, 64);
    if (tooFast(req.user.id)) return bad(res, 'Too many presses. Wait a moment.', 429);
    try { res.json({ ok: true, ...(await pressPosted(req, m, actionId, req.body?.value)) }); }
    catch (e) {
      if (!(e instanceof CommandError)) console.error('card action', e);
      res.status(e instanceof CommandError && e.status === 404 ? 404 : 200).json({ ok: false, ephemeral: reply(e instanceof CommandError ? e.message : 'That button didn’t work. Please try again.', null, 'error') });
    }
  });

  app.post('/api/commands/actions', async (req, res) => {
    const ref = readRef(req.body?.token);
    if (!ref || ref.u !== req.user.id) return res.json({ ok: false, ephemeral: reply('This reply has expired. Run the command again.', null, 'error') });
    if (tooFast(req.user.id)) return bad(res, 'Too many presses. Wait a moment.', 429);
    try { res.json({ ok: true, ...(await pressPrivate(req, ref, String(req.body?.action_id || '').slice(0, 64), req.body?.value, req.body?.card)) }); }
    catch (e) {
      if (!(e instanceof CommandError)) console.error('reply action', e);
      res.json({ ok: false, ephemeral: reply(e instanceof CommandError ? e.message : 'That button didn’t work. Please try again.', null, 'error') });
    }
  });

  // ---- admins: Agram's own commands on or off, app commands, and the log -------------------------
  app.get('/api/integrations/commands', sessionOnly, admin, (req, res) => {
    const teamId = currentTeamId();
    const settings = settingsFor(teamId);
    const people = Object.fromEntries(db.prepare('SELECT id, name FROM users').all().map((u) => [u.id, u.name]));
    res.json({
      builtins: BUILTINS.map((c) => ({ ...builtinOut(c), enabled: settings[c.name] ? !!settings[c.name].enabled : true, roles: settings[c.name]?.roles || 'all' })),
      apps: appCommandsOf(teamId).map((a) => appCommandOut(a, true)),
      runs: accounts.prepare('SELECT * FROM command_runs WHERE team_id = ? ORDER BY id DESC LIMIT 60').all(teamId).map((r) => ({ id: r.id, user: people[r.user_id] || 'Former member', command: r.command, source: r.source, kind: r.kind, ok: !!r.ok, ms: r.ms, error: r.error, at: r.at })),
      usage_7d: accounts.prepare("SELECT command, COUNT(*) n FROM command_runs WHERE team_id = ? AND kind = 'run' AND at >= ? GROUP BY command ORDER BY n DESC LIMIT 10").all(teamId, new Date(Date.now() - 7 * 864e5).toISOString()),
    });
  });
  app.patch('/api/integrations/commands/builtin/:name', sessionOnly, admin, (req, res) => {
    const spec = BUILTINS.find((c) => c.name === req.params.name);
    if (!spec) return bad(res, 'Command not found', 404);
    if (spec.help && req.body?.enabled === false) return bad(res, '/help stays on so everyone can find the commands');
    const cur = settingsFor(currentTeamId())[spec.name] || { enabled: 1, roles: 'all' };
    const enabled = 'enabled' in (req.body || {}) ? (req.body.enabled ? 1 : 0) : cur.enabled;
    const roles = ROLES.includes(req.body?.roles) ? req.body.roles : cur.roles;
    accounts.prepare('INSERT INTO command_settings (team_id, name, enabled, roles) VALUES (?, ?, ?, ?) ON CONFLICT(team_id, name) DO UPDATE SET enabled = excluded.enabled, roles = excluded.roles').run(currentTeamId(), spec.name, enabled, roles);
    audit(req, 'command.settings', { command: spec.name, enabled: !!enabled, roles });
    res.json({ ...builtinOut(spec), enabled: !!enabled, roles });
  });

  const cleanApp = (b, existing = null) => {
    const out = {};
    if (!existing || 'name' in b) {
      const name = String(b.name || '').trim().replace(/^\//, '').toLowerCase();
      if (!APP_NAME_RE.test(name)) return { error: 'Command names are 2 to 32 letters, numbers, - or _, starting with a letter' };
      if (builtinByName.has(name)) return { error: `/${name} is one of Agram’s own commands. Choose another name.` };
      out.name = name;
    }
    if (!existing || 'app_name' in b) { out.app_name = String(b.app_name || '').trim().slice(0, 60); if (!out.app_name) return { error: 'Give the app a name, such as Deploy Bot' }; }
    if (!existing || 'url' in b) { out.url = String(b.url || '').trim(); const p = destinationProblem(out.url); if (p) return { error: p }; }
    if ('description' in b) out.description = String(b.description || '').trim().slice(0, 120);
    if ('usage_hint' in b) out.usage_hint = String(b.usage_hint || '').trim().slice(0, 80);
    if ('roles' in b) { if (!ROLES.includes(b.roles)) return { error: 'Choose who can use it' }; out.roles = b.roles; }
    if (existing && 'active' in b) out.active = b.active ? 1 : 0;
    return { out };
  };
  app.post('/api/integrations/commands', sessionOnly, admin, (req, res) => {
    const { error, out } = cleanApp(req.body || {});
    if (error) return bad(res, error);
    const teamId = currentTeamId();
    if (accounts.prepare('SELECT 1 FROM app_commands WHERE team_id = ? AND name = ?').get(teamId, out.name)) return bad(res, `/${out.name} already exists in this team`, 409);
    if (accounts.prepare('SELECT COUNT(*) n FROM app_commands WHERE team_id = ?').get(teamId).n >= 50) return bad(res, 'A team can have up to 50 app commands');
    const secret = 'agcs_' + crypto.randomBytes(24).toString('base64url');
    const info = accounts.prepare('INSERT INTO app_commands (team_id, name, app_name, description, usage_hint, url, secret, roles, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(teamId, out.name, out.app_name, out.description || '', out.usage_hint || '', out.url, secret, out.roles || 'all', req.user.id, now());
    audit(req, 'command.app_added', { command: out.name, app: out.app_name, host: new URL(out.url).host });
    res.status(201).json({ ...appCommandOut(accounts.prepare('SELECT * FROM app_commands WHERE id = ?').get(Number(info.lastInsertRowid))), secret });
  });
  app.patch('/api/integrations/commands/:id', sessionOnly, admin, (req, res) => {
    const a = accounts.prepare('SELECT * FROM app_commands WHERE id = ? AND team_id = ?').get(Number(req.params.id), currentTeamId());
    if (!a) return bad(res, 'Command not found', 404);
    const { error, out } = cleanApp(req.body || {}, a);
    if (error) return bad(res, error);
    if (out.name && out.name !== a.name && accounts.prepare('SELECT 1 FROM app_commands WHERE team_id = ? AND name = ?').get(a.team_id, out.name)) return bad(res, `/${out.name} already exists in this team`, 409);
    const next = { ...a, ...out };
    accounts.prepare('UPDATE app_commands SET name = ?, app_name = ?, description = ?, usage_hint = ?, url = ?, roles = ?, active = ? WHERE id = ?').run(next.name, next.app_name, next.description, next.usage_hint, next.url, next.roles, next.active, a.id);
    audit(req, 'command.app_changed', { command: next.name, changed: Object.keys(out) });
    res.json(appCommandOut(accounts.prepare('SELECT * FROM app_commands WHERE id = ?').get(a.id), true));
  });
  app.post('/api/integrations/commands/:id/secret', sessionOnly, admin, (req, res) => {
    const a = accounts.prepare('SELECT * FROM app_commands WHERE id = ? AND team_id = ?').get(Number(req.params.id), currentTeamId());
    if (!a) return bad(res, 'Command not found', 404);
    const secret = 'agcs_' + crypto.randomBytes(24).toString('base64url');
    accounts.prepare('UPDATE app_commands SET secret = ? WHERE id = ?').run(secret, a.id);
    audit(req, 'command.app_secret_rotated', { command: a.name });
    res.json({ secret });
  });
  app.delete('/api/integrations/commands/:id', sessionOnly, admin, (req, res) => {
    const a = accounts.prepare('SELECT * FROM app_commands WHERE id = ? AND team_id = ?').get(Number(req.params.id), currentTeamId());
    if (!a) return bad(res, 'Command not found', 404);
    accounts.prepare('DELETE FROM app_commands WHERE id = ?').run(a.id);
    accounts.prepare('DELETE FROM command_responses WHERE app_command_id = ?').run(a.id);
    audit(req, 'command.app_removed', { command: a.name, app: a.app_name });
    res.json({ ok: true });
  });
}

/** Public: an app answering later through its response address (up to 5 times within 30 minutes). */
export function mountCommandHooks(app) {
  app.post('/hooks/commands/:token', express.json({ limit: '256kb' }), (req, res) => {
    const token = String(req.params.token || '');
    if (!/^agram_resp_[\w-]{30,}$/.test(token)) return res.status(404).json({ ok: false, error: 'Unknown response address' });
    const row = accounts.prepare('SELECT * FROM command_responses WHERE token_hash = ?').get(hashToken(token));
    if (!row || row.expires_at < now() || row.uses_left < 1) return res.status(410).json({ ok: false, error: 'This response address has expired' });
    accounts.prepare('UPDATE command_responses SET uses_left = uses_left - 1 WHERE token_hash = ?').run(row.token_hash);
    const answer = normaliseAppResponse(req.body);
    if (!answer) return res.status(400).json({ ok: false, error: 'Send JSON with "text" or "card"' });
    try {
      inTeam(row.team_id, () => {
        const a = accounts.prepare('SELECT * FROM app_commands WHERE id = ? AND active = 1').get(row.app_command_id);
        const c = conversationById(row.conversation_id);
        const user = db.prepare('SELECT * FROM users WHERE id = ? AND active = 1').get(row.user_id);
        if (!a || !c || !user || !isConversationMember(c.id, user.id)) throw new Error('The chat or the person is no longer available');
        const out = deliverAppAnswer({ user, headers: {}, socket: {} }, c, a, answer, { replaceMessageId: row.message_id });
        if (out.ephemeral) sendToUserInTeam(user.id, 'command:ephemeral', { conversation_id: c.id, ...out.ephemeral }, row.team_id);
        record({ user }, { conversationId: c.id, command: a.name, source: 'app', appId: a.id, kind: 'response' });
      });
      res.json({ ok: true });
    } catch (e) { res.status(410).json({ ok: false, error: e.message }); }
  });
}
