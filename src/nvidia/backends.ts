/**
 * Which cloud the translation miner runs on, chosen by TRANSLATE_BACKEND.
 *
 *   (unset) or nim   NVIDIA-hosted Riva Translate 4B + Nemotron 3.5 Bolt, exactly
 *                    as miner 6234 has run since 30 Nov (translateMiner.ts)
 *   hunyuan          Tencent Hunyuan through an OpenAI-compatible endpoint:
 *                    HUNYUAN_API_KEY, HUNYUAN_BASE_URL (OpenRouter or Tencent Cloud),
 *                    TRANSLATE_HUNYUAN_MODEL (default tencent/hy-mt2-7b, Hunyuan's
 *                    translation model). On OpenRouter every request is pinned to
 *                    the Tencent provider with no fallback.
 *   seed             ByteDance Seed on BytePlus ModelArk: ARK_API_KEY, ARK_BASE_URL
 *                    (default ap-southeast), TRANSLATE_SEED_MODEL (default
 *                    seed-2-0-lite-260428), thinking disabled.
 *
 * The non-NIM backends translate any pair in one call (no English pivot) and
 * name the source language with the same model when the request does not.
 * Model choices are the ones measured in nvidia/econ (src/econ/run-bench.ts).
 */

export type BackendId = 'nim' | 'hunyuan' | 'seed';

export interface ChatBackend {
  id: Exclude<BackendId, 'nim'>;
  cloud: string;
  model: string;
  provenance: string;
  chat: (messages: Array<{ role: string; content: string }>, maxTokens: number) => Promise<{ text: string; tokens: number | null }>;
}

export function selectBackend(raw: string | undefined): { id: BackendId } {
  const v = (raw ?? '').trim().toLowerCase();
  if (v === '' || v === 'nim' || v === 'nvidia') return { id: 'nim' };
  if (v === 'hunyuan' || v === 'tencent') return { id: 'hunyuan' };
  if (v === 'seed' || v === 'bytedance' || v === 'modelark') return { id: 'seed' };
  throw new Error(`TRANSLATE_BACKEND "${raw}" is not one of nim, hunyuan, seed`);
}

async function openAiChat(url: string, key: string, body: Record<string, unknown>): Promise<{ text: string; tokens: number | null }> {
  let lastErr = '';
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(60_000),
    });
    if (res.ok) {
      const d = (await res.json()) as { choices?: Array<{ message?: { content?: string } }>; usage?: { completion_tokens?: number } };
      return { text: (d.choices?.[0]?.message?.content ?? '').trim(), tokens: d.usage?.completion_tokens ?? null };
    }
    lastErr = `${String(body.model)} answered ${res.status}`;
    if (res.status !== 429 && res.status < 500) break;
    await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
  }
  throw new Error(lastErr);
}

/** The chat backend for hunyuan or seed, from the environment. Throws when its variables are missing. */
export function chatBackend(id: Exclude<BackendId, 'nim'>): ChatBackend {
  if (id === 'hunyuan') {
    const key = process.env.HUNYUAN_API_KEY?.trim(), base = process.env.HUNYUAN_BASE_URL?.trim();
    if (!key || !base) throw new Error('TRANSLATE_BACKEND=hunyuan needs HUNYUAN_API_KEY and HUNYUAN_BASE_URL');
    const model = process.env.TRANSLATE_HUNYUAN_MODEL?.trim() || 'tencent/hy-mt2-7b';
    const openrouter = /openrouter\.ai/i.test(base);
    return {
      id, cloud: 'Tencent', model,
      provenance: `Tencent Hunyuan ${model}${openrouter ? ' via OpenRouter, pinned to the Tencent provider' : ''}; temperature 0`,
      chat: (messages, maxTokens) => openAiChat(`${base.replace(/\/+$/, '')}/chat/completions`, key, {
        model, messages, max_tokens: maxTokens, temperature: 0,
        ...(openrouter ? { provider: { order: ['Tencent'], allow_fallbacks: false }, reasoning: { enabled: false } } : {}),
      }),
    };
  }
  const key = process.env.ARK_API_KEY?.trim();
  if (!key) throw new Error('TRANSLATE_BACKEND=seed needs ARK_API_KEY');
  const base = (process.env.ARK_BASE_URL ?? 'https://ark.ap-southeast.bytepluses.com/api/v3').replace(/\/+$/, '');
  const model = process.env.TRANSLATE_SEED_MODEL?.trim() || 'seed-2-0-lite-260428';
  return {
    id, cloud: 'ByteDance', model,
    provenance: `ByteDance Seed ${model} on BytePlus ModelArk; temperature 0, thinking disabled`,
    chat: (messages, maxTokens) => openAiChat(`${base}/chat/completions`, key, { model, messages, max_tokens: maxTokens, temperature: 0, thinking: { type: 'disabled' } }),
  };
}

/** The translation prompt the non-NIM backends take (the same instruction the benchmark used). */
export function translationMessages(sourceName: string, targetName: string, text: string) {
  return [{ role: 'user', content: `Translate the following ${sourceName} text into ${targetName}. Reply with the translation only, nothing else.\n\n${text}` }];
}
