import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { moveInRoom, roomSeats } from '../src/components/follings-room.js';
import { nextFollingsScene, talkToFolling, askFollingsPeer, choices } from '../src/components/follings-conversation.js';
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
  const home = page.getByRole('region', { name: 'The Follings' });
  await expect(home).toBeVisible();
  await expect(home.locator('[data-character-name]')).toHaveCount(5);
  await expect(home).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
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
  await expect(page.locator('.board-empty-desktop').first()).not.toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('qc:tour')));
  const tour = page.locator('.tour-layer[role=dialog]');
  await expect(tour.locator('.tivetti-stage')).toBeVisible();
  await expect(tour.getByRole('button', { name: /replay/i })).toHaveCount(0);
  await tour.getByRole('button', { name: 'Start the tour' }).click();
  await tour.getByRole('button', { name: 'Next' }).click();
  await tour.getByRole('group', { name: /Tiny rehearsal/ }).getByRole('button', { name: 'Create' }).click();
  await expect(tour.getByRole('status')).toContainText('Nothing was added');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(tour.locator('.tivetti-breath')).toHaveCSS('animation-name', 'none');
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: /settings for Robin Shah/i }).click();
  await page.getByRole('checkbox', { name: 'Playful details' }).uncheck();
  await nav.getByRole('button', { name: 'Team board' }).click();
  await expect(perch).not.toBeVisible();
  await expect(stack).not.toBeVisible();
  await expect(page.locator('[data-foldling-dock]:visible')).toHaveCount(0);
  await expect(page.locator('.board-empty-desktop').first()).toBeVisible();
});

test('wide browser gets a single roaming visitor without native Windows capabilities', async ({ page, request }) => {
  await seed(page, request, false);
  await page.goto(base + '/app');
  await expect(page.locator('.home-hero')).toBeVisible();
  await expect(page.locator('html')).not.toHaveAttribute('data-windows-foldlings');
  await expect(page.locator('html')).toHaveAttribute('data-wide-foldlings', '');
  await expect(page.locator('.foldling-family-actor:visible')).toHaveCount(5);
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


test('all five Follings float on Home and trade lines, including with the user', async ({ page, request }) => {
  await seed(page, request, false);
  await page.clock.install();
  await page.goto(base + '/app');
  const stage = page.getByRole('region', { name: 'The Follings' });
  await stage.scrollIntoViewIfNeeded();
  await expect(stage).toHaveAttribute('data-moving', 'true');
  for (const name of ['Veylo','Mimri','Pelliko','Brackit','Zivelle']) {
    await expect(stage.getByRole('button', { name: 'Say hi to ' + name })).toBeVisible();
  }
  const first = stage.getByRole('button', { name: 'Say hi to Veylo' });
  const last = stage.getByRole('button', { name: 'Say hi to Zivelle' });
  const firstFlight = first.locator('.foldling-family-flight');
  const lastFlight = last.locator('.foldling-family-flight');
  await expect(firstFlight).toHaveCSS('animation-name', 'foldling-family-float');
  expect(await firstFlight.evaluate(el => getComputedStyle(el).animationDuration)).not.toEqual(await lastFlight.evaluate(el => getComputedStyle(el).animationDuration));
  const bubble = stage.locator('.foldling-family-bubble');
  await page.clock.runFor(2500);
  await expect(bubble).toHaveAttribute('data-speaker', 'orbit');
  await expect(bubble).toContainText('Mimri');
  await page.clock.runFor(4200);
  await expect(bubble).toHaveAttribute('data-speaker', 'sprig');
  await page.clock.runFor(4200);
  await expect(bubble).toContainText('Come sit with us?');
  await last.click();
  await expect(stage.getByRole('status', { name: 'Follings reply' })).toContainText('practising my calm entrance');
  await expect(bubble).toHaveAttribute('data-speaker', 'comet');
  await expect(stage.locator('.foldling-family-bubble')).toHaveCount(1);
  const prompts = stage.getByRole('group', { name: 'Join the Follings conversation' });
  await prompts.getByRole('button', { name: 'A small next step' }).click();
  await expect(stage.getByRole('status', { name: 'Follings reply' })).toContainText('smallest bit you can finish');
  await expect(prompts.getByRole('button', { name: 'A small next step' })).toHaveAttribute('aria-pressed', 'true');
  await prompts.getByRole('button', { name: 'Ask another Folling' }).click();
  await expect(bubble).toHaveAttribute('data-speaker', 'orbit');
  await expect(stage.getByRole('status', { name: 'Follings reply' })).toContainText('leave a little space around that step');
  await prompts.getByRole('button', { name: 'Done chatting' }).click();
  await expect(prompts).toHaveCount(0);
  await page.getByRole('button', { name: 'Search anything' }).click();
  await expect(last).toBeDisabled();
  await expect(bubble).toHaveCount(0);
});

test('Home family fits a narrow phone and stays still with reduced motion', async ({ page, request }) => {
  await page.setViewportSize({ width: 320, height: 670 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await seed(page, request, false);
  await page.goto(base + '/app');
  const stage = page.getByRole('region', { name: 'The Follings' });
  await stage.scrollIntoViewIfNeeded();
  await expect(stage.locator('.foldling-family-actor:visible')).toHaveCount(5);
  const actors = await stage.locator('.foldling-family-actor').evaluateAll(nodes =>
    nodes.map(n => ({ left: n.getBoundingClientRect().left, right: n.getBoundingClientRect().right, motion: getComputedStyle(n.querySelector('.foldling-family-flight')).animationName })));
  expect(actors.every((b, i) => b.left >= 0 && b.right <= 320 && b.motion === 'none' && (!i || actors[i-1].right <= b.left))).toBe(true);
  await stage.getByRole('button', { name: 'Say hi to Brackit' }).click();
  await expect(stage.getByRole('status', { name: 'Follings reply' })).toContainText('the good page');
  await stage.getByRole('button', { name: 'Window', exact: true }).click();
  await expect(stage.locator('[data-family-member=stack]')).toHaveAttribute('data-room-slot', '0');
  await expect(stage.locator('[data-walking]')).toHaveCount(0);
  await page.evaluate(() => document.documentElement.setAttribute('data-no-playful', ''));
  await expect(stage).toBeHidden();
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


test('a destination makes a Folling walk there with independent steps', async ({ page, request }) => {
  await seed(page, request, false);
  await page.clock.install();
  await page.goto(base + '/app');
  const room = page.getByRole('region', { name:'The Follings' });
  await room.scrollIntoViewIfNeeded();
  await expect(room).toHaveAttribute('data-moving', 'true');
  await room.getByRole('button', { name: 'Bookshelf' }).click();
  const walker = room.locator('[data-walking=lead]');
  await expect(walker).toHaveCount(1);
  await expect(walker).toHaveAttribute('data-room-slot', '4');
  await expect(walker.locator('.cast-left-foot')).toHaveCSS('animation-name', 'folling-footstep');
  await expect(walker.locator('.foldling-room-path')).toHaveCSS('animation-name', 'folling-cross-room');
  const days = room.getByRole('group', { name: 'Join the Follings conversation' });
  await expect(days.getByRole('button', { name: 'Tell me a story' })).toHaveAttribute('aria-pressed', 'true');
  await page.clock.runFor(2150);
  await expect(walker).toHaveCount(0);
  expect(await room.locator('[data-room-slot]').evaluateAll(nodes => new Set(nodes.map(n => n.dataset.roomSlot)).size)).toBe(5);
});

test('Follings room swaps only the visitor and occupant, or moves without animation', () => {
  expect(moveInRoom(roomSeats, 'orbit', 0, true)).toBeNull();
  expect(moveInRoom(roomSeats, 'orbit', 5, true)).toBeNull();
  const walked = moveInRoom(roomSeats, 'orbit', 4, true);
  expect(walked.seats).toEqual(['comet', 'sprig', 'pip', 'stack', 'orbit']);
  expect(walked.trip).toMatchObject({ character: 'orbit', guest: 'comet', from: 0, target: 4 });
  expect(moveInRoom(roomSeats, 'pip', 0, false).trip).toBeNull();
  expect(roomSeats[0]).toBe('orbit');
});
