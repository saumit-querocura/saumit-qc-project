import { expect, test } from '@playwright/test';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const port = 15000 + Math.floor(Math.random() * 5000);
const base = 'http://127.0.0.1:' + port;
const cwd = fileURLToPath(new URL('../../server/', import.meta.url));
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
let app, dir, env;

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'agram-fields-ui-'));
  env = { ...process.env, QC_DATA_DIR: dir, PORT: String(port), QC_VERIFY_EMAIL: 'off',
    QC_PUSH: 'off', QC_DIGEST: 'off', QC_BACKUPS: 'off' };
  app = spawn(process.execPath, ['src/index.js'], { cwd, env, stdio: ['ignore', 'ignore', 'inherit'] });
  await expect.poll(() => fetch(base + '/api/health').then(response => response.ok).catch(() => false)).toBe(true);
});
test.afterAll(async () => {
  if (app && app.exitCode === null && app.signalCode === null) {
    await new Promise(resolve => { app.once('exit', resolve); app.kill(); });
  }
  if (dir) rmSync(dir, { recursive: true, force: true });
});

test.use({ viewport: { width: 320, height: 700 }, hasTouch: true, isMobile: true });
test('admins manage fields on a phone and saved task values survive archival', async ({ page, request }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const register = await request.post(base + '/api/auth/register', { data: { name: 'Riya Sharma', email: 'fields@example.test', password: 'silver lantern cedar' } });
  expect(register.status()).toBe(201);
  const { token, user } = await register.json();
  const headers = { Authorization: 'Bearer ' + token };
  const created = await request.post(base + '/api/teams', { headers, data: { name: 'Operations' } });
  expect(created.status()).toBe(201);
  const { team } = await created.json();
  const provision = plan => execFileSync(process.execPath, ['src/plan-operator.js', 'workspace', team.uid, plan], { cwd, env, stdio: 'pipe' });
  provision('teams-pro');
  headers['X-Team'] = String(team.id);
  const newTask = await request.post(base + '/api/tasks', { headers, data: { title: 'File launch review' } });
  expect(newTask.status()).toBe(201);
  const { id } = await newTask.json();
  await page.addInitScript(({ token, team, user, version }) => {
    localStorage.setItem('qc.token', token);
    localStorage.setItem('qc.team', String(team.id));
    localStorage.setItem('qc.welcomed.' + user.id, '1');
    localStorage.setItem('qc.seenVersion.' + user.id, version);
    localStorage.setItem('qc.launchDone.' + team.id, '1');
  }, { token, team, user, version });
  const url = `${base}/app?team=${team.id}&task=${id}`;
  await page.goto(url);
  const fields = page.getByRole('region', { name: 'Custom fields' });
  await fields.getByRole('button', { name: 'Manage fields' }).tap();
  await fields.getByRole('button', { name: 'New field' }).tap();
  await fields.getByLabel('Field name').fill('External approval');
  await fields.getByLabel('Field type').selectOption('checkbox');
  await fields.getByRole('button', { name: 'Add field' }).tap();
  await fields.getByRole('button', { name: 'Done managing' }).tap();
  await fields.getByLabel('External approval', { exact: true }).selectOption('false');
  await fields.getByRole('button', { name: 'Save External approval' }).tap();
  await expect(fields.getByRole('button', { name: 'Save External approval' })).toBeDisabled();
  expect(await fields.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);

  await fields.getByRole('button', { name: 'Manage fields' }).tap();
  await fields.getByRole('button', { name: 'Archive External approval' }).tap();
  await expect(fields.getByRole('button', { name: 'Restore External approval' })).toBeVisible();
  await fields.getByRole('button', { name: 'Done managing' }).tap();
  await expect(fields.getByText('Archived', { exact: true })).toBeVisible();
  await expect(fields.getByText('No', { exact: true })).toBeVisible();

  provision('teams');
  await page.goto(url);
  await expect(page.getByRole('dialog', { name: 'Task File launch review' })).toBeVisible();
  await expect(fields).toHaveCount(0);
  provision('enterprise');
  await page.goto(url);
  await expect(fields.getByText('No', { exact: true })).toBeVisible();
  await fields.getByRole('button', { name: 'Manage fields' }).tap();
  await fields.getByRole('button', { name: 'Restore External approval' }).tap();
  await expect(fields.getByRole('button', { name: 'Archive External approval' })).toBeVisible();
  await fields.getByRole('button', { name: 'Done managing' }).tap();
  await expect(fields.getByLabel('External approval', { exact: true })).toHaveValue('false');
  expect(errors).toEqual([]);
});
