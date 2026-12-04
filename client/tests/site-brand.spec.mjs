import { test, expect } from '@playwright/test';

const base = 'http://127.0.0.1:4173';
for (const colorScheme of ['light','dark']) {
  test('public pages share the Agram palette in ' + colorScheme, async ({ page }) => {
    await page.setViewportSize({width:390,height:844});
    await page.emulateMedia({colorScheme, reducedMotion:'reduce'});
    await page.goto(base+'/home.html');
    const publicNav = page.getByRole('navigation',{name:'Explore the workspace'});
    await expect(publicNav.getByRole('link')).toHaveCount(4);
    await publicNav.getByRole('link',{name:'Conversations'}).click();
    await expect(page.getByRole('tabpanel',{name:'Messages'})).toBeVisible();
    const security = page.locator('#security');
    await expect(security).toHaveCSS('background-color', 'rgb(7, 31, 72)');
    const paper = await page.locator('body').evaluate(el => getComputedStyle(el).backgroundColor);
    await page.goto(base+'/terms.html');
    await expect(page.locator('body')).toHaveCSS('background-color',paper);
    await expect(page.getByRole('heading',{level:1,name:'Terms of service'})).toBeVisible();
    await page.getByRole('link',{name:'Privacy policy'}).first().click();
    await expect(page.getByRole('heading',{level:1,name:'Privacy policy'})).toBeVisible();
    await expect(page.locator('body')).toHaveCSS('background-color',paper);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  });
}
