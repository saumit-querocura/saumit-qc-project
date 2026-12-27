// A guided tour of the whole app: it moves through the real pages and spotlights the actual buttons.
import { pendingTemplate } from './pendingTemplate.js';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from '../store.jsx';
import { appName } from '../brand.js';
import { TourGuide } from './TourGuide.jsx';
import { welcomePending } from './WelcomeQuestions.jsx';

// The button is called “New task” in the side menu and “Create” in the phone's bottom bar
const onPhone = () => window.matchMedia('(max-width: 820px)').matches;

/** route: page to show first; target: what to light up (CSS selector); falls back to a centred card. */
function buildSteps({ isAdmin, canManage, teams, app, team, callsOn = true }) {
  return [
    { icon: 'star', title: `Welcome to ${app}`, text: `${app} is where ${team.name} hands out work, talks it through and keeps what was decided. I’m Tivetti: in two minutes I’ll show you how. Use the buttons or arrow keys, and come back anytime from Help.`, route: { view: 'home' } },
    { target: '.team-switch', title: 'Your team', text: `${teams > 1 ? 'You are in several teams. ' : ''}Click here to switch teams, or to create or join another. One account works for all of them.`, place: 'right' },
    { target: '[data-tour="new-task"], .tabbar .add', title: 'Create and assign tasks', practice: true, text: onPhone() ? 'Tap Create, or press N on a keyboard. Give it a title, choose who it’s for and how urgent it is, and either a “Due by” date or a “From → to” period with times. They get notified and accept it.' : 'Click New task, or press N on a keyboard. Give it a title, choose who it’s for and how urgent it is, and either a “Due by” date or a “From → to” period with times. They get notified and accept it.', place: 'right' },
    { route: { view: 'home' }, target: '.home-hero', title: 'Home and your daily goal', text: 'Your day at a glance. The ring fills as you move tasks forward: finishing one, ticking a step, updating its progress or logging time all count. Aim for 3 a day to build a streak.', place: 'bottom' },
    { route: { view: 'myday' }, target: '.myday-head', title: 'My Day', text: 'Pick the few things you will move forward today. Reorder them when your plans change; anything unfinished rolls over to tomorrow.', place: 'bottom' },
    { route: { view: 'all' }, target: '.view-seg', title: 'The team board', text: 'Every task in the team. Drag cards between columns, or switch to List, Calendar or Timeline. Filter by person, project or label, and save a view for later.', place: 'bottom' },
    { route: { view: 'all' }, target: '.board, .content', title: 'Open any task', text: 'Click a card to open it: set its progress, tick its checklist, attach documents, comment and @mention people, transfer it to someone else, or move its deadline (you’ll be asked why, and whoever delegated it is told).', place: 'top' },
    { route: { view: 'delegated' }, target: '[data-tour="nav-delegated"]', title: 'Delegated', text: 'Everything you handed to others: who accepted it, what is waiting, what is at risk, and deadlines that moved, with the reason.', place: 'right' },
    { route: { view: 'messages' }, target: '.chat', title: callsOn ? 'Messages and calls' : 'Messages', text: callsOn ? 'Chat with everyone, one-to-one or in groups. Type @ to mention someone, drop in files, react, and press Call for voice or video with screen sharing. If you’ve enabled notifications, you can catch updates when you’re away.' : 'Chat with everyone, one-to-one or in groups. Type @ to mention someone, drop in files and react. If you’ve enabled notifications, you can catch updates when you’re away.', place: 'left' },
    { route: { view: 'files' }, target: '[data-tour="nav-files"]', title: 'Files', text: 'Every document shared on tasks or in chats, in one place.', place: 'right' },
    { target: '.search-trigger, [aria-label="Search workspace"]', title: 'Search everything', text: 'Open workspace search or press Ctrl K to find any task, message, file, person or project, or to jump anywhere in the app.', place: 'bottom' },
    { target: '[data-tour="nav-inbox"]', title: 'Inbox', text: 'Assignments, mentions, deadline changes and reminders land here, and as notifications on your computer or phone.', place: 'right' },
    ...(canManage ? [{ route: { view: 'dashboard' }, target: '[data-tour="nav-dashboard"]', title: 'Insights and Digest', text: 'See workload, overdue and at-risk work across the team. Digest writes a daily summary you can copy into email or chat.', place: 'right' }] : []),
    ...(isAdmin ? [{ route: { view: 'settings', tab: 'branding' }, target: '.brand-panel', title: 'Make it yours', text: 'As an admin you can add your logo, colours and app name here, and the whole app takes on your look for everyone. Invites, starter packs, backups and the team’s time zone are in Settings too.', place: 'top' }] : []),
    { target: '.help-btn, .tabbar button[aria-haspopup="dialog"]:last-child', title: 'Help is always here', text: 'Answers to common questions, keyboard shortcuts, and this tour again. That’s it: you’re ready to go!', place: 'bottom', last: true },
  ];
}

export function AppTour() {
  const store = useStore();
  const { me, team, isAdmin, canManage, teams, setRoute, setOpenTaskId, loaded, callsOn } = store;
  const key = `qc.welcomed.${me.id}`;
  const [i, setI] = useState(() => { try { return localStorage.getItem(key) || welcomePending(me) || pendingTemplate() ? -1 : 0; } catch { return -1; } });
  // New here: the welcome questions come first, then the tour starts
  useEffect(() => {
    // (someone who came through a notebook template link goes to their template instead)
    const go = () => { try { if (!localStorage.getItem(key) && !pendingTemplate()) setI(0); } catch { /* ignore */ } };
    window.addEventListener('agram:welcome-done', go);
    return () => window.removeEventListener('agram:welcome-done', go);
  }, [key]);
  const steps = useMemo(() => buildSteps({ isAdmin, canManage, teams: teams?.length || 1, app: appName(team.brand), team, callsOn: callsOn !== false }), [isAdmin, canManage, teams, team, callsOn]);
  const [rect, setRect] = useState(null);
  const [practice, setPractice] = useState('');
  const [cardHeight, setCardHeight] = useState(340);
  const [, setFrame] = useState(0);
  const cardRef = useRef(null);
  const heading = useRef(null);
  const returnFocus = useRef(null);
  const step = i >= 0 ? steps[i] : null;
  const shown = !!step && loaded;
  useLayoutEffect(() => {
    if (!shown) return undefined;
    document.body.classList.add('touring');
    const node = cardRef.current;
    const measure = () => setCardHeight(node.offsetHeight);
    const resize = () => { measure(); setFrame(v => v + 1); };
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    measure();
    window.addEventListener('resize', resize);
    return () => {
      document.body.classList.remove('touring');
      observer.disconnect();
      window.removeEventListener('resize', resize);
    };
  }, [shown]);
  useLayoutEffect(() => {
    if (!step || !loaded) return;
    setPractice('');
    cardRef.current?.scrollTo({ top: 0 });
    heading.current?.focus({ preventScroll: true });
  }, [i, loaded]);

  useEffect(() => {
    const start = () => { returnFocus.current = document.activeElement; setOpenTaskId(null); setI(0); };
    window.addEventListener('qc:tour', start);
    return () => window.removeEventListener('qc:tour', start);
  }, [setOpenTaskId]);

  const finish = useCallback(() => { try { localStorage.setItem(key, '1'); } catch { /* ignore */ } setI(-1); setRect(null); setRoute({ view: 'home' });
    const prior = returnFocus.current;
    returnFocus.current = null;
    requestAnimationFrame(() => (prior?.isConnected ? prior : document.getElementById('main-content'))?.focus({ preventScroll: true }));
  }, [key, setRoute]);
  const go = useCallback((n) => (n >= steps.length ? finish() : setI(Math.max(0, n))), [steps.length, finish]);

  // Change page, then find the element to light up (it may take a moment to appear)
  useLayoutEffect(() => {
    if (!step || !loaded) return undefined;
    if (step.route) setRoute(step.route);
    setRect(null);
    if (!step.target) return undefined;
    let tries = 0, raf = 0, alive = true, stopMeasuring;
    const find = () => {
      if (!alive) return;
      const el = [...document.querySelectorAll(step.target)].find((e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden');
      if (el) {
        el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        const measure = () => { const r = el.getBoundingClientRect(); setRect({ x: r.left, y: r.top, w: r.width, h: r.height }); };
        measure();
        const onMove = () => measure();
        window.addEventListener('resize', onMove);
        window.addEventListener('scroll', onMove, true);
        stopMeasuring = () => { window.removeEventListener('resize', onMove); window.removeEventListener('scroll', onMove, true); };
        return;
      }
      if (++tries < 90) raf = requestAnimationFrame(find); // ~1.5 s, then show it centred
    };
    raf = requestAnimationFrame(find);
    return () => { alive = false; cancelAnimationFrame(raf); stopMeasuring?.(); };
  }, [i, step, loaded, setRoute]);

  useEffect(() => {
    if (!step) return undefined;
    const k = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); finish(); }
      if (e.key === 'ArrowRight') { e.preventDefault(); go(i + 1); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); go(i - 1); }
      if (e.key === 'Tab') {
        const buttons = Array.from(cardRef.current?.querySelectorAll('button:not([disabled])') || []).filter(el => el.getClientRects().length);
        if (!buttons.length) return;
        const first = buttons[0], last = buttons.at(-1), active = document.activeElement;
        if (e.shiftKey && (active === first || !buttons.includes(active))) { e.preventDefault(); last.focus(); }
        if (!e.shiftKey && (active === last || !buttons.includes(active))) { e.preventDefault(); first.focus(); }
      }
    };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, [step, i, go, finish]);

  if (!shown) return null;
  const pad = 8;
  const vw = window.innerWidth, vh = window.innerHeight;
  const big = rect && (rect.w > vw * 0.6 || rect.h > vh * 0.6);
  // Place the card next to the highlighted element, where it fits
  const card = { w: Math.min(365, vw - 24), h: Math.min(cardHeight, vh - 24) };
  let pos = { left: (vw - card.w) / 2, top: Math.max(12, (vh - card.h) / 2) };
  if (rect) {
    const spots = {
      right: { left: rect.x + rect.w + 16, top: rect.y },
      left: { left: rect.x - card.w - 16, top: rect.y },
      bottom: { left: rect.x, top: rect.y + rect.h + 14 },
      top: { left: rect.x, top: rect.y - card.h - 14 },
      inside: { left: rect.x + 24, top: rect.y + 24 },
    };
    const fits = (p) => p.left >= 8 && p.top >= 8 && p.left + card.w <= vw - 8 && p.top + card.h <= vh - 8;
    const order = [...new Set([step.place || 'bottom', 'bottom', 'right', 'left', 'top', 'inside'])];
    const best = big ? spots.inside : order.map((k) => spots[k]).find(fits);
    pos = best ? { left: Math.min(Math.max(8, best.left), vw - card.w - 8), top: Math.min(Math.max(8, best.top), vh - card.h - 8) } : pos;
  }
  return createPortal(
    <div className="tour-layer" role="dialog" aria-modal="true" aria-labelledby="tivetti-tour-title">
      {rect ? <div className="tour-spot" style={{ left: rect.x - pad, top: rect.y - pad, width: rect.w + pad * 2, height: rect.h + pad * 2 }} /> : <div className="tour-dim" />}
      <div className={`tour-card guide-card ${rect ? '' : 'center'}`} ref={cardRef} style={{ left: pos.left, top: pos.top, width: card.w, '--tour-max-h': `${Math.max(100, vh - 24)}px` }}>
        <TourGuide index={i} last={step.last} cheering={step.practice && practice === 'create'} />
        <small>{`Stop ${i + 1} of ${steps.length}`}</small>
        <h3 id="tivetti-tour-title" ref={heading} tabIndex={-1}>{step.title}</h3>
        <p>{step.text}</p>
        {step.practice && <div className="tivetti-practice" role="group" aria-labelledby="tivetti-practice-label">
          <b id="tivetti-practice-label">Tiny rehearsal: where would you start a new task?</b>
          <div>
            <button type="button" className="btn sm" onClick={() => setPractice('create')}>{onPhone() ? 'Create' : 'New task'}</button>
            <button type="button" className="btn sm" onClick={() => setPractice('messages')}>Messages</button>
          </div>
          <p role="status">{practice === 'create' ? (onPhone() ? 'You found it! Create opens the task form. Nothing was added.' : 'You found it! New task opens the task form. Nothing was added.') : practice === 'messages' ? (onPhone() ? 'Messages is for chatting. Try Create for a new task.' : 'Messages is for chatting. Try New task instead.') : 'Just practice. Neither button changes your workspace.'}</p>
        </div>}
        <div className="tc-foot">
          <div className="tc-bar" aria-hidden="true"><i style={{ width: `${((i + 1) / steps.length) * 100}%` }} /></div>
          {!step.last && <button className="btn ghost sm" onClick={finish}>Skip tour</button>}
          {i > 0 && <button className="btn sm" onClick={() => go(i - 1)}>Back</button>}
          <button className="btn primary sm" onClick={() => go(i + 1)}>{step.last ? "Let's go" : i === 0 ? 'Start the tour' : 'Next'}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
