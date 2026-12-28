// Account security: signed-in devices (sessions), two-step sign-in (TOTP authenticator apps + recovery codes),
// password rules, and the server's data key for encrypting secrets and files at rest.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { accounts, DATA_DIR } from './db.js';

// ---- schema -------------------------------------------------------------------------------------------
accounts.exec(`
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device TEXT NOT NULL DEFAULT '',
  ip TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_seen_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
`);
for (const [col, ddl] of [['totp_secret', 'TEXT'], ['totp_enabled', 'INTEGER NOT NULL DEFAULT 0'], ['totp_last_step', 'INTEGER NOT NULL DEFAULT 0'], ['recovery_codes', 'TEXT'], ['totp_pending', 'TEXT'], ['mfa_email', 'INTEGER NOT NULL DEFAULT 0']]) {
  if (!accounts.prepare('PRAGMA table_info(users)').all().some((c) => c.name === col)) accounts.exec(`ALTER TABLE users ADD COLUMN ${col} ${ddl}`);
}
// One-time sign-in codes sent by email (only a hash is stored)
accounts.exec(`CREATE TABLE IF NOT EXISTS email_codes (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  sent_at INTEGER NOT NULL
)`);
// Email check at sign-up. Accounts that existed before this count as checked, so nobody is locked out.
if (!accounts.prepare('PRAGMA table_info(users)').all().some((c) => c.name === 'email_verified')) {
  accounts.exec('ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0');
  accounts.exec('UPDATE users SET email_verified = 1');
}
// Unlike email_verified, this records proof of inbox access, not migration or a no-mail fallback.
if (!accounts.prepare('PRAGMA table_info(users)').all().some((c) => c.name === 'email_proven_at')) {
  accounts.exec('ALTER TABLE users ADD COLUMN email_proven_at TEXT');
}
if (!accounts.prepare('PRAGMA table_info(teams)').all().some((c) => c.name === 'require_2fa')) accounts.exec('ALTER TABLE teams ADD COLUMN require_2fa INTEGER NOT NULL DEFAULT 0');

// ---- the data key: encrypts secrets in the database and uploaded files on disk ------------------------------
// Set QC_DATA_KEY (a long random value) in production so the key is not on the same disk as the data.
// Without it, a key is created once in <data>/.data-key (still kept out of the databases and their backups).
let dataKey = null;
export function getDataKey() {
  if (dataKey) return dataKey;
  const env = (process.env.QC_DATA_KEY || '').trim();
  if (env) dataKey = /^[0-9a-f]{64}$/i.test(env) ? Buffer.from(env, 'hex') : crypto.scryptSync(env, 'x-factor-data-key', 32);
  else {
    const file = path.join(DATA_DIR, '.data-key');
    try { dataKey = Buffer.from(fs.readFileSync(file, 'utf8').trim(), 'hex'); } catch { /* first start */ }
    if (!dataKey || dataKey.length !== 32) {
      dataKey = crypto.randomBytes(32);
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(file, dataKey.toString('hex'), { mode: 0o600 });
    }
  }
  return dataKey;
}
export const dataKeyFromEnv = () => !!(process.env.QC_DATA_KEY || '').trim();
const SEAL = Buffer.from('XFS1');
/** Encrypt bytes with the data key (AES-256-GCM): "XFS1" + iv(12) + tag(16) + ciphertext. */
export function seal(buf) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', getDataKey(), iv);
  const body = Buffer.concat([c.update(buf), c.final()]);
  return Buffer.concat([SEAL, iv, c.getAuthTag(), body]);
}
export const isSealed = (buf) => buf.length >= 32 && buf.subarray(0, 4).equals(SEAL);
export function unseal(buf) {
  if (!isSealed(buf)) return buf; // stored before encryption was switched on
  const d = crypto.createDecipheriv('aes-256-gcm', getDataKey(), buf.subarray(4, 16));
  d.setAuthTag(buf.subarray(16, 32));
  return Buffer.concat([d.update(buf.subarray(32)), d.final()]);
}
const sealText = (s) => seal(Buffer.from(s, 'utf8')).toString('base64');
const unsealText = (s) => (s ? unseal(Buffer.from(s, 'base64')).toString('utf8') : null);

// ---- passwords --------------------------------------------------------------------------------------------
// The most used passwords (worldwide and in India) are refused outright.
const COMMON = new Set(`password password1 password12 password123 password@123 password@1 pass@123 passw0rd p@ssw0rd p@ssword admin admin123 admin@123 administrator
12345678 123456789 1234567890 0123456789 87654321 11111111 00000000 12341234 12121212 11223344 1q2w3e4r 1qaz2wsx qwerty123 qwertyuiop qwerty12 asdfghjkl zxcvbnm1
iloveyou iloveyou1 welcome welcome1 welcome123 welcome@123 letmein1 sunshine princess football baseball dragon123 monkey123 abc12345 abcd1234 abcdefgh a1b2c3d4
india123 india@123 bharat123 hindustan jaihind123 jaimatadi jaishreeram jaishriram omnamahshivaya krishna123 ganesh123 shivshakti saibaba123 hanuman123
mumbai123 delhi123 bangalore chennai123 kolkata123 hyderabad pune1234 cricket123 sachin123 dhoni007 virat123 bollywood ishqbaaz 9876543210 123456abc
changeme changeme1 secret123 trustno1 starwars computer internet whatever superman batman123 master123 shadow123 x-factor xfactor123 querocura`.split(/\s+/));
/** Why a password can't be used, or null. */
export function passwordProblem(pw, { email = '', name = '' } = {}) {
  const p = String(pw || '');
  if (p.length < 8) return 'Use at least 8 characters';
  if (p.length > 200) return 'That password is too long';
  const low = p.toLowerCase();
  // "P@ssw0rd2024!" is "password" to anyone guessing: undo the usual swaps and drop the numbers and signs at the end
  const plain = low.replace(/[\d\W_]+$/, '').replace(/[@4]/g, 'a').replace(/0/g, 'o').replace(/[$5]/g, 's').replace(/3/g, 'e').replace(/[1!]/g, 'i');
  if (COMMON.has(low) || COMMON.has(plain) || /^(password|passw|qwerty|admin|welcome|letmein|iloveyou|agram|querocura)$/.test(plain) || /^(.)\1+$/.test(p) || /^(0123456789|1234567890|9876543210|abcdefghij)+/.test(low)) return 'That password is too easy to guess. Try three random words, like “mango river lantern”.';
  const local = String(email).toLowerCase().split('@')[0];
  if ((local.length >= 4 && low.includes(local)) || (name && low.replace(/\s/g, '') === String(name).toLowerCase().replace(/\s/g, ''))) return "Don't use your name or email in your password";
  return null;
}

// ---- sessions (signed-in devices) ---------------------------------------------------------------------------
export function describeDevice(ua = '') {
  const s = String(ua);
  const app = /XFactorDesktop|Electron/i.test(s) ? 'Agram app' : /Edg\//.test(s) ? 'Edge' : /OPR\//.test(s) ? 'Opera' : /Chrome\//.test(s) ? 'Chrome' : /Firefox\//.test(s) ? 'Firefox' : /Safari\//.test(s) ? 'Safari' : 'Browser';
  const os = /Windows/i.test(s) ? 'Windows' : /Android/i.test(s) ? 'Android' : /iPhone|iPad|iOS/i.test(s) ? 'iPhone/iPad' : /Mac OS X|Macintosh/i.test(s) ? 'Mac' : /Linux/i.test(s) ? 'Linux' : 'device';
  return `${app} on ${os}`;
}
/** Hide the end of the address: enough to recognise "home" vs "office", not to track anyone. */
export const maskIp = (ip = '') => String(ip).replace(/^::ffff:/, '').replace(/^(\d+\.\d+\.\d+)\.\d+$/, '$1.x').replace(/^([0-9a-f]+:[0-9a-f]+:[0-9a-f]+):.*$/i, '$1:…');
export function createSession(userId, req) {
  const id = crypto.randomBytes(18).toString('base64url');
  accounts.prepare('INSERT INTO sessions (id, user_id, device, ip) VALUES (?, ?, ?, ?)').run(id, userId, describeDevice(req?.headers?.['user-agent']).slice(0, 80), maskIp(req?.ip || ''));
  // At most 30 devices per person; the oldest go first
  accounts.prepare('DELETE FROM sessions WHERE user_id = ? AND id NOT IN (SELECT id FROM sessions WHERE user_id = ? ORDER BY last_seen_at DESC LIMIT 30)').run(userId, userId);
  return id;
}
const touched = new Map();
/** Is this session still signed in? Updates "last active" at most every 5 minutes. */
export function sessionAlive(sid, userId, touch = true) {
  const row = accounts.prepare('SELECT user_id FROM sessions WHERE id = ?').get(sid);
  if (!row || row.user_id !== userId) return false;
  if (touch && Date.now() - (touched.get(sid) || 0) > 300e3) {
    touched.set(sid, Date.now());
    if (touched.size > 20000) for (const [k, at] of touched) if (Date.now() - at > 300e3) touched.delete(k);
    accounts.prepare('UPDATE sessions SET last_seen_at = ? WHERE id = ?').run(new Date().toISOString(), sid);
  }
  return true;
}
export const listSessions = (userId) => accounts.prepare('SELECT id, device, ip, created_at, last_seen_at FROM sessions WHERE user_id = ? ORDER BY last_seen_at DESC').all(userId);
// Told when devices are signed out, so their open windows stop getting live updates (set in index.js)
let sessionsEnded = () => {};
export const onSessionsEnded = (fn) => { sessionsEnded = fn; };
export const endSession = (userId, sid) => { const done = accounts.prepare('DELETE FROM sessions WHERE user_id = ? AND id = ?').run(userId, sid).changes > 0; if (done) sessionsEnded(userId); return done; };
export const endAllSessions = (userId, except = null) => { accounts.prepare('DELETE FROM sessions WHERE user_id = ? AND id IS NOT ?').run(userId, except); sessionsEnded(userId); };
/** Has this person signed in from this network before (on a device that is still signed in)? */
export const knownNetwork = (userId, ip) => { const m = maskIp(ip || ''); return !!m && !!accounts.prepare('SELECT 1 FROM sessions WHERE user_id = ? AND ip = ?').get(userId, m); };
/** A sign-in from a kind of device and network this person hasn't used before. */
export function isNewDevice(userId, req) {
  const device = describeDevice(req?.headers?.['user-agent']), ip = maskIp(req?.ip || '');
  const prior = listSessions(userId);
  return prior.length > 0 && !prior.some((s) => s.device === device && s.ip === ip);
}
export function pruneSessions() {
  accounts.prepare('DELETE FROM sessions WHERE last_seen_at < ?').run(new Date(Date.now() - 31 * 86400e3).toISOString());
}

// ---- TOTP (RFC 6238): 6 digits, 30 seconds, SHA-1, as used by Google Authenticator, Microsoft Authenticator etc.
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function base32(buf) {
  let bits = 0, value = 0, out = '';
  for (const byte of buf) { value = (value << 8) | byte; bits += 8; while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
export function unbase32(s) {
  const clean = String(s).toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0, value = 0; const out = [];
  for (const ch of clean) { value = (value << 5) | B32.indexOf(ch); bits += 5; if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; } }
  return Buffer.from(out);
}
export function totpAt(secretB32, step) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac('sha1', unbase32(secretB32)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  return String(((h.readUInt32BE(o) & 0x7fffffff) % 1e6)).padStart(6, '0');
}
const stepNow = () => Math.floor(Date.now() / 30000);
/** The matching time step (allowing one step of clock drift), or 0. */
function matchStep(secretB32, code) {
  const c = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(c)) return 0;
  for (const d of [0, -1, 1]) {
    const s = stepNow() + d;
    if (crypto.timingSafeEqual(Buffer.from(totpAt(secretB32, s)), Buffer.from(c))) return s;
  }
  return 0;
}
/** Two-step sign-in is on with an email code, an authenticator app, or both. */
export const twoFactorOn = (account) => !!(account?.totp_enabled || account?.mfa_email);
export const twoFactorMethods = (account) => [account?.mfa_email && 'email', account?.totp_enabled && 'app'].filter(Boolean);

// ---- codes by email: no extra app needed ----------------------------------------------------------------
const codeHash = (userId, code) => crypto.createHash('sha256').update(`${userId}:${code}`).digest('hex');
/** Make a new 6-digit code for this person (10 minutes, 5 tries). Returns it, or { wait } seconds if asked too soon. */
export function newEmailCode(userId) {
  const row = accounts.prepare('SELECT sent_at FROM email_codes WHERE user_id = ?').get(userId);
  if (row && Date.now() - row.sent_at < 30e3) return { wait: Math.ceil((30e3 - (Date.now() - row.sent_at)) / 1000) };
  const code = String(crypto.randomInt(0, 1e6)).padStart(6, '0');
  accounts.prepare('INSERT INTO email_codes (user_id, code_hash, expires_at, attempts, sent_at) VALUES (?, ?, ?, 0, ?) ON CONFLICT(user_id) DO UPDATE SET code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0, sent_at = excluded.sent_at')
    .run(userId, codeHash(userId, code), Date.now() + 10 * 60e3, Date.now());
  return { code };
}
/** Check (and use up) an emailed code. */
function useEmailCode(userId, code) {
  const c = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(c)) return false;
  const row = accounts.prepare('SELECT * FROM email_codes WHERE user_id = ?').get(userId);
  if (!row || row.expires_at < Date.now() || row.attempts >= 5) return false;
  if (!crypto.timingSafeEqual(Buffer.from(row.code_hash), Buffer.from(codeHash(userId, c)))) {
    accounts.prepare('UPDATE email_codes SET attempts = attempts + 1 WHERE user_id = ?').run(userId);
    return false;
  }
  accounts.prepare('DELETE FROM email_codes WHERE user_id = ?').run(userId);
  return true;
}
/** Confirm the person's email address with the code sent to it. */
export function verifyEmailCode(userId, code) {
  if (!useEmailCode(userId, code)) return false;
  accounts.prepare('UPDATE users SET email_verified = 1, email_proven_at = ? WHERE id = ?').run(new Date().toISOString(), userId);
  return true;
}
export const markEmailVerified = (userId) => accounts.prepare('UPDATE users SET email_verified = 1 WHERE id = ?').run(userId);

/** Turn on two-step sign-in by email, after a code sent to the person's own address was entered. */
export function enableEmailTwoFactor(userId, code) {
  if (!useEmailCode(userId, code)) return false;
  accounts.prepare('UPDATE users SET mfa_email = 1, email_verified = 1, email_proven_at = ? WHERE id = ?').run(new Date().toISOString(), userId);
  return true;
}

/** Start setting up: a new secret (kept pending until a code proves the app has it). */
export function beginTotp(account) {
  const secret = base32(crypto.randomBytes(20));
  accounts.prepare('UPDATE users SET totp_pending = ? WHERE id = ?').run(sealText(secret), account.id);
  const label = encodeURIComponent(`Agram:${account.email}`);
  return { secret, otpauth: `otpauth://totp/${label}?secret=${secret}&issuer=Agram&algorithm=SHA1&digits=6&period=30` };
}
const hashCode = (c) => crypto.createHash('sha256').update(String(c).toUpperCase().replace(/[^A-Z0-9]/g, '')).digest('hex');
function newRecoveryCodes() {
  const codes = Array.from({ length: 10 }, () => { const r = base32(crypto.randomBytes(5)); return `${r.slice(0, 4)}-${r.slice(4, 8)}`; });
  return { codes, stored: JSON.stringify(codes.map(hashCode)) };
}
/** Finish setting up with a code from the app. Returns the one-time recovery codes, or null. */
export function confirmTotp(account, code) {
  const fresh = accounts.prepare('SELECT * FROM users WHERE id = ?').get(account.id);
  const secret = unsealText(fresh.totp_pending);
  const step = secret && matchStep(secret, code);
  if (!step) return null;
  const rc = newRecoveryCodes();
  accounts.prepare('UPDATE users SET totp_secret = ?, totp_pending = NULL, totp_enabled = 1, totp_last_step = ?, recovery_codes = ? WHERE id = ?').run(sealText(secret), step, rc.stored, account.id);
  return rc.codes;
}
/**
 * Check a sign-in code: an authenticator code (each can be used once) or a recovery code (used up).
 * Returns 'totp' | 'recovery' | null.
 */
export function checkSecondFactor(accountId, code) {
  const a = accounts.prepare('SELECT * FROM users WHERE id = ?').get(accountId);
  if (!twoFactorOn(a)) return null;
  if (a.mfa_email && useEmailCode(a.id, code)) return 'email';
  if (!a.totp_enabled) return null;
  const secret = unsealText(a.totp_secret);
  const step = matchStep(secret, code);
  if (step) {
    if (step <= a.totp_last_step) return null; // the same code can't be replayed
    accounts.prepare('UPDATE users SET totp_last_step = ? WHERE id = ?').run(step, a.id);
    return 'totp';
  }
  const list = JSON.parse(a.recovery_codes || '[]');
  const h = hashCode(code);
  if (String(code || '').replace(/[^A-Za-z0-9]/g, '').length === 8 && list.includes(h)) {
    accounts.prepare('UPDATE users SET recovery_codes = ? WHERE id = ?').run(JSON.stringify(list.filter((x) => x !== h)), a.id);
    return 'recovery';
  }
  return null;
}
export const recoveryLeft = (account) => JSON.parse(account?.recovery_codes || '[]').length;
export function regenerateRecovery(accountId) {
  const rc = newRecoveryCodes();
  accounts.prepare('UPDATE users SET recovery_codes = ? WHERE id = ?').run(rc.stored, accountId);
  return rc.codes;
}
/** Turn two-step sign-in off (`which`: 'app', 'email' or both when omitted). */
export function disableTotp(accountId, which = null) {
  if (which !== 'email') accounts.prepare('UPDATE users SET totp_secret = NULL, totp_pending = NULL, totp_enabled = 0, totp_last_step = 0, recovery_codes = NULL WHERE id = ?').run(accountId);
  if (which !== 'app') accounts.prepare('UPDATE users SET mfa_email = 0 WHERE id = ?').run(accountId);
  accounts.prepare('DELETE FROM email_codes WHERE user_id = ?').run(accountId);
}
