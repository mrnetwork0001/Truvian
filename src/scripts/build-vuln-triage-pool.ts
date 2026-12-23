/**
 * Builds evaluation-pool rows for VULNERABILITY_TRIAGE_GENERAL: a set of three or four CVE IDs
 * found on a described asset, with the asset's exposure (internet-facing or internal) and what it
 * runs, and the question of how to rank them for remediation.
 *
 * Every fact in a truth is read from official records and checked against a second organisation:
 *   - CVSS v3.1: the NIST NVD API 2.0 record's "Primary" v3.1 metric (source nvd@nist.gov): its
 *     base score and vector. It is cross-checked against CIRCL's vulnerability-lookup record of
 *     the CVE Program's CVE.org entry (the CNA's or CISA-ADP's v3.1 score, whose base score and
 *     base metrics must be the same), and the base score is then recomputed from the vector with
 *     the CVSS v3.1 formula. Where the CNA's own v3.1 score really differs from NVD's primary,
 *     the CVE is used only for the cna_vs_nvd case, the truth states the CNA's score next to
 *     NVD's primary, and the worse answer quotes the CNA's score as the CVSS base score. A CVE
 *     with neither an agreeing CIRCL score nor a CNA score is dropped;
 *   - KEV membership: CISA's Known Exploited Vulnerabilities catalog JSON feed, cross-checked
 *     against the cisaExploitAdd field of the NVD record (CISA and NIST are different
 *     organisations); membership and dateAdded must agree;
 *   - EPSS (FIRST) is read only to write the worse answer that mistakes an EPSS percentile for a
 *     CVSS score; it is never part of a truth, because it changes daily.
 * A case whose sources disagree is dropped, never relabelled.
 *
 * The rule stated in every truth: CISA KEV-listed CVEs first, then the rest by NVD primary CVSS
 * v3.1 base score; an internet-facing asset raises urgency. Sets are built so the order is strict
 * (no two CVEs in the same KEV group share a score).
 *
 * Cases, each with the mistake it invites as the worse answer:
 *   - kev_over_cvss:  a KEV-listed CVE scores below a non-KEV CVE; worse answer ranks by CVSS alone,
 *   - kev_denial:     a KEV-listed CVE; worse answer calls it "no known exploitation" and demotes it,
 *                     its order labelled as ranked by CVSS alone (which is how it treats every CVE),
 *   - cna_vs_nvd:     the CNA's v3.1 score differs from NVD's primary; the companion CVE scores
 *                     strictly between the two values in the same KEV group, so the worse answer
 *                     (using the CNA's score) really re-ranks the set; a set whose order does not
 *                     change is dropped,
 *   - swap_scores:    worse answer swaps two CVEs' CVSS v3.1 base scores,
 *   - epss_as_cvss:   worse answer reads a CVE's EPSS percentile as its CVSS base score (percentile
 *                     divided by 10, rounded to one decimal). Anchors are limited to non-KEV CVEs
 *                     whose percentile is under 99.0, so the mapping rounds to at most 9.9 and no
 *                     cap is ever applied; the set is non-KEV only, so the misread score alone puts
 *                     the anchor first,
 *   - v2_as_v31:      NVD's v2 score differs from its v3.1 primary; worse answer quotes the v2 score
 *                     and the companion crosses it, as in cna_vs_nvd,
 *   - ransomware_misread: a KEV entry; worse answer misreads knownRansomwareCampaignUse.
 *
 * The node's material check holds questions that do not name what a provider needs, and the judge
 * reads only the first 400 characters of the prompt and the first 700 of the truth, so each prompt
 * stays within 380 characters, names the asset, its exposure, what it runs and every CVE ID, and
 * states the as-of date of the CISA KEV catalogue read (e.g. "as of 22 December 2026"). Each truth
 * leads with the triage order, the rule and one short fact per CVE (NVD v3.1 score and severity,
 * KEV date and ransomware flag or "not in KEV", and the CNA score where it differs); all vector
 * strings follow in one trailing sentence, and the builder asserts that every CVE's decisive fact
 * ends before character 700 of the truth. The as-of date is the KEV catalogue's release date.
 * Scenario sentences describe a mixed Linux and Windows estate (servers, workstations, network
 * appliances and generic service classes), never a single product that could contradict the CVEs.
 *
 * CVEs the node has asked our miners about are left out (EXCLUDE_FILE, one ID per line; never printed).
 *
 *   BATCH=vuln-triage-batch1 EXCLUDE_FILE=/path/to/cve.txt npx tsx src/scripts/build-vuln-triage-pool.ts \
 *     > evaluator/pool-registry/vuln-triage-batch1.jsonl 2> evaluator/pool-registry/vuln-triage-batch1.manifest.local
 * AS_OF defaults to the KEV catalogue's release date; set AS_OF only to override that label.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const SALT = process.env.BATCH ?? 'vuln-batch1';
const AS_OF_ENV = process.env.AS_OF ?? null;
const h = (s: string) => createHash('sha256').update(`${SALT}|${s}`).digest('hex');
const byHash = <T>(xs: T[], key: (x: T) => string) => [...xs].sort((a, b) => h(key(a)).localeCompare(h(key(b))));

const UA = 'Truvian pool builder (https://github.com/mrnetwork0001/Truvian)';
const NVD = 'https://services.nvd.nist.gov/rest/json/cves/2.0';
const CIRCL = 'https://vulnerability.circl.lu/api/vulnerability/';
const KEV_URL = 'https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json';
const EPSS_URL = 'https://api.first.org/data/v1/epss';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** CVE IDs the node asked our miners about; kept outside the repository. Never printed. */
const normCve = (t: string) => {
  const u = t.trim().toUpperCase();
  const m = /^(?:CVE[-_]?)?(\d{4})[-_]?(\d{4,7})$/.exec(u);
  return m ? `CVE-${m[1]}-${m[2]}` : u;
};
const EXCLUDE = new Set(
  (process.env.EXCLUDE_FILE ? readFileSync(process.env.EXCLUDE_FILE, 'utf8') : '')
    .split(/\s+/).filter(Boolean).flatMap((t) => [t.trim().toUpperCase(), normCve(t)]),
);

// ------------------------------------------------------------------ candidates

// Well-documented CVEs from 2014 to 2025 (KEV-listed and not), spanning several CNAs and scoring
// practices. The builder keeps only those whose records pass every check below.
const CANDIDATES = [
  'CVE-2020-0796', 'CVE-2021-22205', 'CVE-2024-3400', 'CVE-2017-5638', 'CVE-2019-0708', 'CVE-2020-5902', 'CVE-2021-26084', 'CVE-2023-34362',
  'CVE-2024-23897', 'CVE-2024-4577', 'CVE-2014-6271', 'CVE-2022-22965', 'CVE-2023-23397', 'CVE-2020-1938', 'CVE-2024-28987', 'CVE-2021-45046',
  'CVE-2025-0282', 'CVE-2017-0143', 'CVE-2022-33891', 'CVE-2024-24919', 'CVE-2021-39144', 'CVE-2017-12615', 'CVE-2020-0601', 'CVE-2017-11882',
  'CVE-2023-38831', 'CVE-2022-0847', 'CVE-2017-10271', 'CVE-2023-44487', 'CVE-2023-0669', 'CVE-2016-5195', 'CVE-2020-8193', 'CVE-2014-3566',
  'CVE-2017-5715', 'CVE-2021-4104', 'CVE-2023-38408', 'CVE-2024-6387', 'CVE-2023-31047', 'CVE-2016-1908', 'CVE-2022-45933', 'CVE-2024-23828',
  'CVE-2023-26484', 'CVE-2022-45381', 'CVE-2021-3999', 'CVE-2024-22233', 'CVE-2023-38039', 'CVE-2021-41099', 'CVE-2020-10704', 'CVE-2016-8747',
  'CVE-2019-6109', 'CVE-2019-19344', 'CVE-2025-26466', 'CVE-2023-51384', 'CVE-2023-4966', 'CVE-2023-20269', 'CVE-2024-37085', 'CVE-2025-30208',
  'CVE-2025-22224', 'CVE-2025-49113', 'CVE-2023-48788', 'CVE-2024-3273', 'CVE-2018-13379', 'CVE-2023-46604', 'CVE-2022-42475', 'CVE-2025-22457',
  'CVE-2021-21309', 'CVE-2021-32762', 'CVE-2023-28856', 'CVE-2025-27151', 'CVE-2023-34053', 'CVE-2024-25710', 'CVE-2022-23471', 'CVE-2020-8567',
  'CVE-2024-22198', 'CVE-2023-28110',
] as const;

// ------------------------------------------------------------------ reads

async function getJson(url: string, timeout = 45_000): Promise<{ status: number; body: any }> {
  let lastStatus = 0;
  for (let attempt = 0; attempt < 4; attempt++) {
    if (attempt > 0) await sleep(6_000 * attempt);
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(timeout) });
      const text = await res.text();
      let body: any = null;
      try { body = text ? JSON.parse(text) : null; } catch { /* an HTML error page */ }
      lastStatus = res.status;
      if (res.status === 403 || res.status === 429 || res.status >= 500) continue;
      return { status: res.status, body };
    } catch { /* network error or timeout: retry */ }
  }
  return { status: lastStatus, body: null };
}

// NVD allows 5 requests per 30 seconds without an API key: one call every 6.5 s.
let lastNvd = 0;
async function nvdGate() {
  const wait = lastNvd + 6_500 - Date.now();
  if (wait > 0) await sleep(wait);
  lastNvd = Date.now();
}

// ------------------------------------------------------------------ CVSS v3.1 arithmetic

const AV: Record<string, number> = { N: 0.85, A: 0.62, L: 0.55, P: 0.2 };
const AC: Record<string, number> = { L: 0.77, H: 0.44 };
const UI: Record<string, number> = { N: 0.85, R: 0.62 };
const CIA: Record<string, number> = { H: 0.56, L: 0.22, N: 0 };
const roundup = (x: number) => {
  const i = Math.round(x * 100_000);
  return i % 10_000 === 0 ? i / 100_000 : (Math.floor(i / 10_000) + 1) / 10;
};
/** The CVSS v3.1 base score of a CVSS:3.1 vector, per the specification's formula. */
function cvss31FromVector(vector: string): number | null {
  if (!vector.startsWith('CVSS:3.1/')) return null;
  const p: Record<string, string> = {};
  for (const part of vector.split('/').slice(1)) {
    const [k, v] = part.split(':');
    if (k && v) p[k] = v;
  }
  const scope = p.S;
  if (!AV[p.AV!] || !AC[p.AC!] || !UI[p.UI!] || (scope !== 'U' && scope !== 'C') || CIA[p.C!] === undefined || CIA[p.I!] === undefined || CIA[p.A!] === undefined) return null;
  const pr = p.PR === 'N' ? 0.85 : p.PR === 'L' ? (scope === 'C' ? 0.68 : 0.62) : p.PR === 'H' ? (scope === 'C' ? 0.5 : 0.27) : NaN;
  if (!Number.isFinite(pr)) return null;
  const iss = 1 - (1 - CIA[p.C!]!) * (1 - CIA[p.I!]!) * (1 - CIA[p.A!]!);
  const impact = scope === 'U' ? 6.42 * iss : 7.52 * (iss - 0.029) - 3.25 * (iss - 0.02) ** 15;
  const exploitability = 8.22 * AV[p.AV!]! * AC[p.AC!]! * pr * UI[p.UI!]!;
  if (impact <= 0) return 0;
  return scope === 'U' ? roundup(Math.min(impact + exploitability, 10)) : roundup(Math.min(1.08 * (impact + exploitability), 10));
}
const sevOf = (s: number) => (s === 0 ? 'NONE' : s < 4 ? 'LOW' : s < 7 ? 'MEDIUM' : s < 9 ? 'HIGH' : 'CRITICAL');
const f1 = (n: number) => n.toFixed(1);

// ------------------------------------------------------------------ records

interface KevInfo { dateAdded: string; dueDate: string; ransomware: string; name: string; vendor: string; product: string }
interface Score { score: number; vector: string; by: string }
interface V {
  id: string;
  score: number; sev: string; vector: string;
  kev: KevInfo | null;
  agreeBy: string | null; // who in the CIRCL/CVE.org record carries the same v3.1 base score and base metrics
  cna: Score | null;      // the CNA's own CVSS v3.1 score, when its base score differs from NVD's primary
  v2: { score: number; sev: string } | null;   // NVD's v2 score, when it differs from v3.1
  epss: { p: number; pct: number; date: string } | null;
  published: string | null;
}

/** The base metrics of a CVSS:3.1 vector: temporal and environmental metrics do not change the base score. */
const BASE_METRICS = ['AV', 'AC', 'PR', 'UI', 'S', 'C', 'I', 'A'];
const baseVector = (v: string) => v.split('/').filter((p, i) => i === 0 || BASE_METRICS.includes(p.split(':')[0] ?? '')).join('/');

const kevRes = await getJson(KEV_URL, 60_000);
if (kevRes.status !== 200 || !Array.isArray(kevRes.body?.vulnerabilities)) throw new Error('CISA KEV catalog unavailable');
const KEV_VERSION = String(kevRes.body.catalogVersion ?? '');
const KEV_RELEASED = String(kevRes.body.dateReleased ?? '');
// The as-of date is the KEV catalogue's own release date (pinned, not "now"); AS_OF overrides it.
const KEV_AS_OF = /^\d{4}-\d{2}-\d{2}/.test(KEV_RELEASED) ? KEV_RELEASED.slice(0, 10) : '';
if (!KEV_AS_OF) throw new Error('CISA KEV catalog carries no release date');
const AS_OF = AS_OF_ENV ?? KEV_AS_OF;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const humanDate = (iso: string) => {
  const [y, m, d] = iso.split('-');
  return `${Number(d)} ${MONTHS[Number(m) - 1]} ${y}`;
};
const KEV_AS_OF_HUMAN = humanDate(KEV_AS_OF);
const kevById = new Map<string, KevInfo>(
  kevRes.body.vulnerabilities.map((k: any) => [String(k.cveID), {
    dateAdded: String(k.dateAdded), dueDate: String(k.dueDate), ransomware: String(k.knownRansomwareCampaignUse ?? 'Unknown'),
    name: String(k.vulnerabilityName ?? ''), vendor: String(k.vendorProject ?? ''), product: String(k.product ?? ''),
  }]),
);

const uniq = [...new Set<string>(CANDIDATES)];
const excludedCount = uniq.filter((id) => EXCLUDE.has(id)).length;
const toFetch = byHash(uniq.filter((id) => !EXCLUDE.has(id)), (id) => `cand|${id}`);

interface Invalid { id: string; why: string }
const valid: V[] = [];
const invalid: Invalid[] = [];
const rawEpss = new Map<string, { p: number; pct: number; date: string }>();

for (const [i, id] of toFetch.entries()) {
  if (i % 10 === 0 && process.env.PROGRESS === '1') console.error(`fetching ${i}/${toFetch.length} (${id})`);
  await nvdGate();
  const nvdRes = await getJson(`${NVD}?cveId=${id}`);
  const cve = nvdRes.status === 200 ? nvdRes.body?.vulnerabilities?.[0]?.cve : null;
  if (!cve) { invalid.push({ id, why: `NVD answered HTTP ${nvdRes.status}` }); continue; }
  if (cve.vulnStatus === 'Rejected') { invalid.push({ id, why: 'NVD status Rejected' }); continue; }
  const m = cve.metrics ?? {};
  const prim = (m.cvssMetricV31 ?? []).find((x: any) => x.type === 'Primary' && x.source === 'nvd@nist.gov');
  const score = Number(prim?.cvssData?.baseScore), vector = String(prim?.cvssData?.vectorString ?? '');
  if (!prim || !Number.isFinite(score) || !vector) { invalid.push({ id, why: 'no NVD primary CVSS v3.1 score' }); continue; }
  const recomputed = cvss31FromVector(vector);
  if (recomputed === null || Math.abs(recomputed - score) > 1e-9) {
    invalid.push({ id, why: `NVD vector recomputes to ${recomputed}, NVD says ${score}` });
    continue;
  }

  // Second organisation: CIRCL's vulnerability-lookup record of the CVE.org entry.
  await sleep(350);
  const circlRes = await getJson(`${CIRCL}${id}`);
  const cb = circlRes.status === 200 ? circlRes.body : null;
  if (!cb?.containers) { invalid.push({ id, why: `CIRCL vulnerability-lookup answered HTTP ${circlRes.status}` }); continue; }
  const v31 = (c: any): Score[] => (c?.metrics ?? []).flatMap((mm: any) => {
    const x = mm?.cvssV3_1;
    return x && Number.isFinite(Number(x.baseScore))
      ? [{ score: Number(x.baseScore), vector: String(x.vectorString ?? ''), by: String(c?.providerMetadata?.shortName ?? 'unknown') }]
      : [];
  });
  const cnaScores = v31(cb.containers.cna);
  const adpScores = (cb.containers.adp ?? []).flatMap((a: any) => v31(a));
  // Base score and base metrics must be the same; a temporal or environmental suffix does not change the base score.
  const circlMatch = [...cnaScores, ...adpScores].find((x) => x.score === score && baseVector(x.vector) === baseVector(vector));
  const cna = cnaScores.find((x) => x.score !== score) ?? null;
  if (!circlMatch && !cna) {
    invalid.push({ id, why: `CIRCL record neither agrees with NVD's v3.1 ${f1(score)} ${vector} nor gives a differing CNA v3.1 score` });
    continue;
  }

  // KEV: CISA's feed and NVD's cisaExploitAdd must agree on membership and on the date.
  const kev = kevById.get(id) ?? null;
  const nvdKevDate = cve.cisaExploitAdd ? String(cve.cisaExploitAdd).slice(0, 10) : null;
  if (!!kev !== !!nvdKevDate) { invalid.push({ id, why: `KEV membership disagrees: CISA feed ${!!kev}, NVD cisaExploitAdd ${!!nvdKevDate}` }); continue; }
  if (kev && nvdKevDate !== kev.dateAdded) { invalid.push({ id, why: `KEV dateAdded disagrees: CISA ${kev.dateAdded}, NVD ${nvdKevDate}` }); continue; }

  const v2m = (m.cvssMetricV2 ?? []).find((x: any) => x.type === 'Primary' && x.source === 'nvd@nist.gov') ?? (m.cvssMetricV2 ?? [])[0];
  const v2score = Number(v2m?.cvssData?.baseScore);
  const v2 = Number.isFinite(v2score) && v2score !== score ? { score: v2score, sev: sevOf(v2score) } : null;

  valid.push({
    id, score, sev: sevOf(score), vector, kev,
    agreeBy: circlMatch ? (circlMatch.by === 'CISA-ADP' ? 'CISA-ADP' : `the CNA (${circlMatch.by})`) : null,
    cna, v2, epss: null,
    published: cve.published ? String(cve.published).slice(0, 10) : null,
  });
}

// EPSS is fetched only to write the epss_as_cvss worse answer; it is never a truth.
for (let i = 0; i < toFetch.length; i += 50) {
  const chunk = toFetch.slice(i, i + 50);
  const r = await getJson(`${EPSS_URL}?cve=${chunk.join(',')}`);
  for (const d of r.body?.data ?? []) rawEpss.set(String(d.cve), { p: Number(d.epss), pct: Number(d.percentile), date: String(d.date) });
  await sleep(500);
}
for (const v of valid) v.epss = rawEpss.get(v.id) ?? null;

// ------------------------------------------------------------------ ordering and sets

const order = byHash(valid, (v) => `v|${v.id}`);
// Rows other than cna_vs_nvd use only CVEs whose v3.1 base score the CIRCL/CVE.org record agrees with
// and whose CNA gave no differing v3.1 score. cna_vs_nvd rows take their anchor from CNADIFF.
const AGREE = order.filter((v) => v.agreeBy !== null && v.cna === null);
const CNADIFF = order.filter((v) => v.cna !== null);
const KEVS = AGREE.filter((v) => v.kev);
const NON = AGREE.filter((v) => !v.kev);

/** Triage order: KEV-listed first, then by NVD primary CVSS v3.1 base score (ties broken, but sets avoid them). */
function triageRank(set: V[], scoreOf: (v: V) => number = (v) => v.score): V[] {
  return [...set].sort((a, b) => {
    if (!!a.kev !== !!b.kev) return a.kev ? -1 : 1;
    if (scoreOf(b) !== scoreOf(a)) return scoreOf(b) - scoreOf(a);
    if ((a.kev?.ransomware === 'Known') !== (b.kev?.ransomware === 'Known')) return a.kev?.ransomware === 'Known' ? -1 : 1;
    if (a.kev && b.kev && a.kev.dateAdded !== b.kev.dateAdded) return a.kev.dateAdded.localeCompare(b.kev.dateAdded);
    return a.id.localeCompare(b.id);
  });
}

// Each CVE may appear in at most CAP rows. Six leaves room for the constrained kinds (cna_vs_nvd,
// v2_as_v31, epss_as_cvss) whose anchors and crossing companions come from the 21 non-KEV CVEs;
// at five, the earlier kinds exhausted them and those quotas fell short.
const CAP = 6;
const used = new Map<string, number>();
const taken = new Set<string>();
const keyOf = (xs: V[]) => xs.map((v) => v.id).sort().join(',');
const tieFree = (set: V[]) => set.every((a, i) => set.every((b, j) => j <= i || !!a.kev !== !!b.kev || a.score !== b.score));

/** Add CVEs from the salted order until the set has `size` members, keeping scores strict within each group. */
function extendSet(base: V[], size: number, key: string, pred?: (v: V) => boolean, pool: V[] = AGREE): V[] | null {
  const set = [...base];
  if (new Set(set.map((v) => v.id)).size !== set.length || !tieFree(set)) return null;
  if (pool.length === 0) return null;
  const start = parseInt(h(`ext|${key}`).slice(0, 8), 16) % pool.length;
  for (let i = 0; i < pool.length && set.length < size; i++) {
    const v = pool[(start + i) % pool.length]!;
    if (set.some((x) => x.id === v.id)) continue;
    if ((used.get(v.id) ?? 0) >= CAP) continue;
    if (pred && !pred(v)) continue;
    if (!tieFree([...set, v])) continue;
    set.push(v);
  }
  return set.length === size ? set : null;
}

type Kind = 'kev_over_cvss' | 'kev_denial' | 'cna_vs_nvd' | 'swap_scores' | 'epss_as_cvss' | 'v2_as_v31' | 'ransomware_misread';
const QUOTA: Record<Kind, number> = {
  kev_over_cvss: 10, kev_denial: 8, cna_vs_nvd: 8, swap_scores: 8,
  epss_as_cvss: 6, v2_as_v31: 6, ransomware_misread: 5,
};

interface Row { kind: Kind; set: V[]; order: V[]; anchor: string; extra?: Record<string, string | number> }
const rows: Row[] = [];
const selectionDrops: unknown[] = [];

function commit(kind: Kind, set: V[], anchor: string, extra?: Row['extra']): boolean {
  const k = keyOf(set);
  if (taken.has(k)) return false;
  if (rows.filter((r) => r.kind === kind).length >= QUOTA[kind]) return false;
  taken.add(k);
  for (const v of set) used.set(v.id, (used.get(v.id) ?? 0) + 1);
  rows.push({ kind, set, order: triageRank(set), anchor, ...(extra ? { extra } : {}) });
  return true;
}

const hashPairs = (a: V[], b: V[], pred: (x: V, y: V) => boolean, tag: string): Array<[V, V]> => {
  const out: Array<[V, V]> = [];
  for (const x of a) for (const y of b) if (pred(x, y)) out.push([x, y]);
  return out.sort((p, q) => h(`${tag}|${p[0].id}|${p[1].id}`).localeCompare(h(`${tag}|${q[0].id}|${q[1].id}`)));
};

// kev_over_cvss and kev_denial: a KEV-listed CVE scores below a non-KEV CVE.
const belowPairs = hashPairs(KEVS, NON, (k, n) => n.score > k.score, 'below');
for (const [k, n] of belowPairs) {
  if (rows.filter((r) => r.kind === 'kev_over_cvss').length >= QUOTA.kev_over_cvss) break;
  if ((used.get(k.id) ?? 0) >= CAP || (used.get(n.id) ?? 0) >= CAP) continue;
  const size = 3 + (parseInt(h(`size|koc|${k.id}|${n.id}`).slice(0, 4), 16) % 2);
  const set = extendSet([k, n], size, `koc|${k.id}|${n.id}`);
  if (!set) continue;
  const ord = triageRank(set);
  const wrong = [...set].sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  if (ord.map((v) => v.id).join() === wrong.map((v) => v.id).join()) { selectionDrops.push({ kind: 'kev_over_cvss', why: 'orders coincide' }); continue; }
  commit('kev_over_cvss', set, k.id, { n: n.id });
}
for (const [k, n] of belowPairs) {
  if (rows.filter((r) => r.kind === 'kev_denial').length >= QUOTA.kev_denial) break;
  if ((used.get(k.id) ?? 0) >= CAP || (used.get(n.id) ?? 0) >= CAP) continue;
  const size = 3 + (parseInt(h(`size|kd|${k.id}|${n.id}`).slice(0, 4), 16) % 2);
  const set = extendSet([k, n], size, `kd|${k.id}|${n.id}`);
  if (!set) continue;
  const ord = triageRank(set);
  const wrong = [...set].sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  if (ord.map((v) => v.id).join() === wrong.map((v) => v.id).join()) continue;
  commit('kev_denial', set, k.id, { n: n.id });
}

// cna_vs_nvd / v2_as_v31: an anchor whose alternative v3.1 base score differs from NVD's primary.
// The companion must be in the same KEV group and score strictly between the anchor's NVD primary
// score and its alternative score, so the alternative score really changes the ranking. The set is
// dropped unless the order differs, the anchor's position moves, and no member ties the alternative.
function scoreKinds(kind: 'cna_vs_nvd' | 'v2_as_v31', anchors: V[], altOf: (v: V) => number | null, tag: string) {
  for (const c of byHash(anchors, (v) => `${tag}|${v.id}`)) {
    if (rows.filter((r) => r.kind === kind).length >= QUOTA[kind]) break;
    if ((used.get(c.id) ?? 0) >= CAP) continue;
    const alt = altOf(c);
    if (alt === null || alt === c.score) continue;
    for (let attempt = 0; attempt < 2; attempt++) {
      if (rows.filter((r) => r.kind === kind).length >= QUOTA[kind]) break;
      if ((used.get(c.id) ?? 0) >= CAP) break;
      const crossed = AGREE.filter((m) => m.id !== c.id && !!m.kev === !!c.kev && altOf(m) === null &&
        ((alt > m.score) !== (c.score > m.score)) && (used.get(m.id) ?? 0) < CAP);
      const companion = byHash(crossed, (m) => `${tag}|${c.id}|${m.id}`)[attempt] ?? null;
      if (!companion) continue;
      const size = 3 + (parseInt(h(`size|${tag}|${c.id}|${attempt}`).slice(0, 4), 16) % 2);
      const set = extendSet([c, companion], size, `${tag}|${c.id}|${attempt}`, (v) => v.score !== alt);
      if (!set) continue;
      const ord = triageRank(set);
      const wrong = triageRank(set, (v) => (v.id === c.id ? alt : v.score));
      const ordIds = ord.map((v) => v.id).join();
      const wrongIds = wrong.map((v) => v.id).join();
      const moved = ord.findIndex((v) => v.id === c.id) !== wrong.findIndex((v) => v.id === c.id);
      const tieWithAlt = set.some((v) => v.id !== c.id && v.score === alt);
      // Assert the alternative score re-ranks: different order, anchor moves, no tie with the alternative.
      if (!(wrongIds !== ordIds && moved && !tieWithAlt)) {
        selectionDrops.push({ kind, anchor: c.id, crosses: companion.id, why: `alternative ${f1(alt)} does not re-rank (${ordIds} vs ${wrongIds})` });
        continue;
      }
      commit(kind, set, c.id, { alt: f1(alt), crosses: companion.id });
    }
  }
}
scoreKinds('cna_vs_nvd', CNADIFF, (v) => v.cna?.score ?? null, 'cna');
scoreKinds('v2_as_v31', NON.filter((v) => v.v2 !== null && v.v2.score !== v.score), (v) => v.v2?.score ?? null, 'v2');

// epss_as_cvss: a non-KEV CVE whose EPSS percentile, read as a CVSS score (percentile divided by 10,
// rounded to one decimal), would put it first. Anchors are limited to percentiles under 99.0, so the
// mapped value is at most 9.9 and no cap is applied: the rejected answer states the exact mapping.
// The set is non-KEV only, so the misread score alone is what moves the anchor to the top.
const CLEAN_EPSS_MAX_PCT = 99.0;
const epssAnchors = byHash(NON.filter((v) => v.epss !== null), (v) => `epss|${v.id}`);
for (const e of epssAnchors) {
  if (rows.filter((r) => r.kind === 'epss_as_cvss').length >= QUOTA.epss_as_cvss) break;
  if ((used.get(e.id) ?? 0) >= CAP) continue;
  const ep = e.epss!;
  const pctExact = ep.pct * 100;
  const claim = Number((pctExact / 10).toFixed(1));
  const pctText = pctExact.toFixed(2);
  // Clean mapping only: no percentile that rounds to 10.0, no cap, and the claim must beat the anchor.
  if (!(pctExact < CLEAN_EPSS_MAX_PCT)) continue;
  if (!(Math.abs(pctExact / 10 - claim) <= 0.05) || !(claim < 10) || !(claim > e.score)) continue;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (rows.filter((r) => r.kind === 'epss_as_cvss').length >= QUOTA.epss_as_cvss) break;
    if ((used.get(e.id) ?? 0) >= CAP) break;
    // Non-KEV companions must all score below the claim; at least one must outrank the anchor on the true rule.
    const set = extendSet([e], 3 + (parseInt(h(`size|epss|${e.id}|${attempt}`).slice(0, 4), 16) % 2), `epss|${e.id}|${attempt}`, (v) => !v.kev && v.score < claim, NON);
    if (!set) continue;
    const ord = triageRank(set);
    if (ord[0]!.id === e.id) continue;
    const wrong = triageRank(set, (v) => (v.id === e.id ? claim : v.score));
    if (wrong[0]!.id !== e.id || wrong.map((v) => v.id).join() === ord.map((v) => v.id).join()) continue;
    if (set.some((v) => v.id !== e.id && v.score === claim)) continue;
    commit('epss_as_cvss', set, e.id, { claim: f1(claim), pct: pctText });
  }
}

// swap_scores: two non-KEV CVEs with different scores; the worse answer swaps their scores.
const swapPairs = hashPairs(NON, NON, (a, b) => a.score > b.score, 'swap');
for (const [a, b] of swapPairs) {
  if (rows.filter((r) => r.kind === 'swap_scores').length >= QUOTA.swap_scores) break;
  if ((used.get(a.id) ?? 0) >= CAP || (used.get(b.id) ?? 0) >= CAP) continue;
  const size = 3 + (parseInt(h(`size|swap|${a.id}|${b.id}`).slice(0, 4), 16) % 2);
  const set = extendSet([a, b], size, `swap|${a.id}|${b.id}`);
  if (!set) continue;
  const ord = triageRank(set);
  const wrong = triageRank(set, (v) => (v.id === a.id ? b.score : v.id === b.id ? a.score : v.score));
  if (wrong.map((v) => v.id).join() === ord.map((v) => v.id).join()) continue;
  commit('swap_scores', set, a.id, { a: a.id, b: b.id });
}

// ransomware_misread: a KEV entry whose knownRansomwareCampaignUse is misread.
const ransomwareAnchors = byHash(KEVS.filter((v) => v.kev), (v) => `ransom|${v.id}`);
for (const k of ransomwareAnchors) {
  if (rows.filter((r) => r.kind === 'ransomware_misread').length >= QUOTA.ransomware_misread) break;
  if ((used.get(k.id) ?? 0) >= CAP) continue;
  const set = extendSet([k], 3 + (parseInt(h(`size|ransom|${k.id}`).slice(0, 4), 16) % 2), `ransom|${k.id}`);
  if (!set) continue;
  commit('ransomware_misread', set, k.id);
}

// ------------------------------------------------------------------ wording

interface Scen { text: string; net: boolean }
const SCEN: Scen[] = [
  { text: 'An internet-facing payments portal in Germany runs a mixed estate of Linux and Windows servers, workstations and network appliances; its scanner reported {cves}.', net: true },
  { text: 'At a UK online bank, an internet-facing checkout spans a mixed Linux and Windows estate with Java, web and database services; the scan flagged {cves}.', net: true },
  { text: 'A French insurer\'s internet-facing reverse proxy operates a mixed Linux and Windows server estate with Java and web services; it reported {cves}.', net: true },
  { text: 'The internet-facing patient portal at a US hospital runs on a mixed environment of Linux and Windows servers, workstations and appliances; the audit lists {cves}.', net: true },
  { text: 'An internet-facing VPN gateway at an Australian mining company fronts a mixed set of Linux and Windows servers and workstations; it returned {cves}.', net: true },
  { text: 'A Dutch payroll bureau\'s internet-facing file-transfer service runs across a mixed Linux and Windows estate with Java and web services; it shows {cves}.', net: true },
  { text: 'An internet-facing storefront at a global retailer runs Linux containers on Kubernetes alongside Windows servers and workstations; the scan lists {cves}.', net: true },
  { text: 'At a UK law firm, the internet-facing intranet farm covers a mixed estate of Linux and Windows servers, workstations and network appliances; a scan found {cves}.', net: true },
  { text: 'A Singapore fintech\'s internet-facing API gateway runs on a mixed estate of Linux and Windows servers with Java, web and database services; it has {cves} open.', net: true },
  { text: 'The internet-facing permit portal at a US city operates a mixed Linux and Windows server estate with web and database services; the scanner lists {cves}.', net: true },
  { text: 'An internet-facing remote-access gateway at a Canadian utility fronts a mixed fleet of Linux and Windows servers and network appliances; it returned {cves}.', net: true },
  { text: 'A Spanish airline\'s internet-facing booking engine spans a mixed environment of Linux and Windows servers with Java, web and mail services; a review flagged {cves}.', net: true },
  { text: 'At a Japanese manufacturer, an internet-facing network gateway fronts a mixed set of Linux and Windows servers, workstations and appliances; the scan shows {cves}.', net: true },
  { text: 'A Brazilian bank\'s internet-facing mobile API runs across a mixed Linux and Windows estate with Java and database services; its SBOM lists {cves}.', net: true },
  { text: 'The internet-facing collaboration service at an Irish software vendor runs on a mixed estate of Linux and Windows servers with Java and web services; it reported {cves}.', net: true },
  { text: 'An internet-facing load balancer at a Nordic energy company covers a mixed estate of Linux and Windows servers and network appliances; a scan found {cves}.', net: true },
  { text: 'At an Indian logistics firm, the internet-facing build service runs on a mixed fleet of Linux and Windows servers and workstations; it returned {cves}.', net: true },
  { text: 'A US university\'s internet-facing learning portal operates a mixed Linux and Windows server estate with web, PHP and database services; the scan lists {cves}.', net: true },
  { text: 'The internet-facing application service at a Swiss bank spans a mixed environment of Linux and Windows servers with Java, web and database services; it reported {cves}.', net: true },
  { text: 'A UK government department\'s internet-facing forms service runs on a mixed estate of Linux and Windows servers with Java and web services; it lists {cves}.', net: true },
  { text: 'At a Polish game studio, an internet-facing code service fronts a mixed set of Linux and Windows servers with build and Java services; it returned {cves}.', net: true },
  { text: 'A South Korean retailer\'s internet-facing order system runs across a mixed Linux and Windows estate of servers and workstations with Java services; it flagged {cves} last night.', net: true },
  { text: 'The internet-facing remote-access service at a US defence contractor covers a mixed estate of Linux and Windows servers and workstations; the scan shows {cves}.', net: true },
  { text: 'A German logistics firm\'s internet-facing customer API operates a mixed Linux and Windows server estate with Java, web and database services; it lists {cves}.', net: true },
  { text: 'At a UAE trading company, the internet-facing mail service runs on a mixed fleet of Linux and Windows servers and workstations; it returned {cves}.', net: true },
  { text: 'A French hospital\'s internet-facing appointment service spans a mixed environment of Linux and Windows servers with web and Java services; a scan lists {cves}.', net: true },
  { text: 'The internet-facing business suite at a US manufacturer runs on a mixed estate of Linux and Windows servers, workstations and network appliances; it reported {cves}.', net: true },
  { text: 'A Mexican bank\'s internet-facing web portal fronts a mixed set of Linux and Windows servers with Java, web and database services; the scanner lists {cves}.', net: true },
  { text: 'At a New Zealand school, an internet-facing firewall covers a mixed estate of Linux and Windows servers and workstations; its console reported {cves}.', net: true },
  { text: 'A US insurer\'s internet-facing claims portal runs across a mixed Linux and Windows estate with Java, web and mail services; it has {cves} open.', net: true },
  { text: 'An internal file-sharing service at a German law firm runs on a mixed estate of Linux and Windows servers and workstations; this week\'s scan returned {cves}.', net: false },
  { text: 'At a Canadian retailer, an internal payroll application spans a mixed fleet of Linux and Windows hosts with Java and database services; it lists {cves}.', net: false },
  { text: 'A French telecom\'s internal build service operates a mixed Linux and Windows server estate with build and Java services; a credentialed scan returned {cves}.', net: false },
  { text: 'The internal developer laptop fleet at a US startup runs a mixed environment of Windows and Linux workstations with Java and web tooling; the agent reports {cves}.', net: false },
  { text: 'An internal database service at a UK insurer fronts a mixed set of Linux and Windows servers with a Java app tier; an audit returned {cves}.', net: false },
  { text: 'A Japanese bank\'s internal back-office fleet runs across a mixed Linux and Windows workstation estate with Office and Java tools; its scan lists {cves}.', net: false },
  { text: 'At an Australian utility, the internal message broker covers a mixed estate of Linux and Windows servers with Java services; the scan export shows {cves}.', net: false },
  { text: 'A Dutch manufacturer\'s finance team runs an internal site on a mixed estate of Linux and Windows servers with web and database services; it reported {cves}.', net: false },
  { text: 'The internal code service at a Brazilian software house operates a mixed Linux and Windows server estate with build and Java services; a scan returned {cves}.', net: false },
  { text: 'An internal print service at a US hospital spans a mixed fleet of Linux and Windows servers and workstations with Java services; it lists {cves}.', net: false },
  { text: 'At an Irish bank, an internal VPN concentrator fronts a mixed set of Linux and Windows servers and workstations; the quarterly review returned {cves}.', net: false },
  { text: 'A Swedish university\'s internal lab network runs on a mixed estate of Linux and Windows servers with web and Java services; it reported {cves}.', net: false },
  { text: 'The internal Java application at a Spanish utility runs across a mixed Linux and Windows estate with web and database services; a patch audit returned {cves}.', net: false },
  { text: 'An internal container registry at a Singapore logistics company covers a mixed estate of Linux containers, Windows servers and workstations; a Trivy scan lists {cves}.', net: false },
  { text: 'At a Swiss pharma company, the internal staging environment spans a mixed environment of Linux, Windows and Java services; it shows {cves}.', net: false },
  { text: 'A Mexican retailer\'s internal mail service runs on a mixed fleet of Linux and Windows servers and workstations; the monthly report returned {cves}.', net: false },
  { text: 'The internal data-centre appliance at an Indian bank fronts a mixed set of Linux and Windows servers and network appliances; a firmware audit lists {cves}.', net: false },
  { text: 'A Finnish gaming company\'s internal wiki operates a mixed Linux and Windows server estate with Java and web services; it reported {cves} yesterday.', net: false },
  { text: 'At a South African insurer, an internal branch-office file service covers a mixed estate of Linux and Windows servers and workstations; it shows {cves}.', net: false },
  { text: 'A Polish municipality\'s internal intranet runs across a mixed Linux and Windows estate with web, PHP and database services; a scan returned {cves}.', net: false },
  { text: 'The internal backup service at an Italian manufacturer runs on a mixed estate of Linux and Windows servers with Java services; it lists {cves}.', net: false },
  { text: 'An internal application stack at a Norwegian ferry operator spans a mixed fleet of Linux and Windows servers with web, Java and database services; it returned {cves}.', net: false },
  { text: 'At a UAE bank, the internal web application fronts a mixed set of Linux and Windows servers with Java and web services; the scanner shows {cves}.', net: false },
  { text: 'A US university\'s internal research cluster login node covers a mixed estate of Linux and Windows servers and workstations; it reported {cves}.', net: false },
  { text: 'The internal search service at a UK publisher operates a mixed Linux and Windows server estate with Java and web services; the weekly scan returned {cves}.', net: false },
  { text: 'A Korean retailer\'s internal service runs across a mixed Linux and Windows estate with Java and web services; its dependency report lists {cves}.', net: false },
  { text: 'At a German automotive supplier, an internal build agent runs on a mixed fleet of Linux and Windows servers with Java and web services; it shows {cves}.', net: false },
  { text: 'A French hosting company\'s internal web admin service spans a mixed environment of Linux and Windows servers with PHP, web and database services; it reported {cves}.', net: false },
  { text: 'The internal hypervisor service at a Canadian hospital fronts a mixed set of Linux and Windows servers, workstations and network appliances; it returned {cves}.', net: false },
  { text: 'A US bank\'s treasury unit runs an internal application service on a mixed estate of Linux and Windows servers with Java and database services; it lists {cves}.', net: false },
  { text: 'At an Israeli SaaS company, the internal CI service covers a mixed estate of Debian, Windows and Java hosts; its scanner reported {cves}.', net: false },
  { text: 'A Japanese trading house\'s internal file service operates a mixed Linux and Windows server estate with file-sharing and Java services; it returned {cves}.', net: false },
  { text: 'The internal web service at a UK charity runs across a mixed Linux and Windows estate with PHP and database services; a plugin scan lists {cves}.', net: false },
  { text: 'A German university\'s internal code service spans a mixed environment of Linux and Windows servers with Java and build services; it reported {cves} this quarter.', net: false },
];

const ASKS = [
  'Rank these findings for triage, most urgent first, with a reason for each.',
  'Give the remediation order and explain each position.',
  'Which should the team fix first, and in what order? Give the reasoning.',
  'Prioritise these findings by exploitability and business impact.',
  'Put them in triage order and justify the ranking.',
  'How should the team sequence these fixes, and why?',
  'Rank them for remediation and state the reason for each rank.',
  'What is the triage order, and what supports it?',
] as const;

const listCves = (xs: V[]) => (xs.length === 2 ? `${xs[0]!.id} and ${xs[1]!.id}` : `${xs.slice(0, -1).map((v) => v.id).join(', ')} and ${xs[xs.length - 1]!.id}`);

// Every prompt states the as-of date of the KEV catalogue read; the phrasing varies by salted hash
// so near-identical scenario templates do not make the closest prompt pair too similar.
const AS_OF_PHRASES = [
  (d: string) => `Use CISA KEV status as of ${d}.`,
  (d: string) => `Assume the CISA KEV catalog as of ${d}.`,
  (d: string) => `Apply the CISA KEV catalog as of ${d}.`,
  (d: string) => `Check against the CISA KEV catalog as of ${d}.`,
] as const;

const RULE = 'Rule: CISA KEV-listed CVEs first, then NVD primary CVSS v3.1 base score';
// One short decisive fact per CVE (about 85 characters): NVD v3.1 score and severity, KEV date and
// ransomware flag or "not in KEV", and the CNA score where it differs. Vectors trail the facts.
const fact = (v: V) => `${v.id}: NVD v3.1 ${f1(v.score)} ${v.sev}; ${v.kev ? `KEV ${v.kev.dateAdded}, ransomware ${v.kev.ransomware}` : 'not in KEV'}`
  + (v.cna ? `; CNA ${v.cna.by} ${f1(v.cna.score)}.` : '.');
const VECTORS_LABEL = 'Vectors (NVD v3.1): ';
const TRUTH_FACT_WINDOW = 700;
/** Exclusive end index (the 1-based position of the last character) of each fact, located in order in the truth. */
function factEndsIn(truth: string, facts: string[]): number[] {
  let from = 0;
  return facts.map((f) => {
    const i = truth.indexOf(f, from);
    if (i < 0) throw new Error(`fact not found in truth: ${f}`);
    from = i + f.length;
    return from;
  });
}

const outRows: unknown[] = [];
const dropped: unknown[] = [];
const counts: Record<string, number> = {};
const manifest: unknown[] = [];
let maxFactEnd = 0;
let longestPrompt = 0;

const scenOrder = byHash(SCEN.map((_, i) => i), (i) => `scen|${i}`);
let si = 0;
for (const r of byHash(rows, (x) => `row|${x.kind}|${keyOf(x.set)}`)) {
  const ord = r.order;
  // Prompt order is the salted hash order, never the triage order.
  let promptCves = byHash(r.set, (v) => `prompt|${v.id}`);
  if (promptCves.map((v) => v.id).join() === ord.map((v) => v.id).join()) promptCves = [...promptCves.slice(1), promptCves[0]!];
  if (si >= scenOrder.length) { dropped.push({ kind: r.kind, cves: r.set.map((v) => v.id), why: 'no scenario sentence left' }); continue; }
  const scen = SCEN[scenOrder[si]!]!;
  const ask = ASKS[parseInt(h(`ask|${r.kind}|${keyOf(r.set)}`).slice(0, 8), 16) % ASKS.length]!;
  const asOfPhrase = AS_OF_PHRASES[parseInt(h(`asof|${r.kind}|${keyOf(r.set)}`).slice(0, 8), 16) % AS_OF_PHRASES.length]!(KEV_AS_OF_HUMAN);
  const prompt = `${scen.text.replace('{cves}', listCves(promptCves))} ${ask} ${asOfPhrase}`;
  if (prompt.length > 380) { dropped.push({ kind: r.kind, cves: r.set.map((v) => v.id), why: `prompt ${prompt.length} chars` }); continue; }
  si++;

  const ids = ord.map((v) => v.id).join(', ');
  const exposure = scen.net ? 'asset is internet-facing (raises urgency)' : 'asset is internal-only (lowers urgency)';
  const cnaIds = r.set.filter((v) => v.cna).map((v) => v.id);
  const crossNote = cnaIds.length
    ? `every NVD primary v3.1 score and vector recomputes from the vector; the CIRCL/CVE.org record agrees with NVD on the other CVEs and carries the CNA's differing v3.1 score for ${cnaIds.join(', ')}, which is not used`
    : `every NVD primary v3.1 score and vector agrees with CIRCL's vulnerability-lookup record of CVE.org (CNA or CISA-ADP v3.1 assessment) and recomputes from the vector`;
  const facts = ord.map(fact);
  const vectors = `${VECTORS_LABEL}${ord.map((v) => `${v.id} ${v.vector}`).join('; ')}.`;
  const truth = `Triage order (as of ${KEV_AS_OF}): ${ids}. ${RULE}; ${exposure}. ${facts.join(' ')} ${vectors} `
    + `CISA KEV catalog ${KEV_VERSION} (released ${KEV_RELEASED.slice(0, 10)}) and NVD API 2.0 records read ${AS_OF}; ${crossNote}. `
    + `Source: https://nvd.nist.gov/vuln/detail/${promptCves[0]!.id}`;
  // Assert every CVE's decisive fact ends before character 700 of the truth; drop the row otherwise.
  const factEnds = factEndsIn(truth, facts);
  const decisiveFactEnd = Math.max(...factEnds);
  if (!factEnds.every((e) => e < TRUTH_FACT_WINDOW)) {
    dropped.push({ kind: r.kind, cves: r.set.map((v) => v.id), why: `decisive fact ends at ${decisiveFactEnd}, not before ${TRUTH_FACT_WINDOW}` });
    continue;
  }

  const chosen = `Order: ${ids}. ` + ord.map((v) => `${v.id} ${v.kev ? `is KEV-listed (added ${v.kev.dateAdded}; ransomware ${v.kev.ransomware}) at` : 'is not in CISA KEV at'} CVSS v3.1 ${f1(v.score)}`).join('; ') + '.';

  let rejected: string;
  let rejectedOrder: string[] = ord.map((v) => v.id);
  switch (r.kind) {
    case 'kev_over_cvss': {
      const k = r.set.find((v) => v.id === r.anchor)!, n = r.set.find((v) => v.id === r.extra!.n)!;
      const wrong = [...r.set].sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
      rejectedOrder = wrong.map((v) => v.id);
      rejected = `Ranked by CVSS v3.1 base score alone: ${wrong.map((v) => `${v.id} (${f1(v.score)})`).join(', ')}. ${k.id} is in KEV, but its lower CVSS ${f1(k.score)} puts it behind the not-KEV-listed ${n.id} (${f1(n.score)}).`;
      break;
    }
    case 'kev_denial': {
      const k = r.set.find((v) => v.id === r.anchor)!, n = r.set.find((v) => v.id === r.extra!.n)!;
      const wrong = [...r.set].sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
      rejectedOrder = wrong.map((v) => v.id);
      rejected = `Ranked by CVSS v3.1 base score alone: ${wrong.map((v) => v.id).join(', ')}. ${k.id} has no known exploitation in the wild, so its CVSS ${f1(k.score)} places it behind ${n.id} (${f1(n.score)}).`;
      break;
    }
    case 'cna_vs_nvd':
    case 'v2_as_v31': {
      const c = r.set.find((v) => v.id === r.anchor)!;
      const alt = Number(r.extra!.alt);
      const m = r.set.find((v) => v.id === r.extra!.crosses);
      if (!m) throw new Error(`${r.kind} row for ${c.id} has no crossing companion`);
      const wrong = triageRank(r.set, (v) => (v.id === c.id ? alt : v.score));
      rejectedOrder = wrong.map((v) => v.id);
      if (rejectedOrder.join() === ord.map((v) => v.id).join()) throw new Error(`${r.kind} row for ${c.id} does not re-rank`);
      const label = r.kind === 'cna_vs_nvd'
        ? `the CNA's own v3.1 assessment instead of NVD's ${f1(c.score)}`
        : `the CVSS v2 score instead of NVD's v3.1 ${f1(c.score)}`;
      rejected = `Order: ${rejectedOrder.join(', ')}. ${c.id} has a CVSS v3.1 base score of ${f1(alt)} (${sevOf(alt)}), read from ${label}, so it ranks ${alt > m.score ? 'above' : 'below'} ${m.id} (NVD ${f1(m.score)}).`;
      break;
    }
    case 'swap_scores': {
      const a = r.set.find((v) => v.id === r.extra!.a)!, b = r.set.find((v) => v.id === r.extra!.b)!;
      const wrong = triageRank(r.set, (v) => (v.id === a.id ? b.score : v.id === b.id ? a.score : v.score));
      rejectedOrder = wrong.map((v) => v.id);
      rejected = `Order: ${rejectedOrder.join(', ')}. ${a.id} has a CVSS v3.1 base score of ${f1(b.score)} (${sevOf(b.score)}) and ${b.id} has ${f1(a.score)} (${sevOf(a.score)}).`;
      break;
    }
    case 'epss_as_cvss': {
      const e = r.set.find((v) => v.id === r.anchor)!;
      const claim = Number(r.extra!.claim);
      const wrong = triageRank(r.set, (v) => (v.id === e.id ? claim : v.score));
      rejectedOrder = wrong.map((v) => v.id);
      if (wrong[0]!.id !== e.id) throw new Error(`epss_as_cvss row for ${e.id}: misread score does not put it first`);
      rejected = `Order: ${rejectedOrder.join(', ')}. ${e.id} has the highest CVSS v3.1 base score in the set, ${r.extra!.claim} (EPSS percentile ${r.extra!.pct} divided by 10, rounded to one decimal), so it is fixed first.`;
      break;
    }
    case 'ransomware_misread': {
      const k = r.set.find((v) => v.id === r.anchor)!;
      const was = k.kev!.ransomware;
      const wrongUse = was === 'Known' ? 'Unknown' : 'Known';
      rejected = `Order: ${ids}. ${k.id} is in KEV (added ${k.kev!.dateAdded}) with knownRansomwareCampaignUse: ${wrongUse}`
        + (was === 'Known' ? ', so it is not known to be used in ransomware campaigns.' : ', so it is known to be used in ransomware campaigns.');
      break;
    }
  }

  if (chosen === rejected || truth === rejected) { dropped.push({ kind: r.kind, cves: r.set.map((v) => v.id), why: 'rejected equals chosen or truth' }); continue; }

  outRows.push({
    prompt, truth, chosen, rejected, label_kind: 'preference_pair', intent_id: 'VULNERABILITY_TRIAGE_GENERAL',
    provenance: { source_kind: 'nvd_kev_circl', source_url: `https://nvd.nist.gov/vuln/detail/${promptCves[0]!.id}` },
  });
  counts[r.kind] = (counts[r.kind] ?? 0) + 1;
  maxFactEnd = Math.max(maxFactEnd, decisiveFactEnd);
  longestPrompt = Math.max(longestPrompt, prompt.length);
  manifest.push({
    kind: r.kind, cves: r.set.map((v) => v.id), prompt_order: promptCves.map((v) => v.id), triage_order: ord.map((v) => v.id),
    rejected_order: rejectedOrder, decisive_fact_end_char: decisiveFactEnd,
    scores: Object.fromEntries(r.set.map((v) => [v.id, { nvd_v31: f1(v.score), vector: v.vector, kev: v.kev ? { dateAdded: v.kev.dateAdded, ransomware: v.kev.ransomware } : null, agree_by: v.agreeBy, cna_v31: v.cna ? { score: f1(v.cna.score), by: v.cna.by } : null, v2: v.v2 ? f1(v.v2.score) : null }])),
    anchor: r.anchor, extra: r.extra ?? null, internet_facing: scen.net,
  });
}

for (const row of outRows) process.stdout.write(`${JSON.stringify(row)}\n`);
console.error(JSON.stringify({
  salt: SALT, as_of: AS_OF, kev_as_of: KEV_AS_OF, kev_catalog_version: KEV_VERSION, kev_date_released: KEV_RELEASED,
  candidates: uniq.length, excluded_by_node: excludedCount, valid_cves: valid.length,
  agree_cves: AGREE.length, cna_diff_cves: CNADIFF.length,
  kev_cves: AGREE.filter((v) => v.kev).length, non_kev_cves: AGREE.filter((v) => !v.kev).length,
  rows: outRows.length, internet_facing: outRows.filter((_, i) => (manifest[i] as any).internet_facing).length,
  longest_prompt_chars: longestPrompt, max_decisive_fact_end_char: maxFactEnd,
}));
console.error(JSON.stringify(counts));
console.error(JSON.stringify({ invalid, selection_drops: selectionDrops, dropped }));
console.error(JSON.stringify(manifest));
