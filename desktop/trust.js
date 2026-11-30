// One-time, user-approved step that lets automatic updates pass Windows' signature check:
// X-factor is signed with QueroCura's own certificate, which Windows does not know yet.
// Adding it to the current user's trusted certificates (Windows asks the user to confirm)
// makes X-factor's signature "Valid", so electron-updater's normal, strict check accepts updates.
const { app } = require('electron');
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const certPath = () => path.join(process.resourcesPath || '', 'xfactor-signing.cer');

function ps(command) {
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], { timeout: 120000, windowsHide: true }, (err, stdout, stderr) => {
      resolve({ ok: !err, stdout: String(stdout).trim(), stderr: String(stderr || err?.message || '').trim() });
    });
  });
}
const quote = (p) => `'${p.replace(/'/g, "''")}'`;

function applicable() {
  return process.platform === 'win32' && app.isPackaged && !process.windowsStore && fs.existsSync(certPath());
}

/** Is X-factor's own signature trusted on this PC (i.e. will updates verify)? */
async function status() {
  if (!applicable()) return { applicable: false, trusted: true };
  const r = await ps(`(Get-AuthenticodeSignature -LiteralPath ${quote(process.execPath)}).Status.ToString()`);
  return { applicable: true, trusted: r.ok && r.stdout === 'Valid', status: r.stdout || r.stderr };
}

/** Ask Windows to trust QueroCura's certificate for this user. Windows shows its own confirmation. */
async function install() {
  if (!applicable()) return status();
  const cer = quote(certPath());
  const r = await ps([
    `Import-Certificate -FilePath ${cer} -CertStoreLocation Cert:\\CurrentUser\\TrustedPublisher | Out-Null`,
    `Import-Certificate -FilePath ${cer} -CertStoreLocation Cert:\\CurrentUser\\Root | Out-Null`,
  ].join('; '));
  const st = await status();
  return { ...st, error: st.trusted ? null : r.ok ? 'Windows did not confirm the certificate.' : 'You chose not to trust the certificate, so automatic updates stay off.' };
}

module.exports = { status, install };
