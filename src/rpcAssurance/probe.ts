/**
 * One measurement cycle on one chain (P2P.org use case #49): every measured
 * provider is read for the same things, and each reading is judged against
 * the majority (src/rpcAssurance/score.ts) and against Truvian's
 * archive-agreement truth code (src/truth: two archive endpoints run by
 * different operators must agree).
 *
 * Per provider and cycle, about 25 small JSON-RPC calls:
 *  - 3 head rounds (eth_blockNumber, all providers at once, 15 s apart): freshness
 *  - eth_getBlockByNumber("finalized"): the finality it reports
 *  - at the majority's finalized block F: the block (hash, tx count), the
 *    receipt of one transaction in it, and the logs of a busy pool over the
 *    window ending at F: correctness and completeness of history
 *  - at the state block S (majority head less stateDepth): block hash, the
 *    native balance of WETH and of a quiet address, USDC totalSupply() and
 *    balanceOf(pool): correctness of state
 *  - eth_getBalance at F: whether it serves state that old
 *  - eth_getLogs over the chain's range sizes with a topic that matches
 *    almost nothing: its range limit
 *  - a burst of 12 light calls, 4 at a time: latency under a small workload
 */
import { encodeFunctionData, parseAbi, type PublicClient } from 'viem';
import { twoAgree } from '../truth/agree.js';
import { receiptArchives, type CurrentChain } from '../truth/endpoints.js';
import { CHAINS, measuredProviders, TRANSFER_TOPIC, UPGRADED_TOPIC, type AssuranceChain, type Candidate } from './providers.js';
import { adjustedLags, classifyError, logDiff, logKey, majority, medianHead, type Call, type ChainCycle, type CheckResult, type ProviderCycle } from './score.js';

const ERC20 = parseAbi(['function totalSupply() view returns (uint256)', 'function balanceOf(address) view returns (uint256)']);
const TIMEOUT_MS = 10_000;
const HEAD_ROUNDS = 3;
const HEAD_GAP_MS = 15_000;
/** Pause before each of a provider's sequential reads: free endpoints are read politely */
const PACE_MS = 200;

class RpcFailure extends Error {
  constructor(public readonly kind: ReturnType<typeof classifyError>, detail: string) { super(detail); }
}

/**
 * One JSON-RPC call, timed and recorded; throws RpcFailure on anything but a
 * result. A method recorded as "eth_getLogs(range)" is sent as eth_getLogs:
 * the suffix marks a range-limit probe, left out of availability and latency.
 */
async function rpc(url: string, calls: Call[], method: string, params: unknown[]): Promise<any> {
  const t = performance.now();
  let httpStatus: number | undefined;
  try {
    const res = await fetch(url, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: method.replace(/\(range\)$/, ''), params }), signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    httpStatus = res.status;
    const text = await res.text();
    let body: any;
    try { body = JSON.parse(text); } catch { throw Object.assign(new Error(`HTTP ${res.status}, not JSON`), { httpStatus: res.status }); }
    // ZAN answers a refusal as {"status":200,"error":"<text>"}: an error that is a string, not a JSON-RPC error object
    if (typeof body?.error === 'string') throw Object.assign(new Error(`error: ${body.error.slice(0, 140)}`), { httpStatus: res.status });
    if (body?.error) throw Object.assign(new Error(`rpc ${body.error.code}: ${String(body.error.message ?? '').slice(0, 120)}`), { rpcCode: Number(body.error.code), httpStatus: res.status });
    if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { httpStatus: res.status });
    if (!('result' in (body ?? {}))) throw new Error('no result in reply');
    calls.push({ method, ok: true, ms: Math.round(performance.now() - t) });
    return body.result;
  } catch (err: any) {
    const detail = String(err?.message ?? err).slice(0, 160);
    const kind = classifyError({ httpStatus: err?.httpStatus ?? (httpStatus && httpStatus >= 400 ? httpStatus : undefined), rpcCode: err?.rpcCode, message: detail, aborted: err?.name === 'TimeoutError' || err?.name === 'AbortError' });
    calls.push({ method, ok: false, ms: Math.round(performance.now() - t), error: { kind, detail } });
    throw new RpcFailure(kind, detail);
  }
}

const hex = (n: number | bigint) => `0x${BigInt(n).toString(16)}`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function attempt<T>(fn: () => Promise<T>): Promise<{ ok: true; value: T } | { ok: false; error: string }> {
  try { return { ok: true, value: await fn() }; } catch (err: any) { return { ok: false, error: String(err?.message ?? err).slice(0, 160) }; }
}

interface ProviderState {
  c: Candidate;
  calls: Call[];
  heads: Array<number | null>;
  finalized: number | null;
  readings: Record<string, { ok: true; value: string } | { ok: false; error: string }>;
  logRanges: ProviderCycle['logRanges'];
  stateAtFinalized: boolean | null;
  stateAtFinalizedError?: string;
}

/** Receipt fields that must be identical everywhere (l1Fee on OP-stack chains such as Base) */
function receiptKey(r: any): string {
  if (r === null) return 'null';
  return JSON.stringify({
    status: r.status, blockNumber: r.blockNumber && BigInt(r.blockNumber).toString(), blockHash: r.blockHash?.toLowerCase(),
    from: r.from?.toLowerCase(), to: r.to?.toLowerCase() ?? null, gasUsed: r.gasUsed && BigInt(r.gasUsed).toString(),
    effectiveGasPrice: r.effectiveGasPrice && BigInt(r.effectiveGasPrice).toString(), logs: Array.isArray(r.logs) ? r.logs.length : null,
    ...(r.l1Fee !== undefined ? { l1Fee: BigInt(r.l1Fee).toString() } : {}),
  });
}

export interface CycleOptions {
  /** Skip the archive-agreement truth reads (tests, dry runs) */
  noTruth?: boolean;
}

/** Run one cycle on a chain. Never throws for a provider's failure; those are the measurement. */
export interface ChainCycleRun {
  cycle: ChainCycle;
  /** The full majority value of each check (the cycle record keeps them shortened), for the Telegraph step */
  majority: Record<string, string | null>;
  /** Each provider's full reading per check, when it answered */
  readings: Record<string, Record<string, string>>;
}

export async function runChainCycle(chain: AssuranceChain, opts: CycleOptions = {}): Promise<ChainCycleRun> {
  const spec = CHAINS[chain];
  const startedAt = new Date().toISOString();
  const states: ProviderState[] = measuredProviders(chain).map((c) => ({ c, calls: [], heads: [], finalized: null, readings: {}, logRanges: [], stateAtFinalized: null }));

  // 1. Head rounds: every provider at the same moment
  const maxHeads: Array<number | null> = [];
  const lagsPer: Array<Record<string, number | null>> = [];
  const headRounds: ChainCycle['headRounds'] = [];
  for (let round = 0; round < HEAD_ROUNDS; round++) {
    if (round > 0) await sleep(HEAD_GAP_MS);
    const t0 = performance.now();
    const heads = await Promise.all(states.map(async (s) => {
      const r = await attempt(() => rpc(s.c.url, s.calls, 'eth_blockNumber', []));
      const h = r.ok && typeof r.value === 'string' ? Number(BigInt(r.value)) : null;
      s.heads.push(h);
      const doneMs = performance.now() - t0;
      return [s.c.provider, { head: h, doneMs, ms: s.calls.at(-1)?.ms ?? doneMs }] as const;
    }));
    lagsPer.push(adjustedLags(Object.fromEntries(heads), spec.blockSeconds));
    headRounds.push(Object.fromEntries(heads.map(([who, r]) => [who, { head: r.head, ms: Math.round(r.ms), doneMs: Math.round(r.doneMs) }])));
    const known = heads.map(([, r]) => r.head).filter((h): h is number => h !== null);
    maxHeads.push(known.length ? Math.max(...known) : null);
  }

  // 2. Finalized block, as each reports it; F is the majority's
  await Promise.all(states.map(async (s) => {
    const r = await attempt(() => rpc(s.c.url, s.calls, 'eth_getBlockByNumber', ['finalized', false]));
    s.finalized = r.ok && r.value?.number ? Number(BigInt(r.value.number)) : null;
  }));
  const finMaj = majority(Object.fromEntries(states.map((s) => [s.c.provider, s.finalized])), String);
  const F = finMaj.value ?? medianHead(states.map((s) => s.finalized));
  const lastHeads = states.map((s) => s.heads[s.heads.length - 1] ?? null);
  const head = medianHead(lastHeads);
  const S = head === null ? null : head - spec.stateDepth;

  // 3. The reference block's transactions, from the first provider that serves it, to pick a sample transaction
  let sampleTx: string | null = null;
  if (F !== null) {
    for (const s of states) {
      const r = await attempt(() => rpc(s.c.url, s.calls, 'eth_getBlockByNumber', [hex(F), false]));
      if (r.ok && Array.isArray(r.value?.transactions) && r.value.transactions.length > 0) {
        const txs: string[] = r.value.transactions;
        sampleTx = txs[Math.min(5, txs.length - 1)]!;
        break;
      }
    }
  }

  // 4. Everything else, per provider (providers in parallel, each provider's calls in order)
  const toKey = (n: number) => String(n);
  await Promise.all(states.map(async (s) => {
    const u = s.c.url;
    const read = async (check: string, fn: () => Promise<string>) => { await sleep(PACE_MS); s.readings[check] = await attempt(fn); };
    if (F !== null) {
      await read('block@finalized', async () => {
        const b = await rpc(u, s.calls, 'eth_getBlockByNumber', [hex(F), false]);
        if (!b) return 'null';
        return JSON.stringify({ hash: b.hash, txs: b.transactions?.length ?? null, stateRoot: b.stateRoot });
      });
      if (sampleTx) await read('receipt', async () => receiptKey(await rpc(u, s.calls, 'eth_getTransactionReceipt', [sampleTx])));
      await read('logs(USDC Transfer,window)', async () => {
        const logs = await rpc(u, s.calls, 'eth_getLogs', [{ address: spec.usdc, topics: [TRANSFER_TOPIC], fromBlock: hex(F - spec.logsWindow + 1), toBlock: hex(F) }]);
        if (!Array.isArray(logs)) throw new Error('logs reply is not a list');
        return logKey(logs);
      });
    }
    if (S !== null) {
      const at = hex(S);
      await read('block@state', async () => (await rpc(u, s.calls, 'eth_getBlockByNumber', [at, false]))?.hash ?? 'null');
      await read('balance(WETH)@state', async () => BigInt(await rpc(u, s.calls, 'eth_getBalance', [spec.weth, at])).toString());
      await read('balance(quiet)@state', async () => BigInt(await rpc(u, s.calls, 'eth_getBalance', [spec.quiet, at])).toString());
      await read('USDC.totalSupply@state', async () => BigInt(await rpc(u, s.calls, 'eth_call', [{ to: spec.usdc, data: encodeFunctionData({ abi: ERC20, functionName: 'totalSupply' }) }, at])).toString());
      await read('USDC.balanceOf(pool)@state', async () => BigInt(await rpc(u, s.calls, 'eth_call', [{ to: spec.usdc, data: encodeFunctionData({ abi: ERC20, functionName: 'balanceOf', args: [spec.pool] }) }, at])).toString());
    }
    if (F !== null) {
      const r = await attempt(() => rpc(u, s.calls, 'eth_getBalance', [spec.quiet, hex(F)]));
      s.stateAtFinalized = r.ok;
      if (!r.ok) s.stateAtFinalizedError = r.error;
      for (const blocks of spec.logRanges) {
        const lr = await attempt(() => rpc(u, s.calls, 'eth_getLogs(range)', [{ address: spec.usdc, topics: [UPGRADED_TOPIC], fromBlock: hex(F - blocks + 1), toBlock: hex(F) }]));
        s.logRanges.push(lr.ok ? { blocks, ok: true, logs: Array.isArray(lr.value) ? lr.value.length : -1 } : { blocks, ok: false, error: lr.error });
      }
    }
    // Small concurrent workload: 12 light calls, 4 at a time
    const light: Array<[string, unknown[]]> = [
      ['eth_blockNumber', []], ['eth_getBalance', [spec.weth, 'latest']], ['eth_call', [{ to: spec.usdc, data: encodeFunctionData({ abi: ERC20, functionName: 'totalSupply' }) }, 'latest']],
      ['eth_getBlockByNumber', ['latest', false]],
    ];
    for (let batch = 0; batch < 3; batch++) await Promise.all(light.map(([m, p]) => attempt(() => rpc(u, s.calls, m, p))));
  }));

  // 5. Judge each check against the majority
  const checks: CheckResult[] = [];
  const checkNames = [...new Set(states.flatMap((s) => Object.keys(s.readings)))];
  for (const name of checkNames) {
    const m = majority(Object.fromEntries(states.map((s) => {
      const r = s.readings[name];
      return [s.c.provider, r && r.ok ? r.value : null];
    })), (v) => v);
    const dissenters = m.dissenters.map((who) => {
      const r = states.find((s) => s.c.provider === who)!.readings[name] as { ok: true; value: string };
      const d: CheckResult['dissenters'][number] = { provider: who, value: short(r.value) };
      if (name.startsWith('logs') && m.value !== null) {
        const diff = logDiff(m.value, r.value);
        d.detail = `${diff.missing} log(s) missing, ${diff.extra} extra, against the majority's ${m.value ? m.value.split(',').length : 0}`;
      }
      return d;
    });
    const failed = m.failed.map((who) => {
      const r = states.find((s) => s.c.provider === who)!.readings[name];
      return { provider: who, error: r && !r.ok ? r.error : 'not read' };
    });
    checks.push({ check: name, majority: m.value === null ? null : short(name.startsWith('logs') ? `${m.value ? m.value.split(',').length : 0} logs` : m.value), votes: m.votes, answered: m.answered, dissenters, failed });
  }
  // Keep the full majority value of the checks Telegraph or the truth code compare against
  const majorityOf = (name: string): string | null => {
    const m = majority(Object.fromEntries(states.map((s) => { const r = s.readings[name]; return [s.c.provider, r && r.ok ? r.value : null]; })), (v) => v);
    return m.value;
  };

  // 6. Truvian's archive-agreement truth on the same reads
  if (!opts.noTruth) {
    const truthChain = chain as CurrentChain;
    const archives = receiptArchives(truthChain);
    const truthRead = async (check: string, fn: (c: PublicClient) => Promise<string>) => {
      const row = checks.find((c) => c.check === check);
      if (!row) return;
      try {
        const got = await twoAgree(archives, (e) => fn(e.client), { key: (v) => v, show: short, what: 'archive reads' });
        const maj = majorityOf(check);
        row.truth = { value: short(got.value), agreedBy: got.agreed_by, error: null, matchesMajority: maj === null ? null : got.value === maj };
      } catch (err: any) {
        row.truth = { value: null, agreedBy: null, error: String(err?.message ?? err).slice(0, 200), matchesMajority: null };
      }
    };
    if (S !== null) {
      await truthRead('balance(quiet)@state', async (c) => (await c.getBalance({ address: spec.quiet, blockNumber: BigInt(S) })).toString());
      await truthRead('USDC.totalSupply@state', async (c) => (await c.readContract({ address: spec.usdc, abi: ERC20, functionName: 'totalSupply', blockNumber: BigInt(S) })).toString());
    }
    if (F !== null) {
      await truthRead('block@finalized', async (c) => {
        const b = await c.getBlock({ blockNumber: BigInt(F) });
        return JSON.stringify({ hash: b.hash, txs: b.transactions.length, stateRoot: b.stateRoot });
      });
      if (sampleTx) {
        await truthRead('receipt', async (c) => {
          const raw = await c.request({ method: 'eth_getTransactionReceipt', params: [sampleTx as `0x${string}`] });
          return receiptKey(raw);
        });
      }
    }
  }

  const providers: ProviderCycle[] = states.map((s) => {
    const out: ProviderCycle = {
      provider: s.c.provider, url: s.c.url, calls: s.calls,
      lags: lagsPer.map((l) => l[s.c.provider] ?? null),
      finalized: s.finalized, logRanges: s.logRanges, stateAtFinalized: s.stateAtFinalized,
    };
    if (s.stateAtFinalizedError) out.stateAtFinalizedError = s.stateAtFinalizedError;
    return out;
  });
  const cycle: ChainCycle = {
    chain, chainId: spec.chainId, startedAt, finishedAt: new Date().toISOString(), maxHeads,
    finalizedBlock: F, stateBlock: S, sampleTx, headRounds, checks, providers, telegraph: [],
  };
  const readings: Record<string, Record<string, string>> = {};
  for (const n of checkNames) {
    readings[n] = {};
    for (const s of states) { const r = s.readings[n]; if (r && r.ok) readings[n]![s.c.provider] = r.value; }
  }
  return { cycle, majority: Object.fromEntries(checkNames.map((n) => [n, majorityOf(n)])), readings };
}

function short(v: string): string {
  return v.length > 240 ? `${v.slice(0, 237)}...` : v;
}
