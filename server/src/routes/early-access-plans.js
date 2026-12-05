import { Router } from 'express';
import { emailUnverified, requestedTeamId, teamAccess, teamScope, VERIFY_ERROR } from '../auth.js';
import { currentTeam, inTeam } from '../db.js';
import { EARLY_ACCESS_PERSONAL_PLANS, WORKSPACE_PLANS, offer, personalPlan, planSelectionEnabled,
  requiresPersonalPlanChoice, selectPersonalPlan, setWorkspacePlanByUid, workspacePlan } from '../plans.js';
import { audit } from '../services.js';

const r = Router();
const explicitTeam = (req) => req.headers['x-team'] || req.query.team;
const validTeam = (id) => typeof id === 'string' && /^\d+$/.test(id) && Number.isSafeInteger(Number(id)) && Number(id) > 0;
const picked = (body, plans) => body && !Array.isArray(body) && Object.keys(body).length === 1 && plans.includes(body.plan);

r.use((req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  if (planSelectionEnabled() && emailUnverified(req.account.id)) {
    const { code, error, reason } = VERIFY_ERROR;
    return res.status(code).json({ error, reason });
  }
  next();
});

function available(_req, res, next) {
  if (!planSelectionEnabled()) return res.status(403).json({ error: 'Plan selection is not available yet.', reason: 'plan_selection_disabled' });
  next();
}

function scope(req) {
  // An account-level launch request is never an implicit workspace selection.
  const target = explicitTeam(req);
  if (planSelectionEnabled()) {
    if (!target) return { id: null, access: null };
    if (!validTeam(target)) return { id: null, access: { code: 400, error: 'Invalid workspace ID.', reason: 'invalid_workspace' } };
  }
  const id = requestedTeamId(req);
  const access = id ? teamAccess(req.account.id, id) : null;
  return { id, access };
}

function snapshot(req, { id, access }) {
  const workspace = id && !access?.error ? inTeam(id, workspacePlan) : null;
  const enabled = planSelectionEnabled();
  return {
    personal: personalPlan(req.account.id), workspace, offer,
    selection: {
      enabled,
      required: requiresPersonalPlanChoice(req.account.id),
      may_change_workspace: !!(enabled && workspace && workspace.kind !== 'personal' && access.user.role === 'admin'),
    },
  };
}

r.get('/me', (req, res) => {
  const selected = scope(req);
  if (selected.access?.error && explicitTeam(req)) {
    const { code, error, reason } = selected.access;
    return res.status(code).json({ error, reason });
  }
  return res.json(snapshot(req, selected));
});

r.patch('/personal', available, (req, res) => {
  if (!picked(req.body, EARLY_ACCESS_PERSONAL_PLANS)) {
    return res.status(400).json({ error: 'Choose Free Personal, Personal Premium, or Student.' });
  }
  selectPersonalPlan(req.account.id, req.body.plan);
  return res.json(snapshot(req, scope(req)));
});

function requireExplicitTeam(req, res, next) {
  const target = explicitTeam(req);
  if (target === undefined || target === null || target === '') {
    return res.status(409).json({ error: 'Open an organization workspace before changing its plan.', reason: 'workspace_required' });
  }
  if (!validTeam(target)) {
    return res.status(400).json({ error: 'Invalid workspace ID.' });
  }
  next();
}

r.patch('/workspace', available, requireExplicitTeam, teamScope, (req, res) => {
  const team = currentTeam();
  if (team.kind === 'personal') {
    return res.status(409).json({ error: 'Change your account plan for Personal space.', reason: 'workspace_required' });
  }
  if (req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Only an active workspace admin can change its plan.', reason: 'admin_required' });
  }
  if (!picked(req.body, WORKSPACE_PLANS)) {
    return res.status(400).json({ error: 'Choose Teams, Teams Pro, Business, or Enterprise.' });
  }
  const before = workspacePlan();
  const after = setWorkspacePlanByUid(team.uid, req.body.plan);
  if (before.plan !== after.plan) audit(req, 'team.plan_changed', { from: before.plan, to: after.plan });
  return res.json(snapshot(req, { id: team.id, access: { user: req.user } }));
});

export default r;
