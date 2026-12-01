/**
 * Buy Telegraph intelligence from Truvian's gateway, paying per answer in a
 * dollar token on Solana devnet over x402.
 *
 *   const tg = createTelegraphSolanaClient({ keypair, client: 'my-agent', maxUsdPerCall: 0.10, maxUsdTotal: 1 });
 *   const r = await tg.ask('CRYPTO_PRICE_USD', { symbol: 'SOL' });
 *   r.answer             // the intent's fields, from Telegraph's top-ranked miner
 *   r.telegraph.receipt  // the escrow receipt for that answer
 *   r.payment.signature  // the Solana transaction that paid for it, read back at confirmed
 *   const p = await tg.pretrade({ pool, mint, tradeUsd: 500 });
 *   p.report.decision    // GO | REVIEW | BLOCK
 *
 * The 402 handshake is the official x402 fetch wrapper (@x402/fetch, x402
 * version 2); the Solana `exact` scheme is ./svm.ts on @solana/web3.js. The
 * agent signs a TransferChecked from its token account to the gateway's; the
 * facilitator adds the fee-payer signature and pays the SOL fee, so the agent
 * needs the dollar token only.
 *
 * Spend controls, all checked before anything is signed:
 *   - maxUsdPerCall: no single payment above it
 *   - maxUsdTotal:   this client's whole budget; a call that would pass it is refused
 *   - payTo:         when set, pay only that treasury (a gateway naming another payee is refused)
 *   - only Solana devnet, only the dollar tokens listed in `assets`, only one the wallet holds enough of
 * The gateway keeps its own cap per payer wallet as well (429 SPEND_CAP_REACHED).
 */
import { Connection, type Keypair, PublicKey } from '@solana/web3.js';
import { x402Client } from '@x402/core/client';
import type { PaymentRequirements, SchemeNetworkClient } from '@x402/core/types';
import { wrapFetchWithPayment } from '@x402/fetch';
import { getAssociatedTokenAddressSync } from '@solana/spl-token';
import { buildExactPayment, DEVNET_ASSETS, programKey, RPC_URLS, SOLANA_DEVNET, type PayAsset } from './svm.js';
import type { PretradeReport } from './pretrade.js';

/** x402 `exact` on Solana for a web3.js Keypair. */
export class ExactSvmClient implements SchemeNetworkClient {
  readonly scheme = 'exact';
  constructor(private readonly keypair: Keypair, private readonly connection: Connection, private readonly assets: PayAsset[]) {}

  async createPaymentPayload(x402Version: number, req: PaymentRequirements) {
    const extra = (req.extra ?? {}) as Record<string, unknown>;
    const feePayer = typeof extra.feePayer === 'string' ? extra.feePayer : null;
    if (!feePayer) throw new Error('the payment requirements name no fee payer (extra.feePayer)');
    const asset = this.assets.find((a) => a.mint === req.asset);
    if (!asset) throw new Error(`asset ${req.asset} is not one this client pays in`);
    const blockhash = typeof extra.recentBlockhash === 'string' ? extra.recentBlockhash : (await this.connection.getLatestBlockhash('confirmed')).blockhash;
    const transaction = buildExactPayment({
      payer: this.keypair, feePayer, payTo: req.payTo, mint: asset.mint, decimals: asset.decimals, program: asset.program,
      amount: BigInt(req.amount), recentBlockhash: blockhash, ...(typeof extra.memo === 'string' ? { memo: extra.memo } : {}),
    });
    return { x402Version, payload: { transaction } };
  }
}

export interface TelegraphSolanaClientConfig {
  keypair: Keypair;
  /** The gateway's origin (default https://truvian.xyz) */
  gateway?: string;
  /** Refuse to sign any single payment above this many USD (default 0.10) */
  maxUsdPerCall?: number;
  /** This client's total budget in USD (default 1.00) */
  maxUsdTotal?: number;
  /** Pay only this treasury address */
  payTo?: string;
  /** Dollar tokens to pay in, by symbol (default every devnet one the gateway takes: USDC, TUSD) */
  assets?: string[];
  /** Sent as X-Client so the gateway's books show which agent bought what */
  client?: string;
  rpcUrl?: string;
}

export class GatewayError extends Error {
  constructor(public readonly status: number, public readonly body: unknown) {
    super(`gateway answered ${status}: ${typeof body === 'object' && body && 'message' in body ? String((body as { message: unknown }).message) : JSON.stringify(body)}`);
  }
}

export interface PaymentView {
  network: string;
  asset: { symbol: string; mint: string; label: string };
  priceUsd: number;
  amountRaw: string;
  payer: string | null;
  payTo: string;
  facilitator: string;
  signature: string | null;
  explorer: string | null;
  onChain: { found: boolean; succeeded: boolean; slot: number | null; commitment: string; receivedRaw: string | null; feePayer: string | null; source: string } | null;
}

export interface Paid {
  payment: PaymentView;
  allowance: { payer: string; capUsd: number; spentUsd24h: number; inFlightUsd: number; remainingUsd: number };
  books: { telegraphUsd: number; marginUsd: number; heldAnswer: boolean; ledger: string };
}

export interface AskResponse extends Paid {
  intent: string;
  params: Record<string, unknown>;
  miner: string | null;
  answer: Record<string, unknown> | null;
  fieldStatus: Record<string, string>;
  telegraph: {
    minerId: string | null; minerName: string | null; servedRank: number | null; costUsd: number | null;
    receipt: { hash: string; miner: string; amountUsd: number; settlement: string } | null;
    signalHash: string | null; signal: string | null; latencyMs: number;
  };
}

export interface PretradeResponse extends Paid {
  report: PretradeReport;
}

export function createTelegraphSolanaClient(config: TelegraphSolanaClientConfig) {
  const gateway = (config.gateway ?? 'https://truvian.xyz').replace(/\/+$/, '');
  const connection = new Connection(config.rpcUrl ?? RPC_URLS[SOLANA_DEVNET], 'confirmed');
  const assets = (config.assets ?? Object.keys(DEVNET_ASSETS)).map((s) => {
    const a = DEVNET_ASSETS[s.toUpperCase()];
    if (!a) throw new Error(`unknown devnet asset ${s}; known: ${Object.keys(DEVNET_ASSETS).join(', ')}`);
    return a;
  });
  const perCall = BigInt(Math.round((config.maxUsdPerCall ?? 0.1) * 1_000_000));
  const total = BigInt(Math.round((config.maxUsdTotal ?? 1) * 1_000_000));
  let spentMicros = 0n;
  /** Atomic balance per mint, refreshed before each paid call */
  const holdings = new Map<string, bigint>();

  const micros = (r: PaymentRequirements) => {
    const a = assets.find((x) => x.mint === r.asset)!;
    const raw = BigInt(r.amount);
    return a.decimals >= 6 ? raw / 10n ** BigInt(a.decimals - 6) : raw * 10n ** BigInt(6 - a.decimals);
  };

  const x402 = new x402Client()
    .register(SOLANA_DEVNET, new ExactSvmClient(config.keypair, connection, assets))
    // Our own caps below replace the SDK's USD table, which has no Solana devnet tokens.
    .setSpendControls({ maxAmountPerPayment: false, allowedAssets: assets.map((a) => ({ network: SOLANA_DEVNET, asset: a.mint, maxAmountPerPayment: perCall.toString() })) })
    .registerPolicy((_v, reqs) => reqs.filter((r) =>
      r.network === SOLANA_DEVNET
      && r.scheme === 'exact'
      && assets.some((a) => a.mint === r.asset)
      && (!config.payTo || r.payTo === config.payTo)
      && micros(r) <= perCall
      && spentMicros + micros(r) <= total
      && (holdings.get(r.asset) ?? 0n) >= BigInt(r.amount)))
    // Prefer the order of `assets`
    .registerPolicy((_v, reqs) => [...reqs].sort((a, b) => assets.findIndex((x) => x.mint === a.asset) - assets.findIndex((x) => x.mint === b.asset)));
  const pay = wrapFetchWithPayment(fetch, x402);

  async function refreshHoldings() {
    await Promise.all(assets.map(async (a) => {
      const ata = getAssociatedTokenAddressSync(new PublicKey(a.mint), config.keypair.publicKey, false, programKey(a.program));
      try {
        const b = await connection.getTokenAccountBalance(ata, 'confirmed');
        holdings.set(a.mint, BigInt(b.value.amount));
      } catch {
        holdings.set(a.mint, 0n); // no token account
      }
    }));
  }

  async function post<T extends Paid>(path: string, body: unknown): Promise<T> {
    await refreshHoldings();
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (config.client) headers['x-client'] = config.client;
    let res: Response;
    try {
      res = await pay(`${gateway}${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
    } catch (err) {
      // The SDK throws when no offered payment passes the policies: out of budget, over the cap, or no balance.
      throw new GatewayError(402, { message: `not paid: ${err instanceof Error ? err.message : String(err)} (budget left $${budgetLeftUsd()}, per call $${Number(perCall) / 1e6}, holdings ${[...holdings].map(([m, v]) => `${assets.find((a) => a.mint === m)?.symbol}=${v}`).join(' ')})` });
    }
    const text = await res.text();
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { message: text.slice(0, 300) };
    }
    if (!res.ok) throw new GatewayError(res.status, parsed);
    const out = parsed as T;
    if (out.payment?.signature) spentMicros += BigInt(Math.round(out.payment.priceUsd * 1_000_000));
    return out;
  }

  const budgetLeftUsd = () => Number(total - spentMicros) / 1_000_000;

  return {
    address: config.keypair.publicKey.toBase58(),
    gateway,
    /** One answer to any Telegraph V2 intent; `miner` pins a miner node id */
    ask: (intent: string, params: Record<string, unknown>, opts: { question?: string; miner?: string } = {}) =>
      post<AskResponse>('/solana/v1/ask', { intent, params, ...opts }),
    /** GO / REVIEW / BLOCK before a swap on a Solana mainnet pool */
    pretrade: (req: { pool: string; mint: string; tradeUsd: number; symbol?: string }) => post<PretradeResponse>('/solana/v1/pretrade', req),
    /** What this client has paid so far, and what is left of its budget */
    spentUsd: () => Number(spentMicros) / 1_000_000,
    budgetLeftUsd,
    /** The gateway's own view of this wallet's 24-hour cap */
    allowance: async () => (await fetch(`${gateway}/solana/v1/allowance/${config.keypair.publicKey.toBase58()}`)).json(),
    /** Balances of the accepted dollar tokens, in whole units */
    async balances(): Promise<Record<string, number>> {
      await refreshHoldings();
      return Object.fromEntries(assets.map((a) => [a.symbol, Number(holdings.get(a.mint) ?? 0n) / 10 ** a.decimals]));
    },
  };
}
