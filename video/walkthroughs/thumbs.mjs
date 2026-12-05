// YouTube thumbnails for the walkthroughs, in the Season II film's look
// (video/s2/src/Poster.tsx): black, Truvian's lockup, a three-line headline with
// one gold word, a grey line, and one real figure from the video's own records.
// Logos are the real ones in the repo. Output: out/thumbs/<name>.png (1920x1080)
// and <name>.jpg (1280x720, for YouTube's 2 MB limit).
//   node thumbs.mjs [name ...]
import { chromium } from 'playwright-core';
import { readFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');
const LOGOS = resolve(ROOT, 'video/s2/public/logos');
const CHROME = process.env.CHROME_PATH ?? `${process.env.HOME}/Library/Caches/ms-playwright/chromium-1243/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing`;
const uri = (f) => `data:${extname(f) === '.svg' ? 'image/svg+xml' : extname(f) === '.png' ? 'image/png' : 'image/jpeg'};base64,${readFileSync(f).toString('base64')}`;
const logo = (n) => uri(resolve(LOGOS, n));
// Dark artwork that would vanish on black is shown in white; colour marks stay as they are.
const MONO = new Set(['statseeker.png', 'tencent-adp.png', 'solana.svg', 'ethereum.svg', 'x402.svg']);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Every figure is from the repo's records, as shown in that video.
export const THUMBS = {
  nvidia: {
    kick: 'Truvian × NVIDIA',
    head: ['Buy by', 'measured', 'performance.'], gold: 2,
    fig: '99.4%', label: "of the 550B model's translation score,\nat about a quarter of the cost per task",
    sub: 'NVIDIA Nemotron on Telegraph: comparative results and cost per completed task.',
    logos: ['nvidia.svg', 'telegraph.png'],
  },
  statseeker: {
    kick: 'Truvian × Statseeker · Walmart · CVS',
    head: ['Find the', 'real', 'cause.'], gold: 1,
    fig: '91.7%', label: 'of root causes named right,\nagainst 83.3% for rules (simulated estate)',
    sub: 'Retail and pharmacy networks: root cause, reliability, capacity and SLA credits.',
    logos: ['statseeker.png', 'nvidia.svg', 'telegraph.png'],
  },
  'tencent-bytedance': {
    kick: 'Truvian × Tencent · ByteDance',
    head: ['Facts first,', 'then the model', 'decides.'], gold: 2,
    fig: '9 / 12', label: 'cases right with Telegraph,\nagainst 4 of 12 for Hunyuan alone',
    sub: 'Tencent Hunyuan, ADP, ByteDance Seed, Seedream and Coze, working from bought facts.',
    logos: ['hunyuan.svg', 'tencent-adp.png', 'bytedance.svg', 'coze.png'],
  },
  'solana-p2p-ethereum': {
    kick: 'Truvian × Solana · P2P.org · Ethereum',
    head: ['Caught', 'before money', 'moves.'], gold: 2,
    fig: '514 bps', label: "a miner's token supply answer, off from\nthe chain, caught before the trade",
    sub: 'Wrong intelligence stopped, with receipts: preflight, settlement, staking, treasury.',
    logos: ['solana.svg', 'p2p.svg', 'ethereum.svg'],
  },
  'virtuals-monad-agents': {
    kick: 'Truvian × Virtuals · Monad · Animoca',
    head: ['Paid jobs,', 'checked', 'and settled.'], gold: 1,
    fig: '34%', label: 'margin on recurring monitoring jobs,\nperiods 2 and 3, on Base mainnet',
    sub: 'Virtuals ACP jobs, rejections and refunds; Telegraph answers sold over x402 on Monad.',
    logos: ['virtuals.svg', 'monad.svg', 'minds.png', 'x402.svg'],
  },
  'alibaba-missions': {
    kick: 'Truvian × Alibaba · Telegraph missions',
    head: ['The landed', 'cost,', 'checked.'], gold: 2,
    fig: '85.3%', label: 'EU duties behind a 6% supplier quote\n(example importer, real tariffs)',
    sub: 'Supplier verification, landed costs and a check on Qwen, plus the Telegraph missions.',
    logos: ['telegraph.png'], text: 'Alibaba · Qwen',
  },
  'miners-evaluators': {
    kick: 'Truvian on Telegraph · miners and evaluators',
    head: ['Exact', 'answers,', 'ranked.'], gold: 2,
    fig: '#1 of 9', label: "Truvian's Seed miner on translation,\nTelegraph's node, 5 Dec",
    sub: "Four miner registrations and two evaluators on Telegraph's network.",
    logos: ['telegraph.png', 'bytedance.svg', 'hunyuan.svg', 'nvidia.svg'],
  },
};

const html = (t) => `<!doctype html><html><head>
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Inter+Tight:wght@400;500;600&family=JetBrains+Mono:wght@500&display=block" rel="stylesheet">
<style>
*{margin:0;box-sizing:border-box}body{width:1920px;height:1080px;background:#000;color:#f5f3ee;font-family:'Inter Tight',sans-serif;position:relative;overflow:hidden}
.lockup{position:absolute;left:90px;top:80px;height:110px}
.head{position:absolute;left:90px;top:300px;font-weight:500;font-size:150px;line-height:.96;letter-spacing:-.05em}
.head .g{color:#c9a23a}
.sub{position:absolute;left:96px;top:930px;font-size:38px;letter-spacing:-.02em;color:#8b8880;max-width:1700px}
.fig{position:absolute;right:110px;top:330px;width:640px;text-align:left}
.fig .n{font-weight:500;font-size:${t.fig.length > 6 ? 150 : 176}px;letter-spacing:-.05em;line-height:1}
.fig .l{margin-top:26px;font-size:34px;line-height:1.3;color:#b9b6ae;white-space:pre-line;letter-spacing:-.01em}
.fig .rule{width:120px;height:6px;background:#c9a23a;margin:0 0 34px}
.logos{position:absolute;right:110px;top:92px;display:flex;gap:44px;align-items:center}
.logos img{height:58px;max-width:230px;object-fit:contain}
.logos img.mono{filter:brightness(0) invert(1)}
.kick{position:absolute;left:96px;top:232px;font-family:'JetBrains Mono',monospace;font-size:30px;letter-spacing:.08em;color:#8b8880;text-transform:uppercase}
.logos .tx{font-family:'JetBrains Mono',monospace;font-size:34px;color:#f5f3ee;letter-spacing:.02em}
</style></head><body>
<img class="lockup" src="${uri(resolve(ROOT, 'src/shield/public/brand/truvian-header.png'))}">
<div class="logos">${t.logos.map((l) => `<img${MONO.has(l) ? ' class="mono"' : ''} src="${logo(l)}">`).join('')}${t.text ? `<span class="tx">${esc(t.text)}</span>` : ''}</div>
<div class="kick">${esc(t.kick)}</div>
<div class="head">${t.head.map((w, k) => `<div${k === t.gold ? ' class="g"' : ''}>${esc(w)}</div>`).join('')}</div>
<div class="fig"><div class="rule"></div><div class="n">${esc(t.fig)}</div><div class="l">${esc(t.label)}</div></div>
<div class="sub">${esc(t.sub)}</div>
</body></html>`;

const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(THUMBS);
const out = resolve(HERE, 'out/thumbs'); mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
for (const n of names) {
  await page.setContent(html(THUMBS[n]), { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  const png = resolve(out, `${n}.png`);
  await page.screenshot({ path: png });
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', png, '-vf', 'scale=1280:720', '-q:v', '2', resolve(out, `${n}.jpg`)]);
  console.log(`${n}: ${png}`);
}
await browser.close();
