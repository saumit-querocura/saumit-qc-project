import { expect, test } from '@playwright/test';

const base = 'http://127.0.0.1:4174';

test('chat recovers failed history and keeps a confirmed send visible exactly once', async ({ page, request }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const account = await request.post(base + '/api/auth/register', {
    data: { name: 'Message Tester', email: 'chat-' + Date.now() + '@test.invalid', password: 'silver kite orange' },
  });
  expect(account.status()).toBe(201);
  const { token } = await account.json();
  const auth = { Authorization: 'Bearer ' + token };
  const created = await request.post(base + '/api/teams', { headers: auth, data: { name: 'Chat Test', timezone: 'UTC' } });
  expect(created.ok()).toBeTruthy();
  const { team } = await created.json();
  const headers = { ...auth, 'X-Team': String(team.id) };
  const bootstrap = await request.get(base + '/api/bootstrap', { headers });
  expect(bootstrap.ok()).toBeTruthy();
  const { me } = await bootstrap.json();
  const conversations = await request.get(base + '/api/conversations', { headers });
  expect(conversations.ok()).toBeTruthy();
  const chat = (await conversations.json()).find(c => c.kind === 'team');
  const path = '/api/conversations/' + chat.id + '/messages';
  const previous = await request.post(base + path, { headers, data: { body: 'Previous message' } });
  expect(previous.status()).toBe(201);

  await page.addInitScript(({ token, teamId, userId }) => {
    localStorage.setItem('qc.token', token);
    localStorage.setItem('qc.team', String(teamId));
    localStorage.setItem('qc.welcomed.' + userId, '1');
    localStorage.setItem('qc.seenVersion.' + userId, '2.17.0');
  }, { token, teamId: team.id, userId: me.id });
  let blocked = true;
  let failSend = false;
  let firstKey;
  let retriedKey;
  await page.route('**' + path, route => {
    if (route.request().method() === 'GET' && blocked) {
      return route.fulfill({ status: 500, json: { error: 'Temporary chat error' } });
    }
    if (route.request().method() === 'POST' && route.request().postDataJSON().body === 'Retry this message') {
      const key = route.request().postDataJSON().client_key;
      if (failSend) {
        firstKey = key;
        return route.fulfill({ status: 500, json: { error: 'Something went wrong on the server' } });
      }
      retriedKey = key;
    }
    return route.continue();
  });
  await page.goto(base + '/app');
  await page.locator('[data-tour="nav-messages"]').click();
  await page.getByRole('button', { name: /Everyone/ }).click();

  const thread = page.locator('.chat-thread');
  const composer = thread.getByRole('textbox', { name: 'Message Everyone' });
  await expect(thread.getByText('Could not load messages')).toBeVisible();
  await composer.fill('Sent while recovering');
  const sent = page.waitForResponse(res => res.url().endsWith(path) && res.request().method() === 'POST');
  await composer.press('Enter');
  expect((await sent).status()).toBe(201);
  const confirmed = thread.locator('.msg:not(.pending)').getByText('Sent while recovering', { exact: true });
  await expect(confirmed).toHaveCount(1);
  blocked = false;
  await thread.getByRole('button', { name: 'Retry loading messages' }).click();
  await expect(thread.getByText('Previous message', { exact: true })).toBeVisible();
  await expect(confirmed).toHaveCount(1);
  await expect(thread.getByText('Could not load messages')).toHaveCount(0);

  failSend = true;
  await composer.fill('Retry this message');
  await composer.press('Enter');
  const pending = thread.locator('.msg.pending');
  await expect(pending).toContainText('The server could not confirm delivery');
  failSend = false;
  await pending.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(thread.locator('.msg:not(.pending)').getByText('Retry this message', { exact: true })).toHaveCount(1);
  await expect(pending).toHaveCount(0);
  expect(firstKey).toBeTruthy();
  expect(retriedKey).toBe(firstKey);
});

for (const config of [
  { width: 1440, height: 900, theme: 'light' },
  { width: 390, height: 844, theme: 'dark' },
]) {
  test(`named group creation, member list and filters on ${config.width}px ${config.theme}`, async ({ page, request }, info) => {
    const suffix = config.width + '-' + Date.now();
    const register = async (name, invite_code) => {
      const res = await request.post(base + '/api/auth/register', {
        data: { name, email: name.replaceAll(' ', '.').toLowerCase() + '+' + suffix.slice(-4) + '@test.invalid',
          password: 'silver kite orange', invite_code },
      });
      expect(res.status()).toBe(201);
      return res.json();
    };
    await page.setViewportSize({ width: config.width, height: config.height });
    const owner = await register('Riley Chat');
    const auth = { Authorization: 'Bearer ' + owner.token };
    const created = await request.post(base + '/api/teams', { headers: auth, data: { name: 'Launch Studio', timezone: 'UTC' } });
    expect(created.ok()).toBeTruthy();
    const { team } = await created.json();
    const headers = { ...auth, 'X-Team': String(team.id) };
    const boot = await request.get(base + '/api/bootstrap', { headers });
    expect(boot.ok()).toBeTruthy();
    const context = await boot.json();
    await register('Maya Rao', context.team.invite_code);
    await register('Jon Bell', context.team.invite_code);
    await register('Outside Person');

    await page.addInitScript(({ token, teamId, userId, theme }) => {
      localStorage.setItem('qc.token', token);
      localStorage.setItem('qc.team', String(teamId));
      localStorage.setItem('qc.welcomed.' + userId, '1');
      localStorage.setItem('qc.seenVersion.' + userId, '2.17.0');
      localStorage.setItem('qc.theme', theme);
    }, { token: owner.token, teamId: team.id, userId: context.me.id, theme: config.theme });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(base + '/app');
    await expect(page.locator('html')).toHaveAttribute('data-theme', config.theme);
    const nav = config.width > 860
      ? page.locator('[data-tour="nav-messages"]')
      : page.locator('.tabbar').getByRole('button', { name: 'Messages' });
    await nav.click();
    const list = page.getByRole('complementary', { name: 'Conversations' });
    await list.getByRole('button', { name: 'Groups', exact: true }).click();
    await expect(list.getByText('No group chats yet.')).toBeVisible();
    await list.getByRole('button', { name: 'Create a group' }).click();
    const dialog = page.getByRole('dialog', { name: 'New chat' });
    await expect(dialog.getByRole('button', { name: 'Group chat' })).toHaveAttribute('aria-pressed', 'true');
    await expect(dialog.getByText('Outside Person')).toHaveCount(0);
    await dialog.getByRole('textbox', { name: /Group name/ }).fill('Launch crew');
    const search = dialog.getByRole('searchbox', { name: 'Find teammates' });
    await search.fill('Maya');
    await dialog.getByRole('checkbox', { name: /Maya Rao/ }).check();
    await expect(dialog.getByRole('button', { name: 'Create group' })).toBeDisabled();
    await search.fill('Jon');
    await dialog.getByRole('checkbox', { name: /Jon Bell/ }).check();
    await expect(dialog.getByRole('button', { name: 'Remove Maya Rao' })).toBeVisible();
    await dialog.screenshot({ path: info.outputPath(`group-creation-${config.width}.png`), animations: 'disabled' });
    await dialog.getByRole('button', { name: 'Create group' }).click();

    const thread = page.locator('.chat-thread');
    const composer = thread.getByRole('textbox', { name: 'Message Launch crew' });
    await expect(composer).toBeVisible();
    await thread.getByRole('button', { name: 'Group members' }).click();
    const members = page.getByRole('dialog', { name: 'Group members' });
    for (const name of ['Riley Chat', 'Maya Rao', 'Jon Bell']) await expect(members.getByText(name, { exact: false })).toBeVisible();
    await members.getByRole('button', { name: 'Close', exact: true }).last().click();
    await composer.fill('Hello, Launch crew!');
    await composer.press('Enter');
    await expect(thread.locator('.msg:not(.pending)').getByText('Hello, Launch crew!')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await page.screenshot({ path: info.outputPath(`group-chat-${config.width}.png`), animations: 'disabled' });
    if (config.width < 860) await thread.getByRole('button', { name: 'Back to chats' }).click();
    await expect(list.getByRole('button', { name: 'Groups', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(list.getByRole('button', { name: /Launch crew/ })).toBeVisible();
    await list.getByRole('button', { name: 'Direct', exact: true }).click();
    await expect(list.getByRole('button', { name: /Launch crew/ })).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}
