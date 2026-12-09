import { expect, test } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

test.use({ viewport: { width: 390, height: 834 }, isMobile: true, hasTouch: true });
const port = 25800 + Math.floor(Math.random() * 1000);
const base = 'http://127.0.0.1:' + port;
const cwd = fileURLToPath(new URL('../../server/', import.meta.url));
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
let dir, env, app;

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'agram-settings-ui-'));
  env = { ...process.env, QC_DATA_DIR: dir, PORT: String(port), QC_VERIFY_EMAIL: 'off', QC_PUSH: 'off', QC_DIGEST: 'off', QC_BACKUPS: 'off' };
  app = spawn(process.execPath, ['src/index.js'], { cwd, env, stdio: ['ignore', 'ignore', 'inherit'] });
  await expect.poll(() => fetch(base + '/api/health').then(r => r.ok).catch(() => false)).toBe(true);
});
test.afterAll(async () => {
  if (app && app.exitCode === null && app.signalCode === null) await new Promise(r => { app.once('exit', r); app.kill(); });
  if (dir) rmSync(dir, { recursive: true, force: true });
});

test('phone settings section shortcuts focus visible headings and do not advertise admin controls to members', async ({ page, request }) => {
  const makeUser = async suffix => {
    const response = await request.post(base + '/api/auth/register', { data: { name: 'Settings ' + suffix, email: 'settings-' + suffix.toLowerCase() + '@example.test', password: 'violet willow copper' } });
    expect(response.status()).toBe(201);
    return response.json();
  };
  const owner = await makeUser('Owner');
  const { token, user } = await makeUser('Member');
  const ownerAuth = { Authorization: 'Bearer ' + owner.token };
  const { team } = await (await request.post(base + '/api/teams', { headers: ownerAuth, data: { name: 'Settings workspace' } })).json();
  const bootstrap = await (await request.get(base + '/api/bootstrap', { headers: { ...ownerAuth, 'X-Team': String(team.id) } })).json();
  expect((await request.post(base + '/api/teams/join', { headers: { Authorization: 'Bearer ' + token }, data: { code: bootstrap.team.invite_code } })).ok()).toBe(true);
  await page.addInitScript(({ token, user, team, version }) => {
    localStorage.setItem('qc.token', token);
    localStorage.setItem('qc.team', String(team.id));
    localStorage.setItem('qc.welcomed.' + user.id, '1');
    localStorage.setItem('qc.seenVersion.' + user.id, version);
    localStorage.setItem('qc.launchDone.' + team.id, '1');
  }, { token, user, team, version });
  await page.goto(base + '/app');
  await page.getByRole('navigation', { name: 'Main', exact: true }).getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Settings', exact: true }).click();
  const index = page.getByRole('navigation', { name: 'Settings sections' });
  await expect(index).toBeVisible();
  // One topic per tab; choosing one moves focus to its heading
  for (const [name, heading] of [['Profile', 'Profile'], ['Appearance', 'Appearance'], ['Security', 'Account security'], ['Data & devices', 'Data & devices'], ['Plans & access', 'Plans & access']]) {
    await index.getByRole('button', { name, exact: true }).click();
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeFocused();
  }
  // Members don't see admin-only tabs or controls
  for (const name of ['Branding', 'Invite people', 'Calendar & holidays', 'Task workflow']) await expect(index.getByRole('button', { name, exact: true })).toHaveCount(0);
  await index.getByRole('button', { name: 'Security', exact: true }).click();
  await expect(page.getByText('Team security', { exact: true })).toHaveCount(0);
  await index.getByRole('button', { name: 'Appearance', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Change workspace look' })).toHaveCount(0);
  await index.getByRole('button', { name: 'Profile', exact: true }).click();
  await expect(page.locator('#settings-profile')).toHaveText('Your profile');
  await index.getByRole('button', { name: 'Password & sign-in', exact: true }).click();
  await expect(page.locator('#settings-password')).toHaveText('Change password');
  await index.getByRole('button', { name: 'Plans & access', exact: true }).click();
  await page.getByRole('button', { name: 'Compare Agram plans' }).click();
  await expect(page.getByRole('navigation', { name: 'Settings sections' })).toHaveCount(0);
});
