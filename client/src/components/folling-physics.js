// A small, bounded damped Hooke spring. Substeps keep the same feel on both
// high-refresh screens and slow devices, without catching up after suspension.
export function stepSpring(axis, goal, seconds, stiffness, damping) {
  let rest = Math.max(0, Math.min(seconds, .05));
  while (rest > 1e-8) {
    const dt = Math.min(rest, 1 / 120);
    axis.v += (stiffness * (goal - axis.x) - damping * axis.v) * dt;
    axis.x += axis.v * dt;
    rest -= dt;
  }
  if (Math.abs(axis.x - goal) < .003 && Math.abs(axis.v) < .025) {
    axis.x = goal;
    axis.v = 0;
    return false;
  }
  return true;
}

// A soft dead zone and a unit-length cap keep the irises in their sockets.
export function aimFolling(dx, dy) {
  const distance = Math.hypot(dx, dy);
  if (distance <= 8) return [0, 0];
  const strength = Math.min(1, (distance - 8) / 168);
  return [dx / distance * strength, dy / distance * strength];
}
