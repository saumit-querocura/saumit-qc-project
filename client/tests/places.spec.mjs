// Every screen has its own address: Back, Forward, reload and copied links lead where you expect.
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

const base = 'http://127.0.0.1:4174';
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const password = 'violet willow copper';
test.use({ viewport: { width: 1440, height: 860 }, permissions: ['clipboard-read', 'clipboard-write'] });

async function person(request, name) {
  const email = `places-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.test`;
  const made = await (await request.post(base + '/api/auth/register', { data: { name, email, password } })).json();
  return { email, id: made.user.id, token: made.token, auth: { Authorization: 'Bearer ' + made.token } };
}
async function workspace(request, who, name) {
  const { team } = await (await request.post(base + '/api/teams', { headers: who.auth, data: { name, timezone: 'Asia/Kolkata' } })).json();
  const headers = { ...who.auth, 'X-Team': String(team.id) };
  const post = async (path, data) => { const r = await request.post(base + '/api' + path, { headers, data }); expect(r.ok(), `${path}: ${await r.text()}`).toBe(true); return r.json(); };
  return { id: team.id, post };
}
const settled = (page, who, teams) => page.addInitScript(({ me, teams, version }) => {
  const set = (k, v) => localStorage.setItem(k, v);
  set('qc.welcomed.' + me, '1'); set('qc.welcome-questions.' + me, 'done'); set('qc.seenVersion.' + me, version);
  for (const t of teams) set('qc.launchDone.' + t, '1');
}, { me: who.id, teams, version });
const signIn = (page, who, team) => page.addInitScript(({ token, team }) => {
  if (sessionStorage.getItem('t')) return;
  sessionStorage.setItem('t', '1'); localStorage.setItem('qc.token', token); localStorage.setItem('qc.team', String(team));
}, { token: who.token, team });
const hash = (page) => expect.poll(() => new URL(page.url()).hash);
const menu = (page, name) => page.locator('.sidebar').getByRole('button', { name }).first().click();

async function start(page, request) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const me = await person(request, 'Every Place');
  const team = await workspace(request, me, 'Banyan Studio');
  const project = await team.post('/projects', { name: 'Clinic opening' });
  const task = await team.post('/tasks', { title: 'Order the banner', project_id: project.id, assignee_ids: [me.id] });
  await settled(page, me, [team.id]);
  await signIn(page, me, team.id);
  return { me, team, project, task, errors };
}

test('Back, Forward and reload keep to the screen, the project tab and the open task', async ({ page, request }) => {
  const { team, project, task, errors } = await start(page, request);
  await page.goto(base + '/app');
  await hash(page).toBe(`#/${team.id}/home`);
  await menu(page, /^My work/);
  await hash(page).toBe(`#/${team.id}/my`);
  await menu(page, /^Clinic opening/);
  await hash(page).toBe(`#/${team.id}/project/${project.id}`);
  await expect(page).toHaveTitle(/^Clinic opening · /);
  await page.getByRole('button', { name: 'Overview', exact: true }).click();
  await hash(page).toBe(`#/${team.id}/project/${project.id}/overview`);
  await page.goBack();
  await expect(page.getByRole('button', { name: 'Tasks', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByText('Order the banner').first().click();
  await expect(page.locator('.task-detail-drawer')).toBeVisible();
  await hash(page).toBe(`#/${team.id}/project/${project.id}/task-${task.id}`);

  await page.reload();
  await expect(page.locator('.task-detail-drawer')).toContainText('Order the banner');
  await expect(page.locator('.topbar h1')).toContainText('Clinic opening');
  await page.goBack(); // closes the task, stays on the project
  await expect(page.locator('.task-detail-drawer')).toHaveCount(0);
  await hash(page).toBe(`#/${team.id}/project/${project.id}`);
  await page.goForward();
  await expect(page.locator('.task-detail-drawer')).toBeVisible();
  await page.getByRole('button', { name: 'Close task' }).click(); // the same as Back, so nothing is left behind
  await hash(page).toBe(`#/${team.id}/project/${project.id}`);
  await page.goBack();
  await hash(page).toBe(`#/${team.id}/my`);
  await expect(page.locator('.topbar h1')).toContainText('My work');
  await page.goBack();
  await hash(page).toBe(`#/${team.id}/home`);
  expect(errors).toEqual([]);
});

test('Back closes a form first and leaves the page under it alone', async ({ page, request }) => {
  const { team, errors } = await start(page, request);
  await page.goto(base + '/app');
  await menu(page, /^My work/);
  await hash(page).toBe(`#/${team.id}/my`);
  await page.keyboard.press('Control+k');
  await expect(page.locator('[data-agram-modal], [role=dialog]').first()).toBeVisible();
  await page.goBack();
  await expect(page.locator('[data-agram-modal], [role=dialog]')).toHaveCount(0);
  await hash(page).toBe(`#/${team.id}/my`);
  await page.goBack();
  await hash(page).toBe(`#/${team.id}/home`);
  expect(errors).toEqual([]);
});

test('settings, notebooks and search come back as they were', async ({ page, request }) => {
  const { team, errors } = await start(page, request);
  const book = await team.post('/notebooks', { title: 'Clinic notes' });
  await page.goto(`${base}/app#/${team.id}/settings/notifications`);
  await expect(page.locator('#settings-tab-notifications')).toBeVisible();
  await page.locator('.settings-layout').getByRole('button', { name: /^Ease|^Easier|^Security/ }).first().click();
  await hash(page).not.toBe(`#/${team.id}/settings/notifications`);
  await page.goBack();
  await expect(page.locator('#settings-tab-notifications')).toBeVisible();

  await menu(page, /^Notebooks/);
  await page.getByText('Clinic notes').first().click();
  await hash(page).toMatch(new RegExp(`^#/${team.id}/notebooks/${book.id}/page-\\d+$`));
  await page.locator('.nb-back').click();
  await hash(page).toBe(`#/${team.id}/notebooks`);
  await page.goBack(); // "All notebooks" went back rather than adding a step
  await hash(page).toBe(`#/${team.id}/settings/notifications`);

  await page.goto(`${base}/app#/${team.id}/search`);
  const words = page.locator('main input').first();
  await words.pressSequentially('banner', { delay: 60 });
  await hash(page).toBe(`#/${team.id}/search?q=banner`);
  await expect(words).toHaveValue('banner');
  await page.locator('main').getByText('Order the banner').first().click();
  await expect(page.locator('.task-detail-drawer')).toBeVisible();
  await page.reload();
  await expect(page.locator('.task-detail-drawer')).toBeVisible();
  await page.goBack();
  await expect(words).toHaveValue('banner');
  expect(errors).toEqual([]);
});

test('a copied link opens in chat, in another workspace, and after signing in', async ({ page, request, browser }) => {
  const { me, team, project, task, errors } = await start(page, request);
  const other = await workspace(request, me, 'Second Studio');
  const there = await other.post('/tasks', { title: 'Call the printer', assignee_ids: [me.id] });
  await page.goto(`${base}/app#/${team.id}/my/task-${task.id}`);
  await page.locator('.task-detail-drawer').getByRole('button', { name: /^More/ }).first().click();
  await page.getByRole('button', { name: 'Copy link', exact: true }).or(page.getByRole('menuitem', { name: 'Copy link', exact: true })).first().click();
  await expect(page.getByText('Link copied', { exact: false })).toBeVisible();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toBe(`${base}/app#/${team.id}/my/task-${task.id}`);

  // In a comment, a link to another workspace switches to it, in this same window
  await request.post(`${base}/api/tasks/${task.id}/comments`, { headers: { ...me.auth, 'X-Team': String(team.id) }, data: { body: `See ${base}/app#/${other.id}/all/task-${there.id}.` } });
  await page.reload();
  await page.locator('.task-detail-drawer').getByRole('link').filter({ hasText: `/app#/${other.id}/` }).click();
  await expect(page.locator('.task-detail-drawer')).toContainText('Call the printer');
  await hash(page).toBe(`#/${other.id}/all/task-${there.id}`);
  expect(page.context().pages()).toHaveLength(1);
  await page.goBack();
  await expect(page.locator('.task-detail-drawer')).toContainText('Order the banner');
  await hash(page).toBe(`#/${team.id}/my/task-${task.id}`);

  // Two tabs in two workspaces: each keeps saving to its own
  const second = await page.context().newPage();
  await second.goto(`${base}/app#/${other.id}/my`);
  await expect(second.getByText('Call the printer').first()).toBeVisible();
  const sent = page.waitForRequest((r) => r.url().includes('/api/') && !!r.headers()['x-team']);
  await page.goForward();
  await page.goBack();
  await page.getByRole('button', { name: 'Close task' }).click();
  await menu(page, /^Inbox/);
  expect((await sent).headers()['x-team']).toBe(String(team.id));
  await second.close();

  // Signed out: sign in first, then land on the project
  const fresh = await browser.newContext({ viewport: { width: 1440, height: 860 } });
  const visitor = await fresh.newPage();
  await settled(visitor, me, [team.id, other.id]);
  await visitor.goto(`${base}/app#/${team.id}/project/${project.id}`);
  await visitor.locator('input[type=email]').fill(me.email);
  await visitor.locator('input[type=password]').fill(password);
  await visitor.locator('input[type=password]').press('Enter');
  await expect(visitor.locator('.topbar h1')).toContainText('Clinic opening');
  await fresh.close();
  expect(errors).toEqual([]);
});

test('links to a deleted project or a workspace you are not in say so', async ({ page, request }) => {
  const { team, errors } = await start(page, request);
  await page.goto(`${base}/app#/${team.id}/project/99999`);
  await expect(page.getByText('That was deleted, or it isn’t shared with you')).toBeVisible();
  await hash(page).toBe(`#/${team.id}/home`);
  await page.goto(`${base}/app#/987654/home`);
  await expect(page.getByText('That link is for a workspace you’re not in', { exact: false })).toBeVisible();
  await hash(page).toBe(`#/${team.id}/home`);
  expect(errors).toEqual([]);
});

test('Back works with the page animation on, also when pressed quickly', async ({ page, request }) => {
  const { team, project, errors } = await start(page, request);
  await page.addInitScript(() => { window.__agramSectionMotion = true; });
  await page.goto(base + '/app');
  await hash(page).toBe(`#/${team.id}/home`);
  await menu(page, /^My work/);
  await hash(page).toBe(`#/${team.id}/my`);
  await menu(page, /^Clinic opening/);
  await hash(page).toBe(`#/${team.id}/project/${project.id}`);
  await page.getByText('Order the banner').first().click();
  await expect(page.locator('.task-detail-drawer')).toBeVisible();
  await page.evaluate(() => { history.back(); setTimeout(() => history.back(), 40); setTimeout(() => history.back(), 80); });
  await hash(page).toBe(`#/${team.id}/home`);
  await page.waitForTimeout(900);
  expect(new URL(page.url()).hash).toBe(`#/${team.id}/home`);
  await expect(page.locator('.workspace-location')).toBeVisible();
  await expect(page.locator('.task-detail-drawer')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('on a phone, Back closes the menu, then leaves the chat, then returns Home', async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { team, errors } = await start(page, request);
  await page.goto(base + '/app');
  const bar = page.locator('.tabbar');
  await bar.getByRole('button', { name: 'Messages' }).click();
  await hash(page).toBe(`#/${team.id}/messages`);
  await bar.getByRole('button', { name: 'More' }).click();
  const sheet = page.getByRole('dialog', { name: 'Explore workspace' });
  await expect(sheet).toBeVisible();
  await page.goBack();
  await expect(sheet).toHaveCount(0);
  await hash(page).toBe(`#/${team.id}/messages`);
  await page.locator('.cl-item').first().click();
  await hash(page).toMatch(/messages\/\d+$/);
  await page.locator('.ct-back').click();
  await hash(page).toBe(`#/${team.id}/messages`);
  await page.goBack();
  await hash(page).toBe(`#/${team.id}/home`);
  expect(errors).toEqual([]);
});
