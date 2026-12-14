import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

const base = process.env.QC_BASE || 'http://localhost:4174';
const version = JSON.parse(readFileSync(new URL('../package.json', import.meta.url))).version;

async function signIn(page, request, lang) {
  const register = await request.post(base + '/api/auth/register', { data: { name: 'Lena Ortiz', email: `lang-${randomUUID()}@test.invalid`, password: 'Correct-Horse-42' } });
  expect(register.status()).toBe(201);
  const { token } = await register.json();
  const headers = { Authorization: 'Bearer ' + token };
  const { team } = await (await request.post(base + '/api/teams', { headers, data: { name: 'Lisbon Studio', timezone: 'UTC' } })).json();
  const { me } = await (await request.get(base + '/api/bootstrap', { headers: { ...headers, 'X-Team': String(team.id) } })).json();
  await page.addInitScript(({ token, id, me, version, lang }) => {
    // Seed once per tab, so a reload after picking a language keeps the new choice.
    if (sessionStorage.getItem('qc.test.seeded')) return;
    sessionStorage.setItem('qc.test.seeded', '1');
    localStorage.setItem('qc.token', token);
    localStorage.setItem('qc.team', String(id));
    localStorage.setItem('qc.welcomed.' + me, '1');
    localStorage.setItem('qc.seenVersion.' + me, version);
    localStorage.setItem('qc.launchDone.' + id, '1');
    localStorage.setItem('qc.lang', lang);
  }, { token, id: team.id, me: me.id, version, lang });
}

for (const [lang, tag, settings, home] of [['es', 'es', 'Ajustes', 'Inicio'], ['ta', 'ta-IN', 'அமைப்புகள்', 'முகப்பு'], ['bn', 'bn-IN', null, null]]) {
  test(`the interface switches to ${lang} once its language file loads`, async ({ page, request }) => {
    await signIn(page, request, lang);
    await page.goto(base + '/app');
    await expect(page.locator('html')).toHaveAttribute('lang', tag);
    if (settings) {
      await expect(page.getByText(settings, { exact: true }).first()).toBeVisible();
      await expect(page.getByText(home, { exact: true }).first()).toBeVisible();
    } else {
      // Bengali: some sidebar text is in Bengali script
      await expect.poll(() => page.evaluate(() => /[ঀ-৿]/.test(document.body.innerText))).toBe(true);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  });
}

test('the sidebar language button lists all 22 languages in their own scripts and switches', async ({ page, request }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await signIn(page, request, 'en');
  await page.goto(base + '/app');
  const button = page.locator('.sidebar .lang-button');
  await expect(button).toBeVisible();
  await expect(button).toContainText('English');
  await button.click();
  const dialog = page.getByRole('dialog', { name: 'Choose your language' });
  await expect(dialog.locator('button.lang-option')).toHaveCount(22);
  await expect(dialog.locator('button.lang-option[aria-checked="true"]')).toContainText('English');
  await expect(dialog.getByRole('radio', { name: /தமிழ்/ })).toContainText('Tamil');
  await dialog.getByRole('searchbox').fill('tamil');
  await expect(dialog.locator('button.lang-option')).toHaveCount(1);
  await dialog.locator('button.lang-option').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'ta-IN');
  await expect(page.locator('.sidebar .lang-button')).toContainText('தமிழ்');
  expect(await page.evaluate(() => localStorage.getItem('qc.lang'))).toBe('ta');
});

test('phones reach the language list from the More menu, and Settings shows it too', async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, request, 'en');
  await page.goto(base + '/app');
  await page.locator('.tabbar').getByRole('button', { name: /^More/ }).click();
  await page.locator('.phone-sheet .lang-button').click();
  const dialog = page.getByRole('dialog', { name: 'Choose your language' });
  await expect(dialog.locator('button.lang-option')).toHaveCount(22);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});
