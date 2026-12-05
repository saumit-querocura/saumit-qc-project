import express from 'express';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, createHash, createCipheriv, createDecipheriv } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { accounts, DATA_DIR } from './db.js';
import { checkSecondFactor } from './security.js';

const iso = (m = Date.now()) => new Date(m).toISOString();
const day = 86_400_000;
const minute = 60_000;
const boundedDays = (value, low, high) => /^\d+$/.test(value || '') && Number(value) >= low && Number(value) <= high ? Number(value) : null;
const reviewers = String(process.env.QC_STUDENT_REVIEWERS || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
const retention = boundedDays(process.env.QC_STUDENT_EVIDENCE_DAYS, 1, 14);
const validity = boundedDays(process.env.QC_STUDENT_VERIFICATION_DAYS, 7, 366);
const configuredSecret=process.env.QC_STUDENT_EVIDENCE_KEY || '';
const keyBytes=/^[a-f0-9]{64}$/i.test(configuredSecret)?Buffer.from(configuredSecret,'hex'):null;
const bind=(challenge,kind)=>Buffer.from('agram/student-proof/v1:'+challenge+':'+kind);
function seal(buf,challenge,kind) {
  const iv=randomBytes(12), c=createCipheriv('aes-256-gcm',keyBytes,iv).setAAD(bind(challenge,kind));
  const encrypted=Buffer.concat([c.update(buf),c.final()]);
  return Buffer.concat([iv,c.getAuthTag(),encrypted]);
}
function unseal(buf,challenge,kind) {
  const d=createDecipheriv('aes-256-gcm',keyBytes,buf.subarray(0,12)).setAAD(bind(challenge,kind));
  d.setAuthTag(buf.subarray(12,28));
  return Buffer.concat([d.update(buf.subarray(28)),d.final()]);
}
let proofDb;
if (keyBytes && path.isAbsolute(process.env.QC_STUDENT_EVIDENCE_DIR || '')) {
  try {
    const dir = fs.realpathSync(process.env.QC_STUDENT_EVIDENCE_DIR);
    const data = fs.realpathSync(DATA_DIR);
    const relative = path.relative(data, dir);
    // Proofs must be outside Agram's normal backup/export tree.
    if (!relative || (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative))) throw new Error();
    if (process.platform !== 'win32' && (fs.statSync(dir).mode & 0o077)) throw new Error();
    proofDb = new DatabaseSync(path.join(dir, 'student-evidence.sqlite'));
    proofDb.exec(`PRAGMA journal_mode=DELETE; PRAGMA secure_delete=ON; PRAGMA busy_timeout=3000;
      CREATE TABLE IF NOT EXISTS evidence (
        challenge TEXT NOT NULL, kind TEXT NOT NULL, encrypted BLOB NOT NULL,
        digest TEXT NOT NULL, expires TEXT NOT NULL, PRIMARY KEY (challenge,kind)
      );`);
  } catch { console.error('Student verification disabled: private evidence storage failed its startup checks.'); proofDb = null; }
}

accounts.exec(`
CREATE TABLE IF NOT EXISTS student_verifications (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK(status IN ('pending','approved','declined','expired')),
  challenge TEXT UNIQUE, institution TEXT, capture_code TEXT,
  submitted_at TEXT NOT NULL, consent_version TEXT, decided_at TEXT,
  reviewer_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  verified_until TEXT,
  basis TEXT
);
CREATE TABLE IF NOT EXISTS student_challenges (
  id TEXT PRIMARY KEY, user_id INTEGER UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  code TEXT NOT NULL, expires TEXT NOT NULL
);
`);

const byUser = accounts.prepare('SELECT * FROM student_verifications WHERE user_id = ?');
function snapshot(row) {
  if (!row) return { status:'none', verified_until:null };
  return {
    status: row.status === 'approved' && row.verified_until <= iso() ? 'expired' : row.status,
    verified_until: row.status === 'approved' ? row.verified_until : null,
  };
}
export function studentVerificationSummary(id) { return snapshot(byUser.get(id)); }
const purge = challenge => { if (proofDb && challenge) proofDb.prepare('DELETE FROM evidence WHERE challenge = ?').run(challenge); };
export function eraseStudentEvidence(id) {
  purge(byUser.get(id)?.challenge);
  purge(accounts.prepare('SELECT id FROM student_challenges WHERE user_id = ?').get(id)?.id);
}
export function closeStudentEvidence() { if (proofDb) proofDb.close(); proofDb=undefined; }
export function sweepStudentEvidence() {
  const now = iso();
  if (proofDb) {
    for (const { challenge } of proofDb.prepare('SELECT DISTINCT challenge FROM evidence WHERE expires <= ?').all(now)) {
      accounts.prepare("UPDATE student_verifications SET status='expired', challenge=NULL, institution=NULL, capture_code=NULL WHERE challenge=? AND status='pending'").run(challenge);
      purge(challenge);
    }
    // Also erase evidence on account deletion or explicit withdrawal, even if a process stopped mid-operation.
    for (const { challenge } of proofDb.prepare('SELECT DISTINCT challenge FROM evidence').all()) {
      if (!accounts.prepare(`SELECT 1 FROM student_verifications WHERE challenge=? AND status='pending'
          UNION ALL SELECT 1 FROM student_challenges WHERE id=? AND expires>? LIMIT 1`).get(challenge, challenge, now)) purge(challenge);
    }
  }
  accounts.prepare('DELETE FROM student_challenges WHERE expires <= ?').run(now);
}

const router = express.Router();
export default router;
const deny = (res, status, error) => res.status(status).json({error});
const allowedReviewer = a => !!(a.session_id && a.email_verified && a.totp_enabled && reviewers.includes(a.email?.toLowerCase()));
const enabled = () => Boolean(process.env.QC_EARLY_ACCESS_PLAN_SELECTION !== 'on' && proofDb && process.env.QC_STUDENT_VERIFICATION === 'on' && reviewers.length && retention && validity);
const requireEnabled = (_req,res,next) => enabled() ? next() : deny(res, 503, 'Student verification is not open yet.');
const applyLimit = new Map();
const reviewLimit = new Map();
const grants = new Map();
function gate(map, id, minutes, cap) {
  const t = Date.now();
  if (map.size > 1000) for (const [k, v] of map) if (v.until <= t) map.delete(k);
  const v = map.get(id);
  if (v && v.until > t && v.n >= cap) return false;
  map.set(id, v?.until > t ? { until:v.until, n:v.n+1 } : { until:t+minutes*minute, n:1 });
  return true;
}
function requireApplicant(req,res,next) {
  if (!req.account.email_verified || !req.account.session_id) return deny(res, 403, 'Confirm your account email before applying.');
  next();
}
function reviewGrant(req,res,next) {
  const a = req.account, grant = grants.get(a.session_id);
  if (!allowedReviewer(a) || !grant || grant.expires < Date.now() ||
      req.get('X-Student-Review-Grant') !== grant.key) return deny(res, 403, 'Unlock student review with your authenticator.');
  next();
}
function validChallenge(req) {
  return accounts.prepare('SELECT * FROM student_challenges WHERE id=? AND user_id=? AND session=? AND expires>?')
    .get(req.params.challenge, req.account.id, req.account.session_id, iso());
}
router.use((_req,res,next) => { res.set('Cache-Control','no-store'); next(); });
router.get('/verification',(req,res) => {
  res.json({ enabled:enabled(), reviewer:enabled() && allowedReviewer(req.account),
    evidence_days: enabled() ? retention : null, ...snapshot(byUser.get(req.account.id)) });
});
router.post('/challenge',requireEnabled,requireApplicant,(req,res) => {
  // This first workflow is not an age verification system. Do not collect photos for declared minors.
  if (req.body?.adult !== true || req.body?.consent !== true) return deny(res, 400, 'Adult eligibility and evidence consent are required.');
  if (!gate(applyLimit,req.account.id,30,5)) return deny(res, 429, 'Please wait before starting another capture.');
  const status = snapshot(byUser.get(req.account.id)).status;
  if (['pending','approved'].includes(status)) return deny(res,409,'You already have an active application or verification.');
  const previous = accounts.prepare('SELECT id FROM student_challenges WHERE user_id=?').get(req.account.id);
  purge(previous?.id);
  const id = randomBytes(18).toString('base64url');
  const code = randomBytes(3).toString('hex').toUpperCase();
  accounts.prepare(`INSERT INTO student_challenges (id,user_id,session,code,expires) VALUES (?,?,?,?,?)
    ON CONFLICT(user_id) DO UPDATE SET id=excluded.id, session=excluded.session, code=excluded.code, expires=excluded.expires`)
    .run(id, req.account.id, req.account.session_id, code, iso(Date.now() + 15*minute));
  res.status(201).json({id,code});
});

// Reject masquerading formats, huge pixel sizes and truncated images; no face model or biometrics.
export function safeJpeg(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 1024 || buf.length > 2*1024*1024 ||
      buf.readUInt16BE(0) !== 0xffd8 || buf.readUInt16BE(buf.length-2) !== 0xffd9) return false;
  for (let i=2; i+9<buf.length;) {
    if (buf[i++] !== 0xff) return false;
    const marker=buf[i++];
    if (marker===0xff) { i--; continue; }
    if (marker===0xda || marker===0xd9 || i+2>buf.length) return false;
    const len=buf.readUInt16BE(i);
    if (len<2 || i+len>buf.length) return false;
    if ([0xc0,0xc1,0xc2].includes(marker) && len>=8) {
      const h=buf.readUInt16BE(i+3), w=buf.readUInt16BE(i+5);
      return Math.min(w,h)>=240 && Math.max(w,h)<=2048 && w*h<=3_500_000;
    }
    i+=len;
  }
  return false;
}
router.put('/challenge/:challenge/evidence/:kind',requireEnabled,requireApplicant,
  express.raw({type:'image/jpeg',limit:'2mb'}),(req,res) => {
    const c=validChallenge(req), kind=req.params.kind;
    if (!c) return deny(res,410,'Capture session expired. Start again.');
    if (!['id-card','live-photo'].includes(kind) || !safeJpeg(req.body)) return deny(res,400,'Use a readable JPEG photo under 2 MB.');
    const digest = createHash('sha256').update(req.body).digest('hex');
    const other = proofDb.prepare('SELECT 1 FROM evidence WHERE challenge=? AND kind<>? AND digest=?').get(c.id,kind,digest);
    if (other) return deny(res,400,'The ID card and live photo must be different images.');
    proofDb.prepare('INSERT OR REPLACE INTO evidence (challenge,kind,encrypted,digest,expires) VALUES (?,?,?,?,?)')
      .run(c.id,kind,seal(req.body,c.id,kind),digest,c.expires);
    res.json({ok:true});
  });
router.post('/challenge/:challenge/submit',requireEnabled,requireApplicant,(req,res) => {
  const c=validChallenge(req), institution=String(req.body?.institution || '').trim();
  if (!c) return deny(res,410,'Capture session expired. Start again.');
  if (!/^[\p{L}\p{N}][\p{L}\p{M}\p{N} .’'&(),-]{2,109}$/u.test(institution)) return deny(res,400,'Enter the name of your school, college, or university.');
  if (proofDb.prepare('SELECT count(*) AS n FROM evidence WHERE challenge=? AND expires>?').get(c.id,iso()).n!==2)
    return deny(res,400,'Both images are needed.');
  proofDb.prepare('UPDATE evidence SET expires=? WHERE challenge=?').run(iso(Date.now()+retention*day),c.id);
  accounts.exec('BEGIN');
  try {
    accounts.prepare(`INSERT INTO student_verifications (user_id,status,challenge,institution,submitted_at,capture_code,consent_version)
      VALUES (?,'pending',?,?,?,?,'student-photo-pilot-v1') ON CONFLICT(user_id) DO UPDATE SET status='pending', challenge=excluded.challenge,
      institution=excluded.institution, submitted_at=excluded.submitted_at, capture_code=excluded.capture_code, consent_version=excluded.consent_version,
      decided_at=NULL, reviewer_id=NULL, verified_until=NULL, basis=NULL`).run(c.user_id,c.id,institution,iso(),c.code);
    accounts.prepare('DELETE FROM student_challenges WHERE id=?').run(c.id);
    accounts.exec('COMMIT');
  } catch (error) { accounts.exec('ROLLBACK'); throw error; }
  res.status(201).json({status:'pending',verified_until:null});
});
router.delete('/verification',(req,res) => {
  const id=req.account.id;
  eraseStudentEvidence(id);
  accounts.prepare('DELETE FROM student_challenges WHERE user_id=?').run(id);
  accounts.prepare('DELETE FROM student_verifications WHERE user_id=?').run(id);
  res.json({status:'none',verified_until:null});
});
router.post('/review/unlock',requireEnabled,(req,res) => {
  const a=req.account;
  if (!allowedReviewer(a)) return deny(res,403,'Student reviewer access required.');
  if (!gate(reviewLimit,a.id,10,5)) return deny(res,429,'Try again in ten minutes.');
  if (!/^\d{6}$/.test(req.body?.code || '') || checkSecondFactor(a.id, req.body.code) !== 'totp')
    return deny(res,403,'Invalid authenticator code.');
  const key=randomBytes(24).toString('base64url'), expires=Date.now()+5*minute;
  for (const [k,v] of grants) if (v.expires<Date.now()) grants.delete(k);
  grants.set(a.session_id,{key,expires});
  res.json({grant:key, expires:iso(expires)});
});
router.get('/review',requireEnabled,reviewGrant,(req,res) => {
  sweepStudentEvidence();
  res.json(accounts.prepare(`SELECT s.challenge, s.institution, s.submitted_at, u.name,
        s.capture_code AS code FROM student_verifications s JOIN users u ON u.id=s.user_id
        WHERE s.status='pending' AND s.user_id<>? ORDER BY s.submitted_at LIMIT 50`).all(req.account.id));
});
router.get('/review/:challenge/:kind',requireEnabled,reviewGrant,(req,res) => {
  const {challenge,kind}=req.params;
  if (!['id-card','live-photo'].includes(kind) || !accounts.prepare("SELECT 1 FROM student_verifications WHERE challenge=? AND status='pending' AND user_id<>?").get(challenge,req.account.id))
    return deny(res,404,'Evidence is unavailable.');
  const row=proofDb.prepare('SELECT encrypted FROM evidence WHERE challenge=? AND kind=? AND expires>?').get(challenge,kind,iso());
  const buf=row && Buffer.from(row.encrypted);
  if (!buf || buf.length<28) return deny(res,404,'Evidence is unavailable.');
  res.type('image/jpeg').set('Content-Disposition','inline').send(unseal(buf,challenge,kind));
});
router.post('/review/:challenge/decision',requireEnabled,reviewGrant,(req,res) => {
  const {challenge}=req.params, {decision,basis,checked_code}=req.body||{};
  const entry=accounts.prepare("SELECT * FROM student_verifications WHERE challenge=? AND status='pending' AND user_id<>?").get(challenge,req.account.id);
  if (!entry) return deny(res,404,'Application is no longer pending.');
  if (!['approved','declined'].includes(decision)) return deny(res,400,'Choose approve or decline.');
  if (decision==='approved' && (!['institution-confirmed','institutional-account-confirmed'].includes(basis) || checked_code!==true ||
    proofDb.prepare('SELECT count(*) AS n FROM evidence WHERE challenge=? AND expires>?').get(challenge,iso()).n!==2))
    return deny(res,400,'Confirm current enrollment with the institution and check the live-photo code before approving.');
  const due=decision==='approved'?iso(Date.now()+validity*day):null;
  accounts.prepare(`UPDATE student_verifications SET status=?, verified_until=?, reviewer_id=?, decided_at=?, basis=?,
      challenge=NULL,institution=NULL,capture_code=NULL WHERE user_id=?`).run(decision,due,req.account.id,iso(),decision==='approved'?basis:null,entry.user_id);
  accounts.prepare('DELETE FROM student_challenges WHERE id=?').run(challenge);
  purge(challenge);
  res.json({status:decision,verified_until:due});
});
