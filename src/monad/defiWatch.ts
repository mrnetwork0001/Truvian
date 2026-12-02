/**
 * A DeFi watch agent that buys its intelligence from Telegraph and pays on Monad.
 *
 * Each cycle it buys one answer per watched fact through the Monad gateway
 * (lending yields, protocol TVL, a pool's liquidity, a price, a stablecoin's
 * supply), compares the new readings with the last cycle's, and writes
 * findings a treasury or trading desk can act on: a better yield for the same
 * asset elsewhere, a TVL or liquidity drop, a price move, a supply jump. Every
 * reading carries its Telegraph receipt and the Monad transaction that paid
 * for it, so the report is checkable line by line.
 *
 * Pure parts (rules) are separate from the buying, so they can be tested.
 */
import type { CheckResult, CheckSpec } from './chainCheck.js';
import type { AskResponse } from './client.js';

/** check: how the answer is verified before it is used (chainCheck.ts); none for facts with no on-chain reference here */
export type Watch = { key: string; check?: CheckSpec } & (
  | { kind: 'yield'; intent: 'CRYPTO_YIELD_RATE_GENERAL'; params: { project: string; symbol: string; chain: string } }
  | { kind: 'tvl'; intent: 'TVL_LOOKUP_GENERAL'; params: { protocol: string } }
  | { kind: 'price'; intent: 'CRYPTO_PRICE_USD'; params: { symbol: string } }
  | { kind: 'liquidity'; intent: 'LIQUIDITY_DEPTH_VERIFY_GENERAL'; params: { pool: string; chain: string } }
  | { kind: 'supply'; intent: 'TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL'; params: { token: string } }
);

/** The scored field each kind reads, and its unit. */
export const FIELD: Record<Watch['kind'], { field: string; unit: string }> = {
  yield: { field: 'supply_apy', unit: 'bps' },
  tvl: { field: 'tvl_usd', unit: 'USD' },
  price: { field: 'price_usd', unit: 'USD' },
  liquidity: { field: 'liquidity_usd', unit: 'USD' },
  supply: { field: 'total_supply', unit: 'tokens' },
};

export const DEFAULT_WATCHLIST: Watch[] = [
  { key: 'aave-v3 USDC Ethereum', kind: 'yield', intent: 'CRYPTO_YIELD_RATE_GENERAL', params: { project: 'aave-v3', symbol: 'USDC', chain: 'Ethereum' } },
  { key: 'compound-v3 USDC Ethereum', kind: 'yield', intent: 'CRYPTO_YIELD_RATE_GENERAL', params: { project: 'compound-v3', symbol: 'USDC', chain: 'Ethereum' } },
  { key: 'spark USDC Ethereum', kind: 'yield', intent: 'CRYPTO_YIELD_RATE_GENERAL', params: { project: 'sparklend', symbol: 'USDC', chain: 'Ethereum' } },
  { key: 'Aave TVL', kind: 'tvl', intent: 'TVL_LOOKUP_GENERAL', params: { protocol: 'aave' }, check: { method: 'answer-names-subject', field: 'protocol_or_chain', subject: 'aave' } },
  { key: 'Lido TVL', kind: 'tvl', intent: 'TVL_LOOKUP_GENERAL', params: { protocol: 'lido' }, check: { method: 'answer-names-subject', field: 'protocol_or_chain', subject: 'lido' } },
  { key: 'ETH price', kind: 'price', intent: 'CRYPTO_PRICE_USD', params: { symbol: 'ETH' }, check: { method: 'univ3-usdc-weth-price', pool: '0x88e6A0c2dDD26FEEb64F039a2c41296FcB3f5640', tolerancePct: 1 } },
  { key: 'Uniswap v3 USDC/WETH 0.05%', kind: 'liquidity', intent: 'LIQUIDITY_DEPTH_VERIFY_GENERAL', params: { pool: '0x88e6A0c2dDD26FEEb64F039a2c41296FcB3f5640', chain: 'ethereum' }, check: { method: 'univ3-usdc-weth-liquidity', pool: '0x88e6A0c2dDD26FEEb64F039a2c41296FcB3f5640', tolerancePct: 2 } },
  { key: 'USDC supply (Ethereum)', kind: 'supply', intent: 'TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL', params: { token: 'USDC 0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48 on Ethereum' }, check: { method: 'erc20-total-supply', token: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', decimals: 6, tolerancePct: 0.5 } },
];

/** Thresholds a finding needs. Defaults are conservative; a desk would set its own. */
export interface Policy {
  /** Same asset, another protocol pays at least this much more (bps) */
  yieldSpreadBps: number;
  /** A yield moved at least this much since the last cycle (bps) */
  yieldMoveBps: number;
  /** TVL fell at least this share since the last cycle */
  tvlDropPct: number;
  /** Price moved at least this share */
  priceMovePct: number;
  /** Pool liquidity fell at least this share */
  liquidityDropPct: number;
  /** Supply moved at least this share (mint or burn) */
  supplyMovePct: number;
}

export const DEFAULT_POLICY: Policy = { yieldSpreadBps: 50, yieldMoveBps: 25, tvlDropPct: 5, priceMovePct: 3, liquidityDropPct: 10, supplyMovePct: 1 };

export interface Reading {
  key: string;
  kind: Watch['kind'];
  intent: string;
  params: Record<string, unknown>;
  /** What the miner answered */
  answered: number | null;
  /** The value the agent accepted: the answer, unless the check rejected it */
  value: number | null;
  unit: string;
  /** The check against the chain, or null when this fact has no on-chain reference here */
  check: CheckResult | null;
  /** Set when the answer came in another unit and was converted (e.g. a yield in percent) */
  unitNote: string | null;
  minerId: string | null;
  telegraphReceipt: string | null;
  signal: string | null;
  telegraphUsd: number | null;
  paidUsd: number | null;
  monadTx: string | null;
  monadExplorer: string | null;
  error: string | null;
}

export interface Finding {
  severity: 'act' | 'watch';
  kind: 'yield-spread' | 'yield-move' | 'tvl-drop' | 'price-move' | 'liquidity-drop' | 'supply-move';
  subject: string;
  text: string;
  /** The readings the finding rests on */
  evidence: string[];
}

export function readingFrom(w: Watch, r: AskResponse | null, error: string | null, check: CheckResult | null = null): Reading {
  const raw = r?.answer?.[FIELD[w.kind].field];
  let answered = typeof raw === 'number' && Number.isFinite(raw) ? raw : typeof raw === 'string' && raw.trim() !== '' && Number.isFinite(Number(raw)) ? Number(raw) : null;
  // supply_apy is specified in basis points, but some miners answer in percent (3.03 for 303 bps,
  // seen 30 Nov from miner 9002). A lending yield under 50 bps (0.5%) is far below any real one,
  // so such a figure is read as percent and converted, and the reading says so.
  let unitNote: string | null = null;
  // A lending market never pays exactly 0 (or less) on a stablecoin it lists: seen 2 Dec, when a 0 for
  // sparklend produced a false "300 bps more" finding. Such an answer is no evidence.
  let zeroYield = false;
  if (w.kind === 'yield' && answered !== null && answered <= 0) { zeroYield = true; answered = null; }
  if (w.kind === 'yield' && answered !== null && answered > 0 && answered < 50) {
    unitNote = `answered ${answered} (percent); converted to ${Number((answered * 100).toFixed(4))} bps`;
    answered = Number((answered * 100).toFixed(4));
  }
  return {
    key: w.key, kind: w.kind, intent: w.intent, params: w.params, answered, value: check?.status === 'disagrees' ? null : answered, unit: FIELD[w.kind].unit, check, unitNote,
    minerId: r?.telegraph.minerId ?? null, telegraphReceipt: r?.telegraph.receipt?.hash ?? null, signal: r?.telegraph.signal ?? null,
    telegraphUsd: r?.telegraph.costUsd ?? null, paidUsd: r?.payment.priceUsd ?? null,
    monadTx: r?.payment.transaction ?? null, monadExplorer: r?.payment.explorer ?? null,
    error: error ?? (zeroYield ? 'rejected: a yield of 0 or less is not a reading' : r && answered === null ? `no ${FIELD[w.kind].field} in the answer` : check?.status === 'disagrees' ? `rejected: ${check.note}` : null),
  };
}

const pct = (now: number, before: number) => (before === 0 ? 0 : ((now - before) / before) * 100);
const usd = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;
const bps = (n: number) => `${(n / 100).toFixed(2)}%`;

/** Findings from this cycle's readings and the last cycle's. Pure. */
export function findings(now: Reading[], before: Reading[] | null, policy: Policy = DEFAULT_POLICY): Finding[] {
  const out: Finding[] = [];
  const prev = new Map((before ?? []).filter((r) => r.value !== null).map((r) => [r.key, r.value as number]));

  // Same asset on several protocols: is the money in the best one?
  const yields = now.filter((r) => r.kind === 'yield' && r.value !== null);
  const byAsset = new Map<string, Reading[]>();
  for (const r of yields) {
    const asset = `${String(r.params.symbol)} on ${String(r.params.chain)}`;
    byAsset.set(asset, [...(byAsset.get(asset) ?? []), r]);
  }
  for (const [asset, rs] of byAsset) {
    if (rs.length < 2) continue;
    const sorted = [...rs].sort((a, b) => (b.value as number) - (a.value as number));
    const best = sorted[0]!, worst = sorted[sorted.length - 1]!;
    const spread = (best.value as number) - (worst.value as number);
    if (spread >= policy.yieldSpreadBps) {
      out.push({
        severity: 'act', kind: 'yield-spread', subject: asset,
        text: `${asset}: ${best.params.project} pays ${bps(best.value as number)}, ${spread.toFixed(0)} bps more than ${worst.params.project} at ${bps(worst.value as number)}. Funds in ${worst.params.project} would earn more in ${best.params.project}.`,
        evidence: [best.key, worst.key],
      });
    }
  }

  for (const r of now) {
    if (r.value === null || !prev.has(r.key)) continue;
    const was = prev.get(r.key)!;
    const v = r.value;
    if (r.kind === 'yield' && Math.abs(v - was) >= policy.yieldMoveBps) {
      out.push({ severity: 'watch', kind: 'yield-move', subject: r.key, text: `${r.key} supply APY moved from ${bps(was)} to ${bps(v)} (${(v - was).toFixed(0)} bps).`, evidence: [r.key] });
    }
    if (r.kind === 'tvl' && pct(v, was) <= -policy.tvlDropPct) {
      out.push({ severity: 'act', kind: 'tvl-drop', subject: r.key, text: `${r.key} fell ${Math.abs(pct(v, was)).toFixed(1)}% since the last reading, from ${usd(was)} to ${usd(v)}. Check exposure before adding to it.`, evidence: [r.key] });
    }
    if (r.kind === 'price' && Math.abs(pct(v, was)) >= policy.priceMovePct) {
      out.push({ severity: 'watch', kind: 'price-move', subject: r.key, text: `${r.key} moved ${pct(v, was).toFixed(1)}%, from ${usd(was)} to ${usd(v)}.`, evidence: [r.key] });
    }
    if (r.kind === 'liquidity' && pct(v, was) <= -policy.liquidityDropPct) {
      out.push({ severity: 'act', kind: 'liquidity-drop', subject: r.key, text: `${r.key} liquidity fell ${Math.abs(pct(v, was)).toFixed(1)}%, from ${usd(was)} to ${usd(v)}: a large trade through it would now slip more.`, evidence: [r.key] });
    }
    if (r.kind === 'supply' && Math.abs(pct(v, was)) >= policy.supplyMovePct) {
      out.push({ severity: 'watch', kind: 'supply-move', subject: r.key, text: `${r.key} changed ${pct(v, was).toFixed(2)}% (${v > was ? 'minted' : 'burned'} ${Math.abs(v - was).toLocaleString('en-US', { maximumFractionDigits: 0 })} tokens).`, evidence: [r.key] });
    }
  }
  return out;
}

export interface CycleReport {
  version: 'truvian-defi-watch/1';
  startedAt: string;
  finishedAt: string;
  gateway: string;
  network: string;
  buyer: string;
  readings: Reading[];
  findings: Finding[];
  /** Compared against the cycle that started at this time, or null for the first */
  comparedWith: string | null;
  cost: { asks: number; answered: number; rejected: number; paidUsd: number; telegraphUsd: number };
}
