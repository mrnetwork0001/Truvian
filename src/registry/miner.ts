/**
 * Truvian Registry miner: supplier due diligence from official registers.
 *
 *   GET|POST /company?company=...&jurisdiction=...   CORPORATE_REGISTRY_LOOKUP_GENERAL
 *   GET|POST /vendor?vendor=...&vat_number=...       VENDOR_VERIFY_GENERAL
 *   GET      /health
 *
 * Every response leads with `answer`, then the intent's fields by name
 * (`active`, `valid` are the scored ones). Errors are real HTTP statuses with
 * `error` and `message`: 400 bad input, 404 not in the register, 422 a
 * jurisdiction or VAT prefix we do not cover, 502 the register did not answer.
 * A register that could not be asked is never reported as "inactive" or
 * "invalid". See src/registry/README.md.
 *
 *   npx tsx src/registry/miner.ts   (port REGISTRY_MINER_PORT, default 8795)
 */
import 'dotenv/config';
import Fastify from 'fastify';
import { corporateAnswer, LookupInputError, lookupCompany, NotFoundError, verifyVendor, type VendorAnswer } from './lookup.js';
import { UpstreamError } from './sources.js';
import { VatInputError, VatUnsupportedError } from './vat.js';

const TTL_MS = 3600_000;
const MAX_CACHE = 1000;
const cache = new Map<string, { at: number; value: unknown }>();

async function cached<T>(key: string, run: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value as T;
  const value = await run();
  cache.delete(key);
  cache.set(key, { at: Date.now(), value });
  while (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value as string);
  return value;
}

/**
 * The last confirmed VAT check per number, kept 7 days. VIES often reports a
 * member state's database as busy or down; a number confirmed recently is then
 * answered from that check, labelled with its date, instead of failing. A
 * number never confirmed still gets the error.
 */
const LAST_GOOD_MS = 7 * 86400_000;
const lastGoodVat = new Map<string, { at: number; value: VendorAnswer }>();

export function clearCache(): void { cache.clear(); lastGoodVat.clear(); }

type Reply = { status: (n: number) => { send: (b: unknown) => unknown } };

function fail(reply: Reply, err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  if (err instanceof LookupInputError || err instanceof VatInputError) {
    return reply.status(400).send({ answer: `Not answered: ${message}.`, error: 'INVALID_INPUT', message });
  }
  if (err instanceof NotFoundError) {
    const hint = err.closest.length ? ` Closest entries: ${err.closest.join('; ')}.` : '';
    return reply.status(404).send({ answer: `Not found: ${message}. Not finding a company is not evidence that it is inactive.${hint}`, error: 'NOT_FOUND', message, closest: err.closest });
  }
  if (err instanceof VatUnsupportedError) {
    return reply.status(422).send({ answer: `Not answered: ${message}.`, error: 'UNSUPPORTED', message });
  }
  return reply.status(502).send({
    answer: `Not answered: ${err instanceof UpstreamError ? message : 'the register could not be read'}. This is not a finding about the company.`,
    error: 'UPSTREAM_UNAVAILABLE',
    message,
  });
}

const str = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v));

export function buildRegistryMiner(opts: { logger?: boolean } = {}) {
  const app = Fastify({ logger: opts.logger ?? true });

  const company = async (input: Record<string, unknown>, reply: Reply) => {
    try {
      const c = str(input.company ?? input.name ?? input.query);
      const j = str(input.jurisdiction ?? input.country);
      return await cached(`c|${c.toLowerCase().trim()}|${j.toLowerCase().trim()}`, async () => corporateAnswer(await lookupCompany(c, j)));
    } catch (err) { return fail(reply, err); }
  };
  const vendor = async (input: Record<string, unknown>, reply: Reply) => {
    try {
      const v = str(input.vendor ?? input.company ?? input.name);
      const n = str(input.vat_number ?? input.vat ?? input.tax_id);
      const key = `v|${v.toLowerCase().trim()}|${n.toUpperCase().replace(/[^A-Z0-9]/g, '')}`;
      try {
        const value = await cached(key, () => verifyVendor(v, n));
        lastGoodVat.set(key, { at: Date.now(), value });
        return value;
      } catch (err) {
        const prev = lastGoodVat.get(key);
        if (err instanceof UpstreamError && prev && Date.now() - prev.at < LAST_GOOD_MS) {
          return {
            ...prev.value,
            answer: `${prev.value.answer} (The issuing authority could not be reached just now; this is the last confirmed check, ${prev.value.checked_at.slice(0, 16).replace('T', ' ')} UTC.)`,
            stale: true,
          };
        }
        throw err;
      }
    } catch (err) { return fail(reply, err); }
  };

  app.get('/company', async (req, reply) => company((req.query ?? {}) as Record<string, unknown>, reply));
  app.post('/company', async (req, reply) => company((req.body ?? {}) as Record<string, unknown>, reply));
  app.get('/vendor', async (req, reply) => vendor((req.query ?? {}) as Record<string, unknown>, reply));
  app.post('/vendor', async (req, reply) => vendor((req.body ?? {}) as Record<string, unknown>, reply));
  app.get('/health', async () => ({
    ok: true,
    intents: ['CORPORATE_REGISTRY_LOOKUP_GENERAL', 'VENDOR_VERIFY_GENERAL'],
    registers: {
      NO: 'Brønnøysund Register Centre (Enhetsregisteret, VAT register flag)',
      FR: 'INSEE Sirene (recherche-entreprises.api.gouv.fr)',
      CZ: 'ARES, Ministry of Finance',
      FI: 'PRH / YTJ open data',
      other: 'GLEIF Global LEI Index (entities with an LEI)',
      vat: 'EU VIES (EU 27 and Northern Ireland), Brønnøysund (Norway)',
    },
  }));
  return app;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop()!)) {
  const app = buildRegistryMiner();
  const port = Number(process.env.REGISTRY_MINER_PORT ?? 8795);
  await app.listen({ port, host: process.env.REGISTRY_MINER_HOST ?? '127.0.0.1' });
}
