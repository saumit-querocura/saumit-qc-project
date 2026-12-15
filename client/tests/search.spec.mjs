import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

// Search everything from the quick search, then narrow it with filters and typed shortcuts.
const base = 'http://127.0.0.1:4174';
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const stamp = Date.now();

test('search everything: tabs with counts, marked words, filters and from: shortcuts', async ({ page, request }) => {
  const reg = async (name, extra = {}) => {
    const r = await request.post(base + '/api/auth/register', { data: { name, email: `${name.split(' ')[0].toLowerCase()}-${stamp}@find-test.invalid`, password: 'silver kite orange', ...extra } });
    expect(r.status()).toBe(201);
    return r.json();
  };
  const asha = await reg('Asha Rao');
  const auth = { Authorization: 'Bearer ' + asha.token };
  const { team } = await (await request.post(base + '/api/teams', { headers: auth, data: { name: 'Kite Labs', timezone: 'UTC' } })).json();
  const headers = { ...auth, 'X-Team': String(team.id) };
  const boot = await (await request.get(base + '/api/bootstrap', { headers })).json();
  const ravi = await reg('Ravi Menon', { invite_code: boot.team.invite_code });
  const rh = { Authorization: 'Bearer ' + ravi.token, 'X-Team': String(team.id) };
  const everyone = (await (await request.get(base + '/api/conversations', { headers })).json()).find((c) => c.kind === 'team').id;
  await request.post(`${base}/api/conversations/${everyone}/messages`, { headers, data: { body: 'The Acme invoice goes out on Friday' } });
  await request.post(`${base}/api/conversations/${everyone}/messages`, { headers: rh, data: { body: 'I checked the Acme invoice totals' } });
  await request.post(`${base}/api/tasks`, { headers, data: { title: 'Send the Acme invoice' } });

  await page.addInitScript(({ token, id, me, version }) => {
    localStorage.setItem('qc.token', token); localStorage.setItem('qc.team', String(id));
    localStorage.setItem('qc.welcomed.' + me, '1'); localStorage.setItem('qc.launchDone.' + id, '1'); localStorage.setItem('qc.seenVersion.' + me, version);
  }, { token: asha.token, id: team.id, me: asha.user.id, version });
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto(base + '/app');
  await page.getByRole('button', { name: /Search anything/ }).first().click();
  await page.getByRole('searchbox', { name: 'Search the workspace' }).fill('acme invoice');
  await expect(page.getByText('Searching workspace…')).toHaveCount(0); // the list settles once the server answers
  await expect(page.getByRole('heading', { name: 'Messages', level: 3 })).toBeVisible();
  await page.getByRole('button', { name: /Search everything for “acme invoice”/ }).click();

  const tabs = page.getByRole('tablist', { name: 'What to search' });
  await expect(tabs.getByRole('tab', { name: /Messages/ })).toContainText('2');
  await expect(tabs.getByRole('tab', { name: /Tasks/ })).toContainText('1');
  await expect(page.locator('.sr-row mark').first()).toBeVisible();

  // Narrow to Ravi's messages with the filter
  await page.getByRole('combobox', { name: 'From' }).selectOption({ label: 'Ravi Menon' });
  await expect(tabs.getByRole('tab', { name: /Messages/ })).toContainText('1');
  await expect(page.locator('.sr-results')).toContainText('I checked the Acme invoice totals');
  await page.getByRole('button', { name: 'Clear filters' }).click();

  // The same with a typed shortcut
  const box = page.getByRole('searchbox', { name: 'Search everything' });
  await box.fill('acme from:ravi');
  await box.press('Enter');
  await expect(box).toHaveValue('acme');
  await expect(page.getByRole('combobox', { name: 'From' })).toHaveValue(String(ravi.user.id));
  await expect(tabs.getByRole('tab', { name: /Messages/ })).toContainText('1');

  // Opening a result goes to it
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await tabs.getByRole('tab', { name: /Tasks/ }).click();
  await page.locator('.sr-row', { hasText: 'Send the Acme invoice' }).click();
  await expect(page.getByRole('dialog').getByText('Send the Acme invoice').first()).toBeVisible();
});
