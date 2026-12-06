import test from 'node:test';
import assert from 'node:assert/strict';
import { readQuery, similarTasks } from '../src/smart-find.js';

const users = [{ id: 1, name: 'Priya Sharma', email: 'priya@x.test' }, { id: 3, name: 'Rohan Gupta', email: 'rohan@x.test' }];
const me = users[0];
const today = new Date('2026-12-09T10:00:00'); // Wednesday
const tasks = [
  { id: 1, title: 'Send GST invoice to Kaveri', status: 'todo', priority: 'urgent', due_date: '2026-12-08', assignee_ids: [3] },
  { id: 2, title: 'Review pricing page', status: 'review', priority: 'medium', due_date: '2026-12-09', assignee_ids: [1] },
  { id: 3, title: 'Plan offsite', status: 'todo', priority: 'low', due_date: null, assignee_ids: [] },
  { id: 4, title: 'Fix login bug', status: 'in_progress', priority: 'high', due_date: '2026-12-12', assignee_ids: [3] },
  { id: 5, title: 'Old report', status: 'done', priority: 'medium', due_date: '2026-12-01', assignee_ids: [1] },
];
const ids = (q) => { const r = readQuery(q, { users, me, today }); return r && tasks.filter(r.test).map((t) => t.id); };

test('plain-word searches become filters', () => {
  assert.deepEqual(ids('overdue'), [1]);
  assert.deepEqual(ids("Rohan's tasks"), [1, 4]);
  assert.deepEqual(ids('rohan overdue'), [1]);
  assert.deepEqual(ids('due today'), [2]);
  assert.deepEqual(ids('due this week'), [2, 4]);
  assert.deepEqual(ids('unassigned'), [3]);
  assert.deepEqual(ids('my tasks'), [2, 5]);
  assert.deepEqual(ids('urgent'), [1]);
  assert.deepEqual(ids('no due date'), [3]);
  assert.equal(readQuery("Rohan's overdue tasks", { users, me, today }).label, 'Overdue · Rohan');
});

test('ordinary words stay a text search', () => {
  assert.equal(readQuery('invoice', { users, me, today }), null);
  assert.equal(readQuery('pricing page', { users, me, today }), null);
});

test('a new task that repeats an open one is noticed; done work and loose matches are not', () => {
  assert.deepEqual(similarTasks('Send the GST invoice to Kaveri', tasks).map((t) => t.id), [1]);
  assert.deepEqual(similarTasks('Fix the login bugs', tasks).map((t) => t.id), [4]);
  assert.deepEqual(similarTasks('Old report', tasks), []);
  assert.deepEqual(similarTasks('Send invoice', tasks), []);
  assert.deepEqual(similarTasks('Plan the pricing offsite dinner', tasks), []);
});
