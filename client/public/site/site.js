// Agram website: small enhancements only. Every word on the page is in the HTML, so it reads (and ranks)
// the same without this script.
(function () {
  document.documentElement.classList.add('js');

  // Reveal sections as they enter the viewport without hiding content before JavaScript runs.
  if ('IntersectionObserver' in window && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    var reveal = document.querySelectorAll('.landing .pillar, .landing .start-steps li, .landing .what h2, .landing .section-intro, .landing .playground, .landing .section .card, .landing .cta-in, .landing .day-step, .landing .split > *, .landing .tabs, .landing .pricing-heading, .landing .plan-path, .landing .download-grid a, .landing #faq details, .landing .facts li, .landing .foot-cols > div');
    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-visible');
        observer.unobserve(entry.target);
      });
    }, { threshold: .08, rootMargin: '0px 0px -24px 0px' });
    reveal.forEach(function (element) {
      // Siblings arrive one after another, not all at once
      var index = Array.prototype.indexOf.call(element.parentNode.children, element);
      element.style.setProperty('--reveal-delay', Math.min(index, 6) * 70 + 'ms');
      element.classList.add('can-reveal'); observer.observe(element);
    });
  }

  // Navigation turns to glass once the page scrolls; the hero screenshot straightens up as it rises
  var nav = document.querySelector('.nav'), frame = document.querySelector('.cine-frame');
  var still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var ticking = false;
  var onScroll = function () {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(function () {
      ticking = false;
      if (nav) nav.classList.toggle('scrolled', window.scrollY > 24);
      if (frame && !still) {
        var r = frame.getBoundingClientRect(), vh = window.innerHeight || 1;
        var rise = Math.max(0, Math.min(1, (vh - r.top) / (vh * .75)));
        frame.style.setProperty('--rise', rise.toFixed(3));
      }
    });
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll);
  onScroll();

  // Windows: once Agram is in the Microsoft Store (data-store holds its link), send people there instead.
  // The Store installs in one click, with no security warning, and keeps Agram up to date.
  document.querySelectorAll('[data-os="windows"][data-store]').forEach(function (a) {
    var store = a.getAttribute('data-store');
    if (!/^https:\/\/apps\.microsoft\.com\//.test(store)) return;
    a.href = store;
    a.removeAttribute('rel');
    var small = a.querySelector('small');
    if (small) small.textContent = 'Get it from the Microsoft Store for';
  });

  // Downloads: put the visitor's own device first and light it up
  var ua = navigator.userAgent || '', platform = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || '';
  var os = /android/i.test(ua) ? 'android' : /iphone|ipad|ipod/i.test(ua) ? 'web' : /mac/i.test(platform) ? 'web' : /win/i.test(platform) ? 'windows' : null;
  var row = document.querySelector('.downloads');
  if (row && os) {
    var mine = row.querySelector('[data-os="' + os + '"]');
    if (mine) { mine.classList.add('recommended'); row.insertBefore(mine, row.firstChild); }
  }

  // Pictures inside tabs and story steps are hidden until chosen: fetch them once the page has loaded,
  // so switching tabs never shows an empty frame.
  var tabImages = document.querySelectorAll('[role="tabpanel"] img[loading="lazy"], .story-stage img[loading="lazy"]');
  var fetchTabs = function () { tabImages.forEach(function (im) { im.loading = 'eager'; }); };
  if (tabImages.length && 'IntersectionObserver' in window) {
    var near = new IntersectionObserver(function (seen) { if (seen.some(function (x) { return x.isIntersecting; })) { near.disconnect(); fetchTabs(); } }, { rootMargin: '900px 0px' });
    near.observe((tabImages[0].closest('section') || tabImages[0].parentNode));
  } else fetchTabs();

  // Mobile menu
  var btn = document.querySelector('.menu-btn'), menu = document.getElementById('mobile-menu');
  if (btn && menu) {
    var setOpen = function (open) { btn.setAttribute('aria-expanded', String(open)); menu.hidden = !open; };
    btn.addEventListener('click', function () { setOpen(menu.hidden); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !menu.hidden) { setOpen(false); btn.focus(); }
    });
    window.matchMedia('(min-width: 54rem)').addEventListener('change', function (e) {
      if (e.matches) setOpen(false);
    });
    menu.addEventListener('click', function (e) { if (e.target.closest('a')) setOpen(false); });
  }

  // Light/dark preview in the hero
  var img = document.getElementById('hero-img');
  var heroSrc = img && img.getAttribute('src'), heroSrcset = img && img.getAttribute('srcset');
  document.querySelectorAll('[data-theme-img]').forEach(function (b) {
    b.addEventListener('click', function () {
      document.querySelectorAll('[data-theme-img]').forEach(function (x) { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); });
      // The light board has a smaller copy for phones; the dark one has only the full size
      if (b.dataset.themeImg === heroSrc && heroSrcset) img.setAttribute('srcset', heroSrcset); else img.removeAttribute('srcset');
      img.src = b.dataset.themeImg;
      img.parentElement.href = img.src;
    });
  });

  // Feature tabs (ARIA tabs pattern: click, arrow keys, Home/End)
  document.querySelectorAll('[data-tabs]').forEach(function (root) {
    var tabs = Array.prototype.slice.call(root.querySelectorAll('[role="tab"]'));
    var chapters = root.hasAttribute('data-chapters');
    if (chapters) {
      tabs.forEach(function (t) {
        var panel = document.getElementById(t.getAttribute('aria-controls'));
        panel.setAttribute('role', 'tabpanel');
        panel.setAttribute('aria-labelledby', t.id);
      });
    }
    var show = function (tab, focus) {
      tabs.forEach(function (t) {
        var on = t === tab;
        t.setAttribute('aria-selected', String(on));
        t.tabIndex = on ? 0 : -1;
        document.getElementById(t.getAttribute('aria-controls')).hidden = !on;
      });
      if (focus) tab.focus();
    };
    tabs.forEach(function (t, i) {
      t.addEventListener('click', function () { show(t); });
      t.addEventListener('keydown', function (e) {
        var j = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : null;
        if (j === null) return;
        e.preventDefault();
        show(tabs[(j + tabs.length) % tabs.length], true);
      });
    });
    document.querySelectorAll('[data-feature-link]').forEach(function (link) {
      link.addEventListener('click', function (event) {
        if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        var tab = tabs.find(function (t) { return t.id === link.dataset.featureLink; });
        if (!tab) return;
        event.preventDefault();
        if (location.hash !== link.hash) history.pushState(null, '', link.hash);
        show(tab);
        tab.focus({ preventScroll: true });
        root.scrollIntoView({ block: 'start' });
      });
    });
    var initial = tabs.find(function (t) { return '#' + t.getAttribute('aria-controls') === location.hash; });
    show(initial || tabs[0]);
    if (chapters) root.querySelector('[role="tablist"]').hidden = false;
    window.addEventListener('hashchange', function () {
      var target = tabs.find(function (t) { return '#' + t.getAttribute('aria-controls') === location.hash; });
      if (target) show(target);
    });
  });

  // The local-only playground is an illustration, never connected to a team or API.
  var play = document.getElementById('playground');
  if (play) {
    var tasks = Array.prototype.slice.call(play.querySelectorAll('[data-task]'));
    var stages = ['To do', 'In progress', 'Done'];
    var stacks = Array.prototype.slice.call(play.querySelectorAll('.play-stack'));
    var start = tasks.map(function (task) { return Number(task.dataset.stageValue); });
    var meter = document.getElementById('play-progress');
    var count = document.getElementById('play-count');
    var status = document.getElementById('play-status');
    function updatePlay(message) {
      var done = 0;
      stacks.forEach(function (stack, i) {
        var n = stack.children.length;
        play.querySelector('[data-count="' + i + '"]').textContent = String(n);
        stack.parentElement.querySelector('.play-empty').hidden = n !== 0;
        if (i === 2) done = n;
      });
      count.textContent = done + ' / ' + tasks.length + ' done';
      meter.value = done;
      meter.textContent = done + ' of ' + tasks.length;
      play.classList.toggle('is-complete', done === tasks.length);
      status.textContent = done === tasks.length ? 'Nice work. Everything is in focus! ✳' : message;
    }
    function move(task, stage, animate) {
      task.dataset.stageValue = String(stage);
      var button = task.querySelector('.play-move');
      var title = task.querySelector('h4').textContent;
      var next = (stage + 1) % 3;
      button.textContent = ['Start →', 'Finish ✓', 'Reopen ↻'][stage];
      button.setAttribute('aria-label', 'Move ' + title + ' to ' + stages[next]);
      stacks[stage].appendChild(task);
      if (animate) {
        task.classList.remove('arrived');
        void task.offsetWidth;
        task.classList.add('arrived');
        button.focus({ preventScroll: true });
      }
    }
    tasks.forEach(function (task) {
      task.querySelector('.play-move').addEventListener('click', function () {
        var next = (Number(task.dataset.stageValue) + 1) % 3;
        move(task, next, true);
        updatePlay(task.querySelector('h4').textContent + ' → ' + stages[next] + '.');
      });
    });
    play.querySelector('.play-reset').addEventListener('click', function () {
      tasks.forEach(function (task, i) { task.classList.remove('arrived'); move(task, start[i], false); });
      updatePlay('A fresh start. Make something happen.');
    });
    updatePlay('A small start makes a big difference.');
    play.hidden = false;
  }

  // Sign-up: remember which page and button brought someone here (no personal data, only page names),
  // offer Google sign-up when the server has it, and keep a start button in reach on phones.
  var pageName = (location.pathname.replace(/\.html$/, '').replace(/^\/|\/$/g, '') || 'home').replace(/[^a-z0-9/-]/gi, '').slice(0, 60);
  if (/^[a-z]{2,3}$/.test(pageName) && pageName !== 'app') pageName = 'lang-' + pageName;
  document.querySelectorAll('a[href^="/app?signup"], a[data-start]').forEach(function (a, i) {
    try {
      var u = new URL(a.getAttribute('href'), location.origin);
      if (!u.searchParams.has('via')) u.searchParams.set('via', pageName + (a.closest('.cine-hero') ? ':hero' : a.closest('header') ? ':nav' : a.closest('.sticky-start') ? ':sticky' : a.closest('#download') ? ':end' : ':page'));
      a.setAttribute('href', u.pathname + u.search);
    } catch (e) { /* keep the plain link */ }
  });
  var google = document.querySelector('[data-google]');
  if (google && window.fetch) {
    google.hidden = false; // shown at once so the hero does not move; hidden again if this server has no Google sign-in
    fetch('/api/health', { credentials: 'omit' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (h) {
      if (h && h.google_sign_in) google.href = '/api/auth/google/start?via=' + encodeURIComponent(pageName + ':hero-google');
      else google.hidden = true;
    }).catch(function () { google.hidden = true; });
  }
  var hero = document.querySelector('.cine-hero');
  if (hero && 'IntersectionObserver' in window) {
    var bar = document.createElement('div');
    bar.className = 'sticky-start';
    bar.innerHTML = '<p><b>Agram</b> · free during early access</p><a href="/app?signup=1&amp;via=' + encodeURIComponent(pageName + ':sticky') + '">Start free</a>';
    bar.setAttribute('aria-hidden', 'true');
    bar.querySelector('a').tabIndex = -1;
    document.body.appendChild(bar);
    var heroVisible = true, ctaVisible = false;
    var sync = function () { var show = !heroVisible && !ctaVisible; bar.classList.toggle('show', show); bar.setAttribute('aria-hidden', show ? 'false' : 'true'); bar.querySelector('a').tabIndex = show ? 0 : -1; };
    new IntersectionObserver(function (e) { heroVisible = e[0].isIntersecting; sync(); }).observe(hero);
    var end = document.getElementById('download');
    if (end) new IntersectionObserver(function (e) { ctaVisible = e[0].isIntersecting; sync(); }).observe(end);
  }

  var y = document.querySelector('[data-year]');
  if (y) y.textContent = String(new Date().getFullYear());
})();
