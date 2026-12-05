import { expect, test } from '@playwright/test';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const port = 29700 + Math.floor(Math.random() * 1000);
const base = 'http://127.0.0.1:' + port;
const cwd = fileURLToPath(new URL('../../server/', import.meta.url));
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
let dir, env, app;

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'agram-personal-insights-ui-'));
  env = { ...process.env, QC_DATA_DIR: dir, PORT: String(port), QC_VERIFY_EMAIL: 'off',
    QC_PUSH: 'off', QC_DIGEST: 'off', QC_BACKUPS: 'off' };
  app = spawn(process.execPath, ['src/index.js'], { cwd, env, stdio: ['ignore', 'ignore', 'inherit'] });
  await expect.poll(() => fetch(base + '/api/health').then((r) => r.ok).catch(() => false)).toBe(true);
});

test.afterAll(async () => {
  if (app && app.exitCode === null && app.signalCode === null) {
    await new Promise((resolve) => { app.once('exit', resolve); app.kill(); });
  }
  if (dir) rmSync(dir, { recursive: true, force: true });
});

async function openWorkspace(page, user, team) {
  await page.addInitScript(({ token, id, teamId, version }) => {
    localStorage.setItem('qc.token', token);
    localStorage.setItem('qc.team', String(teamId));
    localStorage.setItem('qc.welcomed.' + id, '1');
    localStorage.setItem('qc.seenVersion.' + id, version);
    localStorage.setItem('qc.launchDone.' + teamId, '1');
  }, { token: user.token, id: user.user.id, teamId: team.id, version });
  await page.goto(base + '/app');
}

async function insightsOnPhone(page) {
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'More' }).click();
  await page.getByRole('dialog', { name: 'Explore workspace' }).getByRole('button', { name: 'Insights' }).click();
}

test('Personal Premium opens real insight deadlines and Free keeps basic Insights', async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const registered = await request.post(base + '/api/auth/register', { data: {
    name: 'Insights Owner', email: 'insights-owner@example.test', password: 'violet willow copper',
  } });
  expect(registered.status()).toBe(201);
  const owner = await registered.json();
  const auth = { Authorization: 'Bearer ' + owner.token };
  const personal = await request.post(base + '/api/teams/personal', { headers: auth, data: { timezone: 'Asia/Kolkata' } });
  expect(personal.status()).toBe(201);
  const { team } = await personal.json();
  const plan = (value) => execFileSync(process.execPath, ['src/plan-operator.js', 'personal', String(owner.user.id), value], { cwd, env, stdio: 'pipe' });
  plan('personal');
  const headers = { ...auth, 'X-Team': String(team.id) };
  const fixture = await request.get(base + '/api/personal-insights', { headers });
  expect(fixture.ok()).toBeTruthy();
  const { deadlines } = await fixture.json();
  const tomorrow = new Date(Date.parse(deadlines.from + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10);
  const due = await request.post(base + '/api/tasks', { headers, data: { title: 'Return library book', due_date: tomorrow, estimate_hours: 1 } });
  expect(due.status()).toBe(201);
  const { id } = await due.json();
  const time = await request.post(base + '/api/tasks/' + id + '/time', { headers, data: { minutes: 20 } });
  expect(time.status()).toBe(201);

  const now = Date.now();
  const wall = (hours) => new Date(now + (hours * 60 + 330) * 60000).toISOString();
  const start = wall(-8), end = wall(1);
  const risky = await request.post(base + '/api/tasks', { headers, data: {
    title: 'Prepare meetup slides', start_date: start.slice(0, 10), start_time: start.slice(11, 16),
    due_date: end.slice(0, 10), due_time: end.slice(11, 16), estimate_hours: 2,
  } });
  expect(risky.status()).toBe(201);
  const missing = await request.post(base + '/api/tasks', { headers, data: { title: 'Unscheduled draft' } });
  expect(missing.status()).toBe(201);

  await openWorkspace(page, owner, team);
  await insightsOnPhone(page);
  const cards = page.getByRole('region', { name: 'Personal insights' });
  await expect(cards.getByText('20 min', { exact: true })).toBeVisible();
  await expect(cards.getByText(/Asia\/Kolkata.*including today/)).toBeVisible();
  await expect(cards.getByRole('button', { name: '7 days' })).toHaveAttribute('aria-pressed', 'true');
  const loadMonth = page.waitForResponse((response) => response.url().endsWith('/api/personal-insights?days=30'));
  await cards.getByRole('button', { name: '30 days' }).click();
  expect((await loadMonth).ok()).toBeTruthy();
  await expect(cards.getByRole('button', { name: '30 days' })).toHaveAttribute('aria-pressed', 'true');
  await expect(cards.getByText('20 min', { exact: true })).toBeVisible();
  const width = await cards.evaluate((el) => ({ view: el.clientWidth, scroll: el.scrollWidth }));
  expect(width.scroll).toBeLessThanOrEqual(width.view + 1);

  const risk = cards.getByRole('region', { name: 'Schedule risk' });
  await expect(risk.getByText(/not a prediction of whether you'll finish|not a prediction of whether you’ll finish/)).toBeHidden();
  await risk.getByText('How schedule pressure works').click();
  await expect(risk.getByText(/not a prediction of whether/)).toBeVisible();
  await expect(risk.getByRole('button', { name: /Unscheduled draft.*Add a due date.*Add an estimate/ })).toBeVisible();
  const pressure = risk.getByRole('button', { name: /Prepare meetup slides.*pressure.*status estimate/ });
  await expect(pressure).toBeVisible();
  await pressure.click();
  await expect(page.getByRole('dialog', { name: 'Task Prepare meetup slides' })).toBeVisible();

  plan('free');
  await page.reload();
  await insightsOnPhone(page);
  await expect(page.getByRole('heading', { name: 'My focus' })).toBeVisible();
  await expect(cards).toHaveCount(0);
});
