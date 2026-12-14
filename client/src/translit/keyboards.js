// Agram's own script keyboards. The Indian scripts share one layout (offsets from Devanagari), so one table
// makes all of them; Tibetan and Greek have their own. Latin languages get a row of accented letters instead.
import { TYPING_LANGUAGES } from './languages.js';

const BASE = { deva: 0x0900, beng: 0x0980, gujr: 0x0a80, orya: 0x0b00, taml: 0x0b80, telu: 0x0c00, knda: 0x0c80, mlym: 0x0d00 };
const CONS = [0x15, 0x16, 0x17, 0x18, 0x19, 0x1a, 0x1b, 0x1c, 0x1d, 0x1e, 0x1f, 0x20, 0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27, 0x28,
  0x2a, 0x2b, 0x2c, 0x2d, 0x2e, 0x2f, 0x30, 0x32, 0x35, 0x36, 0x37, 0x38, 0x39, 0x33];
const TAMIL_CONS = [0x15, 0x19, 0x1a, 0x1e, 0x1f, 0x23, 0x24, 0x28, 0x2a, 0x2e, 0x2f, 0x30, 0x32, 0x35, 0x34, 0x33, 0x31, 0x29, 0x1c, 0x37, 0x38, 0x39];
// [independent, sign]
const VOWELS = [[0x05, null], [0x06, 0x3e], [0x07, 0x3f], [0x08, 0x40], [0x09, 0x41], [0x0a, 0x42], [0x0b, 0x43], [0x0f, 0x47], [0x10, 0x48], [0x13, 0x4b], [0x14, 0x4c]];
const DRAVIDIAN_VOWELS = [[0x05, null], [0x06, 0x3e], [0x07, 0x3f], [0x08, 0x40], [0x09, 0x41], [0x0a, 0x42], [0x0e, 0x46], [0x0f, 0x47], [0x10, 0x48], [0x12, 0x4a], [0x13, 0x4b], [0x14, 0x4c]];

const exists = (cp) => /\p{L}|\p{M}/u.test(String.fromCodePoint(cp));

/**
 * The keyboard for a language: { script, consonants: [string], vowels: [{ letter, sign }], marks: [string],
 * punctuation: [string], accents: [string] }. `sign` is the vowel sign added after a consonant.
 */
export function keyboardFor(code) {
  const meta = TYPING_LANGUAGES[code];
  if (!meta) return null;
  if (meta.kind === 'brahmic') {
    const base = BASE[meta.script];
    const chr = (off) => String.fromCodePoint(base + off);
    const consList = meta.script === 'taml' ? TAMIL_CONS : CONS;
    let consonants = consList.filter((o) => exists(base + o)).map(chr);
    if (meta.script === 'beng') {
      consonants = consonants.map((c) => (c === chr(0x2f) ? 'য' : c));
      if (code === 'as') consonants = consonants.map((c) => (c === chr(0x30) ? 'ৰ' : c)).concat('ৱ');
      consonants.push('য়', 'ড়', 'ৎ');
    }
    if (meta.script === 'orya') consonants.push('ୟ', 'ୱ');
    if (meta.script === 'deva' || meta.script === 'gujr' || meta.script === 'telu' || meta.script === 'knda') consonants.push(chr(0x15) + chr(0x4d) + chr(0x37), chr(0x1c) + chr(0x4d) + chr(0x1e));
    const vowels = (meta.dravidian ? DRAVIDIAN_VOWELS : VOWELS)
      .filter(([ind]) => exists(base + ind) && !(meta.script === 'taml' && ind === 0x0b))
      .map(([ind, sign]) => ({ letter: chr(ind), sign: sign == null ? '' : chr(sign) }));
    const marks = meta.script === 'taml' ? [chr(0x4d)] : [chr(0x02), chr(0x4d)];
    if (exists(base + 0x01) && !meta.dravidian) marks.splice(1, 0, chr(0x01));
    if (meta.script === 'mlym') marks.push('ൻ', 'ർ', 'ൽ', 'ൾ', 'ൺ');
    const punctuation = meta.dravidian ? ['.', ',', '?'] : ['।', ',', '?'];
    return { script: meta.script, consonants, vowels, marks, punctuation, virama: chr(0x4d) };
  }
  if (meta.kind === 'tibetan') {
    const consonants = 'ཀ ཁ ག ང ཅ ཆ ཇ ཉ ཏ ཐ ད ན པ ཕ བ མ ཙ ཚ ཛ ཝ ཞ ཟ འ ཡ ར ལ ཤ ས ཧ ཨ'.split(' ');
    return { script: 'tibt', consonants, vowels: ['ི', 'ུ', 'ེ', 'ོ'].map((s) => ({ letter: s, sign: s })), marks: ['ྱ', 'ྲ', 'ླ', 'ྭ', 'ཾ'], punctuation: ['་', '།'] };
  }
  if (meta.kind === 'greek') {
    return {
      script: 'grek',
      consonants: 'ς ε ρ τ υ θ ι ο π α σ δ φ γ η ξ κ λ ζ χ ψ ω β ν μ'.split(' '),
      vowels: [], marks: ['΄', '¨'], punctuation: ['.', ',', ';'],
    };
  }
  return { script: 'latn', consonants: [], vowels: [], marks: [], punctuation: [], accents: (meta.keys || '').split(' ').filter(Boolean), tones: meta.kind === 'telex' };
}

const isConsonantOf = (layout, ch) => !!ch && layout.consonants.includes(ch);

/**
 * What a key types, given the text before the caret: vowel keys after a consonant type the vowel sign ("क" + "ि"),
 * the Greek accent key puts a tonos on the last vowel, Vietnamese tone keys go on the last vowel.
 * Returns { remove, insert }: how many characters before the caret to replace, and with what.
 */
export function keyPress(layout, key, before) {
  const last = [...before].pop() || '';
  if (key.kind === 'vowel') {
    if (key.sign != null && (isConsonantOf(layout, last) || /\p{M}/u.test(last) && layout.virama && last === '़')) return { remove: 0, insert: key.sign };
    if (layout.script === 'tibt') return { remove: 0, insert: isConsonantOf(layout, last) ? key.sign : 'ཨ' + key.sign };
    return { remove: 0, insert: key.letter };
  }
  if (key.kind === 'greek-accent') {
    const map = { α: 'ά', ε: 'έ', η: 'ή', ι: 'ί', ο: 'ό', υ: 'ύ', ω: 'ώ', Α: 'Ά', Ε: 'Έ', Η: 'Ή', Ι: 'Ί', Ο: 'Ό', Υ: 'Ύ', Ω: 'Ώ' };
    const diaeresis = { ι: 'ϊ', υ: 'ϋ', ί: 'ΐ', ύ: 'ΰ' };
    const table = key.mark === '¨' ? diaeresis : map;
    return table[last] ? { remove: 1, insert: table[last] } : { remove: 0, insert: '' };
  }
  if (key.kind === 'tone') {
    // Vietnamese: put the tone on the last vowel of the word
    const chars = [...before];
    for (let i = chars.length - 1; i >= 0 && /\p{L}/u.test(chars[i]); i--) {
      if (/[aăâeêioôơuưy]/i.test(chars[i].normalize('NFD')[0])) {
        const plain = chars[i].normalize('NFD').replace(/[̣̀́̃̉]/g, '');
        const toned = (plain + key.mark).normalize('NFC');
        return { remove: chars.length - i, insert: toned + chars.slice(i + 1).join('') };
      }
    }
    return { remove: 0, insert: '' };
  }
  return { remove: 0, insert: key.text ?? '' };
}
