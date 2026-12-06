import { useCallback, createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import OrbitBuddy from './OrbitBuddy.jsx';
import { FOLDLING_CAST } from './foldling-cast.js';
import { askFollingsPeer, cheerFolling, FOLLINGS_LABEL, follingsBeat, nextFollingsScene, talkToFolling, tickleAside, tickleFolling } from './follings-conversation.js';
import './foldling-family.css';
import './follings-premium.css';
import './follings-touch.css';
import FoldlingJourney, { journeyGeometry } from './FoldlingJourney.jsx';

const FamilyContext = createContext(null);
const initial = { greeting: 'orbit', glance: 'sprig', workspace: 'pip', summary: 'stack', wins: 'comet' };
const nookIds = Object.keys(initial);

/** Shared scene direction, but no scene-shaped UI: the characters live in Home's existing sections. */
export default function FoldlingFamily({ children, paused, suspended, hasDue, hasProgress, moment = null }) {
  const rootRef = useRef(null);
  const readiness = useRef({ scene: null, beat: 0 });
  const passes = useRef(0);
  const greetings = useRef(new Map());
  const tapSerial = useRef(0);
  // Three quick taps on the same Folling tickle it; each Folling remembers how many times today
  const taps = useRef({ id: null, last: 0, count: 0 });
  const tickled = useRef(new Map());
  const cheers = useRef(0);
  const live = useRef({});
  const [spots, setSpots] = useState(initial);
  const [visibleNooks, setVisibleNooks] = useState([]);
  const [enabled, setEnabled] = useState(true);
  const [motion, setMotion] = useState(false);
  const [line, setLine] = useState(null);
  const [reply, setReply] = useState(null);
  const [cycle, setCycle] = useState(0);
  const [journey, setJourney] = useState(null);
  const moving = motion && !paused && !suspended;
  const engaged = !!reply;

  // Keep the lead long enough to read, then give the other character their own turn.
  // Never scroll the page, move focus or open a separate chat to show it.
  useEffect(() => {
    if (!reply) return;
    const duration = Math.max(5200, Math.min(9500, reply.words.length * 65));
    const timer = setTimeout(() => {
      setReply(current => {
        if (!current || current !== reply) return current;
        if (!current.follow) return null;
        const nook = visibleNooks.find(id => spots[id] === current.follow.character);
        return nook ? { ...current.follow, nook, owner: current.owner, id: current.id, turn:'aside' } : null;
      });
    }, duration);
    return () => clearTimeout(timer);
  }, [reply, spots, visibleNooks]);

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
    if (!moving || engaged || journey) { setLine(null); return; }
    const { scene, beat } = readiness.current;
    const id = beat === 0 ? nextFollingsScene(scene, { hasDue, hasProgress }) : scene;
    const timer = setTimeout(() => {
      setLine(follingsBeat(id, beat));
      readiness.current = { scene: id, beat: (beat + 1) % 3 };
      setCycle(c => c + 1);
    }, cycle === 0 ? 2300 : beat === 0 ? 11600 : 4700);
    const hush = beat === 0 ? setTimeout(() => setLine(null), 5200) : undefined;
    return () => { clearTimeout(timer); clearTimeout(hush); };
  }, [moving, engaged, cycle, hasDue, hasProgress, journey]);

  const cancel = useCallback(() => setJourney(null), []);
  const finish = useCallback(({ from, to, character }) => {
    if (from !== to) setSpots(old => ({ ...old, [from]: old[to], [to]: character }));
    setJourney(null);
  }, []);
  const startTrip = useCallback((from, to) => {
    if (!moving || !rootRef.current || journey) return false;
    const path = journeyGeometry(rootRef.current,from,to);
    if (!path) return false;
    setJourney({ path, from, to, character:spots[from] });
    return true;
  }, [moving, journey, spots]);

  useEffect(() => {
    if (!moving || engaged || journey || visibleNooks.length === 0) return;
    const timer = setInterval(() => {
      const focused = document.activeElement;
      if (focused?.closest('[data-folling-nook]') || focused?.matches('input, textarea, [contenteditable=true]')) return;
      const first = passes.current++ % visibleNooks.length;
      const a = visibleNooks[first];
      if (!visibleNooks.slice(first + 1).concat(visibleNooks.slice(0, first)).some(b => startTrip(a,b))) startTrip(a,a);
    }, 9500 + (passes.current % 3) * 1800);
    return () => clearInterval(timer);
  }, [moving, engaged, visibleNooks, journey, startTrip]);

  useEffect(() => { if (!moving) cancel(); }, [moving,cancel]);
  useEffect(() => { if (suspended || !enabled) setReply(null); }, [suspended, enabled]);
  live.current = { spots, visibleNooks, enabled, suspended };
  // Someone finished a task while Home is open: Zivelle leads the cheer if she can see it, else whoever can.
  useEffect(() => {
    const onWin = () => {
      const { spots: at, visibleNooks: seen, enabled: on, suspended: away } = live.current;
      if (!on || away || !seen.length) return;
      const nook = seen.find(n => at[n] === 'comet') || seen[0];
      setJourney(null);
      setReply({ ...cheerFolling(at[nook], cheers.current++), follow: null, nook, owner: nook, id: ++tapSerial.current, turn: 'cheer' });
    };
    window.addEventListener('agram:celebrate', onWin);
    return () => window.removeEventListener('agram:celebrate', onWin);
  }, []);
  const state = useMemo(() => { const state = ({
    spots, visibleNooks, moving, suspended, enabled, reply, journey,
    line: moving && !engaged ? line : null,
    talk(id, character) {
      cancel();
      const visits = greetings.current.get(character) || 0;
      greetings.current.set(character, visits + 1);
      const current = talkToFolling(character, moving ? line?.topic : null, visits, moment);
      const listener = line?.listener && line.listener !== character ? line.listener : current.peer;
      const follow = moving && listener ? askFollingsPeer({ ...current, peer: listener }) : null;
      setReply({ ...current, follow, nook:id, owner:id, id:++tapSerial.current, turn:'hello' });
    },
    done() { taps.current.count = 0; setReply(null); },
    /** A tap: talk, or close what this Folling is saying; the third quick tap in a row is a tickle. */
    poke(id, character) {
      // Only quick taps (under half a second apart) build up to a tickle; anything slower is an ordinary tap
      const now = Date.now();
      const t = taps.current;
      t.count = t.id === id && now - t.last < 450 ? t.count + 1 : 1;
      t.id = id;
      t.last = now;
      if (t.count >= 3) {
        t.count = 0;
        cancel();
        const round = tickled.current.get(character) || 0;
        tickled.current.set(character, round + 1);
        const current = tickleFolling(character, round);
        const witnessSeen = visibleNooks.some(n => spots[n] === current.peer);
        setReply({ ...current, follow: witnessSeen ? tickleAside(current) : null, nook: id, owner: id, id: ++tapSerial.current, turn: 'tickle' });
        return;
      }
      if (t.count === 2) return; // a quick second tap: maybe a tickle on the way, don't flicker the speech bubble
      if (reply?.owner === id) state.done(); else state.talk(id, character);
    },
  }); return state; }, [spots, visibleNooks, moving, suspended, enabled, reply, line, engaged, journey, cancel, moment]);

  return <div ref={rootRef} className="content home" data-follings-home>
    <FamilyContext.Provider value={state}>{children}</FamilyContext.Provider>
    {journey && moving && <FoldlingJourney journey={journey} onFinish={finish} onCancel={cancel} />}
  </div>;
}

const signatures = {
  orbit: 'M8 14c5-4 14-4 20 0m-10-6h.1m7-3h.1',
  sprig: 'M11 17c0-6 5-9 10-9-1 5-4 9-10 9m6 1c2-5 5-6 9-6-1 4-4 7-9 6',
  pip: 'M12 11h10v7H12zm0 0 5 4 5-4m4 5h4',
  stack: 'M8 16c4-4 7-4 10-1 4-3 7-3 11 1m-21 3c4-3 7-3 10 0 4-3 7-3 11 0',
  comet: 'M17 8v9m-4-4h8m7 4h.1m-16 2h.1',
};

const reactionFaces = { orbit:'delighted', sprig:'delighted', pip:'surprised', stack:'rest', comet:'surprised' };

export function FoldlingNook({ id }) {
  const family = useContext(FamilyContext);
  const character = family.spots[id];
  const { name, kind } = FOLDLING_CAST[character];
  const visible = family.visibleNooks.includes(id);
  const airborne = family.moving && visible;
  const dialogue = family.reply || family.line;
  const speakerNook = dialogue && nookIds.find(nook => family.spots[nook] === dialogue.character);
  const addressee = dialogue?.follow?.character ?? dialogue?.listener;
  const speaking = dialogue?.character === character;
  const listening = airborne && !!addressee && addressee === character &&
    speakerNook && family.visibleNooks.includes(speakerNook) && !family.journey;
  const reply = family.reply?.character === character ? family.reply : null;
  const performing = !!(airborne && reply);
  const lean = { greeting: 1, glance: 1, workspace: 1, summary: -1, wins: -1 }[id];
  return <span className="home-folling-nook" data-folling-nook={id} data-folling-character={character} data-departed={family.journey?.from === id ? '' : undefined}>
    <button className="home-folling-button" type="button" disabled={family.suspended || !family.enabled || family.journey?.from === id}
      aria-label={`${FOLLINGS_LABEL}: Say hi to ${name}`} aria-pressed={family.reply?.owner === id}
      onKeyDown={event => { if (family.reply && event.key === 'Escape') { event.stopPropagation(); family.done(); } }}
      onClick={() => family.poke(id, character)}>
      <span className="home-folling-arrival" key={character} data-airborne={airborne} data-listening={listening ? '' : undefined}>
        <svg className="home-folling-trace" viewBox="0 0 36 24" fill="none" aria-hidden="true">
          <path d={signatures[character]} stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span className="folling-attention" style={listening ? { '--attention-lean': `${lean * 5}deg` } : undefined}>
          <span className="folling-touch-performance" data-touch-beat={performing ? reply.turn : undefined}>
            <OrbitBuddy kind={kind} still={!airborne}
              greeting={speaking} rigReaction={performing ? reply.id : undefined} rigTurn={reply?.turn} pose={reply ? (reply.turn === 'tickle' || reply.turn === 'cheer' ? 'delighted' : reactionFaces[character]) : undefined} />
            {performing && <svg className="folling-touch-motif" key={reply.id+reply.turn}
              viewBox="0 0 36 24" fill="none" aria-hidden="true" focusable="false">
              <path d={signatures[character]} stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>}
          </span>
        </span>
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
  return <div className="home-folling-chat" data-speaker={words.character} data-folling-chat={id} data-ambient={!reply ? '' : undefined} data-speech-turn={reply?.turn}
    >
    <p className="home-folling-quote" role={reply ? 'status' : undefined} aria-label={reply ? 'Follings reply' : undefined}
      aria-hidden={reply ? undefined : true}><strong>{reply && <svg className="folling-speech-mark" viewBox="0 0 36 24" fill="none" aria-hidden="true" focusable="false"><path d={signatures[words.character]} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>}{name}</strong><span>{words.words}</span></p>
  </div>;
}
