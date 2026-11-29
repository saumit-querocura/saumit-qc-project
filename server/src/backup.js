// Automatic, consistent SQLite snapshots (VACUUM INTO) so the team never loses its data.
import fs from 'node:fs';
import path from 'node:path';
import { db, DB_PATH } from './db.js';

export const BACKUP_DIR = process.env.QC_BACKUP_DIR || path.join(path.dirname(DB_PATH), 'backups');
const KEEP = Number(process.env.QC_BACKUP_KEEP || 14);

export function createBackup(label = 'auto') {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const file = path.join(BACKUP_DIR, `xfactor-${label}-${stamp}.db`);
  db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  prune();
  return file;
}

export function listBackups() {
  if (!fs.existsSync(BACKUP_DIR)) return [];
  return fs.readdirSync(BACKUP_DIR).filter((f) => f.endsWith('.db')).map((f) => {
    const st = fs.statSync(path.join(BACKUP_DIR, f));
    return { name: f, size: st.size, created_at: st.mtime.toISOString() };
  }).sort((a, b) => b.created_at.localeCompare(a.created_at));
}

function prune() {
  const auto = listBackups().filter((b) => b.name.includes('-auto-'));
  for (const b of auto.slice(KEEP)) fs.rmSync(path.join(BACKUP_DIR, b.name), { force: true });
}

/** Back up at start-up if the newest automatic backup is older than a day, then every 24 hours. */
export function startBackupSchedule() {
  const run = () => {
    try {
      const last = listBackups().find((b) => b.name.includes('-auto-'));
      if (!last || Date.now() - new Date(last.created_at).getTime() > 23 * 3600e3) {
        const f = createBackup('auto');
        console.log(`Backup written: ${f}`);
      }
    } catch (e) {
      console.error('Backup failed', e);
    }
  };
  run();
  return setInterval(run, 3600e3);
}

export function integrityOk() {
  try { return db.prepare('PRAGMA quick_check').get().quick_check === 'ok'; } catch { return false; }
}
