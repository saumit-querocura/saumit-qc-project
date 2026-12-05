import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

const {version} = JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8'));
const base = 'http://127.0.0.1:4175';
const ownerEmail = 'owner@example.test';

test('product stats are private, show historical data honestly, and count website/Windows separately', async ({ page,browser,request },info) => {
  await page.setViewportSize({width:1440,height:900});
  const browserHeaders = { Host:'agram.example.test','User-Agent':'Mozilla/5.0 Chrome/123.1','Sec-Fetch-Dest':'document','Referer':'https://www.google.com/search?q=private' };
  expect((await request.get(base+'/',{headers:browserHeaders})).headers()['x-agram-page']).toBe('site');
  expect((await request.get(base+'/privacy.html',{headers:browserHeaders})).ok()).toBeTruthy();
  await request.get(base+'/terms.html',{headers:{...browserHeaders,'Sec-GPC':'1'}});
  await request.get(base+'/home.html',{headers:{...browserHeaders,'Sec-Purpose':'prefetch'}});

  const createAccount = async (name,email) => {
    const r = await request.post(base+'/api/auth/register',{data:{name,email,password:'silver kite orange'}});
    expect(r.status()).toBe(201);
    return (await r.json()).token;
  };
  const owner = await createAccount('Product Owner',ownerEmail);
  const stranger = await createAccount('Other Admin','other@example.test');
  const makeWorkspace = async token => {
    const Authorization = 'Bearer '+token;
    const r = await request.post(base+'/api/teams',{headers:{Authorization},data:{name:'Stats Studio',timezone:'UTC'}});
    expect(r.ok()).toBeTruthy();
    const {team} = await r.json();
    const headers = {Authorization,'X-Team':String(team.id)};
    const {me} = await (await request.get(base+'/api/bootstrap',{headers})).json();
    return { headers, team:team.id, user:me.id };
  };
  const ow = await makeWorkspace(owner);
  const other = await makeWorkspace(stranger);
  expect((await request.get(base+'/api/product-stats',{headers:other.headers})).status()).toBe(404);
  expect((await request.get(base+'/api/product-stats/downloads',{headers:other.headers})).status()).toBe(404);
  expect((await request.get(base+'/api/product-stats')).status()).toBe(401);
  expect((await (await request.get(base+'/api/product-stats/access',{headers:other.headers})).json()).allowed).toBe(false);
  const id = 'AgramRandomInstallationId012345';
  const post = (agent,ver) => request.post(base+'/api/product-stats/windows',{headers:{...other.headers,'User-Agent':agent},data:{installation_id:id,version:ver}});
  expect((await post('Windows Chrome','2.17.0')).status()).toBe(404);
  expect((await post('Windows Electron/37','2.17.0')).status()).toBe(204);
  expect((await post('Windows Electron/37','2.18.0')).status()).toBe(204);
  const snapshot = await request.get(base+'/api/product-stats?days=90',{headers:ow.headers});
  expect(snapshot.headers()['cache-control']).toContain('no-store');
  const data = await snapshot.json();
  expect(data.accounts.total).toBe(2);
  expect(data.website.pageviews).toBe(2);
  expect(data.website.visitor_days).toBe(1);
  expect(data.windows.total).toBe(1);
  expect(data.windows.versions).toEqual([{version:'2.18.0',n:1}]);
  expect(data.series[0].views).toBeNull();
  expect(JSON.stringify(data)).not.toContain(ownerEmail);

  await page.addInitScript(({token,team,user,version})=>{
    localStorage.setItem('qc.token',token);
    localStorage.setItem('qc.team',String(team));
    localStorage.setItem('qc.welcomed.'+user,'1');
    localStorage.setItem('qc.seenVersion.'+user,version);
    localStorage.setItem('qc.launchDone.'+team,'1');
  },{token:owner,team:ow.team,user:ow.user,version});
  // Fixture for third-party history; the server's real payload filtering is tested separately.
  await page.route('**/api/product-stats/downloads', route=>route.fulfill({json:{
    available:true,total:42,checked_at:'2026-12-04T00:00:00.000Z',releases:[{tag:'v2.17.0',published_at:'2026-12-01',downloads:42}],
  }}));
  let accessChecks = 0;
  await page.route('**/api/product-stats/access', route => {
    accessChecks++;
    return accessChecks === 1 ? route.fulfill({status:503, json:{error:'Temporary startup issue'}}) : route.continue();
  });
  await page.goto(base+'/app');
  const shortcut = page.locator('.topbar').getByRole('button',{name:'Open product analytics'});
  await expect(shortcut).toBeVisible();
  expect(accessChecks).toBeGreaterThanOrEqual(2);
  const pos = await shortcut.boundingBox();
  expect(pos.x).toBeGreaterThan(1000);
  await shortcut.click();
  const modal = page.getByRole('dialog',{name:'Product stats'});
  await expect(modal.getByText('Agram by the numbers')).toBeVisible();
  const sheet = await modal.boundingBox();
  expect(Math.abs(sheet.x + sheet.width - 1440)).toBeLessThan(2);
  const compare = modal.getByRole('region',{name:'What changed?'});
  await expect(compare).toBeVisible();
  await expect(compare.getByText('Not comparable').first()).toBeVisible();
  await expect(modal.locator('.ps-cards').getByText('Registered accounts')).toBeVisible();
  await expect(modal.locator('.ps-release-total strong')).toHaveText('42');
  await modal.getByRole('button',{name:'90 days'}).click();
  await expect(modal.locator('.ps-cards')).toBeVisible();
  await expect(modal.getByRole('button',{name:'90 days'})).toHaveAttribute('aria-pressed','true');
  await expect(modal.getByText('Data coverage',{exact:true})).toBeVisible();
  await modal.getByRole('navigation',{name:'Jump to analytics section'}).getByRole('button',{name:'Daily trends'}).click();
  await expect(modal.getByRole('heading',{name:'Explore daily trends'})).toBeFocused();
  const trend = modal.getByRole('group',{name:'Trend metric'});
  await trend.getByRole('button',{name:'Estimated daily visitors',exact:true}).click();
  const scrubber = modal.getByRole('slider',{name:'Inspect a day'});
  const previousUtcDay = new Date(Date.parse(data.today) - 864e5).toISOString().slice(0,10);
  await expect(scrubber).toHaveAttribute('aria-valuetext', previousUtcDay);
  await scrubber.focus();
  await page.keyboard.press('Home');
  await expect(modal.locator('.ps-day-readout')).toContainText('Not tracked');
  await page.keyboard.press('End');
  await expect(modal.locator('.ps-day-readout')).toContainText('1 · Estimated daily visitors');
  await expect(modal.locator('.ps-day-readout')).toContainText('Partial day');
  await modal.getByRole('button',{name:'Yesterday (UTC)',exact:true}).click();
  await expect(scrubber).toHaveAttribute('aria-valuetext',previousUtcDay);
  const saved = page.waitForEvent('download');
  await modal.getByRole('button',{name:'Export daily CSV'}).click();
  const csv = await saved;
  expect(csv.suggestedFilename()).toBe('agram-product-stats-90d.csv');
  expect(readFileSync(await csv.path(),'utf8').split('\n')[1]).toMatch(/^\d{4}-\d{2}-\d{2},0,,,$/);
  const figures = modal.getByText('Daily figures',{exact:true});
  await figures.click();
  await expect(figures.locator('..').locator('tbody tr')).toHaveCount(90);
  await modal.getByText('Daily figures',{exact:true}).click();
  await modal.locator('.ps-sheet-scroll').evaluate(el=>{el.scrollTop=0;});
  await page.screenshot({path:info.outputPath('Agram-Product-Stats.png'),animations:'disabled'});
  await page.setViewportSize({width:390,height:844});
  await modal.getByRole('button',{name:'365 days'}).click();
  await expect(modal.locator('.ps-spark-bars > span')).toHaveCount(365);
  const fits = await modal.locator('.ps-spark-bars').evaluate(el=> {
    const outer = el.getBoundingClientRect(), last = el.lastElementChild.getBoundingClientRect();
    return last.width > 0 && last.right <= outer.right + 1;
  });
  expect(fits).toBe(true);
  expect(await modal.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(modal).toBeHidden();
  await expect(shortcut).toBeFocused();
  await expect(shortcut).toBeVisible();
  await expect(shortcut.getByText('Analytics',{exact:true})).toBeVisible();

  const otherPage = await browser.newPage({viewport:{width:1440,height:900}});
  await otherPage.addInitScript(({token,team,user,version})=>{
    localStorage.setItem('qc.token',token);
    localStorage.setItem('qc.team',String(team));
    localStorage.setItem('qc.welcomed.'+user,'1');
    localStorage.setItem('qc.seenVersion.'+user,version);
    localStorage.setItem('qc.launchDone.'+team,'1');
  },{token:stranger,team:other.team,user:other.user,version});
  await otherPage.goto(base+'/app');
  // Another authenticated workspace admin never receives the shortcut or Settings control.
  const caps = await otherPage.evaluate(async ({token}) => {
    const response = await fetch('/api/product-stats/access',{headers:{Authorization:'Bearer '+token}});
    return response.json();
  },{token:stranger});
  expect(caps.allowed).toBe(false);
  await expect(otherPage.locator('.topbar').getByRole('button',{name:'Open product analytics'})).toHaveCount(0);
  await otherPage.locator('.sidebar-foot').getByRole('button',{name:'Settings',exact:true}).click();
  await expect(otherPage.getByRole('button',{name:'Open product stats'})).toHaveCount(0);
  await otherPage.close();
});
