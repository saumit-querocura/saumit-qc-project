// The calm, slowly moving background behind Focus mode. Three scenes, chosen in the top bar and remembered:
// Dusk (aurora light, a few stars, layered hills), Rain (a misty window with city lights) and Dawn (a soft
// sunrise with drifting clouds). Pure CSS and SVG: only opacity and transforms move, so it stays light on
// phones, and nothing moves at all with "Less motion" (Agram or the device).
import { useMemo } from 'react';
import './focus-scene.css';

export const SCENES = [
  { id: 'dusk', label: 'Dusk', swatch: 'linear-gradient(160deg, #1b2a5a, #2f6b78 60%, #e9a07a)' },
  { id: 'rain', label: 'Rain', swatch: 'linear-gradient(160deg, #142235, #26415a 55%, #c98b5a)' },
  { id: 'dawn', label: 'Dawn', swatch: 'linear-gradient(160deg, #3c2f62, #b56f86 55%, #f3c48f)' },
];
const KEY = 'qc.focusScene';
export const savedScene = () => {
  try { const s = localStorage.getItem(KEY); return SCENES.some((x) => x.id === s) ? s : 'dusk'; } catch { return 'dusk'; }
};
export const saveScene = (id) => { try { localStorage.setItem(KEY, id); } catch { /* private mode */ } };

// The same sky every time (no randomness between renders)
function seeded(n, seed) {
  let s = seed;
  const rnd = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
  return Array.from({ length: n }, () => [rnd(), rnd(), rnd()]);
}

function Hills({ tones }) {
  return (
    <svg className="fs-hills" viewBox="0 0 1440 320" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 210 C 180 150 330 190 480 160 S 800 100 980 150 S 1290 120 1440 150 V320 H0Z" fill={tones[0]} />
      <path d="M0 250 C 220 200 380 240 560 215 S 900 170 1080 215 S 1320 200 1440 220 V320 H0Z" fill={tones[1]} />
      <path d="M0 290 C 260 255 470 285 700 268 S 1110 245 1440 275 V320 H0Z" fill={tones[2]} />
    </svg>
  );
}

export default function FocusScene({ scene = 'dusk', running = false }) {
  const stars = useMemo(() => seeded(34, 7), []);
  const lights = useMemo(() => seeded(14, 31), []);
  return (
    <div className={`fs-scene fs-${scene} ${running ? 'is-running' : ''}`} aria-hidden="true">
      <div className="fs-sky" />
      <div className="fs-glow fs-glow-a" />
      <div className="fs-glow fs-glow-b" />
      {scene === 'dusk' && <>
        <svg className="fs-stars" viewBox="0 0 160 90" preserveAspectRatio="xMidYMid slice">
          {stars.map(([x, y, r], i) => <circle key={i} cx={x * 160} cy={y * 58} r={0.12 + r * 0.22} opacity={0.35 + r * 0.5} className={i % 4 === 0 ? 'tw' : ''} style={{ animationDelay: `${(r * 6).toFixed(2)}s` }} />)}
        </svg>
        <div className="fs-aurora" />
        <Hills tones={['#1f3f5c', '#16304a', '#0f2236']} />
      </>}
      {scene === 'rain' && <>
        <div className="fs-bokeh">
          {lights.map(([x, y, r], i) => <i key={i} style={{ left: `${x * 100}%`, top: `${45 + y * 45}%`, width: `${40 + r * 90}px`, height: `${40 + r * 90}px`, animationDelay: `${(r * 8).toFixed(2)}s`, '--hue': i % 3 === 0 ? '#f2b06b' : i % 3 === 1 ? '#7fc4d8' : '#e8d9a8' }} />)}
        </div>
        <div className="fs-rain fs-rain-far" />
        <div className="fs-rain fs-rain-near" />
        <div className="fs-fog" />
      </>}
      {scene === 'dawn' && <>
        <div className="fs-sun" />
        <div className="fs-cloud fs-cloud-a" />
        <div className="fs-cloud fs-cloud-b" />
        <div className="fs-cloud fs-cloud-c" />
        <Hills tones={['#6d4f7c', '#4d3a66', '#33284f']} />
      </>}
      <div className="fs-vignette" />
    </div>
  );
}

export function ScenePicker({ value, onChange }) {
  return (
    <div className="fs-picker" role="group" aria-label="Background scene">
      {SCENES.map((s) => (
        <button key={s.id} type="button" className={`fs-swatch ${value === s.id ? 'on' : ''}`} aria-pressed={value === s.id} title={s.label}
          onClick={() => { onChange(s.id); saveScene(s.id); }}>
          <span style={{ background: s.swatch }} aria-hidden="true" />
          <b>{s.label}</b>
        </button>
      ))}
    </div>
  );
}
