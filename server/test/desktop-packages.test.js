// The Windows app runs this same server when a computer hosts its own team, with the desktop app's own
// package list. Every package the server loads at start-up must be in that list, or hosting fails to start
// ("Cannot find package …"). Optional features load their package only when used (import() inside a function).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const desktop = JSON.parse(fs.readFileSync(path.join(root, '..', 'desktop', 'package.json'), 'utf8'));
const shipped = new Set(Object.keys(desktop.dependencies || {}));
const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? files(path.join(dir, e.name)) : e.name.endsWith('.js') ? [path.join(dir, e.name)] : []);

test('every package the server imports at start-up ships with the Windows app', () => {
  const missing = [];
  for (const f of files(path.join(root, 'src'))) {
    const src = fs.readFileSync(f, 'utf8');
    // Static imports only: `import x from 'pkg'`, `import 'pkg'`, `export … from 'pkg'`.
    for (const m of src.matchAll(/^\s*(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|^\s*import\s*['"]([^'"]+)['"]/gm)) {
      const spec = m[1] || m[2];
      if (spec.startsWith('.') || spec.startsWith('node:') || spec.startsWith('/')) continue;
      const pkg = spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0];
      if (!shipped.has(pkg)) missing.push(`${path.relative(root, f)} imports "${pkg}"`);
    }
  }
  assert.deepEqual(missing, [], 'Add these to desktop/package.json, or load them with import() only when used');
});
