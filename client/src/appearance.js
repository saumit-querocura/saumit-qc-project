import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api, getServerUrl, getToken } from './api.js';

export const DEFAULT_THEME = 'light';
export const validTheme = mode => ['light', 'dark', 'system'].includes(mode);

function accountKey() {
  try {
    // Only a key for this device's cache; the server authenticates independently.
    const encoded = getToken()?.split('.')[1];
    if (!encoded) return null;
    const { sub } = JSON.parse(atob(encoded.replace(/-/g, '+').replace(/_/g, '/')));
    return /^[1-9]\d*$/.test(String(sub)) ? `qc.appearance.${getServerUrl()}.${sub}` : null;
  } catch { return null; }
}
function cached(key) {
  try {
    const item = JSON.parse(localStorage.getItem(key));
    if (validTheme(item?.mode)) return item;
  } catch { /* Storage may be unavailable. */ }
  return null;
}
function legacy() {
  try { const mode = localStorage.getItem('qc.theme'); return validTheme(mode) ? mode : null; }
  catch { return null; }
}
function put(key, item) {
  try { localStorage.setItem(key, JSON.stringify(item)); } catch { /* Keep the choice in this window. */ }
}

export function applyAppearance(mode, systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches) {
  const effective = mode === 'system' ? (systemDark ? 'dark' : 'light') : mode;
  document.documentElement.dataset.theme = effective;
}
export function applyInitialAppearance() {
  const key = accountKey();
  applyAppearance((key && cached(key)?.mode) || legacy() || DEFAULT_THEME);
}

export function useAppearance(authed) {
  const key = authed ? accountKey() : null;
  const initial = () => (key && cached(key)?.mode) || legacy() || DEFAULT_THEME;
  const [state, setState] = useState(() => ({ key, mode: initial() }));
  const theme = state.key === key ? state.mode : initial();
  const latest = useRef(null);
  const queue = useRef(Promise.resolve());

  const write = useCallback((item) => {
    if (!key) return;
    queue.current = queue.current.catch(() => {}).then(async () => {
      if (accountKey() !== key || latest.current !== item) return;
      try {
        await api('/me/appearance', { method:'PATCH', body:{ theme:item.mode }, retries:0 });
        if (accountKey() === key && latest.current === item) {
          latest.current = { mode:item.mode, pending:false };
          put(key, latest.current);
        }
      } catch { /* The local choice still works, and will sync when the app reconnects. */ }
    });
  }, [key]);

  useLayoutEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => applyAppearance(theme, mq.matches);
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);

  useEffect(() => {
    latest.current = null;
    if (!key) return;
    let live = true;
    const sync = async () => {
      const before = latest.current;
      const pending = before?.pending ? before : cached(key);
      if (pending?.pending) { latest.current = pending; write(pending); return; }
      try {
        const remote = await api('/me/appearance', { retries:0 });
        if (!live || accountKey() !== key || latest.current !== before) return;
        const oldChoice = legacy();
        if (validTheme(remote.theme)) {
          put(key, { mode:remote.theme, pending:false });
          setState({ key, mode:remote.theme });
        } else if (oldChoice) {
          const item = { mode:oldChoice, pending:true };
          latest.current = item;
          put(key, item);
          setState({ key, mode:oldChoice });
          write(item);
        }
        // Browser-wide legacy storage must not set a different account's preference later.
        try { if (oldChoice) localStorage.removeItem('qc.theme'); } catch { /* ignore */ }
      } catch { /* Old servers and offline clients keep the local choice. */ }
    };
    sync();
    window.addEventListener('online', sync);
    return () => { live = false; window.removeEventListener('online', sync); };
  }, [key, write]);

  const setTheme = useCallback(mode => {
    if (!key || !validTheme(mode)) return;
    const item = { mode, pending:true };
    latest.current = item;
    put(key, item);
    try { localStorage.removeItem('qc.theme'); } catch { /* ignore */ }
    setState({ key, mode });
    write(item);
  }, [key, write]);
  return [theme, setTheme];
}
