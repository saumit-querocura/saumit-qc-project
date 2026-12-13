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
