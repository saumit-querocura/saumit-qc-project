import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

const base = process.env.AGRAM_TEST_URL || 'http://127.0.0.1:4174';
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
test.use({ viewport: { width: 390, height: 834 }, hasTouch: true, isMobile: true });

test('create a private Personal space on a phone and switch between it and a team', async ({ page, request }) => {
  const register = await request.post(base + '/api/auth/register', { data: {
    name: 'Mobile Owner', email: 'personal-' + randomUUID() + '@test.invalid', password: 'silver kite orange',
  } });
  expect(register.status()).toBe(201);
  const { token, user } = await register.json();
  await page.addInitScript(({ token, id, version }) => {
    localStorage.setItem('qc.token', token);
    localStorage.setItem('qc.welcomed.' + id, '1');
    localStorage.setItem('qc.seenVersion.' + id, version);
  }, { token, id: user.id, version });
  await page.goto(base + '/app');
  const create = page.getByRole('button', { name: /Create my Personal space/ });
  await expect(create).toBeVisible();
  expect(await create.evaluate(el => el.getBoundingClientRect().right)).toBeLessThanOrEqual(390);
  await create.click();
  const switcher = page.getByRole('button', { name: /Private workspace Personal space/ });
  await expect(switcher).toBeVisible();
  const response = await request.post(base + '/api/teams', { headers: { Authorization: 'Bearer ' + token }, data: { name: 'Design studio' } });
  expect(response.status()).toBe(201);
  await page.reload();
  await switcher.click();
  await page.getByRole('button', { name: 'Design studio' }).click();
  const work = page.getByRole('button', { name: /Workspace Design studio/ });
  await expect(work).toBeVisible();
  await work.click();
  await page.getByRole('button', { name: 'Personal space · Private' }).click();
  await expect(switcher).toBeVisible();
});

test('Free Personal keeps core views and Focus while withholding premium controls', async ({ page, request }) => {
  await page.setViewportSize({width:390,height:834});
  const response = await request.post(base + '/api/auth/register', { data: {
    name: 'Focus Fixture', email: 'personal-' + randomUUID() + '@example.test', password: 'opal mantle fountain',
  } });
  const {token,user}=await response.json();
  const auth={Authorization:'Bearer '+token};
  const workspace=await request.post(base+'/api/teams/personal',{headers:auth,data:{}});
  expect(workspace.status()).toBe(201);
  const {team}=await workspace.json();
  const taskResponse=await request.post(base+'/api/tasks',{headers:{...auth,'X-Team':String(team.id)},data:{title:'Write a private plan',assignee_ids:[user.id]}});
  const task=await taskResponse.json();
  await page.addInitScript(({token,user,team,version})=>{
    localStorage.setItem('qc.token',token);localStorage.setItem('qc.team',String(team.id));
    localStorage.setItem('qc.welcomed.'+user.id,'1');localStorage.setItem('qc.seenVersion.'+user.id,version);
    localStorage.setItem('qc.launchDone.'+team.id,'1');
  },{token,user,team,version});
  await page.goto(base+'/app');
  const nav=page.getByRole('navigation',{name:'Main',exact:true});
  await nav.getByRole('button',{name:'My work',exact:true}).click();
  await expect(page.getByRole('group',{name:'View',exact:true})).toBeVisible();
  await expect(page.locator('button[title="Timeline view"]')).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Calendar',exact:true})).toBeVisible();
  await page.goto(base+'/app?task='+task.id);
  const drawer=page.getByRole('dialog',{name:'Task Write a private plan'});
  await expect(drawer).toBeVisible();
  await expect(drawer.getByTitle('Start timer')).toHaveCount(0);
  const premiumRequests=[];
  page.on('request',r=>{if(r.url().includes('/timer/start')) premiumRequests.push(r.url());});
  await drawer.getByRole('button',{name:'Focus',exact:true}).click();
  const focus=page.getByRole('dialog',{name:'Focus mode'});
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.install();
  await focus.getByRole('button',{name:'25 min',exact:true}).click();
  await focus.getByRole('button',{name:'Start focusing'}).click();
  await expect(focus.getByText('Stay with it')).toBeVisible();
  await expect(focus.locator('.focus-buddy')).toHaveCount(0);
  await page.clock.fastForward(1_501_000);
  await expect(focus.getByText('Take a 5-minute break')).toBeVisible();
  await expect(focus.locator('.focus-buddy')).toBeVisible();
  await expect(focus.locator('.focus-buddy')).toHaveCSS('animation-name', 'none');
  expect(premiumRequests).toEqual([]);
});
