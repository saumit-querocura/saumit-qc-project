// Turn an encrypted off-site backup (.db.xfb) back into a normal SQLite file.
//   QC_BACKUP_KEY="your passphrase" node scripts/decrypt-backup.mjs day-03.db.xfb team-7.db
// Then check it:  node scripts/decrypt-backup.mjs --check team-7.db
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { decrypt } from '../src/offsite.js';

const [a, b] = process.argv.slice(2);
if (a === '--check' && b) {
  const db = new DatabaseSync(b, { readOnly: true });
  const ok = db.prepare('PRAGMA integrity_check').get().integrity_check;
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all().map((t) => t.name);
  console.log(`integrity: ${ok}\ntables: ${tables.join(', ')}`);
  process.exit(ok === 'ok' ? 0 : 1);
}
if (!a || !b) { console.error('Usage: QC_BACKUP_KEY=... node scripts/decrypt-backup.mjs <in.db.xfb> <out.db>   |   --check <file.db>'); process.exit(2); }
if (!process.env.QC_BACKUP_KEY) { console.error('Set QC_BACKUP_KEY to the passphrase the backups were made with.'); process.exit(2); }
try {
  fs.writeFileSync(b, decrypt(fs.readFileSync(a), process.env.QC_BACKUP_KEY), { flag: 'wx' });
  console.log(`Decrypted to ${b}. Check it with: node scripts/decrypt-backup.mjs --check ${b}`);
} catch (e) {
  console.error(e.code === 'EEXIST' ? `${b} already exists; choose another name.` : `Could not decrypt: ${e.message} (wrong passphrase or damaged file)`);
  process.exit(1);
}
