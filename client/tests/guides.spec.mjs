import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

// Guides: short walk-throughs of workflows, shared chats, the admin rules and working across teams.
// They open from Help, from a "How it works" button on each screen, and from a one-time tip the first time
// someone visits; they can be stepped through with buttons, dots or arrow keys, and "Show me" points at the real thing.
const base = 'http://127.0.0.1:4174';
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const stamp = Date.now();
let runs = 0;

async function setup(request) {
  const run = ++runs; // each test registers its own people
  const reg = async (name, extra = {}) => {
    const r = await request.post(base + '/api/auth/register', { data: { name, email: `${name.split(' ')[0].toLowerCase()}-${stamp}-${run}@guides-test.invalid`, password: 'silver kite orange', ...extra } });
    expect(r.status()).toBe(201);
    return r.json();
  };
  const admin = await reg('Nila Iyer');
  const auth = { Authorization: 'Bearer ' + admin.token };
  const { team } = await (await request.post(base + '/api/teams', { headers: auth, data: { name: 'Lantern Works', timezone: 'UTC' } })).json();
  const boot = await (await request.get(base + '/api/bootstrap', { headers: { ...auth, 'X-Team': String(team.id) } })).json();
  const member = await reg('Omar Haddad', { invite_code: boot.team.invite_code });
  return { team, admin, member };
}

const signIn = (page, team, who, lang) => page.addInitScript(({ token, id, me, version, lang }) => {
  localStorage.setItem('qc.token', token); localStorage.setItem('qc.team', String(id));
  localStorage.setItem('qc.welcomed.' + me, '1'); localStorage.setItem('qc.launchDone.' + id, '1'); localStorage.setItem('qc.seenVersion.' + me, version);
  if (lang) localStorage.setItem('qc.lang', lang);
}, { token: who.token, id: team.id, me: who.user.id, version, lang });

test('an admin finds every guide in Help, steps through one, and "Show me" points at the real screen', async ({ page, request }) => {
  const { team, admin } = await setup(request);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1400, height: 950 });
  await signIn(page, team, admin);
  await page.goto(base + '/app');

  await page.locator('.help-btn').click();
  const library = page.locator('.hiw-library');
  await expect(library).toBeVisible();
  await expect(library.locator('[data-guide-tile]')).toHaveCount(4);
  await expect(library.locator('[data-guide-tile="rules"]')).toContainText('For admins');
  await expect(library.locator('[data-guide-tile="workflows"]')).toContainText('6 steps');

  await library.locator('[data-guide-tile="workflows"]').click();
  const guide = page.getByRole('dialog', { name: 'Workflows, step by step' });
  await expect(guide).toBeVisible();
  await expect(guide.locator('.hiw-count')).toHaveText('1 of 6');
  await expect(guide.getByRole('heading', { name: 'A small rule that runs itself' })).toBeVisible();
  await expect(guide.getByRole('button', { name: 'Back' })).toHaveCount(0);

  // Next, the arrow keys and the dots all move through the cards
  await guide.getByRole('button', { name: 'Next' }).click();
  await expect(guide.getByRole('heading', { name: 'When: what starts it' })).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(guide.getByRole('heading', { name: 'Check: only when it matches' })).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await expect(guide.locator('.hiw-count')).toHaveText('2 of 6');
  await guide.getByRole('button', { name: '4 of 6: Do: the steps, in order' }).click();
  await expect(guide.getByRole('button', { name: '4 of 6: Do: the steps, in order' })).toHaveAttribute('aria-current', 'step');
  await expect(guide).toContainText('Fill-ins like {task} and {person} become the real task and name.');
  await guide.getByRole('button', { name: '6 of 6: Who can do what' }).click();
  await expect(guide.getByRole('button', { name: 'Done' })).toBeVisible();
  await guide.getByRole('button', { name: 'Back' }).click();
  await expect(guide.locator('.hiw-count')).toHaveText('5 of 6');

  // "Show me" closes the guide, opens Workflows and points at the part it explained
  await guide.getByRole('button', { name: 'Show me' }).click();
  await expect(guide).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Let Agram do the routine steps' })).toBeVisible();
  await expect(page.locator('.wf-how.hiw-glow')).toBeVisible();
  // Opening the guide counts as seen, so the first-visit tip stays away
  await expect(page.locator('[data-guide-nudge="workflows"]')).toHaveCount(0);

  // The admin rules guide opens from the rules tab, and Escape closes it
  await page.getByRole('button', { name: /^Shared chats/ }).first().click();
  await page.locator('.sc-tabs').getByRole('tab', { name: /rules/ }).click();
  await page.locator('.sc-admin [data-guide-open="rules"]').click();
  const rules = page.getByRole('dialog', { name: 'Shared chat rules for admins' });
  await expect(rules.getByRole('heading', { name: 'Your team’s rules' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(rules).toBeHidden();

  // Small "?" buttons beside the hard parts open the guide at the card that explains them,
  // on top of what the person is doing, and Escape closes only the guide
  await page.locator('.sc-admin [data-guide-hint="rules:2"]').click();
  await expect(rules.getByRole('heading', { name: 'Trusted, Ask or Blocked' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(rules).toBeHidden();
  await page.locator('.sc-tabs').getByRole('tab', { name: 'Chats', exact: true }).click();
  await page.getByRole('button', { name: 'Start a shared chat' }).first().click();
  const start = page.getByRole('dialog', { name: 'Start a shared chat' });
  await start.locator('[data-guide-hint="shared:1"]').click();
  const shared = page.getByRole('dialog', { name: 'Chats with other organisations' });
  await expect(shared.getByRole('heading', { name: 'Invite by email' })).toBeVisible();
  await expect(shared.locator('.hiw-count')).toHaveText('2 of 6');
  await page.keyboard.press('Escape');
  await expect(shared).toBeHidden();
  await expect(start).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(start).toBeHidden();

  await page.getByRole('button', { name: /^Workflows/ }).first().click();
  await page.getByRole('button', { name: 'Start from scratch' }).click();
  await page.locator('[data-guide-hint="workflows:1"]').first().click();
  const wf = page.getByRole('dialog', { name: 'Workflows, step by step' });
  await expect(wf.getByRole('heading', { name: 'When: what starts it' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(wf).toBeHidden();
  expect(errors).toEqual([]);
});

test('a teammate gets a one-time tip on each screen, can wave it away, and can always reopen the guide', async ({ page, request }) => {
  const { team, member } = await setup(request);
  await page.setViewportSize({ width: 1400, height: 950 });
  await signIn(page, team, member);
  await page.goto(base + '/app');

  // Help shows the guides for everyone, without the admin one
  await page.locator('.help-btn').click();
  await expect(page.locator('.hiw-library [data-guide-tile]')).toHaveCount(3);
  await expect(page.locator('[data-guide-tile="rules"]')).toHaveCount(0);
  await page.keyboard.press('Escape');

  // Workflows: the tip shows once; "Not now" puts it away for good
  await page.getByRole('button', { name: /^Workflows/ }).first().click();
  const tip = page.locator('[data-guide-nudge="workflows"]');
  await expect(tip).toContainText('New to workflows? A one-minute guide shows how they work.');
  await tip.getByRole('button', { name: 'Not now' }).click();
  await expect(tip).toHaveCount(0);
  await page.reload();
  await page.getByRole('button', { name: /^Workflows/ }).first().click();
  await expect(page.getByRole('heading', { name: 'Let Agram do the routine steps' })).toBeVisible();
  await expect(page.locator('[data-guide-nudge="workflows"]')).toHaveCount(0);
  await page.locator('[data-guide-open="workflows"]').click();
  await expect(page.getByRole('dialog', { name: 'Workflows, step by step' })).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).first().click();

  // Shared chats: "Take the guide" from the tip walks to the end and finishes
  await page.getByRole('button', { name: /^Shared chats/ }).first().click();
  const sharedTip = page.locator('[data-guide-nudge="shared"]');
  await expect(sharedTip).toBeVisible();
  await sharedTip.getByRole('button', { name: 'Take the guide' }).click();
  const shared = page.getByRole('dialog', { name: 'Chats with other organisations' });
  await expect(shared.getByRole('heading', { name: 'One chat, more than one organisation' })).toBeVisible();
  for (let n = 0; n < 5; n++) await shared.getByRole('button', { name: 'Next' }).click();
  await expect(shared.getByRole('heading', { name: 'Leaving and coming back' })).toBeVisible();
  await shared.getByRole('button', { name: 'Done' }).click();
  await expect(shared).toBeHidden();
  await expect(sharedTip).toHaveCount(0);
  // The small button at the top of the list still opens it
  await page.getByRole('button', { name: 'How it works: Chats with other organisations' }).click();
  await expect(shared).toBeVisible();
});

test('guides read in the person’s own language', async ({ page, request }) => {
  const { team, admin } = await setup(request);
  await page.setViewportSize({ width: 1400, height: 950 });
  await signIn(page, team, admin, 'es');
  await page.goto(base + '/app');
  await page.locator('.help-btn').click();
  await expect(page.locator('.hiw-library h4')).toHaveText('Guías');
  await page.locator('[data-guide-tile="workflows"]').click();
  const guide = page.getByRole('dialog', { name: 'Flujos de trabajo, paso a paso' });
  await expect(guide.getByRole('heading', { name: 'Una pequeña regla que funciona sola' })).toBeVisible();
  await expect(guide.locator('.hiw-count')).toHaveText('1 de 6');
  await expect(guide.getByRole('button', { name: 'Siguiente' })).toBeVisible();
});
