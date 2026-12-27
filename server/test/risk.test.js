import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agram-risk-'));
process.env.QC_DATA_DIR = dir;
const { calculateTaskRisk, taskRisk } = await import('../src/risk.js');
const { zonedTime } = await import('../src/db.js');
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

test('a new task is on track; it is called behind only after a fair share of the time', () => {
  const now = Date.now(), iso = (ms) => new Date(ms).toISOString();
  const at = (share, extra = {}) => {
    const end = new Date(now + 30 * 864e5);
    const task = { status: 'todo', created_at: iso(now), due_date: iso(end).slice(0, 10), due_time: '12:00', progress_pct: 0, ...extra };
    const deadline = zonedTime(task.due_date, task.due_time);
    return taskRisk(task, now + share * (deadline - now)).risk_level;
  };
  assert.equal(at(0.001), 'on_track');
  assert.equal(at(0.2), 'on_track');
  assert.equal(at(0.3), 'watch');
  assert.equal(at(0.3, { progress_pct: 30 }), 'on_track');
  assert.equal(at(0.7), 'high');
  assert.equal(at(0.9), 'critical');
});

test('Journey level thresholds follow the proposed curve', () => {
  assert.equal(levelForXp(0).level, 1);
  assert.equal(levelForXp(49).level, 1);
  assert.equal(levelForXp(50).level, 2);
  assert.equal(levelForXp(500).level, 5);
  assert.equal(levelForXp(500).rank, 'Explorer');
});

process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
