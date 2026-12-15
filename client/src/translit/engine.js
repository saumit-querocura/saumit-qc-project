// Transliteration, all on the device: English letters → each language's own script, as people type.
//
// How it guesses well:
// 1. Rules turn letters into script (one shared table for the Indian scripts, which share one layout).
// 2. A word list per language (made from Wikipedia text and from how native speakers really wrote each word
//    in English letters: see data/README.md) is indexed by a loose "sound key", so "acha", "accha" and
//    "achchha" all find अच्छा, and "kese"/"kaise" both find कैसे.
// 3. Candidates are ranked by how close the typed letters are to how people write that word, how common the
//    word is, and which words this person picked before (kept on this device only).
// Nothing here sends text anywhere.

import { TYPING_LANGUAGES } from './languages.js';

// ---------------------------------------------------------------------------------------------------------------
// Indian (Brahmic) scripts. Offsets are from the start of each script's Unicode block; Devanagari's layout is
// shared by Bengali, Gujarati, Odia, Tamil, Telugu, Kannada and Malayalam.
const BASE = { deva: 0x0900, beng: 0x0980, gujr: 0x0a80, orya: 0x0b00, taml: 0x0b80, telu: 0x0c00, knda: 0x0c80, mlym: 0x0d00 };
const VIRAMA = 0x4d, ANUSVARA = 0x02, VISARGA = 0x03, NUKTA = 0x3c;

// Vowels: [independent, sign] offsets. 'a' after a consonant is the consonant itself.
const VOWELS = {
  a: [0x05, null], aa: [0x06, 0x3e], A: [0x06, 0x3e],
  i: [0x07, 0x3f], ee: [0x08, 0x40], ii: [0x08, 0x40], I: [0x08, 0x40],
  u: [0x09, 0x41], oo: [0x0a, 0x42], uu: [0x0a, 0x42], U: [0x0a, 0x42],
  RRi: [0x0b, 0x43], Ri: [0x0b, 0x43],
  e: [0x0f, 0x47], E: [0x0f, 0x47], ai: [0x10, 0x48], ay: [0x10, 0x48],
  o: [0x13, 0x4b], O: [0x13, 0x4b], au: [0x14, 0x4c], ou: [0x14, 0x4c],
};
// Consonants → offset. Capitals are the retroflex letters of the usual schemes (T, D, N, L, Sh).
const CONSONANTS = {
  k: 0x15, kh: 0x16, g: 0x17, gh: 0x18, c: 0x1a, ch: 0x1a, chh: 0x1b, Ch: 0x1b, j: 0x1c, jh: 0x1d,
  T: 0x1f, Th: 0x20, D: 0x21, Dh: 0x22, N: 0x23,
  t: 0x24, th: 0x25, d: 0x26, dh: 0x27, n: 0x28,
  p: 0x2a, ph: 0x2b, f: 0x2b, b: 0x2c, bh: 0x2d, m: 0x2e,
  y: 0x2f, r: 0x30, l: 0x32, L: 0x33, v: 0x35, w: 0x35,
  sh: 0x36, Sh: 0x37, shh: 0x37, s: 0x38, h: 0x39,
  q: 0x15, z: 0x1c, R: 0x21, x: 'ks', ksh: 'kSh',
};

// Per-script and per-language changes to the shared table.
function brahmicConfig(code) {
  const meta = TYPING_LANGUAGES[code] || {};
  const script = meta.script || 'deva';
  const cfg = { code, script, base: BASE[script], dravidian: !!meta.dravidian, nukta: {}, cons: { ...CONSONANTS }, vowels: { ...VOWELS }, special: {} };
  if (code === 'hi') cfg.nukta = { z: 1, f: 1, q: 1, R: 1 };
  if (cfg.dravidian) {
    // Dravidian scripts have a short e and o: e/o are short, E/O long.
    cfg.vowels.e = [0x0e, 0x46]; cfg.vowels.o = [0x12, 0x4a];
    cfg.vowels.E = [0x0f, 0x47]; cfg.vowels.ae = [0x0f, 0x47]; cfg.vowels.O = [0x13, 0x4b]; cfg.vowels.oa = [0x13, 0x4b];
    cfg.cons.R = 0x31; cfg.cons.rr = 0x31; cfg.cons.zh = 0x34;
  }
  if (script === 'beng') {
    // Bengali script has no va or ḷa; ya after a vowel is য়.
    cfg.cons.v = 0x2d; cfg.cons.w = 0x2c; cfg.cons.L = 0x32; cfg.cons.R = 0x21;
    cfg.special.yAfterVowel = 0x09df - BASE.beng;
    if (code === 'as') { cfg.special.ra = 0x09f0; cfg.special.wa = 0x09f1; cfg.cons.v = 0x09f1 - BASE.beng; cfg.cons.w = 0x09f1 - BASE.beng; }
  }
  if (script === 'orya') { cfg.special.yAfterVowel = 0x0b5f - BASE.orya; cfg.cons.w = 0x0b71 - BASE.orya; cfg.cons.v = 0x0b71 - BASE.orya; }
  if (script === 'gujr') cfg.cons.R = 0x21;
  if (script === 'taml') {
    // Tamil writes one letter for k/g, c/j/s, ṭ/ḍ, t/d, p/b; ங, ஞ, ண, ந and ன are the nasals.
    Object.assign(cfg.cons, { kh: 0x15, g: 0x15, gh: 0x15, ch: 0x1a, chh: 0x1a, Ch: 0x1a, jh: 0x1c, s: 0x1a, S: 0x38,
      Th: 0x1f, D: 0x1f, Dh: 0x1f, th: 0x24, d: 0x24, dh: 0x24, ph: 0x2a, f: 0x2a, b: 0x2a, bh: 0x2a, sh: 0x37, Sh: 0x37, z: 0x1c });
    cfg.vowels.RRi = cfg.vowels.Ri = [0x07, 0x3f];
    cfg.special.tamilNasals = true;
  }
  if (script === 'mlym') { cfg.cons.nj = 0x1e; cfg.special.chillu = true; }
  if (script === 'taml') cfg.cons.nj = 0x1e;
  return cfg;
}

const tokenCache = new Map();
function tokensFor(cfg) {
  const key = cfg.code;
  if (tokenCache.has(key)) return tokenCache.get(key);
  const list = [
    ...Object.keys(cfg.vowels).map((t) => [t, 'v']),
    ...Object.keys(cfg.cons).map((t) => [t, 'c']),
    ['M', 'anusvara'], ['.n', 'anusvara'], ['H', 'visarga'], ['ng', 'ng'],
  ].sort((a, b) => b[0].length - a[0].length);
  tokenCache.set(key, list);
  return list;
}

function tokenize(word, cfg) {
  const list = tokensFor(cfg);
  const out = [];
  let i = 0;
  while (i < word.length) {
    let hit = null;
    for (const [t, kind] of list) {
      if (word.startsWith(t, i)) { hit = [t, kind]; break; }
      // Lower-case letters also match the capital (retroflex) tokens only when typed as capitals; nothing to do.
    }
    if (!hit) { out.push([word[i], 'other']); i++; continue; }
    out.push(hit); i += hit[0].length;
  }
  return out;
}

const NASAL_KEEP = new Set(['n', 'm', 'y', 'v', 'w', 'r', 'h', 'l']);
const ch = (cfg, off) => String.fromCodePoint(cfg.base + off);

/** Rules only: "kaise" → "कैसे" (Hindi), "vanakkam" → "வணக்கம்" (Tamil is close: வனக்கம்). */
export function brahmicFromRoman(input, code) {
  const cfg = brahmicConfig(code);
  // A capital first letter is usually the phone's auto-capitals, not a retroflex letter.
  let word = input;
  if (/^[A-Z][a-z]/.test(word)) word = word[0].toLowerCase() + word.slice(1);
  // Expand shorthand consonants (x → ks, ksh → kSh) into ordinary tokens.
  let toks = tokenize(word, cfg);
  toks = toks.flatMap(([t, kind]) => {
    if (kind === 'c' && typeof cfg.cons[t] === 'string') return tokenize(cfg.cons[t], cfg);
    return [[t, kind]];
  });
  let out = '';
  let afterConsonant = false;
  const consonant = (t) => {
    if (t === 'r' && cfg.special.ra) return String.fromCodePoint(cfg.special.ra);
    if ((t === 'v' || t === 'w') && cfg.special.wa) return String.fromCodePoint(cfg.special.wa);
    let s = ch(cfg, cfg.cons[t]);
    if (cfg.nukta[t]) s += ch(cfg, NUKTA);
    return s;
  };
  const nextKind = (i) => toks[i + 1]?.[1];
  const nextTok = (i) => toks[i + 1]?.[0];
  for (let i = 0; i < toks.length; i++) {
    const [t, kind] = toks[i];
    if (kind === 'v') {
      const [ind, sign] = cfg.vowels[t];
      if (afterConsonant) { if (sign != null) out += ch(cfg, sign); }
      else out += ch(cfg, ind);
      afterConsonant = false;
      continue;
    }
    if (kind === 'anusvara') { out += ch(cfg, ANUSVARA); afterConsonant = false; continue; }
    if (kind === 'visarga') { out += ch(cfg, VISARGA); afterConsonant = false; continue; }
    if (kind === 'ng') {
      // "rang" → रंग; Tamil "enga" → எங்க; Malayalam "ningal" → നിങ്ങൾ
      if (afterConsonant) out += ch(cfg, VIRAMA);
      if (cfg.script === 'taml') out += ch(cfg, 0x19) + ch(cfg, VIRAMA) + ch(cfg, 0x15);
      else if (cfg.script === 'mlym') out += ch(cfg, 0x19) + ch(cfg, VIRAMA) + ch(cfg, 0x19);
      else { out = out.replace(new RegExp(String.fromCodePoint(cfg.base + VIRAMA) + '$'), ''); out += (afterConsonant ? '' : '') + ch(cfg, ANUSVARA) + ch(cfg, 0x17); }
      afterConsonant = true;
      continue;
    }
    if (kind === 'c') {
      // y after a vowel in Bengali and Odia is য় / ୟ
      if (t === 'y' && !afterConsonant && cfg.special.yAfterVowel && out) { out += ch(cfg, cfg.special.yAfterVowel); afterConsonant = true; continue; }
      if (t === 'n' || t === 'N') {
        const nt = nextTok(i);
        if (nextKind(i) === 'c' && !NASAL_KEEP.has(nt) && nt !== t) {
          if (cfg.special.tamilNasals) {
            const nasal = /^(t|th|d|dh)$/.test(nt) ? 0x28 : /^(k|g|kh|gh)$/.test(nt) ? 0x19 : /^(c|ch|j|s)$/.test(nt) ? 0x1e : /^(T|D|Th|Dh)$/.test(nt) ? 0x23 : 0x29;
            if (afterConsonant) out += ch(cfg, VIRAMA);
            out += ch(cfg, nasal) + ch(cfg, VIRAMA);
            afterConsonant = false;
            // the next consonant follows the nasal's virama directly
            const [t2] = toks[++i];
            out += consonant(t2); afterConsonant = true;
            continue;
          }
          if (cfg.script === 'mlym' && /^(t)$/.test(nt)) {
            // Malayalam "ente" → എന്റെ
            if (afterConsonant) out += ch(cfg, VIRAMA);
            out += ch(cfg, 0x28) + ch(cfg, VIRAMA) + ch(cfg, 0x31);
            i++; afterConsonant = true;
            continue;
          }
          if (cfg.script !== 'mlym') {
            if (afterConsonant) { out += ''; }
            out += ch(cfg, ANUSVARA); afterConsonant = false;
            continue;
          }
        }
        // Tamil: ந at the start of a word, ன inside it
        if (cfg.special.tamilNasals && t === 'n' && out) {
          if (afterConsonant) out += ch(cfg, VIRAMA);
          out += ch(cfg, 0x29); afterConsonant = true;
          continue;
        }
        // Hindi/Marathi: a final n after a long vowel is the nasal sign (main → मैं, hain → हैं)
        if (!cfg.dravidian && i === toks.length - 1 && i > 0 && toks[i - 1][1] === 'v' && /^(ai|ay|ee|ii|e|E|o|oo|uu|au|aa|A)$/.test(toks[i - 1][0]) && cfg.script === 'deva') {
          out += ch(cfg, ANUSVARA); afterConsonant = false; continue;
        }
      }
      if (afterConsonant) out += ch(cfg, VIRAMA);
      out += consonant(t);
      afterConsonant = true;
      continue;
    }
    // anything else (digits, apostrophes) passes through
    if (t === "'") continue;
    out += t; afterConsonant = false;
  }
  if (afterConsonant && cfg.dravidian) {
    const last = toks[toks.length - 1]?.[0];
    if (cfg.special.chillu) {
      const chillu = { n: 0x0d7b, N: 0x0d7a, r: 0x0d7c, l: 0x0d7d, L: 0x0d7e }[last];
      if (chillu) out = [...out].slice(0, -1).join('') + String.fromCodePoint(chillu);
      else if (last === 'm') out = [...out].slice(0, -1).join('') + ch(cfg, ANUSVARA);
      else out += ch(cfg, VIRAMA);
    } else out += ch(cfg, VIRAMA);
  }
  return out;
}

// Native word → plain English letters as most people would write them (inherent vowels spelled out).
const REV_CONS = {
  0x15: 'k', 0x16: 'kh', 0x17: 'g', 0x18: 'gh', 0x19: 'ng', 0x1a: 'ch', 0x1b: 'chh', 0x1c: 'j', 0x1d: 'jh', 0x1e: 'ny',
  0x1f: 't', 0x20: 'th', 0x21: 'd', 0x22: 'dh', 0x23: 'n', 0x24: 't', 0x25: 'th', 0x26: 'd', 0x27: 'dh', 0x28: 'n', 0x29: 'n',
  0x2a: 'p', 0x2b: 'ph', 0x2c: 'b', 0x2d: 'bh', 0x2e: 'm', 0x2f: 'y', 0x30: 'r', 0x31: 'r', 0x32: 'l', 0x33: 'l', 0x34: 'zh',
  0x35: 'v', 0x36: 'sh', 0x37: 'sh', 0x38: 's', 0x39: 'h',
  0x58: 'q', 0x59: 'kh', 0x5a: 'g', 0x5b: 'z', 0x5c: 'r', 0x5d: 'rh', 0x5e: 'f', 0x5f: 'y', 0x71: 'v', 0x70: 'r',
};
const REV_VOWEL = {
  0x05: 'a', 0x06: 'aa', 0x07: 'i', 0x08: 'ee', 0x09: 'u', 0x0a: 'oo', 0x0b: 'ri', 0x0c: 'li', 0x0e: 'e', 0x0f: 'e', 0x10: 'ai',
  0x12: 'o', 0x13: 'o', 0x14: 'au', 0x3e: 'aa', 0x3f: 'i', 0x40: 'ee', 0x41: 'u', 0x42: 'oo', 0x43: 'ri', 0x46: 'e', 0x47: 'e',
  0x48: 'ai', 0x4a: 'o', 0x4b: 'o', 0x4c: 'au', 0x57: 'au', 0x62: 'li', 0x63: 'li', 0x45: 'e', 0x49: 'o', 0x11: 'o', 0x0d: 'e',
};
const CHILLU = { 0x0d7a: 'n', 0x0d7b: 'n', 0x0d7c: 'r', 0x0d7d: 'l', 0x0d7e: 'l', 0x0d7f: 'k', 0x0d54: 'm', 0x0d55: 'y', 0x0d56: 'zh' };

function scriptOf(cp) {
  for (const [name, base] of Object.entries(BASE)) if (cp >= base && cp < base + 0x80) return [name, base];
  return null;
}

/** "अच्छा" → "achchhaa" (inherent vowels spelled as 'a'). Used to compare with what people type. */
export function brahmicToRoman(word) {
  let out = '';
  let pendingA = false;
  const chars = [...word];
  for (let ci = 0; ci < chars.length; ci++) {
    const c = chars[ci];
    const cp = c.codePointAt(0);
    if (CHILLU[cp]) { if (pendingA) out += 'a'; pendingA = false; out += CHILLU[cp]; continue; }
    if (cp === 0x09f0) { if (pendingA) out += 'a'; out += 'r'; pendingA = true; continue; }
    if (cp === 0x09f1) { if (pendingA) out += 'a'; out += 'w'; pendingA = true; continue; }
    const s = scriptOf(cp);
    if (!s) { if (pendingA) out += 'a'; pendingA = false; out += c; continue; }
    const off = cp - s[1];
    if (REV_CONS[off]) { if (pendingA) out += 'a'; out += REV_CONS[off]; pendingA = true; continue; }
    if (off === VIRAMA) { pendingA = false; continue; }
    if (off === NUKTA) {
      // ज़ → z, फ़ → f, ड़ → r
      if (out.endsWith('j')) out = out.slice(0, -1) + 'z';
      else if (out.endsWith('ph')) out = out.slice(0, -2) + 'f';
      // ड़/ढ़ are written d/dh as often as r/rh: keep d (people's own spellings add r)
      else if (out.endsWith('k')) out = out.slice(0, -1) + 'q';
      continue;
    }
    if (REV_VOWEL[off]) { out += REV_VOWEL[off]; pendingA = false; continue; }
    if (off === ANUSVARA || off === 0x01) {
      if (pendingA) out += 'a';
      pendingA = false;
      const next = (chars[ci + 1]?.codePointAt(0) ?? 0) - s[1];
      out += s[0] === 'mlym' || (next >= 0x2a && next <= 0x2e) ? 'm' : 'n';
      continue;
    }
    if (off === VISARGA) { if (pendingA) out += 'a'; pendingA = false; out += 'h'; continue; }
    if (off === 0x3a || off === 0x3b) { pendingA = false; continue; }
    if (pendingA) out += 'a';
    pendingA = false;
  }
  if (pendingA) out += 'a';
  return out.replace(/jny/g, 'gy');
}

// ---------------------------------------------------------------------------------------------------------------
// The loose key. Applied both to what people type and to each word's spellings, so the many ways of writing a
// word in English letters meet in one place. It forgets: long and short vowels, aspiration (t/th), doubled letters,
// most 'a's (Hindi's silent a), and a final nasal.
export function looseKey(roman, code) {
  let s = String(roman).toLowerCase().replace(/[^a-z]/g, '');
  const meta = TYPING_LANGUAGES[code] || {};
  s = s.replace(/zh/g, 'l').replace(/x/g, 'ks').replace(/q/g, 'k').replace(/w/g, 'v').replace(/z/g, 'j').replace(/f/g, 'p');
  s = s.replace(/ph/g, 'p');
  s = s.replace(/([bcdgjklmnprstvy])h+/g, '$1');
  s = s.replace(/ngng|nng/g, 'ng').replace(/ng(?=[kg])/g, 'n').replace(/n[yj]/g, 'n');
  s = s.replace(/ee|ii|ie|ea/g, 'i').replace(/oo|uu/g, 'u').replace(/ai|ay|ae|ei|ey/g, 'e').replace(/au|ou|ow|aw|oa/g, 'o');
  if (meta.script === 'beng' || meta.script === 'orya') s = s.replace(/v/g, 'b').replace(/o/g, 'a');
  if (meta.script === 'beng' || meta.script === 'orya') s = s.replace(/ks/g, 'k');
  if (meta.script === 'taml') s = s.replace(/g/g, 'k').replace(/[js]/g, 'c').replace(/d/g, 't').replace(/b/g, 'p').replace(/tr/g, 'r');
  if (meta.script === 'mlym') s = s.replace(/d/g, 't');
  s = s.replace(/(.)\1+/g, '$1');
  const first = s[0] || '';
  s = first + s.slice(1).replace(/a/g, '');
  s = s.replace(/([eiouy])n$/, '$1').replace(/([eiou])m$/, '$1');
  s = s.replace(/(.)\1+/g, '$1');
  return s;
}

// Edit distance (small words, so plain dynamic programming is fine)
export function distance(a, b) {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}

// ---------------------------------------------------------------------------------------------------------------
// Greek (Greeklish)
const GREEK_TOKENS = [
  ['ps', 'ψ'], ['ks', 'ξ'], ['th', 'θ'], ['ch', 'χ'], ['kh', 'χ'], ['ou', 'ου'], ['mp', 'μπ'], ['nt', 'ντ'], ['gk', 'γκ'], ['gg', 'γγ'],
  ['a', 'α'], ['b', 'β'], ['c', 'κ'], ['d', 'δ'], ['e', 'ε'], ['f', 'φ'], ['g', 'γ'], ['h', 'η'], ['i', 'ι'], ['j', 'τζ'], ['k', 'κ'],
  ['l', 'λ'], ['m', 'μ'], ['n', 'ν'], ['o', 'ο'], ['p', 'π'], ['q', 'κ'], ['r', 'ρ'], ['s', 'σ'], ['t', 'τ'], ['u', 'υ'], ['v', 'β'],
  ['w', 'ω'], ['x', 'χ'], ['y', 'υ'], ['z', 'ζ'], ['8', 'θ'], ['3', 'ξ'], ['9', 'θ'],
];
export function greekFromRoman(word) {
  const lower = word.toLowerCase();
  let out = '';
  for (let i = 0; i < lower.length;) {
    const hit = GREEK_TOKENS.find(([t]) => lower.startsWith(t, i));
    if (!hit) { out += lower[i]; i++; continue; }
    out += hit[1]; i += hit[0].length;
  }
  out = out.replace(/σ$/, 'ς');
  if (word[0] && word[0] !== word[0].toLowerCase()) out = out[0].toUpperCase() + out.slice(1);
  return out;
}
const stripMarks = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').normalize('NFC');
export function greekKey(s) {
  // Works for Greek words and for Greeklish
  let x = stripMarks(String(s).toLowerCase()).replace(/ς/g, 'σ').replace(/([αε])υ/g, '$1v').replace(/([ae])u/g, '$1v');
  x = x.replace(/ου/g, 'u').replace(/αι/g, 'e').replace(/ει|οι|υι|η|ι|υ/g, 'i').replace(/ω|ο/g, 'o').replace(/μπ/g, 'b').replace(/ντ/g, 'd').replace(/γκ|γγ/g, 'g');
  const map = { α: 'a', β: 'v', γ: 'g', δ: 'd', ε: 'e', ζ: 'z', θ: '8', κ: 'k', λ: 'l', μ: 'm', ν: 'n', ξ: 'ks', π: 'p', ρ: 'r', σ: 's', τ: 't', φ: 'f', χ: 'x', ψ: 'ps' };
  x = [...x].map((c) => map[c] ?? c).join('');
  x = x.replace(/th/g, '8').replace(/ch|kh/g, 'x').replace(/ou/g, 'u').replace(/ai/g, 'e').replace(/ei|oi|y|h/g, 'i').replace(/w/g, 'o')
    .replace(/mp/g, 'b').replace(/nt/g, 'd').replace(/gk|gg/g, 'g').replace(/3/g, 'ks').replace(/9/g, '8');
  return x.replace(/(.)\1+/g, '$1');
}

// ---------------------------------------------------------------------------------------------------------------
// Vietnamese Telex: "vieejt" → "việt", "dduwowcj" → "được", "hoaf" → "hòa"
const TONES = { s: '́', f: '̀', r: '̉', x: '̃', j: '̣' };
const VI_VOWELS = 'aăâeêioôơuưy';
export function telex(word) {
  if (!/^[a-zA-Z]+$/.test(word)) return word;
  const upperFirst = word[0] !== word[0].toLowerCase();
  let w = word.toLowerCase();
  let tone = null;
  // A tone key at the end (or right after the vowels) sets the tone; typing it twice keeps the letter.
  let m = w.match(/^(.*[aeiouy].*?)([sfrxj])([^aeiouy]*)$/);
  if (m && !/[sfrxj]{2}$/.test(w) && m[1].replace(/[^aeiouy]/g, '').length) {
    const rest = m[3];
    if (/^(c|ch|m|n|ng|nh|p|t)?$/.test(rest)) { tone = m[2]; w = m[1] + rest; }
  } else if (/([sfrxj])\1$/.test(w)) w = w.slice(0, -1);
  if (w.endsWith('z')) w = w.slice(0, -1);
  w = w.replace(/dd/g, 'đ').replace(/aa/g, 'â').replace(/ee/g, 'ê').replace(/oo/g, 'ô')
    .replace(/uow/g, 'ươ').replace(/uwow/g, 'ươ').replace(/uwo/g, 'ươ').replace(/aw/g, 'ă').replace(/ow/g, 'ơ').replace(/uw/g, 'ư').replace(/w/g, 'ư');
  // w after the vowels of a syllable ("tuongw") is common too
  if (tone) {
    const chars = [...w];
    const idx = toneIndex(chars);
    if (idx >= 0) chars[idx] = (chars[idx] + TONES[tone]).normalize('NFC');
    w = chars.join('');
  }
  return upperFirst ? w[0].toUpperCase() + w.slice(1) : w;
}
function toneIndex(chars) {
  const isV = (c) => VI_VOWELS.includes(c);
  let start = chars.findIndex(isV);
  if (start < 0) return -1;
  // "qu" and "gi" count as consonants
  if (start > 0 && ((chars[start - 1] === 'q' && chars[start] === 'u') || (chars[start - 1] === 'g' && chars[start] === 'i' && isV(chars[start + 1] || '')))) start++;
  let end = start;
  while (end < chars.length && isV(chars[end])) end++;
  const cluster = chars.slice(start, end);
  const marked = cluster.findIndex((c) => 'ăâêôơư'.includes(c));
  if (marked >= 0) {
    // ươ takes the tone on ơ
    if (cluster[marked] === 'ư' && cluster[marked + 1] === 'ơ') return start + marked + 1;
    return start + marked;
  }
  if (cluster.length === 1) return start;
  const closed = end < chars.length;
  if (cluster.length === 3) return start + 1;
  return closed ? end - 1 : start;
}

// ---------------------------------------------------------------------------------------------------------------
// Tibetan (Sikkimese) from Wylie letters: "bkra shis" → "བཀྲ་ཤིས"
const TIB = {
  k: 0x0f40, kh: 0x0f41, g: 0x0f42, ng: 0x0f44, c: 0x0f45, ch: 0x0f46, j: 0x0f47, ny: 0x0f49, t: 0x0f4f, th: 0x0f50, d: 0x0f51,
  n: 0x0f53, p: 0x0f54, ph: 0x0f55, b: 0x0f56, m: 0x0f58, ts: 0x0f59, tsh: 0x0f5a, dz: 0x0f5b, w: 0x0f5d, zh: 0x0f5e, z: 0x0f5f,
  "'": 0x0f60, y: 0x0f61, r: 0x0f62, l: 0x0f63, sh: 0x0f64, s: 0x0f66, h: 0x0f67,
};
const TIB_SUB = { y: 0x0fb1, r: 0x0fb2, l: 0x0fb3, w: 0x0fad };
const TIB_VOWEL = { i: 0x0f72, u: 0x0f74, e: 0x0f7a, o: 0x0f7c };
const TIB_TOKENS = Object.keys(TIB).sort((a, b) => b.length - a.length);
export function tibetanFromWylie(syllable) {
  const s = syllable.toLowerCase();
  const cons = [];
  let i = 0;
  const take = () => { const t = TIB_TOKENS.find((x) => s.startsWith(x, i)); if (t) { i += t.length; } return t; };
  while (i < s.length && !'aeiou'.includes(s[i])) { const t = take(); if (!t) return syllable; cons.push(t); }
  const vowel = s[i] || '';
  if (vowel) i++;
  const tail = [];
  while (i < s.length) { if ('aeiou'.includes(s[i])) return syllable; const t = take(); if (!t) return syllable; tail.push(t); }
  const sub = (t) => String.fromCodePoint(TIB_SUB[t] ?? TIB[t] + 0x50);
  const full = (t) => String.fromCodePoint(TIB[t]);
  let head = '';
  if (!cons.length) head = String.fromCodePoint(0x0f68);
  else {
    let rest = [...cons];
    let subscript = '';
    if (rest.length >= 2 && TIB_SUB[rest.at(-1)]) subscript = sub(rest.pop());
    if (rest.length === 1) head = full(rest[0]);
    else if (rest.length === 2 && ['r', 'l', 's'].includes(rest[0])) head = full(rest[0]) + sub(rest[1]);
    else if (rest.length === 2) head = full(rest[0]) + full(rest[1]);
    else head = full(rest[0]) + (['r', 'l', 's'].includes(rest[1]) ? full(rest[1]) + sub(rest[2]) : full(rest[1]) + full(rest[2]));
    head += subscript;
  }
  return head + (vowel && vowel !== 'a' ? String.fromCodePoint(TIB_VOWEL[vowel]) : '') + tail.map(full).join('');
}

// ---------------------------------------------------------------------------------------------------------------
// Latin languages: put accents back ("manana" → "mañana", "fuer" → "für")
export function plainKey(word, code) {
  let w = String(word).toLowerCase();
  if (code === 'de') w = w.replace(/ß/g, 'ss');
  w = stripMarks(w).replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/đ/g, 'd');
  return w;
}

// ---------------------------------------------------------------------------------------------------------------
// The word list: one native word per line, most common first, optionally followed by a tab and the comma-separated
// spellings people used for it in English letters (only those the loose key wouldn't find anyway).
export function parseWordList(text) {
  const words = [], spellings = [];
  for (const line of String(text || '').split('\n')) {
    if (!line) continue;
    const [w, alts] = line.split('\t');
    words.push(w);
    spellings.push(alts ? alts.split(',') : []);
  }
  return { words, spellings };
}

function keyFor(code, kind, roman) {
  if (kind === 'greek') return greekKey(roman);
  if (kind === 'accents' || kind === 'telex') return plainKey(roman, code);
  return looseKey(roman, code);
}

function romanOf(code, kind, word) {
  if (kind === 'brahmic') return brahmicToRoman(word);
  if (kind === 'greek') return greekKey(word);
  return plainKey(word, code);
}

/**
 * Make a transliterator for one language. `wordList` is the text of data/<code>.js (may be empty).
 * `learned` is this person's own picks: { roman: native } (and roman: '' for "keep in English").
 */
export function createTransliterator(code, wordList = '', learned = {}) {
  const meta = TYPING_LANGUAGES[code];
  if (!meta) return null;
  const kind = meta.kind;
  const { words, spellings } = parseWordList(wordList);
  const index = new Map(); // key → [word index]
  const romans = [];
  const add = (key, i) => { if (!key) return; const l = index.get(key); if (!l) index.set(key, [i]); else if (!l.includes(i)) l.push(i); };
  for (let i = 0; i < words.length; i++) {
    const r = romanOf(code, kind, words[i]);
    romans.push(r);
    add(keyFor(code, kind, r), i);
    for (const sp of spellings[i]) add(keyFor(code, kind, sp), i);
    // Malayalam ന്ദ and ന്റ sound like "nn" and "nd"
    if (code === 'ml') add(keyFor(code, kind, r.replace(/nd/g, 'nn').replace(/nr/g, 'nd')), i);
    if (code === 'de') add(plainKey(words[i].toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue'), code), i);
  }
  const wordSet = new Map(words.map((w, i) => [kind === 'accents' || kind === 'telex' ? w.toLowerCase() : w, i]));
  let sortedKeys = null;
  const keysByPrefix = () => (sortedKeys ||= [...index.keys()].sort());
  const mine = { ...learned };

  const rules = (roman) => {
    if (kind === 'brahmic') return brahmicFromRoman(roman, code);
    if (kind === 'greek') return greekFromRoman(roman);
    if (kind === 'telex') return telex(roman);
    if (kind === 'tibetan') return tibetanFromWylie(roman);
    return roman;
  };

  const caseLike = (typed, word) => {
    if (kind === 'brahmic' || kind === 'tibetan') return word;
    if (typed.length > 1 && typed === typed.toUpperCase()) return word.toUpperCase();
    if (typed[0] && typed[0] !== typed[0].toLowerCase()) return word[0].toUpperCase() + word.slice(1);
    return word;
  };

  /**
   * Candidates for one typed word, best first: [{ text, auto }] where `auto` says whether the first one is sure
   * enough to replace the word when the person presses space. Always ends with nothing English; the caller adds
   * the typed word itself as the "keep in English" choice.
   */
  function suggest(typed, { limit = 5, complete = true } = {}) {
    const raw = String(typed || '');
    if (!raw || !/^[A-Za-z'0-9]+$/.test(raw) || (kind !== 'greek' && /\d/.test(raw))) return { list: [], auto: false };
    const lower = raw.toLowerCase();
    const scored = new Map();
    const push = (text, score) => { if (!text) return; const prev = scored.get(text); if (prev == null || score > prev) scored.set(text, score); };
    const ruled = rules(raw);
    if (kind === 'tibetan') return { list: [ruled], auto: ruled !== raw };
    if (kind === 'latin') return { list: [], auto: false };
    const learnedPick = mine[lower];
    const keep = learnedPick === '';
    if (learnedPick) push(learnedPick, 1000);

    const keys = new Set([keyFor(code, kind, lower)]);
    if (kind === 'accents' && code === 'de') keys.add(plainKey(lower.replace(/ae/g, 'ä').replace(/oe/g, 'ö').replace(/ue/g, 'ü'), code));
    if (kind === 'greek' && /u/.test(lower.replace(/ou/g, ''))) keys.add(greekKey(lower.replace(/(^|[^oae])u/g, '$1i')));
    if (kind === 'greek' && /[ae]f/.test(lower)) keys.add(greekKey(lower.replace(/([ae])f/g, '$1v')));
    if (kind === 'telex') keys.add(plainKey(ruled, code));
    let exactHits = 0;
    for (const key of keys) {
      for (const i of index.get(key) || []) {
        exactHits++;
        const w = words[i];
        // closeness to the spellings people really use for this word, then how common it is
        const r0 = romans[i];
        const forms = [r0, ...spellings[i]];
        if (kind === 'brahmic') {
          // Hindi-like languages drop the last 'a' ("kal", not "kala"); people also write long vowels short
          const noA = r0.replace(/([^aeiou])a$/, '$1');
          forms.push(noA, noA.replace(/aa/g, 'a').replace(/ee/g, 'i').replace(/oo/g, 'u'));
        }
        let best = Infinity;
        forms.forEach((f, n) => { best = Math.min(best, distance(lower, f.toLowerCase()) + (kind === 'brahmic' && n === forms.length - 1 ? 0.5 : 0)); });
        const attested = spellings[i].some((f) => f.toLowerCase() === lower) || romans[i] === lower;
        const freq = -Math.log2(i + 2);
        let score = 40 - best * 6 + freq * 1.5 + (attested ? 12 : 0) + (w === ruled ? 6 : 0);
        if (kind === 'accents' || kind === 'telex') score = 40 + freq * 2 + (w.toLowerCase() === lower ? 8 : 0);
        push(caseLike(raw, w), score);
      }
    }
    // The rules' own spelling is a fallback for names and rare words
    if (kind === 'telex' && ruled !== raw) push(ruled, 2000);
    else if (kind !== 'accents') push(ruled, exactHits ? -50 : 30);
    // Word completions: "nama" → नमस्ते
    const typedKey = [...keys][0];
    let completions = [];
    if (complete && typedKey.length >= 3 && kind !== 'accents' && kind !== 'telex') {
      const ks = keysByPrefix();
      let lo = 0, hi = ks.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (ks[mid] < typedKey) lo = mid + 1; else hi = mid; }
      const found = [];
      for (let j = lo; j < ks.length && ks[j].startsWith(typedKey) && found.length < 400; j++) if (ks[j] !== typedKey) found.push(...index.get(ks[j]));
      completions = found.sort((a, b) => a - b).map((i) => words[i]).filter((w) => !scored.has(w)).slice(0, 2);
    }
    // Completions come after the words that match what was typed, never first
    const list = [...[...scored.entries()].sort((a, b) => b[1] - a[1]).map(([t]) => t), ...completions];
    let auto = list.length > 0 && list[0] !== raw && !completions.includes(list[0]);
    if (kind === 'accents') {
      // Put accents back only when the plain spelling isn't a word of its own: "manana" → "mañana", "que" stays.
      // Italian subtitles often drop a final accent ("perche"), so there a close count is enough.
      const own = wordSet.get(lower);
      const accented = list.find((w) => w.toLowerCase() !== lower);
      const top = accented == null ? null : wordSet.get(accented.toLowerCase());
      const finalAccent = code === 'it' && accented && lower.length >= 3 && plainKey(accented, code) === lower && stripMarks(accented.slice(0, -1)).toLowerCase() === lower.slice(0, -1);
      auto = !!learnedPick || (accented != null && top != null && (own == null || own > 4 * (top + 1) || (finalAccent && top < 3 * (own + 1))));
      if (auto && !learnedPick) { list.splice(list.indexOf(accented), 1); list.unshift(accented); }
    }
    if (kind === 'telex') auto = ruled !== raw || !!learnedPick;
    // A word this person keeps in English stays English (the choices are still offered)
    if (keep) auto = false;
    return { list: list.slice(0, limit), auto, keep };
  }

  return {
    code,
    kind,
    size: words.length,
    suggest,
    rules,
    /** Remember this person's pick for a typed word ('' keeps it in English). */
    learn(typed, pick) { mine[String(typed).toLowerCase()] = pick; },
    forget(typed) { delete mine[String(typed).toLowerCase()]; },
    learned: () => ({ ...mine }),
  };
}
