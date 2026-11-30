/**
 * RPC assurance tests (no network): error classification, majority judging,
 * time-corrected head lags, log-set comparison, the per-provider summary and
 * score, and how Telegraph answers are judged against the provider majority.
 * Error texts are ones the providers really returned on 2026-11-30.
 */
import { strict as assert } from 'node:assert';
import { BLOCKED_MINER_IDS } from '../shield/telegraph.js';
import { adjustedLags, classifyError, latencyPoints, logDiff, logKey, majority, medianHead, percentile, summarize, type CycleRecord } from '../rpcAssurance/score.js';
import { blockedMiner, blockOf, canSpend, independentMiners, judgeBalance, judgeTxLookup } from '../rpcAssurance/telegraphCheck.js';
import { CHAINS, measuredProviders, TRANSFER_TOPIC } from '../rpcAssurance/providers.js';

let passed = 0;
const t = (name: string, fn: () => void) => { fn(); passed++; console.log(`ok  ${name}`); };

t('providers: at least five measured per chain, every excluded one says why', () => {
  for (const c of Object.values(CHAINS)) {
    assert.ok(measuredProviders(c.chain).length >= 5, c.chain);
    for (const x of c.candidates) if (!x.measured) assert.ok(x.excluded, x.url);
  }
  assert.equal(TRANSFER_TOPIC, '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef');
});

t('errors: real provider refusals are classified', () => {
  assert.equal(classifyError({ rpcCode: 15, message: 'rpc 15: You reached Public endpoint rate limit, please upgrade to paid plan' }), 'rate_limited');
  assert.equal(classifyError({ httpStatus: 429, message: 'HTTP 429, not JSON' }), 'rate_limited');
  assert.equal(classifyError({ rpcCode: -32011, message: 'rpc -32011: request limit reached' }), 'rate_limited');
  assert.equal(classifyError({ rpcCode: 35, message: 'rpc 35: ranges over 100 blocks are not supported on free plan' }), 'unsupported');
  assert.equal(classifyError({ rpcCode: -32602, message: 'rpc -32602: Archive requests require a personal token.' }), 'unsupported');
  assert.equal(classifyError({ rpcCode: 27, message: 'rpc 27: Unknown state. First available state is 1' }), 'unsupported');
  assert.equal(classifyError({ rpcCode: -32601, message: 'rpc -32601: rpc method is not whitelisted' }), 'unsupported');
  assert.equal(classifyError({ rpcCode: -32005, message: 'rpc -32005: Log response size exceeded. Maximum allowed number of requested blocks is 1000' }), 'unsupported');
  assert.equal(classifyError({ message: 'The operation was aborted due to timeout', aborted: true }), 'timeout');
  assert.equal(classifyError({ rpcCode: -32603, message: 'rpc -32603: Remote Error' }), 'rpc_error');
  assert.equal(classifyError({ message: 'fetch failed' }), 'network');
  assert.equal(classifyError({ httpStatus: 200, message: 'error: Method "eth_call" is not available for unregistered accounts. Please visit https://zan.top/ and register to unlock more.' }), 'unsupported');
});

t('majority: a dissenter is named, failures are not dissent, a tie is no majority', () => {
  const m = majority({ a: '1', b: '1', c: '2', d: null });
  assert.deepEqual([m.value, m.votes, m.answered, m.dissenters, m.failed], ['1', 2, 3, ['c'], ['d']]);
  const tie = majority({ a: 'x', b: 'x', c: 'y', d: 'y' });
  assert.equal(tie.value, null);
  assert.deepEqual(tie.dissenters, []);
  assert.equal(majority({ a: null }).value, null);
});

t('percentile and median head', () => {
  assert.equal(percentile([5, 1, 4, 2, 3], 50), 3);
  assert.equal(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 100], 95), 100);
  assert.equal(percentile([], 50), null);
  assert.equal(medianHead([10, null, 12, 11, 9]), 10);
});

t('head lags: a late reply is not counted as behind or ahead; a stale node is', () => {
  // Base, 2 s blocks. "late" answered 10 s after the others with a head 5 blocks higher: it is level, not ahead.
  const lags = adjustedLags({
    a: { head: 100, doneMs: 200, ms: 150 }, b: { head: 100, doneMs: 250, ms: 200 },
    late: { head: 105, doneMs: 10_200, ms: 10_150 }, stale: { head: 88, doneMs: 220, ms: 180 }, down: { head: null, doneMs: 10_000, ms: 10_000 },
  }, 2);
  assert.deepEqual(lags, { a: 0, b: 0, late: 0, stale: 12, down: null });
});

t('logs: compared as sets; missing and extra entries are counted', () => {
  const l = (b: number, i: number, h: string) => ({ blockNumber: `0x${b.toString(16)}`, logIndex: `0x${i.toString(16)}`, transactionHash: h });
  const maj = logKey([l(10, 1, '0xAA'), l(10, 0, '0xaa'), l(11, 3, '0xbb')]);
  assert.equal(maj, logKey([l(11, 3, '0xbb'), l(10, 0, '0xaa'), l(10, 1, '0xaa')]));
  assert.deepEqual(logDiff(maj, logKey([l(10, 0, '0xaa'), l(12, 0, '0xcc')])), { missing: 2, extra: 1 });
});

t('summary: availability leaves out range probes and unsupported requests; dissents lower the score', () => {
  const ok = (method: string, ms = 100) => ({ method, ok: true, ms });
  const rec: CycleRecord = {
    version: 'truvian-rpc-assurance/1', cycle: 1, startedAt: 'x', finishedAt: 'y',
    chains: [{
      chain: 'base', chainId: 8453, startedAt: 'x', finishedAt: 'y', maxHeads: [100], finalizedBlock: 90, stateBlock: 95, sampleTx: '0x1', headRounds: [],
      checks: [
        { check: 'balance(quiet)@state', majority: '5', votes: 2, answered: 3, dissenters: [{ provider: 'B', value: '6' }], failed: [] },
        { check: 'receipt', majority: 'r', votes: 2, answered: 2, dissenters: [], failed: [{ provider: 'C', error: 'timeout' }] },
      ],
      providers: [
        { provider: 'A', url: 'a', calls: [ok('eth_call'), ok('eth_call', 200), { method: 'eth_getLogs(range)', ok: false, ms: 50, error: { kind: 'unsupported', detail: 'range' } }], lags: [0], finalized: 90, logRanges: [{ blocks: 10, ok: true, logs: 0 }, { blocks: 50, ok: false, error: 'rpc -32600: You can make eth_getLogs requests with up to a 10 block range' }], stateAtFinalized: true },
        { provider: 'B', url: 'b', calls: [ok('eth_call'), { method: 'eth_call', ok: false, ms: 9000, error: { kind: 'rate_limited', detail: '429' } }], lags: [5], finalized: 90, logRanges: [{ blocks: 10, ok: false, error: 'rpc 15: You reached Public endpoint rate limit' }], stateAtFinalized: false },
        { provider: 'C', url: 'c', calls: [ok('eth_call'), { method: 'eth_getTransactionReceipt', ok: false, ms: 10000, error: { kind: 'timeout', detail: 't' } }], lags: [null], finalized: null, logRanges: [], stateAtFinalized: null },
      ],
      telegraph: [],
    }],
  };
  const s = summarize([rec], { base: 2 });
  const by = Object.fromEntries(s.map((p) => [p.provider, p]));
  assert.equal(by.A!.availability, 1);
  assert.equal(by.A!.errors.unsupported, 1);
  assert.equal(by.A!.maxRangeServed, 10);
  assert.equal(by.A!.minRangeRefused, 50);
  assert.equal(by.B!.availability, 0.5);
  assert.equal(by.B!.minRangeRefused, null); // a rate-limited range probe is not a range limit
  assert.equal(by.B!.freshShare, 0);
  assert.equal(by.B!.dissents, 1);
  assert.deepEqual(by.B!.dissentChecks, ['balance(quiet)@state']);
  assert.equal(by.C!.judged, 1); // it failed the receipt, so it is judged only on the balance (which it answered with the majority)
  assert.ok(by.A!.score > by.B!.score && by.A!.score > by.C!.score, JSON.stringify(s.map((p) => [p.provider, p.score])));
  assert.equal(latencyPoints(300), 10);
  assert.equal(latencyPoints(3000), 0);
  assert.equal(latencyPoints(1650), 5);
});

t('telegraph: own miners and blocked miners are never checkers; budget stops at the cap', () => {
  const m = (slug: string, priceUsd = 0.01) => ({ minerId: slug, slug, name: slug, rank: 1, score: 0.1, priceUsd });
  assert.deepEqual(independentMiners([m('truvian-onchain-truth'), m('zk-txcontext'), m('dear', 0.5)]).map((x) => x.slug), ['zk-txcontext']);
  const listed = [...BLOCKED_MINER_IDS][0]!;
  assert.deepEqual(independentMiners([{ ...m('listed'), minerId: listed }, m('txlens')]).map((x) => x.slug), ['txlens']);
  assert.equal(blockedMiner({ minerId: listed }), true);
  assert.equal(blockedMiner({ minerId: '9002', name: 'TxLens' }), false);
  assert.equal(canSpend({ maxAsks: 2, maxUsd: 1, asks: 2, spentUsd: 0 }), false);
  assert.equal(canSpend({ maxAsks: 9, maxUsd: 0.05, asks: 4, spentUsd: 0.05 }), false);
  assert.equal(canSpend({ maxAsks: 9, maxUsd: 0.05, asks: 4, spentUsd: 0.04 }), true);
});

t('telegraph: a tx lookup confirms the majority block and contradicts a dissenter', () => {
  const rc = (block: string) => JSON.stringify({ status: '0x1', blockNumber: block });
  assert.equal(blockOf(64441882), '64441882');
  assert.equal(blockOf('64441882'), '64441882');
  assert.equal(blockOf('0x3d75f5a'), '64446298');
  assert.equal(blockOf('soon'), null);
  const j = judgeTxLookup('64441882', rc('64441882'), [{ provider: 'X', raw: 'null' }, { provider: 'Y', raw: rc('64441882') }]);
  assert.deepEqual(j, { majority: '64441882', confirmsMajority: true, contradicts: ['X'] });
  assert.equal(judgeTxLookup('1', rc('2'), []).confirmsMajority, false);
  assert.equal(judgeTxLookup(null, rc('2'), []).confirmsMajority, null);
});

t('telegraph: a whole-unit balance is compared to the wei majority at 6 decimals', () => {
  assert.deepEqual(judgeBalance(1.234567, '1234567000000000000'), { majority: '1.234567', confirmsMajority: true, answered: '1.234567' });
  assert.equal(judgeBalance('1.2346', '1234567000000000000').confirmsMajority, false);
  assert.equal(judgeBalance(undefined, '1').confirmsMajority, null);
});

console.log(`\n${passed} passed`);
