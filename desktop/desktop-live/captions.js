// Speech for lectures that have no captions, using Windows 11 Live Captions.
// Live Captions runs Microsoft's speech recogniser on this PC, so audio never
// leaves the machine. We only read the text it shows, through UI Automation.
const { createCaptionStream } = require('./captionText.js')

// Live Captions ships with Windows 11 22H2 (build 22621) and later.
function captionsSupported(platform = process.platform, release = require('node:os').release()) {
  if (platform !== 'win32') return false
  const [major, , build] = String(release).split('.').map(Number)
  return major >= 10 && build >= 22621
}

// Runs in Windows PowerShell 5.1, which every Windows 11 PC has. It prints one
// JSON object per line: {"status": ...} or {"text": ...} when the captions change.
const SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$A = [Windows.Automation.AutomationElement]
$byClass = New-Object Windows.Automation.PropertyCondition($A::ClassNameProperty, 'LiveCaptionsDesktopWindow')
$byId = New-Object Windows.Automation.PropertyCondition($A::AutomationIdProperty, 'CaptionsTextBlock')
$parent = [int]$env:AGRAM_PARENT
$box = $null; $last = $null; $launched = $false; $tick = 0; $state = ''
function Say($o) { [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress)); [Console]::Out.Flush() }
while ($true) {
  $tick++
  if ($parent -and ($tick % 10 -eq 0) -and -not (Get-Process -Id $parent -ErrorAction SilentlyContinue)) { exit 0 }
  try {
    if (-not $box) {
      $win = $A::RootElement.FindFirst([Windows.Automation.TreeScope]::Children, $byClass)
      if (-not $win -and -not $launched) {
        Start-Process -FilePath (Join-Path $env:SystemRoot 'System32\LiveCaptions.exe')
        $launched = $true
        Say @{ status = 'launched' }
      }
      if ($win) { $box = $win.FindFirst([Windows.Automation.TreeScope]::Descendants, $byId) }
      if (-not $box) {
        if ($state -ne 'waiting') { $state = 'waiting'; Say @{ status = 'waiting' } }
        Start-Sleep -Milliseconds 800
        continue
      }
      $state = 'ready'; Say @{ status = 'ready' }
    }
    $text = [string]$box.Current.Name
    if ($text -ne $last) { $last = $text; Say @{ text = $text } }
  } catch {
    $box = $null
    if ($state -ne 'waiting') { $state = 'waiting'; Say @{ status = 'waiting' } }
  }
  Start-Sleep -Milliseconds 300
}
`

const encoded = () => Buffer.from(SCRIPT, 'utf16le').toString('base64')

// onLine(text) gets each finished caption once; onStatus(status) gets
// 'launched' | 'waiting' | 'ready' | 'failed'.
function startCaptions({ onLine, onStatus = () => {}, spawn = require('node:child_process').spawn, env = process.env }) {
  const root = env.SystemRoot || 'C:\\Windows'
  const child = spawn(
    root + '\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
    ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded()],
    { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'], env: { ...env, AGRAM_PARENT: String(process.pid) } },
  )
  const stream = createCaptionStream((line) => onLine(line))
  let launched = false,
    stopped = false,
    rest = ''
  child.stdout.setEncoding?.('utf8')
  child.stdout.on('data', (chunk) => {
    rest += chunk
    if (rest.length > 1e6) rest = rest.slice(-1e5)
    const lines = rest.split(/\r?\n/)
    rest = lines.pop()
    for (const raw of lines) {
      let msg
      try {
        msg = JSON.parse(raw)
      } catch {
        continue
      }
      if (typeof msg?.text === 'string') stream.push(msg.text.slice(-20000))
      else if (['launched', 'waiting', 'ready'].includes(msg?.status)) {
        if (msg.status === 'launched') launched = true
        onStatus(msg.status)
      }
    }
  })
  const fail = () => {
    if (!stopped) onStatus('failed')
  }
  child.on('error', fail)
  child.on('exit', fail)
  return {
    stop() {
      if (stopped) return
      stream.flush()
      stopped = true
      child.kill()
      // Close Live Captions only if this session opened it.
      if (launched)
        spawn(root + '\\System32\\taskkill.exe', ['/IM', 'LiveCaptions.exe'], { windowsHide: true, stdio: 'ignore' }).on?.(
          'error',
          () => {},
        )
    },
  }
}

module.exports = { captionsSupported, startCaptions, SCRIPT }
