import { test, expect } from '@playwright/test';

const base = 'http://127.0.0.1:4173';
for (const colorScheme of ['light','dark']) {
  test('homepage and legal pages keep the cinematic palette in ' + colorScheme, async ({ page }) => {
    await page.setViewportSize({width:390,height:844});
    await page.emulateMedia({colorScheme, reducedMotion:'reduce'});
    await page.goto(base+'/home.html');
    await expect(page.locator('.cine-hero .downloads a').first()).toBeInViewport();
    const publicNav = page.getByRole('navigation',{name:'Explore the workspace'});
    await expect(publicNav.getByRole('link')).toHaveCount(4);
    await publicNav.getByRole('link',{name:'Conversations'}).click();
    await expect(page.getByRole('tabpanel',{name:'Messages'})).toBeVisible();
    // The cinematic site: a near-black stage in both schemes, the moving sunrise headline, downloads up top
    await expect(page.locator('#security')).toHaveCSS('background-color', 'rgb(10, 9, 14)');
    await expect(page.locator('.cine-hero')).toHaveCSS('background-color', 'rgb(7, 6, 10)');
    await expect(page.locator('#hero-title em')).toHaveCSS('color', 'rgba(0, 0, 0, 0)');
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(7, 6, 10)');
    await expect(page.locator('.cine-hero .downloads a')).toHaveCount(4);
    await page.goto(base+'/terms.html');
    const paper = 'rgb(7, 6, 10)';
    await expect(page.locator('body')).toHaveCSS('background-color',paper);
    await expect(page.getByRole('heading',{level:1,name:'Terms of service'})).toBeVisible();
    await page.getByRole('link',{name:'Privacy policy'}).first().click();
    await expect(page.getByRole('heading',{level:1,name:'Privacy policy'})).toBeVisible();
    await expect(page.locator('body')).toHaveCSS('background-color',paper);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  });
}
