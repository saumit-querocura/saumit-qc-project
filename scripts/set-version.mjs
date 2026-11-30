// Sets the same version in the desktop app, the UI and the team server.
//   node scripts/set-version.mjs 1.7.0
import { readFileSync, writeFileSync } from 'node:fs';

const v = process.argv[2];
if (!/^\d+\.\d+\.\d+$/.test(v || '')) {
  console.error('Usage: node scripts/set-version.mjs <major.minor.patch>');
  process.exit(1);
}
for (const f of ['desktop/package.json', 'client/package.json', 'server/package.json']) {
  const pkg = JSON.parse(readFileSync(f, 'utf8'));
  pkg.version = v;
  writeFileSync(f, JSON.stringify(pkg, null, 2) + '\n');
  console.log(`${f} → ${v}`);
}
console.log('Remember to add highlights for this version to CHANGES in client/src/components/Launch.jsx.');
