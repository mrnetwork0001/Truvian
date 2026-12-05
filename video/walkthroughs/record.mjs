// Records one walkthrough from a storyboard: a real browser driven through live
// pages, records and live runs, with one caption line per shot (black and
// off-white, sentence case). Output: out/<name>.mp4 (1920x1080, H.264).
//   node record.mjs boards/<name>.json
import { chromium } from 'playwright-core';
import { spawn, execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { readFileSync, mkdirSync, existsSync, renameSync, rmSync } from 'node:fs';
import { resolve, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');
const board = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const name = basename(process.argv[2], '.json');
const W = 1920, H = 1080;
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

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const tmp = resolve(HERE, `out/.tmp-${name}`);
rmSync(tmp, { recursive: true, force: true }); mkdirSync(tmp, { recursive: true });
const ctx = await browser.newContext({ viewport: { width: W, height: H }, recordVideo: { dir: tmp, size: { width: W, height: H } }, colorScheme: 'light' });
const page = await ctx.newPage();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function caption(text, zoom) {
  await page.evaluate(({ text, zoom, BG, FG, font }) => {
    if (zoom && zoom !== 1) document.documentElement.style.zoom = String(zoom);
    document.getElementById('__cap')?.remove();
    if (!text) return;
    const d = document.createElement('div'); d.id = '__cap';
    d.style.cssText = `position:fixed;left:0;right:0;bottom:0;z-index:2147483647;background:${BG};color:${FG};font:400 31px/1.3 ${font};padding:24px 56px 28px;letter-spacing:-.005em;zoom:${zoom ? 1 / zoom : 1}`;
    d.textContent = text; document.body.appendChild(d);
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

let i = 0;
for (const s of board.shots) {
  i++;
  const t0 = Date.now();
  process.stdout.write(`[${name}] shot ${i}/${board.shots.length} ${s.kind} ${s.url ?? s.text ?? s.cmd ?? ''}`.slice(0, 160) + '\n');
  if (s.kind === 'card') {
    await page.goto(`${LOCAL}/card?t=${encodeURIComponent(s.text)}&s=${encodeURIComponent(s.sub ?? '')}&logo=${s.logo ? 1 : 0}`);
    await sleep((s.secs ?? 3) * 1000);
    continue;
  }
  if (s.kind === 'term') {
    const id = String(i); terms.set(id, s);
    await page.goto(`${LOCAL}/term/${id}`);
    await caption(s.caption);
    await page.waitForFunction(() => document.title === 'done', null, { timeout: ((s.maxSecs ?? 90) + 15) * 1000 }).catch(() => {});
    await sleep((s.hold ?? 3) * 1000);
    continue;
  }
  // page
  try {
    await page.goto(s.url, { waitUntil: s.waitUntil ?? 'domcontentloaded', timeout: (s.timeout ?? 45) * 1000 });
  } catch (e) { console.log(`  goto: ${e.message.split('\n')[0]}`); }
  if (s.waitFor) await page.waitForSelector(s.waitFor, { timeout: (s.waitForSecs ?? 20) * 1000 }).catch(() => console.log(`  waitFor ${s.waitFor} timed out`));
  await sleep(s.settle ?? 900);
  await prettyJson();
  await caption(s.caption, s.zoom ?? 1.25);
  for (const a of s.actions ?? []) {
    if (a.fill) await page.fill(a.fill[0], a.fill[1]).catch((e) => console.log('  fill', e.message.split('\n')[0]));
    if (a.select) await page.selectOption(a.select[0], a.select[1]).catch(() => {});
    if (a.click) await page.click(a.click, { timeout: 10000 }).catch((e) => console.log('  click', e.message.split('\n')[0]));
    if (a.waitFor) await page.waitForSelector(a.waitFor, { timeout: (a.secs ?? 30) * 1000 }).catch(() => console.log(`  waitFor ${a.waitFor} timed out`));
    if (a.waitText) await page.waitForFunction((t) => document.body.innerText.includes(t), a.waitText, { timeout: (a.secs ?? 60) * 1000 }).catch(() => console.log(`  waitText ${a.waitText} timed out`));
    if (a.scrollTo) { const y = await page.evaluate((sel) => { const el = document.querySelector(sel); return el ? el.getBoundingClientRect().top + document.scrollingElement.scrollTop - 120 : null; }, a.scrollTo); if (y !== null) await smoothScroll(y, a.ms ?? 1400); }
    if (a.scrollBy) { const y = await page.evaluate(() => document.scrollingElement.scrollTop); await smoothScroll(y + a.scrollBy, a.ms ?? 1600); }
    if (a.caption !== undefined) await caption(a.caption, s.zoom ?? 1.25);
    if (a.wait) await sleep(a.wait);
  }
  const left = (s.secs ?? 5) * 1000 - (Date.now() - t0);
  if (left > 0) await sleep(left);
}
const vid = page.video();
await ctx.close(); await browser.close(); server.close();
const webm = await vid.path();
mkdirSync(resolve(HERE, 'out'), { recursive: true });
const mp4 = resolve(HERE, `out/${name}.mp4`);
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', webm, '-r', '30', '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', mp4]);
rmSync(tmp, { recursive: true, force: true });
const dur = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', mp4]).toString().trim();
console.log(`[${name}] wrote ${mp4} (${Number(dur).toFixed(1)} s)`);
