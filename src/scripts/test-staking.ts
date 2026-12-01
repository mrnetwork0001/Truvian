/**
 * Staking use-case tests (no network): reward aggregation and miss
 * classification (#45), reconciliation identities, sync and proposal
 * expectations, the allocation scoring and policy (#46), the incident rules,
 * model-answer parsing and scoring (#47), and the Telegraph guard rails.
 * Reward rows are shaped as the beacon API returned them on 2026-12-01.
 *
 *   npx tsx src/scripts/test-staking.ts
 */
import { strict as assert } from 'node:assert';
import type { EpochRewards, RewardParts } from '../staking/beacon.js';
import {
  addEpoch, annualise, emptyAgg, expectedProposals, isqrt, poissonCdf, reconcileBalance, reconcileExited, seededSample, summarizeSet, syncRewardPerSlot,
} from '../staking/assure.js';
import { adjustmentsFromChanges, allocate, bech32Encode, effectiveExitDays, nakamoto, POLICY, realYield, relGap, scoreOption, type StakingOption } from '../staking/allocate.js';
import { INCIDENTS, parseDiagnosis, ruleDiagnosis, scoreDiagnosis, type Features } from '../staking/incidents.js';
import { BLOCKED_INTENTS, BLOCKED_MINER_IDS } from '../shield/telegraph.js';
import { TgLedger } from '../staking/tg.js';
import { LIDO_CREDENTIALS } from '../staking/lido.js';

let passed = 0;
const t = async (name: string, fn: () => void | Promise<void>) => { await fn(); passed++; console.log(`ok  ${name}`); };
const P = (head: number, target: number, source: number, inactivity = 0): RewardParts => ({ head, target, source, inactivity, inclusionDelay: 0 });
const EB = 32_000_000_000;

function rewards(epoch: number, rows: Record<number, RewardParts>): EpochRewards {
  // ideal row as the archive node returned it for epoch 493000 at 32 ETH (head 471-ish scale is irrelevant here)
  return { epoch, ideal: new Map([[EB, P(3000, 5600, 3000)]]), total: new Map(Object.entries(rows).map(([k, v]) => [Number(k), v])) };
}

await t('#45 attestation: a perfect vote earns the ideal; a missed one is penalised and counted', () => {
  const a = emptyAgg(1), b = emptyAgg(2), c = emptyAgg(3), d = emptyAgg(4);
  const rw = rewards(1, { 1: P(3000, 5600, 3000), 2: P(0, -5600, -3000), 3: P(0, 5600, -3000), 4: P(0, 5600, 3000) });
  for (const x of [a, b, c, d]) assert.ok(addEpoch(x, rw, EB));
  assert.equal(a.actualGwei, a.idealGwei);
  assert.equal(b.missed, 1); assert.equal(b.actualGwei, -8600);
  assert.equal(c.missed, 0); assert.equal(c.lateSource, 1);
  assert.equal(d.wrongHead, 1); assert.equal(d.missed, 0);
  const s = summarizeSet([a, b, c, d]);
  assert.equal(s.duties, 4); assert.equal(s.missed, 1); assert.equal(s.missedRate, 0.25); assert.equal(s.withMisses, 1);
  assert.equal(s.lostGwei, s.idealGwei - s.actualGwei);
  assert.equal(s.worst[0]!.index, 2);
});

await t('#45 attestation: an inactivity-leak epoch is counted but not classified as missed', () => {
  const a = emptyAgg(7);
  const rw: EpochRewards = { epoch: 200755, ideal: new Map([[EB, P(0, 0, 0)]]), total: new Map([[7, P(0, 0, 0, -1200)]]) };
  assert.ok(addEpoch(a, rw, EB));
  assert.equal(a.missed, 0); assert.equal(a.leakEpochs, 1); assert.equal(a.actualGwei, -1200);
});

await t('#45 attestation: a validator the node has no row for is not counted', () => {
  const a = emptyAgg(9);
  assert.equal(addEpoch(a, rewards(1, {}), EB), false);
  assert.equal(addEpoch(a, rewards(1, { 9: P(1, 1, 1) }), 2048 * 1e9), false); // no ideal row for that balance
  assert.equal(a.epochs, 0);
});

await t('#45 reconciliation: balance identity and Lido exited count', () => {
  const r = reconcileBalance({ index: 5, startGwei: 32_100_000_000, endGwei: 32_000_000_000, withdrawnGwei: 103_000_000, attestationGwei: 2_900_000, proposerGwei: 100_000, syncMember: false });
  assert.equal(r.residualGwei, 0);
  const x = reconcileExited(3, [10, 20, 30, Number.MAX_SAFE_INTEGER], 20);
  assert.deepEqual(x, { registryExited: 3, beaconExitedAtRef: 2, difference: 1, agrees: false });
  assert.equal(reconcileExited(2, [10, 20, 30], 20).agrees, true);
  assert.equal(LIDO_CREDENTIALS, '0x010000000000000000000000b9d7934878b5fb9610b3fe8a5e441e8fad7e293f');
});

await t('#45 spec arithmetic: integer square root, sync reward, expected proposals, luck', () => {
  assert.equal(isqrt(0n), 0n); assert.equal(isqrt(15n), 3n); assert.equal(isqrt(16n), 4n); assert.equal(isqrt(10n ** 18n), 10n ** 9n);
  // 44,416,372 ETH active (PublicNode, 2026-12-01): about 25.5k gwei a slot per sync member
  const r = syncRewardPerSlot(44_416_372_000_000_000n);
  assert.ok(r > 20_000n && r < 30_000n, String(r));
  assert.equal(expectedProposals(686 * EB, 44_416_372_000_000_000, 7200), (686 * 32 / 44_416_372) * 7200);
  assert.ok(Math.abs(poissonCdf(0, 2) - Math.exp(-2)) < 1e-12);
  assert.equal(poissonCdf(100, 1), 1);
  assert.ok(Math.abs(annualise(1, 100, 365.25 * 86400) - 0.01) < 1e-12);
});

await t('#45 baseline sample is reproducible and distinct', () => {
  const a = seededSample(50, 1000, 42), b = seededSample(50, 1000, 42), c = seededSample(50, 1000, 43);
  assert.deepEqual(a, b); assert.notDeepEqual(a, c);
  assert.equal(new Set(a).size, 50); assert.ok(a.every((x) => x >= 0 && x < 1000));
});

const opt = (o: Partial<StakingOption>): StakingOption => ({
  id: 'x', network: 'ethereum', label: 'x', apr: 0.03, aprSource: '', inflation: null, exitDays: 5, exitSource: '', dexLiquidityUsd: null,
  nakamoto: 10, stakeShare: null, performanceRatio: 1, performanceNote: '', ...o,
});

await t('#46 real yield, exit and eligibility', () => {
  assert.ok(Math.abs(realYield(0.1413, 0.1)! - (1.1413 / 1.1 - 1)) < 1e-12);
  assert.equal(realYield(0.03, null), 0.03);
  assert.equal(effectiveExitDays(opt({ exitDays: 5, dexLiquidityUsd: 193e6 })), 1);
  assert.equal(effectiveExitDays(opt({ exitDays: 5, dexLiquidityUsd: 2e6 })), 5);
  const slow = scoreOption(opt({ exitDays: 40 }));
  assert.equal(slow.eligible, false);
  assert.ok(slow.why.some((w) => w.includes('over the 30-day policy')));
  assert.equal(scoreOption(opt({ apr: null })).eligible, false);
  const big = scoreOption(opt({ stakeShare: 0.25 }));
  assert.equal(big.scores.decentralization, 0.25);
});

await t('#46 allocation: sums to one and respects the per-network cap', () => {
  const s = [
    scoreOption(opt({ id: 'a', network: 'ethereum', apr: 0.06 })), scoreOption(opt({ id: 'b', network: 'ethereum', apr: 0.06 })),
    scoreOption(opt({ id: 'c', network: 'solana', apr: 0.02 })), scoreOption(opt({ id: 'd', network: 'cosmos', apr: 0.02 })),
  ];
  const w = allocate(s);
  assert.ok(Math.abs(Object.values(w).reduce((x, y) => x + y, 0) - 1) < 0.01);
  assert.ok(w.a! + w.b! <= POLICY.maxPerNetwork + 0.002, JSON.stringify(w));
  assert.equal(allocate([scoreOption(opt({ id: 'z', exitDays: 99 }))]).z, 0);
});

await t('#46 sourced changes move scores only when live or scheduled', () => {
  const adj = adjustmentsFromChanges([
    { network: 'polygon', change: 'emission to 0%', status: 'scheduled', date: '2026', effect: 'reward_down', source: 'forum', evidence: ['0xabc'] },
    { network: 'polygon', change: 'idea', status: 'proposed', date: null, effect: 'risk_up', source: 'x', evidence: [] },
    { network: 'mars', change: 'n/a', status: 'live', date: null, effect: 'risk_up', source: 'x', evidence: [] },
  ], { polygon: ['pol'] });
  assert.equal(adj.length, 1); assert.equal(adj[0]!.dimension, 'reward'); assert.deepEqual(adj[0]!.optionIds, ['pol']);
  const before = scoreOption(opt({ id: 'pol' })), after = scoreOption(opt({ id: 'pol' }), adj);
  assert.ok(after.total < before.total);
  assert.ok(after.why.some((w) => w.includes('emission to 0%')));
});

await t('#46 helpers: Nakamoto coefficient, relative gap, bech32', () => {
  assert.equal(nakamoto([40, 30, 20, 10]), 1);
  assert.equal(nakamoto([10, 10, 10, 10, 10, 10]), 3);
  assert.equal(relGap(230, 229.8) < 0.01, true);
  // BIP-173 test vector: hrp "a", empty data
  assert.equal(bech32Encode('a', new Uint8Array()), 'a12uel5l');
  assert.ok(bech32Encode('cosmosvalcons', new Uint8Array(20)).startsWith('cosmosvalcons1qqqq'));
});

const F = (o: { net?: Partial<Features['network']>; coh?: Partial<NonNullable<Features['cohort']>> | null }): Features => ({
  epochs: [1, 2],
  network: { sample: 600, preMissedRate: 0.005, peakMissedRate: 0.006, windowMissedRate: 0.005, windowEffectiveness: 0.99, missedSlots: 1, slots: 64, preMissedSlotRate: 0.01, maxEpochsSinceFinality: 2, ...o.net },
  cohort: o.coh === null ? null : { name: 'op', validators: 3000, preMissedRate: 0.004, peakMissedRate: 0.005, windowMissedRate: 0.004, windowEffectiveness: 0.99, shareWithMisses: 0.05, elevatedEpochs: 0, lostEth: 0.01, slashedInWindow: 0, proposalDuties: 2, proposalsMissed: 0, ...o.coh },
});

await t('#47 rules: network spike, operator outage, slashing, quiet', () => {
  assert.deepEqual([ruleDiagnosis(F({ net: { peakMissedRate: 0.25 } })).scope, ruleDiagnosis(F({ net: { peakMissedRate: 0.25 } })).kind], ['network', 'client-bug']);
  assert.equal(ruleDiagnosis(F({ net: { maxEpochsSinceFinality: 9 } })).scope, 'network');
  const out = ruleDiagnosis(F({ coh: { peakMissedRate: 0.98, elevatedEpochs: 8 } }));
  assert.deepEqual([out.scope, out.kind], ['operator', 'infrastructure']);
  assert.equal(ruleDiagnosis(F({ coh: { slashedInWindow: 20, peakMissedRate: 0.9, elevatedEpochs: 5 } })).kind, 'slashing');
  assert.equal(ruleDiagnosis(F({})).scope, 'none');
  assert.equal(ruleDiagnosis(F({ coh: { peakMissedRate: 0.98, elevatedEpochs: 1 } })).scope, 'none'); // one bad epoch is not an outage
});

await t('#47 scoring and model-answer parsing', () => {
  const fus = INCIDENTS.find((i) => i.id === 'fusaka-prysm-2025-12-04')!;
  assert.deepEqual(scoreDiagnosis({ scope: 'network', kind: 'client-bug', client: 'Prysm', rootCause: '' }, fus), { scope: true, kind: true, client: true, points: 3, max: 3 });
  assert.equal(scoreDiagnosis({ scope: 'network', kind: 'client-bug', client: null, rootCause: 'a prysm bug' }, fus).client, true);
  assert.equal(scoreDiagnosis({ scope: 'network', kind: 'client-bug', client: 'Lighthouse', rootCause: '' }, fus).points, 2);
  const sf = INCIDENTS.find((i) => i.id === 'staking-facilities-2025-06-08')!;
  assert.equal(scoreDiagnosis({ scope: 'operator', kind: 'infrastructure', client: null, rootCause: '' }, sf).max, 2);
  const d = parseDiagnosis({ scope: 'operator', kind: 'weird', client: 'null', rootCause: 'x', confidence: '0.7' });
  assert.deepEqual(d, { scope: 'operator', kind: 'none', client: null, rootCause: 'x', confidence: 0.7 });
});

await t('#47 catalog: every incident is dated, cited and inside the beacon era', () => {
  const ids = new Set<string>();
  for (const i of INCIDENTS) {
    assert.ok(!ids.has(i.id)); ids.add(i.id);
    assert.ok(Date.parse(i.from) < Date.parse(i.to), i.id);
    assert.ok(Date.parse(i.from) > Date.parse('2020-12-01'));
    if (i.truth.scope !== 'none') assert.ok(i.sources.length > 0 && i.sources.every((s) => s.url.startsWith('https://')), i.id);
    if (i.truth.scope === 'operator') assert.ok(i.operatorId !== null && i.operatorName);
  }
  assert.ok(INCIDENTS.filter((i) => i.truth.scope === 'none').length >= 2);
});

await t('telegraph: blocked and own miners are never pinned; the budget caps asks', async () => {
  assert.ok(BLOCKED_MINER_IDS.has('2611217'));
  assert.ok(BLOCKED_INTENTS.size > 0);
  const l = new TgLedger(0.02, 0.6, 0);
  assert.equal(await l.pinned('test', '2611217', 'NEWS_SEARCH_GENERAL', { query: 'x' }), null);
  assert.equal(await l.pinned('test', '8453', 'ONCHAIN_TX_LOOKUP_GENERAL', {}), null);
  assert.equal(await l.pinned('test', '9004', 'NEWS_SEARCH_GENERAL', { query: 'x' }, 0.05), null); // above $0.02
  assert.equal(l.purchases.length, 0);
  assert.equal(new TgLedger(0.1, 0.6, 0.595).canSpend(0.01), false); // the cross-run cap
  assert.equal(new TgLedger(0.005, 0.6, 0).canSpend(0.01), false); // the run cap
});

console.log(`\n${passed} passed`);
