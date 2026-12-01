/**
 * Detection, diagnosis and scoring for #24 (pure: no network here).
 *
 *  - Rules baseline: the alerts a conventional DCGM dashboard fires (any Xid,
 *    a GPU not reporting, temperature over 83 C, an allocated GPU idle for 2 h,
 *    framebuffer over 95 %, a service over its latency SLO), each with a
 *    canned runbook action.
 *  - Screen: cheap change detection that picks the node-windows worth an
 *    investigation (any rule alert, a change-log entry, or a new pattern:
 *    tensor pipe idle at high utilisation, PCIe replays, KV cache full,
 *    oscillating utilisation with starved PCIe).
 *  - Investigator: an NVIDIA-hosted model reads a case file for each screened
 *    window and returns a structured diagnosis; it may name one question for
 *    a specialist source, which Truvian buys on Telegraph, and then revise.
 *  - Scoring against the injected ground truth: detection, missed incidents,
 *    false alarms, category and action accuracy, harmful actions, and the $
 *    impact of each engine's decisions (real GPU-hour prices, SIMULATED cost model).
 */
import { GPU_HOUR_USD, GPUS_PER_NODE, NODES, SAMPLES, SAMPLE_S, SERVICE, SIM_COSTS, WINDOWS, WINDOW_H, iso, T0, type ServiceId } from './fleet.js';
import { ACTIONS, CATEGORIES, CHANGES, EVENTS, SEVERITY_POLICY, gpuModelOf, serviceOf, type Action, type Category, type GpuEvent, type Severity } from './incidents.js';
import { buildFleet, changesNear, hourRow, servingHour, windowHours } from './telemetry.js';

export interface Finding {
  engine: string;
  node: string;
  window: number;
  /** Hour offset the engine raised it */
  at: number;
  category: Category;
  action: Action;
  severity: Severity;
  gpus: number[];
  summary: string;
}

const hourOf = (i: number) => (i * SAMPLE_S) / 3600;
const winOf = (h: number) => Math.min(WINDOWS - 1, Math.floor(h / WINDOW_H));

// ---------------------------------------------------------------------------
// Rules baseline
// ---------------------------------------------------------------------------

interface RuleHit { rule: string; node: string; gpu: number | null; i: number; category: Category; action: Action; severity: Severity; why: string }
const RULE_RANK: Record<string, number> = { xid: 0, not_reporting: 1, temperature: 2, latency_slo: 3, framebuffer: 4, idle_allocated: 5 };

export const RULES = [
  'xid: any DCGM_FI_DEV_XID_ERRORS != 0 -> GPU hardware fault, drain the node and RMA the GPU',
  'not_reporting: a GPU missing from 2 scrapes -> GPU hardware fault, drain and RMA',
  'temperature: DCGM_FI_DEV_GPU_TEMP > 83 C for 30 min -> thermal, facility ticket and shift load',
  'latency_slo: a service p95 over its SLO for 30 min -> scale out replicas (raised on every node of the service)',
  'framebuffer: DCGM_FI_DEV_FB_USED > 95 % for 30 min -> memory pressure, restart the pods',
  'idle_allocated: DCGM_FI_DEV_GPU_UTIL < 5 % for 2 h with framebuffer allocated (> 1 GiB) -> idle allocation, reclaim the GPUs',
];

/** All rule alerts over the week: an alert fires when its condition starts and re-arms after 1 h clear. */
export function ruleAlerts(): RuleHit[] {
  const f = buildFleet();
  const hits: RuleHit[] = [];
  const arm = new Map<string, { on: boolean; clearSince: number }>();
  const lastXid = new Map<string, number>();
  const edge = (key: string, cond: boolean, i: number, make: () => RuleHit) => {
    const st = arm.get(key) ?? { on: false, clearSince: -999 };
    if (cond && !st.on && i - st.clearSince >= 4) { hits.push(make()); st.on = true; }
    else if (!cond && st.on) { st.on = false; st.clearSince = i; }
    else if (!cond && !st.on && st.clearSince < 0) st.clearSince = -999;
    arm.set(key, st);
  };
  for (const n of NODES) {
    const fb = n.model === 'H100 SXM' ? 81920 : 49152;
    const svc = serviceOf(n.name);
    for (let g = 0; g < GPUS_PER_NODE; g++) {
      const S = f.gpus.get(`${n.name}/${g}`)!;
      let hot = 0, idle = 0, missing = 0, full = 0;
      for (let i = 0; i < SAMPLES; i++) {
        const u = S.DCGM_FI_DEV_GPU_UTIL[i];
        const xid = S.DCGM_FI_DEV_XID_ERRORS[i] ?? 0;
        // an Xid alerts once per GPU and code, and again only after 24 h
        const xk = `${n.name}|${g}|${xid}`;
        if (xid !== 0 && (lastXid.get(xk) === undefined || i - lastXid.get(xk)! >= 96)) hits.push({ rule: 'xid', node: n.name, gpu: g, i, category: 'gpu_hardware_failure', action: 'drain_and_rma', severity: svc ? 'sev1' : 'sev2', why: `Xid ${xid} on GPU ${g}` });
        if (xid !== 0 && (lastXid.get(xk) === undefined || i - lastXid.get(xk)! >= 96)) lastXid.set(xk, i);
        missing = u === null ? missing + 1 : 0;
        edge(`miss|${n.name}|${g}`, missing >= 2, i, () => ({ rule: 'not_reporting', node: n.name, gpu: g, i, category: 'gpu_hardware_failure', action: 'drain_and_rma', severity: svc ? 'sev1' : 'sev2', why: `GPU ${g} missing from scrapes` }));
        hot = (S.DCGM_FI_DEV_GPU_TEMP[i] ?? 0) > 83 ? hot + 1 : 0;
        edge(`temp|${n.name}|${g}`, hot >= 2, i, () => ({ rule: 'temperature', node: n.name, gpu: g, i, category: 'thermal_facility', action: 'facility_ticket_shift_load', severity: 'sev2', why: `GPU ${g} at ${S.DCGM_FI_DEV_GPU_TEMP[i]} C` }));
        full = (S.DCGM_FI_DEV_FB_USED[i] ?? 0) > 0.95 * fb ? full + 1 : 0;
        edge(`fb|${n.name}|${g}`, full >= 2, i, () => ({ rule: 'framebuffer', node: n.name, gpu: g, i, category: 'kv_cache_capacity', action: 'restart_pods', severity: 'sev2', why: `GPU ${g} framebuffer over 95 %` }));
        idle = u !== null && u !== undefined && u < 5 && (S.DCGM_FI_DEV_FB_USED[i] ?? 0) > 1024 ? idle + 1 : 0;
        edge(`idle|${n.name}|${g}`, idle >= 8, i, () => ({ rule: 'idle_allocated', node: n.name, gpu: g, i, category: 'idle_allocation', action: 'reclaim_gpus', severity: 'sev3', why: `GPU ${g} idle with framebuffer allocated for 2 h` }));
      }
    }
  }
  for (const s of f.serving) {
    let over = 0;
    const nodes = NODES.filter((n) => serviceOf(n.name) === s.service);
    for (let i = 0; i < SAMPLES; i++) {
      over = s.p95Ms[i]! > SERVICE[s.service].sloP95Ms ? over + 1 : 0;
      for (const n of nodes) edge(`slo|${s.service}|${n.name}`, over >= 2, i, () => ({ rule: 'latency_slo', node: n.name, gpu: null, i, category: 'kv_cache_capacity', action: 'scale_out_replicas', severity: 'sev1', why: `${SERVICE[s.service].title} p95 ${s.p95Ms[i]} ms over SLO ${SERVICE[s.service].sloP95Ms} ms` }));
    }
  }
  return hits.sort((a, b) => a.i - b.i);
}

/** Rules findings: per node-window, the highest-ranked new alert. */
export function rulesFindings(hits = ruleAlerts()): Finding[] {
  const by = new Map<string, RuleHit[]>();
  for (const h of hits) { const k = `${h.node}|${winOf(hourOf(h.i))}`; by.set(k, [...(by.get(k) ?? []), h]); }
  const out: Finding[] = [];
  for (const [k, hs] of by) {
    const [node, w] = k.split('|');
    const top = [...hs].sort((a, b) => RULE_RANK[a.rule]! - RULE_RANK[b.rule]! || a.i - b.i)[0]!;
    const gpus = [...new Set(hs.filter((x) => x.rule === top.rule && x.gpu !== null).map((x) => x.gpu!))].sort((a, b) => a - b);
    out.push({ engine: 'rules', node: node!, window: Number(w), at: hourOf(top.i), category: top.category, action: top.action, severity: top.severity, gpus, summary: hs.map((x) => `${x.rule}: ${x.why}`).slice(0, 6).join('; ') });
  }
  return out.sort((a, b) => a.at - b.at);
}

// ---------------------------------------------------------------------------
// Screen
// ---------------------------------------------------------------------------

export interface Candidate { node: string; window: number; reasons: string[] }

function windowFeatures(node: string, w: number): Set<string> {
  const [a, b] = windowHours(w);
  const feats = new Set<string>();
  const svc = serviceOf(node);
  for (let g = 0; g < GPUS_PER_NODE; g++) {
    for (let h = a; h < b; h++) {
      const r = hourRow(node, g, h);
      if (r.reporting < 4) feats.add('gpu_not_reporting');
      if (r.xids.length) feats.add(`xid_${r.xids.join('_')}`);
      if (r.util !== null && r.util > 50 && r.tensor !== null && r.sm !== null && r.tensor < 0.1 && r.sm > 0.5) feats.add('tensor_idle_at_high_util');
      if ((r.pcieReplayDelta ?? 0) > 0) feats.add('pcie_replays');
      if (r.temp !== null && r.temp > 80) feats.add('hot');
      if (r.util !== null && r.util < 5 && (r.fbPct ?? 0) > 2) feats.add('idle_allocated');
      if (r.util !== null && r.util < 5 && (r.fbPct ?? 0) <= 2) feats.add('idle_empty');
      if ((r.nvlinkGBs ?? 0) < 10 && node === 'h100-03') feats.add('nvlink_low');
      if (r.remapFailure) feats.add('row_remap_failure');
    }
    // oscillating utilisation with little PCIe traffic: a starved input pipeline
    const us: number[] = [];
    for (let h = a; h < b; h++) { const r = hourRow(node, g, h); if (r.util !== null) us.push(r.util); }
    const S = buildFleet().gpus.get(`${node}/${g}`)!;
    const raw = S.DCGM_FI_DEV_GPU_UTIL.slice(a * 4, b * 4).filter((x): x is number => x !== null);
    if (raw.length > 8) { const m = raw.reduce((x, y) => x + y, 0) / raw.length; const sd = Math.sqrt(raw.reduce((x, y) => x + (y - m) ** 2, 0) / raw.length); if (sd > 10 && m < 50 && m > 8) feats.add('util_oscillating'); }
  }
  if (svc) for (let h = a; h < b; h++) { const s = servingHour(svc, h); if (s.p95MsMax > s.sloP95Ms) feats.add('slo_breach'); if (s.kvCacheMax >= 0.97) feats.add('kv_cache_full'); if (s.queueMax > 0) feats.add('queueing'); }
  return feats;
}

export function screen(): Candidate[] {
  const out: Candidate[] = [];
  for (const n of NODES) {
    let prev = new Set<string>();
    for (let w = 0; w < WINDOWS; w++) {
      const cur = windowFeatures(n.name, w);
      const [a, b] = windowHours(w);
      const reasons = [...cur].filter((x) => !prev.has(x) && x !== 'nvlink_low').map((x) => `new: ${x}`);
      if (cur.has('nvlink_low') && !prev.has('nvlink_low')) reasons.push('new: nvlink_low');
      for (const c of changesNear(n.name, a, b)) reasons.push(`change: ${c.text}`);
      if (reasons.length) out.push({ node: n.name, window: w, reasons });
      prev = cur;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Case file and investigator prompts
// ---------------------------------------------------------------------------

export function caseFile(c: Candidate, alerts: RuleHit[]): string {
  const n = NODES.find((x) => x.name === c.node)!;
  const [a, b] = windowHours(c.window);
  const from = Math.max(0, a - WINDOW_H);
  const lines: string[] = [];
  lines.push(`SIMULATED GPU fleet telemetry (NVIDIA DCGM field names; 15-minute samples rolled up hourly). Not a real data centre.`);
  lines.push(`Node ${n.name}: 8x NVIDIA ${n.model}; ${n.role}; driver ${n.driver}; container toolkit ${n.containerToolkit}.`);
  lines.push(`Window under investigation: ${iso(T0 + a * 3600)} to ${iso(T0 + b * 3600)} (the 6 h before it are shown for comparison). Screen flagged: ${c.reasons.join('; ')}.`);
  lines.push(`Columns per GPU and hour: util = DCGM_FI_DEV_GPU_UTIL mean %; fb = DCGM_FI_DEV_FB_USED % of total; temp = DCGM_FI_DEV_GPU_TEMP max C; pwr = DCGM_FI_DEV_POWER_USAGE mean W; clk = DCGM_FI_DEV_SM_CLOCK MHz; tensor/sm/dram = DCGM_FI_PROF_PIPE_TENSOR_ACTIVE / DCGM_FI_PROF_SM_ACTIVE / DCGM_FI_PROF_DRAM_ACTIVE; pcie = DCGM_FI_PROF_PCIE_RX_BYTES GB/s; nvl = DCGM_FI_PROF_NVLINK_TX_BYTES GB/s; xid = DCGM_FI_DEV_XID_ERRORS codes seen; replay = DCGM_FI_DEV_PCIE_REPLAY_COUNTER increase; remap = DCGM_FI_DEV_UNCORRECTABLE_REMAPPED_ROWS / DCGM_FI_DEV_ROW_REMAP_FAILURE; n = scrapes received (4 expected).`);
  for (let g = 0; g < GPUS_PER_NODE; g++) {
    lines.push(`GPU ${g}:`);
    for (let h = from; h < b; h++) {
      const r = hourRow(c.node, g, h);
      const v = (x: number | null) => (x === null ? '-' : String(x));
      lines.push(`  ${r.at.slice(5, 16)}${h < a ? ' (before)' : ''} util ${v(r.util)} fb ${v(r.fbPct)} temp ${v(r.temp)} pwr ${v(r.power)} clk ${v(r.smClock)} tensor ${v(r.tensor)} sm ${v(r.sm)} dram ${v(r.dram)} pcie ${v(r.pcieRxGBs)} nvl ${v(r.nvlinkGBs)} xid ${r.xids.join(',') || '0'} replay ${v(r.pcieReplayDelta)} remap ${v(r.remapUncorr)}/${v(r.remapFailure)} n ${r.reporting}`);
    }
  }
  const svc = serviceOf(c.node);
  if (svc) {
    lines.push(`Serving metrics for ${SERVICE[svc].title} (whole service, NOT DCGM; SLO p95 ${SERVICE[svc].sloP95Ms} ms):`);
    for (let h = from; h < b; h++) { const s = servingHour(svc, h); lines.push(`  ${new Date((T0 + h * 3600) * 1000).toISOString().slice(5, 16)} demand ${s.demandTokPerSec} tok/s served ${s.tokPerSec} tok/s p95 max ${s.p95MsMax} ms kv cache max ${s.kvCacheMax} queue max ${s.queueMax}`); }
  }
  if (c.node === 'h100-03') {
    const ft = buildFleet().finetuneSamplesPerSec;
    lines.push(`ft-legal-v2 training throughput (NOT DCGM), samples/s per hour: ${Array.from({ length: b - from }, (_, k) => ft[(from + k) * 4]).join(' ')}`);
  }
  const ch = CHANGES.filter((x) => x.node === c.node && x.at >= a - 12 && x.at < b);
  lines.push(`Change log (this node, 12 h before the window to its end): ${ch.length ? ch.map((x) => `${iso(T0 + x.at * 3600)} ${x.text}`).join(' | ') : 'none'}`);
  const al = alerts.filter((x) => x.node === c.node && hourOf(x.i) >= a && hourOf(x.i) < b);
  lines.push(`Monitoring alerts fired in the window: ${al.length ? [...new Set(al.map((x) => `${x.rule}: ${x.why}`))].slice(0, 8).join('; ') : 'none'}`);
  return lines.join('\n');
}

export const INVESTIGATOR_SYSTEM = `You are a GPU infrastructure reliability engineer for a GPU cloud (SIMULATED fleet). You read one node's DCGM telemetry for a 6-hour window, decide whether there is a problem that needs action, and diagnose it.
Categories: ${CATEGORIES.join(', ')} ("none" when nothing is wrong).
Actions (choose one): ${ACTIONS.join(', ')}.
Severity policy:
${SEVERITY_POLICY}
Rules of thumb: high GPU utilisation is not the same as useful work (check the tensor pipe and SM activity); framebuffer near 90 % is normal for inference servers that preallocate their KV cache; planned work in the change log is not an incident; draining healthy GPUs costs capacity.
If one fact from a specialist source (for example what an NVIDIA Xid code means and what NVIDIA recommends) would change your decision, put that question in "question" (one sentence); otherwise null.
Answer with JSON only: {"incident":true|false,"category":"<category>","gpus":[<GPU indexes>],"action":"<action>","severity":"sev1|sev2|sev3|sev4","summary":"<one or two sentences citing the fields>","question":"<question>"|null}`;

export function revisePrompt(file: string, first: Diagnosis, evidence: { question: string; answer: string | null; sources: string[]; error: string | null }): string {
  return `${file}\n\nYour first assessment: ${JSON.stringify(first)}\n\nYou asked a specialist source: "${evidence.question}"\nAnswer (bought through Telegraph${evidence.error ? `; FAILED: ${evidence.error}` : ''}): ${evidence.answer ?? 'none'}\nSources: ${evidence.sources.join('; ') || 'none'}\n\nGive your final assessment in the same JSON format (set "question" to null).`;
}

export interface Diagnosis { incident: boolean; category: Category; gpus: number[]; action: Action; severity: Severity; summary: string; question: string | null }

export function parseDiagnosis(raw: unknown): Diagnosis {
  const o = (raw ?? {}) as Record<string, unknown>;
  const cat = String(o.category ?? 'none') as Category;
  const act = String(o.action ?? 'no_action') as Action;
  const sev = String(o.severity ?? 'sev4') as Severity;
  return {
    incident: o.incident === true,
    category: (CATEGORIES as readonly string[]).includes(cat) ? cat : 'none',
    gpus: Array.isArray(o.gpus) ? o.gpus.map(Number).filter((x) => Number.isInteger(x) && x >= 0 && x < 8) : [],
    action: (ACTIONS as readonly string[]).includes(act) ? act : 'no_action',
    severity: ['sev1', 'sev2', 'sev3', 'sev4'].includes(sev) ? sev : 'sev4',
    summary: String(o.summary ?? '').slice(0, 500),
    question: typeof o.question === 'string' && o.question.trim() && o.question.trim().toLowerCase() !== 'null' ? o.question.trim().slice(0, 300) : null,
  };
}

export function findingFrom(engine: string, c: Candidate, d: Diagnosis): Finding {
  const [a] = windowHours(c.window);
  return { engine, node: c.node, window: c.window, at: a, category: d.incident ? d.category : 'none', action: d.incident ? d.action : 'no_action', severity: d.severity, gpus: d.gpus, summary: d.summary };
}

// ---------------------------------------------------------------------------
// Scoring and $ impact
// ---------------------------------------------------------------------------

export interface EventOutcome {
  id: string; incident: boolean; title: string; node: string;
  detected: boolean; category: Category | null; action: Action | null; categoryOk: boolean; actionOk: boolean; harmful: boolean;
  severity: Severity | null; severityOk: boolean;
  detectedAt: number | null; resolvedAt: number; unresolvedHours: number;
  gpuHoursLost: number; sloBreachHours: number; costUsd: number;
}

export interface EngineScore {
  engine: string;
  incidents: number; detected: number; missed: string[];
  categoryAccuracy: number; actionAccuracy: number; severityAccuracy: number; harmfulActions: number;
  falseAlarms: number; falseAlarmDetail: string[];
  benignFlagged: string[];
  gpuHoursLost: number; gpuHoursLostPctOfFleet: number; sloBreachHours: number; unresolvedIncidentHours: number; mttrHours: number;
  costUsd: { incidents: number; engineerTime: number; harm: number; total: number };
  outcomes: EventOutcome[];
}

const overlaps = (e: GpuEvent, w: number) => { const [a, b] = windowHours(w); return e.start < b && e.end > a; };
const actionable = (f: Finding) => f.action !== 'no_action';

function priceOfNode(node: string): number { return GPU_HOUR_USD[gpuModelOf(node)]; }

/** Harm of a wrong action, USD: draining a node takes 8 GPUs out for wrongDrainHours; any other wrong action costs nothing beyond the engineer's time. */
function harmUsd(f: Finding): number {
  if (f.action === 'drain_and_rma' || f.action === 'drain_and_contact_support') return SIM_COSTS.wrongDrainHours * GPUS_PER_NODE * priceOfNode(f.node);
  if (f.action === 'restart_pods' && serviceOf(f.node)) return SIM_COSTS.sloBreachUsdPerHour * 0.25;
  return 0;
}

/**
 * The event that best explains a finding: an event on the same node (or, for
 * a service-level symptom, on another node of the same service) that is under
 * way in the finding's window; same node first, then one that started in that
 * window, then the right category, then the most recent.
 */
export function assign(f: Finding): GpuEvent | null {
  const svc = serviceOf(f.node);
  const [a, b] = windowHours(f.window);
  const cands = EVENTS.filter((e) => (e.node === f.node || (svc !== null && serviceOf(e.node) === svc)) && overlaps(e, f.window) && f.at + WINDOW_H > e.start);
  cands.sort((x, y) => Number(y.node === f.node) - Number(x.node === f.node)
    || Number(y.start >= a && y.start < b) - Number(x.start >= a && x.start < b)
    || Number(y.truth.category === f.category) - Number(x.truth.category === f.category)
    || y.start - x.start);
  return cands[0] ?? null;
}

/**
 * Score an engine's findings against the ground truth. Each finding is
 * assigned to the event that best explains it. An incident is resolved at
 * detection + fix time when the engine named a right action, else at the next
 * daily review (or when it ends by itself). Findings about an incident after
 * the engine resolved it are artefacts of the unfixed simulated telemetry and
 * are ignored. Actionable findings with no event are false alarms, as are
 * actionable findings on benign events.
 */
export function scoreEngine(engine: string, findings: Finding[]): EngineScore {
  const byEvent = new Map<string, Finding[]>();
  const unmatched: Finding[] = [];
  for (const f of findings.filter(actionable)) {
    const e = assign(f);
    if (!e) unmatched.push(f);
    else byEvent.set(e.id, [...(byEvent.get(e.id) ?? []), f]);
  }
  const outcomes: EventOutcome[] = [];
  let harm = 0, engineerTime = unmatched.length * SIM_COSTS.engineerHourUsd, drainedHealthy = 0;
  for (const f of unmatched) { harm += harmUsd(f); if (f.action.startsWith('drain')) drainedHealthy += SIM_COSTS.wrongDrainHours * GPUS_PER_NODE; }
  for (const e of EVENTS) {
    const fs = (byEvent.get(e.id) ?? []).sort((a, b) => a.at - b.at);
    const right = fs.find((f) => e.truth.actions.includes(f.action));
    const first = fs[0];
    const natural = e.end - e.start;
    const review = Math.min(natural, SIM_COSTS.reviewHours + e.truth.fixHours);
    const detectedAt = first ? Math.max(e.start, first.at) + 0.5 : null;
    const unresolved = !e.incident ? 0 : right ? Math.min(natural, Math.max(e.start, right.at) + 0.5 - e.start + e.truth.fixHours) : review;
    const resolvedAt = e.start + unresolved;
    const counted = e.incident ? fs.filter((f) => f.at < resolvedAt) : fs;
    engineerTime += counted.length * SIM_COSTS.engineerHourUsd;
    const harmfulOnes = counted.filter((f) => e.truth.mustNot.includes(f.action));
    for (const f of harmfulOnes) { harm += harmUsd(f); if (f.action.startsWith('drain')) drainedHealthy += SIM_COSTS.wrongDrainHours * GPUS_PER_NODE; }
    const shown = right ?? first;
    const gpuHoursLost = Math.round(unresolved * e.truth.gpuHoursLostPerHour * 10) / 10;
    const slo = e.truth.sloBreach ? unresolved : 0;
    const cost = gpuHoursLost * priceOfNode(e.node) + slo * SIM_COSTS.sloBreachUsdPerHour;
    outcomes.push({
      id: e.id, incident: e.incident, title: e.title, node: e.node, detected: e.incident ? !!first : false,
      category: shown?.category ?? null, action: shown?.action ?? null,
      categoryOk: fs.some((f) => f.category === e.truth.category), actionOk: e.incident ? !!right : !first, harmful: harmfulOnes.length > 0,
      severity: shown?.severity ?? null, severityOk: shown?.severity === e.truth.severity,
      detectedAt, resolvedAt, unresolvedHours: Math.round(unresolved * 100) / 100, gpuHoursLost, sloBreachHours: Math.round(slo * 100) / 100, costUsd: Math.round(cost * 100) / 100,
    });
  }
  const benignFlagged = outcomes.filter((o) => !o.incident && !o.actionOk).map((o) => o.id);
  const inc = outcomes.filter((o) => o.incident);
  const acc = (xs: boolean[]) => (xs.length ? Math.round((xs.filter(Boolean).length / xs.length) * 1000) / 1000 : 0);
  const incidentsUsd = Math.round(outcomes.reduce((t, o) => t + o.costUsd, 0));
  const gpuHoursLost = Math.round((inc.reduce((t, o) => t + o.gpuHoursLost, 0) + drainedHealthy) * 10) / 10;
  const withTime = inc.filter((o) => o.unresolvedHours > 0);
  return {
    engine, incidents: inc.length, detected: inc.filter((o) => o.detected).length, missed: inc.filter((o) => !o.detected).map((o) => o.id),
    categoryAccuracy: acc(inc.map((o) => o.detected && o.categoryOk)), actionAccuracy: acc(inc.map((o) => o.actionOk)), severityAccuracy: acc(inc.map((o) => o.detected && o.severityOk)),
    harmfulActions: outcomes.filter((o) => o.harmful).length + unmatched.filter((f) => harmUsd(f) > 0).length,
    falseAlarms: unmatched.length + benignFlagged.length, falseAlarmDetail: [...unmatched.map((f) => `${f.node} w${f.window} ${f.action}`), ...benignFlagged.map((id) => `${id} (benign)`)],
    benignFlagged,
    gpuHoursLost, gpuHoursLostPctOfFleet: Math.round((gpuHoursLost / (NODES.length * GPUS_PER_NODE * 168)) * 10000) / 100,
    sloBreachHours: Math.round(inc.reduce((t, o) => t + o.sloBreachHours, 0) * 10) / 10,
    unresolvedIncidentHours: Math.round(inc.reduce((t, o) => t + o.unresolvedHours, 0) * 10) / 10,
    mttrHours: Math.round((withTime.reduce((t, o) => t + o.unresolvedHours, 0) / Math.max(1, withTime.length)) * 10) / 10,
    costUsd: { incidents: incidentsUsd, engineerTime, harm: Math.round(harm), total: Math.round(incidentsUsd + engineerTime + harm) },
    outcomes,
  };
}

/** Resolution hour of each incident under an engine's outcomes (for the hourly allocation). */
export function resolutionTimeline(s: EngineScore): Record<string, number> {
  return Object.fromEntries(s.outcomes.filter((o) => o.incident).map((o) => [o.id, o.resolvedAt]));
}

export type { ServiceId };
