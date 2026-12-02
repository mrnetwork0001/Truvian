/**
 * Pre-trade check for a swap on a Solana mainnet pool, sold per call.
 *
 * An agent about to swap `tradeUsd` into `mint` through `pool` asks three things:
 *
 *   1. How deep is the pool?   LIQUIDITY_DEPTH_VERIFY_GENERAL, pinned to Steady's miner
 *                              (node 7420317), which reads Orca, Raydium and Meteora pools
 *                              on Solana. Turned into an estimated price impact.
 *   2. Is the supply what it   TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL, pinned to Truvian's miner
 *      claims to be?           (node 8453), checked against the mint read directly below.
 *   3. What can the issuer     The mint account itself, read from two mainnet RPC providers
 *      do to the tokens?       at finalized (freeze and mint authorities, Token-2022
 *                              extensions such as a permanent delegate or a transfer hook).
 *
 * Decision: BLOCK when any finding blocks, REVIEW when any needs a person,
 * else GO. The price impact is a constant-product estimate (half the pool's
 * USD liquidity on each side); a concentrated-liquidity pool can be deeper or
 * shallower at the current price, and the report says so.
 */
import type { TypedAnswer } from '../shield/telegraph.js';
import { mintRestrictions, type MintRead } from '../shield/solana.js';
import type { TelegraphLine } from './ledger.js';

export const STEADY_LIQUIDITY_NODE = '6203'; // registration id (its YAML id 7420317 was retired by the node on 2 Dec)
export const TRUVIAN_MINER_NODE = '6194'; // registration id (YAML id 8453 retired on 2 Dec)

/** Stablecoins whose issuer is expected to keep a freeze authority (Solana mainnet). */
const REGULATED_STABLES = new Set([
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', // USDC
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', // USDT
  '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo', // PYUSD
]);

export const PRETRADE_POLICY = {
  /** Estimated price impact (percent) up to which a trade is GO */
  impactGoPct: 1,
  /** Above this it is BLOCK; between the two, REVIEW */
  impactBlockPct: 3,
  /** Miner supply vs chain supply, relative difference (percent) tolerated */
  supplyTolerancePct: 0.1,
} as const;

export interface PretradeRequest {
  pool: string;
  mint: string;
  tradeUsd: number;
  /** For the supply question; the mint address is always sent too */
  symbol: string | null;
}

export class PretradeInputError extends Error {}

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function normalizePretradeRequest(raw: unknown): PretradeRequest {
  const b = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const pool = String(b.pool ?? '').trim();
  const mint = String(b.mint ?? '').trim();
  if (!BASE58.test(pool)) throw new PretradeInputError('pool must be the base58 address of a Solana mainnet pool (Orca Whirlpool, Raydium AMM v4, CLMM or CPMM, Meteora DLMM)');
  if (!BASE58.test(mint)) throw new PretradeInputError('mint must be the base58 address of the token you are buying');
  const tradeUsd = Number(b.tradeUsd);
  if (!Number.isFinite(tradeUsd) || tradeUsd <= 0 || tradeUsd > 100_000_000) throw new PretradeInputError('tradeUsd must be a positive number of US dollars');
  const symbol = typeof b.symbol === 'string' && /^[A-Za-z0-9.$_-]{1,16}$/.test(b.symbol.trim()) ? b.symbol.trim() : null;
  return { pool, mint, tradeUsd, symbol };
}

export type Level = 'ok' | 'info' | 'review' | 'block';
export interface PretradeFinding {
  key: string;
  level: Level;
  title: string;
  detail: string;
}

export type PretradeDecision = 'GO' | 'REVIEW' | 'BLOCK';

export interface PretradeReport {
  kind: 'solana-pretrade';
  chain: 'solana';
  pool: string;
  mint: string;
  tradeUsd: number;
  decision: PretradeDecision;
  decisionRule: string;
  findings: PretradeFinding[];
  liquidity: { liquidityUsd: number | null; impactPct: number | null; model: string; minerNode: string; minerId: string | null; error: string | null };
  supply: { answered: number | null; onChain: string | null; diffPct: number | null; minerNode: string; minerId: string | null; error: string | null };
  token: { program: string | null; decimals: number | null; mintAuthority: string | null; freezeAuthority: string | null; extensions: string[]; slot: number | null; sources: string[]; error: string | null };
  telegraph: Array<TelegraphLine & { node: string; signal: string | null; latencyMs: number; ok: boolean }>;
  policy: typeof PRETRADE_POLICY;
}

export interface PretradeDeps {
  askPinned(minerId: string, intent: string, params: Record<string, unknown>): Promise<TypedAnswer>;
  readMint(mint: string): Promise<MintRead>;
}

/** Constant-product estimate: the trade against half the pool's USD liquidity. */
export function estimateImpactPct(tradeUsd: number, liquidityUsd: number): number {
  const side = liquidityUsd / 2;
  return Number(((tradeUsd / (side + tradeUsd)) * 100).toFixed(4));
}

function num(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
}

const fmtUsd = (n: number) => `$${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;

/** Pure: findings and a decision from what came back. */
export function judgePretrade(req: PretradeRequest, liq: TypedAnswer | null, sup: TypedAnswer | null, mint: MintRead | null, mintError: string | null): Omit<PretradeReport, 'telegraph'> {
  const findings: PretradeFinding[] = [];
  const P = PRETRADE_POLICY;

  // 1. Liquidity and impact
  const liquidityUsd = liq?.ok ? num(liq.fields?.liquidity_usd) : null;
  let impactPct: number | null = null;
  if (liquidityUsd === null || liquidityUsd <= 0) {
    findings.push({ key: 'liquidity', level: 'review', title: 'No liquidity reading', detail: `Steady's miner (node ${STEADY_LIQUIDITY_NODE}) returned no liquidity for pool ${req.pool}${liq?.error ? `: ${liq.error}` : ''}. The trade's price impact is unknown.` });
  } else {
    impactPct = estimateImpactPct(req.tradeUsd, liquidityUsd);
    const level: Level = impactPct > P.impactBlockPct ? 'block' : impactPct > P.impactGoPct ? 'review' : 'ok';
    findings.push({ key: 'liquidity', level, title: `Estimated price impact ${impactPct.toFixed(2)}%`,
      detail: `The pool holds ${fmtUsd(liquidityUsd)} of liquidity (Steady's miner, node ${STEADY_LIQUIDITY_NODE}). A ${fmtUsd(req.tradeUsd)} trade against half of it moves the price about ${impactPct.toFixed(2)}% (constant-product estimate; GO up to ${P.impactGoPct}%, BLOCK above ${P.impactBlockPct}%).` });
  }

  // 3. The mint itself (read before the supply comparison needs it)
  if (!mint) {
    findings.push({ key: 'mint_unread', level: 'review', title: 'Mint not read', detail: `The mint could not be read from Solana mainnet: ${mintError ?? 'unknown error'}.` });
  } else if (!mint.isMint) {
    findings.push({ key: 'not_a_mint', level: 'block', title: 'Not a token mint', detail: `${req.mint} is not an SPL token or Token-2022 mint on Solana mainnet.` });
  } else {
    for (const r of mintRestrictions(mint)) {
      let level: Level = r.level;
      let detail = r.detail;
      // For a buyer of a token that is not a regulated stablecoin, a live freeze authority
      // means the issuer can lock what is bought: a honeypot pattern, worth a person's look.
      if (r.key === 'freeze_authority' && !REGULATED_STABLES.has(req.mint)) {
        level = 'review';
        detail = `Freeze authority ${mint.freezeAuthority} can freeze the account you buy into, so you may not be able to sell. Regulated stablecoins keep one; most other tokens revoke it.`;
      }
      findings.push({ key: r.key, level, title: r.title, detail });
    }
    if (!mint.freezeAuthority && !mint.mintAuthority && mint.extensions.length === 0) {
      findings.push({ key: 'mint_clean', level: 'ok', title: 'No issuer powers left', detail: 'Mint and freeze authorities are revoked and the mint has no extensions.' });
    }
  }

  // 2. Supply: the miner's answer against the mint read
  const answered = sup?.ok ? num(sup.fields?.total_supply) : null;
  const onChain = mint?.isMint ? mint.supply : null;
  let diffPct: number | null = null;
  if (answered === null) {
    findings.push({ key: 'supply', level: 'info', title: 'No supply answer', detail: `Truvian's miner (node ${TRUVIAN_MINER_NODE}) returned no supply${sup?.error ? `: ${sup.error}` : ''}; the chain read stands alone.` });
  } else if (onChain !== null) {
    const chainNum = Number(onChain);
    diffPct = chainNum === 0 ? (answered === 0 ? 0 : 100) : Number((Math.abs(answered - chainNum) / chainNum * 100).toFixed(6));
    const agrees = diffPct <= P.supplyTolerancePct;
    findings.push({ key: 'supply', level: agrees ? 'ok' : 'review', title: agrees ? 'Supply agrees with the chain' : 'Supply disagrees with the chain',
      detail: `Miner ${TRUVIAN_MINER_NODE} answered ${answered.toLocaleString('en-US')} tokens; the mint reads ${onChain} at slot ${mint?.slot ?? '?'} (${diffPct}% apart, tolerance ${P.supplyTolerancePct}%).` });
  }

  const has = (l: Level) => findings.some((f) => f.level === l);
  const decision: PretradeDecision = has('block') ? 'BLOCK' : has('review') ? 'REVIEW' : 'GO';
  const decisionRule = decision === 'BLOCK' ? 'a finding blocks the trade' : decision === 'REVIEW' ? 'no finding blocks, but at least one needs a person' : 'every finding is clear';
  return {
    kind: 'solana-pretrade', chain: 'solana', pool: req.pool, mint: req.mint, tradeUsd: req.tradeUsd, decision, decisionRule, findings,
    liquidity: { liquidityUsd, impactPct, model: 'constant product, half the USD liquidity per side', minerNode: STEADY_LIQUIDITY_NODE, minerId: liq?.minerId ?? null, error: liq && !liq.ok ? liq.error ?? 'no answer' : null },
    supply: { answered, onChain, diffPct, minerNode: TRUVIAN_MINER_NODE, minerId: sup?.minerId ?? null, error: sup && !sup.ok ? sup.error ?? 'no answer' : null },
    token: {
      program: mint?.program ?? null, decimals: mint?.decimals ?? null, mintAuthority: mint?.mintAuthority ?? null, freezeAuthority: mint?.freezeAuthority ?? null,
      extensions: mint?.extensions.map((e) => e.extension) ?? [], slot: mint?.slot ?? null, sources: mint?.sources ?? [], error: mintError,
    },
    policy: PRETRADE_POLICY,
  };
}

function line(node: string, a: TypedAnswer) {
  return {
    node, intent: a.intent, ok: a.ok, minerId: a.minerId ?? null, costUsd: a.costUsd ?? 0, receipt: a.receipt?.hash ?? null, signalHash: a.signalHash ?? null,
    signal: a.signalHash ? `https://devnode.telegraphprotocol.com/engine/v1/signal/${a.signalHash}` : null, latencyMs: a.latencyMs,
  };
}

/** Run the three reads in parallel. `answered` is false when neither Telegraph ask came back. */
export async function runPretrade(req: PretradeRequest, deps: PretradeDeps): Promise<{ report: PretradeReport; answered: boolean; telegraphUsd: number }> {
  const token = `${req.symbol ?? 'the token'} (${req.mint}) on Solana`;
  const [liq, sup, mintRead] = await Promise.all([
    deps.askPinned(STEADY_LIQUIDITY_NODE, 'LIQUIDITY_DEPTH_VERIFY_GENERAL', { pool: req.pool, chain: 'solana' }),
    deps.askPinned(TRUVIAN_MINER_NODE, 'TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL', { token }),
    deps.readMint(req.mint).then((m) => ({ m, e: null as string | null }), (err: unknown) => ({ m: null, e: err instanceof Error ? err.message : String(err) })),
  ]);
  const judged = judgePretrade(req, liq, sup, mintRead.m, mintRead.e);
  const telegraph = [line(STEADY_LIQUIDITY_NODE, liq), line(TRUVIAN_MINER_NODE, sup)];
  const telegraphUsd = Number(telegraph.reduce((s, t) => s + t.costUsd, 0).toFixed(6));
  return { report: { ...judged, telegraph }, answered: liq.ok || sup.ok, telegraphUsd };
}
