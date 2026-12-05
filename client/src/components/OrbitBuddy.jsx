import { useId, useRef } from 'react';
import { FOLDLING_CAST } from './foldling-cast.js';
import './foldling-cinematic.css';
import { useFoldlingRoutine } from './foldling-routines.js';
import './foldling-routines.css';
import { FoldlingFace, FoldlingFlair } from './FoldlingDetails.jsx';
import './foldling-expression.css';

/** Agram's Foldlings: paper-fold silhouettes with little clock notches.
 * These are decorative; the UI text carries all state and action.
 */
const CHARACTER = { rest: 'orbit', plan: 'sprig', mail: 'pip', board: 'stack', done: 'comet' };

function Orbit() {
  // A scout built around the negative space of a folded A, with one offset lens.
  return (
    <>
      <path className="ob-orbit" d="M16 59c-8 0-11-3-7-8 8-9 38-15 68-13 20 1 29 5 26 11-4 7-32 12-57 12" />
      <path className="ob-body" d="M46 14q7-5 13 1l22 26-14 24H37L23 47Z" />
      <path className="ob-token" d="m53 15 28 26-20 3-14-17-15 14-9 6 23-33q4-3 7 1Z" />
      <path className="ob-fold" d="m37 65 12-15 12-6 6 21Z" />
      <path className="ob-orbit ob-orbit-front" d="M9 51c-4 5-1 8 7 8 8 1 19 0 28-2" />
      <path className="ob-marks" d="M83 24l6-4m-3 10 6-1M35 70h10m17 0h8" />
    </>
  );
}
function Sprig() {
  // A day planner that unfolds out of a seed-shaped page, not a face on a flowerpot.
  return (
    <>
      <path className="ob-body" d="M54 39 28 22l-9 22 16 19 19 4 25-8 13-27-22-6Z" />
      <path className="ob-fold" d="m54 39-26-17 4 27 22 18Z" />
      <path className="ob-token" d="m54 39 16-13 22 6-23 15-15 20Z" />
      <path className="ob-fold ob-leaf" d="M48 37c-12-2-15-13-11-24 12 2 19 12 16 25Z" />
      <path className="ob-token ob-leaf" d="M54 40c0-13 9-22 22-24-1 13-11 23-22 24Z" />
      <path className="ob-light ob-leaf" d="M55 37l13-14m-19 11-8-14" />
      <path className="ob-marks" d="m83 48 5-4m-8 12 4-3m-58 0-4-5M60 18v-6" />
    </>
  );
}
function Pip() {
  // A folded courier with a side-facing visor and a tucked letter in its shoulder.
  return (
    <>
      <path className="ob-body" d="m23 53 14-25 25-10 15 9 15 1-14 21-3 13-21 2-21-3Z" />
      <path className="ob-token" d="m37 28 24-10 16 9 15 1-23 12-18-7-17 8Z" />
      <path className="ob-fold" d="M23 53 40 39l29 1-15 24-21-3Z" />
      <path className="ob-body ob-letter" d="m35 37 17 5-4 12-17-4Z" />
      <path className="ob-orbit ob-letter" d="m35 39 6 7 9-3" />
      <path className="ob-orbit" d="M25 61 13 65m15 1-9 4" />
      <path className="ob-marks" d="m24 30-12 2m13 4-7 1m73 8 7-2" />
    </>
  );
}
function Stack() {
  // A tiny archivist carrying two loose folios, grounded on uneven paper feet.
  return (
    <>
      <path className="ob-token ob-folio" d="M24 30 47 22l16 7-23 7Z" />
      <path className="ob-fold ob-folio" d="m19 39 21-8 20 8-22 9Z" />
      <path className="ob-body" d="m36 35 32-8 18 8 3 22-15 11-33-1-10-12Z" />
      <path className="ob-token" d="m36 35 17 9 33-9-18-8Z" />
      <path className="ob-fold" d="m41 67 12-23 5 22Z" />
      <path className="ob-ink" d="M44 67l-3 5h7m27-5 3 5h6" />
      <path className="ob-marks" d="m89 37 9-5m-7 11 7-2m-18 21 4-3m-54-7-6 2" />
    </>
  );
}
function Comet() {
  // A rising check-ribbon; split tails and a lit notch mark the three-step finish.
  return (
    <>
      <path className="ob-body" d="m20 49 15-11 17 10 28-28 16 8-22 31-18 8-22-8-12 7 5-12Z" />
      <path className="ob-token" d="m52 48 28-28 16 8-28 21-12 18-7-12Z" />
      <path className="ob-fold" d="m20 49 15-11 17 10-3 7-15-2-7 1Z" />
      <path className="ob-marks" d="m81 11 2 4m5-7 1 6m6-2-1 6M17 43l-8 5m11 12-11 5m75-15 7-4" />
    </>
  );
}

const DRAWING = { rest: Orbit, plan: Sprig, mail: Pip, board: Stack, done: Comet };

export default function OrbitBuddy({ kind = 'rest', className = '', still = false, greeting = false }) {
  const Drawing = DRAWING[kind] || Orbit;
  const character = CHARACTER[kind] || CHARACTER.rest;
  const artId = 'fold-' + useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const ref = useRef(null);
  const routine = useFoldlingRoutine(ref, character, still);
  return (
    <svg ref={ref} className={`orbit-buddy ${className}`} data-buddy={kind} data-character={character} data-character-name={FOLDLING_CAST[character].name} data-routine={routine?.name}
      style={{
        '--cast-body': `url(#${artId}-base)`,
        '--cast-facet': `url(#${artId}-fold)`,
        '--fold-routine-time': routine ? `${routine.duration}ms` : undefined,
      }}
      viewBox="0 0 112 83" width="112" height="83" fill="none" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={artId+'-base'} x2=".78" y2="1">
          <stop className="cast-paper-light" /><stop offset=".54" className="cast-paper-mid" /><stop offset="1" className="cast-paper-deep" />
        </linearGradient>
        <linearGradient id={artId+'-fold'} x1=".13" x2=".8" y2="1">
          <stop className="cast-fold-edge" /><stop offset=".36" className="cast-fold-mid" /><stop offset="1" className="cast-fold-deep" />
        </linearGradient>
      </defs>
      <ellipse className="ob-shadow" cx="54" cy="76" rx="29" ry="3" />
      <g className="ob-figure">
        <Drawing />
        <FoldlingFace character={character} pose={greeting ? 'delighted' : routine?.pose} />
      </g>
      <FoldlingFlair character={character} />
      <g className="ob-dream" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M82 23h8l-8 7h8" /><path d="M95 10h11l-11 9h11" />
      </g>
    </svg>
  );
}
