import { db, currentTeam, now } from './db.js';
import { workspacePlan } from './plans.js';
import { logActivity } from './services.js';

export const WORKFLOW_STATUSES = ['backlog', 'todo', 'in_progress', 'review', 'done'];
export const WORKFLOW_PRIORITIES = ['low', 'medium', 'high', 'urgent'];
export const workflowEnabled = () => currentTeam()?.kind !== 'personal'
  && ['teams-pro', 'business', 'enterprise'].includes(workspacePlan().plan);

export function listWorkflowRules() {
  return db.prepare('SELECT status, enabled, label_id, priority FROM task_workflow_rules ORDER BY status').all()
    .map(rule => ({ ...rule, enabled: !!rule.enabled }));
}

export function saveWorkflowRule(status, rule) {
  db.prepare(`INSERT INTO task_workflow_rules (status, enabled, label_id, priority)
    VALUES (?, ?, ?, ?) ON CONFLICT(status) DO UPDATE SET enabled=excluded.enabled, label_id=excluded.label_id, priority=excluded.priority`)
    .run(status, Number(rule.enabled), rule.label_id, rule.priority);
}

// Only called within an authorized task transition's transaction. One matching
// rule, no task status writes, network effects, or follow-up triggers.
export function applyTaskWorkflow(taskId, status, actorId) {
  if (!workflowEnabled()) return;
  const rule = db.prepare('SELECT priority, label_id FROM task_workflow_rules WHERE status = ? AND enabled = 1').get(status);
  if (!rule) return;
  const task = db.prepare('SELECT priority, archived_at FROM tasks WHERE id = ?').get(taskId);
  if (!task || task.archived_at) return;

  const detail = { status };
  if (rule.priority && rule.priority !== task.priority) {
    db.prepare('UPDATE tasks SET priority = ?, updated_at = ? WHERE id = ?').run(rule.priority, now(), taskId);
    detail.priority = { from: task.priority, to: rule.priority };
  }
  if (rule.label_id) {
    const label = db.prepare('SELECT id, name FROM labels WHERE id = ?').get(rule.label_id);
    if (label && db.prepare('INSERT OR IGNORE INTO task_labels (task_id, label_id) VALUES (?, ?)').run(taskId, label.id).changes) {
      detail.label = label.name;
    }
  }
  if (detail.priority || detail.label) logActivity(taskId, actorId, 'workflow_rule', detail);
}
