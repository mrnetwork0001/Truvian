/**
 * The Case Desk (Tencent use cases #30, #31, #33), live: anyone submits a customer dispute,
 * an insurance claim or a security alert, and gets a resolution with the evidence behind it.
 *
 *   1. Plan (Hunyuan): which facts the resolution turns on, at most MAX_ASKS_PER_CASE, from
 *      a fixed menu of Telegraph intents, with the checks of what the case asserts.
 *   2. Buy (Telegraph): each question is one paid ask, routed to the node's ranked miner.
 *   3. Check (fixed rules): each assertion against the bought field (runCheck).
 *   4. Follow up (Hunyuan + Telegraph): a failed or inconclusive fact may be asked again
 *      another way, at most MAX_FOLLOW_UPS more.
 *   5. Resolve (Hunyuan): the resolution from the case, the facts and the checks.
 *
 * The planning, checking and resolving rules are those of caseInvestigator.ts, measured in
 * cases/ (9 of 12 right with Telegraph, 4 of 12 for Hunyuan alone). The memo is signed and
 * stored like the other commerce desks' work memos.
 */
import { askTypedIntent, type TypedAnswer } from '../telegraph.js';
import { chat, firstJson, llmConfig, LlmUnavailableError, newUse, type LlmUse } from './llm.js';
import {
  CaseInputError, MAX_FOLLOW_UPS, RESOLUTION_MEANING, RESOLUTIONS, USE_CASE, WITH_SYSTEM, evidenceText, excludedMiner, followUpSystem, inconclusive, llmUsd, planSystem, questionKey, readPlan, readResolution, runCheck,
  type BoughtFact, type CaseType, type Plan, type Question, type Resolution,
} from './caseInvestigator.js';

const SIGNAL = 'https://devnode.telegraphprotocol.com/engine/v1/signal/';
/** No new Telegraph ask once a case has spent this */
const CASE_BUDGET_USD = Number(process.env.CASE_DESK_BUDGET_USD) > 0 ? Number(process.env.CASE_DESK_BUDGET_USD) : 0.1;
const IN_FLIGHT = 2;
const MAX_DOCUMENT = 6000;

export { CaseInputError };

export interface CaseDeskRequest {
  type: CaseType;
  title: string;
  /** The case as submitted: the claim, dispute or alert, with the policy or runbook it is decided under */
  document: string;
}

export interface CaseMemo {
  version: 'truvian-work-memo/1';
  kind: 'case-investigation';
  createdAt: string;
  useCase: string;
  caseType: CaseType;
  subject: { entity: string; jurisdiction: string };
  document: string;
  /** The resolution, or NO_RESOLUTION when the model gave none of the allowed values */
  recommendation: string;
  meaning: string | null;
  allowed: readonly string[];
  reasons: string[];
  discrepancies: string[];
  evidenceNeeded: string[];
  plan: Plan & { error: string | null };
  followUp: Plan | null;
  facts: BoughtFact[];
  checks: { holds: number; contradicted: number; unverified: number };
  model: { provider: string; model: string; pinnedTo: string | null };
  llm: LlmUse;
  cost: { telegraphUsd: number; paidRequests: number; failedRequests: number; llmTokens: number | null; llmUsd: number | null };
  latencyMs: number;
  note: string;
}

export function normalizeCaseDeskRequest(raw: unknown): CaseDeskRequest {
  const r = (raw ?? {}) as Record<string, unknown>;
  const type = String(r.type ?? '').trim() as CaseType;
  if (!(type in RESOLUTIONS)) throw new CaseInputError('type must be insurance, security or customer');
  const document = typeof r.document === 'string' ? r.document.trim() : '';
  if (document.length < 60) throw new CaseInputError('describe the case in at least 60 characters: what is claimed or alerted, with the identifiers to check (transaction hash, CVE, file hash, domain) and the policy or runbook it is decided under');
  if (document.length > MAX_DOCUMENT) throw new CaseInputError(`the case must be at most ${MAX_DOCUMENT} characters`);
  const title = typeof r.title === 'string' && r.title.trim() ? r.title.trim().slice(0, 120) : document.split('\n')[0]!.slice(0, 80);
  return { type, title, document };
}

function brief(c: CaseDeskRequest): string {
  return `Case type: ${c.type} (${RESOLUTIONS[c.type].join(', ')})\nTitle: ${c.title}\n\n${c.document}`;
}

/** Run one case. Throws LlmUnavailableError when no agent model is configured (nothing is bought then). */
export async function runCaseDesk(c: CaseDeskRequest): Promise<CaseMemo> {
  const cfg = llmConfig();
  if (!cfg) throw new LlmUnavailableError('no agent model is configured for the Case Desk');
  const t0 = Date.now();
  const use = newUse(cfg);
  const text = brief(c);
  let spent = 0;

  const buy = async (q: Question, round: 1 | 2): Promise<BoughtFact> => {
    if (spent >= CASE_BUDGET_USD) {
      return { round, intent: q.intent, params: q.params, why: q.why, ok: false, fields: null, minerId: null, minerName: null, servedRank: null, costUsd: null, latencyMs: 0, receipt: null, signal: null, error: `not asked: the case's Telegraph budget of $${CASE_BUDGET_USD} is spent`, checks: q.checks.map((k) => runCheck(k, null)) };
    }
    const a: TypedAnswer = await askTypedIntent(q.intent, q.params, `${q.intent} ${JSON.stringify(q.params)}: ${q.why}`);
    spent += a.costUsd ?? 0;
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
  };
  const buyAll = async (qs: Question[], round: 1 | 2): Promise<BoughtFact[]> => {
    const out: BoughtFact[] = new Array(qs.length);
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(IN_FLIGHT, qs.length) }, async () => {
      while (next < qs.length) { const i = next++; out[i] = await buy(qs[i]!, round); }
    }));
    return out;
  };

  // 1. Plan
  let plan: Plan = { questions: [], dropped: [] };
  let planError: string | null = null;
  try {
    const { text: p } = await chat(planSystem(), text, use, 900);
    plan = readPlan(firstJson(p));
    if (plan.questions.length === 0 && plan.dropped.length > 0) {
      const first = plan.dropped;
      const { text: again } = await chat(planSystem(), `${text}\n\nYour previous plan could not be asked: ${first.join('; ')}. "intent" must be one of the menu's intent names exactly.`, use, 900);
      const retry = readPlan(firstJson(again));
      plan = { questions: retry.questions, dropped: [...first.map((d) => `first plan: ${d}`), ...retry.dropped] };
    }
  } catch (err) {
    if (err instanceof LlmUnavailableError) throw err;
    planError = err instanceof Error ? err.message : String(err);
  }

  // 2-3. Buy and check
  const facts = await buyAll(plan.questions, 1);

  // 4. Follow up
  let followUp: Plan | null = null;
  const gaps = facts.map((f, i) => ({ i, why: inconclusive(f) })).filter((g) => g.why);
  if (gaps.length > 0) {
    try {
      const asked = new Set(facts.map((f) => questionKey(f.intent, f.params)));
      const { text: fu } = await chat(followUpSystem(), `${text}\n\nEvidence bought so far:\n${evidenceText(facts)}\n\nFailed or inconclusive:\n${gaps.map((g) => `- Fact ${g.i + 1}: ${g.why}`).join('\n')}`, use, 700);
      followUp = readPlan(firstJson(fu), MAX_FOLLOW_UPS, asked);
    } catch (err) {
      followUp = { questions: [], dropped: [`follow-up plan failed: ${err instanceof Error ? err.message : String(err)}`] };
    }
    facts.push(...(await buyAll(followUp.questions, 2)));
  }

  // 5. Resolve
  let res: Resolution;
  try {
    const { text: r } = await chat(WITH_SYSTEM, `${text}\n\nEvidence bought for this case:\n${evidenceText(facts)}${planError ? `\n(The question plan failed: ${planError})` : ''}`, use, 900);
    let parsed: unknown = null;
    try { parsed = firstJson(r); } catch (err) { res = { ...readResolution(c.type, null, r), error: `reply was not JSON: ${(err as Error).message}` }; }
    res ??= readResolution(c.type, parsed, r);
  } catch (err) {
    res = { resolution: null, reasons: [], discrepancies: [], evidenceNeeded: [], raw: '', error: err instanceof Error ? err.message : String(err) };
  }

  const allChecks = facts.flatMap((f) => f.checks);
  const telegraphUsd = Number(facts.reduce((t, f) => t + (f.costUsd ?? 0), 0).toFixed(6));
  const recommendation = res.resolution ?? 'NO_RESOLUTION';
  return {
    version: 'truvian-work-memo/1',
    kind: 'case-investigation',
    createdAt: new Date().toISOString(),
    useCase: USE_CASE[c.type],
    caseType: c.type,
    subject: { entity: c.title, jurisdiction: c.type },
    document: c.document,
    recommendation,
    meaning: res.resolution ? (RESOLUTION_MEANING[c.type][res.resolution] ?? null) : null,
    allowed: RESOLUTIONS[c.type],
    reasons: res.reasons,
    discrepancies: res.discrepancies,
    evidenceNeeded: res.evidenceNeeded,
    plan: { ...plan, error: planError },
    followUp,
    facts,
    checks: { holds: allChecks.filter((k) => k.status === 'holds').length, contradicted: allChecks.filter((k) => k.status === 'contradicted').length, unverified: allChecks.filter((k) => k.status === 'unverified').length },
    model: { provider: cfg.provider, model: cfg.model, pinnedTo: cfg.pinProvider ?? null },
    llm: use,
    cost: { telegraphUsd, paidRequests: facts.filter((f) => f.costUsd !== null && f.costUsd > 0).length, failedRequests: facts.filter((f) => !f.ok).length, llmTokens: use.totalTokens, llmUsd: llmUsd(use.promptTokens, use.completionTokens) },
    latencyMs: Date.now() - t0,
    note: res.error ? `The model's resolution could not be read: ${res.error}` : 'The resolution is the agent model\'s, written from the facts bought here and the fixed checks; a failed ask establishes nothing.',
  };
}
