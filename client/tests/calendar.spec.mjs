// The calendar: hours of the week, dragging a meeting, the small month, and the phone's month.
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

const base = 'http://127.0.0.1:4174';
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
test.use({ timezoneId: 'Asia/Kolkata', locale: 'en-IN', viewport: { width: 1440, height: 813 } });

async function space(page, request, tasks = [], events = []) {
  const email = `calendar-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.test`;
  const owner = await (await request.post(base + '/api/auth/register', { data: { name: 'Every Day', email, password: 'violet willow copper' } })).json();
  const auth = { Authorization: 'Bearer ' + owner.token };
  const { team } = await (await request.post(base + '/api/teams/personal', { headers: auth, data: { timezone: 'Asia/Kolkata' } })).json();
  const headers = { ...auth, 'X-Team': String(team.id) };
  for (const data of tasks) expect((await request.post(base + '/api/tasks', { headers, data: { assignee_ids: [owner.user.id], ...data } })).status()).toBe(201);
  for (const data of events) expect((await request.post(base + '/api/events', { headers, data: { attendee_ids: [], reminder_minutes: [], ...data } })).status()).toBe(201);
  await page.addInitScript(({ token, team, me, version }) => {
    const set = (k, v) => localStorage.setItem(k, v);
    set('qc.token', token); set('qc.team', String(team)); set('qc.welcomed.' + me, '1'); set('qc.welcome-questions.' + me, 'done'); set('qc.launchDone.' + team, '1');
    set('qc.seenVersion.' + me, version);
  }, { token: owner.token, team: team.id, me: owner.user.id, version });
  await page.goto(base + '/app');
  await expect(page.locator('main')).toBeVisible();
  await page.waitForFunction(() => typeof window.__setRoute === 'function');
  await page.evaluate(() => window.__setRoute({ view: 'events' }));
  await expect(page.locator('.events-page')).toBeVisible();
  return { headers };
}
const day = (n) => new Date(Date.now() + 330 * 60e3 + n * 864e5).toISOString().slice(0, 10);
const at = (n, from, to, title) => ({ title, starts_at: `${day(n)}T${from}`, ends_at: `${day(n)}T${to}` });
const view = (page, name) => page.getByRole('group', { name: 'Choose view' }).getByRole('button', { name, exact: true }).click();
const box = (page, title) => page.locator('.cal-block').filter({ hasText: title }).boundingBox();

test('week shows meetings at their hour, side by side when they clash, and one can be dragged to another time', async ({ page, request }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const { headers } = await space(page, request, [{ title: 'Send the invoice', due_date: day(0), due_time: '15:00' }, { title: 'Order the banner', due_date: day(0) }],
    [at(0, '11:00', '12:30', 'Design review'), at(0, '12:00', '13:00', 'Lunch with Arjun'), at(0, '16:00', '17:00', 'Client call')]);
  await view(page, 'Week');
  await expect(page.locator('.cal-block')).toHaveCount(4);
  await expect(page.locator('.cal-now')).toHaveCount(1);
  await expect(page.locator('.cal-week-whole')).toContainText('Order the banner');
  await page.locator('.cal-week').evaluate((e) => Promise.all(e.getAnimations().map((a) => a.finished))); // it slides in
  const [design, lunch, call] = [await box(page, 'Design review'), await box(page, 'Lunch with Arjun'), await box(page, 'Client call')];
  expect(lunch.x).toBeGreaterThanOrEqual(design.x + design.width);
  expect(call.width).toBeGreaterThan(design.width * 1.8);
  expect(Math.round(call.y - lunch.y)).toBe(4 * 54);

  // Dragged two hours earlier on the same day
  const block = page.locator('.cal-block').filter({ hasText: 'Client call' });
  await block.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  const saved = page.waitForResponse((r) => /\/api\/events\/\d+$/.test(r.url()) && r.request().method() === 'PATCH');
  const today = page.locator('.cal-week-day.is-today');
  const from = await block.boundingBox(), x = from.x + 30, y = from.y + 12;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y - 40, { steps: 4 });
  await page.mouse.move(x, y - 2 * 54, { steps: 4 });
  await expect(page.locator('.cal-drop')).toBeVisible();
  await page.mouse.up();
  expect((await saved).status()).toBe(200);
  const list = await (await request.get(`${base}/api/events?from=${day(-1)}T00:00&to=${day(2)}T00:00`, { headers })).json();
  const moved = list.find((e) => e.title === 'Client call');
  expect([moved.starts_at, moved.ends_at]).toEqual([`${day(0)}T14:00`, `${day(0)}T15:00`]);

  // An empty hour plans something there
  await today.click({ position: { x: 60, y: 8 * 54 + 5 } });
  await expect(page.getByRole('form', { name: 'Schedule event' }).getByLabel('Starts', { exact: true })).toHaveValue(`${day(0)}T08:00`);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('form', { name: 'Schedule event' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('day has a small month beside it that jumps to any date', async ({ page, request }) => {
  await space(page, request, [], [at(1, '10:00', '11:00', 'Weekly planning')]);
  await view(page, 'Day');
  const date = new Date(`${day(1)}T12:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  await page.getByRole('complementary', { name: 'Choose a date' }).getByRole('button', { name: date }).click();
  await expect(page.locator('.agenda-item')).toHaveCount(1);
  await expect(page.locator('.agenda-item')).toContainText('Weekly planning');
});

test('on a phone the month fits the screen, with the chosen day underneath', async ({ page, request }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await space(page, request, [], [at(1, '10:00', '11:00', 'Weekly planning')]);
  await page.getByRole('combobox', { name: 'Calendar view' }).selectOption('month');
  const grid = await page.locator('.cal-mini-grid').boundingBox();
  expect(grid.x + grid.width).toBeLessThanOrEqual(360);
  const date = new Date(`${day(1)}T12:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  await page.locator('.cal-mini').getByRole('button', { name: date }).click();
  await expect(page.locator('.agenda-item')).toContainText('Weekly planning');
  await page.getByRole('combobox', { name: 'Calendar view' }).selectOption('week');
  const seen = await page.locator('.cal-week-head[aria-current]').evaluateAll((l) => l.map((e) => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 1; }));
  expect(seen.every(Boolean)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
