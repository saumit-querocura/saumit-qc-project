import { WebSocketServer } from 'ws';
import { verifyToken, teamAccess, resolveTeamId } from './auth.js';
import { sessionEpoch } from './early-access-reauth.js';
import { accounts, currentTeamId, now } from './db.js';
import { handleCallMessage, leaveAllCalls, ringAgain } from './calls.js';
import { relayTyping } from './routes/collab.js';
import { inTeam } from './db.js';
import { workspacePlan } from './plans.js';
import { emitTeamEvent } from './integrations/webhooks.js';
import { audienceOf } from './task-access.js';

const PROTOCOL = 'agram', TOKEN_PREFIX = 'agram.session.';
const MAX_WINDOWS = Number(process.env.QC_MAX_WINDOWS) || 60; // live windows one person can have open

const clients = new Map(); // ws -> { userId, teamId }: each window watches one team
let wssRef = null;

/** Close every live connection immediately (used on shutdown so the port frees at once). */
export function closeRealtime() {
  for (const ws of clients.keys()) { try { ws.terminate(); } catch { /* gone */ } }
  clients.clear();
  try { wssRef?.close(); } catch { /* closed */ }
}

export function attachRealtime(server) {
  const wss = new WebSocketServer({
    server, path: '/ws', maxPayload: 256 * 1024, perMessageDeflate: false,
    // The browser app sends its session as a second "protocol", so it never appears in a web address (or in a log of
    // addresses). Only the plain name is answered back.
    handleProtocols: (offered) => (offered.has(PROTOCOL) ? PROTOCOL : false),
  });
  // ws re-emits the HTTP server's errors (e.g. port already in use). The HTTP server's own listener
  // handles them; without this one they would crash the process.
  wss.on('error', () => {});
  wssRef = wss;
  const lastPlan = new Map();
  wss.on('connection', (ws, req) => {
    const url = new URL(req.url, 'http://x');
    const offered = String(req.headers['sec-websocket-protocol'] || '').split(',').map((x) => x.trim()).find((x) => x.startsWith(TOKEN_PREFIX));
    const token = offered ? offered.slice(TOKEN_PREFIX.length) : url.searchParams.get('token');
    ws.on('error', () => {}); // a message that is too large or malformed closes this connection only
    const user = verifyToken(token);
    if (!user) return ws.close(4001, 'unauthorized');
    const teamId = resolveTeamId(user.id, url.searchParams.get('team'));
    if (teamAccess(user.id, teamId).error) return ws.close(4003, 'not a member of this team');
    if ([...clients.values()].filter((c) => c.userId === user.id).length >= MAX_WINDOWS) return ws.close(1013, 'too many windows');
    clients.set(ws, { userId: user.id, teamId, token, epoch: sessionEpoch(), crossTeamChat: url.searchParams.get('cross_team_chat') === '1' });
    const plan = inTeam(teamId, workspacePlan);
    if (!lastPlan.has(teamId)) lastPlan.set(teamId, plan.plan);
    send(ws, { type: 'workspace:plan', payload: plan });
    accounts.prepare('UPDATE users SET last_seen = ? WHERE id = ?').run(now(), user.id);
    broadcastPresence(teamId);
    ringAgain(user.id, teamId); // opened from a call notification: ring here straight away
    ws.isAlive = true;
    ws.on('pong', () => (ws.isAlive = true));
    ws.on('close', () => {
      clients.delete(ws);
      try { // (the database may already be closed while the server shuts down)
        if (![...clients.values()].some((c) => c.userId === user.id && c.teamId === teamId)) leaveAllCalls(user.id, teamId);
        accounts.prepare('UPDATE users SET last_seen = ? WHERE id = ?').run(now(), user.id);
        broadcastPresence(teamId);
      } catch { /* shutting down */ }
    });
    // Windows only send call signalling over the socket; everything else goes through the REST API.
    ws.on('message', (raw) => {
      if (!currentSession(ws)) return;
      if (raw.length > 120_000) return;
      // Far more than a busy call needs: one window can't keep the server busy for everyone
      const t = Date.now();
      if (t - (ws.burstAt || 0) > 10e3) { ws.burstAt = t; ws.burst = 0; }
      if (++ws.burst > 1000) return ws.close(1008, 'too many messages');
      let msg;
      try { msg = JSON.parse(raw); } catch { return; }
      if (typeof msg?.type === 'string' && msg.type.startsWith('call:')) {
        try { handleCallMessage(clients.get(ws) || { userId: user.id, teamId }, msg); } catch (e) { console.error('Call message failed', e); }
      } else if (msg?.type === 'chat:typing' && msg.conversation_id) {
        const now2 = Date.now();
        if (now2 - (ws.lastTyping || 0) < 2000) return; // at most every 2 seconds
        ws.lastTyping = now2;
        try { inTeam(teamId, () => relayTyping(user.id, msg.conversation_id)); } catch { /* ignore */ }
      }
    });
  });
  const iv = setInterval(() => {
    for (const ws of wss.clients) {
      if (!currentSession(ws) || !stillAllowed(ws)) continue;
      if (!ws.isAlive) { ws.terminate(); continue; }
      ws.isAlive = false;
      ws.ping();
    }
    // CLI changes run outside this process. Check only connected workspaces at
    // the existing heartbeat; all server-side capability checks take effect on write.
    const teamIds = new Set([...clients.values()].map(c => c.teamId));
    for (const id of lastPlan.keys()) if (!teamIds.has(id)) lastPlan.delete(id);
    for (const id of teamIds) {
      try {
        const next = inTeam(id, workspacePlan);
        if (next.plan === lastPlan.get(id)) continue;
        lastPlan.set(id, next.plan);
        for (const [ws, c] of clients) {
          if (c.teamId !== id) continue;
          if (verifyToken(c.token) && !teamAccess(c.userId, id).error) send(ws, { type: 'workspace:plan', payload: next });
        }
      } catch { /* workspace was removed or temporarily unavailable */ }
    }
  }, 30000);
  wss.on('close', () => clearInterval(iv));
  return wss;
}

function currentSession(ws) {
  const client = clients.get(ws);
  if (!client || client.epoch === sessionEpoch()) return true;
  if (ws.readyState === 1) ws.close(4001, 'early-access-reset');
  return false;
}

/**
 * Signed out, removed from the team or paused since this window connected? Then it is closed. The code is an ordinary
 * one, so the window tries once more: with a new session (the person just changed their password here) it carries on,
 * and without one it is refused.
 */
function stillAllowed(ws) {
  const c = clients.get(ws);
  if (!c) return true;
  try {
    if (verifyToken(c.token, { touch: false }) && !teamAccess(c.userId, c.teamId).error) return true;
  } catch { return true; } // the database is closing
  clients.delete(ws); // nothing more is sent to it
  try { ws.close(4000, 'session-ended'); } catch { /* gone */ }
  return false;
}
/** After a person signed devices out: close the windows of those devices now. */
export function dropEndedSessions(userId) {
  for (const [ws, c] of [...clients]) if (c.userId === userId) stillAllowed(ws);
}

function send(ws, msg) {
  if (ws.readyState === 1 && currentSession(ws)) ws.send(JSON.stringify(msg));
}

/** Things inside the server that react to a team's events (workflows). A listener's failure never breaks the request. */
const teamListeners = [];
export const onTeamEvent = (fn) => { teamListeners.push(fn); };
export function emitLocalEvent(type, payload, teamId = currentTeamId()) {
  if (!teamId) return;
  for (const fn of teamListeners) { try { fn(type, payload, teamId); } catch (e) { console.error('Team event listener failed:', e.message); } }
}

/** Send an event to everyone currently looking at this team (the team of the current request). */
export function broadcast(type, payload, teamId = currentTeamId()) {
  if (!teamId) return;
  // A private task (or one only its maker and assignees see) reaches only those people:
  // their windows and their assistants, never the team's webhooks or team-wide workflows.
  const only = restrictedAudience(type, payload, teamId);
  if (only) {
    const { audience, ...clean } = payload || {};
    const people = new Set(only.map(Number));
    for (const [ws, c] of clients) if (c.teamId === teamId && people.has(c.userId)) send(ws, { type, payload: clean });
    for (const uid of people) emitUserEvent(uid, type, clean, teamId);
    return;
  }
  for (const [ws, c] of clients) if (c.teamId === teamId) send(ws, { type, payload });
  emitTeamEvent(type, payload, teamId); // the team's webhooks (Zapier, Make, n8n, their own systems)
  emitLocalEvent(type, payload, teamId);
}

/** null for an event the whole team may see, or the people a restricted task's event may reach. Fails closed. */
function restrictedAudience(type, payload, teamId) {
  try {
    return currentTeamId() === teamId ? audienceOf(type, payload) : inTeam(teamId, () => audienceOf(type, payload));
  } catch (e) {
    console.error('Task audience check failed:', e.message);
    return /^(task:|comment:|activity$)/.test(type) ? [] : null;
  }
}

/** Things inside the server that follow one person's live updates (assistants connected over MCP). Never breaks the request. */
const userListeners = [];
export const onUserEvent = (fn) => { userListeners.push(fn); };
function emitUserEvent(userId, type, payload, teamId) {
  if (!teamId) return;
  for (const fn of userListeners) { try { fn(userId, type, payload, teamId); } catch (e) { console.error('User event listener failed:', e.message); } }
}

/** Send an event to one person, in every window they have open (whichever team it shows). */
export function sendToUser(userId, type, payload) {
  for (const [ws, c] of clients) if (c.userId === userId) send(ws, { type, payload });
  emitUserEvent(userId, type, payload, payload?.team_id ?? currentTeamId());
}

/** Deliver a short preview only to eligible recipients on another team, and only to clients that render it. */
export function sendCrossTeamMessage(recipientIds, payload, canReceive) {
  const wanted = new Set(recipientIds), eligible = new Map(), delivered = new Set();
  for (const [ws, client] of clients) {
    const id = client.userId;
    if (ws.readyState !== 1 || !client.crossTeamChat || client.teamId === payload.team_id || !wanted.has(id) || !verifyToken(client.token)) continue;
    if (!eligible.has(id)) eligible.set(id, canReceive(id));
    if (!eligible.get(id)) continue;
    try { send(ws, { type:'message:elsewhere', payload }); delivered.add(id); } catch { /* normal push remains a fallback */ }
  }
  return delivered;
}

/** Does this person have an Agram window connected (optionally: showing this team)? */
export function isUserConnected(userId, teamId = null) {
  for (const c of clients.values()) if (c.userId === userId && (!teamId || c.teamId === teamId)) return true;
  return false;
}

/** Send an event to one person, only in windows showing this team. */
export function sendToUserInTeam(userId, type, payload, teamId = currentTeamId()) {
  for (const [ws, c] of clients) if (c.userId === userId && c.teamId === teamId) send(ws, { type, payload });
  emitUserEvent(userId, type, payload, teamId);
}

/** Disconnect a person's windows on a team (they were removed from it). */
export function dropFromTeam(userId, teamId) {
  for (const [ws, c] of clients) if (c.userId === userId && c.teamId === teamId) { try { ws.close(4003, 'removed from team'); } catch { /* gone */ } }
}

export function onlineUserIds(teamId = currentTeamId()) {
  return [...new Set([...clients.values()].filter((c) => c.teamId === teamId).map((c) => c.userId))];
}

function broadcastPresence(teamId) {
  broadcast('presence', { online: onlineUserIds(teamId) }, teamId);
}
