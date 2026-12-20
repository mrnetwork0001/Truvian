/**
 * CVE lookup from the official records: the CVSS base score and severity of a
 * CVE, with what a responder needs next to it.
 *
 *   1. NIST NVD (API 2.0): the scores NVD publishes, its own ("Primary") and
 *      the CNA's ("Secondary"), the description, dates and references.
 *   2. CVE.org (the CVE Program's record API), when NVD is rate-limiting or
 *      does not hold the CVE yet: the CNA's own CVSS and CISA's ADP enrichment.
 *   3. CISA's Known Exploited Vulnerabilities catalog: listed or not, with the
 *      date added and the remediation due date.
 *   4. FIRST EPSS: the probability of exploitation in the next 30 days.
 *
 * Which score is "the" score: NVD's own v3.1 assessment when it has one, as
 * NVD and most scanners report; then v3.0; then the CNA's v3.x; then v4.0
 * (NVD's, then the CNA's); then v2. The answer always says which version and
 * which scorer it is, and lists the other scores published for the CVE.
 *
 * NVD is retried with backoff before giving up (it allows 5 requests per 30 s
 * without a key). The CVE.org record is read alongside NVD so the CNA's and
 * CISA's scores are listed with NVD's. When NVD could not be read at all the
 * answer is marked `degraded` (it is built from CVE.org alone, which has no
 * v2 scores) and the miner does not cache it.
 */

const UA = 'truvian-cve/1.0 (+https://truvian.xyz)';
const NVD = 'https://services.nvd.nist.gov/rest/json/cves/2.0';
const CVE_ORG = 'https://cveawg.mitre.org/api/cve';
const KEV_URL = 'https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json';
const EPSS = 'https://api.first.org/data/v1/epss';

export class CveInputError extends Error {}
export class CveNotFoundError extends Error {}
export class CveUpstreamError extends Error {}

export type Severity = 'NONE' | 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
export interface Score { version: '4.0' | '3.1' | '3.0' | '2.0'; score: number; severity: Severity; vector: string; scorer: string; primary: boolean }

export function parseCveId(raw: string): string {
  const m = /^\s*CVE[-_\s]?(\d{4})[-_\s]?(\d{4,7})\s*$/i.exec(raw);
  if (!m) throw new CveInputError(`"${raw.slice(0, 60)}" is not a CVE identifier (expected CVE-YYYY-NNNN)`);
  return `CVE-${m[1]}-${m[2]}`;
}

async function getJsonOnce(url: string, timeoutMs: number): Promise<{ status: number; body: any }> {
  const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) });
  const text = await res.text();
  let body: unknown = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = null; }
  return { status: res.status, body };
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** One call, retried on a network error, a timeout, 429, 403 or 5xx (NVD rate-limits with 403/429). */
async function getJson(url: string, timeoutMs = 15_000, retryDelays: number[] = []): Promise<{ status: number; body: any }> {
  let last: unknown;
  for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
    if (attempt > 0) await sleep(retryDelays[attempt - 1]!);
    try {
      const r = await getJsonOnce(url, timeoutMs);
      const transient = r.status === 403 || r.status === 429 || r.status >= 500;
      if (!transient || attempt === retryDelays.length) return r;
      last = `HTTP ${r.status}`;
    } catch (err) {
      last = err;
      if (attempt === retryDelays.length) throw err;
    }
  }
  throw last instanceof Error ? last : new Error(String(last));
}

/** NVD without a key allows 5 requests per 30 s: wait and try again before falling back. */
const NVD_RETRY_MS = [1_500, 3_500, 6_000];

/** v2 metrics carry the severity outside cvssData; v3/v4 inside. */
function severityOf(m: any, score: number): Severity {
  const s = String(m?.cvssData?.baseSeverity ?? m?.baseSeverity ?? '').toUpperCase();
  if (['NONE', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].includes(s)) return s as Severity;
  // CVSS v3/v4 qualitative scale, for a record that gives only the number.
  return score === 0 ? 'NONE' : score < 4 ? 'LOW' : score < 7 ? 'MEDIUM' : score < 9 ? 'HIGH' : 'CRITICAL';
}

const RANK: Array<[Score['version'], boolean]> = [['3.1', true], ['3.0', true], ['3.1', false], ['3.0', false], ['4.0', true], ['4.0', false], ['2.0', true], ['2.0', false]];
export function pickScore(scores: Score[]): Score | null {
  for (const [v, primary] of RANK) {
    const s = scores.find((x) => x.version === v && x.primary === primary);
    if (s) return s;
  }
  return null;
}

export interface CveRecord {
  cve_id: string;
  description: string;
  published: string | null;
  last_modified: string | null;
  status: string | null;
  scores: Score[];
  references: string[];
  cwe: string[];
  source: 'NVD' | 'CVE.org';
  source_url: string;
}

function nvdScores(metrics: any): Score[] {
  const out: Score[] = [];
  const keys: Array<[string, Score['version'] | null]> = [['cvssMetricV40', '4.0'], ['cvssMetricV31', '3.1'], ['cvssMetricV30', '3.0'], ['cvssMetricV2', '2.0']];
  for (const [k, v] of keys) {
    for (const m of metrics?.[k] ?? []) {
      const score = Number(m?.cvssData?.baseScore);
      if (!Number.isFinite(score)) continue;
      out.push({ version: v!, score, severity: severityOf(m, score), vector: String(m?.cvssData?.vectorString ?? ''), scorer: String(m?.source ?? ''), primary: m?.type === 'Primary' || m?.source === 'nvd@nist.gov' });
    }
  }
  return out;
}

async function fromNvd(id: string): Promise<CveRecord | null | 'unavailable'> {
  let r;
  try { r = await getJson(`${NVD}?cveId=${id}`, 15_000, NVD_RETRY_MS); } catch { return 'unavailable'; }
  if (r.status === 403 || r.status === 429 || r.status >= 500) return 'unavailable';
  if (r.status === 404) return null;
  const v = r.body?.vulnerabilities?.[0]?.cve;
  if (r.status !== 200 || !r.body) return 'unavailable';
  if (!v) return null;
  return {
    cve_id: v.id,
    description: (v.descriptions ?? []).find((d: any) => d.lang === 'en')?.value ?? '',
    published: v.published ? String(v.published).slice(0, 10) : null,
    last_modified: v.lastModified ? String(v.lastModified).slice(0, 10) : null,
    status: v.vulnStatus ?? null,
    scores: nvdScores(v.metrics),
    references: [...new Set<string>((v.references ?? []).map((x: any) => String(x.url)))],
    cwe: [...new Set<string>((v.weaknesses ?? []).flatMap((w: any) => (w.description ?? []).map((d: any) => String(d.value))).filter((s: string) => /^CWE-\d+$/.test(s)))],
    source: 'NVD',
    source_url: `https://nvd.nist.gov/vuln/detail/${id}`,
  };
}

function cveOrgScores(container: any, scorer: string): Score[] {
  const out: Score[] = [];
  for (const m of container?.metrics ?? []) {
    for (const [k, v] of [['cvssV4_0', '4.0'], ['cvssV3_1', '3.1'], ['cvssV3_0', '3.0'], ['cvssV2_0', '2.0']] as const) {
      const c = m?.[k];
      const score = Number(c?.baseScore);
      if (!c || !Number.isFinite(score)) continue;
      out.push({ version: v, score, severity: severityOf({ cvssData: c }, score), vector: String(c.vectorString ?? ''), scorer, primary: false });
    }
  }
  return out;
}

async function fromCveOrg(id: string): Promise<CveRecord | null> {
  let r;
  try { r = await getJson(`${CVE_ORG}/${id}`, 15_000, [1_000, 2_500]); } catch (err) { throw new CveUpstreamError(`CVE.org did not answer: ${err instanceof Error ? err.message : String(err)}`); }
  if (r.status === 404) return null;
  if (r.status !== 200 || !r.body?.cveMetadata) throw new CveUpstreamError(`CVE.org answered HTTP ${r.status}`);
  const meta = r.body.cveMetadata;
  if (meta.state === 'REJECTED') {
    return { cve_id: meta.cveId, description: 'REJECTED: this CVE ID was rejected by its CNA and does not describe a vulnerability.', published: meta.datePublished?.slice(0, 10) ?? null, last_modified: meta.dateUpdated?.slice(0, 10) ?? null, status: 'Rejected', scores: [], references: [], cwe: [], source: 'CVE.org', source_url: `https://www.cve.org/CVERecord?id=${id}` };
  }
  const cna = r.body.containers?.cna ?? {};
  const adp: any[] = r.body.containers?.adp ?? [];
  const scores = [...cveOrgScores(cna, cna.providerMetadata?.shortName ?? 'CNA'), ...adp.flatMap((a) => cveOrgScores(a, a.providerMetadata?.shortName ?? 'ADP'))];
  return {
    cve_id: meta.cveId,
    description: (cna.descriptions ?? []).find((d: any) => String(d.lang).startsWith('en'))?.value ?? '',
    published: meta.datePublished?.slice(0, 10) ?? null,
    last_modified: meta.dateUpdated?.slice(0, 10) ?? null,
    status: meta.state ?? null,
    scores,
    references: [...new Set<string>((cna.references ?? []).map((x: any) => String(x.url)))],
    cwe: [...new Set<string>((cna.problemTypes ?? []).flatMap((p: any) => (p.descriptions ?? []).map((d: any) => String(d.cweId ?? ''))).filter(Boolean))],
    source: 'CVE.org',
    source_url: `https://www.cve.org/CVERecord?id=${id}`,
  };
}

// ---------------------------------------------------------------- KEV

interface KevEntry { dateAdded: string; dueDate: string; knownRansomwareCampaignUse: string; vulnerabilityName: string; requiredAction: string }
let kev: { at: number; version: string; byId: Map<string, KevEntry> } | null = null;
const KEV_TTL = 6 * 3600_000;

export async function kevCatalog(): Promise<typeof kev> {
  if (kev && Date.now() - kev.at < KEV_TTL) return kev;
  try {
    const r = await getJson(KEV_URL, 30_000);
    if (r.status === 200 && Array.isArray(r.body?.vulnerabilities)) {
      kev = { at: Date.now(), version: String(r.body.catalogVersion ?? r.body.dateReleased ?? ''), byId: new Map(r.body.vulnerabilities.map((v: any) => [String(v.cveID), v])) };
    }
  } catch { /* keep the previous copy */ }
  return kev;
}

async function epss(id: string): Promise<{ epss: number; percentile: number; date: string } | null> {
  try {
    const r = await getJson(`${EPSS}?cve=${id}`, 8000);
    const d = r.body?.data?.[0];
    return d ? { epss: Number(d.epss), percentile: Number(d.percentile), date: String(d.date) } : null;
  } catch { return null; }
}

// ---------------------------------------------------------------- answer

const fmt = (n: number) => n.toFixed(1);
/** NVD names some scorers by their CVE Program UUID. */
const SCORERS: Record<string, string> = { 'nvd@nist.gov': 'NIST NVD', '134c704f-9b21-4f2e-91b3-4a467353bcc0': 'CISA ADP', 'CISA-ADP': 'CISA ADP' };

export async function lookupCve(raw: string) {
  const id = parseCveId(raw);
  // NVD and CVE.org are read together: NVD decides the score, CVE.org adds the CNA's and CISA's scores.
  const [nvdRec, orgRec] = await Promise.all([fromNvd(id), fromCveOrg(id).catch(() => null)]);
  let rec: CveRecord | null;
  let nvdNote = '';
  let degraded = false;
  if (nvdRec === 'unavailable') {
    rec = orgRec;
    degraded = true;
    nvdNote = 'NVD was not reachable after retries, so this is the CVE.org record. ';
  } else if (nvdRec === null) {
    rec = orgRec;
    if (rec) nvdNote = 'NVD does not hold it yet; this is the CVE.org record. ';
  } else {
    rec = nvdRec;
    if (orgRec) {
      const have = new Set(rec.scores.map((x) => `${x.version}|${x.score}`));
      const extra = orgRec.scores.filter((x) => !have.has(`${x.version}|${x.score}`)).map((x) => ({ ...x, scorer: `CVE.org ${x.scorer}`, primary: false }));
      if (extra.length) rec = { ...rec, scores: [...rec.scores, ...extra] };
      if (!nvdRec.scores.length && orgRec.scores.length) nvdNote = 'NVD has not scored it yet; the score is from the CVE.org record. ';
    }
  }
  if (!rec) throw new CveNotFoundError(`${id} is not in NVD or the CVE.org list: it may be reserved but not yet published, or mistyped.`);

  const [cat, prob] = await Promise.all([kevCatalog(), epss(id)]);
  const k = cat?.byId.get(id) ?? null;
  const best = pickScore(rec.scores);
  const others = rec.scores.filter((s) => s !== best);
  const scorerName = (s: Score) => SCORERS[s.scorer] ?? s.scorer;

  let answer: string;
  if (rec.status === 'Rejected' || /^\*\* REJECT/.test(rec.description)) {
    answer = `${id} was rejected by its CVE Numbering Authority: it does not describe a vulnerability and has no CVSS score.`;
  } else if (!best) {
    answer = `${id} has no CVSS score published yet (NVD status: ${rec.status ?? 'unknown'}). ${nvdNote}`.trim();
  } else {
    answer = `${id} has a CVSS v${best.version} base score of ${fmt(best.score)} (${best.severity}), scored by ${scorerName(best)}${best.primary ? '' : ' (the CNA; NVD has not published its own)'}. ${nvdNote}`
      + (others.length ? `Other published scores: ${others.slice(0, 5).map((s) => `v${s.version} ${fmt(s.score)} by ${scorerName(s)}`).join('; ')}. ` : '')
      + (k ? `It is in CISA's Known Exploited Vulnerabilities catalog (added ${k.dateAdded}${k.knownRansomwareCampaignUse === 'Known' ? ', used in ransomware campaigns' : ''}; federal remediation due ${k.dueDate}). ` : cat ? 'It is not in CISA\'s Known Exploited Vulnerabilities catalog. ' : '')
      + (prob ? `EPSS: ${(prob.epss * 100).toFixed(1)}% chance of exploitation in the next 30 days (percentile ${(prob.percentile * 100).toFixed(1)}, ${prob.date}).` : '');
  }

  return {
    answer: answer.trim(),
    brief: best ? `${id}: CVSS ${fmt(best.score)} ${best.severity}` : `${id}: no CVSS score`,
    cve_id: id,
    cvss_score: best ? best.score : null,
    severity: best ? best.severity : null,
    cvss_version: best?.version ?? null,
    cvss_vector: best?.vector ?? null,
    scored_by: best ? scorerName(best) : null,
    other_scores: others.map((s) => ({ version: s.version, score: s.score, severity: s.severity, scored_by: scorerName(s), vector: s.vector })),
    description: rec.description.slice(0, 1200),
    published: rec.published,
    last_modified: rec.last_modified,
    nvd_status: rec.source === 'NVD' ? rec.status : null,
    cwe: rec.cwe,
    known_exploited: cat ? !!k : null,
    kev: k ? { date_added: k.dateAdded, due_date: k.dueDate, ransomware: k.knownRansomwareCampaignUse, name: k.vulnerabilityName, required_action: k.requiredAction } : null,
    epss: prob,
    references: rec.references.slice(0, 15),
    source: rec.source === 'NVD' ? 'NIST National Vulnerability Database' : 'CVE Program (CVE.org)',
    source_url: rec.source_url,
    degraded,
  };
}
