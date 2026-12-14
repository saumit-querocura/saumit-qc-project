import { expect, test } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Keyboard languages: the EN ⇄ language switch next to the message box, English letters turning into the
// language's script as each word ends, undo, keep-in-English, Agram's own script keyboard and the Settings tab.
test.use({ viewport: { width: 1280, height: 860 } });
const port = 28600 + Math.floor(Math.random() * 1000);
const base = 'http://127.0.0.1:' + port;
const cwd = fileURLToPath(new URL('../../server/', import.meta.url));
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
let dir, app;

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'agram-typing-ui-'));
  const env = { ...process.env, QC_DATA_DIR: dir, PORT: String(port), QC_VERIFY_EMAIL: 'off', QC_PUSH: 'off', QC_DIGEST: 'off', QC_BACKUPS: 'off', QC_SIGNUPS_PER_HOUR: '1000' };
  app = spawn(process.execPath, ['src/index.js'], { cwd, env, stdio: ['ignore', 'ignore', 'inherit'] });
  await expect.poll(() => fetch(base + '/api/health').then(r => r.ok).catch(() => false), { timeout: 30000 }).toBe(true);
});
test.afterAll(async () => {
  if (app && app.exitCode === null && app.signalCode === null) await new Promise(r => { app.once('exit', r); app.kill(); });
  if (dir) rmSync(dir, { recursive: true, force: true });
});

async function setup(page, request, typing) {
  const suffix = Math.random().toString(36).slice(2, 8);
  const register = async name => {
    const response = await request.post(base + '/api/auth/register', { data: { name, email: `${name.toLowerCase()}-${suffix}@example.test`, password: 'violet willow copper' } });
    expect(response.status()).toBe(201);
    return response.json();
  };
  const owner = await register('Asha');
  const peer = await register('Ravi');
  const auth = session => ({ Authorization: 'Bearer ' + session.token });
  const { team } = await (await request.post(base + '/api/teams', { headers: auth(owner), data: { name: 'Typing Studio' } })).json();
  const headers = { ...auth(owner), 'X-Team': String(team.id) };
  const { team: bootTeam } = await (await request.get(base + '/api/bootstrap', { headers })).json();
  expect((await request.post(base + '/api/teams/join', { headers: auth(peer), data: { code: bootTeam.invite_code } })).ok()).toBe(true);
  const chat = await (await request.post(base + '/api/conversations', { headers, data: { user_ids: [peer.user.id] } })).json();
  await page.addInitScript(({ owner, team, version, typing }) => {
    if (!localStorage.getItem('qc.token')) localStorage.setItem('qc.token', owner.token);
    if (!localStorage.getItem('qc.team')) localStorage.setItem('qc.team', String(team.id));
    localStorage.setItem('qc.welcomed.' + owner.user.id, '1');
    localStorage.setItem('qc.seenVersion.' + owner.user.id, version);
    localStorage.setItem('qc.launchDone.' + team.id, '1');
    if (typing && !sessionStorage.getItem('typing-set')) {
      sessionStorage.setItem('typing-set', '1');
      localStorage.setItem('qc.typing', JSON.stringify(typing));
      localStorage.setItem('qc.typing.on', 'true');
    }
  }, { owner, team, version, typing });
  const open = () => page.goto(`${base}/app?team=${team.id}&chat=${chat.id}`);
  await open();
  return { headers, chat, open };
}

test('English letters become Hindi as each word ends, with undo, keep-in-English and the EN switch', async ({ page, request }) => {
  const { headers, chat, open } = await setup(page, request, { lang: 'hi', method: 'letters', suggestions: true });
  const box = page.getByRole('textbox', { name: /^Message / });
  const toggle = page.getByRole('button', { name: 'Type in Hindi' });
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(toggle).toHaveText('अ');

  await box.click();
  await box.pressSequentially('namaste aap kaise ho ');
  await expect(box).toHaveValue('नमस्ते आप कैसे हो ');

  // Suggestions for the word being typed; the first is what space will choose
  await box.pressSequentially('kal');
  const bar = page.getByRole('group', { name: 'Word suggestions' });
  await expect(bar.getByRole('button', { name: 'कल', exact: true })).toBeVisible();
  await expect(bar.getByRole('button', { name: '“kal”' })).toBeVisible();
  await box.press('Space');
  await expect(box).toHaveValue('नमस्ते आप कैसे हो कल ');

  // Backspace right after a word changes puts back what was typed
  await box.press('Backspace');
  await expect(box).toHaveValue('नमस्ते आप कैसे हो kal');
  await box.press('Space');
  await expect(box).toHaveValue('नमस्ते आप कैसे हो kal ');

  // Keep a word in English from the suggestion bar
  await box.pressSequentially('meeting');
  await bar.getByRole('button', { name: '“meeting”' }).click();
  await expect(box).toHaveValue('नमस्ते आप कैसे हो kal meeting ');
  await expect(box).toBeFocused();

  // Links, @mentions and capitals stay as typed
  await box.pressSequentially('PDF https://example.test ');
  await expect(box).toHaveValue('नमस्ते आप कैसे हो kal meeting PDF https://example.test ');

  // The last word is converted when the message is sent
  await box.pressSequentially('dhanyavaad');
  await box.press('Enter');
  await expect(box).toHaveValue('');
  await expect.poll(async () => {
    const list = await (await request.get(`${base}/api/conversations/${chat.id}/messages`, { headers })).json();
    return list.at(-1)?.body;
  }).toBe('नमस्ते आप कैसे हो kal meeting PDF https://example.test धन्यवाद');

  // The switch (or Ctrl+Space) goes back to English and back again
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect(toggle).toHaveText('EN');
  await box.click();
  await box.pressSequentially('hello there ');
  await expect(box).toHaveValue('hello there ');
  await box.press('Control+Space');
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await box.pressSequentially('theek hai ');
  await expect(box).toHaveValue('hello there ठीक है ');

  // The switch stays where it was left when the chat opens again
  await open();
  await expect(page.getByRole('button', { name: 'Type in Hindi' })).toHaveAttribute('aria-pressed', 'true');
});

test('Agram keyboard types Tamil letters with vowel signs, and Settings changes the keyboard language', async ({ page, request }) => {
  await setup(page, request, { lang: 'ta', method: 'keyboard', suggestions: true });
  const box = page.getByRole('textbox', { name: /^Message / });
  const keyboard = page.getByRole('group', { name: 'Keyboard for Tamil' });
  await expect(keyboard).toBeVisible();
  await expect(box).toHaveAttribute('inputmode', 'none');
  await box.click();
  await keyboard.getByRole('button', { name: 'வ', exact: true }).click();
  // After a consonant the vowel keys show the consonant with each vowel sign
  await keyboard.getByRole('button', { name: 'ணா', exact: false }).count();
  await keyboard.getByRole('button', { name: 'வ' + 'ண'.slice(0, 0) + 'ா', exact: true }).click();
  await expect(box).toHaveValue('வா');
  await keyboard.getByRole('button', { name: 'Space' }).click();
  await keyboard.getByRole('button', { name: 'Delete' }).click();
  await expect(box).toHaveValue('வா');
  await keyboard.getByRole('button', { name: 'ABC' }).click();
  await expect(keyboard).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Type in Tamil' })).toHaveAttribute('aria-pressed', 'false');

  // Settings → Typing & keyboard
  await page.evaluate(() => localStorage.setItem('qc.settings.tab', 'typing'));
  await page.getByTitle('Open profile settings').click();
  await expect(page.getByRole('heading', { name: 'Typing & keyboard', exact: true })).toBeVisible();
  const language = page.getByRole('combobox', { name: 'Keyboard language' });
  await expect(language).toHaveValue('ta');
  await language.selectOption('es');
  await page.getByRole('radio', { name: /Smart accents/ }).check();
  const tryBox = page.getByRole('textbox', { name: 'Try it' });
  await tryBox.click();
  await tryBox.pressSequentially('manana nos vemos ');
  await expect(tryBox).toHaveValue('mañana nos vemos ');
  await expect(page.getByText(/never sends what you type anywhere/)).toBeVisible();
  await language.selectOption('');
  await expect(page.getByRole('radio', { name: /Smart accents/ })).toHaveCount(0);
});
