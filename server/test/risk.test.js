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

test('Journey weeks turn over on the team’s Monday, including across daylight saving', async () => {
  const { journeyWeek } = await import('../src/journey.js');
  assert.deepEqual(journeyWeek(Date.parse('2026-12-06T18:29:59Z'), 'Asia/Kolkata'), {
    week_of:'2026-11-30', starts_at:'2026-11-29T18:30:00.000Z', resets_at:'2026-12-06T18:30:00.000Z', timezone:'Asia/Kolkata',
  });
  assert.equal(journeyWeek(Date.parse('2026-12-06T18:30:00Z'), 'Asia/Kolkata').week_of, '2026-12-07');
  const ny = journeyWeek(Date.parse('2026-03-08T20:00:00Z'), 'America/New_York');
  assert.equal(ny.starts_at, '2026-03-02T05:00:00.000Z');
  assert.equal(ny.resets_at, '2026-03-09T04:00:00.000Z');
});
