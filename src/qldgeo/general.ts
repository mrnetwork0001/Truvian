/**
 * General research answers for questions outside Queensland gold and mining
 * geology. Telegraph's node validates a RESEARCH_QUERY_GENERAL miner with
 * general questions, and a caller asking one deserves an answer rather than a
 * refusal. These come from NVIDIA Nemotron's own knowledge (NVIDIA's hosted
 * API, temperature 0, thinking off) and say so: no sources are claimed. The
 * sourced, structured answers (GSQ company reports) stay for Queensland
 * workings. If the model does not answer, the caller gets the plain
 * out-of-scope reply instead of a guess.
 */
import type { ResearchAnswer } from './research.js';

const API = 'https://integrate.api.nvidia.com/v1/chat/completions';
export const GENERAL_MODEL = process.env.QLD_GEO_GENERAL_MODEL?.trim() || 'nvidia/nemotron-3.5-super-vl-120b-a12b';
export const GENERAL_NOTE = "Answered from NVIDIA Nemotron's own knowledge, without sources; this miner's sourced answers cover Queensland gold workings and mining geology.";

const SYSTEM = [
  'You answer research questions accurately and concisely.',
  'Lead with the direct answer in the first sentence, with the key names, numbers and dates.',
  'Then give two to four sentences of the most relevant supporting facts.',
  'Plain prose, no lists, no headings, no markdown, at most 120 words.',
  'If the answer is uncertain, disputed or may have changed recently, say so plainly. Never invent figures, sources or quotations.',
].join(' ');

export async function generalAnswer(question: string): Promise<ResearchAnswer | null> {
  const key = process.env.NVIDIA_API_KEY?.trim();
  if (!key) return null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(API, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: GENERAL_MODEL,
          messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: question }],
          max_tokens: 400, temperature: 0, chat_template_kwargs: { enable_thinking: false },
        }),
        signal: AbortSignal.timeout(45_000),
      });
      if (!res.ok) { if (res.status !== 429 && res.status < 500) return null; continue; }
      const d = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
      const text = (d.choices?.[0]?.message?.content ?? '').replace(/\s+/g, ' ').replace(/[*#`]/g, '').trim();
      if (text.length < 20) return null;
      const first = (text.match(/^.*?[.!?](\s|$)/)?.[0] ?? text).trim();
      return {
        answer: `${text} (${GENERAL_NOTE})`,
        brief: first.length <= 80 ? first : `${first.slice(0, 77).replace(/\s+\S*$/, '')}...`,
        sources: [],
        source_count: 0,
        question,
        in_scope: false,
        answered_by: GENERAL_MODEL,
        company_reports_found: 0,
        company_reports_naming_working: 0,
        exploration: [],
      };
    } catch { /* timeout or network: one retry, then the out-of-scope reply */ }
  }
  return null;
}
