const { EventEmitter } = require('node:events')
const test = require('node:test')
const assert = require('node:assert/strict')
const install = require('../desktop-live/controller.js')

test('Windows selection, loopback, minimize, right preview, stop and restore', async () => {
  const ipcMain = new EventEmitter()
  ipcMain.handle = (name, fn) => (ipcMain[name] = fn)
  const windows = []
  class BrowserWindow extends EventEmitter {
    constructor(bounds) {
      super()
      this.bounds = bounds
      this.webContents = Object.assign(new EventEmitter(), {
        mainFrame: {},
        setWindowOpenHandler() {},
        send: (channel, data) => {
          this.last = { channel, data }
        },
      })
      windows.push(this)
    }
    isDestroyed() {
      return !!this.destroyed
    }
    setAlwaysOnTop() {}
    setContentProtection() {}
    setVisibleOnAllWorkspaces() {}
    async loadFile() {}
    showInactive() {
      this.visible = true
    }
    minimize() {
      this.minimized = true
    }
    restore() {
      this.minimized = false
    }
    show() {
      this.visible = true
    }
    destroy() {
      this.destroyed = true
      this.emit('closed')
    }
  }
  const main = new BrowserWindow()
  const display = { id: 7, workArea: { x: 1920, y: 0, width: 1400, height: 900 } }
  const screen = { getAllDisplays: () => [display] }
  const dialog = { showMessageBox: async () => ({ response: 0 }) }
  const desktopCapturer = { getSources: async () => [{ display_id: '7', name: 'Screen 2' }] }
  const controller = install({ BrowserWindow, ipcMain, screen, dialog, desktopCapturer }, () => main, 'win32')
  const event = { sender: main.webContents, senderFrame: main.webContents.mainFrame }
  const request = { frame: event.senderFrame, audioRequested: true }
  assert.equal(
    controller.handle(request, () => {}),
    false,
  )
  assert.equal(ipcMain['live:arm']({ ...event, senderFrame: {} }), false)
  assert.equal(ipcMain['live:arm'](event, true), true)
  const stream = await new Promise((resolve) => controller.handle(request, resolve))
  assert.equal(stream.audio, 'loopback')
  assert.ok(await ipcMain['live:start'](event))
  assert.ok(main.minimized)
  const notch = windows[1]
  assert.equal(notch.bounds.x, 1920 + 700 - 162)
  assert.ok(notch.bounds.y > display.workArea.y)
  ipcMain.emit('live:update', event, { notes: 'ΔS = nR ln(V₂/V₁)', status: 'Transcribing' })
  ipcMain.emit('live:action', { sender: notch.webContents }, 'toggle')
  await new Promise((resolve) => setImmediate(resolve))
  const panel = windows[2]
  assert.equal(panel.bounds.x + panel.bounds.width, 3320 - 12)
  assert.equal(panel.last.data.notes, 'ΔS = nR ln(V₂/V₁)')
  assert.equal(main.last.data.type, 'open')
  ipcMain.emit('live:video', event, { type: 'key', timestamp: 0, bytes: new Uint8Array([5, 6]) })
  assert.equal(panel.last.channel, 'live:video')
  ipcMain.emit('live:video', { sender: panel.webContents }, { type: 'ready' })
  assert.equal(main.last.data.type, 'ready')
  ipcMain.emit('live:action', { sender: notch.webContents }, 'stop')
  assert.ok(panel.destroyed && notch.destroyed && !main.minimized)
  assert.equal(main.last.channel, 'live:stop')
  dialog.showMessageBox = async () => ({ response: 1 })
  ipcMain['live:arm'](event, false)
  assert.deepEqual(await new Promise((resolve) => controller.handle(request, resolve)), {})
  assert.equal(await ipcMain['live:start'](event), false)
})
