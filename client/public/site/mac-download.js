(() => {
  const root = 'https://github.com/saumit-querocura/saumit-qc-project/releases/download/agram-macos/';
  const status = document.getElementById('mac-status');
  const panel = document.getElementById('mac-installers');
  const releaseURL = 'https://api.github.com/repos/saumit-querocura/saumit-qc-project/releases/tags/agram-macos';
  fetch(releaseURL, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(6000) })
    .then(response => response.ok ? response.json() : null)
    .then(release => {
      if (!release || release.tag_name !== 'agram-macos' || release.draft !== false || release.prerelease !== false) return;
      const version = /^Agram for Mac v(\d+\.\d+\.\d+)$/.exec(release.name)?.[1];
      if (!version || !Array.isArray(release.assets)) return;
      const files = ['arm64', 'x64'].map(arch => ({ arch, name: `Agram-mac-${version}-${arch}.dmg` }));
      // Only show the advertised version once both signed artifacts are uploaded. Never
      // navigate to an arbitrary URL from the remote response or use injected HTML.
      if (!files.every(({name}) => release.assets.some(asset =>
        asset.name === name && asset.state === 'uploaded' && asset.size > 0 &&
        asset.browser_download_url === root + name))) return;
      for (const {arch, name} of files) document.getElementById(`mac-${arch}`).href = root + name;
      status.textContent = `Agram ${version} for macOS · Apple-notarized installers`;
      panel.hidden = false;
    })
    .catch(() => {});
})();
