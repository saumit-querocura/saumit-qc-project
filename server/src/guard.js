// Protection against guessing and flooding, kept in memory (one server process). Nothing here is stored or logged.

/** Counts events per key inside a sliding window, and forgets old keys by itself. */
export function createCounter({ max, windowMs, maxKeys = 20000 }) {
  const seen = new Map();
  const live = (key, t) => (seen.get(key) || []).filter((x) => t - x < windowMs);
  return {
    /** Seconds to wait when the limit is reached, otherwise 0. */
    wait(key, t = Date.now()) {
      const list = live(key, t);
      return list.length >= max ? Math.max(1, Math.ceil((list[list.length - max] + windowMs - t) / 1000)) : 0;
    },
    add(key, t = Date.now()) {
      const list = live(key, t);
      list.push(t);
      seen.delete(key); // re-inserted at the end, so the oldest keys come first
      seen.set(key, list.slice(-max));
      if (seen.size > maxKeys) {
        for (const [k, v] of seen) if (!v.some((x) => t - x < windowMs)) seen.delete(k);
        // Still full (a flood from many addresses): drop the ones untouched for longest, never everything at once
        for (const k of seen.keys()) { if (seen.size <= maxKeys) break; seen.delete(k); }
      }
    },
    clear(key) { seen.delete(key); },
    get size() { return seen.size; },
  };
}

const num = (name, fallback) => { const n = Number(process.env[name]); return Number.isFinite(n) && n > 0 ? n : fallback; };
const MIN = 60e3;

// Wrong passwords for one account. Networks the person already signed in from have their own count, so a stranger
// guessing from elsewhere uses up only the strangers' tries and can't lock the owner out.
const strangers = createCounter({ max: num('QC_LOGIN_FAILS_PER_ACCOUNT', 20), windowMs: 30 * MIN });
const familiar = createCounter({ max: num('QC_LOGIN_FAILS_PER_NETWORK', 15), windowMs: 15 * MIN });
// Wrong passwords from one address, whatever the account: one machine trying a leaked list of emails and passwords
const perAddress = createCounter({ max: num('QC_LOGIN_FAILS_PER_ADDRESS', 100), windowMs: 15 * MIN });
// Wrong two-step codes for one account, however many times the sign-in is started again
const codes = createCounter({ max: num('QC_CODE_FAILS_PER_ACCOUNT', 15), windowMs: 60 * MIN });
// "Enter your password again" for a signed-in person: a borrowed or stolen session can't be used to guess it
const recheck = createCounter({ max: num('QC_RECHECK_FAILS', 10), windowMs: 15 * MIN });

const loginKeys = ({ accountId, network, known }) => (accountId ? (known ? [familiar, `${accountId}|${network}`] : [strangers, String(accountId)]) : null);
export const loginGuard = {
  wait(who) {
    const k = loginKeys(who);
    return Math.max(perAddress.wait(who.ip), k ? k[0].wait(k[1]) : 0);
  },
  failed(who) {
    perAddress.add(who.ip);
    const k = loginKeys(who);
    if (k) k[0].add(k[1]);
  },
  passed(who) { const k = loginKeys(who); if (k && who.known) k[0].clear(k[1]); },
};
export const codeGuard = codes;
export const recheckGuard = recheck;

/** A ceiling on requests from one address, far above what a busy office makes, so one machine can't flood the server. */
export function floodLimit(clientIp) {
  const max = num('QC_REQUESTS_PER_MINUTE', 6000);
  const hits = new Map();
  return (req, res, next) => {
    const t = Date.now(), ip = clientIp(req);
    // The server calling itself (assistants, slash commands) is counted per person instead
    if (!ip || (/^(::1|127\.|::ffff:127\.)/.test(ip) && !req.headers['x-forwarded-for'])) return next();
    const e = hits.get(ip);
    if (!e || t - e.start >= MIN) {
      hits.set(ip, { start: t, n: 1 });
      if (hits.size > 20000) for (const [k, v] of hits) if (t - v.start >= MIN) hits.delete(k);
      return next();
    }
    if (++e.n > max) { res.setHeader('Retry-After', String(Math.ceil((e.start + MIN - t) / 1000))); return res.status(429).json({ error: 'Too many requests. Please wait a moment.' }); }
    next();
  };
}

const hostOf = (value) => { try { return new URL(value).host.toLowerCase(); } catch { return ''; } };
/**
 * May a page at this Origin use the sign-in and account routes? Agram's own pages (the address in use, or
 * QC_PUBLIC_URL), the installed apps (their pages have no web address, so browsers send "null" or file://) and
 * development on this computer. Another website can't sign people in or guess passwords through its visitors' browsers.
 */
export function ownOrigin(req) {
  const origin = req.headers.origin;
  if (!origin || origin === 'null' || origin.startsWith('file:')) return true;
  const host = hostOf(origin);
  if (!host) return false;
  const name = host.replace(/:\d+$/, '');
  if (['localhost', '127.0.0.1', '[::1]'].includes(name)) return true;
  const forwarded = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim().toLowerCase();
  return [String(req.headers.host || '').toLowerCase(), forwarded, hostOf(process.env.QC_PUBLIC_URL || '')].includes(host);
}

/** One CSV cell. Text that a spreadsheet would run as a formula (=, +, -, @) is kept as plain text. */
export function csvCell(raw) {
  let value = String(raw ?? '');
  if (/^[\s\u200b\ufeff]*[=+@\-＝＋＠－]/u.test(value) && !/^-?\d+(\.\d+)?$/.test(value)) value = "'" + value;
  return `"${value.replace(/"/g, '""')}"`;
}
