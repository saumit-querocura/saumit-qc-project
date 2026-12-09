import {expect,test} from '@playwright/test';
import {execFileSync,spawn} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const port=20100+Math.floor(Math.random()*1800);
const base='http://127.0.0.1:'+port;
const cwd=fileURLToPath(new URL('../../server/',import.meta.url));
const {version}=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8'));
let dir,env,app;

test.beforeAll(async()=>{
  dir=mkdtempSync(join(tmpdir(),'agram-toolkit-ui-'));
  env={...process.env,QC_DATA_DIR:dir,PORT:String(port),QC_VERIFY_EMAIL:'off',
    QC_MAIL_TEST_LOG:join(dir,'outbox.jsonl'),QC_PUSH:'off',QC_DIGEST:'off',QC_BACKUPS:'off'};
  app=spawn(process.execPath,['src/index.js'],{cwd,env,stdio:['ignore','ignore','inherit']});
  await expect.poll(()=>fetch(base+'/api/health').then(r=>r.ok).catch(()=>false)).toBe(true);
});
test.afterAll(async()=>{
  if(app&&app.exitCode===null&&app.signalCode===null) await new Promise(r=>{app.once('exit',r);app.kill();});
  if(dir)rmSync(dir,{recursive:true,force:true});
});

test('Business workspace exposes real capacity, a status rule, and verified bulk invitation controls',async({page,request})=>{
  await page.setViewportSize({width:1400,height:940});
  const register=await request.post(base+'/api/auth/register',{data:{name:'Toolkit Owner',email:'toolkit-owner@example.test',password:'violet willow copper'}});
  expect(register.status()).toBe(201);
  const {token,user}=await register.json();
  const auth={Authorization:'Bearer '+token};
  const created=await request.post(base+'/api/teams',{headers:auth,data:{name:'Toolkit demo'}});
  expect(created.status()).toBe(201);
  const {team}=await created.json();
  const provision=plan=>execFileSync(process.execPath,['src/plan-operator.js','workspace',team.uid,plan],{cwd,env,stdio:'pipe'});
  provision('business');
  const headers={...auth,'X-Team':String(team.id)};
  const task=await (await request.post(base+'/api/tasks',{headers,data:{title:'Write agenda',status:'todo'}})).json();
  await page.addInitScript(({token,user,team,version})=>{
    localStorage.setItem('qc.token',token);
    localStorage.setItem('qc.team',String(team.id));
    localStorage.setItem('qc.welcomed.'+user.id,'1');
    localStorage.setItem('qc.seenVersion.'+user.id,version);
    localStorage.setItem('qc.launchDone.'+team.id,'1');
  },{token,user,team,version});
  await page.goto(base+'/app');
  await page.locator('.sidebar-profile').click();
  await page.locator('.settings-index').getByRole('button',{name:'Task workflow',exact:true}).click();
  const workflow=page.locator('.wf-settings');
  await expect(workflow.getByRole('heading',{name:'Task workflows'})).toBeVisible();
  const progress=workflow.locator('.wf-rule').filter({has:page.locator('summary').getByText('In progress',{exact:true})});
  await progress.locator('summary').click();
  await progress.getByLabel('Set priority').selectOption('urgent');
  await expect(progress.getByText(/When a task moves to In progress, set priority to Urgent/i)).toBeVisible();
  await progress.getByLabel('Enable this rule').check();
  await progress.getByRole('button',{name:'Save rule'}).click();
  await expect(progress.getByText('Rule saved.')).toBeVisible();
  const moved=await request.patch(`${base}/api/tasks/${task.id}`,{headers,data:{status:'in_progress'}});
  expect(moved.ok()).toBeTruthy();
  expect((await moved.json()).priority).toBe('urgent');

  await page.locator('.settings-index').getByRole('button',{name:'Invite people',exact:true}).click();
  const bulk=page.getByRole('region',{name:'Bulk employee onboarding'});
  await bulk.getByLabel('Employee email addresses').fill('employee@example.test\nnot-an-address');
  await bulk.getByRole('button',{name:'Preview addresses'}).click();
  await expect(bulk.getByText(/Invalid address/i).first()).toBeVisible();
  await expect(bulk.getByRole('button',{name:/create.*invite|create.*invitation/i})).toBeDisabled();

  await page.getByRole('button',{name:'Insights',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Weekly capacity'})).toBeVisible();
  await page.getByRole('button',{name:'Edit availability for Toolkit Owner'}).click();
  await page.getByLabel('Available hours for Toolkit Owner').fill('24');
  await page.getByRole('button',{name:'Save',exact:true}).click();
  await expect(page.getByText(/24(?:\.0)? h available/).first()).toBeVisible();

  provision('teams');
  await page.reload();
  await expect(page.getByRole('heading',{name:'Weekly capacity'})).toHaveCount(0);
  await page.locator('.sidebar-profile').click();
  await page.locator('.settings-index').getByRole('button',{name:'Invite people',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Bulk employee onboarding'})).toHaveCount(0);
  await page.locator('.settings-index').getByRole('button',{name:'Task workflow',exact:true}).click();
  await expect(page.locator('.wf-settings')).toContainText('Saved rules stay here but do not run on this plan');
});
