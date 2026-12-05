/** Original Agram characters for quiet or completed states. Copy carries the meaning. */
const CHARACTER = { rest: 'orbit', plan: 'sprig', mail: 'pip', board: 'stack', done: 'comet' };

function Face({ x, y, happy = false }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <ellipse className="ob-blush" cx="-11" cy="7" rx="3.1" ry="1.6" />
      <ellipse className="ob-blush" cx="11" cy="7" rx="3.1" ry="1.6" />
      <path className="ob-ink" d={happy ? 'M-9 1q2.5-5 5 0m8 0q2.5-5 5 0' : 'M-7 0v2m14-2v2'} />
      <path className="ob-ink" d="M-3 7q3 4 6 0" />
    </g>
  );
}

function Orbit() {
  return (
    <>
      <path className="ob-orbit" d="M17 48c-8 6-11 10-9 14 3 6 24 4 47-4s40-20 38-26c-1-4-10-5-19-3" />
      <circle className="ob-body" cx="47" cy="39" r="23" />
      <path className="ob-light" d="M30 31c3-7 8-10 14-11" />
      <Face x={47} y={38} />
      <path className="ob-orbit ob-orbit-front" d="M8 62c3 6 24 4 47-4 8-3 16-6 22-10" />
      <path className="ob-token" d="M86 23l2.4 6.6L95 32l-6.6 2.4L86 41l-2.4-6.6L77 32l6.6-2.4z" />
    </>
  );
}

function Sprig() {
  return (
    <>
      <path className="ob-orbit" d="M51 39c1-9 3-16 7-22" />
      <path className="ob-token" d="M54 28c1-11 8-17 19-17-1 11-8 16-19 17Z" />
      <path className="ob-token" d="M52 31c-9 0-16-6-17-17 11 1 17 7 17 17Z" />
      <path className="ob-body" d="M29 39h45l-4 20c-1 5-4 8-9 8H42c-5 0-8-3-9-8l-4-20Z" />
      <rect className="ob-token" x="26" y="34" width="51" height="10" rx="5" />
      <Face x={51} y={51} />
      <path className="ob-orbit" d="M81 57q8 4 10-4m-66 1q-7 3-11-2" />
    </>
  );
}

function Pip() {
  return (
    <>
      <path className="ob-orbit" d="M12 43h14m-9 9h9m65 3h9m-4 7h5" />
      <g transform="rotate(-9 56 44)">
        <rect className="ob-body" x="27" y="27" width="57" height="36" rx="10" />
        <path className="ob-orbit ob-orbit-front" d="m30 34 19 11a13 13 0 0 0 13 0l19-11" />
        <Face x={56} y={51} />
        <path className="ob-token" d="M78 27c1-5 7-5 8 0 3-3 8 0 6 4-2 3-8 5-8 5s-8-5-6-9Z" />
      </g>
    </>
  );
}

function Stack() {
  return (
    <>
      <rect className="ob-token" x="40" y="22" width="39" height="43" rx="8" transform="rotate(9 59 44)" />
      <rect className="ob-body" x="28" y="25" width="42" height="44" rx="8" transform="rotate(-7 49 47)" />
      <rect className="ob-token" x="38" y="20" width="22" height="10" rx="5" />
      <path className="ob-orbit" d="m36 37 3 3 5-6m8 3h8" />
      <Face x={48} y={49} />
      <path className="ob-orbit" d="M21 54q-7-2-8-7m70 3q7-2 10-8" />
    </>
  );
}

function Comet() {
  return (
    <>
      <path className="ob-orbit" d="M13 50l16-5m-13 15 20-7m-11 14 17-7" />
      <path className="ob-body" d="M62 14c2-3 6-2 7 1l5 12 13 1c4 0 6 4 3 7L80 45l3 13c1 4-3 7-6 5l-12-7-12 7c-3 2-7-1-6-5l3-13-10-10c-3-3-1-7 3-7l13-1 6-13Z" />
      <Face x={65} y={39} happy />
      <path className="ob-token" d="M30 24l2 4 4 1-4 2-2 4-2-4-4-2 4-1z" />
      <path className="ob-orbit" d="M96 49v8m-4-4h8" />
    </>
  );
}

const DRAWING = { rest: Orbit, plan: Sprig, mail: Pip, board: Stack, done: Comet };

export default function OrbitBuddy({ kind = 'rest', className = '' }) {
  const Drawing = DRAWING[kind] || Orbit;
  return (
    <svg className={`orbit-buddy ${className}`} data-buddy={kind} data-character={CHARACTER[kind] || CHARACTER.rest}
      viewBox="0 0 112 83" width="112" height="83" fill="none" aria-hidden="true" focusable="false">
      <ellipse className="ob-shadow" cx="53" cy="74" rx="29" ry="4" />
      <Drawing />
      <path className="ob-orbit" d="M94 13v8m-4-4h8M18 25v6m-3-3h6" />
      <circle className="ob-blush" cx="100" cy="62" r="2.5" />
    </svg>
  );
}
