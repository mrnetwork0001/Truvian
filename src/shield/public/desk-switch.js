/* Desks section as a switcher: a list of desks on the left, the selected desk in
   full on the right, and filters by who the desk is for. It is built from the
   <article class="desk"> cards already in the page, so a new desk is one more
   card with a data-cat. Without this script the cards show as a grid. */
(function () {
  'use strict';
  var grid = document.querySelector('.desks[data-switch]');
  if (!grid) return;
  var desks = Array.prototype.slice.call(grid.querySelectorAll('.desk'));
  if (desks.length < 2) return;

  var CATS = [['all', 'All desks'], ['trade', 'Trading & markets'], ['money', 'Treasury & payments'], ['agents', 'Businesses & agents']];
  var text = function (el) { return el ? el.textContent.replace(/\s+/g, ' ').trim() : ''; };
  var el = function (tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  var esc = function (s) { return s.replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };

  var items = desks.map(function (d, i) {
    var no = text(d.querySelector('.desk-no')).split(' ')[0];
    var link = d.querySelector('h3 a');
    var who = text(d.querySelector('.desk-foot span')).split(' · ')[0];
    d.id = d.id || 'desk-' + no.toLowerCase();
    d.setAttribute('role', 'tabpanel');
    if (link && !d.querySelector('.desk-cta')) {
      var live = /^\/api\/work\//.test(link.getAttribute('href'));
      var cta = el('p', 'desk-cta');
      var ext = /^https?:/.test(link.getAttribute('href'));
      cta.appendChild(Object.assign(el('a', 'btn btn-gold', live ? 'See a live memo' : ext ? 'See its latest run' : 'Open this desk'), { href: link.getAttribute('href') }));
      d.appendChild(cta);
    }
    return { no: no, name: text(d.querySelector('h3')), who: who, cat: d.getAttribute('data-cat') || 'all', isNew: d.classList.contains('desk-new'), desk: d, i: i };
  });

  var wrap = el('div', 'dsw');
  var chips = el('div', 'dsw-chips');
  chips.setAttribute('aria-label', 'Filter desks');
  var body = el('div', 'dsw-body');
  var list = el('div', 'dsw-list');
  list.setAttribute('role', 'tablist');
  list.setAttribute('aria-orientation', 'vertical');
  var panel = el('div', 'dsw-panel');
  grid.parentNode.insertBefore(wrap, grid);
  wrap.appendChild(chips);
  wrap.appendChild(body);
  body.appendChild(list);
  body.appendChild(panel);
  panel.appendChild(grid);
  grid.classList.add('desks-switched');

  var state = { cat: 'all', sel: (items.filter(function (x) { return x.isNew; })[0] || items[0]).no };

  function buttons() {
    list.innerHTML = '';
    items.forEach(function (x) {
      if (state.cat !== 'all' && x.cat !== state.cat) return;
      var b = el('button', 'dsw-item' + (x.no === state.sel ? ' on' : ''),
        '<span class="dsw-no">' + esc(x.no) + '</span><span class="dsw-txt"><span class="dsw-nm">' + esc(x.name) + (x.isNew ? '<span class="dsw-new">New</span>' : '') +
        '</span><span class="dsw-who">' + esc(x.who) + '</span></span><span class="dsw-arr" aria-hidden="true">→</span>');
      b.type = 'button';
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', x.no === state.sel ? 'true' : 'false');
      b.setAttribute('aria-controls', x.desk.id);
      b.tabIndex = x.no === state.sel ? 0 : -1;
      b.addEventListener('click', function () { select(x.no, true); });
      list.appendChild(b);
    });
  }

  function select(no, focus) {
    state.sel = no;
    items.forEach(function (x) {
      var on = x.no === no;
      x.desk.hidden = !on;
      if (on) x.desk.classList.add('in');
    });
    buttons();
    if (focus) { var b = list.querySelector('.dsw-item.on'); if (b) b.focus(); }
  }

  function filters() {
    chips.innerHTML = '';
    CATS.forEach(function (c) {
      var n = c[0] === 'all' ? items.length : items.filter(function (x) { return x.cat === c[0]; }).length;
      if (!n) return;
      var b = el('button', 'dsw-chip' + (state.cat === c[0] ? ' on' : ''), esc(c[1]) + '<span>' + n + '</span>');
      b.type = 'button';
      b.setAttribute('aria-pressed', state.cat === c[0] ? 'true' : 'false');
      b.addEventListener('click', function () {
        state.cat = c[0];
        var shown = items.filter(function (x) { return state.cat === 'all' || x.cat === state.cat; });
        if (!shown.some(function (x) { return x.no === state.sel; })) state.sel = shown[0].no;
        filters();
        select(state.sel, false);
      });
      chips.appendChild(b);
    });
  }

  // arrow keys move through the list, as in any tab list
  list.addEventListener('keydown', function (e) {
    if (['ArrowDown', 'ArrowUp', 'Home', 'End'].indexOf(e.key) < 0) return;
    var shown = Array.prototype.slice.call(list.querySelectorAll('.dsw-item'));
    var i = shown.indexOf(document.activeElement);
    var j = e.key === 'Home' ? 0 : e.key === 'End' ? shown.length - 1 : (i + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length;
    e.preventDefault();
    shown[j].click();
  });

  filters();
  select(state.sel, false);
})();
