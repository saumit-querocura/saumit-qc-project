import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

const base = 'http://127.0.0.1:4174';
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

async function start(page, request) {
  const registration = await request.post(base + '/api/auth/register', {
    data: { name: 'Nila Shah', email: `task-file-${randomUUID()}@test.invalid`, password: 'silver kite orange' },
  });
  expect(registration.status()).toBe(201);
  const { token, user } = await registration.json();
  const headers = { Authorization: 'Bearer ' + token };
  const workspace = await request.post(base + '/api/teams', { headers, data: { name: 'Document studio' } });
  expect(workspace.ok()).toBeTruthy();
  const { team } = await workspace.json();
  await page.addInitScript(({ token, team, user, version }) => {
    localStorage.setItem('qc.token', token);
    localStorage.setItem('qc.team', String(team.id));
    localStorage.setItem('qc.welcomed.' + user.id, '1');
    localStorage.setItem('qc.seenVersion.' + user.id, version);
    localStorage.setItem('qc.launchDone.' + team.id, '1');
  }, { token, team, user, version });
  return { ...headers, 'X-Team': String(team.id) };
}

const file = (name, contents) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(contents) });

test.describe('phone task creation', () => {
  test.use({ viewport: { width: 320, height: 700 }, hasTouch: true, isMobile: true });

  test('attach files in New task, retry after a lost upload response without duplicating anything', async ({ page, request }) => {
    const headers = await start(page, request);
    await page.goto(base + '/app');
    await page.getByRole('navigation', { name: 'Main', exact: true }).getByRole('button', { name: 'Create', exact: true }).tap();
    await page.getByRole('dialog', { name: 'Create', exact: true }).getByRole('button', { name: /New task/ }).tap();
    const task = page.getByRole('dialog', { name: 'New task', exact: true });
    await task.getByRole('textbox', { name: 'Task title' }).fill('Review attached briefs');
    const chooserPromise = page.waitForEvent('filechooser');
    await task.getByRole('button', { name: 'Attach files', exact: true }).tap();
    const chooser = await chooserPromise;
    expect(chooser.isMultiple()).toBeTruthy();
    await chooser.setFiles([file('brief.txt', 'First document'), file('notes.txt', 'Second document'), file('omit.txt', 'Removed before saving')]);
    await expect(task.getByText('brief.txt', { exact: true })).toBeVisible();
    await task.getByRole('button', { name: 'Remove omit.txt', exact: true }).tap();

    let lost = false;
    const counts = {};
    await page.route('**/api/tasks/*/attachments', async (route) => {
      const name = route.request().headers()['x-file-name'];
      counts[name] = (counts[name] || 0) + 1;
      if (name === 'notes.txt' && !lost) {
        lost = true;
        const response = await route.fetch();
        expect(response.status()).toBe(201);
        await route.abort('failed');
      } else await route.continue();
    });
    await task.getByRole('button', { name: 'Create task', exact: true }).tap();
    const partial = page.getByRole('dialog', { name: 'Task created', exact: true });
    await expect(partial.getByRole('alert')).toContainText('Retry the documents');
    await expect(partial.locator('li').filter({ hasText: 'brief.txt' })).toContainText('Attached');
    await partial.getByRole('button', { name: 'Retry files', exact: true }).tap();
    await expect(partial).toBeHidden();
    await expect(page.locator('.drawer .docs')).toContainText('notes.txt');
    const tasks = await (await request.get(base + '/api/tasks', { headers })).json();
    const matches = tasks.filter(t => t.title === 'Review attached briefs');
    expect(matches).toHaveLength(1);
    const detail = await (await request.get(`${base}/api/tasks/${matches[0].id}`, { headers })).json();
    expect(detail.attachments.map(a => a.name).sort()).toEqual(['brief.txt', 'notes.txt']);
    const notes = detail.attachments.find(a => a.name === 'notes.txt');
    expect(await (await request.get(`${base}/api/attachments/${notes.id}`, { headers })).text()).toBe('Second document');
    expect(counts).toEqual({ 'brief.txt': 1, 'notes.txt': 2 });
  });
});

test('desktop creates a task from a template with a document selected in the form', async ({ page, request }) => {
  const headers = await start(page, request);
  const template = await request.post(base + '/api/templates', { headers, data: { name: 'Task recipe', data: { title: 'Template default', checklist: ['Sign off'] } } });
  expect(template.status()).toBe(201);
  await page.goto(base + '/app');
  await page.locator('.sidebar').getByRole('button', { name: 'New task', exact: true }).click();
  const task = page.getByRole('dialog', { name: 'New task', exact: true });
  await task.getByRole('button', { name: /Task recipe/ }).click();
  await task.getByRole('textbox', { name: 'Task title' }).fill('Review release documents');
  await task.getByLabel('Task document files').setInputFiles(file('release.txt', 'Release document'));
  const templatePath = '/api/templates/' + (await template.json()).id + '/use';
  const creation = page.waitForResponse(r => r.url().endsWith(templatePath) && r.request().method() === 'POST');
  await task.getByRole('button', { name: /Create from/ }).click();
  const response = await creation;
  expect(response.status()).toBe(201);
  const created = await response.json();
  const repeated = await request.post(base + templatePath, { headers, data: response.request().postDataJSON() });
  expect(repeated.status()).toBe(200);
  expect((await repeated.json()).id).toBe(created.id);
  await expect(page.getByText('Document attached', { exact: true })).toBeVisible();
  const tasks = await (await request.get(base + '/api/tasks', { headers })).json();
  const made = tasks.find(t => t.title === 'Review release documents');
  expect(made).toBeTruthy();
  const detail = await (await request.get(`${base}/api/tasks/${made.id}`, { headers })).json();
  expect(detail.attachments.map(a => a.name)).toEqual(['release.txt']);
  expect(detail.checklist.map(c => c.text)).toEqual(['Sign off']);
});
