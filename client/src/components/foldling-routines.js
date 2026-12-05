import { useEffect, useState } from 'react';
import { canStageFoldlings, FOLDLING_MOBILE_STAGE } from './foldling-surface.js';

const MOTION = '(prefers-reduced-motion: no-preference) and (forced-colors: none)';
const EDITOR = ':is(input, textarea, select, [contenteditable]:not([contenteditable="false"])):focus';
const OVERLAY = '[role="dialog"], [role="alertdialog"], .chat.has-open';
const DISABLED = '[data-no-playful], [data-simple], [data-reduce-motion]';
const waits = (min, max) => min + Math.floor(Math.random() * (max - min + 1));

// The length includes the last settle, not just the accent beat.
export const ROUTINES = {
  orbit: [
    ['orbit-waltz', 1570, 'delighted'], ['orbit-peek', 1020, 'surprised'],
    ['orbit-sneeze', 1320, 'surprised'], ['orbit-halo', 1740, 'delighted'],
    ['orbit-bow', 1230, 'blink'], ['orbit-doubletake', 1100, 'surprised'],
    ['orbit-moon', 1880, 'surprised'],
    ['orbit-lightbulb', 2530, 'surprised'], ['orbit-nap', 5150, 'sleepy'],
  ],
  sprig: [
    ['sprig-shuffle', 1390, 'delighted'], ['sprig-stretch', 1540, 'blink'],
    ['sprig-dew', 1610, 'surprised'], ['sprig-heart', 1500, 'delighted'],
    ['sprig-wiggle', 1270, 'delighted'], ['sprig-bashful', 1420, 'blink'],
    ['sprig-curtain', 1880, 'surprised'],
    ['sprig-couch-nap', 5760, 'sleepy'], ['sprig-nap', 5700, 'sleepy'],
  ],
  pip: [
    ['pip-skip', 1160, 'delighted'], ['pip-delivery', 1440, 'delighted'],
    ['pip-boop', 1650, 'surprised'], ['pip-stamp', 1460, 'delighted'],
    ['pip-curtsy', 1050, 'blink'], ['pip-tip-toe', 1420, 'surprised'],
    ['pip-return', 1990, 'delighted'],
    ['pip-stargift', 2650, 'delighted'], ['pip-nap', 4850, 'sleepy'],
  ],
  stack: [
    ['stack-two-step', 1700, 'delighted'], ['stack-straighten', 1280, 'blink'],
    ['stack-hat', 1810, 'delighted'], ['stack-page', 1490, 'surprised'],
    ['stack-glasses', 1300, 'blink'], ['stack-heel-tap', 1100, 'delighted'],
    ['stack-tabs', 1730, 'surprised'],
    ['stack-book', 3480, 'rest'], ['stack-nap', 5700, 'sleepy'],
  ],
  comet: [
    ['comet-loop', 1380, 'delighted'], ['comet-spark', 980, 'surprised'],
    ['comet-five', 1480, 'delighted'], ['comet-tail', 1620, 'delighted'],
    ['comet-somersault', 1480, 'surprised'], ['comet-curtsy', 1240, 'blink'],
    ['comet-rosette', 2030, 'delighted'],
    ['comet-crayon', 2960, 'delighted'], ['comet-nap', 5300, 'sleepy'],
  ],
};

// A board may show the same character in several columns. They don't perform in chorus.
let performer = null;
let nextAfter = 0;
const lastByCharacter = new Map();

export function useFoldlingRoutine(ref, character, still) {
  const [routine, setRoutine] = useState(null);
  const [living, setLiving] = useState(false);
  useEffect(() => {
    const actor = ref.current;
    if (!actor || still || !window.IntersectionObserver) return;
    const media = window.matchMedia(MOTION);
    const phone = window.matchMedia(FOLDLING_MOBILE_STAGE);
    const root = document.documentElement;
    let visible = false;
    let timer;
    let ending;
    const qualifies = () => visible && canStageFoldlings() && media.matches && !document.hidden && !root.matches(DISABLED);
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
      const [name, duration, pose] = choices[waits(0, choices.length - 1)];
      lastByCharacter.set(character, name);
      performer = actor;
      nextAfter = Date.now() + duration + waits(8000, 14500);
      setRoutine({ name, duration, pose });
      ending = setTimeout(() => {
        if (performer === actor) performer = null;
        setRoutine(null);
        schedule(waits(10500, 22500));
      }, duration);
    }
    function restart() {
      cancel();
      setLiving(qualifies());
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
    phone.addEventListener('change', restart);
    document.addEventListener('visibilitychange', restart);
    document.addEventListener('focusin', editing);
    window.addEventListener('qc:ease', restart);
    return () => {
      observer.disconnect();
      media.removeEventListener('change', restart);
      phone.removeEventListener('change', restart);
      document.removeEventListener('visibilitychange', restart);
      document.removeEventListener('focusin', editing);
      window.removeEventListener('qc:ease', restart);
      cancel();
      setLiving(false);
    };
  }, [character, ref, still]);

  return { routine: still ? null : routine, living: !still && living };
}
