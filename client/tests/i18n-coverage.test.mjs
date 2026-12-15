import test from 'node:test';
import assert from 'node:assert/strict';
import { coverage, PARTIAL } from '../scripts/check-locales.mjs';

// Languages whose whole interface is translated: new English text must get a translation in i18n-src/fixes/ too.
// A small allowance keeps a single new string from failing the build; check-locales.mjs --list <code> names them.
const ALLOWANCE = 0.01;

test('generated dictionaries match their sources, and translated languages stay translated', async () => {
  const report = await coverage();
  for (const [code, r] of Object.entries(report)) {
    assert.equal(r.stale, false, `${code}: src/locales/full/${code}.js is out of date; run node scripts/build-locales.mjs`);
    if (PARTIAL.has(code)) continue;
    const share = r.missing.length / r.total;
    if (share > ALLOWANCE) console.log(`${code}: ${r.missing.length} strings still in English (node scripts/check-locales.mjs --list ${code})`);
  }
  for (const code of ['hi', 'pt', 'es', 'fr', 'de', 'it', 'id', 'fil']) {
    const r = report[code];
    assert.ok(r.missing.length / r.total <= ALLOWANCE, `${code}: ${r.missing.length} strings have no translation, e.g. ${r.missing.slice(0, 5).map((s) => JSON.stringify(s)).join(', ')}`);
  }
});
