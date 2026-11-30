// A guided tour of the whole app: it moves through the real pages and spotlights the actual buttons.
import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from '../store.jsx';
import { appName } from '../brand.js';
import { Icon } from './ui.jsx';

/** route: page to show first; target: what to light up (CSS selector); falls back to a centred card. */
function buildSteps({ isAdmin, canManage, teams, app, team }) {
  return [
    { icon: 'star', title: `Welcome to ${app}`, text: `This 2-minute tour shows you around ${team.name}. Use the arrow keys or the buttons; you can leave any time and replay it from Help (?).`, route: { view: 'home' } },
    { target: '.team-switch', title: 'Your team', text: `${teams > 1 ? 'You are in several teams. ' : ''}Click here to switch teams, or to create or join another. One account works for all of them.`, place: 'right' },
    { target: '[data-tour="new-task"]', title: 'Create and assign tasks', text: 'Press N anywhere. Give it a title, choose who it’s for and how urgent it is, and either a “Due by” date or a “From → to” period with times. They get notified and accept it.', place: 'right' },
    { route: { view: 'home' }, target: '.home-hero', title: 'Home and your daily goal', text: 'Your day at a glance. The ring fills as you move tasks forward: finishing one, ticking a step, updating its progress or logging time all count. Aim for 3 a day to build a streak.', place: 'bottom' },
    { route: { view: 'myday' }, target: '.myday-head', title: 'My Day', text: 'Pick the few things you will move forward today. Drag to order them; anything unfinished rolls over to tomorrow.', place: 'bottom' },
    { route: { view: 'all' }, target: '.view-seg', title: 'The team board', text: 'Every task in the team. Drag cards between columns, or switch to List, Calendar or Timeline. Filter by person, project or label, and save a view for later.', place: 'bottom' },
    { route: { view: 'all' }, target: '.board, .content', title: 'Open any task', text: 'Click a card to open it: set its progress, tick its checklist, attach documents, comment and @mention people, transfer it to someone else, or move its deadline (you’ll be asked why, and whoever delegated it is told).', place: 'top' },
    { route: { view: 'delegated' }, target: '[data-tour="nav-delegated"]', title: 'Delegated', text: 'Everything you handed to others: who accepted it, what is waiting, what is at risk, and deadlines that moved, with the reason.', place: 'right' },
    { route: { view: 'messages' }, target: '.chat', title: 'Messages and calls', text: 'Chat with everyone, one-to-one or in groups. Type @ to mention someone, drop in files, react, and press Call for voice or video with screen sharing. Calls and messages reach you even when the app is closed.', place: 'left' },
    { route: { view: 'files' }, target: '[data-tour="nav-files"]', title: 'Files', text: 'Every document shared on tasks or in chats, in one place.', place: 'right' },
    { target: '.search-trigger', title: 'Search everything', text: 'Press Ctrl K to find any task, message, file, person or project, or to jump anywhere in the app.', place: 'bottom' },
    { target: '[data-tour="nav-inbox"]', title: 'Inbox', text: 'Assignments, mentions, deadline changes and reminders land here, and as notifications on your computer or phone.', place: 'right' },
    ...(canManage ? [{ route: { view: 'dashboard' }, target: '[data-tour="nav-dashboard"]', title: 'Insights and Digest', text: 'See workload, overdue and at-risk work across the team. Digest writes a daily summary you can copy into email or chat.', place: 'right' }] : []),
    ...(isAdmin ? [{ route: { view: 'settings' }, target: '.brand-panel', title: 'Make it yours', text: 'As an admin you can add your logo, colours and app name here, and the whole app takes on your look for everyone. Invites, starter packs, backups and the team’s time zone are in Settings too.', place: 'top' }] : []),
    { target: '.help-btn', title: 'Help is always here', text: 'Answers to common questions, keyboard shortcuts, and this tour again. That’s it: you’re ready to go!', place: 'bottom', last: true },
  ];
}

export function AppTour() {
  const store = useStore();
  const { me, team, isAdmin, canManage, teams, setRoute, setOpenTaskId, loaded } = store;
  const key = `qc.welcomed.${me.id}`;
  const [i, setI] = useState(() => { try { return localStorage.getItem(key) ? -1 : 0; } catch { return -1; } });
  const steps = useMemo(() => buildSteps({ isAdmin, canManage, teams: teams?.length || 1, app: appName(team.brand), team }), [isAdmin, canManage, teams, team]);
  const [rect, setRect] = useState(null);
  const step = i >= 0 ? steps[i] : null;
  useEffect(() => { document.body.classList.toggle('touring', i >= 0); }, [i]);

  useEffect(() => {
    const start = () => { setOpenTaskId(null); setI(0); };
    window.addEventListener('qc:tour', start);
    return () => window.removeEventListener('qc:tour', start);
  }, [setOpenTaskId]);

  const finish = useCallback(() => { try { localStorage.setItem(key, '1'); } catch { /* ignore */ } setI(-1); setRect(null); setRoute({ view: 'home' }); }, [key, setRoute]);
  const go = useCallback((n) => (n >= steps.length ? finish() : setI(Math.max(0, n))), [steps.length, finish]);

  // Change page, then find the element to light up (it may take a moment to appear)
  useLayoutEffect(() => {
    if (!step || !loaded) return undefined;
    if (step.route) setRoute(step.route);
    setRect(null);
    if (!step.target) return undefined;
    let tries = 0, raf = 0, alive = true;
    const find = () => {
      if (!alive) return;
      const el = [...document.querySelectorAll(step.target)].find((e) => e.getBoundingClientRect().width > 0);
      if (el) {
        el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        const measure = () => { const r = el.getBoundingClientRect(); setRect({ x: r.left, y: r.top, w: r.width, h: r.height }); };
        measure();
        const onMove = () => measure();
        window.addEventListener('resize', onMove);
        window.addEventListener('scroll', onMove, true);
        step.cleanup = () => { window.removeEventListener('resize', onMove); window.removeEventListener('scroll', onMove, true); };
        return;
      }
      if (++tries < 90) raf = requestAnimationFrame(find); // ~1.5 s, then show it centred
    };
    raf = requestAnimationFrame(find);
    return () => { alive = false; cancelAnimationFrame(raf); step.cleanup?.(); };
  }, [i, step, loaded, setRoute]);

  useEffect(() => {
    if (!step) return undefined;
    const k = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); finish(); }
      if (e.key === 'ArrowRight' || e.key === 'Enter') { e.preventDefault(); go(i + 1); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); go(i - 1); }
    };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, [step, i, go, finish]);

  if (!step || !loaded) return null;
  const pad = 8;
  const vw = window.innerWidth, vh = window.innerHeight;
  const big = rect && (rect.w > vw * 0.6 || rect.h > vh * 0.6);
  // Place the card next to the highlighted element, where it fits
  const card = { w: Math.min(360, vw - 32), h: 220 };
  let pos = { left: (vw - card.w) / 2, top: Math.max(16, (vh - card.h) / 2) };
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
    <div className="tour-layer" role="dialog" aria-label={`Tour: ${step.title}`}>
      {rect ? <div className="tour-spot" style={{ left: rect.x - pad, top: rect.y - pad, width: rect.w + pad * 2, height: rect.h + pad * 2 }} /> : <div className="tour-dim" />}
      <div className={`tour-card ${rect ? '' : 'center'}`} style={{ left: pos.left, top: pos.top, width: card.w }}>
        {!rect && step.icon && <span className="tc-icon"><Icon name={step.icon} size={22} /></span>}
        <small>{`${i + 1} of ${steps.length}`}</small>
        <h3>{step.title}</h3>
        <p>{step.text}</p>
        <div className="tc-foot">
          <div className="tc-bar"><i style={{ width: `${((i + 1) / steps.length) * 100}%` }} /></div>
          {!step.last && <button className="btn ghost sm" onClick={finish}>Skip tour</button>}
          {i > 0 && <button className="btn sm" onClick={() => go(i - 1)}>Back</button>}
          <button className="btn primary sm" autoFocus onClick={() => go(i + 1)}>{step.last ? "Let's go" : i === 0 ? 'Start the tour' : 'Next'}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
