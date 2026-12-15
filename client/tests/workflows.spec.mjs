import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

// Workflows: start from an idea, read it back in plain words, see an example run, turn it on, and watch it work.
const base = 'http://127.0.0.1:4174';
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const stamp = Date.now();

test('an admin turns on an idea, reads it in plain words, and it runs; a teammate fills in a form', async ({ page, request, browser }) => {
  const reg = async (name, extra = {}) => {
    const r = await request.post(base + '/api/auth/register', { data: { name, email: `${name.split(' ')[0].toLowerCase()}-${stamp}@flows-test.invalid`, password: 'silver kite orange', ...extra } });
    expect(r.status()).toBe(201);
    return r.json();
  };
  const asha = await reg('Asha Rao');
  const auth = { Authorization: 'Bearer ' + asha.token };
  const { team } = await (await request.post(base + '/api/teams', { headers: auth, data: { name: 'Kite Labs', timezone: 'UTC' } })).json();
  const headers = { ...auth, 'X-Team': String(team.id) };
  const boot = await (await request.get(base + '/api/bootstrap', { headers })).json();
  const ravi = await reg('Ravi Menon', { invite_code: boot.team.invite_code });
  const signIn = async (p, who) => p.addInitScript(({ token, id, me, version }) => {
    localStorage.setItem('qc.token', token); localStorage.setItem('qc.team', String(id));
    localStorage.setItem('qc.welcomed.' + me, '1'); localStorage.setItem('qc.launchDone.' + id, '1'); localStorage.setItem('qc.seenVersion.' + me, version);
  }, { token: who.token, id: team.id, me: who.user.id, version });

  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1400, height: 950 });
  await signIn(page, asha);
  await page.goto(base + '/app');
  await page.getByRole('button', { name: /^Workflows/ }).first().click();
  await expect(page.getByRole('heading', { name: 'Let Agram do the routine steps' })).toBeVisible();

  // An idea opens filled in; the right-hand side reads it back and shows an example run
  await page.getByRole('button', { name: /Celebrate finished work/ }).click();
  const words = page.getByRole('complementary', { name: 'In plain words' });
  await expect(words).toContainText('When a task moves to Done, Agram will:');
  await expect(words).toContainText('Post a message in Everyone');
  await expect(words).toContainText('Ready to go');
  await expect(words.locator('.wf-try-steps')).toContainText('Post in Everyone: “🎉 Asha Rao just finished');

  // Clearing the message shows exactly what's missing, and the switch-on button waits for it
  const message = page.getByRole('textbox', { name: 'Message' });
  await message.fill('');
  await expect(words).toContainText('Step 1: write the message.');
  await expect(page.getByRole('button', { name: 'Save and turn on' })).toBeDisabled();
  // Fill-ins insert where the cursor is
  await message.fill('Well done ');
  await page.getByRole('group', { name: 'Fill-ins for Message' }).getByRole('button', { name: 'Who did it' }).click();
  await expect(message).toHaveValue('Well done {person}');
  // The fill-in puts the cursor after itself on the next frame; wait for that before typing over it
  await expect(message).toBeFocused();
  await message.fill('🎉 {person} finished “{task}”');
  await page.getByRole('button', { name: 'Save and turn on' }).click();
  await expect(page.getByText('Saved and turned on')).toBeVisible();
  await page.getByRole('button', { name: 'All workflows' }).click();
  const card = page.locator('.wf-card', { hasText: 'Celebrate finished work' });
  await expect(card.getByRole('switch')).toHaveAttribute('aria-checked', 'true');
  await expect(card).toContainText('When a task moves to Done');

  // It works: Ravi finishes a task and the chat celebrates
  const raviHeaders = { Authorization: 'Bearer ' + ravi.token, 'X-Team': String(team.id) };
  const task = await (await request.post(base + '/api/tasks', { headers: raviHeaders, data: { title: 'Print the flyers' } })).json();
  await request.patch(`${base}/api/tasks/${task.id}`, { headers: raviHeaders, data: { status: 'done' } });
  const everyone = (await (await request.get(base + '/api/conversations', { headers })).json()).find((c) => c.kind === 'team').id;
  await expect.poll(async () => (await (await request.get(`${base}/api/conversations/${everyone}/messages`, { headers })).json()).map((m) => m.body)).toContain('🎉 Ravi Menon finished “Print the flyers”');
  await card.getByRole('button', { name: 'History' }).click();
  await expect(page.getByRole('dialog')).toContainText('Posted in Everyone');
  await page.keyboard.press('Escape');

  // A request form: Ravi fills it in on a phone, and a task appears for Asha
  await page.getByRole('button', { name: /Request form/ }).click();
  await page.getByRole('button', { name: 'Save and turn on' }).click();
  await expect(page.locator('.wf-bar .wf-state')).toHaveText('On');
  const wf = (await (await request.get(base + '/api/workflows', { headers })).json()).workflows.find((w) => w.name === 'Request form');
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const p2 = await phone.newPage();
  await signIn(p2, ravi);
  await p2.goto(`${base}/app?form=${wf.id}`);
  await expect(p2.getByRole('heading', { name: 'Ask for help' })).toBeVisible();
  await p2.getByLabel(/What do you need/).fill('New laptop charger');
  await p2.getByLabel(/How urgent is it/).selectOption('Today');
  await p2.getByRole('button', { name: 'Send' }).click();
  await expect(p2.getByRole('heading', { name: 'Thanks, it’s sent' })).toBeVisible();
  await expect.poll(async () => (await (await request.get(base + '/api/tasks', { headers })).json()).map((t) => t.title)).toContain('New laptop charger');
  await phone.close();
  expect(errors).toEqual([]);
});
