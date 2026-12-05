import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FOLDLING_CAST } from './foldling-cast.js';
import { canWanderIn, nextVisitor, visitorLine } from './foldling-wander.js';
import { canStageFoldlings, FOLDLING_MOBILE_STAGE, FOLDLING_WIDE_STAGE, isWideFoldlingStage } from './foldling-surface.js';
import OrbitBuddy from './OrbitBuddy.jsx';
import './foldling-docks.css';

const EDITING = ':is(input:not([type=checkbox],[type=radio],[type=button],[type=submit]), textarea, [contenteditable]:not([contenteditable="false"])):focus';
const OBSTRUCTION = '[role="dialog"], [role="alertdialog"], .chat.has-open';
function fullyInView(node, headroom = 0) {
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
  return b.left >= left - 1 && b.right <= right + 1 && b.top >= top - 1 && b.bottom + headroom <= bottom + 1;
}

const delay = (min, max) => min + Math.floor(Math.random() * (max - min + 1));
const busyScene = () => document.documentElement.hasAttribute('data-phone-keyboard')
  || document.querySelector(EDITING)
  || Array.from(document.querySelectorAll(OBSTRUCTION)).some(el => el.getClientRects().length);
const speechClearance = () => isWideFoldlingStage() ? 106 : 84;
const stageDocks = (extra = 0) => [...document.querySelectorAll('#main-content .view-enter [data-foldling-dock]')]
  .filter(el => fullyInView(el, el.querySelector('.foldling-perch') ? 0 : extra));
const motionOK = () => window.matchMedia('(prefers-reduced-motion: no-preference) and (forced-colors:none)').matches
  && !document.documentElement.hasAttribute('data-reduce-motion');

/** One roaming visitor for the shell; it follows navigation without following user data. */
export default function FoldlingPerch({ view, suspended, homePerch, roomPerch }) {
  const usesPagePerch = view === 'home' || roomPerch !== undefined;
  const pagePerch = view === 'home' ? homePerch : roomPerch;
  const eligible = canWanderIn(view) && (!usesPagePerch || !!pagePerch);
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
  const actor = useRef(null);
  const characterGroup = useRef(null);
  const previousBox = useRef(null);
  const dragStart = useRef(null);
  const skipClick = useRef(false);
  const restoreFocus = useRef(false);
  const [offset, setOffset] = useState(null);

  useEffect(() => {
    if (!eligible || suspended) return;
    const stages = [FOLDLING_MOBILE_STAGE,FOLDLING_WIDE_STAGE].map(q => window.matchMedia(q));
    const root = document.documentElement;
    let timer;
    const clear = () => clearTimeout(timer);
    function schedule(ms) {
      clearTimeout(timer);
      timer = setTimeout(visit, ms);
    }
    function enabled() {
      return canStageFoldlings() && !document.hidden && !root.matches('[data-no-playful], [data-simple]');
    }
    function visit() {
      if (!enabled()) return;
      if (dragStart.current || busyScene()) {
        schedule(delay(9000, 14000));
        return;
      }
      if (Date.now() < nextAfter.current) {
        schedule(nextAfter.current - Date.now());
        return;
      }
      // Only explicitly marked spots in this page count. Scrolled-away columns,
      // private chat text and controls are never eligible.
      const docks = stageDocks(speechClearance());
      const fresh = docks.filter(el => el.dataset.foldlingDock !== lastDock.current.get(view));
      const options = fresh.length ? fresh : docks;
      const dock = options.length ? options[delay(0, options.length - 1)] : null;
      const fallback = usesPagePerch ? pagePerch : header.current;
      if (!dock && !fullyInView(fallback, 54)) { schedule(delay(9000, 14000)); return; }
      if (dock) lastDock.current.set(view, dock.dataset.foldlingDock);
      previousBox.current = characterGroup.current?.getBoundingClientRect();
      setLanding(dock ? {view, dock} : null);
      const character = hasSpoken.current ? nextVisitor(current.current, visited.current) : current.current;
      current.current = character;
      setVisitor(character);
      const line = visitorLine(view, character, lastLine.current);
      lastLine.current = line;
      hasSpoken.current = true;
      setNote({ view, line, id: ++serial.current });
      nextAfter.current = Date.now() + delay(43000, 68000);
      schedule(nextAfter.current - Date.now());
    }
    function restart() {
      clear();
      setNote(null);
      dragStart.current = null;
      setOffset(null);
      if (enabled()) schedule(Math.max(nextAfter.current - Date.now(), delay(6800, 11900)));
    }
    function editing(event) {
      if (event.target.matches(EDITING) || event.target.closest(OBSTRUCTION)) setNote(null);
    }
    restart();
    stages.forEach(stage => stage.addEventListener('change', restart));
    window.addEventListener('qc:ease', restart);
    document.addEventListener('visibilitychange', restart);
    document.addEventListener('focusin', editing);
    return () => {
      clear();
      stages.forEach(stage => stage.removeEventListener('change', restart));
      window.removeEventListener('qc:ease', restart);
      document.removeEventListener('visibilitychange', restart);
      document.removeEventListener('focusin', editing);
    };
  }, [view, eligible, suspended, usesPagePerch, pagePerch]);

  useEffect(() => {
    if (!note) return;
    const expiry = setTimeout(() => setNote(current => current === note ? null : current), 9500);
    return () => clearTimeout(expiry);
  }, [note]);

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

  useLayoutEffect(() => {
    const from = previousBox.current;
    const node = characterGroup.current;
    previousBox.current = null;
    if (restoreFocus.current && actor.current) {
      restoreFocus.current = false;
      actor.current.focus({preventScroll:true});
    }
    if (!from || !node || !motionOK() || !node.animate) return;
    const to = node.getBoundingClientRect();
    const clamp = (n, max) => Math.max(-max, Math.min(n, max));
    const dx = clamp(from.x - to.x, 48), dy = clamp(from.y - to.y, 28);
    if (Math.hypot(dx, dy) < 4) return;
    const animation = node.animate([
      { transform: `translate(${dx}px,${dy}px)`, opacity: .65 },
      { transform: 'translate(0,-4px)', opacity: 1, offset: .76 },
      { transform: 'none', opacity: 1 },
    ], {duration:360,easing:'cubic-bezier(.19,.75,.3,1)'});
    return () => animation.cancel();
  }, [activeDock, view]);

  if (!eligible) return null;
  const speaking = !suspended && note?.view === view;
  const buddy = FOLDLING_CAST[visitor];

  function moveVisitor({x, y, keyboard = false} = {}) {
    if (suspended || busyScene() || !canStageFoldlings()) return;
    const base = usesPagePerch ? pagePerch : header.current;
    const present = activeDock || base;
    const choices = [
      ...(fullyInView(base, present === base ? 0 : 54) ? [base] : []),
      ...stageDocks(speechClearance()),
    ];
    if (!choices.length) return;
    const distance = el => {
      const b = el.getBoundingClientRect();
      return Math.hypot(b.left + b.width / 2 - x, b.top + b.height / 2 - y);
    };
    const target = x == null
      ? choices[(choices.indexOf(present) + 1) % choices.length]
      : choices.reduce((closest, el) => distance(el) < distance(closest) ? el : closest);
    if (!target || target === present) return;
    previousBox.current = characterGroup.current?.getBoundingClientRect();
    restoreFocus.current = keyboard;
    if (target !== base) lastDock.current.set(view, target.dataset.foldlingDock);
    setLanding(target === base ? null : {view,dock:target});
    const line = visitorLine(view, visitor, lastLine.current);
    lastLine.current = line;
    setNote({view,line,id:++serial.current,manualAt:Date.now()});
    nextAfter.current = Date.now() + delay(43000, 68000);
  }
  function pointerDown(e) {
    if (e.button !== 0 || suspended) return;
    const box = characterGroup.current?.getBoundingClientRect();
    if (!box) return;
    const phoneBar = document.querySelector('.workspace-shell .phone-workspace');
    const top = phoneBar?.getClientRects().length ? phoneBar.getBoundingClientRect().bottom : 0;
    const tabbar = document.querySelector('.workspace-shell .tabbar');
    const height = window.visualViewport?.height ?? innerHeight;
    const bottom = tabbar?.getClientRects().length ? Math.min(height, tabbar.getBoundingClientRect().top) : height;
    dragStart.current = {x:e.clientX,y:e.clientY,id:e.pointerId,moving:false,
      minX:Math.min(0, 6-box.left), maxX:Math.max(0,(window.visualViewport?.width ?? innerWidth)-6-box.right),
      minY:Math.min(0, top+6-box.top), maxY:Math.max(0,bottom-6-box.bottom)};
    e.currentTarget.setPointerCapture?.(e.pointerId);
  }
  function pointerMove(e) {
    const start = dragStart.current;
    if (!start || start.id !== e.pointerId) return;
    const x = e.clientX - start.x, y = e.clientY - start.y;
    if (!start.moving && Math.hypot(x,y) < 7) return;
    start.moving = true;
    setOffset({x:Math.max(start.minX,Math.min(start.maxX,x)),y:Math.max(start.minY,Math.min(start.maxY,y))});
  }
  function pointerEnd(e, cancel = false) {
    const start = dragStart.current;
    if (!start || start.id !== e.pointerId) return;
    dragStart.current = null;
    setOffset(null);
    if (!cancel && start.moving) {
      skipClick.current = true;
      setTimeout(() => { skipClick.current = false; }, 0);
      moveVisitor({x:e.clientX,y:e.clientY});
    }
  }

  const ornament = (
    <span className="foldling-perch" data-foldling-room={view} data-foldling-position={activeDock?.dataset.foldlingDock || (view === 'home' ? 'home-trail' : usesPagePerch ? (view === 'my' ? 'my-work-trail' : view + '-arrival') : 'title')}>
      <span className="foldling-arrival" key={view}>
        <span className="foldling-note" ref={characterGroup} data-speaking={speaking ? '' : undefined}
          data-dragging={offset ? '' : undefined}
          style={offset ? {transform:`translate(${offset.x}px,${offset.y}px)`} : undefined}>
          {speaking && <span className="foldling-quote" aria-hidden="true"><b>{buddy.name}</b><span>{note.line}</span></span>}
          <button ref={actor} type="button" className="folling-move" aria-label={`Move ${buddy.name} to another spot`} title={`Drag or tap to move ${buddy.name}`}
            onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerEnd}
            onPointerCancel={e => pointerEnd(e,true)}
            onClick={e => { if (!skipClick.current) moveVisitor({keyboard:e.detail === 0}); }}>
            <OrbitBuddy kind={buddy.kind} still={suspended || !!offset} greeting={speaking} reactionKey={speaking ? note.manualAt : undefined} />
          </button>
        </span>
      </span>
    </span>
  );
  const docked = activeDock ? createPortal(ornament, activeDock) : null;
  if (usesPagePerch) return <>
    {!activeDock && createPortal(ornament, pagePerch)}
    {docked}
  </>;
  return <span className="foldling-header-space" ref={header}>
    {!activeDock && ornament}
    {docked}
  </span>;
}
