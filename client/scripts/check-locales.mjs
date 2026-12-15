// Reports, per interface language, which English text the app can show has no translation yet: what people would
// still see in English. It counts what the app really uses: hand-written Hindi and Portuguese, the core files in
// src/locales/, the generated full dictionaries, and the "keep" lists (product names and the like that stay English).
//   node scripts/check-locales.mjs            summary per language
//   node scripts/check-locales.mjs --list hi  every missing string for Hindi
//   node scripts/check-locales.mjs --ci       GitHub annotations; fails only if src/locales/full is out of date
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extract } from './extract-strings.mjs';
import { build, LOCALE_CODES, NOT_TEXT } from './build-locales.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Languages the app offers only for its main screens for now
export const PARTIAL = new Set(['mni', 'sip']);

export async function coverage() {
  const { strings, templates } = extract();
  const { dictionaryFrom } = await import('../src/i18n-core.js');
  const { HI } = await import('../src/i18n-hi.js');
  const { PT } = await import('../src/i18n.js');
  const built = build({ write: false });
  // Text added after the generated dictionaries were made, merged in at runtime by src/i18n-full.js
  const extras = await Promise.all(['focus-music', 'task-privacy'].map(async (f) => (await import(path.join(root, 'src', 'locales', `${f}.js`))).default));
  const out = {};
  for (const code of LOCALE_CODES) {
    const fixes = JSON.parse(fs.existsSync(path.join(root, 'i18n-src', 'fixes', `${code}.json`)) ? fs.readFileSync(path.join(root, 'i18n-src', 'fixes', `${code}.json`), 'utf8') : '{}');
    const keep = new Set(fixes.keep || []);
    const corePath = path.join(root, 'src', 'locales', `${code}.js`);
    const core = fs.existsSync(corePath) ? dictionaryFrom((await import(corePath)).default) : {};
    const hand = code === 'hi' ? HI : code === 'pt' ? PT : {};
    const fullPath = path.join(root, 'src', 'locales', 'full', `${code}.js`);
    const committed = fs.existsSync(fullPath) ? fs.readFileSync(fullPath, 'utf8') : '';
    const { default: full } = await import(fullPath);
    const tpl = new Set([...full.t, ...extras.flatMap((e) => e[code]?.t || [])].map(([en]) => en));
    const added = Object.assign({}, ...extras.map((e) => e[code]?.d || {}));
    const missing = [...strings.keys()].filter((en) => !(en in hand) && !(en in core) && !(en in full.d) && !(en in added) && !keep.has(en));
    const missingTemplates = [...templates.keys()].filter((en) => !NOT_TEXT(en) && !tpl.has(en) && !keep.has(en));
    out[code] = { total: strings.size, missing, totalTemplates: templates.size, missingTemplates, stale: committed !== built[code].body };
  }
  return out;
}

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) {
  const ci = process.argv.includes('--ci');
  const listAt = process.argv.indexOf('--list');
  const only = listAt > 0 ? process.argv[listAt + 1] : null;
  const report = await coverage();
  let stale = 0;
  for (const [code, r] of Object.entries(report)) {
    if (only && code !== only) continue;
    const pct = (100 * (r.total - r.missing.length) / r.total).toFixed(1);
    const line = `${code.padEnd(4)} ${pct.padStart(5)}%  ${String(r.missing.length).padStart(5)} strings and ${String(r.missingTemplates.length).padStart(3)} templates still in English${PARTIAL.has(code) ? '  (main screens only)' : ''}${r.stale ? '  STALE: run node scripts/build-locales.mjs' : ''}`;
    console.log(line);
    if (r.stale) stale++;
    if (ci && !PARTIAL.has(code) && (r.missing.length || r.missingTemplates.length)) {
      console.log(`::warning title=Untranslated text (${code})::${r.missing.length} strings and ${r.missingTemplates.length} templates have no ${code} translation. Run node client/scripts/check-locales.mjs --list ${code} and add them to client/i18n-src/fixes/${code}.json`);
    }
    if (only) { for (const en of r.missing) console.log('  ' + JSON.stringify(en)); for (const en of r.missingTemplates) console.log('  template ' + JSON.stringify(en)); }
  }
  if (stale) {
    if (ci) console.log(`::error title=Generated translations out of date::src/locales/full doesn't match i18n-src for ${stale} language(s). Run node client/scripts/build-locales.mjs and commit the result.`);
    process.exitCode = 1;
  }
}
