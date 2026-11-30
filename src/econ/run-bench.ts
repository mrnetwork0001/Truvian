/**
 * Runs the translation workload across every system and writes the results.
 *
 *   npx tsx src/econ/run-bench.ts [system ids, comma-separated]   (default: all)
 *   npx tsx src/econ/run-bench.ts --latency 10  (latency only: the first N German tasks
 *                                               per system, one call at a time across all
 *                                               systems, to results/latency.json)
 *   npx tsx src/econ/run-bench.ts --rescore    (no calls: re-score the saved outputs
 *                                               with the current metric and checks)
 *
 * Reads nvidia/econ/data/flores200-devtest-40.jsonl (40 sentences x en->de/es/zh/ja
 * = 160 tasks per system). Writes, per system, nvidia/econ/results/raw/<system>.jsonl
 * (every task: output, error, chrF, checks, latency, tokens, cost), then
 * nvidia/econ/results/summary.json and results.md from every raw file present.
 * A failed call is recorded with its error and counted as failed, never retried
 * into a fake answer. Needs NVIDIA_API_KEY, HUNYUAN_API_KEY (OpenRouter) and ARK_API_KEY.
 */
import 'dotenv/config';
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { checkOutput, fulfilled, percentile, sentenceChrf } from './metrics.js';
import { callCostUsd, PRICES_NOTE, SYSTEMS, type Target } from './providers.js';
import { markdownTable, summarize, type BenchRecord } from './report.js';

const DATA = resolve('nvidia/econ/data/flores200-devtest-40.jsonl');
const OUT = resolve('nvidia/econ/results');
const TARGETS: Target[] = ['de', 'es', 'zh', 'ja'];
const CONCURRENCY = 4;

interface Row { id: string; en: string; de: string; es: string; zh: string; ja: string }

async function pool<T>(items: T[], n: number, fn: (t: T) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) await fn(items[i++]!); }));
}

/** Re-score saved outputs in place: chrF, checks and fulfilled from the current metrics.ts. */
function rescore() {
  for (const f of readdirSync(join(OUT, 'raw')).filter((f) => f.endsWith('.jsonl'))) {
    const recs = readFileSync(join(OUT, 'raw', f), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as BenchRecord);
    for (const r of recs) {
      if (r.output === null) continue;
      r.chrf = Math.round(sentenceChrf(r.output, r.reference) * 100) / 100;
      r.checks = checkOutput(r.output, r.source, r.reference, r.target);
      r.fulfilled = fulfilled(r.checks);
    }
    writeFileSync(join(OUT, 'raw', f), recs.map((x) => JSON.stringify(x)).join('\n') + '\n');
  }
}

/**
 * The main run sends 4 calls at a time per system, all systems at once, so a
 * shared endpoint queues them (NVIDIA's free hosted API did: p50 about 30 s).
 * This measures each system alone, one call at a time, on the same German tasks.
 */
async function latencyOnly(n: number) {
  const rows = readFileSync(DATA, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as Row).slice(0, n);
  const out: Record<string, { calls: number; failed: number; errors: string[]; p50Ms: number | null; p95Ms: number | null; maxMs: number | null }> = {};
  const startedAt = new Date().toISOString();
  for (const sys of SYSTEMS) {
    const ms: number[] = [];
    const errors: string[] = [];
    for (const r of rows) {
      try { ms.push((await sys.call(r.en, 'de')).latencyMs); } catch (err) { errors.push(err instanceof Error ? err.message : String(err)); }
    }
    out[sys.id] = { calls: rows.length, failed: errors.length, errors, p50Ms: percentile(ms, 50), p95Ms: percentile(ms, 95), maxMs: ms.length ? Math.max(...ms) : null };
    console.log(sys.id, JSON.stringify(out[sys.id]));
  }
  writeFileSync(join(OUT, 'latency.json'), JSON.stringify({ ranAt: startedAt, from: 'development machine (not the miner server)', tasks: `first ${n} sentences, en->de, one call at a time`, systems: out }, null, 2) + '\n');
}

async function main() {
  if (process.argv[2] === '--latency') return latencyOnly(Number(process.argv[3] ?? 10));
  if (process.argv[2] === '--rescore') {
    rescore();
    writeSummary(JSON.parse(readFileSync(join(OUT, 'summary.json'), 'utf8')).ranAt as string);
    return;
  }
  const rows = readFileSync(DATA, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as Row);
  const wanted = process.argv[2]?.split(',').map((s) => s.trim());
  const systems = SYSTEMS.filter((s) => !wanted || wanted.includes(s.id));
  mkdirSync(join(OUT, 'raw'), { recursive: true });
  const startedAt = new Date().toISOString();

  await Promise.all(systems.map(async (sys) => {
    const tasks = rows.flatMap((r) => TARGETS.map((t) => ({ r, t })));
    const recs: BenchRecord[] = [];
    await pool(tasks, CONCURRENCY, async ({ r, t }) => {
      const reference = r[t];
      const base = { system: sys.id, id: r.id, target: t, source: r.en, reference };
      try {
        const c = await sys.call(r.en, t);
        const checks = checkOutput(c.text, r.en, reference, t);
        const cost = callCostUsd(sys, c);
        recs.push({ ...base, output: c.text, error: null, chrf: Math.round(sentenceChrf(c.text, reference) * 100) / 100, checks, fulfilled: fulfilled(checks), latencyMs: c.latencyMs, promptTokens: c.promptTokens, completionTokens: c.completionTokens, costUsd: cost, costBilled: c.billedUsd !== null, servedBy: c.servedBy, attempts: c.attempts });
      } catch (err) {
        recs.push({ ...base, output: null, error: err instanceof Error ? err.message : String(err), chrf: null, checks: null, fulfilled: false, latencyMs: null, promptTokens: null, completionTokens: null, costUsd: null, costBilled: false, servedBy: null, attempts: 4 });
      }
    });
    recs.sort((a, b) => (a.id + a.target).localeCompare(b.id + b.target));
    writeFileSync(join(OUT, 'raw', `${sys.id}.jsonl`), recs.map((x) => JSON.stringify(x)).join('\n') + '\n');
    const failed = recs.filter((x) => x.output === null).length;
    console.log(`${sys.id}: ${recs.length} tasks, ${failed} failed`);
  }));

  writeSummary(startedAt);
}

function writeSummary(startedAt: string) {
  // Summary over every system's raw file (so a re-run of one system keeps the others)
  const all: BenchRecord[] = [];
  for (const f of readdirSync(join(OUT, 'raw')).filter((f) => f.endsWith('.jsonl'))) {
    all.push(...readFileSync(join(OUT, 'raw', f), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as BenchRecord));
  }
  const summary = summarize(all);
  const meta = Object.fromEntries(SYSTEMS.map((s) => [s.id, { cloud: s.cloud, size: s.size, priceKind: !s.price ? 'no published price' : s.price.billed ? 'billed per call (OpenRouter usage.cost)' : s.cloud === 'NVIDIA' ? 'OpenRouter list price (our NIM calls were free)' : 'OpenRouter list price (stand-in for ModelArk)' }]));
  writeFileSync(join(OUT, 'summary.json'), JSON.stringify({
    ranAt: startedAt, workload: 'FLORES-200 devtest, 40 sentences x en->de/es/zh/ja (nvidia/econ/data)',
    metric: 'corpus chrF (char 6-grams, beta 2, sacrebleu 2.x formulation); fulfilled = non-empty, right script, numbers and names the reference keeps verbatim kept, length 0.4x-2.5x of the reference',
    prices: Object.fromEntries(SYSTEMS.map((s) => [s.id, s.price])), pricesNote: PRICES_NOTE, systems: summary,
  }, null, 2) + '\n');
  writeFileSync(join(OUT, 'results.md'), `# Results (run ${startedAt})\n\n${markdownTable(summary, meta)}\n\n${PRICES_NOTE.map((p) => `- ${p}`).join('\n')}\n`);
  console.log(markdownTable(summary, meta));
}

await main();
