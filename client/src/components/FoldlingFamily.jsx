import { useEffect, useRef, useState } from 'react';
import OrbitBuddy from './OrbitBuddy.jsx';
import { FOLDLING_CAST } from './foldling-cast.js';
import './foldling-family.css';
import { askFollingsPeer, choices, FOLLINGS_LABEL, follingsBeat, nextFollingsScene, talkToFolling } from './follings-conversation.js';

const family = Object.keys(FOLDLING_CAST);
export default function FoldlingFamily({ paused, suspended, hasDue, hasProgress }) {
  const stage = useRef(null);
  const [active, setActive] = useState(false);
  const [line, setLine] = useState(null);
  const [reply, setReply] = useState(null);
  const [cycle, setCycle] = useState(0);
  const cursor = useRef({ scene: null, beat: 0 });
  const engaged = !!reply;
  const moving = active && !paused && !suspended;

  useEffect(() => {
    const el = stage.current;
    const root = document.documentElement;
    const media = window.matchMedia('(prefers-reduced-motion: no-preference) and (forced-colors: none)');
    let inView = false;
    function sync() {
      setActive(inView && !document.hidden && media.matches &&
        !root.matches('[data-reduce-motion], [data-simple], [data-no-playful], [data-phone-keyboard]'));
    }
    const visibility = new IntersectionObserver(([entry]) => { inView = entry.isIntersecting; sync(); }, { threshold: .15 });
    const prefs = new MutationObserver(sync);
    visibility.observe(el);
    prefs.observe(root, { attributes: true, attributeFilter: ['data-reduce-motion', 'data-simple', 'data-no-playful', 'data-phone-keyboard'] });
    media.addEventListener('change', sync);
    document.addEventListener('visibilitychange', sync);
    return () => {
      visibility.disconnect();
      prefs.disconnect();
      media.removeEventListener('change', sync);
      document.removeEventListener('visibilitychange', sync);
    };
  }, []);

  useEffect(() => {
    if (!moving || engaged) { setLine(null); return; }
    const { scene, beat } = cursor.current;
    const id = beat === 0 ? nextFollingsScene(scene, { hasDue, hasProgress }) : scene;
    const next = setTimeout(() => {
      setLine(follingsBeat(id, beat));
      cursor.current = { scene: id, beat: (beat + 1) % 3 };
      setCycle(n => n + 1);
    }, cycle === 0 ? 2300 : beat === 0 ? 10500 : 4200);
    const quiet = beat === 0 ? setTimeout(() => setLine(null), 4900) : undefined;
    return () => { clearTimeout(next); clearTimeout(quiet); };
  }, [moving, cycle, engaged, hasDue, hasProgress]);

  useEffect(() => { if (suspended) setReply(null); }, [suspended]);

  function talk(character, topic = line?.topic || null) {
    setReply({ ...talkToFolling(character, topic), at: Date.now() });
  }

  function closeConversation() {
    const actor = stage.current?.querySelector(`[data-family-member="${reply.character}"] button`);
    actor?.focus({ preventScroll: true });
    setReply(null);
  }

  const words = suspended ? null : reply || (moving ? line : null);
  return (
    <section className="foldling-family" aria-labelledby="foldling-family-title" ref={stage}
      data-moving={moving} data-suspended={suspended ? '' : undefined}>
      <header className="foldling-family-label">
        <h2 id="foldling-family-title">{FOLLINGS_LABEL}</h2>
        <p>Pick someone to talk to</p>
      </header>
      <div className="foldling-family-cast">
        {family.map(character => {
          const { name, kind } = FOLDLING_CAST[character];
          return <div className="foldling-family-spot" data-family-member={character} key={character}>
            <button type="button" aria-label={`Say hi to ${name}`} disabled={suspended}
              className="foldling-family-actor" data-speaking={words?.character === character ? '' : undefined}
              data-listening={words?.listener === character ? '' : undefined}
              onClick={() => talk(character, reply?.topic || line?.topic || null)}>
              <span className="foldling-family-flight"><OrbitBuddy kind={kind} still={!moving} greeting={words?.character === character}
                reactionKey={reply?.character === character ? reply.at : undefined} /></span>
            </button>
            <span className="foldling-family-name">{name}</span>
          </div>;
        })}
      </div>
      <div className="foldling-family-dialogue" aria-hidden="true">
        {words && <p className="foldling-family-bubble" data-speaker={words.character}>
          <strong>{FOLDLING_CAST[words.character].name}</strong> {words.words}
        </p>}
      </div>
      {reply && !suspended && <div className="foldling-family-choices" role="group" aria-label="Join the Follings conversation"
        onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); closeConversation(); } }}>
        {choices.map(choice => <button key={choice.id} type="button" aria-pressed={reply.topic === choice.id}
          onClick={() => talk(reply.character, choice.id)}>{choice.label}</button>)}
        <button type="button" hidden={!reply.topic || !reply.peer}
          onClick={() => { setReply({ ...askFollingsPeer(reply), at: Date.now() }); stage.current?.querySelector('.foldling-family-end')?.focus({ preventScroll: true }); }}>
          Ask another Folling
        </button>
        <button className="foldling-family-end" type="button" onClick={closeConversation}>Done chatting</button>
      </div>}
      <span className="foldling-family-sr" role="status">{reply && !suspended ? FOLDLING_CAST[reply.character].name + ': ' + reply.words : ''}</span>
    </section>
  );
}
