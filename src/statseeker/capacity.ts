/**
 * Use case #43, network capacity and capital allocation, on the SIMULATED
 * Statseeker estate (the same stores, pharmacies, distribution centres and data
 * centre as #39-#44, see estate.ts).
 *
 * What it does, all pure (no network here):
 *  1. A SIMULATED 48-month history of busy-hour utilisation for every WAN,
 *     internet and optic link (Dec 2024 to Nov 2028). The first 24 months
 *     (Dec 2024 to Nov 2026) are "observed" and emitted as Statseeker cdt_port
 *     rows; the last 24 are the simulated future, hidden from every planner
 *     and used only to score the plans.
 *  2. Forecasters, backtested: fitted on Dec 2024 to May 2026 (18 months) and
 *     scored on the held-out Jun to Nov 2026 (6 months).
 *  3. Upgrade options per link with SIMULATED costs and lead times, a
 *     congestion cost model built on the estate's revenue-at-risk rates, and
 *     an exact optimiser (dynamic programme over the capex budget).
 *  4. Realised cost of any plan against the simulated future: what the plan
 *     spent plus what congestion still cost.
 *
 * Real facts enter from outside (bought on Telegraph in the run script): the
 * USD/EUR rate that decides which router quote is cheaper, and the vendor
 * lifecycle dates that decide whether a store may keep its router.
 */
import { ESTATE, SITES, rng, seedOf, type Port, type SiteKind } from './estate.js';
import { envelope, type Envelope, type TsField } from './telemetry.js';

export const CAPACITY_LABEL = 'SIMULATED: invented utilisation history, business plan, prices and costs for the Statseeker estate; not a real customer network';

// ---------------------------------------------------------------------------
// Calendar
// ---------------------------------------------------------------------------

/** Month 0 = December 2024. */
export const MONTH0 = { y: 2024, m: 12 };
export const OBSERVED_MONTHS = 24; // Dec 2024 .. Nov 2026
export const TOTAL_MONTHS = 48; // .. Nov 2028 (simulated future)
export const BACKTEST_CUT = 18; // train Dec 2024 .. May 2026, hold out Jun .. Nov 2026
export const HORIZON = 24; // planning horizon, months
export const NOW = OBSERVED_MONTHS; // the decision month: December 2026

export function monthKey(i: number): string {
  const z = MONTH0.y * 12 + (MONTH0.m - 1) + i;
  return `${Math.floor(z / 12)}-${String((z % 12) + 1).padStart(2, '0')}`;
}
const calMonth = (i: number) => ((MONTH0.m - 1 + i) % 12) + 1; // 1..12
const daysIn = (i: number) => { const [y, m] = monthKey(i).split('-').map(Number); return new Date(Date.UTC(y!, m!, 0)).getUTCDate(); };
const monthStartUtc = (i: number) => { const [y, m] = monthKey(i).split('-').map(Number); return Date.UTC(y!, m! - 1, 1) / 1000; };

// ---------------------------------------------------------------------------
// Links and their SIMULATED demand profiles
// ---------------------------------------------------------------------------

export type LinkRole = 'primary' | 'backup' | 'optic';

export interface CapLink {
  /** "<device> <ifName>" */
  key: string;
  port: Port;
  site: string;
  kind: SiteKind;
  role: LinkRole;
  /** Router platform carrying the link (from the estate's sysDescr) */
  platform: string;
  capacityMbps: number;
}

const PLATFORM: Record<SiteKind, string> = { store: 'Cisco ISR4331', pharmacy: 'Cisco ISR1100', distribution: 'Cisco ASR1001-X', datacentre: 'Juniper MX204' };

export const LINKS: CapLink[] = ESTATE.ports
  .filter((p) => /WAN|Internet|Optic/.test(p.ifAlias))
  .map((p) => {
    const site = ESTATE.devices.find((d) => d.id === p.deviceid)!.site;
    const kind = SITES.find((s) => s.id === site)!.kind;
    const role: LinkRole = /Optic/.test(p.ifAlias) ? 'optic' : /WAN1|Internet 1/.test(p.ifAlias) ? 'primary' : 'backup';
    return { key: `${p.device} ${p.ifName}`, port: p, site, kind, role, platform: PLATFORM[kind], capacityMbps: p.ifSpeed / 1e6 };
  });
export const PRIMARY = LINKS.filter((l) => l.role === 'primary');

/** SIMULATED monthly compound growth of busy-hour demand per site. */
const GROWTH: Record<string, number> = {
  'ST-101': 0.010, 'ST-102': 0.008, 'ST-103': 0.002, 'ST-104': -0.004, 'ST-105': 0.016,
  'RX-201': 0.005, 'RX-202': 0.005, 'RX-203': 0.004, 'DIST-1': 0.012, 'DIST-2': 0.010, 'DC-1': 0.018,
};

/** SIMULATED seasonal multipliers by calendar month (1..12). */
const SEASON: Record<SiteKind, number[]> = {
  store: [0.92, 0.90, 0.95, 0.97, 1.0, 1.0, 1.0, 1.02, 0.98, 1.0, 1.15, 1.20],
  pharmacy: [1.06, 1.06, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.06, 1.06, 1.06],
  distribution: [0.90, 0.92, 0.96, 0.98, 1.0, 1.0, 1.0, 1.0, 1.02, 1.12, 1.25, 1.22],
  datacentre: [0.95, 0.95, 0.98, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.04, 1.12, 1.12],
};

/**
 * The business plan (SIMULATED): initiatives that add traffic at a site, as the
 * planner knew them, and what actually happened (hidden from the planners).
 */
export interface Initiative {
  id: string;
  site: string;
  title: string;
  /** Month index the plan was announced (a forecaster at month t sees it only if announced < t) */
  announced: number;
  /** Planned go-live month index */
  plannedMonth: number;
  /** Planned uplift of busy-hour demand on the site's links, fraction */
  plannedUplift: number;
  /** What happened: actual go-live month and uplift, or null if cancelled (hidden) */
  actual: { month: number; uplift: number } | null;
}

export const BUSINESS_PLAN: Initiative[] = [
  { id: 'BP-1', site: 'ST-102', title: 'Self-checkout and curbside pickup rollout', announced: 1, plannedMonth: 4, plannedUplift: 0.20, actual: { month: 4, uplift: 0.22 } },
  { id: 'BP-2', site: 'RX-201', title: 'Telepharmacy video consults', announced: 12, plannedMonth: 20, plannedUplift: 0.45, actual: { month: 20, uplift: 0.50 } },
  { id: 'BP-3', site: 'RX-202', title: 'Telepharmacy video consults', announced: 12, plannedMonth: 20, plannedUplift: 0.45, actual: { month: 22, uplift: 0.40 } },
  { id: 'BP-4', site: 'DIST-2', title: 'Robotic picking go-live (camera streams to the cloud WMS)', announced: 10, plannedMonth: 19, plannedUplift: 0.50, actual: { month: 19, uplift: 0.45 } },
  { id: 'BP-5', site: 'ST-104', title: 'Store remodel with digital signage', announced: 14, plannedMonth: 21, plannedUplift: 0.25, actual: null },
  { id: 'BP-6', site: 'ST-103', title: 'In-store video signage and staff tablets', announced: 22, plannedMonth: 26, plannedUplift: 0.35, actual: { month: 27, uplift: 0.30 } },
  { id: 'BP-7', site: 'DC-1', title: 'E-commerce platform migration (traffic through DC-1 internet)', announced: 21, plannedMonth: 28, plannedUplift: 0.30, actual: { month: 29, uplift: 0.30 } },
  { id: 'BP-8', site: 'ST-101', title: 'Hurricane-hardened backup store systems (local cache)', announced: 23, plannedMonth: 30, plannedUplift: -0.10, actual: { month: 30, uplift: -0.08 } },
];

/** Initial busy-hour p95 level, percent of capacity, at month 0 (from the estate's normal busy-hour utilisation). */
const level0 = (l: CapLink) => l.port.baseUtil * (l.role === 'primary' ? 1.25 : 1.1);

export interface DemandSeries {
  link: string;
  /** Daily busy-hour peak demand, percent of current capacity, all 48 months (unclipped truth) */
  daily: number[];
  /** Monthly busy-hour p95 demand (95th percentile of the daily peaks), 48 months, unclipped truth */
  monthly: number[];
}

const r2 = (x: number) => Math.round(x * 100) / 100;

function pct95(v: number[]): number {
  const s = [...v].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil(0.95 * s.length) - 1)]!;
}

/** The SIMULATED truth: deterministic for a given link. */
export function demandSeries(l: CapLink): DemandSeries {
  const R = rng(seedOf('capacity', l.key));
  const g = GROWTH[l.site] ?? 0;
  const daily: number[] = [];
  const monthly: number[] = [];
  for (let i = 0; i < TOTAL_MONTHS; i++) {
    let level = level0(l) * Math.pow(1 + g, i) * SEASON[l.kind][calMonth(i) - 1]!;
    if (l.role !== 'optic') for (const bp of BUSINESS_PLAN) if (bp.site === l.site && bp.actual && i >= bp.actual.month) level *= 1 + bp.actual.uplift;
    level *= 1 + (R() - 0.5) * 0.04; // month-to-month wobble
    const days: number[] = [];
    const t0 = monthStartUtc(i);
    for (let d = 0; d < daysIn(i); d++) {
      const dow = new Date((t0 + d * 86400) * 1000).getUTCDay();
      const wk = l.kind === 'store' ? (dow === 6 ? 1.08 : dow === 0 ? 0.9 : 1) : l.kind === 'distribution' ? (dow === 0 ? 0.7 : 1) : 1;
      let v = level * wk * (0.9 + R() * 0.14);
      if (R() < 0.02) v *= 1.25; // a busy one-off day
      days.push(r2(v));
    }
    daily.push(...days);
    monthly.push(r2(pct95(days)));
  }
  return { link: l.key, daily, monthly };
}

let demandCache: Map<string, DemandSeries> | null = null;
export function allDemand(): Map<string, DemandSeries> {
  if (!demandCache) demandCache = new Map(LINKS.map((l) => [l.key, demandSeries(l)]));
  return demandCache;
}

/** What Statseeker would have recorded: utilisation cannot exceed 100 % of the port. */
export function observedMonthly(link: string, upTo = OBSERVED_MONTHS): number[] {
  return allDemand().get(link)!.monthly.slice(0, upTo).map((x) => Math.min(100, x));
}

// ---------------------------------------------------------------------------
// Statseeker-shaped output (cdt_port with TxUtil timeseries)
// ---------------------------------------------------------------------------

export interface CapacityPortRow {
  id: number; deviceid: number; name: string; ifName: string; ifAlias: string; ifDescr: string; ifSpeed: number; ifType: string;
  /** Daily busy-hour peak utilisation over the observed months (percent), with formats avg, max, 95th */
  TxUtil: TsField;
}

/** cdt_port rows for the observed 24 months, in the Statseeker v2.1 envelope (simulated: true). */
export function capacityEnvelope(): Envelope<CapacityPortRow> {
  let days = 0;
  for (let i = 0; i < OBSERVED_MONTHS; i++) days += daysIn(i);
  const rows = LINKS.map((l) => {
    const vals = allDemand().get(l.key)!.daily.slice(0, days).map((x) => Math.min(100, x));
    const sorted = [...vals].sort((a, b) => a - b);
    return {
      id: l.port.id, deviceid: l.port.deviceid, name: l.port.device, ifName: l.port.ifName, ifAlias: l.port.ifAlias, ifDescr: l.port.ifName, ifSpeed: l.port.ifSpeed, ifType: l.port.ifType,
      TxUtil: { avg: r2(vals.reduce((a, b) => a + b, 0) / vals.length), max: sorted[sorted.length - 1]!, min: sorted[0]!, '95th': pct95(vals), vals },
    };
  });
  return envelope('cdt_port', rows, monthStartUtc(OBSERVED_MONTHS));
}

// ---------------------------------------------------------------------------
// Forecasters. Each sees the observed monthly series up to month `t` (exclusive)
// and returns forecasts for months t .. t+h-1.
// ---------------------------------------------------------------------------

export type Forecaster = 'seasonal_naive' | 'linear_trend' | 'seasonal_growth' | 'driver_aware';
export const FORECASTERS: Forecaster[] = ['seasonal_naive', 'linear_trend', 'seasonal_growth', 'driver_aware'];

/** Known initiatives at month t: announced before t; cancellations are not known in advance. */
export const knownPlan = (site: string, t: number) => BUSINESS_PLAN.filter((b) => b.site === site && b.announced < t);

/**
 * The traffic steps a planner at month t expects at a site, at the plan's
 * uplift: a step that went live before t at its real month; a step whose date
 * has passed without going live is either cancelled (dropped) or slipped
 * (assumed next month, t); a future step at its planned month.
 */
export function planView(site: string, t: number): Array<{ id: string; month: number; uplift: number }> {
  const out: Array<{ id: string; month: number; uplift: number }> = [];
  for (const b of knownPlan(site, t)) {
    if (b.plannedMonth >= t) { out.push({ id: b.id, month: b.plannedMonth, uplift: b.plannedUplift }); continue; }
    if (b.actual && b.actual.month < t) { out.push({ id: b.id, month: b.actual.month, uplift: b.plannedUplift }); continue; }
    if (b.actual) out.push({ id: b.id, month: t, uplift: b.plannedUplift }); // slipped, new date unknown
    // cancelled: the date passed with no go-live, dropped
  }
  return out;
}

function yoyGrowth(v: number[]): number {
  const n = v.length;
  const ratios: number[] = [];
  for (let i = Math.max(12, n - 12); i < n; i++) if (v[i - 12]! > 0) ratios.push(v[i]! / v[i - 12]!);
  if (!ratios.length) return 0;
  const lr = ratios.reduce((a, b) => a + Math.log(b), 0) / ratios.length;
  return Math.exp(lr / 12) - 1;
}

export function forecast(method: Forecaster, link: CapLink, t: number, h: number): number[] {
  const obs = observedMonthly(link.key, t);
  const out: number[] = [];
  if (method === 'seasonal_naive') {
    for (let k = 0; k < h; k++) { let j = t + k - 12; while (j >= t) j -= 12; out.push(obs[j]!); }
  } else if (method === 'linear_trend') {
    const xs = obs.slice(-12), n = xs.length, mx = (n - 1) / 2, my = xs.reduce((a, b) => a + b, 0) / n;
    let num = 0, den = 0;
    xs.forEach((y, i) => { num += (i - mx) * (y - my); den += (i - mx) ** 2; });
    const slope = den ? num / den : 0;
    for (let k = 0; k < h; k++) out.push(my + slope * (n - 1 - mx + 1 + k));
  } else {
    // seasonal growth: same calendar month in the last observed year, grown at the year-on-year rate
    let base = obs;
    const steps = method === 'driver_aware' && link.role !== 'optic' ? planView(link.site, t) : [];
    // take out the steps that already happened, so they do not read as growth
    if (steps.length) base = obs.map((v, i) => { let f = 1; for (const s of steps) if (s.month <= i) f *= 1 + s.uplift; return v / f; });
    const g = yoyGrowth(base);
    for (let k = 0; k < h; k++) {
      let j = t + k - 12, years = 1;
      while (j >= t) { j -= 12; years++; }
      let v = base[j]! * Math.pow(1 + g, 12 * years);
      for (const s of steps) if (t + k >= s.month) v *= 1 + s.uplift;
      out.push(v);
    }
  }
  return out.map((x) => r2(Math.max(0, x)));
}

export interface ForecastScore {
  method: string;
  links: number;
  /** Mean absolute percentage error over the held-out months */
  mape: number;
  /** Mean signed error, percentage points of utilisation */
  biasPts: number;
  /** Links whose held-out busy hour crossed the planning threshold */
  breaches: { actual: number; predicted: number; truePositive: number; missed: string[]; falseAlarms: string[] };
}

export const PLAN_THRESHOLD = 85;

/** Score forecasts for months [from, from+h) against the observed series. */
export function scoreForecasts(method: string, fc: Map<string, number[]>, from: number, h: number): ForecastScore {
  let ape = 0, bias = 0, n = 0;
  const missed: string[] = [], falseAlarms: string[] = [];
  let actualB = 0, predB = 0, tp = 0;
  for (const [key, f] of fc) {
    const obs = observedMonthly(key, from + h).slice(from, from + h);
    obs.forEach((a, k) => { const p = f[k]!; ape += Math.abs(p - a) / Math.max(a, 1); bias += p - a; n++; });
    const a = Math.max(...obs) >= PLAN_THRESHOLD, p = Math.max(...f.slice(0, h)) >= PLAN_THRESHOLD;
    if (a) actualB++; if (p) predB++; if (a && p) tp++;
    if (a && !p) missed.push(key); if (p && !a) falseAlarms.push(key);
  }
  return { method, links: fc.size, mape: Math.round((ape / n) * 10000) / 100, biasPts: Math.round((bias / n) * 100) / 100, breaches: { actual: actualB, predicted: predB, truePositive: tp, missed, falseAlarms } };
}

// ---------------------------------------------------------------------------
// Options, costs and the congestion model (all SIMULATED unless stated)
// ---------------------------------------------------------------------------

export type OptionId = 'none' | 'qos' | 'circuit_upgrade' | 'router_refresh_upgrade' | 'sdwan_active_active' | 'load_share';

export interface UpgradeOption {
  id: OptionId;
  title: string;
  capexUsd: number;
  /** Added monthly recurring charge */
  mrcUsd: number;
  /** Capacity multiplier once live */
  capacityX: number;
  /** Months from order to live */
  leadMonths: number;
  /** QoS: share of the business impact still felt while demand is under 100 % of the link */
  protect?: number;
  /** Keeps the existing router platform in service (subject to the lifecycle policy) */
  keepsPlatform: boolean;
  /** Operational note (redundancy, risk) */
  ops: string;
  /** Router hardware bought in this option (priced by the hardware quotes) */
  hardware?: 'C8200-1N-4T';
}

/**
 * SIMULATED business cost of one degraded busy hour on each primary link, USD:
 * slow tills and stock sync at a store, slow dispensing at a pharmacy, slower
 * picking at a distribution centre, slow online orders through the data centre.
 * Deliberately far below the estate's revenue-at-risk rates in estate.ts (which
 * price an outage): a congested busy hour loses some transactions, not all.
 */
export const RISK_USD_PER_DEGRADED_HOUR: Record<SiteKind, number> = { store: 400, pharmacy: 200, distribution: 2000, datacentre: 1500 };

/** SIMULATED hardware quotes for the store router refresh (Cisco's named replacement for the ISR4331 is the C8200-1N-4T). */
export const ROUTER_QUOTES = {
  usReseller: { currency: 'USD', unit: 2450, shipping: 0 },
  euDistributor: { currency: 'EUR', unit: 2190, shipping: 75 },
  /** The EUR/USD rate set in the annual budget (SIMULATED), used when no live rate is known */
  budgetEurPerUsd: 0.95,
} as const;

/** USD cost of one router from the cheaper supplier at a given EUR-per-USD rate. */
export function routerCostUsd(eurPerUsd: number): { usd: number; supplier: 'usReseller' | 'euDistributor'; breakEvenEurPerUsd: number } {
  const eu = (ROUTER_QUOTES.euDistributor.unit + ROUTER_QUOTES.euDistributor.shipping) / eurPerUsd;
  const us = ROUTER_QUOTES.usReseller.unit + ROUTER_QUOTES.usReseller.shipping;
  const breakEvenEurPerUsd = (ROUTER_QUOTES.euDistributor.unit + ROUTER_QUOTES.euDistributor.shipping) / us;
  return eu < us ? { usd: Math.round(eu * 100) / 100, supplier: 'euDistributor', breakEvenEurPerUsd } : { usd: us, supplier: 'usReseller', breakEvenEurPerUsd };
}

export function optionsFor(l: CapLink): UpgradeOption[] {
  const none: UpgradeOption = { id: 'none', title: 'Do nothing', capexUsd: 0, mrcUsd: 0, capacityX: 1, leadMonths: 0, keepsPlatform: true, ops: 'no change' };
  if (l.kind === 'store') return [none,
    { id: 'qos', title: 'QoS policy protecting card payments', capexUsd: 800, mrcUsd: 0, capacityX: 1, leadMonths: 0, protect: 0.3, keepsPlatform: true, ops: 'inventory traffic still congests' },
    { id: 'circuit_upgrade', title: 'WAN1 100 -> 250 Mbps on the existing router', capexUsd: 500, mrcUsd: 350, capacityX: 2.5, leadMonths: 2, keepsPlatform: true, ops: 'carrier order, 2 months' },
    { id: 'router_refresh_upgrade', title: 'Router refresh (C8200-1N-4T) and WAN1 100 -> 250 Mbps', capexUsd: 1100, mrcUsd: 350, capacityX: 2.5, leadMonths: 2, keepsPlatform: false, ops: 'site visit, 2 months', hardware: 'C8200-1N-4T' },
    { id: 'sdwan_active_active', title: 'SD-WAN active-active over WAN2 (50 Mbps)', capexUsd: 300, mrcUsd: 40, capacityX: 1.4, leadMonths: 1, keepsPlatform: true, ops: 'no spare backup capacity at the busy hour' },
  ];
  if (l.kind === 'pharmacy') return [none,
    { id: 'qos', title: 'QoS policy protecting prescription traffic', capexUsd: 800, mrcUsd: 0, capacityX: 1, leadMonths: 0, protect: 0.3, keepsPlatform: true, ops: 'wholesaler orders still congest' },
    { id: 'circuit_upgrade', title: 'WAN1 50 -> 100 Mbps', capexUsd: 500, mrcUsd: 180, capacityX: 2, leadMonths: 2, keepsPlatform: true, ops: 'carrier order, 2 months' },
    { id: 'sdwan_active_active', title: 'SD-WAN active-active over WAN2 (25 Mbps)', capexUsd: 300, mrcUsd: 40, capacityX: 1.4, leadMonths: 1, keepsPlatform: true, ops: 'no spare backup capacity at the busy hour' },
  ];
  if (l.kind === 'distribution') return [none,
    { id: 'circuit_upgrade', title: 'WAN1 1 -> 2 Gbps', capexUsd: 1000, mrcUsd: 1200, capacityX: 2, leadMonths: 2, keepsPlatform: true, ops: 'carrier order, 2 months' },
    { id: 'sdwan_active_active', title: 'SD-WAN active-active over WAN2 (200 Mbps)', capexUsd: 500, mrcUsd: 80, capacityX: 1.16, leadMonths: 1, keepsPlatform: true, ops: 'no spare backup capacity at the busy hour' },
  ];
  return [none,
    { id: 'circuit_upgrade', title: 'Internet 1 10 -> 20 Gbps', capexUsd: 2000, mrcUsd: 2500, capacityX: 2, leadMonths: 2, keepsPlatform: true, ops: 'carrier order, 2 months' },
    { id: 'load_share', title: 'BGP load-sharing onto Internet 2', capexUsd: 1500, mrcUsd: 0, capacityX: 1.6, leadMonths: 1, keepsPlatform: true, ops: 'both carriers busy at the peak; a carrier failure then congests' },
  ];
}

/** SIMULATED: degraded busy hours in a month at busy-hour p95 demand u (percent of the link). 360 busy hours a month. */
export function degradedHours(u: number): number {
  if (u <= PLAN_THRESHOLD) return 0;
  return Math.round(360 * Math.min(1, ((u - PLAN_THRESHOLD) / 30) ** 2) * 10) / 10;
}

export interface Facts {
  /** EUR per USD used to price EU quotes */
  eurPerUsd: number;
  eurPerUsdSource: string;
  /** Platforms past their vendor's end of software maintenance at the decision date (lifecycle policy applies) */
  pastSoftwareMaintenance: string[];
  lifecycleSource: string;
}

/** SIMULATED company policy, applied only to platforms the facts name. */
export const LIFECYCLE_POLICY = 'No new capacity investment on a router platform past its vendor\'s end of software maintenance: a capacity upgrade at such a site must include a router refresh.';

export function optionCapex(o: UpgradeOption, f: Facts): number {
  return o.capexUsd + (o.hardware ? routerCostUsd(f.eurPerUsd).usd : 0);
}

/** USD paid for one router from a named supplier at the rate on the day of purchase. */
export function routerPriceAt(supplier: 'usReseller' | 'euDistributor', eurPerUsd: number): number {
  const q = ROUTER_QUOTES[supplier];
  const total = q.unit + q.shipping;
  return Math.round((q.currency === 'EUR' ? total / eurPerUsd : total) * 100) / 100;
}

/**
 * The real vendor lifecycle record, read by Truvian from Cisco's notice on
 * 1 Dec 2026 (UTC). Used only to score Telegraph's answer and to realise
 * plans against the truth; a plan sees lifecycle facts only through Telegraph.
 */
export const CISCO_ISR4331_LIFECYCLE = {
  platform: 'Cisco ISR4331',
  product: 'ISR4331/K9',
  notice: 'EOL14896, End-of-Sale and End-of-Life Announcement for the Cisco ISR4200, ISR4300 and select ISR4400 Series Platform (announced 7 Nov 2022, page updated 6 Nov 2024)',
  url: 'https://www.cisco.com/c/en/us/products/collateral/routers/4000-series-integrated-services-routers-isr/select-isr4k-series-platform-eol.html',
  endOfSale: '2023-11-07',
  endOfSoftwareMaintenance: '2025-08-31',
  endOfSecuritySupport: '2028-11-30',
  lastDateOfSupport: '2028-11-30',
  replacement: 'C8200-1N-4T',
  readAt: '2026-12-01',
} as const;


export function allowed(l: CapLink, o: UpgradeOption, f: Facts): boolean {
  if (o.id === 'none' || o.id === 'qos') return true;
  return !(o.keepsPlatform && f.pastSoftwareMaintenance.includes(l.platform));
}

/** Cost of one option on one link over months [t, t+h), given a demand path (percent of current capacity). */
export function optionCost(l: CapLink, o: UpgradeOption, demand: number[], f: Facts): { capex: number; opex: number; congestion: number; degradedHours: number; total: number } {
  const capex = optionCapex(o, f);
  let opex = 0, congestion = 0, hours = 0;
  demand.forEach((d, k) => {
    const live = k >= o.leadMonths;
    const u = live ? d / o.capacityX : d;
    if (live) opex += o.mrcUsd;
    const hrs = degradedHours(u);
    const protect = live && o.protect !== undefined && u < 100 ? o.protect : 1;
    hours += hrs;
    congestion += hrs * RISK_USD_PER_DEGRADED_HOUR[l.kind] * protect;
  });
  return { capex, opex, congestion: Math.round(congestion), degradedHours: Math.round(hours * 10) / 10, total: Math.round(capex + opex + congestion) };
}

export interface PlanLine { link: string; option: OptionId; title: string; capex: number; supplier?: 'usReseller' | 'euDistributor'; expected: { opex: number; congestion: number; total: number } }
export interface Plan { name: string; budgetUsd: number; capexUsd: number; expectedTotalUsd: number; lines: PlanLine[] }

/** SIMULATED capex budget for the planning horizon. */
export const CAPEX_BUDGET_USD = 15000;

/**
 * Exact optimiser: choose one option per primary link to minimise expected
 * total cost (capex + opex + congestion over the horizon) with total capex
 * within the budget. Dynamic programme over capex in 10-dollar steps.
 */
export function optimise(name: string, forecasts: Map<string, number[]>, f: Facts, budget = CAPEX_BUDGET_USD): Plan {
  const STEP = 10, B = Math.floor(budget / STEP);
  const links = PRIMARY.filter((l) => forecasts.has(l.key));
  type Cell = { cost: number; picks: number[] };
  let dp: Array<Cell | null> = Array.from({ length: B + 1 }, (_, b) => (b === 0 ? { cost: 0, picks: [] } : null));
  const choices = links.map((l) => optionsFor(l).filter((o) => allowed(l, o, f)).map((o) => ({ o, c: optionCost(l, o, forecasts.get(l.key)!, f) })));
  for (const opts of choices) {
    const next: Array<Cell | null> = new Array(B + 1).fill(null);
    for (let b = 0; b <= B; b++) {
      const cell = dp[b];
      if (!cell) continue;
      opts.forEach((x, oi) => {
        const nb = b + Math.ceil(x.c.capex / STEP);
        if (nb > B) return;
        const cost = cell.cost + x.c.total;
        if (!next[nb] || cost < next[nb]!.cost - 1e-9) next[nb] = { cost, picks: [...cell.picks, oi] };
      });
    }
    dp = next;
  }
  let best: Cell | null = null;
  for (const c of dp) if (c && (!best || c.cost < best.cost)) best = c;
  const lines: PlanLine[] = links.map((l, i) => {
    const x = choices[i]![best!.picks[i]!]!;
    const line: PlanLine = { link: l.key, option: x.o.id, title: x.o.title, capex: x.c.capex, expected: { opex: x.c.opex, congestion: x.c.congestion, total: x.c.total } };
    if (x.o.hardware) line.supplier = routerCostUsd(f.eurPerUsd).supplier;
    return line;
  });
  return { name, budgetUsd: budget, capexUsd: Math.round(lines.reduce((a, x) => a + x.capex, 0) * 100) / 100, expectedTotalUsd: Math.round(best!.cost), lines };
}

export interface Realised {
  plan: string;
  capexUsd: number;
  opexUsd: number;
  congestionUsd: number;
  degradedHours: number;
  totalUsd: number;
  /** Links whose busy hour still ran over the planning threshold at some point */
  linksStillCongested: string[];
  /** Links where the busy hour now depends on the backup path (no spare backup at the peak) */
  redundancyTradedAway: string[];
  /** Stores left on a platform past end of software maintenance while being upgraded */
  upgradesOnUnsupportedPlatform: string[];
}

/**
 * Realised cost of a plan against the simulated truth for months [t, t+h).
 * Routers are paid at the true rate from the supplier the plan chose; the
 * lifecycle facts are the true ones.
 */
export function realise(plan: Plan, t: number, h: number, trueFacts: Facts): Realised {
  let capex = 0, opex = 0, congestion = 0, hours = 0;
  const still: string[] = [], redundancy: string[] = [], unsupported: string[] = [];
  for (const line of plan.lines) {
    const l = LINKS.find((x) => x.key === line.link)!;
    const o = optionsFor(l).find((x) => x.id === line.option)!;
    const truth = allDemand().get(l.key)!.monthly.slice(t, t + h);
    const c = optionCost(l, o, truth, trueFacts);
    if (o.hardware) c.capex = o.capexUsd + routerPriceAt(line.supplier ?? routerCostUsd(trueFacts.eurPerUsd).supplier, trueFacts.eurPerUsd);
    capex += c.capex; opex += c.opex; congestion += c.congestion; hours += c.degradedHours;
    if (c.degradedHours > 0) still.push(l.key);
    if (o.id === 'sdwan_active_active' || o.id === 'load_share') redundancy.push(l.key);
    if (o.keepsPlatform && o.id !== 'none' && o.id !== 'qos' && trueFacts.pastSoftwareMaintenance.includes(l.platform)) unsupported.push(l.key);
  }
  return { plan: plan.name, capexUsd: Math.round(capex), opexUsd: Math.round(opex), congestionUsd: Math.round(congestion), degradedHours: Math.round(hours * 10) / 10, totalUsd: Math.round(capex + opex + congestion), linksStillCongested: still, redundancyTradedAway: redundancy, upgradesOnUnsupportedPlatform: unsupported };
}

/** All forecasts of one method for the primary links at month t. */
export function forecastAll(method: Forecaster, t: number, h: number, links: CapLink[] = PRIMARY): Map<string, number[]> {
  return new Map(links.map((l) => [l.key, forecast(method, l, t, h)]));
}

/** The truth as a "forecast", for the oracle plan. */
export function oracle(t: number, h: number): Map<string, number[]> {
  return new Map(PRIMARY.map((l) => [l.key, allDemand().get(l.key)!.monthly.slice(t, t + h)]));
}

/** A compact monthly table for an LLM: observed busy-hour p95 (%) per primary link up to month t. */
export function monthlyTable(t: number): string {
  const head = `link | capacity | platform | ${Array.from({ length: t }, (_, i) => monthKey(i)).join(' ')}`;
  return [head, ...PRIMARY.map((l) => `${l.key} | ${l.capacityMbps} Mbps | ${l.platform} | ${observedMonthly(l.key, t).map((x) => Math.round(x)).join(' ')}`)].join('\n');
}

export function planText(t: number): string {
  return BUSINESS_PLAN.filter((b) => b.announced < t).map((b) => {
    const v = planView(b.site, t).find((s) => s.id === b.id);
    const state = b.plannedMonth >= t ? 'planned' : !v ? 'date passed with no go-live (cancelled)' : v.month < t ? `went live ${monthKey(v.month)}` : 'slipped, new date not set';
    return `${b.id} ${b.site}: ${b.title}; planned go-live ${monthKey(b.plannedMonth)}; planned uplift ${Math.round(b.plannedUplift * 100)}% of busy-hour traffic; status at ${monthKey(t)}: ${state}`;
  }).join('\n');
}

export interface Bottleneck {
  link: string;
  capacityMbps: number;
  platform: string;
  /** First forecast month at or over the planning threshold */
  firstBreach: string | null;
  peakPct: number;
  peakMonth: string;
  /** Underlying year-on-year growth of busy-hour demand, percent */
  growthPctPerYear: number;
  /** Plan steps in the forecast */
  planSteps: string[];
  /** Calendar month of the seasonal peak in the last observed year */
  seasonalPeak: string;
  /** What drives the breach, in words */
  driver: string;
}

/** Investigate each primary link the driver-aware forecast puts over the threshold within the horizon. */
export function bottlenecks(t: number, h: number): Bottleneck[] {
  const out: Bottleneck[] = [];
  for (const l of PRIMARY) {
    const f = forecast('driver_aware', l, t, h);
    const peak = Math.max(...f), pk = f.indexOf(peak);
    const first = f.findIndex((x) => x >= PLAN_THRESHOLD);
    if (first < 0) continue;
    const steps = planView(l.site, t).filter((s) => s.month <= t + h);
    const obs = observedMonthly(l.key, t);
    const lastYear = obs.slice(-12);
    const seasonalPeak = monthKey(t - 12 + lastYear.indexOf(Math.max(...lastYear)));
    const base = obs.map((v, i) => { let x = 1; for (const s of steps) if (s.month <= i) x *= 1 + s.uplift; return v / x; });
    const g = Math.round(((1 + yoyGrowthExport(base)) ** 12 - 1) * 1000) / 10;
    const stepTxt = steps.map((s) => { const b = BUSINESS_PLAN.find((x) => x.id === s.id)!; return `${s.id} ${b.title} (${s.uplift >= 0 ? '+' : ''}${Math.round(s.uplift * 100)}% from ${monthKey(s.month)})`; });
    const driver = Math.max(...lastYear) >= 99 ? 'already saturated at the busy hour (Statseeker shows 100 %, true demand is higher)'
      : steps.some((s) => s.month >= t && s.uplift > 0) ? 'a planned initiative'
        : Math.max(...lastYear) >= PLAN_THRESHOLD ? 'already over the planning threshold at the seasonal peak'
          : g >= 10 ? 'organic growth' : 'the seasonal peak';
    out.push({ link: l.key, capacityMbps: l.capacityMbps, platform: l.platform, firstBreach: monthKey(t + first), peakPct: Math.round(peak), peakMonth: monthKey(t + pk), growthPctPerYear: g, planSteps: stepTxt, seasonalPeak, driver });
  }
  return out;
}
const yoyGrowthExport = (v: number[]) => yoyGrowth(v);

/** What Telegraph returned for the four fact asks (fields only; null when there was no answer). */
export interface FactAnswers {
  fxNow: { rate?: unknown } | null;
  convert: { converted_amount?: unknown } | null;
  convertAmountEur: number;
  factCheck: { verdict?: unknown; reasoning?: unknown } | null;
  research: { answer?: unknown; brief?: unknown } | null;
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

/** ISO dates a text gives for "end of software maintenance" (the first date within 80 characters after each mention). */
export function eoswmDates(text: string): string[] {
  const out: string[] = [];
  const re = /software maintenance/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const d = parseFirstDate(text.slice(m.index, m.index + 80));
    if (d && !out.includes(d)) out.push(d);
  }
  return out;
}

function parseFirstDate(s: string): string | null {
  const cands: Array<{ at: number; iso: string }> = [];
  const pad = (n: number) => String(n).padStart(2, '0');
  const mon = (x: string) => pad(MONTHS.indexOf(x.toLowerCase()) + 1);
  for (const x of s.matchAll(/\b(20\d\d)-(\d\d)-(\d\d)\b/g)) cands.push({ at: x.index!, iso: `${x[1]}-${x[2]}-${x[3]}` });
  for (const x of s.matchAll(/\b(january|february|march|april|may|june|july|august|september|october|november|december)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(20\d\d)/gi)) cands.push({ at: x.index!, iso: `${x[3]}-${mon(x[1]!)}-${pad(Number(x[2]))}` });
  for (const x of s.matchAll(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(january|february|march|april|may|june|july|august|september|october|november|december),?\s+(20\d\d)/gi)) cands.push({ at: x.index!, iso: `${x[3]}-${mon(x[2]!)}-${pad(Number(x[1]))}` });
  cands.sort((a, b) => a.at - b.at);
  return cands[0]?.iso ?? null;
}

export interface DerivedFacts extends Facts {
  fxFrom: 'FX_NOW_EUR' | 'FX_NOW_EUR inverted' | 'CURRENCY_EXCHANGE_CONVERT' | 'budget';
  fxNote: string;
  /** End-of-software-maintenance dates each answer stated */
  eoswmStated: Array<{ from: string; dates: string[] }>;
  lifecycleNote: string;
}

const round5 = (x: number) => Math.round(x * 100000) / 100000;

/**
 * The facts a plan may use, from Telegraph's answers only (no outside reference).
 *
 * FX: the FX_NOW rate is cross-checked against the rate implied by the
 * conversion. Within 2 %: use FX_NOW. If FX_NOW times the implied rate is
 * within 2 % of 1, FX_NOW was quoted the other way round (USD per EUR): invert
 * it. Otherwise use the conversion (an amount has no direction to get wrong).
 * With one answer, use it if it is a plausible EUR-per-USD number; with none,
 * the budget rate.
 *
 * Lifecycle: the decision needs only "is the ISR4331 past end of software
 * maintenance at the decision date?". It counts as past when the fact-check
 * verdict is True or Mostly True, or when at least one answer states an
 * end-of-software-maintenance date and every date stated is before the
 * decision date (answers may disagree on the date and still agree on that).
 */
export function factsFromAnswers(a: FactAnswers, decisionDate: string): DerivedFacts {
  const plausible = (x: number) => Number.isFinite(x) && x > 0.6 && x < 1.4;
  const r = Number(a.fxNow?.rate);
  const conv = Number(a.convert?.converted_amount);
  const implied = Number.isFinite(conv) && conv > 0 ? a.convertAmountEur / conv : NaN;
  let eurPerUsd: number = ROUTER_QUOTES.budgetEurPerUsd;
  let fxFrom: DerivedFacts['fxFrom'] = 'budget', fxNote = 'no usable Telegraph rate';
  if (Number.isFinite(r) && r > 0 && plausible(implied)) {
    if (Math.abs(r / implied - 1) <= 0.02) { eurPerUsd = r; fxFrom = 'FX_NOW_EUR'; fxNote = `FX_NOW ${r} agrees with the conversion (${round5(implied)}) within 2 %`; }
    else if (Math.abs(r * implied - 1) <= 0.02) { eurPerUsd = 1 / r; fxFrom = 'FX_NOW_EUR inverted'; fxNote = `FX_NOW ${r} is USD per EUR: its inverse ${round5(1 / r)} agrees with the conversion (${round5(implied)}), so it was inverted`; }
    else { eurPerUsd = implied; fxFrom = 'CURRENCY_EXCHANGE_CONVERT'; fxNote = `FX_NOW ${r} and the conversion (${round5(implied)}) disagree; the conversion is used`; }
  } else if (plausible(r)) { eurPerUsd = r; fxFrom = 'FX_NOW_EUR'; fxNote = 'FX_NOW only, not cross-checked'; }
  else if (plausible(implied)) { eurPerUsd = implied; fxFrom = 'CURRENCY_EXCHANGE_CONVERT'; fxNote = 'conversion only'; }

  const eoswmStated: Array<{ from: string; dates: string[] }> = [];
  if (a.factCheck) eoswmStated.push({ from: 'FACT_CHECK_GENERAL reasoning', dates: eoswmDates(String(a.factCheck.reasoning ?? '')) });
  if (a.research) eoswmStated.push({ from: 'RESEARCH_QUERY_GENERAL answer', dates: eoswmDates(`${String(a.research.answer ?? '')} ${String(a.research.brief ?? '')}`) });
  const all = eoswmStated.flatMap((x) => x.dates);
  const distinct = [...new Set(all)];
  const verdict = String(a.factCheck?.verdict ?? '');
  const byVerdict = verdict === 'True' || verdict === 'Mostly True';
  const byDates = all.length > 0 && all.every((d) => d < decisionDate);
  const past = byVerdict || byDates;
  const lifecycleNote = byVerdict ? `fact-check verdict ${verdict}`
    : byDates ? `every end-of-software-maintenance date stated (${distinct.join(', ')}) is before ${decisionDate}${distinct.length > 1 ? '; the answers disagree on the date but not on the decision' : ''} (fact-check verdict ${verdict || 'none'})`
      : all.length ? `the dates stated (${distinct.join(', ')}) do not all fall before ${decisionDate}` : `no end-of-software-maintenance date stated (fact-check verdict ${verdict || 'none'})`;
  return {
    eurPerUsd: round5(eurPerUsd),
    eurPerUsdSource: fxFrom === 'budget' ? `budget rate ${ROUTER_QUOTES.budgetEurPerUsd} (SIMULATED): ${fxNote}` : `Telegraph ${fxFrom}: ${fxNote}`,
    pastSoftwareMaintenance: past ? ['Cisco ISR4331'] : [],
    lifecycleSource: past ? `Telegraph: ${lifecycleNote}` : `not established by Telegraph (${lifecycleNote}): the lifecycle policy is not applied`,
    fxFrom, fxNote, eoswmStated, lifecycleNote,
  };
}

/** Facts before any purchase: the budget FX rate and no lifecycle knowledge. */
export const NO_FACTS: Facts = { eurPerUsd: ROUTER_QUOTES.budgetEurPerUsd, eurPerUsdSource: `budget rate ${ROUTER_QUOTES.budgetEurPerUsd} (SIMULATED)`, pastSoftwareMaintenance: [], lifecycleSource: 'none: the inventory lists models, not vendor lifecycle dates' };
