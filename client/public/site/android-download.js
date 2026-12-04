(() => {
  const repo = 'saumit-querocura/saumit-qc-project';
  const tag = 'agram-android';
  const status = document.getElementById('android-status');
  const install = document.getElementById('android-install');
  const fail = () => {
    status.textContent = 'The signed installer is unavailable right now. You can still use Agram in your browser.';
  };
  fetch(`https://api.github.com/repos/${repo}/releases/tags/${tag}`, {
    credentials: 'omit', referrerPolicy: 'no-referrer',
    signal: typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(8000) : undefined,
  })
    .then(response => {
      if (!response.ok) throw new Error('No Android release');
      return response.json();
    })
    .then(release => {
      if (release?.tag_name !== tag || release.draft !== false || release.prerelease !== false) return fail();
      const version = /^Agram for Android v([1-9]\d{0,2}\.\d{1,3}\.\d{1,3})$/.exec(release.name)?.[1];
      if (!version || !Array.isArray(release.assets)) return fail();
      const name = `Agram-Android-${version}.apk`;
      const url = `https://github.com/${repo}/releases/download/${tag}/${name}`;
      const apk = release.assets.find(asset => asset.name === name && asset.state === 'uploaded'
        && Number.isSafeInteger(asset.size) && asset.size > 0 && asset.browser_download_url === url
        && /^sha256:[0-9a-f]{64}$/.test(asset.digest));
      if (!apk) return fail();
      install.href = url;
      document.getElementById('android-checksum').textContent = apk.digest.slice(7);
      document.getElementById('android-checksum-box').hidden = false;
      status.textContent = `Agram ${version} · Signed APK · ${(apk.size / 1e6).toFixed(1)} MB`;
      install.hidden = false;
    })
    .catch(fail);
})();
