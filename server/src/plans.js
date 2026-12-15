import { accounts, currentTeam, currentTeamId, db, inTeam, now } from './db.js';

export const PERSONAL_PLANS = Object.freeze(['free', 'personal']);
export const EARLY_ACCESS_PERSONAL_PLANS = Object.freeze([...PERSONAL_PLANS, 'student']);
export const planSelectionEnabled = () => process.env.QC_EARLY_ACCESS_PLAN_SELECTION === 'on';
export const WORKSPACE_PLANS = Object.freeze(['teams', 'teams-pro', 'business', 'enterprise']);

accounts.exec(`
  CREATE TABLE IF NOT EXISTS account_plans (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    plan TEXT NOT NULL CHECK (plan IN ('free', 'personal')),
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS early_access_plan_choices (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    plan TEXT NOT NULL CHECK (plan IN ('free', 'personal', 'student')),
    selected_at TEXT NOT NULL
  );
`);

function approvedStudent(userId) {
  // Student verification is a separate deployment unit. Absence is not approval.
  if (!accounts.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'student_verifications'").get()) return false;
  return !!accounts.prepare(`SELECT 1 FROM student_verifications
    WHERE user_id = ? AND status = 'approved' AND julianday(verified_until) > julianday('now')`).get(userId);
}

export function personalPlan(userId) {
  const selected = accounts.prepare('SELECT plan FROM early_access_plan_choices WHERE user_id = ?').get(userId)?.plan;
  const effectiveChoice = selected === 'student' && !planSelectionEnabled() ? null : selected;
  const plan = effectiveChoice ?? (approvedStudent(userId) ? 'student'
    : (accounts.prepare('SELECT plan FROM account_plans WHERE user_id = ?').get(userId)?.plan ?? 'free'));
  const premium = plan !== 'free';
  return { plan, capabilities: { journey: true, timeline: premium, time_tracking: premium, task_dependencies: premium, advanced_repeat: premium, personal_insights: premium, notebook_checkpoints: premium, notebook_history_limit: premium ? 120 : 60 } };
}

export function workspacePlan() {
  if (currentTeam()?.kind === 'personal') {
    const entitlement = personalPlan(currentTeam().created_by);
    return { id: currentTeamId(), kind: 'personal', plan: entitlement.plan,
      capabilities: { ...entitlement.capabilities, workspace_branding: false } };
  }
  const plan = db.prepare('SELECT plan FROM workspace_plan WHERE singleton = 1').get()?.plan ?? null;
  return {
    id: currentTeamId(), plan,
    capabilities: {
      notebook_checkpoints: WORKSPACE_PLANS.includes(plan),
      notebook_history_limit: ['teams-pro', 'business', 'enterprise'].includes(plan) ? 180 : plan === 'teams' ? 120 : 60,
      journey: plan == null || plan === 'teams',
      workspace_branding: plan !== 'teams',
      timeline: true,
      custom_task_fields: ['teams-pro', 'business', 'enterprise'].includes(plan),
      advanced_repeat: WORKSPACE_PLANS.includes(plan),
      workload_capacity: ['teams-pro', 'business', 'enterprise'].includes(plan),
      bulk_onboarding: plan === 'business' || plan === 'enterprise',
      advanced_audit: plan === 'business' || plan === 'enterprise',
      time_tracking: true,
      task_dependencies: true,
    },
  };
}

export const journeyEnabled = () => workspacePlan().capabilities.journey;
export const offer = Object.freeze({ mode: 'early-access', billing: false, ends_at: null });

export function requiresPersonalPlanChoice(userId) {
  return planSelectionEnabled() && !accounts.prepare('SELECT 1 FROM early_access_plan_choices WHERE user_id = ?').get(userId);
}

function writeBaseline(userId, plan) {
  accounts.prepare(`INSERT INTO account_plans (user_id, plan, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET plan = excluded.plan, updated_at = excluded.updated_at`).run(userId, plan, now());
}

function changePersonalPlan(fn) {
  accounts.exec('BEGIN IMMEDIATE');
  try {
    fn();
    accounts.exec('COMMIT');
  } catch (error) {
    accounts.exec('ROLLBACK');
    throw error;
  }
}

// Trusted host provisioning stays independent of self-selection and verification.
export function setPersonalPlan(userId, plan) {
  if (!PERSONAL_PLANS.includes(plan)) throw new Error('Personal plan must be free or personal; Student requires verified enrollment');
  if (!Number.isSafeInteger(userId) || !accounts.prepare('SELECT 1 FROM users WHERE id = ?').get(userId)) throw new Error('Unknown account ID');
  changePersonalPlan(() => {
    writeBaseline(userId, plan);
    accounts.prepare('DELETE FROM early_access_plan_choices WHERE user_id = ?').run(userId);
  });
  return personalPlan(userId);
}

// Only records the authenticated person's plan choice. Student early access does
// not write any verification record, request evidence, or change account security.
export function selectPersonalPlan(userId, plan) {
  if (!planSelectionEnabled() || !EARLY_ACCESS_PERSONAL_PLANS.includes(plan)) throw new Error('This early-access plan choice is unavailable');
  changePersonalPlan(() => {
    if (PERSONAL_PLANS.includes(plan)) writeBaseline(userId, plan);
    accounts.prepare(`INSERT INTO early_access_plan_choices (user_id, plan, selected_at) VALUES (?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET plan = excluded.plan, selected_at = excluded.selected_at`).run(userId, plan, now());
  });
  return personalPlan(userId);
}

export function getWorkspacePlanByUid(uid) {
  const team = accounts.prepare('SELECT id, uid FROM teams WHERE uid = ?').get(uid);
  if (!team) throw new Error('Unknown workspace UID');
  return { ...inTeam(team.id, workspacePlan), uid: team.uid };
}

export function setWorkspacePlanByUid(uid, plan) {
  if (plan !== null && !WORKSPACE_PLANS.includes(plan)) throw new Error('Unknown workspace plan');
  const team = accounts.prepare('SELECT id, uid, kind FROM teams WHERE uid = ?').get(uid);
  if (!team) throw new Error('Unknown workspace UID');
  if (team.kind === 'personal') throw new Error('Personal spaces use the owner’s account plan');
  return inTeam(team.id, () => {
    // The same team SQLite file serializes a switch with task and focus writes.
    db.exec('BEGIN IMMEDIATE');
    try {
      const before = workspacePlan();
      if (before.plan !== plan) {
        db.prepare(`INSERT INTO workspace_plan (singleton, plan) VALUES (1, ?)
          ON CONFLICT(singleton) DO UPDATE SET plan = excluded.plan`).run(plan);
        db.prepare('INSERT INTO workspace_plan_history (previous_plan, next_plan) VALUES (?, ?)').run(before.plan, plan);
        if (before.capabilities.journey && !journeyEnabled()) {
          // A session that includes time in a paused tier cannot earn XP later.
          db.exec('INSERT OR IGNORE INTO journey_paused_focus (entry_id) SELECT id FROM time_entries WHERE ended_at IS NULL');
        }
      }
      const after = workspacePlan();
      db.exec('COMMIT');
      return { ...after, uid: team.uid };
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  });
}

export class DelegationPolicyError extends Error {
  constructor() {
    super('You can assign tasks only to active members of this workspace. Only admins can assign tasks to admins and managers');
    this.name = 'DelegationPolicyError';
  }
}

// In the current role model, the workspace lead role is manager.
export function allowedDelegates(userIds, actorId, existing = []) {
  const next = [...new Set((userIds || []).map(Number))];
  if (currentTeam()?.kind === 'personal') return next.filter(id => id === actorId);
  const plan = workspacePlan().plan;
  if (!plan) return next;
  // Admins can hand work to anyone active here, other admins included. Everyone else hands work
  // to members, so nobody can fill an admin's or a manager's list without them asking.
  const actorIsAdmin = db.prepare("SELECT 1 FROM users WHERE id = ? AND active = 1 AND role = 'admin'").get(actorId);
  const local = actorIsAdmin
    ? db.prepare('SELECT 1 FROM users WHERE id = ? AND active = 1')
    : db.prepare("SELECT 1 FROM users WHERE id = ? AND active = 1 AND role = 'member'");
  const member = accounts.prepare('SELECT 1 FROM memberships WHERE team_id = ? AND user_id = ?');
  const teamId = currentTeamId();
  return next.filter(id => id === actorId || existing.includes(id) || (
    Number.isSafeInteger(id) && id > 0 && !!local.get(id) && !!member.get(teamId, id)
  ));
}

export function assertDelegation(userIds, actorId, existing = []) {
  if (allowedDelegates(userIds, actorId, existing).length !== new Set((userIds || []).map(Number)).size) {
    throw new DelegationPolicyError();
  }
}
