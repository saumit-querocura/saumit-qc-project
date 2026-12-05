import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FOLDLING_CAST } from './foldling-cast.js';
import { canWanderIn, nextVisitor, visitorLine } from './foldling-wander.js';
import { canStageFoldlings, FOLDLING_MOBILE_STAGE } from './foldling-surface.js';
import OrbitBuddy from './OrbitBuddy.jsx';
import './foldling-docks.css';

const EDITING = ':is(input, textarea, select, [contenteditable]:not([contenteditable="false"])):focus';
const OBSTRUCTION = '[role="dialog"], [role="alertdialog"], .chat.has-open';
function fullyInView(node) {
  if (!node?.isConnected || !node.getClientRects().length) return false;
  const b = node.getBoundingClientRect();
  if (b.width < 88 || b.height < 14) return false;
  let left = 0, right = window.visualViewport?.width ?? innerWidth;
  let top = node.closest('.view-enter') ? Math.max(0, document.querySelector('.workspace-shell .topbar')?.getBoundingClientRect().bottom || 0) : 0;
  let bottom = window.visualViewport?.height ?? innerHeight;
  const tabbar = document.querySelector('.workspace-shell .tabbar');
  if (tabbar?.getClientRects().length) bottom = Math.min(bottom, tabbar.getBoundingClientRect().top);
  for (let parent = node.parentElement; parent; parent = parent.parentElement) {
    const style = getComputedStyle(parent);
    const clipped = value => /auto|scroll|hidden|clip/.test(value);
    if (!clipped(style.overflowX) && !clipped(style.overflowY)) continue;
    const r = parent.getBoundingClientRect();
    if (clipped(style.overflowX)) { left = Math.max(left, r.left + parent.clientLeft); right = Math.min(right, r.left + parent.clientLeft + parent.clientWidth); }
    if (clipped(style.overflowY)) { top = Math.max(top, r.top + parent.clientTop); bottom = Math.min(bottom, r.top + parent.clientTop + parent.clientHeight); }
  }
  return b.left >= left - 1 && b.right <= right + 1 && b.top >= top - 1 && b.bottom <= bottom + 1;
}

const delay = (min, max) => min + Math.floor(Math.random() * (max - min + 1));

/** One roaming visitor for the shell; it follows navigation without following user data. */
export default function FoldlingPerch({ view, suspended, homePerch }) {
  const eligible = canWanderIn(view) && (view !== 'home' || !!homePerch);
  const [note, setNote] = useState(null);
  const [landing, setLanding] = useState(null);
  const lastDock = useRef(new Map());
  const header = useRef(null);
  const [visitor, setVisitor] = useState('orbit');
  const current = useRef('orbit');
  const visited = useRef(new Set(['orbit']));
  const hasSpoken = useRef(false);
  const nextAfter = useRef(0);
  const lastLine = useRef('');
  const serial = useRef(0);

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
      if (root.matches('[data-phone-keyboard]') || document.querySelector(EDITING)
        || Array.from(document.querySelectorAll(OBSTRUCTION)).some(el => el.getClientRects().length)) {
        schedule(delay(9000, 14000));
        return;
      }
      if (Date.now() < nextAfter.current) {
        schedule(nextAfter.current - Date.now());
        return;
      }
      // Only explicitly marked spots in this page count. Scrolled-away columns,
      // private chat text and controls are never eligible.
      const docks = [...document.querySelectorAll('#main-content .view-enter [data-foldling-dock]')].filter(fullyInView);
      const fresh = docks.filter(el => el.dataset.foldlingDock !== lastDock.current.get(view));
      const options = fresh.length ? fresh : docks;
      const dock = options.length ? options[delay(0, options.length - 1)] : null;
      const fallback = view === 'home' ? homePerch : header.current;
      if (!dock && !fullyInView(fallback)) { schedule(delay(9000, 14000)); return; }
      if (dock) lastDock.current.set(view, dock.dataset.foldlingDock);
      setLanding(dock ? {view, dock} : null);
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
  }, [view, eligible, suspended, homePerch]);

  // A lane can scroll away or vanish after a view/filter update. Rejoin the normal
  // perch in this room without resetting the shared speech cooldown.
  const activeDock = landing?.view === view && landing.dock.isConnected ? landing.dock : null;
  useEffect(() => {
    if (!activeDock || typeof IntersectionObserver !== 'function') return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.intersectionRatio < .95) {
        setLanding(current => current?.dock === activeDock ? null : current);
        setNote(current => current?.view === view ? null : current);
      }
    }, {threshold: .95});
    observer.observe(activeDock);
    return () => observer.disconnect();
  }, [activeDock, view]);

  if (!eligible) return null;
  const speaking = !suspended && note?.view === view;
  const buddy = FOLDLING_CAST[visitor];
  const ornament = (
    <span className="foldling-perch" aria-hidden="true" data-foldling-room={view} data-foldling-position={activeDock?.dataset.foldlingDock || (view === 'home' ? 'home-trail' : 'title')}>
      <span className="foldling-arrival" key={view}>
        <span className="foldling-note" key={speaking ? note.id : 0} data-speaking={speaking ? '' : undefined}>
          {speaking && <span className="foldling-quote"><b>{buddy.name}</b><span>{note.line}</span></span>}
          <OrbitBuddy kind={buddy.kind} still={suspended} greeting={speaking} />
        </span>
      </span>
    </span>
  );
  const docked = activeDock ? createPortal(ornament, activeDock) : null;
  if (view === 'home') return <>
    {createPortal(<>
      <span className="foldling-stop-label"><small>FOLDLING TRAIL</small><b>{buddy.name} {activeDock ? 'is exploring' : 'stopped by'}</b></span>
      {!activeDock && ornament}
    </>, homePerch)}
    {docked}
  </>;
  return <span className="foldling-header-space" ref={header} aria-hidden="true">
    {!activeDock && ornament}
    {docked}
  </span>;
}
