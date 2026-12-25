import { useId } from 'react';
import { FOLLING_ART } from './folling-art.js';

// The face is drawn live over the rendered head, so eyes can follow, blink and change with every pose. Positions
// come from the 3D scene; only the character of each face is set here.
const MOOD = {
  orbit: { tilt: [-3, 3], gaze: [.8, 0], eye: [.93, 1.1], smile: 'open' },
  sprig: { tilt: [-4, 4], gaze: [.6, .3], eye: [.95, 1.06], smile: 'cat' },
  pip: { tilt: [-5, 5], gaze: [1, -.3], eye: [.92, 1.12], smile: 'open' },
  stack: { tilt: [0, 0], gaze: [-.6, .4], eye: [.84, .98], smile: 'soft' },
  comet: { tilt: [-5, 6], gaze: [.9, -.5], eye: [.94, 1.12], smile: 'open' },
};
const curve = ([a, b, c]) => `M${a}Q${(2 * b[0] - (a[0] + c[0]) / 2).toFixed(1)} ${(2 * b[1] - (a[1] + c[1]) / 2).toFixed(1)} ${c}`;

export function FoldlingFace({ character, pose = 'rest' }) {
  const id = 'cast-' + useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const art = FOLLING_ART[character];
  const mood = MOOD[character];
  const closed = pose === 'sleepy' || pose === 'blink';
  const delighted = pose === 'delighted';
  const wide = pose === 'surprised';
  const rx = art.eyer * mood.eye[0], ry = art.eyer * mood.eye[1];
  const [mx, my] = art.mouth[1], w = (art.mouth[2][0] - art.mouth[0][0]) / 2;
  const open = delighted || (mood.smile === 'open' && !closed);
  const h = w * (delighted ? 1.25 : .95);
  return (
    <g className="folling-face-aim"><g className="foldling-face" data-face={character} data-expression={pose}>
      <defs>
        <radialGradient id={id+'-eye'} cx=".42" cy=".36" r=".72">
          <stop stopColor="#fff" /><stop offset=".62" stopColor="#f7faff" /><stop offset="1" stopColor="#c3d0ea" />
        </radialGradient>
        <radialGradient id={id+'-iris'} cx=".5" cy=".74" r=".82">
          <stop className="face-iris-light" /><stop offset=".52" className="face-iris-mid" /><stop offset="1" className="face-iris-deep" />
        </radialGradient>
        <radialGradient id={id+'-blush'}><stop className="face-blush" stopOpacity=".62" /><stop offset="1" className="face-blush" stopOpacity="0" /></radialGradient>
      </defs>
      {art.cheek.map(([x, y]) => <ellipse key={x} className="foldling-cheek" fill={`url(#${id}-blush)`} cx={x} cy={y} rx="4.6" ry="3.4" />)}
      <path className="foldling-eyes foldling-brows" d={art.brow.map(curve).join('')} transform={wide ? 'translate(0 -1.6)' : delighted ? 'translate(0 -.8)' : undefined} />
      {art.eyes.map(([x, y], i) => (
        <g key={x} transform={`translate(${x} ${y}) rotate(${mood.tilt[i]})`}>
          {closed ? <path className="face-lid" d={`M${-rx*.8} 0q${rx*.8} ${ry*.62} ${rx*1.6} 0`} />
            : <><path className="face-lid folling-blink-lid" d={`M${-rx*.8} 0q${rx*.8} ${ry*.55} ${rx*1.6} 0`} />
            <g transform={delighted ? 'translate(0 .5) scale(1 .94)' : wide ? 'scale(1.05 1.1)' : undefined}>
              <g className="face-eye-open"><ellipse className="face-eye-socket" rx={rx+.35} ry={ry+.35} cy=".45" />
              <ellipse className="face-sclera" fill={`url(#${id}-eye)`} rx={rx} ry={ry} />
              <g className="face-pupil-track"><g data-gaze-tilt={mood.tilt[i]}><g transform={`translate(${mood.gaze[0]} ${mood.gaze[1]})`}>
                <ellipse className="face-iris" fill={`url(#${id}-iris)`} rx={rx*.64} ry={ry*.66} />
                <ellipse className="face-pupil" rx={rx*.37} ry={ry*.41} />
                <ellipse className="face-catchlight" cx={-rx*.22} cy={-ry*.27} rx={rx*.21} ry={ry*.2} />
                <circle className="face-catchlight secondary" cx={rx*.26} cy={ry*.3} r={rx*.1} />
              </g></g></g>
              {!wide && <path className="face-upper-lid" d={`M${-rx*1.03} ${-ry*.22}A${rx*1.06} ${ry*1.06} 0 0 1 ${rx*1.03} ${-ry*.22}Q0 ${-ry*(delighted ? .86 : 1)} ${-rx*1.03} ${-ry*.22}Z`} />}
              {character === 'sprig' && <path className="face-lash" d={i ? `M${rx*.86} ${-ry*.62}l1.9-1.4M${rx*1.03} ${-ry*.3}l2.1-.8` : `M${-rx*.86} ${-ry*.62}l-1.9-1.4M${-rx*1.03} ${-ry*.3}l-2.1-.8`} />}</g>
            </g></>}
          {character === 'stack' && <g className="foldling-frames"><rect x={-rx-1.5} y={-ry-1.1} width={2*rx+3} height={2*ry+2.2} rx="3.6" /><path className="frames-shine" d={`M${-rx-.3} ${-ry*.2}v${-ry*.35}`} /></g>}
        </g>
      ))}
      {character === 'stack' && <path className="foldling-frames" d={`M${art.eyes[0][0]+rx+1.6} ${art.eyes[0][1]-1.2}q${(art.eyes[1][0]-art.eyes[0][0]-2*rx-3.2)/2}-1.9 ${art.eyes[1][0]-art.eyes[0][0]-2*rx-3.2}-.3`} />}
      {wide ? <ellipse className="face-mouth face-open" cx={mx} cy={my} rx="2.4" ry="2.9" />
        : closed ? <path className="face-mouth" d={`M${mx-2.2} ${my-1.2}q2.2 1.7 4.4 0`} />
        : open ? <><path className="face-mouth face-open" d={`M${mx-w*.82} ${my-h*.62}q${w*.82} ${h*.3} ${w*1.64} 0 0 ${h*1.18}-${w*.82} ${h*1.18}t-${w*.82}-${h*1.18}Z`} />
          <ellipse className="face-tongue" cx={mx} cy={my+h*.3} rx={w*.42} ry={h*.18} /></>
        : mood.smile === 'cat' ? <path className="face-mouth" d={`M${mx-w*.8} ${my-1.8}q${w*.36} ${w*.72} ${w*.8} 0q${w*.44} ${w*.72} ${w*.8} 0`} />
        : <path className="face-mouth" d={`M${mx-w*.8} ${my-1.8}q${w*.8} ${w*.85} ${w*1.6} 0`} />}
    </g></g>
  );
}

// Little extras that would otherwise land on the rendered face.
const CLEAR_OF_FACE = { rosette: 'translate(-46 -2)', moon: 'translate(8 -8)', hat: 'translate(0 -19)', page: 'translate(8 0)' };
const flairs = {
  orbit: [
    ['moon', 'M94 14c3 0 6 3 6 6 0 4-3 7-7 7-4 0-7-3-7-7 0-2 1-4 3-5-1 4 2 7 5 7 2 0 3-1 4-3-2 1-5-1-4-5z'],
    ['sneeze', 'M90 17v12m-6-6h12M102 31l4 3m-3-18 4-2M87 37l2 3'],
    ['halo', 'M8 34C14 16 73 6 96 14s-17 21-51 23M87 7l2 4m-17-4 1-4'],
  ],
  sprig: [
    ['curtain', 'M67 53c-7-17 4-27 24-28-2 15-11 24-24 28zm1-1q5-12 15-20'],
    ['dew', 'M83 9c3 6 7 9 7 13a7 7 0 0 1-14 0c0-4 4-7 7-13zm1 17q2-1 2-3'],
    ['heart', 'M86 23c-3-3-7-7-6-10 1-4 6-4 8-1 3-3 8-1 8 2 0 3-5 7-10 9z'],
  ],
  pip: [
    ['return', 'M57 26l14-4 5 12-14 4zm1 1 9 4 5-8'],
    ['boop', 'M80 15l24-6-12 18-2-9zm10 3 14-9M77 22l-6 3m8 2-4 3'],
    ['stamp', 'm85 13 12-3 4 12-12 3zm3 4 9-2m-7 6 4-1'],
  ],
  stack: [
    ['tabs', 'm44 18 10-2 4 12-10 2zm17-6 10 2-2 13-10-2zm16 8 8 5-6 10-8-5z'],
    ['hat', 'm47 34 14-22 25 16-29 11zm0 0 17-9 22 3m-25-16 3 13'],
    ['page', 'm77 10 16 4-6 14-16-4zm1 7 9 2m-10 2 6 1'],
  ],
  comet: [
    ['rosette', 'M53 23l4-10 4 10 11 1-8 7 3 10-10-6-9 6 3-10-8-7zm22-8 4-4m-5 28 4 5'],
    ['five', 'M90 36q-3-3 0-5l2 2V22q1-3 3-1l1 7 2-9q2-2 3 1l-1 8 3-5q3-1 3 2l-4 12q-6 5-12-1z'],
    ['tail', 'M12 35c-7 7 3 9 15 4s10-10-1-7m-12 16-6 2m10 1-3 4M78 8l2-5m2 7 5-1'],
  ],
};

export function FoldlingFlair({ character }) {
  return flairs[character].map(([name, d]) => (
    <g key={name} transform={CLEAR_OF_FACE[name]}><path className={`foldling-flair flair-${name}`} d={d} strokeLinejoin="round" strokeLinecap="round" /></g>
  ));
}
