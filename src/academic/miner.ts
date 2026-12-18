/**
 * Truvian Scholar miner: scholarly search that keeps the request's constraints.
 *
 *   GET|POST /search?query=...   ACADEMIC_SEARCH_GENERAL
 *   GET      /health
 *
 * Every response leads with `answer` (the papers found, with authors,
 * journal, year, study type, DOI and citations), then `paper_titles` and
 * `dois` in the same order and `total_matches`. Study designs, date windows
 * and peer review stated in the query become search filters (see search.ts).
 * 400 for an empty query, 502 when neither PubMed nor OpenAlex answered.
 *
 *   npx tsx src/academic/miner.ts   (port ACADEMIC_MINER_PORT, default 8798)
 */
import 'dotenv/config';
import Fastify from 'fastify';
import { SearchInputError, searchPapers } from './search.js';

const TTL_MS = 6 * 3600_000;
const MAX_CACHE = 2000;
const MAX_QUERY = 500;
const cache = new Map<string, { at: number; value: unknown }>();

type Reply = { status: (n: number) => { send: (b: unknown) => unknown } };
const str = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v));

export function buildAcademicMiner(opts: { logger?: boolean } = {}) {
  const app = Fastify({ logger: opts.logger ?? true });

  const search = async (input: Record<string, unknown>, reply: Reply) => {
    const q = str(input.query ?? input.q ?? input.question ?? input.topic).trim();
    if (!q) {
      const message = 'query is required: the topic or question to search scholarly papers for';
      return reply.status(400).send({ answer: `Not answered: ${message}.`, error: 'INVALID_INPUT', message });
    }
    if (q.length > MAX_QUERY) {
      const message = `query is longer than ${MAX_QUERY} characters`;
      return reply.status(400).send({ answer: `Not answered: ${message}.`, error: 'INVALID_INPUT', message });
    }
    const key = q.toLowerCase().replace(/\s+/g, ' ');
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
    try {
      const value = await searchPapers(q);
      cache.delete(key);
      cache.set(key, { at: Date.now(), value });
      while (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value as string);
      return value;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (err instanceof SearchInputError) return reply.status(400).send({ answer: `Not answered: ${message}.`, error: 'INVALID_INPUT', message });
      return reply.status(502).send({ answer: `Not answered: ${message}. This is not a finding that no papers exist.`, error: 'UPSTREAM_UNAVAILABLE', message });
    }
  };

  app.get('/search', async (req, reply) => search((req.query ?? {}) as Record<string, unknown>, reply));
  app.post('/search', async (req, reply) => search((req.body ?? {}) as Record<string, unknown>, reply));
  app.get('/health', async () => ({ ok: true, intents: ['ACADEMIC_SEARCH_GENERAL'], sources: ['PubMed (NCBI E-utilities)', 'OpenAlex'] }));
  return app;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop()!)) {
  const app = buildAcademicMiner();
  const port = Number(process.env.ACADEMIC_MINER_PORT ?? 8798);
  await app.listen({ port, host: process.env.ACADEMIC_MINER_HOST ?? '127.0.0.1' });
}
