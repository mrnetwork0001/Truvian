/**
 * The site decision for one threshold: ACT, WATCH or CLEAR, from the models'
 * days-to-impact and what the bought Telegraph answers say about the next 72
 * hours. Pure.
 *
 *  ACT:   both models put the threshold inside the next 7 days within a day of
 *         each other, and the Telegraph evidence does not conflict with it.
 *  WATCH: an impact is forecast but only by one model, on days more than one
 *         apart, or more than 7 days out; or the Telegraph evidence for the next
 *         72 hours conflicts with a near-term impact (or reaches a threshold the
 *         models do not).
 *  CLEAR: no impact forecast to the horizon and no counted Telegraph answer
 *         reaches the threshold.
 *
 * A Telegraph answer is counted only when it is about this site (its location
 * echo matches) and agrees with the two-model mean within its tolerance. An
 * answer far from both models is reported as doubtful and not used; if the
 * impact falls inside its 72-hour window, the conflict itself holds the
 * decision at WATCH so a person looks before acting.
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

function fieldFor(t: Threshold): string {
  return t.variable === 'precip_mm' ? 'precipitation_mm' : t.variable === 'gust_kmh' ? 'peak_gust_kmh' : t.variable;
}

/**
 * The 72-hour Telegraph evidence for a threshold. Rain thresholds are per day
 * and the storm answer is a 72-hour total, so a total at or above the daily
 * threshold "reaches" it only in the sense that the day is not known.
 */
export function nearTermEvidence(t: Threshold, checks: TelegraphCheck[]): { state: 'counted' | 'doubtful' | 'wrong-place' | 'none'; reaches: boolean | null; from: TelegraphCheck | null } {
  const field = fieldFor(t);
  const mine = checks.filter((x) => x.field === field && x.intent !== 'WEATHER_FORECAST_VERIFY_GENERAL');
  const c = mine.find((x) => x.result === 'agrees') ?? mine.find((x) => x.result === 'disagrees') ?? mine.find((x) => x.result === 'wrong-place') ?? null;
  if (!c || c.answered === null) return { state: 'none', reaches: null, from: null };
  const reaches = t.op === '>=' ? c.answered >= t.value : c.answered <= t.value;
  const state = c.result === 'agrees' ? 'counted' : c.result === 'wrong-place' ? 'wrong-place' : c.result === 'disagrees' ? 'doubtful' : 'none';
  return { state, reaches, from: c };
}

export function decideThreshold(impact: Impact, checks: TelegraphCheck[]): SiteDecision {
  const t = impact.threshold;
  const why: string[] = [impact.summary];
  const ev = nearTermEvidence(t, checks);
  const inWindow = impact.daysToImpact !== null && impact.daysToImpact <= 2;
  let conflict = false;
  if (ev.from) {
    const who = `${ev.from.intent} from miner ${ev.from.minerId ?? '?'}: ${ev.from.field} ${ev.from.answered} over 72 h`;
    if (ev.state === 'wrong-place') why.push(`not used: ${who} was answered for "${ev.from.echoedLocation}"`);
    else if (ev.state === 'doubtful') {
      why.push(`not used, doubtful: ${who}, the models say ${ev.from.reference} (${ev.from.tolerance})`);
      if (inWindow) { conflict = true; why.push('the doubtful answer falls on the impact window: a person checks before acting'); }
    } else if (inWindow && !ev.reaches) { conflict = true; why.push(`conflict: ${who} agrees with the models' mean but does not reach the threshold`); }
    else if (!inWindow && ev.reaches) { conflict = true; why.push(`conflict: ${who} reaches the threshold while neither model does in the next 72 h`); }
    else why.push(`consistent: ${who}`);
  } else {
    why.push('no Telegraph answer for this variable in the next 72 h');
  }
  const base = { threshold: t.id, daysToImpact: impact.daysToImpact, impactDate: impact.impactDate, hoursOfWarning: impact.hoursOfWarning };
  if (impact.confidence === 'no-data') return { ...base, status: 'WATCH', action: `no forecast data for ${t.variable}: check manually`, why };
  if (impact.impactDate === null) {
    if (conflict) return { ...base, status: 'WATCH', action: 'models clear, but a counted Telegraph answer reaches the threshold: re-check tomorrow', why };
    return { ...base, status: 'CLEAR', action: 'no change to plans', why };
  }
  const firmSoon = impact.confidence === 'firm' && (impact.daysToImpact ?? 99) <= 7;
  if (firmSoon && !conflict) return { ...base, status: 'ACT', action: `${t.action} (impact ${impact.impactDate}, ${impact.daysToImpact} day(s), about ${impact.hoursOfWarning} h of warning)`, why };
  return { ...base, status: 'WATCH', action: `prepare: ${t.action}; confirm on the next run (impact ${impact.impactDate})`, why };
}

/**
 * Re-judge a recorded site run under the current rules without buying again:
 * location echoes are re-read with the current place rule, decisions re-made
 * from the recorded impacts. Pure.
 */
export function rejudge(
  impacts: Impact[],
  checks: TelegraphCheck[],
  placeOk: (echoed: string) => boolean,
): { checks: TelegraphCheck[]; decisions: SiteDecision[] } {
  const fixed = checks.map((c) => (c.answered !== null && c.echoedLocation && !placeOk(c.echoedLocation) ? { ...c, result: 'wrong-place' as const } : c));
  return { checks: fixed, decisions: impacts.map((i) => decideThreshold(i, fixed)) };
}
