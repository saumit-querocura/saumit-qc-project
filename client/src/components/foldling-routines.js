import { useEffect, useState } from 'react';

const MEDIA = '(max-width: 820px) and (min-height: 550px) and (prefers-reduced-motion: no-preference) and (forced-colors: none)';
const EDITOR = ':is(input, textarea, select, [contenteditable]:not([contenteditable="false"])):focus';
const OVERLAY = '[role="dialog"], [role="alertdialog"], .chat.has-open';
const DISABLED = '[data-no-playful], [data-simple], [data-reduce-motion]';
const waits = (min, max) => min + Math.floor(Math.random() * (max - min + 1));

// The length includes the last settle, not just the accent beat.
export const ROUTINES = {
  orbit: [['orbit-waltz', 1570], ['orbit-peek', 1020], ['orbit-nap', 5150]],
  sprig: [['sprig-shuffle', 1390], ['sprig-stretch', 1540], ['sprig-nap', 5700]],
  pip: [['pip-skip', 1160], ['pip-delivery', 1440], ['pip-nap', 4850]],
  stack: [['stack-two-step', 1700], ['stack-straighten', 1280], ['stack-nap', 5700]],
  comet: [['comet-loop', 1380], ['comet-spark', 980], ['comet-nap', 5300]],
};

// A board may show the same character in several columns. They don't perform in chorus.
let performer = null;
let nextAfter = 0;
const lastByCharacter = new Map();

export function useFoldlingRoutine(ref, character, still) {
  const [routine, setRoutine] = useState(null);
  useEffect(() => {
    const actor = ref.current;
    if (!actor || still || !window.IntersectionObserver) return;
    const media = window.matchMedia(MEDIA);
    const root = document.documentElement;
    let visible = false;
    let timer;
    let ending;
    const qualifies = () => visible && media.matches && !document.hidden && !root.matches(DISABLED);
    const quiet = () => !root.hasAttribute('data-phone-keyboard')
      && !document.querySelector(EDITOR)
      && !Array.from(document.querySelectorAll(OVERLAY)).some(el => el.getClientRects().length)
      && !document.querySelector('.foldling-note[data-speaking]');
    function cancel() {
      clearTimeout(timer);
      clearTimeout(ending);
      if (performer === actor) performer = null;
      setRoutine(null);
    }
    function schedule(ms) {
      clearTimeout(timer);
      if (qualifies()) timer = setTimeout(perform, ms);
    }
    function perform() {
      if (!qualifies()) return;
      if (performer || Date.now() < nextAfter || !quiet() || !actor.getClientRects().length) {
        schedule(waits(4000, 7500));
        return;
      }
      const choices = ROUTINES[character].filter(([name]) => name !== lastByCharacter.get(character));
      const [name, duration] = choices[waits(0, choices.length - 1)];
      lastByCharacter.set(character, name);
      performer = actor;
      nextAfter = Date.now() + duration + waits(8000, 14500);
      setRoutine({ name, duration });
      ending = setTimeout(() => {
        if (performer === actor) performer = null;
        setRoutine(null);
        schedule(waits(10500, 22500));
      }, duration);
    }
    function restart() {
      cancel();
      schedule(waits(4500, 8500));
    }
    function editing(event) {
      if (event.target.matches(EDITOR) || event.target.closest(OVERLAY)) restart();
    }
    const observer = new IntersectionObserver(([entry]) => {
      const onScreen = entry.isIntersecting && entry.intersectionRatio >= .65;
      if (onScreen !== visible) {
        visible = onScreen;
        restart();
      }
    }, { threshold: .65 });
    observer.observe(actor);
    media.addEventListener('change', restart);
    document.addEventListener('visibilitychange', restart);
    document.addEventListener('focusin', editing);
    window.addEventListener('qc:ease', restart);
    return () => {
      observer.disconnect();
      media.removeEventListener('change', restart);
      document.removeEventListener('visibilitychange', restart);
      document.removeEventListener('focusin', editing);
      window.removeEventListener('qc:ease', restart);
      cancel();
    };
  }, [character, ref, still]);

  return still ? null : routine;
}
