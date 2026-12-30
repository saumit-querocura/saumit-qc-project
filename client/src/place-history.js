// Keeps the address bar, Back and Forward in step with the screen that is open (see places.js for the addresses).
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { placeHash, readPlace } from './places.js';

const KEY = 'qc.link'; // where to go once signed in (Google's sign-in leaves the page and comes back without the #)
const stateNow = () => { try { return history.state?.agram || null; } catch { return null; } };
const write = (how, hash, state) => {
  // "/" can be the public website, so a reload there wouldn't come back to the app
  const page = /^https?:$/.test(location.protocol) && location.pathname === '/' ? '/app' : location.pathname;
  try { history[how](({ agram: state }), '', page + location.search + hash); } catch { /* the browser limits how often */ }
};

/** The place in the address when the app was opened (or before signing in on this tab). */
export function openingPlace() {
  if (typeof location === 'undefined') return null;
  const here = readPlace(location.hash);
  try {
    if (here) sessionStorage.setItem(KEY, location.hash);
    return here || readPlace(sessionStorage.getItem(KEY));
  } catch { return here; }
}
export const forgetOpeningPlace = () => { try { sessionStorage.removeItem(KEY); } catch { /* ignore */ } };

/** Signed out by choice: the next person on this device doesn't start on this one's screen. */
export const clearPlace = () => {
  forgetOpeningPlace();
  try { if (location.hash) history.replaceState(null, '', location.pathname + location.search); } catch { /* ignore */ }
};

const visible = (el) => !!el && el.getClientRects().length > 0;
/** Something open on top of the page (a form, the palette, focus mode): Back closes that first. */
const onTop = () => [...document.querySelectorAll('[data-agram-modal], [role="dialog"][aria-modal="true"]:not(.drawer)')].filter(visible).at(-1) || null;

/**
 * ready: the workspace is on screen. how: a ref holding 'replace' or 'back' for the change being made.
 * onPlace(place): Back, Forward, or an address typed into the bar.
 */
export function usePlaceHistory({ ready, teamId, route, taskId, reconcile, how, onPlace }) {
  const latest = useRef({});
  latest.current = { ready, teamId, route, taskId, onPlace };
  const leaving = useRef(false); // our own history.back()/go() is on its way
  const after = useRef(null);
  const latestIndex = useRef(0); // which history entry is on screen

  const sync = useCallback(() => {
    const now = latest.current;
    if (!now.ready || leaving.current) return;
    const hash = placeHash(now.teamId, now.route, now.taskId);
    const mode = how.current;
    how.current = null;
    if (!hash || hash === location.hash) {
      if (hash && !stateNow()) write('replaceState', hash, { i: 0, prev: null });
      return;
    }
    const state = stateNow();
    const from = readPlace(location.hash);
    if (!from || !state) { write('replaceState', hash, { i: state?.i || 0, prev: state?.prev || null }); return; }
    // Closing a task is the same as going back to the page under it
    const closing = from.task && !now.taskId && hash === placeHash(from.team, from.route);
    if ((mode === 'back' || closing) && state.prev === hash) {
      leaving.current = true;
      history.back();
      return;
    }
    if (mode === 'replace' || closing) write('replaceState', hash, state);
    else write('pushState', hash, { i: state.i + 1, prev: location.hash });
  }, [how]);

  useLayoutEffect(sync, [sync, ready, teamId, route, taskId, reconcile]);

  useEffect(() => {
    const onPop = () => {
      if (leaving.current) {
        leaving.current = false;
        latestIndex.current = stateNow()?.i ?? 0;
        const next = after.current; after.current = null;
        if (next) next(); else sync(); // something else may have been opened meanwhile
        return;
      }
      if (!latest.current.ready) return;
      const place = readPlace(location.hash);
      if (!place) { sync(); return; }
      const state = stateNow();
      const step = state ? state.i - latestIndex.current : 0;
      const top = step < 0 && onTop();
      if (top) {
        // Return to where we were, then close what was on top, the way Escape does (it may ask about unsaved work)
        leaving.current = true;
        after.current = () => {
          const el = top.contains(document.activeElement) ? document.activeElement : top;
          el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        };
        history.go(-step);
        return;
      }
      if (!state) write('replaceState', location.hash, { i: latestIndex.current + 1, prev: null }); // typed or pasted
      latestIndex.current = stateNow()?.i ?? 0;
      latest.current.onPlace(place);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [sync]);

  useEffect(() => { if (!leaving.current) latestIndex.current = stateNow()?.i ?? latestIndex.current; });
}
