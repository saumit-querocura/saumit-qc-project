// Drawn in the same 112 × 83 paper coordinate space as the silhouettes.
// Each pose changes the artwork inside its own face, not an emoji pasted over it.
const portrait = {
  orbit: {
    eyes: 'M47 42v1m17-6v1', joy: 'M44 43q2.5-4 5.5-.4m12-4q2.5-4 5.5-.4',
    sleep: 'M43 43q3 3.7 6.5.3m11-4q3 3.5 6.5 0', curious: 'M45 39q2-2 5-.5m11-5q3-2 6-.6',
    smile: 'M50 50q5 6.5 11-1', happy: 'M50 49q5 2 11-1q-3 10-9 6z', tiny: 'M53 51q2.5-2 4 .2',
    o: [56, 51], cheeks: [[43, 50], [65, 45]],
  },
  sprig: {
    eyes: 'M61 46l.5 1.5m12-3.7.5 1.5', joy: 'M58 48q2.5-4.6 6-.7m7-1.5q2.5-4.6 6-.7',
    sleep: 'M57 47q3 3 7 .3m7-2.6q3 3.5 6.5.1', curious: 'm58 43 3-1m10-.1 4-2',
    smile: 'M62 54q2.5 3.4 5 0q3 2.8 5.5-1.5', happy: 'M61 53q5 2.2 11-.7q-1 7.4-6 7q-3 0-5-6.3z',
    tiny: 'M64 55q1.5-.9 3.5 0', o: [67, 55], cheeks: [[55, 51], [77, 49]],
  },
  pip: {
    eyes: 'M67 41l.6.6m10.5-4.5q2-2.3 4 .1', joy: 'M64 43q2.2-4 5-.7m8-3.4 4-2.1-3-1.1',
    sleep: 'M64 43q2.6 2.6 5.4.4m7.6-4q2 2 4.8-.5', curious: 'm64 39 3-1m10-4 4-1',
    smile: 'M67 49q3 4 7-2', happy: 'M66 48q4 1 8-2q-.5 6.5-3.8 7q-3 .6-4.2-5z',
    tiny: 'M68 49q2-1.4 4-.5', o: [70, 49], cheeks: [[62, 48], [79, 44]],
  },
  stack: {
    eyes: 'M62 49v1.2m11-3v1.2', joy: 'M59.8 50q2.3-3.6 4.6-.8m6.1-1.2q2.2-3.5 4.6-.8',
    sleep: 'M59 50q2.6 2.7 5.4-.1m6.8-1.3q2.3 2.5 5 .1', curious: 'm59 45 3-.8m8-.8 4-1.2',
    smile: 'M65 57q2.6 2.8 5.5-1', happy: 'M64 56q3 1 7-1q-1 6-4 5.8q-2.5-.2-3-4.8z',
    tiny: 'M65 57q2-.7 4-.4', o: [68, 56], cheeks: [[58, 55], [77, 53]],
  },
  comet: {
    eyes: 'M65 46l.6-.9m10.7-7.7.6-2m-1.7 1.4 2.5.7', joy: 'M62 47q1.4-4 4.7-2.5m6.3-3.3q1-4 4.9-3.6',
    sleep: 'M62.5 47.4q3.2 1.7 4.9-.6m6.2-5.8q2.3 1.1 4.4-1.8', curious: 'm61 43 2-2m10-6 3-3',
    smile: 'M66 51q4 3.2 7.5-3.5', happy: 'M65 50q4.5.7 8.5-4q-.6 7.9-4.4 8.7q-2.8.4-4.1-4.7z',
    tiny: 'M67 51q2-1.7 4-1.6', o: [70, 50], cheeks: [[60, 50], [79, 43]],
  },
};

export function FoldlingFace({ character, pose = 'rest' }) {
  const face = portrait[character];
  const closed = pose === 'sleepy' || pose === 'blink';
  const glad = pose === 'delighted';
  const wide = pose === 'surprised';
  return (
    <g className="foldling-face" data-face={character} data-expression={pose}>
      {face.cheeks.map(([cx, cy]) => <ellipse className="foldling-cheek" key={cx} cx={cx} cy={cy} rx={2.25} ry={1.25} />)}
      {character === 'stack' && <path className="foldling-frames" d="m58 47 7-1 1 6-7 1zm11-2 7-1 1 6-7 1zm-4 3 4-.7" />}
      <path className="foldling-eyes" d={closed ? face.sleep : glad ? face.joy : face.eyes} />
      {wide && <path d={face.curious} className="foldling-brows" />}
      {wide ? <ellipse cx={face.o[0]} cy={face.o[1]} rx="1.9" ry="2.25" />
        : <path d={glad ? face.happy : closed ? face.tiny : face.smile} className={glad ? 'foldling-grin' : undefined} />}
    </g>
  );
}

const flairs = {
  orbit: [
    ['sneeze', 'M90 17v12m-6-6h12M102 31l4 3m-3-18 4-2M87 37l2 3'],
    ['halo', 'M8 34C14 16 73 6 96 14s-17 21-51 23M87 7l2 4m-17-4 1-4'],
  ],
  sprig: [
    ['dew', 'M83 9c3 6 7 9 7 13a7 7 0 0 1-14 0c0-4 4-7 7-13zm1 17q2-1 2-3'],
    ['heart', 'M86 23c-3-3-7-7-6-10 1-4 6-4 8-1 3-3 8-1 8 2 0 3-5 7-10 9z'],
  ],
  pip: [
    ['boop', 'M80 15l24-6-12 18-2-9zm10 3 14-9M77 22l-6 3m8 2-4 3'],
    ['stamp', 'm85 13 12-3 4 12-12 3zm3 4 9-2m-7 6 4-1'],
  ],
  stack: [
    ['hat', 'm47 34 14-22 25 16-29 11zm0 0 17-9 22 3m-25-16 3 13'],
    ['page', 'm77 10 16 4-6 14-16-4zm1 7 9 2m-10 2 6 1'],
  ],
  comet: [
    ['five', 'M90 36q-3-3 0-5l2 2V22q1-3 3-1l1 7 2-9q2-2 3 1l-1 8 3-5q3-1 3 2l-4 12q-6 5-12-1z'],
    ['tail', 'M12 35c-7 7 3 9 15 4s10-10-1-7m-12 16-6 2m10 1-3 4M78 8l2-5m2 7 5-1'],
  ],
};

export function FoldlingFlair({ character }) {
  return flairs[character].map(([name, d]) => (
    <path key={name} className={`foldling-flair flair-${name}`} d={d} strokeLinejoin="round" strokeLinecap="round" />
  ));
}
