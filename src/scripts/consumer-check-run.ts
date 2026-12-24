/**
 * Mission 07 consumer check: real examples through Telegraph, for the widget.
 *
 *   DOTENV_CONFIG_PATH=/path/.env npx tsx src/scripts/consumer-check-run.ts
 *   CHECK_ONLY=claim-blackout,url-control npx tsx src/scripts/consumer-check-run.ts
 *
 * Writes consumer-check/runs/<time>.json (signed like every memo) and rebuilds
 * consumer-check/widget/latest.js (newest result per input across all runs),
 * which the static widget page loads. CHECK_WIDGET_ONLY=1 only rebuilds it.
 *
 * Inputs (each labelled in the output):
 *  - url-phish:      a live phishing URL taken from the Phishing.Database ACTIVE links list at run
 *                    time (OpenPhish until 2026-12-24; dropped for its commercial-use terms)
 *  - url-control:    https://www.wikipedia.org/ (benign control)
 *  - claim-blackout: "A nationwide 90-day blackout will happen Nov. 17, 2026." Rated False by
 *                    PolitiFact (Maria Briceño, 16 Nov 2026), from TikTok posts of 14 Nov 2026
 *  - claim-eas-test: a true control from the same PolitiFact article: FEMA's 17 Nov 2026
 *                    nationwide Emergency Alert System test
 *  - claim-uncheckable: an example private claim no public source can settle
 *  - product-pi5:    The Pi Hut's Raspberry Pi 5 8GB listing at GBP 168.00 (price read live)
 */
import 'dotenv/config';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { signAnyMemo } from '../shield/memo.js';
import { escrowLedger } from '../shield/telegraph.js';
import { createBuyer } from '../treasury/buyer.js';
import { runCheck, type CheckInput } from '../consumerCheck/check.js';
import { LISTS, listSnapshot, type LinkListData } from '../live/hostintel.js';
import { KNOWN_ISSUES } from '../consumerCheck/trust.js';
import { writeWidgetData } from '../consumerCheck/widgetData.js';

const WIDGET_DATA = resolve('consumer-check/widget/latest.js');
if (process.env.CHECK_WIDGET_ONLY) {
  // Rebuild the widget's data from the run files already written; buys nothing.
  const cards = writeWidgetData(resolve('consumer-check/runs'), WIDGET_DATA);
  console.log(`widget data: ${cards.length} cards -> consumer-check/widget/latest.js`);
  process.exit(0);
}

const BRANDS = /paypal|apple|microsoft|netflix|amazon|roblox|steam|coinbase|metamask|binance|wallet|bank|office|outlook|dhl|usps|royalmail|post/i;

const links = await listSnapshot('pd_links');
if (links.status !== 'ok') console.error(`Phishing.Database links list unavailable (${links.error}): url-phish skipped`);
const listed = links.status === 'ok' ? [...(links.data as LinkListData).byKey.values()] : [];
const host = (u: string) => { try { return new URL(u).hostname; } catch { return ''; } };
const phish = listed.find((u) => u.startsWith('https://') && BRANDS.test(host(u))) ?? listed.find((u) => u.startsWith('https://')) ?? null;

const INPUTS: Array<{ input: CheckInput; label: string; source: string }> = [
  ...(phish ? [{ input: { kind: 'url', id: 'url-phish', url: phish } as CheckInput, label: 'Real phishing URL, live in the Phishing.Database ACTIVE links list at run time', source: `${LISTS.pd_links.name}, read ${links.fetched_at}` }] : []),
  { input: { kind: 'url', id: 'url-control', url: 'https://www.wikipedia.org/' }, label: 'Benign control link', source: 'wikipedia.org' },
  { input: { kind: 'claim', id: 'claim-blackout', text: 'A nationwide 90-day blackout will happen Nov. 17, 2026.' }, label: 'Real misinformation claim (TikTok posts, 14 Nov 2026)', source: 'PolitiFact, rated False, Maria Briceño, 16 Nov 2026: https://politifact.com/factchecks/2026/nov/16/tiktok-posts/blackout-nov-17-trump-us-emergency/' },
  { input: { kind: 'claim', id: 'claim-eas-test', text: 'FEMA scheduled a nationwide Emergency Alert System test for November 17, 2026.' }, label: 'True control claim', source: 'Same PolitiFact article (16 Nov 2026): the 17 Nov event is a routine FEMA nationwide EAS test' },
  { input: { kind: 'claim', id: 'claim-uncheckable', text: "My neighbour's apple pie won first prize at our village fair in 1962." }, label: 'EXAMPLE uncheckable private claim (written by us)', source: 'none: no public record is expected; the right answer is Unknown' },
  { input: { kind: 'product', id: 'product-pi5', listing: 'Raspberry Pi 5 8GB (SKU SC1432) sold by The Pi Hut for GBP 168.00', price: 168, currency: 'GBP', shopify: { store: 'thepihut.com', handle: 'raspberry-pi-5', variantId: '42531604955331' } }, label: 'Real product listing and price claim', source: 'https://thepihut.com/products/raspberry-pi-5?variant=42531604955331 (read live)' },
];

const only = (process.env.CHECK_ONLY ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const chosen = only.length ? INPUTS.filter((x) => only.includes(x.input.id)) : INPUTS;
const budget = Number(process.env.CHECK_BUDGET_USD ?? 0.16);
const log = (s: string) => console.error(s);
const buyer = createBuyer({ budgetUsd: budget, maxInFlight: 2, log });
const startedAt = new Date().toISOString();
const escrowBefore = await escrowLedger();

const results = [];
for (const x of chosen) {
  log(`check ${x.input.id}`);
  const r = await runCheck(x.input, buyer);
  log(`  -> ${r.verdict.label} [${r.verdict.confidence}] $${r.priceUsd}`);
  results.push({ label: x.label, source: x.source, ...r });
}
const escrowAfter = await escrowLedger();

const report = {
  kind: 'truvian.consumer-check.run',
  mission: 'Telegraph Season II Mission 07 (Consumer Platform): in-product fact, link and product check',
  startedAt,
  finishedAt: new Date().toISOString(),
  rules: 'src/consumerCheck/check.ts: verdictClaim, verdictUrl, verdictProduct; known issues in src/consumerCheck/trust.ts',
  telegraph: {
    budgetUsd: budget, spentUsd: buyer.spentUsd(), asks: buyer.bought.length,
    worstCaseUsd: Number((buyer.bought.filter((b) => !b.error?.startsWith('not asked')).length * 0.01).toFixed(2)),
    escrowSpentBeforeUsd: escrowBefore?.spentUsd ?? null, escrowSpentAfterUsd: escrowAfter?.spentUsd ?? null,
    escrowNote: "the escrow is shared with Truvian's other apps; spentUsd sums this run's receipts, worstCaseUsd counts every ask made at $0.01 in case failed asks were billed",
  },
  knownIssues: KNOWN_ISSUES,
  results,
};
const signature = await signAnyMemo(report);
const dir = resolve('consumer-check/runs');
mkdirSync(dir, { recursive: true });
const file = join(dir, `${startedAt.replace(/[:.]/g, '-')}.json`);
writeFileSync(file, JSON.stringify({ report, signature }, null, 2) + '\n');
const cards = writeWidgetData(dir, WIDGET_DATA);
console.log(`widget data: ${cards.length} cards -> consumer-check/widget/latest.js`);
for (const r of results) console.log(`${r.input.id.padEnd(18)} ${r.verdict.confidence.padEnd(10)} $${r.priceUsd.toFixed(2)}  ${r.verdict.label}`);
console.log(`spent $${report.telegraph.spentUsd} (worst case $${report.telegraph.worstCaseUsd}) on ${report.telegraph.asks} asks; wrote ${file}`);
