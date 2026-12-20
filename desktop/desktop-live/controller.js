const path = require('node:path')
const captionsModule = require('./captions.js')

// Only the main renderer can request capture or publish text. The two small
// overlay windows can only toggle the preview or stop the current session.
module.exports = function install(
  { BrowserWindow, ipcMain, screen, desktopCapturer, dialog },
  getMain,
  platform = process.platform,
  captions = captionsModule,
) {
  let notch, panel, owner, armed, target, latest, localSpeech, useCaptions, listening
  function bounds(area, preview = false) {
    const width = Math.min(preview ? 376 : 380, Math.max(1, area.width - 24))
    const height = Math.min(560, Math.max(1, area.height - 102))
    return preview
      ? { x: area.x + area.width - width - 12, y: area.y + 90, width, height }
      : { x: area.x + Math.floor((area.width - width) / 2), y: area.y + 8, width, height: 76 }
  }
  function reposition() {
    if (!owner || !target) return
    const display = screen.getAllDisplays().find((d) => d.id === target.id)
    if (!display) return stop()
    target = display
    notch?.setBounds(bounds(display.workArea))
    panel?.setBounds(bounds(display.workArea, true))
  }
  const trusted = (e) => e.sender === getMain()?.webContents && e.senderFrame === e.sender.mainFrame
  function close(restore = true) {
    const main = owner
    screen.removeListener?.('display-metrics-changed', reposition)
    screen.removeListener?.('display-removed', reposition)
    listening?.stop()
    listening = null
    owner = null
    armed = target = latest = null
    for (const w of [notch, panel]) if (w && !w.isDestroyed()) w.destroy()
    notch = panel = null
    if (restore && main && !main.isDestroyed()) {
      main.restore()
      main.show()
    }
  }
  function stop() {
    // Hand over the last caption line before the notes are finished.
    listening?.stop()
    listening = null
    if (owner && !owner.isDestroyed()) owner.webContents.send('live:stop')
    close()
  }
  ipcMain.handle('live:arm', (e, transcribe) => {
    if (!trusted(e) || owner) return false
    armed = { frame: e.senderFrame, until: Date.now() + 5000, transcribe: transcribe === true }
    return true
  })
  function overlay(kind, bounds) {
    const w = new BrowserWindow({
      ...bounds,
      show: false,
      frame: false,
      transparent: true,
      resizable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      hasShadow: false,
      fullscreenable: false,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        preload: path.join(__dirname, 'overlay-preload.js'),
      },
    })
    w.setAlwaysOnTop(true, 'screen-saver')
    w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
    w.setContentProtection(true)
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    w.webContents.on('will-navigate', (e) => e.preventDefault())
    w.webContents.on('render-process-gone', stop)
    w.on('closed', () => {
      if (owner && w === notch) stop()
      if (w === panel) {
        panel = null
        owner?.webContents.send('live:video', { type: 'close' })
      }
    })
    w.ready = w.loadFile(path.join(__dirname, 'overlay.html'), { hash: kind })
    return w
  }
  ipcMain.handle('live:start', async (e) => {
    if (!trusted(e) || !target || owner) return false
    const area = target.workArea
    owner = getMain()
    try {
      notch = overlay('notch', bounds(area))
      screen.on?.('display-metrics-changed', reposition)
      screen.on?.('display-removed', reposition)
      await notch.ready
      if (!owner || !notch) return false
      notch.showInactive()
      owner.minimize()
      if (useCaptions) {
        // Captions go to the renderer on the existing one-way channel.
        const main = owner
        const send = (msg) => {
          if (owner === main && !main.isDestroyed()) main.webContents.send('live:video', msg)
        }
        listening = captions.startCaptions({
          onLine: (text) => send({ type: 'caption', text: String(text).slice(0, 2000) }),
          onStatus: (status) => send({ type: 'caption-status', status }),
        })
        return 'captions'
      }
      return localSpeech ? 'local' : true
    } catch {
      close()
      return false
    }
  })
  ipcMain.on('live:video', (e, msg) => {
    if (!owner || !panel) return
    if (e.sender === panel.webContents && msg?.type === 'ready') {
      owner.webContents.send('live:video', { type: 'ready' })
    } else if (
      trusted(e) &&
      ['key', 'delta'].includes(msg?.type) &&
      msg.bytes instanceof Uint8Array &&
      msg.bytes.length <= 8388608
    ) {
      panel.webContents.send('live:video', msg)
    }
  })
  ipcMain.on('live:update', (e, data) => {
    if (!trusted(e) || !owner || typeof data?.notes !== 'string') return
    latest = {
      level: Math.max(0, Math.min(1, Number(data.level) || 0)),
      canLearn: !!data.canLearn,
      feedback: String(data.feedback || '').slice(0, 140),
      notes: data.notes.slice(-5000),
      status: String(data.status).slice(0, 80),
      topic: typeof data.topic === 'string' ? data.topic.replace(/\s+/g, ' ').slice(0, 80) : '',
      topics: Math.max(0, Math.min(999, Math.floor(Number(data.topics) || 0))),
    }
    for (const w of [notch, panel]) w?.webContents.send('live:state', { ...latest, open: !!panel })
  })
  ipcMain.on('live:action', async (e, action) => {
    if (!owner || ![notch?.webContents, panel?.webContents].includes(e.sender)) return
    if (action === 'stop') return stop()
    if (
      panel &&
      e.sender === panel.webContents &&
      latest?.canLearn &&
      ['diagrams', 'simpler', 'examples', 'recall', 'expand'].includes(action)
    ) {
      owner.webContents.send('live:video', { type: 'preference', action })
      return
    }
    if (action !== 'toggle') return
    if (panel) {
      const old = panel
      panel = null
      owner.webContents.send('live:video', { type: 'close' })
      old.destroy()
      if (latest) notch?.webContents.send('live:state', { ...latest, open: false })
      return
    }
    const area = target.workArea
    const w = (panel = overlay('preview', bounds(area, true)))
    try {
      await w.ready
      if (panel !== w) return
      if (latest) {
        w.webContents.send('live:state', { ...latest, open: true })
        notch?.webContents.send('live:state', { ...latest, open: true })
      }
      owner.webContents.send('live:video', { type: 'open' })
      w.showInactive()
    } catch {
      if (panel === w) w.destroy()
    }
  })
  ipcMain.on('live:end', (e) => {
    if (trusted(e)) close()
  })
  return {
    close: () => close(false),
    handle(req, cb) {
      if (!armed || req.frame !== armed.frame || Date.now() > armed.until) return false
      const { transcribe } = armed
      armed = null
      const main = getMain()
      ;(async () => {
        const sources = await desktopCapturer.getSources({
          types: ['screen'],
          thumbnailSize: { width: 0, height: 0 },
        })
        if (!sources.length) return {}
        const audio = platform === 'win32' && req.audioRequested
        const canCaption = audio && !transcribe && captions.captionsSupported(platform)
        const { response, checkboxChecked } = await dialog.showMessageBox(main, {
          type: 'question',
          title: 'Agram Live',
          message: 'Choose a screen for live lecture notes',
          detail:
            'Everything visible on the selected screen can be read until you stop. ' +
            (audio
              ? 'All playback audio, including headphones, is captured. ' +
                (transcribe
                  ? 'Audio goes to your Agram server for transcription.'
                  : canCaption
                    ? 'Audio stays on this PC. Speech is turned into text by Windows Live Captions, which runs on this PC; Agram opens it for you and reads its text. The first time, Windows may ask you to download speech files.'
                    : 'Audio stays on this PC. By default only slides become notes. Optional English speech recognition is experimental and can produce incorrect notes.')
              : 'This session reads slides only.') +
            ' Notes go into your current notebook.',
          ...(canCaption
            ? { checkboxLabel: 'Turn speech into notes with Windows Live Captions (on this PC)', checkboxChecked: true }
            : audio && !transcribe
            ? {
                checkboxLabel: 'Try English voice notes locally (experimental, frequent errors)',
                checkboxChecked: false,
              }
            : {}),
          buttons: [...sources.map((s) => s.name), 'Cancel'],
          cancelId: sources.length,
          defaultId: sources.length,
        })
        const source = sources[response]
        if (!source || main.isDestroyed() || req.frame !== main.webContents.mainFrame) return {}
        useCaptions = canCaption && checkboxChecked
        localSpeech = audio && !transcribe && !canCaption && checkboxChecked
        target =
          screen.getAllDisplays().find((d) => String(d.id) === source.display_id) ||
          screen.getPrimaryDisplay()
        return audio ? { video: source, audio: 'loopback' } : { video: source }
      })().then(cb, () => cb({}))
      return true
    },
  }
}
