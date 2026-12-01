/**
 * Statseeker use case #43: network capacity and capital allocation, on the
 * SIMULATED estate. Writes statseeker/capacity/data/ and a signed run record
 * statseeker/capacity/runs/<time>/report.json.
 *
 *   DOTENV_CONFIG_PATH=/path/to/.env npx tsx src/scripts/capacity-plan.ts
 *   CAPACITY_OFFLINE=1 npx tsx src/scripts/capacity-plan.ts     # no Telegraph, no Nemotron, no cost
 *
 * 1. Backtest: four deterministic forecasters and Nemotron fitted on Dec 2024 - May 2026,
 *    scored on Jun - Nov 2026 (held out).
 * 2. Decision backtest: each forecaster's plan made in June 2026, realised over the next
 *    24 months of the simulated truth.
 * 3. Telegraph: the USD/EUR rate (FX_NOW_EUR, CURRENCY_EXCHANGE_CONVERT) prices the EU
 *    router quote; a fact-check and a research ask establish the ISR4331's end of software
 *    maintenance, which triggers the lifecycle policy. Each answer is checked against a
 *    reference read independently (ECB via Frankfurter; Cisco's notice).
 * 4. The December 2026 plan with and without those facts, a Nemotron planner, and the
 *    oracle, all realised against the simulated future; the lines Telegraph changed.
 * Telegraph spend is capped at CAPACITY_TELEGRAPH_BUDGET (default 0.10 USD).
 */
import 'dotenv/config';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { askTypedIntent, type TypedAnswer } from '../shield/telegraph.js';
import { signAnyMemo } from '../shield/memo.js';
import { firstJson } from '../shield/commerce/llm.js';
import { newNimUse, nimChat } from '../statseeker/nim.js';
import * as C from '../statseeker/capacity.js';

const OFFLINE = process.env.CAPACITY_OFFLINE === '1';
/** Re-use the Telegraph answers recorded in an earlier signed run instead of buying them again. */
const REPLAY = process.env.CAPACITY_REPLAY?.trim() || null;
const replayed: { from: string; sha256: string; signer: string | null; asks: AskRecord[] } | null = REPLAY ? (() => {
  const j = JSON.parse(readFileSync(REPLAY, 'utf8')) as { report: { telegraph: AskRecord[] }; sha256: string; signer: string | null };
  const at = REPLAY.indexOf('statseeker/');
  return { from: at >= 0 ? REPLAY.slice(at) : REPLAY, sha256: j.sha256, signer: j.signer, asks: j.report.telegraph };
})() : null;
const DECISION_DATE = '2026-12-01';
const BUDGET_USD = Number(process.env.CAPACITY_TELEGRAPH_BUDGET ?? 0.1);
const startedAt = new Date().toISOString();
const root = resolve('statseeker/capacity');
const dir = join(root, 'runs', startedAt.replace(/[:.]/g, '-'));
mkdirSync(dir, { recursive: true });
mkdirSync(join(root, 'data'), { recursive: true });
const nim = newNimUse();

// ---------------------------------------------------------------------------
// Telegraph, with a spend cap and a full record of every ask
// ---------------------------------------------------------------------------

interface AskRecord { replayedFrom?: string; purpose: string; intent: string; params: Record<string, unknown>; askedAt: string; ok: boolean; fields: Record<string, unknown> | null; minerId: string | null; minerName: string | null; servedRank: number | null; receipt: TypedAnswer['receipt'] | null; signal: string | null; costUsd: number | null; latencyMs: number; error: string | null }
const asks: AskRecord[] = [];
const spent = () => asks.filter((a) => !a.replayedFrom).reduce((t, a) => t + (a.costUsd ?? 0), 0);

async function ask(purpose: string, intent: string, params: Record<string, unknown>, question: string): Promise<AskRecord | null> {
  if (OFFLINE) return null;
  if (replayed) {
    const r = replayed.asks.find((x) => x.intent === intent && x.purpose === purpose);
    if (!r) { console.error(`  telegraph ${intent} for ${purpose}: not in the replayed run, not asked`); return null; }
    const rec = { ...r, replayedFrom: replayed.from };
    asks.push(rec);
    console.error(`  telegraph ${intent} for ${purpose}: replayed (${r.ok ? 'ok' : 'failed'}, bought ${r.askedAt} for $${r.costUsd ?? '?'})`);
    return rec;
  }
  if (spent() + 0.02 > BUDGET_USD) { console.error(`  telegraph ${intent} for ${purpose}: skipped, budget ${BUDGET_USD} USD reached`); return null; }
  const askedAt = new Date().toISOString();
  const a = await askTypedIntent(intent, params, question);
  const rec: AskRecord = {
    purpose, intent, params, askedAt, ok: a.ok, fields: a.fields, minerId: a.minerId ?? null, minerName: a.minerName ?? null, servedRank: a.servedRank ?? null,
    receipt: a.receipt ?? null, signal: a.signalHash ? `https://devnode.telegraphprotocol.com/engine/v1/signal/${a.signalHash}` : null,
    costUsd: a.costUsd ?? null, latencyMs: a.latencyMs, error: a.ok ? null : (a.error ?? 'no answer').slice(0, 300),
  };
  asks.push(rec);
  console.error(`  telegraph ${intent} for ${purpose}: ${a.ok ? 'ok' : `FAILED ${rec.error?.slice(0, 120)}`} ${a.minerName ?? ''} $${a.costUsd ?? '?'}`);
  return rec;
}

const json = (text: string): unknown => { try { return firstJson(text); } catch { return null; } };

// ---------------------------------------------------------------------------
// 0. The simulated Statseeker data and the planning inputs
// ---------------------------------------------------------------------------

writeFileSync(join(root, 'data', 'cdt_port_capacity.json'), JSON.stringify(C.capacityEnvelope()));
writeFileSync(join(root, 'data', 'business_plan.json'), JSON.stringify({
  simulated: C.CAPACITY_LABEL,
  note: 'NOT Statseeker data: the business plan as the planner knows it in December 2026 (status per initiative). What actually happens after that is hidden truth inside src/statseeker/capacity.ts.',
  asOf: C.monthKey(C.NOW), initiatives: C.BUSINESS_PLAN.filter((b) => b.announced < C.NOW).map((b) => ({ id: b.id, site: b.site, title: b.title, announced: C.monthKey(b.announced), plannedGoLive: C.monthKey(b.plannedMonth), plannedUpliftPct: Math.round(b.plannedUplift * 100), view: C.planView(b.site, C.NOW).find((s) => s.id === b.id) ?? 'cancelled' })),
}, null, 1));
writeFileSync(join(root, 'data', 'options.json'), JSON.stringify({
  simulated: C.CAPACITY_LABEL,
  note: 'SIMULATED price list, lead times and cost model. The only real inputs to a plan are the FX rate and the vendor lifecycle facts, bought on Telegraph at run time.',
  capexBudgetUsd: C.CAPEX_BUDGET_USD, horizonMonths: C.HORIZON, planningThresholdPct: C.PLAN_THRESHOLD,
  degradedHoursModel: '360 busy hours a month; degraded hours = 360 x min(1, ((u - 85) / 30)^2) for busy-hour p95 demand u > 85 % of the link',
  riskUsdPerDegradedHour: C.RISK_USD_PER_DEGRADED_HOUR, routerQuotes: C.ROUTER_QUOTES, lifecyclePolicy: C.LIFECYCLE_POLICY,
  options: Object.fromEntries(C.PRIMARY.map((l) => [l.key, { platform: l.platform, capacityMbps: l.capacityMbps, options: C.optionsFor(l) }])),
}, null, 1));

// ---------------------------------------------------------------------------
// 1. Forecast backtest
// ---------------------------------------------------------------------------

const T = C.BACKTEST_CUT, H = C.HORIZON;
const FORECAST_SYSTEM = `You forecast network capacity for a retailer (SIMULATED data). For each WAN link you get the monthly busy-hour 95th-percentile utilisation, percent of the link's current capacity, as recorded by Statseeker (it cannot exceed 100 %), and the business plan. Forecast the busy-hour p95 DEMAND (percent of current capacity; it may exceed 100 if demand outgrows the link) for each of the next 24 months. Account for growth, seasonality and the planned initiatives.
Answer with JSON only: {"forecasts":{"<link exactly as given>":[24 numbers]}}`;

async function nemotronForecast(t: number): Promise<{ forecasts: Map<string, number[]>; filled: string[]; error: string | null; ms: number }> {
  const filled: string[] = [];
  const out = new Map<string, number[]>();
  let error: string | null = null, ms = 0;
  if (!OFFLINE) {
    try {
      const r = await nimChat(FORECAST_SYSTEM, `Months observed: ${C.monthKey(0)} to ${C.monthKey(t - 1)}. Forecast ${C.monthKey(t)} to ${C.monthKey(t + H - 1)}.\n\nObserved busy-hour p95 (%):\n${C.monthlyTable(t)}\n\nBusiness plan:\n${C.planText(t)}`, nim, 3500);
      ms = r.ms;
      const p = json(r.text) as { forecasts?: Record<string, unknown> } | null;
      if (!p?.forecasts) throw new Error(`reply was not the JSON asked for: ${r.text.slice(0, 120)}`);
      for (const l of C.PRIMARY) {
        const arr = Array.isArray(p.forecasts[l.key]) ? (p.forecasts[l.key] as unknown[]).map(Number).filter(Number.isFinite) : [];
        if (arr.length >= 6) out.set(l.key, Array.from({ length: H }, (_, k) => Math.round((arr[Math.min(k, arr.length - 1)] ?? 0) * 100) / 100));
      }
    } catch (err) { error = err instanceof Error ? err.message : String(err); console.error(`  Nemotron forecast: ${error}`); }
  } else error = 'offline';
  for (const l of C.PRIMARY) if (!out.has(l.key)) { filled.push(l.key); const last = C.observedMonthly(l.key, t).at(-1)!; out.set(l.key, Array.from({ length: H }, () => last)); }
  return { forecasts: out, filled, error, ms };
}

console.error(`#43 backtest: fit ${C.monthKey(0)}..${C.monthKey(T - 1)}, hold out ${C.monthKey(T)}..${C.monthKey(T + 5)}`);
const nemoFc = await nemotronForecast(T);
const fcAt18: Record<string, Map<string, number[]>> = {};
for (const m of C.FORECASTERS) fcAt18[m] = C.forecastAll(m, T, H);
fcAt18[`nemotron (${nim.model})`] = nemoFc.forecasts;
const backtest = {
  allLinks: C.FORECASTERS.map((m) => C.scoreForecasts(m, C.forecastAll(m, T, 6, C.LINKS), T, 6)),
  primaryLinks: Object.entries(fcAt18).map(([m, fc]) => C.scoreForecasts(m, fc, T, 6)),
  nemotron: { filledWithLastValue: nemoFc.filled, error: nemoFc.error, ms: nemoFc.ms },
  perLink: C.PRIMARY.map((l) => ({
    link: l.key,
    actualHoldoutPeak: Math.max(...C.observedMonthly(l.key, T + 6).slice(T)),
    forecastHoldoutPeak: Object.fromEntries(Object.entries(fcAt18).map(([m, fc]) => [m, Math.max(...fc.get(l.key)!.slice(0, 6))])),
  })),
};
for (const s of backtest.primaryLinks) console.error(`  ${s.method}: MAPE ${s.mape}% bias ${s.biasPts} pts, breaches ${s.breaches.truePositive}/${s.breaches.actual} (false ${s.breaches.falseAlarms.length})`);

// ---------------------------------------------------------------------------
// 2. Telegraph facts and their references
// ---------------------------------------------------------------------------

const EUR_AMOUNT = C.ROUTER_QUOTES.euDistributor.unit + C.ROUTER_QUOTES.euDistributor.shipping;
const LIFECYCLE_CLAIM = "Cisco's end-of-life notice for the ISR 4331 router (ISR4331/K9) set 31 August 2025 as the end of software maintenance releases and 30 November 2028 as the last date of support.";
const LIFECYCLE_QUESTION = 'According to Cisco, when did software maintenance releases end for the Cisco ISR 4331 router (ISR4331/K9), and what is its last date of support?';

const fxNow = await ask('#43 USD/EUR rate for the EU router quote', 'FX_NOW_EUR', { currency: 'EUR' }, 'What is the current USD/EUR mid-market rate (EUR per USD)?');
const convert = await ask('#43 EU router quote in USD', 'CURRENCY_EXCHANGE_CONVERT', { from_currency: 'EUR', to_currency: 'USD', amount: EUR_AMOUNT }, `What is ${EUR_AMOUNT} EUR in USD at today's rate?`);
const factCheck = await ask('#43 ISR4331 lifecycle (fact-check)', 'FACT_CHECK_GENERAL', { claim: LIFECYCLE_CLAIM }, LIFECYCLE_CLAIM);
const research = await ask('#43 ISR4331 lifecycle (research)', 'RESEARCH_QUERY_GENERAL', { question: LIFECYCLE_QUESTION }, LIFECYCLE_QUESTION);

const facts = C.factsFromAnswers({ fxNow: fxNow?.ok ? fxNow.fields : null, convert: convert?.ok ? convert.fields : null, convertAmountEur: EUR_AMOUNT, factCheck: factCheck?.ok ? factCheck.fields : null, research: research?.ok ? research.fields : null }, DECISION_DATE);

// References, read independently and used only to score the answers and realise plans
let ecb: { date: string; eurPerUsd: number; url: string; fetchedAt: string } | null = null;
if (!OFFLINE) {
  const url = 'https://api.frankfurter.dev/v1/latest?base=USD&symbols=EUR';
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(20_000) });
    const j = (await r.json()) as { date?: string; rates?: { EUR?: number } };
    if (typeof j.rates?.EUR === 'number') ecb = { date: String(j.date), eurPerUsd: j.rates.EUR, url, fetchedAt: new Date().toISOString() };
  } catch (err) { console.error(`  ECB reference: ${err instanceof Error ? err.message : err}`); }
}
const trueFacts: C.Facts = { eurPerUsd: ecb?.eurPerUsd ?? facts.eurPerUsd, eurPerUsdSource: ecb ? `ECB reference via Frankfurter ${ecb.date}` : facts.eurPerUsdSource, pastSoftwareMaintenance: ['Cisco ISR4331'], lifecycleSource: `Cisco ${C.CISCO_ISR4331_LIFECYCLE.notice}, read ${C.CISCO_ISR4331_LIFECYCLE.readAt}` };
const answerChecks = {
  fxNow: fxNow?.ok && ecb ? { telegraph: Number(fxNow.fields?.rate), ecb: ecb.eurPerUsd, diffPct: Math.round((Number(fxNow.fields?.rate) / ecb.eurPerUsd - 1) * 10000) / 100 } : null,
  convert: convert?.ok && ecb ? { telegraphUsd: Number(convert.fields?.converted_amount), ecbUsd: Math.round(EUR_AMOUNT / ecb.eurPerUsd * 100) / 100, diffPct: Math.round((Number(convert.fields?.converted_amount) / (EUR_AMOUNT / ecb.eurPerUsd) - 1) * 10000) / 100 } : null,
  fxNowDirection: fxNow?.ok && ecb ? (Math.abs(Number(fxNow.fields?.rate) / ecb.eurPerUsd - 1) <= 0.02 ? 'EUR per USD, as the intent asks' : Math.abs(Number(fxNow.fields?.rate) * ecb.eurPerUsd - 1) <= 0.02 ? 'USD per EUR: the inverse of what the intent asks' : 'neither direction matches the ECB rate') : null,
  usedRate: ecb ? { eurPerUsd: facts.eurPerUsd, diffPctFromEcb: Math.round((facts.eurPerUsd / ecb.eurPerUsd - 1) * 10000) / 100 } : null,
  lifecycle: {
    reference: C.CISCO_ISR4331_LIFECYCLE,
    factCheckVerdict: factCheck?.ok ? String(factCheck.fields?.verdict ?? '') : null,
    stated: facts.eoswmStated.map((x) => ({ ...x, matchesCisco: x.dates.length ? x.dates.every((d) => d === C.CISCO_ISR4331_LIFECYCLE.endOfSoftwareMaintenance) : null })),
    pastAtDecisionByTelegraph: facts.pastSoftwareMaintenance.length > 0,
    pastAtDecisionByCisco: C.CISCO_ISR4331_LIFECYCLE.endOfSoftwareMaintenance < DECISION_DATE,
  },
};
console.error(`  facts: EUR/USD ${facts.eurPerUsd} (${facts.eurPerUsdSource}); lifecycle: ${facts.lifecycleSource}`);

// ---------------------------------------------------------------------------
// 3. Decision backtest: plans made in June 2026, realised over the next 24 months
// ---------------------------------------------------------------------------

const realisedAt18 = Object.entries({ ...fcAt18, oracle: C.oracle(T, H) }).map(([m, fc]) => {
  const plan = C.optimise(m, fc, m === 'oracle' ? trueFacts : facts);
  return { plan, realised: C.realise(plan, T, H, trueFacts) };
});
const oracle18 = realisedAt18.find((x) => x.plan.name === 'oracle')!.realised.totalUsd;
const decisionBacktest = realisedAt18.map((x) => ({ method: x.plan.name, capexUsd: x.plan.capexUsd, expectedUsd: x.plan.expectedTotalUsd, realised: x.realised, regretUsd: x.realised.totalUsd - oracle18, actions: x.plan.lines.filter((l) => l.option !== 'none').map((l) => `${l.link}: ${l.option}`) }));
for (const d of decisionBacktest) console.error(`  plan Jun 2026 from ${d.method}: realised ${d.realised.totalUsd} USD (regret ${d.regretUsd})`);

// ---------------------------------------------------------------------------
// 4. The December 2026 plan
// ---------------------------------------------------------------------------

const fcNow = C.forecastAll('driver_aware', C.NOW, H);
const variants: Record<string, C.Facts> = {
  'without Telegraph (budget FX, no lifecycle facts)': C.NO_FACTS,
  'FX from Telegraph only': { ...C.NO_FACTS, eurPerUsd: facts.eurPerUsd, eurPerUsdSource: facts.eurPerUsdSource },
  'lifecycle from Telegraph only': { ...C.NO_FACTS, pastSoftwareMaintenance: facts.pastSoftwareMaintenance, lifecycleSource: facts.lifecycleSource },
  'with Telegraph (FX and lifecycle)': facts,
};
// counterfactual: the FX_NOW answer taken as given, without the cross-check
const fxRaw = Number(fxNow?.fields?.rate);
if (fxNow?.ok && Number.isFinite(fxRaw) && fxRaw > 0 && Math.abs(fxRaw - facts.eurPerUsd) > 1e-6) variants['with Telegraph, FX_NOW taken as given (no cross-check)'] = { ...facts, eurPerUsd: fxRaw, eurPerUsdSource: `FX_NOW_EUR ${fxRaw} as given` };
const plansNow = Object.entries(variants).map(([name, f]) => { const plan = C.optimise(name, fcNow, f); return { name, facts: f, plan, realised: C.realise(plan, C.NOW, H, trueFacts) }; });
const oraclePlan = C.optimise('oracle (true future, true facts)', C.oracle(C.NOW, H), trueFacts);
plansNow.push({ name: oraclePlan.name, facts: trueFacts, plan: oraclePlan, realised: C.realise(oraclePlan, C.NOW, H, trueFacts) });

// Nemotron as planner, given the same forecast, options, facts and budget
const PLAN_SYSTEM = `You are a network capital planner (SIMULATED estate). Choose exactly one option per link to minimise total cost over the 24-month horizon = capex + monthly charges + congestion cost, with total capex within the budget. Respect the lifecycle policy. Congestion: a month with busy-hour p95 demand u (% of link capacity after the option goes live; options take effect after their lead time) above ${C.PLAN_THRESHOLD} has 360 x min(1, ((u - ${C.PLAN_THRESHOLD}) / 30)^2) degraded hours, each costing the link's risk rate; QoS options scale that cost by their protect factor while u < 100.
Answer with JSON only: {"plan":[{"link":"<exact link>","option":"<option id>","why":"<short>"}]}`;
let nemotronPlan: { plan: C.Plan | null; realised: C.Realised | null; overBudget: boolean; disallowed: string[]; reasons: Record<string, string>; error: string | null } = { plan: null, realised: null, overBudget: false, disallowed: [], reasons: {}, error: OFFLINE ? 'offline' : null };
if (!OFFLINE) {
  try {
    const optText = C.PRIMARY.map((l) => `${l.key} (${l.kind}, ${l.platform}, ${l.capacityMbps} Mbps, risk ${C.RISK_USD_PER_DEGRADED_HOUR[l.kind]} USD per degraded hour)\n  forecast ${C.monthKey(C.NOW)}..: ${fcNow.get(l.key)!.map((x) => Math.round(x)).join(' ')}\n${C.optionsFor(l).map((o) => `  - ${o.id}: ${o.title}; capex ${C.optionCapex(o, facts)} USD; +${o.mrcUsd} USD/month; capacity x${o.capacityX}; lead ${o.leadMonths} months${o.protect !== undefined ? `; protect ${o.protect}` : ''}${C.allowed(l, o, facts) ? '' : '; NOT ALLOWED by the lifecycle policy'}`).join('\n')}`).join('\n');
    const r = await nimChat(PLAN_SYSTEM, `Capex budget: ${C.CAPEX_BUDGET_USD} USD. Lifecycle policy: ${C.LIFECYCLE_POLICY} Platforms past end of software maintenance: ${facts.pastSoftwareMaintenance.join(', ') || 'none known'}.\n\n${optText}`, nim, 2500);
    const p = json(r.text) as { plan?: Array<{ link?: string; option?: string; why?: string }> } | null;
    if (!Array.isArray(p?.plan)) throw new Error(`reply was not the JSON asked for: ${r.text.slice(0, 120)}`);
    const disallowed: string[] = [], reasons: Record<string, string> = {};
    const lines: C.PlanLine[] = C.PRIMARY.map((l) => {
      const pick = p!.plan!.find((x) => x.link === l.key);
      let o = C.optionsFor(l).find((x) => x.id === pick?.option) ?? C.optionsFor(l)[0]!;
      if (!C.allowed(l, o, facts)) { disallowed.push(`${l.key}: ${o.id}`); }
      if (pick?.why) reasons[l.key] = String(pick.why).slice(0, 200);
      const c = C.optionCost(l, o, fcNow.get(l.key)!, facts);
      const line: C.PlanLine = { link: l.key, option: o.id, title: o.title, capex: c.capex, expected: { opex: c.opex, congestion: c.congestion, total: c.total } };
      if (o.hardware) line.supplier = C.routerCostUsd(facts.eurPerUsd).supplier;
      return line;
    });
    const plan: C.Plan = { name: `Nemotron planner (${nim.model})`, budgetUsd: C.CAPEX_BUDGET_USD, capexUsd: Math.round(lines.reduce((a, x) => a + x.capex, 0) * 100) / 100, expectedTotalUsd: lines.reduce((a, x) => a + x.expected.total, 0), lines };
    nemotronPlan = { plan, realised: C.realise(plan, C.NOW, H, trueFacts), overBudget: plan.capexUsd > C.CAPEX_BUDGET_USD, disallowed, reasons, error: null };
  } catch (err) { nemotronPlan.error = err instanceof Error ? err.message : String(err); console.error(`  Nemotron planner: ${nemotronPlan.error}`); }
}

const base = plansNow[0]!.plan, withTg = plansNow.find((p) => p.name === 'with Telegraph (FX and lifecycle)')!.plan;
const changedByTelegraph = base.lines.map((b, i) => ({ link: b.link, without: `${b.option}${b.supplier ? ` (${b.supplier})` : ''}`, with: `${withTg.lines[i]!.option}${withTg.lines[i]!.supplier ? ` (${withTg.lines[i]!.supplier})` : ''}` })).filter((x) => x.without !== x.with);
const router = { atBudgetRate: C.routerCostUsd(C.ROUTER_QUOTES.budgetEurPerUsd), atTelegraphRate: C.routerCostUsd(facts.eurPerUsd), atEcbRate: ecb ? C.routerCostUsd(ecb.eurPerUsd) : null };
for (const p of plansNow) console.error(`  plan Dec 2026 ${p.name}: capex ${p.plan.capexUsd}, realised ${p.realised.totalUsd} USD`);
if (nemotronPlan.realised) console.error(`  plan Dec 2026 Nemotron planner: capex ${nemotronPlan.plan!.capexUsd}, realised ${nemotronPlan.realised.totalUsd} USD${nemotronPlan.overBudget ? ' OVER BUDGET' : ''}${nemotronPlan.disallowed.length ? ` disallowed ${nemotronPlan.disallowed.join(', ')}` : ''}`);

// ---------------------------------------------------------------------------

const telegraphUsd = Number(spent().toFixed(4));
const report = {
  version: 'truvian-capacity/1', useCase: '#43 Network Capacity & Capital Allocation Intelligence (Statseeker)', simulated: C.CAPACITY_LABEL, startedAt, finishedAt: new Date().toISOString(), offline: OFFLINE,
  calendar: { observed: `${C.monthKey(0)}..${C.monthKey(C.OBSERVED_MONTHS - 1)}`, train: `${C.monthKey(0)}..${C.monthKey(T - 1)}`, holdout: `${C.monthKey(T)}..${C.monthKey(T + 5)}`, decisionMonth: C.monthKey(C.NOW), horizonMonths: H, simulatedFuture: `${C.monthKey(C.NOW)}..${C.monthKey(C.TOTAL_MONTHS - 1)}` },
  models: { nemotron: { provider: 'NVIDIA hosted API (build.nvidia.com)', ...nim } },
  backtest, decisionBacktest,
  telegraphFacts: { facts, references: { ecb, cisco: C.CISCO_ISR4331_LIFECYCLE }, answerChecks, router, trueFactsForRealisation: trueFacts },
  decision: {
    month: C.monthKey(C.NOW), forecaster: 'driver_aware', budgetUsd: C.CAPEX_BUDGET_USD,
    plans: plansNow.map((p) => ({ name: p.name, facts: p.facts, capexUsd: p.plan.capexUsd, expectedUsd: p.plan.expectedTotalUsd, realised: p.realised, lines: p.plan.lines })),
    nemotronPlanner: nemotronPlan, changedByTelegraph,
  },
  bottlenecks: C.bottlenecks(C.NOW, H),
  cost: { telegraphUsd, telegraphAsks: asks.length, telegraphAnswered: asks.filter((a) => a.ok).length, budgetUsd: BUDGET_USD, nimCalls: nim.calls, nimTokens: nim.promptTokens + nim.completionTokens },
  telegraph: asks,
  telegraphReplay: replayed ? { from: replayed.from, sha256: replayed.sha256, signer: replayed.signer, note: 'The Telegraph answers in this run were bought in the run named here and re-used, not bought again; their receipts and signals are that run\'s.' } : null,
};
const signed = await signAnyMemo(report);
writeFileSync(join(dir, 'report.json'), JSON.stringify({ report, ...signed }, null, 2));
console.error(`\n#43 run: Telegraph ${asks.length} asks (${report.cost.telegraphAnswered} answered) $${telegraphUsd}; Nemotron ${nim.calls} calls -> ${dir}`);
console.log(JSON.stringify({ backtest: backtest.primaryLinks, decisionBacktest: decisionBacktest.map((d) => ({ method: d.method, realised: d.realised.totalUsd, regret: d.regretUsd })), facts, changedByTelegraph, plans: plansNow.map((p) => ({ name: p.name, capex: p.plan.capexUsd, realised: p.realised.totalUsd })) }, null, 2));
