const { app, BrowserWindow, Menu, Notification, Tray, dialog, ipcMain, nativeImage, shell, session, desktopCapturer } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { installationStats } = require('./installation-stats.js');
const host = require('./host.js');
const updater = require('./updater.js');
const trust = require('./trust.js');
const { createAlarmWindowController } = require('./alarm-window.js');
const alarmWindow = createAlarmWindowController();
const { createChatNotifications } = require('./chat-notifications.js');

const APP_ID = 'com.querocura.xfactor';
const MAC = process.platform === 'darwin';
const PACKAGE_SMOKE = MAC && process.argv.includes('--agram-package-smoke');
const NAME = 'Agram';
let win = null;
let tray = null;
let quitting = false;

// Renamed from X-factor to Agram: keep using the existing data folder (it holds the sign-in, settings and,
// on the host computer, the team's database), so nothing seems to disappear after the update.
{
  const fs = require('node:fs');
  const old = path.join(app.getPath('appData'), 'X-factor');
  if (fs.existsSync(old)) app.setPath('userData', old);
}

// Calls: the other person's voice plays as soon as it arrives (no extra click needed)
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
if (PACKAGE_SMOKE) app.setPath('userData', require('node:fs').mkdtempSync(path.join(app.getPath('temp'), 'agram-smoke-')));

// Only one Agram may run. A second launch (e.g. clicking the Start menu icon while Agram is in
// the tray) just brings the running window forward and exits without starting anything.
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => showWindow());
}

// Never show a raw crash box: log the problem and keep the app running.
const fsLog = require('node:fs');
function logError(where, e) {
  const line = `[${new Date().toISOString()}] ${where}: ${e?.stack || e}\n`;
  console.error(line);
  try { fsLog.appendFileSync(path.join(app.getPath('userData'), 'xfactor.log'), line); } catch { /* ignore */ }
}
process.on('uncaughtException', (e) => logError('uncaught', e));
process.on('unhandledRejection', (e) => logError('unhandled rejection', e));

// Windows toast notifications need an AppUserModelID. Inside an MSIX package Windows assigns one
// from the package identity, and overriding it stops toasts from appearing, so only set it otherwise.
if (process.platform === 'win32' && !process.windowsStore) app.setAppUserModelId(APP_ID);

// First run outside MSIX: start with Windows by default so notifications always arrive.
// (MSIX builds get the same through the package's StartupTask; people can turn it off in Windows Settings.)
function ensureDefaultAutoStart() {
  if (process.platform !== 'win32' || process.windowsStore || !app.isPackaged) return;
  // Renamed from X-factor.exe to Agram.exe: move "start with Windows" over to the new program file (once)
  try {
    const fs = require('node:fs');
    const moved = path.join(app.getPath('userData'), '.renamed-agram');
    if (!fs.existsSync(moved)) {
      const st = app.getLoginItemSettings({ args: ['--hidden'] });
      const old = (st.launchItems || []).find((i) => /x-factor\.exe$/i.test(i.path || ''))
        || (app.getLoginItemSettings({ path: path.join(path.dirname(process.execPath), 'X-factor.exe'), args: ['--hidden'] }).openAtLogin ? { enabled: true } : null);
      if (old) app.setLoginItemSettings({ openAtLogin: true, path: process.execPath, args: ['--hidden'], enabled: old.enabled !== false });
      fs.writeFileSync(moved, '1');
    }
  } catch (e) { logError('autostart rename', e); }
  const flag = path.join(app.getPath('userData'), '.autostart-initialised');
  if (require('node:fs').existsSync(flag)) return;
  app.setLoginItemSettings({ openAtLogin: true, args: ['--hidden'], enabled: true });
  require('node:fs').writeFileSync(flag, '1');
}
const startHidden = process.argv.includes('--hidden');

const asset = (f) => path.join(__dirname, 'assets', f);

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 980,
    minHeight: 640,
    title: NAME,
    backgroundColor: '#f6f5f1',
    icon: asset('icon.png'),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // Keep timers running while hidden in the tray, so calls ring and notifications arrive instantly
      backgroundThrottling: false,
    },
  });
  win.webContents.on('render-process-gone', () => { alarmWindow.exit(win); chatNotifications.reset(null); });
  win.webContents.on('did-start-navigation', (details, _url, inPlace, mainFrame) => {
    if ((details.isMainFrame ?? mainFrame) && !(details.isSameDocument ?? inPlace)) {
      alarmWindow.exit(win);
      chatNotifications.reset(null);
    }
  });
  const rendererReady = win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => { if (!startHidden && !PACKAGE_SMOKE) win.show(); });

  // Open external links in the user's browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, previousUrl) => {
    const url = e.url ?? previousUrl ?? '';
    if (url.startsWith('file:')) return;
    e.preventDefault();
    if (/^https?:/.test(url)) shell.openExternal(url);
  });

  // Closing the window keeps the app in the tray so notifications keep arriving.
  win.on('close', (e) => {
    if (quitting) return;
    e.preventDefault();
    if (alarmWindow.active(win)) {
      // Treat the normal window close shortcut like dismiss; never trap people in the alarm.
      alarmWindow.exit(win);
      win.webContents.send('alarm:dismiss');
      return;
    }
    win.hide();
    if (MAC) return; // The Dock and the menu bar already give macOS users an obvious way back.
    // First time only: explain that Agram keeps running so messages and calls still reach you
    const flag = path.join(app.getPath('userData'), '.tray-hint-shown');
    const fs = require('node:fs');
    if (!fs.existsSync(flag) && Notification.isSupported()) {
      fs.writeFileSync(flag, '1');
      new Notification({ title: `${NAME} is still running`, body: 'It stays in the system tray so messages and calls still reach you. To close it completely, right-click the tray icon and choose Quit.', icon: asset('icon.png') }).show();
    }
  });
  return rendererReady;
}

function showWindow() {
  if (!win) return createWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function createTray() {
  tray = new Tray(nativeImage.createFromPath(asset('tray.png')));
  tray.setToolTip(NAME);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: `Open ${NAME}`, click: showWindow },
    { label: 'New task', click: () => { showWindow(); win.webContents.send('new-task'); } },
    { type: 'separator' },
    { label: 'Quit', click: async () => {
      const r = await dialog.showMessageBox({ type: 'question', buttons: ['Keep running', 'Quit anyway'], defaultId: 0, cancelId: 0, title: NAME,
        message: `Quit ${NAME}?`, detail: "While it's closed, calls won't ring and new messages won't pop up on this computer. Closing the window keeps it running in the tray instead." });
      if (r.response === 1) { quitting = true; app.quit(); }
    } },
  ]));
  tray.on('click', showWindow);
}

ipcMain.handle('app:version', () => app.getVersion());
ipcMain.handle('app:installation-stats', (event) => {
  if (event.sender !== win?.webContents || event.senderFrame !== win.webContents.mainFrame) return null;
  return installationStats(app, process.platform);
});
// Windows matches the startup entry by program AND arguments, so reading it must use the same '--hidden'
// argument it was written with (otherwise it always reads as "off" and the checkbox can't stay ticked).
const LOGIN_ARGS = ['--hidden'];
function autoStartState() {
  if (process.windowsStore) return { managedByWindows: true, enabled: true };
  const st = app.getLoginItemSettings({ args: LOGIN_ARGS });
  // Registered, but switched off in Windows Settings > Apps > Startup (or Task Manager)
  const blocked = process.platform === 'win32' && st.openAtLogin && st.executableWillLaunchAtLogin === false;
  return { managedByWindows: false, enabled: !!st.openAtLogin, blockedByWindows: blocked, supported: app.isPackaged };
}
ipcMain.handle('autostart:get', () => autoStartState());
ipcMain.handle('autostart:set', (_e, enabled) => {
  if (process.windowsStore) { shell.openExternal('ms-settings:startupapps'); return autoStartState(); }
  app.setLoginItemSettings({ openAtLogin: !!enabled, args: LOGIN_ARGS, enabled: !!enabled });
  return autoStartState();
});
ipcMain.handle('autostart:windows-settings', () => shell.openExternal('ms-settings:startupapps'));
ipcMain.handle('notify:supported', () => Notification.isSupported());
// Microsoft Store installs connect to Agram cloud; hosting a team server on the PC is for the direct-download app.
const STORE = process.windowsStore === true;
ipcMain.handle('host:status', () => (STORE ? { enabled: false, running: false, store: true } : host.status()));
ipcMain.handle('host:enable', async () => { if (STORE) throw new Error('Hosting is not available in the Microsoft Store app'); host.writeConfig({ host: true }); return host.startHost(); });
ipcMain.handle('host:disable', async () => {
  host.writeConfig({ host: false });
  await host.stopHost();
  return host.status();
});
ipcMain.handle('discover', () => host.discover());
ipcMain.handle('app:relaunch', () => { quitting = true; app.relaunch(); app.quit(); });
ipcMain.handle('dialog:folder', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Choose a folder for backup copies', properties: ['openDirectory', 'createDirectory'] });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle('update:status', () => updater.getState());
ipcMain.handle('update:check', () => updater.check());
ipcMain.handle('update:install', () => updater.install(false));
ipcMain.handle('trust:status', () => trust.status());
ipcMain.handle('trust:install', async (_e, mode) => { const r = await trust.install(mode === 'machine' ? 'machine' : 'user'); if (r.trusted) updater.check(); return r; });

// Only the app's own trusted renderer may request the reminder surface.
ipcMain.on('alarm:show', (e) => {
  if (!win || win.isDestroyed() || e.sender !== win.webContents) return;
  alarmWindow.enter(win);
});
ipcMain.on('alarm:quiet', (e) => {
  if (win && !win.isDestroyed() && e.sender === win.webContents) alarmWindow.exit(win);
});

const chatNotifications = createChatNotifications({
  Notification, icon:asset('icon.png'), focus:showWindow,
  deliver: (data) => {
    if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return false;
    win.webContents.send('chat-toast:action', data);
    return true;
  },
});
function fromChatRenderer(event) {
  if (process.platform !== 'win32' || !win || win.isDestroyed() ||
      event.sender !== win.webContents || !event.senderFrame || event.senderFrame !== win.webContents.mainFrame) return false;
  try {
    const frameUrl = new URL(event.senderFrame.url);
    frameUrl.search = '';
    frameUrl.hash = '';
    return frameUrl.href === pathToFileURL(path.join(__dirname,'renderer','index.html')).href;
  } catch { return false; }
}
ipcMain.on('chat-toast:session', (event, scope) => { if (fromChatRenderer(event)) chatNotifications.reset(scope); });
ipcMain.on('chat-toast:show', (event, message) => { if (fromChatRenderer(event)) chatNotifications.show(message); });
ipcMain.on('chat-toast:finish', (event, result) => { if (fromChatRenderer(event)) chatNotifications.finish(result); });

ipcMain.on('notify', (_e, { title, body, taskId, view, urgent }) => {
  // An incoming call brings the window up (without stealing the keyboard) so the answer buttons are visible
  if (urgent && win) { if (win.isMinimized()) win.restore(); if (!win.isVisible()) win.showInactive(); win.flashFrame(true); }
  if (!Notification.isSupported()) return;
  const n = new Notification({ title: title || NAME, body: body || '', icon: asset('icon.png'), timeoutType: urgent ? 'never' : 'default' });
  n.on('click', () => {
    showWindow();
    if (taskId) win.webContents.send('open-task', taskId);
    else if (view) win.webContents.send('open-view', view);
  });
  n.show();
  if (win && !win.isFocused()) win.flashFrame(true);
});

ipcMain.on('badge', (_e, count) => {
  if (!win) return;
  win.setTitle(count > 0 ? `${NAME} (${count})` : NAME);
  if (process.platform === 'win32') {
    win.setOverlayIcon(count > 0 ? nativeImage.createFromPath(asset('badge.png')) : null, count > 0 ? `${count} unread` : '');
  } else if (app.setBadgeCount) {
    app.setBadgeCount(count);
  }
  tray?.setToolTip(count > 0 ? `${NAME}: ${count} unread` : NAME);
});

app.whenReady().then(async () => {
  if (!gotLock) return;
  Menu.setApplicationMenu(MAC ? Menu.buildFromTemplate([
    { role: 'appMenu' }, { role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' },
  ]) : null);
  // Calls: microphone, camera and screen sharing. Only the app's own pages run in this window.
  const ALLOWED = ['media', 'notifications', 'clipboard-sanitized-write', 'display-capture', 'fullscreen'];
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(ALLOWED.includes(permission)));
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => ALLOWED.includes(permission));
  session.defaultSession.setDisplayMediaRequestHandler((_req, cb) => {
    desktopCapturer.getSources({ types: ['screen'] }).then((s) => cb(s[0] ? { video: s[0] } : {})).catch(() => cb({}));
  }, { useSystemPicker: true });
  if (PACKAGE_SMOKE) {
    try {
      await createWindow();
      for (let attempt = 0; attempt < 40; attempt++) {
        const ready = await win.webContents.executeJavaScript(
          "window.qcDesktop?.platform === 'darwin' && !!document.querySelector('main.auth img.auth-logo')?.naturalWidth && !!document.querySelector('form.auth-card')",
        );
        if (ready) {
          console.log(`AGRAM_MAC_SMOKE_OK ${process.arch} ${app.getVersion()}`);
          app.exit(0);
          return;
        }
        await new Promise(resolve => setTimeout(resolve, 250));
      }
      throw new Error('Packaged Mac sign-in page did not render');
    } catch (error) { console.error(error.message); app.exit(1); return; }
  }
  ensureDefaultAutoStart();
  // Host mode: start the team server before the window loads so the UI connects straight away.
  if (!STORE && host.readConfig().host) {
    try { await host.startHost(); } catch (e) { logError('team server', e); }
  }
  createWindow();
  createTray();
  updater.init();
  app.on('activate', showWindow);
});

app.on('before-quit', async (e) => {
  quitting = true;
  if (!gotLock) return;
  if (host.status().running && !app.__hostStopped) {
    e.preventDefault();
    app.__hostStopped = true;
    try { await host.stopHost(); } finally { app.quit(); }
  }
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
