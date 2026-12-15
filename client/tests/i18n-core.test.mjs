import test from 'node:test';
import assert from 'node:assert/strict';
import { CORE, hasCoreLocale, loadCoreDictionary } from '../src/i18n-core.js';
import { languages, LOCALE_TAGS } from '../src/i18n.js';

const NEW = ['as', 'bn', 'gu', 'kn', 'mr', 'ml', 'mni', 'or', 'sip', 'ta', 'te', 'es', 'fr', 'de', 'el', 'it', 'id', 'fil', 'vi'];

test('the app offers all 22 interface languages, each with a locale tag', () => {
  assert.equal(Object.keys(languages).length, 22);
  for (const code of Object.keys(languages)) assert.ok(LOCALE_TAGS[code], `${code} has no locale tag`);
  for (const code of NEW) assert.ok(hasCoreLocale(code), `${code} has no dictionary`);
});

test('every language file lines up with the English core text', async () => {
  for (const code of NEW) {
    const mod = await import(`../src/locales/${code}.js`);
    for (const [section, keys] of Object.entries(CORE)) {
      assert.equal(mod.default[section]?.length, keys.length, `${code}.${section} has the wrong number of entries`);
    }
    const dict = await loadCoreDictionary(code);
    assert.ok(Object.keys(dict).length >= (code === 'sip' ? 30 : 140), `${code} translates too little`);
    for (const [en, out] of Object.entries(dict)) assert.ok(out.trim() && !/[<>{}]/.test(out), `${code}: bad translation for ${en}`);
  }
});

test('Spanish swaps the sidebar and greetings', async () => {
  const es = await loadCoreDictionary('es');
  assert.ok(es.Home && es.Home !== 'Home');
  assert.ok(es['Good morning'] && es['Good morning'] !== 'Good morning');
});

test('full dictionaries load, keep placeholders and brand names, and translate sentence templates', async () => {
  const { loadFullLocale, compileTemplates } = await import('../src/i18n-full.js');
  const codes = Object.keys(languages).filter((c) => c !== 'en');
  for (const code of codes) {
    const { default: data } = await import(`../src/locales/full/${code}.js`);
    for (const [en, out] of Object.entries(data.d)) {
      assert.ok(out.trim(), `${code}: empty translation for ${en}`);
      if (en.includes('Agram')) assert.ok(out.includes('Agram'), `${code}: lost the product name in ${en}`);
    }
    for (const [en, out] of data.t) for (const ph of en.match(/\{\d+\}/g) || []) assert.equal(out.split(ph).length, 2, `${code}: ${en}`);
    const full = await loadFullLocale(code);
    // The loader adds the Focus radio track list's text (locales/focus-music.js) and the text about who can see a task
    // and starting a shared chat (locales/task-privacy.js) to the generated dictionary and templates
    const extras = await Promise.all(['focus-music', 'task-privacy'].map((f) => import(`../src/locales/${f}.js`)));
    assert.equal(full.rules.length, data.t.length + extras.reduce((n, { default: e }) => n + (e[code]?.t.length || 0), 0));
    for (const { default: extra } of extras) {
      for (const [en, out] of Object.entries(extra[code]?.d || {})) assert.equal(full.dict[en], out, `${code}: ${en}`);
      for (const [en, out] of extra[code]?.t || []) for (const ph of en.match(/\{\d+\}/g) || []) assert.equal(out.split(ph).length, 2, `${code}: ${en}`);
    }
  }
  const [rule] = compileTemplates([['{0} of {1} done', '{1} में से {0} पूरे']]);
  assert.equal('3 of 5 done'.replace(rule[0], rule[1]), '5 में से 3 पूरे');
});
