/**
 * Buy one Telegraph answer (or a due diligence report) from a Truvian gateway,
 * paying in USDC on Monad testnet. The buyer key is MONAD_TESTNET_KEY.
 *
 *   npx tsx src/scripts/monad-buy.ts ask CRYPTO_PRICE_GENERAL '{"symbol":"ETH"}'
 *   npx tsx src/scripts/monad-buy.ts diligence '{"entity":"Coinbase Global, Inc.","jurisdiction":"United States"}'
 *   MONAD_GATEWAY=http://127.0.0.1:8791 npx tsx src/scripts/monad-buy.ts ask GAS_PRICE_GENERAL '{"chain":"base"}'
 */
import 'dotenv/config';
import { createTelegraphMonadClient, GatewayError } from '../monad/client.js';
import { MONAD_USDC, MONAD_TESTNET } from '../monad/paywall.js';

const [mode, a, b] = process.argv.slice(2);
const key = process.env.MONAD_TESTNET_KEY?.trim();
if (!key) throw new Error('MONAD_TESTNET_KEY is not set');
const tg = createTelegraphMonadClient({
  privateKey: key as `0x${string}`,
  gateway: process.env.MONAD_GATEWAY ?? 'https://truvian.xyz',
  client: process.env.MONAD_CLIENT ?? 'monad-buy-cli',
  maxUsdPerCall: 0.25,
});

const before = await tg.usdcBalance(MONAD_USDC[MONAD_TESTNET].address);
console.error(`buyer ${tg.address} on ${tg.network}: ${before} USDC; gateway ${tg.gateway}`);
try {
  const out = mode === 'diligence'
    ? await tg.diligence(JSON.parse(a ?? '{}'))
    : await tg.ask(a ?? 'GAS_PRICE_GENERAL', JSON.parse(b ?? '{"chain":"base"}'));
  console.log(JSON.stringify(out, null, 2));
} catch (err) {
  if (err instanceof GatewayError) {
    console.error(`gateway ${err.status}:`, JSON.stringify(err.body).slice(0, 800));
    process.exitCode = 1;
  } else throw err;
}
console.error(`after: ${await tg.usdcBalance(MONAD_USDC[MONAD_TESTNET].address)} USDC`);
