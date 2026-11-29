/**
 * Buy Telegraph intelligence from a Truvian gateway, paying in USDC on Monad.
 *
 *   const tg = createTelegraphMonadClient({ privateKey, client: 'my-agent', maxUsdPerCall: 0.10 });
 *   const r = await tg.ask('CRYPTO_PRICE_GENERAL', { symbol: 'ETH' });
 *   r.answer            // the intent's fields, from Telegraph's top-ranked miner
 *   r.telegraph.receipt // the escrow receipt for that answer
 *   r.payment           // the Monad settlement: transaction hash and explorer link
 *
 * The 402 handshake is done by the official x402 fetch wrapper (@x402/fetch,
 * x402 version 2): it reads the PAYMENT-REQUIRED header, signs an EIP-3009
 * USDC authorization with the agent's key, and sends PAYMENT-SIGNATURE. The
 * payer needs USDC only; the facilitator pays the gas. A spending cap per call
 * refuses any price above it before anything is signed.
 */
import { x402Client } from '@x402/core/client';
import type { PaymentRequirements } from '@x402/core/types';
import { toClientEvmSigner } from '@x402/evm';
import { registerExactEvmScheme } from '@x402/evm/exact/client';
import { wrapFetchWithPayment } from '@x402/fetch';
import { createPublicClient, http, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { monad, monadTestnet } from 'viem/chains';
import { MONAD_MAINNET, MONAD_TESTNET, type MonadNetwork } from './paywall.js';

export interface TelegraphMonadClientConfig {
  privateKey: Hex;
  /** The gateway's origin (default https://truvian.xyz) */
  gateway?: string;
  network?: MonadNetwork;
  /** Refuse to sign any single payment above this many USD (default 0.25) */
  maxUsdPerCall?: number;
  /** Sent as X-Client so the gateway's books show which app bought what */
  client?: string;
  rpcUrl?: string;
}

export interface GatewayResult<T = Record<string, unknown>> {
  status: number;
  body: T;
}

export class GatewayError extends Error {
  constructor(public readonly status: number, public readonly body: unknown) {
    super(`gateway answered ${status}: ${typeof body === 'object' && body && 'message' in body ? String((body as { message: unknown }).message) : JSON.stringify(body)}`);
  }
}

export function createTelegraphMonadClient(config: TelegraphMonadClientConfig) {
  const network = config.network ?? MONAD_TESTNET;
  const gateway = (config.gateway ?? 'https://truvian.xyz').replace(/\/+$/, '');
  const capAtomic = BigInt(Math.round((config.maxUsdPerCall ?? 0.25) * 1_000_000));
  const account = privateKeyToAccount(config.privateKey);
  const chain = network === MONAD_MAINNET ? monad : monadTestnet;
  const publicClient = createPublicClient({ chain, transport: http(config.rpcUrl) });
  const signer = toClientEvmSigner(account, publicClient);

  // Only this network, and nothing above the cap: a gateway asking for more is refused unsigned.
  const withinCap = (_v: number, reqs: PaymentRequirements[]) =>
    reqs.filter((r) => r.network === network && BigInt(r.amount) <= capAtomic);
  const x402 = registerExactEvmScheme(new x402Client(), { signer, networks: [network], policies: [withinCap] });
  const pay = wrapFetchWithPayment(fetch, x402);

  const post = async <T>(path: string, body: unknown): Promise<GatewayResult<T>> => {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (config.client) headers['x-client'] = config.client;
    const res = await pay(`${gateway}${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
    const text = await res.text();
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { message: text.slice(0, 300) };
    }
    if (!res.ok) throw new GatewayError(res.status, parsed);
    return { status: res.status, body: parsed as T };
  };

  return {
    address: account.address,
    network,
    gateway,
    /** One answer to any Telegraph V2 intent, paid on Monad */
    ask: (intent: string, params: Record<string, unknown>, question?: string) =>
      post<AskResponse>('/monad/v1/ask', { intent, params, ...(question ? { question } : {}) }).then((r) => r.body),
    /** Truvian's signed due diligence report, paid on Monad */
    diligence: (req: { entity: string; jurisdiction: string; wallets?: Array<{ chain: string; address: string; token: string }>; purpose?: string }) =>
      post<Record<string, unknown>>('/monad/v1/diligence', req).then((r) => r.body),
    /** The payer's USDC balance on Monad, in whole USDC */
    async usdcBalance(asset: `0x${string}`): Promise<number> {
      const raw = await publicClient.readContract({
        address: asset,
        abi: [{ type: 'function', name: 'balanceOf', stateMutability: 'view', inputs: [{ name: 'a', type: 'address' }], outputs: [{ type: 'uint256' }] }] as const,
        functionName: 'balanceOf',
        args: [account.address],
      });
      return Number(raw) / 1_000_000;
    },
  };
}

export interface AskResponse {
  intent: string;
  params: Record<string, unknown>;
  answer: Record<string, unknown> | null;
  fieldStatus: Record<string, string>;
  telegraph: {
    minerId: string | null;
    minerName: string | null;
    servedRank: number | null;
    costUsd: number | null;
    receipt: { hash: string; miner: string; amountUsd: number; settlement: string } | null;
    signalHash: string | null;
    signal: string | null;
    latencyMs: number;
  };
  payment: { network: string; asset: string; priceUsd: number; payer: string | null; transaction: string | null; explorer: string | null };
  marginUsd: number;
}
