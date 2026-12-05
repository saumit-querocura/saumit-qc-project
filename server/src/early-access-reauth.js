// Operator-controlled revocation cohort. Existing sessions remain valid until the host explicitly activates it.
import { accountSetting } from './db.js';

export const EARLY_ACCESS_REAUTH_KEY = 'early_access_reauth_epoch';
export const EARLY_ACCESS_REAUTH_EPOCH = 'early-access-v1';
export const sessionEpoch = () => accountSetting(EARLY_ACCESS_REAUTH_KEY, '');
