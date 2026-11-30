/**
 * Telegraph intelligence, paid for over x402 with settlement on Monad.
 *
 *   GET  /monad/v1             what is sold, at what price, paid to whom, on which network
 *   POST /monad/v1/ask         any Telegraph V2 intent: {intent, params, question?}
 *   POST /monad/v1/diligence   Truvian's due diligence report: {entity, jurisdiction, wallets?, purpose?}
 *   GET  /monad/v1/ledger      the books: every paid ask and report, what it cost, the margin
 *
 * The buyer pays the gateway in USDC on Monad; the gateway buys the answer
 * from Telegraph's ranked miners out of Truvian's escrow and returns it with
 * both receipts. The buyer's payment settles only when an answer came back,
 * so an unanswered ask costs the buyer nothing.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { TypedAnswer } from '../shield/telegraph.js';
import type { CommerceService } from '../shield/commerce/service.js';
import { DiligenceInputError, normalizeDiligenceRequest } from '../shield/commerce/diligence.js';
import type { AskLedger } from './ledger.js';
import type { MonadPaywall, Settlement } from './paywall.js';

export interface MonadRouteDeps {
  paywall: MonadPaywall;
  ledger: AskLedger;
  commerce: CommerceService;
  /** Buy one Telegraph answer (askTypedIntent in production) */
  ask(intent: string, params: Record<string, unknown>, question: string): Promise<TypedAnswer>;
  /** Shield's counters: Telegraph spend and requests */
  recordSpend(usd: number, requests: number): void;
  /** Public origin, e.g. https://truvian.xyz, for the resource URLs buyers see */
  origin: string;
  askPriceUsd: number;
  /** Give up on a Telegraph ask after this long, uncharged */
  askDeadlineMs: number;
  diligencePriceUsd: number;
  save(): void;
}

const INTENT = /^[A-Z][A-Z0-9_]{2,63}$/;

export function explorerTx(network: string, tx: string | null): string | null {
  if (!tx) return null;
  return network === 'eip155:143' ? `https://monadscan.com/tx/${tx}` : `https://testnet.monadscan.com/tx/${tx}`;
}

function clientName(req: FastifyRequest): string | null {
  const v = req.headers['x-client'];
  const s = Array.isArray(v) ? v[0] : v;
  return typeof s === 'string' && s.trim() ? s.trim().slice(0, 60) : null;
}

/**
 * Watch for the buyer going away (a proxy timed out or the client hung up) before
 * we answer: never charge for an answer nobody received. The response's 'close'
 * before it finished is the signal. (Not req.raw.destroyed: Node sets that as soon
 * as the request body has been read, while the buyer is still waiting.)
 */
function watchBuyer(reply: FastifyReply): () => boolean {
  let gone = false;
  reply.raw.once('close', () => { if (!reply.raw.writableFinished) gone = true; });
  return () => gone || reply.raw.destroyed;
}

function paymentView(s: Settlement, priceUsd: number) {
  return { network: s.network, asset: 'USDC', priceUsd, payer: s.payer, transaction: s.transaction, explorer: explorerTx(s.network, s.transaction) };
}

export function registerMonadRoutes(app: FastifyInstance, deps: MonadRouteDeps): void {
  const { paywall } = deps;

  const challenge = (reply: FastifyReply, c: { headers: Record<string, string>; body: Record<string, unknown> }) => {
    for (const [k, v] of Object.entries(c.headers)) reply.header(k, v);
    return reply.status(402).send(c.body);
  };

  app.get('/monad/v1', async () => ({
    service: 'Truvian: Telegraph intelligence paid over x402, settled on Monad',
    network: paywall.network,
    asset: { symbol: 'USDC', address: paywall.asset },
    payTo: paywall.payTo,
    facilitator: paywall.facilitatorUrl,
    x402Version: 2,
    products: [
      { route: 'POST /monad/v1/ask', priceUsd: deps.askPriceUsd, body: '{intent, params, question?}', what: 'one answer to any Telegraph V2 intent from its top-ranked miner, with the escrow receipt' },
      { route: 'POST /monad/v1/diligence', priceUsd: deps.diligencePriceUsd, body: '{entity, jurisdiction, wallets?, purpose?}', what: 'a signed due diligence report: sanctions, company registry and up to three wallet balances, in checkable claims' },
    ],
    charging: 'the payment settles only after an answer came back; nothing is charged for an unanswered ask',
    intents: 'GET https://devnode.telegraphprotocol.com/engine/v1/intents lists the intents and their params',
    ledger: '/monad/v1/ledger',
  }));

  app.post('/monad/v1/ask', async (req, reply) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const intent = typeof b.intent === 'string' ? b.intent.trim() : '';
    if (!INTENT.test(intent)) return reply.status(400).send({ error: 'INVALID_INPUT', message: 'intent must be a Telegraph V2 intent name, e.g. CRYPTO_PRICE_GENERAL' });
    const params = b.params && typeof b.params === 'object' && !Array.isArray(b.params) ? (b.params as Record<string, unknown>) : null;
    if (!params) return reply.status(400).send({ error: 'INVALID_INPUT', message: 'params must be an object of the intent\'s request params' });
    const question = typeof b.question === 'string' && b.question.trim() ? b.question.trim().slice(0, 500) : `${intent} ${JSON.stringify(params)}`;

    const t0 = Date.now();
    const buyerLeft = watchBuyer(reply);
    const admitted = await paywall.admit(req.headers as Record<string, unknown>, {
      priceUsd: deps.askPriceUsd, resource: `${deps.origin}/monad/v1/ask`, description: `One Telegraph answer to ${intent}`,
    });
    if ('challenge' in admitted) return challenge(reply, admitted.challenge);
    app.log.info({ intent, verifyMs: Date.now() - t0 }, 'monad ask: payment verified');

    // A deadline of our own: a Telegraph ask may retry and queue for minutes, and the buyer
    // must get a clear "not charged" well before any proxy gives up on the request.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), deps.askDeadlineMs); });
    const answer = await Promise.race([deps.ask(intent, params, question), deadline]);
    clearTimeout(timer);
    if (!answer) {
      app.log.warn({ intent }, 'Telegraph did not answer within the gateway deadline; not settling');
      return reply.status(504).send({ error: 'NO_ANSWER_IN_TIME', message: `Telegraph did not answer within ${Math.round(deps.askDeadlineMs / 1000)} s`, charged: false, intent });
    }
    deps.recordSpend(answer.costUsd ?? 0, 1);
    deps.save();
    app.log.info({ intent, ok: answer.ok, answerMs: answer.latencyMs, elapsedMs: Date.now() - t0 }, 'monad ask: Telegraph answered');
    if (!answer.ok) {
      return reply.status(502).send({ error: 'NO_ANSWER', message: answer.error ?? 'Telegraph returned no answer for this intent', charged: false, intent });
    }
    if (buyerLeft()) {
      app.log.warn({ intent }, 'buyer disconnected before the answer arrived; not settling');
      return reply;
    }
    const settlement = await paywall.settle(admitted.paid);
    app.log.info({ intent, success: settlement.success, elapsedMs: Date.now() - t0 }, 'monad ask: settlement done');
    reply.header('PAYMENT-RESPONSE', settlement.header);
    if (!settlement.success) {
      app.log.warn({ reason: settlement.reason, intent }, 'Monad settlement failed after the answer was bought');
      return reply.status(402).send({ error: 'SETTLEMENT_FAILED', message: settlement.reason, charged: false });
    }
    const booked = deps.ledger.record({
      intent, client: clientName(req), payer: settlement.payer, priceUsd: deps.askPriceUsd, telegraphUsd: answer.costUsd ?? 0,
      minerId: answer.minerId ?? null, telegraphReceipt: answer.receipt?.hash ?? null, signalHash: answer.signalHash ?? null,
      network: settlement.network, transaction: settlement.transaction ?? '',
    });
    return {
      intent,
      params,
      answer: answer.fields,
      fieldStatus: answer.fieldStatus,
      telegraph: {
        minerId: answer.minerId ?? null, minerName: answer.minerName ?? null, servedRank: answer.servedRank ?? null,
        costUsd: answer.costUsd ?? null, receipt: answer.receipt ?? null, signalHash: answer.signalHash ?? null,
        signal: answer.signalHash ? `https://devnode.telegraphprotocol.com/engine/v1/signal/${answer.signalHash}` : null,
        latencyMs: answer.latencyMs,
      },
      payment: paymentView(settlement, deps.askPriceUsd),
      marginUsd: booked.marginUsd,
    };
  });

  app.post('/monad/v1/diligence', async (req, reply) => {
    let parsed;
    try {
      parsed = normalizeDiligenceRequest(req.body ?? {});
    } catch (err) {
      if (err instanceof DiligenceInputError) return reply.status(400).send({ error: 'INVALID_INPUT', message: err.message });
      throw err;
    }
    const buyerLeft = watchBuyer(reply);
    const admitted = await paywall.admit(req.headers as Record<string, unknown>, {
      priceUsd: deps.diligencePriceUsd, resource: `${deps.origin}/monad/v1/diligence`, description: `Due diligence report on ${parsed.entity}`,
    });
    if ('challenge' in admitted) return challenge(reply, admitted.challenge);

    const stored = await deps.commerce.diligence(parsed);
    if (buyerLeft()) {
      deps.commerce.book(stored, { channel: 'free', priceUsd: 0, payment: null, acpJobId: null });
      deps.save();
      app.log.warn('buyer disconnected before the report was written; not settling');
      return reply;
    }
    const settlement = await paywall.settle(admitted.paid);
    reply.header('PAYMENT-RESPONSE', settlement.header);
    if (!settlement.success) {
      deps.commerce.book(stored, { channel: 'free', priceUsd: 0, payment: null, acpJobId: null });
      deps.save();
      app.log.warn({ reason: settlement.reason }, 'Monad settlement failed after the report was written');
      return reply.status(402).send({ error: 'SETTLEMENT_FAILED', message: settlement.reason, charged: false });
    }
    const booked = deps.commerce.book(stored, {
      channel: 'x402-monad', priceUsd: deps.diligencePriceUsd, payment: { network: settlement.network, transaction: settlement.transaction }, acpJobId: null,
    });
    deps.save();
    return { ...stored, url: `/api/work/${stored.id}`, booked, payment: paymentView(settlement, deps.diligencePriceUsd) };
  });

  app.get('/monad/v1/ledger', async (req) => {
    const q = (req.query ?? {}) as Record<string, unknown>;
    const limit = Math.min(200, Math.max(1, Number(q.limit) || 20));
    const reports = deps.commerce.ledger.entries(5000).filter((e) => e.channel === 'x402-monad');
    const reportRevenue = reports.reduce((s, e) => s + e.priceUsd, 0);
    const reportCost = reports.reduce((s, e) => s + e.telegraphUsd, 0);
    return {
      network: paywall.network,
      payTo: paywall.payTo,
      asks: { summary: deps.ledger.summary(), latest: deps.ledger.entries(limit).map((e) => ({ ...e, explorer: explorerTx(e.network, e.transaction) })) },
      reports: {
        count: reports.length,
        revenueUsd: Number(reportRevenue.toFixed(6)),
        telegraphUsd: Number(reportCost.toFixed(6)),
        marginUsd: Number((reportRevenue - reportCost).toFixed(6)),
        latest: reports.slice(0, limit).map((e) => ({ ...e, explorer: explorerTx(e.payment?.network ?? paywall.network, e.payment?.transaction ?? null) })),
      },
    };
  });
}
