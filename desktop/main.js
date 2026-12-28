const { app, BrowserWindow, Menu, Notification, Tray, dialog, ipcMain, nativeImage, nativeTheme, shell, session, desktopCapturer } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { installationStats } = require('./installation-stats.js');
const updater = require('./updater.js');
const trust = require('./trust.js');
const { createAlarmWindowController } = require('./alarm-window.js');
const alarmWindow = createAlarmWindowController();
const { createChatNotifications } = require('./chat-notifications.js');

const APP_ID = 'com.querocura.xfactor';
const MAC = process.platform === 'darwin';
// The build starts the finished program once with this switch, to be sure it opens before anyone gets it
const PACKAGE_SMOKE = process.argv.includes('--agram-package-smoke');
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
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0e0c13' : '#f3eee4', // the app's own desk colour, so opening never flashes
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
  win.webContents.on('will-attach-webview', (e) => e.preventDefault());
  win.webContents.on('will-navigate', (e, previousUrl) => {
    const url = e.url ?? previousUrl ?? '';
    if (ownPage(url)) return; // reloading Agram itself; no other file on the computer opens in here
    e.preventDefault();
    if (/^https?:/.test(url)) shell.openExternal(url);
  });

  // The Back and Forward buttons on a mouse
  win.on('app-command', (e, command) => {
    const pages = win.webContents.navigationHistory;
    if (command === 'browser-backward' && pages.canGoBack()) { e.preventDefault(); pages.goBack(); }
    if (command === 'browser-forward' && pages.canGoForward()) { e.preventDefault(); pages.goForward(); }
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

// Only Agram's own page, in its own window and not in a frame inside it, may ask the computer for anything.
const PAGE = pathToFileURL(path.join(__dirname, 'renderer', 'index.html')).href;
function ownPage(address) {
  try { const u = new URL(address); u.search = ''; u.hash = ''; return u.href === PAGE; } catch { return false; }
}
function fromApp(event) {
  return !!win && !win.isDestroyed() && event.sender === win.webContents && !!event.senderFrame
    && event.senderFrame === win.webContents.mainFrame && ownPage(event.senderFrame.url);
}
function handle(channel, fn) {
  ipcMain.handle(channel, (event, ...args) => { if (!fromApp(event)) throw new Error('Not allowed'); return fn(event, ...args); });
}
function on(channel, fn) {
  ipcMain.on(channel, (event, ...args) => { if (fromApp(event)) fn(event, ...args); });
}

handle('app:version', () => app.getVersion());
handle('app:installation-stats', () => installationStats(app, process.platform));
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
handle('autostart:get', () => autoStartState());
handle('autostart:set', (_e, enabled) => {
  if (process.windowsStore) { shell.openExternal('ms-settings:startupapps'); return autoStartState(); }
  app.setLoginItemSettings({ openAtLogin: !!enabled, args: LOGIN_ARGS, enabled: !!enabled });
  return autoStartState();
});
handle('autostart:windows-settings', () => shell.openExternal('ms-settings:startupapps'));
handle('notify:supported', () => Notification.isSupported());
// Every Agram app connects to the Agram cloud server. Computers no longer host a team themselves; a computer that
// used to host keeps its old data folder untouched and simply connects to the cloud like everyone else.
handle('app:relaunch', () => { quitting = true; app.relaunch(); app.quit(); });
handle('dialog:folder', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Choose a folder for backup copies', properties: ['openDirectory', 'createDirectory'] });
  return r.canceled ? null : r.filePaths[0];
});
handle('update:status', () => updater.getState());
handle('update:check', () => updater.check());
handle('update:install', () => updater.install(false));
handle('trust:status', () => trust.status());
handle('trust:install', async (_e, mode) => { const r = await trust.install(mode === 'machine' ? 'machine' : 'user'); if (r.trusted) updater.check(); return r; });

// Only the app's own trusted renderer may request the reminder surface.
on('alarm:show', () => alarmWindow.enter(win));
on('alarm:quiet', () => alarmWindow.exit(win));

const chatNotifications = createChatNotifications({
  Notification, icon:asset('icon.png'), focus:showWindow,
  deliver: (data) => {
    if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return false;
    win.webContents.send('chat-toast:action', data);
    return true;
  },
});
const fromChatRenderer = (event) => process.platform === 'win32' && fromApp(event);
ipcMain.on('chat-toast:session', (event, scope) => { if (fromChatRenderer(event)) chatNotifications.reset(scope); });
ipcMain.on('chat-toast:show', (event, message) => { if (fromChatRenderer(event)) chatNotifications.show(message); });
ipcMain.on('chat-toast:finish', (event, result) => { if (fromChatRenderer(event)) chatNotifications.finish(result); });

on('notify', (_e, message) => {
  const { taskId, view, urgent } = message || {};
  const title = String(message?.title || '').slice(0, 200), body = String(message?.body || '').slice(0, 1000);
  // An incoming call brings the window up (without stealing the keyboard) so the answer buttons are visible
  if (urgent && win) { if (win.isMinimized()) win.restore(); if (!win.isVisible()) win.showInactive(); win.flashFrame(true); }
  if (!Notification.isSupported()) return;
  const n = new Notification({ title: title || NAME, body, icon: asset('icon.png'), timeoutType: urgent ? 'never' : 'default' });
  n.on('click', () => {
    showWindow();
    if (taskId) win.webContents.send('open-task', taskId);
    else if (view) win.webContents.send('open-view', view);
  });
  n.show();
  if (win && !win.isFocused()) win.flashFrame(true);
});

on('badge', (_e, count) => {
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
  session.defaultSession.setPermissionRequestHandler((wc, permission, cb) => cb(ALLOWED.includes(permission) && wc === win?.webContents && ownPage(wc.getURL())));
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => ALLOWED.includes(permission));
  session.defaultSession.setDisplayMediaRequestHandler((_req, cb) => {
    desktopCapturer.getSources({ types: ['screen'] }).then((s) => cb(s[0] ? { video: s[0] } : {})).catch(() => cb({}));
  }, { useSystemPicker: true });
  if (PACKAGE_SMOKE) {
    try {
      await createWindow();
      for (let attempt = 0; attempt < 40; attempt++) {
        const ready = await win.webContents.executeJavaScript(
          "!!window.qcDesktop?.platform && !!document.querySelector('main.auth img.auth-logo')?.naturalWidth",
        );
        if (ready) {
          console.log(`AGRAM_SMOKE_OK ${process.arch} ${app.getVersion()}`);
          app.exit(0);
          return;
        }
        await new Promise(resolve => setTimeout(resolve, 250));
      }
      throw new Error('Packaged sign-in page did not render');
    } catch (error) { console.error(error.message); app.exit(1); return; }
  }
  ensureDefaultAutoStart();
  createWindow();
  createTray();
  updater.init();
  app.on('activate', showWindow);
});

app.on('before-quit', () => { quitting = true; });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
