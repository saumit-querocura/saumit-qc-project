import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

const {version} = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

const base = 'http://127.0.0.1:4174';
test('real scheduled reminder opens alarm, snooze re-rings, dismiss and open task work', async ({ page, request }, info) => {
  const response = await request.post(base+'/api/auth/register', {data:{name:'Alarm Tester',email:'alarm-'+Date.now()+'@test.invalid',password:'silver kite orange'}});
  expect(response.status()).toBe(201);
  const {token} = await response.json();
  expect(token).toBeTruthy();
  const auth = {Authorization:'Bearer '+token};
  const teamResponse = await request.post(base+'/api/teams',{headers:auth,data:{name:'Alarm Studio',timezone:'UTC'}});
  expect(teamResponse.ok()).toBeTruthy();
  const {team} = await teamResponse.json();
  const headers = {...auth,'X-Team':String(team.id)};
  const boot = await request.get(base+'/api/bootstrap', {headers});
  expect(boot.ok()).toBeTruthy();
  const {me} = await boot.json();
  const taskResponse = await request.post(base+'/api/tasks',{headers,data:{title:'Review the launch brief'}});
  expect(taskResponse.ok()).toBeTruthy();
  const task = await taskResponse.json();
  await page.addInitScript(({token,team,me,version}) => {
    localStorage.setItem('qc.token',token);
    localStorage.setItem('qc.team',String(team));
    localStorage.setItem('qc.welcomed.'+me,'1');
    localStorage.setItem('qc.seenVersion.'+me,version);
  }, {token,team:team.id,me:me.id,version});
  await page.goto(base+'/app');
  await expect(page.locator('.conn:not(.off)')).toBeVisible({timeout:20000});
  await page.clock.install();
  const schedule = async () => {
    const res = await request.post(base+'/api/reminders',{headers,data:{task_id:task.id,remind_at:new Date(Date.now()+1200).toISOString(),note:'A real scheduled alarm'}});
    expect(res.status()).toBe(201);
  };
  await schedule();
  const alarm=page.getByRole('dialog',{name:'Review the launch brief',exact:true});
  await expect(alarm).toBeVisible({timeout:15000});
  await expect(alarm.getByText(/A real scheduled alarm/)).toBeVisible();
  for (const viewport of [{width:1440,height:900},{width:390,height:844},{width:320,height:568}]) {
    await page.setViewportSize(viewport);
    const box = await alarm.boundingBox();
    expect(Math.abs(box.width - viewport.width)).toBeLessThanOrEqual(1);
    expect(Math.abs(box.height - viewport.height)).toBeLessThanOrEqual(1);
    expect(await alarm.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await expect(alarm.getByRole('button',{name:/Dismiss/})).toBeEnabled();
    await page.screenshot({path:info.outputPath('agram-alarm-'+viewport.width+'.png')});
  }
  await page.setViewportSize({width:1440,height:900});
  await alarm.getByRole('button',{name:/Snooze/}).click();
  await expect(alarm).toBeHidden();
  await page.clock.fastForward(5*60_000+1500);
  await expect(alarm).toBeVisible();
  await alarm.getByRole('button',{name:/Dismiss/}).click();
  await expect(alarm).toBeHidden();
  await schedule();
  await expect(alarm).toBeVisible({timeout:15000});
  await alarm.getByRole('button',{name:/Open task/}).click();
  await expect(alarm).toBeHidden();
  await expect(page.getByRole('dialog',{name:'Task Review the launch brief'})).toBeVisible();
});
