/**
 * Renders src/shield/products/catalog.ts into static pages:
 *   src/shield/public/products/index.html                 every product
 *   src/shield/public/products/<company>/index.html       one company's products
 *   src/shield/public/products/<company>/<slug>/index.html one product
 * Deterministic: the same catalogue gives byte-identical files.
 *   npx tsx src/scripts/build-products.ts
 */
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { COMPANIES, PRODUCTS, type Company, type Product } from '../shield/products/catalog.js';
import { FILMS, filmFor, filmLength, filmPoster, filmSrc, type Film } from '../shield/products/films.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = resolve(ROOT, 'src/shield/public/products');

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
/** [text](url), `code` and **bold**, on escaped text. */
function md(s: string): string {
  return esc(s)
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, t, u) => `<a href="${u}"${u.startsWith('http') ? ' target="_blank" rel="noopener"' : ''}>${t}</a>`)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
}
const ext = (u: string) => (u.startsWith('http') ? ' target="_blank" rel="noopener"' : '');
const company = (id: string) => COMPANIES.find((c) => c.id === id)!;
const logo = (c: Company, n: number) => (c.logo ? `<img${c.tone ? ` class="tone-${c.tone}"` : ''} src="/brand/partners/${c.logo}" alt="" width="${n}" height="${n}">` : '');
/** Logo and name; a wordmark logo stands in for the name. */
const mark = (c: Company, n: number, name: string) => (c.logo && c.wide
  ? `<img class="wide${c.tone ? ` tone-${c.tone}` : ''}" src="/brand/partners/${c.logo}" alt="${esc(c.name)}" height="${Math.round(n * 0.62)}">`
  : `${logo(c, n)}${name}`);
const productUrl = (p: Product) => `/products/${p.company}/${p.slug}`;
const bySlug = (s: string) => PRODUCTS.find((p) => `${p.company}/${p.slug}` === s);

function page(title: string, desc: string, url: string, body: string, crumbs: Array<[string, string | null]>): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<script>try{if(localStorage.getItem("truvian-theme")==="light")document.documentElement.setAttribute("data-theme","light")}catch(e){}</script>
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta name="theme-color" content="#0d0c0a">
<meta name="color-scheme" content="dark light">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="https://truvian.xyz${url}">
<meta property="og:type" content="website">
<meta property="og:image" content="https://truvian.xyz/og-image.png">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/favicon.ico" sizes="any">
<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@1&family=Inter+Tight:wght@300;400;500;600&family=JetBrains+Mono:wght@400;500;600&display=swap">
<link rel="stylesheet" href="/tokens.css">
<link rel="stylesheet" href="/landing.css?v=uc-1">
<link rel="stylesheet" href="/footer.css">
<link rel="stylesheet" href="/products/products.css">
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="top">
  <div class="wrap top-inner">
    <a class="brand" href="/" aria-label="Truvian home"><img class="brand-logo" src="/brand/truvian-header.png" alt="Truvian" width="588" height="176"></a>
    <nav class="topnav" aria-label="Site">
      <a href="/products">Products</a>
      <a href="/preflight">Desks</a>
      <a href="/docs">Docs</a>
      <a href="https://github.com/mrnetwork0001/Truvian" target="_blank" rel="noopener">GitHub</a>
    </nav>
    <button class="theme-toggle" type="button" aria-label="Switch to light mode" aria-pressed="false"></button>
  </div>
</header>
<main id="main">
  <nav class="pr-crumbs wrap" aria-label="Breadcrumb">${crumbs.map(([t, h]) => (h ? `<a href="${h}">${esc(t)}</a>` : `<span aria-current="page">${esc(t)}</span>`)).join('<span class="sep">/</span>')}</nav>
${body}
</main>
<footer class="site-foot pr-foot">
  <div class="foot-wrap">
    <p class="foot-desc">Truvian decides before money moves: it buys evidence from Telegraph's ranked miners, checks it against the chain and signs the result. Each product here stands on its own; where products work together, the page says how. Built for Telegraph Protocol Season II.</p>
  </div>
</footer>
<script src="/theme.js"></script>
<script src="/field.js"></script>
<script src="/products/products.js"></script>
</body>
</html>
`;
}

function card(p: Product): string {
  const c = company(p.company);
  return `<a class="pr-card" href="${productUrl(p)}">
      <span class="pr-card-co">${mark(c, 18, esc(c.name))}</span>
      <span class="pr-card-name">${esc(p.name)}</span>
      <span class="pr-card-tag">${esc(p.tagline)}</span>
      <span class="pr-card-foot"><span class="pr-card-st"><span class="pr-dot ${p.status.kind}"></span><span>${esc(p.status.text)}</span></span><span class="pr-uc">${esc(p.useCases.join(' '))}</span></span>
    </a>`;
}

function productPage(p: Product): string {
  const c = company(p.company);
  const kpis = p.kpis.map((k) => `<div><dt>${k.src ? `<a href="${k.src}"${ext(k.src)}>${esc(k.v)}</a>` : esc(k.v)}</dt><dd>${md(k.k)}</dd></div>`).join('\n        ');
  const r = p.results;
  const table = r.head && r.rows ? `<div class="pr-table" role="region" tabindex="0"><table><thead><tr>${r.head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${r.rows.map((row) => `<tr>${row.map((cell, i) => `<td${i ? ' class="num"' : ''}>${md(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : '';
  const points = r.points ? `<ul class="pr-points">${r.points.map((x) => `<li>${md(x)}</li>`).join('')}</ul>` : '';
  const works = p.worksWith.map((w) => { const o = bySlug(w.slug); return o ? `<li><a href="${productUrl(o)}">${esc(o.name)}</a> <span>${md(w.how)}</span></li>` : ''; }).join('');
  const body = `
  <section class="pr-hero">
    <div class="wrap">
      <p class="pr-co"><a href="/products/${c.id}">${mark(c, 22, esc(c.name))}</a><span class="pr-uc">Use cases ${esc(p.useCases.join(' '))}</span></p>
      <h1>${esc(p.name)}</h1>
      <p class="lede">${md(p.tagline)}</p>
      <p class="pr-status"><span class="pr-dot ${p.status.kind}"></span>${esc(p.status.text)}</p>
      <div class="cta-row">
        ${p.tryIt ? `<a class="btn btn-gold" href="${p.tryIt.href}"${ext(p.tryIt.href)}>Try it live</a>` : ''}
        ${p.video ? `<a class="btn" href="${p.video.href}" target="_blank" rel="noopener">${esc(p.video.label)}</a>` : filmFor(c.id) ? `<a class="btn" href="/products/${c.id}#film">Watch the walkthrough (${filmLength(filmFor(c.id)!)})</a>` : ''}
        ${p.code[0] ? `<a class="btn btn-quiet" href="${p.code[0].href}" target="_blank" rel="noopener">Code</a>` : ''}
      </div>
      <dl class="pr-kpis">
        ${kpis}
      </dl>
    </div>
  </section>

  <section class="pr-sec"><div class="wrap pr-grid">
    <h2>What it does</h2>
    <div>${p.summary.map((x) => `<p>${md(x)}</p>`).join('')}
    ${p.tryIt ? `<p class="pr-try"><a href="${p.tryIt.href}"${ext(p.tryIt.href)}>${esc(p.tryIt.label)} &rarr;</a>${p.tryIt.note ? `<span>${md(p.tryIt.note)}</span>` : ''}</p>` : ''}</div>
  </div></section>

  <section class="pr-sec"><div class="wrap pr-grid">
    <h2>Results</h2>
    <div>${r.intro ? `<p>${md(r.intro)}</p>` : ''}${table}${points}${r.source ? `<p class="pr-src">Source: <a href="${r.source}"${ext(r.source)}>${esc(r.source.replace(/^https:\/\/github\.com\/mrnetwork0001\/Truvian\/(blob|tree)\/main\//, ''))}</a></p>` : ''}</div>
  </div></section>

  <section class="pr-sec"><div class="wrap pr-grid">
    <h2>Receipts</h2>
    <ul class="pr-links">${p.receipts.map((x) => `<li><a href="${x.href}"${ext(x.href)}>${esc(x.label)}</a>${x.note ? `<span>${esc(x.note)}</span>` : ''}</li>`).join('')}</ul>
  </div></section>

  <section class="pr-sec"><div class="wrap pr-grid">
    <h2>Commercial use</h2>
    <div><dl class="pr-comm"><div><dt>Who buys</dt><dd>${md(p.commercial.buyers)}</dd></div><div><dt>Price</dt><dd>${md(p.commercial.price)}</dd></div></dl><p>${md(p.commercial.text)}</p></div>
  </div></section>

  <section class="pr-sec"><div class="wrap pr-grid">
    <h2>Code</h2>
    <div><ul class="pr-links">${p.code.map((x) => `<li><a href="${x.href}"${ext(x.href)}>${esc(x.label)}</a></li>`).join('')}</ul>${p.test ? `<p class="pr-src">Tests: <code>${esc(p.test)}</code></p>` : ''}</div>
  </div></section>
${works ? `
  <section class="pr-sec"><div class="wrap pr-grid">
    <h2>Works with</h2>
    <ul class="pr-links">${works}</ul>
  </div></section>
` : ''}
  <section class="pr-sec pr-last"><div class="wrap pr-grid">
    <h2>Limits</h2>
    <ul class="pr-points pr-caveats">${p.caveats.map((x) => `<li>${md(x)}</li>`).join('')}</ul>
  </div></section>
`;
  return page(`${p.name} · Truvian for ${c.name}`, p.tagline, productUrl(p), body, [['Products', '/products'], [c.name, `/products/${c.id}`], [p.name, null]]);
}

/** A narrated walkthrough, played from Truvian's own server; the poster and a play button until it is started. */
function filmSection(f: Film, c: Company): string {
  const covers = f.companies.map((id) => { const o = company(id); return o.id === c.id ? `<span aria-current="page">${esc(o.name)}</span>` : `<a href="/products/${o.id}#film">${esc(o.name)}</a>`; }).join('<span class="sep">·</span>');
  return `
  <section class="pr-sec pr-film" id="film"><div class="wrap">
    <div class="pr-film-head">
      <p class="pr-film-k"><span class="pr-film-rec"></span>Walkthrough · narrated · ${filmLength(f)}</p>
      <h2>${esc(f.title)}</h2>
      <p>${esc(f.sub)}</p>
    </div>
    <div class="pr-film-frame">
      <video controls preload="none" playsinline poster="${filmPoster(f)}" aria-label="${esc(f.title)}, narrated walkthrough, ${filmLength(f)}"><source src="${filmSrc(f)}" type="video/mp4"></video>
      <button class="pr-film-play" type="button" hidden aria-label="Play the walkthrough, ${filmLength(f)}"><img src="${filmPoster(f)}" alt="" width="1280" height="720" loading="lazy"><span class="pr-film-pill"><span class="pr-film-tri"></span><span class="pr-film-word">Play the walkthrough</span><span class="pr-film-len">${filmLength(f)}</span></span></button>
    </div>
    <div class="pr-film-cap">
      <span>${f.companies.length > 1 ? `Covers ${covers}` : 'Every figure is read from the run records it shows'}</span>
      <a href="${filmSrc(f)}" download>Download MP4</a>
    </div>
  </div></section>`;
}

/** Every walkthrough, as a strip of posters on the catalogue page. */
function filmStrip(): string {
  return `
  <section class="pr-sec pr-last pr-films"><div class="wrap">
    <h2 class="pr-sub">Walkthroughs</h2>
    <p class="pr-films-lede">${FILMS.length} narrated films, each showing the live runs and their receipts for the companies it covers.</p>
    <div class="pr-films-grid">${FILMS.map((f) => `<a class="pr-film-tile" href="/products/${f.companies[0]}#film"><span class="pr-film-tile-img"><img src="${filmPoster(f)}" alt="" width="1280" height="720" loading="lazy"><span class="pr-film-pill pr-film-pill-sm"><span class="pr-film-tri"></span>${filmLength(f)}</span></span><span class="pr-film-tile-t">${esc(f.title)}</span><span class="pr-film-tile-c">${f.companies.map((id) => esc(company(id).name)).join(' · ')}</span></a>`).join('')}</div>
  </div></section>`;
}

function companyPage(c: Company): string {
  const list = PRODUCTS.filter((p) => p.company === c.id);
  const film = filmFor(c.id);
  const body = `
  <section class="pr-hero pr-hero-sm">
    <div class="wrap">
      <p class="pr-co">Truvian for ${mark(c, 22, esc(c.name))}</p>
      <h1>${esc(c.name)}</h1>
      <p class="lede">${md(c.blurb)}</p>
    </div>
  </section>
${film ? filmSection(film, c) : ''}
  <section class="pr-sec pr-last"><div class="wrap">${film ? '<h2 class="pr-sub">Products</h2>' : ''}<div class="pr-cards">${list.map(card).join('')}</div></div></section>
`;
  return page(`Truvian for ${c.name}`, c.blurb, `/products/${c.id}`, body, [['Products', '/products'], [c.name, null]]);
}

function indexPage(): string {
  const cos = COMPANIES.filter((c) => PRODUCTS.some((p) => p.company === c.id));
  const chips = [`<button type="button" class="pr-chip" aria-pressed="true" data-co="all">All <span>${PRODUCTS.length}</span></button>`,
    ...cos.map((c) => `<button type="button" class="pr-chip" aria-pressed="false" data-co="${c.id}">${mark(c, 16, esc(c.name))} <span>${PRODUCTS.filter((p) => p.company === c.id).length}</span></button>`)].join('');
  const cards = PRODUCTS.map((p) => card(p).replace('<a class="pr-card"', `<a class="pr-card" data-co="${p.company}"`)).join('');
  const body = `
  <section class="pr-hero pr-hero-sm">
    <div class="wrap">
      <p class="pr-co">Truvian · Telegraph Season II</p>
      <h1>Products</h1>
      <p class="lede">Each product on its own page, with its demo, results, receipts, code and commercial use. ${PRODUCTS.length} products for ${cos.length} companies.</p>
    </div>
  </section>
  <section class="pr-sec"><div class="wrap">
    <div class="pr-chips" role="group" aria-label="Filter by company">${chips}</div>
    <div class="pr-cards pr-cards-all">${cards}</div>
    <nav class="pr-pager" aria-label="Pages" hidden></nav>
  </div></section>
  <script>
  (function () {
    // At most three rows of cards; the rest are paged. The filter applies first.
    var grid = document.querySelector('.pr-cards-all'), pager = document.querySelector('.pr-pager');
    var chips = document.querySelectorAll('.pr-chip'), cards = Array.prototype.slice.call(grid.querySelectorAll('.pr-card'));
    var co = 'all', pageNo = 1;
    function perPage() { return 3 * getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length; }
    function render() {
      var list = cards.filter(function (k) { return co === 'all' || k.dataset.co === co; });
      var n = perPage(), pages = Math.max(1, Math.ceil(list.length / n));
      if (pageNo > pages) pageNo = pages;
      cards.forEach(function (k) { k.hidden = true; });
      list.slice((pageNo - 1) * n, pageNo * n).forEach(function (k) { k.hidden = false; });
      chips.forEach(function (c) { c.setAttribute('aria-pressed', String(c.dataset.co === co)); });
      pager.hidden = pages < 2;
      var html = '<button type="button" data-p="' + (pageNo - 1) + '"' + (pageNo === 1 ? ' disabled' : '') + ' aria-label="Previous page">&larr;</button>';
      for (var i = 1; i <= pages; i++) html += '<button type="button" data-p="' + i + '"' + (i === pageNo ? ' aria-current="page"' : '') + '>' + i + '</button>';
      html += '<button type="button" data-p="' + (pageNo + 1) + '"' + (pageNo === pages ? ' disabled' : '') + ' aria-label="Next page">&rarr;</button>';
      html += '<span class="pr-pager-n">' + ((pageNo - 1) * n + 1) + '–' + Math.min(pageNo * n, list.length) + ' of ' + list.length + '</span>';
      pager.innerHTML = html;
      var h = (co === 'all' ? '' : co) + (pageNo > 1 ? (co === 'all' ? '' : '/') + pageNo : '');
      history.replaceState(null, '', h ? '#' + h : location.pathname);
      document.dispatchEvent(new CustomEvent('pr:render'));
    }
    chips.forEach(function (c) { c.addEventListener('click', function () { co = c.dataset.co; pageNo = 1; render(); }); });
    pager.addEventListener('click', function (e) {
      var b = e.target.closest('button[data-p]'); if (!b || b.disabled) return;
      pageNo = Number(b.dataset.p); render();
      var top = (document.querySelector('.pr-chips') || grid).getBoundingClientRect().top + window.scrollY - 96;
      window.scrollTo({ top: top, behavior: 'smooth' });
    });
    function fromHash() {
      var parts = location.hash.slice(1).split('/');
      co = 'all'; pageNo = 1;
      if (parts[0] && /^\\d+$/.test(parts[0])) { pageNo = Number(parts[0]); }
      else if (parts[0] && document.querySelector('.pr-chip[data-co="' + parts[0] + '"]')) { co = parts[0]; pageNo = Number(parts[1]) || 1; }
    }
    fromHash();
    window.addEventListener('hashchange', function () { fromHash(); render(); });
    var w = 0; window.addEventListener('resize', function () { var x = perPage(); if (x !== w) { w = x; render(); } });
    w = perPage(); render();
  })();
  </script>
${filmStrip()}
`;
  return page('Truvian products', 'Every Truvian product on its own page: demo, results, receipts, code and commercial use.', '/products', body, [['Products', null]]);
}

const JS = `/* Product pages: scroll reveals, counting figures and card light, in the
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
    var words = h.textContent.split(/(\\s+)/), w = 0;
    h.textContent = '';
    words.forEach(function (p) {
      if (!p) return;
      if (/^\\s+$/.test(p)) { h.appendChild(document.createTextNode(p)); return; }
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
    var m = node.textContent.match(/^([$£€]?)([\\d,]*\\.?\\d+)(.*)$/);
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
`;

const CSS = `/* Product pages (src/scripts/build-products.ts). Builds on tokens.css and landing.css. */
.pr-crumbs { display: flex; flex-wrap: wrap; gap: .5rem; padding-top: 1.4rem; font: 500 .68rem/1.4 var(--mono); letter-spacing: .1em; text-transform: uppercase; color: var(--bone-faint); }
.pr-crumbs a { color: var(--bone-dim); text-decoration: none; }
.pr-crumbs a:hover { color: var(--bone); }
.pr-crumbs .sep { color: var(--rule); }
.pr-hero { padding: clamp(28px, 4vw, 56px) 0 clamp(36px, 5vw, 64px); border-bottom: 1px solid var(--rule-soft); }
.pr-hero h1 { margin: .9rem 0 0; font-weight: 300; font-size: clamp(2.6rem, 6.4vw, 5.4rem); line-height: .98; letter-spacing: -.045em; max-width: 18ch; }
.pr-hero-sm h1 { font-size: clamp(2.4rem, 5vw, 4.2rem); }
.pr-hero .lede { max-width: 50rem; margin-top: 1.2rem; font-size: clamp(1.05rem, 1.5vw, 1.24rem); color: var(--bone-dim); }
.pr-co { display: flex; align-items: center; flex-wrap: wrap; gap: .6rem; margin: 0; font: 500 .74rem/1.3 var(--mono); letter-spacing: .14em; text-transform: uppercase; color: var(--gold); }
.pr-co a { color: var(--gold); text-decoration: none; }
.pr-co img { width: 22px; height: 22px; object-fit: contain; }
.pr-uc { margin-left: .4rem; padding: .18rem .5rem; border: 1px solid var(--rule); font: 500 .62rem/1.3 var(--mono); letter-spacing: .1em; color: var(--bone-faint); }
.pr-status { display: flex; align-items: center; gap: .55rem; margin: 1.2rem 0 0; font: 400 .8rem/1.4 var(--mono); color: var(--bone-dim); }
.pr-dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; background: var(--bone-faint); flex: none; }
.pr-dot.live, .pr-dot.active { background: var(--ok); box-shadow: 0 0 0 3px color-mix(in srgb, var(--ok) 22%, transparent); }
.pr-dot.run { background: var(--review); }
.pr-hero .cta-row { margin-top: 1.8rem; }
.pr-soon { cursor: default; opacity: .7; }
.pr-kpis { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); margin: clamp(32px, 4vw, 48px) 0 0; border-top: 1px solid var(--rule); }
.pr-kpis > div { padding: 1.3rem 1.3rem 0 0; margin-right: 1.3rem; border-right: 1px solid var(--rule); }
.pr-kpis > div:last-child { border-right: 0; margin-right: 0; }
.pr-kpis dt { font: 300 clamp(1.9rem, 3vw, 2.6rem)/1 var(--sans); letter-spacing: -.035em; font-variant-numeric: tabular-nums; }
.pr-kpis dt a { color: var(--bone); text-decoration: none; border-bottom: 1px solid transparent; }
.pr-kpis dt a:hover { border-bottom-color: var(--gold); }
.pr-kpis dd { margin: .7rem 0 0; font-size: .86rem; line-height: 1.45; color: var(--bone-dim); }
.pr-sec { padding: clamp(32px, 4vw, 52px) 0; border-bottom: 1px solid var(--rule-soft); }
.pr-last { border-bottom: 0; padding-bottom: clamp(56px, 7vw, 96px); }
.pr-grid { display: grid; grid-template-columns: minmax(0, 15rem) minmax(0, 1fr); gap: 2rem; }
.pr-grid h2 { margin: 0; font: 500 .74rem/1.4 var(--mono); letter-spacing: .14em; text-transform: uppercase; color: var(--gold); }
.pr-grid p { max-width: 52rem; margin: 0 0 1rem; color: var(--bone-dim); line-height: 1.6; }
.pr-grid p:last-child { margin-bottom: 0; }
.pr-grid a, .pr-points a { color: var(--bone); text-decoration-color: var(--gold); text-underline-offset: 3px; }
.pr-grid b { color: var(--bone); font-weight: 500; }
.pr-grid code { font-size: .86em; color: var(--bone); }
.pr-try { display: flex; flex-wrap: wrap; align-items: baseline; gap: .4rem 1rem; padding-top: .4rem; }
.pr-try a { font-weight: 500; }
.pr-try span { font: 400 .74rem/1.5 var(--mono); color: var(--bone-faint); }
.pr-table { overflow-x: auto; border: 1px solid var(--rule); background: var(--ink); max-width: 56rem; }
.pr-table table { width: 100%; min-width: 620px; border-collapse: collapse; font-size: .88rem; }
.pr-table th { text-align: left; padding: .7rem .9rem; font: 500 .6rem/1.35 var(--mono); letter-spacing: .14em; text-transform: uppercase; color: var(--bone-faint); border-bottom: 1px solid var(--rule); background: var(--ink-2); }
.pr-table td { padding: .7rem .9rem; border-bottom: 1px solid var(--rule-soft); color: var(--bone-dim); }
.pr-table tr:last-child td { border-bottom: 0; }
.pr-table td.num { font-variant-numeric: tabular-nums; white-space: nowrap; }
.pr-points { margin: 0; padding: 0; list-style: none; max-width: 52rem; border-top: 1px solid var(--rule); }
.pr-points li { padding: .85rem 0; border-bottom: 1px solid var(--rule); color: var(--bone-dim); line-height: 1.55; }
.pr-points b { color: var(--bone); font-weight: 500; }
.pr-caveats li { color: var(--bone-faint); }
.pr-src { margin-top: .9rem !important; font: 400 .72rem/1.6 var(--mono); color: var(--bone-faint) !important; }
.pr-links { margin: 0; padding: 0; list-style: none; max-width: 52rem; border-top: 1px solid var(--rule); }
.pr-links li { display: flex; flex-wrap: wrap; justify-content: space-between; gap: .3rem 1rem; padding: .8rem 0; border-bottom: 1px solid var(--rule); }
.pr-links li span { font: 400 .74rem/1.5 var(--mono); color: var(--bone-faint); }
.pr-comm { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1rem; margin: 0 0 1.2rem; max-width: 52rem; }
.pr-comm > div { padding: 1rem 1.1rem; border: 1px solid var(--rule); background: var(--ink-2); }
.pr-comm dt { font: 500 .62rem/1.3 var(--mono); letter-spacing: .14em; text-transform: uppercase; color: var(--bone-faint); }
.pr-comm dd { margin: .5rem 0 0; color: var(--bone); font-size: .94rem; line-height: 1.45; }
.pr-group { margin: 0 0 clamp(36px, 5vw, 56px); }
.pr-group h2 { margin: 0 0 1rem; font: 500 .8rem/1.3 var(--mono); letter-spacing: .14em; text-transform: uppercase; }
.pr-group h2 a { display: inline-flex; align-items: center; gap: .6rem; color: var(--bone); text-decoration: none; }
.pr-group h2 img { width: 22px; height: 22px; object-fit: contain; }
.pr-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr)); gap: 1rem; }
.pr-card { position: relative; overflow: hidden; display: flex; flex-direction: column; gap: .7rem; padding: 1.3rem 1.4rem 1.2rem; border: 1px solid var(--rule); background: color-mix(in srgb, var(--ink-2) 88%, transparent); color: var(--bone); text-decoration: none; transition: border-color .2s, transform .25s cubic-bezier(.2,.8,.2,1), box-shadow .25s; }
.pr-card::before { content: ""; position: absolute; inset: 0; pointer-events: none; opacity: 0; transition: opacity .3s; background: radial-gradient(420px circle at var(--mx, 50%) var(--my, 0%), color-mix(in srgb, var(--gold) 13%, transparent), transparent 60%); }
.pr-card > * { position: relative; }
.pr-card:hover, .pr-card:focus-visible { border-color: var(--gold); transform: translate3d(0, -3px, 0); box-shadow: 0 18px 30px -24px var(--shadow); }
.pr-card:hover::before, .pr-card:focus-visible::before { opacity: 1; }
.pr-card:hover .pr-dot.live, .pr-card:hover .pr-dot.active { animation: pr-pulse 1.4s ease-out infinite; }
.pr-card-co { display: flex; align-items: center; gap: .5rem; font: 500 .64rem/1.3 var(--mono); letter-spacing: .14em; text-transform: uppercase; color: var(--gold); }
.pr-card-co img { width: 18px; height: 18px; object-fit: contain; }
.pr-card-name { font: 400 1.4rem/1.15 var(--sans); letter-spacing: -.02em; }
.pr-card-tag { font-size: .9rem; line-height: 1.5; color: var(--bone-dim); flex: 1; }
.pr-card-foot { display: flex; align-items: center; flex-wrap: wrap; gap: .5rem; padding-top: .7rem; border-top: 1px solid var(--rule-soft); font: 400 .7rem/1.4 var(--mono); color: var(--bone-faint); }
.pr-card-foot .pr-uc { margin-left: auto; }
.pr-card-st { display: flex; align-items: baseline; gap: .5rem; flex: 1 1 14rem; min-width: 0; }
.pr-card-st .pr-dot { position: relative; top: -1px; }
.pr-chips { display: flex; flex-wrap: wrap; gap: .5rem; margin: 0 0 1.6rem; }
.pr-chip { display: inline-flex; align-items: center; gap: .45rem; padding: .5rem .8rem; border: 1px solid var(--rule); background: transparent; color: var(--bone-dim); font: 500 .68rem/1 var(--mono); letter-spacing: .1em; text-transform: uppercase; cursor: pointer; transition: border-color .2s, color .2s, background .2s; }
.pr-chip img { width: 16px; height: 16px; object-fit: contain; }
.pr-chip span { color: var(--bone-faint); }
.pr-chip:hover { border-color: var(--bone-faint); color: var(--bone); }
.pr-chip[aria-pressed="true"] { border-color: var(--gold); color: var(--bone); background: var(--ink-2); }
.pr-cards-all { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.pr-card[hidden] { display: none; }
.pr-pager { display: flex; flex-wrap: wrap; align-items: center; gap: .4rem; margin-top: 1.6rem; }
.pr-pager[hidden] { display: none; }
.pr-pager button { min-width: 2.4rem; padding: .55rem .7rem; border: 1px solid var(--rule); background: transparent; color: var(--bone-dim); font: 500 .74rem/1 var(--mono); cursor: pointer; transition: border-color .2s, color .2s; }
.pr-pager button:hover:not([disabled]) { border-color: var(--bone-faint); color: var(--bone); }
.pr-pager button[aria-current="page"] { border-color: var(--gold); color: var(--bone); background: var(--ink-2); }
.pr-pager button[disabled] { opacity: .35; cursor: default; }
.pr-pager-n { margin-left: .6rem; font: 400 .72rem/1 var(--mono); color: var(--bone-faint); }
@media (max-width: 1080px) { .pr-cards-all { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 640px) { .pr-cards-all { grid-template-columns: minmax(0, 1fr); } }
img.tone-dark { filter: invert(1) brightness(1.5); }
html[data-theme="light"] img.tone-dark { filter: none; }
html[data-theme="light"] img.tone-light { filter: invert(1); }
img.wide { width: auto !important; object-fit: contain; }
.pr-chip img.wide { height: 11px; }
.pr-card-co img.wide { height: 12px; }
.pr-co img.wide { height: 15px; }
.pr-co a { display: inline-flex; align-items: center; gap: .6rem; }
/* Motion, in the landing page's idiom (landing-motion.css). Hidden-before-reveal
   states apply only under html.js-reveal, which products.js sets when the
   visitor allows motion. */
.pr-table, .pr-comm > div { background: color-mix(in srgb, var(--ink-2) 90%, transparent); }
.pr-hero, .pr-sec { background: transparent; }
@keyframes pr-pulse { 0% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--ok) 55%, transparent); } 100% { box-shadow: 0 0 0 9px transparent; } }
.pr-hero .pr-dot.live, .pr-hero .pr-dot.active { animation: pr-pulse 1.8s ease-out infinite; }
.pr-grid h2 { position: relative; align-self: start; padding-bottom: .8rem; }
.pr-grid h2::after { content: ""; position: absolute; left: 0; bottom: 0; width: 40px; height: 1px; background: var(--gold); transform-origin: left; }
.pr-links li, .pr-points li { transition: padding-left .25s cubic-bezier(.2,.8,.2,1), border-color .25s; }
.pr-links li:hover { padding-left: .5rem; border-bottom-color: var(--gold); }
.pr-kpis dt a { transition: color .2s, border-color .2s; }
.pr-kpis dt a:hover { color: var(--gold); }
.js-reveal .pr-crumbs { clip-path: inset(0 100% 0 0); }
.js-reveal .pr-crumbs.in { clip-path: inset(0 0 0 0); transition: clip-path .6s steps(24, end); }
.js-reveal .rw { display: inline-block; overflow: hidden; vertical-align: top; padding-bottom: .14em; margin-bottom: -.14em; }
.js-reveal .rw > span { display: inline-block; transform: translate3d(0, 105%, 0); }
.js-reveal .in .rw > span { transform: none; transition: transform .8s cubic-bezier(.16,.84,.24,1) calc(var(--w, 0) * 45ms); }
.js-reveal .pr-hero .pr-co, .js-reveal .pr-hero .lede, .js-reveal .pr-hero .pr-status, .js-reveal .pr-hero .cta-row { opacity: 0; transform: translate3d(0, 10px, 0); }
.js-reveal .pr-hero.in .pr-co { opacity: 1; transform: none; transition: opacity .6s ease, transform .6s ease; }
.js-reveal .pr-hero.in .lede { opacity: 1; transform: none; transition: opacity .7s ease .3s, transform .7s ease .3s; }
.js-reveal .pr-hero.in .pr-status { opacity: 1; transform: none; transition: opacity .7s ease .42s, transform .7s ease .42s; }
.js-reveal .pr-hero.in .cta-row { opacity: 1; transform: none; transition: opacity .7s ease .52s, transform .7s ease .52s; }
.js-reveal .pr-kpis { border-top-color: transparent; background: linear-gradient(var(--rule), var(--rule)) top left / 0 1px no-repeat; }
.js-reveal .pr-kpis.in { background-size: 100% 1px; transition: background-size 1s cubic-bezier(.2,.8,.2,1) .4s; }
.js-reveal .pr-kpis > div { opacity: 0; transform: translate3d(0, 14px, 0); }
.js-reveal .pr-kpis.in > div { opacity: 1; transform: none; transition: opacity .6s ease calc(.55s + var(--i, 0) * 90ms), transform .7s cubic-bezier(.2,.8,.2,1) calc(.55s + var(--i, 0) * 90ms); }
.js-reveal .pr-grid h2 { clip-path: inset(0 100% 0 0); }
.js-reveal .pr-grid h2::after { transform: scaleX(0); }
.js-reveal .pr-grid.in h2 { clip-path: inset(0 0 0 0); transition: clip-path .6s steps(18, end); }
.js-reveal .pr-grid.in h2::after { transform: scaleX(1); transition: transform .6s cubic-bezier(.2,.8,.2,1) .5s; }
.js-reveal .pr-grid > :not(h2) { opacity: 0; transform: translate3d(0, 14px, 0); }
.js-reveal .pr-grid.in > :not(h2) { opacity: 1; transform: none; transition: opacity .7s ease .2s, transform .7s cubic-bezier(.2,.8,.2,1) .2s; }
.js-reveal .pr-grid .pr-links > li, .js-reveal .pr-grid .pr-points > li { opacity: 0; transform: translate3d(-8px, 0, 0); }
.js-reveal .pr-grid.in .pr-links > li, .js-reveal .pr-grid.in .pr-points > li { opacity: 1; transform: none; transition: opacity .5s ease calc(.3s + var(--i, 0) * 60ms), transform .6s cubic-bezier(.2,.8,.2,1) calc(.3s + var(--i, 0) * 60ms), padding-left .25s, border-color .25s; }
.js-reveal .pr-chips > * { opacity: 0; transform: translate3d(0, 8px, 0); }
.js-reveal .pr-chips.in > * { opacity: 1; transform: none; transition: opacity .45s ease calc(var(--i, 0) * 35ms), transform .5s cubic-bezier(.2,.8,.2,1) calc(var(--i, 0) * 35ms), border-color .2s, color .2s, background .2s; }
.js-reveal .pr-card { opacity: 0; transform: translate3d(0, 18px, 0); }
.js-reveal .pr-card.in { opacity: 1; transform: none; transition: opacity .6s ease calc(var(--i, 0) * 70ms), transform .7s cubic-bezier(.2,.8,.2,1) calc(var(--i, 0) * 70ms), border-color .2s, box-shadow .25s; }
.js-reveal .pr-card.in:hover, .js-reveal .pr-card.in:focus-visible { transform: translate3d(0, -3px, 0); transition: transform .25s cubic-bezier(.2,.8,.2,1), border-color .2s, box-shadow .25s; }
/* Walkthroughs */
.pr-sub { margin: 0 0 1.4rem; font: 500 .74rem/1.3 var(--mono); letter-spacing: .14em; text-transform: uppercase; color: var(--bone-faint); }
.pr-film { scroll-margin-top: 80px; }
.pr-film-head { display: grid; grid-template-columns: minmax(0, 1fr); gap: .7rem; max-width: 56rem; margin-bottom: 1.6rem; }
.pr-film-head h2 { margin: 0; font-weight: 300; font-size: clamp(1.7rem, 3.2vw, 2.6rem); line-height: 1.05; letter-spacing: -.03em; }
.pr-film-head p { margin: 0; color: var(--bone-dim); }
.pr-film-k { display: flex; align-items: center; gap: .6rem; font: 500 .7rem/1.3 var(--mono) !important; letter-spacing: .14em; text-transform: uppercase; color: var(--gold) !important; }
.pr-film-rec { width: 8px; height: 8px; border-radius: 50%; background: var(--gold); animation: pr-pulse 1.8s ease-out infinite; }
.pr-film-frame { position: relative; aspect-ratio: 16 / 9; border: 1px solid var(--rule); background: #000; overflow: hidden; box-shadow: 0 30px 80px -40px rgba(0,0,0,.8); }
.pr-film-frame::before, .pr-film-frame::after { content: ""; position: absolute; z-index: 2; width: 22px; height: 22px; pointer-events: none; border-color: var(--gold); border-style: solid; opacity: .8; transition: opacity .3s; }
.pr-film-frame::before { left: 10px; top: 10px; border-width: 1px 0 0 1px; }
.pr-film-frame::after { right: 10px; bottom: 10px; border-width: 0 1px 1px 0; }
.pr-film-frame.playing::before, .pr-film-frame.playing::after { opacity: 0; }
.pr-film-frame.cue { border-color: var(--gold); }
.pr-film-frame video { position: absolute; inset: 0; width: 100%; height: 100%; background: #000; }
.pr-film-play[hidden] { display: none; }
.pr-film-play { position: absolute; inset: 0; z-index: 1; display: block; width: 100%; height: 100%; padding: 0; border: 0; background: #000; cursor: pointer; }
.pr-film-play img, .pr-film-tile-img img { width: 100%; height: 100%; object-fit: cover; display: block; transition: opacity .3s, transform .8s cubic-bezier(.2,.8,.2,1); }
.pr-film-play img { opacity: .86; }
.pr-film-play:hover img, .pr-film-play:focus-visible img { opacity: 1; transform: scale(1.015); }
.pr-film-pill { position: absolute; right: 26px; bottom: 24px; display: inline-flex; align-items: center; gap: .7rem; padding: .7rem 1rem .7rem .8rem; background: var(--bone); color: #0b0a08; font: 500 .82rem/1 var(--sans, inherit); letter-spacing: -.005em; box-shadow: 0 0 0 0 rgba(212,175,95,.5), 0 12px 30px -12px rgba(0,0,0,.9); transition: background .2s, transform .25s cubic-bezier(.2,.8,.2,1); animation: pr-ring 2.6s ease-out infinite; }
.pr-film-tri { width: 0; height: 0; border-style: solid; border-width: 7px 0 7px 11px; border-color: transparent transparent transparent currentColor; }
.pr-film-len { padding-left: .7rem; border-left: 1px solid rgba(11,10,8,.25); font: 500 .74rem/1 var(--mono); letter-spacing: .04em; }
.pr-film-play:hover .pr-film-pill, .pr-film-play:focus-visible .pr-film-pill, .pr-film-tile:hover .pr-film-pill, .pr-film-tile:focus-visible .pr-film-pill { background: var(--gold); transform: translate3d(0, -2px, 0); }
@keyframes pr-ring { 0% { box-shadow: 0 0 0 0 rgba(212,175,95,.5), 0 12px 30px -12px rgba(0,0,0,.9); } 70%, 100% { box-shadow: 0 0 0 16px rgba(212,175,95,0), 0 12px 30px -12px rgba(0,0,0,.9); } }
.pr-film-pill-sm { right: 10px; bottom: 9px; gap: .45rem; padding: .42rem .6rem .42rem .5rem; font: 500 .68rem/1 var(--mono); animation: none; }
.pr-film-pill-sm .pr-film-tri { border-width: 5px 0 5px 8px; }
.pr-film-play:focus-visible { outline: 2px solid var(--gold); outline-offset: -2px; }
.pr-film-cap { display: flex; flex-wrap: wrap; justify-content: space-between; gap: .4rem 1.2rem; margin-top: 1rem; font: 400 .74rem/1.5 var(--mono); color: var(--bone-faint); }
.pr-film-cap a { color: var(--bone-dim); }
.pr-film-cap a:hover { color: var(--gold); }
.pr-film-cap .sep { margin: 0 .45rem; color: var(--rule); }
.pr-film-cap [aria-current] { color: var(--bone); }
.pr-films-lede { margin: -.6rem 0 1.4rem; color: var(--bone-dim); max-width: 46rem; }
.pr-films-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 1.1rem; }
.pr-film-tile { display: grid; gap: .5rem; color: inherit; text-decoration: none; }
.pr-film-tile-img { position: relative; display: block; aspect-ratio: 16 / 9; overflow: hidden; border: 1px solid var(--rule); background: #000; transition: border-color .2s; }
.pr-film-tile-img img { opacity: .8; }
.pr-film-tile:hover .pr-film-tile-img, .pr-film-tile:focus-visible .pr-film-tile-img { border-color: var(--gold); }
.pr-film-tile:hover img { opacity: 1; transform: scale(1.03); }
.pr-film-tile-t { font-size: 1rem; line-height: 1.3; }
.pr-film-tile-c { font: 400 .68rem/1.4 var(--mono); letter-spacing: .06em; color: var(--bone-faint); text-transform: uppercase; }
.js-reveal .pr-film-head { opacity: 0; transform: translate3d(0, 12px, 0); }
.js-reveal .pr-film-head.in { opacity: 1; transform: none; transition: opacity .7s ease, transform .7s cubic-bezier(.2,.8,.2,1); }
.js-reveal .pr-film-frame { opacity: 0; transform: translate3d(0, 22px, 0) scale(.985); }
.js-reveal .pr-film-frame.in { opacity: 1; transform: none; transition: opacity .8s ease .15s, transform .9s cubic-bezier(.2,.8,.2,1) .15s; }
.js-reveal .pr-film-tile { opacity: 0; transform: translate3d(0, 16px, 0); }
.js-reveal .pr-films-grid.in .pr-film-tile { opacity: 1; transform: none; transition: opacity .6s ease calc(var(--i, 0) * 70ms), transform .7s cubic-bezier(.2,.8,.2,1) calc(var(--i, 0) * 70ms); }
@media (max-width: 640px) { .pr-film-pill:not(.pr-film-pill-sm) { right: 10px; bottom: 10px; gap: .5rem; padding: .5rem .65rem .5rem .55rem; } .pr-film-word { display: none; } .pr-film-len { padding-left: 0; border-left: 0; } }
@media (prefers-reduced-motion: reduce) { .pr-film-pill, .pr-film-rec { animation: none; } }
@media (prefers-reduced-motion: reduce) { .pr-dot { animation: none !important; } .pr-card, .pr-links li { transition: none; } }
.pr-foot .foot-wrap { padding-top: 2rem; padding-bottom: 2rem; }
@media (max-width: 960px) {
  .pr-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .pr-kpis > div:nth-child(2) { border-right: 0; margin-right: 0; }
  .pr-grid { grid-template-columns: minmax(0, 1fr); gap: 1rem; }
}
@media (max-width: 560px) {
  .pr-kpis { grid-template-columns: minmax(0, 1fr); }
  .pr-kpis > div { border-right: 0; margin-right: 0; }
  .pr-comm { grid-template-columns: minmax(0, 1fr); }
}
`;

// Refuse to build a catalogue with a dead cross-link or a repeated page path.
const problems: string[] = [];
const seen = new Set<string>();
for (const p of PRODUCTS) {
  const key = `${p.company}/${p.slug}`;
  if (seen.has(key)) problems.push(`duplicate product ${key}`);
  seen.add(key);
  for (const w of p.worksWith) if (!bySlug(w.slug)) problems.push(`${key}: worksWith ${w.slug} is not a product`);
}
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}

rmSync(OUT, { recursive: true, force: true });
const write = (rel: string, html: string) => { const f = resolve(OUT, rel); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, html); };
write('products.css', CSS);
write('products.js', JS);
write('index.html', indexPage());
for (const c of COMPANIES) if (PRODUCTS.some((p) => p.company === c.id)) write(`${c.id}/index.html`, companyPage(c));
for (const p of PRODUCTS) write(`${p.company}/${p.slug}/index.html`, productPage(p));
console.log(`products: ${PRODUCTS.length} pages, ${COMPANIES.filter((c) => PRODUCTS.some((p) => p.company === c.id)).length} companies -> ${OUT}`);
