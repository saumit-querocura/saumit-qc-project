import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import OrbitBuddy from './OrbitBuddy.jsx';
import { FOLDLING_CAST } from './foldling-cast.js';
import { askFollingsPeer, choices, FOLLINGS_LABEL, follingsBeat, nextFollingsScene, talkToFolling } from './follings-conversation.js';
import './foldling-family.css';

const FamilyContext = createContext(null);
const initial = { greeting: 'orbit', glance: 'sprig', workspace: 'pip', summary: 'stack', wins: 'comet' };
const nookIds = Object.keys(initial);

/** Shared scene direction, but no scene-shaped UI: the characters live in Home's existing sections. */
export default function FoldlingFamily({ children, paused, suspended, hasDue, hasProgress }) {
  const rootRef = useRef(null);
  const readiness = useRef({ scene: null, beat: 0 });
  const passes = useRef(0);
  const [spots, setSpots] = useState(initial);
  const [visibleNooks, setVisibleNooks] = useState([]);
  const [enabled, setEnabled] = useState(true);
  const [motion, setMotion] = useState(false);
  const [line, setLine] = useState(null);
  const [reply, setReply] = useState(null);
  const [cycle, setCycle] = useState(0);
  const moving = motion && !paused && !suspended;
  const engaged = !!reply;

  useEffect(() => {
    const root = document.documentElement;
    const media = window.matchMedia('(prefers-reduced-motion: no-preference) and (forced-colors: none)');
    const visible = new Set();
    function sync() {
      const play = !root.matches('[data-simple], [data-no-playful]');
      setEnabled(play);
      setMotion(play && media.matches && !document.hidden &&
        !root.matches('[data-reduce-motion], [data-phone-keyboard]'));
    }
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.intersectionRatio >= .8) visible.add(entry.target.dataset.follingNook);
        else visible.delete(entry.target.dataset.follingNook);
      }
      setVisibleNooks(nookIds.filter(id => visible.has(id)));
    }, { threshold: [0, .8] });
    rootRef.current.querySelectorAll('[data-folling-nook]').forEach(el => observer.observe(el));
    const prefs = new MutationObserver(sync);
    prefs.observe(root, { attributes: true, attributeFilter: ['data-simple','data-no-playful','data-reduce-motion','data-phone-keyboard'] });
    media.addEventListener('change', sync);
    document.addEventListener('visibilitychange', sync);
    sync();
    return () => {
      observer.disconnect();
      prefs.disconnect();
      media.removeEventListener('change', sync);
      document.removeEventListener('visibilitychange', sync);
    };
  }, []);

  useEffect(() => {
    if (!moving || engaged) { setLine(null); return; }
    const { scene, beat } = readiness.current;
    const id = beat === 0 ? nextFollingsScene(scene, { hasDue, hasProgress }) : scene;
    const timer = setTimeout(() => {
      setLine(follingsBeat(id, beat));
      readiness.current = { scene: id, beat: (beat + 1) % 3 };
      setCycle(c => c + 1);
    }, cycle === 0 ? 2300 : beat === 0 ? 11600 : 4700);
    const hush = beat === 0 ? setTimeout(() => setLine(null), 5200) : undefined;
    return () => { clearTimeout(timer); clearTimeout(hush); };
  }, [moving, engaged, cycle, hasDue, hasProgress]);

  useEffect(() => {
    if (!moving || engaged || visibleNooks.length < 2) return;
    const timer = setInterval(() => {
      const focused = document.activeElement;
      if (focused?.closest('[data-folling-nook]') || focused?.matches('input, textarea, [contenteditable=true]')) return;
      const first = passes.current++ % visibleNooks.length;
      const a = visibleNooks[first], b = visibleNooks[(first + 1) % visibleNooks.length];
      // Pass between the perches with a soft departure/arrival, never a
      // floating hit target or a character crossing an actual task control.
      setSpots(old => ({ ...old, [a]: old[b], [b]: old[a] }));
    }, 24000);
    return () => clearInterval(timer);
  }, [moving, engaged, visibleNooks]);

  useEffect(() => { if (suspended || !enabled) setReply(null); }, [suspended, enabled]);
  const state = useMemo(() => ({
    spots, visibleNooks, moving, suspended, enabled, reply,
    line: moving && !engaged ? line : null,
    talk(id, character, topic = null) {
      setReply({ ...talkToFolling(character, topic), nook: id, at: Date.now() });
    },
    peer(id, current) {
      setReply({ ...askFollingsPeer(current), nook: id, at: Date.now() });
      rootRef.current?.querySelector(`[data-folling-chat="${id}"] .folling-chat-end`)?.focus({ preventScroll:true });
    },
    done(id) {
      rootRef.current?.querySelector(`[data-folling-nook="${id}"] button`)?.focus({ preventScroll:true });
      setReply(null);
    },
  }), [spots, visibleNooks, moving, suspended, enabled, reply, line, engaged]);

  return <div ref={rootRef} className="content home" data-follings-home>
    <FamilyContext.Provider value={state}>{children}</FamilyContext.Provider>
  </div>;
}

const signatures = {
  orbit: 'M8 14c5-4 14-4 20 0m-10-6h.1m7-3h.1',
  sprig: 'M11 17c0-6 5-9 10-9-1 5-4 9-10 9m6 1c2-5 5-6 9-6-1 4-4 7-9 6',
  pip: 'M12 11h10v7H12zm0 0 5 4 5-4m4 5h4',
  stack: 'M8 16c4-4 7-4 10-1 4-3 7-3 11 1m-21 3c4-3 7-3 10 0 4-3 7-3 11 0',
  comet: 'M17 8v9m-4-4h8m7 4h.1m-16 2h.1',
};

export function FoldlingNook({ id }) {
  const family = useContext(FamilyContext);
  const character = family.spots[id];
  const { name, kind } = FOLDLING_CAST[character];
  const visible = family.visibleNooks.includes(id);
  const airborne = family.moving && visible;
  const speaking = family.reply?.character === character || family.line?.character === character;
  return <span className="home-folling-nook" data-folling-nook={id} data-folling-character={character}>
    <button className="home-folling-button" type="button" disabled={family.suspended || !family.enabled}
      aria-label={`${FOLLINGS_LABEL}: Say hi to ${name}`} aria-expanded={family.reply?.nook === id}
      onClick={() => family.reply?.nook === id ? family.done(id) : family.talk(id, character, family.line?.topic || null)}>
      <span className="home-folling-arrival" key={character} data-airborne={airborne}>
        <svg className="home-folling-trace" viewBox="0 0 36 24" fill="none" aria-hidden="true">
          <path d={signatures[character]} stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <OrbitBuddy kind={kind} still={!airborne} greeting={speaking}
          reactionKey={family.reply?.character === character ? family.reply.at : undefined} />
      </span>
    </button>
    {id === 'greeting' && <span className="home-folling-label" aria-hidden="true">{FOLLINGS_LABEL}</span>}
  </span>;
}

export function FoldlingChat({ id }) {
  const family = useContext(FamilyContext);
  const reply = family.reply?.nook === id ? family.reply : null;
  const ambient = family.visibleNooks.includes(id) && family.line?.character === family.spots[id] ? family.line : null;
  const words = family.suspended ? null : reply || ambient;
  if (!words || !family.enabled) return null;
  const name = FOLDLING_CAST[words.character].name;
  return <div className="home-folling-chat" data-folling-chat={id} data-ambient={!reply ? '' : undefined}
    onKeyDown={event => { if (reply && event.key === 'Escape') { event.stopPropagation(); family.done(id); } }}>
    <p className="home-folling-quote" role={reply ? 'status' : undefined} aria-label={reply ? 'Follings reply' : undefined}
      aria-hidden={reply ? undefined : true}><strong>{name}</strong> {words.words}</p>
    {reply && <div className="home-folling-options" role="group" aria-label="Join the Follings conversation">
      {choices.map(choice => <button key={choice.id} type="button" aria-pressed={reply.topic === choice.id}
        onClick={() => family.talk(id, reply.character, choice.id)}>{choice.label}</button>)}
      {reply.topic && reply.peer && <button type="button" onClick={() => family.peer(id, reply)}>Ask another Folling</button>}
      <button className="folling-chat-end" type="button" onClick={() => family.done(id)}>Done chatting</button>
    </div>}
  </div>;
}
