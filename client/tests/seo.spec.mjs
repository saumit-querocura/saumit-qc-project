import { test, expect } from '@playwright/test';
import { articles } from '../site-content/articles.mjs';

// The guides index lists the newest guide first
const newest = [...articles].sort((a, b) => b.published.localeCompare(a.published))[0];
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

for (const width of [320, 390, 1440]) {
  test(`guides stay readable and linked at ${width}px`, async ({ browser }) => {
    const page = await browser.newPage({ viewport: { width, height: 850 }, javaScriptEnabled: false, reducedMotion: 'reduce' });
    await page.goto('http://127.0.0.1:4173/blog.html');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Make work');
    await expect(page.locator('.blog-card')).toHaveCount(articles.length);
    await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await page.locator('.blog-card').first().getByRole('heading').getByRole('link').click();
    await expect(page).toHaveURL(new RegExp(`/blog/${escapeRe(newest.slug)}\\.html$`));
    await expect(page.getByRole('navigation', { name: 'Breadcrumb' }).getByText('Guides')).toBeVisible();
    await expect(page.locator('.blog-prose section')).toHaveCount(newest.sections.length);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await page.close();
  });
}

for (const width of [320, 1440]) {
  test(`use cases, templates and the Spanish home stay readable and lead to sign-up at ${width}px`, async ({ browser }) => {
    const page = await browser.newPage({ viewport: { width, height: 850 }, javaScriptEnabled: false, reducedMotion: 'reduce' });
    for (const [url, heading] of [['/solutions/team-chat-app.html', /team chat app/i], ['/templates/meeting-notes-template.html', /meeting notes template/i], ['/es/', /Tareas, chat de equipo/]]) {
      await page.goto('http://127.0.0.1:4173' + url);
      await expect(page.getByRole('heading', { level: 1 })).toContainText(heading);
      const start = page.locator('a[href^="/app?signup=1"]').first();
      await expect(start).toBeVisible();
      expect(await start.getAttribute('href')).toMatch(/via=/);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    }
    await page.close();
  });
}
