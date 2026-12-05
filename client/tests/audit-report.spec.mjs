import { expect, test } from '@playwright/test';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const port = 28200 + Math.floor(Math.random() * 1500);
const base = 'http://127.0.0.1:' + port;
const cwd = fileURLToPath(new URL('../../server/', import.meta.url));
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
let dir, env, app;

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'agram-audit-ui-'));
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

async function profileSettings(page) {
  const nav = page.getByRole('navigation', { name: 'Settings sections' });
  const narrow = page.viewportSize().width <= 760;
  if (narrow) {
    await page.getByRole('navigation', { name: 'Main', exact: true }).getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Settings', exact: true }).click();
  } else {
    const shortcut = page.locator('.sidebar-foot').getByRole('button', { name: 'Settings', exact: true });
    await shortcut.click();
    await expect(shortcut).toHaveAttribute('aria-current', 'page');
  }
  await nav.getByRole('button', { name: 'Security', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Account security', exact: true })).toBeFocused();
}

test('Business admins can filter and download workspace audit metadata, not raw details', async ({ page, browser, request }) => {
  const register = async (name, code) => {
    const r = await request.post(base + '/api/auth/register', { data: {
      name, email: name.toLowerCase() + '@example.test', password: 'violet willow copper',
      ...(code && { invite_code: code }),
    } });
    expect(r.status()).toBe(201);
    return r.json();
  };
  const owner = await register('AuditOwner');
  const auth = { Authorization: 'Bearer ' + owner.token };
  const created = await request.post(base + '/api/teams', { headers: auth, data: { name: 'Audit team' } });
  expect(created.status()).toBe(201);
  const { team } = await created.json();
  const provision = (plan) => execFileSync(process.execPath,
    ['src/plan-operator.js', 'workspace', team.uid, plan], { cwd, env, stdio: 'pipe' });
  provision('business');
  const headers = { ...auth, 'X-Team': String(team.id) };
  const boot = await request.get(base + '/api/bootstrap', { headers });
  expect(boot.ok()).toBeTruthy();
  const member = await register('AuditMember', (await boot.json()).team.invite_code);
  const renamed = await request.patch(base + '/api/team', { headers, data: { name: 'New workspace name hidden in CSV' } });
  expect(renamed.ok()).toBeTruthy();

  await page.setViewportSize({ width: 1280, height: 940 });
  await openWorkspace(page, owner, team);
  await profileSettings(page);
  const report = page.getByRole('region', { name: 'Advanced audit report' });
  await report.getByRole('button', { name: 'Open report' }).click();
  const events = report.getByRole('list', { name: 'Audit events' });
  await expect(events.getByText('Member joined', { exact: true })).toBeVisible();
  await expect(events.getByText('Workspace renamed', { exact: true })).toBeVisible();
  const date = (await events.locator('time').first().getAttribute('datetime')).slice(0, 10);
  await report.getByLabel('From (UTC)').fill(date);
  await report.getByLabel('To (UTC)').fill(date);
  await report.getByRole('combobox', { name: 'Action', exact: true }).selectOption('team.renamed');
  await report.getByLabel('Actor name or ID').fill('AuditOwner');
  await report.getByRole('button', { name: 'Apply filters' }).click();
  await expect(report.getByRole('status')).toHaveText('1 event on this page');
  await expect(events.getByText('Member joined', { exact: true })).toHaveCount(0);

  const downloadPending = page.waitForEvent('download');
  await report.getByRole('button', { name: 'Download matching CSV' }).click();
  const download = await downloadPending;
  expect(download.suggestedFilename()).toBe('agram-audit-report.csv');
  const csv = readFileSync(await download.path(), 'utf8');
  expect(csv).toMatch(/^event_id,timestamp_utc,actor_id,actor_name,action\r\n/);
  expect(csv).toContain('team.renamed');
  expect(csv).not.toMatch(/member\.joined|New workspace name hidden in CSV/);

  const phone = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await openWorkspace(phone, owner, team);
  await profileSettings(phone);
  const mobileReport = phone.getByRole('region', { name: 'Advanced audit report' });
  await mobileReport.getByRole('button', { name: 'Open report' }).click();
  await expect(mobileReport.getByRole('list', { name: 'Audit events' })).toBeVisible();
  const width = await mobileReport.evaluate((el) => ({ view: el.clientWidth, scroll: el.scrollWidth }));
  expect(width.view).toBeGreaterThan(200);
  expect(width.scroll).toBeLessThanOrEqual(width.view + 1);
  await phone.close();

  const memberPage = await browser.newPage();
  await openWorkspace(memberPage, member, team);
  await profileSettings(memberPage);
  await expect(memberPage.getByRole('region', { name: 'Advanced audit report' })).toHaveCount(0);
  await memberPage.close();

  provision('teams');
  await page.reload();
  await profileSettings(page);
  await expect(report).toHaveCount(0);
  await expect(page.getByText('Audit log', { exact: true })).toBeVisible();
});
