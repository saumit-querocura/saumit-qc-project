import { lazy, Suspense, useEffect, useState } from 'react';
import './assistant.css';

// The assistant itself (speech engine, brain, panel) loads only when someone uses it: voice turned on,
// or the header button pressed. Until then it costs nothing on page load.
const Assistant = lazy(() => import('./Assistant.jsx'));
const voiceOn = () => { try { return JSON.parse(localStorage.getItem('qc.assistant') || '{}').voice === true; } catch { return false; } };

export function AssistantHost() {
  const [mounted, setMounted] = useState(voiceOn);
  const [startOpen, setStartOpen] = useState(false);
  useEffect(() => {
    if (mounted) return undefined;
    const first = () => { setStartOpen(true); setMounted(true); };
    const key = (e) => { if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'a') { e.preventDefault(); first(); } };
    window.addEventListener('agram:assistant', first);
    window.addEventListener('keydown', key);
    return () => { window.removeEventListener('agram:assistant', first); window.removeEventListener('keydown', key); };
  }, [mounted]);
  return mounted ? <Suspense fallback={null}><Assistant startOpen={startOpen} /></Suspense> : null;
}

/** The assistant's button in the header: opens the panel; the ring turns while Agram is listening. */
export function AssistantButton({ className = '' }) {
  const [s, setS] = useState({ state: 'off', open: false, voice: false });
  useEffect(() => {
    const on = (e) => setS(e.detail);
    window.addEventListener('agram:assistant-state', on);
    return () => window.removeEventListener('agram:assistant-state', on);
  }, []);
  return <button type="button" className={`agram-orb ${className}`} data-state={s.voice ? s.state : 'off'} aria-expanded={s.open}
    onClick={() => window.dispatchEvent(new Event('agram:assistant'))}
    aria-label={s.open ? 'Close the Agram assistant' : 'Agram assistant'} title={s.voice ? 'Agram assistant: say “Hey Agram” (Ctrl+Shift+A)' : 'Agram assistant (Ctrl+Shift+A)'}>
    <span className="agram-orb-core" aria-hidden="true" />
    {s.voice && <span className="agram-orb-dot" aria-hidden="true" />}
  </button>;
}
