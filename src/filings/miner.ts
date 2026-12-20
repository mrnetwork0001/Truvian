/**
 * Truvian Filings miner: an issuer's regulatory filings over a period, from
 * SEC EDGAR and UK Companies House.
 *
 *   GET|POST /monitor?entity=...&period=...   REGULATORY_FILING_MONITOR_GENERAL
 *   GET      /health
 *
 * Every response leads with `answer`, then `entity`, `filing_count` (scored),
 * `filings` (titles, newest first) and `urls` in the same order. 400 for an
 * empty entity or a period that cannot be read, 404 for an issuer neither
 * regulator holds, 502 when the regulator could not be read. See monitor.ts.
 *
 *   npx tsx src/filings/miner.ts   (port FILINGS_MINER_PORT, default 8799)
 */
import 'dotenv/config';
import Fastify from 'fastify';
import { FilingInputError, FilingNotFoundError, monitorFilings } from './monitor.js';

const TTL_MS = 3600_000;
const MAX_CACHE = 2000;
const cache = new Map<string, { at: number; value: unknown }>();

type Reply = { status: (n: number) => { send: (b: unknown) => unknown } };
const str = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v));

export function buildFilingsMiner(opts: { logger?: boolean } = {}) {
  const app = Fastify({ logger: opts.logger ?? true });

  const monitor = async (input: Record<string, unknown>, reply: Reply) => {
    const entity = str(input.entity ?? input.company ?? input.issuer ?? input.ticker).trim();
    const period = str(input.period ?? input.window ?? '').trim();
    const question = str(input.question ?? input.query ?? input.prompt ?? input.q ?? '').trim().slice(0, 600);
    if (!entity || entity.length > 200) {
      const message = entity ? 'entity is longer than 200 characters' : 'entity is required: a company name, ticker, SEC CIK or Companies House number';
      return reply.status(400).send({ answer: `Not answered: ${message}.`, error: 'INVALID_INPUT', message });
    }
    const key = `${entity.toLowerCase()}|${period.toLowerCase()}|${question.toLowerCase()}|${new Date().toISOString().slice(0, 10)}`;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
    try {
      const value = await monitorFilings(entity, period, question);
      cache.delete(key);
      cache.set(key, { at: Date.now(), value });
      while (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value as string);
      return value;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (err instanceof FilingInputError) return reply.status(400).send({ answer: `Not answered: ${message}.`, error: 'INVALID_INPUT', message });
      if (err instanceof FilingNotFoundError) return reply.status(404).send({ answer: `Not found: ${message}.`, error: 'NOT_FOUND', message });
      return reply.status(502).send({ answer: `Not answered: ${message}. This is not a finding that no filings were made.`, error: 'UPSTREAM_UNAVAILABLE', message });
    }
  };

  app.get('/monitor', async (req, reply) => monitor((req.query ?? {}) as Record<string, unknown>, reply));
  app.post('/monitor', async (req, reply) => monitor((req.body ?? {}) as Record<string, unknown>, reply));
  app.get('/health', async () => ({ ok: true, intents: ['REGULATORY_FILING_MONITOR_GENERAL'], sources: ['SEC EDGAR (data.sec.gov submissions)', 'UK Companies House filing history'] }));
  return app;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop()!)) {
  const app = buildFilingsMiner();
  const port = Number(process.env.FILINGS_MINER_PORT ?? 8799);
  await app.listen({ port, host: process.env.FILINGS_MINER_HOST ?? '127.0.0.1' });
}
