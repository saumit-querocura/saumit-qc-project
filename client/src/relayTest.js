// "Test the relay": for each relay address, ask the browser to open a relay connection through it only
// (no direct paths), and time how long the relay takes to answer. Tells apart "UDP is blocked here but
// TLS on port 443 works" (calls still connect, a little slower) from "no relay reachable".

const host = (url) => url.replace(/^turns?:/i, '').replace(/[:?].*$/, '');
const kind = (url) => (/^turns:/i.test(url) ? 'tls' : /transport=tcp/i.test(url) ? 'tcp' : 'udp');
export const KIND_LABEL = { udp: 'UDP (best for calls)', tcp: 'TCP', tls: 'TLS on port 443 (gets through most firewalls)' };

// What the relay's answer means, in plain words (STUN/TURN error codes, RFC 8656; 701 is the browser's "no reply")
const REASON = {
  401: 'login refused (check the relay key on the server)',
  403: 'refused by the relay (account blocked or out of allowance)',
  437: 'refused by the relay (login already in use)',
  438: 'refused by the relay (stale login; restart Agram)',
  441: 'refused by the relay (wrong login)',
  442: 'this way is not supported by the relay',
  486: 'relay allowance or limit reached',
  508: 'relay is full right now',
  701: 'blocked here (no reply from the relay)',
};
export const reasonFor = (code, text) => REASON[code] || (code ? `relay error ${code}${text ? `: ${text}` : ''}` : 'blocked here (no reply from the relay)');

function probe(server, url, timeout = 7000) {
  return new Promise((resolve) => {
    const t0 = performance.now();
    let pc, lastCode = 0, lastText = '';
    const done = (ok, extra = {}) => { clearTimeout(timer); try { pc?.close(); } catch { /* closed */ } resolve({ url, kind: kind(url), ok, ...extra }); };
    const fail = () => done(false, { code: lastCode, error: reasonFor(lastCode, lastText) });
    const timer = setTimeout(fail, timeout);
    try {
      pc = new RTCPeerConnection({ iceServers: [{ urls: [url], username: server.username, credential: server.credential }], iceTransportPolicy: 'relay' });
      pc.createDataChannel('probe');
      pc.onicecandidate = (e) => {
        if (e.candidate && / typ relay /.test(e.candidate.candidate)) done(true, { ms: Math.round(performance.now() - t0) });
        else if (!e.candidate) setTimeout(fail, 300); // gathering finished without a relay address
      };
      pc.onicecandidateerror = (e) => {
        // A real answer from the relay (any code but "no reply") beats a later timeout
        if (e.errorCode && (e.errorCode !== 701 || !lastCode)) { lastCode = e.errorCode; lastText = e.errorText || ''; }
        if (e.errorCode && e.errorCode !== 701) fail();
      };
      pc.createOffer().then((o) => pc.setLocalDescription(o)).catch((e) => done(false, { error: e.message }));
    } catch (e) { done(false, { error: e.message }); }
  });
}

/** Test every relay address in a call config. Returns [{ url, kind, ok, ms?, error? }], best first. */
export async function testRelays(iceServers) {
  const jobs = [];
  for (const s of iceServers || []) for (const url of [].concat(s.urls || [])) if (/^turns?:/i.test(url)) jobs.push(probe(s, url));
  const out = await Promise.all(jobs);
  // Same relay, same login: if it refused one way with a reason, the ways that got no reply share that reason
  const refused = out.find((r) => r.code && r.code !== 701);
  if (refused) for (const r of out) if (!r.ok && (!r.code || r.code === 701) && host(r.url) === host(refused.url)) Object.assign(r, { code: refused.code, error: refused.error });
  return out.sort((a, b) => (b.ok - a.ok) || ((a.ms ?? 1e9) - (b.ms ?? 1e9)));
}

/** One line a person understands. */
export function summarise(results) {
  if (!results.length) return { tone: 'warn', text: 'No relay is set up on the server.' };
  const ok = new Set(results.filter((r) => r.ok).map((r) => r.kind));
  const best = results.find((r) => r.ok);
  if (!ok.size) {
    const refused = results.find((r) => r.code && r.code !== 701);
    if (refused) return { tone: 'bad', text: `The relay answered but refused the connection: ${refused.error}. This is a problem with the relay account or settings, not with this network.` };
    return { tone: 'bad', text: "Couldn't reach any relay from this network. Calls with people on strict networks may not connect from here." };
  }
  if (ok.has('udp')) return { tone: 'good', text: `The relay works from this network (${best.ms} ms).` };
  return { tone: 'ok', text: `This network blocks UDP, but the relay gets through over ${ok.has('tls') ? 'TLS on port 443' : 'TCP'} (${best.ms} ms). Calls will connect; video may be a little slower.` };
}
