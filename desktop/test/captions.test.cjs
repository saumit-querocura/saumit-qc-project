const { EventEmitter } = require('node:events')
const test = require('node:test')
const assert = require('node:assert/strict')
const { createCaptionStream } = require('../desktop-live/captionText.js')
const { captionsSupported, startCaptions, SCRIPT } = require('../desktop-live/captions.js')
const install = require('../desktop-live/controller.js')

test('rolling Live Captions text becomes each finished sentence once', () => {
  const out = []
  const s = createCaptionStream((t) => out.push(t))
  s.push('Photosynthesis happens in the')
  s.push('Photosynthesis happens in the chloroplast.')
  assert.deepEqual(out, [])
  s.push('Photosynthesis happens in the chloroplast. Light energy is')
  assert.deepEqual(out, ['Photosynthesis happens in the chloroplast.'])
  // The box scrolls and the recogniser fixes a word.
  s.push('Photosynthesis happens in the chloroplast. Light energy is captured by chlorophyll.\nThe Calvin cycle')
  s.push('Light energy is captured by chlorophyll.\nThe Calvin cycle fixes carbon dioxide.')
  assert.deepEqual(out, ['Photosynthesis happens in the chloroplast.', 'Light energy is captured by chlorophyll.'])
  s.flush()
  s.flush()
  assert.equal(out.at(-1), 'The Calvin cycle fixes carbon dioxide.')
  assert.equal(out.length, 3)
  // A late correction of a sent sentence is not sent again.
  s.push('Light energy is captured by the chlorophyll. ATP is made.')
  assert.equal(out.length, 3)
  s.flush()
  assert.equal(out.at(-1), 'ATP is made.')
})

test('unpunctuated speech is released in pieces and extensions send only new words', () => {
  const out = []
  const s = createCaptionStream((t) => out.push(t), { maxWords: 12 })
  const words = Array.from({ length: 30 }, (_, i) => 'w' + i)
  s.push(words.join(' '))
  assert.equal(out.length, 1)
  assert.equal(out[0], words.slice(0, 20).join(' '))
  s.flush()
  assert.equal(out[1], words.slice(20).join(' '))
  const out2 = []
  const t = createCaptionStream((x) => out2.push(x))
  t.push('Energy is conserved. Next')
  t.push('Energy is conserved in closed systems. Next')
  assert.deepEqual(out2, ['Energy is conserved.', 'in closed systems.'])
  const out3 = []
  const h = createCaptionStream((x) => out3.push(x))
  h.push('ऊर्जा संरक्षित रहती है। अब')
  assert.deepEqual(out3, ['ऊर्जा संरक्षित रहती है।'])
})

test('Live Captions needs Windows 11 22H2 or later', () => {
  assert.equal(captionsSupported('win32', '10.0.22621'), true)
  assert.equal(captionsSupported('win32', '10.0.26100'), true)
  assert.equal(captionsSupported('win32', '10.0.19045'), false)
  assert.equal(captionsSupported('linux', '10.0.22621'), false)
  assert.match(SCRIPT, /LiveCaptionsDesktopWindow/)
  assert.match(SCRIPT, /CaptionsTextBlock/)
})

function fakeSpawn() {
  const calls = []
  const spawn = (cmd, args, opts) => {
    const child = new EventEmitter()
    child.stdout = new EventEmitter()
    child.kill = () => (child.killed = true)
    calls.push({ cmd, args, opts, child })
    return child
  }
  return { spawn, calls }
}

test('reader runs hidden PowerShell, parses its lines and closes what it opened', () => {
  const { spawn, calls } = fakeSpawn()
  const lines = [],
    states = []
  const r = startCaptions({ onLine: (t) => lines.push(t), onStatus: (s) => states.push(s), spawn, env: { SystemRoot: 'C:\\Windows' } })
  const [{ cmd, args, opts, child }] = calls
  assert.match(cmd, /powershell\.exe$/i)
  assert.ok(opts.windowsHide)
  const script = Buffer.from(args.at(-1), 'base64').toString('utf16le')
  assert.equal(script, SCRIPT)
  child.stdout.emit('data', '{"status":"launched"}\r\n{"status":"waiting"}\r\n{"status":"ready"}\r\n{"text":"Cells divide by mitosis. Each')
  child.stdout.emit('data', ' daughter"}\r\nnot json\r\n{"text":"Cells divide by mitosis. Each daughter cell gets a full set."}\r\n')
  assert.deepEqual(states, ['launched', 'waiting', 'ready'])
  assert.deepEqual(lines, ['Cells divide by mitosis.'])
  r.stop()
  assert.deepEqual(lines, ['Cells divide by mitosis.', 'Each daughter cell gets a full set.'])
  assert.ok(child.killed)
  assert.match(calls[1].cmd, /taskkill\.exe$/i)
  child.emit('exit')
  assert.deepEqual(states, ['launched', 'waiting', 'ready'])
})

test('controller offers Live Captions and sends finished lines to the notebook window', async () => {
  const ipcMain = new EventEmitter()
  ipcMain.handle = (name, fn) => (ipcMain[name] = fn)
  const windows = []
  class BrowserWindow extends EventEmitter {
    constructor(bounds) {
      super()
      this.bounds = bounds
      this.sent = []
      this.webContents = Object.assign(new EventEmitter(), {
        mainFrame: {},
        setWindowOpenHandler() {},
        send: (channel, data) => this.sent.push({ channel, data }),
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
    showInactive() {}
    minimize() {}
    restore() {}
    show() {}
    destroy() {
      this.destroyed = true
      this.emit('closed')
    }
  }
  const main = new BrowserWindow()
  const display = { id: 1, workArea: { x: 0, y: 0, width: 1920, height: 1080 } }
  let asked
  const dialog = {
    showMessageBox: async (_, o) => {
      asked = o
      return { response: 0, checkboxChecked: true }
    },
  }
  let hooks, stopped = 0
  const captions = {
    captionsSupported: () => true,
    startCaptions: (h) => {
      hooks = h
      return { stop: () => stopped++ }
    },
  }
  const controller = install(
    { BrowserWindow, ipcMain, screen: { getAllDisplays: () => [display] }, dialog, desktopCapturer: { getSources: async () => [{ display_id: '1', name: 'Screen 1' }] } },
    () => main,
    'win32',
    captions,
  )
  const event = { sender: main.webContents, senderFrame: main.webContents.mainFrame }
  ipcMain['live:arm'](event, false)
  await new Promise((resolve) => controller.handle({ frame: event.senderFrame, audioRequested: true }, resolve))
  assert.match(asked.checkboxLabel, /Live Captions/)
  assert.equal(asked.checkboxChecked, true)
  assert.equal(await ipcMain['live:start'](event), 'captions')
  hooks.onStatus('ready')
  hooks.onLine('Mitochondria make ATP.')
  const video = main.sent.filter((m) => m.channel === 'live:video').map((m) => m.data)
  assert.deepEqual(video, [
    { type: 'caption-status', status: 'ready' },
    { type: 'caption', text: 'Mitochondria make ATP.' },
  ])
  ipcMain.emit('live:action', { sender: windows[1].webContents }, 'stop')
  assert.equal(stopped, 1)
  hooks.onLine('late line')
  assert.equal(main.sent.filter((m) => m.data?.text === 'late line').length, 0)
})
