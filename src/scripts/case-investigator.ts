/**
 * Run the case investigator (Tencent use cases #30, #31, #33) over case files.
 *
 *   npx tsx src/scripts/case-investigator.ts                 # every case in cases/files
 *   npx tsx src/scripts/case-investigator.ts CR-1 SO-3       # only these
 *   npx tsx src/scripts/case-investigator.ts path/to/case.json
 *
 * For each case:
 *  1. Hunyuan alone: Tencent Hunyuan (tencent/hy4) resolves the case from its text and its own knowledge.
 *  2. Hunyuan + Telegraph: Hunyuan plans the facts it needs (at most 3), Truvian buys each
 *     one from Telegraph's ranked miners (escrow, at most 2 asks in flight), fixed rules
 *     check what the case asserts against the answers; if a fact failed or came back
 *     inconclusive, Hunyuan may ask up to 2 follow-up questions another way; then
 *     Hunyuan resolves from all of it.
 * Both are scored against the resolution the case was designed to have.
 *
 * Output: cases/runs/<time>/ with one signed record per case, report.json (signed) and results.md.
 * Env: HUNYUAN_* (llm.ts), TELEGRAPH_API_KEY, SHIELD_MEMO_KEY (signing),
 *      CASE_TELEGRAPH_BUDGET_USD (default 0.6: no new ask once the run has spent this).
 */
import 'dotenv/config';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { askTypedIntent, type TypedAnswer } from '../shield/telegraph.js';
import { signAnyMemo } from '../shield/memo.js';
import { chat, firstJson, llmConfig, newUse, type LlmUse } from '../shield/commerce/llm.js';
import {
  ALONE_SYSTEM, MAX_FOLLOW_UPS, WITH_SYSTEM, USE_CASE, caseBrief, evidenceText, excludedMiner, followUpSystem, inconclusive, llmUsd, normalizeCase, planSystem, questionKey, readPlan, readResolution, resultsTable, runCheck, summarize,
  type ArmResult, type BoughtFact, type CaseFile, type CaseResult, type Plan, type Question, type Resolution,
} from '../shield/commerce/caseInvestigator.js';

const SIGNAL = 'https://devnode.telegraphprotocol.com/engine/v1/signal/';
const BUDGET = Number(process.env.CASE_TELEGRAPH_BUDGET_USD) > 0 ? Number(process.env.CASE_TELEGRAPH_BUDGET_USD) : 0.6;
const IN_FLIGHT = 2;

const cfg = llmConfig();
if (!cfg || cfg.provider !== 'tencent-hunyuan') throw new Error('Hunyuan is not configured (HUNYUAN_API_KEY, HUNYUAN_BASE_URL, HUNYUAN_MODEL): this product runs on Hunyuan only');

// Case files
const args = process.argv.slice(2);
const filesDir = resolve('cases/files');
const all = readdirSync(filesDir).filter((f) => f.endsWith('.json')).sort().map((f) => join(filesDir, f));
const paths = args.length === 0 ? all : args.map((a) => (a.endsWith('.json') ? resolve(a) : join(filesDir, `${a}.json`)));
const cases: CaseFile[] = paths.map((p) => normalizeCase(JSON.parse(readFileSync(p, 'utf8'))));

const startedAt = new Date().toISOString();
const dir = resolve(process.env.CASE_RUN_DIR ?? 'cases/runs', startedAt.replace(/[:.]/g, '-'));
mkdirSync(dir, { recursive: true });
let telegraphSpent = 0;

async function resolveWith(system: string, user: string, c: CaseFile, use: LlmUse): Promise<Resolution> {
  try {
    const { text } = await chat(system, user, use, 900);
    let parsed: unknown = null;
    try { parsed = firstJson(text); } catch (err) { return { ...readResolution(c.type, null, text), error: `reply was not JSON: ${(err as Error).message}` }; }
    return readResolution(c.type, parsed, text);
  } catch (err) {
    return { resolution: null, reasons: [], discrepancies: [], evidenceNeeded: [], raw: '', error: err instanceof Error ? err.message : String(err) };
  }
}

function arm(res: Resolution, c: CaseFile, ms: number, use: LlmUse, telegraphUsd: number): ArmResult {
  return {
    resolution: res, correct: res.resolution === c.expected, ms,
    llm: { calls: use.calls, promptTokens: use.promptTokens, completionTokens: use.completionTokens, usd: llmUsd(use.promptTokens, use.completionTokens), servedBy: use.servedBy ?? null },
    telegraphUsd,
  };
}

async function buy(q: Question, round: 1 | 2): Promise<BoughtFact> {
  if (telegraphSpent >= BUDGET) {
    return { round, intent: q.intent, params: q.params, why: q.why, ok: false, fields: null, minerId: null, minerName: null, servedRank: null, costUsd: null, latencyMs: 0, receipt: null, signal: null, error: `not asked: the run's Telegraph budget of $${BUDGET} is spent`, checks: q.checks.map((k) => runCheck(k, null)) };
  }
  const a: TypedAnswer = await askTypedIntent(q.intent, q.params, `${q.intent} ${JSON.stringify(q.params)}: ${q.why}`);
  telegraphSpent += a.costUsd ?? 0;
  // An answer routed to an excluded miner is discarded: billed, recorded as such, never used as evidence
  if (a.ok && excludedMiner(a.minerId, a.minerName)) {
    a.ok = false;
    a.fields = null;
    a.error = `discarded: answered by ${a.minerName ?? a.minerId}, a miner Truvian does not use`;
  }
  return {
    round, intent: q.intent, params: q.params, why: q.why, ok: a.ok, fields: a.fields,
    minerId: a.minerId ?? null, minerName: a.minerName ?? null, servedRank: a.servedRank ?? null, costUsd: a.costUsd ?? null, latencyMs: a.latencyMs,
    receipt: a.receipt?.hash ?? null, signal: a.signalHash ? `${SIGNAL}${a.signalHash}` : null,
    error: a.ok ? null : (a.error ?? 'no answer').slice(0, 300),
    checks: q.checks.map((k) => runCheck(k, a.ok ? a.fields : null)),
  };
}

/** Ask the plan's questions, at most IN_FLIGHT at a time, keeping their order. */
async function buyAll(qs: Question[], round: 1 | 2): Promise<BoughtFact[]> {
  const out: BoughtFact[] = new Array(qs.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(IN_FLIGHT, qs.length) }, async () => {
    while (next < qs.length) { const i = next++; out[i] = await buy(qs[i]!, round); }
  }));
  return out;
}

const results: CaseResult[] = [];
for (const c of cases) {
  console.error(`\n${c.id} (${c.type}) ${c.title}: designed ${c.expected}`);
  const brief = caseBrief(c);

  // 1. Hunyuan alone
  const aloneUse = newUse(cfg);
  const t1 = Date.now();
  const aloneRes = await resolveWith(ALONE_SYSTEM, brief, c, aloneUse);
  const alone = arm(aloneRes, c, Date.now() - t1, aloneUse, 0);
  console.error(`  alone: ${aloneRes.resolution ?? `none (${aloneRes.error})`} ${alone.correct ? 'RIGHT' : 'WRONG'} ${alone.ms} ms`);

  // 2. Hunyuan + Telegraph
  const withUse = newUse(cfg);
  const t2 = Date.now();
  let plan: Plan = { questions: [], dropped: [] };
  let planError: string | null = null;
  try {
    const { text } = await chat(planSystem(), brief, withUse, 900);
    plan = readPlan(firstJson(text));
    // A plan with nothing askable is regenerated once, with the problems named
    if (plan.questions.length === 0 && plan.dropped.length > 0) {
      const first = plan.dropped;
      const { text: again } = await chat(planSystem(), `${brief}\n\nYour previous plan could not be asked: ${first.join('; ')}. "intent" must be one of the menu's intent names exactly.`, withUse, 900);
      const retry = readPlan(firstJson(again));
      plan = { questions: retry.questions, dropped: [...first.map((d) => `first plan: ${d}`), ...retry.dropped] };
    }
  } catch (err) {
    planError = err instanceof Error ? err.message : String(err);
  }
  for (const q of plan.questions) console.error(`  plan: ${q.intent} ${JSON.stringify(q.params)} (${q.checks.length} check(s))`);
  for (const d of plan.dropped) console.error(`  plan dropped: ${d}`);
  if (planError) console.error(`  plan failed: ${planError}`);
  const facts = await buyAll(plan.questions, 1);
  // Follow-up: a failed or inconclusive fact may be asked again another way (at most MAX_FOLLOW_UPS more)
  let followUp: Plan | null = null;
  const gaps = facts.map((f, i) => ({ i, why: inconclusive(f) })).filter((g) => g.why);
  if (gaps.length > 0) {
    try {
      const asked = new Set(facts.map((f) => questionKey(f.intent, f.params)));
      const { text } = await chat(followUpSystem(), `${brief}\n\nEvidence bought so far:\n${evidenceText(facts)}\n\nFailed or inconclusive:\n${gaps.map((g) => `- Fact ${g.i + 1}: ${g.why}`).join('\n')}`, withUse, 700);
      followUp = readPlan(firstJson(text), MAX_FOLLOW_UPS, asked);
    } catch (err) {
      followUp = { questions: [], dropped: [`follow-up plan failed: ${err instanceof Error ? err.message : String(err)}`] };
    }
    for (const q of followUp.questions) console.error(`  follow-up: ${q.intent} ${JSON.stringify(q.params)}`);
    for (const d of followUp.dropped) console.error(`  follow-up dropped: ${d}`);
    facts.push(...(await buyAll(followUp.questions, 2)));
  }
  for (const f of facts) console.error(`  bought ${f.intent}: ${f.ok ? `${JSON.stringify(f.fields).slice(0, 160)} from ${f.minerName ?? f.minerId} $${f.costUsd}` : `FAILED ${f.error?.slice(0, 120)}`} ${f.latencyMs} ms${f.checks.map((k) => `\n    check ${k.status}: ${k.note}`).join('')}`);
  const withRes = await resolveWith(WITH_SYSTEM, `${brief}\n\nEvidence bought for this case:\n${evidenceText(facts)}${planError ? `\n(The question plan failed: ${planError})` : ''}`, c, withUse);
  const tgUsd = Number(facts.reduce((t, f) => t + (f.costUsd ?? 0), 0).toFixed(6));
  const w = arm(withRes, c, Date.now() - t2, withUse, tgUsd);
  const discrepanciesFound = facts.reduce((t, f) => t + f.checks.filter((k) => k.status === 'contradicted').length, 0);
  console.error(`  with Telegraph: ${withRes.resolution ?? `none (${withRes.error})`} ${w.correct ? 'RIGHT' : 'WRONG'} ${w.ms} ms, ${discrepanciesFound} discrepancy(ies), Telegraph $${tgUsd}`);

  const result: CaseResult = {
    id: c.id, type: c.type, useCase: USE_CASE[c.type], title: c.title, expected: c.expected, alone,
    withTelegraph: { ...w, plan: planError ? { ...plan, dropped: [...plan.dropped, `plan failed: ${planError}`] } : plan, followUp, facts, discrepanciesFound, failedAsks: facts.filter((f) => !f.ok).length },
  };
  results.push(result);
  const record = { version: 'truvian-case-investigation/1', case: c, result, investigatedAt: new Date().toISOString(), model: { provider: cfg.provider, model: cfg.model, via: cfg.pinProvider ? 'openrouter' : null, pinnedTo: cfg.pinProvider ?? null } };
  writeFileSync(join(dir, `${c.id}.json`), JSON.stringify({ record, ...(await signAnyMemo(record)) }, null, 2));
}

const summary = summarize(results);
const report = {
  version: 'truvian-case-investigator-run/1', startedAt, finishedAt: new Date().toISOString(),
  model: { provider: cfg.provider, model: cfg.model, pinnedTo: cfg.pinProvider ?? null }, telegraphBudgetUsd: BUDGET,
  summary, cases: results.map((r) => ({ id: r.id, expected: r.expected, alone: r.alone.resolution.resolution, withTelegraph: r.withTelegraph.resolution.resolution, record: `${r.id}.json` })),
};
writeFileSync(join(dir, 'report.json'), JSON.stringify({ report, ...(await signAnyMemo(report)) }, null, 2));
writeFileSync(join(dir, 'results.md'), `${resultsTable(results)}\n\n\`\`\`json\n${JSON.stringify(summary, null, 2)}\n\`\`\`\n`);
console.error(`\n${resultsTable(results)}\n`);
console.error(`alone ${summary.alone.correct}/${summary.cases} right, $${summary.alone.usd}; with Telegraph ${summary.withTelegraph.correct}/${summary.cases} right, $${summary.withTelegraph.usd} (Telegraph $${summary.withTelegraph.telegraphUsd}, ${summary.withTelegraph.answered}/${summary.withTelegraph.asks} answered) -> ${dir}`);
