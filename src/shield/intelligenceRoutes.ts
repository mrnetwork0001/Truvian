/**
 * Telegraph intelligence sold to agents on Virtuals ACP (Telegraph use case #07).
 *
 * Truvian's ACP agent (acp/) sells one answer to any Telegraph intent: a buyer
 * agent names the intent and its params, pays the job, and receives the
 * ranked miner's answer with its escrow receipt and node signal, without
 * integrating Telegraph or any provider itself. The ACP job carries the
 * payment, so these routes are internal (SHIELD_INTERNAL_KEY):
 *
 *   POST /api/intelligence        buy one answer from Telegraph
 *   POST /api/intelligence/book   book a settled ACP sale: price, Telegraph cost, margin
 *   GET  /api/intelligence/ledger the books, public
 */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { AskLedger } from '../monad/ledger.js';
import type { TypedAnswer } from './telegraph.js';

const INTENT = /^[A-Z][A-Z0-9_]{2,80}$/;

function internal(req: FastifyRequest): boolean {
  const key = process.env.SHIELD_INTERNAL_KEY?.trim();
  if (!key || key.length < 24) return false;
  return req.headers.authorization === `Bearer ${key}`;
}

export interface IntelligenceDeps {
  ask: (intent: string, params: Record<string, unknown>, question: string) => Promise<TypedAnswer>;
  ledger: AskLedger;
  recordSpend: (usd: number, requests: number) => void;
  deadlineMs: number;
  save: () => void;
}

export function registerIntelligenceRoutes(app: FastifyInstance, deps: IntelligenceDeps): void {
  app.post('/api/intelligence', async (req, reply) => {
    if (!internal(req)) return reply.status(401).send({ error: 'UNAUTHORIZED', message: 'internal route: Truvian\'s ACP agent sells this; buy it on ACP or through /monad/v1/ask' });
    const b = (req.body ?? {}) as Record<string, unknown>;
    const intent = typeof b.intent === 'string' ? b.intent.trim() : '';
    if (!INTENT.test(intent)) return reply.status(400).send({ error: 'INVALID_INPUT', message: 'intent must be a Telegraph V2 intent name, e.g. CRYPTO_PRICE_USD' });
    const params = b.params && typeof b.params === 'object' && !Array.isArray(b.params) ? (b.params as Record<string, unknown>) : null;
    if (!params) return reply.status(400).send({ error: 'INVALID_INPUT', message: 'params must be an object of the intent\'s request params' });
    const question = typeof b.question === 'string' && b.question.trim() ? b.question.trim().slice(0, 500) : `${intent} ${JSON.stringify(params)}`;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), deps.deadlineMs); });
    const a = await Promise.race([deps.ask(intent, params, question), deadline]);
    clearTimeout(timer);
    if (!a) return reply.status(504).send({ error: 'NO_ANSWER_IN_TIME', message: `Telegraph did not answer within ${Math.round(deps.deadlineMs / 1000)} s`, intent });
    deps.recordSpend(a.costUsd ?? 0, 1);
    deps.save();
    return {
      intent, params, ok: a.ok, answer: a.fields, fieldStatus: a.fieldStatus, error: a.ok ? null : (a.error ?? 'no answer'),
      telegraph: {
        minerId: a.minerId ?? null, minerName: a.minerName ?? null, servedRank: a.servedRank ?? null, costUsd: a.costUsd ?? null,
        receipt: a.receipt ?? null, signalHash: a.signalHash ?? null,
        signal: a.signalHash ? `https://devnode.telegraphprotocol.com/engine/v1/signal/${a.signalHash}` : null, latencyMs: a.latencyMs,
      },
    };
  });

  app.post('/api/intelligence/book', async (req, reply) => {
    if (!internal(req)) return reply.status(401).send({ error: 'UNAUTHORIZED', message: 'internal route' });
    const b = (req.body ?? {}) as Record<string, unknown>;
    const s = (k: string) => (typeof b[k] === 'string' && (b[k] as string).trim() ? (b[k] as string).trim().slice(0, 200) : null);
    const n = (k: string) => (typeof b[k] === 'number' && Number.isFinite(b[k]) ? (b[k] as number) : null);
    const jobId = s('acpJobId'), intent = s('intent'), price = n('priceUsd'), cost = n('telegraphUsd');
    if (!jobId || !intent || !INTENT.test(intent) || price === null || price < 0 || cost === null || cost < 0) {
      return reply.status(400).send({ error: 'INVALID_INPUT', message: 'acpJobId, intent, priceUsd and telegraphUsd are required' });
    }
    if (deps.ledger.entries(5000).some((e) => e.transaction === `acp-job:${jobId}`)) return reply.status(409).send({ error: 'ALREADY_BOOKED', message: 'this job is already in the ledger' });
    const entry = deps.ledger.record({
      intent, client: s('client'), payer: s('payer'), priceUsd: price, telegraphUsd: cost,
      minerId: s('minerId'), telegraphReceipt: s('telegraphReceipt'), signalHash: s('signalHash'),
      network: s('network') ?? 'acp', transaction: `acp-job:${jobId}`,
    });
    deps.save();
    return { booked: entry };
  });

  app.get('/api/intelligence/ledger', async (req) => {
    const limit = Number((req.query as Record<string, string>).limit ?? 50);
    return {
      note: 'Telegraph answers sold to agents on Virtuals ACP by Truvian\'s agent: what the buyer paid for the job, what the answer cost from Truvian\'s Telegraph escrow (test USDC on Ethereum Sepolia in Season II), and the margin. transaction is the ACP job id.',
      summary: deps.ledger.summary(),
      sales: deps.ledger.entries(Number.isFinite(limit) && limit > 0 ? Math.min(200, Math.floor(limit)) : 50),
    };
  });
}
