// Loads a language's word list only when someone types in that language (each list is its own small file).
import { createTransliterator } from './engine.js';
import { TYPING_LANGUAGES } from './languages.js';
import { learnedWords } from './settings.js';

const lists = import.meta.glob('./wordlists/*.js');
const cache = new Map();

/** A promise of the transliterator for `code` (rules alone if its word list can't load). */
export function loadTransliterator(code) {
  if (!TYPING_LANGUAGES[code]) return Promise.resolve(null);
  if (!cache.has(code)) {
    const load = lists[`./wordlists/${code}.js`];
    cache.set(code, (load ? load().then((m) => m.default).catch(() => '') : Promise.resolve(''))
      .then((text) => createTransliterator(code, text, learnedWords(code))));
  }
  return cache.get(code);
}
/** Drop cached transliterators (after "forget my words"). */
export function resetTransliterators() { cache.clear(); }
