import { useEffect, useRef, useState } from 'react';
import OrbitBuddy from './OrbitBuddy.jsx';
import { FOLDLING_CAST } from './foldling-cast.js';
import './foldling-family.css';

const family = Object.keys(FOLDLING_CAST);
// Each exchange has a setup, a character-to-character reply, and a little aside.
const scenes = [
  [['orbit', 'Mimri, your leaf is tickling my orbit.'], ['sprig', 'It likes you. It doesn’t do that to everyone.'], ['orbit', 'There’s room up here if you’d like to float with us.']],
  [['pip', 'Brackit, I’ve delivered your bookmark.'], ['stack', 'Pelliko, that’s a biscuit. Please leave it there.'], ['pip', 'Want one? We’ve got a perfectly good second bookmark.']],
  [['comet', 'Watch this, Veylo. No hands!'], ['orbit', 'Zivelle, you’re upside down.'], ['comet', 'Did you see? I meant to do almost all of that.']],
  [['stack', 'Mimri, what are you growing today?'], ['sprig', 'A little bit of patience. It’s taking ages.'], ['stack', 'You can sit with us while it grows.']],
  [['pip', 'Does anyone remember where I left my parcel?'], ['comet', 'Pelliko, you’re hugging it.'], ['pip', 'You saw nothing. We’re calling this a successful delivery.']],
];
const hellos = {
  orbit: ['Hey, you. Come float with me for a second.', 'I’ve been thinking. Does a cloud know it’s a cloud?'],
  sprig: ['A tiny leaf for your pocket. For luck.', 'Shh. I’m listening for the moment a seed wakes up.'],
  pip: ['Delivery for you: one very enthusiastic hello!', 'This parcel is for later. I’m practicing not opening it.'],
  stack: ['I saved you the page with the good bit.', 'If a book falls open on its own, you have to read that page. House rules.'],
  comet: ['You made it! I almost did a backflip.', 'I’m saving my best cartwheel for when you need it.'],
};

export default function FoldlingFamily({ paused, suspended }) {
  const stage = useRef(null);
  const [active, setActive] = useState(false);
  const [line, setLine] = useState(null);
  const [reply, setReply] = useState(null);
  const [cycle, setCycle] = useState(0);
  const cursor = useRef({ scene: 0, beat: 0 });
  const greetings = useRef({});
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
    if (!moving) { setLine(null); return; }
    const { scene, beat } = cursor.current;
    const next = setTimeout(() => {
      const [character, words] = scenes[scene][beat];
      setLine({ character, words, listener: beat === 0 ? scenes[scene][1][0] : beat === 1 ? scenes[scene][0][0] : null });
      cursor.current = beat === 2 ? { scene: (scene + 1) % scenes.length, beat: 0 } : { scene, beat: beat + 1 };
      setCycle(n => n + 1);
    }, cycle === 0 ? 2300 : beat === 0 ? 10500 : 4200 + scene * 170);
    const quiet = beat === 0 ? setTimeout(() => setLine(null), 4900) : undefined;
    return () => { clearTimeout(next); clearTimeout(quiet); };
  }, [moving, cycle]);

  useEffect(() => {
    if (!reply) return;
    const timeout = setTimeout(() => setReply(null), 5200);
    return () => clearTimeout(timeout);
  }, [reply]);
  useEffect(() => { if (suspended) setReply(null); }, [suspended]);

  function greet(character) {
    const turn = greetings.current[character] || 0;
    greetings.current[character] = turn + 1;
    setReply({ character, words: hellos[character][turn % hellos[character].length], at: Date.now() });
  }

  const words = suspended ? null : reply || (moving ? line : null);
  return (
    <section className="foldling-family" aria-labelledby="foldling-family-title" ref={stage}
      data-moving={moving} data-suspended={suspended ? '' : undefined}>
      <header className="foldling-family-label">
        <h2 id="foldling-family-title">The Follings</h2>
        <p>Say hi to the family</p>
      </header>
      <div className="foldling-family-cast">
        {family.map(character => {
          const { name, kind } = FOLDLING_CAST[character];
          return <div className="foldling-family-spot" data-family-member={character} key={character}>
            <button type="button" aria-label={`Say hi to ${name}`} disabled={suspended}
              className="foldling-family-actor" data-speaking={words?.character === character ? '' : undefined}
              data-listening={words?.listener === character ? '' : undefined}
              onClick={() => greet(character)}>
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
      <span className="foldling-family-sr" role="status">{reply && !suspended ? FOLDLING_CAST[reply.character].name + ': ' + reply.words : ''}</span>
    </section>
  );
}
