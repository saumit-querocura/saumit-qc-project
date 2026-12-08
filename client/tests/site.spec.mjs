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
      await page.getByRole('button', { name: 'Dark', exact: true }).click();
      await expect(page.locator('#hero-img')).toHaveAttribute('src', /boarddark/);
      await expect.poll(() => page.locator('#hero-img').evaluate(el => el.complete && el.naturalWidth > 0)).toBe(true);
      await page.getByRole('button', { name: 'Light', exact: true }).click();
      await page.getByRole("tab", { name: /Get a decision/ }).click();
      await page.getByRole('link', { name: 'Messages and calls', exact: true }).click();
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
  await expect(page.locator("[data-chapter-panel]:visible")).toHaveCount(3);
  await expect(page.locator(".chapter-tabs")).toBeHidden();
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

test('Mac page waits for a matching published installer for each architecture', async ({page}) => {
  const endpoint = 'https://api.github.com/repos/saumit-querocura/saumit-qc-project/releases/tags/agram-macos';
  const root = 'https://github.com/saumit-querocura/saumit-qc-project/releases/download/agram-macos/';
  const asset = (arch) => {
    const name = `Agram-mac-9.8.7-${arch}.dmg`;
    return {name, state:'uploaded', size:100000, browser_download_url:root+name};
  };
  const valid = {name:'Agram for Mac v9.8.7', tag_name:'agram-macos', draft:false, assets:[asset('arm64'),asset('x64')]};
  let mode = 'absent';
  await page.route(endpoint, route => {
    if (mode === 'absent') return route.fulfill({status:404, json:{}});
    const assets = mode === 'partial' ? [asset('arm64')] : mode === 'untrusted' ? [asset('arm64'), {...asset('x64'),browser_download_url:'https://example.invalid/dmg'}] : valid.assets;
    return route.fulfill({status:200,json:{...valid,assets}});
  });
  await page.goto(url);
  await expect(page.getByRole('link',{name:/Windows Download installer/})).toHaveAttribute('href', /releases\/latest\/download\/Agram-Setup\.exe$/);
  const load = async (next) => {
    mode = next;
    const checked = page.waitForResponse(endpoint);
    if (next === 'absent') await page.getByRole('link',{name:/macOS Check availability/}).click();
    else await page.reload();
    await checked;
  };
  const downloads = page.locator('#mac-installers');
  for (const state of ['absent','partial','untrusted']) {
    await load(state);
    await expect(downloads).toBeHidden();
    await expect(page.getByRole('status')).toHaveText(/once published/);
  }
  await load('signed');
  await expect(page.getByRole('status')).toContainText('Apple-notarized');
  await expect(page.getByRole('link',{name:'Download for Apple silicon'})).toHaveAttribute('href',asset('arm64').browser_download_url);
  await expect(page.getByRole('link',{name:'Download for Intel'})).toHaveAttribute('href',asset('x64').browser_download_url);
  await page.setViewportSize({width:320,height:720});
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(321);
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

test('day walkthrough supports deep links, keyboard, and full-size previews', async ({ page }) => {
  await page.goto(url + '#story-discuss');
  const tour = page.getByRole('tablist', { name: 'A day in Agram' });
  const discuss = tour.getByRole('tab', { name: /Get a decision/ });
  await expect(discuss).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tabpanel', {name: /Get a decision/})).toBeVisible();
  await discuss.focus();
  await page.keyboard.press('End');
  const handoff = tour.getByRole('tab', { name: /Pass it on/ });
  await expect(handoff).toBeFocused();
  await expect(page.locator('[data-chapter-panel]:visible')).toHaveCount(1);
  const notes = page.getByRole('tabpanel', {name:/Pass it on/});
  await expect(notes.getByRole('link', { name: 'Open full preview: Shared notebooks' })).toHaveAttribute('href', /notebook\.webp/);
  await notes.getByRole('link', {name:'Shared notebooks', exact:true}).click();
  await expect(page.getByRole('tab', {name:'Notebooks', exact:true})).toBeFocused();
  await expect(page).toHaveURL(/#p-notes$/);
  await page.evaluate(() => {location.hash = 'story-plan';});
  await expect(tour.getByRole('tab', { name: /Pick a priority/ })).toHaveAttribute('aria-selected', 'true');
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

test('search guides are linked, canonical, and readable at phone width', async ({ page, request }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto(url);
  await page.getByRole('link', { name: 'Set up a project board for a small team' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Set up a first project board for a small team');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://agram.querocura.com/small-team-project-management.html');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(321);
  await page.getByRole('link', { name: 'Turn a chat message into a task' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('How to turn a chat message into an assigned task');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://agram.querocura.com/turn-chat-into-tasks.html');
  const schema = JSON.parse(await page.locator('script[type="application/ld+json"]').textContent());
  expect(schema['@graph'].map(entry => entry['@type'])).toEqual(['Article', 'BreadcrumbList']);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(321);
  const sitemap = await (await request.get(new URL('/sitemap.xml', url).href)).text();
  for (const name of ['small-team-project-management', 'turn-chat-into-tasks', 'android']) {
    expect(sitemap).toContain('<loc>https://agram.querocura.com/' + name + '.html</loc>');
  }
  expect(sitemap).not.toMatch(/<loc>[^<]+\/(app|index\.html)<\/loc>/);
});

test('product reference and campus guide can be read without JavaScript', async ({ browser, request }) => {
  const context = await browser.newContext({ javaScriptEnabled:false, viewport:{width:320,height:800} });
  try {
    const page = await context.newPage();
    await page.goto(url);
    await page.getByRole('link',{name:'About Agram',exact:true}).click();
    await expect(page.getByRole('heading',{level:1})).toHaveText('What is Agram?');
    await expect(page.getByText(/Enterprise SSO and automated provisioning are listed as planned/)).toBeVisible();
    const schema = JSON.parse(await page.locator('script[type="application/ld+json"]').textContent());
    expect(schema['@graph'][0].mainEntity['@id']).toBe('https://agram.querocura.com/#app');
    await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href','https://agram.querocura.com/about.html');
    await page.getByRole('link',{name:'Plan a campus club event',exact:true}).click();
    await expect(page.getByRole('heading',{level:1})).toHaveText('A campus club event planning checklist');
    await expect(page.getByRole('heading',{name:'Event day: keep a short run sheet'})).toBeVisible();
    const sitemap = await (await request.get(new URL('/sitemap.xml',url).href)).text();
    for (const slug of ['about','campus-event-planning']) expect(sitemap).toContain('<loc>https://agram.querocura.com/'+slug+'.html</loc>');
  } finally { await context.close(); }
});

test('mobile preview loads one small board image and keeps the full-size link', async ({ browser }) => {
  const page = await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:2});
  const requested = [];
  page.on('request',req=>{if (/\/site\/img\/board(-\d+)?\.webp/.test(req.url())) requested.push(req.url());});
  try {
    await page.goto(url);
    const img = page.locator('#hero-img');
    await expect.poll(()=>img.evaluate(el=>el.complete ? el.currentSrc : '')).toMatch(/board-960\.webp/);
    expect(requested).toHaveLength(1);
    await expect(page.getByRole('link',{name:'Open the full team board preview'})).toHaveAttribute('href',/board\.webp/);
    await page.getByRole('button',{name:'Dark',exact:true}).click();
    await expect.poll(()=>img.evaluate(el=>el.complete ? el.currentSrc : '')).toMatch(/boarddark-960\.webp/);
    await expect(page.getByRole('link',{name:'Open the full team board preview'})).toHaveAttribute('href',/boarddark\.webp/);
  } finally { await page.close(); }
});

test('planning template is discoverable and downloadable without signing in', async ({ page, request }) => {
  await page.goto(url);
  await page.getByRole('link',{name:'Download a weekly team planning template'}).click();
  await expect(page.getByRole('heading',{level:1})).toHaveText('Weekly team planning template');
  await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', 'https://agram.querocura.com/weekly-team-planning-template.html');
  const link = page.getByRole('link',{name:'Download the template'});
  const download = page.waitForEvent('download');
  await link.click();
  expect((await download).suggestedFilename()).toBe('agram-weekly-team-plan.txt');
  const file = await request.get(new URL(await link.getAttribute('href'),url).href);
  expect(file.ok()).toBe(true);
  expect(await file.text()).toContain('Task | Owner | Due | Depends on | Done when');
  const sitemap = await request.get(new URL('/sitemap.xml',url).href);
  expect(await sitemap.text()).toContain('<loc>https://agram.querocura.com/weekly-team-planning-template.html</loc>');
});
