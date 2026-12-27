import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { follingPerformance, naturalTravelProgress } from '../src/components/follings-performance.js';
import { journeyFrame, planFollingJourney } from '../src/components/follings-journey.js';
import { nextFollingsScene, talkToFolling, askFollingsPeer, choices } from '../src/components/follings-conversation.js';
import { aimFolling, greetingTargets, stepSpring } from '../src/components/folling-physics.js';
import { isWindowsFoldlingDesktop } from '../src/components/foldling-surface.js';

const base = process.env.AGRAM_TEST_URL || 'http://127.0.0.1:4174';
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

test.use({ viewport: { width: 980, height: 740 } });

test('packaged Windows surface can identify itself before the platform bridge is available', () => {
  const navigator = { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Electron/45.6.1' };
  expect(isWindowsFoldlingDesktop({ navigator, location: { protocol:'file:' } })).toBe(true);
  expect(isWindowsFoldlingDesktop({ navigator, location: { protocol:'https:' } })).toBe(false);
  expect(isWindowsFoldlingDesktop({ navigator, location: { protocol:'file:' }, qcDesktop: {platform:'darwin'} })).toBe(false);
});

async function seed(page, request, windows) {
  const created = await request.post(base + '/api/auth/register', {
    data: { name: 'Robin Shah', email: `cast-${randomUUID()}@test.invalid`, password: 'rainy paper crane' },
  });
  expect(created.status()).toBe(201);
  const { token } = await created.json();
  const headers = { Authorization: `Bearer ${token}` };
  const workspace = await request.post(base + '/api/teams', { headers, data: { name: 'Foldling Studio', timezone: 'UTC' } });
  expect(workspace.ok()).toBeTruthy();
  const { team } = await workspace.json();
  const fixture = await request.get(base + '/api/bootstrap', { headers: { ...headers, 'X-Team': String(team.id) } });
  const { me } = await fixture.json();
  await page.addInitScript(({ token, team, me, version, windows, base }) => {
    if (windows) {
      Math.random = () => .85; // Windows proof exercises Veylo’s new bulb scene.
      // Model the exposed Electron preload platform only; no host actions run.
      Object.defineProperty(window, 'qcDesktop', { value: Object.freeze({ platform: 'win32' }) });
      localStorage.setItem('qc.server', base);
    }
    localStorage.setItem('qc.token', token);
    localStorage.setItem('qc.team', String(team));
    localStorage.setItem('qc.launchDone.' + team, '1');
    localStorage.setItem('qc.seenVersion.' + me, version);
    localStorage.setItem('qc.welcomed.' + me, '1');
  }, { token, team: team.id, me: me.id, version, windows, base });
}

test('Windows renderer shares roaming, remarks, empty-state art and Tivetti without overlapping controls', async ({ page, request }, info) => {
  await seed(page, request, true);
  await page.clock.install();
  await page.goto(base + '/app');
  await expect(page.locator('html')).toHaveAttribute('data-windows-foldlings', '');
  const home = page.locator('[data-follings-home]');
  await expect(home).toBeVisible();
  await expect(home.locator('[data-folling-nook]')).toHaveCount(5);
  await expect(home.locator('.home-folling-label')).toHaveText('The Follings');
  await expect(page.locator('.foldling-perch')).toHaveCount(0);
  const nav = page.getByRole('navigation', { name: 'Workspace' });
  await nav.getByRole('button', { name: 'My work' }).click();
  const perch = page.locator('.room-foldling-stop .foldling-perch');
  await expect(perch).toBeVisible();
  await expect(perch.locator('[data-character-name]').first()).toHaveAttribute('data-character-name', 'Veylo');
  await expect(perch.locator('.foldling-air')).toHaveCSS('animation-name', 'living-hover');
  const group = page.getByRole('combobox', { name: /Group/ });
  await group.focus();
  await expect(perch.locator('.folling-move')).toBeVisible();
  await group.blur();
  await page.clock.runFor(8700);
  await expect(perch.locator('[data-prop=bulb]')).toBeVisible();
  await expect(perch.locator('.cast-right-hand')).toHaveCSS('animation-name', 'hold-and-reach');
  await expect(perch.locator('.cast-left-foot')).toHaveCSS('animation-name', 'soft-plant');
  await expect(page.locator('.topbar .foldling-perch')).toHaveCount(0);
  await expect(perch).toHaveAttribute('data-foldling-position','my-work-trail');
  await expect.poll(() => perch.evaluate(el => {
    const char = el.querySelector('.folling-move').getBoundingClientRect();
    const toolbar = document.querySelector('.topbar').getBoundingClientRect();
    return char.top >= toolbar.bottom && char.bottom <= innerHeight && char.width >= 104;
  })).toBe(true);
  await page.clock.fastForward(3800);
  const inside = page.locator('[data-foldling-dock=list-shelf] .foldling-perch');
  await expect(inside.locator('.foldling-quote')).toContainText('Veylo');
  await expect(inside).toBeVisible();
  await expect(perch).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('windows-foldlings-perch.png'), animations: 'disabled' });

  await page.getByRole('button', { name: 'Search anything' }).click();
  await expect(inside).not.toBeVisible();
  await page.keyboard.press('Escape');
  await nav.getByRole('button', { name: 'Team board' }).click();
  const stack = page.locator('.board-empty-phone .orbit-buddy').first();
  await expect(stack).toBeVisible();
  await expect(page.locator('.column-empty').first()).toContainText('No tasks in this column');
  await page.evaluate(() => window.dispatchEvent(new Event('qc:tour')));
  const tour = page.locator('.tour-layer[role=dialog]');
  await expect(tour.locator('.tivetti-stage')).toBeVisible();
  await expect(tour.getByRole('button', { name: /replay/i })).toHaveCount(0);
  await tour.getByRole('button', { name: 'Start the tour' }).click();
  await tour.getByRole('button', { name: 'Next' }).click();
  await tour.getByRole('group', { name: /Tiny rehearsal/ }).getByRole('button', { name: 'New task' }).click();
  await expect(tour.getByRole('status')).toContainText('Nothing was added');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(tour.locator('.tivetti-breath')).toHaveCSS('animation-name', 'none');
  await page.keyboard.press('Escape');

  await page.locator('.sidebar-profile').click();
  await page.locator('.settings-index').getByRole('button',{name:'Accessibility',exact:true}).click();
  await page.getByRole('checkbox', { name: 'Playful details' }).uncheck();
  await nav.getByRole('button', { name: 'Team board' }).click();
  await expect(perch).not.toBeVisible();
  await expect(stack).not.toBeVisible();
  await expect(page.locator('[data-foldling-dock]:visible')).toHaveCount(0);
  await expect(page.locator('.column-empty').first()).toContainText('No tasks in this column');
});

test('wide browser gets a single roaming visitor without native Windows capabilities', async ({ page, request }) => {
  await seed(page, request, false);
  await page.goto(base + '/app');
  await expect(page.locator('.home-hero')).toBeVisible();
  await expect(page.locator('html')).not.toHaveAttribute('data-windows-foldlings');
  await expect(page.locator('html')).toHaveAttribute('data-wide-foldlings', '');
  await expect(page.locator('.home-folling-button:visible')).toHaveCount(5);
  const nav = page.getByRole('navigation', { name:'Workspace' });
  const mover = page.locator('.foldling-perch .folling-move');
  for (const [name, room] of [['My work','my'],['Files','files'],['People','team'],['Events','events']]) {
    await nav.getByRole('button',{name,exact:true}).click();
    await expect(page.locator('.room-foldling-stop .foldling-perch')).toHaveAttribute('data-foldling-room',room);
    await expect(mover).toBeVisible();
    await expect(page.locator('.foldling-perch:visible')).toHaveCount(1);
  }
  // The same visitor follows the breakpoint, without leaving a second copy.
  await page.setViewportSize({width:390,height:844});
  await expect(page.locator('html')).not.toHaveAttribute('data-wide-foldlings');
  await expect(page.locator('.topbar .foldling-perch')).toBeVisible();
  await expect(page.locator('.foldling-perch:visible')).toHaveCount(1);
});


test('Follings stay below priorities and let you join their conversation', async ({ page, request }) => {
  await seed(page, request, false);
  // An ordinary weekday morning, so the Follings use their everyday hello (they notice days off, festivals and late nights)
  await page.clock.install({ time: new Date('2026-12-09T11:00:00') });
  await page.goto(base + '/app');
  const home = page.locator('[data-follings-home]');
  await expect(home.locator('.home-companions [data-folling-nook=greeting]')).toBeVisible();
  await expect(home.locator('.home-companions [data-folling-nook=glance]')).toBeVisible();
  await expect(home.locator('.home-companions [data-folling-nook=summary]')).toBeVisible();
  await expect(home.locator('[data-folling-nook]')).toHaveCount(5);
  await expect(home.getByRole('group', { name: 'Living room destinations' })).toHaveCount(0);
  await home.locator('.home-companions').scrollIntoViewIfNeeded();
  await page.clock.runFor(2800);
  await expect(home.locator('[data-folling-chat=greeting]')).toContainText('Mimri');
  const listener = home.locator('[data-folling-nook=glance] .home-folling-arrival');
  await expect(listener).toHaveAttribute('data-listening', '');
  await expect(listener.locator('.folling-attention')).toHaveCSS('animation-name','folling-listen');
  const greeting = home.getByRole('button', { name: 'The Follings: Say hi to Veylo' });
  await expect(greeting.locator('.foldling-air')).toHaveCSS('animation-name', 'living-hover');
  await greeting.click();
  await expect(greeting).toHaveAttribute('aria-pressed', 'true');
  await expect(greeting.locator('[data-touch-beat=hello]')).toBeVisible();
  await expect(greeting.locator('.folling-touch-motif')).toHaveCSS('pointer-events','none');
  const discussion = home.locator('[data-folling-chat=greeting]');
  await expect(discussion.getByRole('status', { name: 'Follings reply' })).toContainText('one orbit up');
  await expect(discussion.getByRole('button')).toHaveCount(0);
  await expect(listener).toHaveAttribute('data-listening', '');
  await page.clock.runFor(6000);
  const peer = home.locator('[data-folling-chat=glance]');
  await expect(peer.getByRole('status', { name: 'Follings reply' })).toContainText('best light');
  await expect(home.locator('[data-folling-nook=glance] [data-touch-beat=aside]')).toBeVisible();
  await expect(greeting).toBeFocused();
  await page.clock.runFor(6000);
  await expect(greeting).toHaveAttribute('aria-pressed', 'false');
  await expect(home.getByRole('status', { name: 'Follings reply' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Search anything' }).click();
  await expect(greeting).toBeDisabled();
});

test('Follings fit among existing controls on a 320px phone with reduced motion', async ({ page, request }) => {
  await page.setViewportSize({ width: 320, height: 670 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await seed(page, request, false);
  await page.clock.setFixedTime(new Date('2026-12-09T11:00:00')); // an ordinary weekday morning: the everyday hello
  await page.goto(base + '/app');
  const home = page.locator('[data-follings-home]');
  const buttons = home.locator('.home-folling-button');
  await expect(buttons).toHaveCount(5);
  const fit = await buttons.evaluateAll(nodes => nodes.every(n => {
    const {left,right,width,height} = n.getBoundingClientRect();
    return left >= 0 && right <= 320 && width >= 44 && height >= 44 &&
      getComputedStyle(n.querySelector('.home-folling-arrival')).animationName === 'none';
  }));
  expect(fit).toBe(true);
  const greeting = home.getByRole('button', { name: 'The Follings: Say hi to Veylo' });
  await greeting.click();
  await expect(home.getByRole('status',{name:'Follings reply'})).toContainText('one orbit up');
  await expect(greeting.locator('[data-touch-beat]')).toHaveCount(0);
  await expect(home.locator('[data-speech-turn=hello] .home-folling-quote')).toHaveCSS('animation-name','none');
  await greeting.press('Escape');
  await greeting.press('Enter');
  await expect(home.getByRole('status',{name:'Follings reply'})).toContainText('you’re back');
  await expect(greeting).toBeFocused();
  await expect(home.getByRole('button', { name: 'Plan my day' })).toBeVisible();
  await page.evaluate(() => document.documentElement.setAttribute('data-no-playful', ''));
  await expect(home.locator('.home-folling-button:visible')).toHaveCount(0);
  await expect(home.getByRole('group',{name:'Join the Follings conversation'})).toHaveCount(0);
});

test('Follings conversations stay on topic and never invent progress', () => {
  expect(nextFollingsScene(null, {hasDue:true})).toBe('start');
  expect(nextFollingsScene(null, {hasProgress:true})).toBe('progress');
  for (const context of [{}, {hasDue:true}]) {
    let cursor;
    for (let i = 0; i < 20; ++i) {
      const next = nextFollingsScene(cursor, context);
      expect(next).not.toBe('progress');
      expect(next).not.toBe(cursor);
      cursor = next;
    }
  }
  for (const {id: topic} of choices) {
    const replies = ['orbit', 'sprig', 'pip', 'stack', 'comet'].map(character => talkToFolling(character, topic));
    expect(new Set(replies.map(reply => reply.words)).size).toBe(5);
    for (const reply of replies) {
      const peer = askFollingsPeer(reply);
      expect(peer.topic).toBe(reply.topic);
      expect(peer.character).not.toBe(reply.character);
      expect(peer.words).not.toBe(reply.words);
    }
  }
});


test('Follings travel through a real arc, with a protected traveling bubble', () => {
  const area={left:0,right:360,top:0,bottom:650};
  const blocked={left:50,right:315,top:170,bottom:230};
  const trip=planFollingJourney({x:310,y:110,size:42},{x:310,y:330,size:44},area,[blocked]);
  expect(trip).not.toBeNull();
  const frames=Array.from({length:81},(_,i)=>journeyFrame(trip,trip.duration*i/80));
  expect(frames[0]).toMatchObject({x:310,y:110,visible:true,done:false});
  expect(frames.at(-1)).toMatchObject({x:310,y:330,visible:true,done:true});
  expect(frames.some(f=>f.x !== 310 && f.visible)).toBeTruthy();
  expect(frames.some(f=>!f.visible)).toBeTruthy();
  expect(frames.some(f=>f.bubble)).toBeTruthy();
  for (const f of frames.filter(f=>f.bubble)) {
    expect(f.bx+63<=blocked.left || f.bx-63>=blocked.right || f.by+14<=blocked.top || f.by-14>=blocked.bottom).toBeTruthy();
  }
});

test('Home animates a Folling between spots without adding a click-blocking layer', async ({ page, request }) => {
  await page.setViewportSize({width:1280,height:1000});
  await seed(page,request,false);
  await page.clock.install();
  await page.goto(base + '/app');
  const home=page.locator('[data-follings-home]');
  await expect(home.locator('[data-folling-nook=greeting]')).toBeVisible();
  // The sunset welcome and task lists sit above the Follings; they only travel once their row is on screen
  await home.locator('[data-folling-nook=greeting]').scrollIntoViewIfNeeded();
  await expect(home.locator('[data-folling-nook=greeting] .home-folling-arrival')).toHaveAttribute('data-airborne', 'true');
  const runner=page.locator('.folling-travel-layer');
  // Observe an actual departure, rather than assuming layout settled at t=0.
  for (let i=0;i<24 && !await runner.count();i++) await page.clock.runFor(900);
  await expect(runner).toHaveCount(1);
  await expect(runner).toHaveCSS('pointer-events','none');
  const rider=runner.locator('.folling-traveler');
  const first=await rider.evaluate(el=>el.style.transform);
  await page.clock.runFor(350);
  expect(await rider.evaluate(el=>el.style.transform)).not.toBe(first);
  await expect(rider).toHaveCSS('pointer-events','none');
  const strides=[];
  for (let i=0;i<4;i++) {
    strides.push(await rider.evaluate(el => {
      const css=getComputedStyle(el);
      return [css.getPropertyValue('--foot-l-y'),css.getPropertyValue('--foot-r-y'),css.getPropertyValue('--head-look')];
    }));
    await page.clock.runFor(75);
  }
  expect(strides.every(p=>p.every(Boolean))).toBeTruthy();
  expect(strides.some(p=>p[0]!==p[1])).toBeTruthy();
  await page.emulateMedia({reducedMotion:'reduce'});
  await expect(runner).toHaveCount(0);
  await expect(home.locator('[data-folling-nook]')).toHaveCount(5);
});


test('Follings anticipate, vary their steps, and come to a weighted stop', () => {
  expect(naturalTravelProgress(.06)).toBe(0);
  expect(naturalTravelProgress(.14)).toBeLessThan(.14);
  expect(naturalTravelProgress(.94)).toBe(1);
  let previous=-1;
  for (let i=0;i<=100;i++){
    const progress=naturalTravelProgress(i/100);
    expect(progress).toBeGreaterThanOrEqual(previous);
    previous=progress;
  }
  const cast=['orbit','sprig','pip','stack','comet'];
  const moving=cast.map(character=>follingPerformance(character,750,1850,.5,-.8));
  expect(new Set(moving.map(p=>p.tilt)).size).toBe(5);
  expect(moving.every(p=>p.gaze<0 && p.head<0)).toBe(true);
  for(const character of cast){
    const approach=follingPerformance(character,150,1850,.6,.8);
    const rest=follingPerformance(character,1850,1850,.6,.8);
    expect(approach.squash).toBeLessThan(1);
    expect(rest.squash).toBe(1);
    expect(Math.abs(rest.left.y)+Math.abs(rest.right.y)+Math.abs(rest.gaze)).toBe(0);
  }
});

test('Folling speech stays small without controls and can be dismissed by keyboard', async ({ page, request }, info) => {
  await page.setViewportSize({width:375,height:840});
  await page.emulateMedia({reducedMotion:'reduce'});
  await seed(page,request,false);
  await page.goto(base + '/app');
  const greeting=page.locator('[data-folling-nook=greeting] button');
  await greeting.focus();
  await greeting.press('Enter');
  const chat=page.locator('[data-folling-chat=greeting]');
  await expect(chat.getByRole('status',{name:'Follings reply'})).toBeVisible();
  await expect(chat.getByRole('button')).toHaveCount(0);
  await expect(page.locator('.tabbar')).toHaveCSS('background-image', 'none');
  await expect(page.locator('.phone-workspace')).toBeVisible();
  await expect(page.locator('.home-folling-arrival[data-listening]')).toHaveCount(0);
  await expect(greeting.locator('.folling-attention')).toHaveCSS('animation-name', 'none');
  const fit=await chat.locator('.home-folling-quote').evaluate(n=>{
    const b=n.getBoundingClientRect();
    return b.left>=0 && b.right<=innerWidth;
  });
  expect(fit).toBeTruthy();
  await chat.screenshot({path:info.outputPath('Follings - Natural Conversation.png'), animations:'disabled'});
  await page.emulateMedia({forcedColors:'active'});
  await expect(chat.getByRole('status',{name:'Follings reply'})).toBeVisible();
  await greeting.press('Escape');
  await expect(chat).toHaveCount(0);
  await expect(greeting).toBeFocused();
});

test('shared chrome finish keeps workspace navigation usable outside Home', async ({ page, request }) => {
  await page.setViewportSize({width: 1152, height: 820});
  await seed(page, request, false);
  await page.goto(base + '/app');
  const nav = page.getByRole('navigation', { name: 'Workspace' });
  await nav.getByRole('button', {name:'Messages'}).click();
  const active = nav.getByRole('button', {name:'Messages'});
  await expect(active).toHaveAttribute('aria-current', 'page');
  // The current page wears a slowly moving highlight; the top bar stays plain
  await expect(active).toHaveCSS('background-image', /gradient/);
  await expect(page.locator('.topbar')).toHaveCSS('background-image', 'none');
  await page.emulateMedia({forcedColors:'active'});
  await expect(active).toHaveAttribute('aria-current','page');
  await expect(active).toHaveCSS('background-image','none');
});

test('each Folling gives a distinct reply gesture without opening a menu', async ({page,request}) => {
  await page.setViewportSize({width:1400,height:1400});
  await seed(page,request,false);
  await page.goto(base+'/app');
  const home=page.locator('[data-follings-home]');
  for (const [character,expression] of [
    ['orbit','delighted'],
    ['sprig','delighted'],
    ['pip','surprised'],
    ['stack','rest'],
    ['comet','surprised'],
  ]) {
    const characterNook=home.locator(`[data-folling-character=${character}]`);
    const button=characterNook.getByRole('button',{name:/Say hi to/});
    await button.scrollIntoViewIfNeeded();
    await expect(button.locator('.orbit-buddy')).toHaveAttribute('data-rig-active','');
    const spring = button.locator('.folling-spring');
    await spring.evaluate(el => {
      new MutationObserver(() => {
        const transforms = el.transform.baseVal;
        const rotation = transforms.numberOfItems > 1 ? transforms.getItem(1).angle : 0;
        if (Math.abs(rotation) >= 1) el.dataset.testGesture = 'yes';
      }).observe(el, {attributes:true, attributeFilter:['transform']});
    });
    await button.focus();
    await button.press('Enter');
    await expect(button).toHaveAttribute('aria-pressed','true');
    await expect(button.locator('[data-touch-beat=hello]')).toBeVisible();
    await expect(spring).toHaveAttribute('data-test-gesture','yes');
    await expect(button.locator('[data-expression]')).toHaveAttribute('data-expression',expression);
    const quote=home.locator('[data-speech-turn=hello]');
    await expect(quote.getByRole('status',{name:'Follings reply'})).toBeVisible();
    await expect(quote.getByRole('button')).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await button.press('Escape');
    await expect(quote).toHaveCount(0);
    await expect(button).toBeFocused();
  }
});

test('damped spring settles consistently and gaze stays within one unit', () => {
  expect(aimFolling(3, 4)).toEqual([0, 0]);
  expect(Math.hypot(...aimFolling(1000, -800))).toBeCloseTo(1);
  const end = hz => {
    const axis = { x: 0, v: -100 };
    let low = 0;
    let rebound = 0;
    for (let i = 0; i < hz; i++) {
      stepSpring(axis, 0, 1 / hz, 210, 15);
      low = Math.min(low, axis.x);
      rebound = Math.max(rebound, axis.x);
    }
    expect(low).toBeLessThan(-2);
    expect(rebound).toBeGreaterThan(.1);
    expect(Math.abs(axis.x)).toBeLessThan(.01);
    return low;
  };
  expect(end(60)).toBeCloseTo(end(120), 1);
  const delayed = { x: 0, v: -100 };
  const clamped = { ...delayed };
  stepSpring(delayed, 0, 5, 210, 15);
  stepSpring(clamped, 0, .05, 210, 15);
  expect(delayed).toEqual(clamped);
});

test('greetings load then land, with distinct weight and no second hop for an aside', () => {
  for (const name of ['orbit','sprig','pip','stack','comet']) {
    const samples = Array.from({length: 121}, (_, i) => greetingTargets(name, i / 240));
    const firstTuck = samples.findIndex(pose => pose && pose.squash > .028);
    const takeoff = samples.findIndex(pose => pose && pose.height < -.2);
    const land = samples.findLastIndex(pose => pose && pose.squash > .029);
    expect(firstTuck).toBeGreaterThan(0);
    if (name === 'stack') expect(takeoff).toBe(-1);
    else {
      expect(takeoff).toBeGreaterThan(firstTuck);
      expect(land).toBeGreaterThan(takeoff);
    }
    expect(greetingTargets(name, .7)).toBeNull();
    expect(greetingTargets(name, .14, true).height).toBe(0);
    expect(greetingTargets(name, .3, true)).toBeNull();
  }
  expect(greetingTargets('comet', .25).height).toBeLessThan(-9);
  expect(greetingTargets('sprig', .25).height).toBeGreaterThan(-3);
});
test('visible SVG pupils follow pointer and focused input, touch is ignored, and motion can stop', async ({page, request}) => {
  await seed(page, request, false);
  await page.addInitScript(() => { Math.random = () => 0; });
  await page.clock.install();
  await page.goto(base+'/app');
  const actor = page.locator('[data-folling-nook=greeting] .orbit-buddy');
  const pupil = actor.locator('[data-gaze-tilt]').first();
  const x = () => pupil.evaluate(el => el.transform.baseVal.getItem(0).matrix.e);
  await actor.scrollIntoViewIfNeeded();
  await page.clock.runFor(120);
  await expect(actor).toHaveAttribute('data-rig-active','');
  await actor.evaluate(el => {
    const watch = new MutationObserver(records => {
      for (const record of records) {
        if (record.oldValue === null) {
          el.dataset.testBlinkSeen = 'yes';
          const lid = el.querySelector('.folling-blink-lid');
          if (lid && getComputedStyle(lid).animationName === 'rig-lid') el.dataset.testLidSeen = 'yes';
        }
      }
    });
    watch.observe(el, { attributes: true, attributeOldValue: true, attributeFilter: ['data-rig-blink'] });
  });
  const box = await actor.boundingBox();
  await page.mouse.move(box.x + box.width + 145, box.y + box.height / 2);
  await page.clock.runFor(660);
  expect(await x()).toBeGreaterThan(.6);
  await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointermove', {pointerType:'touch', clientX:0, clientY:0})));
  await page.clock.runFor(190);
  expect(await x()).toBeGreaterThan(.6);
  await page.clock.runFor(1550);
  expect(Math.abs(await x())).toBeLessThan(.12);
  await actor.evaluate(el => {
    const box = el.getBoundingClientRect();
    const input = document.createElement('input');
    input.id = 'rig-test-editor';
    input.style.cssText = `position:fixed;left:${box.left-175}px;top:${box.top}px;width:85px`;
    document.body.append(input);
    input.focus({preventScroll:true});
  });
  await page.clock.runFor(700);
  expect(await x()).toBeLessThan(-.45);
  await page.locator('#rig-test-editor').evaluate(el => { el.blur(); el.remove(); });
  await page.clock.runFor(7100);
  await expect(actor).toHaveAttribute('data-test-blink-seen','yes');
  await expect(actor).toHaveAttribute('data-test-lid-seen','yes');
  await expect(actor.locator('.folling-blink-lid').first()).toHaveCSS('display','none');
  await actor.evaluate(el => { el.style.display = 'none'; });
  await expect(actor).not.toHaveAttribute('data-rig-active');
  await expect(pupil).not.toHaveAttribute('transform');
  await actor.evaluate(el => { el.style.display = ''; });
  await expect(actor).toHaveAttribute('data-rig-active','');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(actor).not.toHaveAttribute('data-rig-active');
  await expect(pupil).not.toHaveAttribute('transform');
});

test.describe('touch greeting', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  test('the phone tap has a windup and settles without leaving a running spring', async ({page, request}) => {
    await seed(page, request, false);
    await page.addInitScript(() => { Math.random = () => .85; });
    await page.clock.install();
    await page.goto(base+'/app');
    const button = page.locator('[data-folling-nook=greeting] button');
    const actor = button.locator('.orbit-buddy');
    const spring = actor.locator('.folling-spring');
    const part = actor.locator('.folling-loose-part').first();
    await expect(button).toHaveCSS('-webkit-tap-highlight-color','rgba(0, 0, 0, 0)');
    await button.scrollIntoViewIfNeeded();
    await page.clock.runFor(120);
    await expect(actor).toHaveAttribute('data-rig-active', '');
    await spring.evaluate(el => {
      const history = [];
      new MutationObserver(() => {
        const t = el.transform.baseVal;
        if (t.numberOfItems < 3) return;
        history.push([t.getItem(0).matrix.f, t.getItem(2).matrix.d]);
        el.dataset.testSpring = JSON.stringify(history);
      }).observe(el, {attributes:true, attributeFilter:['transform']});
    });
    await part.evaluate(el => {
      const history = [];
      new MutationObserver(() => {
        if (!el.transform.baseVal.numberOfItems) return;
        history.push(el.transform.baseVal.getItem(0).angle);
        el.dataset.testAngles = JSON.stringify(history);
      }).observe(el, {attributes:true, attributeFilter:['transform']});
    });
    await button.tap();
    await expect(button).toHaveAttribute('aria-pressed','true');
    await page.clock.runFor(1600);
    const frames = JSON.parse(await spring.getAttribute('data-test-spring'));
    const windup = frames.findIndex(([y,scale]) => y >= 79.9 && scale < .97);
    const airborne = frames.findIndex(([y]) => y < 77);
    expect(windup).toBeGreaterThanOrEqual(0);
    expect(airborne).toBeGreaterThan(windup);
    expect(frames.at(-1)).toEqual([80,1]);
    const angles = JSON.parse(await part.getAttribute('data-test-angles'));
    // Native frame delivery can shift the sampled peak around one degree.
    // Check visible movement in each direction, not an exact frame's amplitude.
    expect(Math.max(...angles.map(Math.abs))).toBeGreaterThan(.65);
    expect(Math.min(...angles)).toBeLessThan(-.05);
    expect(Math.max(...angles)).toBeGreaterThan(.05);
    expect(angles.at(-1)).toBe(0);
    await page.clock.runFor(410);
    expect(JSON.parse(await spring.getAttribute('data-test-spring'))).toHaveLength(frames.length);
    expect(JSON.parse(await part.getAttribute('data-test-angles'))).toHaveLength(angles.length);
    await expect(page.getByRole('status', {name:'Follings reply'})).toBeVisible();
  });
});
