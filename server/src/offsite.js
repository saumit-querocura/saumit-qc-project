// Optional off-site copies of the daily backups in any S3-compatible storage (Backblaze B2, Cloudflare R2,
// Wasabi, AWS S3, MinIO…), encrypted on this server first so the storage provider can never read them.
//
//   QC_S3_ENDPOINT   https://s3.us-west-004.backblazeb2.com   (the provider's S3 endpoint)
//   QC_S3_BUCKET     xfactor-backups                          (a PRIVATE bucket)
//   QC_S3_REGION     us-west-004                              (optional; "auto" for R2, default us-east-1)
//   QC_S3_KEY_ID / QC_S3_SECRET                               (an application key limited to that bucket)
//   QC_BACKUP_KEY    a long passphrase (keep it in a password manager: without it the copies cannot be opened)
//
// On AWS, leave out the key: set QC_S3_AWS_ROLE=1 and the server uses its own short-lived credentials from the
// machine's IAM role (nothing secret stored anywhere). QC_S3_ENDPOINT then defaults to the region's S3 address.
//
// Each copy goes to a fixed "day slot" (day number modulo QC_BACKUP_KEEP), so the bucket always holds the
// last N days and old copies are replaced without listing or extra deletes.
import crypto from 'node:crypto';
import fs from 'node:fs';

const env = (k) => (process.env[k] || '').trim();
const useRole = () => /^(1|true|yes)$/i.test(env('QC_S3_AWS_ROLE'));
const cfg = () => {
  const region = env('QC_S3_REGION') || 'us-east-1';
  return {
    endpoint: (env('QC_S3_ENDPOINT') || (useRole() ? `https://s3.${region}.amazonaws.com` : '')).replace(/\/+$/, ''), bucket: env('QC_S3_BUCKET'), region,
    keyId: env('QC_S3_KEY_ID'), secret: env('QC_S3_SECRET'), pass: env('QC_BACKUP_KEY'), role: useRole(),
  };
};
export const KEEP = Number(process.env.QC_BACKUP_KEEP || 14);
export const offsiteConfigured = () => { const c = cfg(); return !!(c.endpoint && c.bucket && (c.role || (c.keyId && c.secret))); };

// ---- the machine's own AWS credentials (EC2 instance role, via the metadata service, IMDSv2) ----------------
const IMDS = process.env.QC_IMDS_URL || 'http://169.254.169.254';
let roleCreds = null;
/** Short-lived keys from the instance's IAM role, refreshed five minutes before they expire. */
export async function instanceCredentials({ now = Date.now(), fetcher = fetch } = {}) {
  if (roleCreds && new Date(roleCreds.Expiration).getTime() - now > 5 * 60e3) return roleCreds;
  const t = AbortSignal.timeout(3000);
  const token = await (await fetcher(`${IMDS}/latest/api/token`, { method: 'PUT', headers: { 'X-aws-ec2-metadata-token-ttl-seconds': '21600' }, signal: t })).text();
  const h = { 'X-aws-ec2-metadata-token': token };
  const base = `${IMDS}/latest/meta-data/iam/security-credentials/`;
  const role = (await (await fetcher(base, { headers: h, signal: AbortSignal.timeout(3000) })).text()).split('\n')[0].trim();
  if (!role) throw new Error('This machine has no IAM role for backups');
  const c = await (await fetcher(base + role, { headers: h, signal: AbortSignal.timeout(3000) })).json();
  if (!c.AccessKeyId || !c.SecretAccessKey) throw new Error('The machine role returned no credentials');
  roleCreds = c;
  return c;
}
export const _resetInstanceCredentials = () => { roleCreds = null; };
/** What is missing (for the status page and startup log). Never reveals values. */
export function offsiteProblems() {
  const c = cfg();
  if (!offsiteConfigured()) return [];
  const out = [];
  if (c.pass.length < 16) out.push('QC_BACKUP_KEY (a passphrase of at least 16 characters) is needed to encrypt off-site backups');
  if (!/^https:\/\//.test(c.endpoint) && !/^http:\/\/(localhost|127\.0\.0\.1)/.test(c.endpoint)) out.push('QC_S3_ENDPOINT must start with https://');
  return out;
}
export const offsiteEnabled = () => offsiteConfigured() && !offsiteProblems().length;

const state = { uploads: 0, last_ok: null, last_error: null, last_error_at: null };
export const offsiteStatus = () => ({ configured: offsiteConfigured(), enabled: offsiteEnabled(), problems: offsiteProblems(), ...state, keep_days: KEEP });

// ---- encryption: "XFB1" + salt(16) + iv(12) + tag(16) + AES-256-GCM ciphertext ------------------------
const MAGIC = Buffer.from('XFB1');
const keyFor = (pass, salt) => crypto.scryptSync(pass, salt, 32, { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
export function encrypt(buf, pass = cfg().pass) {
  const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', keyFor(pass, salt), iv);
  const body = Buffer.concat([c.update(buf), c.final()]);
  return Buffer.concat([MAGIC, salt, iv, c.getAuthTag(), body]);
}
export function decrypt(buf, pass) {
  if (!buf.subarray(0, 4).equals(MAGIC)) throw new Error('Not an Agram encrypted backup');
  const salt = buf.subarray(4, 20), iv = buf.subarray(20, 32), tag = buf.subarray(32, 48);
  const d = crypto.createDecipheriv('aes-256-gcm', keyFor(pass, salt), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(buf.subarray(48)), d.final()]);
}

// ---- AWS Signature Version 4 (no SDK needed) ---------------------------------------------------------------
const sha256 = (d) => crypto.createHash('sha256').update(d).digest('hex');
const hmac = (k, d) => crypto.createHmac('sha256', k).update(d).digest();
const encodePath = (p) => p.split('/').map((s) => encodeURIComponent(s).replace(/[!'()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`)).join('/');
/**
 * Headers for a signed request. `headers` are extra headers to sign (lower-case names).
 * Exported for the test that checks it against AWS's published example.
 */
export function signV4({ method, host, path, query = '', headers = {}, payloadHash, region, keyId, secret, date = new Date() }) {
  const amzDate = date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const day = amzDate.slice(0, 8);
  const all = { ...headers, host, 'x-amz-content-sha256': payloadHash, 'x-amz-date': amzDate };
  const names = Object.keys(all).map((n) => n.toLowerCase()).sort();
  const canonicalHeaders = names.map((n) => `${n}:${String(all[n] ?? all[Object.keys(all).find((k) => k.toLowerCase() === n)]).trim()}\n`).join('');
  const signedHeaders = names.join(';');
  const canonical = [method, encodePath(path), query, canonicalHeaders, signedHeaders, payloadHash].join('\n');
  const scope = `${day}/${region}/s3/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256(canonical)].join('\n');
  const kSigning = ['s3', 'aws4_request'].reduce((k, d) => hmac(k, d), hmac(hmac(`AWS4${secret}`, day), region));
  const signature = crypto.createHmac('sha256', kSigning).update(toSign).digest('hex');
  return { ...all, authorization: `AWS4-HMAC-SHA256 Credential=${keyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`, signature };
}

async function s3(method, key, body = Buffer.alloc(0)) {
  const c = cfg();
  const url = new URL(`${c.endpoint}/${c.bucket}/${key}`);
  let keyId = c.keyId, secret = c.secret, extra = {};
  if (c.role) { const r = await instanceCredentials(); keyId = r.AccessKeyId; secret = r.SecretAccessKey; if (r.Token) extra = { 'x-amz-security-token': r.Token }; }
  const h = signV4({ method, host: url.host, path: url.pathname, headers: extra, payloadHash: sha256(body), region: c.region, keyId, secret });
  delete h.host; delete h.signature;
  const res = await fetch(url, { method, headers: h, body: method === 'PUT' ? body : undefined, signal: AbortSignal.timeout(180e3) });
  if (!res.ok && !(method === 'DELETE' && res.status === 404)) {
    const text = await res.text().catch(() => '');
    throw new Error(`${method} ${key}: ${res.status} ${(text.match(/<Message>([^<]*)<\/Message>/) || [])[1] || res.statusText}`);
  }
}

const slot = (date = new Date()) => Math.floor(date.getTime() / 86400e3) % KEEP;
export const teamKey = (teamId, s = slot()) => `teams/team-${teamId}/day-${String(s).padStart(2, '0')}.db.xfb`;
export const accountsKey = (s = slot()) => `accounts/day-${String(s).padStart(2, '0')}.db.xfb`;

/** Encrypt and upload one backup file. Never throws: problems are logged and shown on the status page. */
export async function uploadBackup(key, file) {
  if (!offsiteEnabled()) return false;
  try {
    await s3('PUT', key, encrypt(fs.readFileSync(file)));
    state.uploads++; state.last_ok = new Date().toISOString();
    return true;
  } catch (e) {
    state.last_error = e.message; state.last_error_at = new Date().toISOString();
    console.error('Off-site backup failed:', e.message);
    return false;
  }
}
/** Remove every off-site copy of a team (the team was deleted, or its admin deleted its backups). */
export async function removeTeamCopies(teamId) {
  if (!offsiteEnabled()) return;
  for (let s = 0; s < KEEP; s++) await s3('DELETE', teamKey(teamId, s)).catch((e) => console.error('Off-site delete failed:', e.message));
}
