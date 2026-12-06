/* Product pages: scroll reveals, counting figures and card light, in the
   landing page's idiom (landing.js). Everything hidden before it reveals is
   scoped to html.js-reveal, set here only when the visitor allows motion, so
   without JS or with reduced motion the page is complete and still. */
(function () {
  'use strict';
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var each = function (sel, fn, root) { Array.prototype.forEach.call((root || document).querySelectorAll(sel), fn); };

  // card light follows the pointer
  document.addEventListener('pointermove', function (e) {
    var c = e.target.closest && e.target.closest('.pr-card');
    if (!c) return;
    var r = c.getBoundingClientRect();
    c.style.setProperty('--mx', (e.clientX - r.left) + 'px');
    c.style.setProperty('--my', (e.clientY - r.top) + 'px');
  }, { passive: true });

  if (reduce || !('IntersectionObserver' in window)) return;
  document.documentElement.classList.add('js-reveal');

  // headline words rise out of their own line masks
  each('.pr-hero h1', function (h) {
    var words = h.textContent.split(/(\s+)/), w = 0;
    h.textContent = '';
    words.forEach(function (p) {
      if (!p) return;
      if (/^\s+$/.test(p)) { h.appendChild(document.createTextNode(p)); return; }
      var o = document.createElement('span'); o.className = 'rw';
      var i = document.createElement('span'); i.style.setProperty('--w', String(w++)); i.textContent = p;
      o.appendChild(i); h.appendChild(o);
    });
  });

  // stagger indexes
  each('.pr-kpis > div', function (el, i) { el.style.setProperty('--i', String(i)); });
  each('.pr-chips > *', function (el, i) { el.style.setProperty('--i', String(i)); });
  each('.pr-links, .pr-points', function (ul) { each(':scope > li', function (li, i) { li.style.setProperty('--i', String(Math.min(i, 10))); }, ul); });

  // figures count up once to the value already on the page (not ranks: "#0" reads wrong)
  function countUp(dt) {
    var a = dt.querySelector('a') || dt, node = a.firstChild;
    if (!node || node.nodeType !== 3) return;
    var m = node.textContent.match(/^([$£€]?)([\d,]*\.?\d+)(.*)$/);
    if (!m) return;
    var target = Number(m[2].replace(/,/g, '')), dec = (m[2].split('.')[1] || '').length, grouped = m[2].indexOf(',') >= 0;
    if (!isFinite(target) || target === 0) return;
    var t0 = null, dur = 1100;
    function fmt(v) { var s = v.toFixed(dec); return grouped ? Number(s).toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec }) : s; }
    function step(ts) {
      if (t0 === null) t0 = ts;
      var k = Math.min(1, (ts - t0) / dur); k = 1 - Math.pow(1 - k, 3);
      node.textContent = m[1] + fmt(target * k) + m[3];
      if (k < 1) requestAnimationFrame(step);
    }
    node.textContent = m[1] + fmt(0) + m[3];
    setTimeout(function () { requestAnimationFrame(step); }, 550);
  }

  var io = new IntersectionObserver(function (entries) {
    entries.forEach(function (e) {
      if (!e.isIntersecting) return;
      io.unobserve(e.target);
      e.target.classList.add('in');
      if (e.target.matches('.pr-kpis')) each('dt', countUp, e.target);
    });
  }, { rootMargin: '0px 0px -6% 0px', threshold: 0.08 });
  // the breadcrumb is at the top and starts fully clipped (a clipped element never reports as visible)
  // Walkthroughs: the poster and a play button until started, then the
  // browser's own controls. Without this script the video shows its controls.
  each('.pr-film-frame', function (fr) {
    var v = fr.querySelector('video'), b = fr.querySelector('.pr-film-play');
    if (!v || !b) return;
    v.controls = false; b.hidden = false;
    b.addEventListener('click', function () {
      v.controls = true; fr.classList.add('playing'); b.hidden = true;
      var p = v.play(); if (p && p.catch) p.catch(function () {});
      v.focus();
    });
  });
  if (location.hash === '#film') each('.pr-film-frame', function (fr) { fr.classList.add('cue'); });
  each('.pr-film-head, .pr-film-frame, .pr-films-grid', function (el) { io.observe(el); });
  each('.pr-film-tile', function (el, i) { el.style.setProperty('--i', String(i)); });
  each('.pr-crumbs', function (el) { requestAnimationFrame(function () { el.classList.add('in'); }); });
  each('.pr-hero, .pr-kpis, .pr-grid, .pr-chips', function (el) { io.observe(el); });

  // cards: rise in sequence; on a new page of the catalogue, the shown cards rise again
  function cards() {
    var shown = Array.prototype.filter.call(document.querySelectorAll('.pr-card'), function (c) { return !c.hidden; });
    shown.forEach(function (c, i) { c.style.setProperty('--i', String(i % 9)); });
    return shown;
  }
  cards().forEach(function (c) { io.observe(c); });
  document.addEventListener('pr:render', function () {
    var shown = cards();
    shown.forEach(function (c) { c.classList.remove('in'); });
    void document.body.offsetWidth;
    shown.forEach(function (c) { c.classList.add('in'); });
  });
})();
