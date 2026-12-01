/**
 * NVIDIA #26 Industrial Predictive Maintenance Intelligence, end to end.
 *
 *   DOTENV_CONFIG_PATH=/path/.env npx tsx src/scripts/maintenance-intel.ts
 *   MAINT_LIMIT=20 ...   (investigate only the first 20 alarms, for a quick check)
 *   MAINT_NO_TELEGRAPH=1 (no paid asks; the Telegraph arm is skipped)
 *
 * 1. Detect: four alarm policies on the 2,000 held-out runs of AI4I 2020.
 * 2. Buy: four engineering briefs from Telegraph (RESEARCH_QUERY_GENERAL),
 *    one per failure mode, each with its receipt and signal.
 * 3. Investigate: every alarm of the learned risk model at its investigation
 *    threshold (the highest whose training recall is at least 0.9) goes to
 *    Nemotron 3 Ultra on NVIDIA's hosted NIM, twice: with the Telegraph
 *    briefs and without them. Nemotron decides intervene / no action, names
 *    the failure mode, the cause and the intervention.
 * 4. Score against the held-out incidents: missed failures, false alarms,
 *    diagnostic accuracy, and operational cost with assumed relative costs.
 *
 * Writes industrial/runs/maintenance-<timestamp>.json.
 */
import 'dotenv/config';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Buyer, str } from '../industrial/buyer.js';
import { intentRanking } from '../shield/telegraph.js';
import { MODELS, nimChat, usageSummary, callCostUsd, type NimUsage } from '../industrial/nim.js';
import { DATA_SHA256, isTest, loadRuns, type Mode } from '../industrial/maintenance/data.js';
import { ASSUMED_COSTS, confusion, fitLogistic, fitStaticLimits, operationalCost, publishedRules, riskScore, runToFailure, TOOL_LIFE_MIN, toolLifeRule } from '../industrial/maintenance/detect.js';
import { INVESTIGATOR_SYSTEM, incidentLog, investigatorPrompt, lineBaseline, parseDiagnosis, scoreTriage, type Brief, type Triage } from '../industrial/maintenance/diagnose.js';

const startedAt = new Date().toISOString();
// MAINT_MODEL=superVl switches the investigator (Ultra stopped answering NIM calls on 1 Dec after 20:20 UTC)
const MODEL = process.env.MAINT_MODEL === 'superVl' ? MODELS.superVl : MODELS.ultra;
const LIMIT = Number(process.env.MAINT_LIMIT ?? 0) || Infinity;
const NO_TG = process.env.MAINT_NO_TELEGRAPH === '1';
const CONCURRENCY = Number(process.env.MAINT_CONCURRENCY ?? 4);

const runs = loadRuns();
const train = runs.filter((r) => !isTest(r));
const test = runs.filter(isTest);
const indexOf = new Map(runs.map((r, i) => [r.udi, i]));
console.error(`runs ${runs.length}: train ${train.length}, held out ${test.length} (${test.filter((r) => r.failure).length} failures)`);

// 1. Detect
const lr = fitLogistic(train);
const sl = fitStaticLimits(train);
let invThreshold = 0.05;
for (let t = 0.95; t >= 0.05; t -= 0.01) {
  const t2 = Math.round(t * 100) / 100;
  if (confusion(train, (r) => riskScore(lr, r) >= t2).recall >= 0.9) { invThreshold = t2; break; }
}
const detectors = {
  'run to failure': runToFailure,
  [`tool-life rule (${TOOL_LIFE_MIN} min)`]: toolLifeRule,
  'static limits (train mean +/- 3 SD)': sl.detector,
  [`learned risk model (alarm threshold ${lr.threshold}, train F2)`]: (r: typeof runs[number]) => riskScore(lr, r) >= lr.threshold,
  [`learned risk model (investigation threshold ${invThreshold}, train recall >= 0.9)`]: (r: typeof runs[number]) => riskScore(lr, r) >= invThreshold,
  'reference: published generation rules (not known to a real plant)': publishedRules,
};
const detection = Object.entries(detectors).map(([name, d]) => { const c = confusion(test, d); return { policy: name, ...c, ...operationalCost(c) }; });
for (const d of detection) console.error(`${d.policy}: alarms ${d.alarms}, caught ${d.truePositives}/${d.failures}, false ${d.falseAlarms}, missed ${d.missed}, savings ${d.savingsVsRunToFailure}`);

// 2. Buy engineering briefs from Telegraph
const QUESTIONS: Array<{ mode: Mode; question: string }> = [
  { mode: 'TWF', question: 'What are the warning signs of cutting tool wear failure in CNC milling, and when should the tool be replaced to prevent breakage?' },
  { mode: 'HDF', question: 'What causes heat dissipation failures in CNC milling when process temperature barely exceeds ambient air at low spindle speed, and how are they prevented?' },
  { mode: 'PWF', question: 'Why do CNC milling processes fail when cutting power is too low or too high, and what setup or maintenance actions prevent power failures?' },
  { mode: 'OSF', question: 'What causes overstrain failure in CNC milling when high torque is applied to a worn tool, and what interventions prevent it?' },
];
const buyer = new Buyer({ capUsd: 0.12, reuseSeconds: 3600 });
let briefs: Brief[] = [];
let briefsFrom: string | null = null;
let ranking: Awaited<ReturnType<typeof intentRanking>> | null = null;
if (process.env.MAINT_BRIEFS) {
  // Reuse briefs bought in an earlier run (no new asks): the file is that run's JSON
  briefsFrom = process.env.MAINT_BRIEFS;
  briefs = (JSON.parse(readFileSync(resolve(briefsFrom), 'utf8')) as { briefs: Brief[] }).briefs;
} else if (!NO_TG) {
  ranking = await intentRanking('RESEARCH_QUERY_GENERAL').catch(() => null);
  // If the routed ask fails (the rank-1 research miner timed out at the gateway on 1 Dec), ask the next-ranked miners by name, at most two
  const fallbacks = (ranking?.miners ?? []).filter((m) => m.rank >= 2 && m.rank <= 3).map((m) => m.minerId);
  for (const q of QUESTIONS) {
    let a = await buyer.buy('milling-line-1', `engineering brief ${q.mode}`, 'RESEARCH_QUERY_GENERAL', { question: q.question }, q.question);
    for (const pin of fallbacks) {
      if (a.ok) break;
      a = await buyer.buy('milling-line-1', `engineering brief ${q.mode} (fallback)`, 'RESEARCH_QUERY_GENERAL', { question: q.question }, q.question, pin);
    }
    const sources = Array.isArray(a.fields?.sources) ? (a.fields!.sources as unknown[]).map(String) : [];
    briefs.push({ mode: q.mode, question: q.question, answer: a.ok ? (str(a.fields, 'answer') ?? str(a.fields, 'brief')) : null, sources, receipt: a.receipt, signal: a.signal });
  }
}
// Does any brief quote the dataset's own thresholds? (leakage check, recorded)
// Keep the bought briefs at once, so a later run can reuse them (MAINT_BRIEFS) without buying again
if (!briefsFrom && briefs.length) { mkdirSync(resolve('industrial/runs'), { recursive: true }); writeFileSync(resolve(`industrial/runs/maintenance-briefs-${startedAt.replace(/[:.]/g, '-')}.json`), JSON.stringify({ boughtAt: startedAt, briefs, asks: buyer.asks }, null, 2) + '\n'); }
const leak = /8\.6\s*K|1380\s*rpm|3500\s*W|9000\s*W|11[,.]?000\s*minNm|ai4i|matzka/i;
const briefLeakage = briefs.filter((b) => b.answer && leak.test(b.answer + b.sources.join(' '))).map((b) => b.mode);

// 3. Investigate
const baseline = lineBaseline(train);
const incidents = incidentLog(train);
// MAINT_SAMPLE_EVERY=n investigates every n-th alarm in run order (a deterministic sample; the triage table then covers only the sample)
const SAMPLE_EVERY = Math.max(1, Number(process.env.MAINT_SAMPLE_EVERY ?? 1));
const allAlarms = test.filter((r) => riskScore(lr, r) >= invThreshold);
const alarms = allAlarms.filter((_, k) => k % SAMPLE_EVERY === 0).slice(0, LIMIT);
// Failures below the threshold count as missed only when every alarm is investigated
const missedBefore = SAMPLE_EVERY === 1 && !Number.isFinite(LIMIT) ? test.filter((r) => r.failure && riskScore(lr, r) < invThreshold).length : 0;
console.error(`investigating ${alarms.length} alarms (${missedBefore} failures below the threshold are missed before triage)`);

const usage: NimUsage = {};
type Arm = 'with Telegraph' | 'without Telegraph';
const arms: Arm[] = briefs.some((b) => b.answer) ? ['with Telegraph', 'without Telegraph'] : ['without Telegraph'];
const results: Record<string, Array<Triage & { risk: number; latencyMs: number; listPriceUsd: number | null; raw?: string | undefined }>> = {};
for (const arm of arms) results[arm] = [];

const jobs = alarms.flatMap((r) => arms.map((arm) => ({ r, arm })));
let next = 0, done = 0;
async function worker() {
  while (next < jobs.length) {
    const { r, arm } = jobs[next++]!;
    const i = indexOf.get(r.udi)!;
    const risk = Math.round(riskScore(lr, r) * 1000) / 1000;
    const prompt = investigatorPrompt(runs, i, { baseline, incidents, risk, ...(arm === 'with Telegraph' ? { briefs } : {}) });
    const item = { udi: r.udi, failure: r.failure, modes: r.modes, risk, diagnosis: null as Triage['diagnosis'], error: null as string | null, latencyMs: 0, listPriceUsd: null as number | null, raw: undefined as string | undefined };
    try {
      const out = await nimChat(MODEL, [{ role: 'system', content: INVESTIGATOR_SYSTEM }, { role: 'user', content: prompt }], usage, 500);
      item.latencyMs = out.ms;
      item.listPriceUsd = callCostUsd(MODEL, out.promptTokens, out.completionTokens);
      try { item.diagnosis = parseDiagnosis(out.text); } catch (e) { item.error = `unparseable: ${(e as Error).message}`; item.raw = out.text.slice(0, 400); }
    } catch (e) { item.error = (e as Error).message.slice(0, 200); }
    results[arm]!.push(item);
    if (++done % 20 === 0) console.error(`  ${done}/${jobs.length}`);
  }
}
await Promise.all(Array.from({ length: CONCURRENCY }, worker));
for (const arm of arms) results[arm]!.sort((a, b) => a.udi - b.udi);

// 4. Score
const triage = Object.fromEntries(arms.map((arm) => {
  const s = scoreTriage(results[arm]!, missedBefore);
  const cost = operationalCost(s);
  const priced = results[arm]!.map((x) => x.listPriceUsd).filter((x): x is number => x !== null);
  const modelUsd = priced.reduce((a, b) => a + b, 0);
  const tgUsd = arm === 'with Telegraph' ? buyer.worstCase : 0;
  return [arm, {
    ...s, ...cost,
    falseAlarmsPer1000Runs: Math.round((s.falseAlarms / test.length) * 10000) / 10,
    nimListPriceUsd: Math.round(modelUsd * 1e6) / 1e6,
    telegraphUsd: tgUsd,
    usdPerInvestigatedAlarm: Math.round(((modelUsd + tgUsd) / Math.max(1, s.alarmsIn)) * 1e6) / 1e6,
    medianLatencyMs: [...results[arm]!.map((x) => x.latencyMs)].sort((a, b) => a - b)[Math.floor(results[arm]!.length / 2)] ?? null,
  }];
}));
for (const [arm, s] of Object.entries(triage)) console.error(`${arm}: interventions ${s.interventions}, caught ${s.truePositives}, false ${s.falseAlarms}, missed ${s.missed}, diag ${s.diagnosedCorrectly}/${s.diagnosable}, savings ${s.savingsVsRunToFailure}`);

const out = {
  useCase: 'NVIDIA #26 Industrial Predictive Maintenance Intelligence',
  startedAt, finishedAt: new Date().toISOString(),
  dataset: { name: 'AI4I 2020 Predictive Maintenance Dataset', url: 'https://archive.ics.uci.edu/dataset/601/ai4i+2020+predictive+maintenance+dataset', licence: 'CC BY 4.0', sha256: DATA_SHA256, note: 'synthetic dataset published by its authors to reflect real industrial data; Truvian simulated nothing' },
  split: { rule: 'held out: UDI divisible by 5', train: train.length, test: test.length, testFailures: test.filter((r) => r.failure).length },
  model: MODEL,
  riskModel: { threshold: lr.threshold, trainF2: lr.trainF2, investigationThreshold: invThreshold },
  assumedCosts: { ...ASSUMED_COSTS, note: 'ASSUMED relative costs in units, not measured; savings are against running to failure' },
  detection,
  telegraph: { ...buyer.summary(), briefsFrom, briefLeakage, ranking: ranking ? { epoch: ranking.epoch, top: ranking.miners.slice(0, 5) } : null, asks: buyer.asks },
  briefs,
  triage,
  nim: usageSummary(usage),
  limit: Number.isFinite(LIMIT) ? LIMIT : null,
  sample: { every: SAMPLE_EVERY, alarmsInvestigated: alarms.length, alarmsAtThreshold: allAlarms.length, failuresInSample: alarms.filter((r) => r.failure).length, missedBelowThreshold: test.filter((r) => r.failure && riskScore(lr, r) < invThreshold).length },
  investigations: results,
};
mkdirSync(resolve('industrial/runs'), { recursive: true });
const file = resolve(`industrial/runs/maintenance-${startedAt.replace(/[:.]/g, '-')}.json`);
writeFileSync(file, JSON.stringify(out, null, 2) + '\n');
console.error(`wrote ${file}; Telegraph $${buyer.spent}`);
