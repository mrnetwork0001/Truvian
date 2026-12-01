/**
 * The writer of the buyer brief: Alibaba Qwen through OpenRouter, pinned to
 * Alibaba's own endpoint (no fallback), with Tencent Hunyuan (hy4, pinned to
 * Tencent) as the second choice. Both use the OpenRouter key already set for
 * Hunyuan (HUNYUAN_API_KEY with an openrouter.ai HUNYUAN_BASE_URL).
 *
 *   TRADE_LLM_MODEL     default qwen/qwen3.7-plus (OpenRouter lists only Alibaba as its provider)
 *   TRADE_LLM_PROVIDER  default Alibaba
 *
 * The model writes; it never decides. Every number it may use is handed to it,
 * and the brief is checked afterwards: a number in the brief that is not one of
 * the facts is reported (see numbersNotInFacts in rules.ts).
 */
import { chat, llmConfig, type LlmUse } from '../shield/commerce/llm.js';

export interface BriefWriter {
  model: string;
  provider: string;
  via: string;
}

const QWEN_MODEL = process.env.TRADE_LLM_MODEL?.trim() || 'qwen/qwen3.7-plus';
const QWEN_PROVIDER = process.env.TRADE_LLM_PROVIDER?.trim() || 'Alibaba';

/** One OpenRouter completion with the provider pinned and reasoning off. Throws on failure. */
async function openrouterChat(model: string, provider: string, system: string, user: string, maxTokens: number): Promise<{ text: string; use: LlmUse }> {
  const key = process.env.HUNYUAN_API_KEY?.trim();
  const base = process.env.HUNYUAN_BASE_URL?.trim();
  if (!key || !base || !/openrouter\.ai/i.test(base)) throw new Error('no OpenRouter key configured (HUNYUAN_API_KEY with an openrouter.ai HUNYUAN_BASE_URL)');
  const t0 = Date.now();
  const res = await fetch(`${base.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model, max_tokens: maxTokens, temperature: 0,
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      provider: { order: [provider], allow_fallbacks: false },
      reasoning: { enabled: false },
    }),
    signal: AbortSignal.timeout(120_000),
  });
  const json: any = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${model} via ${provider}: HTTP ${res.status} ${JSON.stringify(json).slice(0, 200)}`);
  const text = String(json?.choices?.[0]?.message?.content ?? '');
  if (!text.trim()) throw new Error(`${model} via ${provider} returned an empty answer`);
  return {
    text,
    use: {
      provider: 'openai-compatible', model, calls: 1,
      promptTokens: json?.usage?.prompt_tokens ?? null, completionTokens: json?.usage?.completion_tokens ?? null, totalTokens: json?.usage?.total_tokens ?? null,
      latencyMs: Date.now() - t0, via: 'openrouter', ...(typeof json?.provider === 'string' ? { servedBy: json.provider } : {}),
    },
  };
}

/** Qwen first, Hunyuan second. Returns null (with the reasons) when neither answers. Never throws. */
export async function writeText(system: string, user: string, maxTokens = 1400): Promise<{ text: string; use: LlmUse; writer: BriefWriter } | { text: null; errors: string[] }> {
  const errors: string[] = [];
  try {
    const r = await openrouterChat(QWEN_MODEL, QWEN_PROVIDER, system, user, maxTokens);
    return { ...r, writer: { model: QWEN_MODEL, provider: r.use.servedBy ?? QWEN_PROVIDER, via: 'openrouter' } };
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err));
  }
  try {
    const c = llmConfig();
    const r = await chat(system, user, undefined, maxTokens);
    return { ...r, writer: { model: c?.model ?? 'unknown', provider: r.use.servedBy ?? c?.pinProvider ?? c?.provider ?? 'unknown', via: c?.pinProvider ? 'openrouter' : 'direct' } };
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err));
  }
  return { text: null, errors };
}
