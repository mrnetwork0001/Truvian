/**
 * Live checks of the gateway's refusals with real devnet payments, by hand
 * (the 402 handshake done step by step, without the client's own caps):
 *
 *   DOTENV_CONFIG_PATH=.env npx tsx src/solana-pay/live-checks.ts replay [--gateway URL]
 *     1. a real paid ask (GAS_PRICE_GENERAL on Base): 200, settled
 *     2. the same signed payment sent again: 409 PAYMENT_ALREADY_USED, nothing settled
 *     3. a payment one unit short, freshly signed: 402, refused before the facilitator
 *   DOTENV_CONFIG_PATH=.env npx tsx src/solana-pay/live-checks.ts cap [--gateway URL]
 *     a signed, valid payment from a wallet past its 24-hour cap: 429 SPEND_CAP_REACHED,
 *     refused before the facilitator or Telegraph is asked
 *
 * Pays from SOLANA_DEVNET_KEY. Prints public data only.
 */
import 'dotenv/config';
import { Connection } from '@solana/web3.js';
import { decodePaymentRequiredHeader, encodePaymentSignatureHeader } from '@x402/core/http';
import type { PaymentPayload } from '@x402/core/types';
import { devnetKeypair } from '../shield/solana.js';
import { buildExactPayment, DEVNET_ASSETS, explorerTx, RPC_URLS, SOLANA_DEVNET } from './svm.js';

const args = process.argv.slice(2);
const mode = args[0] ?? 'replay';
const gi = args.indexOf('--gateway');
const gateway = (gi >= 0 ? args[gi + 1]! : process.env.SOLANA_PAY_GATEWAY ?? 'https://truvian.xyz').replace(/\/+$/, '');
const maybePayer = devnetKeypair();
if (!maybePayer) throw new Error('SOLANA_DEVNET_KEY is not set');
const payer = maybePayer;
const conn = new Connection(RPC_URLS[SOLANA_DEVNET], 'confirmed');
const asset = DEVNET_ASSETS.TUSD!;
const body = { intent: 'GAS_PRICE_GENERAL', params: { chain: 'base' }, question: 'What is the current gas price on Base in gwei?' };

async function post(header?: string) {
  const res = await fetch(`${gateway}/solana/v1/ask`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-client': 'truvian-live-checks', ...(header ? { 'payment-signature': header } : {}) },
    body: JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json()) as any, required: res.headers.get('payment-required') };
}

async function signed(amountDelta = 0n): Promise<string> {
  const first = await post();
  if (first.status !== 402 || !first.required) throw new Error(`expected a 402 challenge, got ${first.status}`);
  const required = decodePaymentRequiredHeader(first.required);
  const accepted = required.accepts.find((r) => r.asset === asset.mint)!;
  const { blockhash } = await conn.getLatestBlockhash('confirmed');
  const transaction = buildExactPayment({
    payer, feePayer: String((accepted.extra as Record<string, unknown>).feePayer), payTo: accepted.payTo, mint: asset.mint, decimals: asset.decimals, program: asset.program,
    amount: BigInt(accepted.amount) + amountDelta, recentBlockhash: blockhash,
  });
  return encodePaymentSignatureHeader({ x402Version: 2, resource: required.resource, accepted, payload: { transaction } } as PaymentPayload);
}

const show = (label: string, r: { status: number; json: any }) =>
  console.log(`${label}: ${r.status} ${r.json.error ?? ''} ${r.json.message ?? ''}${r.json.payment ? ` signature ${r.json.payment.signature} ${explorerTx(SOLANA_DEVNET, r.json.payment.signature)}` : ''}${r.json.telegraph?.receipt ? ` Telegraph receipt ${r.json.telegraph.receipt.hash}` : ''}`.trim());

console.log(`payer ${payer.publicKey.toBase58()}, gateway ${gateway}`);
if (mode === 'replay') {
  const header = await signed();
  const paid = await post(header);
  show('1. paid ask', paid);
  if (paid.status === 200) console.log(`   answer ${JSON.stringify(paid.json.answer)} from miner ${paid.json.telegraph.minerId}; on chain slot ${paid.json.payment.onChain?.slot}, treasury received ${paid.json.payment.onChain?.receivedRaw}`);
  show('2. same payment again', await post(header));
  show('3. one unit short', await post(await signed(-1n)));
} else if (mode === 'cap') {
  const allowance = await (await fetch(`${gateway}/solana/v1/allowance/${payer.publicKey.toBase58()}`)).json();
  console.log(`allowance before: ${JSON.stringify(allowance)}`);
  const r = await post(await signed());
  show('paid ask past the cap', r);
  if (r.json.allowance) console.log(`   ${JSON.stringify(r.json.allowance)}`);
} else {
  throw new Error('mode must be replay or cap');
}
