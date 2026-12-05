import { Router } from 'express';
import { requireRole } from '../auth.js';
import { currentTeam, db, tx } from '../db.js';
import { listWorkflowRules, saveWorkflowRule, workflowEnabled, WORKFLOW_STATUSES, WORKFLOW_PRIORITIES } from '../task-workflow.js';

const r = Router();
r.use(requireRole('admin'));
r.use((_req, res, next) => {
  if (currentTeam()?.kind === 'personal') return res.status(403).json({ error: 'Task workflows are only available in team workspaces.' });
  next();
});

r.get('/', (_req, res) => res.json({ enabled: workflowEnabled(), rules: listWorkflowRules() }));

r.put('/:status', (req, res) => {
  const status = req.params.status;
  const b = req.body;
  if (!WORKFLOW_STATUSES.includes(status)) return res.status(400).json({ error: 'Unknown task status.' });
  if (!b || Object.keys(b).some(key => !['enabled', 'priority', 'label_id'].includes(key)) || typeof b.enabled !== 'boolean' || !(b.priority === null || WORKFLOW_PRIORITIES.includes(b.priority))
    || !(b.label_id === null || (Number.isSafeInteger(b.label_id) && b.label_id > 0))
    || (b.enabled && b.label_id === null && b.priority === null)) {
    return res.status(400).json({ error: 'Choose a priority or a label before enabling a rule.' });
  }
  const result = tx(() => {
    if (!workflowEnabled()) return { status: 403, body: { error: 'Task workflows require Teams Pro, Business or Enterprise. Saved rules are paused.' } };
    if (b.label_id !== null && !db.prepare('SELECT 1 FROM labels WHERE id = ?').get(b.label_id)) {
      return { status: 400, body: { error: 'Choose an existing workspace label.' } };
    }
    saveWorkflowRule(status, b);
    return { status: 200, body: { enabled: true, rule: { status, enabled: b.enabled, priority: b.priority, label_id: b.label_id } } };
  });
  return res.status(result.status).json(result.body);
});

export default r;
