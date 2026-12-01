/**
 * Treasury risk rules (Ethereum use case #51). Pure: the facts come in, the
 * flags come out, so every rule is tested without the network
 * (src/scripts/test-treasury.ts).
 *
 * Severity:
 *  - act        a material risk the treasury should act on now
 *  - watch      a risk to monitor, or a cost to plan for
 *  - uncertain  the information is missing, stale or contradicted: investigate before relying on it
 *  - info       a fact the decision needs, not a risk by itself
 */
import { REDEMPTION, type Disclosure, type Holding, type Portfolio, type Symbol } from './assets.js';
import type { Agreement } from './buyer.js';

export type Severity = 'act' | 'watch' | 'uncertain' | 'info';
export interface Flag {
  severity: Severity;
  topic: 'peg' | 'redemption' | 'liquidity' | 'exposure' | 'concentration' | 'disclosure' | 'information' | 'settlement' | 'news' | 'bridge' | 'yield';
  subject: string;
  text: string;
  /** Keys of the facts the flag rests on */
  evidence: string[];
}

export interface PriceFact { key: string; chainlink: number | null; chainlinkAt: string | null; telegraph: Agreement; used: number | null }
export interface SupplyFact { key: string; chain: 'ethereum' | 'base'; chainWhole: number | null; telegraph: Agreement; issuance: 'issuer-native' | 'bridged' | 'unknown'; issuanceEvidence: string }
export interface AaveFact { key: string; chain: 'ethereum' | 'base'; chainApyPct: number | null; availableUsd: number | null; telegraph: Agreement }
/** answeredRaw is attested_reserve as answered; the intent specifies micro-units (1 whole unit = 1,000,000) */
export interface ReserveFact { key: string; answeredRaw: number | null; source: string | null; error: string | null }

/**
 * Read an attested_reserve answer: in micro-units as the intent specifies, or,
 * when that reading is below the supply on the chains checked but the number
 * itself is not, in whole units (a miner that ignored the unit). Pure.
 */
export function readReserve(raw: number | null, supplyOnChecked: number): { whole: number | null; unitNote: string | null } {
  if (raw === null) return { whole: null, unitNote: null };
  const micro = raw / 1e6;
  if (micro >= supplyOnChecked || raw < supplyOnChecked) return { whole: micro, unitNote: null };
  return { whole: raw, unitNote: `answered ${raw.toLocaleString('en-US')}, which in the intent's micro-units would be only ${Math.round(micro).toLocaleString('en-US')}; read as whole units` };
}

/** A source that aggregates supply figures is not a reserve attestation. Pure. */
export const AGGREGATOR = /\b(defi ?llama|coingecko|coinmarketcap|dune)\b/i;
export interface NewsFact { key: string; text: string | null; hits: string[] }
export interface DisclosureFact extends Disclosure { live: { status: number | null; markerFound: boolean | null; error: string | null } }
export interface PsmFact { pocketUsdc: number | null; tinPct: number | null; toutPct: number | null }

export interface CoinFacts {
  symbol: Symbol;
  price: PriceFact;
  supply: SupplyFact[];
  aave: AaveFact[];
  reserve: ReserveFact | null;
  news: NewsFact | null;
  disclosures: DisclosureFact[];
}

export interface PoolFact { key: string; label: string; chainUsd: number | null; perCoinUsd: Partial<Record<Symbol, number>>; telegraph: Agreement }
export interface SettleCost { chain: string; usdPerTransfer: number | null }

export interface MarketFacts {
  asOf: string;
  coins: Partial<Record<Symbol, CoinFacts>>;
  pools: PoolFact[];
  psm: PsmFact;
  /** Seconds a withdrawal from Base waits on Ethereum after it is proven (OptimismPortal), null if unread */
  baseWithdrawalDelaySec: number | null;
  settlement: SettleCost[];
}

export const RULES = {
  pegWatchPct: 0.3,
  pegActPct: 1,
  disclosureStaleDays: 45,
  psmWatchSharePct: 25,
  aaveActSharePct: 50,
  newsWords: /\b(de-?peg\w*|freez\w*|frozen|hack\w*|exploit\w*|lawsuit|sued|sanction\w*|halt\w*|paus\w*|investigat\w*|bankrupt\w*|insolven\w*|enforcement|SEC charges?|illicit|shrinks?|outflows?|exits|crunch|run on|bank run)\b/gi,
};

/** Aave's currentLiquidityRate (RAY, APR) as an APY in percent, compounded per second. Pure. */
export function aaveApyPct(liquidityRateRay: bigint): number {
  const apr = Number(liquidityRateRay) / 1e27;
  const s = 31_536_000;
  return ((1 + apr / s) ** s - 1) * 100;
}

/** A per-second RAY rate (Sky's ssr/dsr) as an APY in percent. Pure. */
export function perSecondApyPct(rateRay: bigint): number {
  return ((Number(rateRay) / 1e27) ** 31_536_000 - 1) * 100;
}

/** A yield answered in basis points (the intent's unit) or in percent (seen from some miners): percent. Pure. */
export function yieldAnswerPct(v: number | null): number | null {
  if (v === null || !Number.isFinite(v) || v < 0) return null;
  return v > 0 && v < 50 ? v : v / 100;
}

/** The words in a news answer a treasury must look into. Pure. */
export function newsHits(text: string | null): string[] {
  if (!text) return [];
  return [...new Set([...text.matchAll(RULES.newsWords)].map((m) => m[0].toLowerCase()))];
}

const usd = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;
const pct = (n: number, d = 2) => `${n.toFixed(d)}%`;
const holdingName = (h: Holding) => `${h.symbol} on ${h.chain === 'ethereum' ? 'Ethereum' : 'Base'}${h.venue === 'aave-v3' ? ' (supplied to Aave v3)' : ''}`;

function daysBetween(asOf: string, today: string): number {
  const a = Date.parse(asOf.length === 7 ? `${asOf}-28` : asOf);
  return Math.floor((Date.parse(today) - a) / 86_400_000);
}

/** Flags about one coin's information itself (contradicted or missing answers, stale disclosures). Pure. */
export function informationFlags(c: CoinFacts, today: string): Flag[] {
  const out: Flag[] = [];
  const fact = (label: string, key: string, a: Agreement) => {
    if (a.status === 'disagrees') out.push({ severity: 'uncertain', topic: 'information', subject: c.symbol, text: `${label}: the Telegraph answer (${a.answered}) differs from the chain (${a.chain}) by ${a.deviationPct}% (tolerance ${a.tolerancePct}%); the answer was rejected and the chain value used.`, evidence: [key] });
    if (a.status === 'unanswered') out.push({ severity: 'uncertain', topic: 'information', subject: c.symbol, text: `${label}: no usable Telegraph answer; ${a.chain === null ? 'and the chain could not be read either, so this fact is unknown' : 'the chain value is used alone, with no independent second source'}.`, evidence: [key] });
  };
  fact(`${c.symbol} price`, c.price.key, c.price.telegraph);
  for (const s of c.supply) fact(`${c.symbol} supply on ${s.chain}`, s.key, s.telegraph);
  for (const y of c.aave) if (y.telegraph.answered !== null || y.telegraph.status === 'unanswered') fact(`${c.symbol} Aave v3 supply APY on ${y.chain}`, y.key, y.telegraph);
  for (const d of c.disclosures) {
    if (d.asOf === null) out.push({ severity: 'uncertain', topic: 'disclosure', subject: c.symbol, text: `${c.symbol} ${d.topic}: the page gives no date for "${d.quote.slice(0, 90)}" (${d.url}).`, evidence: [d.url] });
    else if (d.topic === 'attestation' && daysBetween(d.asOf, today) > RULES.disclosureStaleDays) out.push({ severity: 'watch', topic: 'disclosure', subject: c.symbol, text: `${c.symbol}: the latest attestation linked is ${d.asOf}, ${daysBetween(d.asOf, today)} days old (${d.url}).`, evidence: [d.url] });
    if (d.live.status !== null && d.live.status >= 400) out.push({ severity: 'uncertain', topic: 'disclosure', subject: c.symbol, text: `${d.url} answered HTTP ${d.live.status} on this run; the disclosure could not be re-read.`, evidence: [d.url] });
  }
  if (c.reserve) {
    const onChecked = c.supply.reduce((t, s) => t + (s.chainWhole ?? 0), 0);
    const { whole, unitNote } = readReserve(c.reserve.answeredRaw, onChecked);
    const src = c.reserve.source ?? 'not named';
    const note = unitNote ? ` (${unitNote})` : '';
    if (whole === null) out.push({ severity: 'uncertain', topic: 'information', subject: c.symbol, text: `${c.symbol} reserve attestation: no usable Telegraph answer${c.reserve.error ? ` (${c.reserve.error.slice(0, 120)})` : ''}.`, evidence: [c.reserve.key] });
    else if (AGGREGATOR.test(src)) out.push({ severity: 'uncertain', topic: 'information', subject: c.symbol, text: `${c.symbol} reserve attestation answered ${usd(whole)}${note}, but its source is "${src}", a supply aggregator, not an attestation: it restates circulating supply and says nothing about reserves. Use the issuer's own report.`, evidence: [c.reserve.key] });
    else if (onChecked > 0 && whole < onChecked) out.push({ severity: 'uncertain', topic: 'information', subject: c.symbol, text: `${c.symbol} reserve attestation answered ${usd(whole)}${note} (source: ${src}), less than the ${usd(onChecked)} on Ethereum and Base alone: the answer is stale, partial or wrong. Use the issuer's own report.`, evidence: [c.reserve.key, ...c.supply.map((s) => s.key)] });
    else out.push({ severity: unitNote ? 'uncertain' : 'info', topic: 'information', subject: c.symbol, text: `${c.symbol} reserve attestation answered ${usd(whole)}${note} (source: ${src}), at least the ${usd(onChecked)} on Ethereum and Base; the issuer's own report is the authority.`, evidence: [c.reserve.key] });
  }
  if (c.news && c.news.hits.length) out.push({ severity: 'watch', topic: 'news', subject: c.symbol, text: `${c.symbol} news mentions ${c.news.hits.map((h) => `"${h}"`).join(', ')}: read before adding exposure. "${(c.news.text ?? '').slice(0, 200)}"`, evidence: [c.news.key] });
  return out;
}

/**
 * One miner giving the same figure (within 0.05%) for different questions,
 * e.g. the same "total supply" for USDC, USDT and DAI: it is not answering the
 * question asked, so none of those answers can be trusted. Pure.
 */
export function repeatedAnswers(items: Array<{ key: string; subject: string; minerId: string | null; answered: number | null }>): Flag[] {
  const out: Flag[] = [];
  const byMiner = new Map<string, typeof items>();
  for (const i of items) if (i.minerId && i.answered !== null && i.answered > 0) byMiner.set(i.minerId, [...(byMiner.get(i.minerId) ?? []), i]);
  for (const [miner, list] of byMiner) {
    const seen = new Set<string>();
    for (const a of list) {
      if (seen.has(a.key)) continue;
      const same = list.filter((b) => Math.abs(b.answered! - a.answered!) / a.answered! <= 0.0005);
      const subjects = [...new Set(same.map((s) => s.subject))];
      if (subjects.length < 2) continue;
      for (const s of same) seen.add(s.key);
      out.push({ severity: 'uncertain', topic: 'information', subject: `miner ${miner}`, text: `Miner ${miner} answered about ${Math.round(a.answered!).toLocaleString('en-US')} for ${subjects.join(', ')} alike: one figure for ${subjects.length} different questions, so it is not answering the question asked. All ${same.length} of these answers were rejected.`, evidence: same.map((s) => s.key) });
    }
  }
  return out;
}

/** The flags for one portfolio. Pure. */
export function assessPortfolio(p: Portfolio, m: MarketFacts): { flags: Flag[]; totals: { usd: number; byIssuer: Record<string, number>; byChain: Record<string, number> } } {
  const flags: Flag[] = [];
  const total = p.holdings.reduce((t, h) => t + h.usd, 0);
  const byIssuer: Record<string, number> = {};
  const byChain: Record<string, number> = {};
  for (const h of p.holdings) {
    const issuer = h.symbol === 'DAI' || h.symbol === 'USDS' ? 'Sky' : h.symbol;
    byIssuer[issuer] = (byIssuer[issuer] ?? 0) + h.usd;
    byChain[h.chain] = (byChain[h.chain] ?? 0) + h.usd;
  }
  for (const [issuer, v] of Object.entries(byIssuer)) {
    const share = (v / total) * 100;
    if (share > p.policy.maxIssuerSharePct) flags.push({ severity: 'watch', topic: 'concentration', subject: issuer, text: `${pct(share, 1)} of the portfolio depends on one issuer (${issuer}), above the policy's ${p.policy.maxIssuerSharePct}%.`, evidence: [] });
  }

  for (const h of p.holdings) {
    const name = holdingName(h);
    const c = m.coins[h.symbol];
    const r = REDEMPTION[h.symbol];
    // Peg
    const px = c?.price.used ?? null;
    if (px === null) flags.push({ severity: 'uncertain', topic: 'peg', subject: name, text: `${name}: no price could be established (no Chainlink read and no agreeing Telegraph answer).`, evidence: c ? [c.price.key] : [] });
    else {
      const dev = Math.abs(px - 1) * 100;
      if (dev >= RULES.pegActPct) flags.push({ severity: 'act', topic: 'peg', subject: name, text: `${name} trades at $${px.toFixed(4)}, ${pct(dev)} off its peg: ${usd(h.usd * (1 - px))} of value at risk on this holding.`, evidence: [c!.price.key] });
      else if (dev >= RULES.pegWatchPct) flags.push({ severity: 'watch', topic: 'peg', subject: name, text: `${name} trades at $${px.toFixed(4)}, ${pct(dev)} off its peg.`, evidence: [c!.price.key] });
    }
    // Redemption
    if (p.policy.mustRedeemDirect && !r.direct) flags.push({ severity: 'act', topic: 'redemption', subject: name, text: `${name}: the policy requires redemption with the issuer, and ${h.symbol} has none (${r.route}).`, evidence: [] });
    if (r.minUsd !== null && h.usd < r.minUsd) flags.push({ severity: 'act', topic: 'redemption', subject: name, text: `${name}: ${usd(h.usd)} is below ${h.symbol}'s ${usd(r.minUsd)} redemption minimum, so it cannot be redeemed with the issuer; it can only be sold in the market.`, evidence: [] });
    const fee = r.feeUsd(h.usd);
    if (fee !== null && fee > 0) flags.push({ severity: 'info', topic: 'redemption', subject: name, text: `${name}: redeeming it with ${r.route} costs ${usd(fee)} (${pct((fee / h.usd) * 100, 3)}), for ${r.who}.`, evidence: [] });
    else if (r.direct) flags.push({ severity: 'info', topic: 'redemption', subject: name, text: `${name}: redeemable with ${r.route} by ${r.who}; fee ${fee === 0 ? 'none' : 'not stated on the issuer page read'}.`, evidence: [] });
    if (!r.direct && m.psm.pocketUsdc !== null) {
      const share = (h.usd / m.psm.pocketUsdc) * 100;
      const sev: Severity = share > 100 ? 'act' : share > RULES.psmWatchSharePct ? 'watch' : 'info';
      flags.push({ severity: sev, topic: 'redemption', subject: name, text: `${name}: the exit to USDC is the LitePSM, which holds ${usd(m.psm.pocketUsdc)} USDC now (fees in ${m.psm.tinPct ?? '?'}%, out ${m.psm.toutPct ?? '?'}%); this holding is ${pct(share, 1)} of it.`, evidence: ['psm'] });
    }
    // Issuance on this chain
    const dep = c?.supply.find((s) => s.chain === h.chain);
    if (dep?.issuance === 'bridged') flags.push({ severity: 'watch', topic: 'bridge', subject: name, text: `${name} is a bridged token (${dep.issuanceEvidence}), not issued on Base by ${h.symbol}'s issuer: redemption first needs a withdrawal to Ethereum${m.baseWithdrawalDelaySec !== null ? `, which waits at least ${(m.baseWithdrawalDelaySec / 3600).toFixed(0)} h after it is proven (Base portal)` : ''}, and the holding carries the bridge's risk.`, evidence: [dep.key] });
    if (dep?.issuance === 'unknown') flags.push({ severity: 'uncertain', topic: 'bridge', subject: name, text: `${name}: how this token is issued on Base could not be read on chain (${dep.issuanceEvidence}); find out before relying on redemption.`, evidence: [dep.key] });
    // Exit liquidity through Ethereum pools
    if (h.chain === 'ethereum' && h.venue === 'wallet') {
      const depth = m.pools.reduce((t, pl) => t + (pl.perCoinUsd[h.symbol] ?? 0), 0);
      if (depth > 0) {
        const share = (h.usd / depth) * 100;
        if (share > p.policy.maxPoolSharePct) flags.push({ severity: 'watch', topic: 'liquidity', subject: name, text: `${name}: selling it through the measured DEX pools would take ${pct(share, 1)} of the ${usd(depth)} of ${h.symbol} they hold (policy ${p.policy.maxPoolSharePct}%); expect slippage, and use redemption or OTC instead.`, evidence: m.pools.filter((pl) => pl.perCoinUsd[h.symbol]).map((pl) => pl.key) });
      }
    }
    // Protocol exposure (Aave)
    if (h.venue === 'aave-v3') {
      const a = c?.aave.find((x) => x.chain === h.chain);
      if (!a || a.availableUsd === null) flags.push({ severity: 'uncertain', topic: 'exposure', subject: name, text: `${name}: Aave's available liquidity could not be read, so whether this position can be withdrawn now is unknown.`, evidence: a ? [a.key] : [] });
      else {
        const share = (h.usd / a.availableUsd) * 100;
        const sev: Severity = share > RULES.aaveActSharePct ? 'act' : share > p.policy.maxAaveSharePct ? 'watch' : 'info';
        flags.push({ severity: sev, topic: 'exposure', subject: name, text: `${name}: Aave v3 has ${usd(a.availableUsd)} of ${h.symbol} available to withdraw now; this position is ${pct(share, 1)} of it${a.chainApyPct !== null ? `, earning ${pct(a.chainApyPct)} APY (read from Aave)` : ''}. Smart-contract and utilisation risk of Aave apply.`, evidence: [a.key] });
      }
    }
  }
  for (const s of m.settlement) if (s.usdPerTransfer !== null && byChain[s.chain]) flags.push({ severity: 'info', topic: 'settlement', subject: s.chain, text: `Moving a holding on ${s.chain} costs about $${s.usdPerTransfer.toFixed(s.usdPerTransfer < 0.01 ? 5 : 3)} per USDC transfer now.`, evidence: [`gas-${s.chain}`] });

  const order: Record<Severity, number> = { act: 0, watch: 1, uncertain: 2, info: 3 };
  flags.sort((a, b) => order[a.severity] - order[b.severity]);
  return { flags, totals: { usd: total, byIssuer, byChain } };
}
