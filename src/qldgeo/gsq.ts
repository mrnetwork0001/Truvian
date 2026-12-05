/**
 * The two Geological Survey of Queensland services this miner reads, both
 * keyless and open (CC BY 4.0):
 *
 * - MINOCC, the mines and mineral occurrence record, through the Queensland
 *   Government's ArcGIS service (layer 16, the same one Gold Rush draws its map
 *   from): a site number or name -> the working's name, map sheet, locality,
 *   latitude and longitude.
 * - The GSQ Open Data Portal (CKAN 2.11 with ckanext-spatial): company
 *   exploration reports, dataset_type "report", names "cr" + six digits.
 *   Searched two ways: by title phrase, and by location with ext_bbox (the
 *   report's indexed bounding box intersects a ~50 m box around the site).
 *
 * Fields used are only those the API returns (probed 2026-12-05):
 *   search with fl: name, title, dataset_completion_date, dataset_start_date,
 *     minx/miny/maxx/maxy (report bounding box), vocab_commodity,
 *     vocab_resource_authority_permit
 *   full record:   owner (the reporting holder), resource_authority_permit,
 *     georesource_report_type, GeoJSONextent (report area polygon)
 */

const MINOCC = 'https://spatial-gis.information.qld.gov.au/arcgis/rest/services/GeoscientificInformation/MiningResources/MapServer/16/query';
const CKAN = 'https://geoscience.data.qld.gov.au/api/3/action/package_search';
export const PORTAL = 'https://geoscience.data.qld.gov.au';
const UA = 'truvian-qld-geo-miner/1.0';

const TIMEOUT_MS = 20_000;
const SITE_TTL_MS = 24 * 3600_000;
const SEARCH_TTL_MS = 6 * 3600_000;
const MAX_CACHE = 500;

/** Company reports only: CKAN type "report" with a CR number. */
const FQ = 'dataset_type:report AND name:cr*';
const FL = 'name,title,dataset_completion_date,dataset_start_date,minx,miny,maxx,maxy,vocab_commodity,vocab_resource_authority_permit';
/** Half-width of the box around a site for the spatial search, micro-degrees (~55 m). */
const SITE_BOX_UDEG = 500;
/** A report whose title names the working counts when its box lies within this of the site (~11 km), in micro-degrees. */
export const NEAR_UDEG = 100_000;

export class UpstreamError extends Error {}

class TtlCache<V> {
  private map = new Map<string, { at: number; value: V }>();
  constructor(private ttl: number) {}
  get(k: string): V | undefined {
    const hit = this.map.get(k);
    if (!hit) return undefined;
    if (Date.now() - hit.at > this.ttl) { this.map.delete(k); return undefined; }
    return hit.value;
  }
  set(k: string, value: V): void {
    this.map.delete(k);
    this.map.set(k, { at: Date.now(), value });
    while (this.map.size > MAX_CACHE) this.map.delete(this.map.keys().next().value as string);
  }
  clear(): void {
    this.map.clear();
  }
}

/** Forget every cached MINOCC and portal read (tests use it to compare a fresh read with a cached one). */
export function clearGsqCaches(): void {
  siteCache.clear();
  searchCache.clear();
}

async function getJson(url: string, what: string): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (err) {
    throw new UpstreamError(`${what} did not answer: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!res.ok) throw new UpstreamError(`${what} answered HTTP ${res.status}`);
  try {
    return await res.json();
  } catch {
    throw new UpstreamError(`${what} returned a body that is not JSON`);
  }
}

// ---------------------------------------------------------------- MINOCC sites

export interface Site {
  site_no: number;
  name: string;
  sheet: string;
  locality: string;
  /** As MINOCC returns them, kept as decimal strings (never floats in the response). */
  latitude: string;
  longitude: string;
  /** Integer micro-degrees, for box arithmetic. */
  lat_udeg: number;
  lon_udeg: number;
  commodities: string;
  /** MINOCC's own words, as recorded (empty when the record leaves them blank). */
  status: string;
  size: string;
  extent: string;
  /** The date the record was entered, YYYY-MM-DD from MINOCC's date_recorded (UTC). */
  recorded: string;
}

const siteCache = new TtlCache<Site[]>(SITE_TTL_MS);

/** Micro-degrees from a decimal degree value, exact on the decimal string (no float rounding). */
export function udeg(v: unknown): number | null {
  const s = typeof v === 'number' ? v.toFixed(6) : typeof v === 'string' ? v.trim() : '';
  const m = /^(-?)(\d{1,3})(?:\.(\d+))?$/.exec(s);
  if (!m) return null;
  const frac = ((m[3] ?? '') + '000000').slice(0, 6);
  const n = Number(m[2]) * 1_000_000 + Number(frac);
  return m[1] === '-' ? -n : n;
}

function decimal(u: number): string {
  const sign = u < 0 ? '-' : '';
  const a = Math.abs(u);
  return `${sign}${Math.floor(a / 1_000_000)}.${String(a % 1_000_000).padStart(6, '0')}`;
}

/** The MINOCC query URL for a where clause (also cited as a source). */
export function minoccUrl(where: string): string {
  const q = new URLSearchParams({
    where,
    outFields: 'site_no,occur_name,sheet_100_name,site_locality,latitude,longitude,all_commodities,mine_status,main_occur_size_def,work_extent,date_recorded',
    returnGeometry: 'false',
    orderByFields: 'site_no',
    f: 'json',
  });
  return `${MINOCC}?${q}`;
}

async function minocc(where: string): Promise<Site[]> {
  const url = minoccUrl(where);
  const hit = siteCache.get(url);
  if (hit) return hit;
  const body = (await getJson(url, 'The GSQ mineral occurrence service')) as { features?: Array<{ attributes?: Record<string, unknown> }>; error?: unknown };
  if (body.error) throw new UpstreamError('The GSQ mineral occurrence service refused the query');
  const sites: Site[] = [];
  for (const f of body.features ?? []) {
    const a = f.attributes ?? {};
    const lat = udeg(a.latitude);
    const lon = udeg(a.longitude);
    if (!Number.isInteger(a.site_no) || lat === null || lon === null) continue;
    sites.push({
      site_no: a.site_no as number,
      name: String(a.occur_name ?? '').trim(),
      sheet: String(a.sheet_100_name ?? '').trim(),
      locality: String(a.site_locality ?? '').trim(),
      latitude: decimal(lat),
      longitude: decimal(lon),
      lat_udeg: lat,
      lon_udeg: lon,
      commodities: String(a.all_commodities ?? ''),
      status: String(a.mine_status ?? '').trim(),
      size: String(a.main_occur_size_def ?? '').trim(),
      extent: String(a.work_extent ?? '').trim(),
      recorded: Number.isFinite(a.date_recorded) ? new Date(a.date_recorded as number).toISOString().slice(0, 10) : '',
    });
  }
  siteCache.set(url, sites);
  return sites;
}

/** GSQ names are upper case letters, digits, spaces and a little punctuation; anything else is dropped before it reaches a query. */
export function safeName(name: string): string {
  return name.toUpperCase().replace(/[^A-Z0-9 '&.\-/]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
}

export function siteByNoWhere(siteNo: number): string {
  return `site_no = ${Math.trunc(siteNo)}`;
}

export function siteByNameWhere(name: string): string {
  const n = safeName(name);
  const variants = new Set([n, n.replace(/^MOUNT /, 'MT '), n.replace(/^MT\.? /, 'MOUNT ')]);
  return [...variants].map((v) => `occur_name = '${v.replace(/'/g, "''")}'`).join(' OR ');
}

const BAND_RANK: Record<string, number> = { g: 6, l: 5, m: 4, s: 3, vs: 2 };
/** The site's gold size class rank from MINOCC's all_commodities ("Au(m);Cu(vs)" -> 4): 1 for gold of no stated size, 0 for no gold. */
export function goldRank(commodities: string): number {
  const m = /\bAu\((g|l|m|s|vs)\)/.exec(commodities);
  return m ? BAND_RANK[m[1] as string] ?? 1 : /\bAu\b/.test(commodities) ? 1 : 0;
}

/** "1.1KM SE OF CHARTERS TOWERS" -> "CHARTERS TOWERS"; "36 KM SOUTH-WEST OF ROCKHAMPTON, 90KM ..." -> "ROCKHAMPTON". */
export function localityTown(locality: string): string | null {
  const m = /\bOF\s+([A-Z][A-Z' -]*?[A-Z])\s*(?:[.,;(]|\bP\.?O\b|\bHOMESTEAD\b|$)/.exec(locality.toUpperCase());
  return m ? (m[1] as string).trim() : null;
}

export interface SiteMatch {
  site: Site | null;
  /** "site_no" when the question's site number was found, "name" when matched by name, null when no record matched. */
  by: 'site_no' | 'name' | null;
  /** MINOCC records carrying the asked name (when matched by name). */
  sameName: number;
  /** Whether the question's "near ..." narrowed same-name records. */
  nearUsed: boolean;
  /** Same-name records left after "near" narrowing, from which the largest gold record was taken. */
  poolSize: number;
  /** The MINOCC query cited as a source. */
  url: string | null;
  /** A site number the question gave that MINOCC does not hold. */
  missingSiteNo: number | null;
}

export async function resolveSite(name: string | null, siteNo: number | null, near: string | null): Promise<SiteMatch> {
  const none: SiteMatch = { site: null, by: null, sameName: 0, nearUsed: false, poolSize: 0, url: null, missingSiteNo: null };
  if (siteNo !== null) {
    const where = siteByNoWhere(siteNo);
    const [site] = await minocc(where);
    if (site) return { ...none, site, by: 'site_no', url: minoccUrl(where) };
    none.missingSiteNo = siteNo;
  }
  if (!name) return none;
  const where = siteByNameWhere(name);
  const all = await minocc(where);
  if (!all.length) return none;
  let pool = all;
  const n = near ? safeName(near) : '';
  if (n) {
    const local = all.filter((s) => s.sheet === n || localityTown(s.locality) === n);
    if (local.length) pool = local;
  }
  // Deterministic: the largest gold record first, then the lowest site number.
  const site = [...pool].sort((a, b) => goldRank(b.commodities) - goldRank(a.commodities) || a.site_no - b.site_no)[0] as Site;
  return { ...none, site, by: 'name', sameName: all.length, nearUsed: pool.length < all.length, poolSize: pool.length, url: minoccUrl(where) };
}

// --------------------------------------------------------- CKAN company reports

export interface Hit {
  name: string; // cr020747
  title: string;
  year: number | null;
  /** Report bounding box in integer micro-degrees, when the portal has one. */
  box: { minx: number; miny: number; maxx: number; maxy: number } | null;
  commodities: string[];
  permits: string[];
}

const searchCache = new TtlCache<{ count: number; hits: Hit[] }>(SEARCH_TTL_MS);

function yearOf(...dates: unknown[]): number | null {
  for (const d of dates) {
    const m = typeof d === 'string' ? /^(\d{4})-/.exec(d) : null;
    if (m) return Number(m[1]);
  }
  return null;
}

function toHit(r: Record<string, unknown>): Hit | null {
  const name = typeof r.name === 'string' ? r.name : '';
  if (!/^cr\d{3,7}$/.test(name)) return null;
  const minx = udeg(r.minx), miny = udeg(r.miny), maxx = udeg(r.maxx), maxy = udeg(r.maxy);
  return {
    name,
    title: String(r.title ?? '').replace(/\s+/g, ' ').trim(),
    year: yearOf(r.dataset_completion_date, r.dataset_start_date),
    box: minx !== null && miny !== null && maxx !== null && maxy !== null ? { minx, miny, maxx, maxy } : null,
    commodities: (Array.isArray(r.vocab_commodity) ? r.vocab_commodity : []).map((c) => String(c).split('/').pop() ?? '').filter(Boolean).sort(),
    permits: (Array.isArray(r.vocab_resource_authority_permit) ? r.vocab_resource_authority_permit : []).map(String).sort(),
  };
}

async function search(params: Record<string, string>, maxRows: number): Promise<{ count: number; hits: Hit[] }> {
  const key = JSON.stringify(params);
  const hit = searchCache.get(key);
  if (hit) return hit;
  const hits: Hit[] = [];
  let count = 0;
  for (let start = 0; start < maxRows; start += 1000) {
    const q = new URLSearchParams({ ...params, fq: FQ, fl: FL, rows: String(Math.min(1000, maxRows - start)), start: String(start), sort: 'name asc' });
    const body = (await getJson(`${CKAN}?${q}`, 'The GSQ Open Data Portal')) as { success?: boolean; result?: { count?: number; results?: Record<string, unknown>[] } };
    if (!body.success || !body.result) throw new UpstreamError('The GSQ Open Data Portal returned no result');
    count = body.result.count ?? 0;
    for (const r of body.result.results ?? []) { const h = toHit(r); if (h) hits.push(h); }
    if (start + 1000 >= count) break;
  }
  const out = { count, hits };
  searchCache.set(key, out);
  return out;
}

/** Solr phrase for a title search, MOUNT/MT spelt both ways. */
export function titleQuery(name: string): string {
  const n = safeName(name).replace(/["\\]/g, ' ');
  const variants = new Set([n, n.replace(/^MOUNT /, 'MT '), n.replace(/^MT\.? /, 'MOUNT ')]);
  return [...variants].map((v) => `title:"${v}"`).join(' OR ');
}

export function byTitle(name: string): Promise<{ count: number; hits: Hit[] }> {
  return search({ q: titleQuery(name) }, 3000);
}

export function bySite(site: Site): Promise<{ count: number; hits: Hit[] }> {
  const d = SITE_BOX_UDEG;
  const box = [site.lon_udeg - d, site.lat_udeg - d, site.lon_udeg + d, site.lat_udeg + d].map(decimal).join(',');
  return search({ q: '*:*', ext_bbox: box }, 3000);
}

export interface ReportDetail {
  holder: string | null;
  permits: string[];
  reportType: string | null;
  /** Whether the report's area polygon contains the point, when the record has a polygon and a point was given. */
  containsPoint: boolean | null;
}

const REPORT_TYPES: Record<string, string> = {
  'permit-report-annual': 'annual report',
  'permit-report-six-month': 'six-monthly report',
  'permit-report-partial-relinquishment': 'partial relinquishment report',
  'permit-report-final': 'final report',
  'any-other-report': 'report',
  'geophysical-survey-report-final': 'geophysical survey final report',
  'geological-survey-of-queensland-record': 'GSQ record',
};

/** Even-odd ray cast over every ring of a GeoJSON Polygon or MultiPolygon (holes included), coordinates as lon, lat. */
export function polygonContains(geojson: unknown, lon: number, lat: number): boolean | null {
  let g: { type?: string; coordinates?: unknown } | null = null;
  try {
    g = typeof geojson === 'string' ? JSON.parse(geojson) : (geojson as typeof g);
  } catch {
    return null;
  }
  if (!g || !Array.isArray(g.coordinates)) return null;
  const polygons = (g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : null) as number[][][][] | null;
  if (!polygons) return null;
  for (const rings of polygons) {
    let inside = false;
    for (const ring of rings) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i] as number[];
        const [xj, yj] = ring[j] as number[];
        if (xi === undefined || yi === undefined || xj === undefined || yj === undefined) continue;
        if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
      }
    }
    if (inside) return true;
  }
  return false;
}

function permitList(v: unknown): string[] {
  let list: unknown = v;
  if (typeof v === 'string') {
    try { list = JSON.parse(v); } catch { list = v.split(','); }
  }
  return (Array.isArray(list) ? list : []).map((x) => String(x).trim()).filter(Boolean);
}

/** Full records for the reports that will be listed (holder, permits with spacing, report type, area polygon). */
export async function details(names: string[], point: { lon: number; lat: number } | null): Promise<Map<string, ReportDetail>> {
  const out = new Map<string, ReportDetail>();
  const wanted = names.filter((n) => /^cr\d{3,7}$/.test(n));
  if (!wanted.length) return out;
  const q = new URLSearchParams({ q: `name:(${wanted.join(' OR ')})`, fq: FQ, rows: String(wanted.length) });
  const body = (await getJson(`${CKAN}?${q}`, 'The GSQ Open Data Portal')) as { success?: boolean; result?: { results?: Record<string, unknown>[] } };
  if (!body.success || !body.result) throw new UpstreamError('The GSQ Open Data Portal returned no result');
  for (const r of body.result.results ?? []) {
    const name = String(r.name ?? '');
    const type = String(r.georesource_report_type ?? '').split('/').pop() ?? '';
    const owner = typeof r.owner === 'string' && r.owner.trim() ? r.owner.replace(/\s+/g, ' ').trim() : null;
    out.set(name, {
      holder: owner,
      permits: permitList(r.resource_authority_permit),
      reportType: type ? REPORT_TYPES[type] ?? type.replace(/-/g, ' ') : null,
      containsPoint: point && r.GeoJSONextent ? polygonContains(r.GeoJSONextent, point.lon, point.lat) : null,
    });
  }
  return out;
}

/** The report's page on the portal (CKAN type "report" lives under /data/report/). */
export function reportPage(name: string): string {
  return `${PORTAL}/data/report/${name}`;
}

/** The report's machine-readable record (package_show), open to scripts. */
export function reportApi(name: string): string {
  return `${PORTAL}/api/3/action/package_show?id=${name}`;
}
