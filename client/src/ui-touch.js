// Two small touches that make the workspace feel alive under the pointer:
//  - Buttons answer a press with a soft ring of light that spreads from the spot that was pressed.
//  - Panels catch a faint glow in the theme's colour that follows the pointer across them.
//  - A page's top bar lifts off with a soft shadow once the page is scrolled.
// Both are drawn in CSS (ui-touch.css) from a few custom properties set here. "Less motion" turns the press ring off,
// high contrast and forced colours turn both off, and browser tests skip them unless a test sets
// window.__agramUiTouch = true (so a test that reads a button's or panel's style sees the plain one).
import { automated } from './section-transition.js';

const PRESSABLE = '.btn:not(:disabled), .icon-btn:not(:disabled), .icon-btn-dark:not(:disabled)';
const SPOT = '.workspace-shell .panel';

function enabled() {
  try {
    if (navigator.webdriver === true) return window.__agramUiTouch === true;
    return !automated();
  } catch { return false; }
}
const plain = () => {
  const root = document.documentElement;
  return root.hasAttribute('data-contrast') || window.matchMedia?.('(forced-colors: active)').matches;
};

/** The press point inside an element's box, as CSS lengths, and how far the ring has to grow to reach every corner. */
export function pressPoint(rect, clientX, clientY) {
  const inside = clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom;
  const x = inside ? clientX - rect.left : rect.width / 2;
  const y = inside ? clientY - rect.top : rect.height / 2;
  const reach = Math.ceil(Math.hypot(Math.max(x, rect.width - x), Math.max(y, rect.height - y)));
  return { x: Math.round(x), y: Math.round(y), reach };
}

function onPress(e) {
  if (e.button !== 0 || !enabled() || plain() || document.documentElement.hasAttribute('data-reduce-motion')) return;
  const btn = e.target?.closest?.(PRESSABLE);
  if (!btn || btn.closest('.auth')) return;
  const { x, y, reach } = pressPoint(btn.getBoundingClientRect(), e.clientX, e.clientY);
  btn.style.setProperty('--press-x', `${x}px`);
  btn.style.setProperty('--press-y', `${y}px`);
  btn.style.setProperty('--press-reach', `${reach}px`);
  if (getComputedStyle(btn).position === 'static') btn.setAttribute('data-press-anchor', '');
  // Restart the ring if the same button is pressed again quickly
  btn.removeAttribute('data-press');
  void btn.offsetWidth;
  btn.setAttribute('data-press', '');
  clearTimeout(btn.__pressTimer);
  btn.__pressTimer = setTimeout(() => { btn.removeAttribute('data-press'); btn.removeAttribute('data-press-anchor'); }, 650);
}

let spotPanel = null;
let saved = null; // the panel's own inline background, put back when the pointer leaves
let frame = 0;
let lastMove = null;
const GLOW = 'radial-gradient(360px circle at var(--spot-x, 50%) var(--spot-y, 50%), var(--spot-glow), transparent 72%)';

function clearSpot() {
  if (spotPanel) {
    spotPanel.removeAttribute('data-spot');
    for (const [k, v] of Object.entries(saved || {})) spotPanel.style[k] = v;
  }
  spotPanel = null;
  saved = null;
}
// The glow goes on top of whatever background the panel already draws, as one more layer
function startSpot(panel) {
  const cs = getComputedStyle(panel);
  if (cs.animationName !== 'none' || /url\(/.test(cs.backgroundImage)) { panel.setAttribute('data-spot-skip', ''); return false; }
  saved = { backgroundImage: panel.style.backgroundImage, backgroundSize: panel.style.backgroundSize,
    backgroundPosition: panel.style.backgroundPosition, backgroundRepeat: panel.style.backgroundRepeat };
  const own = cs.backgroundImage;
  if (own === 'none') {
    panel.style.backgroundImage = GLOW;
    panel.style.backgroundRepeat = 'no-repeat';
  } else {
    panel.style.backgroundImage = `${GLOW}, ${own}`;
    panel.style.backgroundSize = `auto, ${cs.backgroundSize}`;
    panel.style.backgroundPosition = `0 0, ${cs.backgroundPosition}`;
    panel.style.backgroundRepeat = `no-repeat, ${cs.backgroundRepeat}`;
  }
  spotPanel = panel;
  return true;
}
function placeSpot() {
  frame = 0;
  const e = lastMove;
  if (!e || !enabled() || plain()) { clearSpot(); return; }
  const panel = e.target?.closest?.(SPOT);
  if (panel !== spotPanel) {
    clearSpot();
    if (!panel || panel.hasAttribute('data-spot-skip') || !startSpot(panel)) return;
  }
  const r = panel.getBoundingClientRect();
  panel.style.setProperty('--spot-x', `${Math.round(e.clientX - r.left)}px`);
  panel.style.setProperty('--spot-y', `${Math.round(e.clientY - r.top)}px`);
  panel.setAttribute('data-spot', '');
}
function onMove(e) {
  if (e.pointerType && e.pointerType !== 'mouse') return;
  lastMove = e;
  if (!frame) frame = requestAnimationFrame(placeSpot);
}

// Once a page is scrolled, its top bar lifts off the content with a soft shadow
let scrollFrame = 0;
function onScroll(e) {
  const page = e.target;
  if (!(page instanceof Element) || !page.matches('.workspace-shell .main .view-enter > .content') || scrollFrame) return;
  scrollFrame = requestAnimationFrame(() => {
    scrollFrame = 0;
    page.toggleAttribute('data-scrolled', enabled() && page.scrollTop > 4);
  });
}

export function installUiTouch() {
  if (typeof window === 'undefined' || window.__agramUiTouchInstalled) return;
  window.__agramUiTouchInstalled = true;
  window.addEventListener('pointerdown', onPress, { capture: true, passive: true });
  document.addEventListener('scroll', onScroll, { capture: true, passive: true });
  if (window.matchMedia?.('(hover: hover) and (pointer: fine)').matches) {
    window.addEventListener('pointermove', onMove, { passive: true });
    document.addEventListener('pointerleave', () => { lastMove = null; clearSpot(); });
  }
}
