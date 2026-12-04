// Install counting is opt-in and only sent to the official Agram service, never a chosen team host.
import { useEffect } from 'react';
import { api, desktop, getServerUrl } from './api.js';

export const STATS_ORIGIN = 'https://agram.querocura.com';
const OPT_IN = 'qc.windowsStatsOptIn';
const CHANGE = 'qc:windows-stats-preference';
const reportKey = 'qc.windowsStatsLastReport';

export function getWindowsStatsPreference() {
  try { return localStorage.getItem(OPT_IN) === 'on'; } catch { return false; }
}

export function setWindowsStatsPreference(on) {
  try { localStorage.setItem(OPT_IN, on ? 'on' : 'off'); window.dispatchEvent(new Event(CHANGE)); return true; }
  catch { return false; }
}

export function isOfficialWindows() {
  return desktop?.platform === 'win32' && typeof desktop.installationStats === 'function' && getServerUrl() === STATS_ORIGIN;
}

export function useWindowsStats(authed) {
  useEffect(() => {
    if (!authed || !isOfficialWindows()) return undefined;
    let stopped = false, pending = false;
    const enabled = () => !stopped && getWindowsStatsPreference() && isOfficialWindows() &&
      navigator.doNotTrack !== '1' && navigator.globalPrivacyControl !== true;
    const send = async () => {
      if (pending || !enabled()) return;
      const day = new Date().toISOString().slice(0, 10);
      try { if (localStorage.getItem(reportKey) === day) return; } catch { return; }
      pending = true;
      try {
        const caps = await api('/product-stats/access', { retries:0 });
        if (caps.windows_origin !== STATS_ORIGIN || !enabled()) return;
        const install = await desktop.installationStats();
        if (!install || !enabled()) return;
        await api('/product-stats/windows', { method:'POST', body:install, retries:0 });
        localStorage.setItem(reportKey,day);
      } catch { /* analytics must never interrupt app use */ }
      finally { pending = false; }
    };
    send();
    const interval = setInterval(send, 60 * 60e3);
    window.addEventListener(CHANGE,send);
    window.addEventListener('online',send);
    return () => { stopped = true; clearInterval(interval); window.removeEventListener(CHANGE,send); window.removeEventListener('online',send); };
  }, [authed]);
}
