const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');

// An opt-in diagnostic ID for this profile, not a hardware fingerprint or a Windows account ID.
function installationStats(app, platform) {
  if (platform !== 'win32' || !app.isPackaged) return null;
  const dir = app.getPath('userData');
  const file = path.join(dir, 'product-stats-installation');
  const value = () => fs.readFileSync(file, 'utf8').trim();
  try {
    fs.mkdirSync(dir, { recursive: true });
    if (!fs.existsSync(file)) {
      try { fs.writeFileSync(file, randomBytes(24).toString('base64url'), { flag: 'wx', mode: 0o600 }); }
      catch (err) { if (err.code !== 'EEXIST') return null; }
    }
    const installation_id = value();
    if (!/^[a-zA-Z0-9_-]{32}$/.test(installation_id)) return null;
    return { installation_id, version: app.getVersion() };
  } catch { return null; }
}
module.exports = { installationStats };
