// Listens to the microphone, cuts speech into utterances (voice activity detection) and has the on-device
// model transcribe them. Nothing is recorded or sent anywhere: audio lives in memory only until it's transcribed.
import { detectWake } from './wake.js';
import { tidyTranscript } from './speech-fixes.js';

const RATE = 16000;
const FRAME = 480; // 30 ms

export function createEar({ onState, onHeard, onWake, onProgress, onError, onTiming }) {
  let worker = null, ctx = null, stream = null, node = null, source = null;
  let mode = 'off'; // off | waiting (for "Hey Agram") | listening (to a request) | busy | muted
  let ready = false, mainReady = false, seq = 0, awakeUntil = 0, hint = '';
  const pending = new Map();
  const set = (m) => { if (m !== mode) since = Date.now(); mode = m; onState?.(m); };
  let since = Date.now();

  // ---- the speech engine (a worker). If it crashes, hangs or can't download its model, it's restarted and
  // whatever was waiting gets an empty answer, so listening never stops for good. -----------------------------
  let config = { hint: '', size: 'base' }, retryIn = 5000, retryTimer = null;
  function startWorker() {
    if (worker) return;
    worker = new Worker(new URL('./stt.worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      if (data.type === 'progress') onProgress?.(data);
      if (data.type === 'ready') {
        if (data.which === 'wake') ready = true; else mainReady = true;
        if (ready && mainReady) { retryIn = 5000; onProgress?.({ done: true }); }
      }
      if (data.type === 'error') { onError?.(data.message); scheduleReload(); }
      if (data.type === 'heard') settle(data.id, data.error ? '' : tidyTranscript(data.text, hint), data);
    };
    worker.onerror = (e) => { e.preventDefault?.(); restartWorker(); };
    worker.postMessage({ type: 'config', hint: config.hint, size: config.size });
    worker.postMessage({ type: 'load' });
  }
  function settle(id, text, data) {
    const p = pending.get(id);
    if (!p) return;
    clearTimeout(p.timer); pending.delete(id);
    if (data) onTiming?.(data);
    p.resolve(text);
  }
  function restartWorker() {
    try { worker?.terminate(); } catch { /* already gone */ }
    worker = null; ready = false; mainReady = false;
    const waiting = [...pending.entries()];
    if (mode !== 'off') startWorker();
    // What was being heard when the engine stopped is heard again once (not lost); a second failure gives up.
    for (const [id, p] of waiting) {
      clearTimeout(p.timer);
      if (p.retried || mode === 'off' || !worker) { settle(id, ''); continue; }
      p.retried = true;
      p.timer = setTimeout(() => { if (pending.has(id)) restartWorker(); }, 5 * 60_000);
      const again = p.audio.slice();
      worker.postMessage({ type: 'hear', id, kind: p.kind, audio: again }, [again.buffer]);
    }
  }
  // A model that couldn't download is tried again: after 5 s, 15 s, 45 s… and as soon as the internet is back.
  function scheduleReload() {
    if (retryTimer || mode === 'off') return;
    retryTimer = setTimeout(() => { retryTimer = null; if (mode !== 'off' && !(ready && mainReady)) worker?.postMessage({ type: 'load' }); }, retryIn);
    retryIn = Math.min(retryIn * 3, 5 * 60_000);
  }
  const onOnline = () => { if (mode !== 'off' && !(ready && mainReady)) { clearTimeout(retryTimer); retryTimer = null; worker?.postMessage({ type: 'load' }); } };
  // kind: 'wake' (quick check for "Hey Agram") or 'request' (the full sentence, with teammates' names as a hint).
  // A hearing that takes far too long (a stuck engine) gives up and restarts the engine.
  const transcribe = (audio, kind = 'request') => new Promise((resolve) => {
    startWorker();
    const id = ++seq;
    const limit = (kind === 'wake' ? ready : mainReady) ? 30_000 : 5 * 60_000; // first use waits for the download
    const timer = setTimeout(() => { if (pending.has(id)) restartWorker(); }, limit);
    const keep = kind === 'wake' ? audio.slice(0, RATE * 4) : audio.slice(); // the wake words are at the start
    pending.set(id, { resolve, timer, kind, audio: keep });
    const copy = keep.slice();
    worker.postMessage({ type: 'hear', id, kind, audio: copy }, [copy.buffer]);
  });

  // ---- voice activity: an adaptive noise floor, speech when a frame is clearly louder than the room ----------
  let noise = 0.004, speaking = false, quiet = 0, voiced = 0;
  let chunks = [], pre = [];
  let lastFrame = 0;
  function frame(f) {
    lastFrame = Date.now();
    let e = 0; for (let i = 0; i < f.length; i++) e += f[i] * f[i];
    const rms = Math.sqrt(e / f.length);
    const loud = rms > Math.max(0.01, noise * 3.2);
    if (!speaking) {
      noise = noise * 0.97 + Math.min(rms, 0.05) * 0.03;
      pre.push(f); if (pre.length > 10) pre.shift(); // 300 ms before speech
      if (loud) { if (++voiced >= 3) { speaking = true; quiet = 0; chunks = [...pre]; pre = []; } } else voiced = 0;
      return;
    }
    chunks.push(f);
    quiet = loud ? 0 : quiet + 1;
    const ms = chunks.length * 30;
    // Waiting for "Hey Agram": decide quickly. Hearing a request: allow a natural pause mid-sentence.
    const endAfter = mode === 'listening' ? 800 : 420;
    if (quiet * 30 >= endAfter || ms > (mode === 'listening' ? 15000 : 7000)) finish();
  }
  // Utterances are handled one at a time, in order. Speech heard while Agram is busy waits its turn;
  // speech heard while Agram itself is talking is dropped (it's our own voice).
  const queue = [];
  let draining = false;
  function finish() {
    speaking = false; voiced = 0;
    const parts = chunks; chunks = [];
    // Speech heard while the models are still loading waits for them rather than being lost (a few at most).
    if (parts.length * 30 < 450 || mode === 'muted' || mode === 'off') return;
    const audio = new Float32Array(parts.length * FRAME);
    parts.forEach((p, i) => audio.set(p, i * FRAME));
    if (queue.length >= 4) queue.shift();
    queue.push(audio);
    drain();
  }
  const settled = () => new Promise((resolve) => { const tick = () => (mode === 'busy' || mode === 'muted' ? setTimeout(tick, 120) : resolve()); tick(); });
  async function drain() {
    if (draining) return;
    draining = true;
    try {
      while (queue.length && mode !== 'off') {
        await settled();
        const audio = queue.shift();
        const wasListening = mode === 'listening' || Date.now() < awakeUntil;
        if (wasListening) {
          set('busy');
          const text = await transcribe(audio, 'request');
          if (mode === 'off') break;
          if (!text || /^\[.*\]$|^\(.*\)$/.test(text)) { set('listening'); continue; } // [Music], (silence)
          awakeUntil = 0; onHeard?.(text); continue;
        }
        const seconds = audio.length / RATE;
        // Longer speech ("Hey Agram, schedule a call…") gets one full, careful hearing; a short "Hey Agram"
        // gets the quick wake check. One pass instead of two answers sooner.
        if (seconds >= 1.8 && mainReady) {
          const full = await transcribe(audio, 'request');
          if (mode === 'off') break;
          const wake = detectWake(full);
          if (!wake) continue;
          if (!wake.rest || wake.rest.split(/\s+/).length < 2) { onWake?.(); listen(); continue; }
          onWake?.({ quiet: true }); set('busy'); onHeard?.(wake.rest); continue;
        }
        const quick = await transcribe(audio.slice(), 'wake');
        if (mode === 'off') break;
        const wake = detectWake(quick);
        if (!wake) continue;
        // "Hey Agram" alone: chime and listen. "Hey Agram, remind me…" (heard before the main model was ready).
        if (seconds < 1.8 || !wake.rest || wake.rest.split(/\s+/).length < 2) { onWake?.(); listen(); continue; }
        onWake?.({ quiet: true });
        set('busy');
        const full = mainReady ? await transcribe(audio, 'request') : quick;
        const again = detectWake(full);
        const rest = again ? again.rest : full.replace(/^[^,.!?]*?\b(?:a|u|e|i|o)?\s*gr\w*m\w*[\s,.!?]*/i, '');
        if (rest && rest.split(/\s+/).length >= 2) onHeard?.(rest); else { onWake?.(); listen(); }
      }
    } finally { draining = false; }
  }

  // ScriptProcessor keeps this to one file (an AudioWorklet would need its own module); 4096 samples ≈ 256 ms.
  let carry = new Float32Array(0);
  async function openMic() {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    ctx = new AudioContext({ sampleRate: RATE });
    source = ctx.createMediaStreamSource(stream);
    node = ctx.createScriptProcessor(4096, 1, 1);
    node.onaudioprocess = (e) => {
      const input = e.inputBuffer.getChannelData(0);
      const all = new Float32Array(carry.length + input.length); all.set(carry); all.set(input, carry.length);
      let i = 0; for (; i + FRAME <= all.length; i += FRAME) frame(all.slice(i, i + FRAME));
      carry = all.slice(i);
    };
    source.connect(node); node.connect(ctx.destination);
    // The microphone was unplugged, switched or taken away: open it again.
    for (const t of stream.getAudioTracks()) t.onended = () => reopen('the microphone stopped');
    ctx.onstatechange = () => { if (ctx && ctx.state !== 'running' && ctx.state !== 'closed') ctx.resume().catch(() => {}); };
    lastFrame = Date.now();
  }
  function closeMic() {
    try { node?.disconnect(); source?.disconnect(); } catch { /* already disconnected */ }
    ctx?.close().catch(() => {}); stream?.getTracks().forEach((t) => { t.onended = null; t.stop(); });
    node = source = ctx = stream = null; speaking = false; chunks = []; carry = new Float32Array(0);
  }
  let reopening = false;
  async function reopen(why) {
    if (reopening || mode === 'off') return;
    reopening = true;
    closeMic();
    for (let attempt = 0; attempt < 6 && mode !== 'off'; attempt++) {
      try { await openMic(); reopening = false; return; } catch { await new Promise((r) => setTimeout(r, 1000 * (attempt + 1))); }
    }
    reopening = false;
    if (mode !== 'off') onError?.(`Agram can’t hear the microphone (${why}). Check it’s connected, then turn “Hey Agram” off and on.`);
  }
  // Every few seconds: is sound still arriving, and is Agram stuck? Both put right without anyone noticing.
  let watchdog = null;
  function check() {
    if (mode === 'off') return;
    if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
    if (!reopening && Date.now() - lastFrame > 6000) reopen('no sound was arriving');
    else if (!reopening && stream && stream.getAudioTracks().every((t) => t.readyState === 'ended')) reopen('the microphone stopped');
    // Busy or muted for over a minute means something never finished: go back to listening.
    if ((mode === 'busy' || mode === 'muted') && Date.now() - since > 60_000) { awakeUntil = 0; set('waiting'); }
  }
  const wake = () => { if (mode !== 'off') { if (ctx?.state === 'suspended') ctx.resume().catch(() => {}); check(); } };
  async function start() {
    if (mode !== 'off') return;
    startWorker();
    await openMic();
    set('waiting');
    clearInterval(watchdog); watchdog = setInterval(check, 3000);
    navigator.mediaDevices.addEventListener?.('devicechange', onDevices);
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', wake); window.addEventListener('focus', wake);
  }
  // A headset plugged in or out: follow the system's default microphone.
  let deviceTimer = null;
  function onDevices() { clearTimeout(deviceTimer); deviceTimer = setTimeout(() => { if (mode !== 'off' && !speaking) reopen('the microphone changed'); }, 800); }
  function stop() {
    clearInterval(watchdog); watchdog = null; clearTimeout(retryTimer); retryTimer = null;
    navigator.mediaDevices.removeEventListener?.('devicechange', onDevices);
    window.removeEventListener('online', onOnline);
    document.removeEventListener('visibilitychange', wake); window.removeEventListener('focus', wake);
    closeMic(); queue.length = 0; set('off');
  }
  /** Listen to the next thing said, without the wake words (after a question, or the mic button). */
  function listen(seconds = 8) {
    if (mode === 'off') return;
    awakeUntil = Date.now() + seconds * 1000;
    set('listening');
    clearTimeout(listen.t);
    listen.t = setTimeout(() => { if (mode === 'listening' && !speaking) { awakeUntil = 0; set('waiting'); } }, seconds * 1000);
  }
  return {
    start, stop, listen, preload: startWorker,
    /** Words Whisper should expect (the wake words and teammates' names) and the model size for requests. */
    configure: ({ hint: h, size }) => {
      if (h != null) { hint = h; config.hint = h; }
      if (size) config.size = size;
      startWorker(); worker.postMessage({ type: 'config', hint: h, size });
    },
    idle: () => { if (mode !== 'off') { awakeUntil = 0; set('waiting'); } },
    mute: (on) => { if (mode === 'off') return; set(on ? 'muted' : 'waiting'); if (on) { speaking = false; chunks = []; } },
    get mode() { return mode; }, get ready() { return ready; },
    /** How listening is going, for checks: mode, models ready, and how long since sound last arrived. */
    get health() { return { mode, ready, mainReady, silentFor: Date.now() - lastFrame, queued: queue.length, hearing: pending.size, mic: stream ? stream.getAudioTracks().map((t) => t.readyState).join(',') : 'none' }; },
    /** For tests: restart the engine as if it had crashed, or cut the microphone as if it were unplugged. */
    _crash: restartWorker,
    _dropMic: () => { stream?.getTracks().forEach((t) => t.stop()); },
  };
}
