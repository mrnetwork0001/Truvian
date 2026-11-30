/**
 * The systems the benchmark compares, and one call to each. Every system gets
 * the same English sentence and target language at temperature 0, with
 * reasoning off where the model has it (the task is translation, and hidden
 * reasoning tokens are billed and waited for).
 *
 *   NVIDIA-hosted (integrate.api.nvidia.com, NVIDIA_API_KEY)
 *     riva-4b         nvidia/riva-translate-4b-instruct-v2 (our miner 6234's model;
 *                     system message = lowercase pair, as the miner sends it)
 *     nemotron-30b    nvidia/nemotron-3.5-lightning-30b-a3b (3B active)
 *     nemotron-120b   nvidia/nemotron-3.5-super-vl-120b-a12b (12B active)
 *     nemotron-550b   nvidia/nemotron-3-ultra-550b-a55b (55B active)
 *   Tencent Hunyuan (OpenRouter, pinned to the Tencent provider, no fallback; HUNYUAN_API_KEY)
 *     hy4             tencent/hy4 (general model)
 *     hy-mt2-7b       tencent/hy-mt2-7b (Hunyuan's translation specialist)
 *   ByteDance Seed (BytePlus ModelArk, ARK_API_KEY)
 *     seed-2.0-lite   seed-2-0-lite-260428
 *
 * Prices are per million tokens, USD, as published on the date given; null
 * when no price is published for the endpoint we called (see PRICES_NOTE).
 */

export type Target = 'de' | 'es' | 'zh' | 'ja';
export const TARGET_NAME: Record<Target, string> = { de: 'German', es: 'Spanish', zh: 'Simplified Chinese', ja: 'Japanese' };
const RIVA_CODE: Record<Target, string> = { de: 'de', es: 'es', zh: 'zh-cn', ja: 'ja' };

export interface Price {
  inUsdPerM: number;
  outUsdPerM: number;
  /** Where the price is published, and what it is the price of */
  source: string;
  /** True when it is the price we were billed; false when it is another endpoint's list price for the same model */
  billed: boolean;
}

export interface SystemDef {
  id: string;
  cloud: 'NVIDIA' | 'Tencent' | 'ByteDance';
  model: string;
  size: string;
  /** Telegraph miner backend that can serve it, when there is one */
  price: Price | null;
  call: (text: string, target: Target) => Promise<CallResult>;
}

export interface CallResult {
  text: string;
  promptTokens: number | null;
  completionTokens: number | null;
  /** USD the endpoint reported it billed for the call (OpenRouter reports usage.cost) */
  billedUsd: number | null;
  servedBy: string | null;
  latencyMs: number;
  attempts: number;
}

const OR_MODELS = 'https://openrouter.ai/api/v1/models (read 2026-11-30)';
export const PRICES_NOTE = [
  'NVIDIA: build.nvidia.com hosts these NIM endpoints as "Free inference with leading models" for prototyping, with no per-token price (read 2026-11-30); our NVIDIA calls cost nothing. For the cost columns, NVIDIA models use the OpenRouter list price for the same model id where OpenRouter lists one; Riva Translate 4B is not listed anywhere we found, so its price is unknown (self-hosted NIM cost is GPU time, not tokens).',
  'Tencent: OpenRouter reports the billed cost of every call (usage.cost); those are the figures used, pinned to the Tencent provider.',
  'ByteDance: the BytePlus ModelArk pricing page did not render a price table for seed-2-0-lite when read on 2026-11-30, so the OpenRouter list price for bytedance-seed/seed-2.0-lite is used as a stand-in; our calls went to ModelArk, whose bill is not reported per call.',
];

const nimPrice = (inP: number, outP: number, id: string): Price => ({ inUsdPerM: inP, outUsdPerM: outP, source: `OpenRouter list price for ${id}, ${OR_MODELS}`, billed: false });

async function postJson(url: string, key: string, body: unknown, timeoutMs = 120_000) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const json = (await res.json().catch(() => ({}))) as any;
  return { res, json };
}

/**
 * NVIDIA's hosted API rate-limits per key, and the live miner 6234 uses the
 * same key, so NIM calls are spaced to ECON_NIM_RPM per minute (default 30)
 * across every NIM system, leaving the miner headroom. Latency is timed from
 * the moment a call is sent, not while it waits for its slot.
 */
const NIM_RPM = Number(process.env.ECON_NIM_RPM) > 0 ? Number(process.env.ECON_NIM_RPM) : 30;
let nimNext = 0;
async function nimSlot() {
  const now = Date.now();
  const at = Math.max(now, nimNext);
  nimNext = at + 60_000 / NIM_RPM;
  if (at > now) await new Promise((r) => setTimeout(r, at - now));
}

/** One chat completion with up to 4 attempts on 429/5xx/network errors. Throws with the last error. */
async function completion(url: string, keyName: string, body: Record<string, unknown>): Promise<CallResult> {
  const key = process.env[keyName]?.trim();
  if (!key) throw new Error(`${keyName} is not set`);
  const nim = url.startsWith('https://integrate.api.nvidia.com');
  if (nim) await nimSlot();
  const t0 = Date.now();
  let last = '';
  for (let attempt = 1; attempt <= 4; attempt++) {
    if (nim && attempt > 1) await nimSlot();
    try {
      const { res, json } = await postJson(url, key, body);
      if (res.ok) {
        const text = String(json?.choices?.[0]?.message?.content ?? '').trim();
        const cost = Number(json?.usage?.cost);
        return {
          text,
          promptTokens: typeof json?.usage?.prompt_tokens === 'number' ? json.usage.prompt_tokens : null,
          completionTokens: typeof json?.usage?.completion_tokens === 'number' ? json.usage.completion_tokens : null,
          billedUsd: Number.isFinite(cost) ? cost : null,
          servedBy: typeof json?.provider === 'string' ? json.provider : null,
          latencyMs: Date.now() - t0,
          attempts: attempt,
        };
      }
      last = `HTTP ${res.status} ${JSON.stringify(json?.error ?? json?.detail ?? json).slice(0, 200)}`;
      if (res.status !== 429 && res.status < 500) break;
    } catch (err) {
      last = err instanceof Error ? err.message : String(err);
    }
    await new Promise((r) => setTimeout(r, 2000 * attempt));
  }
  throw new Error(last);
}

const instruction = (text: string, target: Target) =>
  `Translate the following English text into ${TARGET_NAME[target]}. Reply with the translation only, nothing else.\n\n${text}`;

const NIM = 'https://integrate.api.nvidia.com/v1/chat/completions';
const nimGeneral = (model: string) => (text: string, target: Target) =>
  completion(NIM, 'NVIDIA_API_KEY', { model, max_tokens: 1024, temperature: 0, chat_template_kwargs: { enable_thinking: false }, messages: [{ role: 'user', content: instruction(text, target) }] });

const OPENROUTER = 'https://openrouter.ai/api/v1/chat/completions';
const tencent = (model: string) => (text: string, target: Target) =>
  completion(OPENROUTER, 'HUNYUAN_API_KEY', {
    model, max_tokens: 1024, temperature: 0, reasoning: { enabled: false },
    provider: { order: ['Tencent'], allow_fallbacks: false },
    messages: [{ role: 'user', content: instruction(text, target) }],
  });

const ARK = (process.env.ARK_BASE_URL ?? 'https://ark.ap-southeast.bytepluses.com/api/v3').replace(/\/+$/, '');

export const SYSTEMS: SystemDef[] = [
  {
    id: 'riva-4b', cloud: 'NVIDIA', model: 'nvidia/riva-translate-4b-instruct-v2', size: '4B, translation specialist', price: null,
    call: (text, target) => completion(NIM, 'NVIDIA_API_KEY', { model: 'nvidia/riva-translate-4b-instruct-v2', max_tokens: 1024, temperature: 0, messages: [{ role: 'system', content: `en-${RIVA_CODE[target]}` }, { role: 'user', content: text }] }),
  },
  { id: 'nemotron-30b', cloud: 'NVIDIA', model: 'nvidia/nemotron-3.5-lightning-30b-a3b', size: '30B (3B active)', price: nimPrice(0.07, 0.2, 'nvidia/nemotron-3.5-lightning'), call: nimGeneral('nvidia/nemotron-3.5-lightning-30b-a3b') },
  { id: 'nemotron-120b', cloud: 'NVIDIA', model: 'nvidia/nemotron-3.5-super-vl-120b-a12b', size: '120B (12B active)', price: nimPrice(0.15, 0.45, 'nvidia/nemotron-3.5-super-vl'), call: nimGeneral('nvidia/nemotron-3.5-super-vl-120b-a12b') },
  { id: 'nemotron-550b', cloud: 'NVIDIA', model: 'nvidia/nemotron-3-ultra-550b-a55b', size: '550B (55B active)', price: nimPrice(0.5, 2.15, 'nvidia/nemotron-3-ultra-550b-a55b'), call: nimGeneral('nvidia/nemotron-3-ultra-550b-a55b') },
  { id: 'hy4', cloud: 'Tencent', model: 'tencent/hy4', size: 'general (size not published)', price: { inUsdPerM: 0.417, outUsdPerM: 1.2505, source: `OpenRouter list price for tencent/hy4, ${OR_MODELS}; per-call billed cost from usage.cost`, billed: true }, call: tencent('tencent/hy4') },
  { id: 'hy-mt2-7b', cloud: 'Tencent', model: 'tencent/hy-mt2-7b', size: '7B, translation specialist', price: { inUsdPerM: 0.074, outUsdPerM: 0.295, source: `OpenRouter list price for tencent/hy-mt2-7b, ${OR_MODELS}; per-call billed cost from usage.cost`, billed: true }, call: tencent('tencent/hy-mt2-7b') },
  {
    id: 'seed-2.0-lite', cloud: 'ByteDance', model: 'seed-2-0-lite-260428', size: 'general (size not published)',
    price: { inUsdPerM: 0.25, outUsdPerM: 2.0, source: `OpenRouter list price for bytedance-seed/seed-2.0-lite (prompts under 128K tokens), ${OR_MODELS}; stand-in for ModelArk`, billed: false },
    call: (text, target) => completion(`${ARK}/chat/completions`, 'ARK_API_KEY', { model: 'seed-2-0-lite-260428', max_tokens: 1024, temperature: 0, thinking: { type: 'disabled' }, messages: [{ role: 'user', content: instruction(text, target) }] }),
  },
];

/** USD for one call: what the endpoint billed when it says, else tokens x the list price, else null. */
export function callCostUsd(sys: Pick<SystemDef, 'price'>, r: Pick<CallResult, 'billedUsd' | 'promptTokens' | 'completionTokens'>): number | null {
  if (r.billedUsd !== null) return r.billedUsd;
  if (!sys.price || r.promptTokens === null || r.completionTokens === null) return null;
  return (r.promptTokens * sys.price.inUsdPerM + r.completionTokens * sys.price.outUsdPerM) / 1e6;
}
