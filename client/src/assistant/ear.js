// Listens to the microphone, cuts speech into utterances (voice activity detection) and has the on-device
// model transcribe them. Nothing is recorded or sent anywhere: audio lives in memory only until it's transcribed.
import { detectWake } from './wake.js';

const RATE = 16000;
const FRAME = 480; // 30 ms

export function createEar({ onState, onHeard, onWake, onProgress, onError, language = () => 'en' }) {
  let worker = null, ctx = null, stream = null, node = null, source = null;
  let mode = 'off'; // off | waiting (for "Hey Agram") | listening (to a request) | busy | muted
  let ready = false, seq = 0, awakeUntil = 0;
  const pending = new Map();
  const set = (m) => { mode = m; onState?.(m); };

  function startWorker() {
    if (worker) return;
    worker = new Worker(new URL('./stt.worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      if (data.type === 'progress') onProgress?.(data);
      if (data.type === 'ready') { ready = true; onProgress?.({ done: true }); }
      if (data.type === 'error') onError?.(data.message);
      if (data.type === 'heard') { pending.get(data.id)?.(data.text); pending.delete(data.id); }
    };
    worker.postMessage({ type: 'load' });
  }
  const transcribe = (audio) => new Promise((resolve) => {
    const id = ++seq; pending.set(id, resolve);
    worker.postMessage({ type: 'hear', id, audio, language: language() }, [audio.buffer]);
  });

  // ---- voice activity: an adaptive noise floor, speech when a frame is clearly louder than the room ----------
  let noise = 0.004, speaking = false, quiet = 0, voiced = 0;
  let chunks = [], pre = [];
  function frame(f) {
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
    const endAfter = mode === 'listening' ? 900 : 600;
    if (quiet * 30 >= endAfter || ms > (mode === 'listening' ? 15000 : 7000)) finish();
  }
  // Utterances are handled one at a time, in order. Speech heard while Agram is busy waits its turn;
  // speech heard while Agram itself is talking is dropped (it's our own voice).
  const queue = [];
  let draining = false;
  function finish() {
    speaking = false; voiced = 0;
    const parts = chunks; chunks = [];
    if (parts.length * 30 < 450 || mode === 'muted' || mode === 'off' || !ready) return;
    const audio = new Float32Array(parts.length * FRAME);
    parts.forEach((p, i) => audio.set(p, i * FRAME));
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
        if (wasListening) set('busy');
        const text = await transcribe(audio);
        if (mode === 'off') break;
        if (!text || /^\[.*\]$|^\(.*\)$/.test(text)) { if (wasListening) set('listening'); continue; } // [Music], (silence)
        if (wasListening) { awakeUntil = 0; onHeard?.(text); continue; }
        const wake = detectWake(text);
        if (!wake) continue;
        if (wake.rest && wake.rest.split(/\s+/).length >= 2) { set('busy'); onHeard?.(wake.rest); }
        else { onWake?.(); listen(); }
      }
    } finally { draining = false; }
  }

  // ScriptProcessor keeps this to one file (an AudioWorklet would need its own module); 4096 samples ≈ 256 ms.
  let carry = new Float32Array(0);
  async function start() {
    if (mode !== 'off') return;
    startWorker();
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
    set('waiting');
  }
  function stop() {
    node?.disconnect(); source?.disconnect(); ctx?.close().catch(() => {}); stream?.getTracks().forEach((t) => t.stop());
    node = source = ctx = stream = null; speaking = false; chunks = []; set('off');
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
    /** Words Whisper should expect: the wake words and teammates' names. */
    hint: (text) => { startWorker(); worker.postMessage({ type: 'hint', text }); },
    idle: () => { if (mode !== 'off') { awakeUntil = 0; set('waiting'); } },
    mute: (on) => { if (mode === 'off') return; set(on ? 'muted' : 'waiting'); if (on) { speaking = false; chunks = []; } },
    get mode() { return mode; }, get ready() { return ready; },
  };
}
