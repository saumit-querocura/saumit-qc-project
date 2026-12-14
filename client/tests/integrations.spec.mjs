import { test, expect } from '@playwright/test';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

const base = process.env.QC_BASE || 'http://127.0.0.1:4174';
const version = JSON.parse(readFileSync(new URL('../package.json', import.meta.url))).version;

async function signIn(page, request) {
  const r = await request.post(base + '/api/auth/register', { data: { name: 'Asha Rao', email: `int-${randomUUID()}@test.invalid`, password: 'silver kite orange' } });
  expect(r.status()).toBe(201);
  const { token, user } = await r.json();
  const { team } = await (await request.post(base + '/api/teams', { headers: { Authorization: 'Bearer ' + token }, data: { name: 'Kite Labs', timezone: 'Asia/Kolkata' } })).json();
  await page.addInitScript(({ token, id, me, version }) => {
    localStorage.setItem('qc.token', token); localStorage.setItem('qc.team', String(id));
    localStorage.setItem('qc.welcomed.' + me, '1'); localStorage.setItem('qc.launchDone.' + id, '1');
    localStorage.setItem('qc.seenVersion.' + me, version); localStorage.setItem('qc.settings.tab', 'integrations');
  }, { token, id: team.id, me: user.id, version });
  return { token, team };
}

test('Settings → Integrations & AI shows the MCP address, creates a token once, and a calendar link', async ({ page, request }) => {
  await signIn(page, request);
  await page.goto(base + '/app');
  await page.getByRole('button', { name: 'Settings' }).first().click();
  await page.getByRole('button', { name: 'Integrations & AI' }).click();
  await expect(page.getByRole('heading', { name: 'Connect your AI assistant' })).toBeVisible();
  await expect(page.locator('.int-hero code').first()).toHaveText(/\/mcp$/);
  await page.getByRole('tab', { name: 'Claude Code' }).click();
  await expect(page.getByText('claude mcp add --transport http agram')).toBeVisible();
  await page.getByPlaceholder('e.g. Reporting script').fill('Reporting script');
  await page.getByRole('button', { name: 'Create token' }).click();
  await expect(page.locator('.int-once code')).toHaveText(/^agram_pat_/);
  await expect(page.getByText('Read only · ends in')).toBeVisible();
  await page.getByRole('button', { name: 'Get calendar link' }).click();
  await expect(page.getByRole('link', { name: 'Add to Google Calendar' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});

test('an AI app asking to connect gets a clear approval screen and returns with a code', async ({ page, request }) => {
  await signIn(page, request);
  const client = await (await request.post(base + '/oauth/register', { data: { client_name: 'Claude', redirect_uris: ['https://claude.ai/api/mcp/auth_callback'] } })).json();
  const challenge = createHash('sha256').update('v'.repeat(50)).digest('base64url');
  const r = await request.get(`${base}/oauth/authorize?response_type=code&client_id=${client.client_id}&redirect_uri=${encodeURIComponent('https://claude.ai/api/mcp/auth_callback')}&code_challenge=${challenge}&code_challenge_method=S256&scope=read%20write&state=s1`, { maxRedirects: 0 });
  expect(r.status()).toBe(302);
  await page.route('https://claude.ai/**', (route) => route.fulfill({ status: 200, body: 'ok' }));
  await page.goto(base + r.headers().location);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Claude wants to use your Agram');
  await expect(page.getByText('It can never see your password')).toBeVisible();
  await page.getByRole('radio', { name: /Only read/ }).check();
  await page.getByRole('button', { name: 'Allow', exact: true }).click();
  await page.waitForURL(/claude\.ai\/api\/mcp\/auth_callback\?code=.+state=s1/);
});
