import { test, expect } from '@playwright/test';

for (const width of [320, 390, 1440]) {
  test(`guides stay readable and linked at ${width}px`, async ({ browser }) => {
    const page = await browser.newPage({ viewport: { width, height: 850 }, javaScriptEnabled: false, reducedMotion: 'reduce' });
    await page.goto('http://127.0.0.1:4173/blog.html');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Make work');
    await expect(page.locator('.blog-card')).toHaveCount(3);
    await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await page.locator('.blog-card').first().getByRole('heading').getByRole('link').click();
    await expect(page).toHaveURL(/\/blog\/plan-a-workday-when-priorities-change\.html$/);
    await expect(page.getByRole('navigation', { name: 'Breadcrumb' }).getByText('Guides')).toBeVisible();
    await expect(page.locator('.blog-prose section')).toHaveCount(4);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await page.close();
  });
}
