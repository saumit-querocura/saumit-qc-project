import { expect, test } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

test.use({ viewport: { width: 340, height: 834 }, isMobile: true, hasTouch: true });
const port = 27500 + Math.floor(Math.random() * 1000);
const base = 'http://127.0.0.1:' + port;
const cwd = fileURLToPath(new URL('../../server/', import.meta.url));
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
let dir, env, app;

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'agram-wallpaper-ui-'));
  env = { ...process.env, QC_DATA_DIR: dir, PORT: String(port), QC_VERIFY_EMAIL: 'off', QC_PUSH: 'off', QC_DIGEST: 'off', QC_BACKUPS: 'off' };
  app = spawn(process.execPath, ['src/index.js'], { cwd, env, stdio: ['ignore', 'ignore', 'inherit'] });
  await expect.poll(() => fetch(base + '/api/health').then(r => r.ok).catch(() => false)).toBe(true);
});
test.afterAll(async () => {
  if (app && app.exitCode === null && app.signalCode === null) await new Promise(r => { app.once('exit', r); app.kill(); });
  if (dir) rmSync(dir, { recursive: true, force: true });
});

async function textContrast(locator, pseudo = null) {
  return locator.evaluate((el, pseudo) => {
    const c = document.createElement('canvas');
    c.width = c.height = 1;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    const pixel = (color) => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = 'transparent';
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 1, 1);
      return [...ctx.getImageData(0, 0, 1, 1).data];
    };
    const fg = pixel(getComputedStyle(el, pseudo).color);
    if (fg[3] !== 255 || (pseudo && Number(getComputedStyle(el, pseudo).opacity) !== 1)) return 0;
    let bg = null;
    for (let node = el; node; node = node.parentElement) {
      const candidate = pixel(getComputedStyle(node).backgroundColor);
      if (candidate[3] === 255) { bg = candidate; break; }
      // A translucent layer would need compositing rather than just skipping it.
      if (candidate[3] !== 0) return 0;
    }
    if (!bg) return 0;
    const lum = ([r, g, b]) => [r, g, b].map(x => x / 255)
      .map(x => x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)
      .reduce((v, x, i) => v + x * [0.2126, 0.7152, 0.0722][i], 0);
    const [low, high] = [lum(fg), lum(bg)].sort((a, b) => a - b);
    return (high + 0.05) / (low + 0.05);
  }, pseudo);
}

test('chat wallpapers preview, scope, survive reload and stay out of the Android composer', async ({ page, request }) => {
  const register = async name => {
    const response = await request.post(base + '/api/auth/register', { data: { name, email: name.toLowerCase() + '@example.test', password: 'violet willow copper' } });
    expect(response.status()).toBe(201);
    return response.json();
  };
  const owner = await register('Mira');
  const peer = await register('Theo');
  const colleague = await register('Iris');
  const auth = session => ({ Authorization: 'Bearer ' + session.token });
  const { team } = await (await request.post(base + '/api/teams', { headers: auth(owner), data: { name: 'Concept Studio' } })).json();
  const headers = { ...auth(owner), 'X-Team': String(team.id) };
  const { team: bootTeam } = await (await request.get(base + '/api/bootstrap', { headers })).json();
  for (const member of [peer, colleague]) {
    expect((await request.post(base + '/api/teams/join', { headers: auth(member), data: { code: bootTeam.invite_code } })).ok()).toBe(true);
  }
  const createChat = async data => {
    const res = await request.post(base + '/api/conversations', { headers, data });
    expect(res.status()).toBe(201);
    return res.json();
  };
  const direct = await createChat({ user_ids: [peer.user.id] });
  const path = base + '/api/conversations/' + direct.id + '/messages';
  const received = await request.post(path, {
    headers: { ...auth(peer), 'X-Team': String(team.id) }, data: { body: 'Read the draft at https://example.test' },
  });
  expect(received.status()).toBe(201);
  const receivedMessage = await received.json();
  expect((await request.post(path, {
    headers, data: { body: 'Thanks, I will review it.', reply_to_id: receivedMessage.id },
  })).status()).toBe(201);
  const group = await createChat({ user_ids: [peer.user.id, colleague.user.id], name: 'Launch group' });
  const { team: second } = await (await request.post(base + '/api/teams', { headers: auth(owner), data: { name: 'Other Studio' } })).json();
  const { team: secondBoot } = await (await request.get(base + '/api/bootstrap', { headers: { ...auth(owner), 'X-Team': String(second.id) } })).json();
  expect((await request.post(base + '/api/teams/join', { headers: auth(peer), data: { code: secondBoot.invite_code } })).ok()).toBe(true);
  const secondDirect = await (await request.post(base + '/api/conversations', { headers: { ...auth(owner), 'X-Team': String(second.id) }, data: { user_ids: [peer.user.id] } })).json();
  expect(secondDirect.id).toBe(direct.id); // backing store IDs collide across teams

  await page.addInitScript(({ owner, peer, team, second, version }) => {
    if (!localStorage.getItem('qc.token')) localStorage.setItem('qc.token', owner.token);
    if (!localStorage.getItem('qc.team')) localStorage.setItem('qc.team', String(team.id));
    for (const account of [owner, peer]) {
      localStorage.setItem('qc.welcomed.' + account.user.id, '1');
      localStorage.setItem('qc.seenVersion.' + account.user.id, version);
    }
    for (const workspace of [team, second]) localStorage.setItem('qc.launchDone.' + workspace.id, '1');
  }, { owner, peer, team, second, version });
  const go = (chat, workspace = team) => page.goto(`${base}/app?team=${workspace.id}&chat=${chat.id}`);
  const canvas = page.locator('.wp-thread-canvas');
  const popup = page.getByRole('dialog', { name: 'Chat wallpaper' });
  const open = () => page.getByRole('button', { name: 'Chat wallpaper' }).click();

  await go(direct);
  await expect(canvas).toHaveAttribute('data-wallpaper', 'agram-orbit');
  await expect(canvas).toHaveCSS('background-color', 'rgb(245, 237, 225)');
  expect((await canvas.evaluate(el => getComputedStyle(el, '::after').backgroundImage)).match(/logo\.png/g)).toHaveLength(2);
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await expect(canvas).toHaveCSS('background-color', 'rgb(23, 19, 30)');
  const composer = page.getByRole('textbox', { name: 'Message Theo' });
  for (const mode of ['light', 'dark']) {
    await page.evaluate(mode => document.documentElement.setAttribute('data-theme', mode), mode);
    const pairs = [
      ['incoming message', page.locator('.msg:not(.mine) .bubble').first()],
      ['message link', page.getByRole('link', { name: 'https://example.test' })],
      ['outgoing message', page.locator('.msg.mine .bubble').first()],
      ['quoted reply', page.locator('.msg-reply-preview').first()],
      ['sender metadata', page.locator('.msg-meta small').first()],
      ['date marker', page.locator('.ct-day span').first()],
      ['chat heading', page.locator('.ct-title small')],
      ['composer placeholder', composer, '::placeholder'],
    ];
    for (const [label, element, pseudo] of pairs) {
      await expect(element).toBeVisible();
      expect(await textContrast(element, pseudo), mode + ' ' + label).toBeGreaterThanOrEqual(4.5);
    }
  }
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
  await composer.fill('My message is still here after choosing a background.');
  await open();
  await expect(popup.getByRole('radio', { name: 'Agram Orbit' })).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(popup.getByRole('radio', { name: 'Office hours' })).toBeChecked();
  await expect(popup.locator('.wp-preview')).toHaveAttribute('data-wallpaper', 'desk');
  await expect(canvas).toHaveAttribute('data-wallpaper', 'agram-orbit');
  await page.keyboard.press('Escape');
  await expect(popup).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Chat wallpaper' })).toBeFocused();
  await open();
  await popup.getByText('Office hours', { exact: true }).click();
  await popup.getByRole('button', { name: 'Apply wallpaper' }).click();
  await expect(canvas).toHaveAttribute('data-wallpaper', 'desk');
  expect(await canvas.evaluate(el => getComputedStyle(el, '::before').maskImage)).toContain('data:image/svg+xml');
  await expect(composer).toHaveValue('My message is still here after choosing a background.');
  await page.setViewportSize({ width: 340, height: 415 });
  const fits = await page.locator('.ct-compose').evaluate(el => el.getBoundingClientRect().bottom <= innerHeight + 1);
  expect(fits).toBe(true);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.locator('.msg:not(.pending)').getByText('My message is still here after choosing a background.')).toBeVisible();
  await page.setViewportSize({ width: 340, height: 834 });
  await go(direct);
  await expect(canvas).toHaveAttribute('data-wallpaper', 'desk');

  await go(group);
  await expect(canvas).toHaveAttribute('data-wallpaper', 'agram-orbit');
  await open();
  await expect(popup.getByRole('radio')).toHaveCount(10);
  const preview = popup.locator('.wp-preview');
  await popup.getByText('Night sky', { exact: true }).click();
  await expect(preview).toHaveAttribute('data-wallpaper', 'night');
  expect(await preview.evaluate(el => getComputedStyle(el, '::before').maskImage)).toContain('data:image/svg+xml');
  await popup.getByText('Sage sketch', { exact: true }).click();
  await expect(preview).toHaveCSS('background-color', 'rgb(96, 122, 118)');
  await popup.getByRole('button', { name: 'Apply wallpaper' }).click();
  await expect(canvas).toHaveCSS('background-color', 'rgb(96, 122, 118)');
  await open();
  await popup.getByText('Deep teal', { exact: true }).click();
  await expect(preview).toHaveCSS('background-color', 'rgb(11, 54, 59)');
  await popup.getByRole('button', { name: 'Apply wallpaper' }).click();
  await expect(canvas).toHaveAttribute('data-wallpaper', 'teal');
  await expect(canvas).toHaveCSS('background-color', 'rgb(11, 54, 59)');
  await page.evaluate(() => document.documentElement.setAttribute('data-contrast', ''));
  expect(await canvas.evaluate(el => getComputedStyle(el, '::before').display)).toBe('none');
  await page.evaluate(() => document.documentElement.removeAttribute('data-contrast'));
  expect(await canvas.evaluate(el => getComputedStyle(el, '::before').display)).not.toBe('none');
  await open();
  await popup.getByText('Plain', { exact: true }).click();
  await popup.getByRole('button', { name: 'Use plain background' }).click();
  await expect(canvas).toHaveAttribute('data-wallpaper', 'plain');

  await go(group);
  await expect(canvas).toHaveAttribute('data-wallpaper', 'plain');

  await go(secondDirect, second);
  await expect(canvas).toHaveAttribute('data-wallpaper', 'agram-orbit');
  await page.evaluate(token => localStorage.setItem('qc.token', token), peer.token);
  await go(direct);
  await expect(page.getByRole('textbox', { name: 'Message Mira' })).toBeVisible();
  await expect(canvas).toHaveAttribute('data-wallpaper', 'agram-orbit');
});
