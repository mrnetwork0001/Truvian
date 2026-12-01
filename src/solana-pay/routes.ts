/**
 * Telegraph intelligence for agents, paid per answer over x402 on Solana devnet.
 *
 *   GET  /solana/v1                    what is sold, at what price, paid to whom, in which tokens
 *   POST /solana/v1/ask                any Telegraph V2 intent: {intent, params, question?, miner?}
 *   POST /solana/v1/pretrade           pre-trade check of a Solana pool swap: {pool, mint, tradeUsd, symbol?}
 *   GET  /solana/v1/ledger             the public books: every sale, both receipts, the margin
 *   GET  /solana/v1/allowance/:payer   a payer wallet's 24-hour spend cap, spent and left
 *
 * Rules every paid route keeps:
 *   - Spend cap per payer wallet: what it settled in the last 24 hours plus what it has
 *     in flight may not pass the cap; past it the gateway answers 429 before asking anyone.
 *   - Settlement only after an answer came back. No answer, an answer too late for the
 *     payment's blockhash, or a buyer who hung up: nothing is settled ("charged": false).
 *   - An answer bought for a request that could not be settled is held for ten minutes:
 *     the same request paid again gets it without a second Telegraph ask.
 *   - The payment is read back from Solana before the answer is returned; the response
 *     carries the signature, the slot and what the treasury received.
 */
import { createHash } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { blockedAsk, type TypedAnswer } from '../shield/telegraph.js';
import type { MintRead } from '../shield/solana.js';
import type { SolanaLedger, SolanaSale, TelegraphLine } from './ledger.js';
import type { Refusal, Settlement, SolanaPaywall, VerifiedPayment } from './paywall.js';
import { normalizePretradeRequest, PretradeInputError, runPretrade, STEADY_LIQUIDITY_NODE, TRUVIAN_MINER_NODE } from './pretrade.js';
import { explorerTx } from './svm.js';

export interface SolanaRouteDeps {
  paywall: SolanaPaywall;
  ledger: SolanaLedger;
  /** A routed Telegraph ask (askTypedIntent in production) */
  ask(intent: string, params: Record<string, unknown>, question: string): Promise<TypedAnswer>;
  /** A pinned Telegraph ask by miner node id (askPinnedIntent in production) */
  askPinned(minerId: string, intent: string, params: Record<string, unknown>): Promise<TypedAnswer>;
  /** Read a Solana mainnet mint (readMint('solana', mint) in production) */
  readMint(mint: string): Promise<MintRead>;
  /** Shield's counters: Telegraph spend and requests */
  recordSpend(usd: number, requests: number): void;
  origin: string;
  askPriceUsd: number;
  pretradePriceUsd: number;
  /** Rolling 24-hour cap per payer wallet, in USD */
  payerDailyCapUsd: number;
  /** Give up on the work after this long, uncharged (must sit well inside a blockhash's life) */
  deadlineMs: number;
  /** How long an unsold answer is held for a paid retry */
  holdMs?: number;
  save(): void;
}

const INTENT = /^[A-Z][A-Z0-9_]{2,63}$/;
const MINER = /^\d{1,12}$/;
const DAY_MS = 86_400_000;

function clientName(req: FastifyRequest): string | null {
  const v = req.headers['x-client'];
  const s = Array.isArray(v) ? v[0] : v;
  return typeof s === 'string' && s.trim() ? s.trim().slice(0, 60) : null;
}

/** Never charge for an answer nobody received: the response closing before it finished is the signal. */
function watchBuyer(reply: FastifyReply): () => boolean {
  let gone = false;
  reply.raw.once('close', () => { if (!reply.raw.writableFinished) gone = true; });
  return () => gone || reply.raw.destroyed;
}

function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v as object).sort().map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`).join(',')}}`;
  return JSON.stringify(v);
}

/** What a paid route's work produced. */
interface Work<T> {
  /** True when an answer came back (only then is the buyer charged) */
  ok: boolean;
  value: T;
  telegraph: TelegraphLine[];
  telegraphUsd: number;
  error?: string | undefined;
}

export function registerSolanaPayRoutes(app: FastifyInstance, deps: SolanaRouteDeps): void {
  const { paywall, ledger } = deps;
  const holdMs = deps.holdMs ?? 10 * 60_000;
  const held = new Map<string, { work: Work<unknown>; until: number }>();
  const inFlight = new Map<string, number>();

  const allowance = (payer: string) => {
    const spent = ledger.spentBy(payer, Date.now() - DAY_MS);
    const pending = inFlight.get(payer) ?? 0;
    return { payer, capUsd: deps.payerDailyCapUsd, spentUsd24h: spent, inFlightUsd: Number(pending.toFixed(6)), remainingUsd: Number(Math.max(0, deps.payerDailyCapUsd - spent - pending).toFixed(6)) };
  };
  const reserve = (payer: string, usd: number) => inFlight.set(payer, (inFlight.get(payer) ?? 0) + usd);
  const unreserve = (payer: string, usd: number) => {
    const left = (inFlight.get(payer) ?? 0) - usd;
    if (left > 1e-9) inFlight.set(payer, left); else inFlight.delete(payer);
  };

  const hold = (key: string, work: Work<unknown>) => {
    const now = Date.now();
    for (const [k, h] of held) if (h.until < now) held.delete(k);
    held.set(key, { work, until: now + holdMs });
  };
  const takeHeld = <T>(key: string): Work<T> | null => {
    const h = held.get(key);
    if (!h || h.until < Date.now()) return null;
    held.delete(key);
    return h.work as Work<T>;
  };

  function paymentView(s: Settlement, paid: VerifiedPayment, priceUsd: number) {
    return {
      network: s.network, scheme: 'exact', x402Version: 2,
      asset: { symbol: paid.asset.symbol, mint: paid.asset.mint, label: paid.asset.label },
      priceUsd, amountRaw: paid.amountRaw.toString(), payer: paid.payer, payTo: paywall.payTo, facilitator: paywall.facilitatorUrl,
      signature: s.transaction, explorer: explorerTx(s.network, s.transaction),
      onChain: s.onChain ? { found: s.onChain.found, succeeded: s.onChain.succeeded, slot: s.onChain.slot, commitment: s.onChain.commitment, receivedRaw: s.onChain.receivedRaw, feePayer: s.onChain.feePayer, source: s.onChain.source } : null,
    };
  }

  /**
   * The shared paid flow. `key` names the request (for held answers); `work`
   * buys the answer; `body` shapes the response once the payment settled.
   */
  async function sell<T>(req: FastifyRequest, reply: FastifyReply, o: {
    product: SolanaSale['product']; subject: string; priceUsd: number; description: string; key: string;
    work: () => Promise<Work<T>>;
    body: (value: T, work: Work<T>) => Record<string, unknown>;
  }) {
    const buyerLeft = watchBuyer(reply);
    let reservedFor: string | null = null;
    const guard = (payer: string, priceUsd: number): Refusal | null => {
      const a = allowance(payer);
      if (a.remainingUsd + 1e-9 < priceUsd) {
        return { status: 429, body: { error: 'SPEND_CAP_REACHED', message: `payer ${payer} has $${a.remainingUsd} of its $${a.capUsd} 24-hour cap left; this costs $${priceUsd}`, charged: false, allowance: a } };
      }
      reserve(payer, priceUsd);
      reservedFor = payer;
      return null;
    };
    const admitted = await paywall.admit(req.headers as Record<string, unknown>, { priceUsd: o.priceUsd, resource: `${deps.origin}/solana/v1/${o.product}`, description: o.description }, guard);
    if (!('paid' in admitted)) {
      if (reservedFor) unreserve(reservedFor, o.priceUsd);
      if ('refused' in admitted) return reply.status(admitted.refused.status).send(admitted.refused.body);
      for (const [k, v] of Object.entries(admitted.challenge.headers)) reply.header(k, v);
      return reply.status(402).send(admitted.challenge.body);
    }
    const paid = admitted.paid;
    const done = () => unreserve(paid.payer, o.priceUsd);
    const t0 = Date.now();

    try {
      let work = takeHeld<T>(o.key);
      const wasHeld = work !== null;
      if (!work) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const deadline = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), deps.deadlineMs); });
        const pending = o.work().then((w) => {
          deps.recordSpend(w.telegraphUsd, w.telegraph.length);
          deps.save();
          return w;
        });
        work = await Promise.race([pending, deadline]);
        clearTimeout(timer);
        if (!work) {
          // Too late for this payment. Keep whatever arrives for a paid retry.
          pending.then((w) => { if (w.ok) hold(o.key, w as Work<unknown>); }).catch(() => {});
          paywall.release(paid);
          app.log.warn({ product: o.product, subject: o.subject }, 'solana gateway: no answer within the deadline; not settling');
          return reply.status(504).send({ error: 'NO_ANSWER_IN_TIME', message: `no answer within ${Math.round(deps.deadlineMs / 1000)} s; nothing was settled. If it arrives it is held ${Math.round(holdMs / 60000)} min: send the same request with a new payment to get it without a new ask.`, charged: false });
        }
      }
      if (!work.ok) {
        paywall.release(paid);
        return reply.status(502).send({ error: 'NO_ANSWER', message: work.error ?? 'Telegraph returned no answer', charged: false, telegraph: work.telegraph });
      }
      if (buyerLeft()) {
        hold(o.key, work as Work<unknown>);
        paywall.release(paid);
        app.log.warn({ product: o.product }, 'solana gateway: buyer left before the answer; not settling, answer held');
        return reply;
      }
      const settlement = await paywall.settle(paid);
      reply.header('PAYMENT-RESPONSE', settlement.header);
      if (!settlement.success || !settlement.transaction) {
        hold(o.key, work as Work<unknown>);
        app.log.warn({ reason: settlement.reason, product: o.product }, 'solana gateway: settlement failed after the answer; answer held');
        return reply.status(402).send({ error: 'SETTLEMENT_FAILED', message: settlement.reason, charged: false, held: `the answer is held ${Math.round(holdMs / 60000)} min for the same request with a new payment` });
      }
      if (ledger.hasSignature(settlement.transaction)) {
        app.log.error({ signature: settlement.transaction }, 'solana gateway: a settlement signature was reported twice');
        return reply.status(409).send({ error: 'PAYMENT_ALREADY_USED', message: `settlement ${settlement.transaction} already paid for an earlier answer`, charged: false });
      }
      const booked = ledger.record({
        product: o.product, subject: o.subject, client: clientName(req), payer: paid.payer, asset: paid.asset.symbol, mint: paid.asset.mint,
        priceUsd: o.priceUsd, telegraphUsd: work.telegraphUsd, telegraph: work.telegraph,
        network: settlement.network, signature: settlement.transaction, slot: settlement.onChain?.slot ?? null, held: wasHeld,
      });
      deps.save();
      app.log.info({ product: o.product, signature: settlement.transaction, elapsedMs: Date.now() - t0 }, 'solana gateway: sold');
      return {
        ...o.body(work.value, work),
        payment: paymentView(settlement, paid, o.priceUsd),
        allowance: allowance(paid.payer),
        books: { telegraphUsd: booked.telegraphUsd, marginUsd: booked.marginUsd, heldAnswer: wasHeld, ledger: `${deps.origin}/solana/v1/ledger` },
      };
    } finally {
      done();
    }
  }

  app.get('/solana/v1', async () => ({
    service: 'Truvian: Telegraph intelligence for agents, paid per answer over x402 on Solana',
    network: paywall.network,
    cluster: 'devnet',
    x402Version: 2,
    scheme: 'exact',
    accepts: paywall.assets.map((a) => ({ symbol: a.symbol, mint: a.mint, decimals: a.decimals, label: a.label })),
    payTo: paywall.payTo,
    facilitator: paywall.facilitatorUrl,
    products: [
      { route: 'POST /solana/v1/ask', priceUsd: deps.askPriceUsd, body: '{intent, params, question?, miner?}', what: 'one answer to any Telegraph V2 intent, from its top-ranked miner or the miner node id you pin, with the escrow receipt and signal' },
      { route: 'POST /solana/v1/pretrade', priceUsd: deps.pretradePriceUsd, body: '{pool, mint, tradeUsd, symbol?}', what: `GO / REVIEW / BLOCK before a swap on a Solana mainnet pool: pool liquidity from Steady's miner (node ${STEADY_LIQUIDITY_NODE}) as a price-impact estimate, total supply from Truvian's miner (node ${TRUVIAN_MINER_NODE}) checked against the mint, and the issuer's powers read from the mint` },
    ],
    rules: {
      spendCap: `each payer wallet may spend at most $${deps.payerDailyCapUsd} in 24 hours; GET /solana/v1/allowance/<payer>`,
      charging: 'the payment settles only after an answer came back, and is read back from Solana before the answer is returned',
      deadlineSeconds: Math.round(deps.deadlineMs / 1000),
      heldAnswers: `an answer that could not be settled is held ${Math.round(holdMs / 60000)} min for the same request, paid again`,
      fees: 'the buyer needs the dollar token only; the facilitator pays the Solana fee',
    },
    client: 'src/solana-pay/client.ts (createTelegraphSolanaClient) in https://github.com/mrnetwork0001/Truvian',
    ledger: '/solana/v1/ledger',
  }));

  app.get('/solana/v1/allowance/:payer', async (req, reply) => {
    const payer = String((req.params as Record<string, unknown>).payer ?? '');
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(payer)) return reply.status(400).send({ error: 'INVALID_INPUT', message: 'payer must be a base58 Solana address' });
    return allowance(payer);
  });

  app.post('/solana/v1/ask', async (req, reply) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const intent = typeof b.intent === 'string' ? b.intent.trim() : '';
    if (!INTENT.test(intent)) return reply.status(400).send({ error: 'INVALID_INPUT', message: 'intent must be a Telegraph V2 intent name, e.g. CRYPTO_PRICE_USD' });
    const params = b.params && typeof b.params === 'object' && !Array.isArray(b.params) ? (b.params as Record<string, unknown>) : null;
    if (!params) return reply.status(400).send({ error: 'INVALID_INPUT', message: 'params must be an object of the intent\'s request params' });
    const miner = b.miner === undefined || b.miner === null || b.miner === '' ? null : String(b.miner).trim();
    if (miner !== null && !MINER.test(miner)) return reply.status(400).send({ error: 'INVALID_INPUT', message: 'miner must be a Telegraph miner node id (digits), e.g. 8453' });
    const blocked = blockedAsk(intent, miner);
    if (blocked) return reply.status(400).send({ error: 'NOT_OFFERED', message: blocked, charged: false });
    const question = typeof b.question === 'string' && b.question.trim() ? b.question.trim().slice(0, 500) : `${intent} ${JSON.stringify(params)}`;

    return sell(req, reply, {
      product: 'ask', subject: intent, priceUsd: deps.askPriceUsd, description: `One Telegraph answer to ${intent}${miner ? ` from miner ${miner}` : ''}`,
      key: createHash('sha256').update(canonical({ p: 'ask', intent, params, miner })).digest('hex'),
      work: async () => {
        const a = miner ? await deps.askPinned(miner, intent, params) : await deps.ask(intent, params, question);
        return {
          ok: a.ok, value: a, error: a.error, telegraphUsd: a.costUsd ?? 0,
          telegraph: [{ intent, minerId: a.minerId ?? null, costUsd: a.costUsd ?? 0, receipt: a.receipt?.hash ?? null, signalHash: a.signalHash ?? null }],
        };
      },
      body: (a) => ({
        intent, params, miner,
        answer: a.fields, fieldStatus: a.fieldStatus,
        telegraph: {
          minerId: a.minerId ?? null, minerName: a.minerName ?? null, servedRank: a.servedRank ?? null, costUsd: a.costUsd ?? null,
          receipt: a.receipt ?? null, signalHash: a.signalHash ?? null,
          signal: a.signalHash ? `https://devnode.telegraphprotocol.com/engine/v1/signal/${a.signalHash}` : null, latencyMs: a.latencyMs,
        },
      }),
    });
  });

  app.post('/solana/v1/pretrade', async (req, reply) => {
    let parsed;
    try {
      parsed = normalizePretradeRequest(req.body ?? {});
    } catch (err) {
      if (err instanceof PretradeInputError) return reply.status(400).send({ error: 'INVALID_INPUT', message: err.message });
      throw err;
    }
    return sell(req, reply, {
      product: 'pretrade', subject: parsed.pool, priceUsd: deps.pretradePriceUsd, description: `Pre-trade check: $${parsed.tradeUsd} into ${parsed.mint} through pool ${parsed.pool}`,
      key: createHash('sha256').update(canonical({ p: 'pretrade', ...parsed })).digest('hex'),
      work: async () => {
        const r = await runPretrade(parsed, { askPinned: deps.askPinned, readMint: deps.readMint });
        return {
          ok: r.answered, value: r.report, telegraphUsd: r.telegraphUsd,
          telegraph: r.report.telegraph.map((t) => ({ intent: t.intent, minerId: t.minerId, costUsd: t.costUsd, receipt: t.receipt, signalHash: t.signalHash })),
          error: r.answered ? undefined : 'neither miner answered; nothing was settled',
        };
      },
      body: (report) => ({ report }),
    });
  });

  app.get('/solana/v1/ledger', async (req) => {
    const q = (req.query ?? {}) as Record<string, unknown>;
    const limit = Math.min(200, Math.max(1, Number(q.limit) || 20));
    return {
      network: paywall.network,
      payTo: paywall.payTo,
      facilitator: paywall.facilitatorUrl,
      accepts: paywall.assets.map((a) => ({ symbol: a.symbol, mint: a.mint, label: a.label })),
      summary: ledger.summary(),
      latest: ledger.entries(limit).map((e) => ({ ...e, explorer: explorerTx(e.network, e.signature) })),
    };
  });
}
