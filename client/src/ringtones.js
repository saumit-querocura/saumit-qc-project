// Alarm ringtones, made with Web Audio (no audio files to download or license). Each one plays a short phrase;
// the alarm repeats the phrase until it's dismissed. The choice and volume are kept on this device.

export const RINGTONES = [
  { id: 'classic', name: 'Classic', hint: 'Four bright notes' },
  { id: 'chime', name: 'Chime', hint: 'Soft bells' },
  { id: 'marimba', name: 'Marimba', hint: 'Warm wooden notes' },
  { id: 'sitar', name: 'Sitar', hint: 'A plucked raga phrase' },
  { id: 'temple', name: 'Temple bell', hint: 'One deep, long bell' },
  { id: 'sunrise', name: 'Sunrise', hint: 'Starts quiet and rises' },
  { id: 'digital', name: 'Digital', hint: 'Short sharp beeps' },
];

const get = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
const set = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };
export const ringtone = () => { const id = get('qc.ringtone', 'classic'); return RINGTONES.some((r) => r.id === id) ? id : 'classic'; };
export const setRingtone = (id) => set('qc.ringtone', id);
export const ringVolume = () => { const v = Number(get('qc.ringtone.volume', '0.8')); return Number.isFinite(v) ? Math.min(1, Math.max(.1, v)) : .8; };
export const setRingVolume = (v) => set('qc.ringtone.volume', String(v));

/** Seconds between repeats of each tone's phrase. */
export const PHRASE_GAP = { classic: 2.6, chime: 3, marimba: 2.6, sitar: 3.2, temple: 4.2, sunrise: 3.4, digital: 2 };

function note(ctx, { freq, at, dur, type = 'sine', peak = .22, attack = .02, out }) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(.0001, at);
  g.gain.exponentialRampToValueAtTime(peak, at + attack);
  g.gain.exponentialRampToValueAtTime(.0001, at + dur);
  o.connect(g).connect(out);
  o.start(at); o.stop(at + dur + .02);
}
function bell(ctx, freq, at, dur, peak, out) {
  // A bell is a few inharmonic partials decaying at different rates
  [[1, 1], [2.76, .45], [5.4, .25], [8.9, .12]].forEach(([m, a], i) => note(ctx, { freq: freq * m, at, dur: dur / (1 + i * .6), peak: peak * a, attack: .004, out }));
}
function pluck(ctx, freq, at, peak, out) {
  // Karplus–Strong string: a burst of noise through a short feedback delay
  const len = 1.4, sr = ctx.sampleRate, period = Math.round(sr / freq);
  const buf = ctx.createBuffer(1, Math.floor(sr * len), sr), d = buf.getChannelData(0);
  for (let i = 0; i < period; i++) d[i] = Math.random() * 2 - 1;
  for (let i = period; i < d.length; i++) d[i] = (d[i - period] + d[i - period + 1]) * .497;
  const src = ctx.createBufferSource(), g = ctx.createGain();
  src.buffer = buf; g.gain.value = peak * 1.6;
  src.connect(g).connect(out); src.start(at);
}

/** Play one phrase of a ringtone on an AudioContext. */
export function playPhrase(ctx, id = ringtone(), volume = ringVolume(), round = 0) {
  const out = ctx.createGain();
  out.gain.value = volume;
  out.connect(ctx.destination);
  const t = ctx.currentTime + .02;
  switch (id) {
    case 'chime': [1318.5, 1568, 1975.5, 1568].forEach((f, i) => bell(ctx, f, t + i * .32, 1.4, .16, out)); break;
    case 'marimba': [523.25, 659.25, 784, 1046.5, 784].forEach((f, i) => { note(ctx, { freq: f, at: t + i * .22, dur: .5, peak: .26, attack: .005, out }); note(ctx, { freq: f * 4, at: t + i * .22, dur: .12, peak: .06, attack: .002, out }); }); break;
    case 'sitar': [293.66, 329.63, 369.99, 440, 369.99, 329.63].forEach((f, i) => pluck(ctx, f, t + i * .26, .2, out)); break;
    case 'temple': bell(ctx, 220, t, 3.8, .3, out); bell(ctx, 440, t + .02, 2.2, .08, out); break;
    case 'sunrise': {
      const lift = Math.min(1, .35 + round * .15); // each repeat a little louder
      [392, 493.88, 587.33, 783.99, 987.77].forEach((f, i) => note(ctx, { freq: f, at: t + i * .3, dur: .9, peak: .2 * lift, attack: .08, type: 'sine', out }));
      break;
    }
    case 'digital': for (let i = 0; i < 4; i++) note(ctx, { freq: i % 2 ? 1760 : 1568, at: t + i * .16, dur: .1, type: 'square', peak: .08, attack: .003, out }); break;
    default: [659.25, 880, 1046.5, 880].forEach((f, i) => note(ctx, { freq: f, at: t + i * .28, dur: .24, type: 'triangle', peak: .24, attack: .035, out }));
  }
}

let preview = null;
/** Play a ringtone once (Settings and the welcome questions). */
export function previewRingtone(id, volume = ringVolume()) {
  try {
    preview?.close?.();
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    preview = ctx;
    playPhrase(ctx, id, volume);
    setTimeout(() => { if (preview === ctx) { ctx.close().catch(() => {}); preview = null; } }, 4500);
  } catch { /* no sound on this device */ }
}
