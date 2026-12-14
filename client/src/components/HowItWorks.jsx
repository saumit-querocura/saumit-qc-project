// Guides: short, illustrated walk-throughs of the parts that take a minute to learn (workflows, shared chats with
// other organisations, the admin rules for them, and working across several teams). Open one from Help, from the
// "How it works" buttons on those pages, or from the one-time note the first time someone opens them.
// All words come from i18n-guides.js in the interface language, so this file holds no English of its own and the
// page translator leaves these parts alone (data-no-tr).
import { useCallback, useEffect, useRef, useState } from 'react';
import { useStore } from '../store.jsx';
import { fill, useGuideText } from '../i18n-guides.js';
import { Icon, Modal } from './ui.jsx';
import './how-it-works.css';

// What each guide shows and where "Show me" leads. The words for each card are in locales/guides/<language>.js.
export const GUIDES = [
  { id: 'workflows', icon: 'bolt', tone: 'violet', route: { view: 'workflows' }, target: '.wf-how', art: ['flow', 'when', 'check', 'do', 'try', 'people'] },
  { id: 'shared', icon: 'external', tone: 'teal', route: { view: 'shared' }, target: '.sc-list-top', art: ['orgs', 'invite', 'join', 'marks', 'sides', 'leave'] },
  { id: 'rules', icon: 'lock', tone: 'amber', admin: true, route: { view: 'shared', tab: 'admin' }, target: '.sc-admin', art: ['policy', 'approve', 'standing', 'control'] },
  { id: 'teams', icon: 'team', tone: 'coral', route: null, target: '.team-switch', art: ['switch', 'speak', 'filter'] },
];
const guideOf = (id) => GUIDES.find((g) => g.id === id);
const OPEN = 'agram:guide';

/** Open a guide from anywhere: openGuide('workflows'). */
export function openGuide(id, card = 0) { window.dispatchEvent(new CustomEvent(OPEN, { detail: { id, card } })); }

const seenKey = (id, me) => `qc.guide.${id}.${me}`;
const wasSeen = (k) => { try { return localStorage.getItem(k) === '1'; } catch { return true; } };
const markSeen = (k) => { try { localStorage.setItem(k, '1'); } catch { /* ignore */ } };

/** Light up the part of the page a guide talks about, for a moment. */
function glow(selector) {
  if (!selector) return;
  let tries = 0;
  const find = () => {
    const el = [...document.querySelectorAll(selector)].find((e) => e.getClientRects().length);
    if (!el) { if (++tries < 90) requestAnimationFrame(find); return; }
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    el.classList.remove('hiw-glow');
    void el.offsetWidth; // restart the ring if it is still showing
    el.classList.add('hiw-glow');
    setTimeout(() => el.classList.remove('hiw-glow'), 2600);
  };
  requestAnimationFrame(find);
}

/** Mounted once in the app: shows whichever guide was asked for. */
export function GuideHost() {
  const [open, setOpen] = useState(null);
  useEffect(() => {
    const h = (e) => { if (guideOf(e.detail?.id)) setOpen({ id: e.detail.id, card: e.detail.card || 0, from: document.activeElement }); };
    window.addEventListener(OPEN, h);
    return () => window.removeEventListener(OPEN, h);
  }, []);
  const close = useCallback(() => {
    setOpen((o) => { requestAnimationFrame(() => o?.from?.isConnected && o.from.focus?.({ preventScroll: true })); return null; });
  }, []);
  if (!open) return null;
  return <GuideViewer key={open.id} id={open.id} start={open.card} onClose={close} />;
}

function GuideViewer({ id, start, onClose }) {
  const { me, setRoute } = useStore();
  const t = useGuideText();
  const g = guideOf(id);
  const words = t.guides[id];
  const total = words.cards.length;
  const [i, setI] = useState(Math.min(Math.max(0, start), total - 1));
  const heading = useRef(null);
  useEffect(() => { markSeen(seenKey(id, me.id)); }, [id, me.id]);
  const go = useCallback((n) => setI(Math.min(Math.max(0, n), total - 1)), [total]);
  const first = useRef(true);
  useEffect(() => { if (first.current) { first.current = false; return; } heading.current?.focus({ preventScroll: true }); }, [i]);
  useEffect(() => {
    const k = (e) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.target.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      if (e.key === 'ArrowRight') { e.preventDefault(); go(i + 1); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); go(i - 1); }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [i, go]);
  const card = words.cards[i];
  const last = i === total - 1;
  const showMe = () => { onClose(); if (g.route) setRoute(g.route); glow(g.target); };
  return (
    <Modal title={words.title} onClose={onClose} wide trapFocus className="hiw-modal" footer={
      <div className="hiw-foot" data-no-tr>
        <button type="button" className="btn ghost" onClick={showMe}><Icon name="search" size={14} /> {t.ui.showMe}</button>
        <span className="hiw-spacer" />
        {i > 0 && <button type="button" className="btn" onClick={() => go(i - 1)}>{t.ui.back}</button>}
        <button type="button" className="btn primary" onClick={() => (last ? onClose() : go(i + 1))}>{last ? t.ui.done : t.ui.next}</button>
      </div>
    }>
      <div className={`hiw tone-${g.tone}`} data-no-tr data-guide={id}>
        <div className="hiw-progress" role="group" aria-label={words.title}>
          {words.cards.map((c, n) => (
            <button key={n} type="button" className={n === i ? 'on' : n < i ? 'past' : ''} aria-current={n === i ? 'step' : undefined}
              aria-label={`${fill(t.ui.of, n + 1, total)}: ${c.title}`} onClick={() => go(n)}><i /></button>
          ))}
        </div>
        <div className="hiw-stage" key={i}>
          <div className="hiw-art" aria-hidden="true"><GuideArt kind={g.art[i]} ui={t.ui} /></div>
          <div className="hiw-copy" aria-live="polite">
            <small className="hiw-count">{fill(t.ui.of, i + 1, total)}</small>
            <h3 ref={heading} tabIndex={-1}>{card.title}</h3>
            <p>{card.text}</p>
          </div>
        </div>
      </div>
    </Modal>
  );
}

/** The guides as tiles, for Help. Admin-only guides show to admins. */
export function GuideLibrary({ onOpen }) {
  const { isAdmin } = useStore();
  const t = useGuideText();
  const list = GUIDES.filter((g) => !g.admin || isAdmin);
  return (
    <section className="hiw-library" data-no-tr aria-labelledby="hiw-library-title">
      <div className="hiw-library-head"><h4 id="hiw-library-title">{t.ui.guides}</h4><small>{t.ui.guidesIntro}</small></div>
      <ul>
        {list.map((g) => {
          const w = t.guides[g.id];
          return (
            <li key={g.id}>
              <button type="button" className={`hiw-tile tone-${g.tone}`} data-guide-tile={g.id} onClick={() => onOpen(g.id)}>
                <span className="hiw-tile-icon"><Icon name={g.icon} size={18} /></span>
                <b>{w.title}</b>
                <small>{w.blurb}</small>
                <span className="hiw-tile-meta">{fill(t.ui.steps, w.cards.length)}{g.admin && <em>{t.ui.forAdmins}</em>}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** A small "How it works" button that opens one guide. */
export function HowItWorksButton({ id, className = 'btn ghost sm', iconOnly = false }) {
  const t = useGuideText();
  return (
    <button type="button" className={`hiw-open ${className}`} data-no-tr data-guide-open={id} onClick={() => openGuide(id)}
      aria-label={iconOnly ? `${t.ui.howItWorks}: ${t.guides[id].title}` : undefined} title={iconOnly ? t.ui.howItWorks : undefined}>
      <Icon name="help" size={14} />{!iconOnly && <span>{t.ui.howItWorks}</span>}
    </button>
  );
}

/** A small "?" next to one part of a screen: opens the guide at the card that explains that part. */
export function GuideHint({ id, card = 0, className = '' }) {
  const t = useGuideText();
  const c = t.guides[id].cards[card];
  const open = (e) => { e.preventDefault(); e.stopPropagation(); openGuide(id, card); };
  return (
    <button type="button" className={`hiw-hint ${className}`} data-no-tr data-guide-hint={`${id}:${card}`} onClick={open}
      aria-label={`${t.ui.howItWorks}: ${c.title}`} title={c.title}>
      <Icon name="help" size={13} />
    </button>
  );
}

/** The first time someone opens a page with a guide: a quiet offer to take it, easy to wave away for good. */
export function GuideNudge({ id, compact = false }) {
  const { me } = useStore();
  const t = useGuideText();
  const key = seenKey(id, me.id);
  const [hidden, setHidden] = useState(() => wasSeen(key));
  useEffect(() => {
    const h = (e) => { if (e.detail?.id === id) setHidden(true); };
    window.addEventListener(OPEN, h);
    return () => window.removeEventListener(OPEN, h);
  }, [id]);
  if (hidden) return null;
  const g = guideOf(id);
  const line = id === 'workflows' ? t.ui.nudgeWorkflows : t.ui.nudgeShared;
  return (
    <div className={`hiw-nudge tone-${g.tone} ${compact ? 'compact' : ''}`} role="note" data-no-tr data-guide-nudge={id}>
      <span className="hiw-nudge-icon"><Icon name={g.icon} size={16} /></span>
      <span className="hiw-nudge-text">{line}</span>
      <span className="hiw-nudge-actions">
        <button type="button" className="btn primary sm" onClick={() => openGuide(id)}>{t.ui.take}</button>
        <button type="button" className="btn ghost sm" onClick={() => { markSeen(key); setHidden(true); }}>{t.ui.notNow}</button>
      </span>
    </div>
  );
}

// ---- pictures: small diagrams drawn from the app's own icons, one per card --------------------------------------
const Node = ({ label, on, icon }) => <span className={`hiw-node ${on ? 'on' : ''}`}>{icon && <Icon name={icon} size={14} />}{label}</span>;
const Chip = ({ icon, children, on }) => <span className={`hiw-chip ${on ? 'on' : ''}`}>{icon && <Icon name={icon} size={13} />}{children}</span>;
const Av = ({ ch, tone = '' }) => <span className={`hiw-av ${tone}`}>{ch}</span>;
const Bar = ({ w = 70 }) => <span className="hiw-bar" style={{ width: `${w}%` }} />;

function Flow({ ui, on }) {
  return (
    <div className="hiw-flow">
      <Node label={ui.when} icon="bolt" on={on == null || on === 0} />
      <span className="hiw-link" />
      <Node label={ui.check} icon="flag" on={on == null || on === 1} />
      <span className="hiw-link" />
      <Node label={ui.do} icon="check" on={on == null || on === 2} />
    </div>
  );
}

export function GuideArt({ kind, ui }) {
  switch (kind) {
    case 'flow': return <div className="hiw-scene"><Flow ui={ui} /><div className="hiw-orbit"><Chip icon="chat" /><Chip icon="bell" /><Chip icon="checklist" /></div></div>;
    case 'when': return <div className="hiw-scene"><Flow ui={ui} on={0} /><div className="hiw-cloud">{['check', 'plus', 'chat', 'checklist', 'adduser', 'clock', 'play'].map((n, k) => <Chip key={n} icon={n} on={k === 2} />)}</div></div>;
    case 'check': return <div className="hiw-scene"><Flow ui={ui} on={1} /><div className="hiw-sieve"><Chip icon="flag" on /><Chip icon="folder" /><Chip icon="chat" on /></div></div>;
    case 'do': return <div className="hiw-scene"><Flow ui={ui} on={2} /><ol className="hiw-steps">{['chat', 'bell', 'checklist'].map((n, k) => <li key={n}><span>{k + 1}</span><Icon name={n} size={14} /><Bar w={70 - k * 12} /></li>)}</ol></div>;
    case 'try': return <div className="hiw-scene"><div className="hiw-sheet">{[78, 62, 70].map((w, k) => <span key={k} className="hiw-row"><Icon name="check" size={13} /><Bar w={w} /></span>)}<span className="hiw-row play"><Icon name="play" size={13} /><Bar w={48} /></span></div><Chip icon="timeline" /></div>;
    case 'people': return <div className="hiw-scene"><div className="hiw-crew"><span className="hiw-lead"><Av ch="A" tone="accent" /><Icon name="edit" size={13} /></span><span className="hiw-group"><Av ch="R" /><Av ch="M" /><Av ch="S" /><Icon name="play" size={13} /></span></div></div>;
    case 'orgs': return <div className="hiw-scene"><div className="hiw-orgs"><span className="hiw-org a"><Icon name="team" size={18} /></span><span className="hiw-bubble mid"><Icon name="chat" size={16} /></span><span className="hiw-org b"><Icon name="external" size={18} /></span></div></div>;
    case 'invite': return <div className="hiw-scene"><div className="hiw-orgs"><span className="hiw-org a"><Icon name="inbox" size={18} /></span><span className="hiw-link long" /><span className="hiw-org b"><Icon name="link" size={18} /><i className="hiw-lock"><Icon name="lock" size={11} /></i></span></div></div>;
    case 'join': return <div className="hiw-scene"><div className="hiw-split"><span className="hiw-door"><Icon name="team" size={20} /><Av ch="+" /></span><span className="hiw-or" /><span className="hiw-door"><Icon name="user" size={20} /><em>{ui.guest}</em></span></div></div>;
    case 'marks': return <div className="hiw-scene"><div className="hiw-chat"><span className="hiw-msg"><Av ch="P" /><Bar w={60} /><em className="ext">{ui.external}</em></span><span className="hiw-msg"><Av ch="S" /><Bar w={44} /><em className="ext">{ui.guest}</em></span><span className="hiw-msg mine"><Bar w={52} /><em>{ui.you}</em></span></div></div>;
    case 'sides': return <div className="hiw-scene"><div className="hiw-sheet two"><span className="hiw-row"><Icon name="clock" size={13} /><Bar w={58} /><i className="hiw-switch on" /></span><span className="hiw-row"><Icon name="paperclip" size={13} /><Bar w={44} /><i className="hiw-switch" /></span></div></div>;
    case 'leave': return <div className="hiw-scene"><div className="hiw-orgs"><span className="hiw-bubble"><Icon name="chat" size={16} /></span><span className="hiw-link" /><span className="hiw-org a"><Icon name="logout" size={18} /></span></div></div>;
    case 'policy': return <div className="hiw-scene"><div className="hiw-sheet">{[['user', 1], ['external', 1], ['paperclip', 0], ['clock', 1]].map(([n, on]) => <span key={n} className="hiw-row"><Icon name={n} size={13} /><Bar w={56} /><i className={`hiw-switch ${on ? 'on' : ''}`} /></span>)}</div></div>;
    case 'approve': return <div className="hiw-scene"><div className="hiw-sheet"><span className="hiw-row"><Av ch="N" /><Bar w={52} /><i className="hiw-yes"><Icon name="check" size={12} /></i><i className="hiw-no"><Icon name="close" size={12} /></i></span><span className="hiw-row dim"><Av ch="L" /><Bar w={40} /></span></div></div>;
    case 'standing': return <div className="hiw-scene"><div className="hiw-seg"><span className="on trusted">{ui.trusted}</span><span>{ui.ask}</span><span className="blocked">{ui.blocked}</span></div></div>;
    case 'control': return <div className="hiw-scene"><div className="hiw-cloud">{['lock', 'trash', 'download'].map((n) => <Chip key={n} icon={n} on />)}</div></div>;
    case 'switch': return <div className="hiw-scene"><div className="hiw-stack"><Av ch="A" tone="accent" /><Av ch="B" /><Av ch="C" /></div></div>;
    case 'speak': return <div className="hiw-scene"><div className="hiw-orgs"><span className="hiw-stack small"><Av ch="A" tone="accent" /><Av ch="B" /></span><span className="hiw-link" /><span className="hiw-bubble"><Icon name="external" size={16} /></span></div></div>;
    case 'filter': return <div className="hiw-scene"><div className="hiw-seg letters"><span className="on">A</span><span>B</span><span>C</span></div><div className="hiw-sheet two"><span className="hiw-row"><Av ch="A" tone="accent" /><Bar w={60} /></span><span className="hiw-row"><Av ch="A" tone="accent" /><Bar w={46} /></span></div></div>;
    default: return null;
  }
}
