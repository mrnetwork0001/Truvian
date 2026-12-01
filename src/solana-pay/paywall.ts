/**
 * x402 v2 on Solana: charge for a piece of work in a dollar token on Solana
 * devnet, settled through an x402 facilitator only after the work succeeded.
 *
 *   caller -> request                        (no PAYMENT-SIGNATURE header)
 *   server -> 402 + PAYMENT-REQUIRED         (base64 JSON: amount, mint, payTo, network, extra.feePayer)
 *   caller -> request + PAYMENT-SIGNATURE    (base64 JSON: a TransferChecked transaction the caller signed,
 *                                             fee payer = the facilitator, its signature still empty)
 *   server -> decodes the transaction itself (who pays, which mint, which account, how much),
 *             checks the caller's spend cap and that this payment was not used before
 *   server -> facilitator /verify
 *   server -> does the work
 *   server -> facilitator /settle            (the facilitator co-signs as fee payer and sends it)
 *   server -> reads the transaction back from Solana at confirmed commitment: the treasury's
 *             token account gained the amount
 *   server -> 200 + PAYMENT-RESPONSE         (base64 JSON: the Solana signature)
 *
 * Facilitators checked on 2026-12-01 (GET /supported, then one real devnet
 * verify and settle of 0.001 tUSD through each):
 *   https://x402.org/facilitator          x402 v2 "exact" on solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1,
 *                                          fee payer CKPKJWNdJEqa81x7CkZ14BVPiY6y16Sxs7owznqtWYp5
 *   https://facilitator.payai.network     the same, fee payer 2wKupLR9q6wXYppw8Gr2NvWxKBUqm4PPJKkQfoxHDBg4
 *
 * A signed Solana transaction lives only until its blockhash expires (about
 * 60 to 90 s), so the work between verify and settle must finish well inside
 * that; the routes give Telegraph a deadline for it.
 */
import { createHash } from 'node:crypto';
import { HTTPFacilitatorClient } from '@x402/core/server';
import { decodePaymentSignatureHeader, encodePaymentRequiredHeader, encodePaymentResponseHeader } from '@x402/core/http';
import type { PaymentPayload, PaymentRequirements, SettleResponse, SupportedResponse, VerifyResponse } from '@x402/core/types';
import { decodeExactPayment, destinationAta, PaymentDecodeError, RPC_URLS, SOLANA_DEVNET, usdToAtomic, type DecodedPayment, type PayAsset, type SvmNetwork } from './svm.js';

export const DEFAULT_FACILITATOR = 'https://x402.org/facilitator';

/** The facilitator calls the paywall makes (HTTPFacilitatorClient in production). */
export interface Facilitator {
  getSupported(): Promise<SupportedResponse>;
  verify(payload: PaymentPayload, requirements: PaymentRequirements): Promise<VerifyResponse>;
  settle(payload: PaymentPayload, requirements: PaymentRequirements): Promise<SettleResponse>;
}

/** What the chain says a settlement did. */
export interface OnChainReceipt {
  found: boolean;
  succeeded: boolean;
  slot: number | null;
  commitment: 'confirmed';
  /** Atomic units the treasury's account of the mint gained in this transaction */
  receivedRaw: string | null;
  feePayer: string | null;
  source: string;
  error?: string;
}

/** Read a settled transaction back from Solana (getTransaction at confirmed). */
export type ChainConfirm = (signature: string, mint: string, owner: string) => Promise<OnChainReceipt>;

export interface SolanaPaywallConfig {
  payTo: string;
  network?: SvmNetwork;
  /** Accepted dollar tokens, in the order offered */
  assets: PayAsset[];
  facilitatorUrl?: string;
  /** Inject a facilitator (tests); defaults to HTTPFacilitatorClient on facilitatorUrl */
  facilitator?: Facilitator;
  /** Inject the chain read (tests); defaults to getTransaction on the network's RPC */
  confirm?: ChainConfirm;
  maxTimeoutSeconds?: number;
}

export interface Offer {
  priceUsd: number;
  resource: string;
  description: string;
}

export interface Challenge {
  status: 402;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

export interface VerifiedPayment {
  payer: string;
  asset: PayAsset;
  amountRaw: bigint;
  payload: PaymentPayload;
  requirements: PaymentRequirements;
  decoded: DecodedPayment;
  /** sha256 of the signed transaction: one payment, one use */
  key: string;
}

export interface Settlement {
  success: boolean;
  transaction: string | null;
  network: string;
  payer: string | null;
  reason: string | null;
  onChain: OnChainReceipt | null;
  header: string;
}

/** A refusal before any facilitator call: the cap, or a payment already used. */
export interface Refusal {
  status: number;
  body: Record<string, unknown>;
}

export interface SolanaPaywall {
  network: SvmNetwork;
  payTo: string;
  assets: PayAsset[];
  facilitatorUrl: string;
  /** The facilitator's fee payer for this network, read from its /supported */
  feePayer(): Promise<string>;
  requirementsFor(offer: Offer): Promise<PaymentRequirements[]>;
  /**
   * Read the request's payment. `guard` sees the decoded payer and price before
   * the facilitator is asked, and may refuse (the spend cap).
   */
  admit(
    headers: Record<string, unknown>,
    offer: Offer,
    guard?: (payer: string, priceUsd: number) => Refusal | null,
  ): Promise<{ challenge: Challenge } | { refused: Refusal } | { paid: VerifiedPayment }>;
  /** Move the money, then read it back from the chain. Call only after the work succeeded. */
  settle(paid: VerifiedPayment): Promise<Settlement>;
  /** Forget a payment that was admitted but will not be settled, so the buyer can send it again. */
  release(paid: VerifiedPayment): void;
}

function header(headers: Record<string, unknown>, name: string): string | null {
  const v = headers[name.toLowerCase()] ?? headers[name];
  if (Array.isArray(v)) return typeof v[0] === 'string' ? v[0] : null;
  return typeof v === 'string' && v.trim() !== '' ? v.trim() : null;
}

/** getTransaction at confirmed, polled while the RPC catches up; what the owner's account of the mint gained. */
export function rpcConfirm(network: SvmNetwork, opts: { attempts?: number; delayMs?: number } = {}): ChainConfirm {
  const url = RPC_URLS[network];
  return async (signature, mint, owner) => {
    const base: OnChainReceipt = { found: false, succeeded: false, slot: null, commitment: 'confirmed', receivedRaw: null, feePayer: null, source: `${new URL(url).host} getTransaction (confirmed)` };
    let lastError: string | undefined;
    for (let i = 0; i < (opts.attempts ?? 10); i++) {
      try {
        const res = await fetch(url, {
          method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(15_000),
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getTransaction', params: [signature, { encoding: 'jsonParsed', commitment: 'confirmed', maxSupportedTransactionVersion: 0 }] }),
        });
        const body = (await res.json()) as { result?: any; error?: { message?: string } };
        if (body.error) throw new Error(body.error.message ?? 'RPC error');
        const tx = body.result;
        if (tx?.meta) {
          type Bal = { mint: string; owner?: string; uiTokenAmount: { amount: string } };
          const sum = (list: Bal[] | null | undefined) => (list ?? []).filter((b) => b.mint === mint && b.owner === owner).reduce((s, b) => s + BigInt(b.uiTokenAmount.amount), 0n);
          const keys = tx.transaction?.message?.accountKeys ?? [];
          const fp = keys[0] ? (typeof keys[0] === 'string' ? keys[0] : keys[0].pubkey) : null;
          return { ...base, found: true, succeeded: tx.meta.err === null, slot: tx.slot ?? null, receivedRaw: (sum(tx.meta.postTokenBalances) - sum(tx.meta.preTokenBalances)).toString(), feePayer: fp };
        }
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
      }
      await new Promise((r) => setTimeout(r, opts.delayMs ?? 1500));
    }
    return lastError ? { ...base, error: lastError } : base;
  };
}

export function createSolanaPaywall(config: SolanaPaywallConfig): SolanaPaywall {
  const network = config.network ?? SOLANA_DEVNET;
  const facilitatorUrl = config.facilitatorUrl ?? DEFAULT_FACILITATOR;
  const facilitator: Facilitator = config.facilitator ?? new HTTPFacilitatorClient({ url: facilitatorUrl, timeoutMs: 30_000 });
  const confirm = config.confirm ?? rpcConfirm(network);
  const maxTimeoutSeconds = config.maxTimeoutSeconds ?? 60;
  if (config.assets.length === 0) throw new Error('at least one asset must be accepted');

  // The fee payer comes from the facilitator's /supported; cached for ten minutes.
  let feePayerCache: { value: string; at: number } | null = null;
  const feePayer = async () => {
    if (feePayerCache && Date.now() - feePayerCache.at < 600_000) return feePayerCache.value;
    const sup = await facilitator.getSupported();
    const kind = sup.kinds.find((k) => k.x402Version === 2 && k.scheme === 'exact' && k.network === network);
    const fp = kind?.extra && typeof (kind.extra as Record<string, unknown>).feePayer === 'string' ? String((kind.extra as Record<string, unknown>).feePayer) : null;
    if (!fp) throw new Error(`the facilitator ${facilitatorUrl} does not offer x402 v2 exact on ${network}`);
    feePayerCache = { value: fp, at: Date.now() };
    return fp;
  };

  const requirementsFor = async (offer: Offer): Promise<PaymentRequirements[]> => {
    const fp = await feePayer();
    return config.assets.map((a) => ({
      scheme: 'exact', network, amount: usdToAtomic(offer.priceUsd, a.decimals), asset: a.mint, payTo: config.payTo, maxTimeoutSeconds,
      extra: { feePayer: fp },
    }) as PaymentRequirements);
  };

  const challenge = async (offer: Offer, error: string): Promise<Challenge> => {
    const accepts = await requirementsFor(offer);
    const required = { x402Version: 2, error, resource: { url: offer.resource, description: offer.description, mimeType: 'application/json' }, accepts };
    return { status: 402, headers: { 'PAYMENT-REQUIRED': encodePaymentRequiredHeader(required as never) }, body: required };
  };

  // One payment, one use: a signed transaction seen here cannot buy a second answer,
  // even while the first is still settling (the spec's duplicate-settlement warning).
  const used = new Map<string, number>();
  const USED_TTL_MS = 10 * 60_000;
  const sweep = () => { const now = Date.now(); for (const [k, t] of used) if (now - t > USED_TTL_MS) used.delete(k); };

  return {
    network,
    payTo: config.payTo,
    assets: config.assets,
    facilitatorUrl,
    feePayer,
    requirementsFor,
    async admit(headers, offer, guard) {
      const raw = header(headers, 'payment-signature') ?? header(headers, 'x-payment');
      if (!raw) return { challenge: await challenge(offer, 'payment required') };
      let payload: PaymentPayload;
      try {
        payload = decodePaymentSignatureHeader(raw);
      } catch {
        return { challenge: await challenge(offer, 'PAYMENT-SIGNATURE is not a base64 x402 v2 payment payload') };
      }
      const accepts = await requirementsFor(offer);
      const acc = (payload.accepted ?? {}) as Partial<PaymentRequirements>;
      const requirements = accepts.find((r) => r.scheme === acc.scheme && r.network === acc.network && r.asset === acc.asset && r.payTo === acc.payTo && r.amount === acc.amount
        && (r.extra as Record<string, unknown>).feePayer === (acc.extra as Record<string, unknown> | undefined)?.feePayer);
      if (payload.x402Version !== 2 || !requirements) return { challenge: await challenge(offer, 'the payment does not match this price, token, network, payee or fee payer') };
      const asset = config.assets.find((a) => a.mint === requirements.asset)!;
      const tx = (payload.payload as Record<string, unknown> | undefined)?.transaction;
      if (typeof tx !== 'string') return { challenge: await challenge(offer, 'payload.transaction is missing') };

      // Read the transaction ourselves before anyone else: it must pay what the offer says, where it says.
      let decoded: DecodedPayment;
      try {
        decoded = decodeExactPayment(tx);
      } catch (err) {
        return { challenge: await challenge(offer, `payment rejected: ${err instanceof PaymentDecodeError ? err.message : 'unreadable transaction'}`) };
      }
      const amountRaw = BigInt(requirements.amount);
      const problems = [
        decoded.feePayer !== (requirements.extra as Record<string, unknown>).feePayer && 'its fee payer is not the facilitator\'s',
        decoded.mint !== asset.mint && 'it moves a different token',
        decoded.program !== asset.program && 'it uses a different token program',
        decoded.destination !== destinationAta(config.payTo, asset.mint, asset.program) && 'it pays a different account',
        decoded.amount !== amountRaw && `it moves ${decoded.amount} units, not ${amountRaw}`,
        !decoded.signedByPayer && 'the payer has not signed it',
      ].filter(Boolean);
      if (problems.length > 0) return { challenge: await challenge(offer, `payment rejected: ${problems.join('; ')}`) };

      sweep();
      const key = createHash('sha256').update(tx).digest('hex');
      if (used.has(key)) return { refused: { status: 409, body: { error: 'PAYMENT_ALREADY_USED', message: 'this signed payment was already presented; sign a new one', charged: false } } };
      const refusal = guard?.(decoded.payer, offer.priceUsd) ?? null;
      if (refusal) return { refused: refusal };

      let verified: VerifyResponse;
      try {
        verified = await facilitator.verify(payload, requirements);
      } catch (err) {
        const reason = (err as { invalidReason?: string }).invalidReason ?? (err instanceof Error ? err.message : String(err));
        return { challenge: await challenge(offer, `payment rejected by the facilitator: ${reason}`) };
      }
      if (!verified.isValid) return { challenge: await challenge(offer, `payment rejected by the facilitator: ${verified.invalidReason ?? 'invalid'}`) };
      used.set(key, Date.now());
      return { paid: { payer: decoded.payer, asset, amountRaw, payload, requirements, decoded, key } };
    },
    async settle(paid) {
      let res: SettleResponse;
      // One retry for a transport failure: Solana runs a given signed transaction at most once.
      for (let attempt = 1; ; attempt++) {
        try {
          res = await facilitator.settle(paid.payload, paid.requirements);
          break;
        } catch (err) {
          res = { success: false, errorReason: (err as { errorReason?: string }).errorReason ?? (err instanceof Error ? err.message : String(err)), transaction: '', network: paid.requirements.network } as SettleResponse;
          if (attempt >= 2) break;
          await new Promise((r) => setTimeout(r, 1500));
        }
      }
      const out: Settlement = {
        success: res.success,
        transaction: res.transaction || null,
        network: String(res.network ?? network),
        payer: res.payer ?? paid.payer,
        reason: res.success ? null : String(res.errorReason ?? 'settlement failed'),
        onChain: null,
        header: encodePaymentResponseHeader(res),
      };
      if (!out.success || !out.transaction) return out;
      // The facilitator says it landed; the chain must say so too, to the treasury, for the amount.
      const chain = await confirm(out.transaction, paid.asset.mint, config.payTo);
      out.onChain = chain;
      if (chain.found && (!chain.succeeded || chain.receivedRaw !== paid.amountRaw.toString())) {
        return { ...out, success: false, reason: `the facilitator reported ${out.transaction}, but on chain it ${chain.succeeded ? `paid the treasury ${chain.receivedRaw} units, not ${paid.amountRaw}` : 'failed'}` };
      }
      return out;
    },
    release(paid) {
      used.delete(paid.key);
    },
  };
}
