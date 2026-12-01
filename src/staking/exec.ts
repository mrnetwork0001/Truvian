/**
 * Execution-layer reads for staking reconciliation (Ethereum mainnet):
 * withdrawals per block (every validator withdrawal is in the block that paid
 * it, with the validator index and amount in gwei), and the execution-layer
 * reward of a proposed block (a builder's payment to the fee recipient, or
 * the priority fees of a locally built block).
 *
 * JSON-RPC batches over a public endpoint (PublicNode by default,
 * STAKING_EL_RPC to override); finalized blocks are cached on disk.
 */
import { cachedValue, chunk, fetchJson, mapLimit } from './net.js';

const RPC = process.env.STAKING_EL_RPC ?? 'https://ethereum-rpc.publicnode.com';
const hex = (n: number) => `0x${n.toString(16)}`;

async function rpcBatch(calls: Array<{ method: string; params: unknown[] }>): Promise<any[]> {
  const body = calls.map((c, i) => ({ jsonrpc: '2.0', id: i, method: c.method, params: c.params }));
  const r = await fetchJson<any>(RPC, { method: 'POST', body, timeoutMs: 60_000, retries: 4 });
  if (!Array.isArray(r.body)) throw new Error(`batch answer is not a list: ${JSON.stringify(r.body).slice(0, 200)}`);
  const byId = new Map<number, any>();
  for (const x of r.body) byId.set(Number(x.id), x);
  return calls.map((c, i) => {
    const x = byId.get(i);
    if (!x || x.error) throw new Error(`${c.method} failed: ${JSON.stringify(x?.error ?? 'no answer').slice(0, 200)}`);
    return x.result;
  });
}

async function rpc(method: string, params: unknown[]): Promise<any> {
  return (await rpcBatch([{ method, params }]))[0];
}

export interface ElBlockLite {
  number: number;
  timestamp: number;
  miner: string;
  withdrawals: Array<{ validatorIndex: number; amountGwei: number }>;
}

/** Blocks [from, to] without transactions, in batches; cached (callers pass finalized ranges only). */
export async function blocksLite(from: number, to: number): Promise<ElBlockLite[]> {
  const nums: number[] = [];
  for (let n = from; n <= to; n++) nums.push(n);
  const batches = chunk(nums, 40);
  const got = await mapLimit(batches, 2, (b) => cachedValue(`elLite:${b[0]}-${b[b.length - 1]}`, async () => {
    const res = await rpcBatch(b.map((n) => ({ method: 'eth_getBlockByNumber', params: [hex(n), false] })));
    return res.map((x: any): ElBlockLite => ({
      number: Number(x.number), timestamp: Number(x.timestamp), miner: String(x.miner).toLowerCase(),
      withdrawals: (x.withdrawals ?? []).map((w: any) => ({ validatorIndex: Number(w.validatorIndex), amountGwei: Number(w.amount) })),
    }));
  }));
  return got.flat();
}

export interface ElReward {
  block: number;
  feeRecipient: string;
  /** Wei paid by transactions to `payee` in this block (a builder's payment under MEV-Boost) */
  paidToPayeeWei: string;
  /** Priority fees of the block in wei (what a locally built block's fee recipient earns) */
  priorityFeesWei: string;
  /** What `payee` earned from this block: priority fees if it was the fee recipient, else the payments to it */
  payeeRewardWei: string;
  builtBy: 'local' | 'builder';
}

/** The execution-layer reward a block paid to `payee` (e.g. Lido's EL rewards vault). Cached. */
export async function elReward(blockNumber: number, payee: string): Promise<ElReward> {
  return cachedValue(`elReward:${blockNumber}:${payee.toLowerCase()}`, async () => {
    const [blk, receipts] = await Promise.all([rpc('eth_getBlockByNumber', [hex(blockNumber), true]), rpc('eth_getBlockReceipts', [hex(blockNumber)])]);
    const baseFee = BigInt(blk.baseFeePerGas);
    let priority = 0n;
    for (const r of receipts as any[]) priority += BigInt(r.gasUsed) * (BigInt(r.effectiveGasPrice) - baseFee);
    let paid = 0n;
    const p = payee.toLowerCase();
    for (const tx of blk.transactions as any[]) if (String(tx.to ?? '').toLowerCase() === p) paid += BigInt(tx.value);
    const feeRecipient = String(blk.miner).toLowerCase();
    const local = feeRecipient === p;
    return {
      block: blockNumber, feeRecipient, paidToPayeeWei: paid.toString(), priorityFeesWei: priority.toString(),
      payeeRewardWei: (local ? priority + paid : paid).toString(), builtBy: local ? 'local' : 'builder',
    };
  });
}

export async function elHeadNumber(): Promise<number> {
  return Number(await rpc('eth_blockNumber', []));
}
