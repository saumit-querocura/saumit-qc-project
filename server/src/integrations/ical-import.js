// Your other calendars inside Agram. A person pastes the private iCal address of a Google, Outlook, Apple or any
// other calendar, and its events appear (read-only, only to them) in Agram's calendar next to team events, so
// clashes show before they book anything. Addresses are stored encrypted, fetched over https only and never from
// private networks, re-read at most every 15 minutes, and recurring events are expanded here.
import dns from 'node:dns';
import https from 'node:https';
import http from 'node:http';
import { accounts, now } from '../db.js';
import { seal, unseal } from '../security.js';
import { destinationProblem, privateAddress } from './webhooks.js';

accounts.exec(`
  CREATE TABLE IF NOT EXISTS calendar_subscriptions (
    id INTEGER PRIMARY KEY,
    account_id INTEGER NOT NULL,
    team_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT '#0ea5e9',
    url_sealed TEXT NOT NULL,
    host TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    last_ok_at TEXT,
    last_error TEXT,
    event_count INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS idx_calendar_subscriptions_owner ON calendar_subscriptions(account_id, team_id);
`);

// ---- Reading iCalendar ----------------------------------------------------------------------------
const unescape = (s) => String(s || '').replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1');

/** The events in an iCalendar file, with their raw times and rules. */
export function parseIcs(text) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n');
  const events = [];
  let name = '', cur = null, depth = 0;
  for (const line of lines) {
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const [key, ...params] = line.slice(0, colon).split(';');
    const value = line.slice(colon + 1);
    const prop = key.toUpperCase();
    const p = Object.fromEntries(params.map((x) => { const i = x.indexOf('='); return [x.slice(0, i).toUpperCase(), x.slice(i + 1).replace(/^"|"$/g, '')]; }));
    if (prop === 'BEGIN' && value.toUpperCase() === 'VEVENT') { cur = { exdates: [] }; depth = 0; continue; }
    if (cur && prop === 'BEGIN') { depth++; continue; } // VALARM and friends
    if (cur && prop === 'END' && depth) { depth--; continue; }
    if (prop === 'END' && value.toUpperCase() === 'VEVENT') { if (cur?.start) events.push(cur); cur = null; continue; }
    if (!cur) { if (prop === 'X-WR-CALNAME' && !name) name = unescape(value).trim(); continue; }
    if (depth) continue;
    if (prop === 'UID') cur.uid = value.trim();
    else if (prop === 'SUMMARY') cur.title = unescape(value).trim();
    else if (prop === 'LOCATION') cur.location = unescape(value).trim();
    else if (prop === 'STATUS') cur.status = value.trim().toUpperCase();
    else if (prop === 'TRANSP') cur.transp = value.trim().toUpperCase();
    else if (prop === 'DTSTART') cur.start = { value: value.trim(), tz: p.TZID, date: p.VALUE === 'DATE' || /^\d{8}$/.test(value.trim()) };
    else if (prop === 'DTEND') cur.end = { value: value.trim(), tz: p.TZID, date: p.VALUE === 'DATE' || /^\d{8}$/.test(value.trim()) };
    else if (prop === 'DURATION') cur.duration = value.trim();
    else if (prop === 'RRULE') cur.rrule = Object.fromEntries(value.split(';').map((kv) => kv.split('=')).map(([k, v]) => [k.toUpperCase(), v]));
    else if (prop === 'EXDATE') for (const v of value.split(',')) cur.exdates.push({ value: v.trim(), tz: p.TZID, date: p.VALUE === 'DATE' || /^\d{8}$/.test(v.trim()) });
    else if (prop === 'RECURRENCE-ID') cur.recurrenceId = { value: value.trim(), tz: p.TZID, date: p.VALUE === 'DATE' || /^\d{8}$/.test(value.trim()) };
  }
  return { name, events };
}

// Outlook writes Windows zone names; these are the common ones.
const WINDOWS_ZONES = {
  'India Standard Time': 'Asia/Kolkata', 'Sri Lanka Standard Time': 'Asia/Colombo', 'Nepal Standard Time': 'Asia/Kathmandu', 'Bangladesh Standard Time': 'Asia/Dhaka',
  'Pakistan Standard Time': 'Asia/Karachi', 'Arabian Standard Time': 'Asia/Dubai', 'Arab Standard Time': 'Asia/Riyadh', 'Singapore Standard Time': 'Asia/Singapore',
  'China Standard Time': 'Asia/Shanghai', 'Tokyo Standard Time': 'Asia/Tokyo', 'Korea Standard Time': 'Asia/Seoul', 'SE Asia Standard Time': 'Asia/Bangkok',
  'AUS Eastern Standard Time': 'Australia/Sydney', 'W. Australia Standard Time': 'Australia/Perth', 'New Zealand Standard Time': 'Pacific/Auckland',
  'GMT Standard Time': 'Europe/London', 'Greenwich Standard Time': 'Atlantic/Reykjavik', 'W. Europe Standard Time': 'Europe/Berlin', 'Romance Standard Time': 'Europe/Paris',
  'Central Europe Standard Time': 'Europe/Budapest', 'Central European Standard Time': 'Europe/Warsaw', 'E. Europe Standard Time': 'Europe/Chisinau', 'FLE Standard Time': 'Europe/Kiev',
  'GTB Standard Time': 'Europe/Bucharest', 'Russian Standard Time': 'Europe/Moscow', 'South Africa Standard Time': 'Africa/Johannesburg', 'E. Africa Standard Time': 'Africa/Nairobi',
  'W. Central Africa Standard Time': 'Africa/Lagos', 'Egypt Standard Time': 'Africa/Cairo', 'Eastern Standard Time': 'America/New_York', 'Central Standard Time': 'America/Chicago',
  'Mountain Standard Time': 'America/Denver', 'US Mountain Standard Time': 'America/Phoenix', 'Pacific Standard Time': 'America/Los_Angeles', 'Alaskan Standard Time': 'America/Anchorage',
  'Hawaiian Standard Time': 'Pacific/Honolulu', 'Atlantic Standard Time': 'America/Halifax', 'E. South America Standard Time': 'America/Sao_Paulo', 'SA Eastern Standard Time': 'America/Cayenne',
  'Argentina Standard Time': 'America/Buenos_Aires', 'SA Pacific Standard Time': 'America/Bogota', 'Central Standard Time (Mexico)': 'America/Mexico_City', 'UTC': 'UTC', 'Coordinated Universal Time': 'UTC',
};
const validZone = (tz) => { try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; } };
export function zoneOf(tzid, fallback) {
  if (!tzid) return fallback;
  const t = String(tzid).replace(/^\/+/, '').replace(/^.*?(?=[A-Z][a-z]+\/)/, '');
  if (WINDOWS_ZONES[tzid]) return WINDOWS_ZONES[tzid];
  return validZone(t) ? t : validZone(tzid) ? tzid : fallback;
}
/** Minutes a zone is ahead of UTC at an instant. */
function offset(ms, tz) {
  const f = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    .formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return (Date.UTC(+f.year, +f.month - 1, +f.day, +f.hour % 24, +f.minute, +f.second) - Math.floor(ms / 1000) * 1000) / 60000;
}
/** The instant of a wall-clock time in a zone. */
export function wallToMs(y, mo, d, h, mi, tz) {
  const wall = Date.UTC(y, mo - 1, d, h, mi);
  let t = wall - offset(wall, tz) * 60000;
  t = wall - offset(t, tz) * 60000;
  return t;
}
/** The wall-clock time of an instant in a zone, as YYYY-MM-DDTHH:MM. */
export const msToWall = (ms, tz) => new Date(ms + offset(ms, tz) * 60000).toISOString().slice(0, 16);

/** { y, mo, d, h, mi, utc } from an iCalendar date or date-time. */
function fields(v) {
  const m = String(v.value).match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/);
  if (!m) return null;
  return { y: +m[1], mo: +m[2], d: +m[3], h: +(m[4] || 0), mi: +(m[5] || 0), utc: !!m[7], date: v.date || !m[4] };
}
const instant = (f, tz) => (f.utc ? Date.UTC(f.y, f.mo - 1, f.d, f.h, f.mi) : wallToMs(f.y, f.mo, f.d, f.h, f.mi, tz));
function durationMs(s) {
  const m = String(s || '').match(/^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
  if (!m) return null;
  return (m[1] === '-' ? -1 : 1) * ((+m[2] || 0) * 7 * 864e5 + (+m[3] || 0) * 864e5 + (+m[4] || 0) * 36e5 + (+m[5] || 0) * 6e4 + (+m[6] || 0) * 1e3);
}

const DAYS = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
const addDays = (y, mo, d, n) => { const t = new Date(Date.UTC(y, mo - 1, d + n)); return [t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()]; };
const dow = (y, mo, d) => new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
const daysIn = (y, mo) => new Date(Date.UTC(y, mo, 0)).getUTCDate();

/** The local dates (y, mo, d) on which a rule repeats, starting at the event's first day, in order. */
function* ruleDates(f, rule) {
  const freq = rule.FREQ, every = Math.max(1, +rule.INTERVAL || 1);
  const byday = (rule.BYDAY || '').split(',').filter(Boolean).map((x) => { const m = x.match(/^([+-]?\d+)?(SU|MO|TU|WE|TH|FR|SA)$/); return m ? { n: m[1] ? +m[1] : null, day: DAYS[m[2]] } : null; }).filter(Boolean);
  const bymonthday = (rule.BYMONTHDAY || '').split(',').filter(Boolean).map(Number);
  if (freq === 'DAILY') { for (let i = 0; ; i += every) yield addDays(f.y, f.mo, f.d, i); }
  if (freq === 'WEEKLY') {
    const days = byday.length ? byday.map((b) => b.day) : [dow(f.y, f.mo, f.d)];
    const weekStart = addDays(f.y, f.mo, f.d, -((dow(f.y, f.mo, f.d) + 6) % 7)); // Monday of the first week
    for (let w = 0; ; w += every) for (const k of [1, 2, 3, 4, 5, 6, 0].filter((x) => days.includes(x))) yield addDays(...weekStart, w * 7 + ((k + 6) % 7));
  }
  if (freq === 'MONTHLY' || freq === 'YEARLY') {
    for (let i = 0; ; i += every) {
      const months = freq === 'MONTHLY' ? [[f.y + Math.floor((f.mo - 1 + i) / 12), ((f.mo - 1 + i) % 12) + 1]]
        : (rule.BYMONTH ? rule.BYMONTH.split(',').map(Number) : [f.mo]).map((mo) => [f.y + i, mo]);
      for (const [y, mo] of months) {
        const n = daysIn(y, mo), out = [];
        if (byday.length) {
          for (const b of byday) {
            const all = []; for (let d = 1; d <= n; d++) if (dow(y, mo, d) === b.day) all.push(d);
            if (b.n == null) out.push(...all); else { const d = b.n > 0 ? all[b.n - 1] : all[all.length + b.n]; if (d) out.push(d); }
          }
        } else if (bymonthday.length) for (const md of bymonthday) { const d = md > 0 ? md : n + md + 1; if (d >= 1 && d <= n) out.push(d); }
        else if (f.d <= n) out.push(f.d);
        for (const d of [...new Set(out)].sort((a, b) => a - b)) yield [y, mo, d];
      }
    }
  }
}

/**
 * Occurrences between `from` and `to` (ms), in the calendar's own zones, as
 * { uid, title, location, start, end, allDay } with start/end in ms.
 */
export function expand(events, from, to, fallbackTz = 'UTC') {
  const out = [];
  const overrides = new Map(); // uid → Set of replaced instants
  for (const e of events) {
    if (!e.recurrenceId) continue;
    const f = fields(e.recurrenceId);
    if (f) { const s = overrides.get(e.uid) || new Set(); s.add(instant(f, zoneOf(e.recurrenceId.tz || e.start.tz, fallbackTz))); overrides.set(e.uid, s); }
  }
  for (const e of events) {
    if (e.status === 'CANCELLED') continue;
    const f = fields(e.start);
    if (!f) continue;
    const tz = zoneOf(e.start.tz, fallbackTz);
    const allDay = f.date;
    const startMs = allDay ? Date.UTC(f.y, f.mo - 1, f.d) : instant(f, tz);
    const ef = e.end && fields(e.end);
    let length = ef ? (allDay ? Date.UTC(ef.y, ef.mo - 1, ef.d) : instant(ef, zoneOf(e.end.tz, tz))) - startMs : durationMs(e.duration) ?? (allDay ? 864e5 : 0);
    if (!(length > 0)) length = allDay ? 864e5 : 30 * 6e4;
    const base = { uid: e.uid || `${f.y}${f.mo}${f.d}${e.title}`, title: e.title || 'Busy', location: e.location || '', allDay, free: e.transp === 'TRANSPARENT' };
    const push = (s) => { if (s < to && s + length > from) out.push({ ...base, start: s, end: s + length }); };
    if (!e.rrule || e.recurrenceId) { push(startMs); continue; }
    const rule = e.rrule;
    if (!['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(rule.FREQ)) { push(startMs); continue; }
    const until = rule.UNTIL ? (() => { const u = fields({ value: rule.UNTIL }); return u ? (u.date ? Date.UTC(u.y, u.mo - 1, u.d, 23, 59) : instant(u, tz)) : Infinity; })() : Infinity;
    const count = rule.COUNT ? +rule.COUNT : Infinity;
    const skip = new Set(e.exdates.map((x) => { const g = fields(x); return g && (g.date && !allDay ? null : g.date ? Date.UTC(g.y, g.mo - 1, g.d) : instant(g, zoneOf(x.tz, tz))); }).filter((x) => x != null));
    const skipDays = new Set(e.exdates.map((x) => fields(x)).filter((g) => g?.date).map((g) => `${g.y}-${g.mo}-${g.d}`));
    const replaced = overrides.get(e.uid) || new Set();
    let n = 0, guard = 0;
    for (const [y, mo, d] of ruleDates(f, rule)) {
      if (++guard > 20000) break;
      const s = allDay ? Date.UTC(y, mo - 1, d) : wallToMs(y, mo, d, f.h, f.mi, tz);
      if (s < startMs) continue;
      if (s > until || n >= count || s >= to) break;
      n++;
      if (skip.has(s) || skipDays.has(`${y}-${mo}-${d}`) || replaced.has(s)) continue;
      push(s);
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

// ---- Fetching ---------------------------------------------------------------------------------------
const allowPrivate = () => process.env.QC_WEBHOOK_ALLOW_PRIVATE === '1'; // local testing only
function safeLookup(hostname, options, cb) {
  dns.lookup(hostname, { ...options, all: true }, (err, list) => {
    if (err) return cb(err);
    if (!allowPrivate() && list.some((a) => privateAddress(a.address))) return cb(new Error('That address is not on the public internet'));
    if (options.all) return cb(null, list);
    cb(null, list[0].address, list[0].family);
  });
}
export const normaliseUrl = (url) => String(url || '').trim().replace(/^webcals?:\/\//i, 'https://');

/** GET a calendar file: https only, public addresses only, at most 3 redirects, 5 MB and 15 seconds. */
export function fetchCalendar(url, redirects = 0) {
  return new Promise((resolve, reject) => {
    const problem = destinationProblem(url);
    if (problem) return reject(new Error(problem.replace('Webhook addresses', 'Calendar addresses')));
    const u = new URL(url);
    const req = (u.protocol === 'https:' ? https : http).get(u, { lookup: safeLookup, timeout: 15000, headers: { 'User-Agent': 'Agram-Calendar/1.0', Accept: 'text/calendar, */*' } }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.resume();
        if (redirects >= 3) return reject(new Error('The calendar address redirects too many times'));
        return fetchCalendar(new URL(res.headers.location, u).toString(), redirects + 1).then(resolve, reject);
      }
      if (res.statusCode === 404 || res.statusCode === 401 || res.statusCode === 403) { res.resume(); return reject(new Error('That calendar address is not shared or no longer works')); }
      if (res.statusCode < 200 || res.statusCode >= 300) { res.resume(); return reject(new Error(`The calendar server answered ${res.statusCode}`)); }
      const chunks = []; let n = 0;
      res.on('data', (c) => { n += c.length; if (n > 5 * 1024 * 1024) { res.destroy(); reject(new Error('That calendar is larger than 5 MB')); } else chunks.push(c); });
      res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error('The calendar server did not answer within 15 seconds')));
    req.on('error', reject);
  });
}

// ---- Subscriptions ----------------------------------------------------------------------------------
const cache = new Map(); // id → { at, parsed, pending }
const FRESH = 15 * 60e3;
const out = (s) => ({ id: s.id, name: s.name, color: s.color, host: s.host, created_at: s.created_at, last_ok_at: s.last_ok_at, last_error: s.last_error, event_count: s.event_count });
const COLORS = ['#0ea5e9', '#f97316', '#22c55e', '#a855f7', '#ec4899', '#eab308'];

async function load(sub, force = false) {
  const c = cache.get(sub.id);
  if (c?.pending) return c.pending;
  if (!force && c && Date.now() - c.at < FRESH) return c.parsed;
  const pending = (async () => {
    try {
      const text = await fetchCalendar(unseal(Buffer.from(sub.url_sealed, 'base64')).toString('utf8'));
      if (!/BEGIN:VCALENDAR/i.test(text)) throw new Error('That address did not return a calendar');
      const parsed = parseIcs(text);
      cache.set(sub.id, { at: Date.now(), parsed });
      accounts.prepare('UPDATE calendar_subscriptions SET last_ok_at = ?, last_error = NULL, event_count = ? WHERE id = ?').run(now(), parsed.events.length, sub.id);
      return parsed;
    } catch (e) {
      accounts.prepare('UPDATE calendar_subscriptions SET last_error = ? WHERE id = ?').run(String(e.message).slice(0, 200), sub.id);
      cache.set(sub.id, { at: Date.now() - FRESH + 60e3, parsed: c?.parsed || { name: '', events: [] } }); // try again in a minute
      throw e;
    }
  })();
  cache.set(sub.id, { ...(c || { at: 0, parsed: null }), pending });
  try { return await pending; } finally { const x = cache.get(sub.id); if (x?.pending === pending) cache.set(sub.id, { at: x.at, parsed: x.parsed }); }
}

/** Routes, inside a team: `who(req)` is the signed-in account and `tz()` the team's time zone. */
export function mountCalendarRoutes(app, { teamId, tz, sessionOnly }) {
  const mine = (req) => accounts.prepare('SELECT * FROM calendar_subscriptions WHERE account_id = ? AND team_id = ? ORDER BY id').all(req.user.id, teamId());
  app.get('/api/calendars', (req, res) => res.json(mine(req).map(out)));
  app.post('/api/calendars', sessionOnly, async (req, res) => {
    const url = normaliseUrl(req.body?.url);
    const problem = destinationProblem(url);
    if (problem) return res.status(400).json({ error: problem.replace('Webhook addresses', 'Calendar addresses') });
    if (mine(req).length >= 10) return res.status(400).json({ error: 'You can add up to 10 calendars' });
    let parsed;
    try {
      const text = await fetchCalendar(url);
      if (!/BEGIN:VCALENDAR/i.test(text)) throw new Error('That address did not return a calendar. Use the private iCal (.ics) address.');
      parsed = parseIcs(text);
    } catch (e) { return res.status(400).json({ error: e.message }); }
    const name = String(req.body?.name || parsed.name || new URL(url).hostname).trim().slice(0, 60);
    const color = /^#[0-9a-f]{6}$/i.test(req.body?.color || '') ? req.body.color : COLORS[mine(req).length % COLORS.length];
    const info = accounts.prepare('INSERT INTO calendar_subscriptions (account_id, team_id, name, color, url_sealed, host, created_at, last_ok_at, event_count) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(req.user.id, teamId(), name, color, seal(Buffer.from(url, 'utf8')).toString('base64'), new URL(url).hostname, now(), now(), parsed.events.length);
    cache.set(Number(info.lastInsertRowid), { at: Date.now(), parsed });
    res.status(201).json(out(accounts.prepare('SELECT * FROM calendar_subscriptions WHERE id = ?').get(Number(info.lastInsertRowid))));
  });
  app.patch('/api/calendars/:id', sessionOnly, (req, res) => {
    const s = mine(req).find((x) => x.id === Number(req.params.id));
    if (!s) return res.status(404).json({ error: 'Calendar not found' });
    const name = 'name' in (req.body || {}) ? String(req.body.name).trim().slice(0, 60) || s.name : s.name;
    const color = /^#[0-9a-f]{6}$/i.test(req.body?.color || '') ? req.body.color : s.color;
    accounts.prepare('UPDATE calendar_subscriptions SET name = ?, color = ? WHERE id = ?').run(name, color, s.id);
    res.json(out({ ...s, name, color }));
  });
  app.delete('/api/calendars/:id', sessionOnly, (req, res) => {
    accounts.prepare('DELETE FROM calendar_subscriptions WHERE id = ? AND account_id = ?').run(Number(req.params.id), req.user.id);
    cache.delete(Number(req.params.id));
    res.json({ ok: true });
  });
  // Occurrences in the team's wall-clock time, matching Agram events (YYYY-MM-DDTHH:MM)
  app.get('/api/calendars/events', async (req, res) => {
    const zone = tz();
    const fromW = String(req.query.from || ''), toW = String(req.query.to || '');
    const wall = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
    if (!wall.test(fromW) || !wall.test(toW) || fromW >= toW) return res.status(400).json({ error: 'Invalid date range' });
    const p = (w) => w.match(/\d+/g).map(Number);
    const from = wallToMs(...p(fromW), zone), to = wallToMs(...p(toW), zone);
    if (to - from > 400 * 864e5) return res.status(400).json({ error: 'Ask for a shorter range' });
    const subs = mine(req);
    const results = await Promise.allSettled(subs.map((s) => load(s, req.query.refresh === '1')));
    const items = [];
    subs.forEach((s, i) => {
      if (results[i].status !== 'fulfilled') return;
      for (const o of expand(results[i].value.events, from, to, zone).slice(0, 2000)) {
        items.push({
          id: `cal${s.id}:${o.uid}:${o.start}`, calendar_id: s.id, calendar: s.name, color: s.color, title: o.title, location: o.location, all_day: o.allDay, free: o.free,
          // An all-day event is the same dates everywhere
          starts_at: o.allDay ? new Date(o.start).toISOString().slice(0, 10) + 'T00:00' : msToWall(o.start, zone),
          ends_at: o.allDay ? new Date(o.end).toISOString().slice(0, 10) + 'T00:00' : msToWall(o.end, zone),
        });
      }
    });
    const fresh = mine(req);
    res.set('Cache-Control', 'private, no-store').json({ events: items, calendars: fresh.map(out) });
  });
}
