/**
 * Truvian CVE miner: the CVSS score of a CVE from the official records.
 *
 *   GET|POST /lookup?cve_id=CVE-2024-3094   CVE_LOOKUP_CVSS
 *   GET      /health
 *
 * Every response leads with `answer`; `cvss_score` is the scored field and
 * `severity` the processed one. 400 for a malformed ID, 404 for an ID neither
 * NVD nor CVE.org holds, 502 when neither could be read. See lookup.ts for the
 * sources and which score is chosen.
 *
 *   npx tsx src/cve/miner.ts   (port CVE_MINER_PORT, default 8797)
 */
import 'dotenv/config';
import Fastify from 'fastify';
import { CveInputError, CveNotFoundError, kevCatalog, lookupCve } from './lookup.js';

const TTL_MS = 6 * 3600_000;
// A fallback answer (NVD unreachable, built from CVE.org alone) is never kept: the next request tries NVD again.
const TTL_DEGRADED_MS = 0;
const MAX_CACHE = 2000;
const cache = new Map<string, { at: number; value: { degraded?: boolean } }>();

type Reply = { status: (n: number) => { send: (b: unknown) => unknown } };
const str = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v));

export function buildCveMiner(opts: { logger?: boolean } = {}) {
  const app = Fastify({ logger: opts.logger ?? true });

  const lookup = async (input: Record<string, unknown>, reply: Reply) => {
    const raw = str(input.cve_id ?? input.cve ?? input.id ?? input.query).trim();
    if (!raw) {
      const message = 'cve_id is required, e.g. CVE-2021-44228';
      return reply.status(400).send({ answer: `Not answered: ${message}.`, error: 'INVALID_INPUT', message });
    }
    if (raw.length > 64) {
      const message = 'cve_id is longer than 64 characters';
      return reply.status(400).send({ answer: `Not answered: ${message}.`, error: 'INVALID_INPUT', message });
    }
    const key = raw.toUpperCase().replace(/[\s_]/g, '-');
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < (hit.value.degraded ? TTL_DEGRADED_MS : TTL_MS)) return hit.value;
    try {
      const value = await lookupCve(raw);
      if (!value.degraded) {
        cache.delete(key);
        cache.set(key, { at: Date.now(), value });
        while (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value as string);
      } else {
        cache.delete(key);
      }
      return value;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (err instanceof CveInputError) return reply.status(400).send({ answer: `Not answered: ${message}.`, error: 'INVALID_INPUT', message });
      if (err instanceof CveNotFoundError) return reply.status(404).send({ answer: `Not found: ${message}`, error: 'NOT_FOUND', message });
      return reply.status(502).send({ answer: `Not answered: the CVE records could not be read (${message}). This is not a finding about the CVE.`, error: 'UPSTREAM_UNAVAILABLE', message });
    }
  };

  app.get('/lookup', async (req, reply) => lookup((req.query ?? {}) as Record<string, unknown>, reply));
  app.post('/lookup', async (req, reply) => lookup((req.body ?? {}) as Record<string, unknown>, reply));
  app.get('/health', async () => {
    const k = await kevCatalog();
    return {
      ok: true,
      intents: ['CVE_LOOKUP_CVSS'],
      sources: ['NIST NVD API 2.0', 'CVE.org record API', 'CISA Known Exploited Vulnerabilities', 'FIRST EPSS'],
      kev_catalog: k ? { version: k.version, entries: k.byId.size } : null,
    };
  });
  return app;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop()!)) {
  const app = buildCveMiner();
  const port = Number(process.env.CVE_MINER_PORT ?? 8797);
  await app.listen({ port, host: process.env.CVE_MINER_HOST ?? '127.0.0.1' });
}
