/**
 * Example agent: a treasury bot that wants to swap SOL into USDC on Solana
 * and pays Truvian per answer, on Solana devnet, for the intelligence it needs
 * before it acts.
 *
 *   DOTENV_CONFIG_PATH=.env npx tsx src/solana-pay/agent.ts [solAmount] [--gateway URL] [--record]
 *
 *   1. Sizes the trade: one CRYPTO_PRICE_USD answer for SOL ($0.02).
 *   2. Checks the trade: one pre-trade check of the Orca SOL/USDC Whirlpool for
 *      that size ($0.05): pool depth from Steady's miner, USDC's supply from
 *      Truvian's miner against the mint, USDC's issuer powers from the mint.
 *   3. Acts on it: GO -> it would send the swap; REVIEW -> it asks a person;
 *      BLOCK -> it stops. This demo never sends a mainnet swap: it prints the plan.
 *
 * It pays from the devnet wallet in SOLANA_DEVNET_KEY, with its own caps
 * ($0.10 per call, $0.20 for the run); the gateway caps the wallet too.
 * --record writes the run (public data only: answers, receipts, signatures)
 * to solana-pay/runs/.
 */
import 'dotenv/config';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { devnetKeypair } from '../shield/solana.js';
import { createTelegraphSolanaClient, GatewayError, type AskResponse, type PretradeResponse } from './client.js';

const ORCA_SOL_USDC = 'Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE';
const USDC_MAINNET = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

const args = process.argv.slice(2);
const flag = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const solAmount = Number(args.find((a) => /^\d+(\.\d+)?$/.test(a)) ?? 25);
const gateway = flag('--gateway') ?? process.env.SOLANA_PAY_GATEWAY ?? 'https://truvian.xyz';

const keypair = devnetKeypair();
if (!keypair) throw new Error('SOLANA_DEVNET_KEY is not set');
const tg = createTelegraphSolanaClient({ keypair, gateway, client: 'truvian-solana-treasury-agent', maxUsdPerCall: 0.1, maxUsdTotal: 0.2 });

const log = (s: string) => console.log(s);
const startedAt = new Date().toISOString();
log(`agent ${tg.address} on Solana devnet, gateway ${tg.gateway}`);
log(`balances before: ${JSON.stringify(await tg.balances())}`);

const record: Record<string, unknown> = { version: 'truvian-solana-agent/1', startedAt, gateway, buyer: tg.address, solAmount };
let price: AskResponse | null = null;
let check: PretradeResponse | null = null;
try {
  // 1. Size the trade
  price = await tg.ask('CRYPTO_PRICE_USD', { symbol: 'SOL' }, { question: 'What is the current price of SOL in US dollars?' });
  const solUsd = Number(price.answer?.price_usd);
  if (!Number.isFinite(solUsd) || solUsd <= 0) throw new Error(`no usable SOL price: ${JSON.stringify(price.answer)}`);
  const tradeUsd = Number((solAmount * solUsd).toFixed(2));
  log(`\n1. SOL = $${solUsd} (miner ${price.telegraph.minerId}, Telegraph receipt ${price.telegraph.receipt?.hash ?? '-'})`);
  log(`   paid $${price.payment.priceUsd} ${price.payment.asset.symbol}: ${price.payment.explorer} (slot ${price.payment.onChain?.slot ?? '?'})`);
  log(`   trade: ${solAmount} SOL = $${tradeUsd}`);

  // 2. Check it
  check = await tg.pretrade({ pool: ORCA_SOL_USDC, mint: USDC_MAINNET, tradeUsd, symbol: 'USDC' });
  const r = check.report;
  log(`\n2. pre-trade ${r.decision} (${r.decisionRule})`);
  for (const f of r.findings) log(`   [${f.level}] ${f.title}: ${f.detail}`);
  for (const t of r.telegraph) log(`   miner node ${t.node} ${t.intent}: ${t.ok ? 'answered' : 'no answer'}, receipt ${t.receipt ?? '-'}`);
  log(`   paid $${check.payment.priceUsd} ${check.payment.asset.symbol}: ${check.payment.explorer} (slot ${check.payment.onChain?.slot ?? '?'})`);

  // 3. Act
  const plan = r.decision === 'GO'
    ? `would swap ${solAmount} SOL for about $${tradeUsd} of USDC through Orca ${ORCA_SOL_USDC} (estimated impact ${r.liquidity.impactPct}%); demo stops before sending`
    : r.decision === 'REVIEW' ? 'holds the trade and asks a person to review the findings' : 'does not trade';
  log(`\n3. the agent ${plan}`);
  record.decision = r.decision;
  record.plan = plan;
} catch (err) {
  if (err instanceof GatewayError) {
    log(`gateway ${err.status}: ${JSON.stringify(err.body).slice(0, 600)}`);
    record.error = { status: err.status, body: err.body };
    process.exitCode = 1;
  } else throw err;
}

log(`\nspent $${tg.spentUsd()} of the $0.2 budget; gateway allowance ${JSON.stringify(await tg.allowance())}`);
log(`balances after: ${JSON.stringify(await tg.balances())}`);

if (args.includes('--record')) {
  record.finishedAt = new Date().toISOString();
  record.price = price;
  record.pretrade = check;
  record.spentUsd = tg.spentUsd();
  const dir = join(process.cwd(), 'solana-pay', 'runs');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `agent-${startedAt.replace(/[:.]/g, '-')}.json`);
  writeFileSync(file, JSON.stringify(record, null, 2));
  log(`recorded ${file}`);
}
