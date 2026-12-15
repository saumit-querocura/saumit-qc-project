// Switching light/dark or picking a new colour in Settings: the new look spreads out in a circle from the spot that
// was tapped, instead of the whole app snapping over at once. It uses the browser's View Transitions, so the old
// look stays on screen while the new one grows over it. "Less motion", browsers without View Transitions, background
// tabs and browser tests (unless a test sets window.__agramSectionMotion) switch at once, as before.
import { flushSync } from 'react-dom';
import { automated, prefersLessMotion } from './section-transition.js';

let lastPress = null;
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', (e) => { lastPress = { x: e.clientX, y: e.clientY, at: Date.now() }; }, { capture: true, passive: true });
}

/** Where the circle starts and how far it has to grow to cover the window. */
export function rippleGeometry(press, width, height, now = Date.now()) {
  const fresh = press && now - press.at < 1500 && press.x >= 0 && press.y >= 0 && press.x <= width && press.y <= height;
  const x = fresh ? press.x : width / 2;
  const y = fresh ? press.y : height / 2;
  const radius = Math.ceil(Math.hypot(Math.max(x, width - x), Math.max(y, height - y)));
  return { x: Math.round(x), y: Math.round(y), radius };
}

let running = null;

/** Run `apply` (a React state update that changes the theme or colour) with the spreading circle when it can. */
export function withThemeRipple(apply) {
  const root = typeof document !== 'undefined' ? document.documentElement : null;
  const animate = root && typeof document.startViewTransition === 'function' && !document.hidden && !prefersLessMotion()
    && !automated() && !root.hasAttribute('data-section-vt') && !running;
  if (!animate) { apply(); return; }
  const { x, y, radius } = rippleGeometry(lastPress, window.innerWidth, window.innerHeight);
  root.style.setProperty('--ripple-x', `${x}px`);
  root.style.setProperty('--ripple-y', `${y}px`);
  root.style.setProperty('--ripple-r', `${radius}px`);
  root.setAttribute('data-theme-ripple', '');
  const done = () => { running = null; root.removeAttribute('data-theme-ripple'); };
  let vt;
  try {
    vt = document.startViewTransition(async () => {
      flushSync(apply);
      await new Promise((r) => setTimeout(r, 0)); // let the effects that write data-theme / data-accent run
    });
  } catch {
    apply();
    done();
    return;
  }
  running = vt;
  vt.ready?.catch(() => {});
  vt.updateCallbackDone?.catch(() => {});
  Promise.resolve(vt.finished).catch(() => {}).finally(() => { if (running === vt) done(); });
}
