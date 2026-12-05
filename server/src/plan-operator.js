// Offline/admin-host tool, deliberately not an HTTP endpoint.
import { existsSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';

const usage = 'Usage (with an existing absolute QC_DATA_DIR): node server/src/plan-operator.js workspace <uid> [legacy|teams|teams-pro|business|enterprise] OR personal <account-id> [free|personal]';
const [scope, selector, plan, ...extra] = process.argv.slice(2);
if (!['workspace', 'personal'].includes(scope) || !selector || extra.length ||
    !process.env.QC_DATA_DIR || !isAbsolute(process.env.QC_DATA_DIR) ||
    !existsSync(join(process.env.QC_DATA_DIR, 'accounts.db'))) {
  console.error(usage);
  process.exitCode = 1;
} else {
  const { accounts, closeAll } = await import('./db.js');
  const { getWorkspacePlanByUid, setWorkspacePlanByUid, personalPlan, setPersonalPlan } = await import('./plans.js');
  try {
    let result;
    if (scope === 'workspace') {
      result = plan === undefined ? getWorkspacePlanByUid(selector) : setWorkspacePlanByUid(selector, plan === 'legacy' ? null : plan);
    } else {
      if (!/^\d+$/.test(selector) || !Number.isSafeInteger(Number(selector))
        || !accounts.prepare('SELECT 1 FROM users WHERE id = ?').get(Number(selector))) throw new Error('Unknown account ID');
      const id = Number(selector);
      result = plan === undefined ? personalPlan(id) : setPersonalPlan(id, plan);
    }
    console.log(JSON.stringify(result));
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  } finally {
    closeAll();
  }
}
