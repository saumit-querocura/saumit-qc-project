// "Easier to use" (Settings): bigger text, high contrast, less motion, a very readable font, bigger buttons,
// underlined links and simple mode. Saved per person on this device and applied before the app draws.
const KEY = 'qc.ease';
export const EASE_DEFAULTS = { size: 'normal', contrast: false, motion: false, font: false, targets: false, underline: false, simple: false, playful: true };
export const SIZES = { normal: 1, large: 1.15, xl: 1.3, xxl: 1.5 };
export function getEase() {
  try { return { ...EASE_DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { ...EASE_DEFAULTS }; }
}
export function applyEase(e = getEase()) {
  const r = document.documentElement;
  r.style.setProperty('--fs', String(SIZES[e.size] || 1));
  r.toggleAttribute('data-contrast', !!e.contrast);
  r.toggleAttribute('data-reduce-motion', !!e.motion);
  r.toggleAttribute('data-readable', !!e.font);
  r.toggleAttribute('data-big-targets', !!e.targets);
  r.toggleAttribute('data-underline', !!e.underline);
  r.toggleAttribute('data-simple', !!e.simple);
  r.toggleAttribute('data-no-playful', e.playful === false);
}
export function setEase(patch) {
  const next = { ...getEase(), ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* private window */ }
  applyEase(next);
  window.dispatchEvent(new CustomEvent('qc:ease', { detail: next }));
  return next;
}
