/**
 * Truvian SSL miner: is a hostname's TLS certificate currently valid and trusted?
 *
 *   GET|POST /verify?host=example.com   SSL_VERIFICATION_CERT
 *   GET      /health
 *
 * Every response leads with `answer`; `valid` is the scored field and `category`
 * the named verdict (valid, expired, self_signed, hostname_mismatch, untrusted,
 * unreachable). A real TLS handshake is made with the host; the certificate is
 * read even when it is invalid, so the answer names the issuer and the expiry.
 * 400 for a missing or malformed host. A host that cannot be reached answers
 * `valid: false, category: unreachable`, not an error.
 *
 *   npx tsx src/ssl/miner.ts   (port SSL_MINER_PORT, default 8801)
 */
import 'dotenv/config';
import Fastify from 'fastify';
import { CertInputError, checkCertificate } from './cert.js';

const TTL_VALID_MS = 10 * 60_000;
const TTL_UNREACHABLE_MS = 30_000;
const MAX_CACHE = 1000;
const cache = new Map<string, { at: number; value: unknown }>();

type Reply = { status: (n: number) => { send: (b: unknown) => unknown } };
const str = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v));

export function buildSslMiner(opts: { logger?: boolean } = {}) {
  const app = Fastify({ logger: opts.logger ?? true });

  const verify = async (input: Record<string, unknown>, reply: Reply) => {
    const host = str(input.host ?? input.hostname ?? input.domain ?? input.url ?? input.name ?? input.query).trim();
    if (!host) {
      const message = 'host is required: a hostname such as example.com';
      return reply.status(400).send({ answer: `Not answered: ${message}.`, error: 'INVALID_INPUT', message });
    }
    if (host.length > 300) {
      const message = 'host is longer than 300 characters';
      return reply.status(400).send({ answer: `Not answered: ${message}.`, error: 'INVALID_INPUT', message });
    }
    const key = host.toLowerCase();
    const hit = cache.get(key);
    if (hit) {
      const ttl = (hit.value as { category?: string }).category === 'unreachable' ? TTL_UNREACHABLE_MS : TTL_VALID_MS;
      if (Date.now() - hit.at < ttl) return hit.value;
    }
    try {
      const value = await checkCertificate(host);
      cache.delete(key);
      cache.set(key, { at: Date.now(), value });
      while (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value as string);
      return value;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (err instanceof CertInputError) return reply.status(400).send({ answer: `Not answered: ${message}.`, error: 'INVALID_INPUT', message });
      return reply.status(502).send({ answer: `Not answered: ${message}.`, error: 'UPSTREAM_UNAVAILABLE', message });
    }
  };

  app.get('/verify', async (req, reply) => verify((req.query ?? {}) as Record<string, unknown>, reply));
  app.post('/verify', async (req, reply) => verify((req.body ?? {}) as Record<string, unknown>, reply));
  app.get('/health', async () => ({ ok: true, intents: ['SSL_VERIFICATION_CERT'], source: 'live TLS handshake against the host, verified with the system trust store' }));
  return app;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop()!)) {
  const app = buildSslMiner();
  const port = Number(process.env.SSL_MINER_PORT ?? 8801);
  await app.listen({ port, host: process.env.SSL_MINER_HOST ?? '127.0.0.1' });
}
