const { contextBridge, ipcRenderer } = require('electron');

// The small, safe API the UI can use when it runs inside the desktop app.
contextBridge.exposeInMainWorld('qcDesktop', {
  platform: process.platform,
  liveArm: (voice) => ipcRenderer.invoke("live:arm", voice),
  liveStart: () => ipcRenderer.invoke("live:start"),
  liveUpdate: (data) => ipcRenderer.send("live:update", data),
  liveEnd: () => ipcRenderer.send("live:end"),
  liveVideo: (description) => ipcRenderer.send("live:video", description),
  liveOnVideo: (cb) => { const handler = (_, message) => cb(message); ipcRenderer.on("live:video", handler); return () => ipcRenderer.removeListener("live:video", handler); },
  liveOnStop: (cb) => { const stop = () => cb(); ipcRenderer.on("live:stop", stop); return () => ipcRenderer.removeListener("live:stop", stop); },
  version: () => ipcRenderer.invoke('app:version'),
  installationStats: () => ipcRenderer.invoke('app:installation-stats'),
  getAutoStart: () => ipcRenderer.invoke('autostart:get'),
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
  ...(process.platform === 'win32' ? {
    chatNotificationSession: (scope) => ipcRenderer.send('chat-toast:session', scope),
    chatNotification: (message) => ipcRenderer.send('chat-toast:show', message),
    finishChatNotification: (result) => ipcRenderer.send('chat-toast:finish', result),
    onChatNotificationAction: (callback) => {
      const handle = (_event,payload) => callback(payload);
      ipcRenderer.on('chat-toast:action', handle);
      return () => ipcRenderer.removeListener('chat-toast:action', handle);
    },
  } : {}),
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
