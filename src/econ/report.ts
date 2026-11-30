/**
 * Pure summary of benchmark records: one row per system with correctness
 * (corpus chrF), completeness (share fulfilled), failure rate, latency and
 * cost per fulfilled task. No network; tested in test-econ.ts.
 */
import { corpusChrf, percentile, type Checks } from './metrics.js';

export interface BenchRecord {
  system: string;
  id: string;
  target: 'de' | 'es' | 'zh' | 'ja';
  source: string;
  reference: string;
  /** null when the call failed */
  output: string | null;
  error: string | null;
  chrf: number | null;
  checks: Checks | null;
  fulfilled: boolean;
  latencyMs: number | null;
  promptTokens: number | null;
  completionTokens: number | null;
  /** USD for the call (billed or tokens x list price), null when unknown */
  costUsd: number | null;
  costBilled: boolean;
  servedBy: string | null;
  attempts: number;
}

export interface SummaryRow {
  system: string;
  tasks: number;
  failed: number;
  failureRate: number;
  fulfilled: number;
  fulfilledRate: number;
  /** Corpus chrF over every answered task, by target and overall (mean of the four pairs) */
  chrf: Record<string, number>;
  chrfMean: number;
  p50Ms: number | null;
  p95Ms: number | null;
  completionTokensPerTask: number | null;
  totalCostUsd: number | null;
  costPerFulfilledUsd: number | null;
  /** chrF of the system relative to the best system's mean chrF, 0..1 */
  relativeToBest?: number;
}

const round = (x: number, d: number) => Math.round(x * 10 ** d) / 10 ** d;

export function summarize(records: BenchRecord[]): SummaryRow[] {
  const bySystem = new Map<string, BenchRecord[]>();
  for (const r of records) bySystem.set(r.system, [...(bySystem.get(r.system) ?? []), r]);
  const rows: SummaryRow[] = [];
  for (const [system, rs] of bySystem) {
    const answered = rs.filter((r) => r.output !== null);
    const chrf: Record<string, number> = {};
    for (const t of ['de', 'es', 'zh', 'ja'] as const) {
      const pairs = answered.filter((r) => r.target === t).map((r) => ({ hyp: r.output!, ref: r.reference }));
      if (pairs.length) chrf[t] = round(corpusChrf(pairs), 2);
    }
    const vals = Object.values(chrf);
    const lat = answered.map((r) => r.latencyMs!).filter((x) => x !== null);
    const tok = answered.map((r) => r.completionTokens).filter((x): x is number => x !== null);
    const costs = rs.map((r) => r.costUsd);
    const costKnown = rs.every((r) => r.output === null || r.costUsd !== null);
    const total = costKnown ? costs.reduce<number>((a, c) => a + (c ?? 0), 0) : null;
    const fulfilled = rs.filter((r) => r.fulfilled).length;
    rows.push({
      system,
      tasks: rs.length,
      failed: rs.length - answered.length,
      failureRate: round((rs.length - answered.length) / rs.length, 4),
      fulfilled,
      fulfilledRate: round(fulfilled / rs.length, 4),
      chrf,
      chrfMean: vals.length ? round(vals.reduce((a, b) => a + b, 0) / vals.length, 2) : 0,
      p50Ms: percentile(lat, 50),
      p95Ms: percentile(lat, 95),
      completionTokensPerTask: tok.length ? round(tok.reduce((a, b) => a + b, 0) / tok.length, 1) : null,
      totalCostUsd: total === null ? null : round(total, 6),
      costPerFulfilledUsd: total === null || fulfilled === 0 ? null : round(total / fulfilled, 8),
    });
  }
  const best = Math.max(...rows.map((r) => r.chrfMean));
  for (const r of rows) r.relativeToBest = best > 0 ? round(r.chrfMean / best, 3) : 0;
  return rows.sort((a, b) => b.chrfMean - a.chrfMean);
}

const usd = (x: number | null, d = 6) => (x === null ? 'unknown' : `$${x.toFixed(d)}`);

export function markdownTable(rows: SummaryRow[], meta: Record<string, { cloud: string; size: string; priceKind: string }>): string {
  const head = '| System | Cloud | Size | chrF de | chrF es | chrF zh | chrF ja | **mean chrF** | vs best | fulfilled | failed | p50 s | p95 s | out tokens/task | cost per 1,000 fulfilled | price basis |\n|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|';
  const lines = rows.map((r) => {
    const m = meta[r.system]!;
    const per1k = r.costPerFulfilledUsd === null ? 'unknown' : usd(r.costPerFulfilledUsd * 1000, 4);
    return `| ${r.system} | ${m.cloud} | ${m.size} | ${r.chrf.de ?? '-'} | ${r.chrf.es ?? '-'} | ${r.chrf.zh ?? '-'} | ${r.chrf.ja ?? '-'} | **${r.chrfMean}** | ${Math.round((r.relativeToBest ?? 0) * 100)}% | ${r.fulfilled}/${r.tasks} | ${r.failed} | ${r.p50Ms === null ? '-' : (r.p50Ms / 1000).toFixed(2)} | ${r.p95Ms === null ? '-' : (r.p95Ms / 1000).toFixed(2)} | ${r.completionTokensPerTask ?? '-'} | ${per1k} | ${m.priceKind} |`;
  });
  return [head, ...lines].join('\n');
}
