// Voice and video calls (WebRTC). Everyone in a call connects directly to everyone else (up to 8 people);
// the X-factor server only rings people and passes connection details along.
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from '../store.jsx';
import { api, desktop, newKey, sendRealtime } from '../api.js';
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

async function getMedia(video) {
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: video ? { width: { ideal: 1280 }, height: { ideal: 720 } } : false });
  } catch (e) {
    if (video) { try { return await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { /* fall through */ } }
    throw new Error(e?.name === 'NotAllowedError' ? 'Allow microphone access to make calls (Windows Settings → Privacy → Microphone, or the browser address bar).' : 'No microphone was found on this device.');
  }
}

const fmtDur = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export function CallLayer() {
  const { subscribe, users, me, toast, setRoute } = useStore();
  const [call, setCall] = useState(null); // { id, status, video, from, conversation_id, startedAt }
  const [peers, setPeers] = useState({}); // userId -> { stream, audio, video, screen, state }
  const [local, setLocal] = useState({ muted: false, camOff: false, sharing: false });
  const [mini, setMini] = useState(false);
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
  const patchPeer = (id, p) => setPeers((x) => ({ ...x, [id]: { ...x[id], ...p } }));
  const quiet = () => { stopTone.current?.(); stopTone.current = null; };

  const cleanup = useCallback(() => {
    quiet();
    pcs.current.forEach((pc) => { try { pc.close(); } catch { /* closed */ } });
    pcs.current.clear(); streams.current.clear(); queued.current.clear();
    localStream.current?.getTracks().forEach((t) => t.stop());
    screenTrack.current?.stop();
    localStream.current = null; screenTrack.current = null;
    setPeers({}); setCall(null); setLocal({ muted: false, camOff: false, sharing: false }); setMini(false);
  }, []);

  const loadIce = async () => { ice.current ||= await api('/calls/config').catch(() => ({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] })); return ice.current; };

  /** One connection per other person. The newer participant makes the offer. */
  const peerConnection = (uid) => {
    if (pcs.current.has(uid)) return pcs.current.get(uid);
    const pc = new RTCPeerConnection({ iceServers: ice.current.iceServers });
    pcs.current.set(uid, pc);
    const ms = new MediaStream();
    streams.current.set(uid, ms);
    patchPeer(uid, { stream: ms, state: 'connecting', audio: true });
    pc.onicecandidate = (e) => e.candidate && send('call:signal', { to: uid, data: { candidate: e.candidate } });
    pc.ontrack = (e) => {
      if (!ms.getTracks().includes(e.track)) ms.addTrack(e.track);
      e.track.onunmute = () => patchPeer(uid, { stream: ms, tracks: ms.getTracks().length + Math.random() });
      patchPeer(uid, { stream: ms, tracks: ms.getTracks().length });
    };
    pc.onconnectionstatechange = () => {
      const st = pc.connectionState;
      patchPeer(uid, { state: st });
      if (st === 'failed' && pc.__initiator) { pc.restartIce?.(); pc.createOffer({ iceRestart: true }).then((o) => pc.setLocalDescription(o)).then(() => send('call:signal', { to: uid, data: { sdp: pc.localDescription } })).catch(() => {}); }
    };
    return pc;
  };

  const attachLocal = (pc) => {
    const s = localStream.current;
    const audio = s?.getAudioTracks()[0] || null;
    const video = screenTrack.current || s?.getVideoTracks()[0] || null;
    for (const t of pc.getTransceivers()) {
      const kind = t.receiver.track?.kind;
      if (kind === 'audio') { t.sender.replaceTrack(audio); t.direction = 'sendrecv'; }
      if (kind === 'video') { t.sender.replaceTrack(local.camOff && !screenTrack.current ? null : video); t.direction = 'sendrecv'; }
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
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    send('call:signal', { to: uid, data: { sdp: pc.localDescription } });
  };

  const onSignal = async (from, data) => {
    const pc = peerConnection(from);
    try {
      if (data.sdp) {
        await pc.setRemoteDescription(data.sdp);
        if (data.sdp.type === 'offer') {
          attachLocal(pc);
          await pc.setLocalDescription(await pc.createAnswer());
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
        const v = await navigator.mediaDevices.getUserMedia({ video: true });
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
      screenTrack.current = track;
      track.onended = () => { if (screenTrack.current === track) toggleShare(); };
      pcs.current.forEach((pc) => pc.getTransceivers().find((t) => t.receiver.track?.kind === 'video')?.sender.replaceTrack(track));
      const next = { ...local, sharing: true }; setLocal(next); mediaState(next);
    } catch { /* cancelled */ }
  };

  controller = { start, busy: () => !!callRef.current };

  // ---- server events ----
  useEffect(() => subscribe(async ({ type, payload: p }) => {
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
      if (!desktop && typeof Notification !== 'undefined' && Notification.permission === 'granted' && !document.hasFocus()) {
        try { new Notification(p.video ? 'Incoming video call' : 'Incoming call', { body: `${who} is calling you`, requireInteraction: true }); } catch { /* ignore */ }
      }
      return;
    }
    if (!c || p.call_id !== c.id) return;
    if (type === 'call:started') setCall((x) => x && { ...x, id: p.call_id, invited: p.invited });
    if (type === 'call:joined') {
      setCall((x) => x && { ...x, status: 'live', startedAt: Date.now() });
      for (const uid of p.peers) await offerTo(uid).catch((e) => console.warn(e));
    }
    if (type === 'call:peer-joined') {
      quiet();
      setCall((x) => x && { ...x, status: 'live', startedAt: x.startedAt || Date.now() });
      patchPeer(p.user_id, { state: 'connecting', audio: true });
    }
    if (type === 'call:signal') await onSignal(p.from, p.data);
    if (type === 'call:media') patchPeer(p.user_id, { audio: p.audio, video: p.video, screen: p.screen });
    if (type === 'call:peer-left') { closePeer(p.user_id); toast(`${users[p.user_id]?.name || 'Someone'} left the call`); }
    if (type === 'call:declined' && !Object.keys(pcs.current).length) toast(`${users[p.user_id]?.name || 'They'} ${p.busy ? 'is on another call' : 'declined'}`);
    if (type === 'call:error') { toast(p.error, 'error'); cleanup(); }
    if (type === 'call:ended') {
      const msg = { no_answer: 'No answer', declined: 'Call declined', busy: 'They are on another call', cancelled: c.status === 'incoming' ? 'Missed call' : 'Call cancelled' }[p.reason] || 'Call ended';
      toast(msg);
      cleanup();
    }
  }), [subscribe, users, toast, cleanup]); // eslint-disable-line react-hooks/exhaustive-deps

  // Leave the call if the window closes; keep the timer ticking
  useEffect(() => {
    const bye = () => { if (callRef.current) sendRealtime({ type: 'call:leave', call_id: callRef.current.id }); };
    window.addEventListener('beforeunload', bye);
    const iv = setInterval(() => callRef.current?.startedAt !== undefined && tick((n) => n + 1), 1000);
    return () => { window.removeEventListener('beforeunload', bye); clearInterval(iv); };
  }, []);
  useEffect(() => { if (localVideoRef.current) localVideoRef.current.srcObject = localStream.current; });

  if (!call) return null;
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
  const status = call.status === 'calling' ? `Calling ${other?.name?.split(' ')[0] || ''}${call.invited?.length > 1 ? ` and ${call.invited.length - 1} more` : ''}…` : call.status === 'connecting' ? 'Connecting…' : fmtDur(secs);
  if (mini) {
    return createPortal(
      <button className="call-mini" onClick={() => setMini(false)}>
        <span className="cm-dot" /> {status} · {list.length + 1} in call <Icon name="chevron" size={12} />
        {list.map(([uid, p]) => <PeerAudio key={uid} stream={p.stream} />)}
      </button>,
      document.body,
    );
  }
  return createPortal(
    <div className={`call-panel ${list.length > 1 ? 'grid' : ''}`} role="dialog" aria-label="Call">
      <div className="cp-top">
        <span className="cp-status"><span className="cm-dot" /> {status}</span>
        <button className="icon-btn" title="Minimise" onClick={() => setMini(true)}><Icon name="close" size={14} /></button>
      </div>
      <div className="cp-tiles">
        {list.length === 0 && (
          <div className="cp-tile waiting">
            <Avatar user={other} size={84} />
            <b>{other?.name || 'Calling…'}</b>
            <span>{call.status === 'calling' ? 'Ringing…' : 'Connecting…'}</span>
          </div>
        )}
        {list.map(([uid, p]) => <PeerTile key={uid} user={users[uid]} peer={p} />)}
        <div className="cp-self">
          {(!local.camOff || local.sharing) && localStream.current?.getVideoTracks().length ? <video ref={localVideoRef} autoPlay playsInline muted /> : <Avatar user={me} size={40} />}
          {local.muted && <i className="muted-badge"><Icon name="micoff" size={11} /></i>}
        </div>
      </div>
      <div className="cp-controls">
        <button className={`call-btn ${local.muted ? 'off' : ''}`} onClick={toggleMute} title={local.muted ? 'Unmute' : 'Mute'}><Icon name={local.muted ? 'micoff' : 'mic'} size={18} /></button>
        <button className={`call-btn ${local.camOff ? 'off' : ''}`} onClick={toggleCam} title={local.camOff ? 'Turn camera on' : 'Turn camera off'}><Icon name={local.camOff ? 'videooff' : 'video'} size={18} /></button>
        {navigator.mediaDevices?.getDisplayMedia && <button className={`call-btn ${local.sharing ? 'on' : ''}`} onClick={toggleShare} title={local.sharing ? 'Stop sharing' : 'Share your screen'}><Icon name="screen" size={18} /></button>}
        {call.conversation_id && <button className="call-btn" onClick={() => { setMini(true); setRoute({ view: 'messages', id: call.conversation_id }); }} title="Open the chat"><Icon name="chat" size={18} /></button>}
        <button className="call-btn end" onClick={hangUp} title="Hang up"><Icon name="phone" size={18} /></button>
      </div>
    </div>,
    document.body,
  );
}

function PeerAudio({ stream }) {
  const ref = useRef(null);
  useEffect(() => { if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream; }, [stream]);
  return <audio ref={ref} autoPlay />;
}

function PeerTile({ user, peer }) {
  const ref = useRef(null);
  const hasVideo = peer.video !== false && peer.stream?.getVideoTracks().some((t) => t.readyState === 'live' && !t.muted);
  useEffect(() => { if (ref.current && ref.current.srcObject !== peer.stream) ref.current.srcObject = peer.stream; });
  const bad = ['disconnected', 'failed'].includes(peer.state);
  return (
    <div className={`cp-tile ${hasVideo ? 'has-video' : ''} ${peer.screen ? 'screen' : ''}`}>
      <PeerAudio stream={peer.stream} />
      {hasVideo ? <video ref={ref} autoPlay playsInline muted /> : <Avatar user={user} size={84} />}
      <span className="cp-name">{peer.audio === false && <Icon name="micoff" size={11} />} {user?.name || 'Guest'}{peer.screen ? ' · sharing screen' : ''}</span>
      {(bad || peer.state === 'connecting' || peer.state === 'new') && <span className="cp-state">{bad ? 'Reconnecting…' : 'Connecting…'}</span>}
    </div>
  );
}
