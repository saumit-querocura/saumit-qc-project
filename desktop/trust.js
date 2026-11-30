// One-time, user-approved step that lets automatic updates pass Windows' signature check:
// X-factor is signed with QueroCura's own certificate, which Windows does not know yet.
// Trusting it makes X-factor's signature "Valid", so electron-updater's normal, strict check
// accepts updates.
//
// Two ways, both confirmed by the person in a Windows dialog:
//   - "user":    current user's Trusted Root + Trusted Publisher. Windows shows a
//                "Security Warning: install this certificate?" box; X-factor gets out of the way first.
//   - "machine": all users on this PC via the standard administrator (UAC) prompt.
const { app, BrowserWindow } = require('electron');
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const certPath = () => path.join(process.resourcesPath || '', 'xfactor-signing.cer');
const quote = (p) => `'${p.replace(/'/g, "''")}'`;

function ps(command, { timeout = 30000 } = {}) {
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', command], { timeout }, (err, stdout, stderr) => {
      resolve({ ok: !err, timedOut: !!err?.killed, stdout: String(stdout || '').trim(), stderr: String(stderr || err?.message || '').trim() });
    });
  });
}

function applicable() {
  return process.platform === 'win32' && app.isPackaged && !process.windowsStore && fs.existsSync(certPath());
}

/** Is X-factor's own signature trusted on this PC (i.e. will updates verify)? */
async function status() {
  if (!applicable()) return { applicable: false, trusted: true };
  const r = await ps(`(Get-AuthenticodeSignature -LiteralPath ${quote(process.execPath)}).Status.ToString()`);
  return { applicable: true, trusted: r.ok && r.stdout === 'Valid', status: r.stdout || r.stderr };
}

function explain(r, mode) {
  const text = `${r.stderr} ${r.stdout}`;
  if (r.timedOut) return 'Windows did not get an answer in time. Click “Turn on” again and look for the Windows box (check the taskbar if you cannot see it).';
  if (/canceled by the user|cancelled by the user|0x800704C7|operation was canceled/i.test(text)) {
    return mode === 'machine' ? 'The administrator prompt was cancelled.' : 'Windows reported that the box was closed or answered “No”. Try again and choose “Yes”, or use administrator approval instead.';
  }
  if (/access is denied|0x80070005|requested operation requires elevation/i.test(text)) return 'Windows needs administrator approval on this PC. Use “Turn on with administrator approval”.';
  return `Windows could not add the certificate: ${text.trim().split('\n')[0].slice(0, 200) || 'unknown error'}`;
}

/** Ask Windows to trust QueroCura's certificate. Windows shows its own confirmation. */
async function install(mode = 'user') {
  if (!applicable()) return status();
  const cer = certPath();
  const win = BrowserWindow.getAllWindows()[0];
  // The Windows confirmation box can open behind X-factor; minimise so it is visible.
  try { win?.minimize(); } catch { /* ignore */ }
  let r;
  if (mode === 'machine') {
    const script = path.join(os.tmpdir(), `xfactor-trust-${process.pid}.ps1`);
    fs.writeFileSync(script, [
      '$ErrorActionPreference = "Stop"',
      `Import-Certificate -FilePath ${quote(cer)} -CertStoreLocation Cert:\\LocalMachine\\Root | Out-Null`,
      `Import-Certificate -FilePath ${quote(cer)} -CertStoreLocation Cert:\\LocalMachine\\TrustedPublisher | Out-Null`,
    ].join('\r\n'));
    r = await ps(`$p = Start-Process powershell.exe -Verb RunAs -Wait -PassThru -WindowStyle Hidden -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File',${quote(script)}; exit $p.ExitCode`, { timeout: 300000 });
    try { fs.rmSync(script, { force: true }); } catch { /* ignore */ }
  } else {
    r = await ps([
      '$ErrorActionPreference = "Stop"',
      `Import-Certificate -FilePath ${quote(cer)} -CertStoreLocation Cert:\\CurrentUser\\TrustedPublisher | Out-Null`,
      `Import-Certificate -FilePath ${quote(cer)} -CertStoreLocation Cert:\\CurrentUser\\Root | Out-Null`,
    ].join('; '), { timeout: 300000 });
  }
  try { win?.restore(); win?.focus(); } catch { /* ignore */ }
  const st = await status();
  return { ...st, error: st.trusted ? null : explain(r, mode) };
}

module.exports = { status, install };
