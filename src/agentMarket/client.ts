/**
 * The buyer's side of the agent intelligence marketplace (Ethereum use case
 * #50): an agent discovers Truvian's x402 offer, gets a price for one
 * Telegraph answer, checks it against its own spending policy, and either
 * stops there (dry run) or pays through Truvian's existing x402 client
 * (src/monad/client.ts: x402 v2, EIP-3009 USDC on Monad testnet, the
 * facilitator pays gas). Receipts are verified from the chain and the node,
 * not taken on trust.
 *
 *   const m = createAgentMarketClient({ gateway: 'https://truvian.xyz' });
 *   const offer = await m.offer();                         // GET /monad/v1
 *   const q = await m.quote('GAS_PRICE_GENERAL', { chain: 'ethereum' });  // the 402 challenge, decoded
 *   const plan = m.checkQuote(q, { maxUsd: 0.05, network: 'eip155:10143' });  // would we pay? nothing signed
 *   await m.verifyReceipt(entry);                          // a paid ask, checked on Monad and at the node
 */
import { createPublicClient, http, parseAbiItem, decodeEventLog, type Hex } from 'viem';
import { monadTestnet } from 'viem/chains';
import { MONAD_TESTNET, MONAD_USDC } from '../monad/paywall.js';

export interface Offer { network: string; asset: { symbol: string; address: string }; payTo: string; facilitator: string; x402Version: number; products: Array<{ route: string; priceUsd: number; body: string; what: string }> }

export interface Quote {
  status: number;
  resource: string | null;
  description: string | null;
  accepts: Array<{ scheme: string; network: string; amount: string; asset: string; payTo: string; maxTimeoutSeconds?: number; extra?: Record<string, unknown> }>;
  raw: string | null;
}

export interface QuoteCheck {
  pay: boolean;
  reasons: string[];
  chosen: Quote['accepts'][number] | null;
  priceUsd: number | null;
  /** The EIP-3009 authorization the payer WOULD sign (no signature, no nonce secret) */
  wouldSign: { primaryType: 'TransferWithAuthorization'; domain: { name: string; version: string; chainId: number; verifyingContract: string }; message: { from: string | null; to: string; value: string } } | null;
}

/** Decode a base64 PAYMENT-REQUIRED header (x402 v2). Pure. */
export function decodePaymentRequired(header: string | null): Omit<Quote, 'status' | 'raw'> | null {
  if (!header) return null;
  try {
    const j = JSON.parse(Buffer.from(header, 'base64').toString('utf8')) as { resource?: { url?: string; description?: string }; accepts?: Quote['accepts'] };
    return { resource: j.resource?.url ?? null, description: j.resource?.description ?? null, accepts: Array.isArray(j.accepts) ? j.accepts : [] };
  } catch {
    return null;
  }
}

/**
 * Would the agent pay this quote? Only on its network, only in the asset the
 * offer named, only to the payee the offer named, and only up to its cap. Pure.
 */
export function checkQuote(q: Quote, policy: { maxUsd: number; network: string; asset: string; payTo: string; payer?: string | null; chainId: number }): QuoteCheck {
  const reasons: string[] = [];
  const chosen = q.accepts.find((a) => a.network === policy.network) ?? null;
  if (q.status !== 402) reasons.push(`the gateway answered ${q.status}, not 402`);
  if (!chosen) reasons.push(`no payment option on ${policy.network}`);
  if (chosen && chosen.asset.toLowerCase() !== policy.asset.toLowerCase()) reasons.push(`asset ${chosen.asset} is not the offer's ${policy.asset}`);
  if (chosen && chosen.payTo.toLowerCase() !== policy.payTo.toLowerCase()) reasons.push(`payee ${chosen.payTo} is not the offer's ${policy.payTo}`);
  const priceUsd = chosen ? Number(chosen.amount) / 1_000_000 : null;
  if (priceUsd !== null && priceUsd > policy.maxUsd) reasons.push(`price $${priceUsd} is above the cap $${policy.maxUsd}`);
  const extra = (chosen?.extra ?? {}) as { name?: string; version?: string };
  return {
    pay: reasons.length === 0,
    reasons,
    chosen,
    priceUsd,
    wouldSign: chosen ? { primaryType: 'TransferWithAuthorization', domain: { name: String(extra.name ?? ''), version: String(extra.version ?? ''), chainId: policy.chainId, verifyingContract: chosen.asset }, message: { from: policy.payer ?? null, to: chosen.payTo, value: chosen.amount } } : null,
  };
}

export interface LedgerEntry { intent: string; payer: string; priceUsd: number; minerId: string | null; telegraphReceipt: string | null; signalHash: string | null; network: string; transaction: string; at: string }

export interface ReceiptCheck {
  transaction: string;
  explorer: string;
  onChain: { status: string | null; block: string | null; transfer: { from: string; to: string; value: string } | null; matches: boolean; error: string | null };
  signal: { url: string | null; intent: string | null; minerSubnet: string | null; createdAt: string | null; matches: boolean; error: string | null };
  verified: boolean;
}

const TRANSFER = parseAbiItem('event Transfer(address indexed from, address indexed to, uint256 value)');

export function createAgentMarketClient(opts: { gateway?: string; node?: string; monadRpc?: string } = {}) {
  const gateway = (opts.gateway ?? 'https://truvian.xyz').replace(/\/+$/, '');
  const node = (opts.node ?? 'https://devnode.telegraphprotocol.com').replace(/\/+$/, '');
  const monad = createPublicClient({ chain: monadTestnet, transport: http(opts.monadRpc, { timeout: 15_000 }) });
  return {
    gateway,
    async offer(): Promise<Offer> {
      const res = await fetch(`${gateway}/monad/v1`, { signal: AbortSignal.timeout(15_000) });
      if (!res.ok) throw new Error(`offer: HTTP ${res.status}`);
      return (await res.json()) as Offer;
    },
    /** POST without payment: the gateway answers 402 with its price. Costs nothing. */
    async quote(intent: string, params: Record<string, unknown>): Promise<Quote> {
      const res = await fetch(`${gateway}/monad/v1/ask`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-client': 'agent-market-dry-run' }, body: JSON.stringify({ intent, params }), signal: AbortSignal.timeout(20_000) });
      const raw = res.headers.get('payment-required');
      await res.text();
      const d = decodePaymentRequired(raw);
      return { status: res.status, resource: d?.resource ?? null, description: d?.description ?? null, accepts: d?.accepts ?? [], raw };
    },
    async ledger(limit = 5): Promise<LedgerEntry[]> {
      const res = await fetch(`${gateway}/monad/v1/ledger?limit=${limit}`, { signal: AbortSignal.timeout(15_000) });
      const j = (await res.json()) as { asks?: { latest?: LedgerEntry[] } };
      return j.asks?.latest ?? [];
    },
    /** Check a paid ask two ways: the USDC transfer on Monad, and the answer's signal at the Telegraph node. */
    async verifyReceipt(e: LedgerEntry, payTo: string, asset = MONAD_USDC[MONAD_TESTNET].address): Promise<ReceiptCheck> {
      const out: ReceiptCheck = {
        transaction: e.transaction, explorer: `https://testnet.monadscan.com/tx/${e.transaction}`,
        onChain: { status: null, block: null, transfer: null, matches: false, error: null },
        signal: { url: e.signalHash ? `${node}/engine/v1/signal/${e.signalHash}` : null, intent: null, minerSubnet: null, createdAt: null, matches: false, error: null },
        verified: false,
      };
      try {
        const rc = await monad.getTransactionReceipt({ hash: e.transaction as Hex });
        out.onChain.status = rc.status;
        out.onChain.block = rc.blockNumber.toString();
        for (const l of rc.logs) {
          if (l.address.toLowerCase() !== asset.toLowerCase()) continue;
          try {
            const d = decodeEventLog({ abi: [TRANSFER], data: l.data, topics: l.topics });
            out.onChain.transfer = { from: d.args.from, to: d.args.to, value: d.args.value.toString() };
          } catch { /* not a Transfer */ }
        }
        const want = BigInt(Math.round(e.priceUsd * 1_000_000));
        out.onChain.matches = rc.status === 'success' && !!out.onChain.transfer && out.onChain.transfer.from.toLowerCase() === e.payer.toLowerCase() && out.onChain.transfer.to.toLowerCase() === payTo.toLowerCase() && BigInt(out.onChain.transfer.value) === want;
      } catch (err) {
        out.onChain.error = (err instanceof Error ? err.message : String(err)).split('\n')[0]!.slice(0, 160);
      }
      if (out.signal.url) {
        try {
          const s = (await (await fetch(out.signal.url, { signal: AbortSignal.timeout(15_000) })).json()) as { signal?: { intent_id?: string; subnet_id?: string; created_at?: string } };
          out.signal.intent = s.signal?.intent_id ?? null;
          out.signal.minerSubnet = s.signal?.subnet_id ?? null;
          out.signal.createdAt = s.signal?.created_at ?? null;
          out.signal.matches = out.signal.intent === e.intent && (e.minerId === null || out.signal.minerSubnet === e.minerId);
        } catch (err) {
          out.signal.error = (err instanceof Error ? err.message : String(err)).slice(0, 160);
        }
      }
      out.verified = out.onChain.matches && out.signal.matches;
      return out;
    },
  };
}
