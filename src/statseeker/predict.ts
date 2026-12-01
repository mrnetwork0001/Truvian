/**
 * Use case #42, predictive reliability: a SIMULATED six-month hourly history
 * (1 June to 29 November 2024) over the same estate, with ten failures. Seven
 * have precursors in the telemetry (optic error ramps, utilisation growth,
 * latency creep from a memory leak); three do not (a fibre cut, the 19 July
 * 2024 endpoint-update crash, and the Hurricane Milton power loss in Tampa,
 * whose only precursor is outside the network: the public hurricane warning).
 * Noise is planted to bait false alarms: single-hour error bursts, short
 * utilisation peaks, latency spikes.
 *
 * Time-separated: providers are tuned on June to August (train) and scored on
 * September to November (test). Pure: no network.
 */
import { ESTATE, rng, seedOf } from './estate.js';

export const HISTORY_START = '2024-06-01T00:00:00Z';
export const TRAIN_END = '2024-09-01T00:00:00Z';
export const HISTORY_END = '2024-11-29T00:00:00Z';
const H = 3600;
const T0 = Date.parse(HISTORY_START) / 1000;
const HOURS = (Date.parse(HISTORY_END) / 1000 - T0) / H;

export type Metric = 'errPct' | 'util' | 'rtt';
export interface Series { entity: string; metric: Metric; values: number[] }
export interface History { start: number; hours: number; series: Series[] }

export interface Failure {
  id: string;
  /** ISO UTC */
  at: string;
  entities: string[];
  kind: string;
  precursor: string;
  /** For the failures tied to a real public event */
  real?: string;
}

export const FAILURES: Failure[] = [
  { id: 'F-01', at: '2024-06-24T15:00:00Z', entities: ['st-104-rtr Gi0/0/0'], kind: 'failing optic, WAN1 down', precursor: 'RxErrorPercent ramp over 4 days' },
  { id: 'F-02', at: '2024-07-19T04:15:00Z', entities: ['st-101-pos', 'st-102-pos', 'st-103-pos', 'st-104-pos', 'st-105-pos'], kind: 'endpoint update crash (POS)', precursor: 'none', real: 'CrowdStrike channel file 291, 19 July 2024' },
  { id: 'F-03', at: '2024-08-10T17:00:00Z', entities: ['st-102-rtr Gi0/0/0'], kind: 'WAN1 saturation, payments timing out', precursor: 'busy-hour utilisation growing for 3 weeks' },
  { id: 'F-04', at: '2024-08-20T09:00:00Z', entities: ['rx-203-rtr'], kind: 'router crash (memory leak)', precursor: 'latency creep over 5 days' },
  { id: 'F-05', at: '2024-09-03T14:10:00Z', entities: ['st-103-rtr Gi0/0/0'], kind: 'fibre cut, WAN1 down', precursor: 'none' },
  { id: 'F-06', at: '2024-09-18T13:00:00Z', entities: ['rx-202-rtr'], kind: 'router crash (memory leak)', precursor: 'latency creep over 5 days' },
  { id: 'F-07', at: '2024-10-10T03:20:00Z', entities: ['st-101-rtr', 'rx-201-rtr'], kind: 'site power loss (Hurricane Milton)', precursor: 'none in telemetry; external: hurricane warning', real: 'Hurricane Milton, landfall 9 October 2024' },
  { id: 'F-08', at: '2024-10-22T16:40:00Z', entities: ['dist-1-core-sw Te1/1/1'], kind: 'failing optic, DC uplink flapping', precursor: 'RxErrorPercent ramp over 5 days' },
  { id: 'F-09', at: '2024-11-12T10:00:00Z', entities: ['dist-2-core-sw Te1/1/1'], kind: 'failing optic, DC uplink flapping', precursor: 'RxErrorPercent ramp over 3 days' },
  { id: 'F-10', at: '2024-11-27T16:00:00Z', entities: ['st-105-rtr Gi0/0/0'], kind: 'WAN1 saturation before the holiday peak', precursor: 'busy-hour utilisation growing for 3 weeks' },
];

const hourOf = (iso: string) => Math.round((Date.parse(iso) / 1000 - T0) / H);

function monitored(): Array<{ entity: string; metric: Metric; base: number }> {
  const out: Array<{ entity: string; metric: Metric; base: number }> = [];
  for (const p of ESTATE.ports) {
    if (!/WAN|Optic/.test(p.ifAlias)) continue;
    out.push({ entity: `${p.device} ${p.ifName}`, metric: 'errPct', base: 0 });
    out.push({ entity: `${p.device} ${p.ifName}`, metric: 'util', base: p.baseUtil });
  }
  for (const d of ESTATE.devices) if (d.role === 'router' && !d.site.startsWith('DC')) out.push({ entity: d.name, metric: 'rtt', base: d.site.startsWith('DIST') ? 14 : 24 + (d.id % 7) * 3 });
  return out;
}

export function buildHistory(): History {
  const series: Series[] = [];
  for (const m of monitored()) {
    const R = rng(seedOf('history', m.entity, m.metric));
    const v = new Array<number>(HOURS);
    for (let h = 0; h < HOURS; h++) {
      const hod = (h + 24 - 5) % 24; // rough local hour (UTC-5)
      const busy = hod >= 9 && hod < 21 ? 1 : 0.25;
      if (m.metric === 'errPct') v[h] = R() < 0.03 ? Math.round(R() * 0.05 * 1000) / 1000 : 0;
      else if (m.metric === 'util') v[h] = Math.round(Math.min(100, m.base * busy * (0.85 + R() * 0.3)) * 100) / 100;
      else v[h] = Math.round(m.base * (0.9 + R() * 0.2) * 100) / 100;
    }
    // noise to bait false alarms
    const Rn = rng(seedOf('noise', m.entity, m.metric));
    for (let k = 0; k < 4; k++) {
      const h = Math.floor(Rn() * HOURS);
      if (m.metric === 'errPct' && Rn() < 0.55) { v[h] = 1.2 + Rn() * 2; if (Rn() < 0.4 && h + 1 < HOURS) v[h + 1] = 1 + Rn(); }
      if (m.metric === 'util' && m.base > 20 && Rn() < 0.5) for (let j = 0; j < 2 && h + j < HOURS; j++) v[h + j] = 91 + Rn() * 6;
      if (m.metric === 'rtt' && Rn() < 0.5) v[h] = 160 + Rn() * 120;
    }
    // planted precursors and failures
    for (const f of FAILURES) {
      if (!f.entities.includes(m.entity)) continue;
      const fh = hourOf(f.at);
      if (/optic/.test(f.kind) && m.metric === 'errPct') {
        const days = /3 days/.test(f.precursor) ? 3 : /5 days/.test(f.precursor) ? 5 : 4;
        for (let h = fh - days * 24; h < fh; h++) { const x = (h - (fh - days * 24)) / (days * 24); v[h] = Math.round((0.02 + 2.2 * x * x) * (0.6 + Rn() * 0.8) * 1000) / 1000; }
        for (let h = fh; h < Math.min(HOURS, fh + 6); h++) v[h] = 5;
      }
      if (/saturation/.test(f.kind) && m.metric === 'util') {
        for (let h = fh - 21 * 24; h < fh; h++) { const hod = (h + 24 - 5) % 24; if (hod >= 9 && hod < 21) v[h] = Math.round(Math.min(100, (62 + 34 * ((h - (fh - 21 * 24)) / (21 * 24))) * (0.95 + Rn() * 0.08)) * 100) / 100; }
        for (let h = fh; h < Math.min(HOURS, fh + 4); h++) v[h] = 100;
      }
      if (/memory leak/.test(f.kind) && m.metric === 'rtt') {
        for (let h = fh - 5 * 24; h < fh; h++) { const x = (h - (fh - 5 * 24)) / (5 * 24); v[h] = Math.round(v[h]! * (1 + 3.5 * x * x) * 100) / 100; }
      }
    }
    series.push({ entity: m.entity, metric: m.metric, values: v });
  }
  return { start: T0, hours: HOURS, series };
}

export interface Alarm { entity: string; time: number; source: string; why: string }

/** Merge hourly triggers into episodes: a new alarm only after 24 h without a trigger on that entity and metric. */
function episodes(triggers: Array<{ entity: string; metric: Metric; h: number; why: string }>, start: number, source: string): Alarm[] {
  const out: Alarm[] = [];
  const last = new Map<string, number>();
  for (const t of triggers.sort((a, b) => a.h - b.h)) {
    const k = `${t.entity}|${t.metric}`;
    const l = last.get(k);
    if (l === undefined || t.h - l > 24) out.push({ entity: t.entity, time: start + t.h * H, source, why: t.why });
    last.set(k, t.h);
  }
  return out;
}

export const HORIZON_DAYS = 14;
export const STATIC = { errPct: 1, util: 90, rtt: 150 } as const;
export const FAIL_LEVEL = { errPct: 2, util: 98, rtt: 300 } as const;

/** (1) Conventional threshold monitoring: alarm when an hourly value crosses the static threshold. */
export function staticThresholdAlarms(h: History): Alarm[] {
  const trig: Array<{ entity: string; metric: Metric; h: number; why: string }> = [];
  for (const s of h.series) s.values.forEach((x, i) => { if (x > STATIC[s.metric]) trig.push({ entity: s.entity, metric: s.metric, h: i, why: `${s.metric} ${x} > ${STATIC[s.metric]}` }); });
  return episodes(trig, h.start, 'static-threshold');
}

/** (2) Conventional forecasting: least-squares line over the last 72 h, alarm if it reaches the failure level within 72 h. */
export function forecastAlarms(h: History): Alarm[] {
  const trig: Array<{ entity: string; metric: Metric; h: number; why: string }> = [];
  const W = 72;
  for (const s of h.series) {
    for (let i = W; i < s.values.length; i += 3) {
      // busy-hour series for utilisation, all hours otherwise
      const xs: number[] = [], ys: number[] = [];
      for (let j = i - W; j < i; j++) { if (s.metric === 'util') { const hod = (j + 24 - 5) % 24; if (hod < 9 || hod >= 21) continue; } xs.push(j); ys.push(s.values[j]!); }
      const n = xs.length; if (n < 10) continue;
      const mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n;
      let num = 0, den = 0;
      for (let k = 0; k < n; k++) { num += (xs[k]! - mx) * (ys[k]! - my); den += (xs[k]! - mx) ** 2; }
      const slope = den ? num / den : 0;
      const at = my + slope * (i + 72 - mx);
      if (slope > 0 && at >= FAIL_LEVEL[s.metric]) trig.push({ entity: s.entity, metric: s.metric, h: i, why: `72 h trend reaches ${s.metric} ${Math.round(at * 100) / 100} within 72 h` });
    }
  }
  return episodes(trig, h.start, 'linear-forecast');
}

export interface PrecursorParams { k: number; m: number }

/**
 * (3) Precursor model: a sustained rise against the entity's own 14-day
 * baseline. Alarm when at least m of the last 24 hours sit above k times the
 * baseline (with a floor per metric) and the last 24 h are higher than the 24 h before.
 */
export function precursorAlarms(h: History, p: PrecursorParams): Alarm[] {
  const floor: Record<Metric, number> = { errPct: 0.05, util: 0, rtt: 0 };
  const trig: Array<{ entity: string; metric: Metric; h: number; why: string }> = [];
  for (const s of h.series) {
    const v = s.values;
    for (let i = 14 * 24; i < v.length; i += 2) {
      if (s.metric === 'util') {
        // capacity: busy-hour level in the last day against the same hours a week or two earlier
        const busy = (from: number, to: number) => { const xs: number[] = []; for (let j = from; j < to; j++) { const hod = (j + 24 - 5) % 24; if (hod >= 9 && hod < 21) xs.push(v[j]!); } return mean(xs); };
        const L = busy(i - 24, i), P = busy(i - 14 * 24, i - 7 * 24);
        if (L >= 75 && L - P >= 2 * p.k) trig.push({ entity: s.entity, metric: s.metric, h: i, why: `busy-hour utilisation ${Math.round(L)}% against ${Math.round(P)}% a week or two earlier` });
        continue;
      }
      const base = median(v.slice(i - 14 * 24, i - 24));
      const level = Math.max(base * p.k, floor[s.metric]);
      const last = v.slice(i - 24, i), prev = v.slice(i - 48, i - 24);
      const above = last.filter((x) => x > level).length;
      if (above >= p.m && mean(last) > mean(prev)) trig.push({ entity: s.entity, metric: s.metric, h: i, why: `${above}/24 h above ${Math.round(level * 1000) / 1000} (baseline ${Math.round(base * 1000) / 1000})` });
    }
  }
  return episodes(trig, h.start, 'precursor');
}

const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
function median(a: number[]): number { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]!; }

export interface Evaluation {
  window: { from: string; to: string };
  failures: number;
  detected: number;
  missed: string[];
  falseAlarms: number;
  alarms: number;
  /** Hours of warning per detected failure */
  warningHours: Record<string, number>;
  medianWarningHours: number | null;
}

/** Score alarms against the failures in a window: warning must come 1 h to HORIZON_DAYS (14) before the failure on a failing entity. */
export function evaluateAlarms(alarms: Alarm[], win: { from: number; to: number }): Evaluation {
  const fs = FAILURES.filter((f) => { const t = Date.parse(f.at) / 1000; return t >= win.from && t < win.to; });
  const inWin = alarms.filter((a) => a.time >= win.from && a.time < win.to);
  const warningHours: Record<string, number> = {};
  for (const f of fs) {
    const ft = Date.parse(f.at) / 1000;
    const hits = inWin.filter((a) => f.entities.includes(a.entity) && a.time <= ft - H && a.time >= ft - HORIZON_DAYS * 24 * H);
    if (hits.length) warningHours[f.id] = Math.round((ft - Math.min(...hits.map((a) => a.time))) / H * 10) / 10;
  }
  const falseAlarms = inWin.filter((a) => !FAILURES.some((f) => { const ft = Date.parse(f.at) / 1000; return f.entities.includes(a.entity) && ft > a.time && ft - a.time <= HORIZON_DAYS * 24 * H; })).length;
  const w = Object.values(warningHours).sort((a, b) => a - b);
  return {
    window: { from: new Date(win.from * 1000).toISOString(), to: new Date(win.to * 1000).toISOString() },
    failures: fs.length, detected: Object.keys(warningHours).length, missed: fs.filter((f) => !(f.id in warningHours)).map((f) => f.id),
    falseAlarms, alarms: inWin.length, warningHours, medianWarningHours: w.length ? w[Math.floor((w.length - 1) / 2)]! : null,
  };
}

/** Tune the precursor model on the train window only: most detections, then fewest false alarms, then most warning. */
export function tunePrecursor(h: History): PrecursorParams & { trainScore: Evaluation } {
  const train = { from: T0, to: Date.parse(TRAIN_END) / 1000 };
  let best: (PrecursorParams & { trainScore: Evaluation }) | null = null;
  for (const k of [2, 3, 5, 8]) for (const m of [6, 12, 18]) {
    const e = evaluateAlarms(precursorAlarms(h, { k, m }), train);
    const score = e.detected * 10 - e.falseAlarms;
    const bestScore = best ? best.trainScore.detected * 10 - best.trainScore.falseAlarms : -Infinity;
    if (!best || score > bestScore) best = { k, m, trainScore: e };
  }
  return best!;
}

/** Weekly digest of the riskiest entities for an LLM predictive provider: same data, summarised. */
export function weeklyDigest(h: History, weekStart: number): string {
  const i = Math.round((weekStart - h.start) / H);
  const rows = h.series.map((s) => {
    const last = s.values.slice(Math.max(0, i - 72), i), prior = s.values.slice(Math.max(0, i - 14 * 24), Math.max(0, i - 72));
    const r = (x: number) => Math.round(x * 1000) / 1000;
    return { e: s.entity, m: s.metric, last72Mean: r(mean(last)), last72Max: r(Math.max(0, ...last)), last24Mean: r(mean(last.slice(-24))), prior11dMean: r(mean(prior)), hoursOverStatic72: last.filter((x) => x > STATIC[s.metric]).length };
  });
  const score = (r: (typeof rows)[number]) => (r.prior11dMean > 0 ? r.last72Mean / r.prior11dMean : r.last72Mean > 0 ? 10 : 0) + r.hoursOverStatic72;
  const top = rows.sort((a, b) => score(b) - score(a)).slice(0, 18);
  return top.map((r) => `entity="${r.e}" metric=${r.m}: last72h mean ${r.last72Mean} max ${r.last72Max}; last24h mean ${r.last24Mean}; prior 11 days mean ${r.prior11dMean}; hours over static threshold in last 72h ${r.hoursOverStatic72}`).join('\n');
}
