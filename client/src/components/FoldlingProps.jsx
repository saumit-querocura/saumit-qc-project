// The furniture sits behind the actor; carried props and the blanket sit in front.
export function FoldlingProps({ scene, layer }) {
  if (layer === 'behind') {
    if (scene !== 'sprig-couch-nap') return null;
    return <g className="cast-stage-prop stage-couch" data-prop="couch">
      <path fill="#9b795c" d="M24 80h8l-1 10h-4zm52 0h8l-2 10h-4z"/>
      <path fill="#7293c4" d="M17 66q-2-16 12-20 26-6 52 0 12 3 12 17l-2 14H21z"/>
      <path fill="#b5caec" d="M23 63q-1-10 8-12 24-5 48 0 8 2 8 10l-2 11H24z"/>
      <path className="prop-detail" d="m26 69 57-1m-31-18v7m6-7v7"/>
      <path fill="#809ed0" d="M13 66q-2-7 6-9 7-.8 9 7l1 11h52l1-11q2-8 9-7 8 2 6 9l-2 17q-1 4-8 4H23q-8 0-8-5z"/>
      <path fill="#c3d5f2" d="M28 74q22-5 53-1l1 6H28z"/>
      <path className="prop-detail" d="M18 62q5-2 6 3m64 0q1-5 5-3m-70 21h62"/>
    </g>;
  }
  if (scene === 'orbit-lightbulb') return <g transform="translate(17 -3)"><g className="cast-stage-prop stage-lightbulb" data-prop="bulb">
    <circle className="prop-light" cx="86" cy="35" r="15" fill="#fff1a1" stroke="none"/>
    <g className="prop-bulb-case">
      <path fill="#ffe69b" d="M79 44q0-3-3-6-4-5-.4-10 4-6 10-4 7 1 8 8 1 4-3 8l-3 4Z"/>
      <path className="prop-detail" d="m80 44 1-8 3 1 3-2-1 9M78 32q.7-3 4-4"/>
      <path fill="#96adcc" d="M79 44h9v5q-4 5-8 0z"/>
      <path className="prop-detail" d="m80 46 7-.5m-6 3 6-.5"/>
      <path className="prop-rays" d="m84 17 .2-4m-12 9-3-3m26 4 3-3m-24 19-3 2m24-3 3 2"/>
    </g>
  </g></g>;
  if (scene === 'sprig-couch-nap') return <g className="cast-stage-prop stage-blanket" data-prop="blanket">
    <path fill="#e7adbc" d="M34 69q13-5 27-2l15 3 2 12q-16 6-34 1l-10-2z"/>
    <path className="prop-detail" d="M39 71q10 1 15 4m9-2 9 2m-31 3 6 1m-.5 4 1.5 3m6-1 1 3m6-2 .5 2.5"/>
    <path fill="#ffebc0" d="m50 74 3 1 2-2 1 3 3 1-3 2-1 3-2-2-3 .5 1-3z"/>
  </g>;
  if (scene === 'stack-book') return <g className="cast-stage-prop stage-book" data-prop="book">
    <path fill="#7194bc" d="m38 59 11-1 8 4 8-4 12 1-5 21-15 2-13-2z"/>
    <path fill="#ffedc9" d="M39 57q11-3 18 4 9-7 20-4l-5 20q-10-1-15 4-6-4-13-3z"/>
    <path className="prop-detail" d="M57 62v17m-13-15q5-1 9 2m-8 3q5-.5 8 1m-6 3 6 1m8-8q5-4 10-3m-10 8q4-3 9-3"/>
    <path className="prop-book-page" fill="#fff5db" d="M57 62q6-7 14-7l-1 17q-8 1-13 9z"/>
    <path fill="#f3a97c" d="m57 77 3-2 1 9-2-1-2 2z"/>
  </g>;
  if (scene === 'pip-stargift') return <g className="cast-stage-prop stage-gift" data-prop="parcel">
    <path fill="#eeabc5" d="m67 62 8-5 15 3-1 15-10 6-14-4z"/>
    <path fill="#ffeacb" d="m66 62 13 3 11-5v4l-11 6-13-3z"/>
    <path fill="#ffcf7b" d="m74 59 5-2 4 3-1 18-4 2 1-14z"/>
    <path className="prop-detail" d="M78 61q-7-2-5-5 2-2 6 3 2-7 5-5 2 3-5 7"/>
    <path className="prop-gift-star" fill="#fff4ac" d="m76 45 2-5 2 5 5 2-5 2-2 5-2-5-5-2z"/>
  </g>;
  if (scene === 'comet-crayon') return <g transform="translate(-27 -4)"><g className="cast-stage-prop stage-crayon" data-prop="crayon">
    <path className="prop-crayon-line" d="m30 29 5-14 6 14 14 2-10 9 2 14-12-7-12 7 2-14-10-9z"/>
    <path className="prop-crayon-tip" fill="#f5bf83" d="m66 64 13-21 5-1 1 5-13 21-7 3z"/>
    <path className="prop-detail" d="m78 46 6 3m-17 12 5 4"/>
  </g></g>;
  return null;
}
