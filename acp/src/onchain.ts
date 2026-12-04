/**
 * What an ACP job did on chain, for the books and the Basescan links.
 *
 * `instrument(agent)` records the transaction hash of every step an agent
 * sends (create, budget, fund, submit, complete, reject), by job. `settle()`
 * reads those transactions' receipts back and decodes the ACP contract's
 * events and the USDC transfers in them: what the client funded, what the
 * provider was paid (net of ACP's fee), what went to the fee treasury, and any
 * refund or fund transfer. The books use these amounts, not what the agents
 * meant to send.
 */
import { ACP_ABI, ACP_CONTRACT_ADDRESSES, type AcpAgent } from '@virtuals-protocol/acp-node-v2';
import { createPublicClient, decodeEventLog, erc20Abi, http } from 'viem';
import { chain, network } from './config.js';

export interface TxStep { step: string; tx: `0x${string}` }
export type TxBook = Map<string, TxStep[]>;

const STEPS = [
  'internalSetBudget', 'internalSetBudgetWithFundRequest', 'internalSetBudgetWithSubscription',
  'internalFund', 'internalFundWithTransfer', 'internalFundWithSubscription',
  'internalSubmit', 'internalSubmitWithTransfer', 'internalComplete', 'internalReject',
] as const;

/** Record the transaction hash of every step this agent sends, by job id. */
export function instrument(agent: AcpAgent, book: TxBook): void {
  const add = (jobId: string, step: string, r: unknown) => {
    const hashes = (Array.isArray(r) ? r : [r]).filter((h): h is `0x${string}` => typeof h === 'string' && /^0x[0-9a-fA-F]{64}$/.test(h));
    const list = book.get(jobId) ?? [];
    for (const tx of hashes) list.push({ step, tx });
    book.set(jobId, list);
  };
  const a = agent as unknown as Record<string, (chainId: number, params: { jobId: unknown }) => Promise<unknown>>;
  for (const name of STEPS) {
    const orig = a[name]!.bind(agent);
    a[name] = async (chainId, params) => {
      const r = await orig(chainId, params);
      add(String(params.jobId), name.replace(/^internal/, ''), r);
      return r;
    };
  }
  const client = agent.getClient(chain().id) as unknown as { getJobIdFromTxHash: (c: number, h: string, f?: unknown) => Promise<unknown> };
  const getId = client.getJobIdFromTxHash.bind(client);
  client.getJobIdFromTxHash = async (c, h, f) => {
    const id = await getId(c, h, f);
    if (id !== null && id !== undefined) add(String(id), 'CreateJob', h);
    return id;
  };
}

export const explorerTx = (tx: string) => `${network() === 'mainnet' ? 'https://basescan.org' : 'https://sepolia.basescan.org'}/tx/${tx}`;

const RPCS: Record<string, string[]> = {
  mainnet: ['https://mainnet.base.org', 'https://base-rpc.publicnode.com'],
  testnet: ['https://sepolia.base.org'],
};

/**
 * Wait until the wallet can pay for a user operation: the bundler wants the
 * worst case up front (about 280k gas at twice the current price), and on
 * 4 Dec 2026 Base's base fee jumped from 0.005 to 0.45 gwei for a while, so
 * jobs failed at creation with "sender balance and deposit together is ... but
 * must be at least ...". Waiting is cheaper than paying 50x for gas.
 */
export async function waitForGas(address: `0x${string}`, o: { maxGwei?: number; maxWaitMs?: number; log?: (s: string) => void } = {}): Promise<{ gwei: number; waitedMs: number }> {
  const maxGwei = o.maxGwei ?? Number(process.env.ACP_MAX_GAS_GWEI ?? '0.05');
  const started = Date.now();
  let said = false;
  for (;;) {
    const c = publicClient(1);
    const [price, bal] = await Promise.all([c.getGasPrice(), c.getBalance({ address })]).catch(() => [null, null] as const);
    if (price !== null && bal !== null) {
      const gwei = Number(price) / 1e9;
      if (gwei <= maxGwei && bal >= 280_000n * price * 2n) return { gwei, waitedMs: Date.now() - started };
      if (!said) { o.log?.(`waiting for gas: ${gwei.toFixed(4)} gwei (cap ${maxGwei}), wallet holds ${Number(bal) / 1e18} ETH`); said = true; }
    }
    if (Date.now() - started > (o.maxWaitMs ?? 60 * 60_000)) throw new Error(`gas stayed above ${maxGwei} gwei (or the wallet's ETH below the bundler's prefund) for ${Math.round((Date.now() - started) / 60_000)} min`);
    await new Promise((r) => setTimeout(r, 60_000));
  }
}

export function publicClient(i = 0) {
  return createPublicClient({ chain: chain(), transport: http(RPCS[network()]![i] ?? RPCS[network()]![0]) });
}

export interface Settlement {
  jobId: string;
  txs: Array<TxStep & { url: string; events: string[] }>;
  /** USDC the client put in escrow */
  fundedUsd: number | null;
  /** USDC released to the provider */
  releasedUsd: number | null;
  /** USDC returned to the client */
  refundedUsd: number | null;
  /** USDC from the ACP contract to anyone but the provider or client when the job paid out: the platform fee */
  feeUsd: number | null;
  /** USDC moved by a fund-transfer hook (at funding to the provider's destination, at submission back to the client) */
  transfers: Array<{ step: string; from: string; to: string; usd: number }>;
}

const usd = (v: bigint) => Number(v) / 1e6;

/** Decode the receipts of a job's recorded transactions. */
export async function settle(jobId: string, steps: TxStep[], parties: { client: string; provider: string }): Promise<Settlement> {
  const acp = (ACP_CONTRACT_ADDRESSES[chain().id] ?? '').toLowerCase();
  const usdc = network() === 'mainnet' ? '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913' : '0x036cbd53842c5426634e7929541ec2318f3dcf7e';
  const out: Settlement = { jobId, txs: [], fundedUsd: null, releasedUsd: null, refundedUsd: null, feeUsd: null, transfers: [] };
  const client = parties.client.toLowerCase(), provider = parties.provider.toLowerCase();
  for (const s of steps) {
    let receipt = null;
    for (const url of RPCS[network()]!) {
      try {
        receipt = await createPublicClient({ chain: chain(), transport: http(url) }).getTransactionReceipt({ hash: s.tx });
        break;
      } catch { /* try the next RPC */ }
    }
    const events: string[] = [];
    if (receipt) {
      let fee = 0n, released = false;
      for (const log of receipt.logs) {
        const addr = log.address.toLowerCase();
        if (addr === acp) {
          try {
            const ev = decodeEventLog({ abi: ACP_ABI, data: log.data, topics: log.topics });
            const args = ev.args as Record<string, unknown>;
            if (String(args.jobId ?? '') !== jobId) continue;
            events.push(ev.eventName);
            const amt = typeof args.amount === 'bigint' ? usd(args.amount) : null;
            if (ev.eventName === 'JobFunded') out.fundedUsd = amt;
            if (ev.eventName === 'PaymentReleased') { out.releasedUsd = amt; released = true; }
            if (ev.eventName === 'Refunded') out.refundedUsd = amt;
          } catch { /* not an ACP event */ }
        } else if (addr === usdc) {
          try {
            const ev = decodeEventLog({ abi: erc20Abi, data: log.data, topics: log.topics });
            if (ev.eventName !== 'Transfer') continue;
            const from = String(ev.args.from).toLowerCase(), to = String(ev.args.to).toLowerCase(), v = ev.args.value as bigint;
            if (from === acp && to !== provider && to !== client) fee += v;
            // Escrow moves go to or come from the ACP contract; anything else the client or provider sends is a fund transfer
            if ((from === client || from === provider) && to !== acp) out.transfers.push({ step: s.step, from, to, usd: usd(v) });
          } catch { /* not a transfer */ }
        }
      }
      if (released) out.feeUsd = usd(fee);
    }
    out.txs.push({ ...s, url: explorerTx(s.tx), events });
  }
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [jobId, clientAddr, providerAddr, ...txs] = process.argv.slice(2);
  if (!jobId || !clientAddr || !providerAddr || txs.length === 0) throw new Error('usage: npx tsx src/onchain.ts <jobId> <client> <provider> <tx> [tx...]');
  console.log(JSON.stringify(await settle(jobId, txs.map((tx) => ({ step: '?', tx: tx as `0x${string}` })), { client: clientAddr, provider: providerAddr }), null, 1));
}
