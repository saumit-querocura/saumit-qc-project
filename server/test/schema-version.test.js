// Team databases are upgraded only when their stored version differs from SCHEMA_VERSION.
// If initTeamSchema changes and SCHEMA_VERSION doesn't, existing teams never get the change
// (2.29.0 went out that way and every team's task list failed). This test catches that.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';

const source = fs.readFileSync(new URL('../src/db.js', import.meta.url), 'utf8');
const start = source.indexOf('function initTeamSchema(d) {');
const end = source.indexOf('const MAX_OPEN');
const version = Number(source.match(/export const SCHEMA_VERSION = (\d+);/)?.[1]);
const expected = JSON.parse(fs.readFileSync(new URL('./fixtures/team-schema.json', import.meta.url), 'utf8'));

test('a change to the team schema comes with a new SCHEMA_VERSION', () => {
  assert.ok(start > 0 && end > start, 'initTeamSchema not found in src/db.js');
  const sha256 = crypto.createHash('sha256').update(source.slice(start, end).replace(/\r\n/g, '\n')).digest('hex');
  if (sha256 === expected.sha256) return assert.equal(version, expected.version, 'SCHEMA_VERSION changed: update test/fixtures/team-schema.json');
  assert.notEqual(version, expected.version,
    'initTeamSchema changed but SCHEMA_VERSION did not: raise SCHEMA_VERSION in src/db.js so existing teams get the change');
  assert.fail(`Team schema and SCHEMA_VERSION both changed: set test/fixtures/team-schema.json to {"version": ${version}, "sha256": "${sha256}"}`);
});
