/**
 * Truvian Email Security miner: DNS authentication lookup for an email domain.
 *
 *   GET|POST /check?domain=example.com&record_type=MX   EMAIL_SECURITY_GENERAL
 *   GET      /health
 *
 * Every response leads with `answer`; `lookup_ok` is the scored field (true
 * when the DNS lookup of the requested record type returned status 0,
 * NOERROR). The answer also reports the SPF record, the DMARC record and
 * policy, the MX hosts and the DKIM selectors that resolve. 400 for a missing
 * domain or record type, 502 when no DNS-over-HTTPS resolver answered.
 *
 *   npx tsx src/emailsec/miner.ts   (port EMAILSEC_MINER_PORT, default 8804)
 */
import 'dotenv/config';
import Fastify from 'fastify';
import { EmailInputError, EmailUpstreamError, checkEmailSecurity } from './auth.js';

const TTL_MS = 120_000;
const MAX_CACHE = 2000;
const cache = new Map<string, { at: number; value: unknown }>();

type Reply = { status: (n: number) => { send: (b: unknown) => unknown } };
const str = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v));

export function buildEmailSecMiner(opts: { logger?: boolean } = {}) {
  const app = Fastify({ logger: opts.logger ?? true });

  const check = async (input: Record<string, unknown>, reply: Reply) => {
    const domain = str(input.domain ?? input.name ?? input.host ?? input.hostname ?? input.email ?? input.query).trim();
    const recordType = str(input.record_type ?? input.recordType ?? input.type ?? input.rtype).trim();
    if (!domain) {
      const message = 'domain is required: an email domain such as example.com';
      return reply.status(400).send({ answer: `Not answered: ${message}.`, error: 'INVALID_INPUT', message });
    }
    if (!recordType) {
      const message = 'record_type is required: a DNS record type such as MX or TXT (also SPF, DKIM, DMARC)';
      return reply.status(400).send({ answer: `Not answered: ${message}.`, error: 'INVALID_INPUT', message });
    }
    const key = `${domain.toLowerCase()}|${recordType.toUpperCase()}`;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
    try {
      const value = await checkEmailSecurity(domain, recordType);
      cache.delete(key);
      cache.set(key, { at: Date.now(), value });
      while (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value as string);
      return value;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (err instanceof EmailInputError) return reply.status(400).send({ answer: `Not answered: ${message}.`, error: 'INVALID_INPUT', message });
      if (err instanceof EmailUpstreamError) return reply.status(502).send({ answer: `Not answered: ${message}.`, error: 'UPSTREAM_UNAVAILABLE', message });
      return reply.status(502).send({ answer: `Not answered: ${message}.`, error: 'UPSTREAM_UNAVAILABLE', message });
    }
  };

  app.get('/check', async (req, reply) => check((req.query ?? {}) as Record<string, unknown>, reply));
  app.post('/check', async (req, reply) => check((req.body ?? {}) as Record<string, unknown>, reply));
  app.get('/health', async () => ({ ok: true, intents: ['EMAIL_SECURITY_GENERAL'], sources: ['Cloudflare DNS-over-HTTPS (1.1.1.1)', 'Google Public DNS-over-HTTPS (8.8.8.8)'] }));
  return app;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop()!)) {
  const app = buildEmailSecMiner();
  const port = Number(process.env.EMAILSEC_MINER_PORT ?? 8804);
  await app.listen({ port, host: process.env.EMAILSEC_MINER_HOST ?? '127.0.0.1' });
}
