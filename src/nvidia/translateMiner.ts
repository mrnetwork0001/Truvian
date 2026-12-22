/**
 * Truvian's NVIDIA specialist miner: translation for LANGUAGE_TRANSLATION_GENERAL.
 *
 *   GET or POST /translate   {text, target_language, source_language?}
 *   GET /health
 *
 * Two NVIDIA-hosted models, each doing the narrow job it is good at:
 *   - nvidia/nemotron-3.5-bolt-e4b names the source language when the request
 *     does not (10 of 10 correct on our probe, German vs Dutch and Russian vs
 *     Ukrainian included, about 0.4 s); when it does not answer within 4 s,
 *     nvidia/nemotron-3.5-lightning-30b-a3b names it instead
 *   - nvidia/riva-translate-4b-instruct-v2 translates, its system message the
 *     language pair in lowercase; two non-English languages go through English
 *
 * The answer leads with a plain-language `answer`, then the intent's fields by
 * name: translation, target_language, source_language, brief. A text Riva
 * cannot translate is refused with the reason, never guessed.
 *
 *   NVIDIA_API_KEY=... npx tsx src/nvidia/translateMiner.ts   (port NVIDIA_MINER_PORT, default 8796)
 *
 * TRANSLATE_BACKEND=hunyuan|seed runs the same miner, same request and
 * response fields, on Tencent Hunyuan or ByteDance Seed instead (backends.ts).
 * Unset (or nim), everything below behaves exactly as before.
 */
import 'dotenv/config';
import Fastify from 'fastify';
import { brief, findLanguage, LANGUAGES, plan, type Language } from './languages.js';
import { chatBackend, selectBackend, translationMessages, type ChatBackend } from './backends.js';

const API = 'https://integrate.api.nvidia.com/v1/chat/completions';
// NIM_TRANSLATE_MODEL picks the NVIDIA translation model. Riva (the default) takes the
// language pair as its system message and pivots through English; any other model is
// a general chat model asked once, with thinking off. Since 1 Dec 2026 the server runs
// nvidia/nemotron-3.5-super-vl-120b-a12b: Riva stopped answering calls from our server
// (no response in 100 s) while answering a development machine, and the 120B scored
// higher in our benchmark (nvidia/econ: chrF 51.25 against Riva's 47.89).
const TRANSLATE_MODEL = process.env.NIM_TRANSLATE_MODEL?.trim() || 'nvidia/riva-translate-4b-instruct-v2';
const RIVA = TRANSLATE_MODEL.includes('riva-translate');
// NIM_DETECT_MODEL picks the model that names the source language (Bolt by default, about
// 0.4 s when it answers). Since about 20 Dec 2026 Bolt has not answered at all (no response
// in 30-60 s, from our server and a development machine alike) while other NVIDIA-hosted
// models answer the same call in under a second. So Bolt gets DETECT_TIMEOUT_MS and then
// Nemotron 3.5 Lightning, asked with thinking off, names the language instead.
const DETECT_MODEL = process.env.NIM_DETECT_MODEL?.trim() || 'nvidia/nemotron-3.5-bolt-e4b';
const DETECT_FALLBACK = 'nvidia/nemotron-3.5-lightning-30b-a3b';
const DETECT_TIMEOUT_MS = 4_000;
const MAX_CHARS = 4000;

class MinerInputError extends Error {}

const BACKEND = selectBackend(process.env.TRANSLATE_BACKEND);
let chatCloud: ChatBackend | null = null;
const cloud = () => (chatCloud ??= chatBackend(BACKEND.id as Exclude<typeof BACKEND.id, 'nim'>));

async function chat(model: string, messages: Array<{ role: string; content: string }>, maxTokens: number, extra: Record<string, unknown> = {}, timeoutMs = 60_000): Promise<{ text: string; tokens: number | null }> {
  const key = process.env.NVIDIA_API_KEY?.trim();
  if (!key) throw new Error('NVIDIA_API_KEY is not set');
  let lastErr = '';
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(API, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, messages, max_tokens: maxTokens, temperature: 0, ...extra }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (res.ok) {
      const d = (await res.json()) as { choices?: Array<{ message?: { content?: string } }>; usage?: { completion_tokens?: number } };
      return { text: (d.choices?.[0]?.message?.content ?? '').trim(), tokens: d.usage?.completion_tokens ?? null };
    }
    lastErr = `${model} answered ${res.status}`;
    if (res.status !== 429 && res.status < 500) break;
    await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
  }
  throw new Error(lastErr);
}

/** The source language and the model that named it: DETECT_MODEL, or DETECT_FALLBACK when it fails or does not answer in time. */
async function detect(text: string): Promise<{ language: Language | null; model: string }> {
  const messages = [
    { role: 'system', content: 'Identify the language of the user text. Reply with its ISO 639-1 code only, lowercase, nothing else.' },
    { role: 'user', content: text.slice(0, 500) },
  ];
  let lastErr: unknown;
  for (const model of DETECT_MODEL === DETECT_FALLBACK ? [DETECT_MODEL] : [DETECT_MODEL, DETECT_FALLBACK]) {
    try {
      // Bolt is asked as it always was; the reasoning models answer in `content` only with thinking off.
      const extra = model.includes('bolt') ? {} : { chat_template_kwargs: { enable_thinking: false } };
      const { text: code } = await chat(model, messages, 8, extra, model === DETECT_FALLBACK ? 60_000 : DETECT_TIMEOUT_MS);
      return { language: findLanguage(code.replace(/[^a-z-]/gi, '')), model };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

export async function translate(input: { text: unknown; target_language: unknown; source_language?: unknown }) {
  const startedAt = Date.now();
  const text = typeof input.text === 'string' ? input.text.trim() : '';
  if (!text) throw new MinerInputError('text is required: the text to translate');
  if (text.length > MAX_CHARS) throw new MinerInputError(`text is longer than ${MAX_CHARS} characters`);
  const target = findLanguage(input.target_language);
  if (!target) throw new MinerInputError(`target_language "${String(input.target_language ?? '')}" is not a language this miner translates (GET /health lists them)`);
  const named = input.source_language !== undefined && input.source_language !== null && String(input.source_language).trim() !== '';
  if (BACKEND.id !== 'nim') return translateOnCloud(cloud(), text, target, named ? input.source_language : null, startedAt);
  const detected = named ? null : await detect(text);
  const source = detected ? detected.language : findLanguage(input.source_language);
  if (!source) throw new MinerInputError(named ? `source_language "${String(input.source_language)}" is not supported` : 'could not tell which language the text is in; name it in source_language');

  const steps = RIVA || source.code === target.code ? plan(source, target) : [{ system: `${source.name} to ${target.name}` }];
  let out = text;
  let tokens = 0;
  if (!RIVA && steps.length === 1) {
    const r = await chat(TRANSLATE_MODEL, translationMessages(source.name, target.name, text), 2048, { chat_template_kwargs: { enable_thinking: false } });
    if (!r.text) throw new Error(`${TRANSLATE_MODEL} returned an empty translation from ${source.name} into ${target.name}`);
    out = r.text;
    tokens += r.tokens ?? 0;
  } else for (const step of steps) {
    const r = await chat(TRANSLATE_MODEL, [{ role: 'system', content: step.system }, { role: 'user', content: out }], 2048);
    if (!r.text) throw new Error(`${TRANSLATE_MODEL} returned an empty translation for ${step.system}`);
    out = r.text;
    tokens += r.tokens ?? 0;
  }
  const pivot = steps.length === 2;
  return {
    answer: steps.length === 0
      ? `The text is already in ${target.name}: ${out}`
      : `Translation from ${source.name} into ${target.name}${pivot ? ' (through English)' : ''}: ${out}`,
    translation: out,
    target_language: target.name,
    source_language: source.name,
    brief: brief(out),
    source_detected: !named,
    pivot_through_english: pivot,
    models: { translate: TRANSLATE_MODEL, ...(detected ? { detect: detected.model } : {}) },
    completion_tokens: tokens,
    latency_ms: Date.now() - startedAt,
    provenance: 'NVIDIA-hosted models (integrate.api.nvidia.com); temperature 0',
    // The node's signal_mapping fields
    signal: steps.length === 0 ? 'unchanged' : 'translated',
    confidence: 1,
    source: detected ? `${detected.model} (language), ${TRANSLATE_MODEL} (translation)` : TRANSLATE_MODEL,
  };
}

/** The same response, from one call to a Tencent Hunyuan or ByteDance Seed model (any pair, no English pivot). */
async function translateOnCloud(b: ChatBackend, text: string, target: Language, namedSource: unknown, startedAt: number) {
  const named = namedSource !== null;
  let source: Language | null;
  if (named) source = findLanguage(namedSource);
  else {
    const { text: code } = await b.chat([
      { role: 'system', content: 'Identify the language of the user text. Reply with its ISO 639-1 code only, lowercase, nothing else.' },
      { role: 'user', content: text.slice(0, 500) },
    ], 8);
    source = findLanguage(code.replace(/[^a-z-]/gi, ''));
  }
  if (!source) throw new MinerInputError(named ? `source_language "${String(namedSource)}" is not supported` : 'could not tell which language the text is in; name it in source_language');
  const same = source.code === target.code;
  let out = text;
  let tokens = 0;
  if (!same) {
    const r = await b.chat(translationMessages(source.name, target.name, text), 2048);
    if (!r.text) throw new Error(`${b.model} returned an empty translation from ${source.name} into ${target.name}`);
    out = r.text;
    tokens = r.tokens ?? 0;
  }
  return {
    answer: same ? `The text is already in ${target.name}: ${out}` : `Translation from ${source.name} into ${target.name}: ${out}`,
    translation: out,
    target_language: target.name,
    source_language: source.name,
    brief: brief(out),
    source_detected: !named,
    pivot_through_english: false,
    models: { translate: b.model, ...(named ? {} : { detect: b.model }) },
    completion_tokens: tokens,
    latency_ms: Date.now() - startedAt,
    provenance: b.provenance,
    signal: same ? 'unchanged' : 'translated',
    confidence: 1,
    source: b.model,
  };
}

export function buildTranslateMiner() {
  const app = Fastify({ logger: true });
  const handle = async (raw: Record<string, unknown>, reply: { status: (n: number) => { send: (b: unknown) => unknown } }) => {
    try {
      return await translate({ text: raw.text, target_language: raw.target_language ?? raw.target ?? raw.to, source_language: raw.source_language ?? raw.source ?? raw.from });
    } catch (err) {
      if (err instanceof MinerInputError) return reply.status(400).send({ answer: `Not translated: ${err.message}.`, error: 'INVALID_INPUT', message: err.message });
      return reply.status(502).send({ answer: 'Not translated: the translation model did not answer.', error: 'MODEL_UNAVAILABLE', message: err instanceof Error ? err.message : String(err) });
    }
  };
  app.get('/translate', async (req, reply) => handle((req.query ?? {}) as Record<string, unknown>, reply));
  app.post('/translate', async (req, reply) => handle((req.body ?? {}) as Record<string, unknown>, reply));
  app.get('/health', async () => (BACKEND.id === 'nim'
    ? { ok: true, models: [TRANSLATE_MODEL, DETECT_MODEL, DETECT_FALLBACK], languages: LANGUAGES.map((l) => l.name) }
    : { ok: true, backend: BACKEND.id, cloud: cloud().cloud, models: [cloud().model], languages: LANGUAGES.map((l) => l.name) }));
  return app;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop()!)) {
  const app = buildTranslateMiner();
  const port = Number(process.env.NVIDIA_MINER_PORT ?? 8796);
  await app.listen({ port, host: process.env.NVIDIA_MINER_HOST ?? '127.0.0.1' });
}
