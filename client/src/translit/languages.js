// Typing languages: which of Agram's languages can be typed with English letters, on Agram's own script
// keyboard, or with accent help. Shared by the message boxes, Settings and the tests.

// kind:
//   brahmic  - Indian scripts that share one layout (Devanagari, Bengali, Gujarati, Odia, Tamil, Telugu, Kannada, Malayalam)
//   tibetan  - Tibetan script, typed with Wylie letters (Sikkimese)
//   greek    - Greek, typed in Greeklish
//   telex    - Vietnamese, typed with Telex (aa → â, dd → đ, s → sắc …)
//   accents  - Latin languages with accented letters (smart accents: "manana" → "mañana")
//   latin    - Latin languages with no accents to add (nothing to convert)
// quality: 'strong' (rules + a word list made from real people's typing), 'good' (rules + a frequency word list),
//   'basic' (rules only: common words may need a pick from the suggestions)
export const TYPING_LANGUAGES = {
  hi: { kind: 'brahmic', script: 'deva', letter: 'अ', sample: ['aap', 'kaise', 'ho'], quality: 'strong', words: true },
  mr: { kind: 'brahmic', script: 'deva', letter: 'म', sample: ['tumhi', 'kase', 'aahat'], quality: 'strong', words: true },
  bn: { kind: 'brahmic', script: 'beng', letter: 'অ', sample: ['tumi', 'kemon', 'acho'], quality: 'strong', words: true },
  as: { kind: 'brahmic', script: 'beng', variant: 'as', letter: 'অ', sample: ['apuni', 'kene', 'ase'], quality: 'basic', words: true },
  mni: { kind: 'brahmic', script: 'beng', variant: 'mni', letter: 'ম', sample: ['nang', 'kamdouri'], quality: 'basic' },
  gu: { kind: 'brahmic', script: 'gujr', letter: 'અ', sample: ['tame', 'kem', 'cho'], quality: 'strong', words: true },
  or: { kind: 'brahmic', script: 'orya', letter: 'ଅ', sample: ['apana', 'kemiti', 'achanti'], quality: 'basic', words: true },
  ta: { kind: 'brahmic', script: 'taml', dravidian: true, letter: 'அ', sample: ['neenga', 'eppadi', 'irukeenga'], quality: 'strong', words: true },
  te: { kind: 'brahmic', script: 'telu', dravidian: true, letter: 'అ', sample: ['meeru', 'ela', 'unnaru'], quality: 'strong', words: true },
  kn: { kind: 'brahmic', script: 'knda', dravidian: true, letter: 'ಅ', sample: ['neevu', 'hegiddira'], quality: 'strong', words: true },
  ml: { kind: 'brahmic', script: 'mlym', dravidian: true, letter: 'അ', sample: ['sukhamano'], quality: 'strong', words: true },
  sip: { kind: 'tibetan', letter: 'ཀ', sample: ['bkra', 'shis', 'bde', 'legs'], quality: 'basic' },
  el: { kind: 'greek', letter: 'Ω', sample: ['kalimera', 'ti', 'kaneis'], quality: 'good', words: true },
  vi: { kind: 'telex', letter: 'ư', sample: ['xin', 'chaof'], quality: 'good', words: true, keys: 'ă â đ ê ô ơ ư' },
  es: { kind: 'accents', letter: 'ñ', sample: ['manana', 'nos', 'vemos'], quality: 'good', words: true, keys: 'á é í ó ú ñ ü ¿ ¡' },
  fr: { kind: 'accents', letter: 'é', sample: ['ca', 'va', 'tres', 'bien'], quality: 'good', words: true, keys: 'é è ê à â ç ô î û ë ï ù œ « »' },
  de: { kind: 'accents', letter: 'ä', sample: ['schoene', 'gruesse'], quality: 'good', words: true, keys: 'ä ö ü ß Ä Ö Ü' },
  it: { kind: 'accents', letter: 'è', sample: ['perche', 'e', 'cosi'], quality: 'good', words: true, keys: 'à è é ì ò ù' },
  pt: { kind: 'accents', letter: 'ã', sample: ['nao', 'e', 'voce'], quality: 'good', words: true, keys: 'á â ã à ç é ê í ó ô õ ú' },
  fil: { kind: 'latin', letter: 'ñ', quality: 'strong', keys: 'ñ Ñ' },
  id: { kind: 'latin', letter: 'ID', quality: 'strong', keys: '' },
};

/** Whether a language has anything to convert as people type (not just extra keys). */
export const convertsLetters = (code) => ['brahmic', 'tibetan', 'greek', 'telex', 'accents'].includes(TYPING_LANGUAGES[code]?.kind);
/** Whether a language has its own script keyboard inside Agram (not just accent keys). */
export const hasScriptKeyboard = (code) => ['brahmic', 'tibetan', 'greek'].includes(TYPING_LANGUAGES[code]?.kind);
