import { test, expect } from '@playwright/test';

const url = 'http://127.0.0.1:4173/home.html';

for (const colorScheme of ['light', 'dark']) {
  for (const width of [320, 390, 768, 1024, 1440]) {
    test('landing ' + colorScheme + ' at ' + width, async ({ browser }, info) => {
      const page = await browser.newPage({ viewport: { width, height: 900 }, colorScheme, reducedMotion: 'reduce' });
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.goto(url);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(/Bring everything.*into focus/s);
      await expect(page.locator('.day-step')).toHaveCount(3);
      const pricing = page.getByRole('region', { name: /Find the right fit/ });
      await expect(pricing.locator('.pricing-card')).toHaveCount(3);
      await expect(pricing.getByRole('heading', { name: 'Agram for Students' })).toBeVisible();
      await expect(pricing.getByRole('heading', { name: 'Agram for Individual Teams' })).toBeVisible();
      await expect(pricing.getByRole('heading', { name: 'Agram for Business' })).toBeVisible();
      await expect(pricing.getByText('Plans coming soon')).toBeVisible();
      await expect(pricing.getByRole('link', { name: 'Explore Agram' })).toHaveAttribute('href', '/app');
      expect(await pricing.locator('.pricing-grid').evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').length)).toBe(width <= 760 ? 1 : 3);
      await page.evaluate(async () => { await document.fonts.ready; });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
      expect(overflow).toBe(false);
      await expect(page.locator('#hero-img')).toBeVisible();
      await expect.poll(() => page.locator('#hero-img').evaluate(el => el.complete && el.naturalWidth > 0)).toBe(true);
      await page.getByRole('button', { name: 'Dark', exact: true }).click();
      await expect(page.locator('#hero-img')).toHaveAttribute('src', /boarddark/);
      await expect.poll(() => page.locator('#hero-img').evaluate(el => el.complete && el.naturalWidth > 0)).toBe(true);
      await page.getByRole('button', { name: 'Light', exact: true }).click();
      await page.getByRole('link', { name: /Explore messaging/ }).click();
      await expect(page.getByRole('tabpanel', { name: 'Messages' })).toBeVisible();
      await page.getByRole('tab', { name: 'Messages' }).focus();
      await page.keyboard.press('ArrowRight');
      await expect(page.getByRole('tabpanel', { name: 'Notebooks' })).toBeVisible();
      if (width < 864) {
        const menu = page.getByRole('button', { name: 'Menu', exact: true });
        await menu.click();
        await expect(menu).toHaveAttribute('aria-expanded', 'true');
        await page.keyboard.press('Escape');
        await expect(menu).toHaveAttribute('aria-expanded', 'false');
      }
      expect(errors).toEqual([]);
      if (width === 390 || width === 1440) {
        await page.goto(url);
        await page.screenshot({ path: info.outputPath('landing-' + colorScheme + '-' + width + '.png'), fullPage: true, animations: 'disabled' });
        await page.goto(url + '#pricing');
        await page.mouse.move(0, 0);
        await pricing.screenshot({ path: info.outputPath('pricing-' + colorScheme + '-' + width + '.png'), animations: 'disabled' });
      }
      await page.close();
    });
  }
}

test('without JavaScript, content and navigation remain available', async ({ browser }) => {
  const page = await browser.newPage({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
  await page.goto(url);
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  await expect(page.locator('#p-chat')).toBeVisible();
  await expect(page.locator('#p-notes')).toBeVisible();
  await page.locator('.nav-links a[href="#pricing"]').click();
  await expect(page).toHaveURL(/#pricing$/);
  await expect(page.getByRole('region', { name: /Find the right fit/ }).getByRole('link', { name: 'Explore Agram' })).toBeVisible();
  await page.close();
});

test('interactive project moves, completes, reopens and resets without a backend', async ({ page }) => {
  await page.goto(url);
  await expect(page.locator('#playground')).toBeVisible();
  await expect(page.locator('#play-count')).toHaveText('0 / 3 done');
  for (const name of ['Shape the launch brief', 'Sketch the landing page']) {
    await page.getByRole('button', { name: 'Move ' + name + ' to In progress' }).click();
    await expect(page.locator('[data-stage="1"]').getByRole('heading', { name })).toBeVisible();
    const finish = page.getByRole('button', { name: 'Move ' + name + ' to Done' });
    await expect(finish).toBeFocused();
    await page.keyboard.press('Enter');
  }
  await page.getByRole('button', { name: 'Move Share the meeting notes to Done' }).click();
  await expect(page.locator('#play-count')).toHaveText('3 / 3 done');
  await expect(page.locator('#play-status')).toContainText('Everything is in focus');
  await expect(page.locator('#play-progress')).toHaveJSProperty('value', 3);
  await page.getByRole('button', { name: 'Move Shape the launch brief to To do' }).click();
  await expect(page.locator('#play-count')).toHaveText('2 / 3 done');
  await page.getByRole('button', { name: /Reset demo/ }).click();
  await expect(page.locator('#play-count')).toHaveText('0 / 3 done');
  await expect(page.locator('[data-stage="0"] .play-task')).toHaveCount(2);
  await expect(page.locator('[data-stage="1"] .play-task')).toHaveCount(1);
  await expect(page.locator('[data-stage="2"] .play-task')).toHaveCount(0);
});
