/**
 * NVIDIA #26 investigation: Nemotron reads an alarm's telemetry, the line's
 * maintenance record, the plant's incident log and (in one arm) engineering
 * briefs bought from Telegraph, and decides whether to intervene, which
 * failure is emerging, why, and what to do.
 *
 * The incident log and the line's normal operating ranges come from the
 * training runs only; the alarm being judged is always a held-out run.
 */
import { firstJson } from '../../shield/commerce/llm.js';
import { derive, maintenanceRecord, MODES, type Mode, type Run } from './data.js';

export type Action = 'intervene' | 'no_action';
export const DIAG_MODES = ['TWF', 'HDF', 'PWF', 'OSF', 'none'] as const;
export type DiagMode = (typeof DIAG_MODES)[number];

export interface Diagnosis { action: Action; mode: DiagMode; cause: string; intervention: string; confidence: number }

const MODE_NAMES: Record<Mode, string> = {
  TWF: 'tool wear failure', HDF: 'heat dissipation failure', PWF: 'power failure', OSF: 'overstrain failure', RNF: 'random failure',
};

const pct = (xs: number[], p: number) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.max(0, Math.round((p / 100) * (s.length - 1))))]!; };

/** Normal ranges (5th-95th percentile) of each quantity over training runs without failure. */
export function lineBaseline(train: Run[]) {
  const ok = train.filter((r) => !r.failure);
  const q = (f: (r: Run) => number) => { const xs = ok.map(f); return [pct(xs, 5), pct(xs, 50), pct(xs, 95)]; };
  return {
    runs: ok.length,
    airK: q((r) => r.airK), processK: q((r) => r.processK), deltaK: q((r) => derive(r).deltaK), rpm: q((r) => r.rpm),
    torqueNm: q((r) => r.torqueNm), powerW: q((r) => derive(r).powerW), strainMinNm: q((r) => derive(r).strain), toolMin: q((r) => r.wearMin),
  };
}

/** The plant's incident log from training runs: per failure mode, count and the 10th-90th percentile of the readings at failure. */
export function incidentLog(train: Run[]) {
  const out: Record<string, unknown> = {};
  for (const m of MODES) {
    const rs = train.filter((r) => r.modes.includes(m));
    if (!rs.length) continue;
    const q = (f: (r: Run) => number) => { const xs = rs.map(f); return [pct(xs, 10), pct(xs, 90)]; };
    out[`${m} (${MODE_NAMES[m]})`] = {
      incidents: rs.length,
      deltaK: q((r) => derive(r).deltaK), rpm: q((r) => r.rpm), torqueNm: q((r) => r.torqueNm), powerW: q((r) => derive(r).powerW),
      strainMinNm: q((r) => derive(r).strain), toolMin: q((r) => r.wearMin), productTypes: [...new Set(rs.map((r) => r.type))].sort().join(''),
    };
  }
  out['incidents with no recorded mode'] = train.filter((r) => r.failure && !r.modes.length).length;
  return out;
}

export interface Brief { mode: Mode; question: string; answer: string | null; sources: string[]; receipt: string | null; signal: string | null }

export const INVESTIGATOR_SYSTEM = `You are a maintenance reliability engineer for a CNC milling line. A screening model raised an alarm on one machining run. Investigate it with the evidence given and decide whether to stop for a planned intervention now, or let production continue.
Failure modes: TWF tool wear failure, HDF heat dissipation failure, PWF power failure, OSF overstrain failure; "none" if no failure is emerging.
Intervening costs a planned stop; missing a real failure costs an unplanned breakdown about five times as much; an unnecessary stop wastes time. Be calibrated.
Reply with JSON only: {"action":"intervene"|"no_action","failure_mode":"TWF"|"HDF"|"PWF"|"OSF"|"none","cause":"<one sentence naming the readings that drive it>","intervention":"<one concrete maintenance action, or 'none'>","confidence":<0-1>}`;

export function investigatorPrompt(runs: Run[], i: number, ctx: { baseline: unknown; incidents: unknown; risk: number; briefs?: Brief[] }): string {
  const r = runs[i]!;
  const d = derive(r);
  const prev = runs.slice(Math.max(0, i - 5), i).map((p) => {
    const pd = derive(p);
    return { run: p.udi, type: p.type, airK: p.airK, processK: p.processK, deltaK: pd.deltaK, rpm: p.rpm, torqueNm: p.torqueNm, powerW: pd.powerW, toolMin: p.wearMin, strainMinNm: pd.strain };
  });
  const parts = [
    `ALARM on run ${r.udi}, product quality variant ${r.type} (L low, M medium, H high). Screening model risk ${ctx.risk.toFixed(2)}.`,
    `Current run: air ${r.airK} K, process ${r.processK} K (rise ${d.deltaK} K), spindle ${r.rpm} rpm, torque ${r.torqueNm} Nm, power ${d.powerW} W, tool ${r.wearMin} min, tool wear x torque ${d.strain} minNm.`,
    `Previous five runs: ${JSON.stringify(prev)}`,
    `Maintenance record: ${JSON.stringify(maintenanceRecord(runs, i))}`,
    `Line normal operating ranges [5th, median, 95th percentile] over runs without failure: ${JSON.stringify(ctx.baseline)}`,
    `Plant incident log (past failures, [10th, 90th percentile] of readings at failure): ${JSON.stringify(ctx.incidents)}`,
  ];
  if (ctx.briefs?.length) {
    parts.push('Engineering briefs bought from Telegraph research providers (independent sources, may be generic):');
    for (const b of ctx.briefs) if (b.answer) parts.push(`- ${b.mode}: ${b.answer.slice(0, 900)}${b.sources.length ? ` [sources: ${b.sources.slice(0, 4).join('; ')}]` : ''}`);
  }
  return parts.join('\n');
}

export function parseDiagnosis(text: string): Diagnosis {
  const j = firstJson(text) as Record<string, unknown>;
  const action = j.action === 'intervene' ? 'intervene' : j.action === 'no_action' ? 'no_action' : null;
  if (!action) throw new Error(`bad action ${String(j.action)}`);
  const m = String(j.failure_mode ?? '').toUpperCase();
  const mode = (DIAG_MODES as readonly string[]).includes(m) ? (m as DiagMode) : m === 'NONE' ? 'none' : null;
  if (!mode) throw new Error(`bad failure_mode ${String(j.failure_mode)}`);
  const c = Number(j.confidence);
  return { action, mode, cause: String(j.cause ?? '').slice(0, 400), intervention: String(j.intervention ?? '').slice(0, 300), confidence: Number.isFinite(c) ? Math.max(0, Math.min(1, c)) : 0.5 };
}

export interface Triage { udi: number; failure: boolean; modes: Mode[]; diagnosis: Diagnosis | null; error: string | null }

/**
 * Scores one arm's triage of the alarms. An alarm Nemotron could not answer
 * is kept as an alarm (fail safe: intervene, mode unknown).
 */
export function scoreTriage(items: Triage[], missedBeforeTriage: number) {
  let tp = 0, fp = 0, dismissedFailures = 0, dismissedFalse = 0, diagnosable = 0, diagCorrect = 0, errors = 0;
  const perMode: Record<string, { flagged: number; correct: number }> = {};
  for (const t of items) {
    const act = t.diagnosis?.action ?? 'intervene';
    if (!t.diagnosis) errors++;
    if (act === 'intervene') {
      if (t.failure) {
        tp++;
        if (t.modes.length) {
          diagnosable++;
          const ok = !!t.diagnosis && (t.modes as string[]).includes(t.diagnosis.mode);
          if (ok) diagCorrect++;
          const k = t.modes.join('+');
          perMode[k] ??= { flagged: 0, correct: 0 };
          perMode[k].flagged++;
          if (ok) perMode[k].correct++;
        }
      } else fp++;
    } else if (t.failure) dismissedFailures++;
    else dismissedFalse++;
  }
  const failures = items.filter((t) => t.failure).length + missedBeforeTriage;
  return {
    alarmsIn: items.length, interventions: tp + fp, truePositives: tp, falseAlarms: fp, missed: missedBeforeTriage + dismissedFailures,
    dismissedFailures, dismissedFalseAlarms: dismissedFalse, unanswered: errors,
    recall: Math.round((tp / Math.max(1, failures)) * 1000) / 1000,
    precision: Math.round((tp / Math.max(1, tp + fp)) * 1000) / 1000,
    diagnosticAccuracy: Math.round((diagCorrect / Math.max(1, diagnosable)) * 1000) / 1000,
    diagnosedCorrectly: diagCorrect, diagnosable, perMode,
  };
}
