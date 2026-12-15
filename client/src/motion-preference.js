// Agram's motion follows its own setting (Settings → Easier to use → Less motion), not the device's: animations
// run unless someone turns Less motion on. The styles get the same rule at build time
// (scripts/motion-setting-css.mjs); this file gives it to scripts that ask
// matchMedia('(prefers-reduced-motion: …)'), answering from the setting on <html> instead of the device.
//
// Browser tests are the one exception: an automated browser that emulates "reduce motion" still gets the still
// app, so existing checks keep their meaning. A test can opt into the real behaviour with
// window.__agramMotionFromSettingsOnly = true (set before the app loads).

const FEATURE = /\(\s*prefers-reduced-motion\s*(?::\s*(reduce|no-preference)\s*)?\)/i;
const native = typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia.bind(window) : null;

/** True for automated test browsers, where the device's reduce-motion setting still counts. */
export function deviceCounts() {
  try { return navigator.webdriver === true && window.__agramMotionFromSettingsOnly !== true; } catch { return false; }
}

/** Whether the device itself asks for less motion (shown as a note in Settings). */
export function deviceAsksForLessMotion() {
  try { return !!native?.('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
}

const still = () => document.documentElement.hasAttribute('data-reduce-motion');

function settingQuery(query) {
  const m = FEATURE.exec(query);
  if (!m || /,|\bor\b|\bnot\b|\bonly\b/i.test(query)) return null;
  const wantStill = (m[1] || 'reduce').toLowerCase() === 'reduce';
  const rest = query.split(/\s+and\s+/i).map((p) => p.trim()).filter((p) => p && !FEATURE.test(p)).join(' and ');
  const restList = rest ? native(rest) : null;
  const listeners = new Set();
  let last, watching = false, onchange = null;
  const list = {
    media: query,
    get matches() { return still() === wantStill && (restList ? restList.matches : true); },
    get onchange() { return onchange; },
    set onchange(fn) { onchange = fn; watch(); },
    addEventListener(type, fn) { if (type === 'change' && fn) { listeners.add(fn); watch(); } },
    removeEventListener(type, fn) { listeners.delete(fn); },
    addListener(fn) { if (fn) { listeners.add(fn); watch(); } },
    removeListener(fn) { listeners.delete(fn); },
    dispatchEvent() { return true; },
  };
  const notify = () => {
    const now = list.matches;
    if (now === last) return;
    last = now;
    const event = { matches: now, media: query, type: 'change' };
    for (const fn of [...listeners]) { try { fn.call(list, event); } catch (e) { setTimeout(() => { throw e; }); } }
    try { onchange?.call(list, event); } catch (e) { setTimeout(() => { throw e; }); }
  };
  // Only lists that someone listens to watch the setting
  function watch() {
    if (watching) return;
    watching = true;
    last = list.matches;
    new MutationObserver(notify).observe(document.documentElement, { attributes: true, attributeFilter: ['data-reduce-motion'] });
    restList?.addEventListener?.('change', notify);
  }
  return list;
}

export function installMotionPreference(onDeviceChange) {
  if (!native || window.__agramMotionPreference) return;
  window.__agramMotionPreference = true;
  window.matchMedia = (query) => (typeof query === 'string' && settingQuery(query)) || native(query);
  // In test browsers the device setting still counts, and can change during a test
  if (deviceCounts()) {
    try { native('(prefers-reduced-motion: reduce)').addEventListener('change', () => onDeviceChange?.()); } catch { /* older engines */ }
  }
}
