// Call relays (TURN). Most calls connect directly; a relay carries the ones that can't (strict office firewalls,
// some mobile networks, hotel Wi-Fi). Several relays can be set at once: each person's app gets all of them
// and uses whichever answers, so if one provider has a bad day calls still connect.
//
//   Cloudflare (recommended): QC_CF_TURN_KEY_ID, QC_CF_TURN_TOKEN   (Cloudflare dashboard → Realtime → TURN)
//   Your own coturn server:   QC_TURN_URL + QC_TURN_SECRET            (coturn "use-auth-secret": short-lived logins)
//   Any TURN with a fixed login: QC_TURN_URL + QC_TURN_USER + QC_TURN_PASS
//   Metered:                  QC_METERED_DOMAIN, QC_METERED_KEY
//
// Logins are short-lived and made per person, so a login copied out of the app stops working within hours
// and can't be used to run up the relay bill. The provider keys never leave the server.
import crypto from 'node:crypto';

const env = (k) => (process.env[k] || '').trim();
const TTL = () => Math.min(Math.max(Number(env('QC_TURN_TTL')) || 12 * 3600, 600), 48 * 3600); // seconds
const CF_API = () => env('QC_CF_TURN_API') || 'https://rtc.live.cloudflare.com/v1';
const DEFAULT_STUN = 'stun:stun.cloudflare.com:3478,stun:stun.l.google.com:19302';

/** Which providers are set up (names only). */
export function relayProviders() {
  const out = [];
  if (env('QC_CF_TURN_KEY_ID') && env('QC_CF_TURN_TOKEN')) out.push('cloudflare');
  if (env('QC_TURN_URL') && env('QC_TURN_SECRET')) out.push('coturn');
  else if (env('QC_TURN_URL')) out.push('turn');
  if (env('QC_METERED_DOMAIN') && env('QC_METERED_KEY')) out.push('metered');
  return out;
}
export const relayConfigured = () => relayProviders().length > 0;

// ---- health of each provider (for the status page and Settings → Calls) ---------------------------------
const health = {};
const mark = (name, ok, error = null) => { health[name] = { ok, error: ok ? null : String(error).slice(0, 200), at: new Date().toISOString(), failures: ok ? 0 : (health[name]?.failures || 0) + 1 }; };
// After a failure, don't ask that provider again for a while (30 s, then 1, 2, 4… up to 10 minutes)
const resting = (name) => { const h = health[name]; return h && !h.ok && Date.now() - Date.parse(h.at) < Math.min(30e3 * 2 ** Math.max(0, h.failures - 1), 600e3); };
export const relayHealth = () => relayProviders().map((name) => ({ name, ...(health[name] || { ok: null, error: null, at: null }) }));

const turnOnly = (list) => list.filter((s) => [].concat(s.urls || s.url || []).some((u) => /^turns?:/i.test(u)));
/** Browsers refuse port 53 (DNS) for relays, and a dead address only slows the start of a call. */
const tidyUrls = (urls) => [].concat(urls || []).filter((u) => !/:53(\?|$)/.test(u));

// ---- providers ---------------------------------------------------------------------------------------------
async function cloudflare(tag) {
  const id = env('QC_CF_TURN_KEY_ID'), token = env('QC_CF_TURN_TOKEN');
  const call = (path) => fetch(`${CF_API()}/turn/keys/${encodeURIComponent(id)}/credentials/${path}`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ttl: TTL(), customIdentifier: tag }), signal: AbortSignal.timeout(6000),
  });
  let r = await call('generate-ice-servers');
  if (r.status === 404) r = await call('generate'); // older form of the same API
  if (!r.ok) throw new Error(`Cloudflare answered ${r.status}${r.status === 401 || r.status === 403 ? ' (check the TURN key ID and API token)' : ''}`);
  const data = await r.json();
  const list = [].concat(data.iceServers || []).map((s) => ({ ...s, urls: tidyUrls(s.urls) })).filter((s) => s.urls.length);
  const turn = turnOnly(list);
  if (!turn.length) throw new Error('Cloudflare returned no relay addresses');
  return turn;
}

/** coturn's REST-API scheme: username "<expiry>:<who>", password = base64(HMAC-SHA1(secret, username)). */
export function coturnLogin(secret, who, ttl = TTL(), now = Date.now()) {
  const username = `${Math.floor(now / 1000) + ttl}:${who}`;
  return { username, credential: crypto.createHmac('sha1', secret).update(username).digest('base64') };
}
function coturn(tag) {
  return [{ urls: tidyUrls(env('QC_TURN_URL').split(',').map((u) => u.trim()).filter(Boolean)), ...coturnLogin(env('QC_TURN_SECRET'), tag) }];
}
const fixedTurn = () => [{ urls: tidyUrls(env('QC_TURN_URL').split(',').map((u) => u.trim()).filter(Boolean)), username: env('QC_TURN_USER'), credential: env('QC_TURN_PASS') }];

let meteredCache = { at: 0, servers: null };
async function metered() {
  if (meteredCache.servers && Date.now() - meteredCache.at < 30 * 60e3) return meteredCache.servers;
  const domain = env('QC_METERED_DOMAIN').replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  const r = await fetch(`https://${domain}/api/v1/turn/credentials?apiKey=${encodeURIComponent(env('QC_METERED_KEY'))}`, { signal: AbortSignal.timeout(6000) });
  if (!r.ok) throw new Error(`Metered answered ${r.status}`);
  const list = turnOnly(await r.json());
  if (!list.length) throw new Error('Metered returned no relay addresses');
  meteredCache = { at: Date.now(), servers: list };
  return list;
}

// ---- what a person's app gets ------------------------------------------------------------------------------
const perPerson = new Map(); // tag -> { at, until, servers }
/**
 * STUN plus every working relay, for one person (`tag` identifies them to the provider, e.g. "t3-u17").
 * Cached until most of the login's lifetime has passed.
 */
export async function iceServersFor(tag) {
  const now = Date.now();
  const hit = perPerson.get(tag);
  if (hit && hit.until > now) return hit.servers;
  const stun = [{ urls: (env('QC_STUN_URLS') || DEFAULT_STUN).split(',').map((u) => u.trim()).filter(Boolean) }];
  const relays = [];
  const providers = relayProviders();
  const jobs = providers.map(async (name) => {
    if (resting(name)) return [];
    try {
      const list = name === 'cloudflare' ? await cloudflare(tag) : name === 'coturn' ? coturn(tag) : name === 'turn' ? fixedTurn() : await metered();
      mark(name, true);
      return list.map((s) => ({ ...s, provider: name }));
    } catch (e) {
      mark(name, false, e.message);
      console.error(`Call relay (${name}) unavailable:`, e.message);
      return [];
    }
  });
  for (const list of await Promise.all(jobs)) relays.push(...list);
  const servers = [...stun, ...relays];
  // Keep 3/4 of the login's life; if no relay answered, try again in a minute
  perPerson.set(tag, { until: now + (relays.length ? TTL() * 750 : 60e3), servers });
  if (perPerson.size > 5000) for (const [k, v] of perPerson) if (v.until < now) perPerson.delete(k);
  return servers;
}
export const forgetRelayCache = () => { perPerson.clear(); meteredCache = { at: 0, servers: null }; };
