/**
 * Run the Solana gateway on its own, for local tests against real devnet
 * payments and real Telegraph asks (production mounts it in the Shield server):
 *
 *   DOTENV_CONFIG_PATH=.env PORT=8795 npx tsx src/solana-pay/serve.ts
 *
 * SOLANA_PAY_PAYTO defaults here to the devnet treasury derived from
 * SOLANA_DEVNET_KEY (src/solana-pay/treasury.ts). Binds 127.0.0.1.
 */
import 'dotenv/config';
import Fastify from 'fastify';
import { mountSolanaPay } from './mount.js';
import { devnetTreasuryAddress } from './treasury.js';

const payTo = process.env.SOLANA_PAY_PAYTO ?? devnetTreasuryAddress();
if (!payTo) throw new Error('set SOLANA_PAY_PAYTO, or SOLANA_DEVNET_KEY to derive the devnet treasury');
const port = Number(process.env.PORT ?? 8795);
const app = Fastify({ logger: { level: 'info' } });
let telegraphUsd = 0;
const mounted = mountSolanaPay(app, {
  env: { ...process.env, SOLANA_PAY_PAYTO: payTo, SHIELD_PUBLIC_URL: process.env.SHIELD_PUBLIC_URL ?? `http://127.0.0.1:${port}` },
  recordSpend: (usd, n) => { telegraphUsd += usd; app.log.info({ usd, n, telegraphUsd }, 'Telegraph spend'); },
  save: () => {},
});
if (!mounted) throw new Error('the gateway did not mount');
await app.listen({ port, host: '127.0.0.1' });
