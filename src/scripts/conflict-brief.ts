/**
 * Mission 05 (Conflict Intelligence): build a priced country brief that
 * checks reported claims against observations, or verify one.
 *
 *   npx tsx src/scripts/conflict-brief.ts [topic.json]        build (default conflict/topics/iran-hormuz.json)
 *   npx tsx src/scripts/conflict-brief.ts --verify <brief.json>
 *
 * Env: TELEGRAPH_API_KEY (escrow-paid asks), HUNYUAN_* (claim reading and the
 * brief's prose; required to read claims), SHIELD_MEMO_KEY (signing;
 * optional), CONFLICT_BRIEF_BUDGET_USD (default 0.15), CONFLICT_BRIEF_DIR
 * (default conflict/runs). Load the env file with DOTENV_CONFIG_PATH=<path>.
 */
import 'dotenv/config';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { apiKeyBalanceUsd, askTypedIntent } from '../shield/telegraph.js';
import { signAnyMemo, verifyMemo } from '../shield/memo.js';
import { chat, firstJson, llmConfig, newUse, LlmUnavailableError, type LlmUse } from '../shield/commerce/llm.js';
import type { Custody } from '../legal/custody.js';
import { boughtFrom, type Bought } from '../legal/pack.js';
import { screen } from '../legal/sanctionsLists.js';
import { fetchSanctionsLists } from '../legal/sources.js';
import { fetchModelPrice, llmUsd } from '../legal/llmPrice.js';
import { fetchFred, fetchPortwatch, FRED_SERIES } from '../conflict/observed.js';
import {
  briefDigest, checkByFactCheck, checkPrice, checkSanctions, checkTransit, claimCosts, disagreements, DISCLAIMER, normalizeTopic, observeChokepoint, observePrice, readClaims, RULES, scoreChecks,
  type Check, type Claim, type ConflictBrief, type Verdict,
} from '../conflict/brief.js';

const args = process.argv.slice(2);
const dir = resolve(process.env.CONFLICT_BRIEF_DIR ?? 'conflict/runs');

if (args[0] === '--verify') {
  const env = JSON.parse(readFileSync(args[1] ?? '', 'utf8')) as { brief: ConflictBrief; sha256: string; signature: `0x${string}` | null; signer: string | null };
  const d = briefDigest(env.brief);
  console.log(`digest recomputed ${d}; recorded ${env.sha256}: ${d === env.sha256 ? 'MATCH' : 'MISMATCH'}`);
  if (env.signature) {
    const v = await verifyMemo(env.brief, env.signature);
    console.log(`signature recovers ${v.recoveredSigner} (recorded ${env.signer}) ${v.recoveredSigner?.toLowerCase() === env.signer?.toLowerCase() ? 'MATCH' : 'MISMATCH'}`);
  } else console.log('unsigned');
  process.exit(d === env.sha256 ? 0 : 1);
}

const started = Date.now();
const createdAt = new Date().toISOString();
const asOf = createdAt.slice(0, 10);
const topic = normalizeTopic(JSON.parse(readFileSync(resolve(args[0] ?? 'conflict/topics/iran-hormuz.json'), 'utf8')));
const budget = Number(process.env.CONFLICT_BRIEF_BUDGET_USD) > 0 ? Number(process.env.CONFLICT_BRIEF_BUDGET_USD) : 0.15;
const cfg = llmConfig();
if (!cfg) throw new Error('the agent model reads the reports into claims: set HUNYUAN_API_KEY, HUNYUAN_BASE_URL and HUNYUAN_MODEL');
mkdirSync(dir, { recursive: true });
const log = (s: string) => console.error(s);
const custody: Custody[] = [];
let spent = 0;

async function ask(ref: string, about: string, intent: string, params: Record<string, unknown>, question: string, key: Bought['key']): Promise<Bought | null> {
  if (spent + 0.01 > budget + 1e-9) { log(`  skip ${ref}: over the $${budget} budget`); return null; }
  spent += 0.01;
  const at = new Date().toISOString();
  const a = await askTypedIntent(intent, params, question);
  spent += (a.costUsd ?? (a.refused ? 0 : 0.01)) - 0.01;
  const b = boughtFrom(ref, about, key, question, a, at);
  log(`  ${b.ok ? 'ok ' : 'NO '} ${ref.padEnd(22)} ${intent} miner ${b.minerId ?? '-'} $${b.costUsd} ${b.latencyMs}ms ${b.signalHash?.slice(0, 12) ?? ''}${b.error ? ` ${b.error.slice(0, 100)}` : ''}`);
  return b;
}

log(`conflict brief: ${topic.country}, ${topic.focus}; budget $${budget}`);
const escrowBefore = await apiKeyBalanceUsd();

// 1. Observations, with custody
log('fetching observations (PortWatch, FRED Brent and WTI, four sanctions lists)...');
const since = '2026-01-01';
const [pw, brent, wti, lists, price] = await Promise.all([fetchPortwatch(since), fetchFred('Brent', since), fetchFred('WTI', since), fetchSanctionsLists(), fetchModelPrice(cfg.model)]);
custody.push(pw.custody, brent.custody, wti.custody, ...lists.map((l) => l.custody), ...(price ? [price.custody] : []));
const parsed = lists.flatMap((l) => (l.list ? [l.list] : []));
const chokepoints = pw.chokepoints.map(observeChokepoint);
const prices = [observePrice('Brent', brent.series), observePrice('WTI', wti.series)];
for (const c of chokepoints) log(`  ${c.name}: ${c.last7Mean}/day (${c.last7Window}) vs baseline ${c.baselineMean}; ratio ${c.ratio}`);
for (const p of prices) log(`  ${p.benchmark}: ${p.latest} on ${p.latestDate}; 30d ${p.change30dPct}%`);

// 2. Reports bought from Telegraph
log(`buying ${topic.newsQueries.length} reports...`);
const reports = (await Promise.all(topic.newsQueries.map((q, i) => ask(`tg:report${i + 1}`, `report${i + 1}`, q.intent, { query: q.query }, q.query, 'news')))).filter((b): b is Bought => !!b);

// 3. The model reads each report into claims (copied, not judged)
const use: LlmUse = newUse(cfg);
const EXTRACT = `You copy factual claims out of a news answer for an analyst. Copy each claim's sentence exactly as written in the answer (verbatim, no paraphrase). Do not judge, correct or add anything, and do not use your own knowledge. At most 8 claims; prefer claims with numbers, dates, named parties, or a stated state of shipping. Answer with JSON only:
{"claims":[{"text":"<the sentence, verbatim>","kind":"transit|oil_price|sanctions|other","chokepoint":"Strait of Hormuz|Bab el-Mandeb Strait|Suez Canal|null","state":"closed|restricted|reopened|normal|null","count":<vessels per day stated, or null>,"benchmark":"Brent|WTI|null","priceUsd":<price per barrel stated, or null>,"direction":"up|down|null","changePct":<percent change stated, or null>,"date":"<YYYY-MM-DD the claim is about, only if the answer states the day; else null>","name":"<party said to be sanctioned or delisted, or null>","action":"designated|delisted|null"}]}
kind "transit" is about ships passing a chokepoint; "oil_price" about the Brent or WTI price; "sanctions" about a party being sanctioned or delisted; anything else is "other".`;
const claims: Claim[] = [];
const dropped: string[] = [];
for (const r of reports) {
  if (!r.ok || !r.fields) { dropped.push(`${r.ref}: no answer (${r.error})`); continue; }
  const text = [r.fields.answer, r.fields.brief].filter((x) => typeof x === 'string').join('\n');
  if (!text.trim()) { dropped.push(`${r.ref}: empty answer`); continue; }
  try {
    const { text: out } = await chat(EXTRACT, `Today is ${asOf}.\n\nNews answer:\n${text}`, use, 1500);
    const got = readClaims(firstJson(out), r.ref, text, claims.length + 1);
    claims.push(...got.claims);
    dropped.push(...got.dropped.map((d) => `${r.ref}: ${d}`));
  } catch (err) {
    dropped.push(`${r.ref}: the model's reading failed (${err instanceof Error ? err.message : String(err)})`);
  }
}
log(`claims: ${claims.length} read, ${dropped.length} dropped (${claims.map((c) => c.kind).join(', ')})`);

// 4. Check each claim: observations first; the fact-checker only for what no series covers
const byName = new Map(pw.chokepoints.map((c) => [c.name, c]));
const series = { Brent: brent.series, WTI: wti.series } as const;
const factChecks = new Map<string, Bought>();
const others = claims.filter((c) => c.kind === 'other').sort((a, b) => Number(/\d/.test(b.text)) - Number(/\d/.test(a.text))).slice(0, RULES.maxFactChecks);
await Promise.all(others.map(async (c) => {
  const b = await ask(`tg:fc:${c.id}`, c.id, 'FACT_CHECK_GENERAL', { claim: c.text.slice(0, 256) }, c.text.slice(0, 256), 'news');
  if (b) factChecks.set(c.id, b);
}));
const checkOf = (c: Claim): Check => {
  if (c.kind === 'transit') return checkTransit(c, byName.get(c.chokepoint!) ?? null, asOf);
  if (c.kind === 'oil_price') return checkPrice(c, series[c.benchmark!], FRED_SERIES[c.benchmark!], asOf);
  if (c.kind === 'sanctions') return checkSanctions(c, parsed.map((l) => screen(l, c.name!)));
  return checkByFactCheck(c, factChecks.get(c.id) ?? null);
};
const checks = claims.map(checkOf);

// 5. Labelled test claims: rule checks, and the recycled one also put to the fact-checker
const testClaims = topic.testClaims.map((t, i) => ({ ...t, id: `T${i + 1}`, from: 'test' }));
const recycled = testClaims.find((t) => t.kind === 'oil_price');
if (recycled) {
  const b = await ask(`tg:fc:${recycled.id}`, recycled.id, 'FACT_CHECK_GENERAL', { claim: recycled.text }, recycled.text, 'news');
  if (b) factChecks.set(recycled.id, b);
}
const tests = testClaims.map((t) => {
  const check = checkOf(t);
  const expected: Verdict[] = ['contradicted'];
  return { claim: t, check, outcome: (expected.includes(check.verdict) ? 'PASS' : 'FAIL') as 'PASS' | 'FAIL', expected };
});
for (const t of tests) log(`  test ${t.claim.id} ${t.outcome}: ${t.check.verdict} (${t.check.observed.slice(0, 140)})`);

const all = [...claims, ...testClaims];
const allChecks = [...checks, ...tests.map((t) => t.check)];
const disagree = disagreements(all, allChecks, factChecks);
const score = scoreChecks(claims, checks);
log(`score: ${JSON.stringify(score)}; ${disagree.length} disagreement(s)`);

// 6. The brief's prose: the model writes from the checks, it changes no verdict
const costs = claimCosts(claims, reports, factChecks);
let brief: ConflictBrief['brief'] = null;
{
  const obs = [...chokepoints.map((c) => `${c.name}: ${c.last7Mean} transits/day over ${c.last7Window}, baseline ${c.baselineMean} (${c.baselineWindow}), ratio ${c.ratio}`), ...prices.map((p) => `${p.benchmark}: ${p.latest} USD/bbl on ${p.latestDate}, 30-day change ${p.change30dPct}%, early-2026 mean ${p.baselineMean}`)].join('\n');
  const cl = claims.map((c, i) => `[${c.id}] (${c.from}) "${c.text}" -> ${checks[i]!.verdict}, ${checks[i]!.confidence} confidence, by ${checks[i]!.method}: ${checks[i]!.observed.slice(0, 260)}`).join('\n');
  const dis = disagree.map((d, i) => `D${i + 1} (${d.kind}, ${d.about}): ${d.sides.map((s) => `${s.who} says ${s.says.slice(0, 200)}`).join(' | ')}. ${d.reported.slice(0, 200)}`).join('\n');
  const system = 'You write a priced country brief for a commodities risk manager from checked claims. Fixed rules gave each claim its verdict and confidence: report them exactly, never change or soften them. Write four short plain paragraphs, each starting with its label: "Observed:" (only the observation figures given, with dates), "Reported:" (each claim with its id in brackets, verdict and confidence), "Where sources disagree:" (every disagreement given, both sides, without choosing a middle), "Not known:" (gaps, lags, what was not checked). No forecast, no advice, no em dashes, at most 340 words.';
  try {
    const { text } = await chat(system, `Country: ${topic.country}. Question: ${topic.question}\nDate: ${asOf}\n\nObservations:\n${obs}\n\nClaims:\n${cl}\n\nDisagreements:\n${dis || 'none'}\n\nUnchecked or dropped: ${score.notChecked} not checked; ${dropped.length} dropped.`, use, 1100);
    brief = { text: text.replace(/—/g, ',').trim(), model: cfg.model, servedBy: use.servedBy ?? null };
  } catch (err) {
    if (!(err instanceof LlmUnavailableError)) throw err;
    brief = { error: err.message };
  }
}

const allBought = [...reports, ...factChecks.values()];
const telegraphUsd = Number(allBought.reduce((s, b) => s + b.costUsd, 0).toFixed(6));
const llm = llmUsd(use, price);
const totalUsd = Number((telegraphUsd + (llm ?? 0)).toFixed(6));
const escrowAfter = await apiKeyBalanceUsd();
const out: ConflictBrief = {
  version: 'truvian-conflict-brief/1',
  createdAt,
  topic,
  method: [
    `Reports: ${topic.newsQueries.map((q) => `${q.intent} "${q.query}"`).join('; ')}, bought once each through Telegraph's ranked routing, paid from the Anjoman escrow.`,
    `Claims: the agent model (${cfg.model}${cfg.pinProvider ? `, OpenRouter, provider ${cfg.pinProvider}, no fallbacks, reasoning off` : ''}) copies claims out of each report; a claim whose sentence is not found in the report is dropped.`,
    `Observations: IMF PortWatch daily chokepoint transits since ${since} (AIS-based), FRED DCOILBRENTEU and DCOILWTICO since ${since}, the OFAC SDN, UK, EU and UN sanctions lists; each fetched with custody.`,
    `Transit baseline: the mean over ${'2026-01-01..2026-02-27'}; current: the mean of the last 7 days observed. Closed below ${RULES.closedBelow} of baseline, restricted below ${RULES.restrictedBelow}, otherwise open.`,
    `Counts: consistent within max(${RULES.countAbs} vessels, ${RULES.countRel * 100}%), partly within twice that. Prices: consistent within ${RULES.priceRel * 100}%, partly within ${RULES.pricePartlyRel * 100}%. Changes: within ${RULES.changePp} percentage points of the observed 30-day change.`,
    `Claims no series covers: Telegraph FACT_CHECK_GENERAL, at most ${RULES.maxFactChecks} per brief, low confidence. Others are listed as not checked.`,
    'Agreement share: consistent / (consistent + partly + contradicted) over real claims, with a 90% Wilson interval. Test claims are labelled and excluded from the score.',
    'The brief is hashed as canonical JSON with SHA-256 and the digest signed (EIP-191) with Truvian\'s memo key when configured.',
  ],
  rules: RULES,
  observed: { chokepoints, prices, note: 'Observation, not forecast. PortWatch transit counts come from AIS and miss ships transiting with AIS off; FRED spot prices lag by a few trading days.' },
  reports,
  claims: claims.map((c, i) => ({ ...c, check: checks[i]!, costUsd: costs.get(c.id) ?? 0 })),
  droppedClaims: dropped,
  disagreements: disagree,
  score,
  tests,
  factChecks: [...factChecks.values()],
  brief,
  price: {
    telegraphUsd, llmUsd: llm, llmTokens: use.totalTokens, totalUsd,
    perCheckedClaimUsd: score.checked ? Number((totalUsd / score.checked).toFixed(6)) : null,
    telegraphAsks: allBought.length, receipts: allBought.filter((b) => b.receipt).length,
    escrowBeforeUsd: escrowBefore, escrowAfterUsd: escrowAfter,
  },
  custody,
  latencyMs: Date.now() - started,
  network: { telegraphNode: process.env.TELEGRAPH_NODE_URL ?? 'https://devnode.telegraphprotocol.com', settlement: 'Telegraph answers: routed asks paid from the Anjoman escrow in test USDC on Ethereum Sepolia (testnet), one escrow receipt per answer. Observations: public sources fetched directly.' },
  disclaimer: DISCLAIMER,
};
const signed = await signAnyMemo(out);
const file = join(dir, `conflict-brief-${createdAt.replace(/[:.]/g, '-')}.json`);
writeFileSync(file, JSON.stringify({ brief: out, ...signed }, null, 2));
log(`brief ${signed.sha256} ${signed.signer ? `signed by ${signed.signer}` : 'unsigned'}`);
log(`price: Telegraph $${telegraphUsd} (${out.price.telegraphAsks} asks, ${out.price.receipts} receipts) + model $${llm ?? 'n/a'} (${use.totalTokens} tokens) = $${totalUsd}; $${out.price.perCheckedClaimUsd ?? 'n/a'} per checked claim; ${Math.round(out.latencyMs / 1000)} s`);
log(`-> ${file}`);
