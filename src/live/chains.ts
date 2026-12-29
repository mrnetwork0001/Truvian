/**
 * Dependency chains from the ABS 2023-24 input-output tables, for Telegraph Cascade.
 *
 *   GET|POST /intel/io/situation?text=<a person's own words>   what you rely on and who relies on you, both directions
 *   GET|POST /intel/io/chain?industry=<x>                     every order of upstream and downstream dependence of one industry
 *   GET|POST /intel/io/paths?from=<x>&to=<y>                  how a disruption in one industry reaches another, chain by chain
 *   GET|POST /intel/io/spillover?industry=<x>&share=..        an outage at one provider: work shifted to rivals, capacity, backlog
 *
 * Everything is arithmetic on the same tables /intel/io/industry reads (ABS cat. 5209.0.55.001,
 * Tables 5, 6, 7 and 20, and the IOIG to ANZSIC06 concordance). Nothing is predicted and no model
 * is called: an answer is byte-identical for identical input apart from read_at.
 *
 * Direction convention: A[i][j] is the dollars of industry i's output bought directly per dollar of
 * industry j's output (Table 6 / 100). The total over every chain is L = I + A + A^2 + ... (Table 7 / 100).
 * The contribution of chains exactly k steps long is (A^k)[i][j]. Each answer walks the orders until
 * the next one adds less than STOP_SHARE of the total and says where it stopped and why.
 */
import { LiveInputError, round, sig } from './common.js';
import { matchActivity, isVagueWord, ACTIVITIES_SOURCE, ACTIVITY_COUNTS, KIND_WORDS, type ActivityHit, type ActivityKind } from './activities.js';
import {
  IO_CORE, matchIndustries, resolveOne, matchView, computeImpact, sourceEntries, makeBrief, asObject, textField,
  numberField, aud, coef, fmt, pct, trim, readAt, DATA_INFO, ASSUMPTIONS, LIMITATIONS,
  type IoIndustryMatch,
} from './io.js';

const { N, ALL, CODES, NAMES, INDUSTRIES, OUTPUT, FLOW, A, L, FINAL_DEMAND_META, CODE_INDEX } = IO_CORE;

/** Stop walking orders when the next order adds less than this share of the total beyond the industry itself. */
const STOP_SHARE = 0.005;
/** Never walk more than this many orders (the series converges long before; this is a guard). */
const MAX_ORDER = 40;
/** Chains (paths) weaker than this share of the pair's total are not listed one by one. */
const PATH_FLOOR_SHARE = 0.002;
const MAX_PATH_LEN = 8;

const name = (i: number): string => NAMES[i]!;
const code = (i: number): string => CODES[i]!;
const ref = (i: number) => ({ code: code(i), name: name(i) });
const cents = (x: number): string => `${trim(x * 100, 2)} cents`;
/** Imports bought directly per dollar of output (Table 5 complementary + competing imports / Australian production). */
const importsPerDollar = (i: number): number => (INDUSTRIES[i]!.complementary_imports_aud_m + INDUSTRIES[i]!.competing_imports_aud_m) / OUTPUT[i]!;
const importNote = (i: number): string => `${cents(importsPerDollar(i))} per dollar of ${NAMES[i]} output is imports bought directly (Table 5); the tables do not say which goods, and these chains do not follow them abroad`;

// ---------------------------------------------------------------------------
// Order walking
// ---------------------------------------------------------------------------
interface OrderStep { order: number; amount: number; share_of_total_pct: number; cumulative_pct: number }
interface OrderWalk { steps: OrderStep[]; stopped_at: number; reason: string; total: number; per_industry: number[][] }

/**
 * Walk A^k from one industry. direction 'up' follows column j (what j needs, k steps back);
 * 'down' follows row i (who needs i, k steps forward). total = sum over k >= 1 of the vector sums,
 * which equals the Table 7 column (row) sum minus the industry's own 1.
 */
function walkOrders(start: number, direction: 'up' | 'down'): OrderWalk {
  let v: number[] = ALL.map((x) => (x === start ? 1 : 0));
  const per: number[][] = [];
  const amounts: number[] = [];
  // exact total from Table 7 beyond the start industry's own dollar
  const total = direction === 'up'
    ? ALL.reduce((s, i) => s + L[i]![start]!, 0) - 1
    : ALL.reduce((s, j) => s + L[start]![j]!, 0) - 1;
  let stopped = MAX_ORDER;
  let reason = `stopped at the guard of ${MAX_ORDER} orders`;
  let cum = 0;
  for (let k = 1; k <= MAX_ORDER; k++) {
    const next = new Array<number>(N).fill(0);
    if (direction === 'up') {
      for (let i = 0; i < N; i++) { let s = 0; const row = A[i]!; for (let m = 0; m < N; m++) s += row[m]! * v[m]!; next[i] = s; }
    } else {
      for (let j = 0; j < N; j++) { let s = 0; for (let m = 0; m < N; m++) s += v[m]! * A[m]![j]!; next[j] = s; }
    }
    v = next;
    const amt = v.reduce((s, x) => s + x, 0);
    per.push(v);
    amounts.push(amt);
    cum += amt;
    const remaining = total - cum;
    if (total > 0 && remaining / total < STOP_SHARE) {
      stopped = k;
      reason = `stopped after order ${k}: every further order together adds ${trim(Math.max(0, remaining) / total * 100, 2)}% of the total, under the ${trim(STOP_SHARE * 100, 1)}% stopping rule; the totals still include every order (Table 7)`;
      break;
    }
  }
  let running = 0;
  const steps = amounts.map((amt, n) => {
    running += amt;
    return { order: n + 1, amount: sig(amt, 6), share_of_total_pct: total > 0 ? coef((amt / total) * 100) : 0, cumulative_pct: total > 0 ? coef((running / total) * 100) : 0 };
  });
  return { steps, stopped_at: stopped, reason, total, per_industry: per };
}

// ---------------------------------------------------------------------------
// Chains between two industries (paths through A), strongest first
// ---------------------------------------------------------------------------
interface Chain { industries: Array<{ code: string; name: string }>; steps: number; strength: number; text: string }

/** Strongest simple chains from supplier s to buyer t: s -> k1 -> ... -> t, strength = product of A. */
function strongestChains(s: number, t: number, limit: number): { chains: Chain[]; listed_share_pct: number; floor: number } {
  const totalBeyondSelf = L[s]![t]! - (s === t ? 1 : 0);
  const floor = Math.max(totalBeyondSelf * PATH_FLOOR_SHARE, 1e-9);
  const found: Array<{ path: number[]; w: number }> = [];
  // Depth-first from t backwards (t's suppliers, their suppliers ...) until s; prune below floor.
  const visit = (node: number, w: number, path: number[]): void => {
    if (path.length > MAX_PATH_LEN) return;
    // direct link node <- s
    const direct = A[s]![node]! * w;
    if (direct >= floor && !(path.length === 1 && s === node)) found.push({ path: [s, ...path], w: direct });
    for (let k = 0; k < N; k++) {
      if (k === s || path.includes(k)) continue;
      const w2 = A[k]![node]! * w;
      if (w2 * maxReach(s, k) < floor) continue;
      visit(k, w2, [k, ...path]);
    }
  };
  visit(t, 1, [t]);
  found.sort((a, b) => b.w - a.w || a.path.length - b.path.length || a.path.join().localeCompare(b.path.join()));
  const top = found.slice(0, limit);
  const listed = top.reduce((x, c) => x + c.w, 0);
  return {
    chains: top.map((c) => ({
      industries: c.path.map(ref),
      steps: c.path.length - 1,
      strength: sig(c.w, 6),
      text: `${c.path.map(name).join(' -> ')}: ${cents(c.w)} per dollar`,
    })),
    listed_share_pct: totalBeyondSelf > 0 ? coef((listed / totalBeyondSelf) * 100) : 0,
    floor: sig(floor, 4),
  };
}
/** Upper bound on how much of s can reach k by any chain (Table 7), used to prune. */
function maxReach(s: number, k: number): number { return L[s]![k]!; }

// ---------------------------------------------------------------------------
// Upstream and downstream lists for one industry
// ---------------------------------------------------------------------------
interface UpstreamItem {
  rank: number; code: string; name: string;
  direct_cents_per_dollar: number; total_cents_per_dollar: number; through_other_industries_cents: number;
  indirect_share_pct: number; hidden: boolean; strongest_chain: string | null;
}
interface DownstreamItem {
  rank: number; code: string; name: string;
  direct_cents_per_dollar: number; total_cents_per_dollar: number; indirect_share_pct: number; hidden: boolean;
  bought_directly_aud_m: number; strongest_chain: string | null;
}

const HIDDEN_INDIRECT = 0.5;

function upstreamOf(j: number, limit: number): UpstreamItem[] {
  const idx = ALL.filter((i) => i !== j).sort((a, b) => L[b]![j]! - L[a]![j]! || a - b).slice(0, limit);
  return idx.map((i, n) => {
    const tot = L[i]![j]!; const dir = A[i]![j]!;
    const ind = tot > 0 ? (tot - dir) / tot : 0;
    const best = strongestChains(i, j, 1).chains[0];
    return {
      rank: n + 1, ...ref(i),
      direct_cents_per_dollar: round(dir * 100, 4), total_cents_per_dollar: round(tot * 100, 4),
      through_other_industries_cents: round((tot - dir) * 100, 4),
      indirect_share_pct: coef(ind * 100), hidden: ind >= HIDDEN_INDIRECT,
      strongest_chain: best ? best.text : null,
    };
  });
}

function downstreamOf(i: number, limit: number): DownstreamItem[] {
  const idx = ALL.filter((j) => j !== i).sort((a, b) => L[i]![b]! - L[i]![a]! || a - b).slice(0, limit);
  return idx.map((j, n) => {
    const tot = L[i]![j]!; const dir = A[i]![j]!;
    const ind = tot > 0 ? (tot - dir) / tot : 0;
    const best = strongestChains(i, j, 1).chains[0];
    return {
      rank: n + 1, ...ref(j),
      direct_cents_per_dollar: round(dir * 100, 4), total_cents_per_dollar: round(tot * 100, 4),
      indirect_share_pct: coef(ind * 100), hidden: ind >= HIDDEN_INDIRECT,
      bought_directly_aud_m: aud(FLOW[i]![j]!),
      strongest_chain: best ? best.text : null,
    };
  });
}

function finalBuyers(i: number) {
  const ind = INDUSTRIES[i]!;
  const fd = ind.final_demand_aud_m as unknown as Record<string, number>;
  const out = OUTPUT[i]!;
  const intermediate = ind.total_intermediate_use_aud_m;
  const parts = FINAL_DEMAND_META.map((m) => ({ label: m.label, abs_code: m.abs_code, value_aud_m: aud(fd[m.key] ?? 0), share_of_output_pct: coef(((fd[m.key] ?? 0) / out) * 100) }))
    .filter((p) => p.value_aud_m > 0).sort((a, b) => b.value_aud_m - a.value_aud_m);
  return { other_industries_aud_m: aud(intermediate), other_industries_share_pct: coef((intermediate / out) * 100), final: parts };
}

const METHOD_CHAINS = `ABS Australian National Accounts: Input-Output Tables, 2023-24 (cat. 5209.0.55.001): direct requirements A = Table 6 / 100 (dollars of the supplying industry's output bought per dollar of the buying industry's output) and total requirements L = Table 7 / 100 (the Leontief inverse, every chain of any length). A chain s -> k -> t has strength A[s][k] x A[k][t]; the chains exactly n steps long add up to (A^n)[s][t], and all of them add up to L[s][t]. "Through other industries" = L - A. An industry is marked hidden when more than half of the dependence runs through other industries rather than direct purchases. Orders are walked until the remaining orders together add under ${trim(STOP_SHARE * 100, 1)}% of the total; totals always use Table 7, so nothing beyond the stopping point is dropped from them.`;

const CHAIN_LIMITATIONS = [
  'Industry averages: a dependence is the whole IOIG industry\'s average 2023-24 purchasing pattern, not the purchases of any one business. A business can depend on suppliers its industry average does not, and not on ones it does.',
  'National: the tables have no state or regional detail, so a dependence is the same in every state.',
  'A dependence is exposure, not a prediction: it says how much of one industry\'s output is embodied in another\'s, not that a disruption will pass along the chain. Stocks, substitutes, contracts and imports can stop it.',
  'Imports are outside the chains (direct allocation of imports): a dependence on an imported input appears only through the Australian industries that handle it.',
];

// ---------------------------------------------------------------------------
// /intel/io/chain
// ---------------------------------------------------------------------------
export function ioChain(input: unknown) {
  const obj = asObject(input);
  const raw = textField(obj, ['industry', 'q', 'query', 'code']);
  if (!raw) throw new LiveInputError('industry is required: an IOIG code such as 4601, an industry name, or an everyday name such as "trucking"');
  const limit = Math.min(Math.max(Math.trunc(numberField(obj, ['limit'], 'limit').value ?? 10), 1), 25);
  const { index: j, match, matches } = resolveOne(raw);
  const up = walkOrders(j, 'up');
  const down = walkOrders(j, 'down');
  const upstream = upstreamOf(j, limit);
  const downstream = downstreamOf(j, limit);
  const hiddenUp = upstream.filter((u) => u.hidden);
  const hiddenDown = downstream.filter((d) => d.hidden);
  const buyers = finalBuyers(j);
  const answer =
    `Each A$1 of ${name(j)} (IOIG ${code(j)}) output needs A$${fmt(up.total, 3)} of output from Australian industries upstream, across ${up.stopped_at} orders of suppliers before further orders add under ${trim(STOP_SHARE * 100, 1)}% (order 1, direct purchases: ${trim(up.steps[0]?.share_of_total_pct ?? 0, 1)}%; order 2: ${trim(up.steps[1]?.share_of_total_pct ?? 0, 1)}%; order 3 and beyond: ${trim(Math.max(0, 100 - (up.steps[0]?.share_of_total_pct ?? 0) - (up.steps[1]?.share_of_total_pct ?? 0)), 1)}%). `
    + `It also imports ${cents(importsPerDollar(j))} per dollar directly, outside these chains. `
    + `The largest upstream dependence is ${upstream[0] ? `${upstream[0].name} (${trim(upstream[0].total_cents_per_dollar, 2)} cents per dollar, ${trim(upstream[0].indirect_share_pct, 0)}% of it through other industries)` : 'none'}. `
    + (hiddenUp.length ? `${hiddenUp.length} of the top ${upstream.length} upstream dependencies are mostly indirect, bought through other industries rather than directly: ${hiddenUp.slice(0, 3).map((h) => h.name).join('; ')}. ` : '')
    + `Downstream, ${trim(buyers.other_industries_share_pct, 1)}% of its output goes to other industries and the rest to final buyers (largest: ${buyers.final[0] ? `${buyers.final[0].label.toLowerCase()}, ${trim(buyers.final[0].share_of_output_pct, 1)}%` : 'none'}). `
    + `The industry that relies on it most, counting every chain, is ${downstream[0] ? `${downstream[0].name} (${trim(downstream[0].total_cents_per_dollar, 2)} cents of ${name(j)} output per dollar of its own)` : 'none'}.`
    + (hiddenDown.length ? ` ${hiddenDown.length} of the top ${downstream.length} downstream dependents rely on it mostly through other industries.` : '');
  return {
    answer,
    brief: makeBrief(`${code(j)} ${name(j)}: ${up.stopped_at} supplier orders, top ${upstream[0]?.name ?? '-'}`),
    query: raw,
    matched: matchView(match),
    matches: matches.slice(0, 10).map((m) => ({ code: m.code, name: m.name, match: m.match, via: m.via })),
    industry: { ...ref(j), total_output_aud_m: aud(OUTPUT[j]!) },
    imported_inputs: { cents_per_dollar: round(importsPerDollar(j) * 100, 4), note: importNote(j) },
    upstream: { per_dollar_total: sig(up.total, 6), orders: up.steps.slice(0, up.stopped_at), stopping_rule: up.reason, top: upstream },
    downstream: { per_dollar_total: sig(down.total, 6), orders: down.steps.slice(0, down.stopped_at), stopping_rule: down.reason, top: downstream, buyers },
    method: METHOD_CHAINS,
    assumptions: ASSUMPTIONS.slice(0, 4),
    limitations: CHAIN_LIMITATIONS,
    status_of_numbers: {
      confirmed_from_abs: ['direct requirement coefficients (Table 6)', 'total requirement coefficients (Table 7)', 'intermediate flows and final demand (Table 5)'],
      derived_by_truvian_from_abs: ['order totals (A^n)', 'chain strengths (products of Table 6 coefficients)', 'indirect share and the hidden flag'],
      estimates_from_your_input: [],
      unknown: ['which firms are in each chain', 'stocks, substitutes and contracts that could stop a disruption', 'state and regional detail'],
    },
    sources: sourceEntries(['table5', 'table6', 'table7', 'concordance']),
    data: DATA_INFO,
    read_at: readAt(),
  };
}

// ---------------------------------------------------------------------------
// /intel/io/paths
// ---------------------------------------------------------------------------
export function ioPaths(input: unknown) {
  const obj = asObject(input);
  const fromRaw = textField(obj, ['from', 'source', 'disrupted', 'industry']);
  const toRaw = textField(obj, ['to', 'target', 'reaches', 'you']);
  if (!fromRaw) throw new LiveInputError('from is required: the industry where the disruption starts (IOIG code, name or everyday name)');
  if (!toRaw) throw new LiveInputError('to is required: the industry to trace the consequences to (IOIG code, name or everyday name)');
  const limit = Math.min(Math.max(Math.trunc(numberField(obj, ['limit'], 'limit').value ?? 8), 1), 20);
  const loss = numberField(obj, ['loss_aud_m', 'loss'], 'loss_aud_m');
  if (loss.given && !(loss.value! > 0)) throw new LiveInputError('loss_aud_m must be greater than 0 (AUD million of lost output at the starting industry)');
  const f = resolveOne(fromRaw);
  const t = resolveOne(toRaw);
  const s = f.index; const d = t.index;
  if (s === d) throw new LiveInputError(`from and to are the same industry (${code(s)} ${name(s)}); use /intel/io/chain for one industry`);
  const total = L[s]![d]!; const direct = A[s]![d]!;
  // order decomposition for this pair: (A^n)[s][d]
  let v: number[] = ALL.map((x) => (x === d ? 1 : 0));
  const orders: OrderStep[] = [];
  let cum = 0; let stopped = MAX_ORDER; let reason = `stopped at the guard of ${MAX_ORDER} orders`;
  for (let k = 1; k <= MAX_ORDER; k++) {
    const next = new Array<number>(N).fill(0);
    for (let i = 0; i < N; i++) { let x = 0; const row = A[i]!; for (let m = 0; m < N; m++) x += row[m]! * v[m]!; next[i] = x; }
    v = next;
    const amt = v[s]!;
    cum += amt;
    orders.push({ order: k, amount: sig(amt, 6), share_of_total_pct: total > 0 ? coef((amt / total) * 100) : 0, cumulative_pct: total > 0 ? coef((cum / total) * 100) : 0 });
    if (total > 0 && (total - cum) / total < STOP_SHARE) { stopped = k; reason = `stopped after order ${k}: longer chains together add ${trim(Math.max(0, total - cum) / total * 100, 2)}% of the total, under the ${trim(STOP_SHARE * 100, 1)}% stopping rule`; break; }
  }
  const ch = strongestChains(s, d, limit);
  const reverse = L[d]![s]!;
  const firstMeaningful = orders.findIndex((o) => o.share_of_total_pct >= 10);
  const answer =
    `Each A$1 of ${name(d)} (IOIG ${code(d)}) output embodies ${cents(total)} of ${name(s)} (IOIG ${code(s)}) output: ${cents(direct)} bought directly and ${cents(total - direct)} through other industries (${trim(total > 0 ? ((total - direct) / total) * 100 : 0, 1)}% of the link is indirect). `
    + (direct === 0 ? `${name(d)} buys nothing directly from ${name(s)}; the whole link runs through other industries. ` : '')
    + `${ch.chains.length ? `The strongest chain is ${ch.chains[0]!.text}` : 'No single chain stands out'}${ch.chains.length > 1 ? `; the ${ch.chains.length} chains listed carry ${trim(ch.listed_share_pct, 1)}% of the link` : ''}. `
    + `By chain length: ${orders.slice(0, Math.min(stopped, 4)).map((o) => `${o.order} step${o.order === 1 ? '' : 's'} ${trim(o.share_of_total_pct, 1)}%`).join(', ')}${stopped > 4 ? ` and ${stopped - 4} more orders before the stopping rule` : ''}${firstMeaningful > 0 ? `; most of the link arrives only at ${firstMeaningful + 1} steps or more` : ''}. `
    + (loss.given ? `A loss of A$${fmt(loss.value!, 2)} million of ${name(d)} sales would cut ${name(s)} output by about A$${fmt(loss.value! * total, 2)} million (demand side, all chains). ` : '')
    + `Read both ways: if ${name(d)} sells less, ${name(s)} sells about ${cents(total)} less per dollar; if ${name(s)} cannot supply and nothing substitutes, that is the share of ${name(d)}'s inputs, per dollar of output, that embodies it. The reverse link is ${cents(reverse)}.`;
  return {
    answer,
    brief: makeBrief(`${code(s)} -> ${code(d)}: ${trim(total * 100, 2)} cents per $1, ${trim(total > 0 ? ((total - direct) / total) * 100 : 0, 0)}% indirect`),
    from: { query: fromRaw, matched: matchView(f.match) },
    to: { query: toRaw, matched: matchView(t.match) },
    link: {
      total_cents_per_dollar: round(total * 100, 4), direct_cents_per_dollar: round(direct * 100, 4),
      through_other_industries_cents: round((total - direct) * 100, 4), indirect_share_pct: total > 0 ? coef(((total - direct) / total) * 100) : 0,
      reverse_total_cents_per_dollar: round(reverse * 100, 4),
    },
    by_chain_length: { orders: orders.slice(0, stopped), stopping_rule: reason },
    strongest_chains: { chains: ch.chains, listed_share_of_link_pct: ch.listed_share_pct, not_listed_below_strength: ch.floor, note: `Chains are listed one by one down to ${trim(PATH_FLOOR_SHARE * 100, 1)}% of the link and up to ${MAX_PATH_LEN} steps; chains that pass through the same industry twice are counted in the totals and order sums but not listed.` },
    ...(loss.given ? { loss_example: { loss_aud_m: aud(loss.value!), effect_on_from_industry_aud_m: aud(loss.value! * total), basis: `loss x Table 7 coefficient ${coef(total * 100)} / 100 (demand side: lost sales of ${name(d)} pass upstream)` } } : {}),
    method: METHOD_CHAINS,
    assumptions: ASSUMPTIONS.slice(0, 5),
    limitations: CHAIN_LIMITATIONS,
    sources: sourceEntries(['table6', 'table7', 'concordance']),
    data: DATA_INFO,
    read_at: readAt(),
  };
}

// ---------------------------------------------------------------------------
// /intel/io/spillover: one provider in an industry stops; its customers move work to the rest
// ---------------------------------------------------------------------------
type CaseName = 'best' | 'baseline' | 'worst';
interface SpillParams { share: number; recapture: number; spare: number; days: number }
export const DEFAULT_SPILLOVER: Record<CaseName, SpillParams> = {
  best: { share: 0.1, recapture: 0.8, spare: 0.15, days: 2 },
  baseline: { share: 0.3, recapture: 0.7, spare: 0.1, days: 5 },
  worst: { share: 0.5, recapture: 0.6, spare: 0.05, days: 14 },
};
const SPILL_KEYS: Array<keyof SpillParams> = ['share', 'recapture', 'spare', 'days'];

function spillCase(j: number, p: SpillParams) {
  if (!(p.share > 0) || p.share >= 1) throw new LiveInputError('share must be greater than 0 and less than 1: the provider\'s share of the industry\'s work');
  if (p.recapture < 0 || p.recapture > 1) throw new LiveInputError('recapture must be between 0 and 1: the share of the provider\'s work its customers move to other providers');
  if (p.spare < 0 || p.spare > 1) throw new LiveInputError('spare must be between 0 and 1: the other providers\' spare capacity as a share of their normal work');
  if (!(p.days > 0) || p.days > 365) throw new LiveInputError('days must be greater than 0 and at most 365');
  const extra = (p.share * p.recapture) / (1 - p.share); // rise in the other providers' work
  const excess = Math.max(0, extra - p.spare); // beyond their spare capacity, per day, as a share of their normal work
  const backlogDays = excess * p.days; // days of their normal work left undone at the end of the outage
  const clearDays = p.spare > 0 ? backlogDays / p.spare : null;
  const servedShare = extra > 0 ? Math.min(1, p.spare / extra) : 1; // share of shifted work they can take on time
  const lostOutput = OUTPUT[j]! * p.share * (p.days / 365) * (1 - p.recapture);
  const imp = computeImpact(j, lostOutput, 0);
  return {
    parameters: p,
    other_providers_extra_work_pct: coef(extra * 100),
    over_capacity: extra > p.spare,
    excess_beyond_spare_pct_per_day: coef(excess * 100),
    shifted_work_served_on_time_pct: coef(servedShare * 100),
    backlog_days_of_normal_work: round(backlogDays, 2),
    days_to_clear_backlog: clearDays === null ? null : round(clearDays, 1),
    work_not_moved_aud_m: aud(lostOutput),
    upstream_effect_of_work_not_moved_aud_m: aud(imp.totalEffect),
    arithmetic: `extra work at other providers = share x recapture / (1 - share) = ${trim(p.share, 3)} x ${trim(p.recapture, 3)} / ${trim(1 - p.share, 3)} = ${pct(extra, 1)}; `
      + (extra > p.spare
        ? `beyond spare capacity ${pct(p.spare, 1)}: ${pct(excess, 1)} of their normal daily work goes undone each day, ${trim(backlogDays, 2)} day${backlogDays === 1 ? "" : "s"} of it after ${trim(p.days, 1)} days${clearDays !== null ? `, cleared in about ${trim(clearDays, 1)} days at spare capacity once the provider is back` : ''}`
        : `within spare capacity ${pct(p.spare, 1)}, so no backlog`)
      + `; work not moved = output A$${fmt(OUTPUT[j]!, 2)}m x ${trim(p.share, 3)} x ${trim(p.days, 1)}/365 x ${trim(1 - p.recapture, 3)} = A$${fmt(lostOutput, 2)}m`,
  };
}

export function ioSpillover(input: unknown) {
  const obj = asObject(input);
  const raw = textField(obj, ['industry', 'q', 'query', 'code', 'provider_industry']);
  if (!raw) throw new LiveInputError('industry is required: the industry of the provider that is down, e.g. "courier", "australia post", "web hosting", "trucking"');
  const { index: j, match } = resolveOne(raw);
  const top: Partial<SpillParams> = {};
  for (const k of SPILL_KEYS) { const r = numberField(obj, [k], k); if (r.given) top[k] = r.value!; }
  const cases = (['best', 'baseline', 'worst'] as CaseName[]).map((c) => {
    const base = { ...DEFAULT_SPILLOVER[c] };
    const given = obj[c];
    let source: 'default' | 'caller' = 'default';
    if (given && typeof given === 'object' && !Array.isArray(given)) {
      for (const k of Object.keys(given)) if (!SPILL_KEYS.includes(k as keyof SpillParams)) throw new LiveInputError(`${c} has an unknown field "${k.slice(0, 30)}"; accepted fields are share, recapture, spare, days`);
      for (const k of SPILL_KEYS) { const r = numberField(given as Record<string, unknown>, [k], `${c}.${k}`); if (r.given) { base[k] = r.value!; source = 'caller'; } }
    }
    if (c === 'baseline') for (const k of SPILL_KEYS) if (top[k] !== undefined) { base[k] = top[k]!; source = 'caller'; }
    return { case: c, label: c === 'best' ? 'Best case' : c === 'baseline' ? 'Baseline' : 'Worst case', parameters_source: source, ...spillCase(j, base) };
  });
  // who relies most on this industry's services, per dollar of their own output (direct), and how much they buy
  const reliant = ALL.filter((x) => x !== j && A[j]![x]! > 0).sort((a, b) => A[j]![b]! - A[j]![a]! || a - b).slice(0, 10)
    .map((x, n) => ({ rank: n + 1, ...ref(x), spends_cents_per_dollar: round(A[j]![x]! * 100, 4), bought_aud_m: aud(FLOW[j]![x]!) }));
  const biggest = ALL.filter((x) => x !== j).sort((a, b) => FLOW[j]![b]! - FLOW[j]![a]! || a - b).slice(0, 5)
    .map((x, n) => ({ rank: n + 1, ...ref(x), bought_aud_m: aud(FLOW[j]![x]!), share_of_industry_output_pct: coef((FLOW[j]![x]! / OUTPUT[j]!) * 100) }));
  const hh = (INDUSTRIES[j]!.final_demand_aud_m as unknown as Record<string, number>).households_fce ?? 0;
  const b = cases[1]!;
  const answer =
    `When one provider in ${name(j)} (IOIG ${code(j)}) stops, its customers move work to the others. In the baseline case (the provider does ${pct(b.parameters.share, 0)} of the industry's work, ${pct(b.parameters.recapture, 0)} of its customers move, the others have ${pct(b.parameters.spare, 0)} spare capacity, ${trim(b.parameters.days, 1)} days), the other providers' work rises ${trim(b.other_providers_extra_work_pct, 1)}%. `
    + (b.over_capacity
      ? `That is beyond their spare capacity: about ${trim(b.shifted_work_served_on_time_pct, 0)}% of the moved work is served on time, and ${trim(b.backlog_days_of_normal_work, 2)} day${b.backlog_days_of_normal_work === 1 ? "" : "s"} of their normal work is left as backlog, taking about ${b.days_to_clear_backlog ?? '-'} days to clear. Customers who never used the provider that stopped still see these delays. `
      : 'That fits within their spare capacity, so customers of the other providers should see little delay. ')
    + `Work that does not move (A$${fmt(b.work_not_moved_aud_m, 2)} million) is lost output that passes upstream as A$${fmt(b.upstream_effect_of_work_not_moved_aud_m, 2)} million across Australian industries. `
    + `Best case: ${trim(cases[0]!.other_providers_extra_work_pct, 1)}% more work${cases[0]!.over_capacity ? ', over capacity' : ', within capacity'}; worst case: ${trim(cases[2]!.other_providers_extra_work_pct, 1)}%${cases[2]!.over_capacity ? `, ${trim(cases[2]!.backlog_days_of_normal_work, 2)} days of backlog` : ', within capacity'}. `
    + `The industries that spend most on ${name(j)} per dollar of their own output are ${reliant.slice(0, 3).map((r) => `${r.name} (${trim(r.spends_cents_per_dollar, 2)} cents)`).join(', ')}; households buy A$${fmt(hh, 0)} million a year directly. `
    + `The shares, spare capacity and days are illustrative assumptions you can change, not market data.`;
  return {
    answer,
    brief: makeBrief(`${code(j)} outage: rivals +${trim(b.other_providers_extra_work_pct, 1)}% work (baseline)${b.over_capacity ? ', over capacity' : ''}`),
    query: raw,
    matched: matchView(match),
    cases,
    who_feels_it: { most_reliant_per_dollar: reliant, biggest_buyers: biggest, households_buy_directly_aud_m: aud(hh) },
    default_parameters: {
      values: DEFAULT_SPILLOVER,
      note: 'Illustrative assumptions, not market data: share = the stopped provider\'s share of the industry\'s work; recapture = the share of its work customers move to other providers (the rest waits or is lost); spare = the other providers\' spare capacity as a share of their normal work; days = how long the outage lasts. Override any case with best / baseline / worst objects, or top-level share, recapture, spare and days for the baseline.',
    },
    method: `Capacity arithmetic on the stated assumptions: extra work at other providers = share x recapture / (1 - share), as a share of their normal work; the part above spare capacity goes undone each day and accumulates as backlog (excess x days, in days of their normal work), cleared at the spare-capacity rate after the outage. Work not moved = Table 5 output x share x days / 365 x (1 - recapture), passed upstream with Table 7 (the same calculation as /intel/io/impact). Who feels it: Table 6 direct requirements of every industry for this industry's output, and Table 5 flows.`,
    assumptions: [
      'The other providers are taken as one pool with the same spare capacity; real firms differ.',
      'Moved work arrives evenly over the outage, and nothing is moved back when the provider returns.',
      'Prices are fixed: the model shows capacity pressure, not price rises. Surcharges or higher costs are possible but not quantified here.',
      ...ASSUMPTIONS.slice(0, 2),
    ],
    limitations: [
      'No firm-level data: the tables have no market shares or capacity for individual providers; those are your inputs or the illustrative defaults.',
      ...CHAIN_LIMITATIONS.slice(0, 2),
    ],
    status_of_numbers: {
      confirmed_from_abs: ['industry output and flows (Table 5)', 'direct requirements (Table 6)', 'total requirements (Table 7)'],
      derived_by_truvian_from_abs: ['upstream effect of work not moved'],
      estimates_from_your_input: ['extra work at other providers', 'backlog and days to clear', 'work not moved'],
      unknown: ['the real market share and spare capacity of each provider', 'prices and surcharges', 'how many customers wait instead of moving'],
    },
    sources: sourceEntries(['table5', 'table6', 'table7', 'concordance']),
    data: DATA_INFO,
    read_at: readAt(),
  };
}

// ---------------------------------------------------------------------------
// /intel/io/situation: a person's own words -> what they rely on, both directions
// ---------------------------------------------------------------------------
const STATES: Array<{ key: string; name: string; words: RegExp }> = [
  { key: 'NSW', name: 'New South Wales', words: /\b(new south wales|nsw|sydney|newcastle|wollongong|central coast|blue mountains|hunter valley|wagga wagga|dubbo|albury|tamworth|bathurst|coffs harbour|byron bay|port macquarie|penrith|parramatta|liverpool|lismore|broken hill|griffith)\b/i },
  { key: 'VIC', name: 'Victoria', words: /\b(victoria|vic|melbourne|geelong|ballarat|bendigo|shepparton|mildura|gippsland|mornington|warrnambool)\b/i },
  { key: 'QLD', name: 'Queensland', words: /\b(queensland|qld|brisbane|gold coast|sunshine coast|townsville|cairns|toowoomba|rockhampton|mackay|bundaberg)\b/i },
  { key: 'WA', name: 'Western Australia', words: /\b(western australia|wa|perth|fremantle|bunbury|geraldton|kalgoorlie|albany|broome|margaret river|pilbara|esperance|port hedland|karratha|mandurah)\b/i },
  { key: 'SA', name: 'South Australia', words: /\b(south australia|sa|adelaide|mount gambier|whyalla|port augusta|port lincoln|port pirie|kangaroo island|barossa|riverland|mclaren vale|clare valley)\b/i },
  { key: 'TAS', name: 'Tasmania', words: /\b(tasmania|tas|hobart|launceston|devonport|burnie)\b/i },
  { key: 'NT', name: 'Northern Territory', words: /\b(northern territory|nt|darwin|alice springs|katherine)\b/i },
  { key: 'ACT', name: 'Australian Capital Territory', words: /\b(australian capital territory|act|canberra)\b/i },
];

/** Countries are destinations or origins, never activities ("export wine to China" is not porcelain). */
const COUNTRIES = /\b(china|japan|korea|india|indonesia|singapore|malaysia|thailand|vietnam|philippines|new zealand|usa|america|united states|canada|uk|england|britain|europe|germany|france|italy|spain|dubai|uae|middle east|asia|overseas|abroad)\b/gi;

const USE_CUES = /\b(use|uses|using|used|through|via|with|on|by|hosted|host|hosts|rely|relies|relying|depend|depends|ship|ships|shipping|send|sends|sending|deliver|delivers|delivering|deliveries|pay|pays|paid|buy from|bought from)\b/i;
const SELL_CUES = /\b(sell|sells|selling|sold|retail|stand|stall|shop|store)\b/i;
const STOP = new Set(['i', 'im', "i'm", 'we', 'our', 'my', 'a', 'an', 'the', 'and', 'or', 'at', 'in', 'on', 'for', 'to', 'of', 'from', 'between', 'is', 'am', 'are', 'be', 'it', 'its', 'that', 'this', 'as', 'me', 'us', 'run', 'own', 'small', 'little', 'local', 'business', 'company', 'operating', 'operate', 'work', 'job']);

/** Verbs of buying: what follows them, up to the next verb of the person's own work, is bought in. */
const BUY_VERBS = /^(buy|buys|buying|bought|purchase|purchases|purchasing|purchased|order|orders|ordering|ordered|source|sources|sourcing|sourced)$/;
/** Verbs of the person's own work, which end a run of bought things ("buy flour and bake bread"). */
const OWN_VERBS = /^(sell|sells|selling|sold|make|makes|making|made|grow|grows|growing|grew|bake|bakes|baking|brew|brews|cook|cooks|build|builds|install|installs|repair|repairs|fix|fixes|run|runs|drive|drives|deliver|delivers|supply|supplies|provide|provides|offer|offers|manufacture|manufactures|produce|produces|farm|farms|raise|raises|export|exports|import|imports|resell|resells)$/;

/**
 * A phrase is a service you use when one of the two words before it is "use", "via", "on", "by" and so on,
 * or when the nearest earlier verb in its sentence is one of buying ("buy pipes and fittings from a
 * wholesaler": pipes, fittings and the wholesaler are all bought in).
 */
function roleOf(words: string[], s: number): 'what_you_do' | 'what_you_use' {
  const prev = words.slice(Math.max(0, s - 2), s).join(' ');
  if (USE_CUES.test(prev) && !SELL_CUES.test(words[s - 1] ?? '')) return 'what_you_use';
  for (let k = s - 1; k >= Math.max(0, s - 8); k--) {
    const w = words[k]!;
    if (OWN_VERBS.test(w)) return 'what_you_do';
    if (BUY_VERBS.test(w)) return 'what_you_use';
  }
  return 'what_you_do';
}

interface Understood { phrase: string; role: 'what_you_do' | 'what_you_use' | 'what_you_sell'; index: number; match: IoIndustryMatch; hit?: ActivityHit }

function understand(text: string): { found: Understood[]; unmatched: string[] } {
  // Sentences split on punctuation only, so names such as "fish and chip shop" stay whole.
  const sentences = text.toLowerCase().replace(/[’']/g, "'").split(/[.;!?\n,]+/).map((c) => c.trim()).filter(Boolean);
  const found: Understood[] = [];
  const unmatched: string[] = [];
  for (const raw of sentences) {
    // place names are read for location only, never as activities ("Gold Coast", "Port Lincoln")
    let sentence = raw;
    for (const st of STATES) sentence = sentence.replace(new RegExp(st.words.source, 'gi'), ' ');
    sentence = sentence.replace(COUNTRIES, ' ');
    const words = sentence.replace(/[^a-z0-9' -]/g, ' ').split(/[\s-]+/).filter(Boolean);
    const taken = new Array<boolean>(words.length).fill(false);
    // longest phrases first, so "roadside stand" wins over "stand"
    for (let n = Math.min(5, words.length); n >= 1; n--) {
      for (let s = 0; s + n <= words.length; s++) {
        if (taken.slice(s, s + n).some(Boolean)) continue;
        const gram = words.slice(s, s + n);
        if (n === 1 && (STOP.has(gram[0]!) || gram[0]!.length < 3)) continue;
        if (STOP.has(gram[0]!) || STOP.has(gram[gram.length - 1]!)) continue;
        const phrase = gram.join(' ');
        let ms: IoIndustryMatch[];
        try { ms = matchIndustries(phrase); } catch { continue; }
        const top = ms[0];
        if (!top || top.score < 85 || !(top.match === 'alias' || top.match === 'name' || top.match === 'anzsic_class')) continue;
        const role = roleOf(words, s);
        for (let k = s; k < s + n; k++) taken[k] = true;
        found.push({ phrase, role, index: top.index, match: top });
      }
    }
    // Second pass: words no alias covers, read against the ABS published primary activities
    for (let n = 2; n >= 1; n--) {
      for (let s = 0; s + n <= words.length; s++) {
        if (taken.slice(s, s + n).some(Boolean)) continue;
        const gram = words.slice(s, s + n);
        if (gram.some((w) => STOP.has(w)) || STATES.some((st) => st.words.test(gram.join(' ')))) continue;
        const context = [...words.slice(Math.max(0, s - 4), s), ...words.slice(s + n, s + n + 4)].join(' ');
        const role = roleOf(words, s);
        const hit = matchActivity(gram.join(' '), context, words.filter((w, k) => k < s || k >= s + n), role === 'what_you_use');
        if (!hit) continue;
        const index = CODE_INDEX.get(hit.ioig);
        if (index === undefined) continue;
        for (let k = s; k < s + n; k++) taken[k] = true;
        const match: IoIndustryMatch = { index, code: code(index), name: name(index), score: 80, match: 'anzsic_activity', via: `${hit.class_code} ${hit.class_title}: "${hit.activity}"`, anzsic_class: { code: hit.class_code, name: hit.class_title } };
        found.push({ phrase: gram.join(' '), role, index, match, hit });
      }
    }
    // report parts with nothing matched, split on "and" / "but" only for this report
    let part: string[] = []; let partTaken = false;
    const flush = (): void => {
      const t = part.filter((w) => !STOP.has(w) && !isVagueWord(w)).join(' ');
      if (part.length && !partTaken && t && !STATES.some((st) => st.words.test(part.join(' ')))) unmatched.push(part.join(' ').slice(0, 80));
      part = []; partTaken = false;
    };
    words.forEach((w, k) => {
      if ((w === 'and' || w === 'but' || w === 'also') && !taken[k]) { flush(); return; }
      part.push(w); if (taken[k]) partTaken = true;
    });
    flush();
  }
  // one entry per industry and role, first mention kept
  const seen = new Set<string>();
  return { found: found.filter((f) => { const k = `${f.index}:${f.role}`; if (seen.has(k)) return false; seen.add(k); return true; }), unmatched };
}

export function ioSituation(input: unknown) {
  const obj = asObject(input);
  const text = textField(obj, ['text', 'q', 'query', 'situation', 'description']);
  if (!text) throw new LiveInputError('text is required: describe what you do in your own words, e.g. "I sell strawberries at a roadside stand in Western Australia"');
  if (text.length > 600) throw new LiveInputError('text may be at most 600 characters');
  const { found, unmatched } = understand(text);
  const states = STATES.filter((s) => s.words.test(text));
  const questions: Array<{ id: string; question: string; options: string[]; why: string }> = [];

  // Answers to earlier follow-up questions, passed back by the caller
  const grows = textField(obj, ['grow_or_sell', 'grows']);
  let does = found.filter((f) => f.role === 'what_you_do');
  // a bought-in phrase that names the person's own industry ("a plumbing supply store" for a plumber)
  // describes the seller, not a separate input
  const uses = found.filter((f) => f.role === 'what_you_use' && !found.some((d) => d.role === 'what_you_do' && d.index === f.index));
  const isFarm = (i: number) => code(i).startsWith('01') || code(i).startsWith('02') || code(i).startsWith('03');
  const sells = /\b(sell|sells|selling|sold|stand|stall|shop|market)\b/i.test(text);
  const TRADE = new Set(['3901', '3301']);
  if (does.some((d) => isFarm(d.index)) && sells) {
    if (grows && /buy|resell|sell only|retail/i.test(grows) && !/both/i.test(grows)) {
      // they resell: the farm product is what they sell, sourced upstream, and their own work is retailing
      does = does.map((d) => (isFarm(d.index) ? { ...d, role: 'what_you_sell' as const } : d));
      if (!does.some((d) => TRADE.has(code(d.index)))) {
        const retail = matchIndustries('fruit shop')[0]!;
        does.push({ phrase: 'selling produce you buy in', role: 'what_you_do', index: retail.index, match: retail });
      }
    } else if (!grows) {
      questions.push({ id: 'grow_or_sell', question: 'Do you grow what you sell, or buy it in to sell?', options: ['I grow it', 'I buy it in to sell', 'Both'], why: 'Growing and selling depend on different suppliers: a grower relies on fertiliser, water, machinery and farm services; a seller relies on growers, packaging and transport.' });
    }
  }
  // In the ABS tables retail and wholesale trade are margins: the goods resold are not their inputs.
  // When someone trades a product they named, that product's own industry is traced as what they sell.
  if (does.some((d) => TRADE.has(code(d.index)))) {
    does = does.map((d) => (!TRADE.has(code(d.index)) && d.role === 'what_you_do' && !(grows && /grow|both/i.test(grows)) && (isFarm(d.index) || code(d.index) < '2500') ? { ...d, role: 'what_you_sell' as const } : d));
  }
  const kindAnswer = textField(obj, ['activity_kind', 'kind']);
  for (const f of found) {
    const h = f.hit;
    if (!h || h.decided || !h.alternatives.length || f.role !== 'what_you_do') continue;
    const wanted = kindAnswer ? (Object.keys(KIND_WORDS) as ActivityKind[]).find((k) => new RegExp(k === 'retail' ? 'sell|retail|shop' : k === 'grow' ? 'grow|farm' : k === 'make' ? 'make|manufactur|process' : k === 'wholesale' ? 'import|wholesal|distribut' : 'service|provide', 'i').test(kindAnswer)) : undefined;
    const alt = wanted ? h.alternatives.find((a) => a.kind === wanted) : undefined;
    if (alt) {
      const idx = CODE_INDEX.get(alt.ioig);
      if (idx !== undefined) {
        const at = does.findIndex((d) => d === f);
        const m: IoIndustryMatch = { index: idx, code: code(idx), name: name(idx), score: 80, match: 'anzsic_activity', via: `${alt.class_code} ${alt.class_title}: "${alt.activity}"`, anzsic_class: { code: alt.class_code, name: alt.class_title } };
        if (at >= 0) does[at] = { ...f, index: idx, match: m };
      }
      continue;
    }
    if (wanted === h.kind) continue;
    questions.push({
      id: 'activity_kind',
      question: `Do you ${[h.kind, ...h.alternatives.map((a) => a.kind)].map((k) => KIND_WORDS[k]).join(', or ')} "${h.word}"?`,
      options: [h.kind, ...h.alternatives.map((a) => a.kind)].map((k) => KIND_WORDS[k]),
      why: `The ABS classes "${[h.class_title, ...h.alternatives.map((a) => a.class_title)].join('", "')}" all mention ${h.word}; each has different suppliers. We used "${h.class_title}" for now.`,
    });
    break;
  }
  const unsure = does.filter((d) => d.hit && d.hit.confidence === 'low');
  if (unsure.length) {
    const u = unsure[0]!;
    questions.push({ id: 'confirm', question: `Did we read "${u.phrase}" right, as ${u.hit!.class_title.toLowerCase()}?`, options: ['Yes', 'No, something else'], why: `"${u.phrase}" only appears inside the ABS activity "${u.hit!.activity}", so this reading is less certain. If it is wrong, describe that part in other words.` });
  }
  if (!does.length) {
    questions.push({ id: 'activity', question: 'What do you sell or do for work?', options: ['I grow fruit or vegetables', 'I run a shop or online store', 'I drive trucks or deliver goods', 'I run a cafe or restaurant'], why: 'Cascade needs your activity to find what it depends on.' });
  }
  if (!states.length) {
    questions.push({ id: 'state', question: 'Which state or territory do you work in?', options: STATES.map((s) => s.name), why: 'Local outages (power, roads, weather) depend on where you are. The dependency figures below are national.' });
  }
  if (unmatched.length && does.length) {
    questions.push({ id: 'unmatched', question: `What do you mean by "${unmatched[0]}"? Is it something you sell, a service you use, or a place?`, options: ['Something I sell', 'A service I use', 'A place'], why: 'Part of your description did not match any Australian industry.' });
  }

  const activities = does.map((d) => {
    const j = d.index;
    const up = upstreamOf(j, 8);
    const down = downstreamOf(j, 5);
    const walk = walkOrders(j, 'up');
    const sold = d.role === 'what_you_sell';
    return {
      you_said: d.phrase,
      kind: sold ? 'what_you_sell' : 'your_work',
      kind_note: sold
        ? `What you sell comes from ${name(j)}. In the ABS tables a shop's output is its margin, so the goods it resells are not counted as its inputs; this traces the goods' own supply chain instead.`
        : TRADE.has(code(j)) ? `${name(j)} is measured as a margin in the ABS tables: these are the inputs of running the shop (premises, staff services, transport, finance), not the goods resold.` : null,
      industry: { ...ref(j), match: matchView(d.match) },
      what_you_rely_on: {
        per_dollar_total: sig(walk.total, 6),
        orders: walk.steps.slice(0, walk.stopped_at),
        stopping_rule: walk.reason,
        top: up,
        you_might_not_know: up.filter((u) => u.hidden).map((u) => `${u.name}: ${trim(u.total_cents_per_dollar, 2)} cents per dollar, ${trim(u.indirect_share_pct, 0)}% of it through other industries (${u.strongest_chain ?? 'many small chains'})`),
      },
      who_relies_on_you: { buyers: finalBuyers(j), industries: down },
      imported_inputs: { cents_per_dollar: round(importsPerDollar(j) * 100, 4), note: importNote(j) },
    };
  });
  const services = uses.map((u) => {
    const svc = u.index;
    const per = does.filter((d) => d.role === 'what_you_do').map((d) => ({ for: name(d.index), direct_cents_per_dollar: round(A[svc]![d.index]! * 100, 4), total_cents_per_dollar: round(L[svc]![d.index]! * 100, 4) }));
    const rivals = ALL.filter((x) => x !== svc).sort((a, b) => FLOW[svc]![b]! - FLOW[svc]![a]! || a - b).slice(0, 5).map((x) => ({ ...ref(x), bought_aud_m: aud(FLOW[svc]![x]!) }));
    return {
      you_said: u.phrase,
      industry: { ...ref(svc), match: matchView(u.match) },
      what_businesses_like_yours_spend: per,
      also_relied_on_by: rivals,
      if_a_provider_in_it_stops: `Other providers in ${name(svc)} take on the moved work and can run short of capacity, so you can be affected even if your own provider is not the one that stopped. Ask /intel/io/spillover with industry=${code(svc)} for the capacity arithmetic.`,
    };
  });
  // things to watch: the strongest dependencies across activities plus services used
  const watch = new Map<string, { code: string; name: string; why: string; weight: number }>();
  for (const a of activities) for (const u of a.what_you_rely_on.top.slice(0, 5)) {
    const w = watch.get(u.code);
    if (!w || w.weight < u.total_cents_per_dollar) watch.set(u.code, { code: u.code, name: u.name, why: `${a.industry.name} relies on it for ${trim(u.total_cents_per_dollar, 2)} cents per dollar${u.hidden ? ', mostly indirectly' : ''}`, weight: u.total_cents_per_dollar });
  }
  for (const s of services) watch.set(s.industry.code, { code: s.industry.code, name: s.industry.name, why: `you named it (${s.you_said})`, weight: 1e9 });
  const watchlist = [...watch.values()].sort((x, y) => y.weight - x.weight || x.code.localeCompare(y.code)).slice(0, 8).map(({ weight: _w, ...rest }) => rest);

  const first = activities[0];
  const describe = (a: (typeof activities)[number]): string => {
    const top = a.what_you_rely_on.top[0];
    const hidden = a.what_you_rely_on.top.filter((u) => u.hidden).slice(0, 2);
    const lead = a.kind === 'what_you_sell'
      ? `What you sell comes from ${a.industry.name}, which needs ${cents(a.what_you_rely_on.per_dollar_total)} of other industries' output per dollar`
      : `Running ${a.industry.name} needs ${cents(a.what_you_rely_on.per_dollar_total)} of other industries' output per dollar`;
    return `${lead}, across ${a.what_you_rely_on.orders.length} orders of suppliers; the biggest is ${top?.name ?? '-'} (${trim(top?.total_cents_per_dollar ?? 0, 2)} cents)`
      + (hidden.length ? `, and you rely on ${hidden.map((h) => `${h.name} (${trim(h.indirect_share_pct, 0)}% indirect)`).join(' and ')} mostly through other businesses` : '')
      + (a.imported_inputs.cents_per_dollar >= 5 ? `; another ${trim(a.imported_inputs.cents_per_dollar, 1)} cents per dollar is imported directly, outside these chains` : '') + '. ';
  };
  const answer = first
    ? `We read your description as: ${activities.map((a) => `${a.industry.name} ("${a.you_said}"${a.kind === 'what_you_sell' ? ', what you sell' : ''})`).join('; ')}${services.length ? `, using ${services.map((s) => `${s.industry.name} ("${s.you_said}")`).join('; ')}` : ''}${states.length ? `, in ${states.map((s) => s.name).join(' and ')}` : ''}. `
      + activities.slice(0, 3).map(describe).join('')
      + services.slice(0, 2).map((sv) => `${sv.industry.name}: ${sv.what_businesses_like_yours_spend.map((x) => `${x.for} spends ${trim(x.direct_cents_per_dollar, 2)} cents per dollar on it directly`).join('; ')}; if one provider stops, the others can run short of capacity and you can be delayed even if yours did not stop. `).join('')
      + `${trim(100 - first.who_relies_on_you.buyers.other_industries_share_pct, 0)}% of ${first.industry.name}'s output goes to final buyers${first.who_relies_on_you.buyers.final[0] ? ` (mostly ${first.who_relies_on_you.buyers.final[0].label.toLowerCase()})` : ''} and ${trim(first.who_relies_on_you.buyers.other_industries_share_pct, 0)}% to other businesses. `
      + (questions.length ? `${questions.length} follow-up question${questions.length === 1 ? '' : 's'} would sharpen this. ` : '')
      + 'These are national industry averages from the ABS 2023-24 input-output tables, not facts about your own business.'
    : `We could not match your description to an Australian industry yet. ${questions[0]?.question ?? ''}`;

  return {
    answer,
    brief: makeBrief(first ? `${first.industry.code} ${first.industry.name}: top dependence ${first.what_you_rely_on.top[0]?.name ?? '-'}` : 'needs a follow-up answer'),
    text,
    understood: {
      activities: does.map((d) => ({ you_said: d.phrase, kind: d.role === 'what_you_sell' ? 'what_you_sell' : 'your_work', industry: ref(d.index), match: d.match.match, via: d.match.via, confidence: d.hit ? d.hit.confidence : 'high' })),
      services_you_use: uses.map((u) => ({ you_said: u.phrase, industry: ref(u.index), match: u.match.match, via: u.match.via })),
      location: states.length ? states.map((s) => ({ state: s.key, name: s.name, precision: 'state', note: 'Read from the place names in your text. The dependency figures are national; the state only matters for local events such as power, roads and weather.' })) : null,
      not_understood: unmatched,
      method: `Each phrase of up to five words is matched first against the 115 ABS IOIG industry names, the ANZSIC06 class names in the ABS concordance and Truvian's everyday names checked against it (/intel/io/industry); each remaining word is then matched against the ${ACTIVITY_COUNTS.activities} primary activities the ABS publishes for the ${ACTIVITY_COUNTS.classes} ANZSIC06 classes (for example "Avocado growing", "Vineyard operation"), with the words around it (grow, make, sell, import, repair) choosing between growing, making, selling and services, and a follow-up question when they do not. A phrase after words such as "use", "via" or "hosted on" is read as a service you use; anything else as what you do.`,
    },
    questions,
    activities,
    services_you_use: services,
    watchlist,
    method: METHOD_CHAINS,
    assumptions: ASSUMPTIONS.slice(0, 4),
    limitations: CHAIN_LIMITATIONS,
    status_of_numbers: {
      confirmed_from_abs: ['direct and total requirement coefficients (Tables 6 and 7)', 'flows and final demand (Table 5)', 'ANZSIC06 class to IOIG mapping'],
      derived_by_truvian_from_abs: ['orders of suppliers, chain strengths, the indirect share and the hidden flag'],
      estimates_from_your_input: ['which industries your words describe (a classification, shown with what each phrase matched)'],
      unknown: ['your own suppliers, customers and contracts', 'local conditions in your area', 'anything you did not mention'],
    },
    sources: sourceEntries(['table5', 'table6', 'table7', 'concordance']),
    data: DATA_INFO,
    read_at: readAt(),
  };
}
