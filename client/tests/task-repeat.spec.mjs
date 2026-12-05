import { expect, test } from '@playwright/test';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

test.use({ viewport: { width: 390, height: 834 }, isMobile: true, hasTouch: true });
const port = 24700 + Math.floor(Math.random() * 1000);
const base = 'http://127.0.0.1:' + port;
const cwd = fileURLToPath(new URL('../../server/', import.meta.url));
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
let dir, env, app;

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'agram-repeat-ui-'));
  env = { ...process.env, QC_DATA_DIR: dir, PORT: String(port), QC_VERIFY_EMAIL: 'off', QC_PUSH: 'off', QC_DIGEST: 'off', QC_BACKUPS: 'off' };
  app = spawn(process.execPath, ['src/index.js'], { cwd, env, stdio: ['ignore', 'ignore', 'inherit'] });
  await expect.poll(() => fetch(base + '/api/health').then(r => r.ok).catch(() => false)).toBe(true);
});
test.afterAll(async () => {
  if (app && app.exitCode === null && app.signalCode === null) await new Promise(r => { app.once('exit', r); app.kill(); });
  if (dir) rmSync(dir, { recursive: true, force: true });
});

test('phone task drawer saves a custom interval and shows it paused on downgrade', async ({ page, request }) => {
  const register = await request.post(base + '/api/auth/register', { data: { name: 'Repeat Owner', email: 'repeat@example.test', password: 'violet willow copper' } });
  expect(register.status()).toBe(201);
  const { token, user } = await register.json();
  const auth = { Authorization: 'Bearer ' + token };
  const created = await request.post(base + '/api/teams/personal', { headers: auth, data: {} });
  expect(created.status()).toBe(201);
  const { team } = await created.json();
  const provision = plan => execFileSync(process.execPath, ['src/plan-operator.js', 'personal', String(user.id), plan], { cwd, env, stdio: 'pipe' });
  provision('personal');
  const headers = { ...auth, 'X-Team': String(team.id) };
  const task = await (await request.post(base + '/api/tasks', { headers, data: { title: 'Renew the equipment check', due_date: '2030-04-09' } })).json();
  await page.addInitScript(({ token, user, team, version }) => {
    localStorage.setItem('qc.token', token);
    localStorage.setItem('qc.team', String(team.id));
    localStorage.setItem('qc.welcomed.' + user.id, '1');
    localStorage.setItem('qc.seenVersion.' + user.id, version);
    localStorage.setItem('qc.launchDone.' + team.id, '1');
  }, { token, user, team, version });
  await page.goto(base + '/app?task=' + task.id);
  const repeat = page.getByRole('region', { name: 'Task repetition' });
  await repeat.getByLabel('Repeat', { exact: true }).selectOption('custom');
  const weeks = repeat.getByLabel('Weeks between repeats');
  await weeks.fill('1');
  await expect(repeat.getByRole('button', { name: 'Save interval' })).toBeDisabled();
  await weeks.fill('3');
  const [size, width] = await Promise.all([
    repeat.locator('.rep-editor').evaluate(el => ({ client: el.clientWidth, scroll: el.scrollWidth, right: el.getBoundingClientRect().right })),
    page.evaluate(() => document.documentElement.clientWidth),
  ]);
  expect(size.client).toBeGreaterThan(230);
  expect(size.scroll).toBeLessThanOrEqual(size.client + 1);
  expect(size.right).toBeLessThanOrEqual(width + 1);
  const saved = page.waitForResponse(r => r.url().endsWith('/api/tasks/' + task.id) && r.request().method() === 'PATCH');
  await repeat.getByRole('button', { name: 'Save interval' }).click();
  expect((await (await saved).json()).repeat_weeks).toBe(3);
  await expect(repeat.getByText(/schedule moves by 3 weeks/)).toBeVisible();
  provision('free');
  await page.goto(base + '/app?task=' + task.id);
  await expect(repeat.getByText(/saved but paused on this plan/)).toBeVisible();
  await expect(repeat.getByRole('button', { name: 'Edit interval' })).toHaveCount(0);
  await expect(repeat.getByLabel('Repeat', { exact: true }).locator('option[value=weekly]')).toBeEnabled();
});
