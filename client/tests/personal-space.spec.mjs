import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

const base = process.env.AGRAM_TEST_URL || 'http://127.0.0.1:4174';
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
test.use({ viewport: { width: 390, height: 834 }, hasTouch: true, isMobile: true });

test('create a private Personal space on a phone and switch between it and a team', async ({ page, request }) => {
  const register = await request.post(base + '/api/auth/register', { data: {
    name: 'Mobile Owner', email: 'personal-' + randomUUID() + '@test.invalid', password: 'silver kite orange',
  } });
  expect(register.status()).toBe(201);
  const { token, user } = await register.json();
  await page.addInitScript(({ token, id, version }) => {
    localStorage.setItem('qc.token', token);
    localStorage.setItem('qc.welcomed.' + id, '1');
    localStorage.setItem('qc.seenVersion.' + id, version);
  }, { token, id: user.id, version });
  await page.goto(base + '/app');
  const create = page.getByRole('button', { name: /Create my Personal space/ });
  await expect(create).toBeVisible();
  expect(await create.evaluate(el => el.getBoundingClientRect().right)).toBeLessThanOrEqual(390);
  await create.click();
  const switcher = page.getByRole('button', { name: /Private workspace Personal space/ });
  await expect(switcher).toBeVisible();
  const response = await request.post(base + '/api/teams', { headers: { Authorization: 'Bearer ' + token }, data: { name: 'Design studio' } });
  expect(response.status()).toBe(201);
  await page.reload();
  await switcher.click();
  await page.getByRole('button', { name: 'Design studio' }).click();
  const work = page.getByRole('button', { name: /Workspace Design studio/ });
  await expect(work).toBeVisible();
  await work.click();
  await page.getByRole('button', { name: 'Personal space · Private' }).click();
  await expect(switcher).toBeVisible();
});
