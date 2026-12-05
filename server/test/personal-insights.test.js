import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

test('private Personal insights count real task deadlines and clipped logs for entitled owners only', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'agram-personal-insights-'));
  const port = 27100 + Math.floor(Math.random() * 1000);
  const base = `http://127.0.0.1:${port}`;
  const env = { ...process.env, QC_DATA_DIR: dir, PORT: String(port), QC_VERIFY_EMAIL: 'off',
    QC_PUSH: 'off', QC_DIGEST: 'off', QC_BACKUPS: 'off', QC_MAIL_TEST_LOG: join(dir, 'outbox') };
  const app = spawn(process.execPath, ['--no-warnings', 'src/index.js'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = '';
  app.stderr.on('data', x => { stderr += x; });
  app.stdout.resume();
  let sql, accounts;
  t.after(async () => {
    sql?.close();
    accounts?.close();
    if (app.exitCode == null && app.signalCode == null) {
      await new Promise(resolve => { app.once('exit', resolve); app.kill(); });
    }
    rmSync(dir, { recursive: true, force: true });
  });
  let up = false;
  for (let i = 0; i < 75; i++) {
    if (app.exitCode != null) break;
    try { if ((await fetch(base + '/api/health')).ok) { up = true; break; } } catch { /* initializing */ }
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.ok(up, 'server starts: ' + stderr);
  const req = async (method, path, token, team, body, status = 200) => {
    const res = await fetch(base + '/api' + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }),
        ...(team && { 'X-Team': String(team.id || team) }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await res.text();
    if (path.startsWith('/personal-insights') && token && team && res.status === 200) assert.equal(res.headers.get('cache-control'), 'private, no-store');
    assert.equal(res.status, status, `${method} ${path}: ${text}`);
    return res.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text;
  };
  const register = (name, code) => req('POST', '/auth/register', null, null, {
    name, email: `${name}@example.test`, password: 'lantern blossom cedar', ...(code && { invite_code: code }),
  }, 201);
  const workspace = async (token, name) => (await req('POST', '/teams', token, null, { name }, 201)).team;
  const op = (...args) => JSON.parse(execFileSync(process.execPath, ['--no-warnings', 'src/plan-operator.js', ...args], { env, encoding: 'utf8' }));
  const owner = await register('insights-owner');
  const stranger = await register('insights-stranger');
  const org = await workspace(owner.token, 'Actual organization');
  const timezone = 'Asia/Kolkata';
  const { team: personal } = await req('POST', '/teams/personal', owner.token, null, { timezone }, 201);
  const { team: other } = await req('POST', '/teams/personal', stranger.token, null, { timezone }, 201);
  const read = (who, team, query = '', status = 200) => req('GET', '/personal-insights' + query, who.token, team, undefined, status);
  const task = (team, data) => req('POST', '/tasks', owner.token, team, data, 201);

  assert.equal((await read(owner, personal, '', 403)).reason, 'plan_required');
  assert.equal((await read(stranger, personal, '', 403)).reason, 'not_member');
  op('personal', String(owner.user.id), 'personal');
  op('workspace', org.uid, 'business');
  assert.equal((await read(owner, org, '', 403)).reason, 'personal_space_required');
  assert.equal((await read(stranger, other, '', 403)).reason, 'plan_required');
  await read(owner, personal, '?days=365', 400);
  await read(owner, personal, '?days=7&days=30', 400);
  await read(owner, personal, '?days=7&user_id=100', 400);
  const empty = await read(owner, personal);
  assert.equal(empty.completed, 0);
  assert.equal(empty.tracked_seconds, 0);
  assert.deepEqual(empty.upcoming_tasks, []);
  const day = 86400000;
  const ms = Date.parse(empty.window.through + 'T00:00:00+05:30');
  const date = (offset) => new Date(ms + (offset * day) + 330 * 60000).toISOString().slice(0, 10);
  const from = Date.parse(empty.window.from + 'T00:00:00+05:30');
  assert.equal(empty.window.timezone, timezone);
  assert.equal(empty.window.from, date(-6));
  assert.equal(empty.deadlines.through, date(6));
  await task(org, { title: 'Company-only overdue', due_date: date(-9) });
  const dueNow = await task(personal, { title: 'Due today', due_date: date(0) });
  await task(personal, { title: 'In horizon', due_date: date(6) });
  await task(personal, { title: 'After horizon', due_date: date(7) });
  await task(personal, { title: 'No date' });
  for (let i = 1; i <= 7; i++) await task(personal, { title: 'Old task ' + i, due_date: date(-i) });
  await task(personal, { title: 'Subtask', parent_id: dueNow.id, due_date: date(-1) });
  await task(personal, { title: 'Done recently', status: 'done', due_date: date(-1) });
  const doneEarlier = await task(personal, { title: 'Done 10 days ago', status: 'done' });
  const archived = await task(personal, { title: 'Archived overdue', due_date: date(-1) });
  const project = await req('POST', '/projects', owner.token, personal, { name: 'Archived project' }, 201);
  await task(personal, { title: 'Task in archived project', project_id: project.id, due_date: date(-2) });
  await req('POST', '/tasks/' + dueNow.id + '/time', owner.token, personal, { minutes: 40 }, 201);

  sql = new DatabaseSync(join(dir, 'teams', personal.id + '.db'));
  sql.exec('PRAGMA busy_timeout=5000');
  const iso = (n) => new Date(n).toISOString();
  sql.prepare('UPDATE tasks SET completed_at = ? WHERE id = ?').run(iso(ms - 10 * day), doneEarlier.id);
  sql.prepare('UPDATE tasks SET archived_at = ? WHERE id = ?').run(new Date().toISOString(), archived.id);
  sql.prepare('UPDATE projects SET archived = 1 WHERE id = ?').run(project.id);
  const insert = sql.prepare('INSERT INTO time_entries (task_id,user_id,started_at,ended_at,note) VALUES (?,?,?,?,?)');
  insert.run(dueNow.id, owner.user.id, iso(from - 30 * 60000), iso(from + 30 * 60000), 'not in report');
  insert.run(dueNow.id, owner.user.id, iso(from - 8 * day), iso(from - 8 * day + 600000), 'older');
  insert.run(dueNow.id, owner.user.id, iso(from + day), null, 'running');

  const week = await read(owner, personal, '?days=7');
  assert.equal(week.completed, 1);
  assert.equal(week.overdue, 7);
  assert.equal(week.overdue_tasks.length, 5);
  assert.equal(week.overdue_tasks[0].title, 'Old task 7');
  assert.equal(week.due_next_7, 2);
  assert.deepEqual(week.upcoming_tasks.map((t) => t.title), ['Due today', 'In horizon']);
  // The real 40-minute log could cross the start of today, but not the start of this week.
  assert.equal(week.tracked_seconds, 4200);
  assert.equal(week.logged_sessions, 2);
  assert.doesNotMatch(JSON.stringify(week), /Company-only|Archived overdue|Archived project|not in report|running/);
  const month = await read(owner, personal, '?days=30');
  assert.equal(month.completed, 2);
  assert.equal(month.tracked_seconds, 6600);
  assert.equal(month.logged_sessions, 3);

  const asOf = Date.now();
  const scheduled = (startOffset, dueOffset) => {
    const wall = (hours) => iso(asOf + (hours * 60 + 330) * 60000);
    return { start_date: wall(startOffset).slice(0, 10), start_time: wall(startOffset).slice(11, 16),
      due_date: wall(dueOffset).slice(0, 10), due_time: wall(dueOffset).slice(11, 16) };
  };
  const risky = await task(personal, { title: 'Late plan without effort estimate', ...scheduled(-8, 1), checklist: ['Open one', 'Open two'] });
  const ahead = await task(personal, { title: 'Due soon with progress', ...scheduled(-8, 1), estimate_hours: 0 });
  await req('PATCH', '/tasks/' + ahead.id, owner.token, personal, { progress: 100 });
  const todayOverdue = await task(personal, { title: 'Timed deadline has passed', ...scheduled(-8, -1), estimate_hours: 0 });
  const watch = await task(personal, { title: 'Watch plan', ...scheduled(-2, 6), estimate_hours: 0 });
  sql.prepare("UPDATE tasks SET start_date = ?, start_time = '23:00' WHERE id = ?")
    .run(date(8), dueNow.id);
  const invalid = await task(personal, { title: 'Unusable future schedule', due_date: date(6), estimate_hours: 0 });
  sql.prepare("UPDATE tasks SET start_date = ?, start_time = '23:00' WHERE id = ?")
    .run(date(7), invalid.id);
  const report = (await read(owner, personal)).schedule_risk;
  assert.ok(report.counts.open > 8);
  assert.equal(report.counts.open,
    report.counts.overdue + report.counts.at_risk + report.counts.watch + report.counts.on_track + report.counts.needs_dates);
  assert.equal(report.counts.missing_due_date, 1);
  assert.equal(report.counts.invalid_schedule, 2);
  assert.ok(report.counts.missing_estimate > 1);
  const risk = report.at_risk_tasks.find((row) => row.id === risky.id);
  assert.ok(risk.score > 87 && risk.score < 91);
  assert.equal(risk.level, 'critical');
  assert.equal(risk.progress_pct, 0);
  assert.equal(risk.progress_source, 'checklist');
  assert.equal(risk.missing_estimate, true);
  assert.equal(risk.uses_creation_time, false);
  assert.ok(report.counts.watch >= 1);
  assert.ok(report.counts.on_track >= 1);
  assert.ok(report.counts.overdue >= 8);
  assert.ok(report.overdue_tasks.every((row) => row.id !== risky.id));
  assert.equal(report.overdue_tasks.length, 5);
  assert.equal(report.gap_tasks.length, 5);
  assert.ok(report.gap_tasks.some((row) => row.id === invalid.id && row.invalid_schedule));
  assert.ok(!report.gap_tasks.some((row) => [ahead.id, watch.id, todayOverdue.id].includes(row.id)));
  assert.doesNotMatch(JSON.stringify(report), /Archived|Company-only|Open one|Open two/);

  op('personal', String(owner.user.id), 'free');
  assert.equal((await read(owner, personal, '', 403)).reason, 'plan_required');
  assert.ok((await req('GET', '/dashboard', owner.token, personal)).byStatus);
  accounts = new DatabaseSync(join(dir, 'accounts.db'));
  accounts.exec('PRAGMA busy_timeout=5000');
  const student = accounts.prepare(`INSERT OR REPLACE INTO student_verifications
    (user_id,status,verified_until,submitted_at) VALUES (?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))`);
  student.run(owner.user.id, 'pending', '2099-01-01T00:00:00Z');
  assert.equal((await read(owner, personal, '', 403)).reason, 'plan_required');
  student.run(owner.user.id, 'approved', '2099-01-01T00:00:00Z');
  assert.equal((await read(owner, personal)).tracked_seconds, 4200);
  assert.equal((await read(owner, org, '', 403)).reason, 'personal_space_required');
  student.run(owner.user.id, 'approved', '2000-01-01T00:00:00Z');
  assert.equal((await read(owner, personal, '', 403)).reason, 'plan_required');
});
