// Automatic updates from GitHub Releases (electron-updater).
// Checks at start-up and every 4 hours, downloads in the background, and installs on the next
// restart, or by itself when nobody is using X-factor (window hidden or the PC idle for 30 min).
const { app, BrowserWindow, powerMonitor } = require('electron');

const CHECK_EVERY = 4 * 3600e3;
const IDLE_INSTALL_AFTER_S = 30 * 60;

let autoUpdater = null;
let state = { state: 'idle', version: app.getVersion() };
let readyAt = 0;

const broadcast = () => BrowserWindow.getAllWindows().forEach((w) => w.webContents.send('update:status', state));
const set = (patch) => { state = { ...state, ...patch }; broadcast(); };

function supported() {
  // MSIX installs are updated by Windows/App Installer, and dev runs have nothing to update.
  return app.isPackaged && !process.windowsStore && process.platform === 'win32';
}

function init() {
  if (!supported()) { state = { ...state, state: process.windowsStore ? 'store' : 'unsupported' }; return; }
  ({ autoUpdater } = require('electron-updater'));
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowDowngrade = false;
  autoUpdater.on('checking-for-update', () => set({ state: 'checking', error: null }));
  autoUpdater.on('update-not-available', () => set({ state: 'up-to-date', checkedAt: new Date().toISOString() }));
  autoUpdater.on('update-available', (info) => set({ state: 'downloading', next: info.version, percent: 0 }));
  autoUpdater.on('download-progress', (p) => set({ state: 'downloading', percent: Math.round(p.percent) }));
  autoUpdater.on('update-downloaded', (info) => { readyAt = Date.now(); set({ state: 'ready', next: info.version, notes: typeof info.releaseNotes === 'string' ? info.releaseNotes.replace(/<[^>]+>/g, '').slice(0, 400) : null }); });
  autoUpdater.on('error', (e) => set({ state: 'error', error: friendly(e) }));

  setTimeout(check, 15e3);
  setInterval(check, CHECK_EVERY);
  // Install quietly when the update is ready and nobody is using the app.
  setInterval(() => {
    if (state.state !== 'ready' || Date.now() - readyAt < 60e3) return;
    const windows = BrowserWindow.getAllWindows();
    const hidden = windows.every((w) => !w.isVisible());
    const idle = powerMonitor.getSystemIdleTime() >= IDLE_INSTALL_AFTER_S;
    if (hidden || idle) install(true);
  }, 10 * 60e3);
}

function friendly(e) {
  const m = String(e?.message || e);
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|net::/i.test(m)) return 'No internet connection; will try again later.';
  if (/404|Cannot find latest/i.test(m)) return 'No published release found yet.';
  if (/not signed by the application owner|publisherNames/i.test(m)) return 'An update is available, but automatic updates are not turned on for this PC yet. Use “Turn on automatic updates” below.';
  return m.split('\n')[0].slice(0, 200);
}

function check() {
  if (!autoUpdater || state.state === 'downloading' || state.state === 'ready') return Promise.resolve(state);
  return autoUpdater.checkForUpdates().then(() => state).catch((e) => { set({ state: 'error', error: friendly(e) }); return state; });
}

function install(silent = false) {
  if (!autoUpdater || state.state !== 'ready') return false;
  // isSilent: no installer UI; isForceRunAfter: reopen X-factor afterwards.
  setImmediate(() => autoUpdater.quitAndInstall(silent, true));
  return true;
}

module.exports = { init, check, install, getState: () => state };
