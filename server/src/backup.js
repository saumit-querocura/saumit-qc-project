// Automatic, consistent SQLite snapshots (VACUUM INTO), one folder per team, so no team ever loses its data.
import fs from 'node:fs';
import path from 'node:path';
import { db, accounts, DATA_DIR, getSetting, setSetting, purgeWal, currentTeamId, forEachTeam, teamDbPath } from './db.js';
import { uploadBackup, teamKey, accountsKey, removeTeamCopies } from './offsite.js';

const BACKUP_ROOT = process.env.QC_BACKUP_DIR || path.join(DATA_DIR, 'backups');
const KEEP = Number(process.env.QC_BACKUP_KEEP || 14);
/** On the shared cloud server, team admins must never choose folders on the server's disk. */
export const CLOUD = process.env.QC_CLOUD === '1';

export const backupDir = () => path.join(BACKUP_ROOT, `team-${currentTeamId()}`);
const prefix = () => `xfactor-t${currentTeamId()}-`;

export function createBackup(label = 'auto') {
  const dir = backupDir();
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const file = path.join(dir, `${prefix()}${label}-${stamp}.db`);
  purgeWal();
  db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  prune();
  copyOffsite(file);
  if (label === 'auto') uploadBackup(teamKey(currentTeamId()), file);
  return file;
}

export function listBackups() {
  const dir = backupDir();
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith('.db')).map((f) => {
    const st = fs.statSync(path.join(dir, f));
    return { name: f, size: st.size, created_at: st.mtime.toISOString() };
  }).sort((a, b) => b.created_at.localeCompare(a.created_at));
}

function prune() {
  const auto = listBackups().filter((b) => b.name.includes('-auto-'));
  for (const b of auto.slice(KEEP)) fs.rmSync(path.join(backupDir(), b.name), { force: true });
}

/** Every team: back up if its newest automatic backup is older than a day. Checked hourly. */
export function startBackupSchedule() {
  // Look at files only (no database opened) to skip teams backed up today or unchanged since their last backup
  const needs = (id) => {
    const dir = path.join(BACKUP_ROOT, `team-${id}`);
    let newest = 0;
    try { for (const f of fs.readdirSync(dir)) if (f.includes('-auto-')) newest = Math.max(newest, fs.statSync(path.join(dir, f)).mtimeMs); } catch { /* none yet */ }
    if (Date.now() - newest < 23 * 3600e3) return false;
    const changed = Math.max(...[teamDbPath(id), `${teamDbPath(id)}-wal`].map((f) => { try { return fs.statSync(f).mtimeMs; } catch { return 0; } }));
    return !newest || changed > newest;
  };
  const run = () => { backupAccounts(); forEachTeam(() => createBackup('auto'), needs); };
  run();
  return setInterval(run, 3600e3);
}

// ---- the accounts database: logins, the list of teams and who is in which team --------------------------------
// Without it no team could be opened again, so it is backed up daily like the teams.
const accountsDir = () => path.join(BACKUP_ROOT, 'accounts');
export function listAccountBackups() {
  try {
    return fs.readdirSync(accountsDir()).filter((f) => f.endsWith('.db')).map((f) => ({ name: f, created_at: fs.statSync(path.join(accountsDir(), f)).mtime.toISOString() }))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  } catch { return []; }
}
export function backupAccounts(force = false) {
  const last = listAccountBackups()[0];
  if (!force && last && Date.now() - Date.parse(last.created_at) < 23 * 3600e3) return null;
  fs.mkdirSync(accountsDir(), { recursive: true });
  const file = path.join(accountsDir(), `xfactor-accounts-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.db`);
  try { accounts.exec('PRAGMA wal_checkpoint(PASSIVE)'); } catch { /* busy: the snapshot is still consistent */ }
  accounts.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  for (const b of listAccountBackups().slice(KEEP)) fs.rmSync(path.join(accountsDir(), b.name), { force: true });
  uploadBackup(accountsKey(), file);
  return file;
}

export function integrityOk() {
  try { return db.prepare('PRAGMA quick_check').get().quick_check === 'ok'; } catch { return false; }
}

/**
 * Optional second copy of every automatic backup in another folder (for example a OneDrive,
 * Google Drive or USB folder) when a team hosts X-factor on its own computer. Not available in the cloud.
 */
export function getCopyDir() { return CLOUD ? '' : process.env.QC_BACKUP_COPY_DIR || getSetting('backup_copy_dir', '') || ''; }
export function setCopyDir(dir) { setSetting('backup_copy_dir', dir || ''); }
const copyErrors = new Map();
export const copyStatus = () => ({ dir: getCopyDir(), error: copyErrors.get(currentTeamId()) || null, available: !CLOUD });
function copyOffsite(file) {
  const dir = getCopyDir();
  if (!dir) return;
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(file, path.join(dir, path.basename(file)));
    const mine = new RegExp(`^${prefix()}auto-.*\\.db$`);
    const copies = fs.readdirSync(dir).filter((f) => mine.test(f)).sort().reverse();
    for (const f of copies.slice(KEEP)) fs.rmSync(path.join(dir, f), { force: true });
    copyErrors.delete(currentTeamId());
  } catch (e) {
    const msg = `Could not copy the backup to ${dir}: ${e.message}`;
    copyErrors.set(currentTeamId(), msg);
    console.error(msg);
  }
}

/** Delete every backup of this team, here and in its offsite folder. Returns how many files were removed. */
export function purgeBackups() {
  let removed = 0;
  const mine = new RegExp(`^${prefix()}.*\\.db$`);
  for (const [dir, test] of [[backupDir(), (f) => f.endsWith('.db')], [getCopyDir(), (f) => mine.test(f)]]) {
    if (!dir) continue;
    try {
      for (const f of fs.readdirSync(dir)) {
        if (!test(f)) continue;
        fs.rmSync(path.join(dir, f), { force: true });
        removed++;
      }
    } catch { /* folder missing or unreachable */ }
  }
  return removed;
}

/** Remove a whole team's backup folder (the team was deleted). */
export function removeTeamBackups() {
  purgeBackups();
  removeTeamCopies(currentTeamId());
  fs.rmSync(backupDir(), { recursive: true, force: true });
}
