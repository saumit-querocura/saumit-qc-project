// Settings → Easier to use
import { useEffect, useState } from 'react';
import { EASE_DEFAULTS, getEase, setEase } from '../ease.js';

const SIZE_LABELS = [['normal', 'Normal', 'Aa'], ['large', 'Large', 'Aa'], ['xl', 'Larger', 'Aa'], ['xxl', 'Largest', 'Aa']];
const SIZE_PREVIEW = { normal: 14, large: 16, xl: 18, xxl: 21 };

export function useEase() {
  const [e, setE] = useState(getEase);
  useEffect(() => { const h = (ev) => setE(ev.detail); window.addEventListener('qc:ease', h); return () => window.removeEventListener('qc:ease', h); }, []);
  return e;
}

function Toggle({ k, e, title, hint, icon }) {
  return (
    <label className="check-line">
      <input type="checkbox" checked={!!e[k]} onChange={(ev) => setEase({ [k]: ev.target.checked })} />
      <span><b>{icon} {title}</b><small className="hint">{hint}</small></span>
    </label>
  );
}

export function EaseSettings() {
  const e = useEase();
  const deviceStill = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const changed = Object.keys(EASE_DEFAULTS).some((k) => e[k] !== EASE_DEFAULTS[k]);
  return (
    <section className="panel" id="ease">
      <div className="panel-h"><h2 className="h3">Easier to use</h2><span className="hint">Just for you, on this device</span></div>
      <div className="panel-b ease-grid">
        <div className="field">Text size
          <div className="ease-sizes" role="radiogroup" aria-label="Text size">
            {SIZE_LABELS.map(([k, l, aa]) => (
              <button key={k} type="button" role="radio" aria-checked={e.size === k} className={e.size === k ? 'on' : ''} onClick={() => setEase({ size: k })}>
                <span style={{ fontSize: SIZE_PREVIEW[k] }} aria-hidden="true">{aa}</span><small>{l}</small>
              </button>
            ))}
          </div>
        </div>
        <Toggle k="simple" e={e} icon="🌱" title="Simple mode" hint="Only the essentials: Home, My Day, my tasks, messages and notebooks. Hides insights, digests, timelines, estimates and other extras. Good for anyone new to apps like this." />
        <Toggle k="contrast" e={e} icon="◐" title="High contrast" hint="Darker text and stronger borders, easier to read in sunlight or with low vision." />
        <Toggle k="font" e={e} icon="🔤" title="Very readable font" hint="Letters that are hard to mix up (like I, l and 1). Helps with dyslexia and tired eyes." />
        <Toggle k="targets" e={e} icon="👆" title="Bigger buttons" hint="Larger buttons and boxes, easier to tap on a phone or click with a mouse." />
        <Toggle k="motion" e={e} icon="🧘" title="Less motion" hint={<>{'Turns off animations, confetti and moving effects.'}{deviceStill && !e.motion && <> <span className="ease-device-note">{'Your device is set to reduce motion, so Agram already keeps most things still.'}</span></>}</>} />
        <Toggle k="playful" e={e} title="Playful details" hint={e.simple ? "Playful details are hidden while Simple mode is on. Turn off Simple mode to see the Follings." : "Show the Follings, their speech balloons and Tivetti’s welcome-tour moves."} />
        <Toggle k="underline" e={e} icon="🔗" title="Underline links" hint="So links stand out without relying on colour." />
        <div className="ease-preview" aria-live="polite">
          <b>Preview:</b> Call the CA about the GST return before Friday. <a href="#ease" onClick={(ev) => ev.preventDefault()}>A link</a>
        </div>
        {changed && <div><button className="btn sm ghost" onClick={() => setEase(EASE_DEFAULTS)}>Back to the usual settings</button></div>}
        <span className="hint">Tip: keyboard users can press <kbd>Tab</kbd> to move, <kbd>Enter</kbd> to choose, <kbd>N</kbd> for a new task and <kbd>Ctrl K</kbd> to search. Screen readers (NVDA, Narrator, TalkBack, VoiceOver) are supported.</span>
      </div>
    </section>
  );
}
