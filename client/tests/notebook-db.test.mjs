import { test } from 'node:test';
import assert from 'node:assert/strict';
import { viewRows, groupRows, defaultsFor, moveValue, matches, summarise, monthGrid, textOf, compare } from '../src/notebook-db.js';

const schema = { props: [
  { id: 'status', name: 'Status', type: 'status', options: [{ id: 'todo', name: 'Not started', color: 'grey' }, { id: 'doing', name: 'In progress', color: 'blue' }, { id: 'done', name: 'Done', color: 'green' }] },
  { id: 'pts', name: 'Points', type: 'number' },
  { id: 'tags', name: 'Tags', type: 'multi_select', options: [{ id: 'a', name: 'Alpha' }, { id: 'b', name: 'Beta' }] },
  { id: 'owner', name: 'Owner', type: 'person' },
  { id: 'due', name: 'Due', type: 'date' },
  { id: 'ok', name: 'Approved', type: 'checkbox' },
], views: [] };
const rows = [
  { id: 1, position: 1, title: 'Write copy', props: { status: 'doing', pts: 3, tags: ['a'], owner: [7], due: '2026-12-15' } },
  { id: 2, position: 2, title: 'Ship it', props: { status: 'done', pts: 8, tags: ['a', 'b'], ok: true } },
  { id: 3, position: 3, title: 'Plan', props: { pts: 1, due: '2026-12-30' } },
];
const now = new Date(2026, 11, 14);

test('filters: all or any, and "me" means whoever is looking', () => {
  const v = (filters, mode) => viewRows(rows, { filters, filter_mode: mode }, schema, { me: 7, now }).map((r) => r.id);
  assert.deepEqual(v([{ prop: 'status', op: 'is', value: 'done' }]), [2]);
  assert.deepEqual(v([{ prop: 'tags', op: 'contains', value: 'a' }, { prop: 'pts', op: 'gt', value: '2' }]), [1, 2]);
  assert.deepEqual(v([{ prop: 'status', op: 'is', value: 'done' }, { prop: 'owner', op: 'contains', value: 'me' }], 'or'), [1, 2]);
  assert.deepEqual(v([{ prop: 'status', op: 'empty' }]), [3]);
  assert.deepEqual(v([{ prop: 'ok', op: 'checked' }]), [2]);
  assert.deepEqual(v([{ prop: 'due', op: 'this_week' }]), [1]);
  assert.deepEqual(v([{ prop: 'due', op: 'after', value: '2026-12-20' }]), [3]);
  assert.deepEqual(v([{ prop: 'title', op: 'contains', value: 'SHIP' }]), [2]);
  assert.deepEqual(v([{ prop: 'gone', op: 'is', value: 'x' }]), [1, 2, 3], 'a rule for a deleted property is ignored');
  assert.ok(!matches(rows[2], { prop: 'pts', op: 'lt', value: '1' }, schema));
});

test('search and sorts; empty values go last', () => {
  assert.deepEqual(viewRows(rows, {}, schema, { search: 'beta' }).map((r) => r.id), [2]);
  assert.deepEqual(viewRows(rows, { sorts: [{ prop: 'pts', dir: 'desc' }] }, schema).map((r) => r.id), [2, 1, 3]);
  assert.deepEqual(viewRows(rows, { sorts: [{ prop: 'status', dir: 'asc' }] }, schema).map((r) => r.id), [1, 2, 3]);
  assert.deepEqual(viewRows(rows, { sorts: [{ prop: 'due', dir: 'asc' }] }, schema).map((r) => r.id), [1, 3, 2]);
  assert.equal(compare(rows[0], rows[1], { type: 'title', id: 'title' }), 1);
});

test('groups follow option order and include a "No" group; multi-values show in each group', () => {
  const g = groupRows(rows, schema.props[0]);
  assert.deepEqual(g.map((x) => [x.key, x.rows.map((r) => r.id)]), [['', [3]], ['todo', []], ['doing', [1]], ['done', [2]]]);
  const t = groupRows(rows, schema.props[2]);
  assert.deepEqual(t.find((x) => x.key === 'a').rows.map((r) => r.id), [1, 2]);
  assert.deepEqual(groupRows(rows, schema.props[5]).map((x) => x.rows.length), [1, 2]);
});

test('a new row matches the view and group it was added in', () => {
  const view = { filters: [{ prop: 'owner', op: 'contains', value: 'me' }, { prop: 'tags', op: 'contains', value: 'b' }] };
  assert.deepEqual(defaultsFor(view, schema, { prop: schema.props[0], key: 'doing' }, 7), { owner: [7], tags: ['b'], status: 'doing' });
  assert.deepEqual(defaultsFor({}, schema, { prop: schema.props[0], key: '' }, 7), {});
});

test('dragging between groups swaps only that value', () => {
  assert.deepEqual(moveValue(rows[1], schema.props[2], 'a', 'b'), ['b']);
  assert.deepEqual(moveValue(rows[0], schema.props[2], 'a', ''), []);
  assert.equal(moveValue(rows[0], schema.props[0], 'doing', 'done'), 'done');
  assert.equal(moveValue(rows[0], schema.props[0], 'doing', ''), null);
  assert.deepEqual(moveValue(rows[0], schema.props[3], '7', '9'), [9]);
});

test('summaries, text and calendar weeks', () => {
  assert.equal(summarise(rows, schema.props[1], 'sum'), '12');
  assert.equal(summarise(rows, schema.props[1], 'avg'), '4');
  assert.equal(summarise(rows, schema.props[0], 'percent_filled'), '67%');
  assert.equal(textOf(rows[1], schema.props[2]), 'Alpha, Beta');
  const weeks = monthGrid(2026, 11);
  assert.equal(weeks[0][0].getDay(), 1, 'weeks start on Monday');
  assert.ok(weeks.every((w) => w.length === 7));
  assert.ok(weeks.flat().some((d) => d.getMonth() === 11 && d.getDate() === 31));
});

test('a filter without a value yet hides nothing; an empty "No" group is left out', () => {
  assert.equal(viewRows(rows, { filters: [{ prop: 'status', op: 'is' }] }, schema).length, 3);
  assert.deepEqual(groupRows(rows.slice(0, 2), schema.props[0]).map((g) => g.key), ['todo', 'doing', 'done']);
});
