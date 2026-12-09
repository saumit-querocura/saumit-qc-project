// Daily call time, worked out from the call relay's free monthly traffic and how many people use Agram.
//
// Most calls go directly between people and cost nothing. The ones that can't (strict office firewalls, some
// mobile networks) go through the relay, and the relay's traffic is what's limited: Oracle's Always Free tier
// includes 10 TB a month. So:
//
//   left this month   = budget (80% of the free traffic, to keep a margin) − relay traffic used so far
//   per person today  = left this month ÷ days left in the month ÷ people who used Agram in the last 30 days
//   minutes           = per person today ÷ (expected relay cost of one minute)
//
// "Expected relay cost" is the cost of a relayed minute times the share of call time that actually goes through
// the relay (measured, starting from a cautious guess). Voice gets 35% of each person's share, video 65%.
// Each day the numbers are worked out again, so limits grow when traffic is spare and shrink as more people join.
// If the month's budget is ever used up, the relay is switched off until the 1st: calls still connect directly.
import { accounts } from './db.js';
import { relayProviders } from './relay.js';

accounts.exec(`
CREATE TABLE IF NOT EXISTS call_time (
  day TEXT NOT NULL,
  user_id INTEGER NOT NULL,
  voice_s INTEGER NOT NULL DEFAULT 0,
  video_s INTEGER NOT NULL DEFAULT 0,
  relay_s INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, user_id)
);
CREATE TABLE IF NOT EXISTS relay_traffic (
  month TEXT PRIMARY KEY,
  bytes INTEGER NOT NULL DEFAULT 0
);
`);

const num = (k, d) => { const v = Number(process.env[k]); return Number.isFinite(v) && v >= 0 && process.env[k] !== '' && process.env[k] != null ? v : d; };
const GB = 1024 ** 3;
/**
 * The relay's free traffic a month, unless QC_RELAY_MONTHLY_GB says otherwise: Agram's own relay (coturn, e.g. on
 * Oracle Always Free) 10 TB; Cloudflare's relay 1,000 GB free; anything else a cautious 50 GB.
 */
function freeMonthlyGb() {
  const p = relayProviders();
  if (p.includes('coturn')) return 10240;
  if (p.includes('cloudflare')) return 1000;
  return 50;
}
export const settings = () => ({
  monthly_gb: num('QC_RELAY_MONTHLY_GB', freeMonthlyGb()),
  share: Math.min(1, num('QC_RELAY_BUDGET_SHARE', 0.8)),
  max_voice_min: num('QC_CALL_MAX_VOICE_MIN', 240),
  max_video_min: num('QC_CALL_MAX_VIDEO_MIN', 120),
  min_voice_min: num('QC_CALL_MIN_VOICE_MIN', 10),
  min_video_min: num('QC_CALL_MIN_VIDEO_MIN', 5),
  limits_on: process.env.QC_CALL_LIMITS !== 'off',
});
// Relay traffic for one relayed minute (the relay sends both ways), at the bitrates the app uses on relayed calls.
export const RELAYED_MINUTE = { voice: (2 * 48_000 * 60) / 8, video: (2 * 900_000 * 60) / 8 };
const PRIOR_SHARE = 0.3, PRIOR_WEIGHT_S = 3600; // a cautious guess until there's enough measured call time

// Days and months follow India time, so limits reset at midnight IST.
const IST = 5.5 * 3600e3;
export const dayKey = (t = Date.now()) => new Date(t + IST).toISOString().slice(0, 10);
const monthKey = (t = Date.now()) => dayKey(t).slice(0, 7);
function daysLeftInMonth(t = Date.now()) {
  const d = new Date(t + IST);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  return last - d.getUTCDate() + 1;
}
/** Seconds until the next midnight IST. */
export function secondsToReset(t = Date.now()) {
  const d = new Date(t + IST);
  return Math.ceil((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1) - d.getTime()) / 1000);
}

let cache = { at: 0, key: '', value: null };
const fresh = () => { cache = { at: 0, key: '', value: null }; };

export const relayBytesThisMonth = () => accounts.prepare('SELECT bytes FROM relay_traffic WHERE month = ?').get(monthKey())?.bytes || 0;
export function activeUsers() {
  const since = new Date(Date.now() - 30 * 86400e3).toISOString();
  return Math.max(1, accounts.prepare('SELECT COUNT(*) c FROM users WHERE last_seen > ?').get(since).c);
}
/** Share of call time that went through the relay in the last 30 days. */
export function relayShare() {
  const since = dayKey(Date.now() - 30 * 86400e3);
  const r = accounts.prepare('SELECT COALESCE(SUM(voice_s + video_s), 0) total, COALESCE(SUM(relay_s), 0) relayed FROM call_time WHERE day >= ?').get(since);
  return Math.min(1, Math.max(0.05, (r.relayed + PRIOR_SHARE * PRIOR_WEIGHT_S) / (r.total + PRIOR_WEIGHT_S)));
}

/** Today's limits for everyone (worked out at most once a minute). */
export function currentLimits() {
  const key = dayKey();
  if (cache.value && cache.key === key && Date.now() - cache.at < 60e3) return cache.value;
  const s = settings();
  const budget = s.monthly_gb * GB * s.share;
  const used = relayBytesThisMonth();
  const left = Math.max(0, budget - used);
  const people = activeUsers();
  const share = relayShare();
  const perPerson = left / daysLeftInMonth() / people;
  const minutes = (part, kind, lo, hi) => Math.max(lo, Math.min(hi, Math.floor((perPerson * part) / (share * RELAYED_MINUTE[kind]))));
  const value = {
    voice_min: minutes(0.35, 'voice', s.min_voice_min, s.max_voice_min),
    video_min: minutes(0.65, 'video', s.min_video_min, s.max_video_min),
    relay_open: used < budget,
    budget_gb: Math.round(budget / GB), used_gb: Math.round((used / GB) * 10) / 10,
    active_users: people, relay_share: Math.round(share * 100) / 100, days_left: daysLeftInMonth(),
    limits_on: s.limits_on,
  };
  cache = { at: Date.now(), key, value };
  return value;
}

const readTime = (userId) => accounts.prepare('SELECT voice_s, video_s FROM call_time WHERE day = ? AND user_id = ?').get(dayKey(), userId) || { voice_s: 0, video_s: 0 };
/** Seconds of voice or video call time this person has left today (Infinity when limits are off). */
export function secondsLeft(userId, kind) {
  const l = currentLimits();
  if (!l.limits_on) return Infinity;
  const t = readTime(userId);
  return kind === 'video' ? l.video_min * 60 - t.video_s : l.voice_min * 60 - t.voice_s;
}
export function callTimeToday(userId) {
  const l = currentLimits();
  const t = readTime(userId);
  return {
    voice: { limit_min: l.voice_min, used_min: Math.floor(t.voice_s / 60) },
    video: { limit_min: l.video_min, used_min: Math.floor(t.video_s / 60) },
    limits_on: l.limits_on, resets_in_s: secondsToReset(),
  };
}

const addTimeStmt = () => accounts.prepare(`INSERT INTO call_time (day, user_id, voice_s, video_s, relay_s) VALUES (?, ?, ?, ?, ?)
  ON CONFLICT(day, user_id) DO UPDATE SET voice_s = voice_s + excluded.voice_s, video_s = video_s + excluded.video_s, relay_s = relay_s + excluded.relay_s`);
/** Count call time for a person (seconds, as voice or video; relayed when their connection goes through the relay). */
export function addCallTime(userId, kind, seconds, relayed = false) {
  const s = Math.max(0, Math.round(seconds));
  if (!s || !Number.isSafeInteger(userId)) return;
  addTimeStmt().run(dayKey(), userId, kind === 'video' ? 0 : s, kind === 'video' ? s : 0, relayed ? s : 0);
}
/** Relay traffic reported by the apps (bytes their relay connection carried). */
export function addRelayBytes(bytes) {
  const b = Math.max(0, Math.round(Number(bytes) || 0));
  if (!b) return;
  accounts.prepare('INSERT INTO relay_traffic (month, bytes) VALUES (?, ?) ON CONFLICT(month) DO UPDATE SET bytes = bytes + excluded.bytes').run(monthKey(), b);
  // The month's budget just ran out: work the limits out again now, so the relay closes straight away.
  if (cache.value?.relay_open) { const s = settings(); if (relayBytesThisMonth() >= s.monthly_gb * GB * s.share) fresh(); }
}
export const forgetLimitsCache = fresh;
