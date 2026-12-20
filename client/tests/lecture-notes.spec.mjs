import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

// Agram Live lecture notes: a pasted transcript and a simulated live lecture become
// topic sections with an overview, key terms, review questions and transcripts.
const base = 'http://127.0.0.1:4174';
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
test.use({ viewport: { width: 1400, height: 900 } });

const topics = {
  photosynthesis: [
    'Photosynthesis is the process by which plants convert light energy into chemical energy stored in glucose',
    'The chloroplast is the organelle where photosynthesis takes place in plant cells',
    'Chlorophyll absorbs mostly red and blue light and reflects green light',
    'The light reactions happen in the thylakoid membrane and produce ATP and NADPH',
    'The Calvin cycle uses ATP and NADPH from the light reactions to fix carbon dioxide into sugar',
    'Remember that the light reactions need light but the Calvin cycle does not need light directly',
  ],
  respiration: [
    'Cellular respiration releases the energy stored in glucose so cells can make ATP',
    'Glycolysis splits one glucose molecule into two pyruvate molecules in the cytoplasm',
    'The electron transport chain pumps protons across the inner mitochondrial membrane',
    'ATP synthase uses the proton gradient to make most of the ATP in aerobic respiration',
    'A common mistake is to think fermentation happens in the mitochondria when it happens in the cytoplasm',
    'Oxygen is the final electron acceptor at the end of the electron transport chain',
  ],
  ecology: [
    'An ecosystem is a community of organisms together with their physical environment',
    'Producers such as grasses and algae capture energy from sunlight for the food web',
    'Only about ten percent of energy passes from one trophic level to the next',
    'Decomposers like fungi and bacteria recycle nutrients from dead organisms back into the soil',
    'Invasive species can disrupt a food web because they have no natural predators',
    'Keystone species like sea otters have a large effect on their ecosystem relative to their numbers',
  ],
};
function lectureCues(repeat = 8) {
  const lines = ['Good morning everyone. Today we are going to talk about how energy flows through living things.'];
  for (const [name, list] of Object.entries(topics)) {
    lines.push(`Okay so now let's move on to ${name}.`);
    for (let r = 0; r < repeat; r++) for (const s of list) lines.push(s + '.');
  }
  // Auto captions: lower case, no punctuation, short rows.
  const words = lines.join(' ').split(/\s+/).map((w) => w.replace(/[.,]/g, '').toLowerCase());
  const cues = [];
  for (let k = 0, t = 0; k < words.length; k += 7, t += 7 / 2.5) cues.push({ time: Math.round(t * 10) / 10, text: words.slice(k, k + 7).join(' '), source: 'YouTube transcript' });
  return cues;
}

async function signIn(page, request, pageTitle = 'Week 3') {
  const r = await request.post(base + '/api/auth/register', { data: { name: 'Lena Ortiz', email: `lena-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@notes-test.invalid`, password: 'silver kite orange' } });
  expect(r.status()).toBe(201);
  const { token, user } = await r.json();
  const auth = { Authorization: 'Bearer ' + token };
  const { team } = await (await request.post(base + '/api/teams', { headers: auth, data: { name: 'Study Group', timezone: 'UTC' } })).json();
  const headers = { ...auth, 'X-Team': String(team.id) };
  await request.post(base + '/api/notebooks', { headers, data: { title: 'Biology', visibility: 'private', first_page: { title: pageTitle } } });
  await page.addInitScript(({ token, id, me, version }) => {
    localStorage.setItem('qc.token', token); localStorage.setItem('qc.team', String(id));
    localStorage.setItem('qc.welcomed.' + me, '1'); localStorage.setItem('qc.launchDone.' + id, '1'); localStorage.setItem('qc.seenVersion.' + me, version);
  }, { token, id: team.id, me: user.id, version });
  await page.goto(base + '/app');
  await page.getByRole('button', { name: /^Notebooks/ }).first().click();
  await page.getByText('Biology', { exact: true }).first().click();
  await expect(page.locator('.agram-live')).toBeVisible();
}

test('a pasted transcript becomes topic notes with an overview', async ({ page, request }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await signIn(page, request);
  const transcript = lectureCues(6).map((c) => `${Math.floor(c.time / 60)}:${String(Math.floor(c.time % 60)).padStart(2, '0')}\n${c.text}`).join('\n');
  await page.locator('.agram-paste summary').click();
  await page.getByLabel('Lecture transcript').fill(transcript);
  await page.locator('.agram-paste').getByRole('button', { name: 'Make notes' }).click();
  await expect(page.locator('.agram-live [role=status]')).toContainText(/Done · \d+ topics?/);
  const editor = page.locator('.ProseMirror');
  await expect(editor.getByText('At a glance')).toBeVisible();
  await expect(editor.locator('h3', { hasText: 'Topics' })).toBeVisible();
  const headings = await editor.locator('h2').allInnerTexts();
  const joined = headings.join(' | ').toLowerCase();
  for (const word of ['photosynthesis', 'respiration', 'ecology']) expect(joined).toContain(word);
  await expect(editor.getByText('Review questions')).toBeVisible();
  await expect(editor.locator('[data-callout]', { hasText: 'Key terms' })).toBeVisible();
  // Transcripts are folded under each topic
  await expect(editor.getByText(/^Transcript · /).first()).toBeVisible();
  await expect(page.locator('.nb-save')).toHaveText(/Saved/, { timeout: 10000 });
  // A page the person named keeps its name.
  await expect(page.locator('.nb-title')).toHaveValue('Week 3');
  expect(errors).toEqual([]);
});

test('a live lecture writes each finished topic, then the overview at the top', async ({ page, request }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await signIn(page, request);
  await page.getByRole('button', { name: 'Connect tab' }).click();
  const panel = page.locator('[data-live-waiting]');
  await expect(panel).toBeVisible();
  const send = (cue) => panel.evaluate((el, c) => el.dispatchEvent(new CustomEvent('agram-cue', { detail: JSON.stringify(c) })), cue);
  await send({ ready: true });
  const cues = lectureCues(8);
  const link = 'https://www.youtube.com/watch?v=abcdefghijk';
  // The first two thirds of the lecture arrive; at least one topic is written.
  const cut = Math.floor(cues.length * 0.66);
  for (const cue of cues.slice(0, cut)) await send({ ...cue, link });
  const editor = page.locator('.ProseMirror');
  await expect(editor.getByText(/Agram Live is following the lecture/)).toBeVisible({ timeout: 10000 });
  await expect(editor.locator('h2').first()).toBeVisible({ timeout: 10000 });
  // The live preview shows the topic in progress
  await page.locator('.agram-notch button').first().click();
  await expect(page.locator('.agram-side')).toContainText('Now ·');
  for (const cue of cues.slice(cut)) await send({ ...cue, link });
  await send({ ended: true });
  await expect(page.locator('.agram-live [role=status]')).toContainText(/Finished · \d+ topics?/);
  await expect(editor.getByText(/Agram Live is following the lecture/)).toHaveCount(0);
  // The overview replaced the placeholder, above the first topic
  const first = await editor.locator('> *').evaluateAll((nodes) => nodes.map((n) => n.textContent.slice(0, 40)));
  const glance = first.findIndex((t) => t.includes('At a glance'));
  const firstTopic = first.findIndex((t) => /^\d\d:\d\d\s+·/.test(t));
  expect(glance).toBeGreaterThan(-1);
  expect(glance).toBeLessThan(firstTopic);
  // Timestamps jump to the moment in the video
  await expect(editor.locator('a[href^="https://www.youtube.com/watch?v=abcdefghijk&t="]').first()).toBeAttached();
  await expect(page.locator('.nb-save')).toHaveText(/Saved/, { timeout: 10000 });
  expect(errors).toEqual([]);
});

test('the whole YouTube transcript can be used at once', async ({ page, request }) => {
  await signIn(page, request);
  await page.getByRole('button', { name: 'Connect tab' }).click();
  const panel = page.locator('[data-live-waiting]');
  const send = (cue) => panel.evaluate((el, c) => el.dispatchEvent(new CustomEvent('agram-cue', { detail: JSON.stringify(c) })), cue);
  await send({ ready: true });
  await send({ full: lectureCues(6).map(({ time, text }) => ({ time, text })), source: 'YouTube transcript', link: 'https://www.youtube.com/watch?v=abcdefghijk' });
  await page.getByRole('button', { name: 'Make notes for the whole video now' }).click();
  await expect(page.locator('.agram-live [role=status]')).toContainText(/Done · \d+ topics?/);
  await expect(page.locator('.ProseMirror').getByText('At a glance')).toBeVisible();
});

test('a Hinglish lecture gets English notes and names an untitled page after the lecture', async ({ page, request }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await signIn(page, request, 'Untitled');
  const hinglish =
    'namaste bachcho aaj hum padhenge Newton ke laws of motion toh sabse pehle force ka matlab hota hai push ya pull ' +
    'force ek vector quantity hai kyunki iski direction hoti hai agar mass badhta hai toh inertia bhi badhta hai ' +
    'Newton ka second law kehta hai ki force mass into acceleration ke barabar hota hai';
  const words = hinglish.split(' ');
  let transcript = '';
  for (let k = 0, t = 0; k < words.length; k += 7, t += 3) transcript += `0:${String(t).padStart(2, '0')}\n${words.slice(k, k + 7).join(' ')}\n`;
  await page.locator('.agram-paste summary').click();
  await page.getByLabel('Lecture transcript').fill(transcript);
  await page.locator('.agram-paste').getByRole('button', { name: 'Make notes' }).click();
  await expect(page.locator('.agram-live [role=status]')).toContainText(/Done/);
  const editor = page.locator('.ProseMirror');
  await expect(editor).toContainText('Force: push or pull');
  await expect(editor).toContainText("Newton's second law: force = mass × acceleration");
  await expect(editor).toContainText('Mass ↑ ⇒ inertia ↑');
  await expect(page.locator('.nb-title')).toHaveValue("Newton's Laws of Motion");
  await expect(page.locator('.nb-save')).toHaveText(/Saved/, { timeout: 10000 });
  expect(errors).toEqual([]);
});

test('the video title names the page while the lecture plays', async ({ page, request }) => {
  await signIn(page, request, 'Untitled');
  await page.getByRole('button', { name: 'Connect tab' }).click();
  const panel = page.locator('[data-live-waiting]');
  const send = (cue) => panel.evaluate((el, c) => el.dispatchEvent(new CustomEvent('agram-cue', { detail: JSON.stringify(c) })), cue);
  await send({ ready: true });
  await send({ time: 1, text: 'today we will talk about how energy flows through living things', source: 'Subtitle track', pageTitle: 'Energy Flow in Ecosystems | Class 10 Biology | One Shot | in Hindi' });
  await expect(page.locator('.nb-title')).toHaveValue('Energy Flow in Ecosystems');
});
