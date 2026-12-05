// Deliberately local only. Do not run --apply before the signed picker is installed and users can safely sign in.
import { existsSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';

const args = process.argv.slice(2);
const apply = args.length === 2 && args[0] === '--apply' && args[1] === '--acknowledge-client-offline-queue-risk';
const preview = args.length === 1 && args[0] === '--preview';
const dir = process.env.QC_DATA_DIR;
if ((!preview && !apply) || !dir || !isAbsolute(dir) || !existsSync(join(dir, 'accounts.db'))) {
  console.error('Set an existing absolute QC_DATA_DIR; use --preview or --apply --acknowledge-client-offline-queue-risk.');
  process.exitCode = 1;
} else if (apply && process.env.QC_EARLY_ACCESS_PLAN_SELECTION !== 'on') {
  console.error('Refusing to reset until early-access plan selection is enabled on this server.');
  process.exitCode = 1;
} else {
  const { accounts, closeAll, setAccountSetting } = await import('./db.js');
  const { EARLY_ACCESS_REAUTH_KEY, EARLY_ACCESS_REAUTH_EPOCH, sessionEpoch } = await import('./early-access-reauth.js');
  await import('./security.js'); // register the normal device session schema before counting
  const count = table => accounts.prepare('SELECT COUNT(*) AS n FROM ' + table).get().n;
  try {
    if (apply) accounts.exec('BEGIN IMMEDIATE');
    const prior = sessionEpoch();
    const checked = { accounts: count('users'), sessions: count('sessions') };
    if (apply && !prior) {
      setAccountSetting(EARLY_ACCESS_REAUTH_KEY, EARLY_ACCESS_REAUTH_EPOCH);
      accounts.prepare('DELETE FROM sessions').run();
    }
    if (apply) accounts.exec('COMMIT');
    console.log(JSON.stringify({ ...checked, applied: apply && !prior, already_applied: !!prior, preview }));
  } catch (error) {
    if (apply && accounts.isTransaction) accounts.exec('ROLLBACK');
    console.error(error.message);
    process.exitCode = 1;
  } finally {
    closeAll();
  }
}
