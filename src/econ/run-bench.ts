/**
 * Runs the translation workload across every system and writes the results.
 *
 *   npx tsx src/econ/run-bench.ts [system ids, comma-separated]   (default: all)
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
import { checkOutput, fulfilled, sentenceChrf } from './metrics.js';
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

async function main() {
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
        recs.push({ ...base, output: null, error: err instanceof Error ? err.message : String(err), chrf: null, checks: null, fulfilled: false, latencyMs: null, promptTokens: null, completionTokens: null, costUsd: null, costBilled: false, servedBy: null, attempts: 3 });
      }
    });
    recs.sort((a, b) => (a.id + a.target).localeCompare(b.id + b.target));
    writeFileSync(join(OUT, 'raw', `${sys.id}.jsonl`), recs.map((x) => JSON.stringify(x)).join('\n') + '\n');
    const failed = recs.filter((x) => x.output === null).length;
    console.log(`${sys.id}: ${recs.length} tasks, ${failed} failed`);
  }));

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
