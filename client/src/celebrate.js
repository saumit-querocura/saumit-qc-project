// Small, dependency-free confetti burst in the active workspace colours.
const COLORS = ['#0e8f83', '#7ee0d4', '#f0765a', '#7c6fdb', '#2f8fd1', '#e0a52c'];

export function celebrate(origin) {
  try {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.hasAttribute('data-reduce-motion')) return;
  } catch { /* ignore */ }
  const style = getComputedStyle(document.documentElement);
  const themed = ['--teal', '--mint', '--studio-coral', '--studio-sun', '--welcome-hi']
    .map(token => style.getPropertyValue(token).trim()).filter(Boolean);
  const colors = themed.length ? themed : COLORS;
  const canvas = document.createElement('canvas');
  const dpr = window.devicePixelRatio || 1;
  canvas.className = 'confetti';
  canvas.width = innerWidth * dpr;
  canvas.height = innerHeight * dpr;
  document.body.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  const ox = origin?.x ?? innerWidth / 2;
  const oy = origin?.y ?? innerHeight / 3;
  const parts = Array.from({ length: 90 }, () => {
    const a = Math.random() * Math.PI * 2;
    const v = 4 + Math.random() * 7;
    return {
      x: ox, y: oy, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 5,
      w: 5 + Math.random() * 6, h: 3 + Math.random() * 5, r: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.4,
      c: colors[(Math.random() * colors.length) | 0], round: Math.random() < 0.3,
    };
  });
  const start = performance.now();
  const frame = (t) => {
    const k = (t - start) / 1400;
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    for (const p of parts) {
      p.vy += 0.28; p.vx *= 0.985; p.vy *= 0.985;
      p.x += p.vx; p.y += p.vy; p.r += p.vr;
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - k);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.r);
      ctx.fillStyle = p.c;
      if (p.round) { ctx.beginPath(); ctx.arc(0, 0, p.w / 2, 0, Math.PI * 2); ctx.fill(); }
      else ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.restore();
    }
    if (k < 1) requestAnimationFrame(frame);
    else canvas.remove();
  };
  requestAnimationFrame(frame);
}

const CHEERS = ['Nice work!', 'Done and dusted.', 'One less thing!', 'Great progress!', 'Boom, finished.', 'Keep it rolling!', 'That felt good.'];
export const cheer = () => CHEERS[(Math.random() * CHEERS.length) | 0];

/** Track the last pointer position so the confetti bursts from where you clicked. */
export const lastPointer = { x: null, y: null };
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', (e) => { lastPointer.x = e.clientX; lastPointer.y = e.clientY; }, true);
}
