/**
 * Mission 15 purchase agent: real runs against real stores, dry-run checkout only.
 *
 *   DOTENV_CONFIG_PATH=/path/.env npx tsx src/scripts/shopper-run.ts
 *   SHOPPER_BUDGET_USD=0.2 SHOPPER_GOALS=pihut-pi5-4gb npx tsx src/scripts/shopper-run.ts
 *
 * Each goal buys price and stock through Telegraph (routed, then a pinned
 * second opinion), reads the retailer's public product feed, and either
 * prepares a dry-run checkout (the cart link it would open, never opened) or
 * holds and says why. Writes shopper/runs/<time>.json (signed like every memo)
 * and prints a short table. No order is ever placed.
 *
 * The goals are EXAMPLE shopping goals (budgets set by us); stores, variants,
 * prices and stock are live.
 */
import 'dotenv/config';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { signAnyMemo } from '../shield/memo.js';
import { escrowLedger } from '../shield/telegraph.js';
import { createBuyer } from '../treasury/buyer.js';
import { runGoal, type Goal } from '../shopper/agent.js';
import { KNOWN_ISSUES } from '../consumerCheck/trust.js';

const PRICE_SECOND = ['7310457', '1900999010']; // Shelf Truth, MetricWire Live Shelf Price
const STOCK_SECOND = ['29501', '7310457']; // Shopify Variant In Stock, Shelf Truth

const GOALS: Goal[] = [
  { id: 'pihut-pi5-4gb', label: 'Raspberry Pi 5 4GB at The Pi Hut, budget GBP 110', store: 'thepihut.com', handle: 'raspberry-pi-5', variantId: '42531604922563', budget: 110, currency: 'GBP', priceSecond: PRICE_SECOND, stockSecond: STOCK_SECOND },
  { id: 'pihut-pi5-8gb', label: 'Raspberry Pi 5 8GB at The Pi Hut, budget GBP 150', store: 'thepihut.com', handle: 'raspberry-pi-5', variantId: '42531604955331', budget: 150, currency: 'GBP', priceSecond: PRICE_SECOND, stockSecond: STOCK_SECOND },
  { id: 'pihut-pi5-8gb-b180', label: 'Raspberry Pi 5 8GB at The Pi Hut, budget GBP 180', store: 'thepihut.com', handle: 'raspberry-pi-5', variantId: '42531604955331', budget: 180, currency: 'GBP', priceSecond: PRICE_SECOND, stockSecond: STOCK_SECOND },
  { id: 'pimoroni-pi5-4gb', label: 'Raspberry Pi 5 4GB at Pimoroni, budget GBP 100', store: 'shop.pimoroni.com', handle: 'raspberry-pi-5', variantId: '41044580204627', budget: 100, currency: 'GBP', priceSecond: PRICE_SECOND, stockSecond: STOCK_SECOND },
];

const budget = Number(process.env.SHOPPER_BUDGET_USD ?? 0.16);
const only = (process.env.SHOPPER_GOALS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const goals = only.length ? GOALS.filter((g) => only.includes(g.id)) : GOALS;
const startedAt = new Date().toISOString();
const log = (s: string) => console.error(s);
const buyer = createBuyer({ budgetUsd: budget, maxInFlight: 2, log });
const escrowBefore = await escrowLedger();
log(`shopper: ${goals.length} goals, Telegraph budget $${budget}`);

const runs = [];
for (const g of goals) {
  log(`goal ${g.id}`);
  const r = await runGoal(g, buyer);
  log(`  -> ${r.decision.action}: ${r.decision.reasons.join(' | ')}`);
  runs.push(r);
}
const escrowAfter = await escrowLedger();

const report = {
  kind: 'truvian.shopper.run',
  mission: 'Telegraph Season II Mission 15 (Consumer Automation), route 2: verified price-and-stock purchase',
  startedAt,
  finishedAt: new Date().toISOString(),
  note: 'Dry run. No order was placed and no cart link was opened. Goals and budgets are examples set by Truvian; stores, prices, stock and Telegraph answers are live.',
  rules: 'src/shopper/agent.ts (decide): retailer page readable; >=1 bought price and >=1 bought stock answer agree with it and none contradicts; within budget; unchanged at re-read',
  telegraph: {
    budgetUsd: budget,
    spentUsd: buyer.spentUsd(),
    asks: buyer.bought.length,
    escrowSpentBeforeUsd: escrowBefore?.spentUsd ?? null,
    escrowSpentAfterUsd: escrowAfter?.spentUsd ?? null,
    escrowNote: 'the escrow is shared with Truvian\'s other apps, so its change can include their asks; spentUsd sums this run\'s receipts',
  },
  knownIssues: KNOWN_ISSUES.filter((k) => k.intent === 'LIVE_SHELF_PRICE_GENERAL' || k.intent === 'SKU_IN_STOCK_GENERAL'),
  runs,
  summary: runs.map((r) => ({ goal: r.goal.id, action: r.decision.action, storePrice: r.store.variant?.price ?? null, available: r.store.variant?.available ?? null, budget: r.goal.budget, wrongAnswers: r.checks.filter((c) => c.check === 'wrong').length, costUsd: r.costUsd, latencyMs: r.latencyMs })),
};
const signature = await signAnyMemo(report);
const dir = resolve('shopper/runs');
mkdirSync(dir, { recursive: true });
const file = join(dir, `${startedAt.replace(/[:.]/g, '-')}.json`);
writeFileSync(file, JSON.stringify({ report, signature }, null, 2) + '\n');
console.table(report.summary);
console.log(`spent $${report.telegraph.spentUsd} on ${report.telegraph.asks} asks; wrote ${file}`);
