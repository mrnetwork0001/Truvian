/**
 * Truvian DNS miner: does a name have a record of a given type?
 *
 *   GET|POST /lookup?name=example.com&record_type=MX   DNS_RECORD_LOOKUP_GENERAL
 *   GET      /health
 *
 * Every response leads with `answer`; `has_record` is the scored field, true
 * when the DNS-over-HTTPS lookup returned NOERROR with at least one record of
 * the requested type (A, AAAA, CNAME, MX, NS, TXT, SOA, CAA, SRV, PTR). The
 * records themselves are listed too. 400 for a missing name or an unknown
 * record type, 502 when neither resolver answered.
 *
 *   npx tsx src/dns/miner.ts   (port DNS_MINER_PORT, default 8802)
 */
import 'dotenv/config';
import Fastify from 'fastify';
import { DnsInputError, DnsUpstreamError, lookupRecord } from './lookup.js';

const TTL_MS = 60_000;
const MAX_CACHE = 2000;
const cache = new Map<string, { at: number; value: unknown }>();

type Reply = { status: (n: number) => { send: (b: unknown) => unknown } };
const str = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v));

export function buildDnsMiner(opts: { logger?: boolean } = {}) {
  const app = Fastify({ logger: opts.logger ?? true });

  const lookup = async (input: Record<string, unknown>, reply: Reply) => {
    const name = str(input.name ?? input.domain ?? input.hostname ?? input.host ?? input.query).trim();
    const recordType = str(input.record_type ?? input.recordType ?? input.type ?? input.rtype).trim();
    if (!name || name.length > 300) {
      const message = name ? 'name is longer than 300 characters' : 'name is required: a domain name such as example.com';
      return reply.status(400).send({ answer: `Not answered: ${message}.`, error: 'INVALID_INPUT', message });
    }
    if (!recordType) {
      const message = 'record_type is required: one of A, AAAA, CNAME, MX, NS, TXT, SOA, CAA, SRV, PTR';
      return reply.status(400).send({ answer: `Not answered: ${message}.`, error: 'INVALID_INPUT', message });
    }
    const key = `${name.toLowerCase()}|${recordType.toUpperCase()}`;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
    try {
      const value = await lookupRecord(name, recordType);
      cache.delete(key);
      cache.set(key, { at: Date.now(), value });
      while (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value as string);
      return value;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (err instanceof DnsInputError) return reply.status(400).send({ answer: `Not answered: ${message}.`, error: 'INVALID_INPUT', message });
      if (err instanceof DnsUpstreamError) return reply.status(502).send({ answer: `Not answered: ${message}.`, error: 'UPSTREAM_UNAVAILABLE', message });
      return reply.status(502).send({ answer: `Not answered: ${message}.`, error: 'UPSTREAM_UNAVAILABLE', message });
    }
  };

  app.get('/lookup', async (req, reply) => lookup((req.query ?? {}) as Record<string, unknown>, reply));
  app.post('/lookup', async (req, reply) => lookup((req.body ?? {}) as Record<string, unknown>, reply));
  app.get('/health', async () => ({ ok: true, intents: ['DNS_RECORD_LOOKUP_GENERAL'], sources: ['Cloudflare DNS-over-HTTPS (1.1.1.1)', 'Google Public DNS-over-HTTPS (8.8.8.8)'] }));
  return app;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop()!)) {
  const app = buildDnsMiner();
  const port = Number(process.env.DNS_MINER_PORT ?? 8802);
  await app.listen({ port, host: process.env.DNS_MINER_HOST ?? '127.0.0.1' });
}
