/**
 * Solana gateway tests (no network): the x402 `exact` SVM transaction built
 * and read back, the paywall's own checks, and every paid-route rule (402
 * challenge, settle only after an answer, spend cap per payer, one use per
 * payment, deadline and held answers, on-chain read-back) against a stub
 * facilitator, a stub chain read and stub Telegraph asks. Then the pre-trade
 * judgement on fixed readings.
 *
 *   npx tsx src/scripts/test-solana-pay.ts
 */
import { strict as assert } from 'node:assert';
import Fastify from 'fastify';
import { Keypair } from '@solana/web3.js';
import { decodePaymentRequiredHeader, decodePaymentResponseHeader, encodePaymentSignatureHeader } from '@x402/core/http';
import type { PaymentPayload, PaymentRequirements, SettleResponse, SupportedResponse, VerifyResponse } from '@x402/core/types';
import type { TypedAnswer } from '../shield/telegraph.js';
import type { MintRead } from '../shield/solana.js';
import { buildExactPayment, decodeExactPayment, destinationAta, DEVNET_ASSETS, PaymentDecodeError, SOLANA_DEVNET, usdToAtomic } from '../solana-pay/svm.js';
import { createSolanaPaywall, type ChainConfirm, type Facilitator } from '../solana-pay/paywall.js';
import { createSolanaLedger } from '../solana-pay/ledger.js';
import { registerSolanaPayRoutes, type SolanaRouteDeps } from '../solana-pay/routes.js';
import { estimateImpactPct, judgePretrade, normalizePretradeRequest, STEADY_LIQUIDITY_NODE, TRUVIAN_MINER_NODE } from '../solana-pay/pretrade.js';
import { deriveTreasury } from '../solana-pay/treasury.js';
import { mountSolanaPay } from '../solana-pay/mount.js';

let passed = 0;
const tests: Array<[string, () => void | Promise<void>]> = [];
const t = (name: string, fn: () => void | Promise<void>) => tests.push([name, fn]);

const TUSD = DEVNET_ASSETS.TUSD!;
const USDC = DEVNET_ASSETS.USDC!;
const FEE_PAYER = Keypair.generate().publicKey.toBase58();
const TREASURY = Keypair.generate().publicKey.toBase58();
const blockhash = () => Keypair.generate().publicKey.toBase58();

// ---------------------------------------------------------------------------
// The transaction
// ---------------------------------------------------------------------------

t('usdToAtomic: 6 decimals, no float drift', () => {
  assert.equal(usdToAtomic(0.02), '20000');
  assert.equal(usdToAtomic(0.05), '50000');
  assert.equal(usdToAtomic(0.07, 9), '70000000');
  assert.equal(usdToAtomic(0.07, 2), '7');
  assert.throws(() => usdToAtomic(0));
});

t('buildExactPayment -> decodeExactPayment: the payment reads back exactly', () => {
  const payer = Keypair.generate();
  const tx = buildExactPayment({ payer, feePayer: FEE_PAYER, payTo: TREASURY, mint: TUSD.mint, decimals: 6, program: 'spl-token', amount: 20000n, recentBlockhash: blockhash(), memo: 'truvian test' });
  const d = decodeExactPayment(tx);
  assert.equal(d.feePayer, FEE_PAYER);
  assert.equal(d.payer, payer.publicKey.toBase58());
  assert.equal(d.mint, TUSD.mint);
  assert.equal(d.destination, destinationAta(TREASURY, TUSD.mint, 'spl-token'));
  assert.equal(d.amount, 20000n);
  assert.equal(d.decimals, 6);
  assert.equal(d.program, 'spl-token');
  assert.equal(d.memo, 'truvian test');
  assert.equal(d.instructionCount, 4);
  assert.equal(d.signedByPayer, true);
});

t('a random memo nonce when the seller names none (16 bytes hex)', () => {
  const tx = buildExactPayment({ payer: Keypair.generate(), feePayer: FEE_PAYER, payTo: TREASURY, mint: TUSD.mint, decimals: 6, program: 'spl-token', amount: 1n, recentBlockhash: blockhash() });
  assert.match(decodeExactPayment(tx).memo ?? '', /^[0-9a-f]{32}$/);
});

t('a tampered amount breaks the payer signature', () => {
  const tx = Buffer.from(buildExactPayment({ payer: Keypair.generate(), feePayer: FEE_PAYER, payTo: TREASURY, mint: TUSD.mint, decimals: 6, program: 'spl-token', amount: 20000n, recentBlockhash: blockhash() }), 'base64');
  // The TransferChecked data is [12, amount u64 LE, decimals]; find 20000 (0x4e20) and raise it.
  const at = tx.indexOf(Buffer.from([12, 0x20, 0x4e, 0, 0, 0, 0, 0, 0, 6]));
  assert.ok(at > 0);
  tx[at + 2] = 0x4f;
  const d = decodeExactPayment(tx.toString('base64'));
  assert.equal(d.amount, 20256n);
  assert.equal(d.signedByPayer, false);
});

t('the fee payer cannot be the one paying', () => {
  const payer = Keypair.generate();
  const tx = buildExactPayment({ payer, feePayer: payer.publicKey.toBase58(), payTo: TREASURY, mint: TUSD.mint, decimals: 6, program: 'spl-token', amount: 1n, recentBlockhash: blockhash() });
  assert.throws(() => decodeExactPayment(tx), PaymentDecodeError);
});

t('garbage is refused as unreadable', () => {
  assert.throws(() => decodeExactPayment('bm90IGEgdHJhbnNhY3Rpb24='), PaymentDecodeError);
});

t('the treasury is derived from the devnet key, stable and distinct', () => {
  const k = Keypair.generate();
  assert.equal(deriveTreasury(k).publicKey.toBase58(), deriveTreasury(k).publicKey.toBase58());
  assert.notEqual(deriveTreasury(k).publicKey.toBase58(), k.publicKey.toBase58());
});

// ---------------------------------------------------------------------------
// The routes, against stubs
// ---------------------------------------------------------------------------

interface Harness {
  app: ReturnType<typeof Fastify>;
  calls: { verify: number; settle: number; ask: number; pinned: string[] };
  ledger: ReturnType<typeof createSolanaLedger>;
  payer: Keypair;
  pay(body: unknown, opts?: { amount?: bigint; payTo?: string; asset?: typeof TUSD; route?: string; payer?: Keypair; raw?: string }): Promise<{ status: number; json: any; headers: Record<string, unknown>; header: string }>;
  setChain(fn: ChainConfirm): void;
  setSettle(fn: () => SettleResponse): void;
}

const okAnswer = (intent: string, fields: Record<string, unknown>, extra: Partial<TypedAnswer> = {}): TypedAnswer => ({
  intent, params: {}, ok: true, fields, fieldStatus: Object.fromEntries(Object.keys(fields).map((k) => [k, 'ok'])), minerId: '8453', costUsd: 0.01, latencyMs: 5,
  signalHash: '0xabc', receipt: { hash: `0xrcpt${Math.random().toString(16).slice(2, 8)}`, rail: 'escrow', payer: '0xp', miner: '6194', amountUsd: 0.01, epochId: 1, settlement: 'pending' }, ...extra,
});

function harness(o: { ask?: SolanaRouteDeps['ask']; askPinned?: SolanaRouteDeps['askPinned']; readMint?: SolanaRouteDeps['readMint']; cap?: number; deadlineMs?: number } = {}): Harness {
  const calls = { verify: 0, settle: 0, ask: 0, pinned: [] as string[] };
  let settleFn: () => SettleResponse = () => ({ success: true, transaction: `sig${calls.settle}${Math.random().toString(36).slice(2, 10)}`, network: SOLANA_DEVNET, payer: 'x' } as SettleResponse);
  let lastAmount = 0n;
  let chain: ChainConfirm = async () => ({ found: true, succeeded: true, slot: 4242, commitment: 'confirmed', receivedRaw: lastAmount.toString(), feePayer: FEE_PAYER, source: 'stub' });
  const facilitator: Facilitator = {
    async getSupported() { return { kinds: [{ x402Version: 2, scheme: 'exact', network: SOLANA_DEVNET, extra: { feePayer: FEE_PAYER } }], extensions: [], signers: {} } as unknown as SupportedResponse; },
    async verify(p: PaymentPayload, r: PaymentRequirements) { calls.verify++; lastAmount = BigInt(r.amount); return { isValid: true, payer: decodeExactPayment(String((p.payload as any).transaction)).payer } as VerifyResponse; },
    async settle() { calls.settle++; return settleFn(); },
  };
  const ledger = createSolanaLedger(null);
  const app = Fastify();
  registerSolanaPayRoutes(app, {
    paywall: createSolanaPaywall({ payTo: TREASURY, assets: [USDC, TUSD], facilitator, confirm: (...a) => chain(...a) }),
    ledger,
    ask: o.ask ?? (async (intent) => { calls.ask++; return okAnswer(intent, { price_usd: 142.5 }); }),
    askPinned: async (miner, intent, params) => { calls.pinned.push(`${miner}:${intent}`); return o.askPinned ? o.askPinned(miner, intent, params) : okAnswer(intent, { x: 1 }); },
    readMint: o.readMint ?? (async () => { throw new Error('no chain in tests'); }),
    recordSpend: () => {},
    origin: 'https://test.local',
    askPriceUsd: 0.02,
    pretradePriceUsd: 0.05,
    payerDailyCapUsd: o.cap ?? 1,
    deadlineMs: o.deadlineMs ?? 5000,
    save: () => {},
  });
  const payer = Keypair.generate();
  return {
    app, calls, ledger, payer,
    setChain: (fn) => { chain = fn; },
    setSettle: (fn) => { settleFn = fn; },
    async pay(body, p = {}) {
      const route = p.route ?? '/solana/v1/ask';
      const first = await app.inject({ method: 'POST', url: route, payload: body as object });
      if (first.statusCode !== 402) return { status: first.statusCode, json: first.json(), headers: first.headers, header: '' };
      const required = decodePaymentRequiredHeader(String(first.headers['payment-required']));
      const asset = p.asset ?? TUSD;
      const accepted = required.accepts.find((r) => r.asset === asset.mint)!;
      const tx = buildExactPayment({ payer: p.payer ?? payer, feePayer: String((accepted.extra as any).feePayer), payTo: p.payTo ?? accepted.payTo, mint: asset.mint, decimals: asset.decimals, program: asset.program, amount: p.amount ?? BigInt(accepted.amount), recentBlockhash: blockhash() });
      const header = p.raw ?? encodePaymentSignatureHeader({ x402Version: 2, resource: required.resource, accepted, payload: { transaction: tx } } as PaymentPayload);
      const second = await app.inject({ method: 'POST', url: route, payload: body as object, headers: { 'payment-signature': header, 'x-client': 'test-agent' } });
      return { status: second.statusCode, json: second.json(), headers: second.headers, header };
    },
  };
}

const ASK = { intent: 'CRYPTO_PRICE_USD', params: { symbol: 'SOL' } };

t('no payment: 402 with PAYMENT-REQUIRED naming both tokens, the treasury and the fee payer', async () => {
  const h = harness();
  const r = await h.app.inject({ method: 'POST', url: '/solana/v1/ask', payload: ASK });
  assert.equal(r.statusCode, 402);
  const req = decodePaymentRequiredHeader(String(r.headers['payment-required']));
  assert.equal(req.x402Version, 2);
  assert.deepEqual(req.accepts.map((a) => a.asset), [USDC.mint, TUSD.mint]);
  for (const a of req.accepts) {
    assert.equal(a.scheme, 'exact');
    assert.equal(a.network, SOLANA_DEVNET);
    assert.equal(a.payTo, TREASURY);
    assert.equal(a.amount, '20000');
    assert.equal((a.extra as any).feePayer, FEE_PAYER);
  }
  assert.equal(h.calls.ask, 0);
});

t('paid ask: answer, Telegraph receipt, Solana signature read back, one ledger line', async () => {
  const h = harness();
  const r = await h.pay(ASK);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.answer.price_usd, 142.5);
  assert.match(r.json.telegraph.receipt.hash, /^0xrcpt/);
  assert.match(r.json.payment.signature, /^sig/);
  assert.equal(r.json.payment.onChain.slot, 4242);
  assert.equal(r.json.payment.onChain.receivedRaw, '20000');
  assert.equal(r.json.payment.asset.symbol, 'tUSD');
  assert.equal(r.json.payment.payer, h.payer.publicKey.toBase58());
  assert.equal(decodePaymentResponseHeader(String(r.headers['payment-response'])).success, true);
  assert.equal(h.calls.settle, 1);
  const s = h.ledger.summary();
  assert.equal(s.sales, 1);
  assert.equal(s.revenueUsd, 0.02);
  assert.equal(s.telegraphUsd, 0.01);
  assert.equal(s.marginUsd, 0.01);
  assert.deepEqual(s.clients, { 'test-agent': 1 });
  assert.equal(r.json.allowance.spentUsd24h, 0.02);
});

t('no answer: 502, nothing settled, and the same signed payment can be sent again', async () => {
  let fail = true;
  const h = harness({ ask: async (intent) => (fail ? { intent, params: {}, ok: false, fields: null, fieldStatus: {}, latencyMs: 1, error: 'no miner' } : okAnswer(intent, { price_usd: 1 })) });
  const r = await h.pay(ASK);
  assert.equal(r.status, 502);
  assert.equal(r.json.charged, false);
  assert.equal(h.calls.settle, 0);
  fail = false;
  const again = await h.app.inject({ method: 'POST', url: '/solana/v1/ask', payload: ASK, headers: { 'payment-signature': r.header } });
  assert.equal(again.statusCode, 200);
  assert.equal(h.calls.settle, 1);
});

t('one payment, one answer: a settled payment presented again is refused', async () => {
  const h = harness();
  const r = await h.pay(ASK);
  assert.equal(r.status, 200);
  const replay = await h.app.inject({ method: 'POST', url: '/solana/v1/ask', payload: ASK, headers: { 'payment-signature': r.header } });
  assert.equal(replay.statusCode, 409);
  assert.equal(replay.json().error, 'PAYMENT_ALREADY_USED');
  assert.equal(h.calls.settle, 1);
});

t('spend cap per payer: past it, 429 before the facilitator or Telegraph is asked', async () => {
  const h = harness({ cap: 0.03 });
  assert.equal((await h.pay(ASK)).status, 200);
  const verifies = h.calls.verify;
  const r = await h.pay(ASK);
  assert.equal(r.status, 429);
  assert.equal(r.json.error, 'SPEND_CAP_REACHED');
  assert.equal(r.json.allowance.remainingUsd, 0.01);
  assert.equal(h.calls.verify, verifies);
  assert.equal(h.calls.ask, 1);
  // Another wallet has its own cap
  assert.equal((await h.pay(ASK, { payer: Keypair.generate() })).status, 200);
  const a = await h.app.inject({ method: 'GET', url: `/solana/v1/allowance/${h.payer.publicKey.toBase58()}` });
  assert.equal(a.json().spentUsd24h, 0.02);
});

t('deadline: 504 uncharged; the late answer is held and sold once to the paid retry', async () => {
  let n = 0;
  const h = harness({ deadlineMs: 40, ask: async (intent) => { n++; await new Promise((r) => setTimeout(r, 120)); return okAnswer(intent, { price_usd: 99 }); } });
  const r = await h.pay(ASK);
  assert.equal(r.status, 504);
  assert.equal(r.json.charged, false);
  assert.equal(h.calls.settle, 0);
  await new Promise((r2) => setTimeout(r2, 200));
  const retry = await h.pay(ASK);
  assert.equal(retry.status, 200);
  assert.equal(retry.json.answer.price_usd, 99);
  assert.equal(retry.json.books.heldAnswer, true);
  assert.equal(n, 1, 'one Telegraph ask for both requests');
  assert.equal(h.ledger.entries(1)[0]!.held, true);
});

t('settlement fails after the answer: 402 uncharged, answer held for the retry', async () => {
  const h = harness();
  h.setSettle(() => ({ success: false, errorReason: 'transaction_expired', transaction: '', network: SOLANA_DEVNET } as unknown as SettleResponse));
  const r = await h.pay(ASK);
  assert.equal(r.status, 402);
  assert.equal(r.json.error, 'SETTLEMENT_FAILED');
  assert.equal(r.json.charged, false);
  assert.equal(h.ledger.summary().sales, 0);
  h.setSettle(() => ({ success: true, transaction: 'sigOK', network: SOLANA_DEVNET, payer: 'x' } as SettleResponse));
  const retry = await h.pay(ASK);
  assert.equal(retry.status, 200);
  assert.equal(retry.json.books.heldAnswer, true);
  assert.equal(h.calls.ask, 1);
});

t('the chain must agree with the facilitator: a short payment is not accepted', async () => {
  const h = harness();
  h.setChain(async () => ({ found: true, succeeded: true, slot: 1, commitment: 'confirmed', receivedRaw: '1', feePayer: FEE_PAYER, source: 'stub' }));
  const r = await h.pay(ASK);
  assert.equal(r.status, 402);
  assert.match(r.json.message, /paid the treasury 1 units, not 20000/);
});

t('a payment to another account, or of the wrong amount, is refused before the facilitator', async () => {
  const h = harness();
  const wrongPayee = await h.pay(ASK, { payTo: Keypair.generate().publicKey.toBase58() });
  assert.equal(wrongPayee.status, 402);
  assert.match(String(wrongPayee.json.error), /pays a different account/);
  const short = await h.pay(ASK, { amount: 19999n });
  assert.equal(short.status, 402);
  assert.match(String(short.json.error), /moves 19999 units, not 20000/);
  assert.equal(h.calls.verify, 0);
});

t('do-not-ask list: blocked intents and miners are refused before any payment', async () => {
  const h = harness();
  const r = await h.app.inject({ method: 'POST', url: '/solana/v1/ask', payload: { intent: 'SLA_COMPLIANCE_GENERAL', params: {} } });
  assert.equal(r.statusCode, 400);
  assert.equal(r.json().error, 'NOT_OFFERED');
  const m = await h.app.inject({ method: 'POST', url: '/solana/v1/ask', payload: { intent: 'CRYPTO_PRICE_USD', params: { symbol: 'SOL' }, miner: '2611217' } });
  assert.equal(m.statusCode, 400);
  assert.equal(h.calls.ask + h.calls.pinned.length, 0);
});

t('pinned ask goes to the named miner node', async () => {
  const h = harness();
  const r = await h.pay({ intent: 'LIQUIDITY_DEPTH_VERIFY_GENERAL', params: { pool: 'Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE', chain: 'solana' }, miner: STEADY_LIQUIDITY_NODE });
  assert.equal(r.status, 200);
  assert.deepEqual(h.calls.pinned, [`${STEADY_LIQUIDITY_NODE}:LIQUIDITY_DEPTH_VERIFY_GENERAL`]);
});

t('the catalog and the ledger are public', async () => {
  const h = harness();
  await h.pay(ASK);
  const c = (await h.app.inject({ method: 'GET', url: '/solana/v1' })).json();
  assert.equal(c.network, SOLANA_DEVNET);
  assert.equal(c.products.length, 2);
  const l = (await h.app.inject({ method: 'GET', url: '/solana/v1/ledger' })).json();
  assert.equal(l.summary.sales, 1);
  assert.match(l.latest[0].explorer, /explorer\.solana\.com\/tx\/sig.*cluster=devnet/);
  assert.equal(l.latest[0].telegraph[0].receipt.startsWith('0xrcpt'), true);
});

t('mount is off without SOLANA_PAY_PAYTO and on with it', () => {
  assert.equal(mountSolanaPay(Fastify(), { recordSpend: () => {}, save: () => {}, env: {} }), false);
  assert.equal(mountSolanaPay(Fastify(), { recordSpend: () => {}, save: () => {}, env: { SOLANA_PAY_PAYTO: TREASURY } }), true);
});

// ---------------------------------------------------------------------------
// Pre-trade
// ---------------------------------------------------------------------------

const POOL = 'Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE';
const MINT = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN';
const mintRead = (o: Partial<MintRead> = {}): MintRead => ({
  network: 'solana', mint: MINT, isMint: true, program: 'spl-token', decimals: 6, supplyRaw: '6999216000000000', supply: '6999216000', mintAuthority: null, freezeAuthority: null, extensions: [], slot: 380000000, sources: ['a', 'b'], ...o,
});
const liq = (usd: number) => okAnswer('LIQUIDITY_DEPTH_VERIFY_GENERAL', { liquidity_usd: usd }, { minerId: STEADY_LIQUIDITY_NODE });
const sup = (n: number) => okAnswer('TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL', { total_supply: n });
const req = normalizePretradeRequest({ pool: POOL, mint: MINT, tradeUsd: 1000, symbol: 'JUP' });

t('impact estimate: constant product against half the liquidity', () => {
  assert.equal(estimateImpactPct(1000, 2_000_000), 0.0999);
  assert.equal(estimateImpactPct(50_000, 2_000_000), 4.7619);
});

t('deep pool, clean mint, supply agrees: GO', () => {
  const r = judgePretrade(req, liq(18_278_591.63), sup(6999216000), mintRead(), null);
  assert.equal(r.decision, 'GO');
  assert.ok(r.findings.some((f) => f.key === 'supply' && f.level === 'ok'));
  assert.ok(r.findings.some((f) => f.key === 'mint_clean'));
});

t('shallow pool: BLOCK above 3% impact, REVIEW between 1% and 3%', () => {
  assert.equal(judgePretrade({ ...req, tradeUsd: 50_000 }, liq(2_000_000), sup(6999216000), mintRead(), null).decision, 'BLOCK');
  assert.equal(judgePretrade({ ...req, tradeUsd: 20_000 }, liq(2_000_000), sup(6999216000), mintRead(), null).decision, 'REVIEW');
});

t('a live freeze authority on a non-stable token needs a person', () => {
  const r = judgePretrade(req, liq(18e6), sup(6999216000), mintRead({ freezeAuthority: 'Fr33zeAuthority1111111111111111111111111111' }), null);
  assert.equal(r.decision, 'REVIEW');
  assert.equal(r.findings.find((f) => f.key === 'freeze_authority')!.level, 'review');
});

t('USDC keeps its freeze authority without a review', () => {
  const usdc = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
  const r = judgePretrade({ ...req, mint: usdc }, liq(18e6), sup(8e9), mintRead({ mint: usdc, supply: '8000000000', freezeAuthority: '7dGbd2QZcCKcTndnHcTL8q7SMVXAkp688NTQYwrRCrar', mintAuthority: 'BJE5MMbqXjVwjAF7oxwPYXnTXDyspzZyt4vwenNw5ruG' }), null);
  assert.equal(r.decision, 'GO');
});

t('supply disagreeing with the chain is a review; no liquidity answer is a review', () => {
  assert.equal(judgePretrade(req, liq(18e6), sup(7_100_000_000), mintRead(), null).decision, 'REVIEW');
  const noLiq = judgePretrade(req, { ...liq(0), ok: false, fields: null, error: 'timeout' }, sup(6999216000), mintRead(), null);
  assert.equal(noLiq.decision, 'REVIEW');
  assert.equal(noLiq.liquidity.impactPct, null);
});

t('not a mint, or a permanent delegate: BLOCK and REVIEW', () => {
  assert.equal(judgePretrade(req, liq(18e6), null, mintRead({ isMint: false }), null).decision, 'BLOCK');
  const pd = judgePretrade(req, liq(18e6), sup(6999216000), mintRead({ program: 'spl-token-2022', extensions: [{ extension: 'permanentDelegate', state: { delegate: 'De1egate11111111111111111111111111111111111' } }] }), null);
  assert.equal(pd.decision, 'REVIEW');
});

t('bad pre-trade input is refused before payment', async () => {
  assert.throws(() => normalizePretradeRequest({ pool: 'x', mint: MINT, tradeUsd: 1 }));
  assert.throws(() => normalizePretradeRequest({ pool: POOL, mint: MINT, tradeUsd: -1 }));
  const h = harness();
  const r = await h.app.inject({ method: 'POST', url: '/solana/v1/pretrade', payload: { pool: POOL } });
  assert.equal(r.statusCode, 400);
});

t('paid pre-trade: Steady\'s miner and Truvian\'s miner pinned, mint read, one sale with both receipts', async () => {
  const h = harness({
    askPinned: async (miner, intent) => (miner === STEADY_LIQUIDITY_NODE ? liq(18_278_591.63) : sup(6999216000)),
    readMint: async () => mintRead(),
  });
  const r = await h.pay({ pool: POOL, mint: MINT, tradeUsd: 1000, symbol: 'JUP' }, { route: '/solana/v1/pretrade' });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.report.decision, 'GO');
  assert.deepEqual(h.calls.pinned.sort(), [`${STEADY_LIQUIDITY_NODE}:LIQUIDITY_DEPTH_VERIFY_GENERAL`, `${TRUVIAN_MINER_NODE}:TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL`].sort());
  assert.equal(r.json.payment.amountRaw, '50000');
  const sale = h.ledger.entries(1)[0]!;
  assert.equal(sale.product, 'pretrade');
  assert.equal(sale.telegraph.length, 2);
  assert.equal(sale.telegraphUsd, 0.02);
  assert.equal(sale.marginUsd, 0.03);
});

t('pre-trade with neither miner answering: 502, uncharged', async () => {
  const fail = (intent: string): TypedAnswer => ({ intent, params: {}, ok: false, fields: null, fieldStatus: {}, latencyMs: 1, error: 'down' });
  const h = harness({ askPinned: async (_m, intent) => fail(intent), readMint: async () => mintRead() });
  const r = await h.pay({ pool: POOL, mint: MINT, tradeUsd: 1000 }, { route: '/solana/v1/pretrade' });
  assert.equal(r.status, 502);
  assert.equal(h.calls.settle, 0);
});

for (const [name, fn] of tests) {
  await fn();
  passed++;
  console.log(`ok  ${name}`);
}
console.log(`\n${passed} passed`);
