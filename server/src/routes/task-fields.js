import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { db } from '../db.js';
import { requireRole } from '../auth.js';
import { workspacePlan } from '../plans.js';
import { broadcast } from '../realtime.js';
import { canSeeTask } from '../task-access.js';

const r = Router();
const admin = requireRole('admin');
const types = ['text', 'number', 'date', 'checkbox', 'select'];
const error = (res, status, message) => res.status(status).json({ error: message });
const positiveId = (input) => /^[1-9]\d*$/.test(input) && Number.isSafeInteger(Number(input)) ? Number(input) : null;

// Match the trusted operator's BEGIN IMMEDIATE plan switch. A downgrade
// cannot land between the entitlement check and a field mutation.
function writeTransaction(fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
const planError = { status: 403, body: {
  error: 'Custom task fields are available on Teams Pro, Business and Enterprise.',
  reason: 'plan_required',
} };

function write(handler, { status = 200, event, payload = () => ({}) }) {
  return (req, res) => {
    const result = writeTransaction(() => workspacePlan().capabilities.custom_task_fields ? handler(req) : planError);
    if (result.status) return res.status(result.status).json(result.body);
    broadcast(event, payload(result));
    return res.status(status).json(result);
  };
}
const failure = (status, message) => ({ status, body: { error: message } });

function ensureSchema() {
  if (db.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'task_custom_values' AND type = 'table'").get()) return;
  writeTransaction(() => db.exec(`
    CREATE TABLE IF NOT EXISTS task_custom_fields (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL COLLATE NOCASE UNIQUE,
      type TEXT NOT NULL CHECK(type IN ('text','number','date','checkbox','select')),
      options_json TEXT NOT NULL DEFAULT '[]',
      archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0,1))
    );
    CREATE TABLE IF NOT EXISTS task_custom_values (
      task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      field_id TEXT NOT NULL REFERENCES task_custom_fields(id) ON DELETE CASCADE,
      value_json TEXT NOT NULL,
      PRIMARY KEY (task_id, field_id)
    );
  `));
}

r.use((_req, res, next) => {
  if (!workspacePlan().capabilities.custom_task_fields) {
    return res.status(planError.status).json(planError.body);
  }
  ensureSchema();
  next();
});

function definition({ options_json, archived, ...row }) {
  return { ...row, options: JSON.parse(options_json), archived: !!archived };
}

function cleanDefinition(body, old) {
  const name = typeof body.name === 'string' ? body.name.trim() : (body.name === undefined ? old?.name : null);
  if (!name || name.length > 80 || /[\r\n]/.test(name)) return { error: 'Choose a field name of up to 80 characters.' };
  const type = old?.type ?? body.type;
  if (!types.includes(type) || (old && 'type' in body && body.type !== type)) return { error: 'Choose a supported field type. Existing field types cannot change.' };
  const archived = body.archived ?? old?.archived ?? false;
  if (typeof archived !== 'boolean') return { error: 'Archived must be true or false.' };
  let options = body.options ?? old?.options ?? [];
  if (!Array.isArray(options) || options.length > 100 || options.some(option =>
    typeof option !== 'string' || !option.trim() || option.trim().length > 80 || /[\r\n]/.test(option))) {
    return { error: 'Use up to 100 single-line options of up to 80 characters.' };
  }
  options = options.map(option => option.trim());
  if (new Set(options.map(option => option.toLowerCase())).size !== options.length ||
      (type === 'select' ? options.length === 0 : options.length !== 0)) {
    return { error: 'Pick lists need distinct options. Other field types do not use options.' };
  }
  if (old?.options.some(option => !options.includes(option))) return { error: 'Keep existing options so previously saved values remain valid. You can add options or reorder them.' };
  return { name, type, archived, options };
}

const listDefinitions = () => db.prepare('SELECT * FROM task_custom_fields ORDER BY archived, name COLLATE NOCASE, id').all().map(definition);
const getDefinition = (id) => db.prepare('SELECT * FROM task_custom_fields WHERE id = ?').get(id);

r.get('/definitions', (_req, res) => res.json(listDefinitions()));
r.post('/definitions', admin, write(req => {
  const d = cleanDefinition(req.body || {});
  if (d.error) return failure(400, d.error);
  const id = randomUUID();
  if (db.prepare('SELECT id FROM task_custom_fields WHERE name = ?').get(d.name)) return failure(409, 'A field with that name already exists.');
  db.prepare('INSERT INTO task_custom_fields (id,name,type,options_json,archived) VALUES (?,?,?,?,?)').run(id, d.name, d.type, JSON.stringify(d.options), +d.archived);
  return { id, ...d };
}, { status: 201, event: 'task-fields:definitions' }));

r.patch('/definitions/:fieldId', admin, write(req => {
  const row = getDefinition(req.params.fieldId);
  if (!row) return failure(404, 'Field not found.');
  const d = cleanDefinition(req.body || {}, definition(row));
  if (d.error) return failure(400, d.error);
  if (db.prepare('SELECT id FROM task_custom_fields WHERE name = ? AND id <> ?').get(d.name, row.id)) return failure(409, 'A field with that name already exists.');
  db.prepare('UPDATE task_custom_fields SET name = ?, options_json = ?, archived = ? WHERE id = ?').run(d.name, JSON.stringify(d.options), +d.archived, row.id);
  return { id: row.id, ...d };
}, { event: 'task-fields:definitions' }));

function taskWithAccess(req) {
  const id = positiveId(req.params.taskId);
  if (id === null) return null;
  const task = db.prepare(`SELECT id, creator_id, archived_at, EXISTS (
    SELECT 1 FROM task_assignees WHERE task_id = tasks.id AND user_id = ?
  ) assigned FROM tasks WHERE id = ?`).get(req.user.id, id);
  if (!task || !canSeeTask(task.id, req.user.id)) return null;
  return { ...task, canEdit: !task.archived_at && (task.assigned || task.creator_id === req.user.id || ['admin', 'manager'].includes(req.user.role)) };
}

r.get('/tasks/:taskId', (req, res) => {
  const task = taskWithAccess(req);
  if (!task) return error(res, 404, 'Task not found.');
  res.json({
    can_edit: !!task.canEdit,
    definitions: listDefinitions(),
    values: Object.fromEntries(db.prepare('SELECT field_id, value_json FROM task_custom_values WHERE task_id = ?').all(task.id).map(row => [row.field_id, JSON.parse(row.value_json)])),
  });
});

function validValue(value, field) {
  if (value === null) return true; // Clearing is distinct from saving 0 or false.
  switch (field.type) {
    case 'text': return typeof value === 'string' && value.length <= 2000;
    case 'number': return typeof value === 'number' && Number.isFinite(value);
    case 'checkbox': return typeof value === 'boolean';
    case 'date': return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
      !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
    case 'select': return field.options.includes(value);
    default: return false;
  }
}

r.put('/tasks/:taskId/:fieldId', write(req => {
  const task = taskWithAccess(req);
  if (!task) return failure(404, 'Task not found.');
  if (!task.canEdit) return failure(403, 'Only the task creator, an assignee, a manager or an admin can edit these fields on an active task.');
  const row = getDefinition(req.params.fieldId);
  if (!row) return failure(404, 'Field not found.');
  if (row.archived) return failure(409, 'This field is archived. Restore it before changing task values.');
  const value = req.body?.value;
  if (!validValue(value, definition(row))) return failure(400, 'That value does not match the field type or options.');
  if (value === null) db.prepare('DELETE FROM task_custom_values WHERE task_id = ? AND field_id = ?').run(task.id, row.id);
  else db.prepare(`INSERT INTO task_custom_values (task_id,field_id,value_json) VALUES (?,?,?)
    ON CONFLICT(task_id, field_id) DO UPDATE SET value_json = excluded.value_json`).run(task.id, row.id, JSON.stringify(value));
  return { id: row.id, task_id: task.id, value };
}, { event: 'task-fields:values', payload: result => ({ id: result.task_id }) }));

export default r;
