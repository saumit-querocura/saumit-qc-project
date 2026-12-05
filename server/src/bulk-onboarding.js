import crypto from 'node:crypto';
import { accounts, currentTeamId, currentTeam, db, inTeam } from './db.js';
import { requireRole } from './auth.js';
import { newEmailCode, verifyEmailCode } from './security.js';
import { resetAvailable, sendSignInCode } from './mail.js';
import { workspacePlan } from './plans.js';
import { audit } from './services.js';

const MAX_ROWS = 200; // request-size bound, not a workspace or plan quota
const TTL = 7 * 24 * 60 * 60 * 1000;
const emailKey = email => email.trim().toLowerCase();
const secretHash = token => crypto.createHash('sha256').update(token).digest('hex');
const emailPattern = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i;

accounts.exec(`
  CREATE TABLE IF NOT EXISTS bulk_workspace_invites (
    id TEXT PRIMARY KEY,
    team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at INTEGER NOT NULL,
    UNIQUE (team_id, email)
  );
  CREATE INDEX IF NOT EXISTS bulk_workspace_invites_expiry ON bulk_workspace_invites(expires_at);
`);

export function sweepBulkInvites(at = Date.now()) {
  return accounts.prepare("DELETE FROM bulk_workspace_invites WHERE expires_at <= ?").run(at).changes;
}

export function revokeBulkInviteForMember(teamId, email) {
  if (email) accounts.prepare("DELETE FROM bulk_workspace_invites WHERE team_id = ? AND email = ?").run(teamId, emailKey(email));
}

const noStore = (_req, res, next) => { res.setHeader('Cache-Control', 'private, no-store'); next(); };
const planRequired = (_req, res, next) => workspacePlan().capabilities.bulk_onboarding
  ? next() : res.status(403).json({ error: 'Bulk employee onboarding is included in Business and Enterprise.', reason: 'plan_required' });

function preview(teamId, input, at) {
  if (typeof input !== 'string' || input.length > 52000) return null;
  const entries = input.split(/[\r\n,;]+/).map(value => value.trim()).filter(Boolean);
  if (entries[0]?.toLowerCase() === 'email') entries.shift();
  if (!entries.length || entries.length > MAX_ROWS) return null;
  const member = db.prepare('SELECT active FROM users WHERE email = ?');
  const pending = accounts.prepare('SELECT 1 FROM bulk_workspace_invites WHERE team_id = ? AND email = ? AND expires_at > ?');
  const seen = new Set();
  return entries.map(entry => {
    const email = emailKey(entry);
    if (email.length > 254 || !emailPattern.test(email) || email.includes('..') || email.startsWith('.') || email.split('@')[0].endsWith('.') || email.split('@')[0].length > 64) {
      return { entry: entry.slice(0, 254), status: 'invalid' };
    }
    if (seen.has(email)) return { email, status: 'duplicate' };
    seen.add(email);
    const existing = member.get(email);
    return { email, status: existing ? (existing.active ? 'member' : 'paused') : pending.get(teamId, email, at) ? 'pending' : 'ready' };
  });
}

function atomic(callback) {
  accounts.exec('BEGIN IMMEDIATE');
  try {
    const result = callback();
    accounts.exec('COMMIT');
    return result;
  } catch (err) {
    accounts.exec('ROLLBACK');
    throw err;
  }
}

function badInput(res) {
  return res.status(400).json({ error: `Enter between 1 and ${MAX_ROWS} email addresses per batch.` });
}
export function registerBulkOnboardingAdmin(app) {
  const auth = [requireRole('admin'), noStore, planRequired];
  app.post('/api/team/bulk-invites/preview', ...auth, (req, res) => {
    const rows = preview(currentTeamId(), req.body?.emails, Date.now());
    return rows ? res.json({ rows }) : badInput(res);
  });
  app.post('/api/team/bulk-invites', ...auth, (req, res) => {
    const team = currentTeamId(), at = Date.now();
    const result = atomic(() => {
      const rows = preview(team, req.body?.emails, at);
      if (!rows) return null;
      // Reject malformed data as a batch. Duplicate and existing members are harmless skips.
      if (rows.some(row => row.status === 'invalid')) return { rows, invalid: true };
      sweepBulkInvites(at);
      const insert = accounts.prepare('INSERT INTO bulk_workspace_invites (id,team_id,email,token_hash,expires_at) VALUES (?,?,?,?,?)');
      const invites = [];
      for (const row of rows.filter(r => r.status === 'ready')) {
        const code = `AGI-${crypto.randomBytes(24).toString('base64url')}`;
        const id = crypto.randomUUID();
        insert.run(id, team, row.email, secretHash(code), at + TTL);
        invites.push({ id, email: row.email, code, expires_at: at + TTL });
      }
      return { rows, invites };
    });
    if (!result) return badInput(res);
    if (result.invalid) return res.status(400).json({ error: 'Remove or correct invalid addresses before creating invitations.', rows: result.rows });
    if (result.invites.length) audit(req, 'bulk_invites.created', { count: result.invites.length, role: 'member' });
    res.status(result.invites.length ? 201 : 200).json(result);
  });
  app.get('/api/team/bulk-invites', ...auth, (_req, res) => {
    const invites = accounts.prepare('SELECT id, email, expires_at FROM bulk_workspace_invites WHERE team_id = ? AND expires_at > ? ORDER BY expires_at DESC, email').all(currentTeamId(), Date.now());
    res.json({ invites });
  });
  app.delete('/api/team/bulk-invites/:id', ...auth, (req, res) => {
    const { changes } = accounts.prepare('DELETE FROM bulk_workspace_invites WHERE team_id = ? AND id = ?').run(currentTeamId(), req.params.id);
    if (changes) audit(req, 'bulk_invites.revoked', { count: 1 });
    res.json({ ok: true });
  });
}

function authorizedInvite(req) {
  const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
  if (!/^AGI-[A-Za-z0-9_-]{32}$/.test(code)) return null;
  const invitation = accounts.prepare('SELECT * FROM bulk_workspace_invites WHERE token_hash = ? AND expires_at > ?').get(secretHash(code), Date.now());
  if (!invitation || invitation.email !== emailKey(req.account.email)) return null;
  return inTeam(invitation.team_id, () => workspacePlan().capabilities.bulk_onboarding ? invitation : null);
}
const unavailable = res => res.status(404).json({ error: 'This employee invitation is unavailable. Check the code, sign in with the invited email, or ask for a new invite.' });

export function registerBulkOnboardingRecipient(app, { teamList, teamsOf, maxTeams, addMember, twoFactorOn }) {
  app.post('/api/teams/bulk-invite/verify-email/send', noStore, async (req, res) => {
    if (!authorizedInvite(req)) return unavailable(res);
    if (req.account.email_proven_at) return res.json({ ok: true, verified: true });
    if (!resetAvailable()) return res.status(503).json({ error: 'This server cannot confirm email addresses yet. Please ask your workspace administrator.' });
    const result = newEmailCode(req.account.id);
    if (result.wait) return res.status(429).json({ error: `Please wait ${result.wait} seconds before requesting a new verification code.` });
    try {
      await sendSignInCode(req.account, result.code, 'verify');
      res.json({ ok: true });
    } catch {
      res.status(502).json({ error: 'Could not send the verification email. Try again or contact your workspace admin.' });
    }
  });
  app.post('/api/teams/bulk-invite/verify-email', noStore, (req, res) => {
    if (!authorizedInvite(req)) return unavailable(res);
    if (req.account.email_proven_at || verifyEmailCode(req.account.id, req.body?.verification_code)) return res.json({ ok: true, verified: true });
    return res.status(400).json({ error: 'That email verification code is invalid or expired.' });
  });
  for (const [path, redeem] of [['/api/teams/bulk-invite/preview', false], ['/api/teams/bulk-invite/redeem', true]]) {
    app.post(path, noStore, (req, res) => {
      const result = atomic(() => {
        const invitation = authorizedInvite(req);
        if (!invitation) return null;
        return inTeam(invitation.team_id, () => {
          const team = currentTeam();
          if (!redeem) return { preview: { name: team.name, verify_email: !req.account.email_proven_at } };
          if (!req.account.email_proven_at) return { error: 'Verify that you own the invited email address before joining.', reason: 'verify_email' };
          const membership = accounts.prepare('SELECT 1 FROM memberships WHERE team_id = ? AND user_id = ?').get(team.id, req.account.id);
          const localMember = db.prepare('SELECT active, role FROM users WHERE id = ?').get(req.account.id);
          if ((membership && !localMember?.active) || (!membership && localMember)) return { error: 'Your workspace access must be restored by a workspace admin.' };
          if (team.require_2fa && !twoFactorOn(req.account)) return { error: 'This workspace requires two-step sign-in. Turn it on before accepting.' };
          if (!membership && teamsOf(req.account.id).filter(workspace => workspace.kind !== 'personal').length >= maxTeams) return { error: `You can be in up to ${maxTeams} teams.` };
          if (!membership) addMember(team.id, req.account, 'member');
          accounts.prepare('DELETE FROM bulk_workspace_invites WHERE id = ?').run(invitation.id);
          return { joined: team.id, already: !!membership };
        });
      });
      if (!result) return unavailable(res);
      if (result.error) return res.status(403).json({ error: result.error, reason: result.reason });
      if (result.preview) return res.json(result.preview);
      inTeam(result.joined, () => audit(req, 'bulk_invites.accepted', { already_member: result.already }));
      const teams = teamList(req.account.id);
      return res.json({ team: teams.find(team => team.id === result.joined), teams, already: result.already });
    });
  }
}
