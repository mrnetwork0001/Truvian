/**
 * Digital-asset / game-token intelligence (the Animoca Minds skill): pure
 * rules over one token's chain read and the Telegraph answers bought for it.
 *
 * The chain decides what the chain can say (supply, decimals, upgradeability,
 * an owner with admin powers, the balance of wallets the caller names); Telegraph
 * supplies what a chain read cannot (holder count, price, pool liquidity, news)
 * and is cross-checked against the chain where both speak (supply).
 */
import { withinBps } from '../shield/commerce/claims.js';

export const TOKEN_POLICY = {
  /** Telegraph's total supply vs the chain's totalSupply() */
  supplyToleranceBps: 50,
  /** A supply claim is true within this distance of the chain */
  claimSupplyToleranceBps: 100,
  /** A holder-count claim is supported within this distance of Telegraph's answer */
  claimHoldersTolerancePct: 10,
  /** Fewer holders than this is a concentration flag */
  fewHolders: 1000,
  /** Named wallets holding more than this share of supply is a concentration flag */
  walletConcentrationPct: 50,
  /** Pool liquidity under this share of market cap is a thin-liquidity flag */
  thinLiquidityPctOfMcap: 0.5,
} as const;

export type ClaimField = 'total_supply' | 'holders_count' | 'decimals' | 'upgradeable';
export interface TokenClaim { field: ClaimField; value: string }
export type ClaimVerdict = 'TRUE' | 'FALSE' | 'UNVERIFIED';
export interface ClaimResult { field: ClaimField; claimed: string; verdict: ClaimVerdict; basis: 'chain' | 'telegraph' | 'none'; detail: string }

export interface ChainView {
  isToken: boolean;
  symbol: string | null;
  name: string | null;
  decimals: number | null;
  totalSupply: string | null;
  upgradeable: boolean;
  owner: string | null;
  block: string;
}

export interface TelegraphView {
  supply: number | null;
  holders: number | null;
  priceUsd: number | null;
  liquidityUsd: number | null;
}

export interface Flag { key: string; level: 'risk' | 'watch' | 'info'; text: string }

const CLAIM_FIELDS: readonly ClaimField[] = ['total_supply', 'holders_count', 'decimals', 'upgradeable'];

export function normalizeTokenClaims(raw: unknown): TokenClaim[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.length > 10) throw new Error('claims must be a list of at most 10 {field, value}');
  return raw.map((c, i) => {
    const o = (c ?? {}) as Record<string, unknown>;
    const field = String(o.field ?? '').trim() as ClaimField;
    if (!CLAIM_FIELDS.includes(field)) throw new Error(`claim ${i + 1}: field must be one of ${CLAIM_FIELDS.join(', ')}`);
    const value = String(o.value ?? '').trim().replace(/,/g, '');
    if (!value) throw new Error(`claim ${i + 1}: value is required`);
    return { field, value };
  });
}

/** Distance between two numbers in bps of `ref`. Pure. */
export function relBps(a: number, ref: number): number {
  if (ref === 0) return a === 0 ? 0 : Number.POSITIVE_INFINITY;
  return (Math.abs(a - ref) / Math.abs(ref)) * 10_000;
}

/** Telegraph's supply against the chain's. Pure. */
export function supplyAgreement(chain: ChainView, tg: TelegraphView): { status: 'agrees' | 'disagrees' | 'no-answer' | 'no-chain'; bps: number | null; text: string } {
  if (tg.supply === null) return { status: 'no-answer', bps: null, text: 'Telegraph returned no total supply' };
  if (chain.totalSupply === null) return { status: 'no-chain', bps: null, text: `Telegraph says ${tg.supply}; the chain could not be read` };
  const bps = relBps(tg.supply, Number(chain.totalSupply));
  return bps <= TOKEN_POLICY.supplyToleranceBps
    ? { status: 'agrees', bps, text: `Telegraph's ${tg.supply} agrees with the chain's ${chain.totalSupply} (${bps.toFixed(2)} bps)` }
    : { status: 'disagrees', bps, text: `Telegraph's ${tg.supply} disagrees with the chain's ${chain.totalSupply} (${Number.isFinite(bps) ? bps.toFixed(0) : 'unbounded'} bps); the chain decides` };
}

/** One claim judged by the skill: the chain where it can speak, else Telegraph. Pure. */
export function judgeClaim(c: TokenClaim, chain: ChainView, tg: TelegraphView): ClaimResult {
  const base = { field: c.field, claimed: c.value };
  if (c.field === 'total_supply') {
    if (chain.totalSupply === null || chain.decimals === null) return { ...base, verdict: 'UNVERIFIED', basis: 'none', detail: 'the chain did not return a total supply' };
    const r = withinBps(c.value, chain.totalSupply, chain.decimals, TOKEN_POLICY.claimSupplyToleranceBps);
    return { ...base, verdict: r.ok ? 'TRUE' : 'FALSE', basis: 'chain', detail: `chain totalSupply() ${chain.totalSupply} at block ${chain.block}; ${Number.isFinite(r.offBps) ? `${r.offBps.toFixed(2)} bps` : 'unbounded'} from the claim (tolerance ${TOKEN_POLICY.claimSupplyToleranceBps})` };
  }
  if (c.field === 'decimals') {
    if (chain.decimals === null) return { ...base, verdict: 'UNVERIFIED', basis: 'none', detail: 'the chain did not return decimals' };
    return { ...base, verdict: Number(c.value) === chain.decimals ? 'TRUE' : 'FALSE', basis: 'chain', detail: `chain decimals() ${chain.decimals}` };
  }
  if (c.field === 'upgradeable') {
    const want = /^(true|yes|1)$/i.test(c.value);
    return { ...base, verdict: want === chain.upgradeable ? 'TRUE' : 'FALSE', basis: 'chain', detail: chain.upgradeable ? 'an EIP-1967 or ZeppelinOS implementation slot is set' : 'no proxy implementation slot is set' };
  }
  // holders_count: only Telegraph speaks to it
  if (tg.holders === null) return { ...base, verdict: 'UNVERIFIED', basis: 'none', detail: 'Telegraph returned no holder count' };
  const claimed = Number(c.value);
  const pct = tg.holders === 0 ? (claimed === 0 ? 0 : Infinity) : (Math.abs(claimed - tg.holders) / tg.holders) * 100;
  return { ...base, verdict: pct <= TOKEN_POLICY.claimHoldersTolerancePct ? 'TRUE' : 'FALSE', basis: 'telegraph', detail: `Telegraph holder count ${tg.holders}; claim is ${Number.isFinite(pct) ? pct.toFixed(1) : 'unbounded'}% away (tolerance ${TOKEN_POLICY.claimHoldersTolerancePct}%)` };
}

/** The same supply claim judged on Telegraph's answer alone (what an agent without a chain read would conclude). Pure. */
export function judgeSupplyTelegraphOnly(c: TokenClaim, tg: TelegraphView): ClaimVerdict {
  if (c.field !== 'total_supply' || tg.supply === null) return 'UNVERIFIED';
  return relBps(Number(c.value), tg.supply) <= TOKEN_POLICY.claimSupplyToleranceBps ? 'TRUE' : 'FALSE';
}

export interface WalletShare { address: string; whole: string | null; pctOfSupply: number | null; error?: string }

/** Risk and watch flags. Pure. */
export function tokenFlags(chain: ChainView, tg: TelegraphView, wallets: WalletShare[]): Flag[] {
  const out: Flag[] = [];
  if (!chain.isToken) return [{ key: 'not_a_token', level: 'risk', text: 'the address holds no ERC-20 contract at this block' }];
  if (chain.upgradeable) out.push({ key: 'upgradeable', level: 'watch', text: 'upgradeable proxy: the code behind the token can be replaced by its admin' });
  if (chain.owner) out.push({ key: 'owner', level: 'watch', text: `owner() is ${chain.owner}: an account may hold admin powers (mint, pause or parameters, depending on the code)` });
  const s = supplyAgreement(chain, tg);
  if (s.status === 'disagrees') out.push({ key: 'supply_disagreement', level: 'watch', text: s.text });
  if (tg.holders !== null && tg.holders < TOKEN_POLICY.fewHolders) out.push({ key: 'few_holders', level: 'risk', text: `only ${tg.holders} holders reported by Telegraph (under ${TOKEN_POLICY.fewHolders})` });
  const known = wallets.filter((w) => w.pctOfSupply !== null);
  const total = known.reduce((a, w) => a + (w.pctOfSupply ?? 0), 0);
  if (known.length && total > TOKEN_POLICY.walletConcentrationPct) out.push({ key: 'wallet_concentration', level: 'risk', text: `the ${known.length} named wallets hold ${total.toFixed(2)}% of supply (over ${TOKEN_POLICY.walletConcentrationPct}%)` });
  const mcap = marketCapUsd(chain, tg);
  if (mcap !== null && tg.liquidityUsd !== null && mcap > 0 && (tg.liquidityUsd / mcap) * 100 < TOKEN_POLICY.thinLiquidityPctOfMcap) {
    out.push({ key: 'thin_liquidity', level: 'watch', text: `pool liquidity $${Math.round(tg.liquidityUsd).toLocaleString('en-US')} is under ${TOKEN_POLICY.thinLiquidityPctOfMcap}% of the market cap` });
  }
  return out;
}

/** Price x the chain's total supply (Telegraph price, chain supply). Pure. */
export function marketCapUsd(chain: ChainView, tg: TelegraphView): number | null {
  if (tg.priceUsd === null || chain.totalSupply === null) return null;
  return tg.priceUsd * Number(chain.totalSupply);
}

/** CLEAR / WATCH / RISK / NOT_A_TOKEN. Pure. */
export function tokenRating(chain: ChainView, flags: Flag[]): 'NOT_A_TOKEN' | 'RISK' | 'WATCH' | 'CLEAR' {
  if (!chain.isToken) return 'NOT_A_TOKEN';
  if (flags.some((f) => f.level === 'risk')) return 'RISK';
  if (flags.some((f) => f.level === 'watch')) return 'WATCH';
  return 'CLEAR';
}
