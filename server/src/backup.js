// Automatic, consistent SQLite snapshots (VACUUM INTO) so the team never loses its data.
import fs from 'node:fs';
import path from 'node:path';
import { db, DB_PATH, getSetting, setSetting, purgeWal } from './db.js';

export const BACKUP_DIR = process.env.QC_BACKUP_DIR || path.join(path.dirname(DB_PATH), 'backups');
const KEEP = Number(process.env.QC_BACKUP_KEEP || 14);

export function createBackup(label = 'auto') {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const file = path.join(BACKUP_DIR, `xfactor-${label}-${stamp}.db`);
  purgeWal();
  db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  prune();
  copyOffsite(file);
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

/**
 * Optional second copy of every automatic backup in another folder (for example a OneDrive,
 * Google Drive or USB folder), so the team's data survives if the host computer is lost.
 */
export function getCopyDir() { return process.env.QC_BACKUP_COPY_DIR || getSetting('backup_copy_dir', '') || ''; }
export function setCopyDir(dir) { setSetting('backup_copy_dir', dir || ''); }
let lastCopyError = null;
export const copyStatus = () => ({ dir: getCopyDir(), error: lastCopyError });
function copyOffsite(file) {
  const dir = getCopyDir();
  if (!dir) return;
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(file, path.join(dir, path.basename(file)));
    const copies = fs.readdirSync(dir).filter((f) => /^xfactor-auto-.*\.db$/.test(f)).sort().reverse();
    for (const f of copies.slice(KEEP)) fs.rmSync(path.join(dir, f), { force: true });
    lastCopyError = null;
  } catch (e) {
    lastCopyError = `Could not copy the backup to ${dir}: ${e.message}`;
    console.error(lastCopyError);
  }
}

/** Delete every X-factor backup here and in the offsite folder. Returns how many files were removed. */
export function purgeBackups() {
  let removed = 0;
  for (const dir of [BACKUP_DIR, getCopyDir()].filter(Boolean)) {
    try {
      for (const f of fs.readdirSync(dir)) {
        if (!/^xfactor-.*\.db$/.test(f)) continue;
        fs.rmSync(path.join(dir, f), { force: true });
        removed++;
      }
    } catch { /* folder missing or unreachable */ }
  }
  return removed;
}
