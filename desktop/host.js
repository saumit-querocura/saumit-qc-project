// "Host the team on this computer": runs the X-factor team server inside the desktop app,
// and answers discovery requests so colleagues' apps find it on the office network.
const { app, powerSaveBlocker } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const dgram = require('node:dgram');
const net = require('node:net');
const { pathToFileURL } = require('node:url');

const HTTP_PORT = Number(process.env.XFACTOR_PORT || 4300);
const DISCOVERY_PORT = 4301;
const PROBE = 'XFACTOR_DISCOVER_V1';

const configFile = () => path.join(app.getPath('userData'), 'xfactor-config.json');
function readConfig() {
  try { return JSON.parse(fs.readFileSync(configFile(), 'utf8')); } catch { return {}; }
}
function writeConfig(patch) {
  const next = { ...readConfig(), ...patch };
  fs.mkdirSync(path.dirname(configFile()), { recursive: true });
  fs.writeFileSync(configFile(), JSON.stringify(next, null, 2));
  return next;
}

let server = null; // the imported server module
let responder = null;
let lastError = null;
let sleepBlocker = null;
let stoppedThisSession = false; // the embedded server can only be started once per app run

function lanAddresses() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')) out.push({ name, address: a.address, url: `http://${a.address}:${HTTP_PORT}` });
    }
  }
  return out;
}

/** Resolves true once nothing is listening on the port (waits for a previous X-factor to finish closing). */
function portFree(port) {
  return new Promise((resolve) => {
    const t = net.createServer();
    t.once('error', () => resolve(false));
    t.once('listening', () => t.close(() => resolve(true)));
    t.listen(port);
  });
}
async function waitForPort(port, ms = 10000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (await portFree(port)) return true;
    await new Promise((r) => setTimeout(r, 700));
  }
  return false;
}
async function whoIsOnPort(port) {
  try {
    const h = await (await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(2000) })).json();
    return h.app === 'x-factor' ? 'x-factor' : 'other';
  } catch { return 'other'; }
}

async function startHost() {
  if (server) return status();
  if (stoppedThisSession) {
    lastError = 'Hosting was turned off. Restart X-factor to start hosting again.';
    throw new Error(lastError);
  }
  // After a restart or an update the previous X-factor may still be closing; give it time to let go.
  if (!(await waitForPort(HTTP_PORT))) {
    lastError = (await whoIsOnPort(HTTP_PORT)) === 'x-factor'
      ? 'Another copy of X-factor is still running the team server on this computer. Quit it (right-click the X-factor icon by the clock → Quit, or end “X-factor” in Task Manager), then click Restart X-factor.'
      : `Another program on this computer is using port ${HTTP_PORT}, which X-factor needs. Close that program, then click Restart X-factor.`;
    throw new Error(lastError);
  }
  const dataDir = path.join(app.getPath('userData'), 'team-server');
  process.env.QC_DATA_DIR = dataDir;
  process.env.PORT = String(HTTP_PORT);
  process.env.QC_CLIENT_DIR = path.join(__dirname, 'renderer'); // colleagues can also use a browser
  try {
    server = await import(pathToFileURL(path.join(__dirname, 'server-src', 'index.js')).href);
    await server.ready;
    lastError = null;
  } catch (e) {
    lastError = e.code === 'EADDRINUSE' ? `Port ${HTTP_PORT} is already in use on this computer. Close the other program using it and restart X-factor.` : String(e.message || e);
    server = null;
    throw new Error(lastError);
  }
  startResponder();
  // While this computer hosts the team, don't let it fall asleep when idle (closing the lid still sleeps).
  if (sleepBlocker === null) sleepBlocker = powerSaveBlocker.start('prevent-app-suspension');
  return status();
}

function startResponder() {
  responder = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  responder.on('message', async (msg, rinfo) => {
    if (msg.toString() !== PROBE) return;
    try {
      const health = await (await fetch(`http://127.0.0.1:${HTTP_PORT}/api/health`)).json();
      const reply = JSON.stringify({ app: 'x-factor', team: health.team, team_id: health.team_id, port: HTTP_PORT, host: os.hostname(), version: health.version });
      responder.send(reply, rinfo.port, rinfo.address);
    } catch { /* server not ready */ }
  });
  responder.on('error', (e) => console.error('Discovery responder error', e));
  responder.bind(DISCOVERY_PORT);
}

/** Broadcast a probe on every network and collect the X-factor servers that answer. */
function discover(timeoutMs = 1500) {
  return new Promise((resolve) => {
    const found = new Map();
    const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    const finish = () => { try { sock.close(); } catch { /* closed */ } resolve([...found.values()]); };
    sock.on('message', (msg, rinfo) => {
      try {
        const info = JSON.parse(msg.toString());
        if (info.app !== 'x-factor') return;
        const url = `http://${rinfo.address}:${info.port}`;
        found.set(info.team_id + url, { ...info, url, address: rinfo.address });
      } catch { /* not ours */ }
    });
    sock.on('error', finish);
    sock.bind(0, () => {
      sock.setBroadcast(true);
      const targets = new Set(['255.255.255.255', '127.0.0.1']);
      for (const list of Object.values(os.networkInterfaces())) {
        for (const a of list || []) {
          if (a.family !== 'IPv4' || a.internal) continue;
          const ip = a.address.split('.').map(Number), mask = a.netmask.split('.').map(Number);
          targets.add(ip.map((b, i) => (b & mask[i]) | (~mask[i] & 255)).join('.'));
        }
      }
      for (const t of targets) sock.send(PROBE, DISCOVERY_PORT, t, () => {});
    });
    setTimeout(finish, timeoutMs);
  });
}

function status() {
  return { enabled: !!readConfig().host, running: !!server, port: HTTP_PORT, addresses: lanAddresses(), hostname: os.hostname(), error: lastError, dataDir: path.join(app.getPath('userData'), 'team-server') };
}

async function stopHost() {
  try { responder?.close(); } catch { /* closed */ }
  responder = null;
  if (sleepBlocker !== null) { powerSaveBlocker.stop(sleepBlocker); sleepBlocker = null; }
  if (server?.stop) await server.stop();
  if (server) stoppedThisSession = true;
  server = null;
}

module.exports = { readConfig, writeConfig, startHost, stopHost, discover, status };
