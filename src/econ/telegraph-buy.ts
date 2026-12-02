/**
 * Buys a sample of the benchmark's tasks through Telegraph and scores them
 * with the same metric: each task once routed (the node picks its ranked
 * miner for LANGUAGE_TRANSLATION_GENERAL) and once pinned to our NIM miner
 * (node id 7676, registration 6234). Puts the node's own ranking for the
 * intent next to the scores.
 *
 *   npx tsx src/econ/telegraph-buy.ts            (8 paid asks, one at a time)
 *
 * Paid from the API key's test-USDC escrow (TELEGRAPH_API_KEY). Writes
 * nvidia/econ/results/telegraph.json: every ask with its params, the miner
 * that answered, the payment receipt, the signal hash, latency, chrF and checks.
 * Params are the intent's request params (GET /engine/v1/intents/LANGUAGE_TRANSLATION,
 * read 2026-11-30): text and target_language, strings of at most 256 bytes.
 */
import 'dotenv/config';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { askPinnedIntent, askTypedIntent, intentRanking, type TypedAnswer } from '../shield/telegraph.js';
import { checkOutput, fulfilled, sentenceChrf } from './metrics.js';
import { TARGET_NAME, type Target } from './providers.js';

const INTENT = 'LANGUAGE_TRANSLATION_GENERAL';
const OUR_NODE_ID = '6234';
const DATA = resolve('nvidia/econ/data/flores200-devtest-40.jsonl');
// One task per target language, from different sentences (rows 3, 13, 23, 33 of the workload)
const SAMPLE: Array<{ row: number; target: Target }> = [{ row: 3, target: 'de' }, { row: 13, target: 'zh' }, { row: 23, target: 'ja' }, { row: 33, target: 'es' }];

function score(a: TypedAnswer, source: string, reference: string, target: Target) {
  const translation = typeof a.fields?.translation === 'string' ? a.fields.translation : null;
  const checks = translation === null ? null : checkOutput(translation, source, reference, target);
  return {
    ok: a.ok, error: a.error ?? null, minerId: a.minerId ?? null, minerName: a.minerName ?? null, servedRank: a.servedRank ?? null,
    costUsd: a.costUsd ?? null, receipt: a.receipt ?? null, signalHash: a.signalHash ?? null, latencyMs: a.latencyMs,
    fieldStatus: a.fieldStatus, fields: a.fields,
    chrf: translation === null ? null : Math.round(sentenceChrf(translation, reference) * 100) / 100,
    checks, fulfilled: checks ? fulfilled(checks) : false,
  };
}

const rows = readFileSync(DATA, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as Record<string, string>);
const ranking = await intentRanking(INTENT);
console.log(`ranking epoch ${ranking.epoch}: ${ranking.miners.map((m) => `#${m.rank} ${m.slug} (${m.minerId}) ${m.score}`).join(', ')}`);

const asks = [];
for (const s of SAMPLE) {
  const r = rows[s.row]!;
  const params = { text: r.en!, target_language: TARGET_NAME[s.target] };
  const question = `Translate into ${TARGET_NAME[s.target]}: ${r.en}`;
  // One ask in flight at a time
  const routed = await askTypedIntent(INTENT, params, question);
  console.log(`routed ${s.target}: ok=${routed.ok} miner=${routed.minerId} ${routed.minerName ?? ''} rank=${routed.servedRank ?? '-'} $${routed.costUsd ?? '?'} ${routed.error ?? ''}`);
  const pinned = await askPinnedIntent(OUR_NODE_ID, INTENT, params);
  console.log(`pinned ${s.target}: ok=${pinned.ok} miner=${pinned.minerId} $${pinned.costUsd ?? '?'} ${pinned.error ?? ''}`);
  asks.push({
    id: r.id, target: s.target, params, reference: r[s.target],
    routed: score(routed, r.en!, r[s.target]!, s.target),
    pinned7676: score(pinned, r.en!, r[s.target]!, s.target),
    direct: {} as Record<string, { output: string | null; chrf: number | null }>,
  });
}

// Every benchmark system called directly on the same tasks (results/raw), joined after the asks
const rawDir = resolve('nvidia/econ/results/raw');
const files = existsSync(rawDir) ? readdirSync(rawDir).filter((f) => f.endsWith('.jsonl')).sort() : [];
if (!files.length) console.log('no benchmark results in nvidia/econ/results/raw to compare with');
for (const f of files) {
  const recs = readFileSync(resolve(rawDir, f), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as { id: string; target: string; output: string | null; chrf: number | null });
  for (const a of asks) {
    const d = recs.find((x) => x.id === a.id && x.target === a.target);
    if (d) a.direct[f.replace(/\.jsonl$/, '')] = { output: d.output, chrf: d.chrf };
  }
}

const paid = asks.flatMap((a) => [a.routed, a.pinned7676]).reduce((t, x) => t + (x.costUsd ?? 0), 0);
writeFileSync(resolve('nvidia/econ/results/telegraph.json'), JSON.stringify({ ranAt: new Date().toISOString(), directNote: 'direct: the same task in the benchmark run (results/raw), joined after the asks', intent: INTENT, ranking, paidUsd: Math.round(paid * 1e6) / 1e6, asks }, null, 2) + '\n');
console.log(`paid $${paid.toFixed(4)} for ${asks.length * 2} asks -> nvidia/econ/results/telegraph.json`);
