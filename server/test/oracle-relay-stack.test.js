// The Oracle relay stack people upload (deploy/oracle/agram-relay-oracle.zip) must match the files beside it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const dir = path.join(import.meta.dirname, '..', '..', 'deploy', 'oracle');
test('the uploadable Oracle relay zip is up to date (rebuild it with deploy/oracle/make-zip.py)', () => {
  const zip = fs.readFileSync(path.join(dir, 'agram-relay-oracle.zip'));
  for (const f of ['main.tf', 'variables.tf', 'outputs.tf', 'relay-setup.sh']) {
    assert.ok(zip.includes(fs.readFileSync(path.join(dir, f))), `${f} in the zip is out of date`);
  }
});
test('the relay setup script leaves only the three Terraform values for Terraform to fill in', () => {
  const s = fs.readFileSync(path.join(dir, 'relay-setup.sh'), 'utf8');
  const holes = [...s.matchAll(/[$%]\{([^}]*)\}/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(holes)].sort(), ['max_kbps', 'turn_domain', 'turn_secret']);
});
