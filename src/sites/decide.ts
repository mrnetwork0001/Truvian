/**
 * The site decision for one threshold: ACT, WATCH or CLEAR, from the models'
 * days-to-impact and what the bought Telegraph answers say about the next 72
 * hours. Pure.
 *
 *  ACT:   both models put the threshold inside the next 7 days within a day of
 *         each other, and no counted Telegraph answer contradicts it.
 *  WATCH: an impact is forecast but only by one model, on days more than one
 *         apart, more than 7 days out, or a Telegraph answer contradicts it.
 *  CLEAR: no impact forecast to the horizon and no Telegraph answer suggests one.
 */
import type { Threshold } from './sites.js';
import type { Impact, TelegraphCheck } from './impact.js';

export type Status = 'ACT' | 'WATCH' | 'CLEAR';

export interface SiteDecision {
  threshold: string;
  status: Status;
  daysToImpact: number | null;
  impactDate: string | null;
  hoursOfWarning: number | null;
  action: string;
  why: string[];
}

/**
 * What a Telegraph answer about the next 72 hours says about a threshold:
 * supports (it crosses), against (it does not), or null (no usable answer for
 * this variable). Rain thresholds are per day; the storm answer gives a 72-hour
 * total, so a total below the daily threshold is "against" and a total at or
 * above it only "supports" (the day is not known).
 */
export function nearTermSignal(t: Threshold, checks: TelegraphCheck[]): { says: 'supports' | 'against'; from: TelegraphCheck } | null {
  const field = t.variable === 'precip_mm' ? 'precipitation_mm' : t.variable === 'gust_kmh' ? 'peak_gust_kmh' : t.variable;
  const c = checks.find((x) => x.field === field && x.answered !== null && x.result !== 'wrong-place' && x.intent !== 'WEATHER_FORECAST_VERIFY_GENERAL');
  if (!c || c.answered === null) return null;
  const crosses = t.op === '>=' ? c.answered >= t.value : c.answered <= t.value;
  return { says: crosses ? 'supports' : 'against', from: c };
}

export function decideThreshold(impact: Impact, checks: TelegraphCheck[]): SiteDecision {
  const t = impact.threshold;
  const why: string[] = [impact.summary];
  const near = nearTermSignal(t, checks);
  const inNext3 = impact.daysToImpact !== null && impact.daysToImpact <= 2;
  let contradicted = false;
  if (near) {
    const who = `${near.from.intent} from miner ${near.from.minerId ?? '?'} (${near.from.field} ${near.from.answered} over 72 h)`;
    if (inNext3 && near.says === 'against') { contradicted = true; why.push(`contradicted: ${who} does not reach the threshold`); }
    else if (!inNext3 && near.says === 'supports') { contradicted = true; why.push(`contradicted: ${who} reaches the threshold while the models do not in the next 72 h`); }
    else why.push(`consistent: ${who}`);
  } else {
    why.push('no counted Telegraph answer for this variable in the next 72 h');
  }
  const base = { threshold: t.id, daysToImpact: impact.daysToImpact, impactDate: impact.impactDate, hoursOfWarning: impact.hoursOfWarning };
  if (impact.confidence === 'no-data') return { ...base, status: 'WATCH', action: `no forecast data for ${t.variable}: check manually`, why };
  if (impact.impactDate === null) {
    if (contradicted) return { ...base, status: 'WATCH', action: `models clear, but a Telegraph answer reaches the threshold: re-check tomorrow`, why };
    return { ...base, status: 'CLEAR', action: 'no change to plans', why };
  }
  const firmSoon = impact.confidence === 'firm' && (impact.daysToImpact ?? 99) <= 7;
  if (firmSoon && !contradicted) return { ...base, status: 'ACT', action: `${t.action} (impact ${impact.impactDate}, ${impact.daysToImpact} day(s), about ${impact.hoursOfWarning} h of warning)`, why };
  return { ...base, status: 'WATCH', action: `prepare: ${t.action}; confirm on the next run (impact ${impact.impactDate})`, why };
}
