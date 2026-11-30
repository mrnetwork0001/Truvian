/**
 * Independent checks through Telegraph's ranked on-chain miners (#49): when
 * providers disagree, and on a spot audit every few cycles, the probe asks
 * the best-ranked miner that is not Truvian's own (a pinned ask, $0.01 at
 * the miners' listed price) and compares its scored field with the provider
 * majority. Each ask's payment receipt and signal hash are recorded.
 *
 * What each intent can confirm, and what it cannot:
 *  - ONCHAIN_TX_LOOKUP_GENERAL (scored block_number): the block a sampled
 *    transaction was included in, exactly. It confirms or contradicts a
 *    receipt disagreement on inclusion; it says nothing about gasUsed or l1Fee.
 *  - WALLET_BALANCE_CHECK_GENERAL (scored balance, whole units): a balance
 *    NOW, not at the probe's state block, so it is asked only for an address
 *    whose balance seldom moves, and a match is exact only if nothing moved
 *    in between.
 *  - TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL (scored total_supply): USDC's supply
 *    now; supply moves every few minutes, so the gap is reported, never
 *    judged as confirmation.
 */
import { formatUnits } from 'viem';
import { askPinnedIntent, BLOCKED_MINER_IDS, intentRanking, type RankedMiner, type TypedAnswer } from '../shield/telegraph.js';
import { CHAINS, type AssuranceChain } from './providers.js';
import type { ChainCycle, TelegraphCheck } from './score.js';

const SIGNAL = 'https://devnode.telegraphprotocol.com/engine/v1/signal/';
/** Truvian's own on-chain miner: never an independent checker of Truvian's probe */
export const OWN_SLUGS = new Set(['truvian-onchain-truth', 'truvian-nvidia-translate']);
const MAX_PRICE_USD = 0.02;
/** Miners on Truvian's do-not-ask list (BLOCKED_MINER_IDS in telegraph.ts): never asked, never used as evidence */
export function blockedMiner(m: { minerId?: string | null; slug?: string | null; name?: string | null }): boolean {
  return !!m.minerId && BLOCKED_MINER_IDS.has(String(m.minerId));
}

export interface Budget {
  maxAsks: number;
  maxUsd: number;
  asks: number;
  spentUsd: number;
}

export function canSpend(b: Budget): boolean {
  return b.asks < b.maxAsks && b.spentUsd + 0.01 <= b.maxUsd + 1e-9;
}

/** Independent checkers for an intent: ranked, active, not Truvian's, at most $0.02. Pure. */
export function independentMiners(miners: RankedMiner[]): RankedMiner[] {
  return miners.filter((m) => !OWN_SLUGS.has(m.slug) && m.priceUsd <= MAX_PRICE_USD && !blockedMiner({ minerId: m.minerId, slug: m.slug, name: m.name }));
}

/** A block number as Telegraph answered it (number or decimal string), as a decimal string; null when unusable. Pure. */
export function blockOf(v: unknown): string | null {
  if (typeof v === 'number' && Number.isInteger(v) && v >= 0) return String(v);
  if (typeof v === 'string' && /^\d+$/.test(v.trim())) return String(BigInt(v.trim()));
  if (typeof v === 'string' && /^0x[0-9a-f]+$/i.test(v.trim())) return BigInt(v.trim()).toString();
  return null;
}

/**
 * Compare a Telegraph tx lookup with the provider receipts: the majority's
 * block, and which dissenters it contradicts. Pure.
 */
export function judgeTxLookup(answeredBlock: string | null, majorityReceipt: string | null, dissenters: Array<{ provider: string; raw: string }>): Pick<TelegraphCheck, 'majority' | 'confirmsMajority' | 'contradicts'> {
  const blockIn = (raw: string | null): string | null => {
    if (!raw || raw === 'null') return null;
    try { return (JSON.parse(raw) as { blockNumber?: string }).blockNumber ?? null; } catch { return null; }
  };
  const maj = blockIn(majorityReceipt);
  return {
    majority: maj,
    confirmsMajority: answeredBlock === null || maj === null ? null : answeredBlock === maj,
    contradicts: answeredBlock === null ? [] : dissenters.filter((d) => blockIn(d.raw) !== answeredBlock).map((d) => d.provider),
  };
}

/** Compare a whole-unit balance answer with a wei majority (18 decimals), to 6 decimals as the intent scores it. Pure. */
export function judgeBalance(answered: unknown, majorityWei: string | null): Pick<TelegraphCheck, 'majority' | 'confirmsMajority' | 'answered'> {
  const n = typeof answered === 'number' ? answered : typeof answered === 'string' ? Number(answered) : Number.NaN;
  if (majorityWei === null) return { majority: null, confirmsMajority: null, answered: Number.isFinite(n) ? String(n) : null };
  const whole = formatUnits(BigInt(majorityWei), 18);
  if (!Number.isFinite(n)) return { majority: whole, confirmsMajority: null, answered: null };
  return { majority: whole, confirmsMajority: Math.abs(n - Number(whole)) < 5e-7, answered: String(n) };
}

function evidence(a: TypedAnswer): Pick<TelegraphCheck, 'minerId' | 'minerName' | 'receipt' | 'signal' | 'costUsd' | 'error'> {
  return {
    minerId: a.minerId ?? null, minerName: a.minerName ?? null, receipt: a.receipt?.hash ?? null,
    signal: a.signalHash ? `${SIGNAL}${a.signalHash}` : null, costUsd: a.costUsd ?? null,
    error: a.ok ? null : (a.error ?? 'no answer').slice(0, 200),
  };
}

/** Ask the best independent miner; if its answer is unusable, the next one (at most two asks). */
async function ask(intent: string, params: Record<string, unknown>, usable: (a: TypedAnswer) => boolean, budget: Budget): Promise<{ answer: TypedAnswer; miner: RankedMiner } | { error: string }> {
  const ranking = await intentRanking(intent);
  const miners = independentMiners(ranking.miners);
  if (miners.length === 0) return { error: ranking.error ?? `no independent ranked miner for ${intent}` };
  let last: { answer: TypedAnswer; miner: RankedMiner } | null = null;
  for (const m of miners.slice(0, 2)) {
    if (!canSpend(budget)) break;
    let a = await askPinnedIntent(m.minerId, intent, params);
    budget.asks++;
    budget.spentUsd += a.costUsd ?? (a.ok ? 0.01 : 0);
    // An answer that came from a blocked miner anyway is discarded, never used as evidence
    if (blockedMiner({ minerId: a.minerId ?? null, name: a.minerName ?? null })) {
      a = { intent, params, ok: false, fields: null, fieldStatus: {}, latencyMs: a.latencyMs, error: 'answer discarded: it came from a blocked miner' };
      last = { answer: a, miner: m };
      continue;
    }
    last = { answer: { ...a, minerName: a.minerName ?? `${m.slug} (rank ${m.rank}, epoch ${ranking.epoch})` }, miner: m };
    // The node refuses a pinned ask it predicts the miner will fail (HTTP 422, not charged): that is about
    // the miner, so the next one is asked. Any other refusal (key, balance, params) would recur: stop.
    if (a.refused && !/predicted to fail/.test(a.error ?? '')) break;
    if (usable(a)) break;
  }
  return last ?? { error: 'Telegraph budget for this run is spent' };
}

export interface TelegraphPlan {
  /** Ask about the sampled transaction even without a disagreement */
  audit: boolean;
  /** Also ask USDC's total supply (once per chain per run) */
  supply: boolean;
}

/** Run the Telegraph checks a cycle calls for, adding them to the cycle. */
export async function telegraphChecks(chain: AssuranceChain, cycle: ChainCycle, majorityValues: Record<string, string | null>, rawReadings: Record<string, Record<string, string>>, plan: TelegraphPlan, budget: Budget): Promise<void> {
  const spec = CHAINS[chain];
  const receiptRow = cycle.checks.find((c) => c.check === 'receipt');
  const receiptDispute = !!receiptRow && (receiptRow.dissenters.length > 0 || receiptRow.majority === null);
  if (cycle.sampleTx && (receiptDispute || plan.audit) && canSpend(budget)) {
    const params = { tx_hash: cycle.sampleTx, chain: spec.telegraphChain };
    const got = await ask('ONCHAIN_TX_LOOKUP_GENERAL', params, (a) => a.ok && blockOf(a.fields?.block_number) !== null, budget);
    const dissenters = (receiptRow?.dissenters ?? []).map((d) => ({ provider: d.provider, raw: rawReadings.receipt?.[d.provider] ?? d.value }));
    if ('error' in got) {
      cycle.telegraph.push({ reason: receiptDispute ? 'receipt disagreement' : 'spot audit', intent: 'ONCHAIN_TX_LOOKUP_GENERAL', params, minerId: null, minerName: null, field: 'block_number', answered: null, majority: null, confirmsMajority: null, contradicts: [], receipt: null, signal: null, costUsd: null, error: got.error });
    } else {
      const answered = got.answer.ok ? blockOf(got.answer.fields?.block_number) : null;
      cycle.telegraph.push({
        reason: receiptDispute ? 'receipt disagreement' : 'spot audit', intent: 'ONCHAIN_TX_LOOKUP_GENERAL', params, field: 'block_number', answered,
        ...judgeTxLookup(answered, majorityValues.receipt ?? null, dissenters), ...evidence(got.answer),
      });
    }
  }
  const balRow = cycle.checks.find((c) => c.check === 'balance(quiet)@state');
  const balDispute = !!balRow && balRow.dissenters.length > 0;
  if ((balDispute || plan.audit) && canSpend(budget)) {
    const params = { address: spec.quiet, chain: spec.telegraphChain, token: '' };
    const got = await ask('WALLET_BALANCE_CHECK_GENERAL', params, (a) => a.ok && a.fields?.balance !== undefined, budget);
    const base = { reason: balDispute ? 'balance disagreement' : 'spot audit', intent: 'WALLET_BALANCE_CHECK_GENERAL', params, field: 'balance', contradicts: [] as string[], note: `Telegraph answers the balance now; the providers were read at block ${cycle.stateBlock}. The address seldom moves, so a match is exact unless it moved in between.` };
    if ('error' in got) {
      cycle.telegraph.push({ ...base, minerId: null, minerName: null, answered: null, majority: null, confirmsMajority: null, receipt: null, signal: null, costUsd: null, error: got.error });
    } else {
      const j = judgeBalance(got.answer.ok ? got.answer.fields?.balance : undefined, majorityValues['balance(quiet)@state'] ?? null);
      const contradicts = j.answered === null ? [] : (balRow?.dissenters ?? []).filter((d) => Math.abs(Number(formatUnits(BigInt(rawReadings['balance(quiet)@state']?.[d.provider] ?? '0'), 18)) - Number(j.answered)) >= 5e-7).map((d) => d.provider);
      cycle.telegraph.push({ ...base, ...j, contradicts, ...evidence(got.answer) });
    }
  }
  if (plan.supply && canSpend(budget)) {
    const params = { token: `USDC on ${spec.label}` };
    const got = await ask('TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL', params, (a) => a.ok && a.fields?.total_supply !== undefined, budget);
    const maj = majorityValues['USDC.totalSupply@state'] ?? null;
    const majWhole = maj === null ? null : formatUnits(BigInt(maj), 6);
    const base = { reason: 'spot audit', intent: 'TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL', params, field: 'total_supply', majority: majWhole, confirmsMajority: null, contradicts: [] as string[] };
    if ('error' in got) {
      cycle.telegraph.push({ ...base, minerId: null, minerName: null, answered: null, receipt: null, signal: null, costUsd: null, error: got.error });
    } else {
      const v = got.answer.fields?.total_supply;
      const answered = v === undefined || v === null ? null : String(v);
      const gap = answered !== null && majWhole !== null && Number.isFinite(Number(answered)) ? Number(answered) - Number(majWhole) : null;
      cycle.telegraph.push({ ...base, answered, ...evidence(got.answer), note: `USDC supply moves every few minutes, so this is not judged as confirmation; gap to the providers' majority at block ${cycle.stateBlock}: ${gap === null ? 'n/a' : `${gap.toFixed(2)} USDC (${majWhole && Number(majWhole) ? ((gap / Number(majWhole)) * 100).toFixed(4) : 'n/a'}%)`}` });
    }
  }
}
