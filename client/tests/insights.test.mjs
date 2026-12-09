import test from 'node:test';
import assert from 'node:assert/strict';
import { computeInsights, highlights } from '../src/insights.js';

const NOW = Date.parse('2026-12-09T12:00:00Z');
const at = (daysAgo) => new Date(NOW - daysAgo * 86400e3).toISOString();
const date = (daysAgo) => at(daysAgo).slice(0, 10);

test('on-time rate, time to finish, flow and stuck work are worked out from tasks', () => {
  const tasks = [
    { id: 1, status: 'done', created_at: at(20), completed_at: at(10), due_date: date(8), assignee_ids: [1] },   // on time, 10 days
    { id: 2, status: 'done', created_at: at(12), completed_at: at(4), due_date: date(6), assignee_ids: [1] },    // late, 8 days
    { id: 3, status: 'done', created_at: at(50), completed_at: at(40), due_date: date(30), assignee_ids: [2] },  // previous window
    { id: 4, status: 'in_progress', created_at: at(30), updated_at: at(12), assignee_ids: [2] },                 // stuck
    { id: 5, status: 'todo', created_at: at(3), due_date: date(1), assignee_ids: [1], priority: 'urgent' },      // overdue
    { id: 6, status: 'todo', created_at: at(2), due_date: date(-3), assignee_ids: [1], priority: 'high' },       // due this week
  ];
  const x = computeInsights(tasks, NOW);
  assert.equal(x.done30, 2);
  assert.equal(x.donePrev, 1);
  assert.equal(x.onTime.rate, 50);
  assert.equal(x.onTimePrev.rate, 100);
  assert.equal(x.cycle, 9);
  assert.equal(x.overdue.length, 1);
  assert.equal(x.dueWeek.length, 1);
  assert.deepEqual(x.stuck.map((t) => t.id), [4]);
  assert.equal(x.team.find((p) => p.id === 1).open, 2);
  assert.equal(x.priorities.urgent, 1);
  const notes = highlights(x, { 1: { name: 'Asha Rao' }, 2: { name: 'Ravi K' } });
  assert.ok(notes.some(([tone, text]) => tone === 'warn' && /slipped from 100% to 50%/.test(text)));
  assert.ok(notes.some(([, text]) => /in progress or review for over a week/.test(text)));
});

test('an empty workspace gets a gentle note instead of numbers', () => {
  const x = computeInsights([], NOW);
  assert.equal(x.done30, 0);
  assert.match(highlights(x, {})[0][1], /Finish a few tasks/);
});
