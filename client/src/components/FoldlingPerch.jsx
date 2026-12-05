import { useEffect, useRef, useState } from 'react';
import { FOLDLING_CAST } from './foldling-cast.js';
import OrbitBuddy from './OrbitBuddy.jsx';

const PERCHES = {
  myday: { ...FOLDLING_CAST.sprig, lines: ['One leaf at a time.', 'Today has room to grow.', 'Leave a little breathing room.'] },
  my: { ...FOLDLING_CAST.sprig, lines: ['Small steps still count.', 'No need to grow all at once.', 'Start with one small thing.'] },
  all: { ...FOLDLING_CAST.stack, lines: ['One fold at a time.', 'Every little move counts.', 'Good work takes shape.'] },
  inbox: { ...FOLDLING_CAST.pip, lines: ['On my best inbox behaviour.', 'Special delivery: a wave.', 'A little hello from Pelliko.'] },
  messages: { ...FOLDLING_CAST.pip, lines: ['Paper plane at the ready.', 'A wave from this side.', 'Every good chat starts somewhere.'] },
  events: { ...FOLDLING_CAST.orbit, lines: ['Leave room between orbits.', 'My favourite time? Snack time.', 'Even planets take a lap.'] },
  files: { ...FOLDLING_CAST.stack, lines: ['I have a soft spot for paper.', 'Filing under: very nice.', 'A good fold goes a long way.'] },
  achievements: { ...FOLDLING_CAST.comet, lines: ['Little wins leave trails.', 'A tiny cheer from Zivelle.', 'Even sparks deserve a moment.'] },
};

const PHONE = '(max-width: 820px) and (min-height: 550px)';
const EDITING = ':is(input, textarea, select, [contenteditable]:not([contenteditable="false"])):focus';
const OBSTRUCTION = '[role="dialog"], [role="alertdialog"], .chat.has-open';
const delay = (min, max) => min + Math.floor(Math.random() * (max - min + 1));

/** Decorative and entirely local: no user content, requests, sounds or live announcements. */
export default function FoldlingPerch({ view, suspended }) {
  const perch = Object.hasOwn(PERCHES, view) ? PERCHES[view] : null;
  const [note, setNote] = useState(null);
  const nextAfter = useRef(0);
  const previous = useRef({});
  const serial = useRef(0);

  useEffect(() => {
    if (!perch || suspended) return;
    const phone = window.matchMedia(PHONE);
    const root = document.documentElement;
    let timer;
    let expiry;
    const clear = () => { clearTimeout(timer); clearTimeout(expiry); };
    function schedule(ms) {
      clearTimeout(timer);
      timer = setTimeout(visit, ms);
    }
    function enabled() {
      return phone.matches && !document.hidden && !root.matches('[data-no-playful], [data-simple]');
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
      const choices = perch.lines.filter(line => line !== previous.current[view]);
      const line = choices[delay(0, choices.length - 1)];
      previous.current[view] = line;
      setNote({ view, line, id: ++serial.current });
      nextAfter.current = Date.now() + delay(48000, 75000);
      expiry = setTimeout(() => setNote(null), 9500);
      schedule(nextAfter.current - Date.now());
    }
    function restart() {
      clear();
      setNote(null);
      if (enabled()) schedule(Math.max(nextAfter.current - Date.now(), delay(7000, 12000)));
    }
    function editing(event) {
      if (!event.target.matches(EDITING)) return;
      setNote(null);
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
  }, [view, perch, suspended]);

  if (!perch) return null;
  const speaking = !suspended && note?.view === view;
  return (
    <span className="foldling-perch" aria-hidden="true">
      <span className="foldling-note" key={speaking ? note.id : 0} data-speaking={speaking ? '' : undefined}>
        {speaking && <span className="foldling-quote"><b>{perch.name}</b><span>{note.line}</span></span>}
        <OrbitBuddy kind={perch.kind} still={speaking || suspended} greeting={speaking} />
      </span>
    </span>
  );
}
