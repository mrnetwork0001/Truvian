/**
 * NVIDIA use case #24 (GPU infrastructure and inference economics) and
 * Telegraph Season II Mission 12 (hourly allocation on real power prices), on
 * the SIMULATED fleet. Writes gpu/data/ and a signed run record
 * gpu/runs/<time>/report.json, with the hourly evidence chain in hourly.json.
 *
 *   DOTENV_CONFIG_PATH=/path/to/.env npx tsx src/scripts/gpu-watch.ts
 *   GPU_OFFLINE=1 npx tsx src/scripts/gpu-watch.ts     # rules and allocation only: no model, no Telegraph
 *                                                      # (still downloads CAISO unless GPU_CAISO_FILE is set)
 *
 * 1. DCGM-named telemetry for the week (15-minute samples) with 10 injected incidents
 *    and 3 benign look-alikes, each with known ground truth.
 * 2. Three engines: rules (classic DCGM alerts), Nemotron (NVIDIA-hosted) reading the
 *    screened windows, and Nemotron plus one specialist answer it asks for, bought on
 *    Telegraph (RESEARCH_QUERY_GENERAL). Scored: detection, missed incidents, false
 *    alarms, action accuracy, harmful actions, GPU-hours and $ lost (real GPU-hour prices).
 * 3. Fleet hygiene: CVE-2024-0132 against the toolkit inventory, CVSS bought on Telegraph.
 * 4. Mission 12: CAISO OASIS day-ahead prices for the same week, hour by hour allocation
 *    of the flex pool, three hours cross-checked on Telegraph (GRID_POWER_PRICE_GENERAL),
 *    every hour's inputs and decision in a hash chain that re-derives from the inputs.
 * Telegraph spend is capped at GPU_TELEGRAPH_BUDGET (default 0.30 USD).
 */
import 'dotenv/config';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { askTypedIntent, type TypedAnswer } from '../shield/telegraph.js';
import { signAnyMemo } from '../shield/memo.js';
import { firstJson } from '../shield/commerce/llm.js';
import { GPU_LABEL, NODES, GPUS_PER_NODE, HOURS, PRICE_SOURCES, POWER_SOURCES, SIM_COSTS, SAMPLE_S, T0, iso } from '../gpu/fleet.js';
import { CHANGES, CVE_CHECK, EVENTS, SEVERITY_POLICY } from '../gpu/incidents.js';
import { FIELDS, buildFleet, scrape, hourRow } from '../gpu/telemetry.js';
import { INVESTIGATOR_SYSTEM, RULES, caseFile, findingFrom, parseDiagnosis, resolutionTimeline, revisePrompt, ruleAlerts, rulesFindings, scoreEngine, screen, type Candidate, type Diagnosis, type EngineScore, type Finding } from '../gpu/detect.js';
import { CAISO, DEFAULT_PARAMS, buildInputs, parseOasisCsv, records, sha256, summarise, unzipSingle, verifyChain, type HourInput } from '../gpu/power.js';
import { newNimUse, nimChat } from '../gpu/nim.js';

const OFFLINE = process.env.GPU_OFFLINE === '1';
const BUDGET_USD = Number(process.env.GPU_TELEGRAPH_BUDGET ?? 0.3);
const MAX_DIAGNOSIS_ASKS = Number(process.env.GPU_MAX_DIAGNOSIS_ASKS ?? 10);
const startedAt = new Date().toISOString();
const root = resolve('gpu');
const dir = join(root, 'runs', startedAt.replace(/[:.]/g, '-'));
for (const d of [dir, join(root, 'data', 'scrapes'), join(root, 'data', 'cases'), join(root, 'data', 'caiso')]) mkdirSync(d, { recursive: true });
const nim = newNimUse();

// ---------------------------------------------------------------------------
// Telegraph with a spend cap and a record of every ask
// ---------------------------------------------------------------------------

interface AskRecord { purpose: string; intent: string; params: Record<string, unknown>; askedAt: string; ok: boolean; fields: Record<string, unknown> | null; minerId: string | null; minerName: string | null; servedRank: number | null; receipt: TypedAnswer['receipt'] | null; signal: string | null; costUsd: number | null; latencyMs: number; error: string | null }
const asks: AskRecord[] = [];
const spent = () => asks.reduce((t, a) => t + (a.costUsd ?? 0), 0);
let inFlight = 0;
const waiters: Array<() => void> = [];
async function ask(purpose: string, intent: string, params: Record<string, unknown>, question: string): Promise<AskRecord | null> {
  if (OFFLINE) return null;
  while (inFlight >= 2) await new Promise<void>((r) => waiters.push(r));
  inFlight++;
  try {
    if (spent() + 0.02 * inFlight > BUDGET_USD) { console.error(`  telegraph ${intent} for ${purpose}: skipped, budget ${BUDGET_USD} USD reached`); return null; }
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
  } finally { inFlight--; waiters.shift()?.(); }
}
async function pool<T, R>(items: T[], n: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i]!); } }));
  return out;
}
const json = (text: string): unknown => { try { return firstJson(text); } catch { return null; } };

// ---------------------------------------------------------------------------
// 1. The simulated telemetry, written out
// ---------------------------------------------------------------------------

const fleet = buildFleet();
const hourly: Record<string, Record<string, Array<number | null>>> = {};
for (const n of NODES) for (let g = 0; g < GPUS_PER_NODE; g++) {
  const rows = Array.from({ length: HOURS }, (_, h) => hourRow(n.name, g, h));
  hourly[`${n.name}/${g}`] = { util: rows.map((r) => r.util), fbPct: rows.map((r) => r.fbPct), tempMax: rows.map((r) => r.temp), powerW: rows.map((r) => r.power), smClock: rows.map((r) => r.smClock), tensor: rows.map((r) => r.tensor), sm: rows.map((r) => r.sm), dram: rows.map((r) => r.dram), pcieRxGBs: rows.map((r) => r.pcieRxGBs), nvlinkGBs: rows.map((r) => r.nvlinkGBs), xid: rows.map((r) => (r.xids.length ? r.xids[0]! : 0)), pcieReplayDelta: rows.map((r) => r.pcieReplayDelta) };
}
writeFileSync(join(root, 'data', 'dcgm_hourly.json'), JSON.stringify({ simulated: GPU_LABEL, start: iso(T0), hours: HOURS, note: 'Hourly rollups of 15-minute samples per GPU, columnar. util = DCGM_FI_DEV_GPU_UTIL mean %, fbPct = DCGM_FI_DEV_FB_USED %, tempMax = DCGM_FI_DEV_GPU_TEMP max C, powerW = DCGM_FI_DEV_POWER_USAGE mean W, smClock = DCGM_FI_DEV_SM_CLOCK MHz, tensor/sm/dram = DCGM_FI_PROF_PIPE_TENSOR_ACTIVE/SM_ACTIVE/DRAM_ACTIVE, pcieRxGBs = DCGM_FI_PROF_PCIE_RX_BYTES, nvlinkGBs = DCGM_FI_PROF_NVLINK_TX_BYTES, xid = first DCGM_FI_DEV_XID_ERRORS code in the hour, pcieReplayDelta = DCGM_FI_DEV_PCIE_REPLAY_COUNTER increase. null = GPU not reporting.', fields: FIELDS, nodes: NODES, gpus: hourly }));
for (const e of EVENTS) writeFileSync(join(root, 'data', 'scrapes', `${e.id}-${e.node}.prom`), scrape(e.node, Math.min(Math.round((e.start * 3600) / SAMPLE_S) + 1, (HOURS * 3600) / SAMPLE_S - 1)));
writeFileSync(join(root, 'data', 'ground_truth.json'), JSON.stringify({ simulated: GPU_LABEL, note: 'Ground truth for scoring. The engines never see this file.', severityPolicy: SEVERITY_POLICY, events: EVENTS.map((e) => ({ ...e, startUtc: iso(T0 + e.start * 3600), endUtc: iso(T0 + e.end * 3600) })), changes: CHANGES.map((c) => ({ ...c, atUtc: iso(T0 + c.at * 3600) })), cveCheck: CVE_CHECK }, null, 1));
writeFileSync(join(root, 'data', 'serving.json'), JSON.stringify({ simulated: GPU_LABEL, note: 'NOT DCGM: the inference servers\' own metrics (simulated), 15-minute samples.', start: iso(T0), sampleSeconds: SAMPLE_S, serving: fleet.serving, finetuneSamplesPerSec: fleet.finetuneSamplesPerSec }));

// ---------------------------------------------------------------------------
// 2. Engines
// ---------------------------------------------------------------------------

const alerts = ruleAlerts();
const rules = rulesFindings(alerts);
const candidates = screen();
console.error(`#24: ${alerts.length} rule alerts -> ${rules.length} rule findings; screen flagged ${candidates.length} node-windows`);

interface Investigation { candidate: Candidate; caseFile: string; first: Diagnosis | null; final: Diagnosis | null; evidence: { question: string; answer: string | null; sources: string[]; minerName: string | null; error: string | null } | null; ms: number; error: string | null }
let diagnosisAsks = 0;
const investigations: Investigation[] = OFFLINE ? [] : await pool(candidates, 3, async (c): Promise<Investigation> => {
  const file = caseFile(c, alerts);
  writeFileSync(join(root, 'data', 'cases', `${c.node}-w${String(c.window).padStart(2, '0')}.txt`), file);
  const inv: Investigation = { candidate: c, caseFile: `gpu/data/cases/${c.node}-w${String(c.window).padStart(2, '0')}.txt`, first: null, final: null, evidence: null, ms: 0, error: null };
  try {
    const r1 = await nimChat(INVESTIGATOR_SYSTEM, file, nim);
    const p1 = json(r1.text);
    if (!p1) throw new Error(`reply was not JSON: ${r1.text.slice(0, 120)}`);
    inv.first = parseDiagnosis(p1); inv.final = inv.first; inv.ms = r1.ms;
    if (inv.first.question && diagnosisAsks < MAX_DIAGNOSIS_ASKS) {
      diagnosisAsks++;
      const q = inv.first.question;
      const a = await ask(`${c.node} w${c.window}`, 'RESEARCH_QUERY_GENERAL', { question: q }, q);
      inv.evidence = { question: q, answer: a?.ok ? String(a.fields?.answer ?? '').slice(0, 1500) : null, sources: a?.ok && Array.isArray(a.fields?.sources) ? (a.fields!.sources as unknown[]).map(String).slice(0, 5) : [], minerName: a?.minerName ?? null, error: a ? (a.ok ? null : a.error) : 'not asked (budget)' };
      const r2 = await nimChat(INVESTIGATOR_SYSTEM, revisePrompt(file, inv.first, inv.evidence), nim);
      const p2 = json(r2.text);
      if (!p2) throw new Error(`revision was not JSON: ${r2.text.slice(0, 120)}`);
      inv.final = parseDiagnosis(p2); inv.ms += r2.ms;
    }
  } catch (err) { inv.error = err instanceof Error ? err.message : String(err); console.error(`  ${c.node} w${c.window}: ${inv.error}`); }
  const d = inv.final;
  console.error(`  ${c.node} w${c.window}: ${d ? `${d.incident ? d.category : 'no incident'} -> ${d.action}${inv.evidence ? ` [asked: ${inv.evidence.question.slice(0, 70)}]` : ''}` : 'ERROR'}`);
  return inv;
});

const nemoFindings: Finding[] = investigations.filter((i) => i.first).map((i) => findingFrom('nemotron', i.candidate, i.first!));
const nemoTgFindings: Finding[] = investigations.filter((i) => i.final).map((i) => findingFrom('nemotron+telegraph', i.candidate, i.final!));
const scores: EngineScore[] = [scoreEngine('no monitoring (daily review only)', []), scoreEngine('rules (classic DCGM alerts)', rules)];
if (!OFFLINE) scores.push(scoreEngine(`nemotron (${nim.model})`, nemoFindings), scoreEngine(`nemotron + Telegraph (${nim.model})`, nemoTgFindings));
for (const s of scores) console.error(`  ${s.engine}: detected ${s.detected}/${s.incidents}, missed ${s.missed.join(',') || 'none'}, false alarms ${s.falseAlarms}, harmful ${s.harmfulActions}, action acc ${s.actionAccuracy}, GPU-h lost ${s.gpuHoursLost}, cost ${s.costUsd.total} USD`);

// ---------------------------------------------------------------------------
// 3. Fleet hygiene: one real CVE
// ---------------------------------------------------------------------------

const cveAsk = await ask('#24 container toolkit CVE', 'CVE_LOOKUP_CVSS', { cve_id: CVE_CHECK.cve }, `What is the CVSS score of ${CVE_CHECK.cve}?`);
const cvss = cveAsk?.ok ? Number(cveAsk.fields?.cvss_score) : NaN;
const affectedNodes = NODES.filter((n) => n.containerToolkit.localeCompare(CVE_CHECK.affectedUpTo, undefined, { numeric: true }) <= 0).map((n) => n.name);
const patchWindow = (s: number) => (s >= 9 ? 'within 48 h' : s >= 7 ? 'within 7 days' : 'next maintenance window');
const cve = {
  ...CVE_CHECK, affectedNodes,
  telegraph: cveAsk ? { ok: cveAsk.ok, cvss: Number.isFinite(cvss) ? cvss : null, severity: cveAsk.fields?.severity ?? null, minerName: cveAsk.minerName } : null,
  decision: Number.isFinite(cvss) ? `patch ${affectedNodes.join(', ')} to ${CVE_CHECK.fixedIn} ${patchWindow(cvss)} (CVSS ${cvss} from Telegraph)` : `no CVSS from Telegraph: ${affectedNodes.join(', ')} flagged for review at the next maintenance window`,
  matchesNvd: Number.isFinite(cvss) ? (cvss === CVE_CHECK.nvd.nvdBaseScore ? 'NVD primary score' : cvss === CVE_CHECK.nvd.cnaBaseScore ? 'NVIDIA (CNA) score' : 'neither NVD score') : null,
  rulesBaseline: 'no action: the DCGM alert rules do not read the software inventory',
};
console.error(`  CVE: ${cve.decision}`);

// ---------------------------------------------------------------------------
// 4. Mission 12: hourly allocation on real CAISO prices
// ---------------------------------------------------------------------------

const startUtc = '20261124T08:00-0000', endUtc = '20261201T08:00-0000';
let zip: Buffer, fetchedAt: string, zipSource: string;
if (process.env.GPU_CAISO_FILE) { zip = readFileSync(process.env.GPU_CAISO_FILE); fetchedAt = `file ${process.env.GPU_CAISO_FILE}`; zipSource = 'local file'; }
else {
  const url = CAISO.url(startUtc, endUtc);
  const res = await fetch(url, { signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error(`CAISO OASIS answered HTTP ${res.status}`);
  zip = Buffer.from(await res.arrayBuffer()); fetchedAt = new Date().toISOString(); zipSource = url;
}
const { name: csvName, data: csv } = unzipSingle(zip);
writeFileSync(join(root, 'data', 'caiso', csvName), csv);
const csvSha = sha256(csv);
const prices = parseOasisCsv(csv.toString('utf8'));
console.error(`  CAISO: ${csvName} sha256 ${csvSha.slice(0, 16)}..., ${prices.length} hourly DAM prices ${Math.min(...prices.map((p) => p.usdPerMwh))}-${Math.max(...prices.map((p) => p.usdPerMwh))} USD/MWh`);

// three hours cross-checked on Telegraph: the cheapest, the dearest and the median hour
const sorted = [...prices].sort((a, b) => a.usdPerMwh - b.usdPerMwh);
const checkHours = [sorted[0]!, sorted[Math.floor(sorted.length / 2)]!, sorted[sorted.length - 1]!];
const tgByHour = new Map<number, NonNullable<HourInput['telegraph']>>();
for (const ph of checkHours) {
  const params = { node_or_zone: CAISO.node, interval_start: ph.utcStart };
  const a = await ask(`Mission 12 price ${ph.utcStart}`, 'GRID_POWER_PRICE_GENERAL', params, `What was the CAISO day-ahead LMP at ${CAISO.node} for the hour starting ${ph.utcStart}?`);
  if (!a) continue;
  const v = a.ok ? Number(a.fields?.lmp_usd_per_mwh) : NaN;
  tgByHour.set(ph.hour, { intent: a.intent, params, usdPerMwh: Number.isFinite(v) ? v : null, minerName: a.minerName, receipt: a.receipt?.hash ?? null, signal: a.signal, costUsd: a.costUsd, askedAt: a.askedAt, agreesWithOasis: Number.isFinite(v) ? Math.abs(v - ph.usdPerMwh) <= Math.max(0.5, 0.01 * Math.abs(ph.usdPerMwh)) : null });
}

const best = scores.at(-1)!;
const caisoFile = { name: csvName, sha256: csvSha, fetchedAt };
const inputs = buildInputs(prices, caisoFile, resolutionTimeline(best), tgByHour);
const chain = records(inputs);
const verify = verifyChain(chain.records);
const m12 = summarise(chain.records, chain.schedule, chain.base);
// the same allocator on the fleet the other engines would have left
const otherTimelines = scores.slice(0, -1).map((s) => { const r = records(buildInputs(prices, caisoFile, resolutionTimeline(s))); const x = summarise(r.records, r.schedule, r.base); return { engine: s.engine, batchGpuHours: x.batchGpuHours, shortfall: x.shortfall }; });
writeFileSync(join(dir, 'hourly.json'), JSON.stringify({ mission: 'Telegraph Season II Mission 12', simulated: GPU_LABEL, params: DEFAULT_PARAMS, caiso: { source: zipSource, file: csvName, sha256: csvSha, fetchedAt }, timelineFrom: best.engine, records: chain.records }, null, 1));
console.error(`  Mission 12: chain ${verify.ok ? 'verifies' : `BROKEN at ${verify.firstBad}`}; break-even ${m12.breakEvenUsdPerMwh} USD/MWh, ${m12.curtailedHours} hours curtailed; batch GPU-h ${m12.batchGpuHours.decided} (recorded ${m12.batchGpuHours.baseline})`);

// ---------------------------------------------------------------------------

const telegraphUsd = Number(spent().toFixed(4));
const strip = (s: EngineScore) => s;
const report = {
  version: 'truvian-gpu/1', useCase: '#24 GPU Infrastructure & Inference Economics Intelligence (NVIDIA); Telegraph Season II Mission 12 (Mining & Power)', simulated: GPU_LABEL,
  startedAt, finishedAt: new Date().toISOString(), offline: OFFLINE,
  week: { start: iso(T0), end: iso(T0 + HOURS * 3600), sampleSeconds: SAMPLE_S },
  realInputs: { gpuHourPrices: PRICE_SOURCES, gpuPower: POWER_SOURCES, caiso: { source: zipSource, file: csvName, sha256: csvSha, fetchedAt }, cve: CVE_CHECK.nvd },
  simulatedCosts: SIM_COSTS,
  models: { investigator: { provider: 'NVIDIA hosted API (build.nvidia.com)', ...nim } },
  rules: RULES,
  screen: candidates,
  investigations: investigations.map((i) => ({ node: i.candidate.node, window: i.candidate.window, windowStart: iso(T0 + i.candidate.window * 6 * 3600), reasons: i.candidate.reasons, caseFile: i.caseFile, first: i.first, final: i.final, evidence: i.evidence, ms: i.ms, error: i.error })),
  findings: { rules, nemotron: nemoFindings, nemotronTelegraph: nemoTgFindings },
  scores: scores.map(strip),
  cve,
  mission12: { summary: m12, chainVerifies: verify.ok, chainHead: m12.chainHead, hourlyFile: 'hourly.json', timelineFrom: best.engine, telegraphPriceChecks: [...tgByHour.entries()].map(([hour, t]) => ({ hour, utcStart: iso(T0 + hour * 3600), oasis: prices[hour]!.usdPerMwh, ...t })), otherTimelines },
  cost: { telegraphUsd, telegraphAsks: asks.length, telegraphAnswered: asks.filter((a) => a.ok).length, budgetUsd: BUDGET_USD, nimCalls: nim.calls, nimTokens: nim.promptTokens + nim.completionTokens },
  telegraph: asks,
};
const signed = await signAnyMemo(report);
writeFileSync(join(dir, 'report.json'), JSON.stringify({ report, ...signed }, null, 2));
console.error(`\n#24 run: Telegraph ${asks.length} asks (${report.cost.telegraphAnswered} answered) $${telegraphUsd}; Nemotron ${nim.calls} calls, ${report.cost.nimTokens} tokens, ${nim.failures} failures -> ${dir}`);
console.log(JSON.stringify({ scores: scores.map(({ outcomes, ...s }) => s), cve: cve.decision, mission12: m12 }, null, 2));
