/** Original character turnarounds, drawn in a common 112 × 96 frame.
 * Each pose has its own head, torso and separately movable cloth or paper pieces.
 */
function Veylo({ face }) {
  return <>
    <g className="folling-loose-part"><path className="cast-orbit back" d="M11 46C2 33 38 24 68 24c26 0 40 5 36 12-4 9-29 16-59 18" /></g>
    <g className="cast-left-hand"><path className="ob-token" d="M41 59c-10-3-18 2-19 8-.5 4 4 6.5 8 4.5l13-7Z"/><path className="cast-glint" d="M25 65q4-4 9-4"/></g>
    <g className="cast-right-hand"><path className="ob-token" d="M70 57c7-6 15-4 19 .5 2.7 2.7 1 6.9-3 7.5l-15-1.8Z"/><path className="cast-glint" d="M75 58q5-2 9 .4"/></g>
    <path className="ob-fold cast-left-foot" d="M45 71c-5 2-8 5-8 8 0 3 4 4 8 3l9-4Z"/>
    <path className="ob-fold cast-right-foot" d="M63 71c5 1 8 4 9 7 1 4-3 5-7 4l-8-4Z"/>
    <path className="ob-body cast-torso" d="M37 58c1-8 11-12 21-12 12 0 22 7 22 17 0 10-8 16-22 16-15 0-22-5-22-14 0-2 0-4 1-7Z"/>
    <path className="cast-inlay" d="M46 65c3-4 14-5 20-1 4 3 3 8-1 10-5 2-14 1-18-1-3-2-3-5-1-8Z"/>
    <path className="cast-etch" d="M57 65v8m-4-4h8"/>
    <path className="cast-ink-deep cast-collar" d="M37 60c3 0 12 4 20 4 9 0 18-3 23-6l-2-5-39 1Z"/>
    <g className="folling-head-hinge"><g className="cast-head">
      <path className="cast-bevel" d="M24 39c0-16 13-29 31-31 16-2 31 7 34 22 4 16-6 29-19 33-16 4-33 0-41-10-3-4-5-9-5-14Z"/>
      <path className="ob-body" d="M24 37C24 21 37 8 55 6c16-2 31 7 34 22 4 16-6 29-19 33-16 4-33 0-41-10-3-4-5-9-5-14Z"/>
      <path className="ob-fold" d="M30 24C36 13 48 6 61 6l-7 8q-12 1-24 10Z"/>
      <path className="cast-glint" d="M32 27c5-8 11-14 22-16"/>
      {face}
    </g></g>
    <g className="folling-loose-part"><path className="cast-orbit front" d="M8 40c-3 9 10 15 29 15 13 1 24-1 31-2"/></g>
    <circle className="cast-spark" cx="92" cy="26" r="2.6"/><path className="cast-glint cast-fine" d="M94 15l2-3m2 8 4-1"/>
  </>;
}

function Mimri({ face }) {
  return <>
    <g className="cast-left-hand"><path className="ob-token" d="M42 59c-9-3-20 3-21 9 0 4 5 6 10 4l13-6Z"/><path className="cast-glint" d="M25 67q4-4 9-4"/></g>
    <g className="cast-right-hand"><path className="ob-token" d="M70 59c8-5 17-2 21 3 2 4-2 7-6 6l-16-4Z"/></g>
    <path className="ob-fold cast-left-foot" d="M47 73c-6 1-11 5-10 9 1 4 7 4 12 2l8-4Z"/>
    <path className="ob-fold cast-right-foot" d="M65 73c5 1 10 3 12 7 1 3-2 6-7 5l-12-4Z"/>
    <path className="ob-body cast-torso" d="M39 58c4-7 12-10 20-10 12 0 20 9 21 19 0 10-9 16-23 16-13 0-21-5-23-13-1-4 1-8 5-12Z"/>
    <path className="cast-inlay" d="M45 66c3-7 14-9 22-6 9 4 9 12 1 16-9 5-20 2-24-3-2-2-1-5 1-7Z"/>
    <path className="cast-etch" d="M53 70q5 4 12-2m-7 2q-2-6-6-6m7 6q4-6 9-5"/>
    <g className="folling-head-hinge"><g className="cast-head">
      <path className="cast-bevel" d="M24 42c0-15 12-27 28-29 18-3 34 7 37 21 4 16-10 30-28 32-17 2-35-5-37-21Z"/>
      <path className="ob-body" d="M24 39c0-15 12-27 28-29 18-3 34 7 37 21 4 16-10 30-28 32-17 2-35-5-37-21Z"/>
      <g className="folling-loose-part"><path className="ob-fold ob-leaf cast-leaf left" d="M54 21C37 24 27 13 27 3c13-2 25 4 27 18Z"/>
      <path className="ob-token ob-leaf cast-leaf right" d="M56 22c2-13 13-20 27-19-1 13-12 22-27 19Z"/>
      <path className="cast-glint ob-leaf" d="M32 6q11 3 17 12m12-.7c5-6 11-10 18-11"/></g>
      <path className="cast-glint" d="M32 30c-4 4-5 8-5 11"/>
      <path className="cast-etch" d="M29 52q5 4 10 5m-9-1 4 3"/>
      {face}
    </g></g>
  </>;
}

function Pelliko({ face }) {
  return <>
    <g className="cast-left-hand"><path className="ob-token" d="M43 57C31 55 24 51 17 52c0 13 11 20 25 16Z"/><path className="cast-glint" d="M21 56q7 5 15 6"/></g>
    <g className="cast-right-hand"><path className="ob-token" d="M73 59c9-6 18-8 24-7 0 8-7 15-24 16Z"/><path className="cast-glint" d="M79 62q10-6 14-6"/></g>
    <path className="ob-fold cast-left-foot" d="M43 72c-5 1-9 5-9 8 1 4 6 6 10 4l10-4Z"/>
    <path className="ob-fold cast-right-foot" d="M65 73c6 0 11 4 12 7 1 4-4 6-8 5l-12-4Z"/>
    <path className="ob-body cast-torso" d="M35 65c0-11 11-19 24-19 13 0 21 7 22 18 1 10-7 17-22 18-15 1-25-7-24-17Z"/>
    <path className="cast-strap" d="M42 59 63 78q7-1 12-6L51 55Z"/>
    <g className="folling-loose-part"><g className="ob-letter cast-satchel"><path className="cast-inlay" d="M48 65q11-2 22 .5l1 9q-10 4-22 1Z"/><path className="cast-etch" d="m49 66 11 6 10-5m-2 5h-2"/></g></g>
    <g className="folling-head-hinge"><g className="cast-head">
      <path className="cast-bevel" d="M24 36c5-16 23-26 43-26 13 0 20 5 28 5l-7 10c5 8 3 18-3 25-7 10-23 15-38 13-15-2-28-11-23-27Z"/>
      <path className="ob-body" d="M24 34C29 18 47 8 67 8c13 0 20 5 28 5l-7 10c5 8 3 18-3 25-7 10-23 15-38 13-15-2-28-11-23-27Z"/>
      <path className="ob-fold" d="M26 29C40 14 51 8 67 8c11 0 21 4 28 5l-21 8q-18-7-48 8Z"/>
      <path className="cast-glint" d="M32 27q16-13 32-15m-33 34q3 6 9 9"/>
      {face}
    </g></g>
  </>;
}

function Brackit({ face }) {
  return <>
    <g className="cast-left-hand"><path className="ob-token" d="M40 57c-10-1-18 5-17 11 1 4 5 5 9 3l12-7Z"/></g>
    <g className="cast-right-hand"><path className="ob-token" d="M73 58c10-3 18 3 16 9-1 4-6 4-10 1l-10-6Z"/></g>
    <path className="ob-fold cast-left-foot" d="M44 73c-6 1-10 5-9 9 1 4 6 5 11 3l9-4Z"/>
    <path className="ob-fold cast-right-foot" d="M65 73c6 1 9 4 10 8 1 4-4 6-9 4l-9-4Z"/>
    <path className="ob-body cast-torso" d="M36 62q1-8 11-11 17-5 29 3 6 4 6 12 0 16-21 17-25 1-25-15Z"/>
    <path className="cast-inlay" d="M47 63q10-3 22 0l-1 12q-11 4-21-.5Z"/>
    <path className="cast-etch" d="M52 68h12m-12 3h8m-12 5q12 2 19-1"/>
    <g className="folling-head-hinge"><g className="cast-head">
      <path className="ob-token ob-folio" d="M28 19q1-9 11-11l36-3q10-.5 12 8l2 29-11 12-44 4Z"/>
      <path className="cast-inlay ob-folio" d="M27 21q0-8 9-10l39-3q9-.5 10 7l1 30-12 13-40 2Z"/>
      <path className="cast-etch ob-folio" d="m32 20 48-7m-47 10 49-7m-48 10 48-7"/>
      <path className="cast-bevel" d="M25 24q0-9 11-10l36-3q14-1 16 10l1 24q1 11-11 15l-37 4q-15 0-17-12Z"/>
      <path className="ob-body" d="M25 22q0-9 11-10l36-3q14-1 16 10l1 24q1 11-11 15l-37 4q-15 0-17-12Z"/>
      <path className="ob-fold" d="M25 23q-1-10 11-11l9-1-2 46-8 4q-12-2-11-12Z"/>
      <path className="cast-glint" d="M29 24q0-7 8-8m-7 11-1 17"/>
      <g className="folling-loose-part"><path className="cast-bookmark" d="m74 10 5 .5 2 14-4-2-3 3Z"/></g>
      {face}
    </g></g>
  </>;
}

function Zivelle({ face }) {
  return <>
    <g className="folling-loose-part"><g className="cast-ribbon"><path className="ob-token" d="M49 53C29 54 21 62 12 62c-4 0-8-2-10-4 1 8 11 13 23 10-5 3-9 3-15 3 10 7 24 4 34-2l14-11Z"/><path className="cast-glint" d="M8 63c12 4 23-1 32-4"/></g></g>
    <g className="cast-left-hand"><path className="ob-token" d="M42 59c-10 0-18 6-17 11 1 3 5 4 8 2l13-8Z"/></g>
    <g className="cast-right-hand"><path className="ob-token" d="M72 57c9-6 18-5 20 1 1 3-3 6-7 6l-14-1Z"/></g>
    <path className="ob-fold cast-left-foot" d="M46 73c-5 3-7 6-6 9 1 4 5 5 9 3l8-5Z"/>
    <path className="ob-fold cast-right-foot" d="M66 73c5 0 8 2 9 6 0 4-4 6-8 5l-10-4Z"/>
    <path className="ob-body cast-torso" d="M40 59c4-8 11-13 18-13 12 0 20 7 20 17 0 9-7 17-20 19-12 2-23-3-23-10 0-5 2-9 5-13Z"/>
    <path className="cast-strap" d="M39 59q10 4 36-1l-2 7q-17 9-37 .5Z"/>
    <path className="cast-inlay" d="m62 64 5 4-5 6-6-4Z"/>
    <g className="folling-head-hinge"><g className="cast-head">
      <path className="cast-bevel" d="M27 39c2-12 11-22 21-25C58 10 68 5 76 3l-1 11c12 2 17 12 15 20-3 16-19 29-37 30-18 1-29-10-26-25Z"/>
      <path className="ob-body" d="M27 37c2-12 11-22 21-25C58 8 68 3 76 1l-1 11c12 2 17 12 15 20-3 16-19 29-37 30-18 1-29-10-26-25Z"/>
      <path className="ob-fold" d="M30 31C37 17 50 12 76 1l-3 13q-18-1-43 17Z"/>
      <path className="cast-glint" d="M36 28q8-9 22-14m-26 25q-1 6 2 10"/>
      <path className="cast-spark ob-marks" d="M80 9l2 4 4 1-4 2-1 4-2-4-4-1 4-2z"/>
      {face}
    </g></g>
  </>;
}

const BODY = {
  orbit: { draw: Veylo, face: 'translate(1 -5)', id: 'moon-suit' },
  sprig: { draw: Mimri, face: 'translate(-8 -7)', id: 'seed-coat' },
  pip: { draw: Pelliko, face: 'translate(-9 -4)', id: 'courier-suit' },
  stack: { draw: Brackit, face: 'translate(-8 -8)', id: 'book-jacket' },
  comet: { draw: Zivelle, face: 'translate(-11 -4)', id: 'ribbon-suit' },
};

export function FoldlingBody({ character, children }) {
  const { draw: Drawing, face, id } = BODY[character];
  return <g className="foldling-body" data-body={id}>
    <Drawing face={<g className="cast-face-anchor" transform={face}>{children}</g>} />
  </g>;
}
