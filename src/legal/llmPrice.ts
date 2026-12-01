/**
 * What the agent model's writing cost: its tokens times the per-token price
 * OpenRouter publishes for the model (GET openrouter.ai/api/v1/models, kept
 * with custody). Used by the legal pack and the conflict brief so each states
 * its full price, not only the Telegraph part.
 */
import { fetchWithCustody, type Custody } from './custody.js';
import type { LlmUse } from '../shield/commerce/llm.js';

export interface ModelPrice { model: string; promptUsdPerToken: number; completionUsdPerToken: number; custody: Custody }

/** Read the price of one model from the models list. Pure. */
export function readModelPrice(json: unknown, model: string): { prompt: number; completion: number } | null {
  const list = (json as { data?: Array<{ id?: string; pricing?: { prompt?: string; completion?: string } }> })?.data ?? [];
  const m = list.find((x) => x.id === model);
  const p = Number(m?.pricing?.prompt), c = Number(m?.pricing?.completion);
  return m && Number.isFinite(p) && Number.isFinite(c) ? { prompt: p, completion: c } : null;
}

export async function fetchModelPrice(model: string): Promise<ModelPrice | null> {
  const r = await fetchWithCustody('https://openrouter.ai/api/v1/models', { accept: 'application/json' });
  let j: unknown = null;
  try { j = r.text ? JSON.parse(r.text) : null; } catch { j = null; }
  const p = readModelPrice(j, model);
  return p ? { model, promptUsdPerToken: p.prompt, completionUsdPerToken: p.completion, custody: r.custody } : null;
}

/** USD for the tokens a use recorded, or null when tokens or price are unknown. Pure. */
export function llmUsd(use: Pick<LlmUse, 'promptTokens' | 'completionTokens'> | null, price: Pick<ModelPrice, 'promptUsdPerToken' | 'completionUsdPerToken'> | null): number | null {
  if (!use || !price || use.promptTokens === null || use.completionTokens === null) return null;
  return Number((use.promptTokens * price.promptUsdPerToken + use.completionTokens * price.completionUsdPerToken).toFixed(8));
}
