/**
 * Truvian Macro miner: World Bank macroeconomic indicators by country and year.
 *
 *   GET|POST /indicator?indicator=unemployment rate&country=...&year=...   MACRO_ECONOMIC_INDICATOR_GENERAL
 *   GET      /health
 *
 * Every response leads with `answer`; `rate_pct` is the scored field, the
 * World Bank's value unrounded. 400 for a bad indicator or year, 404 for a
 * country the World Bank does not publish, 502 when the API did not answer.
 *
 *   npx tsx src/macro/miner.ts   (port MACRO_MINER_PORT, default 8800)
 */
import 'dotenv/config';
import Fastify from 'fastify';
import { MacroInputError, MacroNotFoundError, macroIndicator } from './indicator.js';

type Reply = { status: (n: number) => { send: (b: unknown) => unknown } };
const str = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v));

export function buildMacroMiner(opts: { logger?: boolean } = {}) {
  const app = Fastify({ logger: opts.logger ?? true });
  const run = async (input: Record<string, unknown>, reply: Reply) => {
    const country = str(input.country ?? input.region ?? input.location).trim();
    if (!country || country.length > 100) {
      const message = country ? 'country is longer than 100 characters' : 'country is required';
      return reply.status(400).send({ answer: `Not answered: ${message}.`, error: 'INVALID_INPUT', message });
    }
    try {
      return await macroIndicator(str(input.indicator ?? 'unemployment rate'), country, input.year);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (err instanceof MacroInputError) return reply.status(400).send({ answer: `Not answered: ${message}.`, error: 'INVALID_INPUT', message });
      if (err instanceof MacroNotFoundError) return reply.status(404).send({ answer: `Not found: ${message}.`, error: 'NOT_FOUND', message });
      return reply.status(502).send({ answer: `Not answered: ${message}.`, error: 'UPSTREAM_UNAVAILABLE', message });
    }
  };
  app.get('/indicator', async (req, reply) => run((req.query ?? {}) as Record<string, unknown>, reply));
  app.post('/indicator', async (req, reply) => run((req.body ?? {}) as Record<string, unknown>, reply));
  app.get('/health', async () => ({ ok: true, intents: ['MACRO_ECONOMIC_INDICATOR_GENERAL'], source: 'World Bank World Development Indicators API v2' }));
  return app;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop()!)) {
  const app = buildMacroMiner();
  const port = Number(process.env.MACRO_MINER_PORT ?? 8800);
  await app.listen({ port, host: process.env.MACRO_MINER_HOST ?? '127.0.0.1' });
}
