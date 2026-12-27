// Builds src/locales/full/<code>.js from the machine translations in i18n-src/mt/<code>.json
// (made from the catalog of scripts/extract-strings.mjs) plus reviewed translations in i18n-src/fixes/<code>.json
// ({ register, glossary, keep, strings, templates }: a fix replaces the machine text; "keep" lists English that stays
// as it is, such as product names). scripts/check-locales.mjs reports what is still missing.
// Hand-written dictionaries in the app still win at runtime. Run: node scripts/build-locales.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extract } from './extract-strings.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CODES = ['hi', 'pt', 'as', 'bn', 'gu', 'kn', 'mr', 'ml', 'mni', 'or', 'sip', 'ta', 'te', 'es', 'fr', 'de', 'el', 'it', 'id', 'fil', 'vi'];
const BRANDS = ['Agram', 'QueroCura', 'Google', 'Windows', 'Android', 'Microsoft', 'WhatsApp', 'GST', 'TDS'];
const readJson = (file) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null);

// Templates that build CSS classes, URLs or markdown are not text anyone reads
export const NOT_TEXT = (en) => /^(url\(|!\[)/.test(en) || /\b(btn|sm|nb|icon|chip|row|card|wrap|is|has)-?\b.*\{\d+\}|^[a-z0-9 {}_-]+$/.test(en) && !/[A-Z.?!:,]/.test(en) && /-|\b(btn|sm)\b/.test(en);
const LATIN = new Set(['pt', 'es', 'fr', 'de', 'it', 'id', 'fil', 'vi']);
// Fragments that continue a sentence (“just edited this page.”) keep their lower-case start
function tidy(code, en, out) {
  let o = out.trim();
  if (LATIN.has(code) && /^[a-z]/.test(en) && /^\p{Lu}\p{Ll}/u.test(o)) o = o[0].toLocaleLowerCase(code) + o.slice(1);
  if (/^[A-Z]/.test(en) && /^\p{Ll}/u.test(o) && LATIN.has(code)) o = o[0].toLocaleUpperCase(code) + o.slice(1);
  if (!/[.!?…:]$/.test(en.trim()) && /[.]$/.test(o) && !/\.\.$/.test(o)) o = o.slice(0, -1);
  // Typography the source already uses: a real ellipsis, no “pag - uugnay” hyphen spacing, no “( ikaw)”
  if (en.includes('…')) o = o.replace(/\.\.\.|\. \. \./g, '…');
  if (code === 'fil' && !/ [-–] /.test(en)) o = o.replace(/(\p{L}) - (\p{L})/gu, '$1-$2');
  if (code === 'id') o = o.replace(/(\p{L}+) - (\1)/giu, '$1-$2'); // reduplication: “komentar - komentar”
  if (!/\( | \)/.test(en)) o = o.replace(/\( +/g, '(').replace(/ +\)/g, ')');
  return o;
}

// Indian-language output must really be in that script (machine translation sometimes echoes or invents text)
const SCRIPTS = { hi: /[\u0900-\u097F]/gu, mr: /[\u0900-\u097F]/gu, bn: /[\u0980-\u09FF]/gu, as: /[\u0980-\u09FF]/gu, mni: /[\u0980-\u09FF]/gu, gu: /[\u0A80-\u0AFF]/gu, or: /[\u0B00-\u0B7F]/gu, ta: /[\u0B80-\u0BFF]/gu, te: /[\u0C00-\u0C7F]/gu, kn: /[\u0C80-\u0CFF]/gu, ml: /[\u0D00-\u0D7F]/gu };
export function inScript(code, en, out) {
  const re = SCRIPTS[code];
  if (!re) return true;
  const kept = new Set(en.match(/[A-Za-z][\w'’-]*/g) || []);
  const foreign = (out.match(/[A-Za-z][\w'’-]*/g) || []).filter((w) => !kept.has(w) && !/^(Agram|QueroCura|Google|Windows|Android|Microsoft|WhatsApp|GST|TDS|PDF|CSV|OK|ID|URL|PIN|OTP|AI)$/.test(w));
  const native = (out.match(re) || []).length;
  if (foreign.length > 1) return false;
  if (code === 'mni') { // Manipuri machine translation is weak on short phrases: keep only fuller sentences
    if (en.trim().split(/\s+/).length < 4) return false;
    if (/শেখ|হাসিনা|ফরেক্স|লাইভ ফিড/.test(out)) return false;
  }
  return native >= Math.min(2, (en.match(/[A-Za-z]/g) || []).length);
}

// One word for each main thing. Machine translation calls a Hindi task “कार्य” in one place and “टास्क” in another;
// the reviewed text says “टास्क”. Compounds (कार्यक्रम, कार्यक्षेत्र) and working days (कार्य दिवस) are other words.
function sameWords(code, en, out) {
  if (code !== 'hi' || !/\b(?:sub)?tasks?\b/i.test(en)) return out;
  return out.replace(/(?<![\p{L}\p{M}])कार्य(?:ों)?(?![\p{L}\p{M}]|\s+(?:दिवस|दिन|सप्ताह))/gu, 'टास्क');
}

export function usable(en, out, template = false) {
  if (typeof out !== 'string') return false;
  const o = out.trim();
  if (!o || o === en.trim()) return false;
  if (o.length > en.length * 3 + 30) return false; // runaway output
  if (/(\b\S+\b)(\s+\1){3,}/u.test(o)) return false; // repeated words
  for (const b of BRANDS) if (en.includes(b) && !o.includes(b)) return false;
  if (template) for (const m of new Set(en.match(/\{\d+\}/g) || [])) if (o.split(m).length !== 2) return false;
  if (/[<>]/.test(o) && !/[<>]/.test(en)) return false;
  // a number the English does not have was invented by the model ("Due today" -> "2 today")
  const digits = (x) => (x.replace(/\{\d+\}/g, '').match(/\d+/g) || []).sort().join(',');
  if (digits(o) !== digits(en) && !digits(en)) return false;
  return true;
}

export const LOCALE_CODES = CODES;

export function build({ write = true } = {}) {
  const { strings, templates } = extract();
  const report = {};
  for (const code of CODES) {
    const mt = readJson(path.join(root, 'i18n-src', 'mt', `${code}.json`)) || { strings: {}, templates: {} };
    const fixes = readJson(path.join(root, 'i18n-src', 'fixes', `${code}.json`)) || { strings: {}, templates: {} };
    const d = {}, t = [];
    for (const en of strings.keys()) {
      const fixed = fixes.strings?.[en];
      const out = fixed ?? (mt.strings?.[en] != null ? sameWords(code, en, tidy(code, en, mt.strings[en])) : null);
      if (usable(en, out) && (fixed != null || inScript(code, en, out))) d[en] = out.trim();
    }
    for (const en of templates.keys()) {
      if (NOT_TEXT(en)) continue;
      const fixed = fixes.templates?.[en];
      const out = fixed ?? (mt.templates?.[en] != null ? sameWords(code, en, tidy(code, en, mt.templates[en])) : null);
      if (usable(en, out, true) && (fixed != null || inScript(code, en, out))) t.push([en, out.trim()]);
    }
    const body = `// Generated by scripts/build-locales.mjs from i18n-src/. Do not edit: fix translations in i18n-src/fixes/${code}.json.\nexport default ${JSON.stringify({ d, t })};\n`;
    report[code] = { strings: Object.keys(d).length, of: strings.size, templates: t.length, ofTemplates: templates.size, body };
    if (write) fs.writeFileSync(path.join(root, 'src', 'locales', 'full', `${code}.js`), body);
  }
  return report;
}

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) {
  const report = build();
  for (const [code, r] of Object.entries(report)) console.log(`${code.padEnd(4)} ${String(r.strings).padStart(5)}/${r.of} strings  ${String(r.templates).padStart(4)}/${r.ofTemplates} templates`);
}
