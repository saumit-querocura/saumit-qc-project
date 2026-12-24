import { test, expect } from '@playwright/test';

const base = 'http://127.0.0.1:4173';
for (const colorScheme of ['light','dark']) {
  test('homepage and legal pages keep the cinematic palette in ' + colorScheme, async ({ page }) => {
    await page.setViewportSize({width:390,height:844});
    await page.emulateMedia({colorScheme, reducedMotion:'reduce'});
    await page.goto(base+'/home.html');
    // Windows, Android and the browser are all on a phone's first screen, in solid buttons
    const downloads = page.locator('.cine-hero .downloads a');
    await expect(downloads).toHaveCount(3);
    for (const name of [/Windows/, /Android/, /Browser/]) {
      const link = downloads.filter({hasText:name});
      await expect(link).toBeInViewport({ratio:1});
      await expect(link).toHaveCSS('background-color', 'rgb(251, 243, 230)');
      await expect(link).toHaveCSS('color', 'rgb(11, 10, 15)');
    }
    // Agram's own colours, the same in both schemes: the near-black stage, the moving sunrise headline,
    // and a day that goes from red to green
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(7, 6, 10)');
    await expect(page.locator('.cine-hero')).toHaveCSS('background-color', 'rgb(7, 6, 10)');
    await expect(page.locator('.huge')).toHaveCSS('color', 'rgba(0, 0, 0, 0)');
    await expect(page.locator('.huge')).toHaveCSS('background-image', /rgb\(255, 90, 74\).*rgb\(255, 154, 46\).*rgb\(255, 216, 77\).*rgb\(89, 222, 143\)/);
    await expect(page.locator('.finish')).toHaveCSS('background-image', /rgb\(255, 74, 61\).*rgb\(255, 138, 31\).*rgb\(255, 210, 63\).*rgb\(56, 210, 122\)/);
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
