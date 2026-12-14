// Offers the Gappé for Windows installer only when a published, non-preview release
// in this repository has it with a SHA-256 digest at the expected address.
(() => {
  const repo = 'saumit-querocura/saumit-qc-project';
  const tag = 'gappe-windows';
  const status = document.getElementById('gappe-status');
  const install = document.getElementById('gappe-install');
  const fail = () => {
    status.textContent = 'The Windows installer is unavailable right now. Please check back soon.';
  };
  fetch(`https://api.github.com/repos/${repo}/releases/tags/${tag}`, {
    credentials: 'omit', referrerPolicy: 'no-referrer',
    signal: typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(8000) : undefined,
  })
    .then(response => {
      if (!response.ok) throw new Error('No Windows release');
      return response.json();
    })
    .then(release => {
      if (release?.tag_name !== tag || release.draft !== false || release.prerelease !== false) return fail();
      const version = /^Gappé for Windows v([0-9]\d{0,2}\.\d{1,3}\.\d{1,3})$/.exec(release.name)?.[1];
      if (!version || !Array.isArray(release.assets)) return fail();
      const name = `Gappe-Setup-${version}-x64.exe`;
      const url = `https://github.com/${repo}/releases/download/${tag}/${name}`;
      const exe = release.assets.find(asset => asset.name === name && asset.state === 'uploaded'
        && Number.isSafeInteger(asset.size) && asset.size > 0 && asset.browser_download_url === url
        && /^sha256:[0-9a-f]{64}$/.test(asset.digest));
      if (!exe) return fail();
      install.href = url;
      install.setAttribute('download', name);
      document.getElementById('gappe-checksum').textContent = exe.digest.slice(7);
      document.getElementById('gappe-checksum-box').hidden = false;
      status.textContent = `Gappé ${version} · Windows 10 and 11 (64-bit) · ${(exe.size / 1e6).toFixed(0)} MB`;
      install.hidden = false;
    })
    .catch(fail);
})();
