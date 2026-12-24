// Agram home: the yarn that sews itself down the page, and the small demos. Nothing here is needed to read the
// page, nothing is sent anywhere, and with "reduce motion" the yarn is simply there, already sewn.
(function () {
  'use strict';
  var NS = 'http://www.w3.org/2000/svg';
  var calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var el = function (n, a) { var e = document.createElementNS(NS, n); for (var k in a) e.setAttribute(k, a[k]); return e; };

  /* ---- The yarn ----
     Each section lists the points its piece passes through, in % of the section ("o" is a little loop).
     Words name a spot on a picture where the drawn yarn meets the yarn in the artwork. */
  var SPOTS = { hero: ['.hero-art img', 0, .915], hopL: ['.hop img', .055, .515], hopR: ['.hop img', .945, .515], crew: ['.crew img', 1, .669] };
  var pieces = [], needle, root = document.documentElement;
  if (!calm.matches && 'IntersectionObserver' in window) root.classList.add('mv');

  function points(section, list, w, h, box) {
    return list.trim().split(/\s+/).map(function (p) {
      if (p === 'o') return 'o';
      if (SPOTS[p]) {
        var r = $(SPOTS[p][0]).getBoundingClientRect();
        return [Math.max(-20, Math.min(w + 20, r.left - box.left + r.width * SPOTS[p][1])), r.top - box.top + r.height * SPOTS[p][2]];
      }
      var xy = p.split(','); return [xy[0] / 100 * w, xy[1] / 100 * h];
    });
  }
  // A smooth curve through the points, as a list of close-together positions, with loops added where asked
  // that begins and ends straight up and down at a seam, so the pieces of two sections meet without a corner
  function curve(list, radius, spotFirst, spotLast, hop) {
    var P = [], loops = {};
    list.forEach(function (p) { if (p === 'o') loops[P.length - 1] = true; else P.push(p); });
    var z = P.length - 1, gap = function (i, j) { return Math.min(260, Math.hypot(P[i][0] - P[j][0], P[i][1] - P[j][1])) * 1.1; };
    var start = spotFirst ? null : [P[1][0], P[1][1] - gap(0, 1) * 1.4], end = spotLast ? null : [P[z - 1][0], P[z - 1][1] + gap(z, z - 1) * 1.4];
    // Where the jumping robot holds the yarn, run on in the direction the drawn yarn takes
    if (hop && spotFirst) start = [P[1][0] - 400, P[1][1] + 90];
    if (hop && spotLast) end = [P[z - 1][0] + 400, P[z - 1][1] + 90];
    var bend = function (from, to, most) { var x = (to[0] - from[0]) / 2, y = (to[1] - from[1]) / 2, k = Math.min(1, most / (Math.hypot(x, y) || 1)); return [x * k, y * k]; };
    var out = [];
    for (var i = 0; i < P.length - 1; i++) {
      var a = P[i - 1] || start || P[i], b = P[i], c = P[i + 1], d = P[i + 2] || end || c;
      var dist = Math.hypot(c[0] - b[0], c[1] - b[1]), n = Math.max(6, Math.ceil(dist / 9));
      // Each bend is limited by the length of its own stretch, so a short one next to a long one can't overshoot
      var m1 = bend(a, c, dist), m2 = bend(b, d, dist);
      for (var k = 0; k < n; k++) {
        var t = k / n, t2 = t * t, t3 = t2 * t;
        var q = [0, 1].map(function (j) { return (2 * t3 - 3 * t2 + 1) * b[j] + (t3 - 2 * t2 + t) * m1[j] + (3 * t2 - 2 * t3) * c[j] + (t3 - t2) * m2[j]; });
        out.push(q);
        if (loops[i] && k === 1) {
          var o = out[out.length - 2], l = Math.hypot(q[0] - o[0], q[1] - o[1]) || 1, u = [(q[0] - o[0]) / l, (q[1] - o[1]) / l], s = u[0] >= 0 ? 1 : -1;
          for (var m = 1; m <= 36; m++) { var g = m / 36 * Math.PI * 2; out.push([q[0] + u[0] * Math.sin(g) * radius + s * u[1] * (1 - Math.cos(g)) * radius, q[1] + u[1] * Math.sin(g) * radius - s * u[0] * (1 - Math.cos(g)) * radius]); }
        }
      }
    }
    out.push(P[P.length - 1]);
    return out;
  }
  function build() {
    root.classList.add('still');
    $$('.yarn').forEach(function (s) { s.remove(); });
    pieces = [];
    var narrow = window.innerWidth <= 860;
    $$('[data-thread]').forEach(function (section, i) {
      var box = section.getBoundingClientRect(), w = box.width, h = box.height;
      var svg = el('svg', { 'class': 'yarn', 'aria-hidden': 'true', width: w, height: h });
      section.appendChild(svg);
      [section.getAttribute('data-thread'), section.getAttribute('data-thread2')].forEach(function (list, j) {
        if (!list) return;
        var names = list.trim().split(/\s+/), first = !!SPOTS[names[0]], final = !!SPOTS[names[names.length - 1]];
        var at = points(section, list, w, h, box);
        // On phones the yarn keeps to the edges and crosses over only between sections
        if (narrow) {
          var A = at[0], Z = at[at.length - 1], left = first ? A[0] > w / 2 : A[0] < w / 2, side = (left !== first ? .022 : .978) * w;
          at = first && A[1] > h * .7 ? [A, [w * .018, (A[1] + h) / 2], Z]
            : first ? [A, [w * .975, A[1] + 70], [w * .975, h - 230], Z]
            : final ? [A, [side, 110], [side, Z[1] - 130], Z]
            : (A[0] < w / 2) === (Z[0] < w / 2) ? [A, [side, 110], [side, h - 110], Z]
            : [A, [side, 110], [side, h - 178], [w * .5, h - 82], Z];
        }
        var pts = curve(at, 34, first, final, /hop/.test(list)), len = [0], high = [pts[0][1]];
        for (var k = 1; k < pts.length; k++) { len.push(len[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1])); high.push(Math.max(high[k - 1], pts[k][1])); }
        var d = 'M' + pts.map(function (p) { return p[0].toFixed(1) + ' ' + p[1].toFixed(1); }).join('L');
        var id = 'yarn-' + i + '-' + j, total = len[len.length - 1] + 2;
        var mask = el('mask', { id: id, maskUnits: 'userSpaceOnUse', x: -40, y: -40, width: w + 80, height: h + 80 });
        var pen = el('path', { d: d, stroke: '#fff', 'stroke-width': 26, 'stroke-dasharray': total + ' ' + (total + 40), 'stroke-dashoffset': total });
        mask.appendChild(pen); svg.appendChild(mask);
        var lines = [pen], g = el('g', { mask: 'url(#' + id + ')' });
        ['y0', 'y1', 'y2', 'y3'].forEach(function (c) { var line = el('path', { 'class': c, d: d }); lines.push(line); g.appendChild(line); });
        svg.appendChild(g);
        pieces.push({ d: d, lines: lines, left: box.left, svg: svg, pen: pen, pts: pts, len: len, high: high, total: total, top: box.top + window.scrollY, at: 0 });
      });
    });
    root.classList.remove('still');
    needle = el('g', { 'class': 'needle' });
    needle.appendChild(el('path', { d: 'M-4 0C-4-4 0-5.5 7-5L74 0L7 5C0 5.5-4 4-4 0Z', style: 'fill:#eef3ff;stroke:#5c6aa8;stroke-width:1.6' }));
    needle.appendChild(el('path', { d: 'M2 0H14', style: 'stroke:#5c6aa8;stroke-width:3.4' }));
    if (calm.matches) pieces.forEach(function (p) { p.at = p.total; p.pen.setAttribute('stroke-dashoffset', 0); });
    else { pieces.forEach(function (p) { p.at = Math.min(p.at, want(p)); }); wake(); }
  }
  // How much of a piece should be sewn: down to a line about two-thirds of the way down the window
  function want(p) {
    var bottom = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 4;
    var y = window.scrollY + window.innerHeight * (bottom ? 1 : .7) - p.top, lo = 0, hi = p.high.length - 1;
    if (y <= p.high[0]) return 0;
    if (y >= p.high[hi]) return p.total;
    while (lo < hi) { var mid = (lo + hi + 1) >> 1; if (p.high[mid] <= y) lo = mid; else hi = mid - 1; }
    return p.len[lo];
  }
  var running = false, last = 0;
  function wake() { if (!running && !calm.matches) { running = true; last = 0; requestAnimationFrame(sew); } }
  function sew(now) {
    var dt = Math.min(.05, last ? (now - last) / 1000 : .016), moving = false, tip = null; last = now;
    for (var i = 0; i < pieces.length; i++) {
      var p = pieces[i], w = want(p), diff = w - p.at;
      // A piece waits for the one before it, unless that is far off screen
      if (diff > 0 && i && pieces[i - 1].at < pieces[i - 1].total - 1 && want(pieces[i - 1]) >= pieces[i - 1].total) { moving = true; diff = 0; }
      if (Math.abs(diff) > .5) {
        var off = p.top + p.high[p.high.length - 1] < window.scrollY - 200;
        p.at = off ? w : p.at + diff * (1 - Math.exp(-dt * 5.5)) + (diff > 0 ? Math.min(diff, 160 * dt) : -Math.min(-diff, 160 * dt));
        if (diff > 0 ? p.at > w : p.at < w) p.at = w;
        p.pen.setAttribute('stroke-dashoffset', Math.max(0, p.total - p.at));
        moving = true;
      }
      if (p.at > 0) tip = p;
    }
    if (tip && tip.at > 4) {
      var a = 0, b = tip.len.length - 1;
      while (a < b) { var m = (a + b) >> 1; if (tip.len[m] < tip.at) a = m + 1; else b = m; }
      var e = tip.pts[a], s = tip.pts[Math.max(0, a - 3)];
      if (needle.parentNode !== tip.svg) tip.svg.appendChild(needle);
      needle.setAttribute('transform', 'translate(' + e[0].toFixed(1) + ' ' + e[1].toFixed(1) + ') rotate(' + (Math.atan2(e[1] - s[1], e[0] - s[0]) * 57.2958).toFixed(1) + ')');
      needle.classList.toggle('on', !(tip === pieces[pieces.length - 1] && tip.at >= tip.total - 2));
    }
    if (moving) requestAnimationFrame(sew); else running = false;
  }
  var timer, size = '';
  function resized() {
    clearTimeout(timer);
    timer = setTimeout(function () {
      var now = window.innerWidth + 'x' + document.documentElement.scrollHeight;
      if (now === size) return;
      size = now;
      var done = pieces.map(function (p) { return p.at / p.total; });
      build();
      if (!calm.matches) pieces.forEach(function (p, i) { p.at = Math.min(want(p), (done[i] || 0) * p.total); p.pen.setAttribute('stroke-dashoffset', p.total - p.at); });
    }, 120);
  }
  window.addEventListener('scroll', wake, { passive: true });
  if ('ResizeObserver' in window) new ResizeObserver(resized).observe(document.body); else window.addEventListener('resize', resized);
  if (calm.addEventListener) calm.addEventListener('change', function () { size = ''; resized(); });
  build();
  size = window.innerWidth + 'x' + document.documentElement.scrollHeight;

  function pop(e) { e.classList.remove('pop'); void e.offsetWidth; e.classList.add('pop'); }

  /* ---- Type a task ---- */
  var box = $('[data-try]'), card = $('[data-card]');
  if (box && card) {
    box.hidden = false;
    var input = $('input', box), before = '';
    var DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
    var read = function () {
      var text = input.value, who = '', due = 'No date yet', level = 'normal';
      text = text.replace(/@(\p{L}+)/u, function (_, n) { who = n[0].toUpperCase() + n.slice(1); return ' '; });
      text = text.replace(/\b(urgent|asap)\b[:,]?/i, function () { level = 'urgent'; return ' '; });
      text = text.replace(/,?\s*\b(high|low)( priority)\b[:,]?/i, function (_, l) { level = l.toLowerCase(); return ' '; });
      text = text.replace(new RegExp('\\b(?:by |on |due )?(today|tonight|tomorrow|(?:next )?(?:' + DAYS.join('|') + '))\\b', 'i'), function (_, d) { due = d[0].toUpperCase() + d.slice(1); return ' '; });
      text = text.replace(/\s+/g, ' ').replace(/^[\s:,.-]+|[\s:,-]+$/g, '');
      $('[data-title]', card).textContent = text ? text[0].toUpperCase() + text.slice(1) : 'Your task goes here';
      $('[data-due]', card).textContent = due.replace(/ (\w)/, function (_, c) { return ' ' + c.toUpperCase(); });
      var pill = $('[data-prio]', card); pill.textContent = { urgent: 'Urgent', high: 'High', low: 'Low', normal: 'Normal' }[level]; pill.dataset.p = level === 'low' ? 'normal' : level;
      $('[data-who]', card).textContent = who || 'Nobody'; $('[data-face]', card).textContent = who ? who[0] : '?';
      $('[data-state]', card).textContent = who ? 'has been asked to accept' : 'has it yet. Add @ and a name';
      var now = [due, level, who].join(); if (now !== before && before) pop(card); before = now;
    };
    input.addEventListener('input', read);
    $$('[data-ex]', box).forEach(function (b) { b.addEventListener('click', function () { input.value = b.dataset.ex; read(); }); });
    read();
  }

  /* ---- Confetti and friends, drawn on a canvas ---- */
  var SUN = ['#ff3d5a', '#ff8a1f', '#ffc21f', '#12a66a', '#2b45ee', '#8a4bff', '#ff5fa2'], R = function (a, b) { return a + Math.random() * (b - a); };
  function stage(cv) {
  var parts = [], drawing = false, draw = function (now) {
    var g = cv.getContext('2d'), w = cv.clientWidth, h = cv.clientHeight;
    g.clearRect(0, 0, w, h);
    parts = parts.filter(function (p) { return now - p.t0 < p.life; });
    parts.forEach(function (p) {
      var t = (now - p.t0) / 1000; if (t < 0) return;
      var k = 1 - (now - p.t0) / p.life; g.save(); g.globalAlpha = Math.min(1, k * 2.4); g.fillStyle = g.strokeStyle = p.c;
      if (p.kind === 'ring') { g.translate(w / 2, h / 2); g.rotate(p.a + t * .5 * p.dir); var q = Math.min(1, t * 1.7); for (var i = 0; i < p.n; i++) { g.rotate(Math.PI * 2 / p.n); g.beginPath(); g.ellipse(p.r * q, 0, p.s * 1.7, p.s, 0, 0, 7); g.fill(); } }
      else {
        g.translate(p.x + p.vx * t, p.y + p.vy * t + p.g * t * t / 2); g.rotate(p.a + p.spin * t);
        if (p.kind === 'heart') { var s = p.s; g.rotate(-p.a - p.spin * t + Math.sin(t * 3 + p.a) * .2); g.beginPath(); g.moveTo(0, s); g.bezierCurveTo(-s * 1.7, -s * .2, -s * .8, -s * 1.3, 0, -s * .4); g.bezierCurveTo(s * .8, -s * 1.3, s * 1.7, -s * .2, 0, s); g.fill(); }
        else if (p.kind === 'spark') { g.beginPath(); g.arc(0, 0, p.s * k + .6, 0, 7); g.fill(); }
        else g.fillRect(-p.s, -p.s * .45 * Math.cos(t * 7 + p.a), p.s * 2, p.s * .9 * Math.cos(t * 7 + p.a));
      }
      g.restore();
    });
    if (parts.length) requestAnimationFrame(draw); else drawing = false;
  };
  // play(fill) clears the stage and lets fill add the pieces: fill(add, width, height, now)
  return function (fill) {
    if (calm.matches) return;
    var w = cv.clientWidth, h = cv.clientHeight, z = Math.min(2, window.devicePixelRatio || 1);
    cv.width = w * z; cv.height = h * z; cv.getContext('2d').setTransform(z, 0, 0, z, 0, 0); parts = [];
    fill(function (p) { parts.push(p); }, w, h, performance.now());
    if (!drawing) { drawing = true; requestAnimationFrame(draw); }
  };
  }

  /* ---- Chat: a message becomes a task, and message effects ---- */
  var talk = $('[data-talk]');
  if (talk) {
    var make = $('[data-make]', talk), made = $('[data-made]', talk), fx = $('[data-fx]', talk), play = stage($('canvas', talk));
    make.hidden = fx.hidden = false;
    make.addEventListener('click', function () { made.hidden = false; made.classList.add('in'); make.textContent = 'On the list'; make.disabled = true; });
    $$('[data-effect]', fx).forEach(function (b) {
      b.addEventListener('click', function () {
        var kind = b.dataset.effect, i, j;
        play(function (add, w, h, t) {
        if (kind === 'confetti') for (i = 0; i < 110; i++) add({ x: w / 2, y: h * .8, vx: R(-330, 330), vy: R(-820, -330), g: 900, a: R(0, 6), spin: R(-6, 6), s: R(5, 9), c: SUN[i % 7], t0: t, life: R(1700, 2600) });
        if (kind === 'hearts') for (i = 0; i < 26; i++) add({ kind: 'heart', x: R(.05, .95) * w, y: h + 20, vx: R(-20, 20), vy: R(-330, -170), g: 0, a: R(0, 6), spin: 0, s: R(9, 21), c: ['#ff3d5a', '#ff5fa2', '#e0245e'][i % 3], t0: t + R(0, 700), life: 2700 });
        if (kind === 'fireworks') for (j = 0; j < 5; j++) { var x = R(.15, .85) * w, y = R(.12, .6) * h; for (i = 0; i < 44; i++) { var a = i / 44 * 6.283, v = R(150, 215); add({ kind: 'spark', x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 130, a: 0, spin: 0, s: 4.4, c: SUN[(j * 2 + i % 2) % 7], t0: t + j * 260, life: 1300 }); } }
        if (kind === 'rangoli') for (i = 0; i < 7; i++) add({ kind: 'ring', n: 6 + i * 3, r: 22 + i * Math.min(w, h) / 17, s: 5 + i * .9, a: 0, dir: i % 2 ? 1 : -1, c: SUN[i], t0: t + i * 130, life: 3300 });
        });
      });
    });
  }

  /* ---- Notebook: earlier versions ---- */
  var rewind = $('[data-rewind]');
  if (rewind) {
    var mood = $('.pinned'), body = $('[data-nbody]'), meta = $('[data-nmeta]'), range = $('input', rewind), latest = body.innerHTML;
    var PAGES = [
      ['Version 1, saved by Ravi', '<p>Poster ideas. Mango? Everyone likes mango.</p>'],
      ['Version 2, saved by Ravi', '<p>Going with a <mark>sad mango</mark>. It’s funny because the festival is ending.</p><ul class="checks"><li>Date: Sunday</li><li>Logo bigger</li></ul>'],
      ['Version 3, saved by Priya', '<p>Nobody will come to see a sad mango, Ravi.</p><ul class="checks"><li class="on">Date fixed: Saturday, not Sunday</li><li>Logo bigger. No, smaller?</li><li>Draw a <mark>happy mango</mark></li></ul>'],
      [meta.textContent, latest]
    ];
    var turn = function () { var p = PAGES[range.value]; meta.textContent = p[0]; body.innerHTML = p[1]; mood.dataset.mood = range.value > 2 ? 'joy' : 'sad'; range.setAttribute('aria-valuetext', p[0]); };
    rewind.hidden = false; range.value = 3; turn(); range.addEventListener('input', turn);
  }

  /* ---- Say hello to a Folling ---- */
  $$('[data-foll]').forEach(function (b) {
    var says = $('.says', b.parentNode), timer;
    b.addEventListener('click', function () {
      $$('.foll.up').forEach(function (x) { x.classList.remove('up'); });
      $$('.says').forEach(function (x) { if (x !== says) x.textContent = ''; });
      void b.offsetWidth; b.classList.add('up');
      says.textContent = says.dataset.says;
      clearTimeout(timer); timer = setTimeout(function () { says.textContent = ''; b.classList.remove('up'); }, 7000);
    });
  });

  /* ---- The same task in other languages ---- */
  var langs = $('[data-langs]'), lcard = $('[data-lcard]');
  if (langs && lcard) {
    langs.hidden = false;
    $$('button', langs).forEach(function (b) {
      b.addEventListener('click', function () {
        $$('button', langs).forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
        b.dataset.lang.split('|').forEach(function (word, i) { var e = $('[data-l' + i + ']', lcard); e.textContent = word; e.lang = b.lang; });
        pop(lcard);
      });
    });
  }

  /* ---- Movement ----
     Everything below only runs without "reduce motion". Pictures that hold the yarn turn around the very spot
     where the yarn leaves them, so the two never come apart. */
  if (!root.classList.contains('mv')) return;
  var fine = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  var each = function (sel, cls, step) {
    $$(sel).forEach(function (e, i) { e.className += ' ' + cls; e.style.setProperty('--i', step ? i % step : 0); e.style.setProperty('--lean', (i % 2 ? 2.4 : -2.4) + 'deg'); return e; });
  };
  $$('.world h2').forEach(function (h) {
    var words = h.textContent.trim().split(/\s+/); h.textContent = '';
    words.forEach(function (w, i) { var s = document.createElement('span'); s.className = 'w'; s.style.setProperty('--i', i); s.textContent = w; h.appendChild(s); h.appendChild(document.createTextNode(' ')); });
    h.classList.add('words');
  });
  $$('.card-stage, .note, .cardy.wide').forEach(function (e, i) { e.classList.add('swing'); if (i % 2) e.classList.add('right'); });
  each('.talk .bub', 'say', 6); each('.asks > *', 'say', 6); each('.play-column', 'drop', 3); each('.plans article', 'drop', 2); each('.guides-grid article', 'drop', 3); each('.faq-item', 'drop', 9); each('.reader', 'drop'); each('.planner', 'drop'); each('.courier', 'drop'); each('.folls li', 'drop', 5); each('.plain li', 'drop', 3);
  var seen = new IntersectionObserver(function (list) {
    list.forEach(function (x) { if (x.isIntersecting) { x.target.classList.add('in'); if (!x.target.matches('.hop')) seen.unobserve(x.target); } else x.target.classList.toggle('in', !x.target.matches('.hop')&& x.target.classList.contains('in')); });
  }, { rootMargin: '0px 0px -12% 0px', threshold: .05 });
  $$('.words, .swing, .say, .drop, .hop').forEach(function (e) { seen.observe(e); });

  // The task is done: a little confetti, once, when the robot has the whole thread
  var party = $('[data-party]');
  if (party) {
    var once = new IntersectionObserver(function (l) {
      if (!l[0].isIntersecting) return;
      once.disconnect();
      stage(party)(function (add, w, h, t) {
        for (var i = 0; i < 150; i++) { var side = i % 2; add({ x: side ? w * .98 : w * .02, y: h * .5, vx: (side ? -1 : 1) * R(80, w * .62), vy: R(-760, -260), g: 620, a: R(0, 6), spin: R(-6, 6), s: R(5, 10), c: ['#0b0a0f', '#fbf3e6', '#ff4a3d', '#38d27a', '#ffd23f', '#fff'][i % 6], t0: t + R(0, 350), life: R(2400, 3600) }); }
      });
    }, { threshold: .7 });
    once.observe($('.hop'));
  }

  // The quilt's patches lie loose and come together as you scroll
  var quilt = $('.quilt'), patches = $$('.patch', quilt), loose = false;
  patches.forEach(function (p, i) { var a = i * 2.4 + .6; p.style.setProperty('--dx', (Math.cos(a) * 130).toFixed() + 'px'); p.style.setProperty('--dy', (60 + Math.abs(Math.sin(a)) * 150).toFixed() + 'px'); p.style.setProperty('--dr', (i % 2 ? 1 : -1) * (6 + i % 4 * 4) + 'deg'); });
  var shot = $$('.panel > img'), seams = $$('.seam'), scraps = $$('.scrap'), hero = $('.cine-hero');
  var speed = 0, lastY = window.scrollY, mx = 0, my = 0, cx = 0, cy = 0, live = false, before = 0;
  function go() { if (!live) { live = true; before = 0; requestAnimationFrame(tick); } }
  function tick(now) {
    var dt = before ? Math.min(.05, (now - before) / 1000) : .016, y = window.scrollY, vh = window.innerHeight; before = now;
    speed += ((y - lastY) / dt - speed) * Math.min(1, dt * 7); lastY = y;
    cx += (mx - cx) * Math.min(1, dt * 5); cy += (my - cy) * Math.min(1, dt * 5);
    // Cloth: seams ripple with the speed of the scroll
    var ripple = 1 + Math.max(-.45, Math.min(.6, speed / 4200));
    seams.forEach(function (s) { s.style.setProperty('--ripple', ripple.toFixed(3)); });
    if (y < hero.offsetHeight) scraps.forEach(function (s, i) { var k = [26, -20, 38, -32][i]; s.style.setProperty('--px', (cx * k).toFixed(1) + 'px'); s.style.setProperty('--py', (cy * k * .7 - y * [.16, .05, .24, .11][i]).toFixed(1) + 'px'); });
    var r = quilt.getBoundingClientRect();
    if (r.top < vh * 1.3 && r.bottom > -200) {
      var any = false, across = patches.length;
      patches.forEach(function (p) { var top = r.top + p.offsetTop, k = Math.max(0, Math.min(1, (top + 40 - vh * .42) / (vh * .5))); var off = k * k * (3 - 2 * k); if (off > .002) any = true; p.style.setProperty('--off', off.toFixed(3)); });
      if (any !== loose && across) { loose = any; quilt.classList.toggle('loose', any); }
    }
    shot.forEach(function (i) { if (!i.offsetParent) return; var b = i.getBoundingClientRect().top; i.style.setProperty('--lift', Math.max(0, Math.min(1, (b - vh * .3) / (vh * .6))).toFixed(3)); });
    var more = pluck(now);
    if (Math.abs(speed) > 4 || Math.abs(mx - cx) + Math.abs(my - cy) > .004 || more) requestAnimationFrame(tick); else { live = false; seams.forEach(function (s) { s.style.setProperty('--ripple', 1); }); }
  }
  // The yarn is a string: brush across it and it hums
  var plucks = [];
  function pluck(now) {
    plucks = plucks.filter(function (k) {
      var p = k.p, t = (now - k.t) / 1000, over = t > 1.1 || pieces.indexOf(p) < 0, d = p.d;
      if (!over) {
        var size = k.size * Math.exp(-t * 3.6) * Math.cos(t * 34), pts = p.pts.map(function (q, i) {
          var far = (p.len[i] - k.at) / 150; if (far < -1 || far > 1) return q;
          var bump = Math.pow(Math.cos(far * Math.PI / 2), 2) * size; return [q[0] + k.nx * bump, q[1] + k.ny * bump];
        });
        d = 'M' + pts.map(function (q) { return q[0].toFixed(1) + ' ' + q[1].toFixed(1); }).join('L');
      }
      for (var i = 0; i < p.lines.length; i++) p.lines[i].setAttribute('d', d);
      return !over;
    });
    return plucks.length;
  }
  var px = null, py = 0;
  if (fine) window.addEventListener('pointermove', function (e) {
    mx = e.clientX / window.innerWidth - .5; my = e.clientY / window.innerHeight - .5;
    if (px !== null) pieces.forEach(function (p) {
      var y = e.clientY + window.scrollY - p.top, x = e.clientX - p.left, x0 = px - p.left, y0 = py + window.scrollY - p.top;
      if (y < -20 || y > p.high[p.high.length - 1] + 20 || plucks.some(function (k) { return k.p === p; })) return;
      for (var i = 2; i < p.pts.length && p.len[i] < p.at; i += 2) {
        var a = p.pts[i - 2], b = p.pts[i], ux = b[0] - a[0], uy = b[1] - a[1], l = Math.hypot(ux, uy) || 1;
        var s0 = (x0 - a[0]) * uy - (y0 - a[1]) * ux, s1 = (x - a[0]) * uy - (y - a[1]) * ux;
        if (s0 * s1 >= 0) continue;
        var f = s0 / (s0 - s1), hx = x0 + (x - x0) * f - a[0], hy = y0 + (y - y0) * f - a[1], along = (hx * ux + hy * uy) / l;
        if (along < -2 || along > l + 2) continue;
        var dir = s1 > s0 ? 1 : -1; plucks.push({ p: p, at: p.len[i], t: performance.now(), nx: uy / l * dir, ny: -ux / l * dir, size: Math.min(26, 8 + Math.hypot(x - x0, y - y0) * .5) }); break;
      }
    });
    px = e.clientX; py = e.clientY; go();
  }, { passive: true });
  // Cards lean toward the pointer
  if (fine) $$('.card-stage, .note, .cardy.wide, .panel').forEach(function (card) {
    card.classList.add('tilt');
    card.addEventListener('pointermove', function (e) { if (e.target.matches('input')) return; var b = card.getBoundingClientRect(), x = (e.clientX - b.left) / b.width - .5, y = (e.clientY - b.top) / b.height - .5; card.style.rotate = (-y).toFixed(2) + ' ' + x.toFixed(2) + ' 0 ' + (Math.hypot(x, y) * (card.matches('.panel') ? 3 : 9)).toFixed(1) + 'deg'; });
    card.addEventListener('pointerleave', function () { card.style.rotate = ''; });
  });
  window.addEventListener('scroll', go, { passive: true }); window.addEventListener('resize', go);
  go();
})();
