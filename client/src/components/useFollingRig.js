import { useEffect, useRef } from 'react';
import { aimFolling, stepSpring } from './folling-physics.js';

const TUNE = {
  orbit: [185, 16, -56, -7, 5.6], sprig: [155, 15, -38, 5, 4.3],
  pip: [245, 20, -71, -8, 4.9], stack: [175, 22, -24, 9, 6.3], comet: [210, 15, -111, 10, 4.7],
};
const EDITOR = 'textarea, input:not([type]), input:is([type=text],[type=search],[type=email],[type=url],[type=tel],[type=password],[type=number]), [contenteditable]:not([contenteditable="false"])';
const QUIET = '[data-reduce-motion],[data-simple],[data-no-playful],[data-phone-keyboard]';
const FRAME_MS = 1000 / 60;
const MOTION = '(prefers-reduced-motion: no-preference) and (forced-colors: none)';
const axis = () => ({ x: 0, v: 0 });
const rounded = x => x.toFixed(2);
let stage;

function makeStage() {
  const actors = new Map();
  const active = new Set();
  const media = window.matchMedia(MOTION);
  let frame = null, previous = 0, nextPaint = 0, pointer = null, needsAim = false;
  const canMove = () => media.matches && !document.hidden && !document.documentElement.matches(QUIET);
  function queue() { if (frame === null) frame = requestAnimationFrame(tick); }
  function aim() { if (active.size) { needsAim = true; queue(); } }

  function planBlink(entry) {
    entry.blink = setTimeout(() => {
      if (!active.has(entry)) return;
      if (!entry.svg.hasAttribute('data-routine') && !entry.thinking) {
        entry.svg.setAttribute('data-rig-blink', '');
        entry.unblink = setTimeout(() => entry.svg.removeAttribute('data-rig-blink'), 165);
      }
      planBlink(entry);
    }, 2400 + Math.random() * 4900);
  }

  function stop(entry) {
    active.delete(entry);
    clearTimeout(entry.blink);
    clearTimeout(entry.unblink);
    for (const key of ['x', 'y', 'hop', 'squash', 'lean']) entry[key] = axis();
    entry.goal = [0, 0];
    entry.thinking = false;
    entry.alert = false;
    entry.svg.removeAttribute('data-rig-active');
    entry.svg.removeAttribute('data-rig-blink');
    for (const part of [entry.body, entry.face, ...entry.eyes.map(eye => eye.node)]) part.removeAttribute('transform');
  }

  function sync() {
    const allowed = canMove();
    for (const entry of actors.values()) {
      if (allowed && entry.visible) {
        if (!active.has(entry)) {
          active.add(entry);
          entry.svg.style.setProperty('--rig-breath-time', `${(entry.tune[4] * (.92 + Math.random() * .16)).toFixed(2)}s`);
          entry.svg.style.setProperty('--rig-breath-phase', `-${(Math.random() * 4).toFixed(2)}s`);
          entry.svg.setAttribute('data-rig-active', '');
          planBlink(entry);
        }
      } else if (active.has(entry)) stop(entry);
    }
    if (!active.size) {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
      previous = nextPaint = 0;
      pointer = null;
      needsAim = false;
    } else aim();
  }

  function tick(ms) {
    frame = null;
    // Follow display timing but don't write transforms at 120/144 Hz.
    if (nextPaint && ms + .5 < nextPaint) { queue(); return; }
    nextPaint = nextPaint && ms - nextPaint < FRAME_MS ? nextPaint + FRAME_MS : ms + FRAME_MS;
    const dt = previous ? (ms - previous) / 1000 : 1 / 60;
    previous = ms;
    // Measure only after a pointer/focus/layout event, and before any writes.
    if (needsAim) {
      needsAim = false;
      const editor = document.activeElement?.closest(EDITOR);
      const box = editor?.getBoundingClientRect();
      const point = box ? [box.left + box.width / 2, box.top + box.height / 2] : pointer;
      for (const entry of active) {
        entry.thinking = !!box;
        const r = point && entry.svg.getBoundingClientRect();
        entry.goal = r && r.width > 0 ? aimFolling(point[0] - r.left - r.width * .54, point[1] - r.top - r.height * .47) : [0, 0];
      }
    }

    let moving = false;
    for (const entry of active) {
      const [k, d] = entry.tune;
      const acting = entry.svg.hasAttribute('data-routine') && !entry.alert;
      const [gx, gy] = acting ? [0, 0] : entry.goal;
      entry.alert = entry.alert && (entry.hop.v !== 0 || entry.lean.v !== 0);
      const busy = [
        stepSpring(entry.x, gx, dt, 210, 25),
        stepSpring(entry.y, gy, dt, 210, 25),
        stepSpring(entry.hop, 0, dt, k, d),
        stepSpring(entry.lean, 0, dt, k, d),
        stepSpring(entry.squash, entry.thinking && !acting ? .026 : 0, dt, k, d),
      ].some(Boolean);
      moving ||= busy;
      const squash = Math.max(-.09, Math.min(.105, entry.squash.x + .015 * entry.hop.x + .0005 * entry.hop.v));
      write(entry.body, `translate(56 ${rounded(80 + entry.hop.x)}) rotate(${rounded(entry.lean.x)}) scale(${rounded(1 + squash * .72)} ${rounded(1 - squash)}) translate(-56 -80)`);
      const x = entry.x.x, y = entry.y.x;
      write(entry.face, `rotate(${rounded(x * 3.7)} 65 49) translate(${rounded(x * .55)} ${rounded(y * .50)})`);
      for (const { node, sin, cos } of entry.eyes) {
        write(node, `translate(${rounded((x * cos + y * sin) * 1.05)} ${rounded((-x * sin + y * cos) * .95)})`);
      }
    }
    if (moving) queue();
    else previous = nextPaint = 0;
  }

  function write(node, value) {
    if (node.getAttribute('transform') !== value) node.setAttribute('transform', value);
  }
  function point(event) {
    if (event.pointerType === 'touch' || !active.size) return;
    pointer = [event.clientX, event.clientY];
    aim();
  }
  function leave() { pointer = null; aim(); }
  const observer = new IntersectionObserver(changes => {
    for (const change of changes) {
      const entry = actors.get(change.target);
      if (entry) entry.visible = change.isIntersecting && change.intersectionRatio >= .65;
    }
    sync();
  }, { threshold: .65 });
  const flags = new MutationObserver(sync);
  flags.observe(document.documentElement, { attributes: true, attributeFilter: ['data-reduce-motion', 'data-simple', 'data-no-playful', 'data-phone-keyboard'] });
  const listeners = [
    [window, 'pointermove', point, { passive: true }],
    [document.documentElement, 'pointerleave', leave],
    [window, 'blur', leave],
    [window, 'scroll', aim, { capture: true, passive: true }],
    [window, 'resize', aim],
    [document, 'focusin', aim],
    [document, 'focusout', aim],
    [document, 'visibilitychange', sync],
    [media, 'change', sync],
  ];
  for (const [node, event, fn, opts] of listeners) node.addEventListener(event, fn, opts);
  return {
    add(svg, character) {
      const entry = {
        svg, tune: TUNE[character], body: svg.querySelector('.folling-spring'),
        face: svg.querySelector('.folling-face-aim'), eyes: [], goal: [0, 0],
        x: axis(), y: axis(), hop: axis(), squash: axis(), lean: axis(),
      };
      actors.set(svg, entry);
      observer.observe(svg);
      return {
        refresh() {
          entry.eyes = [...svg.querySelectorAll('[data-gaze-tilt]')].map(node => {
            const angle = Number(node.dataset.gazeTilt) * Math.PI / 180;
            return { node, sin: Math.sin(angle), cos: Math.cos(angle) };
          });
          aim();
        },
        react(turn) {
          if (!active.has(entry) || !canMove()) return;
          const intensity = turn === 'aside' ? .46 : 1;
          entry.alert = true;
          entry.hop.v = entry.tune[2] * intensity;
          entry.lean.v = entry.tune[3] * 11 * intensity;
          entry.squash.v = .7 * intensity;
          queue();
        },
        remove() {
          observer.unobserve(svg);
          stop(entry);
          svg.style.removeProperty('--rig-breath-phase');
          svg.style.removeProperty('--rig-breath-time');
          actors.delete(svg);
          sync();
          if (!actors.size) {
            observer.disconnect();
            flags.disconnect();
            for (const [node, event, fn, opts] of listeners) node.removeEventListener(event, fn, opts);
            stage = undefined;
          }
        },
      };
    },
  };
}

export function useFollingRig(ref, character, enabled, reaction, turn, expression, routine) {
  const rig = useRef(null);
  useEffect(() => {
    if (!enabled || !ref.current || !window.IntersectionObserver) return;
    stage ??= makeStage();
    const member = stage.add(ref.current, character);
    rig.current = member;
    return () => { member.remove(); rig.current = null; };
  }, [ref, character, enabled]);
  useEffect(() => { rig.current?.refresh(); }, [character, enabled, expression, routine]);
  useEffect(() => { if (reaction !== undefined) rig.current?.react(turn); }, [reaction, turn]);
}
