import express from 'express';
import cors from 'cors';
import compression from 'compression';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { openTeamCount, currentTeamId, DATA_DIR, getSetting, setSetting } from './db.js';
import { db, accounts, now, localDay, tx, purgeWal, sqlLocal, inTeam, currentTeam, refreshCurrentTeam, newInviteCode, isValidTimeZone, serverTimeZone, teamDb, teamDbPath, closeTeamDb, closeAll, forEachTeam, allTeamIds } from './db.js';
import { signToken, publicUser, requireAuth, requireRole, teamScope, teamAccess, signTicket, verifyTicket, emailCheckRequired, emailUnverified, VERIFY_ERROR } from './auth.js';
import { passwordProblem, isNewDevice, onSessionsEnded, knownNetwork, listSessions, endSession, endAllSessions, pruneSessions, beginTotp, confirmTotp, checkSecondFactor, disableTotp, regenerateRecovery, twoFactorOn, twoFactorMethods, newEmailCode, enableEmailTwoFactor, verifyEmailCode, markEmailVerified } from './security.js';
import { audit } from './services.js';
import { mountWorkflowRoutes, startWorkflowTimer } from './workflows.js';
import { mountSearchRoutes } from './search.js';
import { attachRealtime, broadcast, onlineUserIds, closeRealtime, sendToUser, dropFromTeam, dropEndedSessions, emitLocalEvent, onTeamEvent, onUserEvent } from './realtime.js';
import { onTeamChange, onUserChange } from './integrations/mcp-sync.js';
// Assistants connected over MCP keep up with what changes (get_changes and resource subscriptions)
onTeamEvent(onTeamChange);
onUserEvent(onUserChange);
import { hydrate, broadcastTask } from './services.js';
import tasksRouter from './routes/tasks.js';
import earlyAccessPlansRouter from './routes/early-access-plans.js';
import personalInsightsRouter from './routes/personal-insights.js';
import auditReportRouter from './routes/audit-report.js';
import taskFieldsRouter from './routes/task-fields.js';
import capacityRouter from './routes/capacity.js';
import taskWorkflowRouter from './routes/task-workflow.js';
import enterpriseBlueprintRouter from './routes/enterprise-blueprint.js';
import eventsRouter from './routes/events.js';
import organizeRouter, { deliverAllReminders } from './routes/organize.js';
import notebooksRouter from './routes/notebooks.js';
import { sharedChatsRouter, sharedChatAdminRouter } from './routes/shared-chats.js';
import { startSharedChatSchedule, closeSharedChats } from './shared-chats.js';
import { relayHealth } from './relay.js';
import { currentLimits } from './call-budget.js';
import { callsEnabled } from './calls.js';
import collabRouter, { sweepFiles, removeTeamFiles, storageUsed, relayConfigured, postAppMessage } from './routes/collab.js';
import { mountBeforeJson, mountPublic, mountAccountRoutes, mountTeamRoutes, auditApiWrites } from './integrations/index.js';
import { mountCommandRoutes, mountCommandHooks } from './commands/index.js';
import { removeTeamCopies, offsiteStatus, offsiteProblems, offsiteConfigured } from './offsite.js';
import { listAccountBackups } from './backup.js';
import { createBackup, listBackups, startBackupSchedule, integrityOk, backupDir, copyStatus, setCopyDir, purgeBackups, removeTeamBackups, CLOUD } from './backup.js';
import { cleanBrand, teamPublic } from './brand.js';
import { STARTERS, starterFor, starterListFor, EXAMPLE_NOTE } from './starters.js';
import { requestReset, completeReset, resetAvailable, emailStatus, sendTestEmail, sendLoginAlert, sendSecurityNotice, sendSignInCode } from './mail.js';
import { hashPassword, verifyPassword, needsRehash, DUMMY_HASH, stopHashing } from './hashing.js';
import { loginGuard, codeGuard, recheckGuard, floodLimit, ownOrigin, csvCell } from './guard.js';
import { vapidPublicKey, saveSubscription, removeSubscription } from './push.js';
import { notify } from './services.js';
import { teamDigest, standup, taskSummary, digestSettings, saveDigestSettings, startDigestScheduler, digestChanged } from './digest.js';
import { awardFocusSession, recordPausedCompletion } from './journey.js';
import { allowedDelegates, DelegationPolicyError, journeyEnabled, workspacePlan, planSelectionEnabled } from './plans.js';
import { visibleSql, visibleOrNoTaskSql, taskAudience as whoCanSeeTask, canSeeTask as canSeeTaskById } from './task-access.js';
import { registerBulkOnboardingAdmin, registerBulkOnboardingRecipient, revokeBulkInviteForMember, sweepBulkInvites } from './bulk-onboarding.js';

import { androidAssetLinks } from './android-app-links.js';
import studentVerification, { eraseStudentEvidence, sweepStudentEvidence, closeStudentEvidence, studentVerificationSummary } from './student-verification.js';
import { androidPushReady, readAndroidNote, registerAndroidPush, removeAndroidPush, testAndroidPush } from './android-push.js';
import { createProductStats, githubDownloads, cleanVia } from './product-stats.js';

const productStats = createProductStats(accounts);
const readDownloads = githubDownloads();
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 4300);
const VERSION = JSON.parse(fs.readFileSync(path.join(__dirname, '../package.json'), 'utf8')).version;
const PALETTE = ['#0e8f83', '#7c6fdb', '#2f8fd1', '#f0765a', '#e0a52c', '#5fc9bd', '#c0508a', '#3e7d4f'];

const app = express();
// Errors thrown in async route handlers go to the error handler (Express 4 doesn't do this by itself)
for (const m of ['get', 'post', 'patch', 'put', 'delete']) {
  const orig = app[m].bind(app);
  app[m] = (route, ...fns) => (fns.length ? orig(route, ...fns.map((f) => (f?.constructor?.name === 'AsyncFunction' ? (req, res, next) => f(req, res, next).catch(next) : f))) : orig(route));
}
// Behind a tunnel or reverse proxy on this machine (Cloudflare Tunnel, Caddy, nginx), trust the
// forwarded client address from the local proxy only, so per-person rate limits keep working.
// In the cloud (behind the host's load balancer) set QC_TRUST_PROXY to the number of proxy hops, e.g. 1.
const TRUST = process.env.QC_TRUST_PROXY;
app.set('trust proxy', TRUST ? (/^\d+$/.test(TRUST) ? Number(TRUST) : TRUST === 'true' ? true : TRUST) : 'loopback');
app.disable('x-powered-by');
// api.github.com: the website's Android button asks which download is newest (client/public/site/android-download.js).
// Only an address that looks like one goes into the policy (the Host header is written by the visitor)
const socketHost = (req, secure) => { const h = String(req.headers.host || ''); return /^[a-z0-9.-]+(:\d{1,5})?$/i.test(h) ? `${secure ? '' : ` ws://${h}`} wss://${h}` : ''; };
const csp = (req, secure) => [
  "default-src 'self'", "script-src 'self' 'wasm-unsafe-eval'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "font-src 'self' data:",
  // Focus radio streams the tracks that Agram doesn't carry itself from the artist's own host (see client/src/focus-tracks.js)
  "media-src 'self' blob: data: https://purrplecat-audio.pages.dev", `connect-src 'self' blob: data: https://purrplecat-audio.pages.dev https://api.github.com${socketHost(req, secure)}`, "worker-src 'self'", "manifest-src 'self'",
  "object-src 'none'", "frame-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'", ...(secure ? ['upgrade-insecure-requests'] : []),
].join('; ');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), display-capture=(self), geolocation=()');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  const secure = req.secure || req.headers['x-forwarded-proto'] === 'https';
  // Browsers only ever use HTTPS from now on. On Agram's own server that covers every address under the domain;
  // on someone's own server it doesn't, as their other addresses are not Agram's to decide about.
  if (secure) res.setHeader('Strict-Transport-Security', CLOUD ? 'max-age=63072000; includeSubDomains' : 'max-age=31536000');
  // The web app only runs its own scripts; a stray script in someone's text can't run or send data away
  if (!req.path.startsWith('/api')) {
    res.setHeader('Content-Security-Policy', csp(req, secure));
    // Cross-origin isolation lets the on-device speech engine use several CPU cores (shared memory),
    // which makes "Hey Agram" answer several times faster. The app loads nothing third-party that this blocks.
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
  } else {
    // Answers hold people's work: never kept by shared caches, and nothing about sign-in or the account by any cache
    res.setHeader('Cache-Control', /^\/api\/(auth|me|oauth)(\/|$)/.test(req.path) ? 'no-store' : 'private, no-cache');
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  }
  next();
});
app.use(compression({ threshold: 1024 }));
app.use(['/api', '/mcp', '/oauth', '/hooks', '/calendar'], floodLimit((req) => clientIp(req)));
app.use(cors());
// Signing in and changing the account only work from Agram itself, never from a page on another website
app.use(['/api/auth', '/api/me', '/api/oauth'], (req, res, next) => (ownOrigin(req) || /^Bearer agram_/.test(req.headers.authorization || '') ? next() : bad(res, 'Open Agram itself to do that', 403)));
// Incoming webhooks read the raw body (to check signatures), so they come before the JSON parser
mountBeforeJson(app, { postAppMessage });
// A whole board moved from another app can be large; everything else stays small.
app.use('/api/import', express.json({ limit: '8mb' }));
app.use(express.json({ limit: '1mb' }));

const bad = (res, msg, code = 400) => res.status(code).json({ error: msg });

// Simple in-memory rate limit for auth endpoints
const attempts = new Map();
function clientIp(req) {
  // Cloudflare sends the visitor's address; only believe it when the request came through the local tunnel.
  const viaLocal = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
  return (viaLocal && req.headers['cf-connecting-ip']) || req.ip;
}
function rateLimit(req, res, next) {
  const key = `${clientIp(req)}|${String(req.body?.email || '').toLowerCase().slice(0, 120)}`;
  const t = Date.now();
  if (attempts.size > 5000) for (const [k, v] of attempts) if (!v.some((x) => t - x < 10 * 60 * 1000)) attempts.delete(k);
  const list = (attempts.get(key) || []).filter((x) => t - x < 10 * 60 * 1000);
  if (list.length >= 30) return bad(res, 'Too many attempts, try again in a few minutes', 429);
  list.push(t);
  attempts.set(key, list);
  next();
}

// ---- public ---------------------------------------------------------------
/**
 * Is this request for a public address (a real domain name such as agram.work or a tunnel), rather than the
 * office network (an IP address, a computer name, localhost, *.local)? Public visitors get the website at "/" and
 * never see the name of a team they aren't in.
 */
export function publicAddress(req) {
  const h = String(req.hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!h || !h.includes('.') || h === 'localhost' || /^[\d.]+$/.test(h) || h.includes(':')) return false;
  return !/\.(local|lan|home|internal|localdomain|home\.arpa)$/.test(h);
}

// Public Digital Asset Links for the Android app. No trust is granted until the production
// Google Play app signing certificate is configured by the operator.
// AI assistants (MCP + OAuth), the calendar feed and the API description
mountPublic(app);
// Apps answering a slash command later (their one-time response address)
mountCommandHooks(app);

app.get('/.well-known/assetlinks.json', (_req, res) => {
  res.set('Cache-Control', 'public, max-age=300')
    .json(androidAssetLinks(process.env.AGRAM_ANDROID_APP_SIGNING_SHA256));
});

// RFC 9116: where to report a security problem. Expires a year after the server starts, so it never goes stale.
app.get(['/.well-known/security.txt', '/security.txt'], (_req, res) => {
  const expires = new Date(Date.now() + 365 * 864e5).toISOString().replace(/\.\d+Z$/, 'Z');
  res.set('Cache-Control', 'public, max-age=86400').type('text/plain; charset=utf-8').send(
    `Contact: mailto:security@querocura.com\nExpires: ${expires}\nPreferred-Languages: en, hi\nPolicy: https://agram.work/terms.html#use\nCanonical: https://agram.work/.well-known/security.txt\n`);
});

app.get('/api/health', (req, res) => {
  const teams = accounts.prepare('SELECT COUNT(*) c FROM teams').get().c;
  // Older desktop apps on the office network look for one team here; report the only team when a server has just one.
  // Never to the public internet: a stranger opening the website must not learn the team's name.
  const only = teams === 1 && !publicAddress(req) ? accounts.prepare('SELECT * FROM teams LIMIT 1').get() : null;
  res.json({ ok: true, app: 'x-factor', version: VERSION, multi_team: true, cloud: CLOUD, password_reset: resetAvailable(), google_sign_in: googleReady(), google_app_sign_in: googleReady(), teams, early_access_plan_selection: planSelectionEnabled(),
    ...(process.env.QC_DEBUG_STATS === '1' ? { open_teams: openTeamCount(), rss_mb: Math.round(process.memoryUsage().rss / 1e6) } : {}), team: only?.name || null, team_id: only?.uid || null, needs_setup: false });
});

// ---- for whoever runs the server ---------------------------------------------------------------------------
// The last server errors (message and time only: no request bodies, so no personal data), for the status page.
const recentErrors = [];
const origError = console.error.bind(console);
console.error = (...args) => {
  const msg = args.map((a) => (a instanceof Error ? a.message : typeof a === 'string' ? a : (() => { try { return JSON.stringify(a); } catch { return String(a); } })())).join(' ').split('\n')[0].slice(0, 300);
  recentErrors.unshift({ at: new Date().toISOString(), message: msg });
  recentErrors.length = Math.min(recentErrors.length, 50);
  origError(...args);
};
const STARTED = Date.now();
/** Settings a public server should have. Shown at startup and on the status page. */
function productionChecks() {
  const out = [];
  const warn = (ok, what, fix) => out.push({ ok: !!ok, what, fix: ok ? undefined : fix });
  warn(process.env.QC_PUBLIC_URL, 'Public address set', 'Set QC_PUBLIC_URL to the address people open Agram at (needed for reset links).');
  warn(resetAvailable(), 'Password-reset email', 'Set QC_SMTP_HOST/PORT/USER/PASS (see store/SETUP.md).');
  warn(relayConfigured(), 'Call relay (TURN)', 'Set QC_CF_TURN_KEY_ID and QC_CF_TURN_TOKEN (Cloudflare relay, 1,000 GB a month free; store/SETUP.md §2) so calls connect on strict networks.');
  warn(offsiteConfigured() && !offsiteProblems().length, 'Off-site backups', offsiteProblems()[0] || 'Set QC_S3_* and QC_BACKUP_KEY so backups survive the loss of this server (see store/PRODUCTION.md).');
  warn(process.env.QC_BACKUPS !== 'off', 'Daily backups on', 'Remove QC_BACKUPS=off.');
  warn(!CLOUD || process.env.QC_TRUST_PROXY, 'Proxy setting', 'Set QC_TRUST_PROXY=1 behind a load balancer so sign-in limits are per visitor.');
  warn(process.env.QC_OPS_TOKEN && process.env.QC_OPS_TOKEN.length >= 24, 'Status page protected', 'Set QC_OPS_TOKEN (24+ random characters) to use /api/ops/status.');
  return out;
}
function diskInfo() {
  try { const s = fs.statfsSync(DATA_DIR); return { free_mb: Math.round((s.bavail * s.bsize) / 1048576), total_mb: Math.round((s.blocks * s.bsize) / 1048576) }; } catch { return null; }
}
function backupHealth() {
  const root = process.env.QC_BACKUP_DIR || path.join(DATA_DIR, 'backups');
  let stale = 0;
  for (const id of allTeamIds()) {
    let newest = 0;
    try { for (const f of fs.readdirSync(path.join(root, `team-${id}`))) if (f.includes('-auto-')) newest = Math.max(newest, fs.statSync(path.join(root, `team-${id}`, f)).mtimeMs); } catch { /* none yet */ }
    if (Date.now() - newest > 48 * 3600e3) stale++;
  }
  return { accounts_last: listAccountBackups()[0]?.created_at || null, teams_without_recent_backup: stale, offsite: offsiteStatus() };
}
/**
 * Private status for the person running the server (not team admins): GET /api/ops/status with
 * "Authorization: Bearer <QC_OPS_TOKEN>". Counts only, no names or content. Off unless QC_OPS_TOKEN is set.
 */
app.get('/api/ops/status', (req, res) => {
  const token = process.env.QC_OPS_TOKEN || '';
  const given = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const ok = token.length >= 24 && given.length === token.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(token));
  if (!ok) return bad(res, 'Not found', 404);
  const day = new Date(Date.now() - 86400e3).toISOString();
  const mem = process.memoryUsage();
  res.json({
    version: VERSION, node: process.version, uptime_hours: Math.round((Date.now() - STARTED) / 36e5 * 10) / 10,
    memory_mb: { rss: Math.round(mem.rss / 1048576), heap: Math.round(mem.heapUsed / 1048576) }, disk: diskInfo(),
    accounts: accounts.prepare('SELECT COUNT(*) c FROM users').get().c,
    active_24h: accounts.prepare('SELECT COUNT(*) c FROM users WHERE last_seen > ?').get(day).c,
    teams: allTeamIds().length, open_team_databases: openTeamCount(),
    backups: backupHealth(), email: emailStatus(), call_relay: relayConfigured(), call_relays: relayHealth(), call_budget: currentLimits(),
    checks: productionChecks(), recent_errors: recentErrors.slice(0, 20),
  });
});

const MAX_TEAMS_PER_PERSON = Number(process.env.QC_MAX_TEAMS || 25);
const teamsOf = (userId) => accounts.prepare(`SELECT t.*, m.last_opened FROM memberships m JOIN teams t ON t.id = m.team_id WHERE m.user_id = ? AND (t.kind = 'team' OR t.created_by = m.user_id) ORDER BY COALESCE(m.last_opened, m.joined_at) DESC`).all(userId);
/** The person's teams with their role and unread count in each (for the team switcher). */
function teamList(userId) {
  return teamsOf(userId).map((t) => {
    const info = inTeam(t.id, () => ({
      role: db.prepare('SELECT role, active FROM users WHERE id = ?').get(userId),
      unread: db.prepare('SELECT COUNT(*) c FROM notifications WHERE user_id = ? AND read = 0').get(userId).c,
      chat_unread: db.prepare("SELECT COUNT(*) c FROM messages msg JOIN conversation_members cm ON cm.conversation_id = msg.conversation_id WHERE cm.user_id = ? AND msg.id > cm.last_read_id AND msg.created_at >= cm.joined_at AND msg.user_id != ? AND msg.kind IN ('text','file')").get(userId, userId).c,
      members: db.prepare('SELECT COUNT(*) c FROM users WHERE active = 1').get().c,
    }));
    return { ...teamPublic(t), role: info.role?.role || 'member', active: !!info.role?.active, unread: info.unread, chat_unread: info.chat_unread, members: info.members };
  });
}

/** Add a person to a team (as a row in that team's own database). */
function addMember(teamId, account, role = 'member') {
  accounts.prepare('INSERT OR IGNORE INTO memberships (team_id, user_id) VALUES (?, ?)').run(teamId, account.id);
  inTeam(teamId, () => {
    const existing = db.prepare('SELECT id, active FROM users WHERE id = ?').get(account.id);
    if (existing) db.prepare('UPDATE users SET active = 1, name = ?, email = ?, avatar = ?, color = ? WHERE id = ?').run(account.name, account.email, account.avatar, account.color, account.id);
    else db.prepare("INSERT INTO users (id, email, name, password_hash, role, color, avatar) VALUES (?, ?, ?, '', ?, ?, ?)").run(account.id, account.email, account.name, role, account.color, account.avatar);
    broadcast('user:updated', publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(account.id)));
    if (!existing || !existing.active) emitLocalEvent('member:joined', { user_id: account.id }, teamId); // workflows: "when someone joins
  });
}

function createTeam(account, { name, timezone, brand, kind = 'team' }) {
  const tz = isValidTimeZone(timezone) ? timezone : serverTimeZone();
  const info = accounts.prepare('INSERT INTO teams (uid, name, invite_code, brand, timezone, created_by, kind) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
    crypto.randomUUID(), String(name).trim().slice(0, 60), newInviteCode(), JSON.stringify(cleanBrand(brand || {})), tz, account.id, kind);
  const id = Number(info.lastInsertRowid);
  teamDb(id); // create its database file
  addMember(id, account, 'admin');
  return accounts.prepare('SELECT * FROM teams WHERE id = ?').get(id);
}

const findTeamByCode = (code) => {
  const c = String(code || '').trim().toUpperCase().replace(/[^0-9A-F]/g, '');
  return c ? accounts.prepare("SELECT * FROM teams WHERE invite_code = ? AND kind = 'team'").get(c) : null;
};

// See which team an invite belongs to (its name and look) before signing up or joining.
app.get('/api/invites/:code', rateLimit, (req, res) => {
  const t = findTeamByCode(req.params.code);
  if (!t) return bad(res, 'That invite is not valid any more. Ask the team for a new link.', 404);
  const members = inTeam(t.id, () => db.prepare('SELECT COUNT(*) c FROM users WHERE active = 1').get().c);
  res.json({ ...teamPublic(t), members });
});

// New accounts per visitor address: generous for an office signing up together, but stops floods.
const signups = new Map();
function signupLimit(req, res, next) {
  const ip = clientIp(req), t = Date.now(), hour = 3600e3;
  if (signups.size > 5000) for (const [k, v] of signups) if (!v.some((x) => t - x < hour)) signups.delete(k);
  const list = (signups.get(ip) || []).filter((x) => t - x < hour);
  if (list.length >= Number(process.env.QC_SIGNUPS_PER_HOUR || 30)) return bad(res, 'Too many new accounts from this network. Try again in an hour.', 429);
  list.push(t);
  signups.set(ip, list);
  next();
}

// Authorization-code flow: the secret stays on the server and Google is never sent an Agram session.
const googleReady = () => !!(process.env.QC_GOOGLE_CLIENT_ID && process.env.QC_GOOGLE_CLIENT_SECRET && /^https:\/\//.test(process.env.QC_PUBLIC_URL || ''));
const googlePending = new Map();
const googleCookie = (name, value, age) => `${name}=${value}; Path=/api/auth/google; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;
const googleValue = (req, name) => (req.headers.cookie || '').split(';').map(x => x.trim()).find(x => x.startsWith(name + '='))?.slice(name.length + 1);
const googleRedirect = () => `${process.env.QC_PUBLIC_URL.replace(/\/+$/, '')}/api/auth/google/callback`;
const googleAuthUrl = (state) => `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({ client_id: process.env.QC_GOOGLE_CLIENT_ID, redirect_uri: googleRedirect(), response_type: 'code', scope: 'openid email profile', state, prompt: 'select_account' })}`;
const sweep = (map, ttl) => {
  for (const [key, value] of map) if (Date.now() - value.at > ttl) map.delete(key);
  if (map.size > 5000) map.delete(map.keys().next().value);
};
app.get('/api/auth/google/start', rateLimit, (req, res) => {
  if (!googleReady()) return bad(res, 'Google sign-in is not configured', 503);
  const inviteCode = parseGoogleInvite(req.query.invite);
  // From the sign-in form an old invite must not stop someone from signing in
  if (req.query.invite && req.query.from !== 'login' && !findTeamByCode(inviteCode)) return bad(res, 'That team invite code is not valid', 403);
  const state = crypto.randomBytes(32).toString('base64url');
  googlePending.set(state, { at: Date.now(), inviteCode, via: cleanVia(req.query.via) });
  sweep(googlePending, 600000);
  res.setHeader('Set-Cookie', googleCookie('agram_google_state', state, 600));
  res.redirect(googleAuthUrl(state));
});
// The Android and Windows apps can't show Google's page themselves, so it opens in the person's browser. The browser
// then shows a six-digit code to type into the app. Signing in needs both the code and the secret only that app holds,
// so a sign-in link sent by someone else gives its sender nothing.
const googleHandoffs = new Map();
app.post('/api/auth/google/app/start', rateLimit, (req, res) => {
  if (!googleReady()) return bad(res, 'Google sign-in is not configured', 503);
  const inviteCode = parseGoogleInvite(req.body?.invite);
  if (req.body?.invite && req.body?.from !== 'login' && !findTeamByCode(inviteCode)) return bad(res, 'That team invite code is not valid', 403);
  sweep(googlePending, 600000);
  sweep(googleHandoffs, 900000);
  const state = crypto.randomBytes(32).toString('base64url');
  const handoff = crypto.randomBytes(32).toString('base64url');
  googlePending.set(state, { at: Date.now(), inviteCode, handoff });
  googleHandoffs.set(handoff, { at: Date.now(), inviteCode, tries: 0 });
  res.json({ url: googleAuthUrl(state), handoff });
});
app.post('/api/auth/google/app/complete', rateLimit, (req, res) => {
  const key = String(req.body?.handoff || '');
  const waiting = googleHandoffs.get(key);
  if (!waiting || Date.now() - waiting.at > 900000) { googleHandoffs.delete(key); return bad(res, 'Google sign-in expired. Please try again.', 410); }
  if (!waiting.accountId) return bad(res, 'Finish signing in with Google in your browser first. It then shows a 6-digit code.', 409);
  const typed = Buffer.from(String(req.body?.code || '').replace(/\D/g, ''));
  const wanted = Buffer.from(waiting.code);
  if (typed.length !== wanted.length || !crypto.timingSafeEqual(typed, wanted)) {
    if (++waiting.tries >= 5) { googleHandoffs.delete(key); return bad(res, 'Too many wrong codes. Please start again with Google.', 410); }
    return bad(res, "That code isn't right. Check the page in your browser and try again.", 401);
  }
  googleHandoffs.delete(key);
  const account = accounts.prepare('SELECT * FROM users WHERE id = ?').get(waiting.accountId);
  if (!account) return bad(res, 'Account not found', 401);
  // The team invite is used only now, once the person has shown that this app is theirs
  const invite = waiting.inviteCode ? findTeamByCode(waiting.inviteCode) : null;
  if (invite) addMember(invite.id, account);
  const joined = invite?.id ?? null;
  if (twoFactorOn(account)) return secondStep(account).then(out => res.json({ ...out, joined }));
  res.json({ ...finishSignIn(account, req), joined });
});
/** The page the browser ends on after Google, for someone signing in to an installed app. */
function googleAppPage(res, { code, email, error }) {
  const safe = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
  res.status(error ? 400 : 200).type('html').send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${error ? 'Google sign-in' : 'Your Agram code'}</title><style>
body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;box-sizing:border-box;background:#0b0a0f;background-image:radial-gradient(560px 420px at 0 0,#7a1c1e,transparent 70%),radial-gradient(560px 420px at 100% 100%,#1a5c3c,transparent 70%);color:#fbf3e6;font:500 17px/1.5 system-ui,sans-serif}
main{max-width:400px;text-align:center;background:#17131f;border:1px solid #3a3342;border-radius:20px;padding:34px 28px}h1{font-size:25px;line-height:1.2;margin:14px 0 10px}p{margin:0 0 14px;color:#d9cfc0}.code{font:700 42px/1.2 ui-monospace,Consolas,monospace;letter-spacing:.14em;margin:20px 0;color:#ffd23f;user-select:all}small{color:#b9ae9f}
</style></head><body><main><img src="/logo.png" alt="" width="48" height="48">${error
    ? `<h1>Google sign-in didn't finish</h1><p>${safe(error)}</p><p>Go back to the Agram app and try again.</p>`
    : `<h1>Type this code in the Agram app</h1><div class="code">${code.slice(0, 3)} ${code.slice(3)}</div><p>Signing in as <b>${safe(email)}</b>. Go back to Agram and enter the code there. It works once, for a few minutes.</p><small>Didn't open Agram yourself? Close this page and don't share the code with anyone.</small>`}</main></body></html>`);
}
function parseGoogleInvite(value) { return String(value || '').trim().toUpperCase().replace(/[^0-9A-F]/g, ''); }
app.get('/api/auth/google/callback', async (req, res) => {
  const state = String(req.query.state || '');
  const pending = googlePending.get(state);
  googlePending.delete(state);
  res.setHeader('Set-Cookie', googleCookie('agram_google_state', '', 0));
  const forApp = pending?.handoff;
  const fail = (message) => (forApp ? googleAppPage(res, { error: message }) : res.redirect(`/app?google_error=${encodeURIComponent(message)}`));
  // An installed app starts in one place and finishes in the browser, so there is no cookie to compare: its code takes that role
  if (!googleReady() || !pending || pending.accountId || Date.now() - pending.at > 600000 || (!forApp && state !== googleValue(req, 'agram_google_state')) || !req.query.code) return fail('Google sign-in expired. Please try again.');
  try {
    const tokenResponse = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ code: String(req.query.code), client_id: process.env.QC_GOOGLE_CLIENT_ID, client_secret: process.env.QC_GOOGLE_CLIENT_SECRET, redirect_uri: googleRedirect(), grant_type: 'authorization_code' }), signal: AbortSignal.timeout(10000) });
    if (!tokenResponse.ok) return fail('Google sign-in could not be completed. Please try again.');
    const token = await tokenResponse.json();
    const profileResponse = await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: `Bearer ${token.access_token}` }, signal: AbortSignal.timeout(10000) });
    if (!profileResponse.ok) return fail('Google could not confirm your account. Please try again.');
    const profile = await profileResponse.json();
    if (!profile.sub || !profile.email || profile.email_verified !== true) return fail('Your Google email address must be verified.');
    let account = accounts.prepare('SELECT u.* FROM users u JOIN google_identities g ON g.user_id = u.id WHERE g.google_sub = ?').get(profile.sub);
    if (account && account.email.toLowerCase() !== profile.email.toLowerCase()) return fail('Your Google account email changed. Contact support.');
    if (!account) {
      if (accounts.prepare('SELECT 1 FROM users WHERE email = ?').get(profile.email)) return fail('An Agram account already uses this email. Sign in with your password.');
      const count = accounts.prepare('SELECT COUNT(*) c FROM users').get().c;
      const password = await hashPassword(crypto.randomBytes(32).toString('hex'));
      const info = accounts.prepare('INSERT INTO users (email, name, password_hash, color, email_verified, email_proven_at) VALUES (?, ?, ?, ?, 1, ?)').run(profile.email, String(profile.name || profile.email.split('@')[0]).slice(0, 80), password, PALETTE[count % PALETTE.length], now());
      accounts.prepare('INSERT INTO google_identities (google_sub, user_id) VALUES (?, ?)').run(profile.sub, Number(info.lastInsertRowid));
      account = accounts.prepare('SELECT * FROM users WHERE id = ?').get(Number(info.lastInsertRowid));
      try { productStats.recordSignup(pending.inviteCode ? 'invite' : pending.via || 'app:google'); } catch (e) { console.error('Sign-up source not counted:', e.message); }
    }
    if (forApp) {
      const waiting = googleHandoffs.get(forApp);
      if (!waiting) return fail('Google sign-in expired. Please try again.');
      const code = String(crypto.randomInt(1000000)).padStart(6, '0');
      Object.assign(waiting, { at: Date.now(), accountId: account.id, code });
      return googleAppPage(res, { code, email: account.email });
    }
    let joined = null;
    if (pending.inviteCode) {
      const invite = findTeamByCode(pending.inviteCode);
      if (invite) { addMember(invite.id, account); joined = invite.id; }
    }
    const ticket = crypto.randomBytes(32).toString('base64url');
    googlePending.set(ticket, { at: Date.now(), accountId: account.id, joined });
    res.setHeader('Set-Cookie', googleCookie('agram_google_ticket', ticket, 120));
    res.redirect('/app?google=1');
  } catch (error) { console.error('Google sign-in failed:', error); fail('Google sign-in could not be completed. Please try again.'); }
});
app.post('/api/auth/google/complete', rateLimit, (req, res) => {
  const ticket = googleValue(req, 'agram_google_ticket');
  const pending = ticket && googlePending.get(ticket);
  if (ticket) googlePending.delete(ticket);
  res.setHeader('Set-Cookie', googleCookie('agram_google_ticket', '', 0));
  if (!pending?.accountId || Date.now() - pending.at > 120000) return bad(res, 'Google sign-in expired. Please try again.', 401);
  const account = accounts.prepare('SELECT * FROM users WHERE id = ?').get(pending.accountId);
  if (!account) return bad(res, 'Account not found', 401);
  if (twoFactorOn(account)) return secondStep(account).then(out => res.json({ ...out, joined: pending.joined }));
  res.json({ ...finishSignIn(account, req), joined: pending.joined });
});

app.post('/api/auth/register', rateLimit, signupLimit, async (req, res) => {
  const { name, email, password, invite_code } = req.body || {};
  if (!name?.trim() || !email?.trim() || !password) return bad(res, 'Name, email and password are required');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return bad(res, 'Enter a valid email');
  const weak = passwordProblem(password, { email, name });
  if (weak) return bad(res, weak);
  const invite = invite_code ? findTeamByCode(invite_code) : null;
  if (invite_code && !invite) return bad(res, 'That team invite code is not valid. Ask the team for a new link.', 403);
  if (accounts.prepare('SELECT 1 FROM users WHERE email = ?').get(email.trim())) return bad(res, 'An account with that email already exists. Sign in instead.', 409);
  const hashed = await hashPassword(password);
  if (accounts.prepare('SELECT 1 FROM users WHERE email = ?').get(email.trim())) return bad(res, 'An account with that email already exists. Sign in instead.', 409);
  const count = accounts.prepare('SELECT COUNT(*) c FROM users').get().c;
  const info = accounts.prepare('INSERT INTO users (email, name, password_hash, color) VALUES (?, ?, ?, ?)').run(
    email.trim(), name.trim().slice(0, 80), hashed, PALETTE[count % PALETTE.length]);
  const account = accounts.prepare('SELECT * FROM users WHERE id = ?').get(Number(info.lastInsertRowid));
  try { productStats.recordSignup(invite ? 'invite' : req.body?.via); } catch (e) { console.error('Sign-up source not counted:', e.message); }
  if (invite) { addMember(invite.id, account); inTeam(invite.id, () => audit({ ip: req.ip, account }, 'member.joined', { user: account.name, via: 'invite' })); }
  // Check the email address is really theirs: a code goes to it (the account works once it is entered)
  let verify = null;
  if (emailCheckRequired()) {
    const r = newEmailCode(account.id);
    if (r.code) await sendSignInCode(account, r.code, 'verify').catch((e) => console.error('Verification email failed:', e.message));
    verify = { verify_email: true, email_hint: maskEmail(account.email) };
  } else markEmailVerified(account.id); // this server can't send email, so there is nothing to check
  const fresh = accounts.prepare('SELECT * FROM users WHERE id = ?').get(account.id);
  res.status(201).json({ ...verify, token: signToken(fresh, req), user: publicUser(fresh), teams: teamList(account.id), joined: invite ? invite.id : null });
});

// Forgotten password: always the same answer, so nobody can find out which emails have accounts
app.post('/api/auth/forgot', rateLimit, (req, res) => {
  if (!resetAvailable()) return bad(res, 'Password reset by email is not set up on this server. Ask your team admin to set a temporary password.', 501);
  requestReset(req.body?.email).catch((e) => console.error('Reset email failed:', e.message));
  res.json({ ok: true });
});
app.post('/api/auth/reset', rateLimit, async (req, res) => {
  const weak = req.body?.password && passwordProblem(req.body.password);
  if (weak) return bad(res, weak);
  const r = await completeReset(req.body?.token, req.body?.password);
  if (r.error) return bad(res, r.error);
  endAllSessions(r.account.id);
  notice(r.account, 'password');
  markEmailVerified(r.account.id); // the reset link reached their inbox
  // An email link alone is not enough when two-step sign-in is on
  if (twoFactorOn(r.account)) return res.json(await secondStep(r.account));
  res.json({ token: signToken(r.account, req), user: publicUser(r.account), teams: teamList(r.account.id) });
});

// Someone new who tries to sign in is taken to sign-up. The number of these answers per visitor address is limited,
// so nobody can check a long list of emails for accounts; past the limit the answer is the usual "wrong" one.
const unknownEmails = new Map();
function mayTellUnknownEmail(req, email) {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim())) return false;
  const ip = clientIp(req), t = Date.now(), hour = 3600e3;
  if (unknownEmails.size > 5000) for (const [k, v] of unknownEmails) if (!v.some((x) => t - x < hour)) unknownEmails.delete(k);
  const list = (unknownEmails.get(ip) || []).filter((x) => t - x < hour);
  if (list.length >= Number(process.env.QC_UNKNOWN_EMAILS_PER_HOUR || 20)) return false;
  list.push(t);
  unknownEmails.set(ip, list);
  return true;
}

app.post('/api/auth/login', rateLimit, async (req, res) => {
  const { email, password } = req.body || {};
  const account = accounts.prepare('SELECT * FROM users WHERE email = ?').get(String(email || '').trim());
  const who = { ip: clientIp(req), accountId: account?.id, network: req.ip, known: !!account && knownNetwork(account.id, req.ip) };
  const wait = loginGuard.wait(who);
  if (wait) { res.setHeader('Retry-After', String(wait)); return bad(res, 'Too many attempts, try again in a few minutes', 429); }
  const ok = await verifyPassword(password, account?.password_hash || DUMMY_HASH);
  if (account && ok) {
    loginGuard.passed(who);
    // Stored with an older, quicker setting: store it again with today's
    if (needsRehash(account.password_hash)) hashPassword(password).then((h) => accounts.prepare('UPDATE users SET password_hash = ? WHERE id = ? AND password_hash = ?').run(h, account.id, account.password_hash)).catch(() => {});
  } else loginGuard.failed(who);
  if (!account && mayTellUnknownEmail(req, email)) return res.status(404).json({ error: 'No account uses this email yet. Create an account, or check the email for a typo.', reason: 'no_account' });
  if (!account || !ok) return bad(res, 'Wrong email or password', 401);
  if (twoFactorOn(account)) return res.json(await secondStep(account));
  res.json(finishSignIn(account, req));
});

/** Password OK and two-step sign-in is on: a ticket for the next step, and a code by email if that's how they sign in. */
const maskEmail = (e) => String(e).replace(/^(.{1,2})[^@]*(@.*)$/, (_, a, b) => `${a}•••${b}`);
async function secondStep(account) {
  const methods = twoFactorMethods(account);
  let emailed = false;
  if (methods.includes('email') && resetAvailable()) {
    const r = newEmailCode(account.id);
    if (r.code) { await sendSignInCode(account, r.code).then(() => { emailed = true; }).catch((e) => console.error('Sign-in code email failed:', e.message)); } else emailed = true; // one was sent moments ago
  }
  return { two_factor: true, ticket: signTicket(account.id), methods, emailed, email_hint: methods.includes('email') ? maskEmail(account.email) : null };
}
app.post('/api/auth/2fa/resend', rateLimit, async (req, res) => {
  const id = verifyTicket(req.body?.ticket);
  if (!id) return bad(res, 'That sign-in took too long. Please enter your password again.', 401);
  const account = accounts.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!account?.mfa_email) return bad(res, 'Use your authenticator app or a recovery code');
  const r = newEmailCode(id);
  if (r.wait) return bad(res, `Please wait ${r.wait} seconds before asking for another code`, 429);
  try { await sendSignInCode(account, r.code); } catch (e) { return bad(res, `The email could not be sent: ${e.message}`, 502); }
  res.json({ ok: true, email_hint: maskEmail(account.email) });
});

/** Password (and code, if needed) checked: open a session, and email the person about a sign-in from a new device. */
function finishSignIn(account, req) {
  accounts.prepare('UPDATE users SET last_seen = ? WHERE id = ?').run(now(), account.id);
  if (isNewDevice(account.id, req)) sendLoginAlert(account, req).catch((e) => console.error('Sign-in alert email failed:', e.message));
  const token = signToken(account, req);
  const fresh = accounts.prepare('SELECT * FROM users WHERE id = ?').get(account.id);
  return { token, user: publicUser(fresh), teams: teamList(account.id) };
}

// Second step: a code from the authenticator app, or a recovery code. Five tries per ticket.
const ticketTries = new Map();
app.post('/api/auth/2fa', rateLimit, (req, res) => {
  const ticket = String(req.body?.ticket || '');
  const id = verifyTicket(ticket);
  if (!id) return bad(res, 'That sign-in took too long. Please enter your password again.', 401);
  // Counted per account too, so starting the sign-in again doesn't give more guesses
  if (codeGuard.wait(id)) return bad(res, 'Too many wrong codes. Please try again in an hour.', 429);
  const tries = (ticketTries.get(ticket) || 0) + 1;
  ticketTries.set(ticket, tries);
  if (ticketTries.size > 5000) for (const k of ticketTries.keys()) { if (ticketTries.size <= 4000) break; ticketTries.delete(k); } // oldest first
  if (tries > 5) return bad(res, 'Too many wrong codes. Please enter your password again.', 429);
  const how = checkSecondFactor(id, req.body?.code);
  if (!how) { codeGuard.add(id); return bad(res, 'That code is not right, or it has expired. Ask for a new one, or use a recovery code.', 401); }
  codeGuard.clear(id);
  const out = finishSignIn(accounts.prepare('SELECT * FROM users WHERE id = ?').get(id), req);
  res.json({ ...out, used_recovery_code: how === 'recovery' });
});

// The Agram Android app fetches a notification's words here when its push arrives. It proves who it is with the
// installation's private key (never sent through Google), so this needs no sign-in token; each note is read once.
const noteReads = new Map();
app.post('/api/push/android/note', (req, res) => {
  const t = Date.now(), ip = clientIp(req);
  if (noteReads.size > 5000) for (const [k, v] of noteReads) if (t - v.at > 60_000) noteReads.delete(k);
  const seen = noteReads.get(ip);
  const now = seen && t - seen.at < 60_000 ? seen : { at: t, n: 0 };
  if (++now.n > 120) return bad(res, 'Too many requests', 429);
  noteReads.set(ip, now);
  const note = readAndroidNote({ binding: req.body?.binding, key: req.body?.key, id: req.body?.note });
  res.set('Cache-Control', 'no-store');
  return note ? res.json(note) : res.status(404).json({ error: 'Not found' });
});

// ---- signed in: the person's own account and their teams ---------------------
app.use('/api', requireAuth);
app.use('/api/student', studentVerification);

// Fair use on a shared server: generous per-person limit so one runaway script can't slow everyone down
const API_WINDOW = 60e3, API_MAX = Number(process.env.QC_API_PER_MINUTE || 600);
const apiHits = new Map();
app.use('/api', (req, res, next) => {
  const t = Date.now(), k = req.account.id;
  const e = apiHits.get(k);
  if (!e || t - e.start > API_WINDOW) { apiHits.set(k, { start: t, n: 1 }); if (apiHits.size > 20000) for (const [id, v] of apiHits) if (t - v.start > API_WINDOW) apiHits.delete(id); return next(); }
  if (++e.n > API_MAX) { res.setHeader('Retry-After', String(Math.ceil((e.start + API_WINDOW - t) / 1000))); return bad(res, 'Too many requests. Please wait a moment.', 429); }
  next();
});

// Account-level analytics: team roles do not confer any access.
app.get('/api/product-stats/access', (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  res.json({ allowed: productStats.access(req.account), windows_origin: productStats.enabled ? productStats.origin : null });
});
const requireStatsOwner = (req, res, next) => {
  res.setHeader('Cache-Control', 'private, no-store');
  if (!productStats.access(req.account)) return bad(res, 'Not found', 404);
  next();
};
app.get('/api/product-stats', requireStatsOwner, (req, res) => res.json(productStats.snapshot(req.query.days)));
app.get('/api/product-stats/downloads', requireStatsOwner, async (_req, res) => res.json(await readDownloads()));
app.get('/api/product-stats/people', requireStatsOwner, (req, res) => { res.set('Cache-Control', 'no-store'); res.json(productStats.people({ q: req.query.q, limit: req.query.limit })); });
app.post('/api/product-stats/windows', (req, res) => {
  const allowed = productStats.recordWindows({ account: req.account, headers: req.headers, id: req.body?.installation_id, version: req.body?.version });
  if (!allowed) return bad(res, 'Not found', 404);
  res.status(204).end();
});

app.get('/api/me', (req, res) => res.json({ ...publicUser(req.account), teams: teamList(req.account.id) }));
app.get('/api/me/appearance', (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  const theme = accounts.prepare('SELECT theme FROM account_appearance WHERE account_id = ?').get(req.account.id)?.theme ?? null;
  res.json({ theme });
});
app.patch('/api/me/appearance', (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  const theme = req.body?.theme;
  if (!['light', 'dark', 'system'].includes(theme)) return bad(res, 'Choose Light, Dark or System');
  accounts.prepare(`INSERT INTO account_appearance (account_id, theme) VALUES (?, ?)
    ON CONFLICT(account_id) DO UPDATE SET theme = excluded.theme`).run(req.account.id, theme);
  res.json({ theme });
});


/** Name, photo, colour and password belong to the person and show in every team they are in. */
app.patch('/api/me', async (req, res) => {
  const { name, title, color, current_password, new_password, avatar } = req.body || {};
  const a = req.account;
  if (avatar !== undefined) {
    if (avatar !== null && !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(String(avatar))) return bad(res, 'The photo must be a JPEG, PNG or WebP image');
    if (avatar && avatar.length > 300_000) return bad(res, 'That photo is too large; please choose a smaller one');
  }
  if (color !== undefined && !/^#[0-9a-fA-F]{6}$/.test(String(color))) return bad(res, 'Pick a colour');
  if (new_password) {
    const pw = await checkPassword(a, current_password);
    if (pw !== true) return bad(res, pw || 'Current password is incorrect', pw ? 429 : 403);
    const weak = passwordProblem(new_password, { email: a.email, name: a.name });
    if (weak) return bad(res, weak);
    accounts.prepare('UPDATE users SET password_hash = ?, token_version = token_version + 1 WHERE id = ?').run(await hashPassword(new_password), a.id);
  }
  accounts.prepare('UPDATE users SET name = ?, color = ?, avatar = ? WHERE id = ?').run(name?.trim()?.slice(0, 80) || a.name, color || a.color, avatar === undefined ? a.avatar : avatar, a.id);
  const fresh = accounts.prepare('SELECT * FROM users WHERE id = ?').get(a.id);
  // Job title is per team (you might be "Designer" in one and "Volunteer" in another)
  const current = Number(req.headers['x-team']) || null;
  for (const t of teamsOf(a.id)) {
    inTeam(t.id, () => {
      const setTitle = title !== undefined && t.id === current;
      db.prepare('UPDATE users SET name = ?, email = ?, color = ?, avatar = ?, title = CASE WHEN ? THEN ? ELSE title END WHERE id = ?')
        .run(fresh.name, fresh.email, fresh.color, fresh.avatar, setTitle ? 1 : 0, String(title ?? '').slice(0, 80), a.id);
      broadcast('user:updated', publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(a.id)));
    });
  }
  const here = current && !teamAccess(a.id, current).error ? inTeam(current, () => db.prepare('SELECT * FROM users WHERE id = ?').get(a.id)) : fresh;
  const updated = publicUser({ ...here, ...fresh, title: here.title });
  // A new password signs out other devices; give this device a fresh session.
  if (new_password) { endAllSessions(a.id); notice(a, 'password'); }
  res.json(new_password ? { ...updated, token: signToken(fresh, req) } : updated);
});

// ---- push notifications (browser / installed web app, even when Agram is closed) ----
app.put('/api/push/android', (req, res) => {
  if (!androidPushReady(req.account.id)) return bad(res, 'Native Android notifications are not enabled for this account yet.', 503);
  const device = registerAndroidPush(req.account.session_id, req.body?.token);
  return device ? res.json({ binding: device.binding, fetch_key: device.key }) : bad(res, 'Invalid Android registration');
});
app.delete('/api/push/android', (req, res) => {
  removeAndroidPush(req.account.session_id);
  res.json({ ok: true });
});
app.post('/api/push/android/test', rateLimit, async (req, res) => (
  await testAndroidPush(req.account.session_id)
    ? res.json({ ok: true })
    : bad(res, 'Could not send to this installation. Check Agram notifications and try again.', 503)
));

app.get('/api/push/key', (_req, res) => res.json({ key: vapidPublicKey() }));
app.post('/api/push/subscribe', (req, res) => (saveSubscription(req.account.id, req.body?.subscription, req.body?.client_kind) ? res.json({ ok: true }) : bad(res, 'Invalid push subscription')));
app.post('/api/push/unsubscribe', (req, res) => { removeSubscription(req.account.id, req.body?.endpoint); res.json({ ok: true }); });

app.get('/api/starters', (req, res) => res.json(starterListFor(req.query.lang)));
// ---- delete my account (GDPR "right to erasure") -------------------------------
/** What deleting this account would do in each team, so the person can decide before confirming. */
function deletionPlan(userId) {
  return teamsOf(userId).map((t) => inTeam(t.id, () => {
    const me = db.prepare('SELECT role FROM users WHERE id = ?').get(userId);
    const others = db.prepare('SELECT COUNT(*) c FROM users WHERE active = 1 AND id <> ?').get(userId).c;
    const otherAdmins = db.prepare("SELECT COUNT(*) c FROM users WHERE role = 'admin' AND active = 1 AND id <> ?").get(userId).c;
    const action = !others ? 'delete_team' : me?.role === 'admin' && !otherAdmins ? 'needs_admin' : 'leave';
    return { id: t.id, name: t.name, action, members: others + 1 };
  }));
}
app.get('/api/me/deletion', (req, res) => res.json({ teams: deletionPlan(req.account.id) }));

app.delete('/api/me', async (req, res) => {
  const a = req.account;
  if (!(await needPassword(req, res))) return;
  const plan = deletionPlan(a.id);
  const blocked = plan.filter((t) => t.action === 'needs_admin');
  if (blocked.length) return bad(res, `Make someone else an admin of ${blocked.map((t) => t.name).join(', ')} first, so ${blocked.length === 1 ? 'it isn’t' : 'they aren’t'} left without one.`, 409);
  const erase = !!req.body?.erase_content;
  for (const t of plan) {
    inTeam(t.id, () => {
      if (t.action === 'delete_team') { destroyCurrentTeam(); return; }
      if (erase) {
        db.prepare('DELETE FROM chat_thread_replies WHERE user_id = ?').run(a.id);
        db.prepare('DELETE FROM messages WHERE user_id = ?').run(a.id);
        db.prepare('DELETE FROM attachments WHERE user_id = ?').run(a.id);
        sweepFiles();
      }
      removeMember(t.id, a.id, erase);
    });
  }
  eraseStudentEvidence(a.id);
  accounts.prepare('DELETE FROM users WHERE id = ?').run(a.id); // push devices and reset links go with it
  accounts.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  res.json({ ok: true });
});

/**
 * "Download my data" (LGPD / GDPR right of access): everything Agram holds about this person,
 * in every team, as one JSON file. Other people's private chats and notebooks are not included.
 */
const lastExport = new Map();
app.get('/api/me/export', (req, res) => {
  const a = req.account;
  if (Date.now() - (lastExport.get(a.id) || 0) < 60e3) return bad(res, 'Please wait a minute before downloading your data again', 429);
  lastExport.set(a.id, Date.now());
  const account = { ...publicUser(a), student_verification: studentVerificationSummary(a.id) };
  const all = (sql, ...p) => { try { return db.prepare(sql).all(...p); } catch { return []; } };
  const teams = teamsOf(a.id).map((t) => inTeam(t.id, () => {
    const me = db.prepare('SELECT id, name, email, title, role, active, created_at FROM users WHERE id = ?').get(a.id);
    const myTasks = all(`SELECT t.id, t.title, t.description, t.status, t.priority, t.start_date, t.due_date, t.created_at, t.completed_at,
      (t.creator_id = ?) created_by_me, EXISTS (SELECT 1 FROM task_assignees x WHERE x.task_id = t.id AND x.user_id = ?) assigned_to_me
      FROM tasks t WHERE (t.creator_id = ? OR EXISTS (SELECT 1 FROM task_assignees x WHERE x.task_id = t.id AND x.user_id = ?)) AND ${visibleSql('t', a.id)} ORDER BY t.id`, a.id, a.id, a.id, a.id);
    const notebooks = all('SELECT id, title, visibility, created_at FROM notebooks WHERE owner_id = ?', a.id).map((n) => ({
      ...n, pages: all('SELECT id, title, text, created_at, updated_at FROM notebook_pages WHERE notebook_id = ? ORDER BY position, id', n.id),
    }));
    return {
      team: t.name, joined_as: me,
      tasks: myTasks,
      comments: all(`SELECT c.id, c.task_id, CASE WHEN ${visibleSql('t', a.id)} THEN t.title END task_title, c.body, c.created_at FROM comments c LEFT JOIN tasks t ON t.id = c.task_id WHERE c.user_id = ? ORDER BY c.id`, a.id),
      messages_sent: all('SELECT id, conversation_id, kind, body, created_at, edited_at FROM messages WHERE user_id = ? ORDER BY id', a.id),
      chat_thread_replies_sent: all(`SELECT r.id, r.root_id, m.conversation_id, r.body, r.created_at, r.edited_at
        FROM chat_thread_replies r JOIN messages m ON m.id = r.root_id WHERE r.user_id = ? ORDER BY r.id`, a.id),
      time_logged: all('SELECT task_id, started_at, ended_at, note FROM time_entries WHERE user_id = ? ORDER BY id', a.id),
      reminders: all('SELECT task_id, remind_at, note, sent_at FROM reminders WHERE user_id = ?', a.id),
      my_day: all('SELECT task_id, day FROM my_day WHERE user_id = ? ORDER BY day', a.id),
      saved_views: all('SELECT name, config, shared, created_at FROM saved_views WHERE user_id = ?', a.id),
      decision_trail: all('SELECT title, resolved, task_id, created_at FROM decision_marks WHERE owner_id = ? ORDER BY id', a.id),
      notifications: all('SELECT type, message, read, created_at FROM notifications WHERE user_id = ? ORDER BY id', a.id),
      files_uploaded: all('SELECT id, name, mime, size, created_at, task_id, message_id, page_id FROM attachments WHERE user_id = ?', a.id),
      notebooks_owned: notebooks,
      notebook_pages_written: all('SELECT id, notebook_id, title, created_at FROM notebook_pages WHERE created_by = ?', a.id),
    };
  }));
  const devices = accounts.prepare('SELECT COUNT(*) c FROM push_subscriptions WHERE user_id = ?').get(a.id)?.c || 0;
  const out = { exported_at: new Date().toISOString(), app: 'Agram', version: VERSION, account, notification_devices: devices, teams,
    note: 'Files themselves can be downloaded from the Files page. Messages from other people and notebooks owned by others are not included.' };
  res.setHeader('Content-Disposition', `attachment; filename="x-factor-my-data-${new Date().toISOString().slice(0, 10)}.json"`);
  res.json(out);
});

/** Sign out every other device (e.g. a lost laptop). This device gets a fresh session. */
app.post('/api/me/sign-out-everywhere', (req, res) => {
  accounts.prepare('UPDATE users SET token_version = token_version + 1 WHERE id = ?').run(req.account.id);
  endAllSessions(req.account.id);
  res.json({ token: signToken(accounts.prepare('SELECT * FROM users WHERE id = ?').get(req.account.id), req) });
});

// ---- confirming the email address -------------------------------------------------------------------------
app.post('/api/me/verify-email/send', async (req, res) => {
  if (!emailUnverified(req.account.id)) return res.json({ ok: true, verified: true });
  const r = newEmailCode(req.account.id);
  if (r.wait) return bad(res, `Please wait ${r.wait} seconds before asking for another code`, 429);
  try { await sendSignInCode(req.account, r.code, 'verify'); } catch (e) { return bad(res, `The email could not be sent: ${e.message}`, 502); }
  res.json({ ok: true, email_hint: maskEmail(req.account.email) });
});
app.post('/api/me/verify-email', (req, res) => {
  if (!emailUnverified(req.account.id)) return res.json({ ok: true, verified: true });
  if (!verifyEmailCode(req.account.id, req.body?.code)) return bad(res, 'That code is not right, or it has expired. Ask for a new one.');
  res.json({ ok: true, verified: true, teams: teamList(req.account.id) });
});

// ---- security: devices and two-step sign-in -------------------------------------------------------------
app.post('/api/auth/logout', (req, res) => { if (req.account.session_id) endSession(req.account.id, req.account.session_id); res.json({ ok: true }); });
app.get('/api/me/sessions', (req, res) => res.json(listSessions(req.account.id).map((s) => ({ ...s, current: s.id === req.account.session_id }))));
app.delete('/api/me/sessions/:id', (req, res) => {
  if (!endSession(req.account.id, req.params.id)) return bad(res, 'That device is already signed out', 404);
  res.json({ ok: true });
});
/** A signed-in person's password, asked again for something important: true, false, or a message when there were too many wrong tries. */
async function checkPassword(account, password) {
  if (recheckGuard.wait(account.id)) return 'Too many attempts, try again in a few minutes';
  if (await verifyPassword(password, account.password_hash)) { recheckGuard.clear(account.id); return true; }
  recheckGuard.add(account.id);
  return false;
}
async function needPassword(req, res) {
  const ok = await checkPassword(req.account, req.body?.password);
  if (ok !== true) bad(res, ok || 'Your password is not correct', ok ? 429 : 403);
  return ok === true;
}
/** Tell the person by email that something about their security changed, so a change they didn't make is noticed. */
function notice(account, what) { sendSecurityNotice(account, what).catch((e) => console.error('Security email failed:', e.message)); }
app.post('/api/me/2fa/setup', async (req, res) => {
  if (req.account.totp_enabled) return bad(res, 'The authenticator app is already set up');
  if (!(await needPassword(req, res))) return;
  res.json(beginTotp(req.account));
});
app.post('/api/me/2fa/enable', (req, res) => {
  const codes = confirmTotp(req.account, req.body?.code);
  if (!codes) return bad(res, 'That code is not right. Make sure the time on your phone is correct, and try the newest code.');
  endAllSessions(req.account.id, req.account.session_id); // other devices sign in again, with a code
  res.json({ ok: true, recovery_codes: codes });
});
// Two-step sign-in by email: no app needed. A code goes to the person's own address to prove it works.
app.post('/api/me/2fa/email/start', async (req, res) => {
  if (!resetAvailable()) return bad(res, "Email isn't set up on this server yet, so codes can't be sent. Use an authenticator app, or ask whoever runs Agram to set up email.", 501);
  if (req.account.mfa_email) return bad(res, 'Codes by email are already on');
  if (!(await needPassword(req, res))) return;
  const r = newEmailCode(req.account.id);
  if (r.wait) return bad(res, `Please wait ${r.wait} seconds before asking for another code`, 429);
  try { await sendSignInCode(req.account, r.code, 'setup'); } catch (e) { return bad(res, `The email could not be sent: ${e.message}`, 502); }
  res.json({ ok: true, email_hint: maskEmail(req.account.email) });
});
app.post('/api/me/2fa/email/enable', (req, res) => {
  if (!enableEmailTwoFactor(req.account.id, req.body?.code)) return bad(res, 'That code is not right, or it has expired. Ask for a new one.');
  endAllSessions(req.account.id, req.account.session_id); // other devices sign in again, with a code
  res.json({ ok: true });
});
/** Email a code to yourself, to confirm turning two-step off or making new recovery codes. */
app.post('/api/me/2fa/code', async (req, res) => {
  if (!req.account.mfa_email || !resetAvailable()) return bad(res, 'Use your authenticator app or a recovery code');
  const r = newEmailCode(req.account.id);
  if (r.wait) return bad(res, `Please wait ${r.wait} seconds before asking for another code`, 429);
  try { await sendSignInCode(req.account, r.code, 'change'); } catch (e) { return bad(res, `The email could not be sent: ${e.message}`, 502); }
  res.json({ ok: true, email_hint: maskEmail(req.account.email) });
});
app.post('/api/me/2fa/disable', async (req, res) => {
  if (!twoFactorOn(req.account)) return res.json({ ok: true });
  if (!(await needPassword(req, res))) return;
  if (!checkSecondFactor(req.account.id, req.body?.code)) return bad(res, 'Enter the code we emailed you, a code from your authenticator app, or a recovery code', 403);
  const requiring = accounts.prepare('SELECT t.name FROM teams t JOIN memberships m ON m.team_id = t.id WHERE m.user_id = ? AND t.require_2fa = 1').all(req.account.id);
  const which = ['app', 'email'].includes(req.body?.method) ? req.body.method : null;
  disableTotp(req.account.id, which);
  const still = twoFactorOn(accounts.prepare('SELECT * FROM users WHERE id = ?').get(req.account.id));
  if (still) return res.json({ ok: true, teams_requiring: [] });
  notice(req.account, 'two_step_off');
  res.json({ ok: true, teams_requiring: requiring.map((t) => t.name) });
});
app.post('/api/me/2fa/recovery-codes', async (req, res) => {
  if (!twoFactorOn(req.account)) return bad(res, 'Turn on two-step sign-in first');
  if (!(await needPassword(req, res))) return;
  if (!checkSecondFactor(req.account.id, req.body?.code)) return bad(res, 'Enter the code we emailed you or a code from your authenticator app', 403);
  res.json({ recovery_codes: regenerateRecovery(req.account.id) });
});
app.get('/api/teams', (req, res) => res.json(teamList(req.account.id)));

app.use('/api/plans', earlyAccessPlansRouter);

app.post('/api/teams', (req, res) => {
  if (emailUnverified(req.account.id)) return res.status(VERIFY_ERROR.code).json({ error: VERIFY_ERROR.error, reason: VERIFY_ERROR.reason });
  const { name, timezone, brand } = req.body || {};
  if (!String(name || '').trim()) return bad(res, 'Give your team a name');
  if (teamsOf(req.account.id).filter((t) => t.kind === 'team').length >= MAX_TEAMS_PER_PERSON) return bad(res, `You can be in up to ${MAX_TEAMS_PER_PERSON} teams`);
  const t = createTeam(req.account, { name, timezone, brand });
  if (STARTERS[req.body?.starter]) inTeam(t.id, () => addStarter(req.body.starter, db.prepare('SELECT * FROM users WHERE id = ?').get(req.account.id), req.body.lang));
  res.status(201).json({ team: teamList(req.account.id).find((x) => x.id === t.id), teams: teamList(req.account.id) });
});

// Idempotent: repeat taps and existing users find the same private home.
app.post('/api/teams/personal', (req, res) => {
  if (emailUnverified(req.account.id)) return res.status(VERIFY_ERROR.code).json({ error: VERIFY_ERROR.error, reason: VERIFY_ERROR.reason });
  const existing = accounts.prepare("SELECT * FROM teams WHERE kind = 'personal' AND created_by = ?").get(req.account.id);
  const t = existing || createTeam(req.account, { name: 'Personal space', timezone: req.body?.timezone, kind: 'personal' });
  const teams = teamList(req.account.id);
  res.status(existing ? 200 : 201).json({ team: teams.find((x) => x.id === t.id), teams });
});

app.post('/api/teams/join', rateLimit, (req, res) => {
  if (emailUnverified(req.account.id)) return res.status(VERIFY_ERROR.code).json({ error: VERIFY_ERROR.error, reason: VERIFY_ERROR.reason });
  const t = findTeamByCode(req.body?.code);
  if (!t) return bad(res, 'That invite code is not valid. Ask the team for a new link.', 404);
  if (teamsOf(req.account.id).filter((t) => t.kind === 'team').length >= MAX_TEAMS_PER_PERSON) return bad(res, `You can be in up to ${MAX_TEAMS_PER_PERSON} teams`);
  const already = accounts.prepare('SELECT 1 FROM memberships WHERE team_id = ? AND user_id = ?').get(t.id, req.account.id);
  if (!already) { addMember(t.id, req.account); inTeam(t.id, () => audit(req, 'member.joined', { user: req.account.name, via: 'invite' })); }
  else {
    const paused = inTeam(t.id, () => db.prepare('SELECT active FROM users WHERE id = ?').get(req.account.id));
    if (paused && !paused.active) return bad(res, 'Your access to this team has been paused. Contact a team admin.', 403);
  }
  res.json({ team: teamList(req.account.id).find((x) => x.id === t.id), teams: teamList(req.account.id), already: !!already });
});

// Shared chats with other organisations belong to the person, whichever team they have open
app.use('/api', sharedChatsRouter);

app.post('/api/teams/:id/open', (req, res) => {
  accounts.prepare('UPDATE memberships SET last_opened = ? WHERE team_id = ? AND user_id = ?').run(now(), Number(req.params.id), req.account.id);
  res.json({ ok: true });
});

registerBulkOnboardingRecipient(app, { teamList, teamsOf, maxTeams: MAX_TEAMS_PER_PERSON, addMember, twoFactorOn });
mountAccountRoutes(app, { teamsOf });

// ---- everything below runs inside the chosen team (X-Team header) -----------
app.use('/api', teamScope);
app.use('/api', auditApiWrites(audit));
mountTeamRoutes(app);
mountCommandRoutes(app);
mountWorkflowRoutes(app);
mountSearchRoutes(app);
app.use('/api/enterprise-blueprint', enterpriseBlueprintRouter);
app.use('/api/personal-insights', personalInsightsRouter);
app.use('/api/admin/audit-report', auditReportRouter);
app.use('/api/workload-capacity', capacityRouter);
app.use('/api/shared-chat-admin', sharedChatAdminRouter);
registerBulkOnboardingAdmin(app);

app.get('/api/bootstrap', (req, res) => {
  const isAdmin = req.user.role === 'admin';
  const team = currentTeam();
  res.json({
    calls: callsEnabled(),
    me: publicUser(req.user),
    team: { ...teamPublic(team), ...(isAdmin && team.kind === 'team' ? { invite_code: team.invite_code } : {}) },
    workspace_plan: workspacePlan(),
    teams: teamList(req.user.id),
    users: db.prepare('SELECT * FROM users ORDER BY name').all().map(publicUser),
    projects: db.prepare('SELECT * FROM projects ORDER BY archived, name').all(),
    labels: db.prepare('SELECT * FROM labels ORDER BY name').all(),
    online: onlineUserIds(),
    calendar: teamCalendar(),
    timer: db.prepare('SELECT * FROM time_entries WHERE user_id = ? AND ended_at IS NULL').get(req.user.id) || null,
    unread: db.prepare('SELECT COUNT(*) c FROM notifications WHERE user_id = ? AND read = 0').get(req.user.id).c,
    templates: db.prepare('SELECT * FROM templates ORDER BY name').all().map((t) => ({ ...t, data: JSON.parse(t.data) })),
    views: db.prepare('SELECT * FROM saved_views WHERE user_id = ? OR shared = 1 ORDER BY position, id').all(req.user.id).map((v) => ({ ...v, shared: !!v.shared, config: JSON.parse(v.config) })),
  });
});

// ---- the team itself: name, look, time zone, invite (admins) -------------------
app.patch('/api/team', requireRole('admin'), (req, res) => {
  const t = currentTeam();
  const { name, brand, timezone, regenerate_invite, require_2fa } = req.body || {};
  if (t.kind === 'personal' && regenerate_invite) return bad(res, 'Personal spaces do not have invitations', 403);
  if (name !== undefined && !String(name).trim()) return bad(res, 'The workspace needs a name');
  if (require_2fa && !twoFactorOn(req.account)) return bad(res, 'Turn on two-step sign-in for yourself first (Settings → Security), so you are not locked out.');
  if (timezone !== undefined && !isValidTimeZone(timezone)) return bad(res, 'Unknown time zone');
  let nextBrand = JSON.parse(t.brand || '{}');
  if (brand !== undefined) {
    if (!workspacePlan().capabilities.workspace_branding) {
      return res.status(403).json({ error: 'Workspace branding is included in Teams Pro and above', reason: 'plan_required' });
    }
    try { nextBrand = cleanBrand({ ...nextBrand, ...brand }, true); } catch (e) { return bad(res, e.message); }
  }
  accounts.prepare('UPDATE teams SET name = ?, brand = ?, timezone = ?, invite_code = ? WHERE id = ?').run(
    name !== undefined ? String(name).trim().slice(0, 60) : t.name, JSON.stringify(nextBrand), timezone || t.timezone,
    regenerate_invite ? newInviteCode() : t.invite_code, t.id);
  if (require_2fa !== undefined && !!require_2fa !== !!t.require_2fa) {
    accounts.prepare('UPDATE teams SET require_2fa = ? WHERE id = ?').run(require_2fa ? 1 : 0, t.id);
    audit(req, require_2fa ? 'policy.2fa_required' : 'policy.2fa_optional');
  }
  if (regenerate_invite) audit(req, 'invite.regenerated');
  if (brand !== undefined) audit(req, 'team.branding_changed');
  if (name !== undefined && String(name).trim() !== t.name) audit(req, 'team.renamed', { from: t.name, to: String(name).trim().slice(0, 60) });
  if (timezone && timezone !== t.timezone) audit(req, 'team.timezone_changed', { to: timezone });
  const fresh = refreshCurrentTeam();
  if (timezone) digestChanged(t.id);
  broadcast('team:updated', teamPublic(fresh));
  res.json({ ...teamPublic(fresh), ...(fresh.kind === 'team' ? { invite_code: fresh.invite_code } : {}) });
});

// ---- the team's working days and holidays (India: many teams work Monday to Saturday) -----------------------
function teamCalendar() {
  let work = [1, 2, 3, 4, 5], holidays = [];
  try { work = JSON.parse(getSetting('work_days', '[1,2,3,4,5]')); } catch { /* default */ }
  try { holidays = JSON.parse(getSetting('holidays', '[]')); } catch { /* none */ }
  return { work_days: work, holidays };
}
app.get('/api/team/calendar', (_req, res) => res.json(teamCalendar()));
app.put('/api/team/calendar', requireRole('admin'), (req, res) => {
  const { work_days, holidays } = req.body || {};
  const days = [...new Set((Array.isArray(work_days) ? work_days : []).map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort();
  if (!days.length) return bad(res, 'Choose at least one working day');
  if (!Array.isArray(holidays) || holidays.length > 120) return bad(res, 'Up to 120 holidays');
  const list = [];
  for (const h of holidays) {
    const date = String(h?.date || ''), name = String(h?.name || '').trim().slice(0, 60);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)) || !name) return bad(res, 'Each holiday needs a date and a name');
    if (!list.some((x) => x.date === date)) list.push({ date, name });
  }
  list.sort((a, b) => a.date.localeCompare(b.date));
  setSetting('work_days', JSON.stringify(days));
  setSetting('holidays', JSON.stringify(list));
  audit(req, 'team.calendar_changed', { work_days: days.length, holidays: list.length });
  broadcast('team:calendar', teamCalendar());
  res.json(teamCalendar());
});

// ---- starter packs: a ready-made first project --------------------------------
/** The next due date for { day: N } (that day of the month) or { dates: ['MM-DD', …] }, from today in the team's time zone. */
function nextDue(when) {
  const today = localDay(0);
  const [y, m] = today.split('-').map(Number);
  const pad = (n) => String(n).padStart(2, '0');
  const candidates = [];
  if (when.day) for (let k = 0; k < 2; k++) { const mm = ((m - 1 + k) % 12) + 1, yy = y + Math.floor((m - 1 + k) / 12); candidates.push(`${yy}-${pad(mm)}-${pad(when.day)}`); }
  for (const md of when.dates || []) for (const yy of [y, y + 1]) candidates.push(`${yy}-${md}`);
  return candidates.filter((d) => d >= today).sort()[0];
}

/** Create a starter project (in the current team) assigned to this person. */
function addStarter(key, user, lang) {
  const st = starterFor(key, lang);
  let projectId;
  tx(() => {
    projectId = Number(db.prepare('INSERT INTO projects (name, description, color, owner_id) VALUES (?, ?, ?, ?)').run(st.project, st.description, st.color, user.id).lastInsertRowid);
    st.tasks.forEach(([title, priority, dueIn, checklist, status = 'todo', when = null], i) => {
      const due = when ? nextDue(when) : dueIn === null ? null : localDay(dueIn);
      const id = Number(db.prepare(`INSERT INTO tasks (title, description, status, priority, project_id, creator_id, due_date, recurrence, position) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(title, st.note || EXAMPLE_NOTE[lang] || EXAMPLE_NOTE.en, status, priority, projectId, user.id, due, when?.recurrence || null, (i + 1) * 1024).lastInsertRowid);
      if (status === 'done') recordPausedCompletion(id);
      db.prepare("INSERT INTO task_assignees (task_id, user_id, assigned_by, state, responded_at) VALUES (?, ?, ?, 'accepted', ?)").run(id, user.id, user.id, now());
      checklist.forEach((text, j) => db.prepare('INSERT INTO checklist_items (task_id, text, position) VALUES (?, ?, ?)').run(id, text, j));
      db.prepare('INSERT INTO activity (task_id, user_id, type, data) VALUES (?, ?, ?, ?)').run(id, user.id, 'created', JSON.stringify({ title, starter: key }));
    });
  });
  return projectId;
}
app.post('/api/team/starter', requireRole('admin', 'manager'), (req, res) => {
  if (!STARTERS[req.body?.key]) return bad(res, 'Unknown starter pack');
  const projectId = addStarter(req.body.key, req.user, req.body.lang);
  broadcast('import:done', { count: STARTERS[req.body.key].tasks.length });
  res.status(201).json({ project_id: projectId });
});

/** Leave this team. The last admin must hand over first (or delete the team). */
app.post('/api/team/leave', (req, res) => {
  const t = currentTeam();
  if (t.kind === 'personal') return bad(res, 'Switch workspaces to close your Personal space', 403);
  const admins = db.prepare("SELECT COUNT(*) c FROM users WHERE role = 'admin' AND active = 1 AND id <> ?").get(req.user.id).c;
  const others = db.prepare('SELECT COUNT(*) c FROM users WHERE active = 1 AND id <> ?').get(req.user.id).c;
  if (req.user.role === 'admin' && !admins && others) return bad(res, 'Make someone else an admin before you leave, so the team is not left without one');
  if (!others) return bad(res, 'You are the only person in this team. Delete the team instead, from Settings.');
  removeMember(t.id, req.user.id, false);
  res.json({ ok: true, teams: teamList(req.user.id) });
});

/** Delete the whole team, everything in it and its backups, permanently. */
app.delete('/api/team', requireRole('admin'), (req, res) => {
  const t = currentTeam();
  if (String(req.body?.confirm_name || '').trim() !== t.name) return bad(res, 'Type the team name exactly to confirm');
  destroyCurrentTeam();
  res.json({ ok: true, teams: teamList(req.user.id) });
});

/** Erase the current team completely: its database, files, backups and memberships. */
function destroyCurrentTeam() {
  const t = currentTeam();
  const members = accounts.prepare('SELECT user_id FROM memberships WHERE team_id = ?').all(t.id).map((m) => m.user_id);
  broadcast('team:deleted', { id: t.id });
  removeTeamBackups();
  removeTeamFiles();
  members.forEach((uid) => dropFromTeam(uid, t.id));
  accounts.prepare('DELETE FROM teams WHERE id = ?').run(t.id);
  closeTeamDb(t.id);
  for (const ext of ['', '-wal', '-shm']) fs.rmSync(teamDbPath(t.id) + ext, { force: true });
}

/** Remove a person from this team. Their own account, and their other teams, are untouched. */
function removeMember(teamId, userId, deleteComments) {
  // A still-unused onboarding code must not restore access after removal or leaving.
  revokeBulkInviteForMember(teamId, db.prepare("SELECT email FROM users WHERE id = ?").get(userId)?.email);
  const touched = db.prepare('SELECT DISTINCT task_id FROM task_assignees WHERE user_id = ?').all(userId).map((r) => r.task_id);
  tx(() => {
    if (deleteComments) db.prepare('DELETE FROM comments WHERE user_id = ?').run(userId);
    db.prepare('DELETE FROM users WHERE id = ?').run(userId);
  });
  accounts.prepare('DELETE FROM memberships WHERE team_id = ? AND user_id = ?').run(teamId, userId);
  purgeWal();
  broadcast('user:deleted', { id: userId });
  touched.forEach((tid) => broadcastTask(tid));
  dropFromTeam(userId, teamId);
  sendToUser(userId, 'teams:changed', {});
}

// ---- people in this team (admins) -----------------------------------------
app.patch('/api/users/:id', requireRole('admin'), (req, res) => {
  const id = Number(req.params.id);
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!u) return bad(res, 'User not found', 404);
  const { role, active, title } = req.body || {};
  if (id === req.user.id && (role && role !== 'admin' || active === false)) return bad(res, 'You cannot demote or deactivate yourself');
  if (role && !['admin', 'manager', 'member'].includes(role)) return bad(res, 'Unknown role');
  db.prepare('UPDATE users SET role = ?, active = ?, title = ? WHERE id = ?').run(role || u.role, active === undefined ? u.active : active ? 1 : 0, title ?? u.title, id);
  if (active === false) dropFromTeam(id, currentTeam().id);
  if (role && role !== u.role) audit(req, 'member.role_changed', { user: u.name, from: u.role, to: role });
  if (active !== undefined && !!active !== !!u.active) audit(req, active ? 'member.reactivated' : 'member.deactivated', { user: u.name });
  const updated = publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(id));
  broadcast('user:updated', updated);
  res.json(updated);
});

/** Remove a person from this team, optionally with their comments. */
app.delete('/api/users/:id', requireRole('admin'), (req, res) => {
  const id = Number(req.params.id);
  if (id === req.user.id) return bad(res, 'You cannot remove yourself. Use “Leave team” instead.');
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!u) return bad(res, 'User not found', 404);
  if (u.role === 'admin' && db.prepare("SELECT COUNT(*) c FROM users WHERE role = 'admin' AND active = 1").get().c <= 1) return bad(res, 'The team needs at least one admin');
  const withComments = ['1', 'true'].includes(String(req.query.delete_comments));
  removeMember(currentTeam().id, id, withComments);
  audit(req, 'member.removed', { user: u.name, comments_deleted: withComments });
  res.json({ ok: true });
});

/**
 * Set a temporary password for someone who is locked out. Accounts are shared across teams, so this is only
 * allowed when the person belongs to this team alone (no admin can take over an account used elsewhere).
 */
app.post('/api/users/:id/reset-password', requireRole('admin'), async (req, res) => {
  const id = Number(req.params.id);
  if (!db.prepare('SELECT 1 FROM users WHERE id = ?').get(id)) return bad(res, 'User not found', 404);
  const teams = accounts.prepare('SELECT COUNT(*) c FROM memberships WHERE user_id = ?').get(id).c;
  if (teams > 1) return bad(res, 'This person is also in other teams, so only they can change their password (Settings → Password).', 403);
  const temp = crypto.randomBytes(6).toString('base64url');
  // Locked-out people have usually lost their phone too: two-step sign-in is reset, and they turn it on again
  const had2fa = twoFactorOn(accounts.prepare('SELECT totp_enabled, mfa_email FROM users WHERE id = ?').get(id));
  accounts.prepare('UPDATE users SET password_hash = ?, token_version = token_version + 1 WHERE id = ?').run(await hashPassword(temp), id);
  disableTotp(id);
  endAllSessions(id);
  audit(req, 'member.password_reset', { user: db.prepare('SELECT name FROM users WHERE id = ?').get(id)?.name, two_factor_cleared: had2fa });
  notice(accounts.prepare('SELECT name, email FROM users WHERE id = ?').get(id), 'admin_reset');
  res.json({ temporary_password: temp, two_factor_cleared: had2fa });
});

// ---- projects -------------------------------------------------------------
app.post('/api/projects', requireRole('admin', 'manager'), (req, res) => {
  const { name, description, color } = req.body || {};
  if (!name?.trim()) return bad(res, 'Project needs a name');
  const info = db.prepare('INSERT INTO projects (name, description, color, owner_id) VALUES (?, ?, ?, ?)').run(name.trim(), description || '', color || '#0e8f83', req.user.id);
  const p = db.prepare('SELECT * FROM projects WHERE id = ?').get(Number(info.lastInsertRowid));
  broadcast('project:updated', p);
  res.status(201).json(p);
});

app.patch('/api/projects/:id', requireRole('admin', 'manager'), (req, res) => {
  const p = db.prepare('SELECT * FROM projects WHERE id = ?').get(Number(req.params.id));
  if (!p) return bad(res, 'Project not found', 404);
  const { name, description, color, archived } = req.body || {};
  db.prepare('UPDATE projects SET name = ?, description = ?, color = ?, archived = ? WHERE id = ?').run(
    name?.trim() || p.name, description ?? p.description, color || p.color, archived === undefined ? p.archived : archived ? 1 : 0, p.id
  );
  const np = db.prepare('SELECT * FROM projects WHERE id = ?').get(p.id);
  broadcast('project:updated', np);
  res.json(np);
});

app.delete('/api/projects/:id', requireRole('admin'), (req, res) => {
  const id = Number(req.params.id);
  if (!db.prepare('SELECT id FROM projects WHERE id = ?').get(id)) return bad(res, 'Project not found', 404);
  const withTasks = ['1', 'true'].includes(String(req.query.with_tasks));
  // Private tasks the admin can't see aren't deleted: they stay with their owners, outside any project.
  const vis = visibleSql('tasks', req.user.id);
  const taskIds = withTasks ? db.prepare(`SELECT id FROM tasks WHERE project_id = ? AND ${vis}`).all(id).map((t) => t.id) : [];
  const audiences = new Map(taskIds.map((tid) => [tid, whoCanSeeTask(tid)]));
  tx(() => {
    if (withTasks) db.prepare(`DELETE FROM tasks WHERE project_id = ? AND ${vis}`).run(id);
    db.prepare('DELETE FROM projects WHERE id = ?').run(id);
  });
  purgeWal();
  if (withTasks) sweepFiles();
  taskIds.forEach((tid) => broadcast('task:deleted', audiences.get(tid) ? { id: tid, audience: audiences.get(tid) } : { id: tid }));
  broadcast('project:deleted', { id });
  res.json({ ok: true, deleted_tasks: taskIds.length });
});

// ---- labels ---------------------------------------------------------------
app.post('/api/labels', (req, res) => {
  const { name, color } = req.body || {};
  if (!name?.trim()) return bad(res, 'Label needs a name');
  const existing = db.prepare('SELECT * FROM labels WHERE name = ?').get(name.trim());
  if (existing) return res.json(existing);
  const info = db.prepare('INSERT INTO labels (name, color) VALUES (?, ?)').run(name.trim(), color || '#7c6fdb');
  const l = db.prepare('SELECT * FROM labels WHERE id = ?').get(Number(info.lastInsertRowid));
  broadcast('label:updated', l);
  res.status(201).json(l);
});

app.delete('/api/labels/:id', requireRole('admin', 'manager'), (req, res) => {
  db.prepare('DELETE FROM labels WHERE id = ?').run(Number(req.params.id));
  purgeWal();
  broadcast('label:deleted', { id: Number(req.params.id) });
  res.json({ ok: true });
});

// ---- summaries & digest (computed locally, nothing leaves the server) ------
app.get('/api/digest', (req, res) => {
  const period = ['today', 'yesterday', 'week', '7d'].includes(req.query.period) ? req.query.period : 'today';
  res.json(teamDigest(period, new Date(), req.user.id));
});
app.get('/api/digest/standup', (req, res) => {
  const id = Number(req.query.user) || req.user.id;
  if (!db.prepare('SELECT 1 FROM users WHERE id = ?').get(id)) return bad(res, 'User not found', 404);
  res.json(standup(id, new Date(), req.user.id));
});
app.get('/api/digest/settings', (_req, res) => res.json(digestSettings()));
app.patch('/api/digest/settings', requireRole('admin'), (req, res) => res.json(saveDigestSettings(req.body || {})));
app.get('/api/tasks/:id/summary', (req, res) => {
  if (!canSeeTaskById(Number(req.params.id), req.user.id)) return bad(res, 'Task not found', 404);
  const s = taskSummary(Number(req.params.id), new Date(), req.user.id);
  if (!s) return bad(res, 'Task not found', 404);
  res.json(s);
});

// ---- tasks ----------------------------------------------------------------
app.use('/api/tasks', tasksRouter);
app.use('/api/task-fields', taskFieldsRouter);
app.use('/api/task-workflows', taskWorkflowRouter);
app.use('/api/events', eventsRouter);
app.use('/api', organizeRouter);
app.use('/api', collabRouter);
app.use('/api', notebooksRouter);

app.get('/api/timer', (req, res) => {
  res.json(db.prepare('SELECT * FROM time_entries WHERE user_id = ? AND ended_at IS NULL').get(req.user.id) || null);
});

app.post('/api/timer/stop', (req, res) => {
  const running = db.prepare('SELECT * FROM time_entries WHERE user_id = ? AND ended_at IS NULL').all(req.user.id);
  tx(() => running.forEach((e) => {
    db.prepare('UPDATE time_entries SET ended_at = ? WHERE id = ?').run(now(), e.id);
    awardFocusSession(req.user.id, e.id);
  }));
  running.forEach((e) => broadcastTask(e.task_id));
  res.json({ ok: true, focus_awarded: journeyEnabled() && running.some((e) => db.prepare("SELECT 1 FROM xp_events WHERE user_id = ? AND award_key = ?").get(req.user.id, `focus:${e.id}`)) });
});

// ---- notifications --------------------------------------------------------
app.get('/api/notifications', (req, res) => {
  res.json(db.prepare(`SELECT n.* FROM notifications n LEFT JOIN tasks t ON t.id = n.task_id WHERE n.user_id = ? AND ${visibleOrNoTaskSql('t', req.user.id)} ORDER BY n.created_at DESC, n.id DESC LIMIT 200`).all(req.user.id));
});
app.post('/api/notifications/read', (req, res) => {
  const ids = req.body?.ids;
  if (Array.isArray(ids) && ids.length) {
    db.prepare(`UPDATE notifications SET read = 1 WHERE user_id = ? AND id IN (${ids.map(() => '?').join(',')})`).run(req.user.id, ...ids.map(Number));
  } else {
    db.prepare('UPDATE notifications SET read = 1 WHERE user_id = ?').run(req.user.id);
  }
  res.json({ unread: db.prepare('SELECT COUNT(*) c FROM notifications WHERE user_id = ? AND read = 0').get(req.user.id).c });
});

app.delete('/api/notifications/:id', (req, res) => {
  db.prepare('DELETE FROM notifications WHERE id = ? AND user_id = ?').run(Number(req.params.id), req.user.id);
  purgeWal();
  res.json({ unread: db.prepare('SELECT COUNT(*) c FROM notifications WHERE user_id = ? AND read = 0').get(req.user.id).c });
});
app.delete('/api/notifications', (req, res) => {
  db.prepare('DELETE FROM notifications WHERE user_id = ?').run(req.user.id);
  purgeWal();
  res.json({ unread: 0 });
});

app.post('/api/notifications/test', (req, res) => {
  notify([req.user.id], { actorId: null, taskId: null, type: 'test', message: 'Agram notifications are working. You will be told when someone assigns you a task, mentions you or nudges you.' });
  res.json({ ok: true });
});

// ---- admin: backups & health --------------------------------------------
app.get('/api/admin/status', requireRole('admin'), (_req, res) => {
  res.json({ ...(CLOUD ? {} : { database: teamDbPath(currentTeam().id), backup_dir: backupDir() }), cloud: CLOUD, storage_used: storageUsed(), storage_quota: Number(process.env.QC_TEAM_STORAGE_MB || 2048) * 1024 * 1024, integrity_ok: integrityOk(), backup_copy: copyStatus(), backups: listBackups().slice(0, 20), uptime_s: Math.round(process.uptime()), version: VERSION });
});
app.patch('/api/admin/backup-copy', requireRole('admin'), (req, res) => {
  if (CLOUD) return bad(res, 'Backups are handled for you on Agram cloud', 403);
  const dir = String(req.body?.dir || '').trim();
  if (dir && !path.isAbsolute(dir)) return bad(res, 'Choose a full folder path, for example C:\\Users\\you\\OneDrive\\Agram backups');
  setCopyDir(dir);
  if (dir) { try { createBackup('auto'); } catch (e) { return bad(res, e.message); } }
  res.json(copyStatus());
});

// ---- import from a spreadsheet (CSV parsed in the app) --------------------
app.post('/api/import', requireRole('admin', 'manager'), (req, res) => {
  const rows = Array.isArray(req.body?.rows) ? req.body.rows.slice(0, 5000) : null;
  if (!rows?.length) return bad(res, 'Nothing to import');
  const users = db.prepare('SELECT id, name, email FROM users WHERE active = 1').all();
  const findUser = (v) => {
    const k = String(v || '').trim().toLowerCase();
    if (!k) return null;
    return users.find((u) => u.email.toLowerCase() === k || u.name.toLowerCase() === k || u.name.toLowerCase().split(' ')[0] === k)?.id || null;
  };
  const projects = Object.fromEntries(db.prepare('SELECT id, name FROM projects').all().map((p) => [p.name.toLowerCase(), p.id]));
  const labelId = (name) => {
    const n = String(name).trim();
    const ex = db.prepare('SELECT id FROM labels WHERE name = ?').get(n);
    return ex ? ex.id : Number(db.prepare('INSERT INTO labels (name, color) VALUES (?, ?)').run(n, '#7c6fdb').lastInsertRowid);
  };
  // Accept English and Portuguese values, with or without accents.
  const norm = (v) => String(v || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\s-]+/g, '_');
  const prio = (v) => ({ urgent: 'urgent', urgente: 'urgent', high: 'high', alta: 'high', alto: 'high', medium: 'medium', normal: 'medium', media: 'medium', medio: 'medium', low: 'low', baixa: 'low', baixo: 'low' })[norm(v)] || 'medium';
  const status = (v) => ({
    backlog: 'backlog', todo: 'todo', to_do: 'todo', open: 'todo', a_fazer: 'todo', pendente: 'todo', aberto: 'todo', aberta: 'todo',
    in_progress: 'in_progress', doing: 'in_progress', started: 'in_progress', em_andamento: 'in_progress', fazendo: 'in_progress', em_progresso: 'in_progress',
    review: 'review', in_review: 'review', em_revisao: 'review', revisao: 'review',
    done: 'done', complete: 'done', completed: 'done', closed: 'done', concluido: 'done', concluida: 'done', feito: 'done', feita: 'done', finalizado: 'done',
  })[norm(v)] || 'todo';
  const date = (v) => {
    const t = String(v || '').trim();
    if (!t) return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t;
    const m = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/); // DD/MM/YYYY (Brazil/Europe)
    if (m) { const y = m[3].length === 2 ? `20${m[3]}` : m[3]; return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; }
    return null;
  };
  const skipped = [];
  let created = 0;
  const newIds = [];
  tx(() => {
    rows.forEach((r, i) => {
      const title = String(r.title || '').trim();
      if (!title) { skipped.push({ row: i + 2, reason: 'no title' }); return; }
      let projectId = null;
      if (r.project) {
        const key = String(r.project).trim().toLowerCase();
        projectId = projects[key] || (projects[key] = Number(db.prepare('INSERT INTO projects (name, owner_id) VALUES (?, ?)').run(String(r.project).trim(), req.user.id).lastInsertRowid));
      }
      const st = status(r.status);
      const info = db.prepare(`INSERT INTO tasks (title, description, status, priority, project_id, creator_id, due_date, start_date, estimate_hours, position, completed_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(title.slice(0, 300), String(r.description || '').slice(0, 10000), st, prio(r.priority), projectId, req.user.id,
        date(r.due), date(r.start), Number(r.estimate) || null, (i + 1) * 1024, st === 'done' ? now() : null);
      const id = Number(info.lastInsertRowid);
      if (st === 'done') recordPausedCompletion(id);
      const requested = [...new Set(String(r.assignee || '').split(/[;,]/).map(findUser).filter(Boolean))];
      const assignees = allowedDelegates(requested, req.user.id);
      if (assignees.length < requested.length) skipped.push({ row: i + 2, reason: 'Restricted assignee was not added' });
      // Imported work is treated as already agreed, so it doesn't flood people with acceptance requests.
      assignees.forEach((u) => db.prepare("INSERT OR IGNORE INTO task_assignees (task_id, user_id, assigned_by, state) VALUES (?, ?, ?, 'accepted')").run(id, u, req.user.id));
      String(r.labels || '').split(/[;,]/).map((x) => x.trim()).filter(Boolean).forEach((l) => db.prepare('INSERT OR IGNORE INTO task_labels (task_id, label_id) VALUES (?, ?)').run(id, labelId(l)));
      if (r.assignee && !requested.length) skipped.push({ row: i + 2, reason: `no team member matches “${r.assignee}” (task imported unassigned)` });
      newIds.push(id);
      created++;
    });
  });
  broadcast('import:done', { count: created });
  res.status(201).json({ created, skipped });
});
app.post('/api/admin/backup', requireRole('admin'), (_req, res) => {
  const file = createBackup('manual');
  res.json({ ok: true, file: path.basename(file), backups: listBackups().slice(0, 20) });
});
/** Old backups still hold deleted items. This replaces every backup (and the offsite copies) with one fresh one. */
app.post('/api/admin/backups/purge', requireRole('admin'), async (req, res) => {
  audit(req, 'backup.purged');
  const removed = purgeBackups();
  await removeTeamCopies(currentTeamId()); // off-site copies too, before the fresh one goes up
  const file = createBackup('auto');
  res.json({ ok: true, removed, file: path.basename(file), backups: listBackups().slice(0, 20) });
});
app.get('/api/admin/email', requireRole('admin'), (_req, res) => res.json(emailStatus()));
app.post('/api/admin/email/test', requireRole('admin'), async (req, res) => {
  try { await sendTestEmail(req.user.email); res.json({ ok: true, to: req.user.email }); }
  catch (e) { bad(res, `The test email could not be sent: ${e.message}`, 502); }
});
/** Security events in this team (newest first). */
app.get('/api/admin/audit', requireRole('admin'), (req, res) => {
  const before = Number(req.query.before) || 1e15;
  res.json(db.prepare('SELECT * FROM audit_log WHERE id < ? ORDER BY id DESC LIMIT 100').all(before).map((r) => ({ ...r, detail: JSON.parse(r.detail || '{}') })));
});
app.get('/api/admin/backup/download', requireRole('admin'), (req, res) => {
  audit(req, 'backup.downloaded');
  const file = createBackup('download');
  res.download(file, path.basename(file), (err) => { if (!err) fs.rmSync(file, { force: true }); });
});

// ---- activity feed & dashboard -------------------------------------------
app.get('/api/activity', (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 50, 200);
  const rows = db.prepare(`SELECT a.*, t.title task_title FROM activity a LEFT JOIN tasks t ON t.id = a.task_id WHERE ${visibleOrNoTaskSql('t', req.user.id)} ORDER BY a.created_at DESC, a.id DESC LIMIT ?`).all(limit);
  res.json(rows.map((a) => ({ ...a, data: JSON.parse(a.data) })));
});

app.get('/api/dashboard', (req, res) => {
  // Everything here counts only the tasks this person can see.
  const vis = visibleSql('t', req.user.id);
  const today = localDay();
  const in7 = localDay(7);
  const byStatus = Object.fromEntries(db.prepare(`SELECT status, COUNT(*) c FROM tasks t WHERE parent_id IS NULL AND ${vis} GROUP BY status`).all().map((r) => [r.status, r.c]));
  const overdue = hydrate(db.prepare(`SELECT * FROM tasks t WHERE due_date < ? AND status <> 'done' AND ${vis} ORDER BY due_date LIMIT 50`).all(today));
  const dueSoon = hydrate(db.prepare(`SELECT * FROM tasks t WHERE due_date BETWEEN ? AND ? AND status <> 'done' AND ${vis} ORDER BY due_date LIMIT 50`).all(today, in7));
  const workload = db.prepare(`
    SELECT u.id user_id,
      SUM(CASE WHEN t.status <> 'done' THEN 1 ELSE 0 END) open,
      SUM(CASE WHEN t.status = 'in_progress' THEN 1 ELSE 0 END) in_progress,
      SUM(CASE WHEN t.status <> 'done' AND t.due_date < ? THEN 1 ELSE 0 END) overdue,
      SUM(CASE WHEN t.status = 'done' AND t.completed_at >= ? THEN 1 ELSE 0 END) done_30d,
      COALESCE(SUM(CASE WHEN t.status <> 'done' THEN t.estimate_hours END), 0) est_hours
    FROM users u LEFT JOIN task_assignees a ON a.user_id = u.id LEFT JOIN tasks t ON t.id = a.task_id AND ${vis}
    WHERE u.active = 1 GROUP BY u.id`).all(today, new Date(Date.now() - 30 * 864e5).toISOString());
  const days = 14;
  const since = localDay(-(days - 1));
  const doneRows = Object.fromEntries(db.prepare(`SELECT date(completed_at, ?) d, COUNT(*) c FROM tasks t WHERE date(completed_at, ?) >= ? AND ${vis} GROUP BY d`).all(sqlLocal(), sqlLocal(), since).map((r) => [r.d, r.c]));
  const createdRows = Object.fromEntries(db.prepare(`SELECT date(created_at, ?) d, COUNT(*) c FROM tasks t WHERE date(created_at, ?) >= ? AND ${vis} GROUP BY d`).all(sqlLocal(), sqlLocal(), since).map((r) => [r.d, r.c]));
  const trend = Array.from({ length: days }, (_, i) => {
    const d = localDay(-(days - 1 - i));
    return { date: d, completed: doneRows[d] || 0, created: createdRows[d] || 0 };
  });
  const myOpen = db.prepare(`SELECT COUNT(*) c FROM tasks t JOIN task_assignees a ON a.task_id = t.id WHERE a.user_id = ? AND t.status <> 'done'`).get(req.user.id).c;
  const myWeekMinutes = db.prepare(`SELECT COALESCE(SUM((julianday(COALESCE(ended_at, ?)) - julianday(started_at)) * 1440), 0) m FROM time_entries WHERE user_id = ? AND started_at >= ?`)
    .get(now(), req.user.id, new Date(Date.now() - 7 * 864e5).toISOString()).m;
  const projects = db.prepare(`SELECT p.id, COUNT(t.id) total, SUM(t.status = 'done') done FROM projects p LEFT JOIN tasks t ON t.project_id = p.id AND t.parent_id IS NULL AND ${vis} WHERE p.archived = 0 GROUP BY p.id`).all();
  res.json({ byStatus, overdue, dueSoon, workload, trend, myOpen, myWeekMinutes: Math.round(myWeekMinutes), projects });
});

app.get('/api/export.csv', (req, res) => {
  const users = Object.fromEntries(db.prepare('SELECT id, name FROM users').all().map((u) => [u.id, u.name]));
  const projects = Object.fromEntries(db.prepare('SELECT id, name FROM projects').all().map((p) => [p.id, p.name]));
  const rows = hydrate(db.prepare(`SELECT * FROM tasks t WHERE ${visibleSql('t', req.user.id)} ORDER BY id`).all());
  const esc = csvCell;
  const header = ['ID', 'Title', 'Status', 'Priority', 'Project', 'Assignees', 'Due', 'Estimate (h)', 'Tracked (h)', 'Created', 'Completed'];
  const lines = rows.map((t) => [t.id, t.title, t.status, t.priority, projects[t.project_id], t.assignee_ids.map((i) => users[i]).join('; '), t.due_date,
    t.estimate_hours, (t.tracked_minutes / 60).toFixed(2), t.created_at, t.completed_at].map(esc).join(','));
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', `attachment; filename="${currentTeam().name.replace(/[^\w -]+/g, '').trim() || 'x-factor'}-tasks.csv"`);
  res.send([header.map(esc).join(','), ...lines].join('\n'));
});

app.use('/api', (_req, res) => bad(res, 'Not found', 404));

// ---- serve the web client (same UI as the desktop app) --------------------
const clientDist = process.env.QC_CLIENT_DIR || path.resolve(__dirname, '../../client/dist');
if (fs.existsSync(clientDist)) {
  express.static.mime.define({ 'application/manifest+json': ['webmanifest'] });
  // Built files have content hashes in their names, so browsers can keep them for a year; the page itself is always fresh
  // The website (home.html) greets visitors at a public address (any real domain name, e.g. https://agram.work/);
  // the app itself lives at /app. Links that carry something for the app (?reset=, ?join=, /join/…) still open the app,
  // and on the office network (an IP address, localhost) "/" is the app as before. QC_LANDING=off turns the website off.
  const LANDING = path.join(clientDist, 'home.html');
  const APP_PAGE = path.join(clientDist, 'index.html');
  const showLanding = (req) => process.env.QC_LANDING !== 'off' && publicAddress(req) && !Object.keys(req.query || {}).length && fs.existsSync(LANDING);
  const countPublicPage = (page) => (req, res) => {
    if (!productStats.enabled) return;
    res.once('finish', () => {
      try { productStats.recordPage({ page, method:req.method, hostname:req.hostname, headers:req.headers, ip:clientIp(req), status:res.statusCode }); }
      catch (err) { console.error('Product stats page count failed:', err.message); }
    });
  };
  const sendApp = (res) => { res.setHeader('X-Agram-Page', 'app'); res.setHeader('X-Robots-Tag', 'noindex'); res.setHeader('Cache-Control', 'no-cache'); res.sendFile(APP_PAGE); };
  app.get(['/', '/index.html'], (req, res, next) => {
    if (!showLanding(req)) return next();
    countPublicPage('home')(req, res);
    res.setHeader('X-Agram-Page', 'site');
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(LANDING);
  });
  // A notebook template's own link: agram.work/t/class-12 opens the app ready to make a copy (after signing in)
  app.get('/t/:key', (req, res) => (/^[a-z0-9-]{1,40}$/.test(req.params.key) ? res.redirect(302, `/app?template=${req.params.key}`) : res.status(404).type('text/plain').send('Template not found')));
  // Agram no longer offers a Mac installer: old links to the Mac page land on the downloads (the browser works on a Mac)
  app.get('/mac.html', (req, res) => res.redirect(301, '/#download'));
  app.get('/home.html', (req, res, next) => {
    if (showLanding(req)) return res.redirect(301, '/');
    countPublicPage('home')(req, res); next();
  });
  app.get(/^\/(blog|solutions)\/([a-z0-9-]{1,80})\.html$/, (req, res, next) => {
    if (fs.existsSync(path.join(clientDist, req.params[0], `${req.params[1]}.html`))) countPublicPage(`${req.params[0]}/${req.params[1]}`)(req, res);
    next();
  });
  for (const page of ['privacy', 'terms', 'android', 'pricing', 'blog', 'solutions']) app.get(`/${page}.html`, (req, res, next) => {
    if (fs.existsSync(path.join(clientDist, `${page}.html`))) countPublicPage(page)(req, res);
    next();
  });
  // People type and link the website's pages without ".html" (/pricing, /blog/): send them, and search engines, to the real page
  app.get(/^\/(blog|solutions|templates|integrations|pricing|privacy|terms|android)\/?$/, (req, res, next) => {
    if (!fs.existsSync(path.join(clientDist, `${req.params[0]}.html`))) return next();
    const q = req.originalUrl.split(/\?(.*)/s)[1];
    res.redirect(301, `/${req.params[0]}.html${q ? `?${q}` : ''}`);
  });
  // /app/ would break the page's relative links, so it becomes /app (keeping anything after "?")
  app.get('/app', (req, res) => {
    const [p, q] = req.originalUrl.split(/\?(.*)/s);
    if (p.endsWith('/')) return res.redirect(301, '/app' + (q !== undefined ? `?${q}` : '')); // express also routes /app/ here
    sendApp(res);
  });
  // The website in other languages lives at /es/, /hi/ and so on (a folder with index.html for each)
  app.get(/^\/([a-z]{2,3})\/?$/, (req, res, next) => {
    const code = req.params[0];
    const file = path.join(clientDist, code, 'index.html');
    if (code === 'app' || code === 'api' || !fs.existsSync(file)) return next();
    if (!req.path.endsWith('/')) return res.redirect(301, `/${code}/`);
    countPublicPage(`lang-${code}`)(req, res);
    res.setHeader('X-Agram-Page', 'site');
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(file);
  });
  app.use(express.static(clientDist, {
    index: false,
    setHeaders: (res, file) => {
      if (/[\\/]assets[\\/]/.test(file)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      else if (/[\\/]site[\\/](img|fonts)[\\/]/.test(file)) res.setHeader('Cache-Control', 'public, max-age=86400');
      // The website's styles and scripts are linked with a version (?v=…) that changes with them, so browsers may keep them for a day
      else if (/[\\/]site[\\/][^\\/]+\.(css|js)$/.test(file) && res.req?.query?.v) res.setHeader('Cache-Control', 'public, max-age=86400');
      else res.setHeader('Cache-Control', 'no-cache');
    },
  }));
  app.get(/\.html$/i, (req, res) => {
    res.setHeader('X-Robots-Tag', 'noindex');
    res.status(404).type('html').send('<!doctype html><html lang="en"><meta charset="utf-8"><title>Page not found · Agram</title><body><main><h1>Page not found</h1><p>That page may have moved.</p><a href="/">Agram home</a> · <a href="/blog.html">Guides</a></main></body></html>');
  });
  app.get('*', (_req, res) => sendApp(res));
}

app.use((err, _req, res, _next) => {
  if (err instanceof DelegationPolicyError) return res.status(403).json({ error: err.message, reason: 'delegation_policy' });
  if (err.expose && err.status >= 400 && err.status < 500) return res.status(err.status).json({ error: err.message, ...(err.reason ? { reason: err.reason } : {}) });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'The request was not valid JSON' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'That request is too large' });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on the server' });
});

process.on('unhandledRejection', (e) => console.error('Unhandled promise rejection', e));

const server = http.createServer(app);
attachRealtime(server);
// Slow or half-finished requests can't hold connections open for long (uploads still get their time)
server.headersTimeout = 20e3;
server.requestTimeout = 5 * 60e3;
// A device that was signed out stops getting live updates too. A moment later, so the device doing it has its new session.
onSessionsEnded((userId) => setTimeout(() => dropEndedSessions(userId), 1500).unref());
const timers = [];
if (process.env.QC_DIGEST !== 'off') timers.push(startDigestScheduler());
if (process.env.QC_BACKUPS !== 'off') timers.push(startBackupSchedule());
{ const t = startSharedChatSchedule(); if (t) timers.push(t); }
pruneSessions();
sweepStudentEvidence();
timers.push(setInterval(sweepStudentEvidence, 5 * 60e3));
sweepBulkInvites();
timers.push(setInterval(sweepBulkInvites, 60 * 60e3));
timers.push(setInterval(pruneSessions, 6 * 3600e3));
timers.push(setInterval(() => forEachTeam(sweepFiles), 3600e3));
timers.push(startWorkflowTimer());
timers.push(setInterval(deliverAllReminders, Number(process.env.QC_REMINDER_INTERVAL_MS) || 30e3));

// Graceful shutdown: finish in-flight requests and close the database cleanly.
let stopping = false;
function shutdown(signal) {
  if (stopping) return;
  stopping = true;
  console.log(`${signal} received, shutting down…`);
  timers.forEach(clearInterval);
  closeRealtime();
  const done = () => { stopHashing(); closeStudentEvidence(); closeSharedChats(); closeAll(); };
  // Inside the desktop app (host mode) the app decides when to exit; standalone we exit ourselves.
  const embedded = !!process.versions.electron;
  return new Promise((resolve) => {
    server.close(() => { done(); resolve(); if (!embedded) process.exit(0); });
    server.closeAllConnections?.();
    setTimeout(() => { done(); resolve(); if (!embedded) process.exit(0); }, 3000).unref();
  });
}
export const stop = () => shutdown('stop');
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
export const ready = new Promise((resolve, reject) => {
  server.once('listening', () => resolve({ port: PORT }));
  server.once('error', reject);
});
server.listen(PORT, () => {
  console.log(`Agram server running on http://localhost:${PORT}`);
  console.log(`${allTeamIds().length} team(s), ${accounts.prepare('SELECT COUNT(*) c FROM users').get().c} account(s)${CLOUD ? ' · cloud mode' : ''}`);
  // A public server should have these; say so plainly in the log
  if (CLOUD || process.env.NODE_ENV === 'production') for (const c of productionChecks()) if (!c.ok) console.warn(`[setup] ${c.what}: not ready. ${c.fix}`);
});
