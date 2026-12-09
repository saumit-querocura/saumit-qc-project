import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const base = process.env.AGRAM_TEST_URL || 'http://127.0.0.1:4174';
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

test.use({ viewport: { width: 320, height: 570 }, hasTouch: true, isMobile: true });

test('Tivetti leads a responsive, keyboard-friendly welcome tour', async ({ page, request }, info) => {
  const signUp = await request.post(base + '/api/auth/register', { data: {
    name: 'Aster Singh', email: `guide-${randomUUID()}@test.invalid`, password: 'rose crane violet',
  } });
  expect(signUp.status()).toBe(201);
  const { token } = await signUp.json();
  const headers = { Authorization: `Bearer ${token}` };
  const makeTeam = await request.post(base + '/api/teams', { headers, data: { name: 'Northstar Studio', timezone: 'UTC' } });
  expect(makeTeam.ok()).toBeTruthy();
  const { team } = await makeTeam.json();
  const boot = await request.get(base + '/api/bootstrap', { headers: { ...headers, 'X-Team': String(team.id) } });
  const { me } = await boot.json();
  await page.addInitScript(({ token, teamId, meId, version }) => {
    localStorage.setItem('qc.token', token);
    localStorage.setItem('qc.team', String(teamId));
    localStorage.setItem('qc.seenVersion.' + meId, version);
    localStorage.setItem('qc.launchDone.' + teamId, '1');
  }, { token, teamId: team.id, meId: me.id, version });

  await page.goto(base + '/app');
  // New accounts first get a few skippable questions; skipping them starts the tour
  await expect(page.getByRole('dialog', { name: /What should we call you/ })).toBeVisible();
  await page.getByRole('button', { name: 'Skip for now' }).click();
  const sheet = page.locator('.tour-layer[role=dialog]');
  const headline = sheet.getByRole('heading');
  const guide = sheet.locator('.tivetti-stage');
  await expect(headline).toHaveText(/Welcome to/);
  await expect(headline).toBeFocused();
  await expect(guide).toContainText('Tivetti');
  await expect(guide).toHaveAttribute('data-beat', 'twirl');
  await expect(sheet.getByRole('button', { name: /replay/i })).toHaveCount(0);
  await expect(guide.locator('.tivetti-breath')).toHaveCSS('animation-name', 'tivetti-breath');
  await expect(guide.locator('.tivetti-breath')).toHaveCSS('animation-iteration-count', 'infinite');
  await expect(guide.locator('.tivetti-eyes')).toHaveCSS('animation-name', 'tivetti-blink');
  await expect(guide.locator('.tivetti-foot-left')).toHaveCSS('animation-name', 'tivetti-step-left');
  await expect(guide.locator('.tivetti-foot-right')).toHaveCSS('animation-name', 'tivetti-step-right');
  await page.keyboard.press('Shift+Tab');
  await expect(sheet.getByRole('button', { name: 'Start the tour' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(sheet.getByRole('button', { name: 'Skip tour' })).toBeFocused();
  await page.screenshot({ path: info.outputPath('tivetti-welcome.png'), animations: 'disabled' });

  await page.keyboard.press('ArrowRight');
  await expect(headline).toHaveText('Your team');
  await expect(guide).toHaveAttribute('data-beat', 'sway');
  await sheet.getByRole('button', { name: 'Next' }).tap();
  await expect(headline).toHaveText('Create and assign tasks');
  await expect(guide).toHaveAttribute('data-beat', 'hop');
  const practice = sheet.getByRole('group', { name: /Tiny rehearsal/ });
  await practice.getByRole('button', { name: 'Messages' }).tap();
  await expect(practice.getByRole('status')).toContainText('Try Create');
  await practice.getByRole('button', { name: 'Create' }).tap();
  await expect(practice.getByRole('status')).toContainText('Nothing was added');
  await expect(guide).toHaveAttribute('data-beat', 'rise');
  await expect(headline).toHaveText('Create and assign tasks');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(guide.locator('.tivetti-breath')).toHaveCSS('animation-name', 'none');
  await expect(guide.locator('.tivetti-actor')).toHaveCSS('animation-name', 'none');

  await page.locator('html').evaluate(el => el.setAttribute('data-no-playful', ''));
  await expect(guide).not.toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Back' })).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await expect(headline).toHaveText('Your team');
  const fits = await sheet.locator('.guide-card').evaluate(el => {
    const r = el.getBoundingClientRect();
    return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight;
  });
  expect(fits).toBeTruthy();

  await page.keyboard.press('Escape');
  await expect(sheet).not.toBeVisible();
  await expect.poll(() => page.evaluate(id => localStorage.getItem('qc.welcomed.' + id), me.id)).toBe('1');
  await page.evaluate(() => window.dispatchEvent(new Event('qc:tour')));
  await expect(headline).toHaveText(/Welcome to/);
});
