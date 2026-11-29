const { app, BrowserWindow, Menu, Notification, Tray, ipcMain, nativeImage, shell } = require('electron');
const path = require('node:path');

const APP_ID = 'com.querocura.tasks';
let win = null;
let tray = null;
let quitting = false;

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => showWindow());
}

app.setAppUserModelId(APP_ID); // required for Windows toast notifications

const asset = (f) => path.join(__dirname, 'assets', f);

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 980,
    minHeight: 640,
    title: 'QueroCura Tasks',
    backgroundColor: '#f6f5f1',
    icon: asset('icon.png'),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => win.show());

  // Open external links in the user's browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('file:')) { e.preventDefault(); shell.openExternal(url); }
  });

  // Closing the window keeps the app in the tray so notifications keep arriving.
  win.on('close', (e) => {
    if (!quitting) { e.preventDefault(); win.hide(); }
  });
}

function showWindow() {
  if (!win) return createWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function createTray() {
  tray = new Tray(nativeImage.createFromPath(asset('tray.png')));
  tray.setToolTip('QueroCura Tasks');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open QueroCura Tasks', click: showWindow },
    { label: 'New task', click: () => { showWindow(); win.webContents.send('new-task'); } },
    { type: 'separator' },
    { label: 'Quit', click: () => { quitting = true; app.quit(); } },
  ]));
  tray.on('click', showWindow);
}

ipcMain.handle('app:version', () => app.getVersion());

ipcMain.on('notify', (_e, { title, body, taskId, view }) => {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title: title || 'QueroCura Tasks', body: body || '', icon: asset('icon.png') });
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
  win.setTitle(count > 0 ? `QueroCura Tasks (${count})` : 'QueroCura Tasks');
  if (process.platform === 'win32') {
    win.setOverlayIcon(count > 0 ? nativeImage.createFromPath(asset('badge.png')) : null, count > 0 ? `${count} unread` : '');
  } else if (app.setBadgeCount) {
    app.setBadgeCount(count);
  }
  tray?.setToolTip(count > 0 ? `QueroCura Tasks: ${count} unread` : 'QueroCura Tasks');
});

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  createWindow();
  createTray();
  app.on('activate', showWindow);
});

app.on('before-quit', () => { quitting = true; });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
