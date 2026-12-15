import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

// Shared chats end to end: two organisations, one chat, seen on a desktop and on a phone.
const base = 'http://127.0.0.1:4174';
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const stamp = Date.now();

async function person(request, name, teamName) {
  const email = `${name.toLowerCase()}-${stamp}@${teamName.toLowerCase()}-test.invalid`;
  const r = await request.post(base + '/api/auth/register', { data: { name, email, password: 'silver kite orange' } });
  expect(r.status()).toBe(201);
  const { token } = await r.json();
  const auth = { Authorization: 'Bearer ' + token };
  const t = await request.post(base + '/api/teams', { headers: auth, data: { name: teamName, timezone: 'UTC' } });
  expect(t.ok()).toBeTruthy();
  const { team } = await t.json();
  const headers = { ...auth, 'X-Team': String(team.id) };
  const { me } = await (await request.get(base + '/api/bootstrap', { headers })).json();
  return { email, token, team, headers, me };
}

async function signIn(page, who) {
  await page.addInitScript(({ token, teamId, userId, version }) => {
    localStorage.setItem('qc.token', token);
    localStorage.setItem('qc.team', String(teamId));
    localStorage.setItem('qc.welcomed.' + userId, '1');
    localStorage.setItem('qc.seenVersion.' + userId, version);
    localStorage.setItem('qc.launchDone.' + teamId, '1');
  }, { token: who.token, teamId: who.team.id, userId: who.me.id, version });
}

test('two organisations share a chat: clear sides, links, new-message line, edits, invites and phone navigation', async ({ page, request }) => {
  const ada = await person(request, 'Ada', 'Acme');
  const bob = await person(request, 'Bob', 'Beta');
  const made = await request.post(base + '/api/shared-chats', { headers: ada.headers, data: { name: 'Launch plan', invite_emails: [bob.email] } });
  expect(made.status()).toBe(201);
  const { chat, invites } = await made.json();
  const token = invites[0].token; // the link is only built when the server knows its public address
  const joined = await request.post(`${base}/api/shared-invites/${token}/accept`, { headers: bob.headers, data: { as: 'team', team_id: bob.team.id } });
  expect(joined.status()).toBe(201);
  expect((await request.post(`${base}/api/shared-chats/${chat.id}/messages`, { headers: ada.headers, data: { body: 'Hello from Acme' } })).status()).toBe(201);
  expect((await request.post(`${base}/api/shared-chats/${chat.id}/messages`, { headers: bob.headers, data: { body: 'The plan is at https://example.com/plan.' } })).status()).toBe(201);

  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, ada);
  await page.goto(`${base}/app?shared_chat=${chat.id}`);
  const thread = page.locator('.sc-thread');
  await expect(thread.getByRole('heading', { name: 'Launch plan' })).toBeVisible();
  await expect(thread.locator('.sc-head-title')).toContainText('With Beta');
  await expect(thread.locator('.sc-day').first()).toHaveText('Today');
  await expect(thread.locator('.sc-new')).toBeVisible();
  const link = thread.getByRole('link', { name: 'https://example.com/plan' });
  await expect(link).toHaveAttribute('href', 'https://example.com/plan');
  await expect(link).toHaveAttribute('rel', /noopener/);
  await expect(thread.locator('.sc-msg.external .sc-ext')).toContainText('Beta');

  const box = thread.getByRole('textbox', { name: 'Message' });
  await box.fill('See you Friday');
  await box.press('Enter');
  await expect(thread.locator('.sc-msg.mine').last()).toContainText('See you Friday');
  await box.press('ArrowUp');
  await expect(thread.locator('.sc-replying')).toContainText('Editing your message');
  await box.fill('See you Thursday');
  await box.press('Enter');
  await expect(thread.locator('.sc-msg.mine').last()).toContainText('See you Thursday');
  await expect(thread.locator('.sc-msg.mine').last()).toContainText('(edited)');

  await thread.getByRole('button', { name: /People/ }).click();
  const details = page.getByRole('complementary', { name: 'People and settings' });
  await details.getByRole('textbox', { name: 'Email addresses' }).fill(`cara-${stamp}@gamma-test.invalid`);
  await details.getByRole('button', { name: 'Send invite' }).click();
  await expect(details.locator('.sc-open-invites')).toContainText(`cara-${stamp}@gamma-test.invalid`);
  await details.locator('.sc-invite-row').getByRole('button', { name: 'Cancel' }).click();
  await expect(details.locator('.sc-open-invites')).toHaveCount(0);

  // Side by side on a computer: the list and the chat, with the message box at the bottom
  const listBox = await page.locator('.sc-list').boundingBox(), threadBox = await thread.boundingBox();
  expect(threadBox.x).toBeGreaterThanOrEqual(listBox.x + listBox.width - 1);
  const composeBox = await thread.locator('.sc-compose').boundingBox();
  expect(composeBox.y + composeBox.height).toBeGreaterThan(900 - 40);

  // "Bob from Beta is typing…" shows live, then goes when he sends
  expect((await request.post(`${base}/api/shared-chats/${chat.id}/typing`, { headers: bob.headers, data: {} })).ok()).toBeTruthy();
  await expect(thread.locator('.sc-typing')).toContainText('Bob from Beta is typing');
  await request.post(`${base}/api/shared-chats/${chat.id}/messages`, { headers: bob.headers, data: { body: 'Done typing' } });
  await expect(thread.locator('.sc-typing')).not.toContainText('typing');

  // The same chat is in the Messages list, marked with who it's with
  await page.getByRole('button', { name: 'Messages', exact: true }).first().click();
  const sharedRow = page.getByRole('group', { name: 'Shared with other organisations' }).getByRole('button', { name: /Launch plan/ });
  await expect(sharedRow).toContainText('Beta');
  await sharedRow.click();
  await expect(page.locator('.sc-thread').getByRole('heading', { name: 'Launch plan' })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${base}/app?shared_chat=${chat.id}`);
  await expect(page.locator('.sc-thread').getByRole('heading', { name: 'Launch plan' })).toBeVisible();
  await expect(page.locator('.sc-list')).toBeHidden();
  await page.getByRole('button', { name: 'Back to shared chats' }).click();
  await expect(page.locator('.sc-list')).toBeVisible();
  await expect(page.locator('.sc-item', { hasText: 'Launch plan' })).toBeVisible();
});

test('an admin trusts or blocks an organisation they work with', async ({ page, request }) => {
  const ada = await person(request, 'Ari', 'Northwind');
  const bob = await person(request, 'Bea', 'Southwind');
  const made = await request.post(base + '/api/shared-chats', { headers: ada.headers, data: { name: 'Supply', invite_emails: [bob.email] } });
  const { chat, invites } = await made.json();
  const token = invites[0].token; // the link is only built when the server knows its public address
  expect((await request.post(`${base}/api/shared-invites/${token}/accept`, { headers: bob.headers, data: { as: 'team', team_id: bob.team.id } })).status()).toBe(201);

  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, ada);
  await page.goto(`${base}/app?shared_chat=${chat.id}`);
  await page.locator('.sc-tabs').getByRole('tab', { name: /rules/ }).click();
  const row = page.locator('.sc-conn li', { hasText: 'Southwind' });
  await expect(row).toContainText('1 chat');
  await row.getByRole('button', { name: 'Trusted' }).click();
  await expect(row.getByRole('button', { name: 'Trusted' })).toHaveAttribute('aria-pressed', 'true');
  await row.getByRole('button', { name: 'Blocked' }).click();
  await expect(row.getByRole('button', { name: 'Blocked' })).toHaveAttribute('aria-pressed', 'true');
  await expect(row.getByRole('button', { name: 'Trusted' })).toHaveAttribute('aria-pressed', 'false');
});
