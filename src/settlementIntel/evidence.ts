/**
 * The chain evidence for a settlement record (Ethereum use case #54).
 * Receipts come from receipt archives only (src/truth/endpoints.ts): a pruned
 * node answers null for an old transaction exactly as for one that never
 * existed, so only an archive may say "not found".
 */
import { decodeEventLog, parseAbi, parseAbiItem, type PublicClient, type TransactionReceipt } from 'viem';
import { receiptArchives } from '../truth/endpoints.js';
import { tryRead, type EvmChain } from '../treasury/rpc.js';
import { USDC } from './cost.js';
import type { CctpEvidence, TxEvidence } from './records.js';

const TRANSFER = parseAbiItem('event Transfer(address indexed from, address indexed to, uint256 value)');
const DEPOSIT_FOR_BURN = parseAbiItem('event DepositForBurn(address indexed burnToken, uint256 amount, address indexed depositor, bytes32 mintRecipient, uint32 destinationDomain, bytes32 destinationTokenMessenger, bytes32 destinationCaller, uint256 maxFee, uint32 indexed minFinalityThreshold, bytes hookData)');
/** CCTP v2 TokenMessengerV2 (same address on every chain; code checked on Base 30 Nov 2026). */
export const TOKEN_MESSENGER_V2 = '0x28b5a0e9C621a5BadaA536219b3a228C8168cf5d';
/** CCTP v2 MessageTransmitterV2 (localDomain() read 3 on Arbitrum, 30 Nov 2026). */
export const MESSAGE_TRANSMITTER_V2 = '0x81D40F21F12A8F0E3252Bccb954D722d4c464B64' as const;
export const CCTP_DOMAIN: Record<EvmChain, number> = { ethereum: 0, optimism: 2, arbitrum: 3, base: 6 };
const transmitter = parseAbi(['function usedNonces(bytes32) view returns (uint256)', 'function localDomain() view returns (uint32)']);
const ALL: EvmChain[] = ['ethereum', 'base', 'optimism', 'arbitrum'];

async function receiptFrom(chain: EvmChain, hash: `0x${string}`): Promise<{ receipt: TransactionReceipt | null; asked: string[]; source: string | null; errors: string[] }> {
  const asked: string[] = [];
  const errors: string[] = [];
  for (const e of receiptArchives(chain)) {
    try {
      const r = await e.client.getTransactionReceipt({ hash });
      return { receipt: r, asked: [...asked, e.url], source: e.url, errors };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/could not be found|not found/i.test(msg)) asked.push(e.url);
      else errors.push(`${new URL(e.url).host}: ${msg.split('\n')[0]!.slice(0, 100)}`);
    }
  }
  return { receipt: null, asked, source: null, errors };
}

export async function readTxEvidence(chain: EvmChain, hash: `0x${string}`, lookElsewhere = true): Promise<TxEvidence & { receipt: TransactionReceipt | null }> {
  const r = await receiptFrom(chain, hash);
  const base: TxEvidence = { chain, found: false, asked: r.asked, status: null, blockNumber: null, blockTime: null, finalizedBlock: null, final: null, transfers: [], feeWei: null, foundOn: [], source: r.source, error: null };
  if (!r.receipt) {
    // Not found by an archive that answered: say so only if at least one answered "not found" and none failed.
    if (r.asked.length === 0) return { ...base, error: r.errors.join('; ') || 'no archive answered', receipt: null };
    if (lookElsewhere) {
      for (const other of ALL.filter((c) => c !== chain)) {
        const o = await receiptFrom(other, hash);
        if (o.receipt) base.foundOn.push(`${other} (block ${o.receipt.blockNumber}, ${o.receipt.status})`);
      }
    }
    return { ...base, receipt: null };
  }
  const rc = r.receipt;
  const usdc = USDC[chain].toLowerCase();
  const transfers = rc.logs.filter((l) => l.address.toLowerCase() === usdc).flatMap((l) => {
    try {
      const d = decodeEventLog({ abi: [TRANSFER], data: l.data, topics: l.topics });
      return [{ from: d.args.from, to: d.args.to, raw: d.args.value.toString() }];
    } catch { return []; }
  });
  const l1Fee = (rc as unknown as { l1Fee?: bigint | string | null }).l1Fee;
  const fee = rc.gasUsed * rc.effectiveGasPrice + (l1Fee === undefined || l1Fee === null ? 0n : BigInt(l1Fee));
  const blocks = await tryRead(chain, async (c: PublicClient) => {
    const [b, f] = await Promise.all([c.getBlock({ blockNumber: rc.blockNumber }), c.getBlock({ blockTag: 'finalized' })]);
    return { time: new Date(Number(b.timestamp) * 1000).toISOString(), finalized: f.number };
  });
  return {
    ...base, found: true, status: rc.status === 'success' ? 'success' : 'reverted', blockNumber: rc.blockNumber.toString(),
    blockTime: blocks.value?.time ?? null, finalizedBlock: blocks.value ? blocks.value.finalized.toString() : null,
    final: blocks.value ? rc.blockNumber <= blocks.value.finalized : null,
    transfers, feeWei: fee.toString(), error: blocks.error, receipt: rc,
  };
}

/** CCTP v2: the burn in the source receipt, Circle's attestation, and the destination's nonce. */
export async function readCctp(source: EvmChain, dest: EvmChain, hash: string, receipt: TransactionReceipt | null): Promise<CctpEvidence> {
  const log = receipt?.logs.find((l) => l.address.toLowerCase() === TOKEN_MESSENGER_V2.toLowerCase());
  let burn: CctpEvidence['burn'] = null;
  if (log) {
    try {
      const d = decodeEventLog({ abi: [DEPOSIT_FOR_BURN], data: log.data, topics: log.topics });
      burn = { amountRaw: d.args.amount.toString(), mintRecipient: d.args.mintRecipient, destinationDomain: d.args.destinationDomain, maxFeeRaw: d.args.maxFee.toString(), minFinalityThreshold: d.args.minFinalityThreshold };
    } catch { burn = null; }
  }
  const url = `https://iris-api.circle.com/v2/messages/${CCTP_DOMAIN[source]}?transactionHash=${hash}`;
  const attestation: CctpEvidence['attestation'] = { status: null, nonce: null, url, error: null };
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
    const j = (await res.json()) as { messages?: Array<{ status?: string; eventNonce?: string; decodedMessage?: { nonce?: string } }> };
    const m = j.messages?.[0];
    if (!res.ok || !m) attestation.error = `HTTP ${res.status}, no message`;
    else { attestation.status = m.status ?? null; attestation.nonce = m.eventNonce ?? m.decodedMessage?.nonce ?? null; }
  } catch (err) {
    attestation.error = err instanceof Error ? err.message.slice(0, 120) : String(err);
  }
  let destinationUsed: boolean | null = null;
  let destinationSource: string | null = null;
  let destinationError: string | null = null;
  if (attestation.nonce) {
    const r = await tryRead(dest, async (c: PublicClient) => {
      const local = await c.readContract({ address: MESSAGE_TRANSMITTER_V2, abi: transmitter, functionName: 'localDomain' });
      if (local !== CCTP_DOMAIN[dest]) throw new Error(`MessageTransmitterV2 on ${dest} reports domain ${local}`);
      return c.readContract({ address: MESSAGE_TRANSMITTER_V2, abi: transmitter, functionName: 'usedNonces', args: [attestation.nonce as `0x${string}`] });
    });
    destinationUsed = r.value === null ? null : r.value > 0n;
    destinationSource = r.source;
    destinationError = r.error;
  }
  return { burn, attestation, destinationUsed, destinationSource, destinationError };
}

/** The newest successful USDC transfer() in the latest Ethereum block: real, and too recent to be final. */
export async function newestEthereumTransfer(): Promise<{ hash: `0x${string}`; to: `0x${string}`; raw: bigint; block: bigint } | null> {
  const r = await tryRead('ethereum', async (c: PublicClient) => {
    const b = await c.getBlock({ blockTag: 'latest', includeTransactions: true });
    for (const t of [...b.transactions].reverse()) {
      if (t.to?.toLowerCase() !== USDC.ethereum.toLowerCase() || !t.input.startsWith('0xa9059cbb')) continue;
      const rc = await c.getTransactionReceipt({ hash: t.hash });
      if (rc.status !== 'success') continue;
      return { hash: t.hash, to: `0x${t.input.slice(34, 74)}` as `0x${string}`, raw: BigInt(`0x${t.input.slice(74, 138)}`), block: b.number };
    }
    return null;
  });
  return r.value;
}
