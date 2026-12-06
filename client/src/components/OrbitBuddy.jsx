import { useId, useRef } from 'react';
import { FOLDLING_CAST } from './foldling-cast.js';
import './foldling-cinematic.css';
import { FoldlingBody } from './FoldlingBodies.jsx';
import './foldling-bodies.css';
import './foldling-living.css';
import { FoldlingProps } from './FoldlingProps.jsx';
import './foldling-rig.css';
import { useFoldlingRoutine } from './foldling-routines.js';
import './foldling-routines.css';
import { FoldlingFace, FoldlingFlair } from './FoldlingDetails.jsx';
import './foldling-expression.css';
import { useFoldlingLanding } from './foldling-landing.js';
import './foldling-landing.css';
import { useFollingRig } from './useFollingRig.js';

/** Agram's Foldlings: soft little bodies with folded seams and hand-drawn faces.
 * These are decorative; the UI text carries all state and action.
 */
const CHARACTER = { rest: 'orbit', plan: 'sprig', mail: 'pip', board: 'stack', done: 'comet' };

export default function OrbitBuddy({ kind = 'rest', className = '', still = false, greeting = false, reactionKey, pose, rigReaction, rigTurn }) {
  const character = CHARACTER[kind] || CHARACTER.rest;
  const artId = 'fold-' + useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const ref = useRef(null);
  const { routine, living } = useFoldlingRoutine(ref, character, still);
  const landing = useFoldlingLanding(ref, character, reactionKey, still);
  const expression = pose ?? (greeting ? 'delighted' : routine?.pose);
  useFollingRig(ref, character, living, rigReaction, rigTurn, expression, routine?.name);
  return (
    <svg ref={ref} className={`orbit-buddy ${className}`} data-buddy={kind} data-character={character} data-character-name={FOLDLING_CAST[character].name} data-routine={routine?.name} data-living={living ? '' : undefined}
      style={{
        '--cast-body': `url(#${artId}-base)`,
        '--cast-facet': `url(#${artId}-fold)`,
        '--cast-belly': `url(#${artId}-belly)`,
        '--cast-shadow': `url(#${artId}-shadow)`,
        '--fold-routine-time': routine ? `${routine.duration}ms` : undefined,
      }}
      viewBox="0 0 112 96" width="112" height="96" fill="none" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={artId+'-base'} x1=".12" y1=".02" x2=".85" y2=".97">
          <stop className="cast-paper-light" /><stop offset=".22" className="cast-paper-reflection" /><stop offset=".54" className="cast-paper-mid" /><stop offset=".84" className="cast-paper-deep" /><stop offset="1" className="cast-paper-edge" />
        </linearGradient>
        <linearGradient id={artId+'-fold'} x1=".13" x2=".8" y2="1">
          <stop className="cast-fold-edge" /><stop offset=".36" className="cast-fold-mid" /><stop offset="1" className="cast-fold-deep" />
        </linearGradient>
        <linearGradient id={artId+'-belly'} x2=".18" y2="1">
          <stop className="cast-belly-light" /><stop offset="1" className="cast-belly-warm" />
        </linearGradient>
        <radialGradient id={artId+'-shadow'}>
          <stop className="cast-ground" stopOpacity=".40" /><stop offset="1" className="cast-ground" stopOpacity="0" />
        </radialGradient>
      </defs>
      <g className="folling-shadow-hinge"><ellipse className="cast-ground-shadow" cx="56" cy="87" rx="32" ry="5.2" />
      <ellipse className="cast-contact-shadow" cx="56" cy="86.2" rx="18" ry="2.7" /></g>
      <FoldlingProps scene={routine?.name} layer="behind" />
      <g className="foldling-air"><g className="foldling-land" data-landing={landing}><g className="folling-spring"><g className="ob-figure">
        <FoldlingBody character={character}>
          <FoldlingFace character={character} pose={expression} />
        </FoldlingBody>
      </g></g></g></g>
      <FoldlingFlair character={character} />
      <FoldlingProps scene={routine?.name} layer="front" />
      <g className="ob-dream" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M82 23h8l-8 7h8" /><path d="M95 10h11l-11 9h11" />
      </g>
    </svg>
  );
}
