// Agram website: small enhancements only. Every word on the page is in the HTML, so it reads (and ranks)
// the same without this script.
(function () {
  // Already signed in on this device? Go straight to the app (add #home to the address to stay here).
  try { if (localStorage.getItem('qc.token') && location.hash !== '#home') { location.replace('/app'); return; } } catch (e) { /* storage blocked */ }

  document.documentElement.classList.add('js');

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
  document.querySelectorAll('[data-theme-img]').forEach(function (b) {
    b.addEventListener('click', function () {
      document.querySelectorAll('[data-theme-img]').forEach(function (x) { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); });
      img.src = b.dataset.themeImg;
      img.parentElement.href = img.src;
    });
  });

  // Feature tabs (ARIA tabs pattern: click, arrow keys, Home/End)
  document.querySelectorAll('[data-tabs]').forEach(function (root) {
    var tabs = Array.prototype.slice.call(root.querySelectorAll('[role="tab"]'));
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
      link.addEventListener('click', function () {
        var tab = tabs.find(function (t) { return t.id === link.dataset.featureLink; });
        if (tab) show(tab);
      });
    });
    var initial = tabs.find(function (t) { return '#' + t.getAttribute('aria-controls') === location.hash; });
    show(initial || tabs[0]);
  });

  var y = document.querySelector('[data-year]');
  if (y) y.textContent = String(new Date().getFullYear());
})();
