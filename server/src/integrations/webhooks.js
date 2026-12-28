// Webhooks.
// Outgoing: a team's admins send signed events (tasks, comments, events, projects) to tools such as Zapier, Make,
// n8n or their own systems. Deliveries are signed (HMAC-SHA256), retried, logged, and can never reach private
// addresses (checked on every connection, so a changing DNS answer cannot point a hook inside the network).
// Incoming: a secret URL that posts into one chat. It understands Slack- and Discord-style bodies, plain text,
// and GitHub events, so tools that can already "post to Slack" can post to Agram.
import crypto from 'node:crypto';
import dns from 'node:dns';
import net from 'node:net';
import https from 'node:https';
import http from 'node:http';
import { accounts, db, now } from '../db.js';
import { hashToken } from './tokens.js';
import { detectFormat, describe, render, FORMATS } from './chat-formats.js';

accounts.exec(`
  CREATE TABLE IF NOT EXISTS webhooks (
    id INTEGER PRIMARY KEY,
    team_id INTEGER NOT NULL,
    url TEXT NOT NULL,
    secret TEXT NOT NULL,
    events TEXT NOT NULL DEFAULT '*',
    description TEXT NOT NULL DEFAULT '',
    active INTEGER NOT NULL DEFAULT 1,
    created_by INTEGER,
    created_at TEXT NOT NULL,
    last_delivery_at TEXT,
    last_status INTEGER,
    consecutive_failures INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS idx_webhooks_team ON webhooks(team_id);
  CREATE TABLE IF NOT EXISTS webhook_deliveries (
    id INTEGER PRIMARY KEY,
    webhook_id INTEGER NOT NULL REFERENCES webhooks(id) ON DELETE CASCADE,
    event_id TEXT NOT NULL,
    event TEXT NOT NULL,
    attempt INTEGER NOT NULL,
    status INTEGER,
    ok INTEGER NOT NULL DEFAULT 0,
    error TEXT,
    duration_ms INTEGER,
    at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_hook ON webhook_deliveries(webhook_id, id);
  CREATE TABLE IF NOT EXISTS incoming_hooks (
    id INTEGER PRIMARY KEY,
    team_id INTEGER NOT NULL,
    conversation_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'generic' CHECK(kind IN ('generic','github','gitlab')),
    token_hash TEXT NOT NULL UNIQUE,
    hint TEXT NOT NULL DEFAULT '',
    signing_secret TEXT,
    created_by INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    last_used_at TEXT,
    revoked_at TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_incoming_hooks_team ON incoming_hooks(team_id);
`);
// Chat apps (Slack, Discord, Teams, Google Chat) get readable messages instead of signed JSON.
if (!accounts.prepare("SELECT 1 FROM pragma_table_info('webhooks') WHERE name = 'format'").get()) {
  accounts.exec("ALTER TABLE webhooks ADD COLUMN format TEXT NOT NULL DEFAULT 'agram'");
}
export { detectFormat, FORMATS };

// ---- Which events can be sent -----------------------------------------------------------------
export const WEBHOOK_EVENTS = {
  'task:created': 'task.created', 'task:updated': 'task.updated', 'task:deleted': 'task.deleted',
  'comment:created': 'comment.created', 'event:created': 'event.created', 'event:updated': 'event.updated',
  'event:deleted': 'event.deleted', 'project:updated': 'project.updated', 'project:deleted': 'project.deleted',
};
export const PUBLIC_EVENTS = [...new Set(Object.values(WEBHOOK_EVENTS))];

// ---- Safe destinations --------------------------------------------------------------------------
/** True for addresses inside a private network, this machine, or otherwise not on the public internet. */
const V4 = [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3]];
const inside4 = new net.BlockList(), public6 = new net.BlockList(), inside6 = new net.BlockList();
for (const [a, n] of V4) inside4.addSubnet(a, n, 'ipv4');
public6.addSubnet('2000::', 3, 'ipv6'); // the only range handed out for the public internet
// …apart from these: addresses that carry an IPv4 address inside (Teredo, 6to4) and ones kept for examples
for (const [a, n] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]]) inside6.addSubnet(a, n, 'ipv6');
export function privateAddress(ip) {
  const v = String(ip || '').replace(/^\[|\]$/g, '').replace(/%.*$/, '').toLowerCase();
  if (net.isIPv4(v)) return inside4.check(v, 'ipv4');
  if (!net.isIPv6(v)) return true; // not an address at all: never treat it as safe
  return !public6.check(v, 'ipv6') || inside6.check(v, 'ipv6');
}
const allowHttp = () => process.env.QC_WEBHOOK_ALLOW_PRIVATE === '1'; // for local testing only

/** Checks a destination URL; returns an error message or null. */
export function destinationProblem(url) {
  let u;
  try { u = new URL(url); } catch { return 'Enter a full web address, starting with https://'; }
  if (u.protocol !== 'https:' && !(allowHttp() && u.protocol === 'http:')) return 'Webhook addresses must start with https://';
  if (u.username || u.password) return 'Put credentials in your receiving app, not in the address';
  // An address written as numbers is connected to directly, without the DNS check below, so it is checked here.
  // IPv6 ones come in square brackets, and a name may end in a dot.
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!allowHttp() && (/(^|\.)(localhost|local|internal|localdomain|home\.arpa)$/.test(host) || (net.isIP(host) && privateAddress(host)))) return 'That address is not on the public internet';
  return null;
}

/** DNS lookup that refuses private answers, used for each connection. */
function safeLookup(hostname, options, cb) {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return cb(err);
    const list = Array.isArray(addresses) ? addresses : [{ address: addresses, family: options.family || 4 }];
    if (!allowHttp() && list.some((a) => privateAddress(a.address))) return cb(new Error('Destination resolves to a private address'));
    if (options.all) return cb(null, list);
    cb(null, list[0].address, list[0].family);
  });
}

/** POST JSON to a URL safely (no redirects, 10 s timeout, small response read). `readBody` keeps up to 64 KB of the answer. */
export function safePost(url, body, headers, { readBody = false, timeout = 10000 } = {}) {
  return new Promise((resolve) => {
    const problem = destinationProblem(url);
    if (problem) return resolve({ ok: false, status: null, error: problem });
    const u = new URL(url);
    const started = Date.now();
    const lib = u.protocol === 'https:' ? https : http;
    const req = lib.request(u, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), 'User-Agent': 'Agram-Webhooks/1.0', ...headers }, lookup: safeLookup, timeout }, (res) => {
      let n = 0;
      const chunks = [];
      res.on('data', (c) => { n += c.length; if (n > 65536) res.destroy(); else if (readBody) chunks.push(c); });
      res.on('end', () => resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, ms: Date.now() - started, ...(readBody ? { body: Buffer.concat(chunks).toString('utf8'), type: String(res.headers['content-type'] || '') } : {}) }));
      res.on('error', () => resolve({ ok: false, status: res.statusCode, ms: Date.now() - started, error: 'The response was cut off' }));
    });
    req.on('timeout', () => req.destroy(new Error(`No answer within ${Math.round(timeout / 1000)} seconds`)));
    req.on('error', (e) => resolve({ ok: false, status: null, ms: Date.now() - started, error: e.message.slice(0, 200) }));
    req.end(body);
  });
}

export const signPayload = (secret, timestamp, body) => 'sha256=' + crypto.createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');

// ---- Delivery with retries ----------------------------------------------------------------------
const RETRY_DELAYS = [0, 30e3, 5 * 60e3, 30 * 60e3];
const pausedAfter = 20; // a hook that keeps failing is paused so it doesn't pile up work

async function deliver(hook, envelope, attempt = 0) {
  const chat = hook.format && hook.format !== 'agram' && envelope.message ? render(hook.format, envelope.message) : null;
  if (hook.format && hook.format !== 'agram' && !chat) return { ok: true, skipped: true };
  const { message, ...plain } = envelope;
  const body = JSON.stringify(chat || plain);
  const ts = String(Math.floor(Date.now() / 1000));
  const r = await safePost(hook.url, body, {
    'X-Agram-Event': envelope.type, 'X-Agram-Delivery': envelope.id, 'X-Agram-Timestamp': ts, 'X-Agram-Signature': signPayload(hook.secret, ts, body),
  });
  accounts.prepare('INSERT INTO webhook_deliveries (webhook_id, event_id, event, attempt, status, ok, error, duration_ms, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(hook.id, envelope.id, envelope.type, attempt + 1, r.status, r.ok ? 1 : 0, r.error || null, r.ms ?? null, now());
  accounts.prepare('DELETE FROM webhook_deliveries WHERE webhook_id = ? AND id NOT IN (SELECT id FROM webhook_deliveries WHERE webhook_id = ? ORDER BY id DESC LIMIT 100)').run(hook.id, hook.id);
  if (r.ok) {
    accounts.prepare('UPDATE webhooks SET last_delivery_at = ?, last_status = ?, consecutive_failures = 0 WHERE id = ?').run(now(), r.status, hook.id);
    return r;
  }
  const failures = (accounts.prepare('SELECT consecutive_failures f FROM webhooks WHERE id = ?').get(hook.id)?.f || 0) + 1;
  accounts.prepare('UPDATE webhooks SET last_delivery_at = ?, last_status = ?, consecutive_failures = ?, active = CASE WHEN ? >= ? THEN 0 ELSE active END WHERE id = ?')
    .run(now(), r.status, failures, failures, pausedAfter, hook.id);
  // Retry later on network errors and server errors (not on 4xx, which means the receiver refused it)
  const retryable = !r.status || r.status >= 500 || r.status === 429;
  if (retryable && attempt + 1 < RETRY_DELAYS.length) {
    const t = setTimeout(() => {
      const fresh = accounts.prepare('SELECT * FROM webhooks WHERE id = ? AND active = 1').get(hook.id);
      if (fresh) deliver(fresh, envelope, attempt + 1).catch(() => {});
    }, RETRY_DELAYS[attempt + 1]);
    t.unref?.();
  }
  return r;
}

/** Called for every realtime event: forwards the public ones to the team's webhooks. */
export function emitTeamEvent(internalType, payload, teamId) {
  const type = WEBHOOK_EVENTS[internalType];
  if (!type || !teamId) return;
  let hooks;
  try { hooks = accounts.prepare('SELECT * FROM webhooks WHERE team_id = ? AND active = 1').all(teamId); } catch { return; }
  const wanted = hooks.filter((h) => h.events === '*' || h.events.split(',').includes(type));
  if (!wanted.length) return;
  const team = accounts.prepare('SELECT id, name FROM teams WHERE id = ?').get(teamId);
  const envelope = { id: 'evt_' + crypto.randomBytes(12).toString('hex'), type, created_at: now(), team: { id: team?.id, name: team?.name }, data: payload };
  // Chat apps get one short message, worked out now while the team's data is at hand.
  let message = null;
  if (wanted.some((h) => h.format && h.format !== 'agram')) {
    try { message = describe(type, payload, teamId, { look: chatLookups(), link: (p) => publicBase() + p }); } catch (e) { console.error('Chat message failed:', e.message); }
  }
  for (const h of wanted) {
    if (h.format && h.format !== 'agram' && !message) continue;
    setImmediate(() => deliver(h, message ? { ...envelope, message } : envelope).catch((e) => console.error('Webhook delivery failed:', e.message)));
  }
}

const publicBase = () => (process.env.QC_PUBLIC_URL || '').replace(/\/+$/, '') || 'https://agram.work';
/** Names of people, projects and tasks in the current team, for chat messages. */
function chatLookups() {
  const one = (sql) => (id) => { try { return db.prepare(sql).get(id) || null; } catch { return null; } };
  const user = one('SELECT name FROM users WHERE id = ?'), project = one('SELECT name FROM projects WHERE id = ?'), task = one('SELECT title FROM tasks WHERE id = ?');
  return { user: (id) => user(id)?.name, project: (id) => project(id)?.name, task };
}

/** Send a test event to one hook now (for the "Send test" button). */
export const sendTest = (hook, team) => deliver(hook, { id: 'evt_' + crypto.randomBytes(12).toString('hex'), type: 'ping', created_at: now(), team: { id: team?.id, name: team?.name }, data: { message: 'Hello from Agram. This webhook works.' },
  message: { title: `Agram is connected to ${team?.name || 'your team'}`, text: 'Updates from your Agram team will appear in this channel.', color: 0x0e8f83 } });

// ---- Incoming webhooks -------------------------------------------------------------------------
/** Readable text from what tools commonly send: Slack ({text, blocks, attachments}), Discord ({content, embeds}), or plain. */
export function incomingText(body, raw = '') {
  if (typeof body === 'string') return body;
  if (!body || typeof body !== 'object') return String(raw || '');
  const parts = [];
  if (body.text) parts.push(String(body.text));
  if (body.content) parts.push(String(body.content));
  for (const b of Array.isArray(body.blocks) ? body.blocks : []) {
    if (b?.text?.text) parts.push(String(b.text.text));
    for (const f of Array.isArray(b?.fields) ? b.fields : []) if (f?.text) parts.push(String(f.text));
  }
  for (const a of [...(Array.isArray(body.attachments) ? body.attachments : []), ...(Array.isArray(body.embeds) ? body.embeds : [])]) {
    const line = [a?.pretext, a?.title, a?.text || a?.description, a?.title_link || a?.url].filter(Boolean).join('\n');
    if (line) parts.push(line);
    for (const f of Array.isArray(a?.fields) ? a.fields : []) if (f?.title || f?.name) parts.push(`${f.title || f.name}: ${f.value}`);
  }
  // Sentry's and other simple alert webhooks: { message, url, project_name }
  if (!parts.length && body.message) parts.push([body.project_name ? `${body.project_name}: ${body.message}` : String(body.message), body.url].filter(Boolean).join('\n'));
  // Slack links look like <https://x|label>: keep the label and the address readable
  return parts.join('\n\n').replace(/<(https?:\/\/[^|>]+)\|([^>]+)>/g, '$2 ($1)').replace(/<(https?:\/\/[^>]+)>/g, '$1').trim();
}

/** A short chat line for the GitHub events people most often want to see. */
export function githubText(event, p) {
  const repo = p?.repository?.full_name || 'a repository';
  const who = p?.sender?.login || 'Someone';
  switch (event) {
    case 'ping': return `Connected to ${repo}. GitHub updates will appear here.`;
    case 'push': {
      const n = (p.commits || []).length, branch = String(p.ref || '').replace('refs/heads/', '');
      if (!n) return null;
      return `${who} pushed ${n} commit${n === 1 ? '' : 's'} to ${repo} (${branch})\n` + (p.commits || []).slice(0, 5).map((c) => `• ${String(c.message).split('\n')[0].slice(0, 120)}`).join('\n') + (p.compare ? `\n${p.compare}` : '');
    }
    case 'pull_request': {
      const pr = p.pull_request || {};
      const action = p.action === 'closed' ? (pr.merged ? 'merged' : 'closed') : p.action;
      if (!['opened', 'closed', 'merged', 'reopened', 'ready_for_review'].includes(action)) return null;
      return `${who} ${action.replace(/_/g, ' ')} pull request #${pr.number} in ${repo}: ${pr.title}\n${pr.html_url}`;
    }
    case 'issues': {
      const i = p.issue || {};
      if (!['opened', 'closed', 'reopened'].includes(p.action)) return null;
      return `${who} ${p.action} issue #${i.number} in ${repo}: ${i.title}\n${i.html_url}`;
    }
    case 'issue_comment': return p.action === 'created' ? `${who} commented on #${p.issue?.number} in ${repo}: ${String(p.comment?.body || '').slice(0, 300)}\n${p.comment?.html_url || ''}` : null;
    case 'release': return p.action === 'published' ? `${who} published ${p.release?.name || p.release?.tag_name} in ${repo}\n${p.release?.html_url || ''}` : null;
    case 'workflow_run': {
      const w = p.workflow_run || {};
      if (p.action !== 'completed' || w.conclusion === 'success') return null;
      return `${w.name} ${w.conclusion} on ${w.head_branch} in ${repo}\n${w.html_url}`;
    }
    default: return null;
  }
}

/** A short chat line for GitLab events (X-Gitlab-Event). */
export function gitlabText(event, p) {
  const repo = p?.project?.path_with_namespace || p?.project?.name || 'a project';
  const who = p?.user?.name || p?.user_name || 'Someone';
  const o = p?.object_attributes || {};
  switch (event) {
    case 'Push Hook': {
      const n = p.total_commits_count ?? (p.commits || []).length, branch = String(p.ref || '').replace('refs/heads/', '');
      if (!n) return null;
      return `${who} pushed ${n} commit${n === 1 ? '' : 's'} to ${repo} (${branch})\n` + (p.commits || []).slice(0, 5).map((c) => `• ${String(c.title || c.message).split('\n')[0].slice(0, 120)}`).join('\n');
    }
    case 'Merge Request Hook': {
      const action = { open: 'opened', close: 'closed', reopen: 'reopened', merge: 'merged', approved: 'approved' }[o.action];
      return action ? `${who} ${action} merge request !${o.iid} in ${repo}: ${o.title}\n${o.url || ''}` : null;
    }
    case 'Issue Hook': {
      const action = { open: 'opened', close: 'closed', reopen: 'reopened' }[o.action];
      return action ? `${who} ${action} issue #${o.iid} in ${repo}: ${o.title}\n${o.url || ''}` : null;
    }
    case 'Note Hook': return `${who} commented in ${repo}: ${String(o.note || '').slice(0, 300)}\n${o.url || ''}`;
    case 'Pipeline Hook': return o.status === 'failed' ? `Pipeline #${o.id} failed on ${o.ref} in ${repo}\n${p?.project?.web_url ? `${p.project.web_url}/-/pipelines/${o.id}` : ''}` : null;
    case 'Release Hook': return p.action === 'create' ? `${who} released ${p.name || p.tag} in ${repo}\n${p.url || ''}` : null;
    default: return null;
  }
}

export function findIncoming(token) {
  if (!/^agram_hook_[A-Za-z0-9_-]{30,}$/.test(String(token || ''))) return null;
  return accounts.prepare('SELECT * FROM incoming_hooks WHERE token_hash = ? AND revoked_at IS NULL').get(hashToken(token)) || null;
}

const verifyGithub = (secret, raw, header) => {
  if (!secret) return true;
  const want = 'sha256=' + crypto.createHmac('sha256', secret).update(raw || '').digest('hex');
  const got = String(header || '');
  return got.length === want.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want));
};

/** Public route that receives incoming webhooks. `post` posts into the chat (inside the team). */
export function incomingHandler({ inTeam, postAppMessage }) {
  const hits = new Map();
  return (req, res) => {
    const hook = findIncoming(req.params.token);
    if (!hook) return res.status(404).json({ ok: false, error: 'Unknown webhook' });
    // 60 posts a minute per hook is plenty for alerts and bots, and stops a runaway loop
    const t = Date.now(), e = hits.get(hook.id);
    if (!e || t - e.start > 60e3) hits.set(hook.id, { start: t, n: 1 });
    else if (++e.n > 60) return res.status(429).json({ ok: false, error: 'Too many messages. Wait a minute.' });
    const raw = req.rawBody || '';
    let text;
    if (hook.kind === 'github') {
      if (!verifyGithub(hook.signing_secret, raw, req.headers['x-hub-signature-256'])) return res.status(401).json({ ok: false, error: 'Signature does not match' });
      text = githubText(String(req.headers['x-github-event'] || ''), req.body);
      if (!text) return res.json({ ok: true, skipped: true });
    } else if (hook.kind === 'gitlab') {
      const got = String(req.headers['x-gitlab-token'] || '');
      if (!hook.signing_secret || got.length !== hook.signing_secret.length || !crypto.timingSafeEqual(Buffer.from(got), Buffer.from(hook.signing_secret))) return res.status(401).json({ ok: false, error: 'Secret token does not match' });
      text = gitlabText(String(req.headers['x-gitlab-event'] || ''), req.body);
      if (!text) return res.json({ ok: true, skipped: true });
    } else {
      text = incomingText(req.body, raw);
    }
    if (!text) return res.status(400).json({ ok: false, error: 'Send JSON with "text", or plain text' });
    try {
      inTeam(hook.team_id, () => postAppMessage(hook.conversation_id, hook.created_by, text, { name: hook.name }));
      accounts.prepare('UPDATE incoming_hooks SET last_used_at = ? WHERE id = ?').run(now(), hook.id);
      res.json({ ok: true });
    } catch (err) {
      res.status(410).json({ ok: false, error: err.message });
    }
  };
}
