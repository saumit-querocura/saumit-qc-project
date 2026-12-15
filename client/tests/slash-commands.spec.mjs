import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

// Slash commands in a real chat: the / menu, the live preview, cards with buttons, private replies and typos.
const base = 'http://127.0.0.1:4174';
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const stamp = Date.now();

async function team(request) {
  const reg = async (name) => {
    const r = await request.post(base + '/api/auth/register', { data: { name, email: `${name.split(' ')[0].toLowerCase()}-${stamp}@slash-test.invalid`, password: 'silver kite orange' } });
    expect(r.status()).toBe(201);
    return r.json();
  };
  const asha = await reg('Asha Rao');
  const auth = { Authorization: 'Bearer ' + asha.token };
  const { team } = await (await request.post(base + '/api/teams', { headers: auth, data: { name: 'Kite Labs', timezone: 'Asia/Kolkata' } })).json();
  const headers = { ...auth, 'X-Team': String(team.id) };
  const { team: full } = await (await request.get(base + '/api/bootstrap', { headers })).json();
  const ravi = await reg('Ravi Menon');
  expect((await request.post(base + '/api/teams/join', { headers: { Authorization: 'Bearer ' + ravi.token }, data: { code: full.invite_code } })).ok()).toBeTruthy();
  expect((await request.post(base + '/api/projects', { headers, data: { name: 'Website' } })).ok()).toBeTruthy();
  return { asha, team, headers };
}

test('the / menu, a live preview, task and poll cards, private replies and a typo', async ({ page, request }) => {
  const { asha, team: t } = await team(request);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(({ token, id, me, version }) => {
    localStorage.setItem('qc.token', token);
    localStorage.setItem('qc.team', String(id));
    localStorage.setItem('qc.welcomed.' + me, '1');
    localStorage.setItem('qc.launchDone.' + id, '1');
    localStorage.setItem('qc.seenVersion.' + me, version);
  }, { token: asha.token, id: t.id, me: asha.user.id, version });
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto(base + '/app');
  await page.getByRole('button', { name: 'Messages', exact: true }).first().click();
  await page.getByRole('button', { name: /Everyone/ }).first().click();
  const box = page.getByPlaceholder('Write a message…');

  // The menu: grouped, and the chosen row shows how to use the command in full
  await box.click();
  await box.pressSequentially('/');
  const menu = page.getByRole('listbox', { name: 'Slash commands' });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('option', { name: /\/task/ })).toBeVisible();
  const usage = menu.locator('.slash-row.on .slash-usage');
  await expect(usage).toContainText('/task');
  const clipped = await usage.evaluate((el) => el.scrollWidth > el.clientWidth + 1);
  expect(clipped).toBeFalsy();

  // The preview reads the words back before anything happens, without the "for" that led into @Ravi
  await box.pressSequentially('task Fix login page for @Ravi tomorrow 5pm !high #Website');
  const preview = page.locator('.slash-preview');
  await expect(preview).toContainText('Creates “Fix login page” for Ravi');
  await expect(preview).toContainText('Ravi Menon');
  await box.press('Enter');
  const taskCard = page.locator('.cmd-card').filter({ hasText: 'Fix login page' }).last();
  await expect(taskCard).toBeVisible();
  await expect(taskCard).toContainText('High priority');
  await expect(taskCard.getByRole('button', { name: 'Mark done' })).toBeVisible();
  const width = await taskCard.evaluate((el) => el.getBoundingClientRect().width);
  expect(width).toBeGreaterThan(300); // a card, not a sliver

  // A poll everyone can vote in
  await box.fill('');
  await box.pressSequentially('/poll "Offsite city?" Goa, Pondicherry, Coorg');
  await box.press('Enter');
  const poll = page.locator('.cmd-card').filter({ hasText: 'Offsite city?' }).last();
  await expect(poll).toBeVisible();
  await poll.getByRole('button', { name: /Goa/ }).click();
  await expect(poll).toContainText('100%');

  // A private reply: only Asha sees it
  await box.fill('');
  await box.pressSequentially('/mytasks');
  await box.press('Enter');
  await expect(page.locator('.slash-eph').last()).toContainText('Only visible to you');

  // A typo: suggestions instead of a stray message, and the box keeps its full width
  const before = await box.evaluate((el) => el.getBoundingClientRect().width);
  await box.fill('');
  await box.pressSequentially('/tsak something');
  await box.press('Enter');
  const note = page.locator('.slash-eph').last();
  await expect(note).toContainText('Did you mean /task?');
  await expect(note.getByRole('button', { name: 'Use /task' })).toBeVisible();
  const after = await box.evaluate((el) => el.getBoundingClientRect().width);
  expect(after).toBeGreaterThan(before * 0.9);

  expect(errors).toEqual([]);
});
