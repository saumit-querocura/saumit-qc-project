import { FOLLING_ART } from './folling-art.js';

/** The five Follings, rendered in 3D and split into the pieces that move on their own: head, body, arms, feet and
 * whatever each one wears. Every piece is a small picture placed in the common 112 × 96 frame, so the rig can turn
 * an arm at its shoulder or a head at its neck. The eyes and mouth are drawn live on top (FoldlingDetails.jsx).
 */
const FILES = import.meta.glob('../assets/follings/*.webp', { eager: true, query: '?url&no-inline', import: 'default' });

function Piece({ of, part }) {
  const [x, y, width, height] = FOLLING_ART[of].at[part];
  return <image href={FILES[`../assets/follings/${of}-${part}.webp`]} x={x} y={y} width={width} height={height} preserveAspectRatio="none" />;
}
const pivot = ([x, y]) => ({ transformBox: 'view-box', transformOrigin: `${x}px ${y}px` });

function Limbs({ of }) {
  const { shoulder, hip } = FOLLING_ART[of];
  return <>
    <g className="cast-left-hand" style={pivot(shoulder[0])}><Piece of={of} part="left-hand" /></g>
    <g className="cast-right-hand" style={pivot(shoulder[1])}><Piece of={of} part="right-hand" /></g>
    <g className="cast-left-foot" style={pivot(hip[0])}><Piece of={of} part="left-foot" /></g>
    <g className="cast-right-foot" style={pivot(hip[1])}><Piece of={of} part="right-foot" /></g>
  </>;
}
// The unpainted outline keeps the body's shape available to hit-testing and to tests.
function Torso({ of, outline }) {
  return <g><Piece of={of} part="torso" /><path className="cast-torso" d={outline} fill="none" /></g>;
}
function Head({ of, face, before, children }) {
  return <g className="folling-head-hinge"><g className="cast-head" style={pivot(FOLLING_ART[of].neck)}>
    {before}
    <Piece of={of} part="head" />
    {children}
    {face}
  </g></g>;
}

function Veylo({ face }) {
  return <>
    <g className="folling-loose-part"><g className="cast-orbit back"><path className="orbit-glow" d="M5 40C4 27 26 22 54 23s50 9 49 21" /><path d="M5 40C4 27 26 22 54 23s50 9 49 21" /></g></g>
    <Torso of="orbit" outline="M41 60h30v24H41Z" />
    <Limbs of="orbit" />
    <Head of="orbit" face={face} />
    <g className="folling-loose-part"><g className="cast-orbit front"><path className="orbit-glow" d="M5 40c2 12 24 19 51 19s47-5 47-15" /><path d="M5 40c2 12 24 19 51 19s47-5 47-15" /><circle className="orbit-bead" cx="96" cy="52" r="2.7" /></g></g>
  </>;
}
function Mimri({ face }) {
  const leaf = pivot(FOLLING_ART.sprig.leaf);
  return <>
    <Torso of="sprig" outline="M43 65h26v19H43Z" />
    <Limbs of="sprig" />
    <Head of="sprig" face={face} before={<g className="folling-loose-part">
      <g className="ob-leaf cast-leaf left" style={leaf}><Piece of="sprig" part="leaf-left" /></g>
      <g className="ob-leaf cast-leaf right" style={leaf}><Piece of="sprig" part="leaf-right" /></g>
    </g>} />
  </>;
}
function Pelliko({ face }) {
  return <>
    <Torso of="pip" outline="M38 61h30v23H38Z" />
    <Limbs of="pip" />
    <g className="folling-loose-part"><g className="ob-letter cast-satchel"><Piece of="pip" part="satchel" /></g></g>
    <Head of="pip" face={face} />
  </>;
}
function Brackit({ face }) {
  return <>
    <Torso of="stack" outline="M40 60h31v24H40Z" />
    <Limbs of="stack" />
    <Head of="stack" face={face}>
      <g className="folling-loose-part"><g className="ob-folio"><g className="cast-bookmark"><Piece of="stack" part="bookmark" /></g></g></g>
    </Head>
  </>;
}
function Zivelle({ face }) {
  return <>
    <g className="folling-loose-part"><g className="cast-ribbon" style={pivot(FOLLING_ART.comet.shoulder[0])}><Piece of="comet" part="ribbon" /></g></g>
    <Torso of="comet" outline="M40 63h27v21H40Z" />
    <Limbs of="comet" />
    <Head of="comet" face={face}><g className="cast-spark ob-marks"><Piece of="comet" part="star" /></g></Head>
  </>;
}

const BODY = {
  orbit: { draw: Veylo, id: 'moon-suit' },
  sprig: { draw: Mimri, id: 'seed-coat' },
  pip: { draw: Pelliko, id: 'courier-suit' },
  stack: { draw: Brackit, id: 'book-jacket' },
  comet: { draw: Zivelle, id: 'ribbon-suit' },
};

export function FoldlingBody({ character, children }) {
  const { draw: Drawing, id } = BODY[character];
  return <g className="foldling-body" data-body={id}>
    <Drawing face={<g className="cast-face-anchor">{children}</g>} />
  </g>;
}
