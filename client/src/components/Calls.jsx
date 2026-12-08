// Voice and video calls (WebRTC). Everyone in a call connects directly to everyone else (up to 8 people);
// the Agram server only rings people and passes connection details along.
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from '../store.jsx';
import { showPushNotification } from '../push.js';
import { api, desktop, newKey, sendRealtime } from '../api.js';
import { beginRecording, clearRecording, downloadRecording, draftRecordings, recordingChunks, saveRecordingChunk } from '../recordings.js';
import { Avatar, Icon } from './ui.jsx';

let controller = null;
/** Start a call from anywhere in the app: startCall({ to: [userId], video }) or startCall({ conversation_id, video }). */
export const startCall = (opts) => controller?.start(opts);
export const callInProgress = () => !!controller?.busy();

// ---- ring tones (generated, no audio files) ---------------------------------------
function tone(pattern) {
  let ctx = null, timer = null, stopped = false;
  const play = () => {
    if (stopped) return;
    try {
      ctx ||= new (window.AudioContext || window.webkitAudioContext)();
      const t0 = ctx.currentTime;
      pattern.forEach(([freq, at, len]) => {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'sine'; o.frequency.value = freq;
        g.gain.setValueAtTime(0.0001, t0 + at); g.gain.exponentialRampToValueAtTime(0.12, t0 + at + 0.03); g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + len);
        o.connect(g).connect(ctx.destination); o.start(t0 + at); o.stop(t0 + at + len + 0.05);
      });
    } catch { /* audio blocked */ }
    timer = setTimeout(play, 2600);
  };
  play();
  return () => { stopped = true; clearTimeout(timer); try { ctx?.close(); } catch { /* closed */ } };
}
const RINGTONE = [[880, 0, 0.35], [1175, 0.4, 0.35], [880, 0.95, 0.35], [1175, 1.35, 0.35]];
const RINGBACK = [[440, 0, 1.0]];

// The microphone, camera and speakers someone picked (remembered on this device)
const DEV_KEY = 'qc.callDevices';
export const savedDevices = () => { try { return JSON.parse(localStorage.getItem(DEV_KEY)) || {}; } catch { return {}; } };
export const dataSaver = () => !!savedDevices().saver;
const saveDevice = (kind, id) => { try { localStorage.setItem(DEV_KEY, JSON.stringify({ ...savedDevices(), [kind]: id })); } catch { /* ignore */ } };
const AUDIO = { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 };
const VIDEO = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } };
// Data saver (mobile data / slow connections): small, slower video and lean audio, roughly 6x less data
const SAVER_VIDEO = { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 15, max: 15 } };
const pick = (id) => (id ? { deviceId: { ideal: id } } : {});

async function getMedia(video) {
  const d = savedDevices();
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: { ...AUDIO, ...pick(d.mic) },
      video: video ? { ...(d.saver ? SAVER_VIDEO : VIDEO), ...pick(d.cam) } : false,
    });
  } catch (e) {
    if (video) { try { return await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { /* fall through */ } }
    throw new Error(e?.name === 'NotAllowedError' ? 'Allow microphone access to make calls (Windows Settings → Privacy → Microphone, or the browser address bar).' : 'No microphone was found on this device.');
  }
}

/**
 * Start video at a good bitrate straight away (Chrome otherwise starts low and takes ~20 s to sharpen).
 * Adds x-google-start/min bitrate to each video codec in the session description.
 */
function sharpen(desc) {
  try {
    const lines = desc.sdp.split('\r\n').filter((l, i, a) => l || i < a.length - 1); // no trailing empty line
    let video = false;
    const pts = new Set();
    for (const l of lines) {
      if (l.startsWith('m=')) video = l.startsWith('m=video');
      const m = video && l.match(/^a=rtpmap:(\d+) (VP8|VP9|H264|AV1)\//i);
      if (m) pts.add(m[1]);
    }
    const out = lines.map((l) => {
      const m = l.match(/^a=fmtp:(\d+) (.*)$/);
      if (m && pts.has(m[1]) && !/x-google-start-bitrate/.test(l)) { pts.delete(m[1]); return `${l};x-google-start-bitrate=1200;x-google-min-bitrate=300`; }
      return l;
    });
    // codecs without an fmtp line get one
    const extra = [...pts].map((pt) => `a=fmtp:${pt} x-google-start-bitrate=1200;x-google-min-bitrate=300`);
    if (extra.length) {
      const i = out.findIndex((l) => l.startsWith('m=video'));
      let j = i + 1; while (j < out.length && !out[j].startsWith('m=')) j++;
      out.splice(j, 0, ...extra);
    }
    return { type: desc.type, sdp: `${out.join('\r\n')}\r\n` };
  } catch { return desc; }
}

const fmtDur = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export function CallLayer() {
  const { subscribe, users, me, toast, setRoute, userList } = useStore();
  const [call, setCall] = useState(null); // { id, status, video, from, conversation_id, startedAt }
  const [peers, setPeers] = useState({}); // userId -> { stream, audio, video, screen, state }
  const [local, setLocal] = useState({ muted: false, camOff: false, sharing: false });
  const [mini, setMini] = useState(false);
  const [soundBlocked, setSoundBlocked] = useState(false);
  const [big, setBig] = useState(false); // fills the window
  const [pinned, setPinned] = useState(null); // person shown large
  const [speaking, setSpeaking] = useState({}); // userId (or 'me') -> true while talking
  const [panel, setPanel] = useState(null);
  const [reactions, setReactions] = useState([]); // 'add' | 'devices'
  const [recording, setRecording] = useState(false);
  const [recordedBy, setRecordedBy] = useState({});
  const [hands, setHands] = useState({});
  const [drafts, setDrafts] = useState(() => draftRecordings().filter((saved) => saved.userId === me.id));
  const recorder = useRef(null);
  const panelRef = useRef(null);
  useEffect(() => { const h = () => setSoundBlocked(true); window.addEventListener('qc:sound-blocked', h); return () => window.removeEventListener('qc:sound-blocked', h); }, []);
  // Connection quality for each person: round-trip time and packet loss, checked every 2 seconds
  useEffect(() => {
    if (!call || call.status !== 'live') return undefined;
    const last = new Map();
    const relayed = new Map(); // uid -> bytes through our relay connection so far
    let owed = 0, reportedAt = Date.now();
    const iv = setInterval(() => {
      // Every 30 s, tell the server how much traffic went through the relay (it sets everyone's daily call time).
      if (Date.now() - reportedAt >= 30e3) {
        reportedAt = Date.now();
        send('call:usage', { relay_bytes: owed, relayed: [...pcs.current.values()].some((pc) => pc.__ownRelay) });
        owed = 0;
      }
      pcs.current.forEach(async (pc, uid) => {
        try {
          const stats = await pc.getStats();
          let rtt = null, lost = 0, recv = 0, relay = false, own = false, bytes = 0;
          const byId = new Map([...stats.values()].map((r) => [r.id, r]));
          stats.forEach((r) => {
            if (r.type === 'candidate-pair' && (r.nominated || r.selected) && r.state === 'succeeded') {
              rtt = r.currentRoundTripTime ?? rtt;
              const lc = byId.get(r.localCandidateId), rc = byId.get(r.remoteCandidateId);
              relay = lc?.candidateType === 'relay' || rc?.candidateType === 'relay';
              own = lc?.candidateType === 'relay';
              if (own) bytes = (r.bytesSent || 0) + (r.bytesReceived || 0);
            }
            if (r.type === 'inbound-rtp') { lost += r.packetsLost || 0; recv += r.packetsReceived || 0; }
          });
          // Our side's relay connection: the relay sends what we send and what we receive (the other side counts theirs).
          if (own) { const before = relayed.get(uid); if (before != null && bytes >= before) owed += bytes - before; relayed.set(uid, bytes); } else relayed.delete(uid);
          pc.__ownRelay = own;
          if (pc.__relay !== relay) { pc.__relay = relay; tuneSenders(); }
          const prev = last.get(uid) || { lost: 0, recv: 0 };
          last.set(uid, { lost, recv });
          const dl = lost - prev.lost, dr = recv - prev.recv;
          const loss = dr + dl > 0 ? dl / (dr + dl) : 0;
          const quality = rtt == null ? null : loss > 0.08 || rtt > 0.6 ? 'poor' : loss > 0.02 || rtt > 0.3 ? 'fair' : 'good';
          patchPeer(uid, { quality, relay, rtt: rtt == null ? null : Math.round(rtt * 1000) });
        } catch { /* closed */ }
      });
    }, 2000);
    return () => clearInterval(iv);
  }, [call?.status]); // eslint-disable-line react-hooks/exhaustive-deps
  // Who is talking: the level of each person's sound, checked a few times a second (cheap: no full stats)
  useEffect(() => {
    if (!call || call.status !== 'live') return undefined;
    let ctx = null, analyser = null, buf = null;
    try {
      const track = localStream.current?.getAudioTracks()[0];
      if (track && window.AudioContext) {
        ctx = new AudioContext();
        analyser = ctx.createAnalyser(); analyser.fftSize = 512;
        ctx.createMediaStreamSource(new MediaStream([track])).connect(analyser);
        buf = new Uint8Array(analyser.fftSize);
      }
    } catch { /* no level for yourself */ }
    const hold = new Map();
    const iv = setInterval(() => {
      const now = Date.now();
      const next = {};
      pcs.current.forEach((pc, uid) => {
        const r = pc.getReceivers().find((x) => x.track?.kind === 'audio');
        const lvl = r?.getSynchronizationSources?.()[0]?.audioLevel || 0;
        if (lvl > 0.03) hold.set(uid, now);
        if (now - (hold.get(uid) || 0) < 700) next[uid] = true;
      });
      if (analyser && localStream.current?.getAudioTracks()[0]?.enabled) {
        analyser.getByteTimeDomainData(buf);
        let peak = 0; for (const v of buf) peak = Math.max(peak, Math.abs(v - 128));
        if (peak > 10) hold.set('me', now);
        if (now - (hold.get('me') || 0) < 700) next.me = true;
      }
      setSpeaking((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    }, 250);
    return () => { clearInterval(iv); try { ctx?.close(); } catch { /* closed */ } };
  }, [call?.status, local.muted]); // eslint-disable-line react-hooks/exhaustive-deps
  // Close the small add/devices panels when clicking elsewhere
  useEffect(() => {
    if (!panel) return undefined;
    const h = (e) => { if (!panelRef.current?.contains(e.target) && !e.target.closest?.('[data-panel-btn]')) setPanel(null); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [panel]);
  const [, tick] = useState(0);
  const callRef = useRef(null);
  callRef.current = call;
  const pcs = useRef(new Map());
  const streams = useRef(new Map());
  const localStream = useRef(null);
  const screenTrack = useRef(null);
  const ice = useRef(null);
  const queued = useRef(new Map());
  const stopTone = useRef(null);
  const localVideoRef = useRef(null);

  const send = (type, extra) => sendRealtime({ type, call_id: callRef.current?.id, ...extra });
  const stopRecording = () => {
    if (!recorder.current) return;
    const { media, context, output } = recorder.current;
    recorder.current = null;
    if (media.state !== 'inactive') media.stop();
    output.getTracks().forEach((track) => track.stop());
    context.close().catch(() => {});
    setRecording(false);
    send('call:recording', { active: false });
  };
  const startRecording = async () => {
    if (!window.MediaRecorder || !window.AudioContext) { toast('Call recording is not supported in this browser', 'error'); return; }
    if (recorder.current) return;
    try {
      const context = new AudioContext();
      const dest = context.createMediaStreamDestination();
      const audioStreams = [localStream.current, ...streams.current.values()].filter((s) => s?.getAudioTracks().length);
      for (const stream of audioStreams) context.createMediaStreamSource(new MediaStream(stream.getAudioTracks())).connect(dest);
      const output = dest.stream;
      const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find((type) => MediaRecorder.isTypeSupported(type));
      const media = new MediaRecorder(output, mime ? { mimeType: mime } : undefined);
      const chunks = [];
      const id = newKey();
      const at = new Date().toISOString();
      const pending = [];
      media.ondataavailable = (e) => {
        if (!e.data.size) return;
        chunks.push(e.data);
        pending.push(saveRecordingChunk(id, chunks.length, e.data).catch(() => { toast('Recording could not be saved on this device', 'error'); }));
      };
      media.onstop = async () => {
        await Promise.all(pending);
        downloadRecording(chunks, media.mimeType, at);
      };
      beginRecording(id, media.mimeType, me.id, at);
      setDrafts((current) => [...current, { id, mime: media.mimeType, userId: me.id, at }]);
      media.start(1000);
      recorder.current = { media, context, output, dest };
      setRecording(true);
      send('call:recording', { active: true });
    } catch (e) { toast(e.message || 'Could not start recording', 'error'); }
  };
  const patchPeer = (id, p) => setPeers((x) => ({ ...x, [id]: { ...x[id], ...p } }));
  const quiet = () => { stopTone.current?.(); stopTone.current = null; };

  const cleanup = useCallback(() => {
    stopRecording();
    quiet();
    pcs.current.forEach((pc) => { try { pc.close(); } catch { /* closed */ } });
    pcs.current.clear(); streams.current.clear(); queued.current.clear();
    localStream.current?.getTracks().forEach((t) => t.stop());
    screenTrack.current?.stop();
    localStream.current = null; screenTrack.current = null;
    setPeers({}); setCall(null); setLocal({ muted: false, camOff: false, sharing: false }); setMini(false); setSoundBlocked(false);
    setBig(false); setPinned(null); setSpeaking({}); setPanel(null); setReactions([]); setRecordedBy({}); setHands({});
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  }, []);

  // Connection settings are fetched ahead of time (and refreshed), so pressing Call starts straight away
  const loadIce = async () => {
    if (!ice.current || Date.now() - ice.current.at > 30 * 60e3) {
      const cfg = await api('/calls/config').catch(() => null);
      ice.current = { ...(cfg || { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }] }), at: Date.now() };
    }
    return ice.current;
  };
  useEffect(() => {
    loadIce();
    const iv = setInterval(loadIce, 25 * 60e3);
    // An admin changed the relay policy: fetch fresh settings before the next call
    const reset = () => { ice.current = null; loadIce(); };
    window.addEventListener('agram:calls-config', reset);
    return () => { clearInterval(iv); window.removeEventListener('agram:calls-config', reset); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /** One connection per other person. The newer participant makes the offer. */
  const peerConnection = (uid) => {
    if (pcs.current.has(uid)) return pcs.current.get(uid);
    // Relay-only (team policy): no direct paths, so nobody learns anyone else's internet address
    const relayOnly = !!(ice.current.relay_only && ice.current.relay);
    const pc = new RTCPeerConnection({ iceServers: ice.current.iceServers, iceTransportPolicy: relayOnly ? 'relay' : 'all', iceCandidatePoolSize: 4, bundlePolicy: 'max-bundle', rtcpMuxPolicy: 'require' });
    pcs.current.set(uid, pc);
    const ms = new MediaStream();
    streams.current.set(uid, ms);
    patchPeer(uid, { stream: ms, state: 'connecting', audio: true, since: Date.now() });
    pc.onicecandidate = (e) => e.candidate && send('call:signal', { to: uid, data: { candidate: e.candidate } });
    pc.ontrack = (e) => {
      if (e.track.kind === 'audio' && recorder.current) {
        const { context, dest } = recorder.current;
        context.createMediaStreamSource(new MediaStream([e.track])).connect(dest);
      }
      // A new MediaStream object each time, so the audio/video players notice and start playing
      const prev = streams.current.get(uid);
      const next = new MediaStream([...(prev ? prev.getTracks().filter((t) => t.kind !== e.track.kind) : []), e.track]);
      streams.current.set(uid, next);
      e.track.onunmute = () => patchPeer(uid, { stream: streams.current.get(uid), tick: Math.random() });
      patchPeer(uid, { stream: next });
    };
    const restart = () => {
      if (!pc.__initiator || pc.signalingState !== 'stable') return;
      pc.restartIce?.();
      pc.createOffer({ iceRestart: true }).then((o) => pc.setLocalDescription(sharpen(o))).then(() => send('call:signal', { to: uid, data: { sdp: pc.localDescription } })).catch(() => {});
    };
    pc.onconnectionstatechange = () => {
      const st = pc.connectionState;
      patchPeer(uid, { state: st });
      if (st === 'connected') { clearTimeout(pc.__dropTimer); tuneSenders(); }
      if (st === 'failed') restart();
      // A brief network drop: try a fresh route after 3 s instead of waiting for "failed" (~30 s)
      if (st === 'disconnected') { clearTimeout(pc.__dropTimer); pc.__dropTimer = setTimeout(() => pc.connectionState === 'disconnected' && restart(), 3000); }
    };
    return pc;
  };

  /** Sharper video: bitrate by number of people, smooth motion for cameras and crisp text for screens. */
  const tuneSenders = () => {
    const n = Math.max(1, pcs.current.size);
    const saver = dataSaver();
    const camKbps = saver ? (n <= 2 ? 350 : 220) : n === 1 ? 2500 : n === 2 ? 1500 : n <= 4 ? 900 : 600;
    pcs.current.forEach((pc) => {
      // Through the relay, the free monthly traffic is shared by everyone: still clear, a little lighter.
      const viaRelay = !!pc.__relay;
      for (const sender of pc.getSenders()) {
        const kind = sender.track?.kind;
        if (!kind) continue;
        try {
          const p = sender.getParameters();
          if (!p.encodings?.length) p.encodings = [{}];
          const screen = kind === 'video' && sender.track === screenTrack.current;
          const audioBps = saver ? 24000 : viaRelay ? 40000 : 64000;
          const videoKbps = screen ? (saver ? 600 : viaRelay ? 900 : 2500) : viaRelay ? Math.min(camKbps, 800) : camKbps;
          p.encodings[0].maxBitrate = kind === 'audio' ? audioBps : videoKbps * 1000;
          if (kind === 'video') { p.encodings[0].maxFramerate = screen ? (saver ? 5 : 15) : saver ? 15 : 30; p.degradationPreference = screen ? 'maintain-resolution' : 'balanced'; }
          if (kind === 'audio') p.encodings[0].priority = 'high';
          sender.setParameters(p).catch(() => {});
        } catch { /* older browsers */ }
      }
    });
  };
  /** Prefer VP9 (sharper at the same bitrate) where both sides have it; others fall back automatically. */
  const preferCodecs = (pc) => {
    try {
      const caps = RTCRtpReceiver.getCapabilities?.('video');
      if (!caps) return;
      const rank = (c) => (/VP9/i.test(c.mimeType) ? 0 : /H264/i.test(c.mimeType) ? 1 : /VP8/i.test(c.mimeType) ? 2 : 3);
      const sorted = [...caps.codecs].sort((a, b) => rank(a) - rank(b));
      pc.getTransceivers().filter((t) => t.receiver.track?.kind === 'video').forEach((t) => t.setCodecPreferences?.(sorted));
    } catch { /* not supported */ }
  };

  const attachLocal = (pc) => {
    const s = localStream.current;
    const audio = s?.getAudioTracks()[0] || null;
    const video = screenTrack.current || s?.getVideoTracks()[0] || null;
    for (const t of pc.getTransceivers()) {
      const kind = t.receiver.track?.kind;
      if (kind === 'audio') { t.sender.replaceTrack(audio); t.direction = 'sendrecv'; }
      if (kind === 'video') { if (video) video.contentHint = screenTrack.current ? 'detail' : 'motion'; t.sender.replaceTrack(local.camOff && !screenTrack.current ? null : video); t.direction = 'sendrecv'; }
    }
  };

  const offerTo = async (uid) => {
    const pc = peerConnection(uid);
    pc.__initiator = true;
    const s = localStream.current;
    const audio = s.getAudioTracks()[0];
    const video = screenTrack.current || s.getVideoTracks()[0];
    pc.addTransceiver(audio || 'audio', { direction: 'sendrecv' });
    pc.addTransceiver(video || 'video', { direction: 'sendrecv' }); // always there, so camera/screen can be switched on later
    if (video) video.contentHint = screenTrack.current ? 'detail' : 'motion';
    preferCodecs(pc);
    const offer = await pc.createOffer();
    await pc.setLocalDescription(sharpen(offer));
    send('call:signal', { to: uid, data: { sdp: pc.localDescription } });
  };

  const onSignal = async (from, data) => {
    const pc = peerConnection(from);
    try {
      if (data.sdp) {
        await pc.setRemoteDescription(data.sdp);
        if (data.sdp.type === 'offer') {
          attachLocal(pc);
          preferCodecs(pc);
          await pc.setLocalDescription(sharpen(await pc.createAnswer()));
          send('call:signal', { to: from, data: { sdp: pc.localDescription } });
        }
        for (const c of queued.current.get(from) || []) await pc.addIceCandidate(c).catch(() => {});
        queued.current.delete(from);
      } else if (data.candidate) {
        if (pc.remoteDescription) await pc.addIceCandidate(data.candidate).catch(() => {});
        else queued.current.set(from, [...(queued.current.get(from) || []), data.candidate]);
      }
    } catch (e) { console.warn('call signal', e); }
  };

  const closePeer = (uid) => {
    try { pcs.current.get(uid)?.close(); } catch { /* closed */ }
    pcs.current.delete(uid); streams.current.delete(uid);
    setPeers((x) => { const n = { ...x }; delete n[uid]; return n; });
  };

  // ---- public controls ----
  const start = async ({ to, conversation_id, video = false }) => {
    if (callRef.current) { toast('You are already in a call', 'error'); return; }
    try {
      await loadIce();
      localStream.current = await getMedia(video);
      const id = newKey();
      setCall({ id, status: 'calling', video, from: me.id, conversation_id, invited: to || [], startedAt: null });
      callRef.current = { id };
      setLocal({ muted: false, camOff: video && !localStream.current.getVideoTracks().length, sharing: false });
      if (!sendRealtime({ type: 'call:start', call_id: id, to, conversation_id, video })) throw new Error("You're offline, so the call can't start");
      stopTone.current = tone(RINGBACK);
    } catch (e) { toast(e.message, 'error'); cleanup(); }
  };
  const accept = async (withVideo) => {
    const c = callRef.current;
    if (!c) return;
    quiet();
    try {
      await loadIce();
      localStream.current = await getMedia(withVideo);
      setLocal({ muted: false, camOff: !localStream.current.getVideoTracks().length, sharing: false });
      setCall({ ...c, status: 'connecting' });
      send('call:join');
    } catch (e) { toast(e.message, 'error'); send('call:decline'); cleanup(); }
  };
  const decline = () => { send('call:decline'); cleanup(); };
  const hangUp = () => { send('call:leave'); cleanup(); };
  const mediaState = (p) => send('call:media', { audio: !p.muted, video: !p.camOff || p.sharing, screen: p.sharing });
  const toggleMute = () => {
    const muted = !local.muted;
    localStream.current?.getAudioTracks().forEach((t) => { t.enabled = !muted; });
    const next = { ...local, muted }; setLocal(next); mediaState(next);
  };
  const toggleCam = async () => {
    let track = localStream.current?.getVideoTracks()[0];
    const camOff = !local.camOff;
    if (!camOff && !track) {
      try {
        const v = await navigator.mediaDevices.getUserMedia({ video: { ...VIDEO, ...pick(savedDevices().cam) } });
        track = v.getVideoTracks()[0];
        localStream.current.addTrack(track);
      } catch { toast('No camera available', 'error'); return; }
    }
    if (track) track.enabled = !camOff;
    if (!screenTrack.current) pcs.current.forEach((pc) => pc.getTransceivers().find((t) => t.receiver.track?.kind === 'video')?.sender.replaceTrack(camOff ? null : track));
    const next = { ...local, camOff }; setLocal(next); mediaState(next);
  };
  const toggleShare = async () => {
    if (screenTrack.current) {
      screenTrack.current.stop(); screenTrack.current = null;
      const cam = local.camOff ? null : localStream.current?.getVideoTracks()[0] || null;
      pcs.current.forEach((pc) => pc.getTransceivers().find((t) => t.receiver.track?.kind === 'video')?.sender.replaceTrack(cam));
      const next = { ...local, sharing: false }; setLocal(next); mediaState(next);
      return;
    }
    try {
      const s = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 15 }, audio: false });
      const track = s.getVideoTracks()[0];
      track.contentHint = 'detail'; // keep text sharp rather than smooth
      screenTrack.current = track;
      track.onended = () => { if (screenTrack.current === track) toggleShare(); };
      pcs.current.forEach((pc) => pc.getTransceivers().find((t) => t.receiver.track?.kind === 'video')?.sender.replaceTrack(track));
      setTimeout(tuneSenders, 300);
      const next = { ...local, sharing: true }; setLocal(next); mediaState(next);
    } catch { /* cancelled */ }
  };

  /** Switch to another microphone or camera mid-call, without anyone noticing a drop. */
  const switchDevice = async (kind, deviceId) => {
    try {
      if (kind === 'saver') { saveDevice('saver', deviceId); tuneSenders(); toast(deviceId ? 'Data saver on: calls use much less data' : 'Data saver off'); return; }
      if (kind === 'speaker') {
        saveDevice('speaker', deviceId);
        await Promise.all([...document.querySelectorAll('.call-panel audio, .call-mini audio')].map((a) => a.setSinkId?.(deviceId).catch(() => {})));
        return;
      }
      const audio = kind === 'mic';
      const s = await navigator.mediaDevices.getUserMedia(audio ? { audio: { ...AUDIO, deviceId: { exact: deviceId } } } : { video: { ...VIDEO, deviceId: { exact: deviceId } } });
      const track = audio ? s.getAudioTracks()[0] : s.getVideoTracks()[0];
      const ls = localStream.current;
      const old = audio ? ls.getAudioTracks()[0] : ls.getVideoTracks()[0];
      if (old) { ls.removeTrack(old); old.stop(); }
      ls.addTrack(track);
      if (audio) track.enabled = !local.muted;
      else { track.enabled = !local.camOff; track.contentHint = 'motion'; }
      if (audio || (!screenTrack.current && !local.camOff)) {
        pcs.current.forEach((pc) => pc.getTransceivers().find((t) => t.receiver.track?.kind === track.kind)?.sender.replaceTrack(track));
      }
      saveDevice(kind, deviceId);
      setTimeout(tuneSenders, 300);
      tick((n) => n + 1);
    } catch (e) { toast(e?.name === 'NotReadableError' ? 'That device is being used by another app' : "Couldn't switch to that device", 'error'); }
  };
  const invite = (uid) => {
    send('call:invite', { to: [uid] });
    setCall((x) => x && { ...x, invited: [...new Set([...(x.invited || []), uid])] });
    toast(`Calling ${users[uid]?.name?.split(' ')[0] || 'them'}…`);
  };
  const toggleBig = () => {
    const el = document.querySelector('.call-panel');
    if (!big && document.fullscreenEnabled && !desktop) el?.requestFullscreen?.().catch(() => {});
    if (big && document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    setBig(!big);
  };

  controller = { start, busy: () => !!callRef.current };
  // Diagnostics (read-only): what is arriving from each person right now
  window.__callStats = async () => {
    const out = [];
    for (const [uid, pc] of pcs.current) {
      const st = await pc.getStats();
      const row = { uid, state: pc.connectionState };
      st.forEach((r) => {
        if (r.type === 'inbound-rtp' && r.kind === 'audio') { row.audioLevel = Math.round((r.audioLevel || 0) * 1000) / 1000; row.audioEnergy = Math.round((r.totalAudioEnergy || 0) * 1000) / 1000; }
        if (r.type === 'outbound-rtp' && r.kind === 'video') { row.sending = `${r.frameWidth || 0}x${r.frameHeight || 0}@${Math.round(r.framesPerSecond || 0)}fps`; row.limitedBy = r.qualityLimitationReason; }
        if (r.type === 'media-source' && r.kind === 'video') row.camera = `${r.width || 0}x${r.height || 0}@${Math.round(r.framesPerSecond || 0)}`;
        if (r.type === 'inbound-rtp' && r.kind === 'video') { row.video = `${r.frameWidth || 0}x${r.frameHeight || 0}@${Math.round(r.framesPerSecond || 0)}fps`; row.codec = st.get(r.codecId)?.mimeType; }
      });
      out.push(row);
    }
    return out;
  };

  // ---- server events ----
  useEffect(() => subscribe(async ({ type, payload: p }) => {
    if (type === 'calls:policy') { window.dispatchEvent(new Event('agram:calls-config')); return; }
    if (!type.startsWith('call:')) return;
    const c = callRef.current;
    if (type === 'call:incoming') {
      if (c && c.id !== p.call_id) { sendRealtime({ type: 'call:decline', call_id: p.call_id, busy: true }); return; }
      if (c) return;
      setCall({ id: p.call_id, status: 'incoming', video: p.video, from: p.from, conversation_id: p.conversation_id, startedAt: null });
      callRef.current = { id: p.call_id };
      stopTone.current = tone(RINGTONE);
      const who = users[p.from]?.name || 'Someone';
      desktop?.notify?.({ title: p.video ? 'Incoming video call' : 'Incoming call', body: `${who} is calling you`, urgent: true });
      if (!desktop && !document.hasFocus()) {
        void showPushNotification(p.video ? 'Incoming video call' : 'Incoming call', {
          kind: 'call', body: `${who} is calling you`, team_id: p.team_id, call_id: p.call_id,
          tag: `call-${p.call_id}`,
        });
      }
      return;
    }
    if (!c || p.call_id !== c.id) return;
    if (type === 'call:started' || type === 'call:invited') setCall((x) => x && { ...x, id: p.call_id, invited: p.invited, ...(p.seconds_left != null ? { timeLeft: p.seconds_left, timeLeftAt: Date.now() } : {}) });
    if (type === 'call:limit') {
      // Today's call time (shared fairly from the relay's free monthly traffic) is nearly or fully used.
      if (p.ended) { toast(p.message || "Today's call time is used up", 'error'); cleanup(); return; }
      toast(p.message);
      setCall((x) => x && { ...x, timeLeft: p.seconds_left, timeLeftAt: Date.now() });
    }
    if (type === 'call:joined') {
      setCall((x) => x && { ...x, status: 'live', startedAt: Date.now(), ...(p.seconds_left != null ? { timeLeft: p.seconds_left, timeLeftAt: Date.now() } : {}) });
      for (const uid of p.peers) await offerTo(uid).catch((e) => console.warn(e));
    }
    if (type === 'call:peer-joined') {
      quiet();
      setCall((x) => x && { ...x, invited: (x.invited || []).filter((u) => u !== p.user_id) });
      setCall((x) => x && { ...x, status: 'live', startedAt: x.startedAt || Date.now() });
      patchPeer(p.user_id, { state: 'connecting', audio: true });
    }
    if (type === 'call:reaction' && p.call_id === callRef.current?.id) {
      const id = newKey();
      setReactions((list) => [...list.slice(-4), { id, name: users[p.from]?.name || 'Someone', emoji: p.emoji }]);
      setTimeout(() => setReactions((list) => list.filter((item) => item.id !== id)), 3500);
    }
    if (type === 'call:recording' && p.call_id === callRef.current?.id) setRecordedBy((old) => ({ ...old, [p.from]: p.active }));
    if (type === 'call:hand' && p.call_id === callRef.current?.id) setHands((old) => ({ ...old, [p.from]: p.active }));
    if (type === 'call:signal') await onSignal(p.from, p.data);
    if (type === 'call:media') patchPeer(p.user_id, { audio: p.audio, video: p.video, screen: p.screen });
    if (type === 'call:peer-left') { closePeer(p.user_id); setPinned((x) => (x === String(p.user_id) ? null : x)); toast(`${users[p.user_id]?.name || 'Someone'} left the call`); }
    if (type === 'call:declined') {
      setCall((x) => x && { ...x, invited: (x.invited || []).filter((u) => u !== p.user_id) });
      toast(`${users[p.user_id]?.name || 'They'} ${p.no_answer ? "didn't answer" : p.busy ? 'is on another call' : 'declined'}`);
    }
    if (type === 'call:error') { toast(p.error, 'error'); cleanup(); }
    if (type === 'call:ended') {
      const msg = { no_answer: 'No answer', declined: 'Call declined', busy: 'They are on another call', cancelled: c.status === 'incoming' ? 'Missed call' : 'Call cancelled' }[p.reason] || 'Call ended';
      toast(msg);
      cleanup();
    }
  }), [subscribe, users, toast, cleanup]); // eslint-disable-line react-hooks/exhaustive-deps

  // Leave the call if the window closes; keep the timer ticking
  useEffect(() => {
    const bye = () => { if (recorder.current?.media.state === 'recording') recorder.current.media.requestData(); if (callRef.current) sendRealtime({ type: 'call:leave', call_id: callRef.current.id }); };
    window.addEventListener('beforeunload', bye);
    const iv = setInterval(() => callRef.current?.startedAt !== undefined && tick((n) => n + 1), 1000);
    return () => { window.removeEventListener('beforeunload', bye); clearInterval(iv); };
  }, []);
  useEffect(() => { if (localVideoRef.current) localVideoRef.current.srcObject = localStream.current; });

  if (!call) return drafts.length ? createPortal(<div className="call-recovery" role="status"><b>Saved call audio</b>{drafts.map((draft) => <div key={draft.id} className="call-recovery-row"><span>{new Date(draft.at).toLocaleString()}</span><button className="btn sm" onClick={async () => {
    try {
      const chunks = await recordingChunks(draft.id);
      if (!downloadRecording(chunks, draft.mime, draft.at)) toast('No saved audio was found for this recording', 'error');
    } catch (e) { toast(e.message || 'Could not recover recording', 'error'); }
  }}>Download audio</button><button className="btn sm" onClick={async () => {
    if (!confirm('Remove the saved copy of this recording from this device?')) return;
    try { await clearRecording(draft.id); setDrafts((current) => current.filter((item) => item.id !== draft.id)); } catch (e) { toast(e.message || 'Could not remove recording', 'error'); }
  }}>Remove saved copy</button></div>)}</div>, document.body) : null;
  const caller = users[call.from];
  const other = call.status === 'calling' ? users[call.invited?.[0]] : caller;
  if (call.status === 'incoming') {
    return createPortal(
      <div className="call-ring" role="alertdialog" aria-label="Incoming call">
        <Avatar user={caller} size={56} />
        <div className="cr-text"><b>{caller?.name || 'Someone'}</b><span>{call.video ? 'Incoming video call…' : 'Incoming call…'}</span></div>
        <div className="cr-actions">
          <button className="call-btn end" onClick={decline} title="Decline"><Icon name="phone" size={18} /></button>
          {call.video && <button className="call-btn" onClick={() => accept(false)} title="Answer without video"><Icon name="mic" size={18} /></button>}
          <button className="call-btn answer" onClick={() => accept(call.video)} title="Answer"><Icon name={call.video ? 'video' : 'phone'} size={18} /></button>
        </div>
      </div>,
      document.body,
    );
  }

  const list = Object.entries(peers);
  const secs = call.startedAt ? Math.floor((Date.now() - call.startedAt) / 1000) : 0;
  const left = call.timeLeft != null ? Math.max(0, call.timeLeft - Math.floor((Date.now() - call.timeLeftAt) / 1000)) : null;
  const leftText = call.status === 'live' && left != null && left <= 600 ? ` · ${Math.max(1, Math.ceil(left / 60))} min left today` : '';
  const status = (call.status === 'calling' ? `Calling ${other?.name?.split(' ')[0] || ''}${call.invited?.length > 1 ? ` and ${call.invited.length - 1} more` : ''}…` : call.status === 'connecting' ? 'Connecting…' : fmtDur(secs)) + leftText;
  if (mini) {
    return createPortal(
      <button className="call-mini" onClick={() => setMini(false)}>
        <span className="cm-dot" /> {status} · {list.length + 1} in call {Object.values(hands).some(Boolean) && '· ✋'} <Icon name="chevron" size={12} />
        {list.map(([uid, p]) => <PeerAudio key={uid} stream={p.stream} />)}
      </button>,
      document.body,
    );
  }
  const ringing = call.status === 'live' ? (call.invited || []).filter((u) => !peers[u] && u !== me.id) : [];
  const inCall = new Set([me.id, ...list.map(([u]) => Number(u)), ...(call.invited || [])]);
  const addable = (userList || []).filter((u) => u.active && !inCall.has(u.id));
  const full = list.length + 1 + ringing.length >= 8;
  const pin = pinned && peers[pinned] ? pinned : null;
  return createPortal(
    <div className={`call-panel ${list.length + ringing.length > 1 ? 'grid' : ''} ${big ? 'big' : ''} ${pin ? 'spotlight' : ''}`} role="dialog" aria-label="Call">
      <div className="cp-top">
        <span className="cp-status"><span className="cm-dot" /> {status}{list.length > 0 && <span className="cp-count"> · {list.length + 1} people</span>}</span>
        <span style={{ display: 'flex', gap: 2 }}>
          <button className="icon-btn" title={big ? 'Smaller' : 'Bigger'} aria-label={big ? 'Make the call smaller' : 'Make the call bigger'} onClick={toggleBig}><Icon name={big ? 'shrink' : 'expand'} size={14} /></button>
          <button className="icon-btn" title="Minimise" onClick={() => { setMini(true); if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {}); }}><Icon name="down" size={14} /></button>
        </span>
      </div>
      {reactions.length > 0 && <div className="call-reactions" aria-live="polite">{reactions.map((r) => <span key={r.id}>{r.emoji} {r.name}</span>)}</div>}
      {(recording || Object.values(recordedBy).some(Boolean)) && <div className="call-recording-notice" role="status">● Recording audio {recording ? 'on this device' : `by ${Object.entries(recordedBy).filter(([, active]) => active).map(([uid]) => users[uid]?.name || 'a participant').join(', ')}`}</div>}
      <div className="cp-tiles">
        {list.length === 0 && ringing.length <= 1 && (
          <div className="cp-tile waiting">
            <Avatar user={other} size={84} />
            <b>{other?.name || 'Calling…'}</b>
            <span>{call.status === 'calling' ? 'Ringing…' : 'Connecting…'}</span>
          </div>
        )}
        {list.map(([uid, p]) => (
          <PeerTile key={uid} user={users[uid]} peer={p} speaking={!!speaking[uid]} hand={!!hands[uid]} pinned={pin === uid}
            onPin={list.length > 1 || pin ? () => setPinned(pin === uid ? null : uid) : null} />
        ))}
        {(list.length > 0 || ringing.length > 1) && ringing.map((u) => (
          <div key={`r${u}`} className="cp-tile waiting ringing">
            <Avatar user={users[u]} size={56} />
            <b>{users[u]?.name || 'Someone'}</b><span>Ringing…</span>
          </div>
        ))}
        <div className={`cp-self ${speaking.me && !local.muted ? 'speaking' : ''}`}>
          {(!local.camOff || local.sharing) && localStream.current?.getVideoTracks().length ? <video ref={localVideoRef} autoPlay playsInline muted /> : <Avatar user={me} size={40} />}
          {local.muted && <i className="muted-badge"><Icon name="micoff" size={11} /></i>}
          {hands[me.id] && <span className="cp-self-hand" title="Your hand is raised">✋</span>}
        </div>
      </div>
      {soundBlocked && (
        <button className="cp-sound" onClick={() => { document.querySelectorAll('.call-panel audio, .call-mini audio').forEach((a) => a.play().catch(() => {})); setSoundBlocked(false); }}>
          <Icon name="mic" size={15} /> Click to hear the call
        </button>
      )}
      {panel && (
        <div className="cp-pop" ref={panelRef}>
          {panel === 'add' ? (
            <AddPeople people={addable} full={full} onPick={(u) => { invite(u); setPanel(null); }} />
          ) : (
            <DevicePicker onPick={switchDevice} current={{
              mic: localStream.current?.getAudioTracks()[0]?.getSettings?.().deviceId,
              cam: localStream.current?.getVideoTracks()[0]?.getSettings?.().deviceId,
              speaker: savedDevices().speaker || 'default',
            }} />
          )}
        </div>
      )}
      {call.status === 'live' && <div className="call-reaction-controls" role="group" aria-label="React in call"><button className={hands[me.id] ? 'raised' : ''} aria-pressed={!!hands[me.id]} onClick={() => { const active = !hands[me.id]; setHands((old) => ({ ...old, [me.id]: active })); send('call:hand', { active }); }} aria-label={hands[me.id] ? 'Lower hand' : 'Raise hand'}>✋</button>{['👍', '👏', '❤️', '🎉'].map((emoji) => <button key={emoji} onClick={() => send('call:reaction', { emoji })} aria-label={`React ${emoji}`}>{emoji}</button>)}</div>}
      <div className="cp-controls">
        <button className={`call-btn ${local.muted ? 'off' : ''}`} onClick={toggleMute} title={local.muted ? 'Unmute' : 'Mute'}><Icon name={local.muted ? 'micoff' : 'mic'} size={18} /></button>
        <button className={`call-btn ${local.camOff ? 'off' : ''}`} onClick={toggleCam} title={local.camOff ? 'Turn camera on' : 'Turn camera off'}><Icon name={local.camOff ? 'videooff' : 'video'} size={18} /></button>
        {navigator.mediaDevices?.getDisplayMedia && <button className={`call-btn ${local.sharing ? 'on' : ''}`} onClick={toggleShare} title={local.sharing ? 'Stop sharing' : 'Share your screen'}><Icon name="screen" size={18} /></button>}
        {call.status !== 'incoming' && <button data-panel-btn className={`call-btn ${panel === 'add' ? 'on' : ''}`} onClick={() => setPanel(panel === 'add' ? null : 'add')} title="Add people to the call"><Icon name="adduser" size={18} /></button>}
        <button data-panel-btn className={`call-btn ${panel === 'devices' ? 'on' : ''}`} onClick={() => setPanel(panel === 'devices' ? null : 'devices')} title="Microphone, camera and speakers"><Icon name="settings" size={18} /></button>
        {call.conversation_id && <button className="call-btn" onClick={() => { setMini(true); setRoute({ view: 'messages', id: call.conversation_id }); }} title="Open the chat"><Icon name="chat" size={18} /></button>}
        {call.status === 'live' && <button className={`call-btn ${recording ? 'on' : ''}`} onClick={recording ? stopRecording : startRecording} title={recording ? 'Stop and download audio recording' : 'Record call audio and notify everyone'} aria-label={recording ? 'Stop recording' : 'Record call audio'}>●</button>}
        <button className="call-btn end" onClick={hangUp} title="Hang up"><Icon name="phone" size={18} /></button>
      </div>
    </div>,
    document.body,
  );
}

function AddPeople({ people, full, onPick }) {
  const [q, setQ] = useState('');
  const shown = people.filter((u) => u.name.toLowerCase().includes(q.toLowerCase())).slice(0, 8);
  if (full) return <div className="cp-pop-empty">Calls can have up to 8 people.</div>;
  return (
    <>
      <div className="cp-pop-h">Add someone to this call</div>
      <input autoFocus className="input sm" placeholder="Search people…" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="cp-pop-list">
        {shown.map((u) => <button key={u.id} onClick={() => onPick(u.id)}><Avatar user={u} size={24} showPresence /><span>{u.name}</span><Icon name="phone" size={13} /></button>)}
        {!shown.length && <div className="cp-pop-empty">{people.length ? 'Nobody matches' : 'Everyone in the team is already here'}</div>}
      </div>
    </>
  );
}

function DevicePicker({ current, onPick }) {
  const [devs, setDevs] = useState(null);
  useEffect(() => {
    const load = () => navigator.mediaDevices?.enumerateDevices?.().then(setDevs).catch(() => setDevs([]));
    load();
    navigator.mediaDevices?.addEventListener?.('devicechange', load);
    return () => navigator.mediaDevices?.removeEventListener?.('devicechange', load);
  }, []);
  if (!devs) return <div className="cp-pop-empty">Looking for devices…</div>;
  const canSpeaker = typeof HTMLMediaElement !== 'undefined' && 'setSinkId' in HTMLMediaElement.prototype;
  const group = (kind, key, label, icon) => {
    const list = devs.filter((d) => d.kind === kind && d.deviceId !== 'communications');
    if (!list.length) return null;
    return (
      <label className="cp-dev">
        <span><Icon name={icon} size={13} /> {label}</span>
        <select className="select sm" value={list.some((d) => d.deviceId === current[key]) ? current[key] : list[0].deviceId} onChange={(e) => onPick(key, e.target.value)}>
          {list.map((d, i) => <option key={d.deviceId || i} value={d.deviceId}>{d.label || `${label} ${i + 1}`}</option>)}
        </select>
      </label>
    );
  };
  return (
    <>
      <div className="cp-pop-h">Devices</div>
      {group('audioinput', 'mic', 'Microphone', 'mic')}
      {group('videoinput', 'cam', 'Camera', 'video')}
      {canSpeaker && group('audiooutput', 'speaker', 'Speakers', 'bell')}
      <label className="cp-saver"><input type="checkbox" defaultChecked={dataSaver()} onChange={(e) => onPick('saver', e.target.checked)} /><span><b>Data saver</b> · for mobile data or a slow connection (smaller video, much less data)</span></label>
      <div className="hint" style={{ color: 'rgba(255,255,255,0.55)', fontSize: 11.5 }}>Your choice is remembered for next time.</div>
    </>
  );
}

/** Plays a person's sound. Starts playback explicitly (browsers don't always start a player whose sound arrives later). */
function PeerAudio({ stream }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !stream) return undefined;
    if (el.srcObject !== stream) el.srcObject = stream;
    const sink = savedDevices().speaker;
    if (sink && el.setSinkId && el.sinkId !== sink) el.setSinkId(sink).catch(() => {});
    const play = () => { if (stream.getAudioTracks().length && el.paused) el.play().catch((e) => { if (e?.name === 'NotAllowedError') window.dispatchEvent(new Event('qc:sound-blocked')); }); };
    play();
    stream.addEventListener('addtrack', play);
    const iv = setInterval(play, 1500); // and keep it going (e.g. after a device change)
    return () => { stream.removeEventListener('addtrack', play); clearInterval(iv); };
  }, [stream]);
  return <audio ref={ref} autoPlay playsInline />;
}

function Quality({ q, relay, rtt }) {
  if (!q) return null;
  const n = { good: 3, fair: 2, poor: 1 }[q];
  return (
    <span className={`cp-q ${q}`} title={`${q === 'good' ? 'Good' : q === 'fair' ? 'OK' : 'Weak'} connection${rtt != null ? ` · ${rtt} ms` : ''}${relay ? ' · via relay' : ''}`}>
      {[1, 2, 3].map((i) => <i key={i} className={i <= n ? 'on' : ''} style={{ height: 4 + i * 3 }} />)}
    </span>
  );
}

function PeerTile({ user, peer, speaking, hand, pinned, onPin }) {
  const ref = useRef(null);
  const hasVideo = peer.video !== false && peer.stream?.getVideoTracks().some((t) => t.readyState === 'live' && !t.muted);
  useEffect(() => { const el = ref.current; if (el && el.srcObject !== peer.stream) { el.srcObject = peer.stream; el.play?.().catch(() => {}); } });
  const bad = ['disconnected', 'failed'].includes(peer.state);
  const connecting = peer.state === 'connecting' || peer.state === 'new';
  const [, tick] = useState(0);
  useEffect(() => { if (!connecting) return undefined; const t = setTimeout(() => tick((n) => n + 1), 8000); return () => clearTimeout(t); }, [connecting]);
  const slow = connecting && peer.since && Date.now() - peer.since > 8000;
  return (
    <div className={`cp-tile ${hasVideo ? 'has-video' : ''} ${peer.screen ? 'screen' : ''} ${speaking && peer.audio !== false ? 'speaking' : ''} ${pinned ? 'pinned' : ''}`}
      onDoubleClick={onPin || undefined} title={onPin ? (pinned ? 'Double-click to show everyone' : 'Double-click to make bigger') : undefined}>
      <PeerAudio stream={peer.stream} />
      {hasVideo ? <video ref={ref} autoPlay playsInline muted /> : <Avatar user={user} size={84} />}
      <span className="cp-name">{hand && <span title="Hand raised">✋ </span>}{peer.audio === false && <Icon name="micoff" size={11} />} {user?.name || 'Guest'}{peer.screen ? ' · sharing screen' : ''} <Quality q={peer.quality} relay={peer.relay} rtt={peer.rtt} /></span>
      {(bad || connecting) && <span className="cp-state">{bad ? 'Reconnecting…' : 'Connecting…'}</span>}
      {onPin && <button className="cp-pin" onClick={onPin} title={pinned ? 'Show everyone' : 'Make bigger'} aria-label={pinned ? 'Show everyone' : `Make ${user?.name || 'this person'} bigger`}><Icon name={pinned ? 'shrink' : 'expand'} size={12} /></button>}
      {slow && <span className="cp-slow">Still connecting. One of your networks may be blocking direct calls; a team admin can turn on the call relay (Settings → Calls).</span>}
    </div>
  );
}
