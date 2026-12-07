// Listens to the microphone, cuts speech into utterances (voice activity detection) and has the on-device
// model transcribe them. Nothing is recorded or sent anywhere: audio lives in memory only until it's transcribed.
import { detectWake } from './wake.js';

const RATE = 16000;
const FRAME = 480; // 30 ms

export function createEar({ onState, onHeard, onWake, onProgress, onError, onTiming, language = () => 'en' }) {
  let worker = null, ctx = null, stream = null, node = null, source = null;
  let mode = 'off'; // off | waiting (for "Hey Agram") | listening (to a request) | busy | muted
  let generation = 0;
  let ready = false, mainReady = false, seq = 0, awakeUntil = 0;
  const pending = new Map();
  const set = (m) => { mode = m; onState?.(m); };

  function startWorker() {
    if (worker) return;
    worker = new Worker(new URL('./stt.worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      if (data.type === 'progress') onProgress?.(data);
      if (data.type === 'ready') { if (data.which === 'wake') ready = true; else mainReady = true; if (ready && mainReady) onProgress?.({ done: true }); }
      if (data.type === 'error') onError?.(data.message);
      if (data.type === 'heard') { onTiming?.(data); pending.get(data.id)?.(data.text); pending.delete(data.id); }
    };
    worker.postMessage({ type: 'load' });
  }
  // kind: 'wake' (quick check for "Hey Agram") or 'request' (the full sentence, with names and language).
  const transcribe = (audio, kind = 'request') => new Promise((resolve) => {
    const id = ++seq; pending.set(id, resolve);
    const copy = kind === 'wake' ? audio.slice(0, RATE * 4) : audio; // the wake words are at the start
    worker.postMessage({ type: 'hear', id, kind, audio: copy, language: language() }, [copy.buffer]);
  });

  // ---- voice activity: an adaptive noise floor, speech when a frame is clearly louder than the room ----------
  let noise = 0.004, speaking = false, quiet = 0, voiced = 0;
  let chunks = [], pre = [];
  function frame(f) {
    if (mode === 'off' || mode === 'muted') return;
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
    const endAfter = mode === 'listening' ? 800 : 360;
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
        if (mode === 'off' || !queue.length) break;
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
        const quick = await transcribe(audio, 'wake');
        if (mode === 'off') break;
        const wake = detectWake(quick);
        if (!wake) continue;
        // "Hey Agram" alone: chime and listen. "Hey Agram, remind me…": hear the whole sentence properly.
        if (seconds < 1.8 || !wake.rest || wake.rest.split(/\s+/).length < 2) { onWake?.(); listen(); continue; }
        onWake?.({ quiet: true });
        set('busy');
        const full = mainReady ? await transcribe(audio, 'request') : quick;
        if (mode === 'off') break;
        const again = detectWake(full);
        const rest = again ? again.rest : full.replace(/^[^,.!?]*?\b(?:a|u|e|i|o)?\s*gr\w*m\w*[\s,.!?]*/i, '');
        if (rest && rest.split(/\s+/).length >= 2) onHeard?.(rest); else { onWake?.(); listen(); }
      }
    } finally { draining = false; }
  }

  // ScriptProcessor keeps this to one file (an AudioWorklet would need its own module); 2048 samples ≈ 128 ms.
  let carry = new Float32Array(0);
  async function start() {
    if (mode !== 'off') return;
    const starting = ++generation;
    startWorker();
    const inputStream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    if (starting !== generation) { inputStream.getTracks().forEach((t) => t.stop()); return; }
    stream = inputStream;
    ctx = new AudioContext({ sampleRate: RATE });
    source = ctx.createMediaStreamSource(stream);
    node = ctx.createScriptProcessor(2048, 1, 1);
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
    generation++;
    clearTimeout(listen.t);
    awakeUntil = 0;
    worker?.terminate(); worker = null; ready = mainReady = false;
    for (const resolve of pending.values()) resolve('');
    pending.clear(); queue.length = 0; pre = []; voiced = 0; carry = new Float32Array(0);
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
    /** Words Whisper should expect (the wake words and teammates' names) and the model size for requests. */
    configure: ({ hint, size }) => { startWorker(); worker.postMessage({ type: 'config', hint, size }); },
    idle: () => { if (mode !== 'off') { awakeUntil = 0; set('waiting'); } },
    mute: (on) => { if (mode === 'off') return; set(on ? 'muted' : 'waiting'); if (on) { queue.length = 0; speaking = false; voiced = 0; chunks = []; pre = []; carry = new Float32Array(0); } },
    get mode() { return mode; }, get ready() { return ready; },
  };
}
