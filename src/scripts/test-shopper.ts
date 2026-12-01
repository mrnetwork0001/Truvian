/**
 * No-network tests for the Mission 15 purchase agent: the store feed parser,
 * the answer checks, every hold rule, and one goal end to end with fakes.
 *
 *   npx tsx src/scripts/test-shopper.ts
 */
import { strict as assert } from 'node:assert';
import { createBuyer, type Bought } from '../treasury/buyer.js';
import type { TypedAnswer } from '../shield/telegraph.js';
import { checkAnswer, decide, runGoal, stockValue, type Goal } from '../shopper/agent.js';
import { variantFromFeed, type StoreRead } from '../shopper/store.js';

let passed = 0;
const t = async (name: string, fn: () => void | Promise<void>) => { await fn(); passed++; console.log(`ok  ${name}`); };

const goal: Goal = { id: 'g', label: 'Pi 5 8GB', store: 'thepihut.com', handle: 'raspberry-pi-5', variantId: '42531604955331', budget: 180, currency: 'GBP', priceSecond: ['7310457'], stockSecond: ['29501'] };
// The Pi Hut feed as read on 2026-12-01 (two of its five variants)
const FEED = { title: 'Raspberry Pi 5', variants: [{ id: 55037260890497, title: '1GB', sku: 'SC2162', price: 4320, available: true }, { id: 42531604955331, title: '8GB', sku: 'SC1432', price: 16800, available: true }] };
const store = (price = 168, available = true): StoreRead => ({ ok: true, url: 'u', productTitle: 'Raspberry Pi 5', variant: { id: goal.variantId, title: '8GB', sku: 'SC1432', price, available }, readAt: 'x', latencyMs: 1, error: null });
const bought = (key: string, intent: string, fields: Record<string, unknown> | null, minerId = '9002', pinnedTo?: string): Bought => ({
  key, label: key, intent, params: {}, ok: fields !== null, fields, minerId, minerName: null, servedRank: null, receipt: '0xr', signal: 's', costUsd: 0.01, latencyMs: 1, error: fields ? null : 'no answer', ...(pinnedTo ? { pinnedTo } : {}),
});
const price = (p: number | null, currency = 'GBP', miner = '20260828') => checkAnswer(bought('p', 'LIVE_SHELF_PRICE_GENERAL', p === null ? null : { price: p, currency }, miner), 'price', store(), goal);
const stock = (s: unknown, miner = '9002') => checkAnswer(bought('s', 'SKU_IN_STOCK_GENERAL', s === undefined ? null : { in_stock: s }, miner), 'stock', store(), goal);

await t('store feed: picks the variant by id, converts pence to pounds; unknown variant is null', () => {
  const v = variantFromFeed(FEED, '42531604955331').variant!;
  assert.equal(v.price, 168); assert.equal(v.sku, 'SC1432'); assert.equal(v.available, true);
  assert.equal(variantFromFeed(FEED, '1').variant, null);
});

await t('stock words follow the schema true_when / false_when lists', () => {
  assert.equal(stockValue('sold out'), false); assert.equal(stockValue('In Stock'), true); assert.equal(stockValue(true), true); assert.equal(stockValue('limited'), null); assert.equal(stockValue(null), null);
});

await t('answer checks: within 1% agrees, the 1GB price for the 8GB URL (bounties#239) is wrong, other currency is wrong, null is unanswered', () => {
  assert.equal(price(168).check, 'agrees');
  assert.equal(price(43.2).check, 'wrong');
  assert.equal(price(168, 'USD').check, 'wrong');
  assert.equal(price(null).check, 'unanswered');
  assert.equal(price(168, 'GBP', '20260828').knownIssue?.source.endsWith('/239'), true);
});

await t('decide: verified, within budget and unchanged -> dry-run checkout with the cart link, never more', () => {
  const d = decide(goal, store(), store(), [price(168), stock(true)]);
  assert.equal(d.action, 'DRY_RUN_CHECKOUT');
  assert.equal(d.dryRunCartUrl, 'https://thepihut.com/cart/42531604955331:1');
});

await t('decide: holds over budget, out of stock, on a wrong stock answer (bounties#240 pattern), when unverified, and when stale', () => {
  assert.match(decide({ ...goal, budget: 150 }, store(), store(), [price(168), stock(true)]).reasons.join(), /over budget/);
  assert.match(decide(goal, store(168, false), store(168, false), [price(168), stock(false)]).reasons.join(), /out of stock/);
  const wrong = decide(goal, store(), store(), [price(168), stock(false, '302')]);
  assert.equal(wrong.action, 'HOLD'); assert.match(wrong.reasons.join(), /wrong stock answer from miner 302/);
  const mixed = decide(goal, store(), store(), [price(168), stock(true, '29501'), stock(false, '302')]);
  assert.equal(mixed.action, 'HOLD', 'one agreeing and one contradicting answer is not verified');
  assert.match(decide(goal, store(), store(), [price(168), stock(undefined)]).reasons.join(), /stock unverified/);
  assert.match(decide(goal, store(), store(170), [price(168), stock(true)]).reasons.join(), /stale/);
  assert.equal(decide(goal, { ...store(), ok: false, variant: null, error: 'http 503' }, null, [price(168), stock(true)]).action, 'HOLD');
});

await t('runGoal: routed asks, a failed second opinion moves to the next miner, the page is re-read, cost sums receipts', async () => {
  const answer = (intent: string, fields: Record<string, unknown> | null, minerId: string): TypedAnswer => ({ intent, params: {}, ok: !!fields, fields, fieldStatus: {}, minerId, costUsd: fields ? 0.01 : 0, latencyMs: 1, signalHash: '0xs', ...(fields ? {} : { error: 'http 500' }) });
  const pinnedCalls: string[] = [];
  const buyer = createBuyer({
    budgetUsd: 1,
    askFn: async (intent) => (intent === 'LIVE_SHELF_PRICE_GENERAL' ? answer(intent, { price: 168, currency: 'GBP' }, '20260828') : answer(intent, { in_stock: false }, '302')),
    pinnedFn: async (miner, intent) => { pinnedCalls.push(miner); return miner === '29501' ? answer(intent, null, miner) : answer(intent, intent === 'SKU_IN_STOCK_GENERAL' ? { in_stock: true } : { price: 168, currency: 'GBP' }, miner); },
  });
  let reads = 0;
  const run = await runGoal({ ...goal, stockSecond: ['29501', '7310457'] }, buyer, { readStore: async () => { reads++; return store(); } });
  assert.deepEqual(pinnedCalls.sort(), ['29501', '7310457', '7310457']);
  assert.equal(reads, 2);
  assert.equal(run.decision.action, 'HOLD', 'miner 302 contradicts the page');
  assert.equal(run.checks.filter((c) => c.check === 'agrees').length, 3);
  assert.equal(run.costUsd, 0.04);
  assert.equal(run.userApproval, 'not requested: dry run only');
});

console.log(`\n${passed} passed`);
