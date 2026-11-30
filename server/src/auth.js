import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import { accounts, accountSetting, db, inTeam } from './db.js';

// The signing key is prepared once (turning the text secret into a key on every request is wasted work)
let keyFor = null, key = null;
const secret = () => {
  const s = accountSetting('jwt_secret');
  if (s !== keyFor) { keyFor = s; key = crypto.createSecretKey(Buffer.from(s)); }
  return key;
};

/** Sessions belong to a person (not a team): one sign-in works for every team they are in. */
export function signToken(account) {
  return jwt.sign({ sub: account.id, tv: account.token_version || 0 }, secret(), { expiresIn: '30d' });
}

/** The signed-in person's account (accounts.db), or null. */
export function verifyToken(token) {
  try {
    const payload = jwt.verify(token, secret());
    const account = accounts.prepare('SELECT * FROM users WHERE id = ?').get(payload.sub);
    if (!account || (payload.tv || 0) !== (account.token_version || 0)) return null;
    return account;
  } catch {
    return null;
  }
}

export function publicUser(u) {
  if (!u) return null;
  const { password_hash, token_version, ...rest } = u;
  return { ...rest, active: rest.active === undefined ? true : !!rest.active };
}

export function requireAuth(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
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
export function teamAccess(accountId, teamId) {
  if (!teamId) return { error: 'Choose a team first', code: 400, reason: 'no_team' };
  const member = accounts.prepare('SELECT 1 FROM memberships WHERE team_id = ? AND user_id = ?').get(teamId, accountId);
  if (!member) return { error: 'You are not a member of this team', code: 403, reason: 'not_member' };
  const user = inTeam(teamId, () => db.prepare('SELECT * FROM users WHERE id = ?').get(accountId));
  if (!user) return { error: 'You are not a member of this team', code: 403, reason: 'not_member' };
  if (!user.active) return { error: 'Your access to this team has been paused. Contact a team admin.', code: 403, reason: 'deactivated' };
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
