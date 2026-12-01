/**
 * NVIDIA #26 detection: which runs raise a maintenance alarm, by four
 * policies a plant could run, scored on the held-out runs.
 *
 *  - run to failure: no alarms (what predictive maintenance replaces);
 *  - tool-life rule: alarm once the tool has run 200 minutes (a preventive
 *    replacement interval of the kind tool makers quote);
 *  - static limits: alarm when any reading leaves its training mean +/- 3 SD;
 *  - learned risk model: logistic regression on the readings and the derived
 *    quantities (temperature rise, power, wear x torque), fitted on the
 *    training runs only, threshold tuned on the training runs for F2 (recall
 *    weighted over precision: a missed failure costs more than an inspection).
 *
 * Also a reference row, "published generation rules": the thresholds the
 * dataset's authors used to label failures (UCI page). A real plant does not
 * know these; the row shows how far the others are from the ceiling.
 *
 * Deterministic: fixed iteration count, no randomness.
 */
import { derive, type Run } from './data.js';

export type Detector = (r: Run) => boolean;

export const runToFailure: Detector = () => false;
export const TOOL_LIFE_MIN = 200;
export const toolLifeRule: Detector = (r) => r.wearMin >= TOOL_LIFE_MIN;

/** The dataset authors' labelling rules (UCI page, read 2026-12-01); reference only. */
export const publishedRules: Detector = (r) => {
  const d = derive(r);
  const osfLimit = r.type === 'L' ? 11000 : r.type === 'M' ? 12000 : 13000;
  return (d.deltaK < 8.6 && r.rpm < 1380) || d.powerW < 3500 || d.powerW > 9000 || d.strain > osfLimit || r.wearMin >= 200;
};

const RAW = (r: Run) => [r.airK, r.processK, r.rpm, r.torqueNm, r.wearMin];

export function fitStaticLimits(train: Run[], k = 3): { mean: number[]; sd: number[]; detector: Detector } {
  const n = train.length;
  const cols = RAW(train[0]!).length;
  const mean = Array.from({ length: cols }, (_, j) => train.reduce((s, r) => s + RAW(r)[j]!, 0) / n);
  const sd = Array.from({ length: cols }, (_, j) => Math.sqrt(train.reduce((s, r) => s + (RAW(r)[j]! - mean[j]!) ** 2, 0) / n));
  return { mean, sd, detector: (r) => RAW(r).some((v, j) => Math.abs(v - mean[j]!) > k * sd[j]!) };
}

/** Features for the learned model: readings, derived quantities, squares (power fails both low and high), product type. */
export function features(r: Run): number[] {
  const d = derive(r);
  return [
    r.airK, r.processK, r.rpm, r.torqueNm, r.wearMin, d.deltaK, d.powerW, d.strain,
    d.powerW ** 2, r.rpm ** 2, r.torqueNm ** 2, d.deltaK ** 2, r.wearMin ** 2, d.strain ** 2,
    r.type === 'L' ? 1 : 0, r.type === 'M' ? 1 : 0, r.type === 'H' ? 1 : 0,
  ];
}

export interface Logistic { mu: number[]; sigma: number[]; w: number[]; b: number; threshold: number; trainF2: number }

const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));

export function fitLogistic(train: Run[], iters = 3000, lr = 0.5, l2 = 1e-4): Logistic {
  const X = train.map(features);
  const y = train.map((r) => (r.failure ? 1 : 0));
  const m = X[0]!.length, n = X.length;
  const mu = Array.from({ length: m }, (_, j) => X.reduce((s, x) => s + x[j]!, 0) / n);
  const sigma = Array.from({ length: m }, (_, j) => Math.sqrt(X.reduce((s, x) => s + (x[j]! - mu[j]!) ** 2, 0) / n) || 1);
  const Z = X.map((x) => x.map((v, j) => (v - mu[j]!) / sigma[j]!));
  // Balanced class weights
  const pos = y.reduce<number>((s, v) => s + v, 0);
  const wPos = n / (2 * pos), wNeg = n / (2 * (n - pos));
  const w = new Array<number>(m).fill(0);
  let b = 0;
  for (let it = 0; it < iters; it++) {
    const gw = new Array<number>(m).fill(0);
    let gb = 0;
    for (let i = 0; i < n; i++) {
      const z = Z[i]!;
      let s = b;
      for (let j = 0; j < m; j++) s += w[j]! * z[j]!;
      const err = (sigmoid(s) - y[i]!) * (y[i] ? wPos : wNeg);
      for (let j = 0; j < m; j++) gw[j]! += err * z[j]!;
      gb += err;
    }
    for (let j = 0; j < m; j++) w[j] = w[j]! - lr * (gw[j]! / n + l2 * w[j]!);
    b -= lr * (gb / n);
  }
  const model: Logistic = { mu, sigma, w, b, threshold: 0.5, trainF2: 0 };
  // Threshold: best F2 on the training runs
  const scores = train.map((r) => riskScore(model, r));
  let best = { t: 0.5, f2: -1 };
  for (let t = 0.05; t <= 0.995; t += 0.01) {
    let tp = 0, fp = 0, fn = 0;
    scores.forEach((s, i) => { const a = s >= t; if (a && y[i]) tp++; else if (a) fp++; else if (y[i]) fn++; });
    const p = tp / Math.max(1, tp + fp), rc = tp / Math.max(1, tp + fn);
    const f2 = p + rc === 0 ? 0 : (5 * p * rc) / (4 * p + rc);
    if (f2 > best.f2 + 1e-12) best = { t: Math.round(t * 100) / 100, f2 };
  }
  model.threshold = best.t;
  model.trainF2 = Math.round(best.f2 * 1000) / 1000;
  return model;
}

export function riskScore(m: Logistic, r: Run): number {
  const x = features(r);
  let s = m.b;
  for (let j = 0; j < x.length; j++) s += m.w[j]! * ((x[j]! - m.mu[j]!) / m.sigma[j]!);
  return sigmoid(s);
}

export interface Confusion { runs: number; failures: number; alarms: number; truePositives: number; falseAlarms: number; missed: number; recall: number; precision: number; falseAlarmsPer1000Runs: number }

export function confusion(runs: Run[], alarm: (r: Run) => boolean): Confusion {
  let tp = 0, fp = 0, fn = 0;
  for (const r of runs) { const a = alarm(r); if (a && r.failure) tp++; else if (a) fp++; else if (r.failure) fn++; }
  const failures = tp + fn;
  return {
    runs: runs.length, failures, alarms: tp + fp, truePositives: tp, falseAlarms: fp, missed: fn,
    recall: Math.round((tp / Math.max(1, failures)) * 1000) / 1000,
    precision: Math.round((tp / Math.max(1, tp + fp)) * 1000) / 1000,
    falseAlarmsPer1000Runs: Math.round((fp / runs.length) * 1000 * 10) / 10,
  };
}

/**
 * Operational cost in units, with ASSUMED relative costs (not measured, not
 * from any plant): an unplanned failure 10, a planned intervention that
 * prevents one 2, an alarm that turns out unnecessary 1 (inspection and
 * interruption). Savings are against running to failure.
 */
export const ASSUMED_COSTS = { unplannedFailure: 10, plannedIntervention: 2, unnecessaryInspection: 1 } as const;

export function operationalCost(c: Pick<Confusion, 'truePositives' | 'falseAlarms' | 'missed'>, k: { unplannedFailure: number; plannedIntervention: number; unnecessaryInspection: number } = ASSUMED_COSTS) {
  const cost = c.missed * k.unplannedFailure + c.truePositives * k.plannedIntervention + c.falseAlarms * k.unnecessaryInspection;
  const rtf = (c.missed + c.truePositives) * k.unplannedFailure;
  return { costUnits: cost, runToFailureUnits: rtf, savingsVsRunToFailure: rtf ? Math.round(((rtf - cost) / rtf) * 1000) / 1000 : 0 };
}
