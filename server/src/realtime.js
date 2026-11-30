import { WebSocketServer } from 'ws';
import { verifyToken, teamAccess, resolveTeamId } from './auth.js';
import { accounts, currentTeamId, now } from './db.js';

const clients = new Map(); // ws -> { userId, teamId }: each window watches one team
let wssRef = null;

/** Close every live connection immediately (used on shutdown so the port frees at once). */
export function closeRealtime() {
  for (const ws of clients.keys()) { try { ws.terminate(); } catch { /* gone */ } }
  clients.clear();
  try { wssRef?.close(); } catch { /* closed */ }
}

export function attachRealtime(server) {
  const wss = new WebSocketServer({ server, path: '/ws' });
  // ws re-emits the HTTP server's errors (e.g. port already in use). The HTTP server's own listener
  // handles them; without this one they would crash the process.
  wss.on('error', () => {});
  wssRef = wss;
  wss.on('connection', (ws, req) => {
    const url = new URL(req.url, 'http://x');
    const user = verifyToken(url.searchParams.get('token'));
    if (!user) return ws.close(4001, 'unauthorized');
    const teamId = resolveTeamId(user.id, url.searchParams.get('team'));
    if (teamAccess(user.id, teamId).error) return ws.close(4003, 'not a member of this team');
    clients.set(ws, { userId: user.id, teamId });
    accounts.prepare('UPDATE users SET last_seen = ? WHERE id = ?').run(now(), user.id);
    broadcastPresence(teamId);
    ws.isAlive = true;
    ws.on('pong', () => (ws.isAlive = true));
    ws.on('close', () => {
      clients.delete(ws);
      accounts.prepare('UPDATE users SET last_seen = ? WHERE id = ?').run(now(), user.id);
      broadcastPresence(teamId);
    });
    ws.on('message', () => {}); // client -> server messages not needed (REST does writes)
  });
  const iv = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) { ws.terminate(); continue; }
      ws.isAlive = false;
      ws.ping();
    }
  }, 30000);
  wss.on('close', () => clearInterval(iv));
  return wss;
}

function send(ws, msg) {
  if (ws.readyState === 1) ws.send(JSON.stringify(msg));
}

/** Send an event to everyone currently looking at this team (the team of the current request). */
export function broadcast(type, payload, teamId = currentTeamId()) {
  if (!teamId) return;
  for (const [ws, c] of clients) if (c.teamId === teamId) send(ws, { type, payload });
}

/** Send an event to one person, in every window they have open (whichever team it shows). */
export function sendToUser(userId, type, payload) {
  for (const [ws, c] of clients) if (c.userId === userId) send(ws, { type, payload });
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
