// "Test the relay": for each relay address, ask the browser to open a relay connection through it only
// (no direct paths), and time how long the relay takes to answer. Tells apart "UDP is blocked here but
// TLS on port 443 works" (calls still connect, a little slower) from "no relay reachable".

const kind = (url) => (/^turns:/i.test(url) ? 'tls' : /transport=tcp/i.test(url) ? 'tcp' : 'udp');
export const KIND_LABEL = { udp: 'UDP (best for calls)', tcp: 'TCP', tls: 'TLS on port 443 (gets through most firewalls)' };

function probe(server, url, timeout = 7000) {
  return new Promise((resolve) => {
    const t0 = performance.now();
    let pc;
    const done = (ok, extra = {}) => { clearTimeout(timer); try { pc?.close(); } catch { /* closed */ } resolve({ url, kind: kind(url), ok, ...extra }); };
    const timer = setTimeout(() => done(false, { error: 'No answer' }), timeout);
    try {
      pc = new RTCPeerConnection({ iceServers: [{ urls: [url], username: server.username, credential: server.credential }], iceTransportPolicy: 'relay' });
      pc.createDataChannel('probe');
      pc.onicecandidate = (e) => {
        if (e.candidate && / typ relay /.test(e.candidate.candidate)) done(true, { ms: Math.round(performance.now() - t0) });
      };
      pc.onicecandidateerror = (e) => { if (e.errorCode === 401) done(false, { error: 'Login refused' }); };
      pc.createOffer().then((o) => pc.setLocalDescription(o)).catch((e) => done(false, { error: e.message }));
    } catch (e) { done(false, { error: e.message }); }
  });
}

/** Test every relay address in a call config. Returns [{ url, kind, ok, ms?, error? }], best first. */
export async function testRelays(iceServers) {
  const jobs = [];
  for (const s of iceServers || []) for (const url of [].concat(s.urls || [])) if (/^turns?:/i.test(url)) jobs.push(probe(s, url));
  const out = await Promise.all(jobs);
  return out.sort((a, b) => (b.ok - a.ok) || ((a.ms ?? 1e9) - (b.ms ?? 1e9)));
}

/** One line a person understands. */
export function summarise(results) {
  if (!results.length) return { tone: 'warn', text: 'No relay is set up on the server.' };
  const ok = new Set(results.filter((r) => r.ok).map((r) => r.kind));
  const best = results.find((r) => r.ok);
  if (!ok.size) return { tone: 'bad', text: "Couldn't reach any relay from this network. Calls with people on strict networks may not connect from here." };
  if (ok.has('udp')) return { tone: 'good', text: `The relay works from this network (${best.ms} ms).` };
  return { tone: 'ok', text: `This network blocks UDP, but the relay gets through over ${ok.has('tls') ? 'TLS on port 443' : 'TCP'} (${best.ms} ms). Calls will connect; video may be a little slower.` };
}
