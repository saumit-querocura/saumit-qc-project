import { createHmac } from 'node:crypto';

const DAY = 864e5;
const DAYS = new Set([7, 30, 90, 365]);
const PAGES = new Set(['home', 'privacy', 'terms', 'android', 'pricing', 'blog', 'solutions']);
// Guides, use-case pages and the website in other languages count too (by page name only)
const pageAllowed = (page) => PAGES.has(page) || /^(blog|solutions)\/[a-z0-9-]{1,80}$|^lang-[a-z]{2,3}$/.test(String(page || ''));
// Where a sign-up started: a page name and the button, e.g. "solutions/team-chat-app:hero". Never personal data.
export const cleanVia = (value) => { const v = String(value || '').trim().toLowerCase().slice(0, 90); return /^[a-z0-9/-]{1,80}(:[a-z-]{1,20})?$/.test(v) ? v : null; };
const INSTALL_ID = /^[a-z0-9_-]{22,64}$/i;
const VERSION = /^\d{1,5}\.\d{1,5}\.\d{1,5}(?:-[a-z0-9.-]{1,30})?$/i;
const BOTS = /bot|crawl|spider|slurp|preview|curl|wget|headless|python|uptime|monitor/i;
const dayOf = (at) => new Date(at).toISOString().slice(0, 10);
const instant = (at) => new Date(at).toISOString();

const EMAIL = /^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/;
/**
 * Who may see product stats: QC_STATS_OWNERS (comma-separated emails), plus the older single
 * QC_STATS_OWNER_EMAIL / QC_STATS_OWNER_ACCOUNT_ID pair. The pseudonymisation key is QC_STATS_KEY, or one derived
 * from QC_DATA_KEY so a server that already has its data key needs nothing extra.
 */
export function statsConfig(env = process.env) {
  const ownerId = Number(env.QC_STATS_OWNER_ACCOUNT_ID);
  const ownerEmail = String(env.QC_STATS_OWNER_EMAIL || '').trim().toLowerCase();
  const owners = [...new Set([...String(env.QC_STATS_OWNERS || '').split(','), ownerEmail].map((e) => e.trim().toLowerCase()).filter((e) => EMAIL.test(e)))];
  const dataKey = String(env.QC_DATA_KEY || '');
  const key = String(env.QC_STATS_KEY || '') || (dataKey.length >= 32 ? createHmac('sha256', dataKey).update('agram product stats').digest('hex') : '');
  let origin;
  try {
    const link = new URL(env.QC_STATS_ORIGIN || env.QC_PUBLIC_URL || '');
    if (link.protocol === 'https:' || (link.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(link.hostname))) origin = link.origin;
  } catch { /* No collection without an explicit origin. */ }
  return {
    enabled: owners.length > 0 && key.length >= 32 && !!origin,
    ownerId: Number.isSafeInteger(ownerId) && ownerId > 0 ? ownerId : null, ownerEmail, owners, key, origin, hostname: origin ? new URL(origin).hostname : '',
  };
}

/** Only the configured people, signed in with a verified email. A workspace-admin role is not a grant. */
export function canSeeStats(config, account) {
  const email = account?.email?.toLowerCase();
  if (!(config.enabled && account?.session_id && account.email_verified && email && config.owners.includes(email))) return false;
  // The older single-owner setting also pinned the account ID
  return !(config.ownerId && email === config.ownerEmail && account.id !== config.ownerId);
}

function privacyOptOut(headers) {
  return headers.dnt === '1' || headers['sec-gpc'] === '1';
}

function sourceOf(referrer, hostname) {
  try {
    const h = new URL(String(referrer || '')).hostname.toLowerCase();
    if (h === hostname) return 'internal';
    if (/(^|\.)(google\.[a-z.]+|bing\.com|duckduckgo\.com|search\.yahoo\.com)$/.test(h)) return 'search';
    if (/(^|\.)(linkedin\.com|facebook\.com|instagram\.com|x\.com|twitter\.com|reddit\.com|youtube\.com|t\.co)$/.test(h)) return 'social';
    return 'external';
  } catch { return 'direct_or_unknown'; }
}

export function createProductStats(connection, config = statsConfig(), clock = Date.now) {
  const enabled = config.enabled;
  const access = account => canSeeStats(config, account);
  if (!enabled) return { enabled, origin: null, access, recordPage() {}, recordWindows() {}, recordSignup() {}, snapshot() { return null; }, people() { return null; } };

  connection.exec(`
    CREATE TABLE IF NOT EXISTS product_stats_meta (
      key TEXT PRIMARY KEY, value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS product_stats_site_days (
      day TEXT PRIMARY KEY, pageviews INTEGER NOT NULL DEFAULT 0, visitors INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS product_stats_visit_keys (
      day TEXT NOT NULL, visitor TEXT NOT NULL, PRIMARY KEY(day, visitor)
    );
    CREATE TABLE IF NOT EXISTS product_stats_site_breakdown (
      day TEXT NOT NULL, page TEXT NOT NULL, source TEXT NOT NULL, views INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(day, page, source)
    );
    CREATE TABLE IF NOT EXISTS product_stats_windows (
      id_digest TEXT PRIMARY KEY, first_seen TEXT NOT NULL, last_seen TEXT NOT NULL, version TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_product_stats_win_first ON product_stats_windows(first_seen);
    CREATE TABLE IF NOT EXISTS product_stats_signup_sources (
      day TEXT NOT NULL, via TEXT NOT NULL, signups INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(day, via)
    );
  `);
  connection.prepare('INSERT OR IGNORE INTO product_stats_meta(key,value) VALUES(?,?)').run('started_at', instant(clock()));
  const startedAt = connection.prepare("SELECT value FROM product_stats_meta WHERE key = 'started_at'").get().value;
  function hash(...pieces) {
    return createHmac('sha256', config.key).update(JSON.stringify(pieces)).digest('hex');
  }
  const prune = () => connection.prepare('DELETE FROM product_stats_visit_keys WHERE day < ?').run(dayOf(clock() - DAY));
  prune();
  const timer = setInterval(prune, DAY);
  timer.unref?.();

  function recordPage({ page, method, hostname, headers, ip, status }) {
    if (!pageAllowed(page) || method !== 'GET' || hostname?.toLowerCase() !== config.hostname ||
        ![200, 304].includes(status) || privacyOptOut(headers) || /prefetch|prerender/i.test(String(headers['sec-purpose'] || headers.purpose || ''))) return false;
    const ua = String(headers['user-agent'] || '').slice(0, 256);
    if (!ua || BOTS.test(ua) || (headers['sec-fetch-dest'] && headers['sec-fetch-dest'] !== 'document')) return false;
    const day = dayOf(clock()), source = sourceOf(headers.referer, config.hostname);
    const visitorKey = ip ? hash('day-visitor', day, String(ip).slice(0, 110), ua) : null;
    connection.exec('BEGIN IMMEDIATE');
    try {
      const unique = visitorKey ? connection.prepare('INSERT OR IGNORE INTO product_stats_visit_keys(day, visitor) VALUES(?,?)').run(day, visitorKey).changes : 0;
      connection.prepare(`INSERT INTO product_stats_site_days(day,pageviews,visitors) VALUES(?,1,?)
        ON CONFLICT(day) DO UPDATE SET pageviews=pageviews+1, visitors=visitors+excluded.visitors`).run(day, unique);
      connection.prepare(`INSERT INTO product_stats_site_breakdown(day,page,source,views) VALUES(?,?,?,1)
        ON CONFLICT(day,page,source) DO UPDATE SET views=views+1`).run(day, page, source);
      connection.exec('COMMIT');
    } catch (err) { connection.exec('ROLLBACK'); throw err; }
    return true;
  }

  function recordWindows({ account, headers, id, version }) {
    if (!account?.session_id || privacyOptOut(headers)) return false;
    if (typeof id !== 'string' || !INSTALL_ID.test(id) || typeof version !== 'string' || !VERSION.test(version)) return false;
    const ua = String(headers['user-agent'] || '');
    if (!/windows/i.test(ua) || !/(electron|x-factor|agram\/)/i.test(ua)) return false;
    const t = instant(clock());
    connection.prepare(`INSERT INTO product_stats_windows(id_digest,first_seen,last_seen,version) VALUES(?,?,?,?)
      ON CONFLICT(id_digest) DO UPDATE SET last_seen=excluded.last_seen, version=excluded.version
      WHERE substr(last_seen,1,10) < substr(excluded.last_seen,1,10) OR version != excluded.version`)
      .run(hash('windows-installation', id), t, t, version);
    return true;
  }

  function compare(at, n) {
    // Only complete UTC days. Keep today's live count out of both comparison windows.
    const window = offset => ({ start:dayOf(at - (n + offset) * DAY), end_before:dayOf(at - offset * DAY) });
    const current = window(0), previous = window(n);
    const counts = ({start,end_before}) => {
      const signups = connection.prepare('SELECT COUNT(*) AS n FROM users WHERE created_at >= ? AND created_at < ?').get(start,end_before).n;
      // The day tracking was switched on may be partial, too. It can be inspected but not compared.
      const coverageKnown = start > startedAt.slice(0,10) || (start === startedAt.slice(0,10) && startedAt.endsWith('T00:00:00.000Z'));
      if (!coverageKnown) return {signups,views:null,visitors:null,windows_first_seen:null};
      const traffic = connection.prepare(`SELECT COALESCE(SUM(pageviews),0) AS views, COALESCE(SUM(visitors),0) AS visitors
        FROM product_stats_site_days WHERE day >= ? AND day < ?`).get(start,end_before);
      const windows_first_seen = connection.prepare('SELECT COUNT(*) AS n FROM product_stats_windows WHERE first_seen >= ? AND first_seen < ?').get(start,end_before).n;
      return {signups, ...traffic, windows_first_seen};
    };
    return { current:{...current,counts:counts(current)}, previous:{...previous,counts:counts(previous)} };
  }

  function activation(since, at) {
    // Include only retained accounts old enough to have had all seven days to join.
    const matureBy = instant(at - 7 * DAY);
    const { eligible, joined } = connection.prepare(`SELECT COUNT(*) AS eligible,
      COALESCE(SUM(EXISTS(SELECT 1 FROM memberships m WHERE m.user_id = u.id
      AND julianday(m.joined_at) >= julianday(u.created_at)
      AND julianday(m.joined_at) <= julianday(u.created_at) + 7)),0) AS joined
      FROM users u WHERE u.created_at >= ? AND u.created_at <= ?`).get(since,matureBy);
    return { eligible, joined, percent:eligible ? Math.round(joined / eligible * 1000) / 10 : null };
  }

  function snapshot(days) {
    const n = DAYS.has(Number(days)) ? Number(days) : 30;
    const at = clock(), today = dayOf(at), since = dayOf(at - (n - 1) * DAY);
    const totals = connection.prepare(`SELECT COUNT(*) AS total,
      SUM(CASE WHEN email_verified = 1 THEN 1 ELSE 0 END) AS email_marked_verified,
      SUM(CASE WHEN NOT EXISTS(SELECT 1 FROM memberships m WHERE m.user_id=u.id) THEN 1 ELSE 0 END) AS without_workspace,
      MIN(created_at) AS earliest FROM users u`).get();
    const active = (days) => {
      const from = instant(at - days * DAY);
      return connection.prepare('SELECT COUNT(*) AS n FROM users u WHERE u.last_seen >= ? OR EXISTS (SELECT 1 FROM sessions s WHERE s.user_id=u.id AND s.last_seen_at >= ?)').get(from, from).n;
    };
    const signups = connection.prepare('SELECT substr(created_at,1,10) AS day, COUNT(*) AS n FROM users WHERE created_at >= ? GROUP BY day').all(since);
    const traffic = connection.prepare('SELECT day,pageviews,visitors FROM product_stats_site_days WHERE day >= ?').all(since);
    const windows = connection.prepare('SELECT substr(first_seen,1,10) AS day, COUNT(*) AS n FROM product_stats_windows WHERE first_seen >= ? GROUP BY day').all(since);
    const sites = Object.fromEntries(traffic.map(r => [r.day,r]));
    const created = Object.fromEntries(signups.map(r => [r.day,r.n]));
    const opened = Object.fromEntries(windows.map(r => [r.day,r.n]));
    const coverageDay = startedAt.slice(0,10);
    const series = Array.from({length:n}, (_,i) => {
      const day = dayOf(at - (n - 1 - i) * DAY);
      const observed = day >= coverageDay;
      return {day, signups:created[day] || 0, views:observed ? sites[day]?.pageviews || 0 : null,
        visitors:observed ? sites[day]?.visitors || 0 : null, windows_first_seen:observed ? opened[day] || 0 : null};
    });
    return {
      days:n, today, started_at:startedAt, timezone:'UTC', comparison:compare(at,n),
      accounts:{...totals, email_marked_verified:totals.email_marked_verified || 0, without_workspace:totals.without_workspace || 0,
        active_1d:active(1), active_7d:active(7), active_30d:active(30), workspaces:connection.prepare('SELECT COUNT(*) n FROM teams').get().n,
        signups_in_range:series.reduce((sum,d)=>sum+d.signups,0), joined_within_7d:activation(since,at)},
      website:{
        pageviews:traffic.reduce((sum,d)=>sum+d.pageviews,0),
        visitor_days:traffic.reduce((sum,d)=>sum+d.visitors,0),
        pages: connection.prepare('SELECT page AS label, SUM(views) AS views FROM product_stats_site_breakdown WHERE day >= ? GROUP BY page ORDER BY views DESC').all(since),
        sources: connection.prepare('SELECT source AS label, SUM(views) AS views FROM product_stats_site_breakdown WHERE day >= ? AND source <> ? GROUP BY source ORDER BY views DESC').all(since,'internal'),
        signup_sources: connection.prepare('SELECT via AS label, SUM(signups) AS signups FROM product_stats_signup_sources WHERE day >= ? GROUP BY via ORDER BY signups DESC LIMIT 50').all(since),
        // Sign-ups per page next to that page's views: which pages turn visits into accounts
        conversion: (() => {
          const views = Object.fromEntries(connection.prepare('SELECT page, SUM(views) AS v FROM product_stats_site_breakdown WHERE day >= ? GROUP BY page').all(since).map((r) => [r.page, r.v]));
          const byPage = {};
          for (const r of connection.prepare('SELECT via, SUM(signups) AS n FROM product_stats_signup_sources WHERE day >= ? GROUP BY via').all(since)) {
            const page = r.via.split(':')[0];
            byPage[page] = (byPage[page] || 0) + r.n;
          }
          return Object.entries(byPage).map(([label, signups]) => ({ label, signups, views: views[label] ?? null, rate: views[label] ? Math.round((signups / views[label]) * 1000) / 10 : null }))
            .sort((a, b) => b.signups - a.signups);
        })(),
      },
      windows:{total:connection.prepare('SELECT COUNT(*) n FROM product_stats_windows').get().n,
        active_30d:connection.prepare('SELECT COUNT(*) n FROM product_stats_windows WHERE last_seen >= ?').get(instant(at - 30 * DAY)).n,
        first_seen_in_range:series.reduce((sum,d)=>sum+(d.windows_first_seen || 0),0),
        versions:connection.prepare('SELECT version, COUNT(*) n FROM product_stats_windows GROUP BY version ORDER BY n DESC, version DESC LIMIT 10').all()},
      series,
    };
  }

  /** Count one new account against the page and button it started from ("direct" when unknown). */
  function recordSignup(via) {
    const label = cleanVia(via) || 'direct';
    connection.prepare(`INSERT INTO product_stats_signup_sources(day,via,signups) VALUES(?,?,1)
      ON CONFLICT(day,via) DO UPDATE SET signups=signups+1`).run(dayOf(clock()), label);
    return label;
  }

  /** Everyone with an account: email, name, when they joined and when they last signed in or used Agram. */
  function people({ q = '', limit = 500 } = {}) {
    const term = `%${String(q).trim().toLowerCase().replace(/[%_\\]/g, (c) => '\\' + c).slice(0, 80)}%`;
    const rows = connection.prepare(`SELECT u.id, u.email, u.name, u.created_at, u.email_verified,
        MAX(COALESCE(u.last_seen, ''), COALESCE((SELECT MAX(s.last_seen_at) FROM sessions s WHERE s.user_id = u.id), '')) AS last_seen,
        (SELECT MAX(s.created_at) FROM sessions s WHERE s.user_id = u.id) AS last_sign_in,
        (SELECT COUNT(*) FROM sessions s WHERE s.user_id = u.id) AS devices,
        (SELECT COUNT(*) FROM memberships m WHERE m.user_id = u.id) AS workspaces
      FROM users u WHERE lower(u.email) LIKE ? ESCAPE '\\' OR lower(u.name) LIKE ? ESCAPE '\\'
      ORDER BY last_seen DESC, u.created_at DESC LIMIT ?`).all(term, term, Math.min(Math.max(Number(limit) || 500, 1), 5000));
    const total = connection.prepare('SELECT COUNT(*) n FROM users').get().n;
    return { total, people: rows.map((r) => ({ ...r, email_verified: !!r.email_verified, last_seen: r.last_seen || null })) };
  }

  return { enabled, origin: config.origin, access, recordPage, recordWindows, recordSignup, snapshot, people };
}

const GITHUB = 'https://api.github.com/repos/saumit-querocura/saumit-qc-project/releases';
export const RELEASES_URL = 'https://github.com/saumit-querocura/saumit-qc-project/releases';
const ASSET = /\.(?:exe|msix|appx)(?:bundle)?$/i;
const validAmount = value => Number.isSafeInteger(value) && value >= 0 ? value : 0;

export function githubDownloads(fetcher = fetch, clock = Date.now) {
  let cached, pending;
  return async function read() {
    const at = clock();
    if (cached && at - Date.parse(cached.checked_at) < 15 * 60e3) return cached;
    if (pending) return pending;
    pending = (async () => {
      try {
        const history = [];
        for (let page = 1; page <= 10; page++) {
          const response = await fetcher(`${GITHUB}?per_page=100&page=${page}`,{signal:AbortSignal.timeout(6500),
            headers:{Accept:'application/vnd.github+json','User-Agent':'Agram product stats'},redirect:'error'});
          if (!response.ok) throw new Error('GitHub release data unavailable');
          const releases = await response.json();
          if (!Array.isArray(releases)) throw new Error('Unexpected GitHub release data');
          for (const release of releases) {
            if (release.draft || !release.published_at || !Array.isArray(release.assets)) continue;
            const assets = release.assets.filter(a=>typeof a.name === 'string' && ASSET.test(a.name));
            if (assets.length) history.push({ tag:String(release.tag_name || '').slice(0,60), published_at:release.published_at,
              downloads:assets.reduce((sum,a)=>sum+validAmount(a.download_count),0) });
          }
          if (releases.length < 100) break;
          if (page === 10) throw new Error('Release history exceeds retrieval limit');
        }
        cached = { available:true, source:RELEASES_URL, checked_at:instant(clock()), total:history.reduce((sum,r)=>sum+r.downloads,0), releases:history };
        return cached;
      } catch { return cached ? {...cached, stale:true} : {available:false, source:RELEASES_URL}; }
    })();
    try { return await pending; } finally { pending = null; }
  };
}
