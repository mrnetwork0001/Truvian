/**
 * Global trade profitability and market access desk (Alibaba use case #58;
 * Telegraph Season II Mission 08: a priced intelligence ROI decision).
 *
 * decide(): for each example sourcing case, read the real tariff, origin rules,
 * FX, freight index and requirement pages; buy from Telegraph what only a live
 * specialist can say (port waiting times, a comparable's shelf price, an FX
 * check, news, a sanctions screen); compute landed cost, margin, FX exposure
 * and outstanding requirements per option; choose; and price what the bought
 * intelligence changed.
 *
 * monitor(): treat the latest decision's pick as a placed order and re-check
 * what can move under it.
 */
import { createBuyer, num, type Bought, type Buyer } from '../treasury/buyer.js';
import { askPinnedIntent, BLOCKED_MINER_IDS, intentRanking } from '../shield/telegraph.js';
import { recheckPage } from '../treasury/read.js';
import { CASES, REAL, PAPER, REQUIREMENTS, type Basis, type SourcingOption, type TradeCase } from './cases.js';
import { cross, fxRange, readEcb, readWci, type FreightIndex, type FxFacts } from './market.js';
import { decide, fxExposure, landedCost, naiveLanded, numbersNotInFacts, orderChanges, shelfCheck, addDays, CLEARANCE_DAYS, type Change, type Decision, type Landed, type OptionFacts } from './rules.js';
import { dutyFor, originVerdict, readCommodity, readOrigin, type Commodity, type DutyView, type OriginVerdict, type Service } from './tariff.js';
import { writeText, type BriefWriter } from './llm.js';
import type { LlmUse } from '../shield/commerce/llm.js';

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
/** "1 December" in the year of the assessment -> ISO date. Pure. */
export function isoFromDayMonth(dayMonth: string | null, year: string | null): string | null {
  const m = dayMonth?.match(/^(\d{1,2}) (\w+)$/);
  const mi = m ? MONTHS.indexOf(m[2]!.toLowerCase()) : -1;
  return m && mi >= 0 && year ? `${year}-${String(mi + 1).padStart(2, '0')}-${m[1]!.padStart(2, '0')}` : null;
}

const once = <T>(f: () => Promise<T>) => { let p: Promise<T> | null = null; return () => (p ??= f()); };
export const slackDays = (eta: string, needBy: string) => Math.round((Date.parse(`${needBy}T00:00:00Z`) - Date.parse(`${eta}T00:00:00Z`)) / 86_400_000);

/**
 * The Telegraph FX answer against the ECB cross. CURRENCY_EXCHANGE_CONVERT may give only the converted amount
 * (the rate is then amount out / amount in); FX_NOW asks "how many {key} one USD buys", and an answer in the
 * inverse unit (USD per EUR) is recognised as such. Pure.
 */
export function fxAnswer(b: Bought | undefined, ecb: number): { answered: number | null; deviationPct: number | null; status: 'agrees' | 'agrees (inverse quote)' | 'disagrees' | 'unanswered' } {
  if (!b?.ok) return { answered: null, deviationPct: null, status: 'unanswered' };
  let rate = num(b.fields, b.intent.startsWith('FX_NOW') ? 'rate' : 'exchange_rate');
  const amount = Number((b.params as Record<string, unknown>).amount);
  const converted = num(b.fields, 'converted_amount');
  if (rate === null && converted !== null && amount > 0) rate = converted / amount;
  if (rate === null || rate <= 0) return { answered: null, deviationPct: null, status: 'unanswered' };
  const dev = r2(((rate - ecb) / ecb) * 100);
  if (Math.abs(dev) <= 1.5) return { answered: rate, deviationPct: dev, status: 'agrees' };
  const inv = r2(((1 / rate - ecb) / ecb) * 100);
  if (Math.abs(inv) <= 1.5) return { answered: rate, deviationPct: inv, status: 'agrees (inverse quote)' };
  return { answered: rate, deviationPct: dev, status: 'disagrees' };
}

export interface PortAnswer { key: string; port: string; minerId: string | null; waitHours: number | null; vesselsWaiting: number | null; level: string | null; flags: string[] }

/** Port answers with what makes them weak evidence: the same figure for vessels and hours, or one figure repeated across ports by one miner. Pure. */
export function portAudit(answers: Bought[]): PortAnswer[] {
  const rows: PortAnswer[] = answers.map((b) => ({ key: b.key, port: String(b.params.port ?? ''), minerId: b.minerId, waitHours: waitHours(b), vesselsWaiting: num(b.fields, 'vessels_waiting'), level: b.fields?.congestion_level ? String(b.fields.congestion_level) : null, flags: [] }));
  for (const r of rows) {
    if (r.waitHours !== null && r.vesselsWaiting !== null && r.waitHours === r.vesselsWaiting) r.flags.push('vessels waiting equals hours waiting');
    const same = rows.filter((x) => x.minerId === r.minerId && x.waitHours !== null && x.waitHours === r.waitHours);
    if (same.length >= 3) r.flags.push(`miner ${r.minerId} gave ${r.waitHours} h for ${same.length} ports`);
    if (r.waitHours === null) r.flags.push('no usable wait');
  }
  return rows;
}

export interface Input { name: string; value: string; basis: Basis; source: string }

const portKey = (p: string) => `port-${p.toLowerCase().replace(/[^a-z]+/g, '-').replace(/-+$/, '')}`;
const portQuery = (p: string) => p.split(',')[0]!.trim() === 'Cat Lai' ? 'Cat Lai, Ho Chi Minh City' : p;

/** Hours waiting from a congestion answer, when sane (0 to 30 days). Pure. */
export function waitHours(b: Bought | undefined): number | null {
  if (!b?.ok) return null;
  const h = num(b.fields, 'wait_hours');
  return h !== null && h >= 0 && h <= 720 ? h : null;
}

interface CaseFacts {
  commodities: Map<string, Commodity | { error: string; url: string }>;
  duty: Map<string, DutyView | null>;
  origin: Map<string, OriginVerdict[]>;
  originUrls: Map<string, string>;
}

async function readCaseTariffs(c: TradeCase, cache: Map<string, Commodity | { error: string; url: string }>): Promise<CaseFacts> {
  const out: CaseFacts = { commodities: new Map(), duty: new Map(), origin: new Map(), originUrls: new Map() };
  for (const o of c.options) {
    const k = `${c.service}:${o.commodityCode}`;
    if (!cache.has(k)) cache.set(k, await readCommodity(c.service, o.commodityCode));
    const com = cache.get(k)!;
    out.commodities.set(o.id, com);
    const dv = 'error' in com ? null : dutyFor(com, o.origin);
    out.duty.set(o.id, dv);
    if (dv?.preference) {
      const r = await readOrigin(c.service, o.commodityCode, o.origin);
      out.originUrls.set(o.id, r.url);
      out.origin.set(o.id, 'error' in r ? [] : r.schemes.filter((s) => s.countries.includes(o.origin)).map((s) => originVerdict(s, c.productHeading, o.making)));
    } else out.origin.set(o.id, []);
  }
  return out;
}

export interface CaseResult {
  id: string;
  title: string;
  importer: string;
  product: string;
  quantity: number;
  currency: string;
  destination: string;
  tariffService: string;
  fx: { ecbDate: string | null; usdTo: number | null; range90d: ReturnType<typeof fxRange>; telegraph: { key: string; answered: number | null; deviationPct: number | null; status: string } | null };
  options: Array<{
    option: SourcingOption;
    tariff: { url: string; page: string; description: string; error: string | null };
    duty: DutyView | null;
    origin: OriginVerdict[];
    originUrl: string | null;
    landed: Landed;
    naiveLanded: number;
    marginAtPlanPct: number;
    fxExposure: ReturnType<typeof fxExposure>;
    telegraph: { originPort: string; originWaitHours: number | null; destWaitHours: number | null };
  }>;
  shelf: ReturnType<typeof shelfCheck> & { key: string };
  decision: Decision;
  /** The decision on the routed answers alone, before any pinned second opinion */
  firstOpinion: Decision;
  withoutTelegraph: Decision;
  naive: { pick: string; landed: number };
  sanctions: { key: string; name: string; why: string; matched: boolean | null; lists: unknown; ok: boolean } | null;
  news: { key: string; text: string | null; sources: unknown };
  roi: Roi;
  inputs: Input[];
  brief: { text: string | null; writer: BriefWriter | null; use: LlmUse | null; numbersNotInFacts: string[]; errors: string[] };
}

export interface Roi {
  telegraphUsd: number;
  asks: string[];
  naivePick: string;
  pick: string | null;
  /** Naive pick's real landed order cost minus the pick's, in the case currency */
  lossAvoided: number | null;
  /** Which facts moved the pick away from the naive one */
  publicSourceFindings: string[];
  telegraphChanged: string[];
  /** Currency value the Telegraph facts changed (a margin overstatement avoided, or the cost of switching to arrive on time) */
  telegraphValue: number | null;
  line: string;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export async function runDecide(opts: { budgetUsd: number; log: (s: string) => void; buyer?: Buyer; pinnedBuyer?: (minerId: string) => Buyer; cases?: TradeCase[]; secondOpinion?: boolean; replayedFrom?: string }) {
  const { log } = opts;
  const cases = opts.cases ?? CASES;
  const startedAt = new Date().toISOString();
  const orderDate = startedAt.slice(0, 10);
  const buyer = opts.buyer ?? createBuyer({ budgetUsd: opts.budgetUsd, maxInFlight: 2, log });
  // Pinned second opinions: one buyer per miner, sharing what is left of the budget
  const pinnedBuyers: Buyer[] = [];
  const pinned = { get bought() { return pinnedBuyers.flatMap((b) => b.bought); }, spentUsd: () => pinnedBuyers.reduce((s, b) => s + b.spentUsd(), 0) };
  const seconds = new Map<string, Bought>();
  const secondUsers = new Map<string, number>();
  const ranking = once(() => intentRanking('LIVE_PORT_CONGESTION_GENERAL'));
  const secondOpinion = async (key: string, port: string, firstMiner: string | null): Promise<Bought | null> => {
    const r = await ranking();
    const m = r.miners.find((x) => x.minerId !== firstMiner && !BLOCKED_MINER_IDS.has(x.minerId));
    if (!m) { log(`  second opinion ${key}: no other ranked miner (${r.error ?? 'none'})`); return null; }
    const left = opts.budgetUsd - buyer.spentUsd() - pinned.spentUsd();
    const pb = opts.pinnedBuyer ? opts.pinnedBuyer(m.minerId) : createBuyer({ budgetUsd: Math.max(0, left), maxInFlight: 1, log, askFn: (intent, params) => askPinnedIntent(m.minerId, intent, params) });
    pinnedBuyers.push(pb);
    return pb.ask(`${key}-second`, `Second opinion (pinned miner ${m.minerId}, rank ${m.rank} in epoch ${r.epoch}): vessels waiting and average wait at ${port} port`, 'LIVE_PORT_CONGESTION_GENERAL', { port });
  };

  // 1. Telegraph asks, queued first so they run while the public sources are read
  const asks = new Map<string, Promise<Bought>>();
  const ask = (key: string, label: string, intent: string, params: Record<string, unknown>) => {
    if (!asks.has(key)) asks.set(key, buyer.ask(key, label, intent, params, label));
    return key;
  };
  const caseAsks = new Map<string, string[]>();
  for (const c of cases) {
    const keys: string[] = [];
    for (const p of [...new Set([...c.options.map((o) => o.originPort), c.destinationPort])]) keys.push(ask(portKey(p), `Vessels waiting and average wait at ${portQuery(p)} port`, 'LIVE_PORT_CONGESTION_GENERAL', { port: portQuery(p) }));
    const usdTotal = Math.round(c.quantity * Math.min(...c.options.map((o) => o.fobUsd)));
    keys.push(c.currency === 'EUR'
      ? ask('fx-usd-eur', 'USD/EUR mid-market rate', 'FX_NOW_EUR', { currency: 'EUR' })
      : ask(`fx-usd-${c.currency.toLowerCase()}`, `Convert ${usdTotal} USD to ${c.currency}`, 'CURRENCY_EXCHANGE_CONVERT', { from_currency: 'USD', to_currency: c.currency, amount: usdTotal }));
    keys.push(ask(`shelf-${c.id}`, `Current price of ${c.shelfAsk.product} at ${c.shelfAsk.store}`, 'LIVE_SHELF_PRICE_GENERAL', { product: c.shelfAsk.product, store: c.shelfAsk.store }));
    keys.push(ask(`news-${c.id}`, `News: ${c.newsAsk}`, 'NEWS_SEARCH_GENERAL', { query: c.newsAsk }));
    if (c.screenAsk) keys.push(ask(`screen-${c.id}`, `Sanctions screen: ${c.screenAsk.name}`, 'SANCTIONS_SCREENING_MATCH_GENERAL', { name: c.screenAsk.name }));
    caseAsks.set(c.id, keys);
  }

  // 2. Public sources
  const [ecb, wci, pages] = await Promise.all([readEcb(), readWci(), Promise.all(REQUIREMENTS.map((r) => recheckPage(r.url, r.marker)))]);
  const tariffCache = new Map<string, Commodity | { error: string; url: string }>();
  const tariffs = new Map<string, CaseFacts>();
  for (const c of cases) tariffs.set(c.id, await readCaseTariffs(c, tariffCache));
  const bought = new Map<string, Bought>();
  for (const [k, p] of asks) bought.set(k, await p);
  log(`trade: ${bought.size} Telegraph answers (${[...bought.values()].filter((b) => b.ok).length} with fields), $${buyer.spentUsd()}`);
  const pssEffective = isoFromDayMonth(wci.pssEffective, wci.assessedOn?.slice(0, 4) ?? null);
  const pss = wci.pssAsiaEuropeUsd40 && pssEffective ? { range: wci.pssAsiaEuropeUsd40, effective: pssEffective } : null;

  // How many cases use each ask, to split shared asks' cost
  const users = new Map<string, number>();
  for (const keys of caseAsks.values()) for (const k of keys) users.set(k, (users.get(k) ?? 0) + 1);

  const results: CaseResult[] = [];
  for (const c of cases) {
    const t = tariffs.get(c.id)!;
    const fxNow = ecb.latest ? cross(ecb.latest, 'USD', c.currency) : null;
    if (fxNow === null) throw new Error(`no ECB rate for USD/${c.currency}: ${ecb.error ?? 'missing'}`);
    const range = fxRange(ecb.history, 'USD', c.currency);
    const fxKey = c.currency === 'EUR' ? 'fx-usd-eur' : `fx-usd-${c.currency.toLowerCase()}`;
    const fxB = bought.get(fxKey);
    const fxCheck = fxAnswer(fxB, fxNow);
    const fxAns = fxCheck.answered;
    const fxDev = fxCheck.deviationPct;
    const shelfB = bought.get(`shelf-${c.id}`);
    const shelf = { key: `shelf-${c.id}`, ...shelfCheck(c, shelfB?.ok ? num(shelfB.fields, 'price') : null, shelfB?.ok ? String(shelfB.fields?.currency ?? '') || null : null) };

    // Port waiting: the routed answer, or the larger of it and a pinned second opinion when one was bought
    const wait = (port: string) => {
      const first = waitHours(bought.get(portKey(port)));
      const second = seconds.get(portKey(port));
      const h2 = second ? waitHours(second) : null;
      return first === null ? h2 : h2 === null ? first : Math.max(first, h2);
    };
    const evaluate = (withTelegraph: boolean) => c.options.map((o) => {
      const facts: OptionFacts = {
        fx: fxNow, duty: t.duty.get(o.id) ?? null, origin: t.origin.get(o.id) ?? [], pss,
        originWaitHours: withTelegraph ? wait(o.originPort) : null,
        destWaitHours: withTelegraph ? wait(c.destinationPort) : null,
      };
      return { o, facts, landed: landedCost(c, o, facts, orderDate, REQUIREMENTS) };
    });
    let full = evaluate(true);
    const noTg = evaluate(false);
    let decision = decide(c, full.map((x) => x.landed), shelf);
    // The pick's timing rests on bought waiting times: when it has 3 days or less to spare, buy a second opinion
    // on its two ports from the best-ranked other miner (pinned) and decide again on the larger figures.
    const firstOpinion = decision;
    const pickedL = full.find((x) => x.o.id === decision.pick);
    const secondAsked: string[] = [];
    if (pickedL && opts.secondOpinion !== false && slackDays(pickedL.landed.eta, c.needBy) <= 3) {
      for (const port of [pickedL.o.originPort, c.destinationPort]) {
        const k = portKey(port);
        if (!seconds.has(k)) {
          const b = await secondOpinion(k, portQuery(port), bought.get(k)?.minerId ?? null);
          if (b) seconds.set(k, b);
        }
        if (seconds.has(k)) secondAsked.push(`${k}-second`);
      }
      full = evaluate(true);
      decision = decide(c, full.map((x) => x.landed), shelf);
    }
    const withoutTelegraph = decide(c, noTg.map((x) => x.landed), { observed: null, usable: false, note: 'Telegraph facts removed' });
    const naiveRank = c.options.map((o) => ({ id: o.id, v: naiveLanded(c, o, fxNow) })).sort((a, b) => a.v - b.v);
    const naive = { pick: naiveRank[0]!.id, landed: naiveRank[0]!.v };

    // ROI
    const landedOf = (id: string | null) => full.find((x) => x.o.id === id)?.landed ?? null;
    const naiveTrue = landedOf(naive.pick)!;
    const pickL = landedOf(decision.pick);
    const lossAvoided = pickL && decision.pick !== naive.pick ? r2(naiveTrue.orderTotal - pickL.orderTotal) : decision.pick === naive.pick ? 0 : null;
    const publicSourceFindings: string[] = [];
    const nt = naiveTrue;
    const naiveOpt = c.options.find((o) => o.id === naive.pick)!;
    if (nt.dutyPct !== naiveOpt.claimedDutyPct) publicSourceFindings.push(`${naive.pick}: the pro-forma's ${naiveOpt.claimedDutyPct}% (${naiveOpt.claimedDutyBasis}) is ${nt.dutyPct}% in the tariff (${nt.dutyLines.map((l) => `${l.pct}% ${l.kind}`).join(' + ')}; ${nt.preferenceNote})`);
    if (nt.pssAddedUsdPer40) publicSourceFindings.push(`${naive.pick}: freight quoted ${naiveOpt.freight.quotedOn} excludes the carriers' PSS of $${pss!.range[0]}-$${pss!.range[1]} per 40ft from ${pss!.effective} (Drewry WCI ${wci.assessedOn})`);
    for (const g of nt.gaps.filter((g) => g.kind !== 'info')) publicSourceFindings.push(`${naive.pick}: ${g.text}`);
    const telegraphChanged: string[] = [];
    let telegraphValue: number | null = null;
    if (withoutTelegraph.pick !== decision.pick) {
      const a = landedOf(withoutTelegraph.pick), b = landedOf(decision.pick);
      telegraphChanged.push(`pick ${withoutTelegraph.pick} -> ${decision.pick}: with the bought port waiting times ${withoutTelegraph.pick} arrives ${a?.eta}, after ${c.needBy}`);
      if (a && b) telegraphValue = r2(b.orderTotal - a.orderTotal);
    }
    if (withoutTelegraph.action !== decision.action || withoutTelegraph.retailUsed !== decision.retailUsed) {
      telegraphChanged.push(`retail basis ${withoutTelegraph.retailUsed} -> ${decision.retailUsed} ${c.currency} (bought shelf price), action ${withoutTelegraph.action} -> ${decision.action}, margin ${withoutTelegraph.marginPct}% -> ${decision.marginPct}%`);
      const overstated = r2((c.plannedRetail - decision.retailUsed) / (1 + c.vatPct / 100) * c.quantity);
      telegraphValue = (telegraphValue ?? 0) + overstated;
    }
    if (fxCheck.status === 'disagrees') telegraphChanged.push(`FX check disagreed with the ECB reference by ${fxDev}% (not used; ECB used)`);
    if (firstOpinion.pick !== decision.pick || firstOpinion.action !== decision.action) telegraphChanged.push(`the pinned second opinion on port waiting moved the decision from ${firstOpinion.action} ${firstOpinion.pick} to ${decision.action} ${decision.pick}`);
    const keys = [...caseAsks.get(c.id)!, ...secondAsked];
    for (const k of secondAsked) secondUsers.set(k, (secondUsers.get(k) ?? 0) + 1);
    const costOf = (k: string) => (k.endsWith('-second') ? (seconds.get(k.replace(/-second$/, ''))?.costUsd ?? 0) / (secondUsers.get(k) ?? 1) : (bought.get(k)?.costUsd ?? 0) / (users.get(k) ?? 1));
    const telegraphUsd = Math.round(keys.reduce((s, k) => s + costOf(k), 0) * 10_000) / 10_000;
    const sb0 = bought.get(`screen-${c.id}`);
    const roiLine = `Telegraph $${telegraphUsd} (${keys.length} facts, shared asks split). `
      + (lossAvoided ? `Quote-only pick ${naive.pick} would really land at ${nt.orderTotal} ${c.currency}; the desk's pick ${decision.pick} lands at ${pickL?.orderTotal} ${c.currency}: ${lossAvoided} ${c.currency} avoided, found in free public sources (tariff, origin rules, freight index, regulations). ` : 'The pick is the quote-only pick; nothing avoided. ')
      + (telegraphChanged.length ? `Bought facts changed the decision: ${telegraphChanged.join('; ')}${telegraphValue !== null ? ` (${telegraphValue} ${c.currency})` : ''}.` : `Bought facts changed no decision this run. What they added: ${[
        pickL ? `${pickL.delayDays} days of port waiting on the pick's lanes (arrival ${pickL.eta}, ${slackDays(pickL.eta, c.needBy)} days before the need-by date)` : null,
        secondAsked.length ? `a pinned second opinion on ${secondAsked.map((k) => k.replace(/^port-|-second$/g, '')).join(' and ')} (${secondAsked.map((k) => { const b = seconds.get(k.replace(/-second$/, '')); const h = waitHours(b); return h === null ? 'no usable figure' : `${h} h`; }).join(', ')}; the larger figure is used)` : null,
        `FX ${fxCheck.status} with the ECB`,
        shelf.usable ? `a comparable at ${shelf.observed} ${c.currency}` : `no usable shelf price (${shelf.note})`,
        c.screenAsk ? `sanctions screen of ${c.screenAsk.name}: ${sb0?.ok ? (sb0.fields?.matched === false ? 'no match' : 'see answer') : 'no answer'}` : null,
      ].filter(Boolean).join('; ')}.`);

    const sb = bought.get(`screen-${c.id}`);
    const nb = bought.get(`news-${c.id}`)!;
    const inputs: Input[] = [
      { name: 'Quantity, need-by date, planned retail, margin policy, payment terms', value: `${c.quantity} units by ${c.needBy}; ${c.plannedRetail} ${c.currency} incl. VAT; min margin ${c.minMarginPct}%; ${c.depositPct}% deposit`, basis: PAPER, source: 'example importer' },
      { name: 'Haulage, broker fee, insurance rate, clearance days', value: `${c.haulagePer40} ${c.currency}/40ft; ${c.brokerPerEntry} ${c.currency}/entry; ${c.insurancePct}%; ${CLEARANCE_DAYS} days`, basis: PAPER, source: 'example' },
      ...c.options.flatMap((o) => [
        { name: `${o.id} supplier quotation`, value: `${o.supplier}: FOB $${o.fobUsd}, ${o.productionDays} days, claims ${o.claimedDutyPct}% (${o.claimedDutyBasis}); making: ${o.making.construction}, non-originating ${o.making.nonOriginatingHeadings.join(', ') || 'none'} at ${o.making.nonOriginatingPct}%`, basis: PAPER, source: 'example quotation' },
        { name: `${o.id} forwarder quote`, value: `$${o.freight.usdPer40}/40ft ${o.originPort}-${c.destinationPort}, quoted ${o.freight.quotedOn}, ${o.freight.transitDays} days, ${o.freight.unitsPer40}/40ft`, basis: PAPER, source: 'example quotation' },
      ] as Input[]),
      ...c.options.map((o) => ({ name: `${o.id} tariff ${o.commodityCode}`, value: (() => { const l = full.find((x) => x.o.id === o.id)!.landed; return `${l.dutyPct}% (${l.dutyLines.map((d) => `${d.pct}% ${d.kind}`).join(' + ') || 'none'})`; })(), basis: REAL, source: (t.commodities.get(o.id) as Commodity | undefined)?.page ?? 'tariff unavailable' } as Input)),
      ...c.options.filter((o) => t.originUrls.has(o.id)).map((o) => ({ name: `${o.id} rules of origin`, value: full.find((x) => x.o.id === o.id)!.landed.preferenceNote, basis: REAL, source: t.originUrls.get(o.id)! } as Input)),
      { name: `USD/${c.currency}`, value: `${fxNow.toFixed(6)} on ${ecb.latest?.date}; 90-day range ${range?.min.toFixed(4)}-${range?.max.toFixed(4)}`, basis: REAL, source: ecb.source },
      { name: 'Freight index and PSS', value: wci.error ? `unavailable: ${wci.error}` : `WCI ${wci.assessedOn}: Shanghai-Rotterdam $${wci.shanghaiRotterdamUsd40}/40ft; PSS $${pss?.range.join('-')} from ${pss?.effective}`, basis: REAL, source: wci.source },
      ...REQUIREMENTS.filter((r) => r.caseIds.includes(c.id)).map((r) => ({ name: r.title, value: r.quote.slice(0, 160), basis: REAL, source: r.url } as Input)),
      { name: 'VAT rate', value: `${c.vatPct}%`, basis: REAL, source: c.vatSource },
      ...keys.map((k) => { const b = k.endsWith('-second') ? seconds.get(k.replace(/-second$/, ''))! : bought.get(k)!; return { name: `Telegraph: ${b.label}`, value: b.ok ? JSON.stringify(b.fields).slice(0, 200) : `no answer: ${b.error}`, basis: REAL, source: b.signal ?? b.intent } as Input; }),
    ];

    const res: CaseResult = {
      id: c.id, title: c.title, importer: c.importer, product: c.product, quantity: c.quantity, currency: c.currency, destination: c.destination,
      tariffService: c.service === 'xi' ? 'EU tariff via HMRC XI service' : 'UK Global Tariff (HMRC)',
      fx: { ecbDate: ecb.latest?.date ?? null, usdTo: fxNow, range90d: range, telegraph: fxB ? { key: fxKey, answered: fxAns, deviationPct: fxDev, status: fxCheck.status } : null },
      options: full.map(({ o, facts, landed }) => {
        const com = t.commodities.get(o.id)!;
        return {
          option: o,
          tariff: 'error' in com ? { url: com.url, page: com.url, description: '', error: com.error } : { url: com.url, page: com.page, description: com.description, error: null },
          duty: facts.duty, origin: facts.origin, originUrl: t.originUrls.get(o.id) ?? null, landed,
          naiveLanded: naiveLanded(c, o, fxNow),
          marginAtPlanPct: r2(((c.plannedRetail / (1 + c.vatPct / 100) - landed.perUnit.landed) / (c.plannedRetail / (1 + c.vatPct / 100))) * 100),
          fxExposure: fxExposure(c, o, landed, fxNow, range),
          telegraph: { originPort: o.originPort, originWaitHours: facts.originWaitHours, destWaitHours: facts.destWaitHours },
        };
      }),
      shelf, decision, firstOpinion, withoutTelegraph, naive,
      sanctions: c.screenAsk ? { key: `screen-${c.id}`, name: c.screenAsk.name, why: c.screenAsk.why, matched: sb?.ok ? (sb.fields?.matched === true || /^(true|yes|match)/i.test(String(sb.fields?.matched))) : null, lists: sb?.fields?.lists ?? null, ok: !!sb?.ok } : null,
      news: { key: `news-${c.id}`, text: nb.ok ? String(nb.fields?.answer ?? nb.fields?.brief ?? '').slice(0, 1500) || null : null, sources: nb.fields?.sources ?? null },
      roi: { telegraphUsd, asks: keys, naivePick: naive.pick, pick: decision.pick, lossAvoided, publicSourceFindings, telegraphChanged, telegraphValue, line: roiLine },
      inputs,
      brief: { text: null, writer: null, use: null, numbersNotInFacts: [], errors: [] },
    };
    results.push(res);
  }

  // 3. Buyer briefs, written by the model from the facts only
  for (const r of results) {
    const facts = {
      case: r.title, product: r.product, quantity: r.quantity, currency: r.currency, decision: r.decision, quoteOnlyPick: r.naive,
      options: r.options.map((o) => ({ id: o.option.id, origin: o.option.originName, fobUsd: o.option.fobUsd, claimedDutyPct: o.option.claimedDutyPct, dutyPct: o.landed.dutyPct, duty: o.landed.dutyLines.map((l) => `${l.pct}% ${l.kind}`), preference: o.landed.preferenceNote, landedPerUnit: o.landed.perUnit.landed, landedRange: o.landed.landedLowHigh, orderTotal: o.landed.orderTotal, eta: o.landed.eta, onTime: o.landed.onTime, marginAtPlanPct: o.marginAtPlanPct, gaps: o.landed.gaps.map((g) => g.text), fxWorstExtra: o.fxExposure.worst?.extra ?? null })),
      roi: r.roi, sanctions: r.sanctions, news: r.news.text?.slice(0, 600) ?? null,
    };
    const w = await writeText(
      'You write a buyer brief for an importer deciding a purchase order. Use ONLY the facts given; copy every number exactly as given (you may round money to 2 decimals); never add a number, a rate, a law or a date that is not in the facts. Plain English, no markdown headings, at most 230 words: the recommendation, why (landed cost, duty, origin rule, requirement gaps, timing), FX exposure in one sentence, what the quote-only view would have cost, and what the importer must still do.',
      JSON.stringify(facts),
    );
    if (w.text !== null) {
      r.brief = { text: w.text.trim(), writer: w.writer, use: w.use, numbersNotInFacts: numbersNotInFacts(w.text, facts), errors: [] };
    } else r.brief.errors = w.errors;
    log(`  brief ${r.id}: ${r.brief.writer ? `${r.brief.writer.model} via ${r.brief.writer.provider}` : `none (${r.brief.errors.join(' | ').slice(0, 160)})`}`);
  }

  return {
    version: 'truvian-trade/1' as const,
    useCase: 'Alibaba #58 Global Trade Profitability & Market Access Intelligence; Telegraph Season II Mission 08 (priced intelligence ROI decision)',
    mode: 'decide' as const,
    startedAt, finishedAt: new Date().toISOString(), orderDate,
    honesty: 'REAL (read on this run, cited): tariff measures and rules of origin (HMRC Online Trade Tariff API; the EU tariff through its XI service), ECB reference rates, the Drewry World Container Index page, requirement pages, and every Telegraph answer (escrow receipt and signal recorded). PAPER (examples we wrote): the importers, supplier quotations, forwarder quotes, retail plans, margin policies, haulage, broker and insurance costs. Supplier names are generic; no quotation came from a real company.',
    sources: { ecb: { source: ecb.source, latest: ecb.latest?.date ?? null, days: ecb.history.length, error: ecb.error }, wci: { ...wci, pssEffectiveIso: pssEffective } },
    requirements: REQUIREMENTS.map((r, i) => ({ ...r, recheck: pages[i]! })),
    cases: results,
    portAnswers: portAudit([...bought.values(), ...seconds.values()].filter((b) => b.intent === 'LIVE_PORT_CONGESTION_GENERAL')),
    telegraph: [...buyer.bought, ...pinned.bought],
    cost: { telegraphUsd: Math.round((buyer.spentUsd() + pinned.spentUsd()) * 1e6) / 1e6, asks: buyer.bought.length + pinned.bought.length, answered: [...buyer.bought, ...pinned.bought].filter((b) => b.ok).length, budgetUsd: opts.budgetUsd, replayedFrom: opts.replayedFrom ?? null },
  };
}

export type DecideReport = Awaited<ReturnType<typeof runDecide>>;

// ---------------------------------------------------------------------------
// Monitor
// ---------------------------------------------------------------------------

export async function runMonitor(base: DecideReport, opts: { budgetUsd: number; log: (s: string) => void; buyer?: Buyer }) {
  const { log } = opts;
  const startedAt = new Date().toISOString();
  const buyer = opts.buyer ?? createBuyer({ budgetUsd: opts.budgetUsd, maxInFlight: 2, log });
  const orders = base.cases.filter((c) => c.decision.pick && c.decision.action === 'order').map((c) => {
    const o = c.options.find((x) => x.option.id === c.decision.pick)!;
    const tc = CASES.find((x) => x.id === c.id)!;
    return { c, o, tc };
  });
  const asks = new Map<string, Promise<Bought>>();
  const ask = (key: string, label: string, intent: string, params: Record<string, unknown>) => { if (!asks.has(key)) asks.set(key, buyer.ask(key, label, intent, params, label)); return key; };
  for (const { o, tc } of orders) {
    ask(portKey(o.option.originPort), `Vessels waiting and average wait at ${portQuery(o.option.originPort)} port`, 'LIVE_PORT_CONGESTION_GENERAL', { port: portQuery(o.option.originPort) });
    ask(portKey(tc.destinationPort), `Vessels waiting and average wait at ${tc.destinationPort} port`, 'LIVE_PORT_CONGESTION_GENERAL', { port: tc.destinationPort });
    ask(`news-${tc.id}`, `News: ${tc.newsAsk}`, 'NEWS_SEARCH_GENERAL', { query: tc.newsAsk });
  }
  const [ecb, wci, pages] = await Promise.all([readEcb(), readWci(), Promise.all(REQUIREMENTS.map((r) => recheckPage(r.url, r.marker)))]);
  const bought = new Map<string, Bought>();
  for (const [k, p] of asks) bought.set(k, await p);

  const results = [];
  for (const { c, o, tc } of orders) {
    const com = await readCommodity(tc.service as Service, o.option.commodityCode);
    const dv = 'error' in com ? null : dutyFor(com, o.option.origin);
    const rate = dv ? (o.landed.preferenceArea ? dv.preferences.find((x) => x.area === o.landed.preferenceArea) ?? null : dv.thirdCountry) : null;
    const nowLines = dv ? [...(rate ? [rate] : []), ...dv.remedies] : [];
    const nowDuty = dv ? Math.round(nowLines.reduce((s, l) => s + l.pct, 0) * 10_000) / 10_000 : null;
    const fxNow = ecb.latest ? cross(ecb.latest, 'USD', tc.currency) : null;
    const ow = waitHours(bought.get(portKey(o.option.originPort)));
    const dw = waitHours(bought.get(portKey(tc.destinationPort)));
    const eta = addDays(base.orderDate, o.option.productionDays + o.option.freight.transitDays + ((ow ?? 0) + (dw ?? 0)) / 24 + CLEARANCE_DAYS);
    const reqDates = REQUIREMENTS.filter((r) => r.id === 'eu-machinery-2027' && r.caseIds.includes(tc.id)).map((r) => ({ id: r.id, date: '2027-01-20', text: 'Machinery Regulation (EU) 2023/1230 applies: the declaration of conformity must cite it' }));
    const changes: Change[] = orderChanges({
      eta, currency: tc.currency, baseDutyPct: o.landed.dutyPct, nowDutyPct: nowDuty, nowLines, customsValuePerUnit: o.landed.perUnit.customsValue, quantity: tc.quantity,
      baseFx: c.fx.usdTo!, nowFx: fxNow, unpaidUsd: o.fxExposure.unpaidUsd, requirementDates: reqDates,
    });
    if (eta !== o.landed.eta) changes.push({ severity: eta > tc.needBy ? 'act' : 'watch', topic: 'timing', text: `arrival moves from ${o.landed.eta} to ${eta} with the latest port waiting times (${ow ?? 'n/a'} h at ${o.option.originPort}, ${dw ?? 'n/a'} h at ${tc.destinationPort}); need-by ${tc.needBy}` });
    else changes.push({ severity: 'info', topic: 'timing', text: `arrival still ${eta} (need-by ${tc.needBy})` });
    const baseWci = base.sources.wci;
    if (!wci.error && (wci.assessedOn !== baseWci.assessedOn || wci.shanghaiRotterdamUsd40 !== baseWci.shanghaiRotterdamUsd40)) changes.push({ severity: 'watch', topic: 'freight', text: `Drewry WCI ${baseWci.assessedOn} -> ${wci.assessedOn}: Shanghai-Rotterdam $${baseWci.shanghaiRotterdamUsd40} -> $${wci.shanghaiRotterdamUsd40} per 40ft` });
    else changes.push({ severity: 'info', topic: 'freight', text: `freight index unchanged (WCI ${wci.assessedOn ?? 'unreadable'})` });
    for (const [i, r] of REQUIREMENTS.entries()) {
      if (!r.caseIds.includes(tc.id)) continue;
      const before = base.requirements[i]?.recheck, now = pages[i]!;
      if (now.markerFound === false) changes.push({ severity: 'watch', topic: 'requirement', text: `${r.title}: the page no longer carries "${r.marker}"; re-read it` });
      else if (before?.sha256 && now.sha256 && before.sha256 !== now.sha256) changes.push({ severity: 'info', topic: 'requirement', text: `${r.title}: page content changed since the order (marker still present)` });
    }
    const nb = bought.get(`news-${tc.id}`);
    results.push({
      caseId: tc.id, order: { option: o.option.id, supplier: o.option.supplier, orderedOn: base.orderDate, baseline: { dutyPct: o.landed.dutyPct, fx: c.fx.usdTo, eta: o.landed.eta, landedPerUnit: o.landed.perUnit.landed } },
      now: { dutyPct: nowDuty, dutyLines: nowLines, fx: fxNow, eta, originWaitHours: ow, destWaitHours: dw, tariffError: 'error' in com ? com.error : null },
      changes, news: nb?.ok ? String(nb.fields?.answer ?? nb.fields?.brief ?? '').slice(0, 1200) : null,
    });
  }
  const facts = results.map((r) => ({ order: r.caseId, option: r.order.option, changes: r.changes.filter((c) => c.severity !== 'info').map((c) => c.text) }));
  const w = await writeText('You summarise changes affecting open purchase orders for an importer. Use ONLY the facts; copy numbers exactly; at most 150 words; say for each order whether action is needed.', JSON.stringify(facts), 600);
  const summary = w.text !== null ? { text: w.text.trim(), writer: w.writer, use: w.use, numbersNotInFacts: numbersNotInFacts(w.text, facts), errors: [] as string[] } : { text: null, writer: null, use: null, numbersNotInFacts: [], errors: w.errors };
  return {
    version: 'truvian-trade-monitor/1' as const,
    useCase: base.useCase, mode: 'monitor' as const, startedAt, finishedAt: new Date().toISOString(),
    baseline: { startedAt: base.startedAt },
    honesty: 'The orders are PAPER: each is the pick of the baseline decision run, treated as placed on that run\'s date. Everything re-read on this run (tariff, ECB, Drewry, requirement pages, Telegraph answers) is REAL.',
    orders: results, summary,
    telegraph: buyer.bought,
    cost: { telegraphUsd: buyer.spentUsd(), asks: buyer.bought.length, answered: buyer.bought.filter((b) => b.ok).length, budgetUsd: opts.budgetUsd },
  };
}

export type MonitorReport = Awaited<ReturnType<typeof runMonitor>>;
export type { FreightIndex, FxFacts };
