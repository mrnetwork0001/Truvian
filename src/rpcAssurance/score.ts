/**
 * The scoring and aggregation rules of the RPC assurance probe (#49). Pure:
 * no network, so they are tested in src/scripts/test-rpc-assurance.ts.
 *
 * A cycle reads the same things from every provider of a chain. Each check is
 * then judged against the majority of the providers that answered: a provider
 * that answered something else DISSENTS, one that did not answer FAILED. A
 * value held by no more than half of the answering providers is NO_MAJORITY,
 * and nobody is marked wrong on it.
 */

/**
 * Why a call failed. `unsupported` is the provider declining a request its
 * plan does not serve (a log range over its limit, state older than it keeps,
 * a method it does not expose): a completeness limit, not downtime, so it is
 * left out of availability.
 */
export type ErrorKind = 'timeout' | 'rate_limited' | 'unsupported' | 'http' | 'rpc_error' | 'network' | 'bad_response';

/** One JSON-RPC call as it happened */
export interface Call {
  method: string;
  ok: boolean;
  ms: number;
  error?: { kind: ErrorKind; detail: string };
}

/** Classify a failed call. Pure. */
export function classifyError(input: { httpStatus?: number; rpcCode?: number; message: string; aborted?: boolean }): ErrorKind {
  const m = input.message.toLowerCase();
  if (input.aborted || /timeout|timed out|aborted/.test(m)) return 'timeout';
  if (/block range|blocks range|range too large|ranges? over|range greater|query range|requested blocks|response size|archive|personal token|not whitelisted|not supported|no longer available|unknown state|missing trie|method not found|not available for|unregistered|register to unlock|does not exist\/is not available/.test(m)) return 'unsupported';
  if (input.httpStatus === 429 || input.rpcCode === -32005 || input.rpcCode === -32029 || /rate.?limit|too many requests|limit reached|limit exceeded|quota|usage limit/.test(m)) return 'rate_limited';
  if (input.httpStatus !== undefined && input.httpStatus >= 400) return 'http';
  if (input.rpcCode !== undefined) return 'rpc_error';
  if (/fetch failed|econn|enotfound|socket|network/.test(m)) return 'network';
  return 'bad_response';
}

export interface Majority<T> {
  /** The value more than half of the answering providers returned, or null */
  value: T | null;
  /** How many answering providers returned it */
  votes: number;
  answered: number;
  /** Providers that answered a different value */
  dissenters: string[];
  /** Providers that did not answer */
  failed: string[];
}

/**
 * The majority reading of one check across providers. `readings` maps a
 * provider to its value (null when it did not answer); `key` is what must
 * be identical. Ties and pluralities are not a majority. Pure.
 */
export function majority<T>(readings: Record<string, T | null>, key: (v: T) => string = (v) => JSON.stringify(v)): Majority<T> {
  const groups = new Map<string, { value: T; who: string[] }>();
  const failed: string[] = [];
  for (const [who, v] of Object.entries(readings)) {
    if (v === null || v === undefined) { failed.push(who); continue; }
    const k = key(v);
    const g = groups.get(k);
    if (g) g.who.push(who); else groups.set(k, { value: v, who: [who] });
  }
  const answered = Object.keys(readings).length - failed.length;
  const sorted = [...groups.values()].sort((a, b) => b.who.length - a.who.length);
  const top = sorted[0];
  if (!top || top.who.length * 2 <= answered) {
    return { value: null, votes: top?.who.length ?? 0, answered, dissenters: [], failed: failed.sort() };
  }
  const dissenters = sorted.slice(1).flatMap((g) => g.who).sort();
  return { value: top.value, votes: top.who.length, answered, dissenters, failed: failed.sort() };
}

/** The p-th percentile (0..100) by nearest rank; null for no samples. Pure. */
export function percentile(samples: number[], p: number): number | null {
  if (samples.length === 0) return null;
  const s = [...samples].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil((p / 100) * s.length));
  return s[Math.min(rank, s.length) - 1]!;
}

/** Each provider's lag behind the highest head observed in the same round, in blocks; null when it gave no head. Pure. */
export function headLags(heads: Record<string, number | null>): Record<string, number | null> {
  const known = Object.values(heads).filter((h): h is number => typeof h === 'number');
  const max = known.length ? Math.max(...known) : null;
  const out: Record<string, number | null> = {};
  for (const [who, h] of Object.entries(heads)) out[who] = h === null || max === null ? null : max - h;
  return out;
}

/** One head reading: the block and when the reply arrived, in ms after the round started, and how long the call took. */
export interface HeadReading { head: number | null; doneMs: number; ms: number }

/**
 * Lags corrected for when each reply was produced, conservatively: a head was
 * read some time between the call's start and its reply, so projected back
 * to the round's start it lies between head - done/blockTime and
 * head - start/blockTime. The reference is the highest lower bound (a head
 * the chain had certainly reached), and a provider's lag is the reference
 * less its upper bound, rounded and never below 0: a slow reply is never
 * counted as behind (or ahead) for blocks produced while it was in flight. Pure.
 */
export function adjustedLags(readings: Record<string, HeadReading>, blockSeconds: number): Record<string, number | null> {
  const perMs = 1 / (blockSeconds * 1000);
  const lower: number[] = [];
  for (const r of Object.values(readings)) if (r.head !== null) lower.push(r.head - r.doneMs * perMs);
  const ref = lower.length ? Math.max(...lower) : null;
  const out: Record<string, number | null> = {};
  for (const [who, r] of Object.entries(readings)) {
    if (r.head === null || ref === null) { out[who] = null; continue; }
    const upper = r.head - Math.max(0, r.doneMs - r.ms) * perMs;
    out[who] = Math.max(0, Math.round(ref - upper));
  }
  return out;
}

/** The value at the median position of the answered heads (lower median), the head state reads are anchored to. Pure. */
export function medianHead(heads: Array<number | null>): number | null {
  const s = heads.filter((h): h is number => typeof h === 'number').sort((a, b) => a - b);
  if (s.length === 0) return null;
  return s[Math.floor((s.length - 1) / 2)]!;
}

/** A canonical digest of a log list: order-independent set of (block, logIndex, tx). Pure. */
export function logKey(logs: Array<{ blockNumber: string; logIndex: string; transactionHash: string }>): string {
  return logs.map((l) => `${BigInt(l.blockNumber)}:${BigInt(l.logIndex)}:${l.transactionHash.toLowerCase()}`).sort().join(',');
}

/** What a dissenting log list lacks and adds compared with the majority's. Pure. */
export function logDiff(majorityKey: string, theirs: string): { missing: number; extra: number } {
  const a = new Set(majorityKey ? majorityKey.split(',') : []);
  const b = new Set(theirs ? theirs.split(',') : []);
  let missing = 0; let extra = 0;
  for (const x of a) if (!b.has(x)) missing++;
  for (const x of b) if (!a.has(x)) extra++;
  return { missing, extra };
}

// ---------------------------------------------------------------------------
// The record of one cycle on one chain
// ---------------------------------------------------------------------------

export interface CheckResult {
  check: string;
  /** The majority value, as compared (shortened for display) */
  majority: string | null;
  votes: number;
  answered: number;
  dissenters: Array<{ provider: string; value: string; detail?: string }>;
  failed: Array<{ provider: string; error: string }>;
  /** The archive-agreement truth reading (src/truth), when one was taken */
  truth?: { value: string | null; agreedBy: string[] | null; error: string | null; matchesMajority: boolean | null };
}

export interface ProviderCycle {
  provider: string;
  url: string;
  calls: Call[];
  /** Lag in blocks per head round; null when no head that round */
  lags: Array<number | null>;
  /** Finalized block it reported */
  finalized: number | null;
  /** eth_getLogs range sizes it served, and the ones it refused, with the refusal */
  logRanges: Array<{ blocks: number; ok: boolean; logs?: number; error?: string }>;
  /** Whether it served eth_getBalance at the finalized block (state older than most full nodes keep) */
  stateAtFinalized: boolean | null;
  stateAtFinalizedError?: string;
}

export interface TelegraphCheck {
  reason: string;
  intent: string;
  params: Record<string, unknown>;
  minerId: string | null;
  minerName: string | null;
  /** The field compared and the values */
  field: string;
  answered: string | null;
  majority: string | null;
  /** Telegraph's answer equals the provider majority; null when it gave none or the comparison is not exact */
  confirmsMajority: boolean | null;
  /** Which dissenting providers it contradicts (their value differs from Telegraph's) */
  contradicts: string[];
  receipt: string | null;
  signal: string | null;
  costUsd: number | null;
  error: string | null;
  note?: string;
}

export interface ChainCycle {
  chain: string;
  chainId: number;
  startedAt: string;
  finishedAt: string;
  /** Highest head seen per round */
  maxHeads: Array<number | null>;
  finalizedBlock: number | null;
  stateBlock: number | null;
  sampleTx: string | null;
  /** Raw heads per round, with each call's time */
  headRounds: Array<Record<string, { head: number | null; ms: number; doneMs?: number }>>;
  checks: CheckResult[];
  providers: ProviderCycle[];
  telegraph: TelegraphCheck[];
}

export interface CycleRecord {
  version: 'truvian-rpc-assurance/1';
  cycle: number;
  startedAt: string;
  finishedAt: string;
  chains: ChainCycle[];
}

// ---------------------------------------------------------------------------
// Aggregation over many cycles
// ---------------------------------------------------------------------------

export interface ProviderSummary {
  chain: string;
  provider: string;
  url: string;
  cycles: number;
  calls: number;
  /** Share of calls that returned a result, 0..1, leaving out range probes and requests the provider declines as unsupported */
  availability: number;
  errors: Partial<Record<ErrorKind, number>>;
  /** Head rounds where it was within the chain's fresh tolerance, 0..1 */
  freshShare: number | null;
  maxLagBlocks: number | null;
  meanLagBlocks: number | null;
  p50ms: number | null;
  p95ms: number | null;
  /** Checks answered and judged against a majority */
  judged: number;
  /** Checks where it answered differently from the majority */
  dissents: number;
  dissentChecks: string[];
  /** eth_getLogs consistency: windows where its logs differed */
  logsMismatches: number;
  /** Largest range served and smallest refused, over all cycles */
  maxRangeServed: number | null;
  minRangeRefused: number | null;
  stateAtFinalizedShare: number | null;
  /** 0..100: availability 30, freshness 20, correctness 30, latency 10, completeness 10 */
  score: number;
}

/**
 * A failed call's kind, as recorded, except that a refusal whose text the
 * current rules read as unsupported counts as unsupported: improvements to
 * the rules apply to runs already on disk. Pure.
 */
export function kindOf(c: Call): ErrorKind {
  if (!c.error) return 'bad_response';
  return classifyError({ message: c.error.detail }) === 'unsupported' ? 'unsupported' : c.error.kind;
}

/** Latency points: 10 at p95 <= 300 ms, 0 at >= 3000 ms, linear between. Pure. */
export function latencyPoints(p95: number | null): number {
  if (p95 === null) return 0;
  if (p95 <= 300) return 10;
  if (p95 >= 3000) return 0;
  return 10 * (3000 - p95) / 2700;
}

/** Summarise every provider of every chain over the cycles given. Pure. */
export function summarize(records: CycleRecord[], freshBlocks: Record<string, number>): ProviderSummary[] {
  const acc = new Map<string, {
    chain: string; provider: string; url: string; cycles: number; calls: Call[]; lags: number[]; rounds: number; fresh: number;
    judged: number; dissents: number; dissentChecks: Set<string>; logsMismatches: number; served: number[]; refused: number[];
    stateYes: number; stateKnown: number;
  }>();
  for (const r of records) {
    for (const c of r.chains) {
      const tol = freshBlocks[c.chain] ?? 0;
      for (const p of c.providers) {
        const k = `${c.chain}|${p.provider}`;
        let a = acc.get(k);
        if (!a) acc.set(k, (a = { chain: c.chain, provider: p.provider, url: p.url, cycles: 0, calls: [], lags: [], rounds: 0, fresh: 0, judged: 0, dissents: 0, dissentChecks: new Set(), logsMismatches: 0, served: [], refused: [], stateYes: 0, stateKnown: 0 }));
        a.cycles++;
        a.calls.push(...p.calls);
        for (const l of p.lags) {
          a.rounds++;
          if (l === null) continue;
          a.lags.push(l);
          if (l <= tol) a.fresh++;
        }
        // A range counts as refused only when the provider declined it; a timeout or rate limit says nothing about its limit
        for (const lr of p.logRanges) {
          if (lr.ok) a.served.push(lr.blocks);
          else if (classifyError({ message: lr.error ?? '' }) === 'unsupported') a.refused.push(lr.blocks);
        }
        if (p.stateAtFinalized !== null) { a.stateKnown++; if (p.stateAtFinalized) a.stateYes++; }
      }
      for (const chk of c.checks) {
        if (chk.majority === null) continue;
        const answeredBy = new Set<string>();
        const failed = new Set(chk.failed.map((f) => f.provider));
        for (const p of c.providers) if (!failed.has(p.provider)) answeredBy.add(p.provider);
        for (const who of answeredBy) {
          const a = acc.get(`${c.chain}|${who}`);
          if (!a) continue;
          a.judged++;
          if (chk.dissenters.some((d) => d.provider === who)) {
            a.dissents++;
            a.dissentChecks.add(chk.check);
            if (chk.check.startsWith('logs')) a.logsMismatches++;
          }
        }
      }
    }
  }
  const out: ProviderSummary[] = [];
  for (const a of acc.values()) {
    const errors: Partial<Record<ErrorKind, number>> = {};
    for (const c of a.calls) if (!c.ok && c.error) errors[kindOf(c)] = (errors[kindOf(c)] ?? 0) + 1;
    const service = a.calls.filter((c) => !c.method.endsWith('(range)') && kindOf(c) !== 'unsupported');
    const ok = service.filter((c) => c.ok);
    const ms = ok.map((c) => c.ms);
    const availability = service.length ? ok.length / service.length : 0;
    const freshShare = a.rounds ? a.fresh / a.rounds : null;
    const correct = a.judged ? 1 - a.dissents / a.judged : 0;
    const p95 = percentile(ms, 95);
    const stateShare = a.stateKnown ? a.stateYes / a.stateKnown : null;
    const rangeShare = a.served.length + a.refused.length ? a.served.length / (a.served.length + a.refused.length) : 0;
    const completeness = 0.5 * rangeShare + 0.5 * (stateShare ?? 0);
    const score = 30 * availability + 20 * (freshShare ?? 0) + 30 * correct + latencyPoints(p95) + 10 * completeness;
    out.push({
      chain: a.chain, provider: a.provider, url: a.url, cycles: a.cycles, calls: a.calls.length,
      availability: round(availability, 4), errors, freshShare: freshShare === null ? null : round(freshShare, 4),
      maxLagBlocks: a.lags.length ? Math.max(...a.lags) : null,
      meanLagBlocks: a.lags.length ? round(a.lags.reduce((t, x) => t + x, 0) / a.lags.length, 2) : null,
      p50ms: percentile(ms, 50), p95ms: p95, judged: a.judged, dissents: a.dissents, dissentChecks: [...a.dissentChecks].sort(),
      logsMismatches: a.logsMismatches,
      maxRangeServed: a.served.length ? Math.max(...a.served) : null,
      minRangeRefused: a.refused.length ? Math.min(...a.refused) : null,
      stateAtFinalizedShare: stateShare === null ? null : round(stateShare, 4),
      score: round(score, 1),
    });
  }
  return out.sort((x, y) => x.chain.localeCompare(y.chain) || y.score - x.score);
}

function round(x: number, d: number): number {
  const f = 10 ** d;
  return Math.round(x * f) / f;
}
