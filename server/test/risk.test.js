import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agram-risk-'));
process.env.QC_DATA_DIR = dir;
const { calculateTaskRisk } = await import('../src/risk.js');
const { levelForXp } = await import('../src/journey.js');

test('risk formula honors boundaries and progress', () => {
  assert.equal(calculateTaskRisk(0, 100, 50, 0), 50);
  assert.equal(calculateTaskRisk(0, 100, 75, 50), 50);
  assert.equal(calculateTaskRisk(0, 100, 50, 70), 0);
  assert.equal(calculateTaskRisk(0, 100, 101, 100), 0);
  assert.equal(calculateTaskRisk(0, 100, 101, 99), 100);
  assert.equal(calculateTaskRisk(0, 100, -1, 0), 0);
  assert.throws(() => calculateTaskRisk(1, 1, 1, 0));
  assert.throws(() => calculateTaskRisk(0, 100, 1, 101));
});

test('Journey level thresholds follow the proposed curve', () => {
  assert.equal(levelForXp(0).level, 1);
  assert.equal(levelForXp(49).level, 1);
  assert.equal(levelForXp(50).level, 2);
  assert.equal(levelForXp(500).level, 5);
  assert.equal(levelForXp(500).rank, 'Explorer');
});

process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
