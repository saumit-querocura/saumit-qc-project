/** Only the production application ID and explicitly configured production signing certificates. */
export function androidAssetLinks(value) {
  const fingerprints = String(value || '').trim().split(/\s*,\s*/).map(fingerprint => fingerprint.toUpperCase());
  if (fingerprints.some(fingerprint => !/^(?:[\dA-F]{2}:){31}[\dA-F]{2}$/.test(fingerprint))) return [];
  return [{
    relation: ['delegate_permission/common.handle_all_urls'],
    target: {
      namespace: 'android_app',
      package_name: 'com.querocura.agram',
      sha256_cert_fingerprints: [...new Set(fingerprints)],
    },
  }];
}
