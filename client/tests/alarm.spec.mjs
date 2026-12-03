import { test, expect } from '@playwright/test';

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
  const taskResponse = await request.post(base+'/api/tasks',{headers,data:{title:'Review the launch brief'}});
  expect(taskResponse.ok()).toBeTruthy();
  const task = await taskResponse.json();
  await page.addInitScript(({token,team}) => {
    localStorage.setItem('qc.token',token);
    localStorage.setItem('qc.team',String(team));
  }, {token,team:team.id});
  await page.goto(base+'/app');
  await expect(page.getByText('Live',{exact:true}).first()).toBeVisible({timeout:20000});
  await page.clock.install();
  const schedule = async () => {
    const res = await request.post(base+'/api/reminders',{headers,data:{task_id:task.id,remind_at:new Date(Date.now()+1200).toISOString(),note:'A real scheduled alarm'}});
    expect(res.status()).toBe(201);
  };
  await schedule();
  const alarm=page.getByRole('dialog',{name:'Review the launch brief'});
  await expect(alarm).toBeVisible({timeout:15000});
  await expect(alarm.getByText(/A real scheduled alarm/)).toBeVisible();
  await page.screenshot({path:info.outputPath('agram-alarm.png')});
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
  await expect(page.locator('.drawer').getByText('Review the launch brief',{exact:true}).first()).toBeVisible();
});
