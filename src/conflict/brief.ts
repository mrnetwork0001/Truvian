/**
 * Mission 05 (Conflict Intelligence): a priced country brief that checks
 * what is reported against what is observed.
 *
 * Reported: news and web answers bought from Telegraph (NEWS_SEARCH_GENERAL,
 * WEB_SEARCH_GENERAL), read by the agent model into typed claims (copied as
 * written; the model judges nothing).
 *
 * Observed: daily chokepoint transits counted from AIS (IMF PortWatch), daily
 * Brent and WTI spot prices (FRED, from the US EIA), and the official
 * sanctions lists, each fetched with custody (URL, time, SHA-256). Claims no
 * observable series covers go to Telegraph's FACT_CHECK_GENERAL, a single
 * judgment source, and are marked low confidence.
 *
 * Fixed rules (below, pure) give each claim a verdict (consistent, partly,
 * contradicted, unverified, not-checked), a confidence and the reasons for
 * its uncertainty. Disagreements are listed, never averaged: a claim the
 * observations contradict, and two sources that contradict each other, are
 * reported side by side with their evidence. The brief separates observation
 * from report and makes no forecast. Its price is what the Telegraph answers
 * and the model's tokens cost, per claim and in total.
 */
import { memoDigest } from '../shield/memo.js';
import type { Custody } from '../legal/custody.js';
import type { Bought } from '../legal/pack.js';
import { namesMatch, distinctiveToken, type ListScreen } from '../legal/sanctionsLists.js';
import type { Chokepoint, DailyPoint } from './observed.js';

// ---------------------------------------------------------------------------
// Claims
// ---------------------------------------------------------------------------

export type ClaimKind = 'transit' | 'oil_price' | 'sanctions' | 'other';
export type TransitState = 'closed' | 'restricted' | 'reopened' | 'normal';

export interface Claim {
  id: string;
  /** The sentence as the source wrote it */
  text: string;
  /** Evidence ref of the Telegraph answer it came from, or "test" for a labelled test claim */
  from: string;
  kind: ClaimKind;
  chokepoint: string | null;
  state: TransitState | null;
  /** Vessels per day, when the claim gives a count */
  count: number | null;
  benchmark: 'Brent' | 'WTI' | null;
  priceUsd: number | null;
  direction: 'up' | 'down' | null;
  changePct: number | null;
  /** The date the claim is about (YYYY-MM-DD), when it states one */
  date: string | null;
  name: string | null;
  action: 'designated' | 'delisted' | null;
  /** True for claims Truvian wrote to test a failure mode */
  test?: true;
}

const CHOKE_ALIASES: Array<[RegExp, string]> = [
  [/hormuz/i, 'Strait of Hormuz'],
  [/bab[\s-]*el[\s-]*mandeb|red sea/i, 'Bab el-Mandeb Strait'],
  [/suez/i, 'Suez Canal'],
  [/good hope/i, 'Cape of Good Hope'],
];
const STATES: TransitState[] = ['closed', 'restricted', 'reopened', 'normal'];

const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v.replace(/[,$%]/g, '')) : NaN;
  return Number.isFinite(n) ? n : null;
};
const dateOf = (v: unknown): string | null => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.trim()) ? v.trim() : null);

/**
 * Read the model's extraction into claims: only known kinds, fields of the
 * right type, a chokepoint or benchmark the rules know, and a sentence that
 * really appears in the source text (a claim the model wrote itself is
 * dropped). Pure.
 */
export function readClaims(raw: unknown, from: string, sourceText: string, startId = 1): { claims: Claim[]; dropped: string[] } {
  const list = Array.isArray(raw) ? raw : Array.isArray((raw as { claims?: unknown })?.claims) ? (raw as { claims: unknown[] }).claims : [];
  const claims: Claim[] = [];
  const dropped: string[] = [];
  const hay = sourceText.toLowerCase().replace(/\s+/g, ' ');
  for (const c of list as Array<Record<string, unknown>>) {
    const text = typeof c?.text === 'string' ? c.text.trim() : '';
    if (text.length < 12) { dropped.push('no sentence'); continue; }
    // The sentence must be in the source: the first 60 characters, whitespace and case aside
    const probe = text.toLowerCase().replace(/\s+/g, ' ').slice(0, 60);
    if (!hay.includes(probe)) { dropped.push(`not in the source: "${text.slice(0, 80)}"`); continue; }
    let kind = (['transit', 'oil_price', 'sanctions', 'other'] as ClaimKind[]).find((k) => k === c?.kind) ?? 'other';
    const chokepoint = typeof c?.chokepoint === 'string' ? CHOKE_ALIASES.find(([re]) => re.test(c.chokepoint as string))?.[1] ?? null : null;
    const state = STATES.find((s) => s === c?.state) ?? null;
    const benchmark = c?.benchmark === 'Brent' || c?.benchmark === 'WTI' ? c.benchmark : null;
    if (kind === 'transit' && !chokepoint) kind = 'other';
    if (kind === 'oil_price' && !benchmark) kind = 'other';
    const name = typeof c?.name === 'string' && c.name.trim() ? c.name.trim().slice(0, 160) : null;
    if (kind === 'sanctions' && !name) kind = 'other';
    claims.push({
      id: `C${startId + claims.length}`, text: text.slice(0, 500), from, kind,
      chokepoint: kind === 'transit' ? chokepoint : null, state: kind === 'transit' ? state : null, count: kind === 'transit' ? num(c?.count) : null,
      benchmark: kind === 'oil_price' ? benchmark : null, priceUsd: kind === 'oil_price' ? num(c?.priceUsd) : null,
      direction: kind === 'oil_price' && (c?.direction === 'up' || c?.direction === 'down') ? c.direction : null,
      changePct: kind === 'oil_price' ? num(c?.changePct) : null,
      date: dateOf(c?.date),
      name: kind === 'sanctions' ? name : null,
      action: kind === 'sanctions' && (c?.action === 'designated' || c?.action === 'delisted') ? c.action : null,
    });
  }
  return { claims, dropped };
}

// ---------------------------------------------------------------------------
// Observations
// ---------------------------------------------------------------------------

/** The window the transit baseline is averaged over: the first eight weeks of 2026. */
export const BASELINE = { from: '2026-01-01', to: '2026-02-27' } as const;

export const mean = (xs: number[]): number | null => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const round = (n: number, d = 2): number => Number(n.toFixed(d));

export const daysBetween = (a: string, b: string): number => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
export const minusDays = (d: string, n: number): string => new Date(Date.parse(d) - n * 86_400_000).toISOString().slice(0, 10);

/** Mean of the points in [from, to]. Pure. */
export function windowMean(s: DailyPoint[], from: string, to: string): { mean: number | null; days: number } {
  const xs = s.filter((p) => p.date >= from && p.date <= to).map((p) => p.value);
  return { mean: mean(xs), days: xs.length };
}

/** The last observation on or before a date (within `maxGap` days). Pure. */
export function valueOn(s: DailyPoint[], date: string, maxGap = 4): DailyPoint | null {
  for (let i = s.length - 1; i >= 0; i--) {
    const p = s[i]!;
    if (p.date <= date) return daysBetween(p.date, date) <= maxGap ? p : null;
  }
  return null;
}

export interface ChokepointObservation {
  name: string;
  baselineMean: number | null;
  baselineWindow: string;
  latestDate: string | null;
  last7Mean: number | null;
  last7Window: string | null;
  /** last7Mean / baselineMean */
  ratio: number | null;
  last7TankersMean: number | null;
}

export function observeChokepoint(c: Chokepoint): ChokepointObservation {
  const base = windowMean(c.series, BASELINE.from, BASELINE.to);
  const latest = c.series[c.series.length - 1]?.date ?? null;
  const from = latest ? minusDays(latest, 6) : null;
  const last7 = latest && from ? windowMean(c.series, from, latest) : { mean: null, days: 0 };
  const tank = latest && from ? windowMean(c.tankers, from, latest) : { mean: null, days: 0 };
  return {
    name: c.name,
    baselineMean: base.mean === null ? null : round(base.mean),
    baselineWindow: `${BASELINE.from}..${BASELINE.to} (${base.days} days)`,
    latestDate: latest,
    last7Mean: last7.mean === null ? null : round(last7.mean),
    last7Window: latest && from ? `${from}..${latest}` : null,
    ratio: last7.mean !== null && base.mean ? round(last7.mean / base.mean, 3) : null,
    last7TankersMean: tank.mean === null ? null : round(tank.mean),
  };
}

export interface PriceObservation { benchmark: 'Brent' | 'WTI'; latestDate: string | null; latest: number | null; change30dPct: number | null; baselineMean: number | null }

export function observePrice(benchmark: 'Brent' | 'WTI', s: DailyPoint[]): PriceObservation {
  const last = s[s.length - 1] ?? null;
  const ago = last ? valueOn(s, minusDays(last.date, 30), 6) : null;
  const base = windowMean(s, BASELINE.from, BASELINE.to);
  return {
    benchmark, latestDate: last?.date ?? null, latest: last?.value ?? null,
    change30dPct: last && ago ? round(((last.value - ago.value) / ago.value) * 100) : null,
    baselineMean: base.mean === null ? null : round(base.mean),
  };
}

// ---------------------------------------------------------------------------
// Checking a claim
// ---------------------------------------------------------------------------

export type Verdict = 'consistent' | 'partly' | 'contradicted' | 'unverified' | 'not-checked';
export type Confidence = 'high' | 'medium' | 'low';

export interface Check {
  claimId: string;
  method: string;
  /** What the evidence shows, in words with figures */
  observed: string;
  verdict: Verdict;
  confidence: Confidence;
  uncertainty: string[];
  /** Evidence refs: custody URLs (portwatch, fred:<series>, list:<id>) and Telegraph refs */
  evidence: string[];
}

export const RULES = {
  /** Transit state: ratio of the 7-day mean to the baseline mean */
  closedBelow: 0.2,
  restrictedBelow: 0.7,
  /** Transit counts: consistent within max(3 vessels, 30%), partly within twice that */
  countAbs: 3,
  countRel: 0.3,
  /** Prices: consistent within 3%, partly within 8% */
  priceRel: 0.03,
  pricePartlyRel: 0.08,
  /** A % change claim: consistent within 3 percentage points of the observed 30-day change */
  changePp: 3,
  /** Data older than this many days before the claim's date lowers confidence */
  staleDays: 3,
  /** Telegraph fact-checks run per brief at most */
  maxFactChecks: 3,
};

const AIS = 'PortWatch counts vessels from AIS position reports; ships that switch AIS off ("dark" transits) are not counted, so observed counts are a floor.';

export function checkTransit(c: Claim, cp: Chokepoint | null, asOf: string): Check {
  const base: Check = { claimId: c.id, method: 'IMF PortWatch daily transits', observed: '', verdict: 'unverified', confidence: 'low', uncertainty: [AIS], evidence: ['portwatch'] };
  if (!cp || cp.series.length === 0) return { ...base, observed: `No PortWatch series for ${c.chokepoint}.` };
  const o = observeChokepoint(cp);
  const at = c.date && c.date <= (o.latestDate ?? '') ? c.date : o.latestDate!;
  const win = windowMean(cp.series, minusDays(at, 6), at);
  const lag = c.date && c.date > (o.latestDate ?? '') ? daysBetween(o.latestDate!, c.date) : daysBetween(o.latestDate!, asOf);
  const unc = [AIS];
  if (lag > RULES.staleDays) unc.push(`The latest PortWatch day is ${o.latestDate}, ${lag} days before ${c.date && c.date > o.latestDate! ? 'the date the claim is about' : 'this brief'}.`);
  if (!c.date) unc.push('The claim states no date; it is compared with the latest 7 days observed.');
  const ratio = win.mean !== null && o.baselineMean ? win.mean / o.baselineMean : null;
  const seen = `${cp.name}: ${win.mean === null ? 'n/a' : round(win.mean, 1)} transits/day over ${minusDays(at, 6)}..${at}, against a baseline of ${o.baselineMean} (${o.baselineWindow}); ratio ${ratio === null ? 'n/a' : round(ratio, 3)}.`;
  let verdict: Verdict = 'unverified';
  if (c.count !== null && win.mean !== null) {
    const tol = Math.max(RULES.countAbs, RULES.countRel * win.mean);
    const d = Math.abs(c.count - win.mean);
    verdict = d <= tol ? 'consistent' : d <= 2 * tol ? 'partly' : 'contradicted';
    if (verdict !== 'consistent' && c.count > win.mean) unc.push('The claim counts more ships than AIS shows; dark transits could explain part of the gap.');
  } else if (c.state && ratio !== null) {
    const closed = ratio < RULES.closedBelow, restricted = ratio < RULES.restrictedBelow;
    if (c.state === 'closed') verdict = closed ? 'consistent' : restricted ? 'partly' : 'contradicted';
    else if (c.state === 'restricted') verdict = restricted && !closed ? 'consistent' : closed ? 'partly' : 'contradicted';
    else verdict = !restricted ? 'consistent' : ratio >= 0.4 ? 'partly' : 'contradicted';
    if (c.state === 'closed' && closed) unc.push('Near-zero AIS transits are consistent with a closure but cannot tell a closure from ships transiting dark.');
  } else return { ...base, observed: `${seen} The claim gives neither a count nor a state the rules can compare.`, uncertainty: unc };
  const confidence: Confidence = lag > RULES.staleDays || !c.date ? 'medium' : 'high';
  return { ...base, observed: seen, verdict, confidence: verdict === 'consistent' && c.state === 'closed' ? 'medium' : confidence, uncertainty: unc };
}

export function checkPrice(c: Claim, s: DailyPoint[], series: string, asOf: string): Check {
  const base: Check = { claimId: c.id, method: `FRED ${series} daily spot (US EIA)`, observed: '', verdict: 'unverified', confidence: 'low', uncertainty: [], evidence: [`fred:${series}`] };
  const last = s[s.length - 1];
  if (!last) return { ...base, observed: `No FRED ${series} data.` };
  const unc: string[] = [];
  const future = c.date !== null && c.date > last.date;
  const at = c.date && !future ? c.date : last.date;
  if (future || !c.date) unc.push(`FRED's latest ${series} observation is ${last.date} (${daysBetween(last.date, c.date ?? asOf)} days before ${c.date ? 'the date the claim is about' : 'this brief'}); spot prices move daily, so a later price can differ.`);
  if (!c.date) unc.push('The claim states no date; it is read as current.');
  const p = valueOn(s, at, 5);
  if (!p) return { ...base, observed: `No ${series} observation within 5 days before ${at}.`, uncertainty: unc };
  const ago = valueOn(s, minusDays(p.date, 30), 6);
  const chg = ago ? ((p.value - ago.value) / ago.value) * 100 : null;
  const seen = `${c.benchmark} ${p.value} USD/bbl on ${p.date}${ago ? `; ${ago.value} on ${ago.date} (30-day change ${round(chg!, 1)}%)` : ''}.`;
  let verdict: Verdict = 'unverified';
  if (c.priceUsd !== null) {
    const rel = Math.abs(c.priceUsd - p.value) / p.value;
    verdict = rel <= RULES.priceRel ? 'consistent' : rel <= RULES.pricePartlyRel ? 'partly' : 'contradicted';
  } else if (c.changePct !== null && chg !== null) {
    unc.push('The claim\'s window is not stated; the observed 30-day change is used.');
    const d = Math.abs(Math.abs(c.changePct) - Math.abs(chg));
    const signOk = c.direction ? (c.direction === 'up') === chg > 0 : true;
    verdict = !signOk ? 'contradicted' : d <= RULES.changePp ? 'consistent' : 'partly';
  } else if (c.direction && chg !== null) {
    unc.push('The claim\'s window is not stated; the observed 30-day change is used.');
    verdict = (c.direction === 'up') === chg > 0 ? 'consistent' : 'contradicted';
  } else return { ...base, observed: `${seen} The claim gives no price, change or direction to compare.`, uncertainty: unc };
  return { ...base, observed: seen, verdict, confidence: unc.length ? 'medium' : 'high', uncertainty: unc };
}

export function checkSanctions(c: Claim, screens: ListScreen[]): Check {
  const base: Check = { claimId: c.id, method: 'Official sanctions lists (OFAC SDN, UK, EU, UN)', observed: '', verdict: 'unverified', confidence: 'low', uncertainty: [], evidence: screens.map((s) => `list:${s.list}`) };
  if (!c.name || screens.length === 0) return { ...base, observed: 'No list was available or the claim names no party.' };
  const named = screens.filter((s) => s.nameMatches.length > 0);
  const token = screens.filter((s) => s.tokenHitCount > 0);
  const seen = named.length
    ? `"${c.name}" is named on ${named.map((s) => `${s.list} (${s.nameMatches.slice(0, 2).map((m) => `${m.id} "${m.name}"`).join(', ')})`).join('; ')}.`
    : `"${c.name}" is named on none of ${screens.length} lists${token.length ? `; the word "${distinctiveToken(c.name)}" appears in ${token.map((s) => `${s.list}: ${s.tokenHits.slice(0, 2).map((h) => `"${h.name}"`).join(', ')}`).join('; ')}` : ''}.`;
  const unc = ['Names are transliterated differently across lists; a party missing under one spelling may be listed under another.', 'The lists say who is listed today, not when a designation was made.'];
  if (c.action === 'delisted') return { ...base, observed: seen, verdict: named.length ? 'contradicted' : 'consistent', confidence: 'medium', uncertainty: unc };
  const verdict: Verdict = named.length ? 'consistent' : token.length ? 'partly' : 'contradicted';
  return { ...base, observed: seen, verdict, confidence: named.length ? 'high' : 'low', uncertainty: unc };
}

const FC: Record<string, Verdict> = { True: 'consistent', 'Mostly True': 'consistent', Mixed: 'partly', Misleading: 'partly', 'Mostly False': 'contradicted', False: 'contradicted', Unverified: 'unverified' };

export function checkByFactCheck(c: Claim, b: Bought | null): Check {
  const base: Check = { claimId: c.id, method: 'Telegraph FACT_CHECK_GENERAL (one judgment source)', observed: '', verdict: 'not-checked', confidence: 'low', uncertainty: ['A single fact-checker\'s judgment, not an observation; its sources are listed but not re-read here.'], evidence: b ? [b.ref] : [] };
  if (!b) return { ...base, observed: `Not checked: the brief runs at most ${RULES.maxFactChecks} fact-checks.` };
  if (!b.ok || !b.fields) return { ...base, verdict: 'unverified', observed: `The fact-check gave no answer (${b.error ?? 'no fields'}).` };
  const v = typeof b.fields.verdict === 'string' ? b.fields.verdict : '';
  const why = typeof b.fields.reasoning === 'string' ? b.fields.reasoning.slice(0, 400) : '';
  return { ...base, verdict: FC[v] ?? 'unverified', observed: `Verdict "${v || 'none'}"${why ? `: ${why}` : ''}` };
}

// ---------------------------------------------------------------------------
// Disagreements and the score
// ---------------------------------------------------------------------------

export interface Disagreement {
  kind: 'reported-vs-observed' | 'source-vs-source' | 'judgment-vs-observed';
  about: string;
  sides: Array<{ who: string; says: string; evidence: string[] }>;
  /** How the brief reports it */
  reported: string;
}

/** Every contradiction, both sides kept. Pure. */
export function disagreements(claims: Claim[], checks: Check[], factChecks: Map<string, Bought>): Disagreement[] {
  const out: Disagreement[] = [];
  const byId = new Map(checks.map((c) => [c.claimId, c]));
  for (const c of claims) {
    const k = byId.get(c.id);
    if (!k || (k.verdict !== 'contradicted' && k.verdict !== 'partly') || k.method.startsWith('Telegraph')) continue;
    out.push({
      kind: 'reported-vs-observed', about: c.chokepoint ?? c.benchmark ?? c.name ?? c.kind,
      sides: [{ who: c.test ? 'test claim (labelled)' : `reported (${c.from})`, says: c.text, evidence: [c.from] }, { who: k.method, says: k.observed, evidence: k.evidence }],
      reported: `${k.verdict === 'contradicted' ? 'Contradicted' : 'Only partly supported'} by ${k.method} (${k.confidence} confidence). Both are shown; the brief does not average them. ${k.uncertainty.join(' ')}`,
    });
    // A fact-check of the same claim that disagrees with the observation is its own disagreement
    const fc = factChecks.get(c.id);
    const fv = fc?.ok && typeof fc.fields?.verdict === 'string' ? FC[fc.fields.verdict as string] : undefined;
    if (fc && fv && fv !== k.verdict && fv !== 'unverified') out.push({
      kind: 'judgment-vs-observed', about: c.chokepoint ?? c.benchmark ?? c.kind,
      sides: [{ who: `Telegraph fact-check (${fc.ref})`, says: `"${String(fc.fields!.verdict)}"`, evidence: [fc.ref] }, { who: k.method, says: k.observed, evidence: k.evidence }],
      reported: `The fact-checker says ${String(fc.fields!.verdict)}; the observed series says ${k.verdict}. The brief reports the observation as the stronger evidence and keeps the fact-check on record.`,
    });
  }
  // Two reported claims about the same chokepoint state, or the same benchmark's price on the same day, that conflict
  const transit = claims.filter((c) => c.kind === 'transit' && c.state && !c.test);
  for (let i = 0; i < transit.length; i++) for (let j = i + 1; j < transit.length; j++) {
    const a = transit[i]!, b = transit[j]!;
    const open = (s: TransitState | null) => s === 'reopened' || s === 'normal';
    if (a.chokepoint === b.chokepoint && a.from !== b.from && open(a.state) !== open(b.state)) out.push({
      kind: 'source-vs-source', about: a.chokepoint!,
      sides: [{ who: a.from, says: a.text, evidence: [a.from] }, { who: b.from, says: b.text, evidence: [b.from] }],
      reported: `Two bought sources disagree on whether ${a.chokepoint} is open; the observed transits (see their checks) are the tie-breaker, and both statements stay in the brief.`,
    });
  }
  const prices = claims.filter((c) => c.kind === 'oil_price' && c.priceUsd !== null && !c.test);
  for (let i = 0; i < prices.length; i++) for (let j = i + 1; j < prices.length; j++) {
    const a = prices[i]!, b = prices[j]!;
    if (a.benchmark === b.benchmark && a.date === b.date && a.from !== b.from && Math.abs(a.priceUsd! - b.priceUsd!) / Math.min(a.priceUsd!, b.priceUsd!) > 0.05) out.push({
      kind: 'source-vs-source', about: a.benchmark!,
      sides: [{ who: a.from, says: a.text, evidence: [a.from] }, { who: b.from, says: b.text, evidence: [b.from] }],
      reported: `Two bought sources give ${a.benchmark} prices more than 5% apart for ${a.date ?? 'an unstated date'}; FRED's series is the reference.`,
    });
  }
  return out;
}

/** Wilson score interval for a proportion (z = 1.645, 90%). Pure. */
export function wilson90(k: number, n: number): [number, number] | null {
  if (n === 0) return null;
  const z = 1.645, p = k / n, d = 1 + (z * z) / n;
  const centre = (p + (z * z) / (2 * n)) / d;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [round(Math.max(0, centre - half), 3), round(Math.min(1, centre + half), 3)];
}

export interface Score {
  claims: number;
  checked: number;
  consistent: number; partly: number; contradicted: number; unverified: number; notChecked: number;
  /** Share of checked, decided claims (consistent / (consistent+partly+contradicted)) with a 90% Wilson interval */
  agreementShare: number | null;
  agreementInterval90: [number, number] | null;
  /** Same, over claims checked against observations only (not the fact-checker) */
  observedAgreementShare: number | null;
}

export function scoreChecks(claims: Claim[], checks: Check[]): Score {
  const real = new Set(claims.filter((c) => !c.test).map((c) => c.id));
  const ks = checks.filter((k) => real.has(k.claimId));
  const n = (v: Verdict) => ks.filter((k) => k.verdict === v).length;
  const decided = n('consistent') + n('partly') + n('contradicted');
  const obs = ks.filter((k) => !k.method.startsWith('Telegraph') && ['consistent', 'partly', 'contradicted'].includes(k.verdict));
  return {
    claims: real.size, checked: ks.filter((k) => k.verdict !== 'not-checked').length,
    consistent: n('consistent'), partly: n('partly'), contradicted: n('contradicted'), unverified: n('unverified'), notChecked: n('not-checked'),
    agreementShare: decided ? round(n('consistent') / decided, 3) : null,
    agreementInterval90: wilson90(n('consistent'), decided),
    observedAgreementShare: obs.length ? round(obs.filter((k) => k.verdict === 'consistent').length / obs.length, 3) : null,
  };
}

// ---------------------------------------------------------------------------
// The brief
// ---------------------------------------------------------------------------

export interface Topic { id: string; country: string; focus: string; customer: string; question: string; newsQueries: Array<{ intent: 'NEWS_SEARCH_GENERAL' | 'WEB_SEARCH_GENERAL'; query: string }>; testClaims: Array<Omit<Claim, 'id' | 'from'> & { test: true; why: string }> }

export class TopicError extends Error {}

export function normalizeTopic(raw: unknown): Topic {
  const t = (raw ?? {}) as Record<string, any>;
  const s = (v: unknown, what: string) => {
    if (typeof v !== 'string' || !v.trim()) throw new TopicError(`${what} must be a non-empty string`);
    return v.trim();
  };
  const newsQueries = (Array.isArray(t.newsQueries) ? t.newsQueries : []).map((q: any, i: number) => {
    if (q?.intent !== 'NEWS_SEARCH_GENERAL' && q?.intent !== 'WEB_SEARCH_GENERAL') throw new TopicError(`query ${i + 1}: intent must be NEWS_SEARCH_GENERAL or WEB_SEARCH_GENERAL`);
    return { intent: q.intent, query: s(q?.query, `query ${i + 1}`).slice(0, 256) };
  });
  if (newsQueries.length < 1 || newsQueries.length > 4) throw new TopicError('a brief reads 1 to 4 news queries');
  const testClaims = (Array.isArray(t.testClaims) ? t.testClaims : []).map((c: any, i: number) => {
    if (c?.test !== true) throw new TopicError(`test claim ${i + 1} must be marked "test": true`);
    const read = readClaims([c], 'test', String(c?.text ?? ''), 1).claims[0];
    if (!read) throw new TopicError(`test claim ${i + 1} is not a usable claim`);
    const { id: _id, from: _from, ...rest } = read;
    return { ...rest, test: true as const, why: s(c?.why, `test claim ${i + 1} why`) };
  });
  return { id: s(t.id, 'id'), country: s(t.country, 'country'), focus: s(t.focus, 'focus'), customer: s(t.customer, 'customer'), question: s(t.question, 'question'), newsQueries, testClaims };
}

export interface ConflictBrief {
  version: 'truvian-conflict-brief/1';
  createdAt: string;
  topic: Topic;
  method: string[];
  rules: typeof RULES;
  observed: { chokepoints: ChokepointObservation[]; prices: PriceObservation[]; note: string };
  /** The reported text each claim came from */
  reports: Bought[];
  claims: Array<Claim & { check: Check; costUsd: number }>;
  droppedClaims: string[];
  disagreements: Disagreement[];
  score: Score;
  tests: Array<{ claim: Claim & { why: string }; check: Check; outcome: 'PASS' | 'FAIL'; expected: Verdict[] }>;
  factChecks: Bought[];
  /** Written by the agent model from the checks; observation and report kept apart, no forecast */
  brief: { text: string; model: string; servedBy: string | null } | { error: string } | null;
  price: { telegraphUsd: number; llmUsd: number | null; llmTokens: number | null; totalUsd: number; perCheckedClaimUsd: number | null; telegraphAsks: number; receipts: number; escrowBeforeUsd: number | null; escrowAfterUsd: number | null };
  custody: Custody[];
  latencyMs: number;
  network: { telegraphNode: string; settlement: string };
  disclaimer: string;
}

/** Each claim's share of what was paid: its source answer split across the claims read from it, plus its own fact-check. Pure. */
export function claimCosts(claims: Claim[], reports: Bought[], factChecks: Map<string, Bought>): Map<string, number> {
  const per = new Map<string, number>();
  for (const r of reports) {
    const from = claims.filter((c) => c.from === r.ref);
    for (const c of from) per.set(c.id, (per.get(c.id) ?? 0) + r.costUsd / from.length);
  }
  for (const [id, b] of factChecks) per.set(id, (per.get(id) ?? 0) + b.costUsd);
  for (const [k, v] of per) per.set(k, Number(v.toFixed(6)));
  return per;
}

export function briefDigest(b: ConflictBrief): string {
  return memoDigest(b);
}

export const DISCLAIMER = 'Analyst evidence brief, not a forecast and not operational or safety guidance. Verdicts come from fixed rules over the cited sources; observed counts and prices carry the stated lags and gaps. Telegraph answers were bought on the Season II testnet deployment (Ethereum Sepolia escrow, test USDC).';
