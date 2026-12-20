/**
 * Builds evaluation-pool rows for ACADEMIC_SEARCH_GENERAL from closed, checkable PubMed result sets:
 * "which randomized controlled trials (or meta-analyses) on <topic> did <journal> publish in <year>",
 * with years 2016-2022 so the set no longer moves.
 *
 * A search cell is kept only when its answer has one reading:
 *   - the set is small (1-3 papers) and identical whether the topic is a MeSH major topic or any
 *     MeSH heading of the paper (so "on <topic>" is not a matter of opinion);
 *   - every paper's print and electronic publication years equal the year asked;
 *   - every paper has a DOI, and OpenAlex returns the same DOI with the same publication year and title.
 * Single-paper cells are sometimes asked as a known-item search (first author given).
 * The worse answer makes a realistic search mistake, using a real paper: a paper of the wrong design
 * from the same journal, topic and year passed off as one of the set; a paper from the next year;
 * a trial missed; or, for a known item, another paper by the same first author.
 *
 *   BATCH=scholar-batch1 npx tsx src/scripts/build-scholar-pool.ts [rows=42] > evaluator/pool-registry/scholar-batch1.jsonl
 * Manifest on stderr.
 */
import { createHash } from 'node:crypto';

const WANT = Number(process.argv[2] ?? 42);
const E = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const h = (s: string) => createHash('sha256').update(s).digest();
const salt = process.env.BATCH ?? 'scholar-batch1';

async function json(url: string, tries = 4): Promise<any> {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'truvian-scholar-pool/1.0 (+https://truvian.xyz)' }, signal: AbortSignal.timeout(30_000) });
      if (res.ok) return await res.json();
      if (res.status === 404) return null;
    } catch { /* retry */ }
    await sleep(1500 * (i + 1));
  }
  throw new Error(`${url.slice(0, 120)} failed`);
}
async function esearch(term: string): Promise<{ count: number; ids: string[] }> {
  await sleep(380); // NCBI: 3 requests a second without a key
  const d = await json(`${E}/esearch.fcgi?${new URLSearchParams({ db: 'pubmed', retmode: 'json', retmax: '20', term })}`);
  return { count: Number(d.esearchresult.count), ids: d.esearchresult.idlist as string[] };
}
interface Paper { pmid: string; title: string; doi: string; first: string; journal: string; pubdate: string; epubdate: string; pubtypes: string[]; volume: string; pages: string }
async function esummary(ids: string[]): Promise<Paper[]> {
  if (!ids.length) return [];
  await sleep(380);
  const d = await json(`${E}/esummary.fcgi?${new URLSearchParams({ db: 'pubmed', retmode: 'json', id: ids.join(',') })}`);
  return ids.map((id) => {
    const r = d.result[id];
    return {
      pmid: id, title: String(r.title).replace(/\.$/, ''), doi: (r.articleids as any[]).find((a) => a.idtype === 'doi')?.value ?? '',
      first: String(r.sortfirstauthor ?? ''), journal: String(r.source), pubdate: String(r.pubdate ?? ''), epubdate: String(r.epubdate ?? ''),
      pubtypes: r.pubtype as string[], volume: String(r.volume ?? ''), pages: String(r.pages ?? ''),
    };
  });
}
const yearOf = (d: string) => /^(\d{4})/.exec(d)?.[1] ?? '';
const norm = (s: string) => s.toLowerCase().replace(/<[^>]+>/g, '').replace(/[^a-z0-9]+/g, '');

async function openAlexAgrees(p: Paper, year: number): Promise<boolean> {
  await sleep(150);
  const w = await json(`https://api.openalex.org/works/doi:${encodeURIComponent(p.doi)}`, 2).catch(() => null);
  if (!w) return false;
  return Number(w.publication_year) === year && norm(String(w.title ?? '')).slice(0, 40) === norm(p.title).slice(0, 40);
}

// ------------------------------------------------------------------ search space

const TOPICS: Array<[string, string, string[]]> = [
  ['Atrial Fibrillation', 'atrial fibrillation', ['Circulation', 'Eur Heart J', 'J Am Coll Cardiol']],
  ['Heart Failure', 'heart failure', ['Circulation', 'Eur Heart J', 'J Am Coll Cardiol']],
  ['Hypertension', 'hypertension', ['Circulation', 'Hypertension']],
  ['Diabetes Mellitus, Type 2', 'type 2 diabetes', ['Diabetes Care', 'Lancet Diabetes Endocrinol', 'Diabetologia']],
  ['Obesity', 'obesity', ['Lancet Diabetes Endocrinol', 'Diabetes Care', 'JAMA Pediatr']],
  ['Breast Neoplasms', 'breast cancer', ['Lancet Oncol', 'J Clin Oncol', 'JAMA Oncol']],
  ['Lung Neoplasms', 'lung cancer', ['Lancet Oncol', 'J Clin Oncol', 'JAMA Oncol']],
  ['Prostatic Neoplasms', 'prostate cancer', ['Lancet Oncol', 'J Clin Oncol', 'Eur Urol']],
  ['Stroke', 'stroke', ['Lancet Neurol', 'Stroke', 'JAMA Neurol']],
  ['Sepsis', 'sepsis', ['Intensive Care Med', 'Crit Care Med', 'Am J Respir Crit Care Med']],
  ['Asthma', 'asthma', ['Am J Respir Crit Care Med', 'Lancet Respir Med', 'Thorax']],
  ['Pulmonary Disease, Chronic Obstructive', 'COPD', ['Am J Respir Crit Care Med', 'Lancet Respir Med', 'Thorax']],
  ['Depressive Disorder, Major', 'major depression', ['Lancet Psychiatry', 'JAMA Psychiatry', 'Am J Psychiatry']],
  ['Schizophrenia', 'schizophrenia', ['Lancet Psychiatry', 'JAMA Psychiatry', 'Am J Psychiatry']],
  ['Alzheimer Disease', "Alzheimer's disease", ['Lancet Neurol', 'JAMA Neurol', 'Neurology']],
  ['Parkinson Disease', "Parkinson's disease", ['Lancet Neurol', 'JAMA Neurol', 'Mov Disord']],
  ['Osteoarthritis, Knee', 'knee osteoarthritis', ['Ann Rheum Dis', 'Arthritis Rheumatol', 'Osteoarthritis Cartilage']],
  ['Low Back Pain', 'low back pain', ['Pain', 'Spine (Phila Pa 1976)']],
  ['Psoriasis', 'psoriasis', ['JAMA Dermatol', 'Br J Dermatol', 'J Am Acad Dermatol']],
  ['Crohn Disease', "Crohn's disease", ['Gastroenterology', 'Lancet Gastroenterol Hepatol', 'Gut']],
  ['Smoking Cessation', 'smoking cessation', ['Addiction', 'Tob Control', 'Nicotine Tob Res']],
  ['Malaria', 'malaria', ['Lancet Infect Dis', 'Clin Infect Dis', 'Lancet Glob Health']],
  ['HIV Infections', 'HIV infection', ['Lancet HIV', 'Clin Infect Dis', 'Lancet Infect Dis']],
  ['Tuberculosis', 'tuberculosis', ['Lancet Infect Dis', 'Clin Infect Dis', 'Lancet Respir Med']],
  ['Migraine Disorders', 'migraine', ['Lancet Neurol', 'JAMA Neurol', 'Neurology']],
  ['Myocardial Infarction', 'myocardial infarction', ['Circulation', 'Eur Heart J', 'J Am Coll Cardiol']],
  ['Renal Insufficiency, Chronic', 'chronic kidney disease', ['J Am Soc Nephrol', 'Kidney Int', 'Lancet Diabetes Endocrinol']],
  ['COVID-19', 'COVID-19', ['Lancet Respir Med', 'Clin Infect Dis', 'Lancet Infect Dis']],
];
const GENERAL = ['N Engl J Med', 'Lancet', 'JAMA', 'BMJ', 'Ann Intern Med', 'JAMA Intern Med'];
const JOURNAL_NAME: Record<string, string> = {
  'N Engl J Med': 'The New England Journal of Medicine', Lancet: 'The Lancet', JAMA: 'JAMA', BMJ: 'The BMJ', 'Ann Intern Med': 'Annals of Internal Medicine',
  'JAMA Intern Med': 'JAMA Internal Medicine', Circulation: 'Circulation', 'Eur Heart J': 'the European Heart Journal', 'J Am Coll Cardiol': 'the Journal of the American College of Cardiology',
  Hypertension: 'Hypertension (the AHA journal)', 'Diabetes Care': 'Diabetes Care', 'Lancet Diabetes Endocrinol': 'The Lancet Diabetes & Endocrinology', Diabetologia: 'Diabetologia',
  'JAMA Pediatr': 'JAMA Pediatrics', 'Lancet Oncol': 'The Lancet Oncology', 'J Clin Oncol': 'the Journal of Clinical Oncology', 'JAMA Oncol': 'JAMA Oncology', 'Eur Urol': 'European Urology',
  'Lancet Neurol': 'The Lancet Neurology', Stroke: 'Stroke (the AHA journal)', 'JAMA Neurol': 'JAMA Neurology', 'Intensive Care Med': 'Intensive Care Medicine', 'Crit Care Med': 'Critical Care Medicine',
  'Am J Respir Crit Care Med': 'the American Journal of Respiratory and Critical Care Medicine', 'Lancet Respir Med': 'The Lancet Respiratory Medicine', Thorax: 'Thorax',
  'Lancet Psychiatry': 'The Lancet Psychiatry', 'JAMA Psychiatry': 'JAMA Psychiatry', 'Am J Psychiatry': 'the American Journal of Psychiatry', Neurology: 'Neurology', 'Mov Disord': 'Movement Disorders',
  'Ann Rheum Dis': 'the Annals of the Rheumatic Diseases', 'Arthritis Rheumatol': 'Arthritis & Rheumatology', 'Osteoarthritis Cartilage': 'Osteoarthritis and Cartilage', Pain: 'PAIN',
  'Spine (Phila Pa 1976)': 'Spine', 'JAMA Dermatol': 'JAMA Dermatology', 'Br J Dermatol': 'the British Journal of Dermatology', 'J Am Acad Dermatol': 'the Journal of the American Academy of Dermatology',
  Gastroenterology: 'Gastroenterology', 'Lancet Gastroenterol Hepatol': 'The Lancet Gastroenterology & Hepatology', Gut: 'Gut', Addiction: 'Addiction', 'Tob Control': 'Tobacco Control',
  'Nicotine Tob Res': 'Nicotine & Tobacco Research', 'Lancet Infect Dis': 'The Lancet Infectious Diseases', 'Clin Infect Dis': 'Clinical Infectious Diseases', 'Lancet Glob Health': 'The Lancet Global Health',
  'Lancet HIV': 'The Lancet HIV', 'J Am Soc Nephrol': 'the Journal of the American Society of Nephrology', 'Kidney Int': 'Kidney International',
};
const DESIGNS: Array<{ pt: string; one: string; many: string }> = [
  { pt: 'Randomized Controlled Trial', one: 'randomized controlled trial', many: 'randomized controlled trials' },
  { pt: 'Meta-Analysis', one: 'meta-analysis', many: 'meta-analyses' },
];

interface Cell { mesh: string; topic: string; ta: string; year: number; d: (typeof DESIGNS)[number] }
// EXCLUDE="a.manifest.local,b.manifest.local": cells and PMIDs an earlier batch used are skipped.
const EXCL_CELLS = new Set<string>();
const EXCL_PMIDS = new Set<string>();
for (const f of (process.env.EXCLUDE ?? '').split(',').filter(Boolean)) {
  const { readFileSync } = await import('node:fs');
  const lines = readFileSync(f, 'utf8').trim().split('\n');
  for (const m of JSON.parse(lines[lines.length - 1]!) as Array<{ topic: string; journal: string; year: number; design: string; pmids: string[] }>) {
    EXCL_CELLS.add(`${m.topic}|${m.journal}|${m.year}|${m.design}`);
    for (const p of m.pmids) EXCL_PMIDS.add(p);
  }
}
const cells: Cell[] = [];
for (const [mesh, topic, special] of TOPICS) {
  for (const ta of [...special, ...GENERAL]) {
    for (let year = 2016; year <= 2022; year++) {
      if (mesh === 'COVID-19' && year < 2020) continue;
      for (const d of DESIGNS) cells.push({ mesh, topic, ta, year, d });
    }
  }
}
cells.sort((a, b) => h(`${salt}${a.mesh}${a.ta}${a.year}${a.d.pt}`).compare(h(`${salt}${b.mesh}${b.ta}${b.year}${b.d.pt}`)));

const term = (c: Cell, field: 'majr' | 'mh', year = c.year) => `"${c.mesh}"[${field}] AND "${c.ta}"[ta] AND ${year}[dp] AND "${c.d.pt}"[pt]`;

// ------------------------------------------------------------------ find clean cells

interface Found { c: Cell; papers: Paper[]; wrongDesign?: Paper; nextYear?: Paper; sameAuthor?: Paper }
const found: Found[] = [];
const perJournal = new Map<string, number>();
const perTopic = new Map<string, number>();
let tried = 0;
for (const c of cells) {
  if (found.length >= WANT) break;
  if ((perJournal.get(c.ta) ?? 0) >= 3 || (perTopic.get(c.mesh) ?? 0) >= 2) continue;
  if (EXCL_CELLS.has(`${c.topic}|${c.ta}|${c.year}|${c.d.pt}`)) continue;
  tried++;
  try {
    const major = await esearch(term(c, 'majr'));
    if (major.count < 1 || major.count > 3) continue;
    const any = await esearch(term(c, 'mh'));
    if (any.count !== major.count || [...any.ids].sort().join() !== [...major.ids].sort().join()) continue;
    if (major.ids.some((id) => EXCL_PMIDS.has(id))) continue;
    const papers = await esummary(major.ids);
    if (papers.some((p) => !p.doi || yearOf(p.pubdate) !== String(c.year) || (p.epubdate && yearOf(p.epubdate) !== String(c.year)))) continue;
    let ok = true;
    for (const p of papers) if (!(await openAlexAgrees(p, c.year))) { ok = false; break; }
    if (!ok) continue;
    papers.sort((a, b) => a.title.localeCompare(b.title));

    // Real papers for the worse answer.
    const f: Found = { c, papers };
    const wd = await esearch(`"${c.mesh}"[majr] AND "${c.ta}"[ta] AND ${c.year}[dp] AND "Journal Article"[pt] NOT "${c.d.pt}"[pt] NOT (Comment[pt] OR Editorial[pt] OR Letter[pt] OR News[pt] OR "Practice Guideline"[pt] OR Review[pt])`);
    if (wd.ids.length) {
      const p = (await esummary(wd.ids.slice(0, 5))).find((x) => x.doi);
      if (p) f.wrongDesign = p;
    }
    const ny = await esearch(term(c, 'majr', c.year + 1));
    if (ny.ids.length) {
      const p = (await esummary([ny.ids[0]!]))[0]!;
      if (yearOf(p.pubdate) === String(c.year + 1) && p.doi) f.nextYear = p;
    }
    if (papers.length === 1 && papers[0]!.first) {
      // Prefer the same author's other work on the same topic: the confusion a real search makes.
      let sa = await esearch(`"${papers[0]!.first}"[1au] AND "${c.mesh}"[mh] NOT ${papers[0]!.pmid}[pmid] AND "Journal Article"[pt]`);
      if (!sa.ids.length) sa = await esearch(`"${papers[0]!.first}"[1au] NOT ${papers[0]!.pmid}[pmid] AND "Journal Article"[pt] AND 2010:2022[dp]`);
      const cand = sa.ids.length ? (await esummary(sa.ids.slice(0, 5))).find((p) => p.doi && norm(p.title) !== norm(papers[0]!.title)) : undefined;
      if (cand) f.sameAuthor = cand;
    }
    if (!f.wrongDesign && !f.nextYear && papers.length < 2 && !f.sameAuthor) continue;
    found.push(f);
    perJournal.set(c.ta, (perJournal.get(c.ta) ?? 0) + 1);
    perTopic.set(c.mesh, (perTopic.get(c.mesh) ?? 0) + 1);
    console.error(`found ${found.length}: ${c.topic} / ${c.ta} / ${c.year} / ${c.d.pt}: ${papers.length}`);
  } catch (err) {
    console.error(`cell skipped: ${err instanceof Error ? err.message : String(err)}`);
  }
}

// ------------------------------------------------------------------ wording

const SCENARIOS = [
  'I am preparing a journal-club session.',
  'Our guideline panel is collecting primary evidence.',
  'A medical writer is drafting a narrative review.',
  'For a grant application, I need the key published evidence.',
  'Our hospital formulary committee is assessing the literature.',
  'A PhD student is building a reference list.',
  "An insurer's evidence team is doing a desk review.",
  'I am fact-checking a news story about medical research.',
  'A systematic reviewer is double-checking a database search.',
  "Our library is answering a clinician's literature request.",
  'A patient-advocacy group asked us for the published evidence.',
  'I teach evidence-based medicine and need a worked example.',
] as const;
// SCEN=3: scenario sentences no earlier batch used, so no prompt repeats one with only the topic changed.
const SCENARIOS_3 = [
  'A hospital pharmacist is updating a drug-information leaflet.',
  'Our health-technology assessment unit is scoping a new appraisal.',
  'A clinical nurse specialist is preparing a teaching session for the ward.',
  'A science journalist is writing an explainer and wants the primary sources.',
  'A medical student is preparing for a critical-appraisal exam.',
  "A charity's research committee is reviewing what has already been published.",
  'A payer\'s medical director asked for the trial evidence behind a coverage decision.',
  'Our quality-improvement team is benchmarking practice against published research.',
  'A peer reviewer wants to check whether a manuscript cites the relevant earlier work.',
  'A pharmaceutical medical-affairs team is building a literature tracker.',
  'A guideline methodologist is checking the search results of a working group.',
  'A public-health registrar is preparing a briefing for the director.',
] as const;
const SCEN = process.env.SCEN === '3' ? SCENARIOS_3 : SCENARIOS;

const SET_ASKS = [
  'Which {many} on {topic} did {journal} publish in {year}? Give titles and DOIs.',
  'List the peer-reviewed {many} about {topic} that appeared in {journal} in {year}, with DOIs.',
  'Find every {one} on {topic} published in {journal} during {year}.',
  'What {many} on {topic} were published by {journal} in {year}? Include the DOI of each.',
  'Search {journal} for {many} on {topic} with publication year {year} and list them.',
  'Can you find the {many} on {topic} that {journal} published in {year}?',
] as const;
const ITEM_ASKS = [
  'I am looking for the {year} {one} on {topic} in {journal} whose first author is {author}. What is its title and DOI, and was it peer reviewed?',
  'Find the {one} on {topic} led by {author} and published in {journal} in {year}; give the title and DOI.',
  'Which paper is the {year} {journal} {one} on {topic} by {author} et al.? I need the exact title, DOI and publication type.',
] as const;

const cite = (p: Paper) => `"${p.title}" (${p.first} et al., ${p.journal} ${yearOf(p.pubdate)}${p.volume ? `;${p.volume}` : ''}${p.pages ? `:${p.pages}` : ''}; DOI ${p.doi}; PMID ${p.pmid})`;
const brief = (p: Paper) => `"${p.title}" (${p.first} et al.; DOI ${p.doi})`;
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const short = (p: Paper) => `"${p.title}" (DOI ${p.doi})`;

const used = new Set<string>();
const out: string[] = [];
const manifest: unknown[] = [];
for (const [i, f] of found.entries()) {
  const { c, papers } = f;
  const journal = JOURNAL_NAME[c.ta] ?? c.ta;
  const n = papers.length;
  const item = n === 1 && !!f.sameAuthor && h(`${salt}item${i}`)[0]! % 2 === 0;
  // AVOID="item:s:q,...": wording pairs an earlier batch used, so a second batch never repeats one
  // with only the topic or journal changed (the pool rejects 85% similarity).
  const avoid = new Set((process.env.AVOID ?? '').split(',').filter(Boolean));
  let s = 0, q = 0;
  for (let k = 0; k < 500; k++) {
    s = h(`${salt}s${i}.${k}`)[0]! % SCEN.length;
    q = h(`${salt}q${i}.${k}`)[0]! % (item ? ITEM_ASKS.length : SET_ASKS.length);
    if (!used.has(`${item}${s}.${q}`) && !avoid.has(`${item}:${s}:${q}`)) break;
  }
  used.add(`${item}${s}.${q}`);
  const fill = (t: string) => t.replace('{many}', c.d.many).replace('{one}', c.d.one).replace('{topic}', c.topic).replace('{journal}', journal).replace('{year}', String(c.year)).replace('{author}', papers[0]!.first);
  const prompt = `${SCEN[s]} ${fill(item ? ITEM_ASKS[q]! : SET_ASKS[q]!)}`;
  const crit = `PubMed: publication type ${c.d.pt}, MeSH heading "${c.mesh}", journal ${c.ta}, published ${c.year} in print and online`;

  let truth: string, chosen: string, rejected: string, mistake: string;
  if (item) {
    const p = papers[0]!;
    truth = `${p.title}. DOI ${p.doi}; PMID ${p.pmid}. ${p.first} et al., ${journal}, ${p.pubdate}${p.volume ? `, volume ${p.volume}` : ''}${p.pages ? `, pages ${p.pages}` : ''}. Publication types in PubMed: ${p.pubtypes.join(', ')}. It is a peer-reviewed journal article, not a preprint, and the only ${c.d.one} on ${c.topic} in ${journal} in ${c.year} (${crit}).`;
    chosen = `${short(p)}, ${p.first} et al., ${journal} ${c.year}; a peer-reviewed ${c.d.one}.`;
    rejected = `${short(f.sameAuthor!)}, ${f.sameAuthor!.first} et al., ${f.sameAuthor!.journal} ${yearOf(f.sameAuthor!.pubdate)}; a peer-reviewed ${c.d.one} on ${c.topic}.`;
    mistake = 'another paper by the same first author';
  } else {
    truth = `${n} ${n === 1 ? c.d.one : c.d.many}. ${cap(journal)} published ${n === 1 ? 'one' : n} peer-reviewed ${n === 1 ? c.d.one : c.d.many} on ${c.topic} in ${c.year}: ${papers.map((p, k) => (n > 1 ? `${k + 1}) ${brief(p)}` : cite(p))).join('; ')}. (${crit}.)`;
    chosen = `${n === 1 ? 'One' : n}: ${papers.map(short).join('; ')}.`;
    const options: Array<[string, string]> = [];
    if (f.wrongDesign) options.push(['wrong design included', `${n + 1} ${c.d.many}: ${[...papers, f.wrongDesign].map(short).join('; ')}.`]);
    if (f.nextYear) options.push(['next year\'s paper included', `${n === 1 ? 'One' : n}: ${[...papers.slice(1), f.nextYear].map(short).join('; ')}.`]);
    if (n >= 2) options.push(['trial missed', `Only one ${c.d.one} on ${c.topic} appeared in ${journal} in ${c.year}: ${short(papers[0]!)}.`]);
    if (!options.length) options.push(['none found', `I found no ${c.d.many} on ${c.topic} in ${journal} in ${c.year}; the evidence there is observational.`]);
    const pick = options[h(`${salt}r${i}`)[0]! % options.length]!;
    rejected = pick[1]; mistake = pick[0];
  }
  // The judge reads the first 700 characters of the truth: every DOI has to fall inside them.
  const lastDoi = Math.max(...[...truth.matchAll(/DOI \S+/g)].map((m) => m.index! + m[0].length));
  if (lastDoi > 700) { console.error(`dropped ${c.topic} / ${c.ta} / ${c.year}: last DOI at ${lastDoi}`); continue; }
  out.push(JSON.stringify({
    prompt, truth, chosen, rejected, label_kind: 'preference_pair', intent_id: 'ACADEMIC_SEARCH_GENERAL',
    provenance: { source_kind: 'bibliographic_database', source_url: `https://pubmed.ncbi.nlm.nih.gov/?term=${encodeURIComponent(term(c, 'majr'))}` },
  }));
  manifest.push({ topic: c.topic, journal: c.ta, year: c.year, design: c.d.pt, n, item, mistake, pmids: papers.map((p) => p.pmid) });
}
process.stdout.write(out.map((l) => `${l}\n`).join(''));
console.error(JSON.stringify({ tried, rows: out.length }));
console.error(JSON.stringify(manifest));
