import { useEffect, useId, useRef, useState } from 'react';
import './tour-guide.css';

const BEATS = [
  ['twirl', 'A little hello'],
  ['sway', 'Find your people'],
  ['hop', 'Make the first move'],
  ['rise', 'Meet your day'],
  ['tiptoe', 'One step at a time'],
  ['slide', 'See the whole board'],
  ['scoop', 'Look a little closer'],
  ['sway', 'Pass it along'],
  ['hop', 'Say hello'],
  ['scoop', 'Keep things together'],
  ['tiptoe', 'Find it again'],
  ['rise', 'Catch up'],
  ['slide', 'See the big picture'],
  ['twirl', 'Make it yours'],
];

export function TourGuide({ index, last, cheering }) {
  const stage = useRef(null);
  const [present, setPresent] = useState(false);
  useEffect(() => {
    const node = stage.current;
    let visible = typeof IntersectionObserver !== 'function';
    const refresh = () => setPresent(visible && !document.hidden);
    const observer = visible ? null : new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; refresh(); });
    observer?.observe(node);
    refresh();
    document.addEventListener('visibilitychange', refresh);
    return () => { observer?.disconnect(); document.removeEventListener('visibilitychange', refresh); };
  }, []);
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const [beat, cue] = last ? ['bow', 'Take a bow'] : cheering ? ['rise', 'You found it!'] : BEATS[index] || BEATS[0];
  return <div className="tivetti-stage" ref={stage} data-beat={beat} data-present={present ? '' : undefined}>
    <div className="tivetti-dance" key={`${index}:${beat}`} aria-hidden="true">
      <svg className="tivetti-art" viewBox="0 0 142 106" fill="none" focusable="false">
        <defs>
          <linearGradient id={id+'hood'} x1="0" y1="0" x2=".75" y2="1">
            <stop stopColor="#fff2b5"/><stop offset=".5" stopColor="#f9ac61"/><stop offset="1" stopColor="#c76372"/>
          </linearGradient>
          <linearGradient id={id+'coat'} x1="0" y1="0" x2=".89" y2="1">
            <stop stopColor="#baf7f3"/><stop offset=".50" stopColor="#55c7d5"/><stop offset="1" stopColor="#3c568d"/>
          </linearGradient>
          <linearGradient id={id+'face'} x2="0" y2="1">
            <stop stopColor="#fff9e8"/><stop offset="1" stopColor="#ffd7c1"/>
          </linearGradient>
        </defs>
        <ellipse cx="69" cy="96" rx="31" ry="4" fill="#091330" opacity=".45"/>
        <g className="tivetti-breath"><g className="tivetti-actor" stroke="#202d53" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round">
          <path className="tivetti-trail" d="M49 67C31 66 17 54 12 56c5 8 16 15 27 18l11 1Z" fill="#a6b9fb"/>
          <path className="tivetti-foot-left" d="M64 82c-7 4-16 9-12 12 4 3 12-.5 18-6z" fill="#ffc982"/>
          <path className="tivetti-foot-right" d="M74 82c3 8 11 10 16 9 4-1 4-4 1-6l-10-6z" fill="#ffc982"/>
          <path className="tivetti-arm-left" d="M55 65c-8 1-17-3-19-7-2-4-6-5-8-2-2 5 6 15 22 16Z" fill={`url(#${id}coat)`}/>
          <g className="tivetti-arm-right">
            <path d="M82 66c6-.5 12-8 14-12 2-4 6-4 8-1 2 4-3 15-14 20Z" fill={`url(#${id}coat)`}/>
            <path d="m101 53 16-17" stroke="#ffe0a0" strokeWidth="2.8"/>
            <path className="tivetti-wand" d="m118 25 2.5 6.6 6.6 2.5-6.6 2.5-2.5 6.6-2.5-6.6-6.6-2.5 6.6-2.5Z" fill="#fff1a8" stroke="#846884"/>
          </g>
          <path d="M54 65q6-11 20-10 12 1 16 15 4 13-9 17-14 5-26-1-8-4-1-21Z" fill={`url(#${id}coat)`}/>
          <path d="M56 67q13 5 26-2l-3 7q-9 7-24 1Z" fill="#eaf9ff" strokeWidth="1.1"/>
          <path d="m73 74 4 4-4 4-4-4Z" fill="#fff3aa" strokeWidth="1.1"/>
          <g className="tivetti-head">
            <path d="M39 46c-3-19 10-31 21-35L62 3l7 6c7 0 13 1 18 5l10-3-1 13c6 10 4 24-5 33-9 9-25 12-36 8-10-4-14-10-16-19Z" fill={`url(#${id}hood)`}/>
            <path d="M46 38c6-12 19-17 33-13 9 2 15 9 15 17-1 12-11 21-26 21-12 0-22-7-23-17Z" fill={`url(#${id}face)`}/>
            <path d="M47 29q6-10 16-13m20 2 6 4" stroke="#fff3c9" strokeWidth="2.3"/>
            <path d="M54 38q4-4 9-3m13 0q4-2 8 1" stroke="#97566b"/>
            <g className="tivetti-eyes"><ellipse cx="59" cy="44" rx="5.8" ry="6.5" fill="#fff7ed"/>
            <ellipse cx="81" cy="42" rx="6.4" ry="7" fill="#fff7ed"/>
            <g className="tivetti-pupils">
              <ellipse cx="60" cy="44" rx="3.3" ry="4.4" fill="#386f91"/>
              <ellipse cx="82" cy="42" rx="3.5" ry="4.7" fill="#386f91"/>
              <circle cx="59.3" cy="42.4" r="1.4" fill="white" stroke="none"/>
              <circle cx="81.3" cy="40.2" r="1.6" fill="white" stroke="none"/>
            </g></g>
            <path d="M64 52q6 4 13-1-1 7-7 7-3 0-6-6Z" fill="#472d54"/>
            <path d="M69 56q2-1 5-.4" stroke="#fb99ab" strokeWidth="1.35"/>
            <ellipse cx="53" cy="52" rx="3.4" ry="1.6" fill="#eb91a5" stroke="none"/>
            <ellipse cx="86" cy="49" rx="3.4" ry="1.6" fill="#eb91a5" stroke="none"/>
          </g>
        </g></g>
        <g className="tivetti-stars" fill="#fff4b4">
          <path d="m22 28 1.5 4 4 1.5-4 1.5-1.5 4-1.5-4-4-1.5 4-1.5Z"/>
          <path d="m119 66 1.4 3.6 3.6 1.4-3.6 1.4L119 76l-1.4-3.6L114 71l3.6-1.4Z"/>
          <circle cx="109" cy="17" r="1.7"/><circle cx="32" cy="43" r="1.2"/>
        </g>
      </svg>
    </div>
    <div className="tivetti-caption">
      <span>YOUR GUIDE</span>
      <strong>Tivetti</strong>
      <span className="tivetti-cue">{cue}</span>
    </div>
  </div>;
}
