/**
 * Truvian's Queensland geology specialist miner for RESEARCH_QUERY_GENERAL:
 * questions about Queensland gold workings answered from the Geological
 * Survey of Queensland's open company exploration reports (GSQ Open Data
 * Portal, CC BY 4.0), located with the GSQ mineral occurrence record.
 *
 *   GET  /research?question=...
 *   POST /research   {"question": "..."}
 *   GET  /health
 *
 * Built for Gold Rush (another Season II team's app, which asks every gold or
 * geology specialist on RESEARCH_QUERY_GENERAL about a chosen working) and
 * for any other caller. The response leads with `answer`, then the intent's
 * fields by name (sources, source_count, brief), then structured rows
 * (`exploration`, record_type company_report) that Gold Rush shows in its
 * report. See src/qldgeo/README.md.
 *
 *   npx tsx src/qldgeo/miner.ts   (port QLD_GEO_MINER_PORT, default 8805)
 */
import 'dotenv/config';
import Fastify from 'fastify';
import { clearGsqCaches, UpstreamError } from './gsq.js';
import { research, type ResearchAnswer } from './research.js';

/** The intent's request limit: the question is at most 256 bytes. */
export const MAX_QUESTION_BYTES = 256;
const ANSWER_TTL_MS = 3600_000;
const MAX_CACHE = 500;

class MinerInputError extends Error {}

const answers = new Map<string, { at: number; value: ResearchAnswer }>();

/** Forget cached answers and upstream reads. */
export function clearCaches(): void {
  answers.clear();
  clearGsqCaches();
}

export async function answerQuestion(raw: unknown): Promise<ResearchAnswer> {
  const question = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim() : '';
  if (!question) throw new MinerInputError('question is required: a question about a Queensland gold working, goldfield or GSQ site number');
  if (Buffer.byteLength(question, 'utf8') > MAX_QUESTION_BYTES) throw new MinerInputError(`question is longer than ${MAX_QUESTION_BYTES} bytes`);
  const hit = answers.get(question);
  if (hit && Date.now() - hit.at < ANSWER_TTL_MS) return hit.value;
  const value = await research(question);
  answers.delete(question);
  answers.set(question, { at: Date.now(), value });
  while (answers.size > MAX_CACHE) answers.delete(answers.keys().next().value as string);
  return value;
}

export function buildQldGeoMiner(opts: { logger?: boolean } = {}) {
  const app = Fastify({ logger: opts.logger ?? true });
  const handle = async (input: Record<string, unknown>, reply: { status: (n: number) => { send: (b: unknown) => unknown } }) => {
    try {
      return await answerQuestion(input.question ?? input.q ?? input.query);
    } catch (err) {
      if (err instanceof MinerInputError) {
        return reply.status(400).send({ answer: `Not answered: ${err.message}.`, error: 'INVALID_INPUT', message: err.message });
      }
      const message = err instanceof Error ? err.message : String(err);
      return reply.status(502).send({
        answer: `Not answered: ${err instanceof UpstreamError ? message : 'the Geological Survey of Queensland service could not be read'}.`,
        error: 'UPSTREAM_UNAVAILABLE',
        message,
      });
    }
  };
  app.get('/research', async (req, reply) => handle((req.query ?? {}) as Record<string, unknown>, reply));
  app.post('/research', async (req, reply) => handle((req.body ?? {}) as Record<string, unknown>, reply));
  app.get('/health', async () => ({
    ok: true,
    intent: 'RESEARCH_QUERY_GENERAL',
    sources: ['GSQ Open Data Portal (geoscience.data.qld.gov.au), company exploration reports', 'GSQ mineral occurrence record (MINOCC), Queensland Government spatial service'],
    max_question_bytes: MAX_QUESTION_BYTES,
  }));
  return app;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop()!)) {
  const app = buildQldGeoMiner();
  const port = Number(process.env.QLD_GEO_MINER_PORT ?? 8805);
  await app.listen({ port, host: process.env.QLD_GEO_MINER_HOST ?? '127.0.0.1' });
}
