/**
 * The desk's arithmetic and decisions. Pure: every function takes the facts it
 * needs and returns numbers, so a run can be re-checked from its report.
 *
 * Landed cost per unit, in the importer's currency:
 *   customs value (CIF) = FOB + ocean freight (+ carriers' PSS when the quote predates it) + insurance
 *   duty                = customs value x (third-country or secured preferential rate + trade remedies)
 *   landed              = customs value + duty + inland haulage + broker + rework to meet a requirement
 * Import VAT is shown as cash out but not as cost (a VAT-registered importer recovers it).
 */
import { schemeForPreference, type DutyLine, type DutyView, type OriginVerdict } from './tariff.js';
import type { Requirement, SourcingOption, TradeCase } from './cases.js';

export const CLEARANCE_DAYS = 3; // PAPER: customs clearance and haulage to the warehouse

export interface OptionFacts {
  /** Destination currency per USD (ECB cross) */
  fx: number;
  duty: DutyView | null;
  origin: OriginVerdict[];
  /** Carriers' Asia-Europe PSS per 40ft [low, high] and the date it took effect, from the freight index */
  pss: { range: [number, number]; effective: string } | null;
  /** Hours vessels wait at anchor (Telegraph LIVE_PORT_CONGESTION); null when not bought or not usable */
  originWaitHours: number | null;
  destWaitHours: number | null;
}

export interface RequirementGap {
  requirementId: string;
  text: string;
  /** cost: priced by the rework quote; condition: must be fixed before the goods can be sold; info: an obligation on the importer */
  kind: 'cost' | 'condition' | 'info';
}

export interface Landed {
  optionId: string;
  dutyPct: number;
  dutyLines: DutyLine[];
  preferenceSecured: boolean;
  /** The preference measure's area when secured (so a monitor re-reads the same rate) */
  preferenceArea: string | null;
  preferenceNote: string;
  /** A preference that exists but is not confirmed (rule not met is excluded): what it would save per unit if the importer proves origin */
  preferenceUpside: { pct: number; scheme: string; perUnit: number } | null;
  freightUsdPer40: number;
  pssAddedUsdPer40: number;
  containers: number;
  perUnit: { fob: number; freight: number; insurance: number; customsValue: number; duty: number; haulage: number; broker: number; rework: number; landed: number; vat: number };
  landedLowHigh: [number, number];
  orderTotal: number;
  eta: string;
  delayDays: number;
  onTime: boolean;
  gaps: RequirementGap[];
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const r4 = (n: number) => Math.round(n * 10_000) / 10_000;
export const addDays = (iso: string, days: number) => new Date(Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) + Math.round(days) * 86_400_000).toISOString().slice(0, 10);

/** Requirement gaps for one option. Pure. */
export function requirementGaps(c: TradeCase, o: SourcingOption, eta: string, reqs: Requirement[]): RequirementGap[] {
  const gaps: RequirementGap[] = [];
  const applies = (id: string) => reqs.some((r) => r.id === id && r.caseIds.includes(c.id));
  if (applies('uk-bike-brakes') && o.spec.brakeLevers === 'right-rear') {
    gaps.push({ requirementId: 'uk-bike-brakes', kind: o.reworkUsdPerUnit !== undefined ? 'cost' : 'condition', text: `built with the right-hand lever on the rear brake; UK supply requires the right-hand lever to operate the front brake${o.reworkUsdPerUnit !== undefined ? ` (supplier quotes $${o.reworkUsdPerUnit} per bike to re-cable before shipment)` : ''}` });
  }
  if (applies('uk-textile-label') && o.spec.fibreLabel === false) {
    gaps.push({ requirementId: 'uk-textile-label', kind: 'condition', text: 'quotation omits a fibre-composition label; add it to the purchase order' });
  }
  if (applies('eu-machinery-2027') && eta >= '2027-01-20' && !/2023\/1230/.test(o.spec.conformityRef ?? '')) {
    gaps.push({ requirementId: 'eu-machinery-2027', kind: 'condition', text: `arrives ${eta}, after 20 January 2027, but the supplier's declaration of conformity cites ${o.spec.conformityRef ?? 'nothing'}; it must be reissued under Regulation (EU) 2023/1230 before the e-bikes are placed on the market` });
  }
  if (applies('eu-batteries-lmt')) {
    gaps.push({ requirementId: 'eu-batteries-lmt', kind: o.spec.batteryDocs === false ? 'condition' : 'info', text: o.spec.batteryDocs === false ? 'supplier does not provide the LMT battery documentation the importer needs under Regulation (EU) 2023/1542' : 'the importer carries producer obligations for the LMT battery under Regulation (EU) 2023/1542' });
  }
  return gaps;
}

/** Landed cost, arrival and gaps for one option. Pure. */
export function landedCost(c: TradeCase, o: SourcingOption, f: OptionFacts, orderDate: string, reqs: Requirement[]): Landed {
  // The lowest preference whose own scheme's product-specific rule is met
  const prefs = (f.duty?.preferences ?? []).map((p) => ({ p, v: schemeForPreference(p, o.origin, f.origin) }));
  const won = prefs.filter((x) => x.v?.qualifies === true).sort((a, b) => a.p.pct - b.p.pct)[0] ?? null;
  const secured = !!won;
  const state = (v: OriginVerdict | null) => (!v ? 'no rule published for this code' : v.qualifies === true ? 'met' : v.qualifies === false ? `not met (${v.checks.flatMap((c) => c.checks.filter((x) => x.met === false).map((x) => x.why)).join('; ')})` : v.checks.length === 0 ? 'the tariff service publishes no product-specific rule for this code: a specialist must confirm it' : 'not decidable by the desk (a rule it cannot read): a specialist must confirm it');
  const preferenceNote = !prefs.length ? 'no tariff preference open to this origin'
    : (secured ? `secured ${won!.p.pct}% under ${won!.v!.title} (proof: ${won!.v!.proofs.join(' or ') || 'see scheme'}). ` : 'not secured; costed at the third-country rate. ')
      + prefs.filter((x) => x !== won).map((x) => `${x.p.pct}% ${x.p.areaName || x.p.area}: ${state(x.v)}`).join('; ');
  const dutyLines: DutyLine[] = [];
  const base = won ? won.p : f.duty?.thirdCountry ?? null;
  if (base) dutyLines.push(base);
  dutyLines.push(...(f.duty?.remedies ?? []));
  const dutyPct = r4(dutyLines.reduce((s, l) => s + l.pct, 0));
  const pssApplies = !!f.pss && !o.freight.includesPss && o.freight.quotedOn < (f.pss.effective ?? '9999');
  const pssMid = pssApplies ? (f.pss!.range[0] + f.pss!.range[1]) / 2 : 0;
  const containers = Math.ceil(c.quantity / o.freight.unitsPer40);
  const unit = (usdPer40: number) => {
    const fob = o.fobUsd * f.fx;
    const freight = (containers * usdPer40 / c.quantity) * f.fx;
    const insurance = (fob + freight) * c.insurancePct / 100;
    const customsValue = fob + freight + insurance;
    const duty = customsValue * dutyPct / 100;
    const haulage = containers * c.haulagePer40 / c.quantity;
    const broker = c.brokerPerEntry / c.quantity;
    const rework = (o.reworkUsdPerUnit ?? 0) * f.fx;
    const landed = customsValue + duty + haulage + broker + rework;
    const vat = (customsValue + duty) * c.vatPct / 100;
    return { fob, freight, insurance, customsValue, duty, haulage, broker, rework, landed, vat };
  };
  const mid = unit(o.freight.usdPer40 + pssMid);
  const lo = unit(o.freight.usdPer40 + (pssApplies ? f.pss!.range[0] : 0)).landed;
  const hi = unit(o.freight.usdPer40 + (pssApplies ? f.pss!.range[1] : 0)).landed;
  const delayDays = ((f.originWaitHours ?? 0) + (f.destWaitHours ?? 0)) / 24;
  const eta = addDays(orderDate, o.productionDays + o.freight.transitDays + delayDays + CLEARANCE_DAYS);
  const open = secured ? null : prefs.filter((x) => x.v?.qualifies !== false).sort((a, b) => a.p.pct - b.p.pct)[0] ?? null;
  const upside = open && base ? { pct: open.p.pct, scheme: open.v?.title ?? open.p.areaName, perUnit: r4(mid.customsValue * (base.pct - open.p.pct) / 100) } : null;
  const perUnit = Object.fromEntries(Object.entries(mid).map(([k, v]) => [k, r4(v)])) as Landed['perUnit'];
  return {
    optionId: o.id, dutyPct, dutyLines, preferenceSecured: secured, preferenceArea: won?.p.area ?? null, preferenceNote, preferenceUpside: upside,
    freightUsdPer40: o.freight.usdPer40 + pssMid, pssAddedUsdPer40: pssMid, containers, perUnit,
    landedLowHigh: [r4(lo), r4(hi)], orderTotal: r2(mid.landed * c.quantity), eta, delayDays: r2(delayDays),
    onTime: eta <= c.needBy, gaps: requirementGaps(c, o, eta, reqs),
  };
}

/** What a buyer sees from the quotations alone: quoted freight, the duty the pro-forma claims, nothing else. Pure. */
export function naiveLanded(c: TradeCase, o: SourcingOption, fx: number): number {
  const containers = Math.ceil(c.quantity / o.freight.unitsPer40);
  const fob = o.fobUsd * fx;
  const freight = (containers * o.freight.usdPer40 / c.quantity) * fx;
  const cif = (fob + freight) * (1 + c.insurancePct / 100);
  return r4(cif * (1 + o.claimedDutyPct / 100) + containers * c.haulagePer40 / c.quantity + c.brokerPerEntry / c.quantity);
}

export const retailExVat = (gross: number, vatPct: number) => gross / (1 + vatPct / 100);
export const marginPct = (retailEx: number, landed: number) => r2(((retailEx - landed) / retailEx) * 100);

export interface ShelfCheck {
  /** Price observed by Telegraph for a comparable product, in the case currency, or null */
  observed: number | null;
  usable: boolean;
  note: string;
}

/** Is a bought shelf price usable as the market price? It must be in the case currency and within a sane band of the plan. Pure. */
export function shelfCheck(c: TradeCase, price: number | null, currency: string | null): ShelfCheck {
  if (price === null) return { observed: null, usable: false, note: 'no shelf price bought' };
  if (currency && currency.toUpperCase() !== c.currency) return { observed: price, usable: false, note: `answered in ${currency}, not ${c.currency}` };
  if (price < c.plannedRetail * 0.2 || price > c.plannedRetail * 5) return { observed: price, usable: false, note: `${price} is outside a fifth to five times the planned ${c.plannedRetail}; not treated as a comparable` };
  return { observed: price, usable: true, note: `comparable sells for ${price} ${c.currency} against the planned ${c.plannedRetail}` };
}

export interface Decision {
  pick: string | null;
  action: 'order' | 'renegotiate' | 'no viable option';
  retailUsed: number;
  retailBasis: 'plan' | 'market (Telegraph shelf price)';
  marginPct: number | null;
  reasons: string[];
}

/** Choose: the cheapest landed option that arrives on time and has no unpriced blocking gap... Pure. */
export function decide(c: TradeCase, landed: Landed[], shelf: ShelfCheck): Decision {
  const reasons: string[] = [];
  const marketLower = shelf.usable && shelf.observed! < c.plannedRetail * 0.9;
  const retailUsed = marketLower ? shelf.observed! : c.plannedRetail;
  if (marketLower) reasons.push(`a comparable sells for ${shelf.observed} ${c.currency}, more than 10% under the planned ${c.plannedRetail}: margins use the market price`);
  const onTime = landed.filter((l) => l.onTime);
  for (const l of landed.filter((x) => !x.onTime)) reasons.push(`${l.optionId} arrives ${l.eta}, after the need-by date ${c.needBy}${l.delayDays ? ` (${l.delayDays} days of port waiting included)` : ''}`);
  const pool = (onTime.length ? onTime : landed).slice().sort((a, b) => a.perUnit.landed - b.perUnit.landed);
  const best = pool[0];
  if (!best) return { pick: null, action: 'no viable option', retailUsed, retailBasis: marketLower ? 'market (Telegraph shelf price)' : 'plan', marginPct: null, reasons };
  if (!onTime.length) reasons.push('no option arrives by the need-by date; the cheapest late option is shown');
  const spare = Math.round((Date.parse(`${c.needBy}T00:00:00Z`) - Date.parse(`${best.eta}T00:00:00Z`)) / 86_400_000);
  if (best.onTime && spare <= 3) reasons.push(`${best.optionId} arrives ${best.eta} with ${spare} day${spare === 1 ? '' : 's'} to spare before ${c.needBy}${best.delayDays ? `, after ${best.delayDays} days of bought port waiting` : ''}: book the earliest sailing and watch the ports`);
  for (const l of best.dutyLines.filter((x) => x.end && x.end < best.eta)) reasons.push(`${l.label} at ${l.pct}% ends ${l.end}, before the goods arrive (${best.eta}): the rate after it must be confirmed`);
  for (const g of best.gaps.filter((x) => x.kind === 'condition')) reasons.push(`order on condition: ${g.text}`);
  if (best.preferenceUpside) reasons.push(`if origin is proved under ${best.preferenceUpside.scheme}, duty falls to ${best.preferenceUpside.pct}% (saves ${best.preferenceUpside.perUnit} ${c.currency} a unit); not counted`);
  const m = marginPct(retailExVat(retailUsed, c.vatPct), best.perUnit.landed);
  const action: Decision['action'] = m >= c.minMarginPct ? 'order' : 'renegotiate';
  if (action === 'renegotiate') reasons.push(`margin ${m}% is below the ${c.minMarginPct}% policy at ${retailUsed} ${c.currency}`);
  return { pick: best.optionId, action, retailUsed, retailBasis: marketLower ? 'market (Telegraph shelf price)' : 'plan', marginPct: m, reasons };
}

/** FX exposure of the unpaid balance (paid at shipment) over the ECB's 90-day range. Pure. */
export function fxExposure(c: TradeCase, o: SourcingOption, l: Landed, fxNow: number, range: { min: number; max: number } | null) {
  const unpaidUsd = r2(c.quantity * o.fobUsd * (1 - c.depositPct / 100) + l.containers * l.freightUsdPer40);
  if (!range) return { unpaidUsd, costNow: r2(unpaidUsd * fxNow), worst: null, best: null, worstLandedPerUnit: null };
  const worstExtra = r2(unpaidUsd * (range.max - fxNow));
  const worstLanded = l.perUnit.landed + (worstExtra / c.quantity) * (1 + l.dutyPct / 100);
  return { unpaidUsd, costNow: r2(unpaidUsd * fxNow), worst: { rate: r4(range.max), extra: worstExtra }, best: { rate: r4(range.min), saving: r2(unpaidUsd * (fxNow - range.min)) }, worstLandedPerUnit: r4(worstLanded) };
}

/** Numbers in a text that are not among the facts (a check on the written brief). Pure. */
export function numbersNotInFacts(text: string, facts: unknown): string[] {
  const known = new Set<string>();
  const walk = (v: unknown) => {
    if (typeof v === 'number' && Number.isFinite(v)) {
      for (const d of [0, 1, 2, 3, 4]) known.add(Number(v.toFixed(d)).toString());
      known.add(Math.abs(v).toString());
    } else if (typeof v === 'string') for (const m of v.matchAll(/\d[\d,]*(?:\.\d+)?/g)) known.add(Number(m[0].replace(/,/g, '')).toString());
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(facts);
  const out: string[] = [];
  for (const m of text.matchAll(/\d[\d,]*(?:\.\d+)?/g)) {
    const n = Number(m[0].replace(/,/g, ''));
    if (!Number.isFinite(n) || n <= 31 && Number.isInteger(n)) continue; // small integers: list numbering, days of month
    if (!known.has(n.toString())) out.push(m[0]);
  }
  return [...new Set(out)];
}

// ---------------------------------------------------------------------------
// Monitor: what changed for an order since it was placed
// ---------------------------------------------------------------------------

export interface Change { severity: 'act' | 'watch' | 'info'; topic: string; text: string }

/** Duty, measure end dates and FX against the order's baseline. Pure. */
export function orderChanges(input: {
  eta: string; currency: string; baseDutyPct: number; nowDutyPct: number | null; nowLines: DutyLine[]; customsValuePerUnit: number; quantity: number;
  baseFx: number; nowFx: number | null; unpaidUsd: number; requirementDates: Array<{ id: string; date: string; text: string }>;
}): Change[] {
  const out: Change[] = [];
  if (input.nowDutyPct === null) out.push({ severity: 'watch', topic: 'tariff', text: 'the tariff could not be re-read; duty unchecked this cycle' });
  else if (Math.abs(input.nowDutyPct - input.baseDutyPct) > 1e-9) {
    const delta = (input.nowDutyPct - input.baseDutyPct) / 100 * input.customsValuePerUnit * input.quantity;
    out.push({ severity: 'act', topic: 'tariff', text: `duty moved from ${input.baseDutyPct}% to ${input.nowDutyPct}%: ${delta >= 0 ? '+' : ''}${r2(delta)} ${input.currency} on the order` });
  } else out.push({ severity: 'info', topic: 'tariff', text: `duty unchanged at ${input.nowDutyPct}%` });
  for (const l of input.nowLines) if (l.end && l.end < input.eta) out.push({ severity: 'act', topic: 'tariff', text: `${l.label} at ${l.pct}% ends ${l.end}, before the order arrives (${input.eta}): confirm the rate that follows it` });
  if (input.nowFx !== null) {
    const delta = r2(input.unpaidUsd * (input.nowFx - input.baseFx));
    const movePct = r2(((input.nowFx - input.baseFx) / input.baseFx) * 100);
    out.push({ severity: Math.abs(movePct) >= 2 ? 'act' : Math.abs(movePct) >= 0.5 ? 'watch' : 'info', topic: 'fx', text: `USD/${input.currency} ${r4(input.baseFx)} at order, ${r4(input.nowFx)} now (${movePct >= 0 ? '+' : ''}${movePct}%): unpaid $${input.unpaidUsd} now costs ${delta >= 0 ? '+' : ''}${delta} ${input.currency}` });
  }
  for (const d of input.requirementDates) if (d.date <= input.eta) out.push({ severity: 'watch', topic: 'requirement', text: `${d.text} (from ${d.date}; order arrives ${input.eta})` });
  return out;
}
