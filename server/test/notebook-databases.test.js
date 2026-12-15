import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('notebook databases: schema, rows, property values, views and access', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'agram-nbdb-'));
  const port = 15000 + Math.floor(Math.random() * 1500);
  const base = `http://127.0.0.1:${port}`;
  const env = { ...process.env, QC_DATA_DIR: dir, PORT: String(port), QC_VERIFY_EMAIL: 'off',
    QC_PUSH: 'off', QC_DIGEST: 'off', QC_BACKUPS: 'off', QC_MAIL_TEST_LOG: join(dir, 'outbox') };
  const app = spawn(process.execPath, ['--no-warnings', 'src/index.js'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = '';
  app.stderr.on('data', x => { stderr += x; });
  app.stdout.resume();
  t.after(async () => {
    if (app.exitCode == null && app.signalCode == null) await new Promise(resolve => { app.once('exit', resolve); app.kill(); });
    rmSync(dir, { recursive: true, force: true });
  });
  let up = false;
  for (let i = 0; i < 75; i++) {
    if (app.exitCode != null) break;
    try { if ((await fetch(base + '/api/health')).ok) { up = true; break; } } catch { /* starting */ }
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.ok(up, 'server starts: ' + stderr);
  const req = async (method, path, token, team, body, status = 200) => {
    const res = await fetch(base + '/api' + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }), ...(team && { 'X-Team': String(team.id) }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await res.text();
    assert.equal(res.status, status, `${method} ${path}: ${text}`);
    return res.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text;
  };
  const register = name => req('POST', '/auth/register', null, null, { name, email: `${name}@example.test`, password: 'lantern blossom cedar' }, 201);
  const owner = await register('DbOwner');
  const reader = await register('DbReader');
  const team = (await req('POST', '/teams', owner.token, null, { name: 'Db team' }, 201)).team;
  const boot = await req('GET', '/bootstrap', owner.token, team);
  await req('POST', '/teams/join', reader.token, null, { code: boot.team.invite_code });

  const nb = await req('POST', '/notebooks', owner.token, team, { title: 'Projects', visibility: 'team', team_role: 'view' }, 201);
  const nbId = nb.id || nb.notebook?.id;

  // A new database starts with the default properties and a table and board view, plus starter rows
  const made = await req('POST', `/notebooks/${nbId}/pages`, owner.token, team, {
    kind: 'database', title: 'Launch plan', rows: [{ title: 'Write copy', props: { status: 'doing', tags: ['nope'] } }, { title: 'Ship it' }],
  }, 201);
  const dbId = made.id;
  let page = await req('GET', `/pages/${dbId}`, owner.token, team);
  assert.equal(page.kind, 'database');
  assert.deepEqual(page.schema.props.map(p => p.type), ['status', 'person', 'date', 'multi_select']);
  assert.deepEqual(page.schema.views.map(v => v.type), ['table', 'board']);
  assert.deepEqual(page.rows.map(r => r.title), ['Write copy', 'Ship it']);
  assert.deepEqual(page.rows[0].props, { status: 'doing' }, 'unknown options are dropped');

  // Rows are pages: they live under the database and are listed in the notebook with row_of set
  const tree = await req('GET', `/notebooks/${nbId}`, owner.token, team);
  const rowsInTree = (tree.pages || []).filter(p => p.row_of === dbId);
  assert.equal(rowsInTree.length, 2);

  // Add a row after the first one, then set values of every kind
  const row = await req('POST', `/pages/${dbId}/rows`, owner.token, team, { title: 'Review', after_id: page.rows[0].id }, 201);
  page = await req('GET', `/pages/${dbId}`, owner.token, team);
  assert.deepEqual(page.rows.map(r => r.title), ['Write copy', 'Review', 'Ship it']);

  // A schema change: new properties of several types and a saved filter
  const schema = structuredClone(page.schema);
  schema.props.push(
    { id: 'pts', name: 'Points', type: 'number' },
    { id: 'link', name: 'Link', type: 'url' },
    { id: 'ok', name: 'Approved', type: 'checkbox' },
    { id: 'made', name: 'Created', type: 'created_time' },
    { id: 'bad', name: 'Weird', type: 'teleport' },
  );
  schema.props.find(p => p.id === 'tags').options = [{ id: 'web', name: 'Website', color: 'blue' }, { id: 'web', name: 'Dup', color: 'rainbow' }];
  schema.views[0].filters = [{ prop: 'status', op: 'is', value: 'doing' }, { prop: 'missing', op: 'is', value: 'x' }];
  schema.views[0].sorts = [{ prop: 'pts', dir: 'desc' }];
  schema.views.push({ id: 'cal', type: 'calendar', date_prop: 'due' }, { type: 'spreadsheet' });
  const saved = await req('PATCH', `/pages/${dbId}`, owner.token, team, { schema, base_version: page.version });
  assert.equal(saved.schema.props.find(p => p.id === 'bad').type, 'text', 'unknown types become text');
  const tags = saved.schema.props.find(p => p.id === 'tags');
  assert.equal(new Set(tags.options.map(o => o.id)).size, 2, 'option ids stay unique');
  assert.equal(tags.options[1].color, 'grey');
  assert.deepEqual(saved.schema.views[0].filters, [{ prop: 'status', op: 'is', value: 'doing' }]);
  assert.deepEqual(saved.schema.views.map(v => v.type), ['table', 'board', 'calendar', 'table']);

  const rowPage = await req('GET', `/pages/${row.id}`, owner.token, team);
  assert.equal(rowPage.row_of, dbId);
  assert.equal(rowPage.database.id, dbId);
  assert.equal(rowPage.database.schema.props.length, 9);
  const set = await req('PATCH', `/pages/${row.id}`, owner.token, team, {
    base_version: rowPage.version,
    props: { status: 'done', pts: '8', link: 'agram.app', ok: 1, owner: [owner.user.id, 99999], due: '2026-12-20', tags: ['web', 'zzz'], made: 'hacked' },
  });
  assert.deepEqual(set.props, { status: 'done', pts: 8, link: 'https://agram.app', ok: true, owner: [owner.user.id], due: '2026-12-20', tags: ['web'] });
  // Values merge: sending one property keeps the others; clearing removes it
  const merged = await req('PATCH', `/pages/${row.id}`, owner.token, team, { base_version: set.version, props: { pts: null, due: 'tomorrow' } });
  assert.equal(merged.props.pts, undefined);
  assert.equal(merged.props.due, undefined, 'a bad date is cleared');
  assert.equal(merged.props.status, 'done');

  // Property values are searchable text
  const found = await req('GET', '/search/all?q=Website', owner.token, team);
  assert.ok(JSON.stringify(found).includes('Review'), 'a row is found by its tag name');

  // Only databases take schemas; only rows take values
  await req('PATCH', `/pages/${row.id}`, owner.token, team, { schema, base_version: merged.version }, 400);
  await req('PATCH', `/pages/${dbId}`, owner.token, team, { props: { pts: 1 }, base_version: saved.version }, 400);
  await req('POST', `/pages/${row.id}/rows`, owner.token, team, { title: 'x' }, 400);
  await req('PATCH', `/pages/${dbId}`, owner.token, team, { schema: { props: Array.from({ length: 40 }, (_, i) => ({ id: 'p' + i, type: 'select', options: Array.from({ length: 100 }, (_, j) => ({ id: 'o' + j, name: 'x'.repeat(60) })) })) }, base_version: saved.version }, 400);

  // Removing a property drops its values from rows
  const fewer = structuredClone(saved.schema);
  fewer.props = fewer.props.filter(p => p.id !== 'status');
  const latest = await req('GET', `/pages/${dbId}`, owner.token, team);
  await req('PATCH', `/pages/${dbId}`, owner.token, team, { schema: fewer, base_version: latest.version });
  const after = await req('PATCH', `/pages/${row.id}`, owner.token, team, { base_version: merged.version, props: { pts: 3 } });
  assert.equal(after.props.status, undefined);
  assert.equal(after.props.pts, 3);

  // Reorder rows
  const order = (await req('GET', `/pages/${dbId}`, owner.token, team)).rows.map(r => r.id).reverse();
  await req('POST', `/pages/${dbId}/rows/order`, owner.token, team, { ids: order });
  assert.deepEqual((await req('GET', `/pages/${dbId}`, owner.token, team)).rows.map(r => r.id), order);

  // A view-only member can read the database but not change it
  const seen = await req('GET', `/pages/${dbId}`, reader.token, team);
  assert.equal(seen.rows.length, 3);
  await req('POST', `/pages/${dbId}/rows`, reader.token, team, { title: 'Sneaky' }, 403);
  await req('PATCH', `/pages/${row.id}`, reader.token, team, { props: { pts: 1 }, base_version: after.version }, 403);
  await req('POST', `/pages/${dbId}/rows/order`, reader.token, team, { ids: order }, 403);

  // [[page]] links: the linked page lists who links to it; a lock hides that
  const linker = await req('POST', `/notebooks/${nbId}/pages`, owner.token, team, { title: 'Weekly notes', content: { type: 'doc', content: [{ type: 'paragraph', content: [
    { type: 'text', text: 'See ' }, { type: 'pageLink', attrs: { id: row.id, title: 'Review' } }, { type: 'pageLink', attrs: { id: 999999 } }] }] } }, 201);
  assert.deepEqual((await req('GET', `/pages/${row.id}`, owner.token, team)).backlinks.map((b) => b.title), ['Weekly notes']);
  const lp = await req('GET', `/pages/${linker.id}`, owner.token, team);
  await req('PATCH', `/pages/${linker.id}`, owner.token, team, { base_version: lp.version, content: { type: 'doc', content: [{ type: 'paragraph' }] } });
  assert.deepEqual((await req('GET', `/pages/${row.id}`, owner.token, team)).backlinks, [], 'removing the link removes the backlink');

  // Duplicating a database copies its rows; deleting it removes them
  const copy = await req('POST', `/pages/${dbId}/duplicate`, owner.token, team, {}, 201);
  const copied = await req('GET', `/pages/${copy.id}`, owner.token, team);
  assert.equal(copied.kind, 'database');
  assert.equal(copied.rows.length, 3);
  assert.ok(copied.rows.every(r => !order.includes(r.id)), 'rows are new pages');
  await req('DELETE', `/pages/${dbId}`, owner.token, team);
  await req('GET', `/pages/${row.id}`, owner.token, team, undefined, 404);
  const left = await req('GET', `/notebooks/${nbId}`, owner.token, team);
  assert.equal(left.pages.filter(p => p.row_of === copy.id).length, 3);
  assert.equal(left.pages.filter(p => p.row_of === dbId).length, 0);
});
