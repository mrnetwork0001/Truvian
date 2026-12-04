/**
 * The books of Truvian's recurring monitoring (#56) and investigation supply
 * chain (#55) on Virtuals ACP. Truvian's ACP agent books each job once it
 * settles (acp/src/books.ts builds the line, with amounts read back from the
 * job's transactions; acp/src/bookRuns.ts books a run's record):
 *
 *   POST /api/acp/book    book one settled job (internal, SHIELD_INTERNAL_KEY)
 *   GET  /api/acp/books   the books, public: per offering, jobs, reliability,
 *                         customer spend, revenue, ACP fees, Telegraph, model
 *                         and specialist cost, margin, delivery time
 */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { AcpBook, AcpJobLine } from './commerce/store.js';

function internal(req: FastifyRequest): boolean {
  const key = process.env.SHIELD_INTERNAL_KEY?.trim();
  if (!key || key.length < 24) return false;
  return req.headers.authorization === `Bearer ${key}`;
}

const OUTCOMES = new Set(['completed', 'rejected', 'expired', 'failed', 'timeout']);

export class AcpLineError extends Error {}

/** A booking request, checked. Throws AcpLineError with what is wrong. */
export function normalizeAcpLine(b: Record<string, unknown>): Omit<AcpJobLine, 'at'> & { at?: string } {
  const s = (k: string, max = 200) => (typeof b[k] === 'string' && (b[k] as string).trim() ? (b[k] as string).trim().slice(0, max) : null);
  const n = (k: string) => (typeof b[k] === 'number' && Number.isFinite(b[k]) ? (b[k] as number) : null);
  const useCase = s('useCase'), offering = s('offering', 80), acpJobId = s('jobId', 80) ?? s('acpJobId', 80), outcome = s('outcome', 20);
  if (useCase !== '#55' && useCase !== '#56') throw new AcpLineError('useCase must be #55 or #56');
  if (!offering || !acpJobId || !/^\d{1,20}$/.test(acpJobId)) throw new AcpLineError('offering and a numeric jobId are required');
  if (!outcome || !OUTCOMES.has(outcome)) throw new AcpLineError('outcome must be completed, rejected, expired, failed or timeout');
  const money = (k: string, required = false) => {
    const v = n(k);
    if (v === null) { if (required) throw new AcpLineError(`${k} is required`); return 0; }
    if (v < 0 || v > 1000) throw new AcpLineError(`${k} must be 0 to 1000`);
    return v;
  };
  const txs = Array.isArray(b.txs)
    ? (b.txs as unknown[]).map((t) => (typeof t === 'string' ? t : typeof (t as { tx?: unknown })?.tx === 'string' ? (t as { tx: string }).tx : '')).filter((t) => /^0x[0-9a-fA-F]{64}$/.test(t)).slice(0, 20)
    : [];
  const at = s('at', 40);
  return {
    ...(at ? { at } : {}),
    useCase, offering, acpJobId, customer: s('customer', 42) ?? '', provider: s('provider', 42) ?? '',
    priceUsd: money('priceUsd', true), receivedUsd: n('receivedUsd'), acpFeeUsd: n('acpFeeUsd'),
    passThroughUsd: money('passThroughUsd'), returnedUsd: money('returnedUsd'),
    telegraphUsd: money('telegraphUsd'), telegraphAnswers: Math.max(0, Math.floor(n('telegraphAnswers') ?? 0)),
    modelTokens: Math.max(0, Math.floor(n('modelTokens') ?? 0)), modelUsd: n('modelUsd'), subcontractUsd: money('subcontractUsd'),
    marginUsd: n('marginUsd') ?? 0, outcome: outcome as AcpJobLine['outcome'], deliveryMs: n('deliveryMs'), txs, note: s('note', 600) ?? '',
  };
}

export function registerAcpBooksRoutes(app: FastifyInstance, deps: { book: AcpBook; save: () => void }): void {
  app.post('/api/acp/book', async (req, reply) => {
    if (!internal(req)) return reply.status(401).send({ error: 'UNAUTHORIZED', message: 'internal route' });
    let line;
    try {
      line = normalizeAcpLine((req.body ?? {}) as Record<string, unknown>);
    } catch (err) {
      if (err instanceof AcpLineError) return reply.status(400).send({ error: 'INVALID_INPUT', message: err.message });
      throw err;
    }
    const booked = deps.book.record(line);
    if (!booked) return reply.status(409).send({ error: 'ALREADY_BOOKED', message: 'this ACP job is already in the books' });
    deps.save();
    return { booked };
  });

  app.get('/api/acp/books', async (req) => {
    const limit = Number((req.query as Record<string, string>).limit ?? 50);
    return {
      note: 'Truvian\'s recurring counterparty monitoring (#56) and investigation supply chain (#55) on Virtuals ACP, Base mainnet, real USDC. received and ACP fee are read from each job\'s transactions. Telegraph cost is what the escrow was billed (test USDC on Ethereum Sepolia in Season II); model cost is the list price of the tokens used. Our own test agents are named in each line\'s note.',
      summary: deps.book.summary(),
      jobs: deps.book.entries(Number.isFinite(limit) && limit > 0 ? Math.min(200, Math.floor(limit)) : 50),
    };
  });
}
