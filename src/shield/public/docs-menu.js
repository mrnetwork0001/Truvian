/* Truvian: the docs menu in every site header.
   The header's "Docs" link stays a plain link to /docs (it works without
   JavaScript). This script reads the docs' own nav (/docs/nav.json, the same
   file the docs sidebar is rendered from, so the menu cannot drift) and:
   - on wide screens, opens a panel of every docs page under the link on hover
     or keyboard focus; Esc closes it;
   - in the landing page's phone drawer, turns "Docs" into a section that
     opens to the same list. */
(function () {
  'use strict';
  var triggers = document.querySelectorAll('header .topnav a[href="/docs"], header .badge-row a[href="/docs"], header .badge-row a[href="/docs/resolution"], header .inv-mnav a[href="/docs"]');
  var drawerLink = document.querySelector('#mnav a.mlink[href="/docs"]');
  if (!triggers.length && !drawerLink) return;

  function node(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    return n;
  }
  function hrefOf(slug) { return slug ? '/docs/' + slug : '/docs'; }
  var here = location.pathname.replace(/\/$/, '');

  function panelFor(groups, id) {
    var panel = node('div', 'dm-panel');
    panel.id = id;
    var head = node('div', 'dm-head');
    head.appendChild(node('span', 'dm-k', 'Truvian docs'));
    var all = node('a', 'dm-all', 'Start reading');
    all.href = '/docs';
    head.appendChild(all);
    panel.appendChild(head);
    var grid = node('div', 'dm-grid');
    groups.forEach(function (g) {
      var col = node('div', 'dm-group');
      col.appendChild(node('p', 'dm-label', g.label));
      g.items.forEach(function (d) {
        var a = node('a', 'dm-item');
        a.href = hrefOf(d.slug);
        if (hrefOf(d.slug) === here) a.setAttribute('aria-current', 'page');
        a.appendChild(node('span', 'dm-t', d.title));
        a.appendChild(node('span', 'dm-b', d.blurb));
        col.appendChild(a);
      });
      grid.appendChild(col);
    });
    panel.appendChild(grid);
    return panel;
  }

  function attach(link, groups, i) {
    var wrap = node('span', 'dm');
    link.parentNode.insertBefore(wrap, link);
    wrap.appendChild(link);
    link.classList.add('dm-trigger');
    link.setAttribute('aria-haspopup', 'true');
    link.setAttribute('aria-expanded', 'false');
    var panel = panelFor(groups, 'dm-panel-' + i);
    link.setAttribute('aria-controls', panel.id);
    wrap.appendChild(panel);
    var timer = null;
    function place() {
      // Open toward the side with room: a link right of centre anchors the panel's right edge
      var r = wrap.getBoundingClientRect();
      wrap.classList.toggle('dm-right', r.left + r.width / 2 > window.innerWidth / 2);
    }
    function open() { clearTimeout(timer); place(); wrap.classList.add('dm-open'); link.setAttribute('aria-expanded', 'true'); }
    function close() { wrap.classList.remove('dm-open'); link.setAttribute('aria-expanded', 'false'); }
    wrap.addEventListener('mouseenter', open);
    wrap.addEventListener('mouseleave', function () { timer = setTimeout(close, 160); });
    wrap.addEventListener('focusin', open);
    wrap.addEventListener('focusout', function (e) { if (!wrap.contains(e.relatedTarget)) close(); });
    wrap.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && wrap.classList.contains('dm-open')) { close(); link.focus(); e.stopPropagation(); }
      if (e.key === 'ArrowDown' && document.activeElement === link) { e.preventDefault(); open(); var f = panel.querySelector('a'); if (f) f.focus(); }
    });
  }

  function drawer(link, groups) {
    var box = node('details', 'mdocs');
    var sum = node('summary', 'mlink', 'Docs');
    box.appendChild(sum);
    groups.forEach(function (g) {
      box.appendChild(node('p', 'mlabel mdocs-label', g.label));
      g.items.forEach(function (d) {
        var a = node('a', 'mlink msub', d.title);
        a.href = hrefOf(d.slug);
        box.appendChild(a);
      });
    });
    link.parentNode.replaceChild(box, link);
  }

  fetch('/docs/nav.json').then(function (r) { return r.ok ? r.json() : null; }).then(function (nav) {
    if (!nav || !nav.groups) return;
    Array.prototype.forEach.call(triggers, function (a, i) { attach(a, nav.groups, i); });
    if (drawerLink) drawer(drawerLink, nav.groups);
  }).catch(function () { /* the links still go to /docs */ });
})();
