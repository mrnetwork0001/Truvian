/**
 * Mount the Solana gateway on a Fastify app from the environment. Off unless
 * SOLANA_PAY_PAYTO names the treasury (print it with src/solana-pay/setup.ts).
 *
 *   SOLANA_PAY_PAYTO                 treasury address buyers pay (required)
 *   SOLANA_PAY_FACILITATOR_URL       x402 facilitator (default https://x402.org/facilitator;
 *                                    https://facilitator.payai.network also works)
 *   SOLANA_PAY_ASSETS                accepted devnet dollar tokens, in order (default USDC,TUSD)
 *   SOLANA_PAY_ASK_PRICE_USD         default 0.02
 *   SOLANA_PAY_PRETRADE_PRICE_USD    default 0.05
 *   SOLANA_PAY_PAYER_DAILY_CAP_USD   per payer wallet, rolling 24 h (default 1.00)
 *   SOLANA_PAY_DEADLINE_SECONDS      work deadline inside the payment's life (default 40)
 *   SHIELD_SOLANA_LEDGER_FILE        default ./.shield-solana-ledger.json
 */
import { resolve } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { askPinnedIntent, askTypedIntent } from '../shield/telegraph.js';
import { readMint } from '../shield/solana.js';
import { createSolanaLedger } from './ledger.js';
import { createSolanaPaywall } from './paywall.js';
import { registerSolanaPayRoutes } from './routes.js';
import { DEVNET_ASSETS } from './svm.js';

export interface MountDeps {
  recordSpend(usd: number, requests: number): void;
  save(): void;
  env?: NodeJS.ProcessEnv;
}

/** Returns true when the routes were mounted. */
export function mountSolanaPay(app: FastifyInstance, deps: MountDeps): boolean {
  const env = deps.env ?? process.env;
  const payTo = env.SOLANA_PAY_PAYTO?.trim();
  if (!payTo || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(payTo)) return false;
  const num = (name: string, fallback: number) => {
    const n = Number(env[name]);
    return Number.isFinite(n) && n > 0 ? n : fallback;
  };
  const assets = (env.SOLANA_PAY_ASSETS ?? 'USDC,TUSD').split(',').map((s) => DEVNET_ASSETS[s.trim().toUpperCase()]).filter((a): a is NonNullable<typeof a> => !!a);
  registerSolanaPayRoutes(app, {
    paywall: createSolanaPaywall({ payTo, assets: assets.length ? assets : Object.values(DEVNET_ASSETS), ...(env.SOLANA_PAY_FACILITATOR_URL ? { facilitatorUrl: env.SOLANA_PAY_FACILITATOR_URL } : {}) }),
    ledger: createSolanaLedger(env.SHIELD_SOLANA_LEDGER_FILE ?? resolve(process.cwd(), '.shield-solana-ledger.json')),
    ask: askTypedIntent,
    askPinned: askPinnedIntent,
    readMint: (mint) => readMint('solana', mint),
    recordSpend: deps.recordSpend,
    origin: (env.SHIELD_PUBLIC_URL ?? 'https://truvian.xyz').replace(/\/+$/, ''),
    askPriceUsd: num('SOLANA_PAY_ASK_PRICE_USD', 0.02),
    pretradePriceUsd: num('SOLANA_PAY_PRETRADE_PRICE_USD', 0.05),
    payerDailyCapUsd: num('SOLANA_PAY_PAYER_DAILY_CAP_USD', 1),
    deadlineMs: num('SOLANA_PAY_DEADLINE_SECONDS', 40) * 1000,
    save: deps.save,
  });
  return true;
}
