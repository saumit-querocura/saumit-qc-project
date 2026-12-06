import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

test('notebook checkpoints follow the effective plan, access and page version', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'agram-plans-'));
  const port = 13500 + Math.floor(Math.random() * 1500);
  const base = `http://127.0.0.1:${port}`;
  const env = { ...process.env, QC_DATA_DIR: dir, PORT: String(port), QC_VERIFY_EMAIL: 'off',
    QC_PUSH: 'off', QC_DIGEST: 'off', QC_BACKUPS: 'off', QC_MAIL_TEST_LOG: join(dir, 'outbox') };
  const app = spawn(process.execPath, ['--no-warnings', 'src/index.js'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = '';
  app.stderr.on('data', x => { stderr += x; });
  app.stdout.resume();
  let sql, accounts, ws;
  t.after(async () => {
    if (ws) ws.close();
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
    assert.equal(res.status, status, `${method} ${path}: ${text}`);
    return res.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text;
  };
  const register = (name, code) => req('POST', '/auth/register', null, null, {
    name, email: `${name}@example.test`, password: 'lantern blossom cedar', ...(code && { invite_code: code }),
  }, 201);
  const workspace = async (token, name) => (await req('POST', '/teams', token, null, { name }, 201)).team;
  const op = (...args) => JSON.parse(execFileSync(process.execPath, ['--no-warnings', 'src/plan-operator.js', ...args], { env, encoding: 'utf8' }));

  const owner = await register('NotebookOwner');
  const outsider = await register('NotebookOutsider');
  const home = (await req('POST', '/teams/personal', owner.token, null, {timezone:'UTC'},201)).team;
  const a = await workspace(owner.token, 'Notes A');
  const b = await workspace(owner.token, 'Notes B');
  const boot = await req('GET', '/bootstrap', owner.token, a);
  await req('POST', '/teams/join', outsider.token, null, {code:boot.team.invite_code});
  const make = async (team, visibility='private') => {
    const data = await req('POST', '/notebooks', owner.token, team,
      {title:'Notebook fixture',visibility,team_role:'view',first_page:{title:'Prepared note',
        content:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'Initial draft'}]}]}}},201);
    return '/pages/' + data.first_page_id;
  };
  const p = await make(home), teamPage = await make(a,'team'), legacy = await make(b);
  const read = (path,team,token=owner.token) => req('GET',path,token,team);
  const snap = (path,team,version,status,token=owner.token) => req('POST',path+'/versions',token,team,{base_version:version},status);
  const version = (await read(p,home)).version;
  assert.deepEqual(await read(p+'/history-options',home),{checkpoints:false,limit:60});
  await snap(p,home,version,403);
  op('personal',String(owner.user.id),'personal');
  assert.deepEqual(await read(p+'/history-options',home),{checkpoints:true,limit:120});
  assert.equal((await read(legacy+'/history-options',b)).checkpoints,false,'personal plan does not upgrade a team');
  await snap(p,home,version-1,409);
  sql = new DatabaseSync(join(dir,'teams',home.id+'.db'));
  sql.exec('PRAGMA busy_timeout=5000');
  sql.prepare(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<60)
    INSERT INTO notebook_page_versions (page_id,title,content,user_id)
    SELECT id,'Earlier version ' || i,content,updated_by FROM notebook_pages CROSS JOIN n WHERE id=?`)
    .run(Number(p.split('/').at(-1)));
  const first = await snap(p,home,version,201);
  assert.deepEqual(await snap(p,home,version,200),{id:first.id,reused:true});
  assert.equal((await read(p+'/versions',home)).length,61,'premium retains more than the free history');
  const newer = await req('PATCH',p,owner.token,home,{title:'Revised note',base_version:version});
  await req('POST',p+'/versions/'+first.id+'/restore',owner.token,home,{base_version:version},409);
  const restored = await req('POST',p+'/versions/'+first.id+'/restore',owner.token,home,{base_version:newer.version});
  assert.equal(restored.title,'Prepared note');
  assert.ok((await read(p+'/versions',home)).some(v=>v.title==='Revised note'),'restore is reversible');
  op('personal',String(owner.user.id),'free');
  await snap(p,home,restored.version,403);
  assert.ok((await read(p+'/versions',home)).some(v=>v.id===first.id),'downgrade does not remove existing snapshots');

  accounts = new DatabaseSync(join(dir,'accounts.db'));
  accounts.exec('PRAGMA busy_timeout=5000');
  accounts.prepare("INSERT INTO student_verifications (user_id,status,verified_until,submitted_at) VALUES (?,'approved',?,?)")
    .run(owner.user.id,'2099-01-01T00:00:00Z',new Date().toISOString());
  assert.deepEqual(await read(p+'/history-options',home),{checkpoints:true,limit:120});

  op('workspace',a.uid,'teams');
  assert.equal((await read(teamPage+'/history-options',a)).limit,120);
  op('workspace',a.uid,'teams-pro');
  assert.equal((await read(teamPage+'/history-options',a)).limit,180);
  assert.equal((await read(teamPage+'/history-options',a,outsider.token)).checkpoints,false);
  await snap(teamPage,a,(await read(teamPage,a)).version,403,outsider.token);
  const privateTeam = await make(a);
  await req('GET',privateTeam+'/history-options',outsider.token,a,undefined,404);
  await req('GET',p+'/history-options',outsider.token,home,undefined,403);
});
