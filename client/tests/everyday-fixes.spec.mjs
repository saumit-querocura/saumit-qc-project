// Dates in plain words, the "behind" note, Undo, the board calendar and search typos, as one person uses them.
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

const base = 'http://127.0.0.1:4174';
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
test.use({ timezoneId: 'Asia/Kolkata', locale: 'en-IN', viewport: { width: 1440, height: 813 } });

async function space(page, request, tasks = []) {
  const email = `everyday-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.test`;
  const owner = await (await request.post(base + '/api/auth/register', { data: { name: 'Every Day', email, password: 'violet willow copper' } })).json();
  const auth = { Authorization: 'Bearer ' + owner.token };
  const { team } = await (await request.post(base + '/api/teams/personal', { headers: auth, data: { timezone: 'Asia/Kolkata' } })).json();
  const headers = { ...auth, 'X-Team': String(team.id) };
  for (const data of tasks) expect((await request.post(base + '/api/tasks', { headers, data: { assignee_ids: [owner.user.id], ...data } })).status()).toBe(201);
  await page.addInitScript(({ token, team, me, version }) => {
    const set = (k, v) => localStorage.setItem(k, v);
    set('qc.token', token); set('qc.team', String(team)); set('qc.welcomed.' + me, '1'); set('qc.welcome-questions.' + me, 'done'); set('qc.launchDone.' + team, '1');
    set('qc.seenVersion.' + me, version);
  }, { token: owner.token, team: team.id, me: owner.user.id, version });
  await page.goto(base + '/app');
  await expect(page.getByRole('textbox', { name: 'Add a task, event or reminder' })).toBeVisible();
}
const day = (n) => new Date(Date.now() + 330 * 60e3 + n * 864e5).toISOString().slice(0, 10);
const label = (n) => new Date(`${day(n)}T12:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'UTC' });

test('quick add reads "day after tomorrow" and Hindi, and shows it before saving', async ({ page, request }) => {
  await space(page, request);
  const box = page.getByRole('textbox', { name: 'Add a task, event or reminder' });
  const read = page.locator('#smart-capture-read');
  await box.fill('Call the printer day after tomorrow 3-4pm');
  await expect(read).toContainText(`${label(2)} 3:00 pm–4:00 pm`);
  await expect(read.locator('.sc-kind')).toHaveText('Task · Call the printer');
  await box.fill('रिपोर्ट भेजना कल शाम 5 बजे');
  await expect(read).toContainText('Tomorrow 5:00 pm');
  await expect(read.locator('.sc-kind')).toHaveText('Task · रिपोर्ट भेजना');
});

test('a new task is on track, Undo takes back a repeat, and the calendar opens on today and closes cleanly', async ({ page, request }) => {
  const crashes = [];
  page.on('pageerror', (e) => crashes.push(e.message));
  await space(page, request, [{ title: 'Send invoices', due_date: day(9), recurrence: 'weekly' }]);
  await page.evaluate(() => window.__setRoute({ view: 'all' }));
  await expect(page.locator('.board .task-risk-badge')).toHaveText('On track');
  const views = page.getByRole('group', { name: 'View' });
  await views.getByRole('button', { name: 'List' }).click();
  const rows = page.getByRole('row').filter({ hasText: 'Send invoices' });
  await rows.getByTitle('Mark done').click();
  await expect(rows).toHaveCount(2);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(rows).toHaveCount(1);
  await views.getByRole('button', { name: 'Calendar' }).click();
  await expect(page.locator('.cal .day.today .num')).toBeInViewport();
  const [heading, search] = await Promise.all([page.locator('.calendar-toolbar h3').boundingBox(), page.getByPlaceholder('Search tasks').boundingBox()]);
  expect(Math.abs(heading.x - search.x)).toBeLessThan(40);
  await page.evaluate(() => window.__setRoute({ view: 'team' }));
  await expect(page.getByText('1 person in')).toBeVisible();
  expect(crashes).toEqual([]);
});

test('search offers the likely word after a typo', async ({ page, request }) => {
  await space(page, request, [{ title: 'Order the banner' }]);
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await palette.getByRole('searchbox', { name: 'Search the workspace' }).fill('baner');
  await expect(palette.getByText('No results for “baner”.')).toBeVisible();
  await palette.getByRole('button', { name: 'banner', exact: true }).click();
  await expect(palette.getByRole('button', { name: /Order the banner/ })).toBeVisible();
});
