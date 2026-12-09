// Full-screen message effects (confetti, fireworks, hearts, balloons, sparkles, rangoli), drawn on one canvas
// over the app for about three seconds. Nothing to download: every effect is a few dozen shapes on a canvas.
// Skipped entirely for people who prefer less motion.

export const EFFECTS = [
  { id: 'confetti', label: 'Confetti', icon: '🎉' },
  { id: 'fireworks', label: 'Fireworks', icon: '🎆' },
  { id: 'hearts', label: 'Hearts', icon: '💖' },
  { id: 'balloons', label: 'Balloons', icon: '🎈' },
  { id: 'sparkles', label: 'Sparkles', icon: '✨' },
  { id: 'rangoli', label: 'Rangoli', icon: '🪔' },
];
const IDS = new Set(EFFECTS.map((e) => e.id));
const SUN = ['#ff3d3d', '#ff8a1f', '#ffd23f', '#38d27a', '#3fb6ff', '#b46bff', '#ff5fa2'];

/** An effect a message asks for by its words, when the sender didn't pick one. */
export function effectFor(text = '') {
  const t = String(text).toLowerCase();
  if (/happy\s+birthday|\bhbd\b|janamdin|जन्मदिन/.test(t)) return 'balloons';
  if (/diwali|deepavali|दिवाली|happy\s+new\s+year|नया\s+साल/.test(t)) return 'fireworks';
  if (/\bholi\b|होली|rangoli|pongal|onam|navratri/.test(t)) return 'rangoli';
  if (/congrat|badhai|बधाई|well\s+done|great\s+job|shabash|🎉|🥳/.test(t)) return 'confetti';
  if (/love\s+you|thank\s+you\s+so\s+much|❤️|💖|💕|<3/.test(t)) return 'hearts';
  if (/✨|🌟|amazing|brilliant|you\s+rock/.test(t)) return 'sparkles';
  return null;
}

const calm = () => {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.hasAttribute('data-reduce-motion');
  } catch { return false; }
};

let running = null;
/** Play an effect once. A new effect replaces one that is still playing. */
export function playEffect(id) {
  if (!IDS.has(id) || calm() || typeof document === 'undefined') return;
  running?.stop();
  const canvas = document.createElement('canvas');
  canvas.className = 'message-effect';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  let W = 0, H = 0;
  const size = () => { W = window.innerWidth; H = window.innerHeight; canvas.width = W * dpr; canvas.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); };
  size();
  window.addEventListener('resize', size);
  const scene = SCENES[id](W, H);
  const start = performance.now();
  let raf = 0, stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(raf);
    window.removeEventListener('resize', size);
    canvas.classList.add('out');
    setTimeout(() => canvas.remove(), 400);
    if (running?.stop === stop) running = null;
  };
  const frame = (now) => {
    const t = (now - start) / 1000;
    ctx.clearRect(0, 0, W, H);
    const alive = scene(ctx, t, W, H);
    if (!alive || t > scene.duration) return stop();
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
  running = { stop };
}

const rand = (a, b) => a + Math.random() * (b - a);
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const fade = (t, total, out = .6) => Math.max(0, Math.min(1, (total - t) / out));

function heartPath(ctx, x, y, s) {
  ctx.beginPath();
  ctx.moveTo(x, y + s * .3);
  ctx.bezierCurveTo(x, y, x - s * .5, y, x - s * .5, y + s * .3);
  ctx.bezierCurveTo(x - s * .5, y + s * .6, x, y + s * .78, x, y + s);
  ctx.bezierCurveTo(x, y + s * .78, x + s * .5, y + s * .6, x + s * .5, y + s * .3);
  ctx.bezierCurveTo(x + s * .5, y, x, y, x, y + s * .3);
}
function star(ctx, x, y, r) {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4, rr = i % 2 ? r * .28 : r;
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath();
}

const SCENES = {
  // Two cannons from the bottom corners, then paper drifting down
  confetti(W, H) {
    const parts = [];
    for (const side of [0, 1]) {
      for (let i = 0; i < 110; i++) {
        const angle = side ? rand(-2.2, -1.6) : rand(-1.55, -.95);
        const speed = rand(H * .9, H * 1.6);
        parts.push({ x: side ? W + 10 : -10, y: H * .85, vx: Math.cos(angle) * speed * .55, vy: Math.sin(angle) * speed, w: rand(6, 11), h: rand(9, 16), r: rand(0, 6), vr: rand(-9, 9), c: pick(SUN), wob: rand(0, 6) });
      }
    }
    let last = 0;
    const scene = (ctx, t) => {
      const dt = Math.min(.033, t - last); last = t;
      const a = fade(t, 3.6, .9);
      for (const p of parts) {
        p.vy += H * 1.3 * dt; p.vx *= .985; p.vy *= .985;
        p.x += p.vx * dt + Math.sin(t * 4 + p.wob) * .6; p.y += p.vy * dt; p.r += p.vr * dt;
        ctx.save(); ctx.globalAlpha = a; ctx.translate(p.x, p.y); ctx.rotate(p.r);
        ctx.scale(1, Math.abs(Math.cos(t * 6 + p.wob)) * .8 + .2);
        ctx.fillStyle = p.c; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); ctx.restore();
      }
      return a > 0;
    };
    scene.duration = 3.8;
    return scene;
  },

  // Rockets rise and burst into glowing sparks over a soft night wash
  fireworks(W, H) {
    const rockets = Array.from({ length: 9 }, (_, i) => ({ at: i * .26 + rand(0, .15), x: rand(W * .15, W * .85), top: rand(H * .15, H * .42), c: pick(SUN), sparks: null }));
    let last = 0;
    const scene = (ctx, t) => {
      const dt = Math.min(.033, t - last); last = t;
      const a = fade(t, 3.8, .8);
      ctx.fillStyle = `rgba(6, 5, 14, ${.22 * Math.min(1, t * 3) * a})`; ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'lighter';
      for (const r of rockets) {
        const lt = t - r.at;
        if (lt < 0) continue;
        if (lt < .6) {
          const y = H + 10 - (H + 10 - r.top) * (1 - Math.pow(1 - lt / .6, 3));
          ctx.fillStyle = r.c; ctx.globalAlpha = .9; ctx.beginPath(); ctx.arc(r.x, y, 2.4, 0, 7); ctx.fill();
          continue;
        }
        if (!r.sparks) r.sparks = Array.from({ length: 110 }, () => { const ang = rand(0, Math.PI * 2), sp = rand(H * .18, H * .5); return { x: r.x, y: r.top, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, c: Math.random() < .25 ? '#fff6d8' : r.c }; });
        const life = Math.max(0, 1 - (lt - .6) / 1.6);
        for (const s of r.sparks) {
          s.vy += H * .18 * dt; s.vx *= .97; s.vy *= .97; s.x += s.vx * dt; s.y += s.vy * dt;
          ctx.globalAlpha = life * a; ctx.fillStyle = s.c;
          ctx.beginPath(); ctx.arc(s.x, s.y, 3.2 * life + .6, 0, 7); ctx.fill();
          ctx.globalAlpha = life * a * .3; ctx.beginPath(); ctx.arc(s.x, s.y, 11 * life, 0, 7); ctx.fill();
          ctx.globalAlpha = life * a * .5; ctx.strokeStyle = s.c; ctx.lineWidth = 1.6 * life; ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(s.x - s.vx * .06, s.y - s.vy * .06); ctx.stroke();
        }
      }
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
      return a > 0;
    };
    scene.duration = 4;
    return scene;
  },

  // Hearts float up from the bottom, swaying, in warm pinks and reds
  hearts(W, H) {
    const hs = Array.from({ length: 46 }, () => ({ x: rand(0, W), y: H + rand(0, H * .5), s: rand(14, 34), v: rand(H * .25, H * .5), sw: rand(0, 6), c: pick(['#ff3d6e', '#ff5fa2', '#ff8a8a', '#ff3d3d', '#ffb3c7']) }));
    let last = 0;
    const scene = (ctx, t) => {
      const dt = Math.min(.033, t - last); last = t;
      const a = fade(t, 3.4, .8);
      for (const h of hs) {
        h.y -= h.v * dt;
        const x = h.x + Math.sin(t * 2 + h.sw) * 18;
        ctx.globalAlpha = a * .92; ctx.fillStyle = h.c; heartPath(ctx, x, h.y, h.s); ctx.fill();
      }
      ctx.globalAlpha = 1;
      return a > 0;
    };
    scene.duration = 3.6;
    return scene;
  },

  // Glossy balloons on strings drift up and away
  balloons(W, H) {
    const bs = Array.from({ length: 20 }, () => ({ x: rand(W * .05, W * .95), y: H + rand(20, H * .6), r: rand(22, 36), v: rand(H * .28, H * .45), sw: rand(0, 6), c: pick(SUN) }));
    let last = 0;
    const scene = (ctx, t) => {
      const dt = Math.min(.033, t - last); last = t;
      const a = fade(t, 4, .8);
      for (const b of bs) {
        b.y -= b.v * dt;
        const x = b.x + Math.sin(t * 1.6 + b.sw) * 14;
        ctx.globalAlpha = a;
        ctx.strokeStyle = 'rgba(120,120,140,.6)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(x, b.y + b.r * 1.15); ctx.quadraticCurveTo(x + 8, b.y + b.r * 2, x - 4, b.y + b.r * 3); ctx.stroke();
        const g = ctx.createRadialGradient(x - b.r * .35, b.y - b.r * .4, b.r * .1, x, b.y, b.r * 1.2);
        g.addColorStop(0, '#ffffffcc'); g.addColorStop(.25, b.c); g.addColorStop(1, b.c);
        ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(x, b.y, b.r * .86, b.r * 1.05, 0, 0, 7); ctx.fill();
        ctx.fillStyle = b.c; ctx.beginPath(); ctx.moveTo(x - 4, b.y + b.r * 1.12); ctx.lineTo(x + 4, b.y + b.r * 1.12); ctx.lineTo(x, b.y + b.r * 1.02); ctx.fill();
      }
      ctx.globalAlpha = 1;
      return a > 0;
    };
    scene.duration = 4.2;
    return scene;
  },

  // Twinkling stars appear across the screen and drift a little
  sparkles(W, H) {
    const ss = Array.from({ length: 70 }, () => ({ x: rand(0, W), y: rand(0, H), r: rand(4, 13), at: rand(0, 1.6), c: pick(['#fff6d8', '#ffd23f', '#ffe9a8', '#ffffff', '#a8e8ff']) }));
    const scene = (ctx, t) => {
      const a = fade(t, 3, .7);
      ctx.globalCompositeOperation = 'lighter';
      for (const s of ss) {
        const lt = t - s.at;
        if (lt < 0) continue;
        const tw = Math.sin(Math.min(1, lt / 1.2) * Math.PI);
        ctx.globalAlpha = tw * a; ctx.fillStyle = s.c;
        star(ctx, s.x, s.y - lt * 12, s.r * (.6 + tw * .6)); ctx.fill();
      }
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
      return a > 0;
    };
    scene.duration = 3.2;
    return scene;
  },

  // A rangoli blooms in the middle: rings of petals in festival colours, then a gentle fade
  rangoli(W, H) {
    const cx = W / 2, cy = H / 2, R = Math.min(W, H) * .32;
    const rings = [
      { n: 8, r: .22, len: .22, c: '#ff3d3d' }, { n: 12, r: .42, len: .24, c: '#ff8a1f' },
      { n: 16, r: .62, len: .22, c: '#ffd23f' }, { n: 20, r: .8, len: .18, c: '#38d27a' }, { n: 24, r: .96, len: .12, c: '#ff5fa2' },
    ];
    const scene = (ctx, t) => {
      const a = fade(t, 3.6, .9);
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(t * .25);
      rings.forEach((ring, i) => {
        const grow = Math.max(0, Math.min(1, (t - i * .16) / .7));
        const ease = 1 - Math.pow(1 - grow, 3);
        for (let k = 0; k < ring.n; k++) {
          const ang = (k / ring.n) * Math.PI * 2 + i * .2;
          ctx.save(); ctx.rotate(ang); ctx.translate(R * ring.r * ease, 0);
          ctx.globalAlpha = a * ease * .9; ctx.fillStyle = ring.c;
          ctx.beginPath(); ctx.ellipse(0, 0, R * ring.len * .5 * ease, R * ring.len * .2 * ease, 0, 0, 7); ctx.fill();
          ctx.restore();
        }
      });
      // a diya-like glow at the centre
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, R * .25);
      g.addColorStop(0, `rgba(255, 230, 150, ${.9 * a})`); g.addColorStop(1, 'rgba(255, 140, 40, 0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, R * .25, 0, 7); ctx.fill();
      ctx.restore(); ctx.globalAlpha = 1;
      return a > 0;
    };
    scene.duration = 3.8;
    return scene;
  },
};
