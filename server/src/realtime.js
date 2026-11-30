import { WebSocketServer } from 'ws';
import { verifyToken } from './auth.js';
import { db, now } from './db.js';

const clients = new Map(); // ws -> userId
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
    clients.set(ws, user.id);
    db.prepare('UPDATE users SET last_seen = ? WHERE id = ?').run(now(), user.id);
    broadcastPresence();
    ws.isAlive = true;
    ws.on('pong', () => (ws.isAlive = true));
    ws.on('close', () => {
      clients.delete(ws);
      db.prepare('UPDATE users SET last_seen = ? WHERE id = ?').run(now(), user.id);
      broadcastPresence();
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

/** Broadcast an event to every connected team member. */
export function broadcast(type, payload) {
  for (const ws of clients.keys()) send(ws, { type, payload });
}

/** Send an event to one user (all of their open windows). */
export function sendToUser(userId, type, payload) {
  for (const [ws, uid] of clients) if (uid === userId) send(ws, { type, payload });
}

export function onlineUserIds() {
  return [...new Set(clients.values())];
}

function broadcastPresence() {
  broadcast('presence', { online: onlineUserIds() });
}
