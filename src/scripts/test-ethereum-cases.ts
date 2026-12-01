/**
 * No-network tests for the Ethereum use cases #51 (treasury), #54
 * (settlement) and #53 (ERC-8183 evaluation): the rules, the verdicts, the
 * buyer's limits and the ABI derived from job 10's records.
 *
 *   npx tsx src/scripts/test-ethereum-cases.ts
 */
import { BLOCKED_MINER_IDS } from '../shield/telegraph.js';
import { strict as assert } from 'node:assert';
import { decodeFunctionData, encodeFunctionData, toEventSelector, toFunctionSelector } from 'viem';
import { EXAMPLE_PORTFOLIOS, REDEMPTION } from '../treasury/assets.js';
import { agreement, createBuyer } from '../treasury/buyer.js';
import { aaveApyPct, assessPortfolio, informationFlags, newsHits, perSecondApyPct, readReserve, repeatedAnswers, yieldAnswerPct, type CoinFacts, type MarketFacts } from '../treasury/rules.js';
import { gasAgreement, transferCostEth } from '../settlementIntel/cost.js';
import { checkTxAnswer, decide, decideCrossChain, fmtUsdc, usdcRaw, type SettlementAgreement, type TxEvidence } from '../settlementIntel/records.js';
import { deliverable, ERC8183_ABI, settlementFor } from '../agentCommerce/erc8183.js';
import type { TypedAnswer } from '../shield/telegraph.js';

let passed = 0;
const t = async (name: string, fn: () => void | Promise<void>) => { await fn(); passed++; console.log(`ok  ${name}`); };

// ---------- #51 treasury ----------
const ok = (v: number, chain: number) => agreement(v, chain, 0.5);
const coin = (symbol: CoinFacts['symbol'], price: number, extra: Partial<CoinFacts> = {}): CoinFacts => ({
  symbol, price: { key: `price-${symbol}`, chainlink: price, chainlinkAt: null, telegraph: ok(price, price), used: price },
  supply: [{ key: `supply-${symbol}-ethereum`, chain: 'ethereum', chainWhole: 1e9, telegraph: ok(1e9, 1e9), issuance: 'issuer-native', issuanceEvidence: 'issuer-native contract' }],
  aave: [], reserve: null, news: null, disclosures: [], ...extra,
});
const market = (over: Partial<MarketFacts> = {}): MarketFacts => ({
  asOf: '2026-11-30T23:00:00Z',
  coins: { USDC: coin('USDC', 0.9999, { aave: [{ key: 'yield-USDC-ethereum', chain: 'ethereum', chainApyPct: 3.04, availableUsd: 20_000_000, telegraph: agreement(3.03, 3.04, 15, 0.5) }, { key: 'yield-USDC-base', chain: 'base', chainApyPct: 4.3, availableUsd: 50_000_000, telegraph: agreement(null, 4.3, 15, 0.5) }] }),
    USDT: coin('USDT', 1.0, { supply: [{ key: 'supply-USDT-base', chain: 'base', chainWhole: 1e6, telegraph: ok(1e6, 1e6), issuance: 'bridged', issuanceEvidence: 'l1Token() on Base returns the Ethereum USDT contract' }], aave: [{ key: 'yield-USDT-ethereum', chain: 'ethereum', chainApyPct: 3.1, availableUsd: 100_000_000, telegraph: agreement(310, 3.1, 15, 0.5) }] }),
    USDS: coin('USDS', 0.985), PYUSD: coin('PYUSD', 0.9995) },
  pools: [{ key: 'pool-curve-pyusd-usdc', label: 'Curve PYUSD/USDC', chainUsd: 30_000_000, perCoinUsd: { PYUSD: 10_000_000, USDC: 20_000_000 }, telegraph: agreement(null, 3e7, 10) }],
  psm: { pocketUsdc: 8_000_000, tinPct: 0, toutPct: 0 }, baseWithdrawalDelaySec: 86_400,
  settlement: [{ chain: 'ethereum', usdPerTransfer: 0.42 }, { chain: 'base', usdPerTransfer: 0.002 }], ...over,
});

await t('rates: Aave RAY to APY, per-second savings rate, and a yield answered in percent or basis points', () => {
  assert.ok(Math.abs(aaveApyPct(29_929_802_495_739_143_977_608_915n) - 3.038) < 0.01);
  assert.ok(Math.abs(perSecondApyPct(1_000_000_001_182_641_576_793_209_935n) - 3.80) < 0.01);
  assert.equal(yieldAnswerPct(303), 3.03);
  assert.equal(yieldAnswerPct(3.03), 3.03);
});

await t('agreement: within tolerance is accepted, outside is rejected, a missing answer is unanswered', () => {
  assert.equal(agreement(100.4, 100, 0.5).status, 'agrees');
  assert.equal(agreement(153.6, 100, 0.5).status, 'disagrees');
  assert.equal(agreement(null, 100, 0.5).status, 'unanswered');
  assert.equal(gasAgreement(0.0101, 0.005).status, 'agrees'); // 0.01 gwei absolute slack on L2s
  assert.equal(gasAgreement(30, 3).status, 'disagrees');
});

await t('EX-3: USDT below the 100,000 USD minimum, bridged USDT on Base, PYUSD fee none', () => {
  const p = EXAMPLE_PORTFOLIOS.find((x) => x.id === 'EX-3')!;
  const { flags } = assessPortfolio(p, market());
  assert.ok(flags.some((f) => f.severity === 'act' && /below USDT's \$100,000 redemption minimum/.test(f.text)), flags.map((f) => f.text).join('\n'));
  assert.ok(flags.some((f) => f.topic === 'bridge' && /bridged token/.test(f.text) && /24 h/.test(f.text)));
  assert.ok(flags.some((f) => f.topic === 'redemption' && /PYUSD on Ethereum: redeemable with Paxos/.test(f.text) && /fee none/.test(f.text)));
});

await t('EX-2: a depegged USDS is "act", USDS has no issuer redemption so the PSM is measured, Aave shares are measured', () => {
  const p = EXAMPLE_PORTFOLIOS.find((x) => x.id === 'EX-2')!;
  const { flags } = assessPortfolio(p, market());
  assert.ok(flags.some((f) => f.severity === 'act' && f.topic === 'peg' && /USDS/.test(f.text) && /1\.50% off/.test(f.text)));
  assert.ok(flags.some((f) => f.topic === 'redemption' && /LitePSM/.test(f.text) && f.severity === 'watch')); // 3M of 8M = 37.5%
  assert.ok(flags.some((f) => f.topic === 'exposure' && /USDC on Ethereum \(supplied to Aave v3\)/.test(f.text) && f.severity === 'watch')); // 6M of 20M = 30% > 10%
  assert.equal(flags[0]!.severity, 'act');
});

await t('EX-1: the policy requires issuer redemption; a 70% single-issuer share is concentration; an exit larger than the pools is flagged', () => {
  const p = { ...EXAMPLE_PORTFOLIOS[0]!, holdings: [...EXAMPLE_PORTFOLIOS[0]!.holdings, { symbol: 'DAI' as const, chain: 'ethereum' as const, venue: 'wallet' as const, usd: 1 }] };
  const { flags, totals } = assessPortfolio(p, market());
  assert.equal(totals.byIssuer.USDC, 28_000_000);
  assert.ok(flags.some((f) => f.topic === 'concentration' && /USDC/.test(f.subject)));
  assert.ok(flags.some((f) => f.severity === 'act' && /DAI on Ethereum: the policy requires redemption with the issuer/.test(f.text)));
  assert.ok(flags.some((f) => f.topic === 'liquidity' && /PYUSD on Ethereum/.test(f.text))); // 4M of 10M pool PYUSD = 40%
  assert.equal(REDEMPTION.USDT.feeUsd(8_000_000), 8_000);
});

await t('information: a contradicted supply, a missing answer, an undated disclosure and a reserve below chain supply are uncertain; news words are watched', () => {
  const c = coin('USDC', 1, {
    supply: [{ key: 's', chain: 'ethereum', chainWhole: 4.5e10, telegraph: agreement(6.94e10, 4.5e10, 0.5), issuance: 'issuer-native', issuanceEvidence: '' }],
    reserve: { key: 'r', answeredRaw: 1e9, source: 'feed', error: null },
    news: { key: 'n', text: 'Circle froze addresses after an exploit', hits: newsHits('Circle froze addresses after an exploit') },
    disclosures: [{ symbol: 'USDC', topic: 'reserves', quote: 'q', asOf: null, url: 'https://example.invalid', marker: null, live: { status: 200, markerFound: null, error: null } }],
  });
  const f = informationFlags(c, '2026-11-30');
  assert.ok(f.some((x) => x.severity === 'uncertain' && /differs from the chain \(45000000000\) by 54/.test(x.text)));
  assert.ok(f.some((x) => /gives no date/.test(x.text)));
  assert.ok(f.some((x) => /less than the/.test(x.text)));
  assert.ok(f.some((x) => x.topic === 'news' && /exploit/.test(x.text)));
  assert.deepEqual(newsHits("Sky's USDS stablecoin shrinks 35% as $1.5 billion exits reserves after illicit-finance report; stUSDS crunch"), ['shrinks', 'exits', 'illicit', 'crunch']);
});

await t('reserve answers: micro-units as specified, whole units when the miner ignored the unit, aggregators are not attestations, one figure for many tokens is rejected', () => {
  assert.deepEqual(readReserve(69_295_125_419.6287, 49_317_000_406), { whole: 69_295_125_419.6287, unitNote: readReserve(69_295_125_419.6287, 49_317_000_406).unitNote });
  assert.match(readReserve(69_295_125_419.6287, 49_317_000_406).unitNote!, /read as whole units/);
  assert.equal(readReserve(2_754_709_360_000_000, 1_321_702_346).whole, 2_754_709_360);
  const agg = informationFlags(coin('PYUSD', 1, { reserve: { key: 'r', answeredRaw: 2_754_709_360_000_000, source: 'defillama', error: null } }), '2026-11-30');
  assert.ok(agg.some((x) => x.severity === 'uncertain' && /supply aggregator, not an attestation/.test(x.text)));
  const rep = repeatedAnswers([
    { key: 'a', subject: 'USDC on Ethereum', minerId: '154005', answered: 69_294_247_463 },
    { key: 'b', subject: 'USDT on Ethereum', minerId: '154005', answered: 69_294_474_409 },
    { key: 'c', subject: 'DAI on Ethereum', minerId: '154005', answered: 69_292_777_451 },
    { key: 'd', subject: 'USDS on Base', minerId: '4433', answered: 4_075_129 },
  ]);
  assert.equal(rep.length, 1);
  assert.deepEqual(rep[0]!.evidence, ['a', 'b', 'c']);
});

await t('buyer: an answer routed to a miner on the do-not-ask list is discarded, never used', async () => {
  const listed = [...BLOCKED_MINER_IDS][0]!;
  const fake = async (intent: string, params: Record<string, unknown>): Promise<TypedAnswer> => ({ intent, params, ok: true, fields: { total_supply: 1 }, fieldStatus: {}, latencyMs: 1, costUsd: 0.01, minerId: listed, minerName: 'listed miner' });
  const b = await createBuyer({ budgetUsd: 1, askFn: fake }).ask('k', 'l', 'I', {});
  assert.equal(b.ok, false); assert.equal(b.fields, null); assert.match(b.error!, /discarded/);
});

await t('buyer: never more than two asks in flight, and never past the budget', async () => {
  let open = 0, peak = 0;
  const fake = async (intent: string, params: Record<string, unknown>): Promise<TypedAnswer> => {
    open++; peak = Math.max(peak, open);
    await new Promise((r) => setTimeout(r, 10));
    open--;
    return { intent, params, ok: true, fields: { x: 1 }, fieldStatus: {}, latencyMs: 10, costUsd: 0.01 };
  };
  const b = createBuyer({ budgetUsd: 0.05, maxInFlight: 5, askFn: fake });
  const all = await Promise.all(Array.from({ length: 8 }, (_, i) => b.ask(`k${i}`, 'l', 'I', {})));
  assert.equal(peak, 2);
  assert.equal(all.filter((x) => x.ok).length, 5);
  assert.ok(all.filter((x) => !x.ok).every((x) => /budget/.test(x.error ?? '')));
  assert.equal(b.spentUsd(), 0.05);
});

// ---------- #54 settlement ----------
const A = (over: Partial<SettlementAgreement> = {}): SettlementAgreement => ({ id: 'T', label: 'EXAMPLE', chain: 'base', txHash: '0xaa', payee: '0x264bd8291fae1d75db2c5f573b07faa6715997b5', minUsdc: '3007.588864', why: '', ...over });
const E = (over: Partial<TxEvidence> = {}): TxEvidence => ({ chain: 'base', found: true, asked: ['a'], status: 'success', blockNumber: '100', blockTime: '2026-11-30T20:00:00.000Z', finalizedBlock: '200', final: true, transfers: [{ from: '0xbd', to: '0x264BD8291fae1d75db2c5f573b07faa6715997b5', raw: '3007588864' }], feeWei: '1', foundOn: [], source: 's', error: null, ...over });

await t('amounts: whole USDC strings to raw units and back', () => {
  assert.equal(usdcRaw('1000'), 1_000_000_000n);
  assert.equal(usdcRaw('5413.033344'), 5_413_033_344n);
  assert.equal(fmtUsdc(56_396_217n), '56.396217');
  assert.throws(() => usdcRaw('1.0000001'));
});

await t('delivered / short / reverted / wrong payee / late / not final / not found / on another chain', () => {
  assert.equal(decide(A(), E(), null).verdict, 'delivered');
  const short = decide(A({ minUsdc: '1000', payee: '0x09b9' as `0x${string}` }), E({ transfers: [{ from: '0x', to: '0x09B9', raw: '943603783' }] }), null);
  assert.equal(short.verdict, 'not_delivered'); assert.match(short.reasons[0]!, /56\.396217 short/);
  assert.equal(decide(A(), E({ status: 'reverted', transfers: [] }), null).verdict, 'not_delivered');
  const wrong = decide(A({ payee: '0x77b0d999195a301477494de535720b58fd085ab2' }), E(), null);
  assert.equal(wrong.verdict, 'not_delivered'); assert.match(wrong.reasons[0]!, /no USDC reached the payee/);
  assert.equal(decide(A({ deadline: '2026-11-30T19:00:00Z' }), E(), null).verdict, 'not_delivered');
  const pending = decide(A(), E({ final: false, finalizedBlock: '50' }), null);
  assert.equal(pending.verdict, 'needs_investigation'); assert.match(pending.reasons.join(' '), /not yet final/);
  assert.equal(decide(A(), E({ found: false, status: null, transfers: [] }), null).verdict, 'needs_investigation');
  const elsewhere = decide(A({ chain: 'arbitrum' }), E({ found: false, status: null, transfers: [], foundOn: ['base (block 1, success)'] }), null);
  assert.match(elsewhere.reasons[0]!, /exists on base/);
});

await t('a Telegraph answer that contradicts the chain is reported, and does not override it', () => {
  const ev = E();
  assert.equal(checkTxAnswer(ev, { status: 'confirmed', block_number: 100 }).consistent, true);
  const bad = checkTxAnswer(ev, { status: 'reverted', block_number: 99 });
  assert.equal(bad.consistent, false);
  const d = decide(A(), ev, bad);
  assert.equal(d.verdict, 'delivered'); assert.equal(d.telegraphConsistent, false);
  assert.ok(d.reasons.some((r) => /inconsistent with the chain/.test(r)));
  assert.equal(checkTxAnswer(E({ found: false, status: null }), { status: 'not_found' }).consistent, true);
});

await t('CCTP: delivered only when attested and the nonce is used on the destination', () => {
  const a = A({ payee: '0x8694405ea183a604a9ed5eb94020614c40beb947', minUsdc: '1242.201229', crossChain: { destChain: 'arbitrum', destDomain: 3 } });
  const burn = { amountRaw: '1242201229', mintRecipient: '0x0000000000000000000000008694405ea183a604a9ed5eb94020614c40beb947', destinationDomain: 3, maxFeeRaw: '0', minFinalityThreshold: 2000 };
  const c = { burn, attestation: { status: 'complete', nonce: '0x01', url: '', error: null }, destinationUsed: true, destinationSource: 's', destinationError: null };
  assert.equal(decideCrossChain(a, E(), c, null).verdict, 'delivered');
  assert.equal(decideCrossChain(a, E(), { ...c, destinationUsed: false }, null).verdict, 'needs_investigation');
  assert.equal(decideCrossChain(a, E(), { ...c, attestation: { ...c.attestation, status: 'pending_confirmations' } }, null).verdict, 'needs_investigation');
  assert.equal(decideCrossChain(a, E(), { ...c, burn: { ...burn, destinationDomain: 6 } }, null).verdict, 'not_delivered');
  assert.equal(decideCrossChain(a, E(), { ...c, burn: { ...burn, maxFeeRaw: '5000000' } }, null).verdict, 'not_delivered');
});

await t('cost: gas x price + L1 fee', () => {
  assert.equal(transferCostEth(62_000, 1_000_000_000n, 0n), 0.000062);
  assert.equal(transferCostEth(45_000, 5_000_000n, 1_460_862_812n), (45_000 * 5_000_000 + 1_460_862_812) / 1e18);
});

// ---------- #53 ERC-8183 ----------
await t('ABI: the selectors and event topics are the ones in job 10\'s transactions and receipts', () => {
  const sel = (n: string) => toFunctionSelector(ERC8183_ABI.find((x) => x.type === 'function' && x.name === n) as any);
  assert.equal(sel('createJob'), '0xbaf3ede2');
  assert.equal(sel('setBudget'), '0xf3302b89');
  assert.equal(sel('fund'), '0x1f989ec8');
  assert.equal(sel('submit'), '0x9e63798d');
  assert.equal(sel('complete'), '0xd75bbdf3');
  assert.equal(sel('reject'), '0x41dd26f5');
  assert.equal(sel('claimRefund'), '0x5b7baf64');
  const ev = (n: string) => toEventSelector(ERC8183_ABI.find((x) => x.type === 'event' && x.name === n) as any);
  assert.equal(ev('JobCreated'), '0x834a72f190664642fdcd90aae4371388adece09d5bbc96f411c84fc61b3e31aa');
  assert.equal(ev('JobCompleted'), '0x0fd54bd364fa9e67f17b091aefe930932c09fe7651cf5ad02c71a418f3341444');
  assert.equal(ev('PaymentReleased'), '0x21d71db5be59bb9fa133895586b7404307dd33fb93b16db09dc6f1d9d7d231b0');
  // job 10's submit calldata decodes to its deliverable hash
  const data = '0x9e63798d000000000000000000000000000000000000000000000000000000000000000a070d66872a1b546ddc3f60558b9aaf0103fc3b5656286945721c40a250efcf5200000000000000000000000000000000000000000000000000000000000000600000000000000000000000000000000000000000000000000000000000000000';
  const d = decodeFunctionData({ abi: ERC8183_ABI, data });
  assert.equal(d.functionName, 'submit');
  assert.equal((d.args as readonly unknown[])[1], '0x070d66872a1b546ddc3f60558b9aaf0103fc3b5656286945721c40a250efcf52');
  assert.equal(encodeFunctionData({ abi: ERC8183_ABI, functionName: 'submit', args: [10n, '0x070d66872a1b546ddc3f60558b9aaf0103fc3b5656286945721c40a250efcf52', '0x'] }), data);
});

await t('fixtures and settlement: incorrect flips sanctions, incomplete drops it; ACCEPTED completes, REJECTED/INCOMPLETE reject, REVIEW holds', () => {
  assert.equal(deliverable('correct').claims.length, 2);
  assert.equal(deliverable('incorrect').claims.find((c) => c.kind === 'sanctions')!.listed, true);
  assert.equal(deliverable('incomplete').claims.some((c) => c.kind === 'sanctions'), false);
  assert.deepEqual(['ACCEPTED', 'REJECTED', 'INCOMPLETE', 'REVIEW'].map(settlementFor), ['complete', 'reject', 'reject', 'hold']);
});

console.log(`\n${passed} passed`);
