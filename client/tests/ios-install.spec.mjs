import { test, expect } from '@playwright/test';

const base = 'http://127.0.0.1:4173';

test('iPhone size: download section offers a Home Screen install without an App Store claim', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(base + '/home.html#download');
  const installLink = page.getByRole('link', { name: /iPhone & iPad.*Add to Home Screen/ });
  await expect(installLink).toHaveAttribute('href', './ios.html');
  await installLink.click();
  await expect(page).toHaveURL(base + '/ios.html');
  await expect(page.getByRole('heading', { name: 'Agram for iPhone and iPad' })).toBeVisible();
  await expect(page.getByText('Open as Web App', { exact: true })).toBeVisible();
  await expect(page.getByText(/Notifications require iOS or iPadOS 16.4/i)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open Agram', exact: true })).toHaveAttribute('href', '/app');
  await expect(page.getByRole('link', { name: 'Apple’s iPad instructions' })).toHaveAttribute('href', /^https:\/\/support\.apple\.com\//);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('production bundle contains standalone Agram launch metadata and a valid Home Screen icon', async ({ request }) => {
  const entry = await request.get(base + '/index.html');
  expect(entry.ok()).toBeTruthy();
  const markup = await entry.text();
  expect(markup).toMatch(/name="apple-mobile-web-app-title" content="Agram"/);
  expect(markup).toMatch(/rel="apple-touch-icon"[^>]*href="\.\/icons\/icon-192\.png"/);
  expect(markup.match(/viewport-fit=cover/g)).toHaveLength(1);
  const manifest = await request.get(base + '/manifest.webmanifest');
  expect(manifest.ok()).toBeTruthy();
  expect(await manifest.json()).toMatchObject({
    id: './',
    start_url: './app',
    scope: './',
    display: 'standalone',
  });
  const icon = await request.get(base + '/icons/icon-192.png');
  expect(icon.ok()).toBeTruthy();
  const bytes = await icon.body();
  expect(bytes.readUInt32BE(16)).toBe(192);
  expect(bytes.readUInt32BE(20)).toBe(192);
});
