import { test, expect } from '@playwright/test';

const url = 'http://127.0.0.1:4173/home.html';

for (const colorScheme of ['light', 'dark']) {
  for (const width of [320, 390, 768, 1024, 1440]) {
    test('landing ' + colorScheme + ' at ' + width, async ({ browser }, info) => {
      const page = await browser.newPage({ viewport: { width, height: 900 }, colorScheme, reducedMotion: 'reduce' });
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.goto(url);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(/Task management, team chat and notes.*Don’t lose the thread/s);
      // One task, told step by step, with no clock on it
      await expect(page.locator('.when b')).toHaveText(['Tasks', 'Chat', 'Notebooks', '22 languages', 'Your AI', 'Done']);
      const plans = page.locator('#pricing');
      await expect(plans.getByRole('list', { name: 'Personal plans' }).getByRole('link')).toHaveCount(3);
      await expect(plans.getByRole('list', { name: 'Workspace plans' }).getByRole('link')).toHaveCount(4);
      await expect(plans.getByText('Free during early access', { exact: true })).toBeVisible();
      await expect(plans.getByText(/Student requires no proof during early access/)).toBeVisible();
      await page.evaluate(async () => { await document.fonts.ready; });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
      expect(overflow).toBe(false);
      await expect(page.locator('#hero-img')).toBeVisible();
      await expect.poll(() => page.locator('#hero-img').evaluate(el => el.complete && el.naturalWidth > 0)).toBe(true);
      // Downloads come right under the headline: Windows, Android and the browser
      const downloads = page.getByRole('region', { name: 'Get Agram' }).or(page.locator('#get'));
      await expect(downloads.getByRole('link')).toHaveCount(3);
      await expect(page.locator('a[href*="mac.html"]')).toHaveCount(0);
      await expect(downloads.getByRole('link', { name: /Windows/ })).toBeVisible();
      await expect(downloads.getByRole('link', { name: /Android/ })).toHaveAttribute('href', '/android.html');
      await expect(downloads.getByRole('link', { name: /Browser/ })).toHaveAttribute('href', '/app');
      // With "reduce motion" the yarn is already sewn: nothing left to draw, and no needle
      expect(await page.locator('.yarn mask path').evaluateAll(all => all.length > 9 && all.every(p => +p.getAttribute('stroke-dashoffset') === 0))).toBe(true);
      await expect(page.locator('.needle')).toHaveCount(0);
      await page.getByRole('tab', { name: 'Messages', exact: true }).click();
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
        await expect(menu).toBeFocused();
      }
      expect(errors).toEqual([]);
      if (width === 390 || width === 1440) {
        await page.goto(url);
        await page.screenshot({ path: info.outputPath('landing-' + colorScheme + '-' + width + '.png'), fullPage: true, animations: 'disabled' });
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
  // Demos that need JavaScript stay away; what they would show is written out
  for (const part of ['[data-try]', '[data-rewind]', '[data-langs]', '[data-fx]', '[data-make]']) await expect(page.locator(part)).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Send Priya the poster' })).toBeVisible();
  await expect(page.locator('[data-nbody]')).toContainText('sunrise poster');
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

for (const [width, colorScheme] of [[320, 'dark'], [1440, 'light']]) {
  test('pricing shows seven plans and opens from the homepage at ' + width, async ({ browser }) => {
    const page = await browser.newPage({ viewport: { width, height: 900 }, colorScheme, reducedMotion: 'reduce' });
    await page.goto(url);
    await page.getByRole('link', { name: /Compare all seven plans/ }).click();
    await expect(page).toHaveURL(/\/pricing\.html#compare$/);
    await expect(page.locator('.plan-card')).toHaveCount(7);
    for (const [plan, price] of [['Free Personal','₹0'], ['Student','₹0'], ['Personal Premium','₹99'], ['Teams','₹149'], ['Teams Pro','₹249'], ['Business','₹399'], ['Enterprise','Custom quote']]) {
      await expect(page.getByRole('article', { name: plan, exact: true }).locator('.plan-price strong')).toHaveText(price);
    }
    await expect(page.getByRole('region', { name: /Plan feature comparison/ }).getByRole('columnheader', { name: 'Teams Pro' })).toHaveCount(1);
    await expect(page.getByText('No automatic billing.', { exact: false }).first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await page.getByRole('link', { name: 'How verification will work' }).click();
    await expect(page).toHaveURL(/#student-verification$/);
    await expect(page.getByText(/without automated facial recognition/)).toBeVisible();
    await page.close();
  });
}

for (const colorScheme of ['light', 'dark']) {
  test('pricing typography stays readable and comparison keeps feature labels in ' + colorScheme, async ({ browser }) => {
    const page = await browser.newPage({ viewport: { width: 320, height: 800 }, colorScheme });
    await page.goto(url.replace('home.html', 'pricing.html'));
    const ratios = await page.evaluate(() => {
      function rgb(value) { return value.match(/[\d.]+/g).slice(0, 3).map(Number); }
      function luminance(value) {
        return rgb(value).map(c => c / 255).map(c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4)
          .reduce((sum, c, i) => sum + c * [.2126, .7152, .0722][i], 0);
      }
      return [['.plans-hero h1',' .plans-hero'], ['.plans-hero h1 em','.plans-hero'],
        ['.plan-launch p:last-child','.plan-launch'], ['.plan-primary','.plan-primary'],
        ['.plan-secondary','.plan-card'], ['.plan-card .btn.primary','.plan-card .btn.primary'],
        ['.plan-card .btn.secondary','.plan-card#student'], ['.plan-table-wrap tbody th','.plan-table-wrap tbody th'],
        ['.plan-table-wrap td[data-level="A"]','.plans-compare']].map(([text, container]) => {
        const fg = luminance(getComputedStyle(document.querySelector(text)).color);
        const bg = luminance(getComputedStyle(document.querySelector(container)).backgroundColor);
        return { text, ratio: (Math.max(fg, bg) + .05) / (Math.min(fg, bg) + .05) };
      });
    });
    for (const { text, ratio } of ratios) expect(ratio, text).toBeGreaterThanOrEqual(4.5);
    await page.getByRole('link', { name: 'Compare plans' }).click();
    await expect(page).toHaveURL(/#compare$/);
    const region = page.getByRole('region', { name: /Plan feature comparison/ });
    await region.focus();
    await expect(region).toBeFocused();
    const label = region.locator('tbody th').first();
    const before = await label.evaluate(el => el.getBoundingClientRect().left);
    await region.evaluate(el => { el.scrollLeft = el.scrollWidth; });
    expect(await label.evaluate(el => el.getBoundingClientRect().left)).toBeCloseTo(before, 0);
    expect(await region.evaluate(el => el.scrollLeft)).toBeGreaterThan(200);
    await page.close();
  });
}

test('typing a task finds the person, the day and how much it matters', async ({ page }) => {
  await page.goto(url);
  const card = page.locator('[data-card]'), box = page.getByLabel('Type a task, any way you like');
  await box.fill('urgent: call Meera about the hall by friday @kabir');
  await expect(card.getByRole('heading')).toHaveText('Call Meera about the hall');
  await expect(card.locator('[data-prio]')).toHaveText('Urgent');
  await expect(card.locator('[data-due]')).toHaveText('Friday');
  await expect(card.locator('[data-who]')).toHaveText('Kabir');
  await box.fill('<b>Hi</b>');
  await expect(card.getByRole('heading')).toHaveText('<b>Hi</b>');
  await expect(card.locator('[data-who]')).toHaveText('Nobody');
  await page.getByRole('button', { name: 'Book the hall tomorrow @Meera' }).click();
  await expect(card.locator('[data-due]')).toHaveText('Tomorrow');
});

test('a message becomes a task, a page goes back in time, and a task changes language', async ({ page }) => {
  await page.goto(url);
  await page.getByRole('button', { name: 'Make it a task' }).click();
  await expect(page.locator('[data-made]')).toBeVisible();
  for (const name of ['Confetti', 'Fireworks', 'Hearts', 'Rangoli']) await page.getByRole('button', { name }).click();
  const back = page.getByRole('slider');
  await back.focus();
  await page.keyboard.press('Home');
  await expect(page.locator('[data-nmeta]')).toContainText('Version 1');
  await expect(back).toHaveAttribute('aria-valuetext', /Version 1/);
  await page.keyboard.press('End');
  await expect(page.locator('[data-nbody]')).toContainText('sunrise poster');
  await page.getByRole('button', { name: 'Español' }).click();
  await expect(page.locator('[data-l0]')).toHaveAttribute('lang', 'es');
  await expect(page.getByRole('button', { name: 'Español' })).toHaveAttribute('aria-pressed', 'true');
});

test('all five Follings are here, and each says something when tapped', async ({ page }) => {
  await page.goto(url);
  const follings = page.locator('#follings');
  for (const name of ['Veylo', 'Mimri', 'Pelliko', 'Brackit', 'Zivelle']) {
    await follings.getByRole('button', { name }).click();
    await expect(follings.locator('.says:not(:empty)')).toHaveCount(1);
  }
  await expect(follings.getByText('Brackit says that’s called falling')).toBeVisible();
});

test('the yarn is sewn as the page is read, and catches up at the end', async ({ page }) => {
  await page.goto(url);
  const sewn = () => page.locator('.yarn mask path').evaluateAll(all => all.filter(p => +p.getAttribute('stroke-dashoffset') < 1).length);
  const all = await page.locator('.yarn mask path').count();
  expect(await sewn()).toBeLessThan(2);
  await page.locator('#languages').scrollIntoViewIfNeeded();
  await expect(page.locator('.needle.on')).toHaveCount(1);
  await page.evaluate(() => scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }));
  await expect.poll(sewn, { timeout: 15000 }).toBe(all);
});

test('pricing distinguishes available tiers from unreleased features and matches the app catalog', async ({ page }) => {
  const { PLAN_COMPARISON } = await import('../src/plan-catalog.js');
  await page.goto(url.replace('home.html', 'pricing.html'));
  const enterprise = page.getByRole('article', { name:'Enterprise', exact:true });
  await expect(enterprise.locator('.plan-roadmap')).toContainText('Planned, not available yet: Enterprise SSO');
  await expect(enterprise.locator('ul')).not.toContainText('SSO');
  const table = page.getByRole('table', { name:'Plan feature comparison' });
  for (const [feature, statuses] of PLAN_COMPARISON) {
    const row = table.getByRole('row').filter({ has:page.getByRole('rowheader', {name:feature,exact:true}) });
    await expect(row.getByRole('cell')).toHaveText(statuses);
  }
});
