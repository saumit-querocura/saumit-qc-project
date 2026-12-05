import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

const base = 'http://127.0.0.1:4174';
const version = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
async function assertHeroNotClipped(page) {
  expect(await page.locator('.pl-hero').evaluate(el => {
    const b = el.getBoundingClientRect();
    const child = el.querySelector('.pl-hero-content').getBoundingClientRect();
    return child.top >= b.top + 8 && child.bottom <= b.bottom - 8 && child.left >= b.left + 8 && child.right <= b.right - 8;
  })).toBe(true);
}
const one = async (page, request) => {
  const r = await request.post(base + '/api/auth/register', { data: {
    email: `plan-${randomUUID()}@test.invalid`, name: 'Riya Shah', password: 'river candle balloon',
  } });
  expect(r.status()).toBe(201);
  const { token } = await r.json();
  const h = { Authorization: 'Bearer ' + token };
  const create = await request.post(base + '/api/teams', { headers: h, data: {
    name:'Collaborative Research and Teaching Workspace', timezone:'UTC',
  } });
  expect(create.ok()).toBeTruthy();
  const { team } = await create.json();
  const { me } = await (await request.get(base + '/api/bootstrap', { headers: { ...h, 'X-Team': String(team.id) } })).json();
  await page.addInitScript(({ token, id, me, version }) => {
    localStorage.setItem('qc.token', token);
    localStorage.setItem('qc.team', String(id));
    localStorage.setItem('qc.welcomed.' + me, '1');
    localStorage.setItem('qc.seenVersion.' + me, version);
    localStorage.setItem('qc.launchDone.' + id, '1');
    window.addEventListener('qc:verify-student', () => { window.openedStudentVerification = true; });
  }, { token, id: team.id, me: me.id, version });
  return team;
};

test('desktop Plans lives in Settings, shows personal and workspace scope, and does not start billing', async ({ page, request }, info) => {
  await page.setViewportSize({ width: 1420, height: 1024 });
  const team = await one(page, request);
  const paid = { id:team.id, plan:'teams-pro', capabilities:{ journey:false } };
  await page.route('**/api/bootstrap', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, json:{ ...await response.json(), workspace_plan:paid } });
  });
  await page.route('**/api/plans/me', route => route.fulfill({ json:{ personal:{ plan:'free' }, workspace:paid, offer:{ mode:'early-access', billing:false } } }));
  await page.routeWebSocket(/\/ws\?/, ws => {
    const server = ws.connectToServer();
    server.onMessage(message => {
      let output = message;
      try {
        const decoded = JSON.parse(message.toString());
        if (decoded.type === 'workspace:plan') output = JSON.stringify({ ...decoded, payload:paid });
      } catch { /* pass other frames through */ }
      ws.send(output);
    });
  });
  await page.route('**/api/student/verification', route => route.fulfill({ json:{ enabled:true, reviewer:false, status:'none', verified_until:null } }));
  const forbidden = [];
  page.on('request', req => { if (/\/api\/plans/.test(req.url()) && req.method() !== 'GET') forbidden.push(req.url()); });
  await page.goto(base + '/app');
  await expect(page.locator('.sidebar')).toBeVisible();
  await expect(page.locator('.sidebar').getByRole('button', { name:'Achievements' })).toHaveCount(0);
  await expect(page.locator('.home-journey')).toHaveCount(0);
  await page.evaluate(() => window.__setRoute({ view:'achievements' }));
  await expect(page.getByText('Journey is off in this workspace')).toBeVisible();
  await page.getByRole('button', { name:'Settings for Riya Shah' }).click();
  await page.getByRole('button', { name:'Compare Agram plans' }).click();
  await expect(page.getByRole('heading', { name:'Plans & access', exact:true })).toBeVisible();
  const scope = page.getByRole('region', { name:'Your current access' });
  await expect(scope.getByText('Free Personal', { exact:true })).toBeVisible();
  await expect(scope.getByText('Teams Pro', { exact:true })).toBeVisible();
  await expect(page.locator('[data-plan=teams-pro]')).toContainText('₹249');
  await expect(page.locator('[data-plan=teams-pro]')).toContainText('per seat / month');
  await page.getByRole('button', { name:/Annual/ }).click();
  await expect(page.locator('[data-plan=teams-pro]')).toContainText('₹2,390');
  await expect(page.locator('[data-plan=personal]')).toContainText('₹950');
  await expect(page.locator('[data-plan=enterprise]')).toContainText('Custom quote');
  await page.getByRole('button', { name:'Verify student enrollment' }).click();
  expect(await page.evaluate(() => window.openedStudentVerification)).toBe(true);
  const studentDialog = page.getByRole('dialog', { name:'Agram for students' });
  await expect(studentDialog).toBeVisible();
  await studentDialog.getByRole('button', { name:'Close', exact:true }).click();
  await page.getByRole('button', { name:'Compare plans' }).click();
  await expect(page.getByRole('table').getByRole('columnheader')).toHaveCount(8);
  const journey = page.getByRole('row', { name:/Agram Journey XP and levels/ });
  await expect(journey.getByText('Not included', { exact:true })).toHaveCount(3);
  expect(forbidden).toEqual([]);
  await assertHeroNotClipped(page);
  await page.locator('.pl-page').evaluate(el => { el.scrollTop = 0; });
  await page.screenshot({ path:info.outputPath('agram-plans-desktop.png') });
});

test.describe('mobile', () => {
  test.use({ viewport:{ width:320, height:760 }, isMobile:true, hasTouch:true });
  test('phone More opens all seven plans; unsupported plan and student APIs do not imply access', async ({ page, request }, info) => {
    await one(page, request);
    await page.route('**/api/plans/me', route => route.fulfill({ status:404, json:{} }));
    await page.route('**/api/student/verification', route => route.fulfill({ status:404, json:{} }));
    await page.goto(base + '/app');
    const tabbar = page.getByRole('navigation', { name:'Main', exact:true });
    await tabbar.getByRole('button', { name:'More' }).tap();
    await page.getByRole('dialog', { name:'Explore workspace' }).getByRole('button', { name:'Plans & access' }).tap();
    const scope = page.getByRole('region', { name:'Your current access' });
    await expect(scope.getByText('Not confirmed', { exact:true })).toHaveCount(1);
    await expect(scope.getByText('Existing workspace', { exact:true })).toBeVisible();
    await expect(page.getByText('Student verification isn’t available on this server yet.')).toBeVisible();
    await expect(page.getByRole('button', { name:'Verify student enrollment' })).toHaveCount(0);
    await expect(page.locator('.pl-card')).toHaveCount(7);
    await page.evaluate(() => document.documentElement.style.setProperty('--fs','1.35'));
    await page.getByRole('button', { name:'Compare plans' }).tap();
    await expect(page.getByRole('table')).toBeVisible();
    expect(await page.locator('.pl-table-scroll').evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true);
    expect(await page.evaluate(() => document.querySelector('.pl-page').getBoundingClientRect().right <= innerWidth)).toBe(true);
    await assertHeroNotClipped(page);
  await page.locator('.pl-page').evaluate(el => { el.scrollTop = 0; });
    await page.screenshot({ path:info.outputPath('agram-plans-phone.png') });
  });
});
