/**
 * Run the Statseeker network-intelligence evaluation (use cases #39, #40, #41, #42, #44)
 * on the SIMULATED estate, and write a signed run record.
 *
 *   npx tsx src/scripts/statseeker-run.ts            # everything
 *   STATSEEKER_ONLY=incidents|predict|claims npx tsx src/scripts/statseeker-run.ts
 *
 * 1. Writes the simulated Statseeker API responses for every incident to statseeker/data/.
 * 2. #39/#40/#41: each incident is investigated three ways and scored against ground truth:
 *    (a) the rules baseline, (b) the NVIDIA Nemotron investigator, (c) the same investigator
 *    plus a fact-check it asks for, bought from Telegraph (FACT_CHECK_GENERAL).
 * 3. #42: static thresholds, linear forecasting, the precursor model (tuned on Jun-Aug only),
 *    the Nemotron weekly-digest provider, and each with the external warning Telegraph confirms.
 * 4. #44: Truvian's own SLA and credit engine decides each claim; an uptime-report baseline
 *    and Nemotron are the comparisons. One Telegraph fact-check is bought where an exclusion
 *    turns on a public event (CLM-6: was Hurricane Milton a declared disaster?); it is recorded
 *    as supporting evidence and changes no amount.
 *
 * Telegraph asks are paid from Truvian's escrow (test USDC), at most two in flight.
 * Output: statseeker/runs/<time>/report.json (signed like a memo).
 */
import 'dotenv/config';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { askTypedIntent, type TypedAnswer } from '../shield/telegraph.js';
import { signAnyMemo } from '../shield/memo.js';
import { firstJson } from '../shield/commerce/llm.js';
import { SIMULATED_LABEL } from '../statseeker/estate.js';
import { INCIDENTS } from '../statseeker/incidents.js';
import { buildCase, caseFile } from '../statseeker/telemetry.js';
import { INVESTIGATOR_SYSTEM, baselineDiagnose, investigatorPrompt, parseDiagnosis, revisePrompt, scoreDiagnosis, summarise, type Diagnosis, type Evidence, type Score } from '../statseeker/diagnose.js';
import { buildHistory, evaluateAlarms, forecastAlarms, precursorAlarms, staticThresholdAlarms, tunePrecursor, weeklyDigest, FAILURES, HISTORY_END, TRAIN_END, HORIZON_DAYS, type Alarm, type Evaluation } from '../statseeker/predict.js';
import { CLAIMS, CONTRACTS, adjudicate, claimFile, uptimeReportBaseline, type Outcome } from '../statseeker/contracts.js';
import { newNimUse, nimChat, NIM_MODEL } from '../statseeker/nim.js';

const ONLY = process.env.STATSEEKER_ONLY?.trim() || 'all';
const startedAt = new Date().toISOString();
const dir = resolve('statseeker/runs', startedAt.replace(/[:.]/g, '-'));
mkdirSync(dir, { recursive: true });
const nim = newNimUse();
const asks: Array<{ purpose: string; intent: string; params: Record<string, unknown>; ok: boolean; fields: Record<string, unknown> | null; minerId: string | null; minerName: string | null; receipt: string | null; signal: string | null; costUsd: number | null; latencyMs: number; error: string | null }> = [];

// at most two Telegraph asks in flight
let inFlight = 0;
const waiters: Array<() => void> = [];
/** Intents this product never asks (monitoring and contract-audit intents Truvian does not buy). */
const NEVER_ASK = new Set(['SLA_COMPLIANCE_GENERAL', 'SERVER_UPTIME_MONITOR_GENERAL', 'API_HEALTH_CHECK_GENERAL', 'CONTRACT_OBLIGATION_AUDIT_GENERAL']);
async function ask(purpose: string, intent: string, params: Record<string, unknown>, question: string): Promise<TypedAnswer> {
  if (NEVER_ASK.has(intent)) throw new Error(`${intent} is not asked by this product`);
  while (inFlight >= 2) await new Promise<void>((r) => waiters.push(r));
  inFlight++;
  try {
    const a = await askTypedIntent(intent, params, question);
    asks.push({
      purpose, intent, params, ok: a.ok, fields: a.fields, minerId: a.minerId ?? null, minerName: a.minerName ?? null, receipt: a.receipt?.hash ?? null,
      signal: a.signalHash ? `https://devnode.telegraphprotocol.com/engine/v1/signal/${a.signalHash}` : null, costUsd: a.costUsd ?? null, latencyMs: a.latencyMs, error: a.ok ? null : (a.error ?? 'no answer').slice(0, 300),
    });
    console.error(`  telegraph ${intent} for ${purpose}: ${a.ok ? 'ok' : `FAILED ${a.error?.slice(0, 120)}`} ${a.minerName ?? ''} $${a.costUsd ?? '?'}`);
    return a;
  } finally {
    inFlight--;
    waiters.shift()?.();
  }
}

async function pool<T, R>(items: T[], n: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i]!); } }));
  return out;
}

const json = (text: string): unknown => { try { return firstJson(text); } catch { return null; } };

// ---------------------------------------------------------------------------
// 1-2. Incidents (#39, #40, #41)
// ---------------------------------------------------------------------------

interface IncidentResult {
  id: string; title: string; useCases: string[]; truth: unknown; external: unknown;
  baseline: { diagnosis: Diagnosis; score: Score; ms: number };
  llm: { diagnosis: Diagnosis | null; score: Score | null; ms: number; error: string | null };
  llmTelegraph: { diagnosis: Diagnosis | null; score: Score | null; ms: number; evidence: Evidence | null; asked: boolean; error: string | null };
}

async function runIncidents(): Promise<IncidentResult[]> {
  mkdirSync('statseeker/data', { recursive: true });
  return pool(INCIDENTS, 2, async (inc) => {
    const c = buildCase(inc);
    const d = join('statseeker/data', inc.id);
    mkdirSync(d, { recursive: true });
    writeFileSync(join(d, 'cdt_device.json'), JSON.stringify(c.devices));
    writeFileSync(join(d, 'cdt_port.json'), JSON.stringify(c.ports));
    writeFileSync(join(d, 'event_record.json'), JSON.stringify(c.events, null, 1));
    writeFileSync(join(d, 'syslog.json'), JSON.stringify(c.syslog, null, 1));
    writeFileSync(join(d, 'ops_probes_changes.json'), JSON.stringify({ simulated: SIMULATED_LABEL, note: 'NOT Statseeker data: the retailer\'s own business KPIs, synthetic probes of third parties, and change log (all simulated)', ops: c.ops, probes: c.probes, changes: c.changes }));
    const file = caseFile(inc, c);
    writeFileSync(join(d, 'case.txt'), file);

    const t0 = Date.now();
    const bd = baselineDiagnose(inc, c);
    const baseline = { diagnosis: bd, score: scoreDiagnosis(inc, bd), ms: Date.now() - t0 };

    const r: IncidentResult = { id: inc.id, title: inc.title, useCases: inc.useCases, truth: inc.truth, external: inc.external ?? null, baseline, llm: { diagnosis: null, score: null, ms: 0, error: null }, llmTelegraph: { diagnosis: null, score: null, ms: 0, evidence: null, asked: false, error: null } };
    try {
      const { text, ms } = await nimChat(INVESTIGATOR_SYSTEM, investigatorPrompt(file), nim);
      const parsed = json(text);
      if (!parsed) throw new Error(`reply was not JSON: ${text.slice(0, 120)}`);
      const first = parseDiagnosis(parsed);
      r.llm = { diagnosis: first, score: scoreDiagnosis(inc, first), ms, error: null };
      // (c) the same investigator with the outside evidence it asked for
      const t1 = Date.now();
      if (first.externalCheck) {
        r.llmTelegraph.asked = true;
        const a = await ask(inc.id, 'FACT_CHECK_GENERAL', { claim: first.externalCheck }, first.externalCheck);
        const f = a.fields ?? {};
        const ev: Evidence = { claim: first.externalCheck, verdict: a.ok ? String(f.verdict ?? '') : null, reasoning: a.ok ? String(f.reasoning ?? '').slice(0, 700) : null, sources: a.ok && Array.isArray(f.sources) ? f.sources.map(String).slice(0, 5) : [], minerName: a.minerName ?? null, error: a.ok ? null : (a.error ?? 'no answer') };
        r.llmTelegraph.evidence = ev;
        const rev = await nimChat(INVESTIGATOR_SYSTEM, revisePrompt(file, first, ev), nim);
        const p2 = json(rev.text);
        if (!p2) throw new Error(`revision was not JSON: ${rev.text.slice(0, 120)}`);
        const second = parseDiagnosis(p2);
        r.llmTelegraph = { ...r.llmTelegraph, diagnosis: second, score: scoreDiagnosis(inc, second), ms: ms + (Date.now() - t1) };
      } else {
        // nothing to check outside: the first assessment stands
        r.llmTelegraph = { ...r.llmTelegraph, diagnosis: first, score: scoreDiagnosis(inc, first), ms };
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!r.llm.diagnosis) r.llm.error = msg; else r.llmTelegraph.error = msg;
      console.error(`  ${inc.id}: ${msg}`);
    }
    console.error(`${inc.id}: truth ${inc.truth.rootCause}/${inc.truth.priority} | rules ${bd.rootCause}/${bd.priority} | llm ${r.llm.diagnosis?.rootCause ?? 'ERR'}/${r.llm.diagnosis?.priority ?? ''} | llm+tg ${r.llmTelegraph.diagnosis?.rootCause ?? 'ERR'}/${r.llmTelegraph.diagnosis?.priority ?? ''}${r.llmTelegraph.evidence ? ` [${r.llmTelegraph.evidence.verdict ?? 'no answer'}]` : ''}`);
    return r;
  });
}

// ---------------------------------------------------------------------------
// 3. Predictive reliability (#42)
// ---------------------------------------------------------------------------

const PREDICT_SYSTEM = `You are a predictive reliability provider for a retailer's network (SIMULATED data). Each week you get a digest of the riskiest monitored entities: errPct = hourly interface receive error percent (RxErrorPercent), util = hourly interface utilisation percent, rtt = router ping round-trip ms. Name only the entities you expect to FAIL (go down, flap, or become unusable for the business) within the next ${HORIZON_DAYS} days. Be selective: every false alarm costs an engineer a site visit. One-off spikes that came back to normal are not precursors; sustained rising trends are.
Answer with JSON only: {"atRisk":[{"entity":"<exact entity name from the digest>","why":"<short>"}]}`;

const HURRICANE_CLAIM = 'By 8 October 2024 the US National Hurricane Center had issued a hurricane warning for the Tampa Bay area of Florida ahead of Hurricane Milton.';
/** The warning time used when Telegraph confirms the claim: 00:00 UTC on 8 October 2024 (the claim's own "by" date). */
const HURRICANE_ALARM_AT = Date.parse('2024-10-08T00:00:00Z') / 1000;

async function runPredict() {
  const h = buildHistory();
  const tuned = tunePrecursor(h);
  const test = { from: Date.parse(TRAIN_END) / 1000, to: Date.parse(HISTORY_END) / 1000 };
  const alarms: Record<string, Alarm[]> = { 'static threshold': staticThresholdAlarms(h), 'linear forecast (72 h trend)': forecastAlarms(h), [`precursor model (tuned on Jun-Aug: k=${tuned.k}, m=${tuned.m})`]: precursorAlarms(h, { k: tuned.k, m: tuned.m }) };

  // Nemotron weekly digests over the test window
  const weeks: number[] = [];
  for (let t = test.from; t < test.to; t += 7 * 86400) weeks.push(t);
  const llmAlarms: Alarm[] = [];
  const llmWeeks: Array<{ week: string; atRisk: unknown; error: string | null }> = [];
  await pool(weeks, 3, async (w) => {
    try {
      const { text } = await nimChat(PREDICT_SYSTEM, `Week starting ${new Date(w * 1000).toISOString().slice(0, 10)}. Digest:\n${weeklyDigest(h, w)}`, nim, 600);
      const p = json(text) as { atRisk?: Array<{ entity?: string; why?: string }> } | null;
      const list = Array.isArray(p?.atRisk) ? p!.atRisk : [];
      for (const a of list) if (a.entity) llmAlarms.push({ entity: String(a.entity), time: w, source: 'nemotron-weekly', why: String(a.why ?? '') });
      llmWeeks.push({ week: new Date(w * 1000).toISOString().slice(0, 10), atRisk: list, error: p ? null : `not JSON: ${text.slice(0, 100)}` });
    } catch (err) {
      llmWeeks.push({ week: new Date(w * 1000).toISOString().slice(0, 10), atRisk: [], error: err instanceof Error ? err.message : String(err) });
    }
  });
  alarms[`Nemotron weekly digest (${NIM_MODEL})`] = llmAlarms;

  // External precursor through Telegraph
  const a = await ask('#42 hurricane warning', 'FACT_CHECK_GENERAL', { claim: HURRICANE_CLAIM }, HURRICANE_CLAIM);
  const verdict = a.ok ? String(a.fields?.verdict ?? '') : null;
  const confirmed = verdict === 'True' || verdict === 'Mostly True';
  const external: Alarm[] = confirmed ? ['st-101-rtr', 'rx-201-rtr'].map((entity) => ({ entity, time: HURRICANE_ALARM_AT, source: 'telegraph-fact-check', why: `hurricane warning confirmed by Telegraph (${verdict})` })) : [];
  const precursorKey = Object.keys(alarms).find((k) => k.startsWith('precursor'))!;
  alarms[`precursor model + Telegraph external warning`] = [...alarms[precursorKey]!, ...external];
  alarms[`Nemotron weekly + Telegraph external warning`] = [...llmAlarms, ...external];

  const results: Record<string, Evaluation> = {};
  for (const [k, v] of Object.entries(alarms)) results[k] = evaluateAlarms(v, test);
  for (const [k, v] of Object.entries(results)) console.error(`#42 ${k}: detected ${v.detected}/${v.failures}, false alarms ${v.falseAlarms}, median warning ${v.medianWarningHours} h`);
  return { horizonDays: HORIZON_DAYS, failures: FAILURES, tuned, external: { claim: HURRICANE_CLAIM, verdict, confirmed, alarmAt: new Date(HURRICANE_ALARM_AT * 1000).toISOString(), reasoning: a.ok ? String(a.fields?.reasoning ?? '').slice(0, 600) : a.error ?? null, sources: a.ok && Array.isArray(a.fields?.sources) ? a.fields!.sources : [] }, llmWeeks: llmWeeks.sort((x, y) => x.week.localeCompare(y.week)), results };
}

// ---------------------------------------------------------------------------
// 4. Service assurance and contract (#44)
// ---------------------------------------------------------------------------

const CLAIM_SYSTEM = `You adjudicate service-credit claims against carrier service agreements (SIMULATED agreements and records). Use only the agreement and the records. Credits are a percentage of MRC from the schedule; compute availability = (minutes in month - qualifying outage minutes) / minutes in month.
Outcome: "valid" if the agreement supports at least the claimed credit, "partly_valid" if it supports less than claimed but more than zero, "invalid" if it supports nothing.
Answer with JSON only: {"outcome":"valid|partly_valid|invalid","creditUsd":<number>,"qualifyingMinutes":<number>,"reasons":["<short, cite the record>"]}`;

interface ClaimDecision { outcome: Outcome | null; creditUsd: number | null; reasons: string[]; ms: number; error: string | null }

/** Public events an exclusion turns on, checked on Telegraph (FACT_CHECK_GENERAL). Evidence only: amounts come from the records. */
const EXCLUSION_CHECKS: Record<string, string> = {
  'CLM-6': 'Hurricane Milton was declared a major disaster for the state of Florida by the US President in October 2024.',
};

async function runClaims() {
  return pool(CLAIMS, 2, async (c) => {
    const k = CONTRACTS[c.circuit.startsWith('CA-') ? 'Carrier A' : 'Carrier B'];
    const file = `${k.text}\n\n${claimFile(c)}`;
    const t0 = Date.now();
    const engine = adjudicate(c);
    const engineMs = Date.now() - t0;
    const uptime = uptimeReportBaseline(c);
    let llm: ClaimDecision;
    try {
      const { text, ms } = await nimChat(CLAIM_SYSTEM, file, nim, 700);
      const p = json(text) as { outcome?: string; creditUsd?: number; reasons?: unknown[] } | null;
      if (!p) throw new Error(`not JSON: ${text.slice(0, 100)}`);
      const o = String(p.outcome ?? '');
      llm = { outcome: (['valid', 'partly_valid', 'invalid'].includes(o) ? o : null) as Outcome | null, creditUsd: typeof p.creditUsd === 'number' ? p.creditUsd : Number(p.creditUsd ?? NaN) || 0, reasons: Array.isArray(p.reasons) ? p.reasons.map(String).slice(0, 6) : [], ms, error: null };
    } catch (err) { llm = { outcome: null, creditUsd: null, reasons: [], ms: 0, error: err instanceof Error ? err.message : String(err) }; }
    let evidence: { claim: string; verdict: string | null; reasoning: string | null; sources: string[]; error: string | null } | null = null;
    const check = EXCLUSION_CHECKS[c.id];
    if (check) {
      const a = await ask(`${c.id} force-majeure exclusion`, 'FACT_CHECK_GENERAL', { claim: check }, check);
      evidence = { claim: check, verdict: a.ok ? String(a.fields?.verdict ?? '') : null, reasoning: a.ok ? String(a.fields?.reasoning ?? '').slice(0, 600) : null, sources: a.ok && Array.isArray(a.fields?.sources) ? a.fields!.sources.map(String).slice(0, 5) : [], error: a.ok ? null : (a.error ?? 'no answer') };
      engine.reasons.push(`force majeure (declared natural disaster): Telegraph fact-check "${check}" -> ${evidence.verdict ?? `no answer (${evidence.error})`}; evidence only, the outcome rests on the records`);
    }
    const credOk = (x: number | null) => x !== null && Math.abs(x - c.truth.creditUsd) <= 0.5;
    console.error(`${c.id}: truth ${c.truth.outcome} $${c.truth.creditUsd} | engine ${engine.outcome} $${engine.creditUsd} | uptime ${uptime.outcome} $${uptime.creditUsd} | llm ${llm.outcome} $${llm.creditUsd}${evidence ? ` | fact-check ${evidence.verdict ?? 'no answer'}` : ''}`);
    return {
      id: c.id, circuit: c.circuit, month: c.month, claimedCreditUsd: c.claimedCreditUsd, truth: c.truth,
      engine: { ...engine, ms: engineMs, outcomeOk: engine.outcome === c.truth.outcome, creditOk: credOk(engine.creditUsd) },
      uptime: { ...uptime, outcomeOk: uptime.outcome === c.truth.outcome, creditOk: credOk(uptime.creditUsd) },
      llm: { ...llm, outcomeOk: llm.outcome === c.truth.outcome, creditOk: credOk(llm.creditUsd) },
      evidence,
    };
  });
}

// ---------------------------------------------------------------------------

const incidents = ONLY === 'all' || ONLY === 'incidents' ? await runIncidents() : [];
const predict = ONLY === 'all' || ONLY === 'predict' ? await runPredict() : null;
const claims = ONLY === 'all' || ONLY === 'claims' ? await runClaims() : [];

const sumOf = (pick: (r: IncidentResult) => Score | null, filter: (r: IncidentResult) => boolean = () => true) => summarise(incidents.filter(filter).map(pick).filter((s): s is Score => s !== null));
const msOf = (pick: (r: IncidentResult) => number) => (incidents.length ? Math.round(incidents.reduce((a, r) => a + pick(r), 0) / incidents.length) : 0);
const incidentSummary = incidents.length ? {
  all: { rules: sumOf((r) => r.baseline.score), nemotron: sumOf((r) => r.llm.score), nemotronTelegraph: sumOf((r) => r.llmTelegraph.score) },
  retail39: { rules: sumOf((r) => r.baseline.score, (r) => r.useCases.includes('#39')), nemotron: sumOf((r) => r.llm.score, (r) => r.useCases.includes('#39')), nemotronTelegraph: sumOf((r) => r.llmTelegraph.score, (r) => r.useCases.includes('#39')) },
  pharmacy40: { rules: sumOf((r) => r.baseline.score, (r) => r.useCases.includes('#40')), nemotron: sumOf((r) => r.llm.score, (r) => r.useCases.includes('#40')), nemotronTelegraph: sumOf((r) => r.llmTelegraph.score, (r) => r.useCases.includes('#40')) },
  externalTied: { rules: sumOf((r) => r.baseline.score, (r) => r.external !== null), nemotron: sumOf((r) => r.llm.score, (r) => r.external !== null), nemotronTelegraph: sumOf((r) => r.llmTelegraph.score, (r) => r.external !== null) },
  msPerInvestigation: { rules: msOf((r) => r.baseline.ms), nemotron: msOf((r) => r.llm.ms), nemotronTelegraph: msOf((r) => r.llmTelegraph.ms) },
  telegraphAsks: incidents.filter((r) => r.llmTelegraph.asked).length,
} : null;
const acc = (xs: boolean[]) => (xs.length ? Math.round(xs.filter(Boolean).length / xs.length * 1000) / 1000 : 0);
const claimSummary = claims.length ? {
  engine: { outcome: acc(claims.map((c) => c.engine.outcomeOk)), credit: acc(claims.map((c) => c.engine.creditOk)), totalCreditUsd: claims.reduce((a, c) => a + c.engine.creditUsd, 0) },
  uptimeReport: { outcome: acc(claims.map((c) => c.uptime.outcomeOk)), credit: acc(claims.map((c) => c.uptime.creditOk)), totalCreditUsd: claims.reduce((a, c) => a + c.uptime.creditUsd, 0) },
  nemotron: { outcome: acc(claims.map((c) => c.llm.outcomeOk)), credit: acc(claims.map((c) => c.llm.creditOk)), totalCreditUsd: claims.reduce((a, c) => a + (c.llm.creditUsd ?? 0), 0) },
  truthTotalCreditUsd: claims.reduce((a, c) => a + c.truth.creditUsd, 0),
  claimedTotalUsd: claims.reduce((a, c) => a + c.claimedCreditUsd, 0),
} : null;

const telegraphUsd = Number(asks.reduce((t, a) => t + (a.costUsd ?? 0), 0).toFixed(4));
const report = {
  version: 'truvian-statseeker/2', simulated: SIMULATED_LABEL, startedAt, finishedAt: new Date().toISOString(), only: ONLY,
  models: { investigator: { provider: 'NVIDIA hosted API (build.nvidia.com)', ...nim } },
  cost: { telegraphUsd, telegraphAsks: asks.length, telegraphAnswered: asks.filter((a) => a.ok).length, nimTokens: nim.promptTokens + nim.completionTokens },
  incidentSummary, incidents, predict, claimSummary, claims, telegraph: asks,
};
const signed = await signAnyMemo(report);
writeFileSync(join(dir, 'report.json'), JSON.stringify({ report, ...signed }, null, 2));
console.error(`\nstatseeker run: Telegraph ${asks.length} asks (${report.cost.telegraphAnswered} answered) $${telegraphUsd}; Nemotron ${nim.calls} calls, ${report.cost.nimTokens} tokens, ${nim.failures} failures -> ${dir}`);
console.log(JSON.stringify({ incidentSummary, predict: predict?.results ?? null, claimSummary }, null, 2));
