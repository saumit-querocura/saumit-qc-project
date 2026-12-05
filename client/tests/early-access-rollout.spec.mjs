import { expect, test } from '@playwright/test';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const dir = mkdtempSync(join(tmpdir(), 'agram-early-access-ui-'));
const port = 30000 + Math.floor(Math.random() * 750);
const base = 'http://127.0.0.1:' + port;
const cwd = fileURLToPath(new URL('../../server/', import.meta.url));
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const env = { ...process.env, PORT: String(port), QC_DATA_DIR: dir, QC_EARLY_ACCESS_PLAN_SELECTION: 'on',
  QC_VERIFY_EMAIL: 'off', QC_PUSH: 'off', QC_DIGEST: 'off', QC_BACKUPS: 'off' };
let app;
test.beforeAll(async () => {
  app = spawn(process.execPath, ['src/index.js'], { cwd, env, stdio: ['ignore', 'ignore', 'inherit'] });
  await expect.poll(() => fetch(base + '/api/health').then(r => r.json()).then(x => x.early_access_plan_selection).catch(() => false)).toBe(true);
});
test.afterAll(async () => {
  if (app && app.exitCode === null && app.signalCode === null) await new Promise(r => { app.once('exit', r); app.kill(); });
  rmSync(dir, { recursive: true, force: true });
});

test('real early-access signup chooses Student then switches account and workspace independently', async ({ page, request }) => {
  await page.setViewportSize({ width: 1360, height: 900 });
  const email = 'rollout-admin@example.test';
  const password = 'lilac orange willow lantern';
  const registered = await request.post(base + '/api/auth/register', {
    data: { name: 'Launch Admin', email, password },
  });
  expect(registered.status()).toBe(201);
  const { token, user } = await registered.json();
  const auth = { Authorization: 'Bearer ' + token };
  const workspace = await request.post(base + '/api/teams', { headers: auth, data: { name: 'Launch workspace' } });
  expect(workspace.status()).toBe(201);
  const { team } = await workspace.json();
  execFileSync(process.execPath, ['--no-warnings', 'src/plan-operator.js', 'personal', String(user.id), 'personal'], { cwd, env });
  await page.addInitScript(({ id, teamId, version }) => {
    localStorage.setItem('qc.welcomed.' + id, '1');
    localStorage.setItem('qc.seenVersion.' + id, version);
    localStorage.setItem('qc.launchDone.' + teamId, '1');
  }, { id: user.id, teamId: team.id, version });
  const signIn = async () => {
    await page.getByLabel('Email', { exact:true }).fill(email);
    await page.getByLabel('Password', { exact:true }).fill(password);
    await page.getByRole('button', { name:'Sign in', exact:true }).click();
  };

  const stale = execFileSync(process.execPath, ['--no-warnings', 'src/early-access-session-reset.js',
    '--apply', '--acknowledge-client-offline-queue-risk'], { cwd, env, encoding: 'utf-8' });
  expect(JSON.parse(stale).applied).toBe(true);
  expect((await request.get(base + '/api/plans/me', { headers: auth })).status()).toBe(401);

  const proofRequests = [];
  page.on('request', r => { if (r.url().includes('/student/verification')) proofRequests.push(r.url()); });
  await page.goto(base + '/app?view=plans');
  await signIn();
  const gate = page.getByRole('heading', { name:'Choose your personal plan' });
  await expect(gate).toBeVisible();
  await expect(page.getByRole('radio', { name:/^Personal Premium / })).toBeChecked();
  await page.getByRole('radio', { name:/^Student / }).check();
  await page.getByRole('button', { name:'Continue with this plan' }).click();

  await page.getByRole('region', { name:'Your current access' }).getByRole('button', { name:'Settings', exact:true }).click();
  const access = page.getByRole('region', { name:'Plans & access', exact:true });
  await expect(access.getByRole('heading', { name:'Make Agram yours.' })).toBeVisible();
  await expect(access.locator('.pa-settings-scopes').getByText('Student', { exact:true })).toBeVisible();
  const personal = page.locator('.pa-change').filter({ hasText:'Change personal plan' });
  await personal.locator('summary').click();
  await personal.getByRole('radio', { name:/^Personal Premium / }).check();
  await personal.getByRole('button', { name:'Save personal plan' }).click();
  await expect(access.locator('.pa-settings-scopes').getByText('Personal Premium', { exact:true })).toBeVisible();
  const org = page.locator('.pa-change').filter({ hasText:'Change workspace plan' });
  await org.locator('summary').click();
  await org.getByRole('radio', { name:/^Business / }).check();
  await org.getByRole('button', { name:'Save workspace plan' }).click();
  await expect(access.locator('.pa-settings-scopes').getByText('Business', { exact:true })).toBeVisible();
  await expect(org.getByRole('status')).toHaveText('Plan saved.');
  await page.reload();
  await page.locator('.sidebar-settings').click();
  await expect(access.locator('.pa-settings-scopes').getByText('Business', { exact:true })).toBeVisible();
  await expect(gate).toHaveCount(0);
  const activeToken = await page.evaluate(() => localStorage.getItem('qc.token'));
  const details = await (await request.get(base + '/api/plans/me', { headers: { Authorization:'Bearer ' + activeToken, 'X-Team': String(team.id) } })).json();
  expect(details).toMatchObject({ offer: { billing:false }, personal: { plan:'personal' }, workspace: { plan:'business' }, selection: { enabled:true, required:false } });
  expect(details.workspace.capabilities.advanced_audit).toBe(true);
  expect(proofRequests).toEqual([]);
});

test('members on a narrow phone can update personal access without switching the workspace plan', async ({ page, request }) => {
  await page.setViewportSize({ width:320, height:725 });
  const register = async (name, email) => {
    const response = await request.post(base + '/api/auth/register', { data:{ name, email, password:'lilac orange willow lantern' } });
    expect(response.status()).toBe(201);
    return response.json();
  };
  const owner = await register('Agram Owner', 'inline-settings-owner@example.test');
  const { token, user } = await register('Agram Member', 'inline-settings-member@example.test');
  const auth = { Authorization:'Bearer ' + token };
  const ownerAuth = { Authorization:'Bearer ' + owner.token };
  const { team } = await (await request.post(base + '/api/teams', { headers:ownerAuth, data:{ name:'Mobile workspace' } })).json();
  const { team: invitation } = await (await request.get(base + '/api/bootstrap', { headers:{ ...ownerAuth, 'X-Team':String(team.id) } })).json();
  expect((await request.post(base + '/api/teams/join', { headers:auth, data:{ code:invitation.invite_code } })).ok()).toBe(true);
  expect((await request.patch(base + '/api/plans/personal', { headers:auth, data:{ plan:'free' } })).ok()).toBe(true);
  await page.addInitScript(({ token, user, team, version }) => {
    localStorage.setItem('qc.token', token);
    localStorage.setItem('qc.team', String(team.id));
    localStorage.setItem('qc.welcomed.' + user.id, '1');
    localStorage.setItem('qc.seenVersion.' + user.id, version);
    localStorage.setItem('qc.launchDone.' + team.id, '1');
  }, { token, user, team, version });
  await page.goto(base + '/app');
  await page.getByRole('navigation', { name:'Main', exact:true }).getByRole('button', { name:'More', exact:true }).click();
  await page.getByRole('dialog').getByRole('button', { name:'Settings', exact:true }).click();
  const access = page.getByRole('region', { name:'Plans & access', exact:true });
  await expect(access.getByText('Only workspace admins can change the workspace plan.')).toBeVisible();
  await expect(access.locator('summary').filter({ hasText:'Change workspace plan' })).toHaveCount(0);
  const personal = access.locator('.pa-change');
  await personal.locator('summary').click();
  await expect(personal.getByRole('radio', { name:/^Free Personal / })).toBeChecked();
  const select = personal.getByRole('radio', { name:/^Student / });
  await select.focus();
  await page.keyboard.press('Space');
  await expect(select).toBeChecked();
  await personal.getByRole('button', { name:'Save personal plan' }).click();
  await expect(access.locator('.pa-settings-scopes').getByText('Student', { exact:true })).toBeVisible();
  expect(await access.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  const details = await (await request.get(base + '/api/plans/me', { headers:{ ...auth, 'X-Team':String(team.id) } })).json();
  expect(details).toMatchObject({ personal:{ plan:'student' }, selection:{ may_change_workspace:false } });
});
