import { expect, test } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// A brand-new person opens a notebook template link: they sign up, confirm their email (the page reloads), make a
// workspace and answer the welcome questions. The template must still be waiting for them at the end.
const port = 20100 + Math.floor(Math.random() * 1800);
const base = 'http://127.0.0.1:' + port;
const cwd = fileURLToPath(new URL('../../server/', import.meta.url));
let dir, app, outbox;

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'agram-template-signup-'));
  outbox = join(dir, 'outbox.jsonl');
  const env = { ...process.env, QC_DATA_DIR: dir, PORT: String(port), QC_PUBLIC_URL: base, QC_MAIL_TEST_LOG: outbox, QC_SIGNUPS_PER_HOUR: '1000', QC_PUSH: 'off', QC_DIGEST: 'off', QC_BACKUPS: 'off' };
  delete env.QC_VERIFY_EMAIL;
  app = spawn(process.execPath, ['src/index.js'], { cwd, env, stdio: ['ignore', 'ignore', 'inherit'] });
  await expect.poll(() => fetch(base + '/api/health').then((r) => r.ok).catch(() => false)).toBe(true);
});
test.afterAll(async () => {
  if (app && app.exitCode === null && app.signalCode === null) await new Promise((r) => { app.once('exit', r); app.kill(); });
  if (dir) rmSync(dir, { recursive: true, force: true });
});

test('new person: template link → sign up → confirm email → workspace → welcome → the template opens', async ({ page }) => {
  const email = `newbie-${Date.now()}@example.test`;
  await page.goto(base + '/t/class-12');
  await page.getByRole('button', { name: 'Create an account' }).first().click();
  await page.getByLabel('Full name').fill('Neha Gupta');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill('silver kite orange');
  await page.getByRole('button', { name: /^Create account/ }).click();

  // Confirm the email: the code arrives by mail, and confirming reloads the page
  await expect.poll(() => existsSync(outbox) && readFileSync(outbox, 'utf8').includes(email), { timeout: 15000 }).toBe(true);
  const mail = readFileSync(outbox, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).reverse().find((m) => m.to === email);
  const code = mail.text.match(/\b(\d{3}\s?\d{3})\b/)[1].replace(/\s/, '');
  await page.getByLabel('Code').fill(code);
  await page.getByLabel('Code').press('Enter');

  // Choose a workspace, then answer (skip) the welcome questions
  await page.getByText('Create my Personal space').click({ timeout: 20000 });
  await page.getByRole('button', { name: 'Skip for now' }).click();

  const dialog = page.getByRole('dialog', { name: 'Start a notebook from a template' });
  await expect(dialog).toContainText('18 pages');
  await expect(page.locator('body.touring')).toHaveCount(0); // the product tour waits; it doesn't pull them away
  await dialog.getByRole('button', { name: 'Create notebook' }).click();
  await expect(page.getByText('Class 12 is ready')).toBeVisible({ timeout: 20000 });
  await expect(page.getByRole('heading', { name: 'Physics' }).first()).toBeVisible();

  // Done: it isn't offered again after a reload
  await page.reload();
  await page.waitForTimeout(1500);
  await expect(dialog).toHaveCount(0);
});
