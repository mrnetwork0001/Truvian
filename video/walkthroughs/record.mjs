// Records one walkthrough from a storyboard: a real browser driven through live
// pages, records and live runs, with one caption line per shot (black and
// off-white, sentence case). Output: out/<name>.mp4, 3840x2160 H.264 (UHD=0 for
// 1920x1080). The page is laid out at 1920x1080 and drawn at twice the pixel
// density, so 4K is real detail, not an upscale: frames come straight from
// Chromium's screencast (JPEG q95), not Playwright's 1 Mbps VP8 recorder.
//   node record.mjs boards/<name>.json
// Narration: a shot's "vo" is spoken with its caption, and an action's "vo" with
// the caption that action sets (ElevenLabs, voice.mjs). A new caption waits for
// the line before it to finish, so the picture never runs ahead of the voice.
// Effects: each shot fades in from black once its page has settled; {"mark":"text"}
// draws a thin box round the figure being spoken about and pushes in slowly; a
// click moves a visible cursor first. Score: one quiet bed under the voice
// (NO_SCORE=1 to leave it out).
import { chromium } from 'playwright-core';
import { spawn, execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { readFileSync, mkdirSync, existsSync, renameSync, rmSync } from 'node:fs';
import { resolve, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { line as voLine, score as voScore, loudnorm } from './voice.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');
const board = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const name = basename(process.argv[2], '.json');
const W = 1920, H = 1080;
const SCALE = process.env.UHD === '0' ? 1 : 2, VW = W * SCALE, VH = H * SCALE, FPS = 30;
const CHROME = process.env.CHROME_PATH ?? `${process.env.HOME}/Library/Caches/ms-playwright/chromium-1243/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing`;

// Secret values from .env never reach the screen
const secrets = [];
for (const f of [`${ROOT}/.env`]) {
  if (!existsSync(f)) continue;
  for (const line of readFileSync(f, 'utf8').split('\n')) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && /KEY|SECRET|TOKEN|PASSWORD|MNEMONIC/.test(m[1])) { const v = m[2].trim().replace(/^["']|["']$/g, ''); if (v.length >= 12) secrets.push(v); }
  }
}
const redact = (s) => { for (const v of secrets) s = s.split(v).join('••••••••'); return s.replace(/(private[_ ]?key|secret|api[_ ]?key)\s*[:=]\s*\S+/gi, '$1: ••••••••'); };

const BG = '#0b0b0b', FG = '#f1efe9', DIM = '#8a877f';
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const font = `-apple-system, 'SF Pro Text', 'Helvetica Neue', Inter, Arial, sans-serif`;

// Local server: title cards, the logo and the live terminal
const terms = new Map();
const server = createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/logo.png') { res.writeHead(200, { 'content-type': 'image/png' }); return res.end(readFileSync(`${ROOT}/src/shield/public/brand/truvian-header.png`)); }
  if (u.pathname === '/card') {
    const t = u.searchParams.get('t') ?? '', sub = u.searchParams.get('s') ?? '', logo = u.searchParams.get('logo') === '1';
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    return res.end(`<!doctype html><html><body style="margin:0;background:${BG};color:${FG};font-family:${font};height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:34px">${logo ? `<img src="/logo.png" style="height:64px">` : ''}<div style="font-size:58px;letter-spacing:-.01em;max-width:1500px;text-align:center;line-height:1.2">${esc(t)}</div>${sub ? `<div style="font-size:28px;color:${DIM};max-width:1400px;text-align:center">${esc(sub)}</div>` : ''}</body></html>`);
  }
  if (u.pathname.startsWith('/term/')) {
    const id = u.pathname.slice(6), t = terms.get(id);
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    return res.end(`<!doctype html><html><body style="margin:0;background:${BG};color:${FG};font:22px/1.45 Menlo,'SF Mono',monospace;height:100vh;overflow:hidden"><div style="padding:28px 44px 0;color:${DIM}">$ ${esc(t.show ?? t.cmd)}</div><pre id="o" style="margin:0;padding:10px 44px 140px;white-space:pre-wrap;word-break:break-all;height:calc(100vh - 80px);overflow:hidden"></pre><script>const o=document.getElementById('o');const es=new EventSource('/stream/${id}');es.onmessage=e=>{o.textContent+=JSON.parse(e.data);o.scrollTop=o.scrollHeight};es.addEventListener('end',()=>{es.close();document.title='done'});</script></body></html>`);
  }
  if (u.pathname.startsWith('/stream/')) {
    const t = terms.get(u.pathname.slice(8));
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
    const p = spawn(t.cmd, { shell: true, cwd: resolve(ROOT, t.cwd ?? '.'), env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1', ...(t.env ?? {}) } });
    const send = (b) => res.write(`data: ${JSON.stringify(redact(b.toString()).replace(/\x1b\[[0-9;]*m/g, ''))}\n\n`);
    p.stdout.on('data', send); p.stderr.on('data', (b) => { if (t.stderr !== false) send(b); });
    const kill = setTimeout(() => p.kill('SIGTERM'), (t.maxSecs ?? 90) * 1000);
    p.on('close', () => { clearTimeout(kill); res.write('event: end\ndata: 1\n\n'); res.end(); });
    req.on('close', () => p.kill('SIGTERM'));
    return;
  }
  res.writeHead(404); res.end();
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const LOCAL = `http://127.0.0.1:${server.address().port}`;

// Narration first, so recording never waits on the network for a line.
const vo = new Map();
for (const s of board.shots) for (const t of [s.vo, ...(s.actions ?? []).map((a) => a.vo)]) {
  if (!t || vo.has(t)) continue;
  const r = await voLine(t); vo.set(t, r);
  console.log(`[${name}] vo ${r.cached ? 'cached' : 'new'} ${r.dur.toFixed(1)}s  ${t.slice(0, 70)}`);
}
const scoreFile = vo.size && !process.env.NO_SCORE ? await voScore() : null;

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const tmp = resolve(HERE, `out/.tmp-${name}`);
rmSync(tmp, { recursive: true, force: true }); mkdirSync(tmp, { recursive: true });
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: SCALE, colorScheme: 'light' });
// A black veil over every new document until it has settled, then it fades.
await ctx.addInitScript(({ BG }) => {
  // The init script can run before <html> exists (GitHub pages showed unveiled
  // for a second or two): wait for it rather than fail silently.
  const add = () => {
    if (!document.documentElement) return void setTimeout(add, 0);
    if (document.getElementById('__veil')) return;
    const v = document.createElement('div'); v.id = '__veil';
    v.style.cssText = `position:fixed;inset:0;background:${BG};z-index:2147483646;opacity:1;transition:opacity .45s ease;pointer-events:none`;
    document.documentElement.appendChild(v);
  };
  add();
}, { BG });
const page = await ctx.newPage();

// Capture: every screencast frame at full device resolution, laid on a constant
// 30 fps timeline (a frame is repeated until the next one arrives), encoded on
// the fly by the hardware encoder at high quality; the final encode is x264.
const capFile = resolve(tmp, 'capture.mp4');
const cap = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', 'pipe:0',
  '-vf', `scale=${VW}:${VH}:flags=lanczos,format=yuv420p`, '-c:v', 'h264_videotoolbox', '-q:v', '80', '-allow_sw', '1', capFile], { stdio: ['pipe', 'inherit', 'inherit'] });
const capDone = new Promise((r) => cap.on('close', r));
let lastFrame = execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', `color=c=${BG.replace('#', '0x')}:s=${VW}x${VH}`, '-frames:v', '1', '-f', 'image2', '-c:v', 'mjpeg', '-q:v', '2', 'pipe:1']);
let framesOut = 0;
const cdp = await ctx.newCDPSession(page);
const T0 = Date.now();
const fillTo = (tms) => { const n = Math.floor(((tms - T0) * FPS) / 1000); while (framesOut < n) { cap.stdin.write(lastFrame); framesOut++; } };
cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
  cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  const ts = metadata?.timestamp ? metadata.timestamp * 1000 : Date.now();
  fillTo(Math.abs(ts - Date.now()) < 2000 ? ts : Date.now());
  lastFrame = Buffer.from(data, 'base64');
});
await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 95, maxWidth: VW, maxHeight: VH, everyNthFrame: 1 });
const spoken = []; // { t (ms from video start), file }
let voEnd = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function caption(text, zoom) {
  await page.evaluate(({ text, zoom, BG, FG, font }) => {
    if (zoom && zoom !== 1) document.documentElement.style.zoom = String(zoom);
    document.getElementById('__cap')?.remove();
    if (!text) return;
    const d = document.createElement('div'); d.id = '__cap';
    d.style.cssText = `position:fixed;left:0;right:0;bottom:0;z-index:2147483647;background:${BG};color:${FG};font:400 31px/1.3 ${font};padding:24px 56px 28px;letter-spacing:-.005em;zoom:${zoom ? 1 / zoom : 1}`;
    d.textContent = text; document.documentElement.appendChild(d);
  }, { text, zoom, BG, FG, font }).catch(() => {});
}
async function prettyJson() {
  await page.evaluate(({ BG, FG }) => {
    const pre = document.querySelector('body > pre');
    if (!pre || document.body.children.length > 2) return;
    try { const v = JSON.parse(pre.textContent); document.body.innerHTML = ''; const p = document.createElement('pre'); p.textContent = JSON.stringify(v, null, 2); p.style.cssText = `margin:0;padding:36px 56px 160px;font:21px/1.45 Menlo,monospace;color:${BG};background:#fbfaf7;white-space:pre-wrap;word-break:break-all`; document.body.style.margin = '0'; document.body.style.background = '#fbfaf7'; document.body.appendChild(p); } catch {}
  }, { BG, FG }).catch(() => {});
}
async function smoothScroll(toY, ms) {
  await page.evaluate(async ({ toY, ms }) => {
    const el = document.scrollingElement; const from = el.scrollTop; const t0 = performance.now();
    await new Promise((r) => { const step = (t) => { const k = Math.min(1, (t - t0) / ms); const e = k < .5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2; el.scrollTop = from + (toY - from) * e; k < 1 ? requestAnimationFrame(step) : r(); }; requestAnimationFrame(step); });
  }, { toY, ms }).catch(() => {});
}

async function waitVo() { const left = voEnd - Date.now(); if (left > 0) await sleep(left + 250); }
function speak(text) {
  if (!text) return;
  const r = vo.get(text); spoken.push({ t: Date.now() - T0, file: r.file });
  voEnd = Date.now() + r.dur * 1000;
}
async function reveal() {
  await page.evaluate(() => { const v = document.getElementById('__veil'); if (v) { v.style.opacity = '0'; setTimeout(() => v.remove(), 600); } }).catch(() => {});
  await sleep(450);
}
async function cover() {
  await page.evaluate(({ BG }) => {
    let v = document.getElementById('__veil');
    if (!v) { v = document.createElement('div'); v.id = '__veil'; v.style.cssText = `position:fixed;inset:0;background:${BG};z-index:2147483646;opacity:0;transition:opacity .3s ease;pointer-events:none`; document.documentElement.appendChild(v); v.getBoundingClientRect(); }
    v.style.opacity = '1';
  }, { BG }).catch(() => {});
  await sleep(320);
}
// A thin box round the smallest element showing `text`, scrolled clear of the
// caption, and a slow push-in towards it. Dark box on light pages, light on dark.
async function mark(text, push = 1.035, ms = 6000) {
  const box = await page.evaluate(({ text }) => {
    document.querySelectorAll('[data-mark]').forEach((e) => { e.style.outline = ''; e.removeAttribute('data-mark'); });
    document.body.style.transition = 'transform .5s ease'; document.body.style.transform = '';
    let best = null;
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      if (!n.nodeValue.includes(text)) continue;
      const el = n.parentElement; if (el && el.offsetParent !== null) { best = el; break; }
    }
    if (!best) for (const el of document.body.querySelectorAll('td,th,p,li,strong,b,code,span,div')) {
      if (el.offsetParent === null || !el.textContent.includes(text)) continue;
      if (!best || el.textContent.length <= best.textContent.length) best = el;
    }
    if (!best) return null;
    best.setAttribute('data-mark', '1');
    const r = best.getBoundingClientRect();
    return { top: r.top + document.scrollingElement.scrollTop, h: r.height };
  }, { text }).catch(() => null);
  if (!box) { console.log(`  mark: "${text}" not found`); return; }
  const vh = await page.evaluate(() => innerHeight);
  await smoothScroll(Math.max(0, box.top - vh * 0.38 + box.h / 2), 1100);
  await page.evaluate(({ push, ms }) => {
    const el = document.querySelector('[data-mark]'); if (!el) return;
    const lum = (c) => { const m = c.match(/\d+(\.\d+)?/g); if (!m || (m[3] !== undefined && +m[3] === 0)) return null; return 0.299 * m[0] + 0.587 * m[1] + 0.114 * m[2]; };
    let n = el, l = null; while (n && l === null) { l = lum(getComputedStyle(n).backgroundColor); n = n.parentElement; }
    const col = (l ?? 255) > 128 ? '#0b0b0b' : '#f1efe9';
    el.style.transition = 'outline-color .35s ease'; el.style.outline = `2px solid transparent`; el.style.outlineOffset = '6px';
    el.getBoundingClientRect(); el.style.outline = `2px solid ${col}`;
    const r = el.getBoundingClientRect(), b = document.body.getBoundingClientRect();
    document.body.style.transformOrigin = `${r.left + r.width / 2 - b.left}px ${r.top + r.height / 2 - b.top}px`;
    document.body.style.transition = `transform ${ms}ms cubic-bezier(.25,.1,.25,1)`;
    requestAnimationFrame(() => { document.body.style.transform = `scale(${push})`; });
  }, { push, ms }).catch(() => {});
}
// A visible cursor glides to the target, then clicks.
async function cursorClick(sel) {
  const bb = await page.locator(sel).first().boundingBox().catch(() => null);
  if (bb) {
    const x = bb.x + bb.width / 2, y = bb.y + bb.height / 2;
    await page.evaluate(({ x, y }) => {
      const z = parseFloat(document.documentElement.style.zoom || '1') || 1;
      let c = document.getElementById('__cur');
      if (!c) { c = document.createElement('div'); c.id = '__cur'; c.style.cssText = `position:fixed;left:${innerWidth * z * 0.6}px;top:${innerHeight * z * 0.7}px;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:50%;background:rgba(241,239,233,.92);box-shadow:0 0 0 2px #0b0b0b;z-index:2147483647;pointer-events:none;transition:left .7s cubic-bezier(.4,0,.2,1),top .7s cubic-bezier(.4,0,.2,1),transform .15s;zoom:${1 / z}`; document.documentElement.appendChild(c); c.getBoundingClientRect(); }
      c.style.left = `${x}px`; c.style.top = `${y}px`;
    }, { x, y }).catch(() => {});
    await sleep(800);
    await page.evaluate(() => { const c = document.getElementById('__cur'); if (c) { c.style.transform = 'scale(.75)'; setTimeout(() => (c.style.transform = ''), 160); setTimeout(() => { c.style.transition = 'opacity .5s'; c.style.opacity = '0'; setTimeout(() => c.remove(), 600); }, 1400); } }).catch(() => {});
  }
  await page.click(sel, { timeout: 10000 }).catch((e) => console.log('  click', e.message.split('\n')[0]));
}

let i = 0;
for (const s of board.shots) {
  i++;
  const t0 = Date.now();
  process.stdout.write(`[${name}] shot ${i}/${board.shots.length} ${s.kind} ${s.url ?? s.text ?? s.cmd ?? ''}`.slice(0, 160) + '\n');
  if (s.kind === 'card') {
    await waitVo(); if (i > 1) await cover();
    await page.goto(`${LOCAL}/card?t=${encodeURIComponent(s.text)}&s=${encodeURIComponent(s.sub ?? '')}&logo=${s.logo ? 1 : 0}`);
    await sleep(250); await reveal(); speak(s.vo);
    const left = (s.secs ?? 3) * 1000 - (Date.now() - t0); if (left > 0) await sleep(left);
    await waitVo();
    continue;
  }
  if (s.kind === 'term') {
    const id = String(i); terms.set(id, s);
    await waitVo(); if (i > 1) await cover();
    await page.goto(`${LOCAL}/term/${id}`);
    await caption(s.caption); await reveal(); speak(s.vo);
    await page.waitForFunction(() => document.title === 'done', null, { timeout: ((s.maxSecs ?? 90) + 15) * 1000 }).catch(() => {});
    await sleep((s.hold ?? 3) * 1000);
    await waitVo();
    continue;
  }
  // page
  await waitVo(); if (i > 1) await cover();
  try {
    await page.goto(s.url, { waitUntil: s.waitUntil ?? 'domcontentloaded', timeout: (s.timeout ?? 45) * 1000 });
  } catch (e) { console.log(`  goto: ${e.message.split('\n')[0]}`); }
  if (s.waitFor) await page.waitForSelector(s.waitFor, { timeout: (s.waitForSecs ?? 20) * 1000 }).catch(() => console.log(`  waitFor ${s.waitFor} timed out`));
  await sleep(s.settle ?? 900);
  await prettyJson();
  await caption(s.caption, s.zoom ?? 1.25);
  await reveal(); speak(s.vo);
  for (const a of s.actions ?? []) {
    if (a.fill) await page.fill(a.fill[0], a.fill[1]).catch((e) => console.log('  fill', e.message.split('\n')[0]));
    if (a.select) await page.selectOption(a.select[0], a.select[1]).catch(() => {});
    if (a.click) { await cursorClick(a.click); await reveal(); }
    if (a.waitFor) await page.waitForSelector(a.waitFor, { timeout: (a.secs ?? 30) * 1000 }).catch(() => console.log(`  waitFor ${a.waitFor} timed out`));
    if (a.waitText) await page.waitForFunction((t) => document.body.innerText.includes(t), a.waitText, { timeout: (a.secs ?? 60) * 1000 }).catch(() => console.log(`  waitText ${a.waitText} timed out`));
    if (a.scrollTo) { const y = await page.evaluate((sel) => { const el = document.querySelector(sel); return el ? el.getBoundingClientRect().top + document.scrollingElement.scrollTop - 120 : null; }, a.scrollTo); if (y !== null) await smoothScroll(y, a.ms ?? 1400); }
    if (a.scrollBy) { const y = await page.evaluate(() => document.scrollingElement.scrollTop); await smoothScroll(y + a.scrollBy, a.ms ?? 1600); }
    if (a.caption !== undefined) {
      await waitVo();
      await page.evaluate(() => document.querySelectorAll('[data-mark]').forEach((e) => { e.style.outline = ''; e.removeAttribute('data-mark'); })).catch(() => {});
      await caption(a.caption, s.zoom ?? 1.25); speak(a.vo);
    }
    if (a.mark) await mark(a.mark, a.push ?? 1.035, a.ms ?? 6000);
    if (a.wait) await sleep(a.wait);
  }
  const left = (s.secs ?? 5) * 1000 - (Date.now() - t0);
  if (left > 0) await sleep(left);
  await waitVo();
}
await sleep(600);
await cdp.send('Page.stopScreencast').catch(() => {});
fillTo(Date.now()); cap.stdin.end(); await capDone;
await ctx.close(); await browser.close(); server.close();
console.log(`[${name}] captured ${framesOut} frames at ${VW}x${VH}`);
mkdirSync(resolve(HERE, 'out'), { recursive: true });
const mp4 = resolve(HERE, `out/${name}.mp4`);
const silent = spoken.length ? resolve(tmp, 'silent.mp4') : mp4;
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', capFile, '-r', String(FPS), '-c:v', 'libx264', '-preset', 'medium', '-crf', SCALE > 1 ? '18' : '20', '-profile:v', 'high', '-level', SCALE > 1 ? '5.1' : '4.1', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', silent]);
if (spoken.length) {
  // Voice lines at the moments they were spoken; the score under them, ducked
  // whenever the narrator speaks; the mix brought to -14 LUFS.
  const vdur = parseFloat(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', silent]).toString());
  const args = ['-y', '-loglevel', 'error'];
  spoken.forEach((v) => args.push('-i', v.file));
  const parts = spoken.map((v, k) => `[${k}:a]adelay=${v.t}|${v.t},apad[v${k}]`);
  let f = parts.join(';') + `;${spoken.map((_, k) => `[v${k}]`).join('')}amix=inputs=${spoken.length}:normalize=0:duration=longest,atrim=0:${vdur.toFixed(2)}[vo]`;
  if (scoreFile) {
    args.push('-stream_loop', '-1', '-i', scoreFile);
    const m = spoken.length;
    f += `;[vo]asplit=2[vo1][key];[${m}:a]atrim=0:${vdur.toFixed(2)},volume=0.22,afade=t=in:d=2,afade=t=out:st=${Math.max(0, vdur - 3).toFixed(2)}:d=3[bed];[bed][key]sidechaincompress=threshold=0.02:ratio=6:attack=30:release=500[duck];[vo1][duck]amix=inputs=2:normalize=0:duration=first[mix]`;
  } else f += ';[vo]anull[mix]';
  const wav = resolve(tmp, 'mix.wav'), norm = resolve(tmp, 'mix.m4a');
  execFileSync('ffmpeg', [...args, '-filter_complex', f, '-map', '[mix]', '-ar', '48000', wav]);
  loudnorm(wav, norm, -14, ['-ar', '48000', '-c:a', 'aac', '-b:a', '256k']);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', silent, '-i', norm, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'copy', '-shortest', '-movflags', '+faststart', mp4]);
}
rmSync(tmp, { recursive: true, force: true });
const dur = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', mp4]).toString().trim();
console.log(`[${name}] wrote ${mp4} (${Number(dur).toFixed(1)} s)`);
