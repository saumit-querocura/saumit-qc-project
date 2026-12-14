import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import en from '../src/locales/guides/en.js';
import { GUIDE_LANGS, mergeGuides, fill, loadGuides } from '../src/i18n-guides.js';
import { languages } from '../src/i18n.js';

// The Guides (workflows, shared chats, admin rules, several teams) in every interface language: each file has the
// same shape as English, keeps the app's fill-ins, and leaves nothing empty.
const placeholders = (s) => (s.match(/\{[a-z0-9]+\}/gi) || []).sort().join(' ');
// Manipuri and Sikkimese translate the main screens only for now; their guides stay in English.
const ENGLISH_FOR_NOW = new Set(['mni', 'sip']);

test('every interface language has guide text, except the ones that show the main screens only', () => {
  const expected = Object.keys(languages).filter((c) => !ENGLISH_FOR_NOW.has(c));
  assert.ok(expected.length >= 20, `found ${expected.length} interface languages`);
  for (const code of expected) assert.ok(GUIDE_LANGS.includes(code), `${code} has no guide text`);
});

test('each language file matches English and keeps the fill-ins', async () => {
  for (const code of GUIDE_LANGS.filter((c) => c !== 'en')) {
    const { default: t } = await import(`../src/locales/guides/${code}.js`);
    assert.deepEqual(Object.keys(t.ui).sort(), Object.keys(en.ui).sort(), `${code}: ui keys`);
    for (const [k, v] of Object.entries(en.ui)) {
      assert.ok(typeof t.ui[k] === 'string' && t.ui[k].trim(), `${code}: ui.${k} is empty`);
      assert.equal(placeholders(t.ui[k]), placeholders(v), `${code}: ui.${k} keeps {0} and {1}`);
    }
    assert.deepEqual(Object.keys(t.guides).sort(), Object.keys(en.guides).sort(), `${code}: guides`);
    for (const [id, g] of Object.entries(en.guides)) {
      const o = t.guides[id];
      assert.equal(o.cards.length, g.cards.length, `${code}: ${id} has ${g.cards.length} cards`);
      for (const f of ['title', 'blurb']) assert.ok(o[f]?.trim(), `${code}: ${id}.${f} is empty`);
      g.cards.forEach((c, i) => {
        for (const f of ['title', 'text']) {
          assert.ok(o.cards[i][f]?.trim(), `${code}: ${id} card ${i + 1} ${f} is empty`);
          assert.equal(placeholders(o.cards[i][f]), placeholders(c[f]), `${code}: ${id} card ${i + 1} keeps ${placeholders(c[f]) || 'no fill-ins'}`);
          assert.notEqual(o.cards[i][f], c[f], `${code}: ${id} card ${i + 1} ${f} is still English`);
        }
      });
    }
  }
});

test('missing words fall back to English, and fill-ins are filled', async () => {
  const merged = mergeGuides(en, { ui: { next: 'Siguiente', back: '' }, guides: { workflows: { cards: [{ title: 'Una regla' }] } } });
  assert.equal(merged.ui.next, 'Siguiente');
  assert.equal(merged.ui.back, en.ui.back);
  assert.equal(merged.guides.workflows.cards[0].title, 'Una regla');
  assert.equal(merged.guides.workflows.cards[0].text, en.guides.workflows.cards[0].text);
  assert.equal(merged.guides.shared.title, en.guides.shared.title);
  assert.equal(fill('{0} of {1}', 2, 6), '2 of 6');
  assert.equal((await loadGuides('mni')).ui.next, en.ui.next);
  assert.notEqual((await loadGuides('hi')).ui.next, en.ui.next);
});

test('the guide screen has no English of its own, so every language reads it whole', () => {
  const src = readFileSync(new URL('../src/components/HowItWorks.jsx', import.meta.url), 'utf8');
  // JSX text between tags would be English the page translator might not know: everything comes from the locale files
  const jsxText = [...src.matchAll(/>([^<>{}\n]*[A-Za-z]{2}[^<>{}\n]*)</g)].map((m) => m[1].trim()).filter((s) => s && !/^[=&|?:]/.test(s) && !/=>|\(|\)/.test(s));
  assert.deepEqual(jsxText, []);
});
