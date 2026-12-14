import { devices, expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

// Notebooks on a phone (the Android app shows the same screens): the page list scrolls to its last page with a finger.
const base = 'http://127.0.0.1:4174';
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
test.use({ ...devices['Pixel 7'] });

test('a long page list scrolls to the end with a swipe and opens the page you tap', async ({ page, request, context }) => {
  const r = await request.post(base + '/api/auth/register', { data: { name: 'Nia Rao', email: `nia-${Date.now()}@notes-test.invalid`, password: 'silver kite orange' } });
  expect(r.status()).toBe(201);
  const { token, user } = await r.json();
  const auth = { Authorization: 'Bearer ' + token };
  const { team } = await (await request.post(base + '/api/teams', { headers: auth, data: { name: 'Notes Co', timezone: 'UTC' } })).json();
  const headers = { ...auth, 'X-Team': String(team.id) };
  const made = await (await request.post(base + '/api/notebooks', { headers, data: { title: 'Field notes' } })).json();
  const nbId = made.notebook?.id || made.id;
  for (let i = 1; i <= 40; i++) expect((await request.post(`${base}/api/notebooks/${nbId}/pages`, { headers, data: { title: `Visit ${i}` } })).ok()).toBeTruthy();

  await page.addInitScript(({ token, id, me, version }) => {
    localStorage.setItem('qc.token', token); localStorage.setItem('qc.team', String(id));
    localStorage.setItem('qc.welcomed.' + me, '1'); localStorage.setItem('qc.launchDone.' + id, '1'); localStorage.setItem('qc.seenVersion.' + me, version);
  }, { token, id: team.id, me: user.id, version });
  await page.goto(base + '/app');
  const nav = page.getByRole('button', { name: /^Notebooks/ }).first();
  if (!(await nav.isVisible().catch(() => false))) await page.getByRole('button', { name: /More/ }).first().click();
  await page.getByRole('button', { name: /^Notebooks/ }).first().click();
  await page.getByText('Field notes', { exact: true }).first().click();
  await page.getByRole('button', { name: 'Show the page list' }).click();

  // One screen for the list: the page itself steps aside, and the list isn't squeezed into a small box
  await expect(page.locator('.nb-main')).toBeHidden();
  const head = await page.locator('.nb-tree-head').boundingBox();
  expect(head.height).toBeGreaterThan(40);

  // Swipe up with a finger until the last page clears the tab bar
  const cdp = await context.newCDPSession(page);
  const touch = (type, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: 200, y }] });
  const last = page.getByText('Visit 40', { exact: true });
  const tabbar = await page.locator('nav.tabbar').boundingBox();
  for (let k = 0; k < 12; k++) {
    const b = await last.boundingBox();
    if (b && b.y + b.height < tabbar.y) break;
    await touch('touchStart', 600);
    for (let y = 590; y >= 300; y -= 15) { await touch('touchMove', y); await page.waitForTimeout(16); }
    await touch('touchEnd');
    await page.waitForTimeout(300);
  }
  const b = await last.boundingBox();
  expect(b.y + b.height).toBeLessThan(tabbar.y);
  await expect(page.getByRole('button', { name: /Back to the page|Hide the page list/ })).toBeInViewport();
  await last.click();
  await expect(page.locator('.nb-tree')).toBeHidden();
  await expect(page.locator('.nb-title')).toHaveValue('Visit 40');
});
