import test from 'node:test';
import assert from 'node:assert/strict';
import { rippleGeometry } from '../src/theme-ripple.js';

test('the new look spreads from where it was just picked, far enough to cover the window', () => {
  const now = 10_000;
  const g = rippleGeometry({ x: 100, y: 50, at: now - 200 }, 1000, 800, now);
  assert.equal(g.x, 100);
  assert.equal(g.y, 50);
  assert.equal(g.radius, Math.ceil(Math.hypot(900, 750))); // to the far corner
});

test('with no recent press (a keyboard pick) it spreads from the middle', () => {
  const now = 10_000;
  for (const press of [null, { x: 100, y: 50, at: now - 5000 }, { x: 1200, y: 50, at: now }]) {
    const g = rippleGeometry(press, 1000, 800, now);
    assert.deepEqual([g.x, g.y], [500, 400]);
    assert.equal(g.radius, Math.ceil(Math.hypot(500, 400)));
  }
});
