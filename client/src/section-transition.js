// Moving between sections (Home → Messages → Events…): the page you leave fades back while the next one rises in,
// sliding the way you moved down or up the menu (sideways on phones). It uses the browser's View Transitions, so
// the old page stays put until the new one has drawn, with no blank flash, and the sidebar doesn't move at all.
// Browsers without View Transitions, "Less motion" (Settings or the system) and background tabs switch at once,
// with the usual quick fade-in of the new page.
import { flushSync } from 'react-dom';

// The order of the sections in the menu, for the direction of the slide
const ORDER = ['home', 'myday', 'my', 'inbox', 'decisions', 'messages', 'shared', 'events', 'all', 'project', 'saved', 'delegated', 'person',
  'declined', 'archived', 'team', 'notebooks', 'files', 'digest', 'dashboard', 'achievements', 'workflows', 'integrations', 'search', 'plans', 'settings'];

// Same rule App uses to decide when the page underneath is a new one
const SAME_ACROSS_IDS = ['notebooks', 'messages', 'shared'];
export const sectionKey = (r) => (r ? `${r.view}|${SAME_ACROSS_IDS.includes(r.view) ? '' : r.id ?? ''}` : '');

export function prefersLessMotion() {
  try {
    return document.documentElement.hasAttribute('data-reduce-motion') || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch { return true; }
}

/** 'forward', 'back' or 'fade' (same place in the menu, or one that isn't in it). */
export function directionOf(prev, next) {
  const a = ORDER.indexOf(prev?.view), b = ORDER.indexOf(next?.view);
  if (a < 0 || b < 0 || a === b) return 'fade';
  return b > a ? 'forward' : 'back';
}

let pending = null; // the navigation whose page swap is still waiting to run
let running = null; // the view transition on screen

// While a newly opened screen is still loading its code, keep the old page up for a moment (never long)
function untilLoaded(limit = 450) {
  const busy = () => document.querySelector('#main-content .view-loading');
  if (!busy()) return Promise.resolve();
  return new Promise((done) => {
    const stop = () => { obs.disconnect(); clearTimeout(timer); done(); };
    const obs = new MutationObserver(() => { if (!busy()) stop(); });
    const timer = setTimeout(stop, limit);
    obs.observe(document.getElementById('main-content') || document.body, { childList: true, subtree: true });
  });
}

/**
 * Change the route with a section transition when it leads to a different page.
 * `apply` makes the change (a React state update); it always runs exactly once.
 */
// Browser tests drive the app faster than a person can: while a transition waits for its next frame the old page is
// still on screen, so a test could grab an element from the page it just left. They get the instant switch, unless a
// test turns transitions on to check them (window.__agramSectionMotion = true).
function automated() {
  try { return navigator.webdriver === true && window.__agramSectionMotion !== true; } catch { return false; }
}

export function goToSection(prev, next, apply) {
  const root = typeof document !== 'undefined' ? document.documentElement : null;
  const animate = root && typeof document.startViewTransition === 'function' && !document.hidden && !prefersLessMotion()
    && !automated() && sectionKey(prev) !== sectionKey(next);
  if (!animate) {
    pending = null;
    if (root && sectionKey(prev) !== sectionKey(next)) root.dataset.sectionNav = 'plain';
    apply();
    return;
  }
  const token = {};
  pending = token;
  root.dataset.sectionDir = directionOf(prev, next);
  root.dataset.sectionNav = 'vt'; // the new page skips its own fade-in: the transition does it
  root.setAttribute('data-section-vt', '');
  let vt;
  try {
    vt = document.startViewTransition(async () => {
      if (pending !== token) return; // a newer navigation took over
      pending = null;
      flushSync(apply);
      await untilLoaded();
    });
  } catch {
    if (pending === token) { pending = null; apply(); }
    root.removeAttribute('data-section-vt');
    return;
  }
  running = vt;
  vt.ready?.catch(() => {});
  vt.updateCallbackDone?.catch(() => {});
  Promise.resolve(vt.finished).catch(() => {}).finally(() => {
    if (running !== vt) return;
    running = null;
    root.removeAttribute('data-section-vt');
  });
}
