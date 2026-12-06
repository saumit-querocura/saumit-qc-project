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

// Each greeting is directed in beats, but the spring blends between them.
// Brackit stays planted; Zivelle has room for a proper little jump.
const greetings = {
  orbit: { windup: .105, flight: .22, height: 5, tuck: .092, landing: .10, tilt: -6.5 },
  sprig: { windup: .145, flight: .17, height: 2.8, tuck: .074, landing: .064, tilt: 5.5 },
  pip: { windup: .079, flight: .195, height: 5.6, tuck: .078, landing: .078, tilt: -8 },
  stack: { windup: .13, flight: .20, height: 0, tuck: .048, landing: .036, tilt: 8.5 },
  comet: { windup: .11, flight: .29, height: 10.4, tuck: .13, landing: .142, tilt: 9 },
};
const smooth = x => x * x * (3 - 2 * x);
// Tickled: a fast, fading wriggle with little hiccup hops. Cheering: two happy bounces.
const TICKLE = .95;
const CHEER_HOP = .3;
function tickleTargets(beat, age) {
  const u = age / TICKLE;
  if (u >= 1) return null;
  const fade = 1 - smooth(u);
  const wiggle = Math.sin(u * Math.PI * 2 * 6.5);
  const hiccup = Math.abs(Math.sin(u * Math.PI * 2 * 3.25));
  return { height: -Math.max(2.2, beat.height * .32) * hiccup * fade, squash: .058 * hiccup * fade, lean: Math.abs(beat.tilt) * 1.15 * wiggle * fade };
}
function cheerTargets(character, beat, age) {
  const hop = Math.floor(age / CHEER_HOP);
  if (hop > 1) {
    const impact = (age - 2 * CHEER_HOP) / .12;
    return impact >= 1 ? null : { height: 0, squash: beat.landing * (1 - smooth(impact)), lean: 0 };
  }
  const u = (age - hop * CHEER_HOP) / CHEER_HOP;
  const arc = 4 * u * (1 - u);
  // Brackit doesn't jump; he gives a very dignified double nod instead.
  const height = character === 'stack' ? 0 : Math.max(4, beat.height) * (hop ? 1.25 : .85);
  return { height: -height * arc, squash: height ? -.07 * arc : .06 * arc, lean: beat.tilt * (hop ? -.7 : .7) * arc };
}
/** Body targets for a reaction `age` seconds in. `kind`: 'hello' (default), 'aside' (or true), 'tickle', 'cheer'. */
export function greetingTargets(character, age, kind = false) {
  const beat = greetings[character];
  if (kind === 'tickle') return tickleTargets(beat, age);
  if (kind === 'cheer') return cheerTargets(character, beat, age);
  // An aside is a brief reaction to the other speaker, rather than a second jump.
  if (kind === true || kind === 'aside') {
    const u = age / .26;
    if (u >= 1) return null;
    const nod = Math.sin(Math.PI * u);
    return { height: 0, squash: .031 * nod, lean: beat.tilt * .53 * nod };
  }
  if (age < beat.windup) {
    const down = smooth(age / beat.windup);
    return { height: 0, squash: beat.tuck * down, lean: -.40 * beat.tilt * down };
  }
  const flightAge = age - beat.windup;
  if (flightAge < beat.flight) {
    const u = flightAge / beat.flight;
    const arc = 4 * u * (1 - u);
    return {
      height: -beat.height * arc,
      squash: beat.height ? -.062 * arc : .035 * arc,
      lean: beat.tilt * arc,
    };
  }
  const impact = (flightAge - beat.flight) / .105;
  if (impact >= 1) return null;
  const contact = 1 - smooth(impact);
  return { height: 0, squash: beat.landing * contact, lean: -.22 * beat.tilt * contact };
}
