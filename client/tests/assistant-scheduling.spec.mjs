import { expect, test } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const dir = mkdtempSync(join(tmpdir(), 'agram-assistant-ui-'));
const port = 30800 + Math.floor(Math.random() * 800);
const base = 'http://127.0.0.1:' + port;
const cwd = fileURLToPath(new URL('../../server/', import.meta.url));
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
let app;
test.beforeAll(async () => {
  app = spawn(process.execPath, ['src/index.js'], { cwd, stdio: ['ignore', 'ignore', 'inherit'], env: {
    ...process.env, PORT: String(port), QC_DATA_DIR: dir, QC_EARLY_ACCESS_PLAN_SELECTION: 'off',
    QC_VERIFY_EMAIL: 'off', QC_PUSH: 'off', QC_DIGEST: 'off', QC_BACKUPS: 'off',
  } });
  await expect.poll(() => fetch(base + '/api/health').then(r => r.ok).catch(() => false)).toBe(true);
});
test.afterAll(async () => {
  if (app?.pid && app.exitCode === null && app.signalCode === null) await new Promise(r => { app.once('exit', r); app.kill(); });
  rmSync(dir, { recursive: true, force: true });
});

for (const width of [1280, 360]) test('assistant previews and edits an event before one confirmed write at ' + width, async ({ page, request }) => {
  await page.setViewportSize({ width, height: 800 });
  const register = async (name, email) => {
    const r = await request.post(base + '/api/auth/register', { data: { name, email, password: 'lilac orange willow lantern' } });
    expect(r.status()).toBe(201);
    return r.json();
  };
  const owner = await register('Voice browser owner', 'owner' + width + '@example.test');
  const guest = await register('Kavita Joshi', 'guest' + width + '@example.test');
  const bearer = (token) => ({ Authorization: 'Bearer ' + token });
  const { team } = await (await request.post(base + '/api/teams', { headers: bearer(owner.token), data: { name: 'Voice browser team' } })).json();
  const headers = { ...bearer(owner.token), 'X-Team': String(team.id) };
  const { team: invite } = await (await request.get(base + '/api/bootstrap', { headers })).json();
  expect((await request.post(base + '/api/teams/join', { headers: bearer(guest.token), data: { code: invite.invite_code } })).ok()).toBe(true);
  await page.addInitScript(({ owner, team, version }) => {
    localStorage.setItem('qc.token', owner.token);
    localStorage.setItem('qc.team', String(team.id));
    localStorage.setItem('qc.welcomed.' + owner.user.id, '1');
    localStorage.setItem('qc.seenVersion.' + owner.user.id, version);
    localStorage.setItem('qc.launchDone.' + team.id, '1');
    localStorage.setItem('qc.assistant', JSON.stringify({ voice: false, speak: false }));
  }, { owner, team, version });
  const writes = [];
  page.on('request', r => { if (r.method() === 'POST' && new URL(r.url()).pathname === '/api/events') writes.push(r.postDataJSON()); });
  await page.goto(base + '/app');
  const dialog = page.getByRole('dialog', { name: 'Agram assistant' });
  await expect(async () => {
    if (!(await dialog.isVisible())) await page.keyboard.press('Control+Shift+A');
    await expect(dialog).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 12000 });
  const ask = async (s) => { const input = dialog.getByRole('textbox', { name: 'Ask Agram' }); await input.fill(s); await input.press('Enter'); };
  await ask('Kal shaam 4:30 baje design review schedule karo');
  await expect(dialog.getByRole('group', { name: 'Event draft' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel draft' }).click();
  await expect(dialog.getByText('Okay, cancelled.')).toBeVisible();
  await ask('Schedule a design review with Kavita tomorrow at 4:30 p.m.');
  await expect(dialog.getByText(/Invite: Kavita Joshi/)).toBeVisible();
  await ask('yes, but move it to 5 pm');
  await expect(dialog.getByText(/tomorrow at 5 pm to 6 pm.*Invite: Kavita Joshi/i)).toBeVisible();
  expect(writes).toHaveLength(0);
  await dialog.getByRole('button', { name: 'Confirm event' }).click();
  await expect(dialog.getByRole('button', { name: 'Open event' })).toBeVisible();
  expect(writes).toHaveLength(1);
  expect(writes[0].title).toBe('Design review with Kavita');
  expect(writes[0].starts_at).toMatch(/T17:00$/);
  // Confirm again must not replay the write.
  await ask('confirm');
  await expect(dialog.getByText(/Sorry, I didn/)).toBeVisible();
  expect(writes).toHaveLength(1);
  const day = writes[0].starts_at.slice(0, 10);
  const events = await (await request.get(base + '/api/events?from=' + day + 'T00:00&to=' + day + 'T23:59', { headers })).json();
  expect(events).toHaveLength(1);
  expect(events[0].attendee_ids).toEqual(writes[0].attendee_ids);
  expect(events[0].attendee_ids).toHaveLength(1);
});
