import assert from 'node:assert/strict';
import { test } from 'node:test';
import { androidAssetLinks } from '../src/android-app-links.js';

const first = Array(32).fill('AB').join(':');
const second = Array(32).fill('10').join(':');

test('Android does not trust any app signer by default or with invalid configuration', () => {
  for (const invalid of [undefined, '', ' ', 'abc', 'AA'.repeat(32), first + ',invalid', first + ',']) {
    assert.deepEqual(androidAssetLinks(invalid), []);
  }
});

test('Android asset links authorize only the configured production signers', () => {
  assert.deepEqual(androidAssetLinks(` ${first.toLowerCase()}, ${second},${first} `), [{
    relation: ['delegate_permission/common.handle_all_urls'],
    target: {
      namespace: 'android_app',
      package_name: 'com.querocura.agram',
      sha256_cert_fingerprints: [first, second],
    },
  }]);
});
