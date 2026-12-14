import { expect, test } from '@playwright/test';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

test.use({ viewport: { width: 390, height: 834 }, isMobile: true, hasTouch: true });
const port = 25700 + Math.floor(Math.random() * 1000);
const base = 'http://127.0.0.1:' + port;
const cwd = fileURLToPath(new URL('../../server/', import.meta.url));
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
// Streamed tracks come from the artist's host; the test answers those requests with a track Agram carries
let dir, env, app;

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'agram-focus-radio-'));
  env = { ...process.env, QC_DATA_DIR: dir, PORT: String(port), QC_VERIFY_EMAIL: 'off', QC_PUSH: 'off', QC_DIGEST: 'off', QC_BACKUPS: 'off' };
  app = spawn(process.execPath, ['src/index.js'], { cwd, env, stdio: ['ignore', 'ignore', 'inherit'] });
  await expect.poll(() => fetch(base + '/api/health').then(r => r.ok).catch(() => false)).toBe(true);
});
test.afterAll(async () => {
  if (app && app.exitCode === null && app.signalCode === null) await new Promise(r => { app.once('exit', r); app.kill(); });
  if (dir) rmSync(dir, { recursive: true, force: true });
});

test('Focus radio lists every track, plays the one chosen and remembers it', async ({ page, request }) => {
  const register = await request.post(base + '/api/auth/register', { data: { name: 'Radio Listener', email: 'radio@example.test', password: 'violet willow copper' } });
  expect(register.status()).toBe(201);
  const { token, user } = await register.json();
  const auth = { Authorization: 'Bearer ' + token };
  const created = await request.post(base + '/api/teams/personal', { headers: auth, data: {} });
  expect(created.status()).toBe(201);
  const { team } = await created.json();
  execFileSync(process.execPath, ['src/plan-operator.js', 'personal', String(user.id), 'personal'], { cwd, env, stdio: 'pipe' });
  const headers = { ...auth, 'X-Team': String(team.id) };
  const task = await (await request.post(base + '/api/tasks', { headers, data: { title: 'Write the quarterly letter' } })).json();
  await page.addInitScript(({ token, user, team, version }) => {
    localStorage.setItem('qc.token', token);
    localStorage.setItem('qc.team', String(team.id));
    localStorage.setItem('qc.welcomed.' + user.id, '1');
    localStorage.setItem('qc.seenVersion.' + user.id, version);
    localStorage.setItem('qc.launchDone.' + team.id, '1');
  }, { token, user, team, version });
  // Every track ships with Agram: watch the requests for them, and make one fail as if its file were damaged
  const loaded = [];
  await page.route('**/audio/lofi/**', (route) => {
    const url = route.request().url();
    loaded.push(url);
    if (url.endsWith('/audio/lofi/golden-hour.mp3')) return route.abort('connectionrefused');
    return route.continue();
  });
  await page.route('https://purrplecat-audio.pages.dev/**', (route) => { loaded.push('OUTSIDE ' + route.request().url()); return route.abort(); });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && /Content Security Policy/i.test(m.text())) errors.push(m.text()); });

  // By class rather than by name, so the same steps work once the interface is in Spanish
  const openFocus = async () => {
    await page.goto(base + '/app?task=' + task.id);
    await page.locator('.focus-btn').click();
    const focus = page.locator('.fm[role="dialog"]');
    await expect(focus).toBeVisible();
    return focus.locator('.fm-music');
  };
  let radio = await openFocus();
  const audio = radio.locator('audio');
  const toggle = radio.getByRole('button', { name: 'All tracks' });
  await expect(radio.getByText('Cloud Watching', { exact: true })).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');

  const picker = radio.getByRole('region', { name: 'Choose a track' });
  const rows = picker.getByRole('listitem');
  const total = await rows.count();
  expect(total).toBeGreaterThanOrEqual(30);
  await expect(picker.getByText(`${total} tracks`, { exact: true })).toBeVisible();
  await expect(picker.getByRole('button', { name: /Cloud Watching/ })).toHaveAttribute('aria-current', 'true');

  // Rows are easy to tap on a phone, and nothing spills sideways
  const sizes = await picker.evaluate((el) => ({
    scroll: el.scrollWidth, client: el.clientWidth, right: el.getBoundingClientRect().right,
    rows: [...el.querySelectorAll('.fm-tracklist button')].slice(0, 5).map((b) => b.getBoundingClientRect().height),
  }));
  expect(sizes.scroll).toBeLessThanOrEqual(sizes.client + 1);
  expect(sizes.right).toBeLessThanOrEqual(391);
  for (const h of sizes.rows) expect(h).toBeGreaterThanOrEqual(44);

  // A mood narrows the list
  const night = picker.getByRole('button', { name: 'Night', exact: true });
  await night.click();
  await expect(night).toHaveAttribute('aria-pressed', 'true');
  const nightCount = await rows.count();
  expect(nightCount).toBeGreaterThan(3);
  expect(nightCount).toBeLessThan(total);
  await expect(picker.getByText(`${nightCount} tracks`, { exact: true })).toBeVisible();

  // Choosing a track plays it straight away
  await picker.getByRole('button', { name: /Rainy Streets/ }).click();
  await expect(radio.locator('.fm-music-copy b')).toHaveText('Rainy Streets');
  await expect(radio.getByRole('button', { name: 'Pause focus music' })).toBeVisible();
  await expect.poll(() => audio.evaluate((el) => el.currentTime)).toBeGreaterThan(0);
  expect(await audio.evaluate((el) => el.currentSrc)).toContain('/audio/lofi/rainy-streets.mp3');
  expect(loaded.some((u) => u.endsWith('/audio/lofi/rainy-streets.mp3'))).toBe(true);
  await expect(picker.getByRole('button', { name: /Rainy Streets/ })).toHaveAttribute('aria-current', 'true');

  // The usual controls still work and the list follows them
  await radio.getByRole('button', { name: 'Next track', exact: true }).click();
  await expect(radio.locator('.fm-music-copy b')).toHaveText('The Midnight Diner');
  await expect(picker.getByRole('button', { name: /The Midnight Diner/ })).toHaveAttribute('aria-current', 'true');
  await expect.poll(() => audio.evaluate((el) => el.currentSrc)).toContain('/audio/lofi/the-midnight-diner.mp3');
  // While a track plays, the next one is already loading
  await expect.poll(() => loaded.some((u) => u.endsWith('/audio/lofi/night-owls.mp3'))).toBe(true);

  // A track that can't be loaded is skipped, and the radio keeps playing
  await picker.getByRole('button', { name: 'Bright', exact: true }).click();
  await picker.getByRole('button', { name: /Golden Hour/ }).click();
  await expect(radio.locator('.fm-music-copy b')).toHaveText('Earl Grey');
  await expect(radio.getByText('That track couldn’t load, so another one is playing.', { exact: true })).toBeVisible();
  await expect(radio.getByRole('button', { name: 'Pause focus music' })).toBeVisible();
  await expect.poll(() => audio.evaluate((el) => el.currentTime)).toBeGreaterThan(0);
  await expect(radio.getByText(/couldn’t play/)).toHaveCount(0);
  await radio.getByRole('button', { name: 'Pause focus music' }).click();
  expect(await audio.evaluate((el) => el.paused)).toBe(true);

  // Esc closes the list and leaves Focus mode open
  await picker.locator('[aria-current="true"]').focus();
  await page.keyboard.press('Escape');
  await expect(picker).toBeHidden();
  await expect(page.locator('.fm[role="dialog"]')).toBeVisible();
  await expect(toggle).toBeFocused();

  // The last track is remembered next time
  await page.locator('.fm[role="dialog"]').getByRole('button', { name: /Exit/ }).click();
  radio = await openFocus();
  await expect(radio.locator('.fm-music-copy b')).toHaveText('Earl Grey');
  await expect(radio.getByRole('button', { name: 'Play focus music' })).toBeVisible();

  // The list speaks the chosen language
  await page.evaluate(() => localStorage.setItem('qc.lang', 'es'));
  radio = await openFocus();
  await radio.locator('.fm-list-toggle').click();
  await expect(radio.getByText('Elige una pista', { exact: true })).toBeVisible();
  await expect(radio.getByText(`${total} pistas`, { exact: true })).toBeVisible();
  await expect(radio.getByRole('button', { name: 'Noche', exact: true })).toBeVisible();
  expect(errors).toEqual([]);
  // Nothing is fetched from outside Agram
  expect(loaded.filter((u) => u.startsWith('OUTSIDE'))).toEqual([]);
});
