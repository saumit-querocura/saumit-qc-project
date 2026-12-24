import { expect, test } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Someone without an account who tries to sign in is taken straight to sign-up, with what they typed kept.
const port = 22100 + Math.floor(Math.random() * 1800);
const base = 'http://127.0.0.1:' + port;
const cwd = fileURLToPath(new URL('../../server/', import.meta.url));
let dir, app;

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'agram-signin-signup-'));
  // Google settings are dummies: the test only reads the button's link and never leaves this server
  const env = { ...process.env, QC_DATA_DIR: dir, PORT: String(port), QC_PUBLIC_URL: 'https://agram.example.test', QC_GOOGLE_CLIENT_ID: 'test-client', QC_GOOGLE_CLIENT_SECRET: 'test-secret', QC_VERIFY_EMAIL: 'off', QC_PUSH: 'off', QC_DIGEST: 'off', QC_BACKUPS: 'off' };
  app = spawn(process.execPath, ['src/index.js'], { cwd, env, stdio: ['ignore', 'ignore', 'inherit'] });
  await expect.poll(() => fetch(base + '/api/health').then((r) => r.ok).catch(() => false), { timeout: 20000 }).toBe(true);
});
test.afterAll(async () => {
  if (app && app.exitCode === null && app.signalCode === null) await new Promise((r) => { app.once('exit', r); app.kill(); });
  if (dir) rmSync(dir, { recursive: true, force: true });
});

test('unknown email goes to sign-up with the details kept; a wrong password does not', async ({ page }) => {
  const email = `new-${Date.now()}@example.test`;
  await page.goto(base + '/app');
  const signIn = page.getByRole('button', { name: 'Sign in', exact: true });
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  await expect(page.getByText('No account yet? Continuing with Google creates one.')).toBeVisible();
  await expect(page.locator('form').getByRole('link', { name: 'Terms' })).toBeVisible();
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill('silver kite orange');
  await signIn.click();

  await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
  await expect(page.getByText('No account uses this email yet.')).toBeVisible();
  await expect(page.getByLabel('Email', { exact: true })).toHaveValue(email);
  await expect(page.getByLabel('Password', { exact: true })).toHaveValue('silver kite orange');
  await expect(page.getByLabel('Full name')).toBeFocused();
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  await page.getByLabel('Full name').fill('Neha Gupta');
  await page.getByRole('button', { name: /^Create account/ }).click();
  await expect(page.getByText('Create my Personal space')).toBeVisible({ timeout: 20000 });

  // The account exists now: a wrong password stays on the sign-in form
  await page.evaluate(() => localStorage.clear());
  await page.goto(base + '/app');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill('not the password');
  await signIn.click();
  await expect(page.getByText('Wrong email or password')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
});

test('an invite is kept when they continue with Google from the sign-in form', async ({ page }) => {
  await page.goto(base + '/app?join=DEADBEEF01');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Continue with Google' })).toHaveAttribute('href', /\?invite=DEADBEEF01&from=login$/);
});
