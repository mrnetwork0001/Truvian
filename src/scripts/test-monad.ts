/**
 * Monad gateway and DeFi watch tests (no network): price conversion, the
 * watch rules on fixed readings, and reading extraction from a gateway answer.
 */
import { strict as assert } from 'node:assert';
import { DEFAULT_POLICY, DEFAULT_WATCHLIST, findings, readingFrom, type Reading } from '../monad/defiWatch.js';
import { usdToAtomic } from '../monad/paywall.js';
import type { AskResponse } from '../monad/client.js';

let passed = 0;
const t = (name: string, fn: () => void) => { fn(); passed++; console.log(`ok  ${name}`); };

t('usdToAtomic: USDC 6 decimals, no float drift', () => {
  assert.equal(usdToAtomic(0.05), '50000');
  assert.equal(usdToAtomic(0.1), '100000');
  assert.equal(usdToAtomic(0.07), '70000');
  assert.throws(() => usdToAtomic(0));
});

const r = (key: string, kind: Reading['kind'], value: number | null, params: Record<string, unknown> = {}): Reading => ({
  key, kind, intent: 'X', params, answered: value, value, unit: '', check: null, unitNote: null, minerId: null, telegraphReceipt: null, signal: null, telegraphUsd: null, paidUsd: null, monadTx: null, monadExplorer: null, error: null,
});

t('yield spread across protocols for the same asset is an action', () => {
  const now = [
    r('aave', 'yield', 420, { project: 'aave-v3', symbol: 'USDC', chain: 'Ethereum' }),
    r('comp', 'yield', 510, { project: 'compound-v3', symbol: 'USDC', chain: 'Ethereum' }),
  ];
  const f = findings(now, null);
  assert.equal(f.length, 1);
  assert.equal(f[0]!.kind, 'yield-spread');
  assert.equal(f[0]!.severity, 'act');
  assert.match(f[0]!.text, /compound-v3 pays 5\.10%, 90 bps more than aave-v3 at 4\.20%/);
});

t('a spread under the policy is not reported', () => {
  const now = [
    r('aave', 'yield', 420, { project: 'aave-v3', symbol: 'USDC', chain: 'Ethereum' }),
    r('comp', 'yield', 450, { project: 'compound-v3', symbol: 'USDC', chain: 'Ethereum' }),
  ];
  assert.equal(findings(now, null).length, 0);
});

t('moves since the last cycle: TVL drop, price move, liquidity drop, supply move', () => {
  const before = [r('tvl', 'tvl', 30e9), r('eth', 'price', 3000), r('pool', 'liquidity', 200e6), r('usdc', 'supply', 40e9)];
  const now = [r('tvl', 'tvl', 27e9), r('eth', 'price', 3150), r('pool', 'liquidity', 150e6), r('usdc', 'supply', 40.6e9)];
  const kinds = findings(now, before).map((f) => f.kind).sort();
  assert.deepEqual(kinds, ['liquidity-drop', 'price-move', 'supply-move', 'tvl-drop']);
});

t('small moves stay quiet; missing readings are skipped', () => {
  const before = [r('tvl', 'tvl', 30e9), r('eth', 'price', 3000)];
  const now = [r('tvl', 'tvl', 29.5e9), r('eth', 'price', null)];
  assert.equal(findings(now, before, DEFAULT_POLICY).length, 0);
});

t('readingFrom takes the scored field and both receipts', () => {
  const w = DEFAULT_WATCHLIST.find((x) => x.kind === 'yield')!;
  const answer: AskResponse = {
    intent: w.intent, params: w.params, answer: { supply_apy: 431.5 }, fieldStatus: { supply_apy: 'ok' },
    telegraph: { minerId: '6100', minerName: null, servedRank: 1, costUsd: 0.026, receipt: { hash: '0xr', miner: '6100', amountUsd: 0.026, settlement: 'escrow' }, signalHash: 's', signal: 'https://x/s', latencyMs: 900 },
    payment: { network: 'eip155:10143', asset: 'USDC', priceUsd: 0.05, payer: '0xp', transaction: '0xt', explorer: 'https://testnet.monadscan.com/tx/0xt' },
    marginUsd: 0.024,
  };
  const got = readingFrom(w, answer, null);
  assert.equal(got.value, 431.5);
  assert.equal(got.telegraphReceipt, '0xr');
  assert.equal(got.monadTx, '0xt');
  assert.equal(got.error, null);
  assert.equal(readingFrom(w, { ...answer, answer: {} }, null).error, 'no supply_apy in the answer');
});

t('an answer the chain check rejects is kept as answered but not used', () => {
  const w = DEFAULT_WATCHLIST.find((x) => x.kind === 'supply')!;
  const answer: AskResponse = {
    intent: w.intent, params: w.params, answer: { total_supply: 69485322474.68 }, fieldStatus: {},
    telegraph: { minerId: '154005', minerName: null, servedRank: 1, costUsd: 0.01, receipt: null, signalHash: null, signal: null, latencyMs: 1 },
    payment: { network: 'eip155:10143', asset: 'USDC', priceUsd: 0.02, payer: null, transaction: '0xt', explorer: null },
    marginUsd: 0.01,
  };
  const check = { method: 'erc20-total-supply', chainValue: 45185055289.57, deviationPct: 53.78, status: 'disagrees' as const, note: 'differs from the chain by 53.8% (tolerance 0.5%)', source: 'totalSupply()' };
  const got = readingFrom(w, answer, null, check);
  assert.equal(got.answered, 69485322474.68);
  assert.equal(got.value, null);
  assert.match(got.error ?? '', /^rejected: differs from the chain/);
  // and a rejected reading never feeds a finding
  assert.equal(findings([got], [{ ...got, value: 40e9 }]).length, 0);
});

t('a yield answered in percent is converted to basis points, and says so', () => {
  const w = DEFAULT_WATCHLIST.find((x) => x.kind === 'yield')!;
  const mk = (v: number): AskResponse => ({
    intent: w.intent, params: w.params, answer: { supply_apy: v }, fieldStatus: {},
    telegraph: { minerId: '9002', minerName: null, servedRank: 1, costUsd: 0.01, receipt: null, signalHash: null, signal: null, latencyMs: 1 },
    payment: { network: 'eip155:10143', asset: 'USDC', priceUsd: 0.02, payer: null, transaction: '0xt', explorer: null },
    marginUsd: 0.01,
  });
  const pct = readingFrom(w, mk(3.03), null);
  assert.equal(pct.value, 303);
  assert.match(pct.unitNote ?? '', /percent/);
  const bps = readingFrom(w, mk(303), null);
  assert.equal(bps.value, 303);
  assert.equal(bps.unitNote, null);
});

console.log(`\n${passed} passed`);
