import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import { accounts, accountSetting, db, inTeam } from './db.js';
import { createSession, sessionAlive, recoveryLeft, twoFactorMethods } from './security.js';
import { resetAvailable } from './mail.js';
import { sessionEpoch } from './early-access-reauth.js';
import { isApiToken, verifyApiToken, tokenMayRequest } from './integrations/tokens.js';

// The signing key is prepared once (turning the text secret into a key on every request is wasted work)
let keyFor = null, key = null;
const secret = () => {
  const s = accountSetting('jwt_secret');
  if (s !== keyFor) { keyFor = s; key = crypto.createSecretKey(Buffer.from(s)); }
  return key;
};

// Only tokens signed the way Agram signs them are ever read
const ONLY = { algorithms: ['HS256'] };

/** Sessions belong to a person (not a team): one sign-in works for every team they are in. */
// Each sign-in is a session (a device): it can be seen and signed out from Settings → Security.
export function signToken(account, req = null) {
  const sid = createSession(account.id, req);
  const epoch = sessionEpoch();
  return jwt.sign({ sub: account.id, tv: account.token_version || 0, sid, ...(epoch ? { ea: epoch } : {}) }, secret(), { expiresIn: '30d' });
}
/** The session id inside a token (for "this device"). */
export function sessionOf(token) { try { return jwt.verify(token, secret(), ONLY).sid || null; } catch { return null; } }
/** A short-lived ticket between "password OK" and "authenticator code OK". */
export const signTicket = (accountId) => jwt.sign({ sub: accountId, p: '2fa' }, secret(), { expiresIn: '5m' });
export function verifyTicket(ticket) {
  try { const p = jwt.verify(String(ticket || ''), secret(), ONLY); return p.p === '2fa' ? p.sub : null; } catch { return null; }
}

/** The signed-in person's account (accounts.db), or null. With touch: false the check doesn't count as activity. */
export function verifyToken(token, { touch = true } = {}) {
  try {
    const payload = jwt.verify(token, secret(), ONLY);
    const account = accounts.prepare('SELECT * FROM users WHERE id = ?').get(payload.sub);
    if (!account || (payload.tv || 0) !== (account.token_version || 0) || payload.p || (payload.ea || '') !== sessionEpoch()) return null;
    // Signed out from Settings → Security (tokens from before sessions existed have no sid)
    if (payload.sid && !sessionAlive(payload.sid, account.id, touch)) return null;
    return payload.sid ? Object.assign(account, { session_id: payload.sid }) : account;
  } catch {
    return null;
  }
}

export function publicUser(u) {
  if (!u) return null;
  const { password_hash, token_version, totp_secret, totp_pending, totp_last_step, recovery_codes, totp_enabled, mfa_email, email_verified, email_proven_at, session_id, ...rest } = u;
  return { ...rest, active: rest.active === undefined ? true : !!rest.active, ...(email_verified !== undefined ? { email_verified: !!email_verified } : {}), ...(totp_enabled !== undefined ? { two_factor: !!(totp_enabled || mfa_email), two_factor_methods: twoFactorMethods(u), recovery_left: recoveryLeft(u) } : {}) };
}

export function requireAuth(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  // API tokens (personal tokens and connected apps such as AI assistants): only the work routes, and only their team
  if (isApiToken(token)) {
    const found = verifyApiToken(token);
    if (!found) return res.status(401).json({ error: 'This API token is not valid. It may have been revoked or expired.' });
    const refused = tokenMayRequest(found.token, req.method, req.path);
    if (refused) return res.status(403).json({ error: refused, reason: 'token_scope' });
    if (found.token.team_id) {
      const asked = Number(req.headers['x-team'] || req.query.team) || null;
      if (asked && asked !== found.token.team_id) return res.status(403).json({ error: 'This token only works for one team', reason: 'token_team' });
      req.headers['x-team'] = String(found.token.team_id);
    }
    req.account = found.account;
    req.apiToken = found.token;
    return next();
  }
  const account = token && verifyToken(token);
  if (!account) return res.status(401).json({ error: 'Not signed in' });
  req.account = account;
  next();
}

/**
 * The team a request is for. Apps send it in the X-Team header; apps from before teams existed don't,
 * so a person who is in exactly one team gets that team automatically.
 */
export function resolveTeamId(accountId, requested) {
  const id = Number(requested) || null;
  if (id) return id;
  const only = accounts.prepare('SELECT team_id FROM memberships WHERE user_id = ? LIMIT 2').all(accountId);
  return only.length === 1 ? only[0].team_id : null;
}
export const requestedTeamId = (req) => resolveTeamId(req.account.id, req.headers['x-team'] || req.query.team);

/** Checks the person belongs to a team and is active in it; returns the team-side user row or an error. */
/** New accounts confirm their email before using teams (when this server can send email). */
export const emailCheckRequired = () => process.env.QC_VERIFY_EMAIL !== 'off' && resetAvailable();
export function emailUnverified(accountId) {
  if (!emailCheckRequired()) return false;
  return !accounts.prepare('SELECT email_verified FROM users WHERE id = ?').get(accountId)?.email_verified;
}
export const VERIFY_ERROR = { error: 'Please confirm your email address first: enter the code we sent you.', code: 403, reason: 'verify_email' };

export function teamAccess(accountId, teamId) {
  if (!teamId) return { error: 'Choose a team first', code: 400, reason: 'no_team' };
  if (emailUnverified(accountId)) return VERIFY_ERROR;
  const member = accounts.prepare("SELECT 1 FROM memberships m JOIN teams t ON t.id = m.team_id WHERE m.team_id = ? AND m.user_id = ? AND (t.kind = 'team' OR t.created_by = m.user_id)").get(teamId, accountId);
  if (!member) return { error: 'You are not a member of this team', code: 403, reason: 'not_member' };
  const user = inTeam(teamId, () => db.prepare('SELECT * FROM users WHERE id = ?').get(accountId));
  if (!user) return { error: 'You are not a member of this team', code: 403, reason: 'not_member' };
  if (!user.active) return { error: 'Your access to this team has been paused. Contact a team admin.', code: 403, reason: 'deactivated' };
  // The team's admins require two-step sign-in
  const policy = accounts.prepare('SELECT t.require_2fa, u.totp_enabled, u.mfa_email FROM teams t, users u WHERE t.id = ? AND u.id = ?').get(teamId, accountId);
  if (policy?.require_2fa && !policy.totp_enabled && !policy.mfa_email) return { error: 'This team requires two-step sign-in. Turn it on in Settings → Security to continue.', code: 403, reason: 'needs_2fa' };
  return { user };
}

/** Everything after this runs inside the chosen team (X-Team header), with req.user being the person's role there. */
export function teamScope(req, res, next) {
  const teamId = requestedTeamId(req);
  const r = teamAccess(req.account.id, teamId);
  if (r.error) return res.status(r.code).json({ error: r.error, reason: r.reason });
  inTeam(teamId, () => {
    req.user = { ...r.user, password_hash: req.account.password_hash, token_version: req.account.token_version };
    next();
  });
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) return res.status(403).json({ error: 'You do not have permission to do that' });
    next();
  };
}
