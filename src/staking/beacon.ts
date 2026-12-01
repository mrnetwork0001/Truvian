/**
 * Ethereum beacon chain reads for the staking use cases, over two public,
 * keyless beacon APIs (both Lighthouse v8.3.3, probed 2026-12-01):
 *
 *  - HEAD: PublicNode (ethereum-beacon-api.publicnode.com). Serves the head
 *    and finalized states (validator records, balances, committees, the
 *    Lighthouse validator_inclusion totals for the current epoch) and every
 *    historical block and header. Refuses older states (HTTP 403) and the
 *    rewards routes.
 *  - ARCHIVE: QuickNode's public documentation endpoint (docs-demo.quiknode.pro),
 *    an archive node: attestation rewards per epoch, block rewards, proposer
 *    duties and balances at any past slot. About 1-5 s a call; asked at most
 *    3 at a time, and every finalized answer is cached on disk so a re-run
 *    does not ask again.
 *
 * Override with STAKING_BEACON_HEAD / STAKING_BEACON_ARCHIVE.
 */
import { cachedValue, chunk, fetchJson, HttpError, mapLimit } from './net.js';

export const HEAD = (process.env.STAKING_BEACON_HEAD ?? 'https://ethereum-beacon-api.publicnode.com').replace(/\/$/, '');
export const ARCHIVE = (process.env.STAKING_BEACON_ARCHIVE ?? 'https://docs-demo.quiknode.pro').replace(/\/$/, '');

export const GENESIS_TIME = 1606824023;
export const SLOTS_PER_EPOCH = 32;
export const SECONDS_PER_SLOT = 12;
export const GWEI_PER_ETH = 1_000_000_000;

export const slotTime = (slot: number): Date => new Date((GENESIS_TIME + slot * SECONDS_PER_SLOT) * 1000);
export const epochOfTime = (iso: string): number => Math.floor((Date.parse(iso) / 1000 - GENESIS_TIME) / (SECONDS_PER_SLOT * SLOTS_PER_EPOCH));
export const firstSlot = (epoch: number): number => epoch * SLOTS_PER_EPOCH;

export interface ValidatorRecord {
  index: number;
  pubkey: string;
  status: string;
  balance: number;
  effectiveBalance: number;
  slashed: boolean;
  activationEpoch: number;
  exitEpoch: number;
  withdrawableEpoch: number;
  withdrawalCredentials: string;
}

const FAR = 2 ** 53 - 1;
const num = (v: unknown): number => {
  const s = String(v);
  return s === '18446744073709551615' ? FAR : Number(s);
};

function toRecord(d: any): ValidatorRecord {
  return {
    index: Number(d.index), pubkey: d.validator.pubkey, status: d.status, balance: Number(d.balance),
    effectiveBalance: Number(d.validator.effective_balance), slashed: !!d.validator.slashed,
    activationEpoch: num(d.validator.activation_epoch), exitEpoch: num(d.validator.exit_epoch),
    withdrawableEpoch: num(d.validator.withdrawable_epoch), withdrawalCredentials: d.validator.withdrawal_credentials,
  };
}

export async function finality(): Promise<{ finalizedEpoch: number; headSlot: number }> {
  const [cp, head] = await Promise.all([
    fetchJson<any>(`${HEAD}/eth/v1/beacon/states/head/finality_checkpoints`),
    fetchJson<any>(`${HEAD}/eth/v1/beacon/headers/head`),
  ]);
  return { finalizedEpoch: Number(cp.body.data.finalized.epoch), headSlot: Number(head.body.data.header.message.slot) };
}

/** Validator records (by pubkey or index) in a recent state: 'finalized' or 'head'. */
export async function validators(ids: Array<string | number>, state: 'finalized' | 'head' = 'finalized'): Promise<ValidatorRecord[]> {
  const out: ValidatorRecord[] = [];
  const batches = chunk(ids.map(String), 300);
  const got = await mapLimit(batches, 3, async (b) => (await fetchJson<any>(`${HEAD}/eth/v1/beacon/states/${state}/validators`, { method: 'POST', body: { ids: b } })).body.data as any[]);
  for (const g of got) for (const d of g) out.push(toRecord(d));
  return out;
}

/** Validator records at a past slot (archive). */
export async function validatorsAt(slot: number, ids: number[]): Promise<ValidatorRecord[]> {
  const out: ValidatorRecord[] = [];
  for (const b of chunk(ids.map(String), 300)) {
    const r = await fetchJson<any>(`${ARCHIVE}/eth/v1/beacon/states/${slot}/validators`, { method: 'POST', body: { ids: b }, cacheKey: `validatorsAt:${slot}:${b.join(',')}`, timeoutMs: 90_000 });
    for (const d of r.body.data) out.push(toRecord(d));
  }
  return out;
}

/** Balances (gwei) at a past slot (archive). */
export async function balancesAt(slot: number, ids: number[]): Promise<Map<number, number>> {
  const out = new Map<number, number>();
  for (const b of chunk(ids.map(String), 300)) {
    const r = await fetchJson<any>(`${ARCHIVE}/eth/v1/beacon/states/${slot}/validator_balances`, { method: 'POST', body: b, cacheKey: `balancesAt:${slot}:${b.join(',')}`, timeoutMs: 90_000 });
    for (const d of r.body.data) out.set(Number(d.index), Number(d.balance));
  }
  return out;
}

export interface RewardParts { head: number; target: number; source: number; inactivity: number; inclusionDelay: number }
export interface EpochRewards {
  epoch: number;
  /** Ideal (full-credit) rewards by effective balance in gwei */
  ideal: Map<number, RewardParts>;
  /** Actual rewards per validator index */
  total: Map<number, RewardParts>;
}

const parts = (r: any): RewardParts => ({
  head: Number(r.head ?? 0), target: Number(r.target ?? 0), source: Number(r.source ?? 0),
  inactivity: Number(r.inactivity ?? 0), inclusionDelay: Number(r.inclusion_delay ?? 0),
});

/** Attestation rewards for one finalized epoch (archive, cached). */
export async function attestationRewards(epoch: number, indices: number[]): Promise<EpochRewards> {
  const ideal = new Map<number, RewardParts>();
  const total = new Map<number, RewardParts>();
  for (const b of chunk(indices.map(String), 1500)) {
    const r = await fetchJson<any>(`${ARCHIVE}/eth/v1/beacon/rewards/attestations/${epoch}`, { method: 'POST', body: b, cacheKey: `attRewards:${epoch}:${b.join(',')}`, timeoutMs: 90_000, retries: 4 });
    for (const i of r.body.data.ideal_rewards) ideal.set(Number(i.effective_balance), parts(i));
    for (const t of r.body.data.total_rewards) total.set(Number(t.validator_index), parts(t));
  }
  return { epoch, ideal, total };
}

export interface Duty { slot: number; validatorIndex: number }
/** Proposer duties of a finalized epoch (archive, cached). */
export async function proposerDuties(epoch: number): Promise<Duty[]> {
  const r = await fetchJson<any>(`${ARCHIVE}/eth/v1/validator/duties/proposer/${epoch}`, { cacheKey: `duties:${epoch}`, timeoutMs: 60_000 });
  return (r.body.data as any[]).map((d) => ({ slot: Number(d.slot), validatorIndex: Number(d.validator_index) }));
}

export interface BlockSummary {
  slot: number;
  proposer: number;
  graffiti: string;
  elBlock: number | null;
  feeRecipient: string | null;
  gasUsed: number | null;
  baseFeePerGas: string | null;
  txCount: number | null;
  withdrawals: number;
  attestations: number;
  proposerSlashings: number;
  attesterSlashings: number;
  syncBits: number | null;
  /** Validator indices slashed by this block's slashings */
  slashed: number[];
}

function graffitiText(hex: string): string {
  const raw = Buffer.from(hex.replace(/^0x/, ''), 'hex').toString('utf8');
  return raw.replace(/\u0000+$/g, '').replace(/[^\x20-\x7e]/g, '?');
}

/** A past block, summarised; null when the slot has no block (missed). Cached for finalized slots. */
export async function block(slot: number, finalizedSlot: number): Promise<BlockSummary | null> {
  const load = async (): Promise<BlockSummary | null> => {
    const r = await fetchJson<any>(`${HEAD}/eth/v2/beacon/blocks/${slot}`, { okStatuses: [404], timeoutMs: 60_000 });
    if (r.status === 404) return null;
    const m = r.body.data.message;
    const p = m.body.execution_payload;
    const bits = m.body.sync_aggregate?.sync_committee_bits as string | undefined;
    let syncBits: number | null = null;
    if (bits) { syncBits = 0; for (const byte of Buffer.from(bits.replace(/^0x/, ''), 'hex')) { let x = byte; while (x) { syncBits += x & 1; x >>= 1; } } }
    const slashed = new Set<number>();
    for (const ps of m.body.proposer_slashings ?? []) slashed.add(Number(ps.signed_header_1.message.proposer_index));
    for (const as of m.body.attester_slashings ?? []) {
      const a = new Set<string>(as.attestation_1.attesting_indices);
      for (const i of as.attestation_2.attesting_indices) if (a.has(i)) slashed.add(Number(i));
    }
    return {
      slot, proposer: Number(m.proposer_index), graffiti: graffitiText(m.body.graffiti),
      elBlock: p ? Number(p.block_number) : null, feeRecipient: p ? String(p.fee_recipient).toLowerCase() : null,
      gasUsed: p ? Number(p.gas_used) : null, baseFeePerGas: p ? String(p.base_fee_per_gas) : null,
      txCount: p ? (p.transactions?.length ?? 0) : null, withdrawals: p?.withdrawals?.length ?? 0,
      attestations: m.body.attestations?.length ?? 0, proposerSlashings: m.body.proposer_slashings?.length ?? 0,
      attesterSlashings: m.body.attester_slashings?.length ?? 0, syncBits, slashed: [...slashed].sort((a, b) => a - b),
    };
  };
  return slot <= finalizedSlot ? cachedValue(`block:${slot}`, load) : load();
}

/** Whether a slot has a block (header only, cheaper than the block). Cached for finalized slots. */
export async function hasBlock(slot: number, finalizedSlot: number): Promise<{ present: boolean; proposer: number | null }> {
  const load = async () => {
    const r = await fetchJson<any>(`${HEAD}/eth/v1/beacon/headers/${slot}`, { okStatuses: [404], timeoutMs: 30_000 });
    if (r.status === 404) return { present: false, proposer: null };
    return { present: true, proposer: Number(r.body.data.header.message.proposer_index) };
  };
  return slot <= finalizedSlot ? cachedValue(`header:${slot}`, load) : load();
}

export interface BlockRewards { total: number; attestations: number; syncAggregate: number; proposerSlashings: number; attesterSlashings: number }
/** Consensus-layer proposer reward of a past block (archive, cached). */
export async function blockRewards(slot: number): Promise<BlockRewards> {
  const r = await fetchJson<any>(`${ARCHIVE}/eth/v1/beacon/rewards/blocks/${slot}`, { cacheKey: `blockRewards:${slot}`, timeoutMs: 60_000 });
  const d = r.body.data;
  return { total: Number(d.total), attestations: Number(d.attestations), syncAggregate: Number(d.sync_aggregate), proposerSlashings: Number(d.proposer_slashings), attesterSlashings: Number(d.attester_slashings) };
}

/** Sync committee members for the period holding `epoch`, read at a past slot (archive, cached). */
export async function syncCommittee(slot: number, epoch: number): Promise<number[]> {
  const r = await fetchJson<any>(`${ARCHIVE}/eth/v1/beacon/states/${slot}/sync_committees?epoch=${epoch}`, { cacheKey: `sync:${slot}:${epoch}`, timeoutMs: 60_000 });
  return (r.body.data.validators as string[]).map(Number);
}

/**
 * Lighthouse's totals at the head (PublicNode): active stake and target/head
 * participation. The node answers for the head epoch minus one (the head
 * epoch's own state is not kept: 404), so pass headEpoch - 1.
 */
export async function inclusionGlobal(epoch: number): Promise<{ activeGwei: number; prevTargetGwei: number; prevHeadGwei: number } | null> {
  try {
    const r = await fetchJson<any>(`${HEAD}/lighthouse/validator_inclusion/${epoch}/global`, { retries: 1 });
    const d = r.body.data;
    return { activeGwei: Number(d.current_epoch_active_gwei), prevTargetGwei: Number(d.previous_epoch_target_attesting_gwei), prevHeadGwei: Number(d.previous_epoch_head_attesting_gwei) };
  } catch (err) {
    if (err instanceof HttpError) return null;
    throw err;
  }
}

/** Epochs between a past epoch and the finalized checkpoint its first-slot state knew (archive, cached). */
export async function epochsSinceFinality(epoch: number): Promise<number> {
  const slot = firstSlot(epoch);
  const r = await fetchJson<any>(`${ARCHIVE}/eth/v1/beacon/states/${slot}/finality_checkpoints`, { cacheKey: `finality:${slot}`, timeoutMs: 60_000 });
  return epoch - Number(r.body.data.finalized.epoch);
}
