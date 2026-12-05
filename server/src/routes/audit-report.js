import { Router } from 'express';
import { requireRole } from '../auth.js';
import { db } from '../db.js';
import { workspacePlan } from '../plans.js';
import { audit } from '../services.js';

const r = Router();
const PAGE_SIZE = 50;
const EXPORT_MAX = 10000;
// Unknown and future event types must be explicitly reviewed before they can be shared here.
const actions = Object.freeze({
  'member.joined': 'Member joined',
  'member.role_changed': 'Member role changed',
  'member.reactivated': 'Member reactivated',
  'member.deactivated': 'Member deactivated',
  'member.removed': 'Member removed',
  'member.password_reset': 'Member password reset',
  'invite.regenerated': 'Invite regenerated',
  'bulk_invites.created': 'Bulk invites created',
  'bulk_invites.revoked': 'Bulk invite revoked',
  'bulk_invites.accepted': 'Bulk invite accepted',
  'enterprise.blueprint_saved': 'Enterprise blueprint saved',
  'enterprise.blueprint_discarded': 'Enterprise blueprint discarded',
  'enterprise.labels_approved': 'Enterprise starter labels approved',
  'enterprise.labels_applied': 'Enterprise starter labels applied',
  'policy.2fa_required': 'Two-step sign-in required',
  'policy.2fa_optional': 'Two-step sign-in made optional',
  'policy.calls_relay_only': 'Private call relay required',
  'policy.calls_direct_allowed': 'Direct calls allowed',
  'team.branding_changed': 'Workspace branding changed',
  'team.renamed': 'Workspace renamed',
  'team.timezone_changed': 'Workspace time zone changed',
  'team.calendar_changed': 'Workspace calendar changed',
  'backup.purged': 'Backup purged',
  'backup.downloaded': 'Backup downloaded',
  'audit_report.exported': 'Audit CSV downloaded',
});

r.use((_req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
}, requireRole('admin'), (_req, res, next) => {
  if (!workspacePlan().capabilities.advanced_audit) {
    return res.status(403).json({ error: 'Audit reporting is available on Business and Enterprise.', reason: 'plan_required' });
  }
  next();
});

const validDate = (value) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(value + 'T00:00:00Z');
  return Number.isFinite(+d) && d.toISOString().slice(0, 10) === value;
};
const number = (s) => typeof s === 'string' && /^\d{1,16}$/.test(s) && Number.isSafeInteger(+s) ? +s : null;

function filters(input, supportsCursor) {
  const keys = ['from', 'to', 'actor', 'action', 'through', ...(supportsCursor ? ['before'] : [])];
  if (Object.keys(input).some((k) => !keys.includes(k))) return { error: 'Unknown audit report filter.' };
  const { from, to, actor, action } = input;
  if ((from !== undefined && !validDate(from)) || (to !== undefined && !validDate(to)) || (from && to && from > to)) {
    return { error: 'Enter a valid UTC date range.' };
  }
  if (actor !== undefined && (typeof actor !== 'string' || actor.trim().length > 100)) {
    return { error: 'Enter an actor name of at most 100 characters.' };
  }
  if (action !== undefined && (typeof action !== 'string' || !Object.hasOwn(actions, action))) {
    return { error: 'Choose a supported audit action.' };
  }
  const through = input.through === undefined ? db.prepare('SELECT COALESCE(MAX(id), 0) AS id FROM audit_log').get().id : number(input.through);
  const before = input.before === undefined ? undefined : number(input.before);
  if (through === null || before === null || (before !== undefined && (before <= 0 || before > through))) {
    return { error: 'Invalid audit pagination marker.' };
  }
  const selected = action ? [action] : Object.keys(actions);
  const args = [...selected, through];
  const where = [`action IN (${selected.map(() => '?').join(', ')})`, 'id <= ?'];
  if (from) { where.push('at >= ?'); args.push(from + 'T00:00:00.000Z'); }
  if (to) { where.push('at <= ?'); args.push(to + 'T23:59:59.999Z'); }
  if (actor?.trim()) {
    // A numeric filter can select a stable actor even after a rename or removal.
    const id = number(actor.trim());
    if (id !== null) { where.push('actor_id = ?'); args.push(id); }
    else { where.push("instr(lower(COALESCE(actor_name, '')), lower(?)) > 0"); args.push(actor.trim()); }
  }
  if (before !== undefined) { where.push('id < ?'); args.push(before); }
  return { where: where.join(' AND '), args, through };
}

const read = (filter, limit) => db.prepare(`SELECT id, at, actor_id, actor_name, action
  FROM audit_log WHERE ${filter.where} ORDER BY id DESC LIMIT ?`).all(...filter.args, limit);

r.get('/', (req, res) => {
  const f = filters(req.query, true);
  if (f.error) return res.status(400).json({ error: f.error });
  const records = read(f, PAGE_SIZE + 1);
  const more = records.length > PAGE_SIZE;
  if (more) records.pop();
  return res.json({
    records, through: f.through, next_before: more ? records.at(-1).id : null,
    actions: Object.entries(actions).map(([value, label]) => ({ value, label })),
  });
});

function csvCell(raw) {
  let value = String(raw ?? '').replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ');
  // Names are user-entered; never let a spreadsheet evaluate one as a formula.
  if (/^[\s\u200b\ufeff]*[=+@\-＝＋＠－]/u.test(value)) value = "'" + value;
  return '"' + value.replaceAll('"', '""') + '"';
}

r.get('/export.csv', (req, res) => {
  const f = filters(req.query, false);
  if (f.error) return res.status(400).json({ error: f.error });
  const rows = read(f, EXPORT_MAX + 1);
  if (rows.length > EXPORT_MAX) return res.status(413).json({ error: 'This export exceeds 10,000 records. Narrow your filters and try again.' });
  const csv = ['event_id,timestamp_utc,actor_id,actor_name,action',
    ...rows.map((e) => [e.id, e.at, e.actor_id, e.actor_name, e.action].map(csvCell).join(','))].join('\r\n') + '\r\n';
  audit(req, 'audit_report.exported', { rows: rows.length });
  return res.attachment('agram-audit-report.csv').type('text/csv').send(csv);
});

export default r;
