import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const base = 'http://127.0.0.1:4174';

test('Light is the softer default, and choices follow the account without leaking across accounts', async ({ browser, request }) => {
  const makeAccount = async (suffix) => {
    const register = await request.post(base + '/api/auth/register', {
      data:{ name:'Theme tester',email:`theme-${suffix}-${Date.now()}@test.invalid`,password:'silver kite orange' },
    });
    expect(register.status()).toBe(201);
    const { token } = await register.json();
    const auth = { Authorization:'Bearer '+token };
    const created = await request.post(base+'/api/teams',{ headers:auth,data:{ name:'Light Mode Studio',timezone:'UTC' } });
    const { team } = await created.json();
    const boot = await request.get(base+'/api/bootstrap',{ headers:{ ...auth,'X-Team':String(team.id) } });
    const { me } = await boot.json();
    return { token, auth, teamId:team.id, userId:me.id, version };
  };
  const one = await makeAccount('owner'), two = await makeAccount('other'), three = await makeAccount('legacy');
  const appear = base+'/api/me/appearance';
  const get = async account => (await (await request.get(appear,{headers:account.auth})).json()).theme;
  expect((await request.get(appear)).status()).toBe(401);
  expect(await get(one)).toBeNull();
  expect((await request.patch(appear,{headers:one.auth,data:{theme:'sepia'}})).status()).toBe(400);

  async function open(account, legacy = null) {
    const ctx = await browser.newContext({ colorScheme:'dark',viewport:{width:1440,height:900} });
    await ctx.addInitScript(({ token, teamId, userId, version, legacy }) => {
      if (sessionStorage.getItem('fixtureInitialized')) return;
      sessionStorage.setItem('fixtureInitialized','1');
      localStorage.setItem('qc.token',token);
      localStorage.setItem('qc.team',String(teamId));
      localStorage.setItem('qc.welcomed.'+userId,'1');
      localStorage.setItem('qc.seenVersion.'+userId,version);
      localStorage.setItem('qc.launchDone.'+teamId,'1');
      if (legacy) localStorage.setItem('qc.theme',legacy);
    }, { ...account, legacy });
    const page = await ctx.newPage();
    await page.goto(base+'/app');
    await expect(page.locator('.sidebar')).toBeVisible();
    return { ctx, page };
  }
  async function settings(page) {
    await page.locator('.sidebar-foot').getByRole('button',{name:'Settings',exact:true}).click();
    await page.locator('.settings-index').getByRole('button',{name:'Appearance',exact:true}).click();
    const mode = page.getByRole('group',{name:'Color mode'});
    await expect(mode).toBeVisible();
    return mode;
  }
  const first = await open(one);
  const html = p => p.locator('html');
  await expect(html(first.page)).toHaveAttribute('data-theme','light');
  const surface = await html(first.page).evaluate(el=>getComputedStyle(el).getPropertyValue('--surface').trim());
  expect(surface).not.toMatch(/^(?:#fff|#ffffff)$/i);
  const modes = await settings(first.page);
  await expect(modes.getByRole('button',{name:'Light',exact:true})).toHaveAttribute('aria-pressed','true');
  await modes.getByRole('button',{name:'Dark',exact:true}).click();
  await expect(html(first.page)).toHaveAttribute('data-theme','dark');
  await expect.poll(()=>get(one)).toBe('dark');

  const independent = await open(one);
  await expect(html(independent.page)).toHaveAttribute('data-theme','dark');
  await independent.page.reload();
  await expect(html(independent.page)).toHaveAttribute('data-theme','dark');
  const independentOptions = await settings(independent.page);
  await independentOptions.getByRole('button',{name:'System',exact:true}).click();
  await expect.poll(()=>get(one)).toBe('system');
  await independent.page.emulateMedia({colorScheme:'light'});
  await expect(html(independent.page)).toHaveAttribute('data-theme','light');

  // Switch to a different signed-in account on the same device, not just a clean profile.
  await first.page.evaluate(({token,teamId,userId,version})=>{
    localStorage.setItem('qc.token',token);
    localStorage.setItem('qc.team',String(teamId));
    localStorage.setItem('qc.welcomed.'+userId,'1');
    localStorage.setItem('qc.seenVersion.'+userId,version);
    localStorage.setItem('qc.launchDone.'+teamId,'1');
  },two);
  await first.page.reload();
  await expect(html(first.page)).toHaveAttribute('data-theme','light');
  expect(await get(two)).toBeNull();
  const twoModes = await settings(first.page);
  await first.page.route('**/api/me/appearance', async route => {
    if (route.request().method() === 'PATCH') await route.abort('internetdisconnected');
    else await route.continue();
  });
  const failedSave = first.page.waitForEvent('requestfailed', { predicate:r=>r.url()===appear && r.method()==='PATCH' });
  await twoModes.getByRole('button',{name:'Dark',exact:true}).click();
  await failedSave;
  await expect(html(first.page)).toHaveAttribute('data-theme','dark');
  expect(await get(two)).toBeNull();
  await first.page.unroute('**/api/me/appearance');
  await first.page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect.poll(()=>get(two)).toBe('dark');
  await first.page.emulateMedia({ colorScheme:'light' });
  await expect(html(first.page)).toHaveAttribute('data-theme','dark');
  expect(await get(one)).toBe('system');
  const legacy = await open(three,'dark');
  await expect(html(legacy.page)).toHaveAttribute('data-theme','dark');
  await expect.poll(()=>get(three)).toBe('dark');
  expect(await legacy.page.evaluate(()=>localStorage.getItem('qc.theme'))).toBeNull();
  await Promise.all([first.ctx.close(),independent.ctx.close(),legacy.ctx.close()]);
});
