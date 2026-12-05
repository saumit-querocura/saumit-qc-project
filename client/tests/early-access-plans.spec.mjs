import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const base = process.env.AGRAM_TEST_URL || 'http://127.0.0.1:4174';
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const password = 'river candle balloon';

async function account(request, withTeam) {
  const email = 'early-access-' + randomUUID() + '@example.test';
  const res = await request.post(base + '/api/auth/register', { data: { email, name: 'Early Access Owner', password } });
  expect(res.status()).toBe(201);
  const { token, user } = await res.json();
  const team = withTeam ? (await (await request.post(base + '/api/teams', {
    headers: { Authorization: 'Bearer ' + token }, data: { name:'Launch Workspace', timezone:'UTC' },
  })).json()).team : null;
  return { email, token, user, team };
}

async function setup(page, fixture, { failFirst = false } = {}) {
  let required = true, personal = 'free', workspace = 'teams', fail = failFirst;
  const requests = [];
  const snapshot = scoped => ({
    personal:{ plan:personal },
    workspace:scoped ? { id:fixture.team.id, plan:workspace, capabilities:{ journey: workspace === 'teams' } } : null,
    offer:{ mode:'early-access', billing:false },
    selection:{ enabled:true, required, may_change_workspace:scoped },
  });
  await page.addInitScript(({ id, team, version }) => {
    localStorage.setItem('qc.welcomed.' + id, '1');
    localStorage.setItem('qc.seenVersion.' + id, version);
    if (team) localStorage.setItem('qc.launchDone.' + team, '1');
  }, { id:fixture.user.id, team:fixture.team?.id, version });
  await page.route('**/api/plans/me', route => {
    if (fail) { fail = false; return route.fulfill({ status:503, json:{ error:'The plan check is temporarily unavailable.' } }); }
    return route.fulfill({ json:snapshot(Boolean(route.request().headers()['x-team']) && !!fixture.team) });
  });
  await page.route('**/api/plans/personal', async route => {
    const req = route.request();
    expect(req.headers()['x-team']).toBeUndefined();
    personal = req.postDataJSON().plan;
    required = false;
    requests.push({ kind:'personal', plan:personal });
    await route.fulfill({ json:snapshot(false) });
  });
  await page.route('**/api/plans/workspace', async route => {
    const req = route.request();
    expect(req.headers()['x-team']).toBe(String(fixture.team.id));
    workspace = req.postDataJSON().plan;
    requests.push({ kind:'workspace', plan:workspace });
    await route.fulfill({ json:snapshot(true) });
  });
  page.on('request', r => {
    if (r.url().includes('/student/verification')) requests.push({ kind:'unexpected-verification' });
    if (/checkout|payment/.test(r.url())) requests.push({ kind:'unexpected-billing' });
  });
  return requests;
}

async function signIn(page, fixture, path = '/app') {
  await page.goto(base + path);
  await page.getByLabel('Email', { exact:true }).fill(fixture.email);
  await page.getByLabel('Password', { exact:true }).fill(password);
  await page.getByRole('button', { name:'Sign in', exact:true }).click();
}

test('first login can retry, choose Student without photos, then manage personal and workspace plans', async ({ page, request }) => {
  await page.setViewportSize({ width:1360, height:900 });
  const fixture = await account(request, true);
  const requests = await setup(page, fixture, { failFirst:true });
  await signIn(page, fixture, '/app?view=plans');
  await expect(page.getByRole('alert')).toHaveText('The plan check is temporarily unavailable.');
  await page.getByRole('button', { name:'Try again' }).click();
  await expect(page.getByRole('heading', { name:'Choose your personal plan' })).toBeVisible();
  await expect(page.locator('.sidebar')).toHaveCount(0);
  await page.getByRole('radio', { name:/^Student / }).check();
  await page.getByRole('button', { name:'Continue with this plan' }).click();
  const scope = page.getByRole('region', { name:'Your current access' });
  await expect(scope.getByText('Student', { exact:true })).toBeVisible();
  await expect(page.getByText('No student ID or photo required during early access.')).toBeVisible();
  await expect(page.getByRole('button', { name:'Verify student enrollment' })).toHaveCount(0);

  const personal = page.locator('.pa-change').filter({ hasText:'Change personal plan' });
  await personal.locator('summary').click();
  await personal.getByRole('radio', { name:/^Personal Premium / }).check();
  await personal.getByRole('button', { name:'Save personal plan' }).click();
  await expect(scope.getByText('Personal Premium', { exact:true })).toBeVisible();
  const workspace = page.locator('.pa-change').filter({ hasText:'Change workspace plan' });
  await workspace.locator('summary').click();
  await workspace.getByRole('radio', { name:/^Business / }).check();
  await workspace.getByRole('button', { name:'Save workspace plan' }).click();
  await expect(scope.getByText('Business', { exact:true })).toBeVisible();
  expect(requests).toEqual([
    { kind:'personal', plan:'student' }, { kind:'personal', plan:'personal' }, { kind:'workspace', plan:'business' },
  ]);
  await page.reload();
  await expect(page.getByRole('heading', { name:'Choose your personal plan' })).toHaveCount(0);
  await expect(page.locator('.sidebar')).toBeVisible();
});

test.describe('narrow phone', () => {
  test.use({ viewport:{ width:320, height:715 }, hasTouch:true, isMobile:true });
  test('chooses Free Personal before the team picker and fits without horizontal scrolling', async ({ page, request }) => {
    const fixture = await account(request, false);
    const requests = await setup(page, fixture);
    await signIn(page, fixture);
    const gate = page.locator('.pa-gate');
    await expect(gate.getByRole('heading', { name:'Choose your personal plan' })).toBeVisible();
    await expect(gate.getByRole('radio', { name:/^Free Personal / })).toBeChecked();
    expect(await gate.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await expect(page.getByRole('button', { name:'Create my Personal space' })).toHaveCount(0);
    await gate.getByRole('button', { name:'Continue with this plan' }).tap();
    await expect(page.getByRole('button', { name:'Create my Personal space' })).toBeVisible();
    expect(requests).toEqual([{ kind:'personal', plan:'free' }]);
  });
});
