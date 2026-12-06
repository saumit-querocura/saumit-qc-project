import { useEffect, useRef } from 'react';
import { aimFolling, greetingTargets, stepSpring } from './folling-physics.js';

const TUNE = {
  orbit: [350, 25, 5.6, 175], sprig: [280, 23, 4.3, 150],
  pip: [410, 30, 4.9, 230], stack: [290, 29, 6.3, 125], comet: [370, 24, 4.7, 200],
};
// Each attachment rotates around the point where it's sewn, folded, or clipped.
const ATTACHMENTS = {
  orbit: [56, 42, -.85, 105, 13],
  sprig: [55, 21, -.96, 140, 14],
  pip: [56, 65, .74, 145, 17],
  stack: [76, 10, -.57, 180, 20],
  comet: [52, 56, -.98, 85, 12],
};
const EDITOR = 'textarea, input:not([type]), input:is([type=text],[type=search],[type=email],[type=url],[type=tel],[type=password],[type=number]), [contenteditable]:not([contenteditable="false"])';
const QUIET = '[data-reduce-motion],[data-simple],[data-no-playful],[data-phone-keyboard]';
const FRAME_MS = 1000 / 60;
const GLANCE_MS = 1750;
const MOTION = '(prefers-reduced-motion: no-preference) and (forced-colors: none)';
const axis = () => ({ x: 0, v: 0 });
const rounded = x => x.toFixed(2);
let stage;

function makeStage() {
  const actors = new Map();
  const active = new Set();
  const media = window.matchMedia(MOTION);
  let frame = null, previous = 0, nextPaint = 0, pointer = null, pointerExpiry, lastPointer = 0, needsAim = false;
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
    for (const key of ['x', 'y', 'hop', 'squash', 'lean', 'headTilt', 'looseTilt']) entry[key] = axis();
    entry.goal = [0, 0];
    entry.thinking = false;
    entry.beat = null;
    entry.svg.removeAttribute('data-rig-active');
    entry.svg.removeAttribute('data-rig-blink');
    for (const part of [entry.body, entry.face, entry.head, entry.shadow, ...entry.loose, ...entry.eyes.map(eye => eye.node)]) part.removeAttribute('transform');
  }

  function sync() {
    const allowed = canMove();
    for (const entry of actors.values()) {
      if (allowed && entry.visible) {
        if (!active.has(entry)) {
          active.add(entry);
          entry.svg.style.setProperty('--rig-breath-time', `${(entry.tune[2] * (.92 + Math.random() * .16)).toFixed(2)}s`);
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
      clearTimeout(pointerExpiry);
      pointerExpiry = undefined;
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
      const [k, d, , gazeK] = entry.tune;
      const target = entry.beat && greetingTargets(entry.character, Math.max(0, ms - entry.beat.at) / 1000, entry.beat.kind);
      if (!target) entry.beat = null;
      const acting = entry.svg.hasAttribute('data-routine') && !target;
      const [gx, gy] = acting ? [0, 0] : entry.goal;
      const torsoMoving = [
        stepSpring(entry.x, gx, dt, gazeK, 2 * Math.sqrt(gazeK)),
        stepSpring(entry.y, gy, dt, gazeK, 2 * Math.sqrt(gazeK)),
        stepSpring(entry.hop, target?.height ?? 0, dt, k, d),
        stepSpring(entry.lean, target?.lean ?? 0, dt, k, d),
        stepSpring(entry.squash, target?.squash ?? (entry.thinking && !acting ? .026 : 0), dt, k * 1.24, d),
      ].some(Boolean);
      const [px, py, sway, partK, partDamping] = entry.attachment;
      // Follow the actual body velocity rather than replaying the body keyframes.
      const follow = Math.max(-13, Math.min(13, sway * (entry.lean.v * .24 - entry.hop.v * .29)));
      const looseMoving = stepSpring(entry.looseTilt, follow, dt, partK, partDamping);
      const headMoving = stepSpring(entry.headTilt, -entry.lean.x * .32 + entry.x.x * .8, dt, 220, 24);
      moving ||= torsoMoving || looseMoving || headMoving || !!target;
      const squash = Math.max(-.09, Math.min(.14, entry.squash.x));
      // Do not let damped bounce put the planted feet below the perch.
      const height = Math.min(0, entry.hop.x);
      write(entry.body, `translate(56 ${rounded(80 + height)}) rotate(${rounded(entry.lean.x)}) scale(${rounded(1 + squash * .72)} ${rounded(1 - squash)}) translate(-56 -80)`);
      write(entry.head, `rotate(${rounded(entry.headTilt.x)} 56 56)`);
      for (const part of entry.loose) write(part, `rotate(${rounded(entry.looseTilt.x)} ${px} ${py})`);
      // Let the ground shadow narrow during the climb without moving the floor.
      write(entry.shadow, `translate(56 87) scale(${rounded(1 + height * .025)} ${rounded(1 + height * .035)}) translate(-56 -87)`);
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
    lastPointer = performance.now();
    pointerExpiry ??= setTimeout(endGlance, GLANCE_MS);
    aim();
  }
  function endGlance() {
    const remaining = GLANCE_MS - (performance.now() - lastPointer);
    if (remaining > 0) pointerExpiry = setTimeout(endGlance, remaining);
    else leave();
  }
  function leave() {
    clearTimeout(pointerExpiry);
    pointerExpiry = undefined;
    pointer = null;
    aim();
  }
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
        svg, character, tune: TUNE[character], attachment: ATTACHMENTS[character], body: svg.querySelector('.folling-spring'),
        face: svg.querySelector('.folling-face-aim'),
        head: svg.querySelector('.folling-head-hinge'),
        shadow: svg.querySelector('.folling-shadow-hinge'),
        loose: [...svg.querySelectorAll('.folling-loose-part')], eyes: [], goal: [0, 0],
        x: axis(), y: axis(), hop: axis(), squash: axis(), lean: axis(), headTilt: axis(), looseTilt: axis(),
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
          entry.beat = { at: performance.now(), kind: ['aside', 'tickle', 'cheer'].includes(turn) ? turn : 'hello' };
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
