/**
 * One RESEARCH_QUERY answer about a Queensland gold working from the GSQ's
 * open company exploration reports: find the working, find the reports that
 * name it or whose mapped area covers it, rank them, and say so plainly.
 *
 * Deterministic for identical portal state: every list is fully sorted with
 * the report number as the last tie-break, numbers are integers, coordinates
 * are decimal strings as MINOCC returns them, and nothing in the response
 * depends on the clock.
 */
import { parseQuestion, titled, type ParsedQuestion } from './question.js';
import { generalAnswer } from './general.js';
import {
  bySite, byTitle, details, goldRank, localityTown, NEAR_UDEG, PORTAL, reportApi, reportPage, resolveSite,
  type Hit, type ReportDetail, type Site, type SiteMatch,
} from './gsq.js';

/** Reports listed in the structured rows and sources, and in the answer text. */
export const LIST_ROWS = 10;
export const LIST_IN_ANSWER = 5;
/** Leading reports whose full records (holder, area polygon) are read, to put those whose mapped area contains the site first. */
export const DETAIL_POOL = 30;
const MAX_TITLE = 160;

export interface ReportRow {
  record_type: 'company_report';
  record_id: string; // CR020747
  cr_number: number; // 20747
  title: string;
  year: number | null;
  holder: string | null;
  tenure: string | null;
  report_type: string | null;
  commodities: string[];
  /** contains_site_point when the report's mapped area contains the site; otherwise how it matched, in words. */
  relation: string;
  source_url: string;
  api_url: string;
  source_title: string;
}

export interface ResearchAnswer {
  answer: string;
  brief: string;
  sources: string[];
  source_count: number;
  question: string;
  in_scope: boolean;
  /** Set when the answer is the model's own knowledge (general.ts), not GSQ records. */
  answered_by?: string;
  site_no?: number;
  company_reports_found: number;
  company_reports_naming_working: number;
  exploration: ReportRow[];
  matched_by?: Record<string, unknown>;
  dataset?: Record<string, unknown>;
  caveats?: string[];
}

export const DATASET = {
  name: 'Geological Survey of Queensland Open Data Portal: company exploration reports (CR series)',
  url: PORTAL,
  licence: 'CC BY 4.0',
  location_source: 'GSQ mines and mineral occurrence record (MINOCC), Queensland Government spatial service',
};

export const CAVEATS = [
  'Catalogue records only: report number, title, tenure, reporting holder, year, commodities and mapped area. Production, ownership and closure are not read from the report text.',
  'A report counts for a working when its title names the working, or when its mapped area (the portal\'s bounding box) covers the working\'s GSQ location.',
  'Most reports cover an exploration permit around a working, not the working alone; open a report for its contents.',
];

// ------------------------------------------------------------------- ranking

/** Upper case, punctuation to spaces, MT -> MOUNT, padded so a phrase matches whole words only. */
export function norm(s: string): string {
  return ` ${s.toUpperCase().replace(/[^A-Z0-9]+/g, ' ').replace(/\bMT\b/g, 'MOUNT').replace(/\s+/g, ' ').trim()} `;
}

export function names(title: string, name: string): boolean {
  const n = norm(name);
  return n.trim().length > 0 && norm(title).includes(n);
}

export interface Ranked {
  hit: Hit;
  named: boolean;
  covers: boolean;
  tier: number;
  area: number | null;
}

function covers(h: Hit, site: Site): boolean {
  const b = h.box;
  return !!b && b.minx <= site.lon_udeg && site.lon_udeg <= b.maxx && b.miny <= site.lat_udeg && site.lat_udeg <= b.maxy;
}

function near(h: Hit, site: Site): boolean {
  const b = h.box;
  if (!b) return false;
  const dx = Math.max(b.minx - site.lon_udeg, 0, site.lon_udeg - b.maxx);
  const dy = Math.max(b.miny - site.lat_udeg, 0, site.lat_udeg - b.maxy);
  return dx <= NEAR_UDEG && dy <= NEAR_UDEG;
}

function area(h: Hit): number | null {
  return h.box ? (h.box.maxx - h.box.minx) * (h.box.maxy - h.box.miny) : null;
}

/**
 * The reports that count for a working, most relevant first.
 *
 * With a GSQ location: tier 0 names the working and covers its location;
 * tier 1 names it and lies within ~11 km; tier 2 covers the location and names
 * the map sheet or nearest town; tier 3 covers the location. Without one:
 * reports whose title names it.
 * Within a tier: gold among the report's commodities first, then the smallest
 * mapped area (the most local report), then the newest, then the report number.
 */
export function rank(site: Site | null, askedName: string | null, titleHits: Hit[], siteHits: Hit[]): Ranked[] {
  const byName = new Map<string, Hit>();
  for (const h of [...titleHits, ...siteHits]) if (!byName.has(h.name)) byName.set(h.name, h);
  const wanted = [site?.name, askedName].filter((x): x is string => !!x && x.trim().length > 0);
  const places = site ? [site.sheet, localityTown(site.locality)].filter((x): x is string => !!x && x.length > 2) : [];
  const out: Ranked[] = [];
  for (const h of byName.values()) {
    const named = wanted.some((w) => names(h.title, w));
    if (!site) {
      if (named) out.push({ hit: h, named, covers: false, tier: 0, area: area(h) });
      continue;
    }
    const cov = covers(h, site);
    const local = places.some((p) => names(h.title, p));
    let tier: number;
    if (named && cov) tier = 0;
    else if (named && (near(h, site) || (!h.box && local))) tier = 1;
    else if (cov && local) tier = 2;
    else if (cov) tier = 3;
    else continue; // names a same-name working elsewhere, or matched nothing
    out.push({ hit: h, named, covers: cov, tier, area: area(h) });
  }
  const gold = (r: Ranked) => (r.hit.commodities.includes('gold') ? 1 : 0);
  return out.sort((a, b) =>
    a.tier - b.tier ||
    gold(b) - gold(a) ||
    (a.area ?? Number.MAX_SAFE_INTEGER) - (b.area ?? Number.MAX_SAFE_INTEGER) ||
    (b.hit.year ?? 0) - (a.hit.year ?? 0) ||
    (a.hit.name < b.hit.name ? -1 : a.hit.name > b.hit.name ? 1 : 0));
}

/**
 * Within each tier, reports whose mapped area (the portal's polygon) contains
 * the site come before those with no polygon, and those whose polygon misses
 * it (only the bounding box covers it) come last; the earlier order breaks ties.
 */
export function byArea(pool: Ranked[], det: Map<string, ReportDetail>): Ranked[] {
  const key = (r: Ranked) => {
    const c = det.get(r.hit.name)?.containsPoint;
    return c === true ? 0 : c === false ? 2 : 1;
  };
  return pool.map((r, i) => ({ r, i })).sort((a, b) => a.r.tier - b.r.tier || key(a.r) - key(b.r) || a.i - b.i).map((x) => x.r);
}

/** At most two reports per permit in the first picks (a permit's annual series would otherwise fill the list), then the rest in order. */
export function spread(ordered: Ranked[], det: Map<string, ReportDetail>, n: number): Ranked[] {
  const per = new Map<string, number>();
  const first: Ranked[] = [];
  const rest: Ranked[] = [];
  for (const r of ordered) {
    const permits = det.get(r.hit.name)?.permits ?? r.hit.permits;
    const k = permits.length ? [...permits].sort().join(',') : `none:${r.hit.name}`;
    const c = per.get(k) ?? 0;
    (c < 2 ? first : rest).push(r);
    per.set(k, c + 1);
  }
  return [...first, ...rest].slice(0, n);
}

// ------------------------------------------------------------------- answer

function crNumber(name: string): number {
  return Number(name.slice(2));
}

function cut(s: string, n: number): string {
  const chars = Array.from(s);
  return chars.length <= n ? s : `${chars.slice(0, n - 1).join('').trimEnd()}…`;
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

function relation(r: Ranked, d: ReportDetail | undefined, site: Site | null): string {
  if (r.covers && d?.containsPoint === true) return 'contains_site_point';
  if (r.covers && d?.containsPoint === false) return r.named ? 'title names the working; bounding box covers the site, mapped area does not' : 'bounding box covers the site, mapped area does not';
  if (r.covers) return r.named ? 'title names the working; bounding box covers the site' : 'bounding box covers the site';
  return site ? 'title names the working; mapped area within 11 km of the site' : 'title names the working';
}

export function toRow(r: Ranked, d: ReportDetail | undefined, site: Site | null): ReportRow {
  const permits = d?.permits.length ? d.permits : r.hit.permits;
  return {
    record_type: 'company_report',
    record_id: r.hit.name.toUpperCase(),
    cr_number: crNumber(r.hit.name),
    title: cut(r.hit.title, MAX_TITLE),
    year: r.hit.year,
    holder: d?.holder ?? null,
    tenure: permits.length ? permits.join(', ') : null,
    report_type: d?.reportType ?? null,
    commodities: r.hit.commodities,
    relation: relation(r, d, site),
    source_url: reportPage(r.hit.name),
    api_url: reportApi(r.hit.name),
    source_title: 'GSQ Open Data Portal',
  };
}

function reportLine(row: ReportRow): string {
  return `${row.record_id}${row.year ? ` (${row.year})` : ''} ${row.title}: ${row.source_url}`;
}

/**
 * Holders go in their own sentence, apart from the titles that name the
 * working: an app that credits a sentence naming the mine plus a word such as
 * "company" with ownership (Gold Rush does) must not read an exploration
 * permit's reporting holder as the mine's owner.
 */
function holderLine(rows: ReportRow[]): string {
  const held = rows.filter((r) => r.holder);
  return held.length ? `Reporting holders as the portal records them: ${held.map((r) => `${r.record_id} ${r.holder}`).join('; ')}.` : '';
}

function siteNote(m: SiteMatch, q: ParsedQuestion): string {
  const s = m.site;
  if (!s || m.by !== 'name' || m.sameName <= 1) return '';
  const nearText = m.nearUsed && q.near ? ` near ${titled(q.near)}` : '';
  const pick = m.poolSize > 1 ? (goldRank(s.commodities) > 0 ? ', the largest recorded gold working of that name' : ', the lowest site number') : '';
  return ` ${m.sameName} GSQ records carry this name; this answer uses site ${s.site_no}${nearText}${pick}.`;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "1995-08-31" -> "31 August 1995". */
export function longDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : iso;
}

const COMPASS: Record<string, string> = {
  N: 'north', S: 'south', E: 'east', W: 'west', NE: 'north-east', NW: 'north-west', SE: 'south-east', SW: 'south-west',
  NNE: 'north-north-east', ENE: 'east-north-east', ESE: 'east-south-east', SSE: 'south-south-east',
  SSW: 'south-south-west', WSW: 'west-south-west', WNW: 'west-north-west', NNW: 'north-north-west',
};

/** "16.6 KM N OF TOWNSVILLE." -> "16.6 km north of Townsville". */
export function placeText(locality: string): string {
  return locality.replace(/\.$/, '').replace(/(\d)(KM|M)\b/g, '$1 $2').split(/\s+/).filter(Boolean).map((w) => {
    if (/^(KM|M)$/.test(w)) return w.toLowerCase();
    if (COMPASS[w]) return COMPASS[w];
    if (/^(OF|AND|THE|FROM|NEAR|ON|AT)$/.test(w)) return w.toLowerCase();
    return /[A-Z]/.test(w) ? titled(w) : w;
  }).join(' ');
}

/** What the GSQ record itself says about the working, in one sentence. */
export function recordLine(s: Site): string {
  const bits: string[] = [];
  if (s.status) bits.push(`${/^[AEIOU]/.test(s.status) ? 'an' : 'a'} ${s.status.toLowerCase()}`);
  if (s.size) bits.push(`gold size band ${s.size.toLowerCase().replace(/^</, 'under ').replace(/^>/, 'over ')}`);
  if (s.extent) bits.push(`workings ${s.extent.toLowerCase().replace(/(\d)\s*m\b/g, '$1 m')} (as recorded)`);
  const where = s.locality ? `, ${placeText(s.locality)},` : '';
  return `GSQ site ${s.site_no} (${titled(s.name)}${where} ${titled(s.sheet)} sheet): the Geological Survey of Queensland's mineral occurrence record lists it${bits.length ? ` as ${bits.join('; ')}` : ''}${s.recorded ? `, in an entry made on ${longDate(s.recorded)}` : ''}.`;
}

/** Questions about when a working ran or closed, or the gold price then. */
export const WHEN_RE = /\b(last worked|stopped working|stopped|clos(?:ed|ure|ing)|shut|abandoned|when was .* worked|years? worked|operat(?:ed|ing)|gold (?:price|worth)|worth per ounce|price of gold)\b/i;
const PRICE_RE = /\b(gold (?:price|worth)|worth per ounce|price of gold|per ounce)\b/i;

export function outOfScope(question: string, reason: string): ResearchAnswer {
  return {
    answer: `This miner answers questions about Queensland gold workings and mining geology from the Geological Survey of Queensland's open company exploration reports. This question is outside that scope (${reason}), so no report is returned.`,
    brief: 'Outside scope: Queensland gold and mining geology reports only',
    sources: [],
    source_count: 0,
    question,
    in_scope: false,
    company_reports_found: 0,
    company_reports_naming_working: 0,
    exploration: [],
  };
}

function noTarget(question: string): ResearchAnswer {
  return {
    answer: 'Name a Queensland gold working, goldfield, town or GSQ site number to search the Geological Survey of Queensland\'s open company exploration reports; this question names none, so no report is returned.',
    brief: 'Name a Queensland gold working or GSQ site number',
    sources: [],
    source_count: 0,
    question,
    in_scope: true,
    company_reports_found: 0,
    company_reports_naming_working: 0,
    exploration: [],
  };
}

export async function research(question: string): Promise<ResearchAnswer> {
  const q = parseQuestion(question);
  // Outside Queensland mining, or naming no working: a general answer, labelled
  // as the model's own knowledge; the plain reply only if the model fails.
  if (!q.inScope) return (await generalAnswer(question)) ?? outOfScope(question, q.reason ?? 'not about Queensland geology or mining');
  if (!q.name && q.siteNo === null) return (await generalAnswer(question)) ?? noTarget(question);

  const match = await resolveSite(q.name, q.siteNo, q.near);
  const site = match.site;
  const askedName = q.name;
  const [titleRes, siteRes] = await Promise.all([
    askedName || site ? byTitle(site?.name ?? (askedName as string)) : Promise.resolve({ count: 0, hits: [] as Hit[] }),
    site ? bySite(site) : Promise.resolve({ count: 0, hits: [] as Hit[] }),
  ]);
  // The asked name too, when it differs from the record's (e.g. "Mt Morgan" asked, MOUNT MORGAN on record is already covered by both spellings).
  const extraTitle = site && askedName && names(askedName, site.name) === false && names(site.name, askedName) === false ? await byTitle(askedName) : null;
  const ranked = rank(site, askedName, [...titleRes.hits, ...(extraTitle?.hits ?? [])], siteRes.hits);

  const disp = titled(site?.name ?? askedName ?? `site ${q.siteNo}`);
  const point = site ? { lon: Number(site.longitude), lat: Number(site.latitude) } : null;
  const pool = ranked.slice(0, DETAIL_POOL);
  const det = await details(pool.map((r) => r.hit.name), point);
  const top = spread(byArea(pool, det), det, LIST_ROWS);
  const rows = top.map((r) => toRow(r, det.get(r.hit.name), site));
  const total = ranked.length;
  const named = ranked.filter((r) => r.named).length;
  const covering = ranked.filter((r) => r.covers).length;

  const parts: string[] = [];
  if (site) parts.push(recordLine(site));
  if (site && WHEN_RE.test(question)) {
    const newest = ranked.map((r) => r.hit.year).filter((y): y is number => y !== null).sort((a, b) => b - a)[0];
    parts.push(`That record gives no year the working was last worked or closed${PRICE_RE.test(question) ? ', so the gold price at that time cannot be given from it without guessing a year' : ''}${site.status ? `; it says only that it is ${/^[AEIOU]/.test(site.status) ? 'an' : 'a'} ${site.status.toLowerCase()}` : ''}.${newest ? ` The newest open exploration report covering its location is from ${newest}.` : ''}`);
  }
  if (match.missingSiteNo !== null) parts.push(`GSQ site ${match.missingSiteNo} is not in the mineral occurrence record, so the search is by name.`);
  const where = site ? `the ${disp} working (GSQ site ${site.site_no}, ${titled(site.sheet)} sheet)` : disp;
  if (total === 0) {
    parts.push(`No GSQ company report found: the open data portal holds no exploration report (CR series) whose title names ${disp}${site ? ` or whose mapped area covers its location (GSQ site ${site.site_no}, ${titled(site.sheet)} sheet)` : ''}.`);
  } else if (site) {
    const namedText = named === 0 ? 'none names it in the title' : `${named} ${named === 1 ? 'names' : 'name'} it in the title`;
    parts.push(`The Geological Survey of Queensland's open data portal lists ${plural(total, 'open exploration report')} (CR series) for ${where}: ${namedText} and ${covering} cover${covering === 1 ? 's' : ''} its location.`);
  } else {
    parts.push(`The Geological Survey of Queensland's open data portal lists ${plural(total, 'open exploration report')} (CR series) whose title names ${disp}.`);
  }
  if (site) {
    const note = siteNote(match, q);
    if (note) parts.push(note.trim());
  } else if (askedName && total > 0) {
    parts.push('No GSQ mineral occurrence record carries that exact name, so the search is by title only.');
  }
  if (rows.length) {
    parts.push(`Most relevant: ${rows.slice(0, LIST_IN_ANSWER).map(reportLine).join('; ')}.`);
    const holders = holderLine(rows.slice(0, LIST_IN_ANSWER));
    if (holders) parts.push(holders);
    parts.push('These are catalogue records (report number, title, tenure, holder, year); production, ownership and closure figures are not read from the reports here.');
  }
  parts.push(`Source: GSQ Open Data Portal${site ? ' and the GSQ mineral occurrence record' : ''} (CC BY 4.0).`);

  const sources = [...rows.map((r) => r.source_url), ...(match.url ? [match.url] : [])];
  const brief = total === 0
    ? cut(`No GSQ company report found for ${disp}`, 80)
    : cut(`${plural(total, 'GSQ company report')} for ${disp}${site ? ` (site ${site.site_no})` : ''}`, 80);

  return {
    answer: parts.join(' '),
    brief,
    sources,
    source_count: sources.length,
    question,
    in_scope: true,
    ...(site ? { site_no: site.site_no } : {}),
    company_reports_found: total,
    company_reports_naming_working: named,
    exploration: rows,
    matched_by: {
      working: site?.name ?? askedName,
      method: site ? (match.by === 'site_no' ? 'GSQ site number' : 'GSQ record name') : 'report title only',
      ...(site ? { site_no: site.site_no, sheet: site.sheet, locality: site.locality, latitude: site.latitude, longitude: site.longitude } : {}),
      ...(match.sameName > 1 ? { records_with_this_name: match.sameName } : {}),
      ...(match.missingSiteNo !== null ? { site_no_not_found: match.missingSiteNo } : {}),
      reports_covering_location: covering,
      reports_naming_working: named,
    },
    dataset: DATASET,
    caveats: CAVEATS,
  };
}
