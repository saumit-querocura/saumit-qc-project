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

  test('attach files in New task, retry after a lost upload response without duplicating anything', async ({ page, request }, info) => {
    const headers = await start(page, request);
    await page.addInitScript(() => {
      const visual = new EventTarget();
      let keyboardHeight = 0;
      Object.defineProperties(visual, {
        height: { get: () => window.innerHeight - keyboardHeight },
        scale: { get: () => 1 },
      });
      Object.defineProperty(window, 'visualViewport', { configurable: true, value: visual });
      window.resizeTaskViewportForTest = amount => {
        keyboardHeight = amount;
        visual.dispatchEvent(new Event('resize'));
      };
    });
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

    const drawer = page.getByRole('dialog', { name: 'Task Review attached briefs' });
    const attached = drawer.getByRole('button', { name: 'Preview notes.txt' });
    await attached.tap();
    const preview = page.getByRole('dialog', {name:'File preview'});
    await expect(preview.getByLabel('Text preview')).toHaveText('Second document');
    await page.keyboard.press('Escape');
    await expect(preview).toHaveCount(0);
    await expect(drawer).toBeVisible();
    await expect(attached).toBeFocused();
    const close = drawer.getByRole('button', { name: 'Close task' });
    const actions = drawer.getByRole('group', { name: 'Task actions' });
    const complete = drawer.getByRole('button', { name: 'Mark complete' });
    for (const control of [close, complete, actions.getByRole('button', { name: 'Focus', exact: true })]) {
      const box = await control.boundingBox();
      // Chromium's transformed bounds can report 43.999996 for a 44px control.
      const geometryEpsilon = 0.01;
      expect(box.width + geometryEpsilon).toBeGreaterThanOrEqual(44);
      expect(box.height + geometryEpsilon).toBeGreaterThanOrEqual(44);
      expect(box.x + box.width).toBeLessThanOrEqual(321);
    }
    const more = actions.getByRole('button', { name: 'More', exact: true });
    const focus = actions.getByRole('button', { name: 'Focus', exact: true });
    expect(Math.abs((await more.boundingBox()).y - (await focus.boundingBox()).y)).toBeLessThan(3);
    await drawer.locator('.drawer-b').evaluate(el => { el.scrollTop = 0; });
    await page.screenshot({ path: info.outputPath('agram-task-details-android.png'), animations: 'disabled' });

    const title = drawer.getByRole('textbox', { name: 'Task title', exact: true });
    await title.tap();
    await page.evaluate(() => window.resizeTaskViewportForTest(400));
    await expect(page.locator('html')).toHaveAttribute('data-phone-keyboard', '');
    await expect(actions).toBeHidden();
    await expect(close).toBeVisible();
    expect((await close.boundingBox()).y).toBeLessThan(50);
    await expect(title).toBeFocused();
    await title.blur();
    await page.evaluate(() => window.resizeTaskViewportForTest(0));
    await expect(actions).toBeVisible();
    await close.tap();
    await expect(drawer).toBeHidden();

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

test('shared file library recovers on retry and keeps sources reachable on phones', async ({ page, request }) => {
  const headers = await start(page, request);
  const c = (await (await request.get(base + '/api/conversations', { headers })).json()).find(c => c.kind === 'team');
  const names = ['Orbit-' + 'DesignSpecifications'.repeat(6) + '.txt', 'Production calendar.csv'];
  for (const name of names) {
    const upload = await request.post(base + '/api/conversations/' + c.id + '/files', {
      headers: { ...headers, 'Content-Type': 'application/octet-stream', 'X-File-Type': name.endsWith('.csv') ? 'text/csv' : 'text/plain', 'X-File-Name': encodeURIComponent(name) },
      data: Buffer.from('Design review notes'),
    });
    expect(upload.ok()).toBeTruthy();
  }
  let fail = true;
  await page.route('**/api/files', route => fail ? route.fulfill({status:500,json:{error:'Try again'}}) : route.continue());
  await page.setViewportSize({width:320,height:760});
  await page.goto(base + '/app');
  await page.locator('.tabbar').getByRole('button', {name:'More',exact:true}).click();
  await page.getByRole('dialog',{name:'Explore workspace'}).getByRole('button',{name:'Files',exact:true}).click();
  const view = page.locator('.file-library');
  await expect(view.getByRole('alert')).toContainText('Could not load your files');
  await expect(view.getByText('No files yet')).toHaveCount(0);
  fail = false;
  await view.getByRole('button',{name:'Try again'}).click();
  await expect(view.getByRole('status')).toContainText('2 files');
  await view.getByLabel('File type').selectOption('sheet');
  await expect(view.getByText(names[1],{exact:true})).toBeVisible();
  await expect(view.getByText(names[0],{exact:true})).toHaveCount(0);
  await view.getByLabel('Shared in').selectOption('tasks');
  await expect(view.getByText('No files match')).toBeVisible();
  await view.getByRole('button',{name:'Clear filters'}).click();
  await view.getByRole('textbox',{name:'Search files and tasks'}).fill('  Orbit  ');
  await expect(view.getByRole('status')).toContainText('1 file');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(320);
  await expect(view.getByRole('button',{name:'Everyone',exact:true})).toBeVisible();
  const fileButton = view.getByRole('button',{name:'Preview ' + names[0]});
  await fileButton.click();
  const preview = page.getByRole('dialog',{name:'File preview'});
  await expect(preview.getByLabel('Text preview')).toHaveText('Design review notes');
  const download = page.waitForEvent('download');
  await preview.getByRole('button',{name:'Download file'}).click();
  expect((await download).suggestedFilename()).toBe(names[0]);
  await preview.getByRole('button',{name:'Close',exact:true}).click();
  await expect(fileButton).toBeFocused();
  if (process.env.AGRAM_FILES_SCREENSHOT) {
    await page.setViewportSize({width:1280,height:820});
    await view.getByRole('textbox',{name:'Search files and tasks'}).fill('');
    await view.getByLabel('File type').selectOption('sheet');
    await view.getByRole('heading', {name:'Shared files'}).click();
    await view.screenshot({path:process.env.AGRAM_FILES_SCREENSHOT,animations:'disabled'});
  }
  await view.getByRole('button',{name:'Everyone',exact:true}).first().click();
  await expect(page.getByRole('textbox',{name:'Message Everyone',exact:true})).toBeVisible();
});

function twoPagePdf() {
  const stream = text => {
    const body = `BT /F1 22 Tf 28 245 Td (${text}) Tj ET\n`;
    return `<< /Length ${body.length} >>\nstream\n${body}endstream`;
  };
  const page = ref => `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 300] /Resources << /Font << /F1 7 0 R >> >> /Contents ${ref} 0 R >>`;
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>',page(5),page(6),stream('Agram board review'),stream('Next steps'), '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let body = '%PDF-1.4\n';
  const xref = ['0000000000 65535 f \n'];
  objects.forEach((obj,index) => {
    xref.push(String(body.length).padStart(10,'0') + ' 00000 n \n');
    body += `${index+1} 0 obj\n${obj}\nendobj\n`;
  });
  const end = body.length;
  return Buffer.from(body + `xref\n0 ${xref.length}\n${xref.join('')}trailer\n<< /Size ${xref.length} /Root 1 0 R >>\nstartxref\n${end}\n%%EOF\n`);
}

test('attachment preview renders PDF pages, images and CSV; web documents stay download-only', async ({ page, request }) => {
  const headers = await start(page, request);
  const c = (await (await request.get(base + '/api/conversations', {headers})).json()).find(c=>c.kind==='team');
  const fixtures = [
    ['Board review.pdf','application/pdf',twoPagePdf()],
    ['Forecast.csv','text/csv',Buffer.from('Project,Owner,Status\r\n"Type, scale and rhythm",Nila,In review\r\nLanding page,Mira,Ready\r\nOrbit assets,Nila,Scheduled')],
    ['Sketch.png','image/png',Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aAn0AAAAASUVORK5CYII=','base64')],
    ['Page.html','text/html',Buffer.from('<h1>This file must not be rendered as a webpage</h1>')],
  ];
  for (const [name,mime,data] of fixtures) {
    const r = await request.post(base+'/api/conversations/'+c.id+'/files',{
      headers:{...headers,'Content-Type':'application/octet-stream','X-File-Name':encodeURIComponent(name),'X-File-Type':mime},data,
    });
    expect(r.ok()).toBeTruthy();
  }
  await page.setViewportSize({width:390,height:820});
  await page.goto(base+'/app');
  await page.locator('.tabbar').getByRole('button',{name:'Messages',exact:true}).click();
  await page.getByRole('button',{name:/Everyone/}).click();
  const dialog = page.getByRole('dialog',{name:'File preview'});
  const open = name => page.getByRole('button',{name:'Preview '+name,exact:true}).click();
  const close = () => dialog.getByRole('button',{name:'Close',exact:true}).click();
  await open('Board review.pdf');
  await expect(dialog.getByRole('img',{name:'PDF page 1'})).toBeVisible();
  const canvas = dialog.locator('canvas');
  expect(await canvas.evaluate(el=>el.getContext('2d').getImageData(0,0,el.width,el.height).data.some((byte,i)=>i%4!==3 && byte<60))).toBe(true);
  await dialog.getByRole('button',{name:'Next page'}).click();
  await expect(dialog.getByRole('img',{name:'PDF page 2'})).toBeVisible();
  await expect(dialog.getByText('Page 2 of 2')).toBeVisible();
  await close();

  await open('Sketch.png');
  const image = dialog.getByRole('img',{name:'Sketch.png'});
  await expect(image).toBeVisible();
  await expect.poll(()=>image.evaluate(el=>el.naturalWidth)).toBe(1);
  await close();

  await open('Forecast.csv');
  await expect(dialog.getByRole('table')).toBeVisible();
  await expect(dialog.getByRole('cell',{name:'Type, scale and rhythm',exact:true})).toBeVisible();
  if (process.env.AGRAM_PREVIEW_SCREENSHOT) await dialog.screenshot({path:process.env.AGRAM_PREVIEW_SCREENSHOT,animations:'disabled'});
  await close();

  let fetched = false;
  const noInline = route => { fetched = true; return route.continue(); };
  await page.route('**/api/attachments/**',noInline);
  await open('Page.html');
  await expect(dialog.getByText('Preview isn’t available for this file type.',{exact:false})).toBeVisible();
  await expect(dialog.locator('iframe, object, embed')).toHaveCount(0);
  expect(fetched).toBe(false);
  await close();
  await page.unroute('**/api/attachments/**',noInline);

  await page.route('**/api/attachments/**',route=>route.fulfill({status:404,json:{error:'File not found'}}));
  await open('Forecast.csv');
  await expect(dialog.getByRole('alert')).toContainText('no longer available');
  await expect(dialog.getByRole('button',{name:'Download file'})).toBeDisabled();
});
