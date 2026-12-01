/**
 * Days-to-impact, Telegraph corroboration and observed-versus-forecast
 * accountability for the site tool. Every function here is pure: same
 * inputs, same output, so a decision can be reproduced from its run file.
 */
import type { Bought } from '../treasury/buyer.js';
import { num } from '../treasury/buyer.js';
import type { Site, Threshold, Variable } from './sites.js';
import type { Day, Model, Obs, PreviousRuns } from './sources.js';

// ---------------------------------------------------------------- time

/** Local date (YYYY-MM-DD) and hour of a UTC instant in a time zone. */
export function local(utcIso: string, tz: string): { date: string; hour: number; minute: number } {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(utcIso));
  const g = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  return { date: `${g('year')}-${g('month')}-${g('day')}`, hour: Number(g('hour')), minute: Number(g('minute')) };
}

export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

// ---------------------------------------------------------------- days to impact

export function crosses(t: Threshold, v: number | null): boolean {
  if (v === null) return false;
  return t.op === '>=' ? v >= t.value : v <= t.value;
}

export interface Crossing {
  date: string;
  value: number;
}

export function firstCrossing(days: Day[], t: Threshold): Crossing | null | 'no-data' {
  const vals = days.map((d) => d[t.variable]);
  if (vals.every((v) => v === null)) return 'no-data';
  for (const d of days) if (crosses(t, d[t.variable])) return { date: d.date, value: d[t.variable] as number };
  return null;
}

export type ImpactConfidence = 'firm' | 'models-differ' | 'one-model' | 'clear' | 'no-data';

export interface Impact {
  threshold: Threshold;
  byModel: Partial<Record<Model, Crossing | null | 'no-data'>>;
  impactDate: string | null;
  daysToImpact: number | null;
  hoursOfWarning: number | null;
  confidence: ImpactConfidence;
  horizonEnd: string | null;
  summary: string;
}

/**
 * Days to impact from two models. firm: both cross within a day of each
 * other; models-differ: both cross, more than a day apart (the earlier is
 * used); one-model: only one crosses (the operator is told it is a watch, not
 * a warning); clear: neither crosses up to the horizon.
 */
export function impactFor(t: Threshold, byModelDays: Partial<Record<Model, Day[]>>, today: string, nowUtcIso: string, tz: string): Impact {
  const byModel: Impact['byModel'] = {};
  const hits: Crossing[] = [];
  let horizonEnd: string | null = null;
  let anyData = false;
  for (const [m, days] of Object.entries(byModelDays) as Array<[Model, Day[]]>) {
    const future = days.filter((d) => d.date >= today);
    const c = firstCrossing(future, t);
    byModel[m] = c;
    if (c !== 'no-data') {
      anyData = true;
      const last = future[future.length - 1]?.date ?? null;
      if (last && (!horizonEnd || last < horizonEnd)) horizonEnd = last;
    }
    if (c && c !== 'no-data') hits.push(c);
  }
  const base = { threshold: t, byModel, horizonEnd };
  if (!anyData) return { ...base, impactDate: null, daysToImpact: null, hoursOfWarning: null, confidence: 'no-data', summary: `no model forecasts ${t.variable} here` };
  if (hits.length === 0) return { ...base, impactDate: null, daysToImpact: null, hoursOfWarning: null, confidence: 'clear', summary: `no ${t.label} forecast through ${horizonEnd}` };
  const first = hits.reduce((a, b) => (a.date <= b.date ? a : b));
  const modelsWithData = Object.values(byModel).filter((c) => c !== 'no-data').length;
  const confidence: ImpactConfidence = hits.length < modelsWithData ? 'one-model' : Math.abs(daysBetween(hits[0]!.date, hits[hits.length - 1]!.date)) <= 1 ? 'firm' : 'models-differ';
  const days = daysBetween(today, first.date);
  const nowLocal = local(nowUtcIso, tz);
  const hours = Math.max(0, days * 24 - (nowLocal.hour + nowLocal.minute / 60));
  const word = confidence === 'firm' ? 'forecast by both models' : confidence === 'one-model' ? 'forecast by one model only (watch)' : 'forecast by both models, on different days';
  return { ...base, impactDate: first.date, daysToImpact: days, hoursOfWarning: Math.round(hours), confidence, summary: `${t.label}: ${days === 0 ? 'today' : `in ${days} day(s)`} (${first.date}, ${first.value}), ${word}` };
}

// ---------------------------------------------------------------- Telegraph corroboration

export type Corroboration = 'agrees' | 'disagrees' | 'unanswered' | 'unchecked' | 'wrong-place';

export interface TelegraphCheck {
  key: string;
  intent: string;
  minerId: string | null;
  field: string;
  answered: number | null;
  reference: number | null;
  reference_from: string;
  tolerance: string;
  result: Corroboration;
  echoedLocation: string | null;
  signal: string | null;
  receipt: string | null;
  costUsd: number | null;
  latencyMs: number;
  error: string | null;
}

/** The window's model reference: the larger (or smaller, for minima) of the two models, over the first `n` local days from today. */
export function windowRef(byModel: Partial<Record<Model, Day[]>>, today: string, n: number, v: Variable, agg: 'max' | 'min' | 'sum'): number | null {
  const per: number[] = [];
  for (const days of Object.values(byModel)) {
    const vals = (days ?? []).filter((d) => d.date >= today && d.date < addDays(today, n)).map((d) => d[v]).filter((x): x is number => x !== null);
    if (vals.length === 0) continue;
    per.push(agg === 'sum' ? vals.reduce((a, b) => a + b, 0) : agg === 'max' ? Math.max(...vals) : Math.min(...vals));
  }
  if (per.length === 0) return null;
  return Number((per.reduce((a, b) => a + b, 0) / per.length).toFixed(2));
}

/**
 * Whether an answer's location echo is this site: it must name the town and,
 * when it names more than the town, the site's state or country. Coordinates
 * in the echo are ignored. Pure.
 */
export function placeMatches(site: Pick<Site, 'placeWord' | 'regionWords'>, echoed: string): boolean {
  const s = echoed.toLowerCase().replace(/\([^)]*\)/g, ' ');
  if (!s.includes(site.placeWord)) return false;
  if (!s.includes(',')) return true;
  return site.regionWords.some((w) => new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(s));
}

export function corroborate(b: Bought, site: Site, field: string, reference: number | null, referenceFrom: string, within: (answered: number, ref: number) => boolean, tolerance: string): TelegraphCheck {
  const echoed = typeof b.fields?.location === 'string' ? b.fields.location : null;
  const answered = b.ok ? num(b.fields, field) : null;
  let result: Corroboration;
  if (answered === null) result = 'unanswered';
  else if (echoed && !placeMatches(site, echoed)) result = 'wrong-place';
  else if (reference === null) result = 'unchecked';
  else result = within(answered, reference) ? 'agrees' : 'disagrees';
  return {
    key: b.key, intent: b.intent, minerId: b.minerId, field, answered, reference, reference_from: referenceFrom, tolerance, result,
    echoedLocation: echoed, signal: b.signal, receipt: b.receipt, costUsd: b.costUsd, latencyMs: b.latencyMs, error: b.ok ? null : b.error,
  };
}

// ---------------------------------------------------------------- observed versus forecast

export interface ObservedDay {
  date: string;
  tmax: number;
  tmin: number;
  samples: number;
}

/**
 * Daily max/min from station observations, for local days the observations
 * cover from before 01:00 to after 23:00 with at least 18 samples. Sampled
 * (half-hourly or hourly) maxima can sit a little under the true daily max.
 */
export function observedDays(obs: Obs[], tz: string): ObservedDay[] {
  const by = new Map<string, { temps: number[]; first: number; last: number }>();
  for (const o of obs) {
    if (o.temp_c === null) continue;
    const l = local(o.utc, tz);
    const h = l.hour + l.minute / 60;
    const e = by.get(l.date) ?? { temps: [], first: 24, last: 0 };
    e.temps.push(o.temp_c);
    e.first = Math.min(e.first, h);
    e.last = Math.max(e.last, h);
    by.set(l.date, e);
  }
  const out: ObservedDay[] = [];
  for (const [date, e] of [...by.entries()].sort()) {
    if (e.first > 1 || e.last < 23 || e.temps.length < 18) continue;
    out.push({ date, tmax: Math.max(...e.temps), tmin: Math.min(...e.temps), samples: e.temps.length });
  }
  return out;
}

/** BOM rain days: the 24 h to 9 am on date+1 (BOM credits it to the 9 am date; we label it by the start date). Complete windows only. */
export function observedRain9am(obs: Obs[], tz: string): Array<{ from: string; mm: number }> {
  const out: Array<{ from: string; mm: number }> = [];
  const rows = obs.filter((o) => o.rainSince9am !== null).map((o) => ({ ...local(o.utc, tz), mm: o.rainSince9am as number }));
  const dates = [...new Set(rows.map((r) => r.date))].sort();
  for (const d of dates) {
    const next = addDays(d, 1);
    const inWin = rows.filter((r) => (r.date === d && (r.hour > 9 || (r.hour === 9 && r.minute > 0))) || (r.date === next && (r.hour < 9 || (r.hour === 9 && r.minute === 0))));
    const startsEarly = rows.some((r) => r.date === d && r.hour <= 10 && (r.hour > 9 || (r.hour === 9 && r.minute > 0)));
    const endsLate = rows.some((r) => r.date === next && r.hour === 9 && r.minute === 0) || rows.some((r) => r.date === next && r.hour >= 8 && r.hour < 9);
    if (!startsEarly || !endsLate || inWin.length < 18) continue;
    out.push({ from: d, mm: Math.max(...inWin.map((r) => r.mm)) });
  }
  return out;
}

/** What the forecast issued `lead` days earlier said for each local day: max/min of its hourly temperatures, and its 9am-to-9am rain. */
export function forecastAtLead(pr: PreviousRuns, lead: number): Map<string, { tmax: number | null; tmin: number | null; rain9am: number | null }> {
  const out = new Map<string, { tmax: number | null; tmin: number | null; rain9am: number | null }>();
  const temps = pr.temp[lead] ?? [];
  const rain = pr.precip[lead] ?? [];
  const byDate = new Map<string, number[]>();
  pr.time.forEach((t, i) => {
    const v = temps[i];
    if (v === null || v === undefined) return;
    const d = t.slice(0, 10);
    byDate.set(d, [...(byDate.get(d) ?? []), v]);
  });
  for (const [d, vals] of byDate) {
    if (vals.length < 24) continue;
    // hourly precipitation is the total of the preceding hour: 10:00 on d .. 09:00 on d+1
    const next = addDays(d, 1);
    let sum = 0;
    let n = 0;
    pr.time.forEach((t, i) => {
      const day = t.slice(0, 10);
      const hour = Number(t.slice(11, 13));
      if ((day === d && hour >= 10) || (day === next && hour <= 9)) {
        const r = rain[i];
        if (r !== null && r !== undefined) { sum += r; n++; }
      }
    });
    out.set(d, { tmax: Math.max(...vals), tmin: Math.min(...vals), rain9am: n === 24 ? Number(sum.toFixed(2)) : null });
  }
  return out;
}

export interface AccountabilityRow {
  date: string;
  lead: number;
  forecast_tmax: number | null;
  observed_tmax: number;
  error_tmax: number | null;
  forecast_tmin: number | null;
  observed_tmin: number;
  error_tmin: number | null;
  forecast_rain9am: number | null;
  observed_rain9am: number | null;
}

export function accountability(pr: PreviousRuns, observed: ObservedDay[], rain: Array<{ from: string; mm: number }>, leads = [1, 2, 3, 5]): AccountabilityRow[] {
  const rows: AccountabilityRow[] = [];
  const rainBy = new Map(rain.map((r) => [r.from, r.mm]));
  for (const lead of leads) {
    const f = forecastAtLead(pr, lead);
    for (const o of observed) {
      const x = f.get(o.date);
      if (!x) continue;
      const r = (v: number | null, obs: number) => (v === null ? null : Number((v - obs).toFixed(1)));
      rows.push({
        date: o.date, lead,
        forecast_tmax: x.tmax, observed_tmax: o.tmax, error_tmax: r(x.tmax, o.tmax),
        forecast_tmin: x.tmin, observed_tmin: o.tmin, error_tmin: r(x.tmin, o.tmin),
        forecast_rain9am: x.rain9am, observed_rain9am: rainBy.get(o.date) ?? null,
      });
    }
  }
  return rows;
}

/** Mean absolute error of the daily max by lead. */
export function maeByLead(rows: AccountabilityRow[]): Record<string, { n: number; mae_tmax: number | null; mae_tmin: number | null }> {
  const out: Record<string, { n: number; mae_tmax: number | null; mae_tmin: number | null }> = {};
  for (const lead of [...new Set(rows.map((r) => r.lead))].sort((a, b) => a - b)) {
    const rs = rows.filter((r) => r.lead === lead);
    const mae = (xs: Array<number | null>) => {
      const v = xs.filter((x): x is number => x !== null);
      return v.length ? Number((v.reduce((a, b) => a + Math.abs(b), 0) / v.length).toFixed(2)) : null;
    };
    out[`lead_${lead}d`] = { n: rs.length, mae_tmax: mae(rs.map((r) => r.error_tmax)), mae_tmin: mae(rs.map((r) => r.error_tmin)) };
  }
  return out;
}

// ---------------------------------------------------------------- our own past forecasts

export interface LedgerForecast {
  site: string;
  issuedAt: string;
  issuedLocalDate: string;
  model: string;
  date: string;
  temp_max_c: number | null;
  temp_min_c: number | null;
}

export interface Recheck {
  site: string;
  model: string;
  issuedAt: string;
  date: string;
  lead: number;
  forecast_tmax: number | null;
  observed_tmax: number;
  error_tmax: number | null;
}

/** Re-check the forecasts earlier runs recorded against the days now observed. */
export function recheckLedger(ledger: LedgerForecast[], site: string, observed: ObservedDay[]): Recheck[] {
  const obsBy = new Map(observed.map((o) => [o.date, o]));
  const out: Recheck[] = [];
  for (const f of ledger) {
    if (f.site !== site) continue;
    const o = obsBy.get(f.date);
    if (!o || f.date <= f.issuedLocalDate) continue;
    out.push({ site, model: f.model, issuedAt: f.issuedAt, date: f.date, lead: daysBetween(f.issuedLocalDate, f.date), forecast_tmax: f.temp_max_c, observed_tmax: o.tmax, error_tmax: f.temp_max_c === null ? null : Number((f.temp_max_c - o.tmax).toFixed(1)) });
  }
  return out;
}
