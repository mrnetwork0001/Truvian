/**
 * General research answers for questions outside Queensland gold and mining
 * geology. Telegraph's node validates a RESEARCH_QUERY_GENERAL miner with
 * general questions, and a caller asking one deserves an answer rather than a
 * refusal. These come from NVIDIA Nemotron's own knowledge (NVIDIA's hosted
 * API, temperature 0, thinking off) and say so: no sources are claimed. The
 * sourced, structured answers (GSQ company reports) stay for Queensland
 * workings. If the model does not answer, the caller gets the plain
 * out-of-scope reply instead of a guess.
 *
 * A question that quotes a paper or release by title is answered from that
 * work's Crossref record (authors, year, venue, abstract where deposited), with
 * the DOI as the source, rather than from the model's memory.
 */
import type { ResearchAnswer } from './research.js';

const API = 'https://integrate.api.nvidia.com/v1/chat/completions';
export const GENERAL_MODEL = process.env.QLD_GEO_GENERAL_MODEL?.trim() || 'nvidia/nemotron-3.5-super-vl-120b-a12b';
export const GENERAL_NOTE = "(NVIDIA Nemotron's own knowledge; no sources.)";
const CROSSREF = 'https://api.crossref.org/works';

/** Questions that ask for a synthesis, evaluation or comparison get a fuller answer. */
export const DEEP_RE = /\b(comprehensive|synthes[ie]s|evaluat\w*|compar\w*|contrast|analy[sz]\w*|architectur\w*|differences|in detail|review|assess\w*|trade-?offs?|implications)\b/i;

function system(deep: boolean): string {
  return [
    'You answer research questions accurately.',
    'Lead with the direct answer in the first sentence, with the key names, numbers and dates.',
    deep
      ? 'Then cover the main mechanisms, figures, trade-offs and open questions in two to four short paragraphs of plain prose, 220 to 380 words in all.'
      : 'Then give two to four sentences of the most relevant supporting facts, at most 130 words in all.',
    'No lists, headings or markdown.',
    'When a source record is supplied, answer from it and count from it exactly; do not add facts it does not hold about that work.',
    'If the answer is uncertain, disputed or may have changed recently, say so plainly. Never invent figures, sources or quotations.',
  ].join(' ');
}

interface Work { doi: string; record: string }

const normTitle = (t: string) => t.toLowerCase().replace(/<[^>]+>/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** The Crossref record for a title quoted in the question, when one matches that title exactly. */
export async function quotedWork(question: string): Promise<Work | null> {
  const quoted = /["\u201c]([^"\u201d]{15,300})["\u201d]/.exec(question)?.[1]?.trim();
  if (!quoted) return null;
  const want = normTitle(quoted);
  try {
    const res = await fetch(`${CROSSREF}?${new URLSearchParams({ 'query.bibliographic': quoted, rows: '5', select: 'DOI,title,author,issued,container-title,publisher,type,abstract' })}`, {
      headers: { 'User-Agent': 'truvian-research-miner/1.0' }, signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return null;
    const items = ((await res.json()) as { message?: { items?: Array<Record<string, any>> } }).message?.items ?? [];
    const w = items.find((i) => normTitle(String(i.title?.[0] ?? '')) === want);
    if (!w) return null;
    const authors = (w.author ?? []).map((a: Record<string, string>) => (a.family ? `${a.family}${a.given ? `, ${a.given}` : ''}` : a.name ?? '')).filter(Boolean);
    const year = w.issued?.['date-parts']?.[0]?.[0];
    const abstract = String(w.abstract ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const record = [
      `Title: ${String(w.title[0]).replace(/\s+/g, ' ')}`,
      `Author entries (${authors.length}): ${authors.join('; ')}`,
      year ? `Year: ${year}` : '',
      w['container-title']?.[0] ? `Published in: ${w['container-title'][0]}${w.publisher ? ` (${w.publisher})` : ''}` : '',
      `DOI: ${w.DOI}`,
      abstract ? `Abstract: ${abstract.slice(0, 2500)}` : 'Abstract: not deposited with Crossref.',
    ].filter(Boolean).join('\n');
    return { doi: String(w.DOI), record };
  } catch { return null; }
}

export async function generalAnswer(question: string): Promise<ResearchAnswer | null> {
  const key = process.env.NVIDIA_API_KEY?.trim();
  if (!key) return null;
  const work = await quotedWork(question);
  const deep = DEEP_RE.test(question);
  const user = work ? `Source record (Crossref):\n${work.record}\n\nQuestion: ${question}` : question;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(API, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: GENERAL_MODEL,
          messages: [{ role: 'system', content: system(deep) }, { role: 'user', content: user }],
          max_tokens: deep ? 1400 : 600, temperature: 0, chat_template_kwargs: { enable_thinking: false },
        }),
        signal: AbortSignal.timeout(45_000),
      });
      if (!res.ok) { if (res.status !== 429 && res.status < 500) return null; continue; }
      const d = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
      const text = (d.choices?.[0]?.message?.content ?? '').replace(/\s+/g, ' ').replace(/[*#`]/g, '').trim();
      if (text.length < 20) return null;
      const first = (text.match(/^.*?[.!?](\s|$)/)?.[0] ?? text).trim();
      const label = work ? `(From the Crossref record for doi:${work.doi}, summarised by NVIDIA Nemotron.)` : GENERAL_NOTE;
      const sources = work ? [`https://doi.org/${work.doi}`] : [];
      return {
        answer: `${text} ${label}`,
        brief: first.length <= 80 ? first : `${first.slice(0, 77).replace(/\s+\S*$/, '')}...`,
        sources,
        source_count: sources.length,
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
