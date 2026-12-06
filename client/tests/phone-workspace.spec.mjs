import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const base = 'http://127.0.0.1:4174';
const password = 'silver kite orange';
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

test.use({ viewport: { width: 390, height: 834 }, hasTouch: true, isMobile: true });

async function init(page, request, { signIn = false } = {}) {
  const email = 'mobile-' + randomUUID() + '@test.invalid';
  const register = await request.post(base + '/api/auth/register', { data: { name: 'Nila Shah', email, password } });
  expect(register.status()).toBe(201);
  const { token } = await register.json();
  const headers = { Authorization: 'Bearer ' + token };
  const makeTeam = async (name) => {
    const r = await request.post(base + '/api/teams', { headers, data: { name, timezone: 'UTC' } });
    expect(r.ok()).toBeTruthy();
    return (await r.json()).team;
  };
  const team = await makeTeam('Northstar Studio');
  const second = signIn ? null : await makeTeam('CoastalOperationsAndWorkplaceDesign');
  const teamHeaders = { ...headers, 'X-Team': String(team.id) };
  const { me } = await (await request.get(base + '/api/bootstrap', { headers: teamHeaders })).json();
  await page.addInitScript(({ session, id, id2, me, appVersion }) => {
    if (session) localStorage.setItem('qc.token', session);
    localStorage.setItem('qc.team', String(id));
    localStorage.setItem('qc.welcomed.' + me, '1');
    localStorage.setItem('qc.seenVersion.' + me, appVersion);
    localStorage.setItem('qc.launchDone.' + id, '1');
    if (id2) localStorage.setItem('qc.launchDone.' + id2, '1');
  }, { session: signIn ? null : token, id: team.id, id2: second?.id, me: me.id, appVersion: version });
  return { email, team, second, teamHeaders };
}

function fits(page, selector) {
  return page.locator(selector).evaluate(el => {
    const b = el.getBoundingClientRect();
    return b.left >= -1 && b.right <= innerWidth + 1 && b.top >= -1 && b.bottom <= innerHeight + 1;
  });
}

test('phone signs in and creates tasks and events from the bottom menu', async ({ page, request }, info) => {
  const { email, teamHeaders } = await init(page, request, { signIn: true });
  await page.goto(base + '/app');
  await expect(page.locator('.auth-mobile-brand')).toContainText('Agram');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).tap();
  await expect(page.getByRole('navigation', { name: 'Main', exact: true })).toBeVisible();
  await expect(page.locator('.home-hero')).toBeVisible();
  await page.screenshot({ path: info.outputPath('agram-android-home.png'), animations: 'disabled' });

  const nav = page.getByRole('navigation', { name: 'Main' });
  await nav.getByRole('button', { name: 'Create', exact: true }).tap();
  const create = page.getByRole('dialog', { name: 'Create', exact: true });
  await expect(create.getByRole('button', { name: 'Close' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(create.getByRole('button', { name: /New event/ })).toBeFocused();
  await create.getByRole('button', { name: /New task/ }).tap();
  const task = page.getByRole('dialog', { name: 'New task' });
  await task.getByRole('textbox', { name: 'Task title' }).fill('Polish Android home screens');
  const taskResponse = page.waitForResponse(r => r.url().endsWith('/api/tasks') && r.request().method() === 'POST');
  await task.getByRole('button', { name: 'Create task', exact: true }).tap();
  expect((await taskResponse).ok()).toBeTruthy();
  if (await page.locator('.drawer').isVisible()) await page.keyboard.press('Escape');

  await nav.getByRole('button', { name: 'Create', exact: true }).tap();
  await create.getByRole('button', { name: /New event/ }).tap();
  await expect(page.getByLabel('Calendar view')).toHaveValue('day');
  const event = page.getByRole('form', { name: 'Schedule event' });
  await expect(event.getByRole('heading', { name: 'Schedule event' })).toBeFocused();
  await page.setViewportSize({ width: 320, height: 790 });
  const timing = event.getByRole('group', { name: 'Date & time' });
  const starts = timing.getByLabel('Starts', { exact: true });
  const ends = timing.getByLabel('Ends', { exact: true });
  expect((await starts.boundingBox()).y).toBeLessThan((await ends.boundingBox()).y);
  expect(await timing.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  const saveButton = event.getByRole('button', { name: 'Save event' });
  expect((await saveButton.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await expect.poll(() => fits(page, '.event-compose-save')).toBeTruthy();
  await event.getByText('Use a scheduling phrase', { exact:true }).tap();
  await event.getByLabel('Describe it naturally').fill('Android design review tomorrow from 3pm to 4pm');
  await expect(event.getByLabel('Title', { exact: true })).toHaveValue('Android design review');
  await expect(event.getByText('1h event')).toBeVisible();
  await event.getByRole('button', { name: 'Set duration to 30 minutes' }).tap();
  await expect(event.getByLabel('Ends', { exact:true })).toHaveValue(/T15:30$/);
  await event.getByText('People & reminders', { exact:true }).tap();
  await event.getByRole('checkbox', { name:'15 minutes before' }).check();
  await event.getByText('Location & details', { exact:true }).tap();
  await event.getByLabel('Location or link').fill('Design room');
  await expect.poll(() => fits(page, '.events-modal')).toBeTruthy();
  await page.screenshot({ path:info.outputPath('agram-android-event-scheduling.png'), animations:'disabled' });
  const eventResponse = page.waitForResponse(r => r.url().endsWith('/api/events') && r.request().method() === 'POST');
  await event.getByRole('button', { name: 'Save event' }).tap();
  const created = await eventResponse;
  expect(created.ok()).toBeTruthy();
  const saved = await created.json();
  expect(saved).toMatchObject({ title:'Android design review', location:'Design room', reminder_minutes:[15] });
  expect(saved.ends_at).toMatch(/T15:30$/);
  await expect(event).toBeHidden();
  const entry = page.getByRole('button', { name:/15:00.*Android design review/ });
  await expect(entry).toBeVisible();
  await entry.tap();
  const editor = page.getByRole('dialog', { name:'Edit event' });
  await expect(editor.getByRole('heading')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(editor.getByRole('button', { name:'Save event' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(editor).toBeHidden();
  await expect(entry).toBeFocused();
  expect((await request.get(base + '/api/tasks', { headers: teamHeaders })).ok()).toBeTruthy();
});

test.describe('desktop event composer', () => {
  test.use({ viewport:{ width:1280, height:840 }, isMobile:false, hasTouch:false });
  test('edits dates, validates the range and saves in dark mode', async ({ page, request }, info) => {
    const { teamHeaders } = await init(page, request);
    await page.addInitScript(() => localStorage.setItem('qc.theme', 'dark'));
    await page.goto(base + '/app');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.getByRole('button', { name:'New event', exact:true }).click();
    const composer = page.getByRole('dialog', { name:'Schedule event' });
    await composer.getByLabel('Title', { exact:true }).fill('Desktop planning');
    await expect(composer.getByLabel('Describe it naturally')).toBeHidden();
    const start = await composer.getByLabel('Starts', { exact:true }).inputValue();
    await composer.getByLabel('Ends', { exact:true }).fill(start);
    await composer.getByRole('button', { name:'Save event' }).click();
    await expect(composer.getByRole('alert')).toHaveText('The event must end after it starts.');
    await composer.getByRole('button', { name:'Set duration to 45 minutes' }).click();
    await expect(composer.getByRole('alert')).toHaveCount(0);
    await expect(composer.getByText('45m event')).toBeVisible();
    await expect.poll(() => fits(page, '.events-modal')).toBeTruthy();
    await page.screenshot({ path:info.outputPath('agram-desktop-event-scheduling.png'), animations:'disabled' });
    await composer.getByRole('button', { name:'Save event' }).click();
    const chip = page.getByRole('button', { name:/Desktop planning/ });
    await chip.click();
    const editor = page.getByRole('dialog', { name:'Edit event' });
    await editor.getByLabel('Title', { exact:true }).fill('Desktop plan updated');
    await editor.getByRole('button', { name:'Save event' }).click();
    await expect(page.getByRole('button', { name:/Desktop plan updated/ })).toBeVisible();
    const response = await request.get(base + '/api/events', { headers:teamHeaders });
    expect(response.ok()).toBeTruthy();
    expect(await response.json()).toEqual(expect.arrayContaining([expect.objectContaining({ title:'Desktop plan updated' })]));
  });
});

test('phone chat stays usable with a short keyboard viewport, supports multiline replies, and restores the chat filter', async ({ page, request }, info) => {
  const { teamHeaders } = await init(page, request);
  const conv = await (await request.get(base + '/api/conversations', { headers: teamHeaders })).json();
  const teamChat = conv.find(c => c.kind === 'team');
  const path = base + '/api/conversations/' + teamChat.id + '/messages';
  expect((await request.post(path, { headers: teamHeaders, data: { body: 'Android release notes are ready for review.' } })).ok()).toBeTruthy();
  expect((await request.post(path, { headers: teamHeaders, data: { body: 'The new task and calendar layouts are looking good too.' } })).ok()).toBeTruthy();
  await page.goto(base + '/app');
  const nav = page.getByRole('navigation', { name: 'Main' });
  await nav.getByRole('button', { name: 'Messages', exact: true }).tap();
  const chats = page.getByRole('complementary', { name: 'Conversations' });
  await expect(chats.getByRole('heading', { name: 'Conversations', exact: true })).toBeVisible();
  const search = chats.getByRole('textbox', { name: 'Search chats' });
  await search.fill('every');
  await chats.locator('.cl-item').first().tap();
  await expect(nav).toBeHidden();
  const composer = page.locator('.ct-compose textarea');
  await expect(page.getByText('Android release notes are ready for review.')).toBeVisible();
  await page.screenshot({ path: info.outputPath('agram-android-chat.png'), animations: 'disabled' });
  await composer.fill('Looks good.');
  await composer.press('End');
  await composer.press('Enter');
  await expect(composer).toHaveValue('Looks good.\n');
  await composer.press('Backspace');
  await page.setViewportSize({ width: 390, height: 415 });
  expect(await fits(page, '.ct-compose')).toBeTruthy();
  await page.getByRole('button', { name: 'Send', exact: true }).tap();
  await expect(page.locator('.msg:not(.pending) .bubble').getByText('Looks good.', { exact: true })).toBeVisible();
  const reply = page.locator('.msg').filter({ hasText: 'Looks good.' });
  await reply.getByRole('button', { name: 'Message actions' }).tap();
  await reply.getByRole('button', { name: 'Reply to message' }).tap();
  await expect(page.locator('.ct-replying')).toContainText('Looks good.');
  await composer.fill('One more thought');
  await page.getByRole('button', { name: 'Send', exact: true }).tap();
  await expect(page.locator('.msg:not(.pending) .msg-reply-preview')).toContainText('Looks good.');
  await page.getByRole('button', { name: 'Back to chats' }).tap();
  await expect(search).toHaveValue('every');
});

test('320px workspace switcher and grouped More menu fit, with desktop rail unchanged', async ({ page, request }) => {
  const { second } = await init(page, request);
  await page.setViewportSize({ width: 320, height: 680 });
  await page.goto(base + '/app');
  await expect(page.locator('.welcome-brand-mark')).toBeVisible();
  await page.getByTitle('Switch workspace').tap();
  await expect(page.locator('.phone-workspace .ts-menu')).toBeVisible();
  expect(await fits(page, '.phone-workspace .ts-menu')).toBeTruthy();
  await page.locator('.phone-workspace .ts-menu').getByRole('button', { name: second.name }).tap();
  await expect(page.locator('.phone-workspace-copy strong')).toHaveText(second.name);
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'More' }).tap();
  const menu = page.getByRole('dialog', { name: 'Explore workspace' });
  await expect(menu.getByRole('heading', { name: 'Account & support' })).toBeVisible();
  await expect.poll(() => fits(page, '.phone-sheet .modal')).toBeTruthy();
  await menu.getByRole('button', { name: 'Team board' }).tap();
  await expect(page.getByRole('heading', { name: 'Team board', exact: true })).toBeVisible();
  await page.setViewportSize({ width: 1366, height: 800 });
  await expect(page.getByRole('navigation', { name: 'Workspace', exact: true })).toBeVisible();
  await expect(page.locator('.phone-workspace')).toBeHidden();
});

test('320px chat fits long links and large text with an overlay-style Android keyboard', async ({ page, request }) => {
  const { teamHeaders } = await init(page, request);
  const conversations = await (await request.get(base + '/api/conversations', { headers: teamHeaders })).json();
  const chat = conversations.find(c => c.kind === 'team');
  const link = 'https://example.test/' + 'unbroken-reference-'.repeat(20);
  expect((await request.post(base + '/api/conversations/' + chat.id + '/messages', {
    headers: teamHeaders, data: { body: link },
  })).status()).toBe(201);
  await page.addInitScript(() => {
    localStorage.setItem('qc.ease', JSON.stringify({ size: 'xxl', targets: true }));
    // The Chrome/TWA variant where the IME shrinks the visible viewport only.
    const visual = new EventTarget();
    let keyboardHeight = 0;
    Object.defineProperties(visual, {
      height: { get: () => window.innerHeight - keyboardHeight },
      scale: { get: () => 1 },
    });
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: visual });
    window.resizeVisualViewportForTest = amount => {
      keyboardHeight = amount;
      visual.dispatchEvent(new Event('resize'));
    };
  });
  await page.setViewportSize({ width: 320, height: 680 });
  await page.goto(base + '/app');
  const nav = page.getByRole('navigation', { name: 'Main', exact: true });
  await nav.getByRole('button', { name: 'Messages', exact: true }).tap();
  await page.locator('.cl-item').filter({ hasText: 'Everyone' }).tap();
  const thread = page.locator('.chat-thread');
  await expect(thread.getByRole('link', { name: link })).toBeVisible();
  await expect.poll(() => thread.locator('.ct-body').evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  const message = thread.locator('.msg[data-chat-message]').filter({ hasText: link });
  const more = message.getByRole('button', { name: 'Message actions' });
  const moreBox = await more.boundingBox();
  expect(moreBox.width).toBeGreaterThanOrEqual(44);
  expect(moreBox.height).toBeGreaterThanOrEqual(44);
  expect(moreBox.x + moreBox.width).toBeLessThanOrEqual(320);
  await more.tap();
  const actions = message.getByRole('group', { name: 'Actions for this message' });
  const replyAction = actions.getByRole('button', { name: 'Reply to message' });
  await expect(actions).toBeVisible();
  expect((await actions.boundingBox()).height).toBeLessThan(100);
  expect(await actions.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await replyAction.focus();
  await page.keyboard.press('Escape');
  await expect(more).toBeFocused();
  await expect(actions).toBeHidden();
  await more.tap();
  await replyAction.tap();
  await expect(thread.locator('.ct-replying')).toBeVisible();
  await page.evaluate(() => window.resizeVisualViewportForTest(400));
  await expect(page.locator('html')).toHaveAttribute('data-phone-keyboard', '');
  await expect.poll(() => thread.locator('.ct-compose').evaluate(el => Math.ceil(el.getBoundingClientRect().bottom))).toBeLessThanOrEqual(281);
  const composer = thread.getByRole('textbox', { name: 'Message Everyone' });
  await composer.fill('Still fits with the keyboard open');
  const send = thread.getByRole('button', { name: 'Send', exact: true });
  expect(await send.evaluate(el => el.getBoundingClientRect().right)).toBeLessThanOrEqual(320);
  await send.tap();
  await expect(thread.locator('.msg:not(.pending) .bubble').getByText('Still fits with the keyboard open')).toBeVisible();
  await expect.poll(() => thread.locator('.ct-body').evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await expect(thread.getByRole('button', {name:'Jump to original message'})).toBeVisible();
  await composer.blur();
  await page.evaluate(() => window.resizeVisualViewportForTest(0));
  await expect(page.locator('html')).not.toHaveAttribute('data-phone-keyboard', '');
  await thread.getByRole('button', { name: 'Back to chats' }).tap();
  await expect(nav).toBeVisible();
});

test('conversation filters and keyboard-safe search carry across screen sizes', async ({ page, request }, info) => {
  const { teamHeaders } = await init(page, request);
  const { team: { invite_code: code } } = await (await request.get(base + '/api/bootstrap', { headers: teamHeaders })).json();
  const other = await request.post(base + '/api/auth/register', {
    data: { name: 'Riya Joshi', email: 'riya-' + randomUUID() + '@test.invalid', password },
  });
  expect(other.status()).toBe(201);
  const invited = await other.json();
  expect((await request.post(base + '/api/teams/join', {
    headers: { Authorization: 'Bearer ' + invited.token }, data: { code },
  })).ok()).toBeTruthy();
  const direct = await request.post(base + '/api/conversations', {
    headers: teamHeaders, data: { user_ids: [invited.user.id] },
  });
  expect(direct.ok()).toBeTruthy();
  await page.goto(base + '/app');
  const nav = page.getByRole('navigation', { name: 'Main', exact: true });
  await nav.getByRole('button', { name: 'Messages', exact: true }).tap();
  const chats = page.getByRole('complementary', { name: 'Conversations' });
  const filters = chats.getByRole('group', { name: 'Filter conversations' });
  await expect(nav.getByRole('button', { name: 'Messages', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(chats.getByRole('button', { name: /Riya Joshi/ })).toBeVisible();
  await page.screenshot({ path: info.outputPath('agram-android-inbox.png'), animations: 'disabled' });
  await filters.getByRole('button', { name: 'Groups' }).tap();
  await expect(filters.getByRole('button', { name: 'Groups' })).toHaveAttribute('aria-pressed', 'true');
  await expect(chats.getByRole('button', { name: /Riya Joshi/ })).toHaveCount(0);
  await expect(chats.getByRole('button', { name: /Everyone/ })).toBeVisible();
  await filters.getByRole('button', { name: 'Unread' }).tap();
  await expect(chats.getByText('You’re all caught up')).toBeVisible();
  const buddy = chats.locator('.chat-list-empty .orbit-buddy');
  await expect(buddy).toBeVisible();
  await expect(buddy).toHaveAttribute('aria-hidden', 'true');
  await expect(buddy).toHaveAttribute('data-character', 'pip');
  await expect(buddy).toHaveCSS('animation-name', 'none');
  await expect(filters.getByRole('button', { name: 'Unread' })).toHaveAttribute('aria-pressed', 'true');
  await page.screenshot({ path: info.outputPath('agram-play-messages.png'), animations: 'disabled', style: '* { -webkit-tap-highlight-color: transparent !important; }' });
  await chats.getByRole('textbox', { name: 'Search chats' }).fill('no matching name');
  await expect(chats.getByText('No chats match')).toBeVisible();
  await expect(buddy).toHaveCount(0);
  await chats.getByRole('textbox', { name: 'Search chats' }).fill('');
  await page.setViewportSize({ width: 1366, height: 800 });
  await expect(filters).toBeVisible();
  await expect(filters.getByRole('button', {name:'Unread'})).toHaveAttribute('aria-pressed','true');
  await filters.getByRole('button', {name:'All',exact:true}).click();
  await expect(chats.getByRole('button', { name: /Riya Joshi/ })).toBeVisible();
});

test.describe('mobile sign-in arrival', () => {
  test.use({ viewport: { width: 320, height: 635 }, reducedMotion: 'reduce' });

  test('compact sign-in stays readable, scrolls and keeps recovery reachable', async ({ page }, info) => {
    await page.goto(base + '/app');
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
    await expect(page.locator('.auth-orbit')).toBeVisible();
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(page.locator('.auth-orbit-mark img')).toHaveCSS('animation-name', 'none');
    const locale = page.getByRole('combobox', { name: 'Language' });
    await expect(locale).toHaveCSS('color', 'rgb(242, 246, 255)');
    await expect(locale).toHaveCSS('background-color', 'rgb(32, 43, 81)');
    expect(await fits(page, '.auth-tools')).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    await page.screenshot({ path: info.outputPath('agram-android-sign-in.png'), animations: 'disabled', fullPage: true });

    await page.setViewportSize({ width: 320, height: 360 });
    await expect(page.locator('.auth-orbit')).toBeHidden();
    await page.getByLabel('Email', { exact: true }).fill('tester@test.invalid');
    await page.getByRole('button', { name: 'Forgot password?' }).tap();
    await expect(page.getByRole('button', { name: 'Back to sign in' })).toBeVisible();
    await page.getByRole('button', { name: 'Back to sign in' }).tap();
    await page.getByRole('button', { name: 'Create an account' }).tap();
    await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
    await page.getByRole('button', { name: 'Sign in', exact: true }).tap();
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  });
});

test('the phone workspace keeps real priorities and the main dock within reach', async ({ page, request }, info) => {
  const { teamHeaders } = await init(page, request);
  await page.addInitScript(() => {
    localStorage.setItem('qc.welcomeMotionPaused', '1');
  });
  const appBootstrap = await (await request.get(base + '/api/bootstrap', { headers: teamHeaders })).json();
  const today = new Date();
  const ymd = [today.getFullYear(), String(today.getMonth() + 1).padStart(2, '0'), String(today.getDate()).padStart(2, '0')].join('-');
  const taskTitle = 'Review the launch brief';
  const task = await request.post(base + '/api/tasks', {
    headers: teamHeaders,
    data: { title: taskTitle, assignee_ids: [appBootstrap.me.id], due_date: ymd }
  });
  expect(task.ok()).toBeTruthy();
  await page.goto(base + '/app');
  const nav = page.getByRole('navigation', { name: 'Main', exact: true });
  await expect(nav.getByRole('button', { name: 'Home' })).toHaveAttribute('aria-current', 'page');
  const masthead = page.getByRole('region', { name: /Nila/ });
  await expect(masthead.locator('.lede')).toHaveText('1 task is due today.');
  const engraving = masthead.locator('.home-engraving');
  await expect(engraving).toBeVisible();
  await expect(engraving).toHaveAttribute('aria-hidden', 'true');
  await expect(page.locator('.home-priorities .focus-item.first')).toHaveCSS('border-inline-start-width', '2px');
  await expect(page.getByRole('progressbar', { name: 'Daily progress' })).toBeVisible();
  await expect(page.getByRole('button', { name: taskTitle })).toBeInViewport();
  await page.screenshot({ path: info.outputPath('agram-workspace-home.png'), animations: 'disabled' });

  await page.setViewportSize({ width: 320, height: 650 });
  expect(await masthead.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await page.emulateMedia({ forcedColors:'active' });
  await expect(engraving).toBeHidden();
  await expect(masthead.getByRole('button', { name:'Plan my day' })).toBeVisible();
  await page.emulateMedia({ forcedColors:'none' });
  const glance = page.getByRole('region', { name: 'At a glance' });
  expect(await glance.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  expect(await fits(page, '.tabbar')).toBe(true);
  await glance.getByRole('button', { name: /Messages/ }).tap();
  await expect(nav.getByRole('button', { name: 'Messages', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('button', { name: 'Groups', exact: true })).toBeVisible();
  await nav.getByRole('button', { name: 'More' }).tap();
  const menu = page.getByRole('dialog', { name: 'Explore workspace' });
  await expect(menu.getByRole('heading', { name: 'Account & support' })).toBeVisible();
  await menu.getByRole('button', { name: 'Close' }).tap();
  await expect(nav.getByRole('button', { name: 'More' })).toBeFocused();

  // The artwork should appear only once actual work reaches the daily goal, and stay still in Reduce Motion.
  const { id } = await task.json();
  for (const [i, taskId] of [id, null, null].entries()) {
    const seed = taskId || (await (await request.post(base + '/api/tasks', {
      headers: teamHeaders, data: { title: `Completed fixture ${i}`, assignee_ids: [appBootstrap.me.id] }
    })).json()).id;
    expect((await request.patch(base + '/api/tasks/' + seed, { headers: teamHeaders, data: { status: 'done' } })).ok()).toBeTruthy();
  }
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(base + '/app');
  await expect(page.getByRole('progressbar', { name: 'Daily progress' })).toHaveAttribute('value', '3');
  const goal = page.locator('.welcome-goal');
  await expect(goal).toContainText('Goal reached');
  await expect(goal.locator('svg')).toBeVisible();
  await expect(goal.locator('.orbit-buddy')).toHaveCount(0);
  await expect(page.locator('.empty-art .orbit-buddy-mobile')).toHaveCount(0);
  const homeFolling=page.locator('[data-folling-nook=greeting] .home-folling-arrival');
  await expect(homeFolling).toBeVisible();
  await expect(homeFolling).toHaveCSS('animation-name','none');
  await page.setViewportSize({ width: 390, height: 840 });
  await page.screenshot({ path: info.outputPath('agram-play-goal.png'), animations: 'disabled' });

  await page.getByRole('button', { name: 'Plan my day' }).tap();
  const planBuddy = page.locator('.empty-art .orbit-buddy[data-buddy="plan"]');
  await expect(planBuddy).toBeVisible();
  await expect(planBuddy).toHaveAttribute('data-character', 'sprig');
  await expect(page.locator('.myday-head')).not.toContainText('Planned work');
  await expect(page.locator('.myday-meters .meter')).toHaveCount(1);
  await expect(page.getByText('Nothing planned yet')).toBeVisible();
  await page.locator('.myday-grid > section').screenshot({ path: info.outputPath('agram-warm-my-day.png'), animations: 'disabled' });
  await page.getByRole('button', { name: 'See suggestions' }).tap();
  await expect(page.getByRole('heading', { name: 'Suggestions', exact: true })).toBeFocused();

  await nav.getByRole('button', { name: 'More' }).tap();
  await page.getByRole('dialog', { name: 'Explore workspace' }).getByRole('button', { name: 'Inbox', exact: true }).tap();
  await expect(page.locator('.empty-art .orbit-buddy[data-buddy="mail"]')).toBeVisible();

  await page.getByRole('button', { name: /settings for /i }).tap();
  const preference = page.getByRole('checkbox', { name: /Playful details/ });
  await expect(preference).toBeChecked();
  await preference.uncheck();
  await expect(page.locator('html')).toHaveAttribute('data-no-playful', '');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-no-playful', '');
  await nav.getByRole('button', { name: 'Home', exact: true }).tap();
  await page.getByRole('button', { name: 'Plan my day' }).tap();
  await expect(planBuddy).toBeHidden();
  await page.setViewportSize({ width: 320, height: 650 });
  expect(await page.locator('.myday-head').evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await expect(page.getByRole('button', { name: 'See suggestions' })).toBeVisible();
  await expect(page.locator('.empty-art .orbit-buddy-fallback')).toBeVisible();
  await expect(page.getByText('Nothing planned yet')).toBeVisible();

  const plannedTitles = ['Draft the outline', 'Review the final slides'];
  for (const title of plannedTitles) {
    const entry = await request.post(base + '/api/tasks', {
      headers: teamHeaders, data: { title, assignee_ids: [appBootstrap.me.id] }
    });
    expect(entry.ok()).toBeTruthy();
    const added = await request.post(base + '/api/my-day', {
      headers: teamHeaders, data: { day: ymd, task_id: (await entry.json()).id }
    });
    expect(added.ok()).toBeTruthy();
  }
  await page.goto(base + '/app');
  await page.getByRole('button', { name: 'Plan my day' }).tap();
  const rowTitles = page.locator('.plan-list .plan-title');
  await expect(rowTitles).toHaveText(plannedTitles);
  await page.getByRole('button', { name: 'Reorder tasks' }).tap();
  const earlier = page.getByRole('button', { name: 'Move Review the final slides earlier' });
  expect((await earlier.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await earlier.tap();
  await expect(rowTitles).toHaveText([...plannedTitles].reverse());
  await expect(earlier).toHaveAttribute('aria-disabled', 'true');
  expect(await page.locator('.myday .plan-list').evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await page.goto(base + '/app');
  await page.getByRole('button', { name: 'Plan my day' }).tap();
  await expect(rowTitles).toHaveText([...plannedTitles].reverse());

});

test('phone board status controls track scrolling and open the right task', async ({ page, request }, info) => {
  const { teamHeaders } = await init(page, request);
  await page.setViewportSize({ width: 360, height: 790 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const labels = ['Prepare the launch brief', 'Review final copy', 'Ship the Android update', 'Send the handover notes'];
  const { me } = await (await request.get(base + '/api/bootstrap', { headers: teamHeaders })).json();
  const date = new Date();
  date.setDate(date.getDate() + 1);
  const due = [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
  for (const [i, status] of ['todo', 'in_progress', 'done', 'todo'].entries()) {
    expect((await request.post(base + '/api/tasks', {
      headers: teamHeaders, data: { title: labels[i], status, due_date: due, assignee_ids: [me.id] }
    })).ok()).toBeTruthy();
  }
  await page.goto(base + '/app');
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'More' }).tap();
  await page.getByRole('dialog', { name: 'Explore workspace' }).getByRole('button', { name: 'Team board' }).tap();
  const board = page.locator('.board');
  const lanes = page.getByRole('group', { name: 'Board status columns' });
  await expect(lanes.getByRole('button', { name: /Backlog 0/ })).toHaveAttribute('aria-current', 'true');
  const backlog = page.getByRole('region', { name: 'Backlog' });
  await expect(backlog.getByText('No tasks in this column')).toBeVisible();
  await expect(backlog.locator('.orbit-buddy')).toHaveAttribute('aria-hidden', 'true');
  await expect(backlog.locator('.orbit-buddy')).toHaveAttribute('data-character', 'stack');
  await page.screenshot({ path: info.outputPath('agram-play-board.png'), animations: 'disabled' });

  const todo = lanes.getByRole('button', { name: /To do 2/ });
  await todo.tap();
  await expect(todo).toHaveAttribute('aria-current', 'true');
  await expect(todo).toHaveCSS('border-block-end-width', '2px');
  expect((await todo.boundingBox()).height).toBeGreaterThanOrEqual(44);
  const todoLane = page.getByRole('region', { name: 'To do', exact: true });
  const mobileMove = todoLane.getByRole('combobox', { name: `Move ${labels[0]}` });
  await expect(mobileMove.locator('..').locator('.board-move-caption')).toHaveText('Move');
  expect((await mobileMove.boundingBox()).width).toBeGreaterThanOrEqual(44);
  const quickAdd = todoLane.getByTitle('Add to To do');
  expect((await quickAdd.boundingBox()).width).toBeGreaterThanOrEqual(44);
  const search = page.getByRole('textbox', { name: 'Search tasks' });
  expect((await search.boundingBox()).width).toBeGreaterThan(120);
  await page.screenshot({ path: info.outputPath('agram-android-team-board.png'), animations: 'disabled' });

  const done = lanes.getByRole('button', { name: /^Done 1$/ });
  await done.tap();
  await expect(done).toHaveAttribute('aria-current', 'true');
  await page.getByRole('region', { name: 'Done', exact: true }).getByRole('button', { name: labels[2] }).tap();
  const taskPanel = page.getByRole('dialog', { name: `Task ${labels[2]}` });
  await expect(taskPanel).toBeVisible();
  await page.setViewportSize({width:320,height:790});
  const essentials = taskPanel.getByRole('group', {name:'Task essentials'});
  await expect(essentials.getByText('Nila Shah', {exact:true})).toBeVisible();
  await expect(essentials.getByText('Schedule', {exact:true})).toBeVisible();
  const schedule = essentials.getByTitle('When: due by a date, or from → to');
  expect((await schedule.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await schedule.focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  await expect(schedule).toBeFocused();
  await expect(schedule).toHaveCSS('outline-style', 'solid');
  await page.keyboard.press('Enter');
  await expect(schedule).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Enter');
  await expect(schedule).toHaveAttribute('aria-expanded', 'false');
  const region = taskPanel.getByRole('region', {name:'Description'});
  await region.getByRole('button', {name:'Add a description…'}).tap();
  await region.getByRole('textbox').fill('Ship the tested release and share the notes.');
  await region.getByRole('button', {name:'Save', exact:true}).tap();
  await expect(region.getByText('Ship the tested release and share the notes.')).toBeVisible();
  expect(await taskPanel.locator('.drawer-b').evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await essentials.scrollIntoViewIfNeeded();
  await page.screenshot({ path:info.outputPath('agram-open-task.png'), animations:'disabled' });
  await page.keyboard.press('Escape');
  await page.setViewportSize({width:360,height:790});
  await board.evaluate(el => { el.scrollLeft = 0; });
  await expect(lanes.getByRole('button', { name: /Backlog 0/ })).toHaveAttribute('aria-current', 'true');

  await page.getByRole('textbox', { name: 'Search tasks' }).fill('final copy');
  await expect(lanes.getByRole('button', { name: /To do 0/ })).toBeVisible();
  await expect(lanes.getByRole('button', { name: /In progress 1/ })).toBeVisible();
  await page.setViewportSize({ width: 1366, height: 800 });
  await expect(lanes).toBeHidden();
  await expect(page.locator('.board-move-caption').first()).toBeHidden();
});

test('Foldlings visit quietly on phone pages, respect focus and keep a shared cooldown', async ({ page, request }, info) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await init(page, request);
  await page.clock.install();
  await page.goto(base + '/app');
  const nav = page.getByRole('navigation', { name: 'Main', exact: true });
  const perch = page.locator('.foldling-perch');
  const quote = perch.locator('.foldling-quote');
  await expect(page.locator('[data-folling-nook=greeting] [data-character-name=Veylo]')).toBeVisible();
  await nav.getByRole('button', { name: 'My work', exact: true }).tap();
  await expect(perch).toHaveAttribute('data-foldling-room', 'my');
  await expect(perch.locator('[data-character=orbit]')).toBeVisible();
  await expect(perch.locator('.foldling-air')).toHaveCSS('animation-name', 'living-hover');
  await expect(perch.locator('.foldling-air')).toHaveCSS('animation-iteration-count', 'infinite');
  await expect(perch.locator('svg.orbit-buddy')).toHaveAttribute('data-rig-active', '');
  await expect(perch.locator('.folling-blink-lid').first()).toHaveCount(1);
  await expect(perch.locator('.face-eye-open').first()).not.toHaveCSS('animation-name', 'living-blink');
  await expect(quote).toHaveCount(0);
  const header = page.locator('.topbar');
  expect(await fits(page, '.list-panel > .empty')).toBeTruthy();
  const before = await header.evaluate(el => el.getBoundingClientRect().height);
  await page.clock.fastForward(12000);
  await expect(quote).toContainText('Veylo');
  await expect(perch).toHaveAttribute('data-foldling-position', 'list-shelf');
  await expect(page.locator('.topbar .foldling-perch')).toHaveCount(0);
  await expect(perch.locator('svg')).toHaveCSS('animation-name', 'foldling-gesture');
  await expect(perch.locator('.foldling-air')).toHaveCSS('animation-name', 'living-hover');
  expect(await header.evaluate(el => el.getBoundingClientRect().height)).toBeCloseTo(before, 0);
  expect(await fits(page, '.foldling-quote')).toBeTruthy();
  await page.screenshot({ path: info.outputPath('agram-foldlings-on-my-work.png'), animations: 'disabled' });

  await page.getByRole('button', { name: 'Search workspace' }).tap();
  await expect(perch).not.toBeVisible();
  await expect(quote).toHaveCount(0);
  await page.keyboard.press('Escape');
  await nav.getByRole('button', { name: 'Messages' }).tap();
  await expect(perch.locator('[data-character=orbit]')).toBeVisible();
  await page.clock.fastForward(15000);
  await expect(quote).toHaveCount(0);

  const search = page.locator('.cl-head input').first();
  await search.focus();
  await expect(perch.locator('.foldling-air')).toHaveCSS('animation-play-state', 'paused');
  await page.clock.fastForward(80000);
  await expect(quote).toHaveCount(0);
  await search.blur();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.fastForward(14000);
  await expect(quote).toBeVisible();
  await expect(perch.locator('svg')).not.toHaveAttribute('data-character-name', 'Veylo');
  await expect(perch.locator('svg')).toHaveCSS('animation-name', 'none');
  await expect(perch.locator('.foldling-air')).toHaveCSS('animation-name', 'none');
  const firstVisitor = await perch.locator('svg').getAttribute('data-character-name');
  const previousLine = await quote.locator('span').textContent();
  await page.clock.fastForward(69000);
  await expect(quote).toBeVisible();
  await expect(perch.locator('svg')).not.toHaveAttribute('data-character-name', firstVisitor);
  await expect(quote.locator('span')).not.toHaveText(previousLine);
  // The second guest stays as we step into another room.
  const carry = await perch.locator('svg').getAttribute('data-character-name');
  await nav.getByRole('button', { name:'My work' }).tap();
  await expect(perch.locator('svg')).toHaveAttribute('data-character-name', carry);
  await expect(quote).toHaveCount(0);
  await page.setViewportSize({ width: 1250, height: 800 });
  await expect(page.locator('.room-foldling-stop .foldling-perch')).toBeVisible();
  await expect(perch.locator('svg')).toHaveAttribute('data-character-name', carry);
  await page.setViewportSize({ width: 320, height: 740 });

  await page.getByRole('button', { name: /settings for /i }).tap();
  const off = page.getByRole('checkbox', { name: /Playful details/ });
  await off.uncheck();
  await nav.getByRole('button', { name: 'My work', exact: true }).tap();
  await expect(perch).not.toBeVisible();
  await page.clock.fastForward(90000);
  await expect(quote).toHaveCount(0);
});

test('Foldling idle turns are visible-only, take turns and pause out of the way', async ({ page, request }) => {
  await init(page, request);
  // Seed before the route renders, so the visit and idle timers cannot race.
  await page.addInitScript(() => { Math.random = () => .9999; });
  await page.clock.install();
  await page.goto(base + '/app');
  // Keep these animation-specific assertions scoped to the permanent board actors.
  await page.addStyleTag({content:'.foldling-perch { display:none !important; }'});
  const nav = page.getByRole('navigation', { name: 'Main', exact: true });
  await nav.getByRole('button', { name: 'More' }).tap();
  await page.getByRole('dialog', { name: 'Explore workspace' }).getByRole('button', { name: 'Team board', exact: true }).tap();
  const visibleStack = page.locator('.orbit-buddy[data-character=stack]:visible').first();
  await expect(visibleStack).toBeVisible();
  const sleep = page.locator('.orbit-buddy[data-routine=stack-nap]');
  const acting = page.locator('.orbit-buddy[data-routine]');
  // Wait for a native intersection delivery before advancing the idle clock.
  await visibleStack.evaluate(el => new Promise(resolve => {
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.intersectionRatio < .65) return;
      observer.disconnect();
      resolve();
    }, { threshold: .65 });
    observer.observe(el);
  }));
  await page.clock.runFor(9400);
  await expect(sleep).toHaveCount(1);
  await expect(acting).toHaveCount(1);
  await expect(sleep.locator('.foldling-face')).toHaveAttribute('data-expression', 'sleepy');
  await expect(sleep.locator('.ob-figure')).toHaveCSS('animation-name', 'foldling-nap');
  await expect(sleep.locator('.foldling-air')).toHaveCSS('animation-name', 'living-book');
  await page.locator('.task-board-view input').first().focus();
  await expect(acting).toHaveCount(0);
  await page.clock.fastForward(28000);
  await expect(acting).toHaveCount(0);
  await page.locator('.task-board-view input').first().blur();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.fastForward(27000);
  await expect(acting).toHaveCount(0);
  await expect(page.locator('.ob-dream:visible')).toHaveCount(0);
});

test('Foldling portraits stay distinct in the actual phone workspace', async ({ page, request }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await init(page, request);
  await page.addInitScript(() => { Math.random = () => .9999; });
  await page.clock.install();
  await page.goto(base + '/app');
  const nav = page.getByRole('navigation', { name: 'Main', exact: true });
  const portraits = new Set();
  const silhouettes = new Set();
  async function face(name, stageName, bodyId) {
    const avatar = page.locator(`.foldling-perch .orbit-buddy[data-character=${name}]:visible`).first();
    const visible = avatar.locator('.foldling-face');
    await expect(visible).toBeVisible();
    await expect(visible).toHaveAttribute('data-face', name);
    await expect(avatar).toHaveAttribute('data-character-name', stageName);
    await expect(avatar.locator('.foldling-body')).toHaveAttribute('data-body', bodyId);
    await expect(avatar.locator('.cast-torso')).toBeVisible();
    await expect(avatar.locator('.cast-left-hand')).toBeVisible();
    silhouettes.add(await avatar.locator('.cast-torso').getAttribute('d'));
    await expect(visible.locator('.face-iris')).toHaveCount(2);
    await expect(visible.locator('.face-catchlight')).toHaveCount(4);
    const paint = await visible.locator('.face-iris').first().getAttribute('fill');
    expect(paint).toMatch(/^url\(#cast-/);
    const d = await visible.locator('.foldling-eyes').getAttribute('d');
    expect(d).toBeTruthy();
    portraits.add(d);
    await expect(visible.locator('.foldling-cheek')).toHaveCount(2);
  }
  await nav.getByRole('button', { name:'My work' }).tap();
  await page.clock.fastForward(12000);
  await expect(page.locator('.foldling-quote')).toContainText('Veylo');
  await face('orbit', 'Veylo', 'moon-suit');
  for (const [key, name, body] of [
    ['comet', 'Zivelle', 'ribbon-suit'], ['stack', 'Brackit', 'book-jacket'],
    ['pip', 'Pelliko', 'courier-suit'], ['sprig', 'Mimri', 'seed-coat']
  ]) {
    await page.clock.fastForward(69000);
    await expect(page.locator('.foldling-quote')).toContainText(name);
    await face(key, name, body);
  }
  expect(portraits.size).toBe(5);
  expect(silhouettes.size).toBe(5);
});

test('Brackit’s signature move runs separate body, eye and paper beats', async ({ page, request }) => {
  await init(page, request);
  // Seed Brackit's seventh act (the balancing tabs), before the two new final choices.
  await page.addInitScript(() => { Math.random = () => .73; });
  await page.clock.install();
  await page.goto(base + '/app');
  await page.getByRole('navigation', { name:'Main', exact:true }).getByRole('button', { name:'More' }).tap();
  await page.getByRole('dialog', { name:'Explore workspace' }).getByRole('button', { name:'Team board', exact:true }).tap();
  await page.addStyleTag({content:'.foldling-perch { display:none !important; }'});
  const portrait = page.locator('.task-board-view [data-character-name=Brackit]:visible').first();
  await expect(portrait).toBeVisible();
  await portrait.evaluate(el => new Promise(resolve => {
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.intersectionRatio < .65) return;
      observer.disconnect();
      resolve();
    }, { threshold: .65 });
    observer.observe(el);
  }));
  await page.clock.runFor(8500);
  const active = page.locator('[data-routine=stack-tabs]');
  await expect(active).toHaveCount(1);
  await expect(active.locator('.ob-figure')).toHaveCSS('animation-name', 'brackit-balance');
  await expect(active.locator('.face-pupil-track').first()).toHaveCSS('animation-name', 'catch-the-prop');
  await expect(active.locator('.flair-tabs')).toHaveCSS('animation-name', 'tabs-tilt');
  await expect(active.locator('.cast-head')).toHaveCSS('animation-name', 'keep-balance');
});

test('Foldlings choose different visible in-page nooks without sitting on the controls', async ({ page, request }, info) => {
  await page.setViewportSize({ width: 390, height: 1040 });
  await init(page, request);
  await page.addInitScript(() => { Math.random = () => .9999; });
  await page.clock.install();
  await page.goto(base + '/app');
  const nav = page.getByRole('navigation', { name: 'Main', exact:true });
  await nav.getByRole('button', { name: 'More' }).tap();
  await page.getByRole('dialog', { name:'Explore workspace' }).getByRole('button', { name:'Files', exact:true }).tap();
  const perch = page.locator('.foldling-perch');
  await expect(perch).toHaveAttribute('data-foldling-position','title');
  await expect(page.getByText('No files yet', { exact:true })).toBeVisible();
  await expect(page.locator('[data-foldling-dock=files-empty]')).toBeVisible();
  await page.clock.runFor(12400);
  await expect(perch).toHaveAttribute('data-foldling-position', /^files-(empty|shelf)$/);
  const firstNook = await perch.getAttribute('data-foldling-position');
  await expect(perch.locator('.foldling-quote')).toBeVisible();
  await expect(page.getByRole('textbox',{name:'Search files and tasks'})).toBeVisible();
  await expect(await fits(page,'.foldling-quote')).toBeTruthy();
  await page.screenshot({path:info.outputPath('agram-foldlings-files-nook.png'),animations:'disabled'});

  await page.clock.fastForward(69000);
  await expect(perch).toHaveAttribute('data-foldling-position', firstNook === 'files-empty' ? 'files-shelf' : 'files-empty');
  await expect(perch.locator('.foldling-quote')).toBeVisible();
  // Keyboard focus and dialog never gets an overlapping talking character.
  await page.getByRole('textbox',{name:'Search files and tasks'}).focus();
  await expect(perch.locator('.foldling-quote')).toHaveCount(0);
  await expect(perch).not.toBeVisible();
});

test('Follings move on tap, keyboard and drag, with unboxed balloons above their heads', async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 1050 });
  await init(page, request);
  await page.clock.install();
  await page.goto(base + '/app');
  const nav = page.getByRole('navigation', { name:'Main', exact:true });
  await nav.getByRole('button', {name:'More'}).tap();
  await page.getByRole('dialog', {name:'Explore workspace'}).getByRole('button', {name:'Files', exact:true}).tap();
  await expect(page.getByText('No files yet',{exact:true})).toBeVisible();
  const perch = page.locator('.foldling-perch');
  const mover = page.getByRole('button',{name:'Move Veylo to another spot'});
  await expect(perch).toHaveAttribute('data-foldling-position','title');
  await mover.tap();
  await expect(perch).toHaveAttribute('data-foldling-position','files-shelf');
  await expect(perch.locator('.foldling-quote')).toBeVisible();
  await page.clock.runFor(375);
  const landing = perch.locator('.foldling-land');
  await expect(landing).toHaveAttribute('data-landing','loose-orbit');
  await expect(landing).toHaveCSS('animation-name','foldling-land-orbit');
  await page.clock.runFor(1050);
  await expect(landing).not.toHaveAttribute('data-landing');
  const shape = await perch.evaluate(el => {
    const balloon = el.querySelector('.foldling-quote');
    const char = el.querySelector('.folling-move');
    return { above: balloon.getBoundingClientRect().bottom <= char.getBoundingClientRect().top + 1,
      radius: parseFloat(getComputedStyle(balloon).borderTopLeftRadius),
      border: getComputedStyle(el.parentElement).borderTopWidth,
      dockFill: getComputedStyle(el.parentElement).backgroundColor,
      actorFill: getComputedStyle(char).backgroundColor,
      width: char.querySelector('svg').getBoundingClientRect().width };
  });
  expect(shape.above).toBeTruthy();
  expect(shape.radius).toBeGreaterThan(14);
  expect(shape.border).toBe('0px');
  expect(shape.width).toBeGreaterThanOrEqual(80);
  expect(shape.dockFill).toBe('rgba(0, 0, 0, 0)');
  expect(shape.actorFill).toBe('rgba(0, 0, 0, 0)');
  await mover.focus();
  await page.keyboard.press('Enter');
  await expect(perch).toHaveAttribute('data-foldling-position','files-empty');
  await expect(mover).toBeFocused();
  const a = await mover.boundingBox(), b = await page.locator('[data-foldling-dock=files-shelf]').boundingBox();
  await page.mouse.move(a.x+a.width/2,a.y+a.height/2);
  await page.mouse.down();
  await page.mouse.move(b.x+b.width/2,b.y+b.height/2,{steps:9});
  await page.mouse.up();
  await expect(perch).toHaveAttribute('data-foldling-position','files-shelf');

  // A tap cycles through every available nook, including the original spot.
  await mover.tap();
  await expect(perch).toHaveAttribute('data-foldling-position','files-empty');
  await page.emulateMedia({reducedMotion:'reduce'});
  await mover.tap();
  await expect(perch).toHaveAttribute('data-foldling-position','title');
  await page.clock.runFor(375);
  await expect(landing).not.toHaveAttribute('data-landing');
  await expect(page.getByRole('textbox',{name:'Search files and tasks'})).toBeEnabled();
});

test('workspace finish carries from chat to calendar, with a clean high contrast fallback', async ({ page, request }, info) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await init(page, request);
  await page.goto(base + '/app');
  const nav = page.getByRole('navigation', { name: 'Main', exact: true });
  await nav.getByRole('button', { name: 'Messages', exact: true }).tap();
  const search = page.getByRole('textbox', { name: 'Search chats' });
  await expect(search).toBeVisible();
  await expect(search.locator('..')).toHaveCSS('box-shadow', /inset/);
  await page.screenshot({ path: info.outputPath('Agram - Messages.png'), animations: 'disabled' });

  await nav.getByRole('button', { name: 'More', exact: true }).tap();
  await page.getByRole('dialog').getByRole('button', { name: 'Events', exact: true }).tap();
  const bar = page.locator('.events-toolbar');
  await expect(bar).toBeVisible();
  await expect(bar).toHaveCSS('background-image', 'none');
  const layout = await bar.evaluate(el => ({
    width: el.clientWidth,
    scrollWidth: el.scrollWidth,
    left: el.getBoundingClientRect().left,
    right: el.getBoundingClientRect().right,
    viewport: innerWidth,
  }));
  expect(layout.left).toBeGreaterThanOrEqual(0);
  expect(layout.right).toBeLessThanOrEqual(layout.viewport + 1);
  expect(layout.scrollWidth).toBeLessThanOrEqual(layout.width + 1);
  const daylightInk = await page.getByRole('heading',{name:'Day agenda'}).evaluate(el => {
    const read = document.createElement('span');
    read.style.color = 'var(--text)';
    el.append(read);
    return [getComputedStyle(el).color, getComputedStyle(read).color];
  });
  expect(daylightInk[0]).toBe(daylightInk[1]);
  await page.screenshot({ path: info.outputPath('Agram - Events.png'), animations: 'disabled' });
  await page.emulateMedia({ forcedColors: 'active' });
  await expect(bar).toHaveCSS('background-image', 'none');
  await expect(page.getByRole('button', { name: 'Schedule event', exact: true })).toBeVisible();
});

test('board focus counts stay scoped and a task can move without dragging', async ({ page, request }, info) => {
  const { teamHeaders } = await init(page, request);
  await page.emulateMedia({ reducedMotion:'reduce' });
  const seed = async data => {
    const res = await request.post(base + '/api/tasks', {headers:teamHeaders,data});
    expect(res.status()).toBe(201);
    return res.json();
  };
  const overdue = await seed({title:'Resolve the launch blocker',status:'todo',due_date:'2020-01-01',priority:'urgent'});
  await seed({title:'Review final artwork',status:'review'});
  await seed({title:'Prepare the handoff',status:'in_progress'});
  await page.goto(base+'/app');
  const nav = page.getByRole('navigation', {name:'Main'});
  await nav.getByRole('button',{name:'More',exact:true}).tap();
  await page.getByRole('dialog',{name:'Explore workspace'}).getByRole('button',{name:'Team board',exact:true}).tap();
  const signal = page.getByRole('group',{name:'Board focus'});
  await expect(signal.getByRole('button',{name:/All work\s*3/})).toHaveAttribute('aria-pressed','true');
  await signal.getByRole('button',{name:/Overdue\s*1/}).tap();
  await expect(signal.getByRole('button',{name:/Overdue\s*1/})).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('.board .card')).toHaveCount(1);
  const move = page.getByRole('combobox',{name:'Move Resolve the launch blocker'});
  await expect(move).toHaveValue('todo');
  const saved = page.waitForResponse(r => r.url().endsWith('/api/tasks/'+overdue.id) && r.request().method() === 'PATCH');
  await move.selectOption('done');
  expect((await saved).ok()).toBeTruthy();
  await expect(signal.getByRole('status')).toHaveText('Resolve the launch blocker moved to Done.');
  await expect(signal.getByRole('button',{name:/Overdue\s*0/})).toBeFocused();
  await expect(page.locator('.board .card')).toHaveCount(0);
  await signal.getByRole('button',{name:/All work\s*3/}).tap();
  await signal.getByRole('button',{name:/In review\s*1/}).tap();
  await expect(page.locator('.board .card')).toHaveCount(1);
  await expect(page.getByRole('region',{name:'In review',exact:true}).getByRole('button',{name:'Review final artwork'})).toBeInViewport();
  await page.getByRole('textbox',{name:'Search tasks'}).fill('handoff');
  await expect(signal.getByRole('button',{name:/All work\s*1/})).toBeVisible();
  await expect(signal.getByRole('button',{name:/In review\s*0/})).toBeVisible();
  await page.getByRole('button',{name:'Clear search'}).tap();
  await signal.getByRole('button',{name:/All work\s*3/}).tap();
  await page.setViewportSize({width:1440,height:900});
  await expect(signal.getByRole('button',{name:/All work\s*3/})).toBeVisible();
  await expect(page.getByRole('region',{name:'Done',exact:true}).getByRole('button',{name:'Resolve the launch blocker'})).toBeInViewport();
  const reviewLane = page.getByRole('region',{name:'In review',exact:true});
  const inProgress = page.getByRole('region',{name:'In progress',exact:true});
  await reviewLane.locator('.card').dragTo(inProgress.locator('.column-h'));
  await expect(inProgress.getByRole('button',{name:'Review final artwork'})).toBeVisible();
  await page.setViewportSize({width:390,height:844});
  await signal.getByRole('button',{name:/In review\s*0/}).tap();
  await expect(page.locator('.board .card')).toHaveCount(0);
  await signal.getByRole('button',{name:/All work\s*3/}).tap();
  await page.screenshot({path:info.outputPath('Agram-board-phone.png'),animations:'disabled'});
});

test('Agram Orbit marks distinguish navigation and stay readable at narrow widths', async ({ page, request }) => {
  await init(page, request);
  await page.setViewportSize({ width: 320, height: 760 });
  await page.goto(base + '/app');
  const nav = page.getByRole('navigation', { name: 'Main', exact: true });
  const home = nav.getByRole('button', { name: 'Home', exact: true });
  await expect(home).toHaveAttribute('aria-current', 'page');
  for (const [label, glyph] of [['Home', 'home'], ['Messages', 'chat'], ['Create', 'plus'], ['My work', 'work'], ['More', 'more']]) {
    const button = nav.getByRole('button', { name: label, exact: true });
    const mark = button.locator('svg[data-agram-glyph="' + glyph + '"]');
    await expect(mark).toBeVisible();
    await expect(mark).toHaveAttribute('aria-hidden', 'true');
    expect(await mark.locator('path').evaluate(e => e.getTotalLength())).toBeGreaterThan(0);
    expect((await button.boundingBox()).height).toBeGreaterThanOrEqual(44);
  }
  await nav.getByRole('button', { name: 'My work', exact: true }).tap();
  await expect(nav.getByRole('button', { name: 'My work', exact: true })).toHaveAttribute('aria-current', 'page');
  await nav.getByRole('button', { name: 'More', exact: true }).tap();
  const menu = page.getByRole('dialog', { name: 'Explore workspace' });
  for (const [label, glyph] of [['Inbox', 'inbox'], ['Events', 'calendar'], ['Team board', 'board'], ['Notebooks', 'book'], ['Files', 'files'], ['Insights', 'insights'], ['Settings', 'settings']]) {
    await expect(menu.getByRole('button', { name: label, exact: true }).locator('svg[data-agram-glyph="' + glyph + '"]')).toBeVisible();
  }
  await expect(menu.getByRole('link', { name: 'Agram website', exact: true }).locator('svg[data-agram-glyph="external"]')).toBeVisible();
  const shot = process.env.AGRAM_ORBIT_SCREENSHOT;
  if (shot) {
    await page.setViewportSize({ width: 390, height: 834 });
    await menu.screenshot({ path: shot, animations: 'disabled' });
  }
  await menu.getByRole('button', { name: 'Files', exact: true }).tap();
  await expect(page.getByRole('heading', { name: 'Files', exact: true }).first()).toBeVisible();
});

test('calendar day agenda shows every deadline, time clashes and the selected date', async ({page,request})=>{
  const { teamHeaders } = await init(page,request);
  await page.clock.setFixedTime(new Date('2031-01-31T10:00:00Z'));
  const seedEvent = async (title, starts_at, ends_at, more={})=>{
    const r = await request.post(base+'/api/events',{headers:teamHeaders,data:{title,starts_at,ends_at,attendee_ids:[],...more}});
    expect(r.status()).toBe(201);
  };
  await seedEvent('Launch rehearsal','2031-01-31T09:00','2031-01-31T09:45',{location:'Studio 2'});
  await seedEvent('Creative review','2031-01-31T09:30','2031-01-31T10:15');
  await seedEvent('Previous evening','2031-01-30T23:30','2031-01-31T00:00');
  for(const [title,due_time] of [['Approve the storyboard','08:30'],['Share the launch notes','11:00'],['Confirm the guest list',undefined]]) {
    const r = await request.post(base+'/api/tasks',{headers:teamHeaders,data:{title,due_date:'2031-01-31',due_time}});
    expect(r.status()).toBe(201);
  }
  await page.setViewportSize({width:320,height:720});
  await page.goto(base+'/app');
  await page.getByRole('navigation',{name:'Main'}).getByRole('button',{name:'More',exact:true}).tap();
  await page.getByRole('dialog',{name:'Explore workspace'}).getByRole('button',{name:'Events',exact:true}).tap();
  const bar=page.locator('.calendar-mast');
  const calendar=page.getByRole('region',{name:'Team events calendar'});
  await expect(bar.getByRole('combobox',{name:'Calendar view'})).toHaveValue('day');
  await expect(calendar.getByText('2 events · 3 tasks due')).toBeVisible();
  await expect(calendar.getByText('Time clash')).toBeVisible();
  await expect(calendar.getByText('Previous evening')).toHaveCount(0);
  expect(await calendar.locator('.agenda-item strong').allTextContents()).toEqual([
    'Approve the storyboard','Launch rehearsal','Creative review','Share the launch notes','Confirm the guest list',
  ]);
  await expect(calendar.getByText('Studio 2')).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(320);
  if(process.env.AGRAM_AGENDA_SCREENSHOT) {
    await page.setViewportSize({width:390,height:900});
    await page.locator('.events-page').screenshot({path:process.env.AGRAM_AGENDA_SCREENSHOT,animations:'disabled'});
  }

  await calendar.getByRole('group',{name:'Choose a day this week'}).getByRole('button',{name:/January 30/}).tap();
  await expect(calendar.getByRole('button',{name:/Previous evening/})).toBeVisible();
  await bar.getByRole('button',{name:'Schedule event',exact:true}).tap();
  await expect(page.getByRole('form',{name:'Schedule event'}).getByLabel('Starts',{exact:true})).toHaveValue(/^2031-01-30T/);
  await page.getByRole('button',{name:'Cancel',exact:true}).click();

  await bar.getByRole('button',{name:'Today',exact:true}).tap();
  await page.setViewportSize({width:1320,height:900});
  await bar.getByRole('combobox',{name:'Calendar view'}).selectOption('month');
  await expect(bar.getByRole('heading',{name:'January 2031'})).toBeVisible();
  await expect(calendar.getByRole('button',{name:'Show 2 more items on 2031-01-31'})).toBeVisible();
  if(process.env.AGRAM_CALENDAR_SCREENSHOT) await page.locator('.events-page').screenshot({path:process.env.AGRAM_CALENDAR_SCREENSHOT,animations:'disabled'});
  await calendar.getByRole('button',{name:'Show 2 more items on 2031-01-31'}).click();
  await expect(calendar.getByRole('heading',{name:'Day agenda'})).toBeFocused();
  await expect(calendar.getByRole('button',{name:/Confirm the guest list/})).toBeVisible();
  await bar.getByRole('combobox',{name:'Calendar view'}).selectOption('month');
  await bar.getByRole('button',{name:'Next period'}).click();
  await expect(bar.getByRole('heading',{name:'February 2031'})).toBeVisible();
  await bar.getByRole('combobox',{name:'Calendar view'}).selectOption('day');
  await expect(bar.getByRole('heading',{name:/February 28/})).toBeVisible();
});

test('audit fixes hold at 320px in dark mode across Notebook, Digest, Insights, Journey and Plans', async ({page,request})=>{
  const { teamHeaders }=await init(page,request);
  await request.patch(base+'/api/me/appearance',{headers:teamHeaders,data:{theme:'dark'}});
  const nb=await request.post(base+'/api/notebooks',{headers:teamHeaders,data:{
    title:'Launch playbook for the product team',visibility:'team',first_page:{title:'Review notes',content:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'Decisions, reviewers and milestones.'}]}]}},
  }});
  expect(nb.status()).toBe(201);
  const notebook=await nb.json();
  const viewer=await (await request.get(base+'/api/bootstrap',{headers:teamHeaders})).json();
  const title='Review the product story and visual direction before Friday';
  const task=await request.post(base+'/api/tasks',{headers:teamHeaders,data:{title,assignee_ids:[viewer.me.id]}});
  expect(task.status()).toBe(201);
  await page.setViewportSize({width:320,height:760});
  await page.goto(base+'/app');
  await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
  const go=route=>page.evaluate(route=>window.__setRoute(route),route);
  await go({view:'notebooks',id:notebook.id,page:notebook.first_page_id});
  await expect(page.locator('.tiptap')).toContainText('Decisions, reviewers and milestones.');
  const tip=page.locator('[data-tip-view="notebooks"]');
  const dismiss=tip.getByRole('button',{name:'Got it',exact:true});
  const tipBox=await tip.boundingBox(), buttonBox=await dismiss.boundingBox();
  expect(Math.round(buttonBox.height)).toBeGreaterThanOrEqual(44);
  expect(buttonBox.y+buttonBox.height).toBeLessThanOrEqual(tipBox.y+tipBox.height+1);
  const formatting=page.getByRole('toolbar',{name:'Formatting'});
  const more=formatting.getByRole('button',{name:'More formatting'});
  await expect(formatting.getByRole('button',{name:'Insert a table'})).toBeHidden();
  await more.tap();
  await expect(more).toHaveAttribute('aria-expanded','true');
  const insert=formatting.getByRole('button',{name:'Insert a table'});
  await expect(insert).toBeVisible();
  await insert.focus();
  await page.keyboard.press('Escape');
  await expect(more).toBeFocused();
  await expect(more).toHaveAttribute('aria-expanded','false');
  const shot=process.env.AGRAM_AUDIT_FIX_SHOT;
  if(shot) await page.screenshot({path:shot,animations:'disabled'});
  await dismiss.tap();
  await expect(tip).toHaveCount(0);
  await expect(page.locator('.nb-crumbs')).toContainText('Launch playbook for the product team');

  await go({view:'digest'});
  const digest=page.getByRole('region',{name:'Team summary'});
  const filter=digest.getByRole('button',{name:'This week',exact:true});
  await expect(digest.getByRole('heading')).toContainText('Today');
  if(shot) await page.screenshot({path:shot.replace('Notebook','Digest'),animations:'disabled'});
  const headingBounds=await digest.getByRole('heading').boundingBox();
  expect(headingBounds.y).toBeLessThan((await filter.boundingBox()).y);
  await filter.tap();
  await expect(filter).toHaveAttribute('aria-pressed','true');
  await expect(digest.getByRole('heading')).toContainText(/This week/i);
  await expect(digest.getByRole('button',{name:'Copy digest'})).toBeVisible();
  await expect(page.locator('[data-tip-view="digest"]')).toHaveCount(0);

  await go({view:'dashboard'});
  const item=page.getByRole('button',{name:new RegExp(title)});
  await expect(item).toBeVisible();
  const titleBox=await item.locator('.t').evaluate(e=>({height:e.getBoundingClientRect().height,lineHeight:parseFloat(getComputedStyle(e).lineHeight),wrap:getComputedStyle(e).whiteSpace}));
  expect(titleBox.wrap).toBe('normal');
  expect(titleBox.height).toBeGreaterThan(titleBox.lineHeight*1.5);
  await expect(page.locator('.insights-page .stat-tile').first()).toHaveCSS('box-shadow','none');
  if(shot) await page.screenshot({path:shot.replace('Notebook','Insights'),animations:'disabled'});
  await item.tap();
  await expect(page.getByRole('dialog',{name:'Task '+title})).toBeVisible();
  await page.getByRole('button',{name:'Close task'}).tap();

  await go({view:'achievements'});
  await expect(page.locator('.achievement-summary')).toContainText('Milestones');
  await expect(page.locator('.journey-overview')).toHaveCSS('box-shadow','none');
  await expect(page.getByRole('progressbar',{name:'Progress to next level'})).toBeVisible();
  if(shot) await page.screenshot({path:shot.replace('Notebook','Achievements'),animations:'disabled'});

  await go({view:'plans'});
  const full=page.locator('.agram-plan-header');
  await expect(full.getByRole('heading')).toHaveText('A plan for the way you work.');
  const planColor=await full.evaluate(e=>getComputedStyle(e).backgroundColor);
  await go({view:'settings'});
  const compact=page.locator('.agram-plan-header-compact');
  await expect(compact.getByRole('heading')).toHaveText('Make Agram yours.');
  await expect(compact).toHaveCSS('background-color',planColor);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(320);
});

test('notebook library opens recent pages directly and writing view keeps edits at 320px', async ({page,request})=>{
  const { teamHeaders }=await init(page,request);
  const write=(type,text,attrs)=>({type,...(attrs?{attrs}:{}),content:[{type:'text',text}]});
  const create=async (title,visibility,cover,icon,pageTitle,blocks)=>{
    const response=await request.post(base+'/api/notebooks',{headers:teamHeaders,data:{title,visibility,cover,icon,first_page:{title:pageTitle,content:{type:'doc',content:blocks}}}});
    expect(response.status()).toBe(201);
    return response.json();
  };
  const playbook=await create('Launch playbook','team','ocean','📘','Making the launch feel like Agram',[
    write('paragraph','A place to collect the decisions that matter: how the story reads, how the product feels, and what we want people to remember.'),
    write('heading','What we’re keeping',{level:2}),
    write('paragraph','A calmer home screen, a distinctive Orbit icon family, and the small moments that give Agram its personality.'),
    write('heading','Next review',{level:2}),
    write('paragraph','Bring one good example from the phone and one from the desktop.'),
  ]);
  await create('Field notes','private','sunset','✏️','Ideas worth keeping',[write('paragraph','Early ideas for the workspace.')]);
  await create('Design archive','team','forest','🗂️','Decisions and rationale',[write('paragraph','Context for the next design pass.')]);
  await page.setViewportSize({width:1320,height:860});
  await page.goto(base+'/app');
  await page.locator('[data-tour="nav-notebooks"]').click();
  const library=page.locator('.notebook-library');
  await expect(library.getByRole('heading',{name:'A place to write.'})).toBeVisible();
  const filters=library.getByRole('group',{name:'Notebook visibility'});
  await filters.getByRole('button',{name:/Just me/}).click();
  await expect(library.getByRole('button',{name:'Open notebook Field notes'})).toBeVisible();
  await expect(library.getByRole('button',{name:'Open notebook Launch playbook'})).toHaveCount(0);
  await filters.getByRole('button',{name:/^All/}).click();
  await library.getByRole('textbox',{name:'Find a notebook…'}).fill('  launch ');
  await expect(library.locator('.notebook-volume')).toHaveCount(1);
  await library.getByRole('textbox',{name:'Find a notebook…'}).fill('');
  await library.getByRole('textbox',{name:'Find a notebook…'}).blur();
  const shot=process.env.AGRAM_NOTEBOOK_STUDIO;
  if(shot) await library.screenshot({path:shot.replace('Page','Library'),animations:'disabled'});

  await library.getByRole('button',{name:'Making the launch feel like Agram',exact:true}).click();
  const desk=page.locator('.notebook-desk');
  const title=desk.getByRole('textbox',{name:'Page title',exact:true});
  await expect(title).toHaveValue('Making the launch feel like Agram');
  await expect(desk.getByRole('heading',{name:'What we’re keeping'})).toBeVisible();
  if(shot) await page.screenshot({path:shot.replace('Page','Desktop'),animations:'disabled'});

  await page.setViewportSize({width:320,height:825});
  const writing=desk.getByRole('button',{name:'Writing view'});
  await desk.getByRole('button',{name:'Contents',exact:true}).tap();
  const toc=desk.getByRole('navigation',{name:'On this page'});
  const bounds=await toc.boundingBox();
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.x+bounds.width).toBeLessThanOrEqual(321);
  await desk.getByRole('button',{name:'Contents',exact:true}).tap();
  await writing.tap();
  await expect(writing).toHaveAttribute('aria-pressed','true');
  await expect(desk.locator('.nb-tree')).toBeHidden();
  await expect(desk.locator('.notebook-page-secondary')).toBeHidden();
  const formatting=desk.getByRole('toolbar',{name:'Formatting'});
  await expect(formatting).toBeVisible();
  const bar=desk.locator('.nb-page-top');
  await expect(bar.getByRole('status')).toContainText('Saved');
  await expect.poll(async()=>Math.abs(
    Number.parseFloat(await formatting.evaluate(el=>getComputedStyle(el).top))
    - await bar.evaluate(el=>el.offsetHeight)
  )).toBeLessThanOrEqual(1);
  const more=formatting.getByRole('button',{name:'More formatting'});
  await expect(more).toContainText('More');
  await more.tap();
  const colour=formatting.getByRole('button',{name:'Text colour and highlight'});
  await colour.tap();
  const swatch=formatting.getByRole('button',{name:'Default text'});
  expect((await swatch.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await swatch.focus();
  await page.keyboard.press('Escape');
  await expect(colour).toBeFocused();
  await expect(colour).toHaveAttribute('aria-expanded','false');
  await expect(more).toHaveAttribute('aria-expanded','true');
  await page.keyboard.press('Escape');
  await expect(more).toBeFocused();
  await expect(more).toHaveAttribute('aria-expanded','false');
  await page.setViewportSize({width:320,height:405});
  await expect(formatting).toHaveCSS('top','0px');
  await expect(bar).toHaveCSS('position','relative');
  await page.setViewportSize({width:320,height:825});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(320);
  await title.fill('The launch notes');
  await expect.poll(async()=>{
    const r=await request.get(base+'/api/pages/'+playbook.first_page_id,{headers:teamHeaders});
    return (await r.json()).title;
  }).toBe('The launch notes');
  await title.blur();
  if(shot) await page.screenshot({path:shot,animations:'disabled'});
  await writing.tap();
  await expect(writing).toHaveAttribute('aria-pressed','false');
  await expect(desk.locator('.notebook-page-secondary')).toBeVisible();
  await expect(title).toHaveValue('The launch notes');
});


test('notebook library and page finder work on a narrow phone', async ({ page, request }, info) => {
  await page.setViewportSize({ width: 320, height: 720 });
  const { teamHeaders } = await init(page, request);
  const api = (path, data) => request.post(base + '/api' + path, { headers: teamHeaders, data });
  const notebook = await api('/notebooks', {title:'Studio Notes', visibility:'private', first_page:{title:'Launch brief'}});
  expect(notebook.status()).toBe(201);
  const {id} = await notebook.json();
  expect((await api('/notebooks', {title:'Archive',visibility:'private',first_page:{title:'Old notes'}})).status()).toBe(201);
  expect((await api('/notebooks/'+id+'/pages', {title:'Research findings'})).status()).toBe(201);
  await page.goto(base+'/app');
  const nav = page.getByRole('navigation', {name:'Main',exact:true});
  await nav.getByRole('button',{name:'More',exact:true}).tap();
  await page.getByRole('dialog').getByRole('button',{name:'Notebooks',exact:true}).tap();
  const gotIt=page.getByRole('button',{name:'Got it',exact:true});
  if (await gotIt.count()) await gotIt.tap();
  const library=page.locator('.notebook-library');
  await expect(library.getByRole('heading',{name:'Continue writing'})).toBeVisible();
  await page.getByLabel('Sort notebooks').selectOption('title');
  await expect(library.locator('.nb-card').first()).toContainText('Archive');
  await expect(library.locator('.notebook-library-head').getByRole('button',{name:'New notebook'})).toBeVisible();
  await page.screenshot({path:info.outputPath('Agram - Notebook Library.png'),animations:'disabled'});
  await library.getByRole('button',{name:'Open notebook Studio Notes'}).tap();
  await page.getByRole('button',{name:'Show the page list'}).tap();
  await page.getByRole('searchbox',{name:'Find a page in this notebook'}).fill('research');
  await expect(page.getByRole('button',{name:'Research findings',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Launch brief',exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:'Research findings',exact:true}).tap();
  await page.getByRole('button',{name:'Page history',exact:true}).tap();
  await expect(page.getByRole('dialog',{name:'Page history'})).toContainText('No earlier versions');
  await expect(page.getByRole('button',{name:'Save checkpoint'})).toHaveCount(0);
  expect(await page.locator('body').evaluate(el=>el.scrollWidth)).toBeLessThanOrEqual(321);
});
