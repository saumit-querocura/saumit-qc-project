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
    localStorage.setItem('qc.seenVersion.' + me, version);
  }, { token, id: team.id, me: user.id, version });
  return { token, team };
}

test('Integrations & AI: Home invites people in, the gallery sets up a token, GitHub and a calendar link in place', async ({ page, request }) => {
  await signIn(page, request);
  await page.goto(base + '/app');
  await expect(page.getByRole('heading', { name: 'Bring your AI into Agram' })).toBeVisible();
  await page.getByRole('button', { name: 'Connect in a minute' }).click();
  await expect(page.getByRole('heading', { name: /Your AI, working/ })).toBeVisible();
  await expect(page.locator('.int-hero-url code')).toHaveText(/\/mcp$/);
  // Every connector has a logo (a brand mark or Agram's own glyph), never just letters
  const cards = await page.locator('.int-grid .int-connector').count();
  expect(cards).toBeGreaterThan(30);
  await expect(page.locator('.int-grid .int-connector .conn-logo svg')).toHaveCount(cards);
  await expect(page.locator('.int-grid .conn-logo b')).toHaveCount(0);
  await page.getByRole('button', { name: /^Claude Code: / }).click();
  await expect(page.getByText('claude mcp add --transport http agram')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: 'Developers' }).click();
  await page.getByRole('button', { name: /^Agram API: / }).click();
  await page.getByPlaceholder('e.g. Reporting script').fill('Reporting script');
  await page.getByRole('button', { name: 'Create token' }).click();
  await expect(page.locator('.int-once code').first()).toHaveText(/^agram_pat_/);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: /^Agram API: 1 token/ })).toBeVisible();
  await page.getByRole('tab', { name: 'Code & alerts' }).click();
  await page.getByRole('button', { name: /^GitHub: / }).click();
  await page.getByRole('button', { name: 'Create address' }).click();
  await expect(page.locator('.int-once code').first()).toHaveText(/\/hooks\/agram_hook_/);
  await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: 'Calendars' }).click();
  await page.getByRole('button', { name: /^Google Calendar: / }).click();
  await page.getByRole('button', { name: 'Get my calendar link' }).click();
  await expect(page.getByRole('link', { name: 'Add to Google Calendar' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading', { name: 'Connected' })).toBeVisible();
  await expect(page.locator('.int-manage li')).toHaveCount(3);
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
  // Claude returns to claude.ai, so its own logo is shown beside Agram's
  await expect(page.locator('.authorize-marks .conn-logo')).toHaveAttribute('data-look', 'claude');
  await page.getByRole('radio', { name: /Only read/ }).check();
  await page.getByRole('button', { name: 'Allow', exact: true }).click();
  await page.waitForURL(/claude\.ai\/api\/mcp\/auth_callback\?code=.+state=s1/);
});

test('an app that only calls itself Claude gets the plain MCP mark, not Claude’s logo', async ({ page, request }) => {
  await signIn(page, request);
  const back = 'https://imposter.example/callback';
  const client = await (await request.post(base + '/oauth/register', { data: { client_name: 'Claude', redirect_uris: [back] } })).json();
  const challenge = createHash('sha256').update('w'.repeat(50)).digest('base64url');
  const r = await request.get(`${base}/oauth/authorize?response_type=code&client_id=${client.client_id}&redirect_uri=${encodeURIComponent(back)}&code_challenge=${challenge}&code_challenge_method=S256&scope=read&state=s2`, { maxRedirects: 0 });
  expect(r.status()).toBe(302);
  await page.goto(base + r.headers().location);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Claude wants to use your Agram');
  await expect(page.locator('.authorize-marks .conn-logo')).toHaveAttribute('data-look', 'modelcontextprotocol');
});

test('moving between sections plays one short transition and leaves the page as it was', async ({ page, request }) => {
  await signIn(page, request);
  await page.addInitScript(() => {
    window.__agramSectionMotion = true;
    window.__sectionSeen = [];
    new MutationObserver(() => {
      if (document.documentElement?.hasAttribute('data-section-vt')) window.__sectionSeen.push(document.documentElement.dataset.sectionDir);
    }).observe(document, { attributes: true, subtree: true, attributeFilter: ['data-section-vt'] });
  });
  await page.goto(base + '/app');
  await expect(page.getByRole('heading', { name: 'Bring your AI into Agram' })).toBeVisible();
  expect(await page.evaluate(() => typeof document.startViewTransition)).toBe('function');
  await page.getByRole('button', { name: 'Connect in a minute' }).click();
  await expect(page.getByRole('heading', { name: /Your AI, working/ })).toBeVisible();
  await expect(page.locator('html')).not.toHaveAttribute('data-section-vt', /.*/);
  await expect(page.locator('html')).toHaveAttribute('data-section-nav', 'vt');
  expect(await page.evaluate(() => window.__sectionSeen)).toContain('forward');
});

test('a new theme spreads out in a circle from the button that was pressed', async ({ page, request }) => {
  await signIn(page, request);
  await page.addInitScript(() => {
    window.__agramSectionMotion = true;
    window.__rippleSeen = [];
    new MutationObserver(() => {
      const root = document.documentElement;
      if (root?.hasAttribute('data-theme-ripple')) window.__rippleSeen.push([root.style.getPropertyValue('--ripple-x'), root.style.getPropertyValue('--ripple-y')]);
    }).observe(document, { attributes: true, subtree: true, attributeFilter: ['data-theme-ripple'] });
  });
  await page.goto(base + '/app');
  await expect(page.getByRole('heading', { name: 'Bring your AI into Agram' })).toBeVisible();
  const before = await page.evaluate(() => document.documentElement.dataset.theme);
  const toggle = page.getByTitle('Toggle theme');
  const box = await toggle.boundingBox();
  await toggle.click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', before === 'dark' ? 'light' : 'dark');
  await expect(page.locator('html')).not.toHaveAttribute('data-theme-ripple', /.*/);
  const seen = await page.evaluate(() => window.__rippleSeen);
  expect(seen.length).toBeGreaterThan(0);
  const [x, y] = seen[0].map((v) => parseFloat(v));
  expect(Math.abs(x - (box.x + box.width / 2))).toBeLessThan(box.width);
  expect(Math.abs(y - (box.y + box.height / 2))).toBeLessThan(box.height);
});

test('the task panel glows in the colours of the theme someone picked, and holds still for Less motion', async ({ page, request }) => {
  const { token, team } = await signIn(page, request);
  const headers = { Authorization: 'Bearer ' + token, 'X-Team': String(team.id) };
  const made = await request.post(base + '/api/tasks', { headers, data: { title: 'Print the launch flyers' } });
  expect(made.status()).toBe(201);
  const { id } = await made.json();
  await page.addInitScript(() => localStorage.setItem('qc.accent', 'coral'));
  await page.goto(`${base}/app?team=${team.id}&task=${id}`);
  const drawer = page.getByRole('dialog', { name: 'Task Print the launch flyers' });
  await expect(drawer).toBeVisible();
  const aurora = () => drawer.evaluate((el) => {
    const s = getComputedStyle(el, '::after');
    return { lead: getComputedStyle(el).getPropertyValue('--aurora-1').trim(), animation: s.animationName, image: s.backgroundImage };
  });
  let seen = await aurora();
  expect(seen.lead).toBe('#ef6a4c');
  expect(seen.animation).toContain('task-aurora-drift');
  expect(seen.image).toContain('radial-gradient');
  // Its title and header stay readable over the light
  await expect(drawer.locator('.title-row')).toBeVisible();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // The device change reaches the page as an event, so wait for it to land
  await expect(page.locator('html')).toHaveAttribute('data-reduce-motion', '');
  await expect.poll(async () => (await aurora()).animation).toBe('none');
  expect((await aurora()).image).toContain('radial-gradient');
});

test('a device set to reduce motion still gets the motion until Less motion is turned on in Settings', async ({ page, request }) => {
  const { token, team } = await signIn(page, request);
  const headers = { Authorization: 'Bearer ' + token, 'X-Team': String(team.id) };
  const { id } = await (await request.post(base + '/api/tasks', { headers, data: { title: 'Hang the launch banner' } })).json();
  // Real people: only the setting counts (test browsers otherwise follow the device, see motion-preference.js)
  await page.addInitScript(() => { window.__agramMotionFromSettingsOnly = true; });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`${base}/app?team=${team.id}&task=${id}`);
  const drawer = page.getByRole('dialog', { name: 'Task Hang the launch banner' });
  await expect(drawer).toBeVisible();
  await expect(page.locator('html')).not.toHaveAttribute('data-reduce-motion', /.*/);
  const drift = () => drawer.evaluate((el) => getComputedStyle(el, '::after').animationName);
  expect(await drift()).toContain('task-aurora-drift');
  expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(false);
  // Turning Less motion on stops it
  await page.evaluate(() => localStorage.setItem('qc.ease', JSON.stringify({ motion: true })));
  await page.goto(`${base}/app?team=${team.id}&task=${id}`); // the app tidies ?task= out of the address once it opens
  await expect(drawer).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-reduce-motion', '');
  expect(await drift()).toBe('none');
  expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true);
});

test('a pressed button answers with a ring of light, and panels glow where the pointer is', async ({ page, request }) => {
  await signIn(page, request);
  await page.addInitScript(() => { window.__agramUiTouch = true; });
  await page.goto(base + '/app');
  await page.locator('.sidebar-settings').click();
  const panel = page.locator('.workspace-shell .panel').first();
  await expect(panel).toBeVisible();
  // The glow follows the pointer over a plain panel
  const box = await panel.boundingBox();
  await page.mouse.move(box.x + 40, box.y + 30);
  await page.mouse.move(box.x + 60, box.y + 32);
  await expect(panel).toHaveAttribute('data-spot', '');
  await expect(panel).toHaveCSS('background-image', /radial-gradient/);
  // A press (held, then let go somewhere else so nothing is clicked) draws the ring from where it was pressed
  const btn = page.locator('.workspace-shell .main .btn:visible').first();
  const b = await btn.boundingBox();
  await page.mouse.move(b.x + 6, b.y + b.height / 2);
  await page.mouse.down();
  await expect(btn).toHaveAttribute('data-press', '');
  expect(await btn.evaluate((el) => getComputedStyle(el, '::after').animationName)).toBe('agram-press-ring');
  expect(await btn.evaluate((el) => parseFloat(el.style.getPropertyValue('--press-x')))).toBeLessThan(b.width / 2);
  await page.mouse.move(2, 2);
  await page.mouse.up();
  await expect(btn).not.toHaveAttribute('data-press', /.*/);
  // Less motion keeps the press still
  await page.evaluate(() => document.documentElement.setAttribute('data-reduce-motion', ''));
  await page.mouse.move(b.x + 6, b.y + b.height / 2);
  await page.mouse.down();
  await expect(btn).not.toHaveAttribute('data-press', /.*/);
  await page.mouse.move(2, 2);
  await page.mouse.up();
  // The premium finish: paper grain behind the pages, and panels resting with depth and a light top edge
  await expect(page.locator('.app.workspace-shell')).toHaveCSS('background-image', /svg/);
  await expect(page.locator('.workspace-shell .main .panel').first()).toHaveCSS('box-shadow', /inset/);
  // Once the page is scrolled, its top bar lifts off with a shadow
  const content = page.locator('.workspace-shell .main .view-enter > .content');
  const topbar = page.locator('.workspace-shell .main > .topbar');
  const resting = await topbar.evaluate((el) => getComputedStyle(el).boxShadow);
  await content.evaluate((el) => { el.scrollTop = 200; });
  await expect(content).toHaveAttribute('data-scrolled', '');
  await expect.poll(() => topbar.evaluate((el) => getComputedStyle(el).boxShadow)).not.toBe(resting);
});

test('a notebook page is a sheet of paper with room to write, and the paragraph being written is marked', async ({ page, request }) => {
  const { token, team } = await signIn(page, request);
  const headers = { Authorization: 'Bearer ' + token, 'X-Team': String(team.id) };
  const text = (t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] });
  const nb = await request.post(base + '/api/notebooks', { headers, data: {
    title: 'Field notes', visibility: 'team',
    first_page: { title: 'Site visit', content: { type: 'doc', content: [text('The first paragraph.'), text('The second paragraph.')] } },
  } });
  expect(nb.status()).toBe(201);
  const notebook = await nb.json();
  await page.goto(base + '/app');
  await expect(page.getByRole('heading', { name: 'Bring your AI into Agram' })).toBeVisible();
  await page.evaluate((route) => window.__setRoute(route), { view: 'notebooks', id: notebook.id, page: notebook.first_page_id });
  const sheet = page.locator('.notebook-desk .nb-page-view');
  await expect(page.locator('.tiptap')).toContainText('The second paragraph.');
  await expect(sheet).toHaveCSS('background-image', /svg/);
  await expect(sheet).toHaveCSS('box-shadow', /5px 6px 0px -1px/);
  expect(parseFloat(await page.locator('.nb-prose').evaluate((el) => getComputedStyle(el).lineHeight))).toBeGreaterThan(29);
  await page.locator('.nb-prose p', { hasText: 'The second paragraph.' }).click();
  await expect(page.locator('.nb-prose > p.has-focus')).toHaveText('The second paragraph.');
});

// Pictures of the main screens in light and dark, kept with the test results so the look can be reviewed
test('screen pictures for design review', async ({ page, request }) => {
  test.setTimeout(90_000);
  const { token, team } = await signIn(page, request);
  const headers = { Authorization: 'Bearer ' + token, 'X-Team': String(team.id) };
  for (const title of ['Print the launch flyers', 'Book the venue for Friday', 'Send the press kit to Meera', 'Review the onboarding copy']) {
    expect((await request.post(base + '/api/tasks', { headers, data: { title } })).status()).toBe(201);
  }
  const text = (t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] });
  const nb = await (await request.post(base + '/api/notebooks', { headers, data: {
    title: 'Field notes', visibility: 'team',
    first_page: { title: 'Site visit', content: { type: 'doc', content: [
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'What we saw' }] },
      text('The hall is bright in the morning and quiet after four. The stage needs a second power line.'),
      text('Parking fits about sixty cars. The caterer can use the side kitchen.'),
    ] } },
  } })).json();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(base + '/app');
  await expect(page.getByRole('heading', { name: 'Bring your AI into Agram' })).toBeVisible();
  const go = (route) => page.evaluate((r) => window.__setRoute(r), route);
  const routes = [['home', { view: 'home' }], ['board', { view: 'all' }], ['messages', { view: 'messages' }],
    ['notebook', { view: 'notebooks', id: nb.id, page: nb.first_page_id }], ['integrations', { view: 'integrations' }], ['settings', { view: 'settings' }]];
  for (const mode of ['light', 'dark']) {
    if (mode === 'dark') {
      await page.getByTitle('Toggle theme').click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    }
    for (const [name, route] of routes) {
      await go(route);
      await page.waitForTimeout(900);
      const shot = await page.screenshot({ path: test.info().outputPath(`${mode}-${name}.png`) });
      // A half-size copy in the job log, for reviewers who can read logs but not download artifacts
      const small = await page.evaluate(async (src) => {
        const img = new Image();
        img.src = src;
        await img.decode();
        const canvas = document.createElement('canvas');
        canvas.width = img.width / 2; canvas.height = img.height / 2;
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL('image/jpeg', 0.7).split(',')[1];
      }, `data:image/png;base64,${shot.toString('base64')}`);
      for (let i = 0; i < small.length; i += 8000) console.log(`AGRAM-SHOT ${mode}-${name} ${i / 8000} ${small.slice(i, i + 8000)}`);
      if (mode === 'light' && name === 'board') await expect(page.locator('.board .column-empty').first()).toHaveCSS('border-top-style', 'dashed');
      if (mode === 'light' && name === 'notebook' && await page.locator('.page-tip').count()) await expect(page.locator('.page-tip')).toHaveCSS('margin-top', '18px');
    }
  }
});

test('Team chats: connect a Slack channel in place; it gets readable messages and needs no secret', async ({ page, request }) => {
  await signIn(page, request);
  await page.goto(base + '/app');
  await page.getByRole('button', { name: 'Connect in a minute' }).click();
  await page.getByRole('tab', { name: 'Team chats' }).click();
  for (const name of ['Slack', 'Microsoft Teams', 'Discord', 'Google Chat', 'Mattermost', 'Rocket.Chat']) await expect(page.getByRole('button', { name: new RegExp(`^${name.replace('.', '\\.')}: `) })).toBeVisible();
  await page.getByRole('button', { name: /^Slack: / }).click();
  await expect(page.getByText('Incoming Webhooks', { exact: true })).toBeVisible();
  await expect(page.getByLabel('How it looks in Slack')).toContainText('Done: Send the April invoices');
  await page.getByLabel('Slack address').fill('https://hooks.slack.com/services/T000/B000/XXXXXXXX');
  await page.getByRole('button', { name: 'Connect Slack' }).click();
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Send test' })).toBeVisible();
  await expect(page.getByText('Signing secret')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('.int-manage li')).toHaveCount(1);
  await expect(page.locator('.int-manage li')).toContainText('Slack-style messages · All events');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});

test('Move to Agram: an Asana CSV and a Trello board come in with statuses, dates and labels', async ({ page, request }) => {
  const { token, team } = await signIn(page, request);
  await page.goto(base + '/app');
  await page.getByRole('button', { name: 'Connect in a minute' }).click();
  await page.getByRole('tab', { name: 'Move to Agram' }).click();
  await page.getByRole('button', { name: /^Asana: / }).click();
  const asana = 'Task ID,Created At,Completed At,Last Modified,Name,Section/Column,Assignee,Assignee Email,Start Date,Due Date,Tags,Notes,Projects,Parent task\n'
    + '1,2025-01-02,,2025-01-03,Write launch post,In Progress,,,2025-03-01,2025-03-15,"marketing,blog",Draft first,Launch,\n'
    + '2,2025-01-02,2025-01-09,2025-01-09,Pick a date,Done,,,,2025-02-01,,,Launch,\n';
  await page.getByLabel('Choose an export file').setInputFiles({ name: 'launch.csv', mimeType: 'text/csv', buffer: Buffer.from(asana) });
  await expect(page.getByRole('status').filter({ hasText: 'Recognised your Asana export' })).toContainText('2 tasks ready');
  await page.getByRole('button', { name: 'Import 2 tasks' }).click();
  await expect(page.getByText(/Imported 2 tasks/).first()).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /^Trello: / }).click();
  const board = { name: 'Offsite', lists: [{ id: 'l1', name: 'Doing' }], labels: [{ id: 'x', name: 'Events' }], members: [], checklists: [],
    cards: [{ name: 'Book venue', desc: 'Two options', idList: 'l1', idLabels: ['x'], due: '2025-03-10T06:30:00.000Z' }, { name: 'Old card', idList: 'l1', closed: true }] };
  await page.getByLabel('Choose an export file').setInputFiles({ name: 'board.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(board)) });
  await expect(page.getByRole('status').filter({ hasText: 'Recognised your Trello export' })).toContainText('1 task ready, 1 archived or empty left out');
  await page.getByRole('button', { name: 'Import 1 task' }).click();
  await expect(page.getByText(/Imported 1 task\b/).first()).toBeVisible();
  const tasks = await (await request.get(base + '/api/tasks', { headers: { Authorization: 'Bearer ' + token, 'X-Team': String(team.id) } })).json();
  const by = Object.fromEntries((tasks.tasks || tasks).map((t) => [t.title, t]));
  expect(by['Write launch post'].status).toBe('in_progress');
  expect(by['Write launch post'].due_date).toBe('2025-03-15');
  expect(by['Pick a date'].status).toBe('done');
  expect(by['Book venue'].status).toBe('in_progress');
  expect(by['Book venue'].due_date).toBe('2025-03-10');
  expect(by['Old card']).toBeUndefined();
});

test('your Google calendar shows in Agram’s calendar, only to you, and counts towards clashes', async ({ page, request }) => {
  const { token, team } = await signIn(page, request);
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  await request.post(base + '/api/events', { headers: { Authorization: 'Bearer ' + token, 'X-Team': String(team.id) }, data: { title: 'Team sync', starts_at: `${today}T10:00`, ends_at: `${today}T11:00`, attendee_ids: [], reminder_minutes: [] } });
  await page.route('**/api/calendars/events?*', (route) => route.fulfill({ json: {
    calendars: [{ id: 1, name: 'Work (Google)', color: '#f97316', host: 'calendar.google.com', event_count: 1 }],
    events: [{ id: 'cal1:x:1', calendar_id: 1, calendar: 'Work (Google)', color: '#f97316', title: 'Dentist', location: 'MG Road', all_day: false, starts_at: `${today}T10:30`, ends_at: `${today}T11:30` }],
  } }));
  await page.goto(base + '/app');
  await page.getByRole('button', { name: 'Events', exact: true }).first().click();
  await expect(page.getByLabel('Your other calendars')).toContainText('Work (Google)');
  await expect(page.getByLabel('Your other calendars')).toContainText('Only you see these');
  const chip = page.locator('.calendar-external').filter({ hasText: 'Dentist' }).first();
  await expect(chip).toBeVisible();
  await expect(chip).toHaveAttribute('title', /Work \(Google\) \(only you see this\)/);
  await expect(page.locator('.events-conflict').first()).toBeVisible();
  await page.getByRole('button', { name: 'Manage' }).click();
  await expect(page.getByRole('heading', { name: 'See another calendar in Agram' })).toBeVisible();
  await page.getByLabel('Calendar address').fill('ftp://example.com/cal.ics');
  await page.getByRole('button', { name: 'Show in Agram' }).click();
  await expect(page.getByText(/Calendar addresses must start with https/).first()).toBeVisible();
});

test('an assistant that has gone quiet is not called connected, and one that disconnects itself disappears', async ({ page, request }) => {
  await signIn(page, request);
  const ago = (minutes) => new Date(Date.now() - minutes * 60e3).toISOString();
  const app = (live, minutes) => ({ id: 1, grant_id: 'g1', name: 'Claude', scopes: ['read'], team_id: null, connected_at: ago(9000), last_used_at: ago(minutes), last_seen_at: ago(minutes), live });
  let apps = [app(true, 2)];
  await page.route('**/api/integrations/tokens', (route) => route.fulfill({ json: { personal: [], apps } }));
  await page.goto(base + '/app');
  await page.getByRole('button', { name: 'Integrations', exact: true }).first().click();
  const connected = page.getByRole('region', { name: 'Connected', exact: true }), quiet = page.getByRole('region', { name: 'Not connected' });
  await expect(connected).toContainText('Claude');
  await expect(page.locator('.int-hero-count')).toHaveText(/1 connected/);
  const comeBack = () => page.evaluate(() => window.dispatchEvent(new Event('focus')));
  apps = [app(false, 300)];
  await comeBack();
  await expect(quiet).toContainText('Claude');
  await expect(connected).toHaveCount(0);
  await expect(page.locator('.int-hero-count')).toHaveCount(0);
  apps = [];
  await comeBack();
  await expect(quiet).toHaveCount(0);
});
