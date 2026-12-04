const { contextBridge, ipcRenderer } = require('electron');

// The small, safe API the UI can use when it runs inside the desktop app.
contextBridge.exposeInMainWorld('qcDesktop', {
  platform: process.platform,
  version: () => ipcRenderer.invoke('app:version'),
  installationStats: () => ipcRenderer.invoke('app:installation-stats'),
  getAutoStart: () => ipcRenderer.invoke('autostart:get'),
  hostStatus: () => ipcRenderer.invoke('host:status'),
  enableHost: () => ipcRenderer.invoke('host:enable'),
  disableHost: () => ipcRenderer.invoke('host:disable'),
  discover: () => ipcRenderer.invoke('discover'),
  relaunch: () => ipcRenderer.invoke('app:relaunch'),
  chooseFolder: () => ipcRenderer.invoke('dialog:folder'),
  updateStatus: () => ipcRenderer.invoke('update:status'),
  checkForUpdates: () => ipcRenderer.invoke('update:check'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  trustStatus: () => ipcRenderer.invoke('trust:status'),
  trustCertificate: (mode) => ipcRenderer.invoke('trust:install', mode),
  onUpdate: (cb) => {
    const h = (_e, s) => cb(s);
    ipcRenderer.on('update:status', h);
    return () => ipcRenderer.removeListener('update:status', h);
  },
  setAutoStart: (enabled) => ipcRenderer.invoke('autostart:set', enabled),
  openStartupSettings: () => ipcRenderer.invoke('autostart:windows-settings'),
  notify: (payload) => ipcRenderer.send('notify', payload),
  showAlarm: () => ipcRenderer.send('alarm:show'),
  quietAlarm: () => ipcRenderer.send('alarm:quiet'),
  onAlarmDismiss: (cb) => {
    const h = () => cb();
    ipcRenderer.on('alarm:dismiss', h);
    return () => ipcRenderer.removeListener('alarm:dismiss', h);
  },
  setBadge: (count) => ipcRenderer.send('badge', Number(count) || 0),
  onOpenTask: (cb) => {
    const h = (_e, id) => cb(id);
    ipcRenderer.on('open-task', h);
    return () => ipcRenderer.removeListener('open-task', h);
  },
  onOpenView: (cb) => {
    const h = (_e, view) => cb(view);
    ipcRenderer.on('open-view', h);
    return () => ipcRenderer.removeListener('open-view', h);
  },
  onNewTask: (cb) => {
    const h = () => cb();
    ipcRenderer.on('new-task', h);
    return () => ipcRenderer.removeListener('new-task', h);
  },
});
