/**
 * The #24 investigator model on NVIDIA's hosted API (build.nvidia.com,
 * integrate.api.nvidia.com/v1): Nemotron 3.5 Super VL 120B by default,
 * reasoning off (chat_template_kwargs.enable_thinking false), temperature 0.
 * Every call is counted for the run record. The only network code under src/gpu
 * besides the Telegraph asks and the CAISO download in the run script.
 */
export const GPU_NIM_URL = 'https://integrate.api.nvidia.com/v1/chat/completions';
export const GPU_NIM_MODEL = process.env.GPU_NIM_MODEL?.trim() || 'nvidia/nemotron-3.5-super-vl-120b-a12b';

export interface NimUse { model: string; calls: number; failures: number; promptTokens: number; completionTokens: number; latencyMs: number }
export const newNimUse = (): NimUse => ({ model: GPU_NIM_MODEL, calls: 0, failures: 0, promptTokens: 0, completionTokens: 0, latencyMs: 0 });

/** One completion; returns the text or throws. Retries once on 429/5xx or a network error. */
export async function nimChat(system: string, user: string, use: NimUse, maxTokens = 900): Promise<{ text: string; ms: number }> {
  const key = process.env.NVIDIA_API_KEY?.trim();
  if (!key) throw new Error('NVIDIA_API_KEY is not set');
  const t0 = Date.now();
  let last = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(GPU_NIM_URL, {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model: GPU_NIM_MODEL, max_tokens: maxTokens, temperature: 0, chat_template_kwargs: { enable_thinking: false }, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
      signal: AbortSignal.timeout(120_000),
    }).catch((err: unknown) => { last = err instanceof Error ? err.message : String(err); return null; });
    if (res && res.ok) {
      const j = (await res.json()) as { choices?: Array<{ message?: { content?: string | null } }>; usage?: { prompt_tokens?: number; completion_tokens?: number } };
      use.calls += 1;
      use.promptTokens += j.usage?.prompt_tokens ?? 0;
      use.completionTokens += j.usage?.completion_tokens ?? 0;
      const ms = Date.now() - t0;
      use.latencyMs += ms;
      const text = String(j.choices?.[0]?.message?.content ?? '');
      if (!text.trim()) { use.failures += 1; throw new Error(`${GPU_NIM_MODEL} returned an empty answer`); }
      return { text, ms };
    }
    if (res) last = `HTTP ${res.status} ${(await res.text().catch(() => '')).slice(0, 200)}`;
    if (res && res.status !== 429 && res.status < 500) break;
    await new Promise((r) => setTimeout(r, 4000));
  }
  use.failures += 1;
  throw new Error(`${GPU_NIM_MODEL}: ${last}`);
}
