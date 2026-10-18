// ---- Edit these two to personalise ----
const SIGNATURE = 'your favourite human';
const MESSAGES = [
  'I love you too much 🥹', 'You + me = always 💞', 'Best. Girlfriend. Ever.',
  'You make my heart go brrr 💓', 'Udantika, you are magic ✨', 'Forever is not long enough 🌸',
  'You are my favourite hello', 'I am so lucky it\'s you 🍀',
];
// ---------------------------------------

const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
$('#signature').textContent = SIGNATURE;

/* ---------- Canvas: floating hearts + confetti ---------- */
const cv = $('#bg'), ctx = cv.getContext('2d');
let W, H, dpr;
const hearts = [], bursts = [];
const palette = ['#ff8fb8', '#ff5c8d', '#d9c8ff', '#ffc2d9', '#ffb3c6'];
function resize() {
  dpr = Math.min(devicePixelRatio || 1, 2);
  W = cv.width = innerWidth * dpr; H = cv.height = innerHeight * dpr;
}
addEventListener('resize', resize); resize();

function heartPath(c, x, y, s) {
  c.beginPath();
  c.moveTo(x, y + s * .3);
  c.bezierCurveTo(x, y - s * .2, x - s, y - s * .2, x - s, y + s * .35);
  c.bezierCurveTo(x - s, y + s * .8, x, y + s * 1.05, x, y + s * 1.3);
  c.bezierCurveTo(x, y + s * 1.05, x + s, y + s * .8, x + s, y + s * .35);
  c.bezierCurveTo(x + s, y - s * .2, x, y - s * .2, x, y + s * .3);
  c.closePath();
}
function spawn(x = Math.random() * W, y = H + 40 * dpr) {
  hearts.push({
    x, y, s: (6 + Math.random() * 14) * dpr, vy: (.4 + Math.random() * .9) * dpr,
    ph: Math.random() * 6.28, a: .25 + Math.random() * .35, c: palette[(Math.random() * palette.length) | 0],
  });
}
const mouse = { x: -999, y: -999 };
addEventListener('pointermove', e => { mouse.x = e.clientX * dpr; mouse.y = e.clientY * dpr; });

function tick() {
  ctx.clearRect(0, 0, W, H);
  if (hearts.length < (reduce ? 8 : 38) && Math.random() < .08) spawn();
  for (let i = hearts.length - 1; i >= 0; i--) {
    const h = hearts[i];
    h.y -= h.vy; h.ph += .02; h.x += Math.sin(h.ph) * .6 * dpr;
    // gentle repel from the pointer
    const dx = h.x - mouse.x, dy = h.y - mouse.y, d = Math.hypot(dx, dy);
    if (d < 120 * dpr) { h.x += dx / d * 2.5 * dpr; h.y += dy / d * 2.5 * dpr; }
    ctx.globalAlpha = h.a; ctx.fillStyle = h.c; heartPath(ctx, h.x, h.y, h.s); ctx.fill();
    if (h.y < -60 * dpr) hearts.splice(i, 1);
  }
  for (let i = bursts.length - 1; i >= 0; i--) {
    const b = bursts[i];
    b.vy += .12 * dpr; b.x += b.vx; b.y += b.vy; b.life--;
    ctx.globalAlpha = Math.max(b.life / 90, 0); ctx.fillStyle = b.c; heartPath(ctx, b.x, b.y, b.s); ctx.fill();
    if (b.life <= 0) bursts.splice(i, 1);
  }
  ctx.globalAlpha = 1;
  requestAnimationFrame(tick);
}
tick();

function burst(x, y, n = 36) {
  if (reduce) n = 8;
  for (let i = 0; i < n; i++) {
    const a = Math.random() * 6.28, v = (2 + Math.random() * 6) * dpr;
    bursts.push({ x: x * dpr, y: y * dpr, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 3 * dpr,
      s: (4 + Math.random() * 8) * dpr, c: palette[(Math.random() * palette.length) | 0], life: 90 });
  }
}

/* ---------- Gate / envelope ---------- */
const site = $('#site'), gate = $('#gate'), openBtn = $('#open');
document.body.classList.add('locked');
openBtn.addEventListener('click', e => {
  openBtn.classList.add('open');
  burst(e.clientX || innerWidth / 2, e.clientY || innerHeight / 2, 60);
  setTimeout(() => {
    gate.classList.add('gone'); site.classList.add('show'); site.removeAttribute('aria-hidden');
    document.body.classList.remove('locked');
    typeLead();
  }, 750);
});

/* ---------- Typewriter ---------- */
function typeLead() {
  const el = $('[data-typed]'), txt = el.dataset.typed;
  if (reduce) { el.textContent = txt; return; }
  el.classList.add('typing'); let i = 0;
  const t = setInterval(() => {
    el.textContent = txt.slice(0, ++i);
    if (i >= txt.length) { clearInterval(t); el.classList.remove('typing'); }
  }, 55);
}

/* ---------- Reveal on scroll ---------- */
const io = new IntersectionObserver(es => es.forEach(e => {
  if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
}), { threshold: .15 });
$$('.reveal').forEach((el, i) => { el.style.transitionDelay = (i % 4) * 90 + 'ms'; io.observe(el); });

/* ---------- Flip cards ---------- */
$$('.card').forEach(c => c.addEventListener('click', e => {
  c.classList.toggle('flipped');
  if (c.classList.contains('flipped')) burst(e.clientX, e.clientY, 10);
}));

/* ---------- 3D tilt (pointer) ---------- */
if (matchMedia('(hover:hover)').matches && !reduce) {
  $$('[data-tilt]').forEach(el => {
    const base = getComputedStyle(el).getPropertyValue('--r').trim() || '0deg';
    el.addEventListener('pointermove', e => {
      const r = el.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5;
      el.style.transform = `perspective(700px) rotateY(${x * 14}deg) rotateX(${-y * 14}deg) rotate(${base}) scale(1.04)`;
    });
    el.addEventListener('pointerleave', () => el.style.transform = '');
  });
}

/* ---------- Lightbox (View Transitions when available) ---------- */
const lb = $('#lightbox'), lbImg = $('img', lb);
function setLb(open, src, alt) {
  const apply = () => { lb.hidden = !open; if (open) { lbImg.src = src; lbImg.alt = alt; } };
  document.startViewTransition && !reduce ? document.startViewTransition(apply) : apply();
}
$$('.polaroid img, .hero-photo img').forEach(img => img.addEventListener('click', () => setLb(true, img.src, img.alt)));
lb.addEventListener('click', () => setLb(false));
addEventListener('keydown', e => { if (e.key === 'Escape' && !lb.hidden) setLb(false); });

/* ---------- Sparkle trail ---------- */
if (!reduce && matchMedia('(hover:hover)').matches) {
  let last = 0;
  addEventListener('pointermove', e => {
    const now = performance.now(); if (now - last < 70) return; last = now;
    const s = document.createElement('span'); s.className = 'spark';
    s.textContent = ['✨', '💗', '🌸', '⭐'][(Math.random() * 4) | 0];
    s.style.left = e.clientX + 'px'; s.style.top = e.clientY + 'px';
    document.body.append(s); setTimeout(() => s.remove(), 900);
  });
}

/* ---------- Finale button ---------- */
let n = 0; const out = $('#love-out'), count = $('#count');
try { n = +localStorage.getItem('udantika-hearts') || 0; count.textContent = n; } catch {}
$('#love').addEventListener('click', e => {
  n++; count.textContent = n;
  try { localStorage.setItem('udantika-hearts', n); } catch {}
  out.textContent = MESSAGES[(n - 1) % MESSAGES.length];
  burst(e.clientX, e.clientY, 70);
  navigator.vibrate?.(30);
});
