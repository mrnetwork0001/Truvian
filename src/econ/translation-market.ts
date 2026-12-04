/**
 * Performance-based intelligence distribution (NVIDIA use case #17).
 *
 * An agent that needs translations discovers the competing providers on
 * Telegraph, buys the same tasks from each, measures them itself, publishes
 * the ranking, and then buys from the provider that measured best.
 *
 *  1. Discover (free reads, saved as they were read):
 *       GET {NODE}/engine/v1/intents/LANGUAGE_TRANSLATION_GENERAL   the intent and its params
 *       GET {NODE}/api/miners?intent=LANGUAGE_TRANSLATION_GENERAL   every provider, its price, status
 *       GET {NODE}/leaderboard/miners                                the node's current ranking
 *  2. Compete: the top MARKET_OTHERS (default 3) providers by node rank that
 *     are not Truvian's, plus Truvian's three (6234 NVIDIA Nemotron, 6266
 *     Hunyuan HY-MT2, 6267 Seed), each asked the same MARKET_TASKS FLORES-200
 *     sentences (default 8: two each into German, Spanish, Simplified Chinese
 *     and Japanese) by a pinned ask, POST /engine/ask/{registration id}, paid
 *     from the API key's test-USDC escrow. Truvian's do-not-ask list applies.
 *  3. Measure: corpus chrF against the professional references (a provider
 *     that did not answer a task scores it as an empty translation),
 *     completeness checks, price from the receipts, latency.
 *  4. Pick: the buyer takes the best measured provider whose price is within
 *     its limit and whose answers all arrived, and buys two held-out tasks
 *     from it, scored the same way.
 *
 *   npx tsx src/econ/translation-market.ts            (paid: providers x tasks + 2 asks)
 *   npx tsx src/econ/translation-market.ts --plan     (free: discovery and the plan only)
 *
 * Writes nvidia/market/results/market-<time>.json and .md.
 */
import 'dotenv/config';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { apiKeyBalanceUsd, askPinnedIntent, BLOCKED_MINER_IDS, type TypedAnswer } from '../shield/telegraph.js';
import { checkOutput, corpusChrf, fulfilled, percentile, sentenceChrf, type Target } from './metrics.js';
import { TARGET_NAME } from './providers.js';

const INTENT = 'LANGUAGE_TRANSLATION_GENERAL';
const NODE = (process.env.TELEGRAPH_NODE_URL ?? 'https://devnode.telegraphprotocol.com').replace(/\/+$/, '');
const OURS = new Map([['6234', 'NVIDIA Nemotron 3.5 Super 120B (NIM)'], ['6266', 'Tencent Hunyuan HY-MT2 7B'], ['6267', 'ByteDance Seed 2.0 Lite']]);
const OTHERS = Number(process.env.MARKET_OTHERS) > 0 ? Number(process.env.MARKET_OTHERS) : 3;
const N_TASKS = Number(process.env.MARKET_TASKS) > 0 ? Math.min(16, Number(process.env.MARKET_TASKS)) : 8;
const BUYER_MAX_PRICE_USD = 0.01;
const PLAN_ONLY = process.argv.includes('--plan');
const TARGETS: Target[] = ['de', 'es', 'zh', 'ja'];
const OUT = resolve('nvidia/market/results');

async function getJson(path: string): Promise<unknown> {
  const res = await fetch(`${NODE}${path}`, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`http ${res.status} from ${NODE}${path}`);
  return res.json();
}

// ---------------------------------------------------------------- 1. Discover
const readAt = new Date().toISOString();
const intentDef = await getJson(`/engine/v1/intents/${INTENT}`) as Record<string, any>;
const catalog = await getJson(`/api/miners?intent=${INTENT}`) as Array<Record<string, any>>;
const board = await getJson('/leaderboard/miners') as { epoch: number; intents: Record<string, Array<{ miner_slug: string; score: number; rank: number; activation_status?: string }>> };
const rows = board.intents[INTENT] ?? [];
const rankOf = new Map(rows.map((r) => [r.miner_slug, r]));

interface Provider { id: string; slug: string; name: string; ours: boolean; model: string | null; priceUsd: number; status: string; nodeRank: number | null; nodeScore: number | null; registeredAt: string | null; requestsServed: number | null; lastScoredEpoch: number | null }
const providers: Provider[] = catalog
  .filter((m) => Array.isArray(m.supported_intents) && m.supported_intents.includes(INTENT))
  .map((m) => {
    const r = rankOf.get(String(m.slug));
    return {
      id: String(m.id), slug: String(m.slug), name: String(m.name), ours: OURS.has(String(m.id)), model: OURS.get(String(m.id)) ?? null,
      priceUsd: Number(m.min_price_usdc) / 1e6, status: String(m.activation_status), nodeRank: r?.rank ?? null, nodeScore: r?.score ?? null,
      registeredAt: typeof m.registered_at === 'string' ? m.registered_at : null,
      requestsServed: typeof m.total_requests_served === 'number' ? m.total_requests_served : null,
      lastScoredEpoch: typeof m.last_scored_epoch === 'number' ? m.last_scored_epoch : null,
    };
  });

const eligible = (p: Provider) => p.status === 'active' && !BLOCKED_MINER_IDS.has(p.id) && Number.isFinite(p.priceUsd) && p.priceUsd <= BUYER_MAX_PRICE_USD;
const others = providers.filter((p) => !p.ours && eligible(p) && p.nodeRank !== null).sort((a, b) => a.nodeRank! - b.nodeRank!).slice(0, OTHERS);
const ours = [...OURS.keys()].map((id) => providers.find((p) => p.id === id)).filter((p): p is Provider => !!p && eligible(p));
const field = [...others, ...ours];

console.error(`epoch ${board.epoch}: ${rows.length} ranked of ${providers.length} listed for ${INTENT}`);
for (const p of field) console.error(`  ${p.ours ? 'ours ' : 'other'} ${p.id} ${p.slug} rank ${p.nodeRank ?? '-'} score ${p.nodeScore ?? '-'} $${p.priceUsd}`);

// The tasks: FLORES-200 devtest rows, none of them used in the earlier 4-task Telegraph sample (rows 3, 13, 23, 33)
const flores = readFileSync(resolve('nvidia/econ/data/flores200-devtest-40.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as Record<string, string>);
const pick = (i: number) => ({ row: 1 + 5 * i, target: TARGETS[i % 4]! });
const tasks = Array.from({ length: N_TASKS }, (_, i) => pick(i)).map(({ row, target }) => ({ id: flores[row]!.id!, row, target, text: flores[row]!.en!, reference: flores[row]![target]! }));
const heldOut = [{ row: 38, target: 'de' as Target }, { row: 39, target: 'ja' as Target }].map(({ row, target }) => ({ id: flores[row]!.id!, row, target, text: flores[row]!.en!, reference: flores[row]![target]! }));

const discovery = {
  readAt, node: NODE,
  intent: { name: intentDef.intent_name, family: intentDef.family, minerCount: intentDef.miner_count, params: intentDef.request?.params, fields: intentDef.response?.fields },
  leaderboard: { epoch: board.epoch, rows },
  providers,
};
mkdirSync(OUT, { recursive: true });
const stamp = readAt.replace(/[:.]/g, '-');
if (PLAN_ONLY) {
  writeFileSync(resolve(OUT, `plan-${stamp}.json`), `${JSON.stringify({ discovery, field, tasks, heldOut }, null, 2)}\n`);
  console.error(`plan: ${field.length} providers x ${tasks.length} tasks = ${field.length * tasks.length} asks, + ${heldOut.length} for the pick`);
  process.exit(0);
}
if (!process.env.TELEGRAPH_API_KEY) throw new Error('TELEGRAPH_API_KEY is not set');

// ---------------------------------------------------------------- 2. Compete
type Task = (typeof tasks)[number];
interface Answer { task: string; target: Target; ok: boolean; translation: string | null; chrf: number | null; fulfilled: boolean; missing: string[]; costUsd: number | null; latencyMs: number; minerId: string | null; signalHash: string | null; receipt: TypedAnswer['receipt'] | null; error: string | null }

async function ask(p: Provider, t: Task): Promise<Answer> {
  const a = await askPinnedIntent(p.id, INTENT, { text: t.text, target_language: TARGET_NAME[t.target] });
  const translation = typeof a.fields?.translation === 'string' && a.fields.translation.trim() ? a.fields.translation.trim() : null;
  const checks = translation === null ? null : checkOutput(translation, t.text, t.reference, t.target);
  return {
    task: t.id, target: t.target, ok: translation !== null, translation,
    chrf: translation === null ? null : Math.round(sentenceChrf(translation, t.reference) * 100) / 100,
    fulfilled: checks ? fulfilled(checks) : false, missing: checks?.missing ?? [],
    costUsd: a.costUsd ?? null, latencyMs: a.latencyMs, minerId: a.minerId ?? null, signalHash: a.signalHash ?? null, receipt: a.receipt ?? null,
    error: translation === null ? (a.error ?? 'no translation field in the answer') : null,
  };
}

const escrowBefore = await apiKeyBalanceUsd();
const started = Date.now();
// Providers in parallel, one ask in flight per provider
const answers = new Map<string, Answer[]>();
await Promise.all(field.map(async (p) => {
  const out: Answer[] = [];
  for (const t of tasks) {
    const a = await ask(p, t);
    console.error(`  ${p.slug} ${t.id} ${t.target}: ${a.ok ? `chrF ${a.chrf}` : `FAILED ${a.error?.slice(0, 100)}`} ${(a.latencyMs / 1000).toFixed(1)} s $${a.costUsd ?? '?'}`);
    out.push(a);
  }
  answers.set(p.id, out);
}));

// ---------------------------------------------------------------- 3. Measure
const r2 = (n: number | null) => (n === null ? null : Math.round(n * 100) / 100);
const measured = field.map((p) => {
  const as = answers.get(p.id)!;
  const lat = as.filter((a) => a.ok).map((a) => a.latencyMs / 1000);
  const paid = as.reduce((s, a) => s + (a.costUsd ?? 0), 0);
  return {
    provider: p,
    answered: as.filter((a) => a.ok).length,
    fulfilled: as.filter((a) => a.fulfilled).length,
    /** Corpus chrF over every task; an unanswered task counts as an empty translation */
    chrf: r2(corpusChrf(tasks.map((t, i) => ({ hyp: as[i]!.translation ?? '', ref: t.reference })))),
    /** Corpus chrF over the answered tasks only */
    chrfAnswered: as.some((a) => a.ok) ? r2(corpusChrf(tasks.map((t, i) => ({ hyp: as[i]!.translation ?? '', ref: t.reference })).filter((_, i) => as[i]!.ok))) : null,
    byLanguage: Object.fromEntries(TARGETS.map((g) => {
      const idx = tasks.map((t, i) => (t.target === g ? i : -1)).filter((i) => i >= 0);
      return [g, r2(corpusChrf(idx.map((i) => ({ hyp: as[i]!.translation ?? '', ref: tasks[i]!.reference }))))];
    })),
    paidUsd: Number(paid.toFixed(6)),
    receipts: as.filter((a) => a.receipt).length,
    p50s: r2(percentile(lat, 50)), p95s: r2(percentile(lat, 95)),
    answers: as,
  };
}).sort((a, b) => (b.chrf ?? -1) - (a.chrf ?? -1) || a.paidUsd - b.paidUsd);

// ---------------------------------------------------------------- 4. The buyer picks by measured performance
const policy = `best corpus chrF over all ${tasks.length} tasks, among providers that answered every task at no more than $${BUYER_MAX_PRICE_USD} a call`;
const chosen = measured.find((m) => m.answered === tasks.length && m.provider.priceUsd <= BUYER_MAX_PRICE_USD) ?? null;
const nodeTop = [...measured].filter((m) => m.provider.nodeRank !== null).sort((a, b) => a.provider.nodeRank! - b.provider.nodeRank!)[0] ?? null;
let pickRun: { provider: Provider; answers: Answer[]; chrf: number | null } | null = null;
if (chosen) {
  const as: Answer[] = [];
  for (const t of heldOut) {
    const a = await ask(chosen.provider, t);
    console.error(`  pick ${chosen.provider.slug} ${t.id} ${t.target}: ${a.ok ? `chrF ${a.chrf}` : `FAILED ${a.error}`}`);
    as.push(a);
  }
  pickRun = { provider: chosen.provider, answers: as, chrf: r2(corpusChrf(heldOut.map((t, i) => ({ hyp: as[i]!.translation ?? '', ref: t.reference })))) };
}
const escrowAfter = await apiKeyBalanceUsd();
const paidUsd = measured.reduce((s, m) => s + m.paidUsd, 0) + (pickRun?.answers.reduce((s, a) => s + (a.costUsd ?? 0), 0) ?? 0);

const result = {
  ranAt: readAt, finishedAt: new Date().toISOString(), minutes: Math.round((Date.now() - started) / 600) / 100,
  discovery, tasks, heldOut,
  ranking: measured.map((m, i) => ({ place: i + 1, ...m })),
  buyer: { policy, chosen: chosen ? { id: chosen.provider.id, slug: chosen.provider.slug, chrf: chosen.chrf } : null, nodeRankOne: nodeTop ? { id: nodeTop.provider.id, slug: nodeTop.provider.slug, nodeRank: nodeTop.provider.nodeRank, measuredPlace: measured.indexOf(nodeTop) + 1, chrf: nodeTop.chrf } : null, heldOut: pickRun },
  spend: { receiptsUsd: Number(paidUsd.toFixed(6)), escrowBeforeUsd: escrowBefore, escrowAfterUsd: escrowAfter, note: 'test USDC escrow (Season II devnode). Other Truvian apps pay from the same escrow, so the balance moves with them too; the receipts are this run\'s own spend.' },
};
writeFileSync(resolve(OUT, `market-${stamp}.json`), `${JSON.stringify(result, null, 2)}\n`);

// The readable table
const md: string[] = [`# Translation providers measured on Telegraph, ${readAt}`, ''];
md.push(`Node leaderboard epoch ${board.epoch}: ${rows.length} providers ranked for ${INTENT}, ${providers.length} listed. Same ${tasks.length} FLORES-200 tasks to every provider by pinned ask. Paid $${paidUsd.toFixed(2)} test USDC by receipts.`, '');
md.push('| Place | Provider | Registration | Ours | Node rank (score) | chrF, all tasks | chrF, answered | de | es | zh | ja | Answered | Fulfilled | Price per call | p50 s | p95 s |', '|---:|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
for (const [i, m] of measured.entries()) {
  const p = m.provider;
  md.push(`| ${i + 1} | ${p.name}${p.model ? ` (${p.model})` : ''} | ${p.id} | ${p.ours ? 'yes' : 'no'} | ${p.nodeRank === null ? 'not ranked' : `#${p.nodeRank} (${p.nodeScore})`} | **${m.chrf}** | ${m.chrfAnswered ?? '-'} | ${m.byLanguage.de} | ${m.byLanguage.es} | ${m.byLanguage.zh} | ${m.byLanguage.ja} | ${m.answered}/${tasks.length} | ${m.fulfilled}/${tasks.length} | $${p.priceUsd} | ${m.p50s ?? '-'} | ${m.p95s ?? '-'} |`);
}
md.push('', `**Buyer's pick** (${policy}): ${chosen ? `${chosen.provider.name} (${chosen.provider.id})` : 'none qualified'}.${pickRun ? ` Two held-out tasks bought from it: chrF ${pickRun.chrf} (${pickRun.answers.map((a) => `${a.task} ${a.target} ${a.ok ? a.chrf : 'failed'}`).join(', ')}).` : ''}${nodeTop ? ` The node's rank-1 provider, ${nodeTop.provider.name}, placed ${measured.indexOf(nodeTop) + 1} on these tasks.` : ''}`);
writeFileSync(resolve(OUT, `market-${stamp}.md`), `${md.join('\n')}\n`);
console.error(`\npaid $${paidUsd.toFixed(4)} by receipts (escrow $${escrowBefore} -> $${escrowAfter}) -> ${OUT}/market-${stamp}.json`);
