import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

const {version} = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

const base = 'http://127.0.0.1:4174';
const stage = (page) => page.locator('html').evaluate(el => getComputedStyle(el).getPropertyValue('--stage-bg').trim());
const rgb = (hex) => 'rgb(' + hex.slice(1).match(/../g).map(x => parseInt(x, 16)).join(', ') + ')';
const styles = (locator, prop) => locator.evaluate((el, name) => getComputedStyle(el)[name], prop);

for (const mode of ['light', 'dark']) {
  test(`workspace looks preview, save and reach app surfaces in ${mode}`, async ({ page, request }, info) => {
    test.setTimeout(70_000);
    const mobile = mode === 'dark';
    await page.setViewportSize(mobile ? {width:390,height:844} : {width:1440,height:900});
    await page.emulateMedia({colorScheme: mode, reducedMotion:'reduce'});
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const register = await request.post(base + '/api/auth/register', {data: {name:'Studio Owner',email:`theme-${mode}-${Date.now()}@test.invalid`,password:'silver kite orange'}});
    expect(register.status()).toBe(201);
    const {token} = await register.json();
    const auth = {Authorization: 'Bearer ' + token};
    const create = await request.post(base + '/api/teams', {headers:auth,data:{name:'Agram Design Studio',timezone:'UTC'}});
    expect(create.ok()).toBeTruthy();
    const {team} = await create.json();
    const headers = {...auth, 'X-Team':String(team.id)};
    const boot = await request.get(base+'/api/bootstrap',{headers});
    expect(boot.ok()).toBeTruthy();
    const {me} = await boot.json();
    const afternoon = new Date();
    afternoon.setHours(14, 0, 0, 0);
    const dueDate = [afternoon.getFullYear(), afternoon.getMonth() + 1, afternoon.getDate()].map((part) => String(part).padStart(2, '0')).join('-');
    const task = await request.post(base + '/api/tasks',{headers,data:{title:'Review the launch brief',assignee_ids:[me.id],due_date:dueDate}});
    expect(task.ok()).toBeTruthy();
    await page.addInitScript(({token, team, me, mode, version}) => {
      localStorage.setItem('qc.token', token);
      localStorage.setItem('qc.team', String(team));
      localStorage.setItem('qc.theme', mode);
      localStorage.setItem('qc.accent','amber');
      localStorage.setItem('qc.welcomed.'+me,'1');
      localStorage.setItem('qc.seenVersion.'+me,version);
      localStorage.setItem('qc.launchDone.'+team,'1');
    }, {token,team:team.id,me:me.id,mode,version});
    await page.clock.setFixedTime(afternoon);
    await page.goto(base+'/app');
    const welcome = page.locator('.home-hero');
    await expect(welcome.getByRole('heading', {name:/Good afternoon.*Studio/})).toBeVisible();
    await expect(welcome.locator('.welcome-scene')).toHaveCount(0);
    await expect(welcome).toHaveCSS('background-image', /radial-gradient/);
    const priority = page.getByRole('region', {name:'Up next'});
    const sunsetBackground = await styles(welcome, 'backgroundImage');
    await expect(priority.getByRole('button', {name:'Review the launch brief'})).toBeInViewport();
    const companions = page.getByRole('complementary', {name:'Follings'});
    const toggle = companions.getByRole('button', {name:/^(?:Pause|Resume) motion$/});
    await expect(toggle).toBeHidden();
    await page.emulateMedia({reducedMotion:'no-preference'});
    await expect(toggle).toHaveAccessibleName('Pause motion');
    await toggle.click();
    await expect(toggle).toHaveAccessibleName('Resume motion');
    await page.reload();
    await expect(toggle).toHaveAccessibleName('Resume motion');
    await toggle.click();
    await page.emulateMedia({reducedMotion:'reduce'});
    await expect(page.getByRole('progressbar',{name:'Daily progress'})).toHaveAttribute('value','0');
    const originalViewport = page.viewportSize();
    for (const width of [320, 390, 820, 1440]) {
      await page.setViewportSize({width,height:originalViewport.height});
      expect(await welcome.evaluate(el => el.scrollWidth <= el.clientWidth + 1), `welcome at ${width}px`).toBe(true);
      await expect(page.locator('.home-work-tools').getByRole('button',{name:'Plan my day'})).toBeVisible();
      const glance = page.getByRole('region', {name:'At a glance'});
      expect(await glance.evaluate(el => el.scrollWidth <= el.clientWidth + 1), `quick links at ${width}px`).toBe(true);
      await expect(glance.getByRole('button', {name:/1 due today/})).toBeVisible();
    }
    await page.setViewportSize(originalViewport);
    const workspaceName = page.locator('.workspace-name');
    expect(await workspaceName.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    const glance = page.getByRole('region', {name:'At a glance'});
    await glance.getByRole('button', {name:/Messages/}).click();
    await expect(page.locator('.chat-list')).toBeVisible();
    const navigation = page.locator(mobile ? '.tabbar' : '.sidebar-nav');
    await expect(navigation.getByRole('button', {name:'Messages',exact:true})).toHaveAttribute('aria-current','page');
    await navigation.getByRole('button',{name:'Home',exact:true}).click();
    if (!mobile) {
      const footer = page.locator('.sidebar-foot');
      const before = await footer.boundingBox();
      await navigation.evaluate(el => { el.scrollTop = el.scrollHeight; });
      expect((await footer.boundingBox()).y).toBe(before.y);
      await navigation.evaluate(el => { el.scrollTop = 0; });
      const more = navigation.getByRole('button', { name: 'More tools' });
      await expect(more).toHaveAttribute('aria-expanded','false');
      await expect(navigation.getByRole('button', {name:'Archived tasks'})).toHaveCount(0);
      await more.press('Enter');
      await expect(navigation.getByRole('button', {name:'Archived tasks'})).toBeVisible();
      await page.reload();
      await expect(more).toHaveAttribute('aria-expanded','true');
      await more.click();
      await page.locator('.home-activity').getByRole('button', {name:'Team digest'}).click();
      await expect(more).toHaveAttribute('aria-expanded','true');
      await expect(navigation.getByRole('button', {name:'Digest', exact:true})).toHaveAttribute('aria-current','page');
      await navigation.getByRole('button', {name:'Home', exact:true}).click();
    }
    await page.screenshot({path:info.outputPath('Agram-workspace-'+mode+'.png'),animations:'disabled'});
    const go = async (label) => {
      if (mobile) {
        const nav = page.locator('.tabbar');
        if (['Home','Messages'].includes(label)) await nav.getByRole('button',{name:label,exact:true}).click();
        else {
          await nav.getByRole('button',{name:'More'}).click();
          await page.getByRole('dialog',{name:'Explore workspace'}).getByRole('button',{name:label,exact:true}).click();
        }
      } else if (label === 'Settings') {
        await page.locator('.sidebar-foot').getByRole('button',{name:'Settings',exact:true}).click();
      } else {
        await page.locator('.sidebar').getByRole('button',{name:label,exact:true}).click();
      }
    };
    const settings = async () => {
      await go('Settings');
      await page.locator('.settings-index').getByRole('button',{name:'Appearance'}).click();
      await page.getByRole('button',{name:'Change workspace look'}).click();
    };
    const picker = page.getByRole('group',{name:'Workspace look',exact:true});
    const choice = (label) => picker.getByRole('button',{name:label,exact:true});
    const save = page.getByRole('button',{name:'Save branding',exact:true});
    const original = await stage(page);
    await settings();
    await choice('Forest').click();
    expect(await stage(page)).not.toBe(original);
    await go('Home');
    await expect.poll(() => stage(page)).toBe(original);
    await settings();
    await choice('Royal').click();
    await page.getByRole('button',{name:'Discard changes',exact:true}).click();
    await expect.poll(() => stage(page)).toBe(original);

    const seen = {stage: new Set(), app: new Set(), chat: new Set(), home: new Set(), calendar: new Set(), notebook: new Set()};
    const picks = ['Forest','Sunset','Royal','Agram'];
    for (const label of picks) {
      await choice(label).click();
      await expect(choice(label)).toHaveAttribute('aria-pressed','true');
      const color = await stage(page);
      const updated = page.waitForResponse(res => res.url().endsWith('/api/team') && res.request().method()==='PATCH');
      await save.click();
      expect((await updated).ok()).toBeTruthy();
      await expect(save).toBeDisabled();
      await expect.poll(() => stage(page)).toBe(color);
      seen.stage.add(color);
      seen.app.add(await styles(page.locator('body'),'backgroundColor'));

      await page.locator('.settings-index').getByRole('button',{name:'Sounds & alarms'}).click();
      await page.getByRole('button',{name:'Try alarm',exact:true}).click();
      const alarm = page.getByRole('dialog',{name:'Your alarm is ready'});
      await expect(alarm).toBeVisible();
      await expect(alarm).toHaveCSS('background-color', rgb(color));
      await expect(alarm.locator('.alarm-dial')).not.toHaveCSS('background-color', rgb(color));
      await alarm.getByRole('button',{name:/Dismiss/}).click();
      await expect(alarm).toBeHidden();

      await go('Home');
      seen.home.add(await styles(priority,'backgroundColor'));
      await expect(welcome).toHaveCSS('background-image', sunsetBackground);
      if (mobile) {
        const button = welcome.getByRole('button', { name: 'New task', exact: true });
        expect(await button.evaluate(el => {
          const ctx = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d');
          const luma = color => {
            ctx.clearRect(0, 0, 1, 1);
            ctx.fillStyle = color;
            ctx.fillRect(0, 0, 1, 1);
            return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3)
              .map(value => value / 255)
              .map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4)
              .reduce((sum, value, i) => sum + value * [.2126, .7152, .0722][i], 0);
          };
          const style = getComputedStyle(el);
          const pair = [luma(style.color), luma(style.backgroundColor)];
          return (Math.max(...pair) + .05) / (Math.min(...pair) + .05);
        }), `${label} mobile primary action contrast`).toBeGreaterThanOrEqual(4.5);
      }

      if (label === (mobile ? 'Royal' : 'Forest')) await page.screenshot({path: info.outputPath('Agram-'+label+'.png'), animations:'disabled'});
      await go('Messages');
      await expect(page.locator('.chat-list')).toBeVisible();
      seen.chat.add(await styles(page.locator('.chat-list'),'backgroundColor'));
      await go('Events');
      await expect(page.locator('.events-calendar')).toBeVisible();
      seen.calendar.add(await styles(page.locator('.events-dow, .agenda-week').first(),'backgroundColor'));
      await go('Notebooks');
      const newNotebook = page.getByRole('button',{name:'New notebook',exact:true}).first();
      await expect(newNotebook).toBeVisible();
      seen.notebook.add(await styles(newNotebook,'backgroundColor'));
      await settings();
    }
    for (const [surface, colors] of Object.entries(seen)) expect(colors.size, surface).toBe(picks.length);
    await page.reload(); // stays on the screen that was open
    await go('Home');
    await expect(page.locator('.home-hero')).toBeVisible();
    await expect.poll(() => stage(page)).toBe(original);
    await go('Team board');
    await page.getByText('Review the launch brief',{exact:true}).first().click();
    await page.getByRole('button',{name:'Focus',exact:true}).click();
    const focus = page.getByRole('dialog',{name:'Focus mode'});
    await expect(focus).toHaveCSS('background-color',rgb(original));
    const radio = focus.getByRole('region',{name:'Focus music'});
    const audio = radio.locator('audio');
    const play = radio.getByRole('button',{name:'Play focus music'});
    const pause = radio.getByRole('button',{name:'Pause focus music'});
    const slider = radio.getByRole('slider',{name:'Focus music volume'});
    await expect(radio.getByText('Cloud Watching',{exact:true})).toBeVisible();
    await expect(radio.getByRole('link',{name:/CC BY 4.0/})).toHaveAttribute('href','https://creativecommons.org/licenses/by/4.0/');
    expect(await audio.evaluate(el => el.paused && !el.currentSrc)).toBe(true);
    await expect(slider).toHaveValue('35');
    await slider.fill('24');
    await play.click();
    await expect(pause).toBeVisible();
    await expect.poll(() => audio.evaluate(el => el.currentTime)).toBeGreaterThan(0);
    expect(await audio.evaluate(el => el.duration > 150 && el.volume === .24)).toBe(true);
    await radio.getByRole('button',{name:'Mute music',exact:true}).click();
    expect(await audio.evaluate(el => el.muted)).toBe(true);
    await radio.getByRole('button',{name:'Unmute music',exact:true}).click();
    expect(await audio.evaluate(el => !el.muted && el.volume === .24)).toBe(true);
    await audio.evaluate(el => { el.currentTime = el.duration - .1; });
    await expect(radio.getByText('Hot Chocolate',{exact:true})).toBeVisible();
    await expect.poll(() => audio.evaluate(el => el.currentSrc)).toContain('hot-chocolate.mp3');
    await radio.getByRole('button',{name:'Next track',exact:true}).click();
    await expect(radio.getByText('Comfy',{exact:true})).toBeVisible();
    await expect.poll(() => audio.evaluate(el => el.currentTime)).toBeGreaterThan(0);
    await pause.click();
    await expect(play).toBeVisible();
    expect(await audio.evaluate(el => el.paused)).toBe(true);
    await radio.getByRole('button',{name:'Previous track',exact:true}).click();
    expect(await audio.evaluate(el => el.paused)).toBe(true);
    const hasOverflow = await radio.evaluate(el => el.scrollWidth > el.clientWidth + 1);
    expect(hasOverflow).toBe(false);
    await focus.getByRole('button',{name:/Exit/}).click();
    await expect(focus).toBeHidden();
    await page.getByRole('button',{name:'Focus',exact:true}).click();
    await expect(focus).toBeVisible();
    await expect(radio).toBeVisible();
    await expect(slider).toHaveValue('24');
    await expect(play).toBeVisible();
    await focus.getByRole('button',{name:/Exit/}).click();
    await expect(focus).toBeHidden();
    await page.reload(); // the task that was open is still open
    await page.getByRole('button',{name:'Close task'}).click();
    await go('Home');
    await expect(welcome).toBeVisible();
    await page.locator('.home-work-tools').getByRole('button',{name:'Plan my day'}).click();
    await expect(page.getByRole('heading',{name:'My Day', exact:true})).toBeVisible();
    await go('Home');
    await page.locator('.focus-list').getByRole('button',{name:'Mark done',exact:true}).first().click();
    await expect(page.getByRole('progressbar',{name:'Daily progress'})).toHaveAttribute('value','1');
    const activity = page.getByRole('region', {name:'Activity', exact:true});
    await expect(activity).toHaveCount(1);
    await activity.getByText('Progress today', {exact:false}).click();
    await expect(activity.getByRole('button', {name:/Review the launch brief/})).toBeVisible();
    expect(errors).toEqual([]);
    await page.reload(); // stays on the screen that was open
    await go('Home');
    await expect(page.locator('.home-hero')).toBeVisible();
    await page.screenshot({path: info.outputPath('workspace-'+mode+'.png'), animations:'disabled'});
  });
}

test('long team and task labels wrap, and the greeting follows the current team logo', async ({ page, request }, info) => {
  await page.setViewportSize({width: 1100, height: 800});
  await page.emulateMedia({reducedMotion:'reduce'});
  const name = 'Interdisciplinary Design and Workplace Experience Team';
  const secondName = 'NorthAtlanticOperationsAndKnowledgeExchangeCollective';
  const auth = await request.post(base + '/api/auth/register', {data:{name:'Design Tester',email:`wrap-${Date.now()}@test.invalid`,password:'silver kite orange'}});
  expect(auth.status()).toBe(201);
  const {token} = await auth.json();
  const headers = {Authorization:'Bearer ' + token};
  const create = async (name) => {
    const response = await request.post(base + '/api/teams', {headers,data:{name,timezone:'UTC'}});
    expect(response.status()).toBe(201);
    return (await response.json()).team;
  };
  const [team, second] = [await create(name), await create(secondName)];
  const teamHeaders = {...headers, 'X-Team':String(team.id)};
  const bootstrap = await request.get(base + '/api/bootstrap', {headers:teamHeaders});
  expect(bootstrap.ok()).toBeTruthy();
  const {me} = await bootstrap.json();
  const title = 'ComponentWithAnExtremelyLongUnbrokenIdentifier'.repeat(4);
  expect((await request.post(base+'/api/tasks', {headers:teamHeaders,data:{title,assignee_ids:[me.id]}})).ok()).toBeTruthy();
  await page.addInitScript(({token, id, id2, me, version}) => {
    localStorage.setItem('qc.token',token);
    localStorage.setItem('qc.team',String(id));
    localStorage.setItem('qc.welcomed.'+me,'1');
    localStorage.setItem('qc.seenVersion.'+me,version);
    localStorage.setItem('qc.launchDone.'+id,'1');
    localStorage.setItem('qc.launchDone.'+id2,'1');
    localStorage.setItem('qc.ease', JSON.stringify({size:'xxl', font:true, targets:true}));
  }, {token,id:team.id,id2:second.id,me:me.id,version});
  const fits = (locator, wrap = false) => locator.evaluate((el, wrap) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const bounds = el.getBoundingClientRect();
    const rects = [...range.getClientRects()];
    return rects.every((r) => r.left >= bounds.left - 1 && r.right <= bounds.right + 1)
      && (!wrap || new Set(rects.map((r) => Math.round(r.top))).size > 1);
  }, wrap);
  await page.goto(base+'/app');
  const logo = page.locator('.welcome-brand-mark');
  const switcher = page.getByTitle('View all teams');
  await expect(logo).toHaveAttribute('src','./logo.png');
  await expect.poll(() => logo.evaluate(el => el.naturalWidth)).toBeGreaterThan(0);
  const sidebarName = switcher.locator('.brand-team');
  await expect(sidebarName).toHaveText(name);
  expect(await fits(sidebarName,true)).toBe(true);
  await switcher.click();
  const menu = page.locator('.ts-menu');
  await expect(menu).toBeVisible();
  const longName = menu.getByText(secondName,{exact:true});
  expect(await fits(longName,true)).toBe(true);
  const menuBounds = await menu.boundingBox();
  expect(menuBounds.x).toBeGreaterThanOrEqual(0);
  expect(menuBounds.x + menuBounds.width).toBeLessThanOrEqual(1100);
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await page.setViewportSize({width:320,height:780});
  await expect(logo).toBeVisible();
  const taskLabel = page.locator('.focus-title').filter({hasText:title});
  await expect(taskLabel).toBeVisible();
  expect(await fits(taskLabel,true)).toBe(true);
  await page.setViewportSize({width:1200,height:850});

  await page.locator('.sidebar-foot').getByRole('button',{name:'Settings',exact:true}).click();
  await page.locator('.settings-index').getByRole('button',{name:'Appearance'}).click();
  await page.getByRole('button',{name:'Change workspace look'}).click();
  const settings = page.locator('#settings-branding');
  await settings.locator('input[type=file]').first().setInputFiles({
    name: 'transparent-star.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="48" height="32"><path fill="#52e0c4" d="M24 3 31 23 9 10h30L17 23z"/></svg>'),
  });
  await expect(settings.getByRole('button',{name:'Save branding'})).toBeEnabled();
  await settings.getByRole('button',{name:'Save branding'}).click();
  await expect(settings.getByRole('button',{name:'Save branding'})).toBeDisabled();
  await page.locator('nav.sidebar-nav').getByRole('button',{name:'Home',exact:true}).click();
  await expect(logo).toHaveAttribute('src', /^data:image\/png;base64,/);
  await expect.poll(() => logo.evaluate(el => el.naturalWidth)).toBe(48);
  expect(await logo.evaluate(el => {
    const surface = document.createElement('canvas');
    surface.width = el.naturalWidth;
    surface.height = el.naturalHeight;
    const ctx = surface.getContext('2d');
    ctx.drawImage(el,0,0);
    return ctx.getImageData(0,0,1,1).data[3];
  })).toBe(0);
  await page.screenshot({path:info.outputPath('agram-team-logomark.png'),animations:'disabled'});
  await switcher.click();
  await page.locator('.ts-menu').getByRole('button',{name:secondName,exact:true}).click();
  await expect(page.locator('.workspace-name')).toHaveText(secondName);
  await expect(logo).toHaveAttribute('src','./logo.png');
});
