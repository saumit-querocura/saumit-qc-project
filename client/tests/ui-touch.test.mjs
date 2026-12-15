import test from 'node:test';
import assert from 'node:assert/strict';
import { pressPoint } from '../src/ui-touch.js';

const rect = { left: 100, top: 40, right: 220, bottom: 80, width: 120, height: 40 };

test('the press ring starts where the button was pressed and grows to its far corner', () => {
  assert.deepEqual(pressPoint(rect, 110, 50), { x: 10, y: 10, reach: Math.ceil(Math.hypot(110, 30)) });
});

test('a press from the keyboard (or outside the box) starts the ring in the middle', () => {
  assert.deepEqual(pressPoint(rect, 0, 0), { x: 60, y: 20, reach: Math.ceil(Math.hypot(60, 20)) });
});
