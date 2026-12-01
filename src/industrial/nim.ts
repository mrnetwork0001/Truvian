/**
 * NVIDIA-hosted NIM chat client shared by the three industrial use cases
 * (#26 maintenance, #27 inspection, #28 missions).
 *
 * Base https://integrate.api.nvidia.com/v1, key NVIDIA_API_KEY. Nemotron models
 * take chat_template_kwargs {enable_thinking:false}; every call runs at
 * temperature 0. Calls are spaced (INDUSTRIAL_NIM_RPM, default 30 a minute)
 * because NVIDIA's free hosted endpoints rate-limit per key and the live
 * translation miner may share the key.
 *
 * Every call is counted per model (calls, failures, tokens, latency) and
 * priced at the model's list price where one is published, so a run can
 * report a cost per inspection or per diagnosis. NVIDIA billed us $0: the
 * hosted endpoints are free ("Free inference with leading models",
 * build.nvidia.com); the list price is what the same model costs on a paid
 * endpoint.
 */

export const NIM_BASE = 'https://integrate.api.nvidia.com/v1';

export const MODELS = {
  ultra: 'nvidia/nemotron-3-ultra-550b-a55b',
  superVl: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
  nanoOmni: 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
} as const;

/**
 * USD per 1M tokens (input, output), from OpenRouter's models API
 * (https://openrouter.ai/api/v1/models, read 2026-12-01 18:10 UTC), same
 * model ids. Nano Omni is listed there only as a free variant, so its paid
 * price is unknown (null), not zero.
 */
export const LIST_PRICE: Record<string, { inPerM: number; outPerM: number; source: string } | null> = {
  [MODELS.ultra]: { inPerM: 0.5, outPerM: 2.15, source: 'openrouter.ai/api/v1/models nvidia/nemotron-3-ultra-550b-a55b, read 2026-12-01' },
  [MODELS.superVl]: { inPerM: 0.15, outPerM: 0.47, source: 'openrouter.ai/api/v1/models nvidia/nemotron-3.5-super-vl, read 2026-12-01' },
  [MODELS.nanoOmni]: null,
};

export interface ModelUse { model: string; calls: number; failures: number; promptTokens: number; completionTokens: number; latencyMs: number }
export type NimUsage = Record<string, ModelUse>;

export function usageCostUsd(u: ModelUse): number | null {
  const p = LIST_PRICE[u.model];
  if (!p) return null;
  return (u.promptTokens * p.inPerM + u.completionTokens * p.outPerM) / 1e6;
}

export function callCostUsd(model: string, promptTokens: number, completionTokens: number): number | null {
  const p = LIST_PRICE[model];
  return p ? (promptTokens * p.inPerM + completionTokens * p.outPerM) / 1e6 : null;
}

export type ContentPart = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } };
export interface ChatMessage { role: 'system' | 'user' | 'assistant'; content: string | ContentPart[] }
export interface ChatResult { text: string; ms: number; promptTokens: number; completionTokens: number; model: string }

const RPM = Math.max(1, Number(process.env.INDUSTRIAL_NIM_RPM ?? 30));
let nextSlot = 0;
async function spaced(): Promise<void> {
  const now = Date.now();
  const wait = Math.max(0, nextSlot - now);
  nextSlot = Math.max(now, nextSlot) + Math.ceil(60_000 / RPM);
  if (wait) await new Promise((r) => setTimeout(r, wait));
}

/** One completion; returns the text or throws. Up to 3 attempts on 429/5xx/network errors. */
export async function nimChat(model: string, messages: ChatMessage[], usage: NimUsage, maxTokens = 1200): Promise<ChatResult> {
  const key = process.env.NVIDIA_API_KEY?.trim();
  if (!key) throw new Error('NVIDIA_API_KEY is not set');
  const use = (usage[model] ??= { model, calls: 0, failures: 0, promptTokens: 0, completionTokens: 0, latencyMs: 0 });
  let last = '';
  for (let attempt = 0; attempt < 3; attempt++) {
    await spaced();
    const t0 = Date.now();
    const res = await fetch(`${NIM_BASE}/chat/completions`, {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model, max_tokens: maxTokens, temperature: 0, chat_template_kwargs: { enable_thinking: false }, messages }),
      signal: AbortSignal.timeout(180_000),
    }).catch((err: unknown) => { last = err instanceof Error ? err.message : String(err); return null; });
    if (res && res.ok) {
      const j = (await res.json()) as { choices?: Array<{ message?: { content?: string | null } }>; usage?: { prompt_tokens?: number; completion_tokens?: number } };
      const ms = Date.now() - t0;
      const pt = j.usage?.prompt_tokens ?? 0, ct = j.usage?.completion_tokens ?? 0;
      use.calls += 1; use.promptTokens += pt; use.completionTokens += ct; use.latencyMs += ms;
      // Some NIM chat templates leak closing markers after the answer
      const text = String(j.choices?.[0]?.message?.content ?? '').replace(/<\|close\|>[\s\S]*$/, '').trim();
      if (!text) { use.failures += 1; throw new Error(`${model} returned an empty answer`); }
      return { text, ms, promptTokens: pt, completionTokens: ct, model };
    }
    if (res) last = `HTTP ${res.status} ${(await res.text().catch(() => '')).slice(0, 200)}`;
    if (res && res.status !== 429 && res.status < 500) break;
    await new Promise((r) => setTimeout(r, 4000 * (attempt + 1)));
  }
  use.failures += 1;
  throw new Error(`${model}: ${last}`);
}

/** Rounded summary of a run's model use, with the list-price cost where known. */
export function usageSummary(usage: NimUsage) {
  return Object.values(usage).map((u) => {
    const c = usageCostUsd(u);
    return { ...u, listPriceUsd: c === null ? null : Math.round(c * 1e6) / 1e6, listPriceSource: LIST_PRICE[u.model]?.source ?? 'no published per-token price found', billedUsd: 0 };
  });
}
