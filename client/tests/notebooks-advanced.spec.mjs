import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

// Notebooks like a wiki: databases with views, [[page links]] with backlinks, toggles, columns and moving blocks.
const base = 'http://127.0.0.1:4174';
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
test.use({ viewport: { width: 1400, height: 900 } });

async function signIn(page, request, setup) {
  const r = await request.post(base + '/api/auth/register', { data: { name: 'Mira Das', email: `mira-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@notes-test.invalid`, password: 'silver kite orange' } });
  expect(r.status()).toBe(201);
  const { token, user } = await r.json();
  const auth = { Authorization: 'Bearer ' + token };
  const { team } = await (await request.post(base + '/api/teams', { headers: auth, data: { name: 'Wiki Co', timezone: 'UTC' } })).json();
  const headers = { ...auth, 'X-Team': String(team.id) };
  const made = await (await request.post(base + '/api/notebooks', { headers, data: { title: 'Handbook', first_page: { title: 'Welcome' } } })).json();
  const nbId = made.notebook?.id || made.id;
  if (setup) await setup({ headers, nbId });
  await page.addInitScript(({ token, id, me, version }) => {
    localStorage.setItem('qc.token', token); localStorage.setItem('qc.team', String(id));
    localStorage.setItem('qc.welcomed.' + me, '1'); localStorage.setItem('qc.launchDone.' + id, '1'); localStorage.setItem('qc.seenVersion.' + me, version);
  }, { token, id: team.id, me: user.id, version });
  await page.goto(base + '/app');
  await page.getByRole('button', { name: /^Notebooks/ }).first().click();
  await page.getByText('Handbook', { exact: true }).first().click();
  return { headers, nbId };
}

test('a database from a template: table, board, filters, a new row and its page', async ({ page, request }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await signIn(page, request);
  await page.getByRole('button', { name: /^Page$/ }).click();
  await page.getByRole('button', { name: /Bug tracker/ }).click();
  const db = page.locator('.ndb');
  await expect(db.getByRole('tab', { name: /Triage/ })).toHaveAttribute('aria-selected', 'true');
  await expect(db.locator('.ndb-card')).toHaveCount(2);
  // Rows are listed in the database, not in the page tree
  await expect(page.locator('.nb-tree .nb-page-title')).toHaveText(['Welcome', 'Bugs']);

  // Table view: add a row, name it, choose its severity
  await db.getByRole('tab', { name: /All bugs/ }).click();
  await db.locator('.ndb-add-row').click();
  const name = db.getByRole('textbox', { name: 'Name' }).last();
  await expect(name).toBeFocused();
  await name.fill('Crash when saving offline');
  await name.press('Tab');
  await db.locator('.ndb-tr').filter({ has: page.locator('input[value="Crash when saving offline"]') }).locator('.t-select .ndb-value').click();
  await page.getByRole('option', { name: 'Critical' }).click();
  await expect(db.locator('.ndb-tr').filter({ has: page.locator('input[value="Crash when saving offline"]') }).locator('.t-select')).toContainText('Critical');

  // A saved view with filters shows only matching rows
  await db.getByRole('tab', { name: /Open critical/ }).click();
  await expect(db.locator('input[aria-label="Name"]')).toHaveCount(1);
  await expect(db.locator('.ndb-filter-chip')).toHaveCount(2);

  // Board: the new row is a card in "No Status" and moves when its status changes on its page
  await db.getByRole('tab', { name: /Triage/ }).click();
  await db.locator('.ndb-card', { hasText: 'Crash when saving offline' }).click();
  await expect(page.locator('.nb-title')).toHaveValue('Crash when saving offline');
  const props = page.locator('.ndb-rowprops');
  await expect(props.getByRole('button', { name: /Bugs/ })).toBeVisible();
  await props.locator('.ndb-rowprop', { hasText: 'Status' }).locator('.ndb-value').click();
  await page.getByRole('option', { name: 'Fixing' }).click();
  await page.keyboard.press('Escape');
  await props.getByRole('button', { name: /Bugs/ }).click();
  await expect(page.locator('.ndb-col', { hasText: 'Fixing' }).locator('.ndb-card')).toContainText('Crash when saving offline');

  // A new property and a new view
  await page.locator('.ndb-tools').getByRole('button', { name: 'Properties' }).click();
  await page.getByRole('button', { name: 'New property' }).click();
  await page.getByLabel('New property name').fill('Estimate');
  await page.locator('.ndb-type-grid').getByRole('button', { name: 'Number' }).click();
  await page.getByRole('button', { name: 'Add a view' }).click();
  await page.locator('.ndb-view-types').getByRole('button', { name: /Calendar/ }).click();
  await expect(page.locator('.ndb-empty-state, .ndb-cal')).toBeVisible();
  await expect(db.getByRole('tab', { name: /Calendar/ })).toHaveAttribute('aria-selected', 'true');
  expect(errors).toEqual([]);
});

test('[[ links pages, backlinks list them, toggles fold and blocks move', async ({ page, request }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await signIn(page, request, async ({ headers, nbId }) => {
    expect((await request.post(`${base}/api/notebooks/${nbId}/pages`, { headers, data: { title: 'Holidays' } })).ok()).toBeTruthy();
  });
  await page.locator('.nb-tree').getByText('Welcome', { exact: true }).click();
  const editor = page.locator('.ProseMirror');
  await editor.click();
  await page.keyboard.type('Read about [[holi', { delay: 10 });
  await expect(page.getByRole('option', { name: /Holidays/ })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(editor.locator('.nb-pagelink')).toContainText('Holidays');
  await page.keyboard.press('Enter');
  await page.keyboard.type('/toggle', { delay: 10 });
  await page.keyboard.press('Enter');
  await page.keyboard.type('Details', { delay: 10 });
  await page.keyboard.press('Enter');
  await page.keyboard.type('Hidden inside', { delay: 10 });
  await page.locator('.nb-toggle-btn').click();
  await expect(editor.getByText('Hidden inside')).toBeHidden();
  await page.locator('.nb-toggle-btn').click();
  await expect(editor.getByText('Hidden inside')).toBeVisible();

  // The block menu moves the first paragraph below the toggle
  await editor.getByText('Read about').hover();
  await page.locator('.nb-bh-grip').click();
  await page.getByRole('menuitem', { name: /Move down/ }).click();
  await expect(editor.locator('> *').first()).toHaveClass(/nb-toggle|react-renderer/);
  await expect(page.locator('.nb-save')).toHaveText(/Saved/, { timeout: 8000 });

  // The linked page says who links to it
  await editor.locator('.nb-pagelink button').click();
  await expect(page.locator('.nb-title')).toHaveValue('Holidays');
  await expect(page.locator('.nb-backlinks')).toContainText('Welcome');
  expect(errors).toEqual([]);
});

test('the owner deletes a notebook from its settings after a clear confirmation', async ({ page, request }) => {
  const { headers, nbId } = await signIn(page, request);
  await page.getByTitle('Sharing and look').click();
  await page.getByRole('button', { name: 'Delete notebook' }).click();
  const confirm = page.getByRole('dialog', { name: 'Delete this notebook?' });
  await expect(confirm).toContainText('Handbook');
  await expect(confirm).toContainText('Its page, with its history and images');
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  expect((await request.get(`${base}/api/notebooks/${nbId}`, { headers })).status()).toBe(200);
  await page.getByRole('button', { name: 'Delete notebook' }).click();
  await page.getByRole('dialog', { name: 'Delete this notebook?' }).getByRole('button', { name: 'Delete notebook' }).click();
  await expect(page.getByText('Notebook deleted')).toBeVisible();
  await expect(page.getByText('No notebooks yet')).toBeVisible();
  expect((await request.get(`${base}/api/notebooks/${nbId}`, { headers })).status()).toBe(404);
});
