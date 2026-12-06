import { useId } from 'react';

// Face sheets have different planes, eye shapes and gestures. Measurements stay in the
// existing SVG coordinate system so the small header art and larger scenes share one rig.
const faces = {
  orbit: {
    shell:'M36 36q8-8 23-8 13-1 18 9 4 11-5 19-7 6-20 5-17-1-20-11-2-8 4-14Z',
    rim:'M36 38q10-9 24-8 9 0 14 6', eyes:[[45,43,6.4,7.1,-9],[63,41.5,7.1,7.6,12]],
    brow:'M39 34q6-3 11-.8m7-.9q7-3 12-.2', gaze:[1,-.2], cheek:[[37.8,50],[70,48]],
    smile:'M48 52q6 5 12-1', laugh:'M47 50q7 3 14-.9-1 9-8 8-4-.6-6-7.1Z', lower:'M51 56q3-1 6 .2', hush:[55,53],
  },
  sprig: {
    shell:'M51 41q11-6 27-6 7 0 8 7-1 10-10 17-9 6-19 4-10-2-11-10-1-8 5-12Z',
    rim:'M51 42q11-5 23-5 6-.5 9 2', eyes:[[57.5,48,5.5,6.35,-13],[73,44.5,6.6,6.9,18]],
    brow:'M52 41q4.5-2.6 9-.7m7-3q4-2.4 8-.7', gaze:[.6,.15], cheek:[[51.8,54],[78,50.8]],
    smile:'M60 55q3.1 4 6.1.4 3 2.1 5.4-2.1', laugh:'M59 53q7 2 14-1.3-2.5 9-8.3 8.8-4.3-.6-5.7-7.5Z', lower:'M62 58q3-1.1 6 .3', hush:[66,55],
  },
  pip: {
    shell:'M53 38q15-10 30-8 7 1 6 8-2 7-9 13-7 6-19 6-11 0-13-6-1-7 5-13Z',
    rim:'M55 38q13-7 26-7 4 0 5 2', eyes:[[61,44,5.5,4.55,-12],[76.2,39,6.2,6.8,20]],
    brow:'M56 37q4-2.3 7-1m8-4q4.1-2.5 7-1.6', gaze:[1.4,-.4], cheek:[[55,50.5],[80,45.2]],
    smile:'M63 51q6 3 12-5', laugh:'M63 49q6 0 12-4-1 7-5 9-4 1-7-5Z', lower:'M67 52q2-1 5-.8', hush:[70,50],
  },
  stack: {
    shell:'M51 46q8-5 26-6 6 0 7 7l-1 9q-2 6-8 8-8 3-20 2-7 0-8-8l.7-7q.5-3 3.3-5Z',
    rim:'M51 47q9-4 25-5 5 0 6 3.5', eyes:[[57.5,53,5.1,5,-6],[73.6,50.5,5.7,5.5,-7]],
    brow:'M53 45.5q4-2.2 8-1.4m7.5-.2q5-2.5 9.3-1.6', gaze:[.6,1], cheek:[[52.8,59.5],[79,57]],
    smile:'M62 60q4 2.6 8-2', laugh:'M61 58q5.6 2 11-1.2-1.3 7.8-6.2 7.3-3.4-.4-4.8-6.1Z', lower:'M64 62q2.6-1.4 5.3-.8', hush:[66,60],
  },
  comet: {
    shell:'M55 44q8-6 18-16 5-5 10-2 8 4 5 13-2 8-11 16-8 6-16 6-9-1-10-8-1-4 4-9Z',
    rim:'M55 46q9-7 19-17 5-4 9-1', eyes:[[62.8,46.7,5.5,6.2,30],[76.9,37.9,6.7,7.1,35]],
    brow:'M57.5 41q2.2-4.4 6.1-4.6m7-3q2-4.1 6.4-5', gaze:[1.3,-.8], cheek:[[57,52.6],[81.8,44]],
    smile:'M63 53q6.6 2 12-6', laugh:'M62 51q7 .9 13-5 .2 8.1-5.4 11-5.1 2.1-7.6-6Z', lower:'M66 55q2.7-2.1 6-2.3', hush:[69,51],
  },
};

export function FoldlingFace({ character, pose = 'rest' }) {
  const id = 'cast-' + useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const spec = faces[character];
  const closed = pose === 'sleepy' || pose === 'blink';
  const delighted = pose === 'delighted';
  const wide = pose === 'surprised';
  return (
    <g className="folling-face-aim"><g className="foldling-face" data-face={character} data-expression={pose}>
      <defs>
        <linearGradient id={id+'-plane'} x2=".35" y2="1">
          <stop className="face-plane-light" /><stop offset=".67" className="face-plane-mid" /><stop offset="1" className="face-plane-shadow" />
        </linearGradient>
        <radialGradient id={id+'-eye'} cx=".33" cy=".23" r=".76">
          <stop stopColor="#fff" /><stop offset=".7" stopColor="#eef7ff" /><stop offset="1" stopColor="#b8cfe0" />
        </radialGradient>
        <radialGradient id={id+'-iris'} cx=".32" cy=".31" r=".75">
          <stop className="face-iris-light" /><stop offset=".72" className="face-iris-mid" /><stop offset="1" stopColor="#172644" />
        </radialGradient>
      </defs>
      <path className="face-plane-depth" d={spec.shell} transform="translate(0 1.5)" />
      <path className="face-plane" fill={`url(#${id}-plane)`} d={spec.shell} />
      <path className="face-rim" d={spec.rim} />
      {spec.cheek.map(([x,y]) => <g key={x}>
        <ellipse className="foldling-cheek" cx={x} cy={y} rx="3.15" ry="1.9" transform={`rotate(-14 ${x} ${y})`} />
        <path className="face-freckle" d={`M${x-1} ${y-.35}h.1m2-.45h.1`} />
      </g>)}
      <path className="foldling-eyes foldling-brows" d={spec.brow} />
      {spec.eyes.map(([x,y,rx,ry,tilt], i) => (
        <g key={x} transform={`translate(${x} ${y}) rotate(${tilt})`}>
          {closed ? <path className="face-lid" d={`M${-rx*.78} .5q${rx*.76} ${ry*.8} ${rx*1.56} -.55`} />
            : <><path className="face-lid folling-blink-lid" d={`M${-rx*.78} .5q${rx*.76} ${ry*.70} ${rx*1.56} -.55`} />
            <g transform={delighted ? 'translate(0 1.15) scale(1 .87)' : wide ? 'scale(1.04 1.12)' : undefined}>
              <g className="face-eye-open"><ellipse className="face-eye-socket" rx={rx+.25} ry={ry+.55} cy=".55" />
              <ellipse className="face-sclera" fill={`url(#${id}-eye)`} rx={rx} ry={ry} />
              <g className="face-pupil-track"><g data-gaze-tilt={tilt}><g transform={`translate(${spec.gaze[0]} ${spec.gaze[1]})`}>
                <ellipse className="face-iris" fill={`url(#${id}-iris)`} rx={rx*.66} ry={ry*.73} />
                <ellipse className="face-pupil" rx={rx*.37} ry={ry*.48} />
                <circle className="face-catchlight" cx={-rx*.21} cy={-ry*.29} r={rx*.23} />
                <circle className="face-catchlight secondary" cx={rx*.23} cy={ry*.24} r={rx*.105} />
              </g></g></g>
              {character === 'comet' && i === 1 && <path className="face-twinkle" d="M1-4.2l.65 1.45 1.45.65-1.45.65L1 0l-.65-1.45-1.45-.65 1.45-.65Z" />}
              {character === 'sprig' && i === 1 && <path className="face-lash" d="M4.4-5.1l1.1-1.6m0 3.1 1.8-1.05" />}</g>
            </g></>}
          {character === 'stack' && <rect className="foldling-frames" x={-rx-1.25} y={-ry-1.2} width={2*rx+2.5} height={2*ry+2.4} rx="2.65" />}
        </g>
      ))}
      {character === 'stack' && <path className="foldling-frames" d="M64 52q1.5-2 3.5-.8" />}
      {wide ? <ellipse className="face-mouth face-open" cx={spec.hush[0]} cy={spec.hush[1]} rx="2.7" ry="3.25" />
        : <path className={`face-mouth ${delighted ? 'face-open' : ''}`} d={closed ? `M${spec.hush[0]-2.2} ${spec.hush[1]}q2.3-1.3 4.5-.4` : delighted ? spec.laugh : spec.smile} />}
      {delighted && <path className="face-tongue" d={spec.lower} />}
    </g></g>
  );
}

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
    <path key={name} className={`foldling-flair flair-${name}`} d={d} strokeLinejoin="round" strokeLinecap="round" />
  ));
}
