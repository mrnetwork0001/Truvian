// Records the live Truvian site (https://truvian.xyz) and the public explorers for the demo film.
//   node scripts/capture.mjs                 all clips
//   ONLY=memo,usecases node scripts/capture.mjs   just those (marks/meta are merged)
// Output: .cache/frames/<clip>/ (JPEG screencast + frames.json), .cache/marks.json (event times),
// .cache/meta.json (per clip: element rects in CSS px) and stills in public/stills/.
// scripts/encode.mjs turns the frames into public/footage/<clip>.mp4.
//
// The window is 1600x900 CSS px at device scale 2 (frames 3200x1800). Nothing here writes:
// every clip is a page view, a click that changes what is shown (desk, chip, tab), or
// "Verify signature", a read-only POST that recomputes a stored memo's hash. No run is
// started, nothing is bought and no transaction is sent.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { launch, sleep } from "./cdp.mjs";

const BASE = process.env.BASE || "https://truvian.xyz";
const ROOT = resolve(new URL("..", import.meta.url).pathname);
const FRAMES = join(ROOT, ".cache/frames");
const STILLS = join(ROOT, "public/stills");
const SCALE = 2;
const VIEW = { w: 1600, h: 900 };
const ONLY = process.env.ONLY?.split(",");
const want = (clip) => !ONLY || ONLY.includes(clip);
mkdirSync(FRAMES, { recursive: true });
mkdirSync(STILLS, { recursive: true });

const t0 = Date.now();
const log = (...a) => console.log(`+${((Date.now() - t0) / 1000).toFixed(0)}s`, ...a);
const readJson = (p) => (existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : {});
const marks = readJson(join(ROOT, ".cache/marks.json"));
const meta = readJson(join(ROOT, ".cache/meta.json"));
const mark = (k) => { marks[k] = Date.now() / 1000; log("mark", k); };
const save = () => {
  writeFileSync(join(ROOT, ".cache/marks.json"), JSON.stringify(marks, null, 1));
  writeFileSync(join(ROOT, ".cache/meta.json"), JSON.stringify(meta, null, 1));
};

// A visible pointer (headless Chrome draws none), a click ring and an eased scroll helper.
const OVERLAY = `(() => {
  window.__ease = (el, prop, to, ms) => new Promise((done) => {
    const from = el[prop]; const start = performance.now();
    const f = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
    const step = (now) => { const p = Math.min(1, (now - start) / ms); el[prop] = from + (to - from) * f(p); if (p < 1) requestAnimationFrame(step); else done(el[prop]); };
    requestAnimationFrame(step);
  });
  if (document.getElementById('__cur')) return;
  const s = document.createElement('style');
  s.textContent = 'html{scroll-behavior:auto!important}#__cur{position:fixed;left:-40px;top:-40px;width:20px;height:20px;margin:-10px 0 0 -10px;border-radius:50%;background:rgba(255,255,255,.96);box-shadow:0 0 0 2px rgba(202,165,61,.85),0 4px 16px rgba(0,0,0,.5);z-index:2147483647;pointer-events:none;opacity:0;transition:opacity .3s ease,transform .12s ease-out,left .8s cubic-bezier(.22,1,.36,1),top .8s cubic-bezier(.22,1,.36,1)}#__cur.down{transform:scale(.7)}.__ring{position:fixed;width:48px;height:48px;margin:-24px 0 0 -24px;border-radius:50%;border:2px solid rgba(227,196,111,.95);z-index:2147483646;pointer-events:none;animation:__r .6s ease-out forwards}@keyframes __r{from{transform:scale(.3);opacity:1}to{transform:scale(1.6);opacity:0}}';
  document.head.appendChild(s);
  const c = document.createElement('div'); c.id = '__cur'; document.body.appendChild(c);
})()`;

let b;
const js = (e) => b.js(e);
async function overlay() { await js(OVERLAY); }
async function glide(x, y, settle = 900) {
  await js(`(() => { const k = document.getElementById('__cur'); if (k) { k.style.opacity = '1'; k.style.left = '${x}px'; k.style.top = '${y}px'; } })()`);
  await sleep(820);
  await b.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
  await sleep(Math.max(0, settle - 820));
}
async function cursorAt(x, y) {
  await js(`(() => { const k = document.getElementById('__cur'); if (!k) return; const t = k.style.transition; k.style.transition = 'opacity .3s ease'; k.style.left = '${x}px'; k.style.top = '${y}px'; k.offsetWidth; k.style.transition = t; k.style.opacity = '1'; })()`);
}
async function cursorHide() { await js(`(() => { const k = document.getElementById('__cur'); if (k) k.style.opacity = '0'; })()`); }
async function clickAt(x, y) {
  await js(`(() => { const k = document.getElementById('__cur'); k?.classList.add('down'); const r = document.createElement('div'); r.className = '__ring'; r.style.left = '${x}px'; r.style.top = '${y}px'; document.body.appendChild(r); setTimeout(() => { k?.classList.remove('down'); r.remove(); }, 650); })()`);
  await b.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1 });
  await sleep(90);
  await b.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: 1 });
}
const centerOf = (finder) => js(`(() => { const e = ${finder}; if (!e) return null; const r = e.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`);
const rectOf = async (finder) => { const r = await b.rectOf(finder); return r ? { x: r.x, y: r.y, w: r.width, h: r.height } : null; };
/** Absolute document y of an element's top. */
const docY = (finder) => js(`(() => { const e = ${finder}; return e ? Math.round(e.getBoundingClientRect().top + scrollY) : null; })()`);
const scrollTo = (y, ms) => js(`window.__ease(document.scrollingElement, 'scrollTop', ${y}, ${ms})`);
const parkMouse = () => b.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: VIEW.w - 4, y: VIEW.h - 4 });
/** Glide to an element and click it (real mouse events). */
async function press(finder, settle = 700) {
  const p = await centerOf(finder);
  if (!p) throw new Error("press: not found " + finder.slice(0, 90));
  await glide(p.x, p.y, 1000);
  await clickAt(p.x, p.y);
  await sleep(settle);
  return p;
}
/** Types text into the focused field, a key at a time, like a person. */
async function typeText(text, cps = 16) {
  for (const ch of text) {
    await b.send("Input.insertText", { text: ch });
    await sleep(1000 / cps + Math.random() * 30);
  }
}
const byText = (sel, text) => `[...document.querySelectorAll(${JSON.stringify(sel)})].find((e) => e.textContent.trim().replace(/\\s+/g, ' ').startsWith(${JSON.stringify(text)}))`;
const byAria = (sel, label) => `[...document.querySelectorAll(${JSON.stringify(sel)})].find((e) => (e.getAttribute('aria-label') || '').startsWith(${JSON.stringify(label)}))`;
const heading = (text) => byText("h1,h2,h3", text);
async function waitFor(cond, ms = 30000, what = cond) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await js(`!!(${cond})`).catch(() => false)) return true; await sleep(400); }
  throw new Error("timed out waiting for " + String(what).slice(0, 120));
}

let stopRec = null;
async function rec(name) {
  const dir = join(FRAMES, name);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  stopRec = await b.screencast(dir);
  if (meta[name]) meta[name].rects = {};
  mark(`${name}:start`);
}
async function endRec(name) {
  if (!stopRec) return;
  mark(`${name}:end`);
  const frames = await stopRec();
  stopRec = null;
  const span = frames.length > 1 ? frames[frames.length - 1].t - frames[0].t : 0;
  log(`${name}: ${frames.length} frames over ${span.toFixed(1)}s (${(frames.length / Math.max(span, 0.001)).toFixed(1)} fps)`);
}
function setMeta(clip, data) {
  const prev = meta[clip] || {};
  meta[clip] = { deviceScale: SCALE, viewport: VIEW, ...prev, ...data, rects: { ...(prev.rects || {}), ...(data.rects || {}) } };
}
async function still(name, finder) { await b.shot(join(STILLS, `${name}.png`), finder); log("still", name); }

/** Opens a route, waits for it to settle, adds the pointer. */
async function open(url, { settle = 5000 } = {}) {
  await b.goto(url.startsWith("http") ? url : BASE + url, settle);
  await overlay();
  await parkMouse();
}

const secTop = (id) => docY(`document.getElementById(${JSON.stringify(id)})`);
const dismiss = async (...labels) => { for (const l of labels) await js(`(() => { const e = [...document.querySelectorAll('button,a')].find((x) => x.textContent.trim() === ${JSON.stringify(l)}); if (e) e.click(); })()`).catch(() => {}); };

// ---------------------------------------------------------------- clips
const CLIPS = {};

/** The landing: the hero, its decision memo with the REJECT stamp, then the live counters and the ledger. */
CLIPS.hero = async () => {
  await open("/", { settle: 6000 });
  setMeta("hero", { url: "truvian.xyz", rects: { title: await rectOf(`document.getElementById('hero-title')`), memo: await rectOf(`document.getElementById('memo')`) } });
  await rec("hero");
  await sleep(5500);
  mark("hero.scroll");
  await scrollTo(560, 2600);
  await sleep(800);
  setMeta("hero", { rects: { stats: await rectOf(`document.getElementById('stats')`), ledger: await rectOf(`document.getElementById('ledger')`) } });
  await sleep(4000);
  await endRec("hero");
  await still("hero");
};

/** The desks: the switcher, then settlement assurance, decision investigation and agent work verification. */
CLIPS.desks = async () => {
  await open("/", { settle: 5000 });
  const y = await secTop("desks");
  await js(`scrollTo(0, ${y - 20})`);
  await sleep(1500);
  setMeta("desks", { url: "truvian.xyz/#desks", rects: { list: await rectOf(`document.querySelector('.dsw-list')`), panel: await rectOf(`document.querySelector('.dsw-panel')`) } });
  await rec("desks");
  await sleep(1500);
  for (const [k, name] of [["preflight", "Token preflight"], ["listing", "Listing review"], ["holdings", "Holdings proof"], ["settlement", "Settlement assurance"]]) {
    mark(`desks.${k}`);
    await press(byText(".dsw-item", (await js(`[...document.querySelectorAll('.dsw-item')].map((b) => b.textContent.trim()).find((t) => t.includes(${JSON.stringify(name)}))`)) || name), 300);
    await sleep(1500);
  }
  await sleep(1500);
  await endRec("desks");
};

/** The Garantex payment memo: REJECT, the findings, the bought answers, then Verify signature (read-only). */
CLIPS.memo = async () => {
  await open("/preflight?m=Py5ehwTL", { settle: 6000 });
  await waitFor(`document.getElementById('findings') && document.getElementById('findings').children.length > 0`);
  const top = await docY(`document.getElementById('findings').closest('section') || document.getElementById('findings')`);
  setMeta("memo", { url: "truvian.xyz/preflight?m=Py5ehwTL" });
  await rec("memo");
  await sleep(2500);
  mark("memo.findings");
  const verdictY = await docY(`document.querySelector('.verdict, .decision, #decision, .stamp')`);
  await scrollTo(Math.max(0, (verdictY ?? top) - 140), 2200);
  await sleep(1200);
  setMeta("memo", { rects: { verdict: await rectOf(`document.querySelector('.verdict, .decision, #decision, .stamp')`), findings: await rectOf(`document.getElementById('findings')`) } });
  await sleep(2500);
  const btn = byText("button", "Verify signature");
  const by = await docY(btn);
  await scrollTo(Math.max(0, by - 520), 2200);
  await sleep(800);
  mark("memo.verify");
  await press(btn, 300);
  await waitFor(`/valid: sha256/.test(document.body.innerText)`, 20000);
  mark("memo.valid");
  setMeta("memo", { rects: { sig: await rectOf(`(${btn}).closest('section, .card, div')`) } });
  await sleep(3500);
  await endRec("memo");
  await still("memo");
};

/** Evidence: the signed decisions on the landing, then how a decision is made. */
CLIPS.evidence = async () => {
  await open("/", { settle: 5000 });
  const y = await secTop("evidence");
  await js(`scrollTo(0, ${y - 30})`);
  await sleep(1800);
  setMeta("evidence", { url: "truvian.xyz/#evidence" });
  await rec("evidence");
  await sleep(2500);
  mark("evidence.scroll");
  await scrollTo(y + 380, 3500);
  await sleep(2500);
  const h = await secTop("how");
  mark("evidence.how");
  await scrollTo(h - 30, 2800);
  await sleep(4000);
  setMeta("evidence", { rects: { how: await rectOf(`document.getElementById('how')`) } });
  await endRec("evidence");
};

/** Three tracks: miners, evaluators, apps. */
CLIPS.tracks = async () => {
  await open("/", { settle: 5000 });
  const y = await secTop("tracks");
  await js(`scrollTo(0, ${y - 30})`);
  await sleep(2000);
  setMeta("tracks", { url: "truvian.xyz/#tracks" });
  await rec("tracks");
  await sleep(2500);
  await scrollTo(y + 260, 3000);
  setMeta("tracks", { rects: { grid: await rectOf(`document.querySelector('#tracks .wrap')`) } });
  await sleep(4500);
  await endRec("tracks");
  await still("tracks");
};

/** Sponsor use cases: the chips (NVIDIA, Tencent, Statseeker, ByteDance), one row's details. */
CLIPS.usecases = async () => {
  await open("/", { settle: 5000 });
  const y = await secTop("usecases");
  await js(`scrollTo(0, ${y + 150})`);
  await sleep(1800);
  setMeta("usecases", { url: "truvian.xyz/#usecases", rects: { chips: await rectOf(`document.querySelector('.uc-chips')`), list: await rectOf(`document.querySelector('.uc-list')`) } });
  await rec("usecases");
  await sleep(2000);
  for (const k of ["nvidia", "tencent", "statseeker", "bytedance", "all"]) {
    mark(`usecases.${k}`);
    await press(`document.querySelector('.uc-chip[data-k="${k}"]')`, 300);
    await sleep(1700);
  }
  await endRec("usecases");
};

/** The roadmap tabs: now, then mainnet launch. */
CLIPS.roadmap = async () => {
  await open("/", { settle: 5000 });
  const y = await secTop("roadmap");
  await js(`scrollTo(0, ${y + 240})`);
  await sleep(1800);
  setMeta("roadmap", { url: "truvian.xyz/#roadmap", rects: { fig: await rectOf(`document.querySelector('.rt')`) } });
  await rec("roadmap");
  await sleep(2000);
  mark("roadmap.launch");
  await press(`document.getElementById('rt-t2')`, 300);
  await sleep(3000);
  mark("roadmap.after");
  await press(`document.getElementById('rt-t3')`, 300);
  await sleep(2500);
  await endRec("roadmap");
};

/** Explorer pages for the key transactions. */
const scan = (clip, url, hold = 6000) => async () => {
  await open(url, { settle: 9000 });
  await dismiss("Got it!", "ACCEPT", "Accept", "Accept all");
  await sleep(800);
  setMeta(clip, { url: url.replace(/^https:\/\//, "") });
  await rec(clip);
  await sleep(1500);
  await scrollTo(120, 2000);
  await sleep(hold);
  await endRec(clip);
  await still(clip);
};
CLIPS.scan_refund = scan("scan_refund", "https://basescan.org/tx/0x2d34a514f27055d7af18805d8f3d5f138929eb1c2f5553e84eb14272a7b45435");
CLIPS.scan_acceptor = scan("scan_acceptor", "https://sepolia.basescan.org/tx/0x686539051f101d6b60b729a57a7561961df8324d2b453096c4a2063e57ba5455");
CLIPS.sol_release = scan("sol_release", "https://explorer.solana.com/tx/382vFshku8AJtsnPWiPHVbsmDu3DRqKqM9LMzVyGSuQXDsBTRHQ38PCgwfHixRhLw5o2H6Tj6fLipWcFwyF3Ukkg?cluster=devnet");
CLIPS.scan_reg = scan("scan_reg", "https://sepolia.etherscan.io/tx/0x7e02f5d10cca12755f828b83e78c311b46e7b2027447876395e0ec49d02ca4b9");
CLIPS.champ = async () => {
  await open("https://anjoman.ai/dashboard/explore/wasm/312", { settle: 9000 });
  setMeta("champ", { url: "anjoman.ai/dashboard/explore/wasm/312" });
  await rec("champ");
  await sleep(4000);
  await open("https://anjoman.ai/dashboard/explore/wasm/316", { settle: 6000 });
  mark("champ.316");
  await sleep(4000);
  await endRec("champ");
  await still("champ");
};

// ---------------------------------------------------------------- run
const order = Object.keys(CLIPS).filter(want);
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
b = await launch({ width: VIEW.w, height: VIEW.h, extraArgs: [`--force-device-scale-factor=${SCALE}`, "--disable-blink-features=AutomationControlled", `--user-agent=${UA}`] });
await b.send("Network.enable");
await b.send("Network.setUserAgentOverride", { userAgent: UA, platform: "MacIntel" });
await b.send("Page.addScriptToEvaluateOnNewDocument", { source: "Object.defineProperty(navigator, 'webdriver', { get: () => undefined })" });
await b.send("Emulation.setDeviceMetricsOverride", { width: VIEW.w, height: VIEW.h, deviceScaleFactor: SCALE, mobile: false });
const hardStop = setTimeout(() => { log("HARD TIMEOUT"); b.close(); process.exit(2); }, 1_800_000);
try {
  for (const name of order) {
    log("clip", name);
    try { await CLIPS[name](); } catch (e) { log(`CLIP ${name} FAILED`, e.message); if (stopRec) await endRec(name); }
    save();
  }
} finally {
  save();
  if (b.consoleLines.length) log("console:", b.consoleLines.slice(0, 12).join("\n"));
  clearTimeout(hardStop);
  b.close();
}
