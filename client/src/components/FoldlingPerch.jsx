import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FOLDLING_CAST } from './foldling-cast.js';
import { canWanderIn, nextVisitor, visitorLine } from './foldling-wander.js';
import { canStageFoldlings, FOLDLING_MOBILE_STAGE } from './foldling-surface.js';
import OrbitBuddy from './OrbitBuddy.jsx';

const EDITING = ':is(input, textarea, select, [contenteditable]:not([contenteditable="false"])):focus';
const OBSTRUCTION = '[role="dialog"], [role="alertdialog"], .chat.has-open';
const delay = (min, max) => min + Math.floor(Math.random() * (max - min + 1));

/** One roaming visitor for the shell; it follows navigation without following user data. */
export default function FoldlingPerch({ view, suspended, homePerch }) {
  const eligible = canWanderIn(view) && (view !== 'home' || !!homePerch);
  const [note, setNote] = useState(null);
  const [visitor, setVisitor] = useState('orbit');
  const current = useRef('orbit');
  const visited = useRef(new Set(['orbit']));
  const hasSpoken = useRef(false);
  const nextAfter = useRef(0);
  const lastLine = useRef('');
  const serial = useRef(0);
  const slot = useRef(null);

  useEffect(() => {
    if (!eligible || suspended) return;
    const phone = window.matchMedia(FOLDLING_MOBILE_STAGE);
    const root = document.documentElement;
    let timer;
    let expiry;
    const clear = () => { clearTimeout(timer); clearTimeout(expiry); };
    function schedule(ms) {
      clearTimeout(timer);
      timer = setTimeout(visit, ms);
    }
    function enabled() {
      return canStageFoldlings() && !document.hidden && !root.matches('[data-no-playful], [data-simple]');
    }
    function visit() {
      if (!enabled()) return;
      const b = slot.current?.getBoundingClientRect();
      if (!b?.width || b.top < 0 || b.bottom > (window.visualViewport?.height ?? innerHeight)
        || root.matches('[data-phone-keyboard]') || document.querySelector(EDITING)
        || Array.from(document.querySelectorAll(OBSTRUCTION)).some(el => el.getClientRects().length)) {
        schedule(delay(9000, 14000));
        return;
      }
      if (Date.now() < nextAfter.current) {
        schedule(nextAfter.current - Date.now());
        return;
      }
      const character = hasSpoken.current ? nextVisitor(current.current, visited.current) : current.current;
      current.current = character;
      setVisitor(character);
      const line = visitorLine(view, character, lastLine.current);
      lastLine.current = line;
      hasSpoken.current = true;
      setNote({ view, line, id: ++serial.current });
      nextAfter.current = Date.now() + delay(43000, 68000);
      expiry = setTimeout(() => setNote(null), 9500);
      schedule(nextAfter.current - Date.now());
    }
    function restart() {
      clear();
      setNote(null);
      if (enabled()) schedule(Math.max(nextAfter.current - Date.now(), delay(6800, 11900)));
    }
    function editing(event) {
      if (event.target.matches(EDITING) || event.target.closest(OBSTRUCTION)) setNote(null);
    }
    restart();
    phone.addEventListener('change', restart);
    window.addEventListener('qc:ease', restart);
    document.addEventListener('visibilitychange', restart);
    document.addEventListener('focusin', editing);
    return () => {
      clear();
      phone.removeEventListener('change', restart);
      window.removeEventListener('qc:ease', restart);
      document.removeEventListener('visibilitychange', restart);
      document.removeEventListener('focusin', editing);
    };
  }, [view, eligible, suspended]);

  if (!eligible) return null;
  const speaking = !suspended && note?.view === view;
  const buddy = FOLDLING_CAST[visitor];
  const ornament = (
    <span className="foldling-perch" ref={slot} aria-hidden="true" data-foldling-room={view}>
      <span className="foldling-arrival" key={view}>
        <span className="foldling-note" key={speaking ? note.id : 0} data-speaking={speaking ? '' : undefined}>
          {speaking && <span className="foldling-quote"><b>{buddy.name}</b><span>{note.line}</span></span>}
          <OrbitBuddy kind={buddy.kind} still={suspended} greeting={speaking} />
        </span>
      </span>
    </span>
  );
  return view === 'home' ? createPortal(<>
    <span className="foldling-stop-label"><small>FOLDLING TRAIL</small><b>{buddy.name} stopped by</b></span>
    {ornament}
  </>, homePerch) : ornament;
}
