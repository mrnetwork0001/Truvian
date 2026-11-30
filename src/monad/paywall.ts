/**
 * x402 v2 on Monad: charge for any piece of work, settled in USDC on Monad.
 *
 * Framework-free and reusable: give it a price, a payee and the request's
 * headers, and it answers either "402, here is how to pay" or "paid, here is
 * the verified payment". Settlement happens only after the work succeeded, so
 * a caller is never charged for a failed answer.
 *
 *   caller -> request                       (no PAYMENT-SIGNATURE header)
 *   server -> 402 + PAYMENT-REQUIRED        (base64 JSON: price, asset, payTo, network)
 *   caller -> request + PAYMENT-SIGNATURE   (base64 JSON: EIP-3009 authorization, signed)
 *   server -> facilitator /verify           (is it good for this price?)
 *   server -> does the work
 *   server -> facilitator /settle           (moves the USDC on Monad; the facilitator pays gas)
 *   server -> 200 + PAYMENT-RESPONSE        (base64 JSON: settlement tx hash)
 *
 * Wire format: x402 version 2 through the official @x402/core and @x402/evm
 * packages. Monad testnet facts checked on 2026-11-29: chain id 10143
 * (eip155:10143), USDC 0x534b2f3A21130d7a60830c2Df862319e593943A3 with
 * EIP-712 domain name "USDC" version "2" (read from the contract), and
 * https://x402-facilitator.molandak.org listing scheme "exact" on eip155:10143.
 */
import { HTTPFacilitatorClient, x402ResourceServer } from '@x402/core/server';
import { decodePaymentSignatureHeader, encodePaymentRequiredHeader, encodePaymentResponseHeader } from '@x402/core/http';
import type { PaymentPayload, PaymentRequirements, SettleResponse } from '@x402/core/types';
import { ExactEvmScheme } from '@x402/evm/exact/server';

export const MONAD_TESTNET = 'eip155:10143' as const;
export const MONAD_MAINNET = 'eip155:143' as const;
export type MonadNetwork = typeof MONAD_TESTNET | typeof MONAD_MAINNET;

/** USDC on each Monad network, with the EIP-712 domain its transferWithAuthorization signs under. */
export const MONAD_USDC: Record<MonadNetwork, { address: `0x${string}`; name: string; version: string }> = {
  'eip155:10143': { address: '0x534b2f3A21130d7a60830c2Df862319e593943A3', name: 'USDC', version: '2' },
  'eip155:143': { address: '0x754704Bc059F8C67012fEd69BC8A327a5aafb603', name: 'USDC', version: '2' },
};

export const DEFAULT_FACILITATOR = 'https://x402-facilitator.molandak.org';

export interface PaywallConfig {
  /** Who is paid */
  payTo: `0x${string}`;
  network?: MonadNetwork;
  facilitatorUrl?: string;
  /** How long a signed authorization stays usable */
  maxTimeoutSeconds?: number;
  /** Per-call limit on the facilitator (verify, settle, supported); the SDK's default is 90 s */
  facilitatorTimeoutMs?: number;
}

export interface Offer {
  priceUsd: number;
  /** The URL being sold, shown to the payer */
  resource: string;
  description: string;
  mimeType?: string;
}

/** What to send back when the request carries no usable payment. */
export interface Challenge {
  status: 402;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

/** A payment that verified; settle it once the work succeeded. */
export interface VerifiedPayment {
  payer: string | null;
  payload: PaymentPayload;
  requirements: PaymentRequirements;
}

export interface Settlement {
  success: boolean;
  transaction: string | null;
  network: string;
  payer: string | null;
  reason: string | null;
  /** The PAYMENT-RESPONSE header value to return */
  header: string;
}

export interface MonadPaywall {
  network: MonadNetwork;
  payTo: `0x${string}`;
  asset: `0x${string}`;
  facilitatorUrl: string;
  /** Read the request's payment: a challenge to return, or a verified payment to settle later. */
  admit(headers: Record<string, unknown>, offer: Offer): Promise<{ challenge: Challenge } | { paid: VerifiedPayment }>;
  /** Move the money. Call only after the work succeeded. */
  settle(paid: VerifiedPayment): Promise<Settlement>;
}

/** Whole USD to USDC's 6-decimal atomic units, without float drift. */
export function usdToAtomic(usd: number): string {
  if (!Number.isFinite(usd) || usd <= 0) throw new Error('price must be a positive number of US dollars');
  return String(Math.round(usd * 1_000_000));
}

function header(headers: Record<string, unknown>, name: string): string | null {
  const v = headers[name.toLowerCase()] ?? headers[name];
  if (Array.isArray(v)) return typeof v[0] === 'string' ? v[0] : null;
  return typeof v === 'string' && v.trim() !== '' ? v.trim() : null;
}

export function createMonadPaywall(config: PaywallConfig): MonadPaywall {
  const network = config.network ?? MONAD_TESTNET;
  const usdc = MONAD_USDC[network];
  const facilitatorUrl = config.facilitatorUrl ?? DEFAULT_FACILITATOR;
  const maxTimeoutSeconds = config.maxTimeoutSeconds ?? 300;

  // The SDK has Monad mainnet USDC built in but not testnet, so this parser
  // names the asset for both (it is what the Monad x402 guide prescribes).
  const scheme = new ExactEvmScheme().registerMoneyParser(async (amount, net) => {
    const known = MONAD_USDC[net as MonadNetwork];
    if (!known) return null;
    return { amount: usdToAtomic(Number(amount)), asset: known.address, extra: { name: known.name, version: known.version } };
  });
  const server = new x402ResourceServer(new HTTPFacilitatorClient({ url: facilitatorUrl, timeoutMs: config.facilitatorTimeoutMs ?? 30_000 })).register(network, scheme);
  let ready: Promise<void> | null = null;
  const init = () => (ready ??= server.initialize().catch((err) => { ready = null; throw err; }));

  const requirementsFor = async (offer: Offer) => {
    await init();
    return server.buildPaymentRequirements({ scheme: 'exact', network, payTo: config.payTo, price: offer.priceUsd, maxTimeoutSeconds });
  };

  const challenge = async (offer: Offer, accepts: PaymentRequirements[], error: string, payload?: PaymentPayload): Promise<Challenge> => {
    const required = await server.createPaymentRequiredResponse(
      accepts,
      { url: offer.resource, description: offer.description, mimeType: offer.mimeType ?? 'application/json' },
      error, undefined, undefined, payload,
    );
    return { status: 402, headers: { 'PAYMENT-REQUIRED': encodePaymentRequiredHeader(required) }, body: required as unknown as Record<string, unknown> };
  };

  return {
    network,
    payTo: config.payTo,
    asset: usdc.address,
    facilitatorUrl,
    async admit(headers, offer) {
      const accepts = await requirementsFor(offer);
      const raw = header(headers, 'payment-signature') ?? header(headers, 'x-payment');
      if (!raw) return { challenge: await challenge(offer, accepts, 'payment required') };
      let payload: PaymentPayload;
      try {
        payload = decodePaymentSignatureHeader(raw);
      } catch {
        return { challenge: await challenge(offer, accepts, 'PAYMENT-SIGNATURE is not a base64 x402 v2 payment payload') };
      }
      const requirements = server.findMatchingRequirements(accepts, payload);
      if (!requirements) return { challenge: await challenge(offer, accepts, 'the payment does not match this price, asset, network or payee', payload) };
      // The SDK throws (VerifyError) when the facilitator refuses, e.g. insufficient_funds.
      let verified;
      try {
        verified = await server.verifyPayment(payload, requirements);
      } catch (err) {
        const reason = (err as { invalidReason?: string }).invalidReason ?? (err instanceof Error ? err.message : String(err));
        return { challenge: await challenge(offer, accepts, `payment rejected: ${reason}`, payload) };
      }
      if (!verified.isValid) return { challenge: await challenge(offer, accepts, `payment rejected: ${verified.invalidReason ?? 'invalid'}`, payload) };
      return { paid: { payer: verified.payer ?? null, payload, requirements } };
    },
    async settle(paid) {
      let res: SettleResponse;
      // One retry for a transport failure (e.g. "fetch failed"). The authorization's nonce
      // makes a double settlement impossible: a second submit of the same one is refused on chain.
      for (let attempt = 1; ; attempt++) {
        try {
          res = await server.settlePayment(paid.payload, paid.requirements);
          break;
        } catch (err) {
          res = { success: false, errorReason: err instanceof Error ? err.message : String(err), transaction: '', network: paid.requirements.network } as SettleResponse;
          if (attempt >= 2) break;
          await new Promise((r) => setTimeout(r, 1500));
        }
      }
      return {
        success: res.success,
        transaction: res.transaction || null,
        network: String(res.network ?? paid.requirements.network),
        payer: res.payer ?? paid.payer,
        reason: res.success ? null : String(res.errorReason ?? 'settlement failed'),
        header: encodePaymentResponseHeader(res),
      };
    },
  };
}
