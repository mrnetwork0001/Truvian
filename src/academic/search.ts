/**
 * Scholarly search that keeps the constraints the request states.
 *
 * "Find randomised trials of semaglutide in type 2 diabetes from the last two
 * years" becomes a PubMed search for the topic, restricted to the publication
 * types and the date window asked for, not a keyword search that happens to
 * mention them. The request is read for:
 *   - a date window: "last two years", "past year", "since 2020",
 *     "2019-2023", "between 2018 and 2022", "published in 2024";
 *   - study designs: randomised controlled trials, clinical trials,
 *     systematic reviews, meta-analyses, reviews;
 *   - peer review: journal articles only (no preprints) unless preprints are
 *     asked for.
 *
 * Sources: PubMed (NCBI E-utilities) for biomedical and life-science
 * requests, the ones with a study design or medical vocabulary; OpenAlex
 * for every other field (engineering, physics, chemistry, computing,
 * economics...). Each falls back to the other when it finds nothing. OpenAlex
 * also gives the citation counts of PubMed results, by DOI.
 */

const UA = 'truvian-academic/1.0 (+https://truvian.xyz)';
const EUTILS = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils';
const OPENALEX = 'https://api.openalex.org/works';
const MAX_PAPERS = 8;
/** Candidates read from the source before they are re-ranked by title (see rankByTitle). */
const CANDIDATES = 30;

export class SearchInputError extends Error {}
export class SearchUpstreamError extends Error {}

export type Design = 'randomized controlled trial' | 'clinical trial' | 'systematic review' | 'meta-analysis' | 'review';
export interface Plan {
  topic: string;
  from: string | null; // YYYY-MM-DD
  to: string | null;
  designs: Design[];
  peerReviewedOnly: boolean;
  preprints: boolean;
  biomedical: boolean;
}

const NUM: Record<string, number> = { one: 1, a: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twenty: 20 };
const iso = (d: Date) => d.toISOString().slice(0, 10);

const MEDICAL = /\b(patient|clinic|trial|disease|therap|treatment|drug|dose|dosing|cancer|tumou?r|oncolog|diabet|cardi|heart|vaccin|infect|virus|viral|covid|sars|hiv|alzheimer|dementia|depress|mental|psychiatr|surg|hospital|mortality|pharma|medic|health|nurs|gene|genetic|genom|protein|crispr|antibod|immun|neuro|p(a)?ediatric|pregnan|obes|insulin|glp-?1|semaglutide|tirzepatide|statin|antibiotic|antimicrob|epidemiolog|biomarker|mrna|stroke|asthma|kidney|renal|liver|hepat|sepsis|blood|hypertens|symptom|syndrome|placebo|cohort|in vivo|mice|mouse|rat model|microbio|bacteri)/i;

const FILLER = new Set(['find', 'search', 'searching', 'look', 'locate', 'list', 'show', 'give', 'get', 'me', 'us', 'please', 'for', 'on', 'about', 'regarding', 'of', 'the', 'a', 'an', 'any', 'some', 'recent', 'recently', 'latest', 'new', 'papers', 'paper', 'articles', 'article', 'studies', 'study', 'publications', 'publication', 'literature', 'research', 'scholarly', 'academic', 'journal', 'journals', 'peer', 'reviewed', 'peer-reviewed', 'published', 'publishing', 'in', 'from', 'during', 'within', 'that', 'which', 'with', 'what', 'are', 'is', 'there', 'and', 'or', 'to', 'by', 'summarise', 'summarize', 'their', 'reported', 'experimental', 'evidence', 'compare', 'comparing', 'compared', 'comparison', 'versus', 'vs', 'vs.']);

/** Reads the request's constraints and leaves the topic. `now` is injectable for tests. */
export function planQuery(raw: string, now = new Date()): Plan {
  let q = ` ${raw.replace(/\s+/g, ' ').trim()} `;
  if (q.trim().length < 3) throw new SearchInputError('the query is empty or too short');
  let from: string | null = null;
  let to: string | null = null;
  const year = now.getUTCFullYear();

  const cut = (re: RegExp) => { q = q.replace(re, ' '); };
  let m: RegExpExecArray | null;
  if ((m = /\b(?:in |over |during |within )?(?:the )?(?:last|past|previous)\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten|twenty)\s+years?\b/i.exec(q))) {
    const n = /^\d+$/.test(m[1]!) ? Number(m[1]) : NUM[m[1]!.toLowerCase()]!;
    const d = new Date(now); d.setUTCFullYear(year - n); from = iso(d); to = iso(now); cut(new RegExp(m[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'));
  } else if ((m = /\b(?:in |over |during |within )?(?:the )?(?:last|past)\s+(?:12 months|year)\b/i.exec(q))) {
    const d = new Date(now); d.setUTCFullYear(year - 1); from = iso(d); to = iso(now); cut(new RegExp(m[0], 'i'));
  } else if ((m = /\bbetween\s+(19\d\d|20\d\d)\s+and\s+(19\d\d|20\d\d)\b/i.exec(q)) || (m = /\b(?:from\s+)?(19\d\d|20\d\d)\s*(?:-|–|to|through|until)\s*(19\d\d|20\d\d)\b/i.exec(q))) {
    const [a, b] = [Number(m[1]), Number(m[2])].sort((x, y) => x - y);
    from = `${a}-01-01`; to = `${b}-12-31`; cut(new RegExp(m[0], 'i'));
  } else if ((m = /\b(?:since|after|from)\s+(19\d\d|20\d\d)\b/i.exec(q))) {
    from = `${m[1]}-01-01`; to = iso(now); cut(new RegExp(m[0], 'i'));
  } else if ((m = /\b(?:published |appeared )?(?:in|during)\s+(19\d\d|20\d\d)\b/i.exec(q))) {
    from = `${m[1]}-01-01`; to = `${m[1]}-12-31`; cut(new RegExp(m[0], 'i'));
  }

  const designs: Design[] = [];
  const take = (re: RegExp, d: Design) => { if (re.test(q)) { designs.push(d); cut(new RegExp(re.source, 'gi')); } };
  take(/\b(?:randomi[sz]ed(?:[- ]controlled)?|controlled)\s+(?:clinical\s+)?trials?\b|\bRCTs?\b/i, 'randomized controlled trial');
  take(/\bsystematic\s+reviews?\b/i, 'systematic review');
  take(/\bmeta[- ]?analy(?:sis|ses|tic)\b/i, 'meta-analysis');
  take(/\bclinical\s+trials?\b|\bphase\s+(?:i{1,3}|[123])\s+trials?\b/i, 'clinical trial');
  if (!designs.includes('systematic review')) take(/\b(?:narrative\s+|literature\s+)?reviews\b/i, 'review');

  const preprints = /\bpre-?prints?\b|\barxiv\b|\bbiorxiv\b|\bmedrxiv\b/i.test(q);
  const peerReviewedOnly = !preprints;
  cut(/\bpeer[- ]reviewed\b/gi);

  const quoted = [...q.matchAll(/"([^"]{2,80})"/g)].map((x) => `"${x[1]}"`);
  q = q.replace(/"[^"]*"/g, ' ');
  const words = q.split(/[\s,;:?!()]+/).map((w) => w.replace(/^[.'’]+|[.'’]+$/g, '')).filter((w) => w && !FILLER.has(w.toLowerCase()));
  const topic = [...quoted, ...words].join(' ').trim();
  if (!topic) throw new SearchInputError('no topic left after reading the request: name what the papers should be about');
  const biomedical = designs.some((d) => d !== 'review') || MEDICAL.test(raw);
  return { topic, from, to, designs, peerReviewedOnly, preprints, biomedical };
}

async function getJson(url: string, timeoutMs = 20_000): Promise<any> {
  const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new SearchUpstreamError(`${new URL(url).host} answered HTTP ${res.status}`);
  return res.json();
}

export interface Paper {
  title: string;
  doi: string | null;
  year: number | null;
  date: string | null;
  journal: string | null;
  authors: string;
  types: string[];
  pmid: string | null;
  cited_by: number | null;
  url: string;
}

// ---------------------------------------------------------------- PubMed

const PT: Record<Design, string> = {
  'randomized controlled trial': 'randomized controlled trial[pt]',
  'clinical trial': 'clinical trial[pt]',
  'systematic review': 'systematic review[pt]',
  'meta-analysis': 'meta-analysis[pt]',
  review: 'review[pt]',
};

export function pubmedTerm(p: Plan): string {
  const parts = [p.topic];
  if (p.designs.length) parts.push(`(${p.designs.map((d) => PT[d]).join(' OR ')})`);
  if (p.from && p.to) parts.push(`("${p.from.replace(/-/g, '/')}"[dp] : "${p.to.replace(/-/g, '/')}"[dp])`);
  if (p.peerReviewedOnly) parts.push('NOT preprint[pt]');
  return parts.join(' AND ').replace(' AND NOT', ' NOT');
}

async function pubmed(p: Plan): Promise<{ total: number; papers: Paper[]; query: string; url: string }> {
  const term = pubmedTerm(p);
  const s = await getJson(`${EUTILS}/esearch.fcgi?${new URLSearchParams({ db: 'pubmed', term, retmode: 'json', sort: 'relevance', retmax: String(CANDIDATES), tool: 'truvian' })}`);
  const ids: string[] = s?.esearchresult?.idlist ?? [];
  const total = Number(s?.esearchresult?.count ?? 0);
  const url = `https://pubmed.ncbi.nlm.nih.gov/?${new URLSearchParams({ term, sort: 'relevance' })}`;
  if (!ids.length) return { total, papers: [], query: term, url };
  const sum = await getJson(`${EUTILS}/esummary.fcgi?${new URLSearchParams({ db: 'pubmed', id: ids.join(','), retmode: 'json', tool: 'truvian' })}`);
  const papers: Paper[] = ids.map((id) => sum?.result?.[id]).filter(Boolean).map((r: any) => {
    const doi = (r.articleids ?? []).find((a: any) => a.idtype === 'doi')?.value ?? null;
    const authors: string[] = (r.authors ?? []).filter((a: any) => a.authtype === 'Author').map((a: any) => String(a.name));
    const y = /^(\d{4})/.exec(String(r.pubdate ?? ''))?.[1];
    return {
      title: String(r.title ?? '').replace(/\.$/, ''),
      doi: doi ? String(doi).toLowerCase() : null,
      year: y ? Number(y) : null,
      date: r.sortpubdate ? String(r.sortpubdate).slice(0, 10).replace(/\//g, '-') : null,
      journal: r.fulljournalname || r.source || null,
      authors: authors.length ? `${authors[0]}${authors.length > 1 ? ' et al.' : ''}` : '',
      types: (r.pubtype ?? []).filter((t: string) => t !== 'Journal Article'),
      pmid: String(r.uid),
      cited_by: null,
      url: `https://pubmed.ncbi.nlm.nih.gov/${r.uid}/`,
    };
  });
  return { total, papers, query: term, url };
}

// ---------------------------------------------------------------- OpenAlex

function openalexFilter(p: Plan): string {
  const f: string[] = [];
  if (p.from) f.push(`from_publication_date:${p.from}`);
  if (p.to) f.push(`to_publication_date:${p.to}`);
  if (p.preprints) f.push('type:preprint');
  else f.push('type:article|review', 'primary_location.source.type:journal');
  if (p.designs.includes('review') || p.designs.includes('systematic review')) f.splice(f.findIndex((x) => x.startsWith('type:')), 1, 'type:review');
  return f.join(',');
}

async function openalex(p: Plan): Promise<{ total: number; papers: Paper[]; query: string; url: string }> {
  const params = new URLSearchParams({ search: p.topic, filter: openalexFilter(p), per_page: String(CANDIDATES), select: 'id,doi,title,publication_year,publication_date,cited_by_count,primary_location,authorships,type,ids' });
  const d = await getJson(`${OPENALEX}?${params}`);
  const papers: Paper[] = (d?.results ?? []).map((r: any) => ({
    title: String(r.title ?? ''),
    doi: r.doi ? String(r.doi).replace(/^https?:\/\/doi\.org\//, '').toLowerCase() : null,
    year: r.publication_year ?? null,
    date: r.publication_date ?? null,
    journal: r.primary_location?.source?.display_name ?? null,
    authors: r.authorships?.length ? `${r.authorships[0]?.author?.display_name ?? ''}${r.authorships.length > 1 ? ' et al.' : ''}` : '',
    types: r.type && r.type !== 'article' ? [r.type] : [],
    pmid: r.ids?.pmid ? String(r.ids.pmid).replace(/\D/g, '') : null,
    cited_by: typeof r.cited_by_count === 'number' ? r.cited_by_count : null,
    url: r.doi ?? r.id,
  }));
  return { total: Number(d?.meta?.count ?? 0), papers, query: `search=${p.topic} filter=${params.get('filter')}`, url: `https://openalex.org/works?${new URLSearchParams({ search: p.topic, filter: params.get('filter')! })}` };
}

/** Citation counts of PubMed results, from OpenAlex, by DOI. Best effort. */
async function citations(papers: Paper[]): Promise<void> {
  const dois = papers.map((x) => x.doi).filter(Boolean) as string[];
  if (!dois.length) return;
  try {
    const d = await getJson(`${OPENALEX}?${new URLSearchParams({ filter: `doi:${dois.join('|')}`, per_page: '50', select: 'doi,cited_by_count' })}`, 8000);
    const by = new Map<string, number>((d?.results ?? []).map((r: any) => [String(r.doi).replace(/^https?:\/\/doi\.org\//, '').toLowerCase(), Number(r.cited_by_count)]));
    for (const x of papers) if (x.doi && by.has(x.doi)) x.cited_by = by.get(x.doi)!;
  } catch { /* counts stay unknown */ }
}

// ---------------------------------------------------------------- ranking

/** The topic's words a title can carry: lower case, three letters or more. */
function topicTerms(topic: string): string[] {
  return [...new Set(topic.toLowerCase().replace(/"/g, ' ').split(/[^a-z0-9-]+/).filter((w) => w.length >= 3))];
}

/**
 * PubMed's and OpenAlex's relevance order weighs abstracts and indexing terms, so a trial
 * about kidney disease that reports heart-failure outcomes can lead a search for heart-failure
 * trials. The candidates are re-ordered so that papers whose titles carry more of the topic's
 * words come first; the source's relevance order breaks ties. A word longer than five letters
 * matches without its last letter ("trials" and "trial", "failure" and "failures").
 */
export function rankByTitle<T extends { title: string }>(papers: T[], topic: string): T[] {
  const terms = topicTerms(topic).map((w) => (w.length > 5 ? w.slice(0, -1) : w));
  if (!terms.length) return papers;
  const score = (title: string) => {
    const t = title.toLowerCase();
    return terms.filter((w) => t.includes(w)).length;
  };
  return papers.map((p, i) => ({ p, i, s: score(p.title) })).sort((a, b) => b.s - a.s || a.i - b.i).map((x) => x.p);
}

// ---------------------------------------------------------------- answer

const DESIGN_LABEL: Record<Design, string> = { 'randomized controlled trial': 'randomised controlled trials', 'clinical trial': 'clinical trials', 'systematic review': 'systematic reviews', 'meta-analysis': 'meta-analyses', review: 'reviews' };

export async function searchPapers(raw: string) {
  const plan = planQuery(raw);
  const order = plan.biomedical ? [pubmed, openalex] : [openalex, pubmed];
  let res: Awaited<ReturnType<typeof pubmed>> | null = null;
  let source = '';
  const errors: string[] = [];
  for (const run of order) {
    try {
      const r = await run(plan);
      if (r.papers.length) { res = r; source = run === pubmed ? 'PubMed (US National Library of Medicine)' : 'OpenAlex'; break; }
      if (!res) { res = r; source = run === pubmed ? 'PubMed (US National Library of Medicine)' : 'OpenAlex'; }
    } catch (err) { errors.push(err instanceof Error ? err.message : String(err)); }
  }
  if (!res) throw new SearchUpstreamError(`PubMed and OpenAlex could not be searched: ${errors.join('; ')}`);
  // The best-matching titles first; then papers with a DOI first, so paper_titles and dois stay in the same order.
  const ranked = rankByTitle(res.papers, plan.topic).slice(0, MAX_PAPERS);
  if (source.startsWith('PubMed')) await citations(ranked);
  const papers = [...ranked.filter((x) => x.doi), ...ranked.filter((x) => !x.doi)];
  const withDoi = papers.filter((x) => x.doi);
  const filters = [
    plan.designs.length ? plan.designs.map((d) => DESIGN_LABEL[d]).join(' or ') : null,
    plan.from && plan.to ? `published ${plan.from} to ${plan.to}` : null,
    plan.preprints ? 'preprints' : 'peer-reviewed journals',
  ].filter(Boolean).join('; ');

  const line = (x: Paper, i: number) => `${i + 1}. ${x.title} (${[x.authors, x.journal, x.year].filter(Boolean).join(', ')}${x.types.length ? `; ${x.types.slice(0, 2).join(', ')}` : ''}${x.doi ? `; doi:${x.doi}` : x.pmid ? `; PMID ${x.pmid}` : ''}${x.cited_by != null ? `; cited ${x.cited_by} times` : ''})`;
  const answer = papers.length
    ? `${res.total.toLocaleString('en-US')} papers in ${source} match "${plan.topic}" (${filters}). Most relevant (titles naming the most of the topic first): ${papers.slice(0, 5).map(line).join(' ')}${papers.length > 5 ? ` Also: ${papers.slice(5).map((x) => x.title).join('; ')}.` : ''} The search covers titles, abstracts and indexing terms; it lists papers, it does not assess their quality or applicability.`
    : `No papers in PubMed or OpenAlex match "${plan.topic}" (${filters}). Try fewer constraints or other terms.`;
  const top = papers[0]?.title ?? '';
  const brief = papers.length ? `${res.total} papers; top: ${top}`.slice(0, 80) : 'No matching papers found';

  return {
    answer,
    brief,
    paper_titles: withDoi.map((x) => x.title),
    dois: withDoi.map((x) => x.doi!),
    total_matches: res.total,
    papers,
    query: raw,
    search: { topic: plan.topic, designs: plan.designs, from: plan.from, to: plan.to, peer_reviewed_only: plan.peerReviewedOnly, source_query: res.query },
    source,
    source_url: res.url,
  };
}
