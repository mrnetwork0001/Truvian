/**
 * Wholesale electricity prices (GRID_POWER_PRICE_GENERAL): the CAISO
 * day-ahead locational marginal price (LMP) at a pricing node or zone for one
 * hourly settlement interval, in US dollars per MWh.
 *
 * Source: CAISO OASIS, the California ISO's public, keyless market data API
 * (oasis.caiso.com/oasisapi/SingleZip, queryname=PRC_LMP, version=12,
 * market_run_id=DAM, resultformat=6 for a zipped CSV). Each CSV row is one
 * node, one hour and one LMP component; LMP_TYPE=LMP is the total price, and
 * MCE (energy), MCC (congestion), MCL (losses) and MGHG (greenhouse gas) are
 * its parts. The price is read from the MW column exactly as CAISO publishes
 * it (five decimals) and never computed.
 *
 * Time: OASIS stamps each interval in GMT (INTERVALSTARTTIME_GMT), and also
 * gives the Pacific operating date and hour ending (OPR_DT, OPR_HR; the
 * repeated hour when daylight saving ends is OPR_HR 25). The request's
 * interval_start is read as an instant: a trailing Z or offset is honoured,
 * and a time with no zone is read as UTC, which the answer says. A time inside
 * an hour is answered with the hourly interval that contains it.
 *
 * Rate: OASIS refuses rapid-fire requests, so this module sends at most one
 * request every 5.2 s, one at a time, and caches each node's UTC day (24
 * hourly prices from one request). A published day-ahead price is final, so a
 * complete day is cached for 12 hours.
 *
 * CAISO terms (caiso.com/privacy-terms-of-use, read 23 Dec 2026): the
 * material is public-record information that may be used provided CAISO is
 * credited and its notices kept; the API terms forbid excessive use and using
 * the API to monitor or benchmark CAISO's own systems. Every answer credits
 * the California ISO and carries the OASIS disclaimer's gist.
 */
import { inflateRawSync } from 'node:zlib';
import { LiveInputError, LiveNotFoundError, LiveUpstreamError } from './common.js';

const UA = 'Truvian intelligence (+https://truvian.xyz)';
export const OASIS_BASE = 'https://oasis.caiso.com/oasisapi/SingleZip';
const TERMS_URL = 'https://www.caiso.com/privacy-terms-of-use';
const MIN_SPACING_MS = 5_200;
let spacing = MIN_SPACING_MS;
const MAX_QUEUE_WAIT_MS = 21_000;
const HOUR_MS = 3_600_000;

// ---------------------------------------------------------------- nodes

/**
 * Everyday names for CAISO's trading hubs and default load aggregation points
 * (DLAPs). Every target was checked against OASIS's own APnode list
 * (queryname=ATL_APNODE, APnode_type=ALL, 22 Dec 2026: types TH and DPZ) and
 * returns day-ahead prices. Keys are normalised names (see aliasKey).
 */
const NODES: Record<string, { id: string; label: string }> = {
  'TH_NP15_GEN-APND': { id: 'TH_NP15_GEN-APND', label: 'NP15 trading hub, North of Path 15' },
  'TH_SP15_GEN-APND': { id: 'TH_SP15_GEN-APND', label: 'SP15 trading hub, South of Path 15' },
  'TH_ZP26_GEN-APND': { id: 'TH_ZP26_GEN-APND', label: 'ZP26 trading hub, Path 26' },
  'DLAP_PGAE-APND': { id: 'DLAP_PGAE-APND', label: 'PG&E default load aggregation point' },
  'DLAP_SCE-APND': { id: 'DLAP_SCE-APND', label: 'SCE default load aggregation point' },
  'DLAP_SDGE-APND': { id: 'DLAP_SDGE-APND', label: 'SDG&E default load aggregation point' },
  'DLAP_VEA-APND': { id: 'DLAP_VEA-APND', label: 'VEA default load aggregation point' },
};

const ALIASES: Record<string, keyof typeof NODES> = {
  NP15: 'TH_NP15_GEN-APND', NORTHOFPATH15: 'TH_NP15_GEN-APND',
  SP15: 'TH_SP15_GEN-APND', SOUTHOFPATH15: 'TH_SP15_GEN-APND',
  ZP26: 'TH_ZP26_GEN-APND', PATH26: 'TH_ZP26_GEN-APND',
  PGANDE: 'DLAP_PGAE-APND', PGAE: 'DLAP_PGAE-APND', PACIFICGASANDELECTRIC: 'DLAP_PGAE-APND',
  SCE: 'DLAP_SCE-APND', SOUTHERNCALIFORNIAEDISON: 'DLAP_SCE-APND',
  SDGANDE: 'DLAP_SDGE-APND', SDGE: 'DLAP_SDGE-APND', SANDIEGOGASANDELECTRIC: 'DLAP_SDGE-APND',
  VEA: 'DLAP_VEA-APND', VALLEYELECTRIC: 'DLAP_VEA-APND', VALLEYELECTRICASSOCIATION: 'DLAP_VEA-APND',
};

/** Words that carry no node identity in an everyday name ("CAISO SP15 hub", "PG&E DLAP"). */
const FILLER = new Set(['CAISO', 'ISO', 'HUB', 'TRADING', 'TH', 'DLAP', 'DEFAULT', 'LOAD', 'AGGREGATION', 'POINT',
  'GEN', 'APND', 'NODE', 'ZONE', 'PRICE', 'PRICING', 'LMP', 'DAM', 'DAY', 'AHEAD', 'COMPANY', 'CO', 'THE', 'AT']);

/** "PG&E DLAP" -> "PGANDE"; "SP15 hub" -> "SP15"; "TH_NP15_GEN-APND" -> "NP15". */
export function aliasKey(raw: string): string {
  const tokens = raw.toUpperCase().replace(/\bCALIFORNIA\s+(?:ISO|INDEPENDENT\s+SYSTEM\s+OPERATOR)\b/g, ' ').replace(/&/g, ' AND ').split(/[^A-Z0-9]+/).filter(Boolean);
  const kept = tokens.filter((t) => !FILLER.has(t));
  return kept.join('');
}

/** A CAISO node ID as OASIS writes it: capitals, digits, underscores, hyphens, dots, inner spaces (e.g. POD_OAK C_7_UNIT 1-APND). */
const NODE_ID = /^[A-Z0-9][A-Z0-9_.\- ]{1,78}[A-Z0-9]$/;

export interface ResolvedNode { id: string; label: string | null; resolvedFrom: string | null }

/** An everyday name from the alias table, or a CAISO node ID used verbatim. Throws 400 for empty input, 404 for a name that is neither. */
export function parseNode(input: unknown): ResolvedNode {
  const raw = String(input ?? '').trim();
  if (!raw) throw new LiveInputError('node_or_zone is required (a CAISO pricing node or zone, e.g. TH_NP15_GEN-APND, NP15, SP15, ZP26 or DLAP_PGAE-APND)');
  if (raw.length > 120) throw new LiveInputError('node_or_zone may be at most 120 characters');
  const upper = raw.toUpperCase().replace(/\s+/g, ' ');
  if (NODES[upper]) return { id: upper, label: NODES[upper]!.label, resolvedFrom: null };
  const alias = ALIASES[aliasKey(raw)];
  if (alias) return { id: alias, label: NODES[alias]!.label, resolvedFrom: `"${raw}" read as ${alias}, the ${NODES[alias]!.label}` };
  if (upper.includes('_') && NODE_ID.test(upper)) return { id: upper, label: null, resolvedFrom: null };
  throw new LiveNotFoundError(`"${raw.slice(0, 60)}" is not a CAISO pricing node or zone this miner knows. It serves CAISO day-ahead prices: give a CAISO node ID (e.g. TH_NP15_GEN-APND, DLAP_SCE-APND or a resource node) or one of NP15, SP15, ZP26, PG&E, SCE, SDG&E, VEA`);
}

// ---------------------------------------------------------------- time

export interface ParsedInterval { startMs: number; zoneNote: string | null; flooredNote: string | null }

const ISO_DT = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?\s*(Z|UTC|GMT|[+-]\d{2}:?\d{2})?$/i;

/**
 * interval_start as an instant, floored to the hour. ISO 8601 with Z or an
 * offset is exact; a time with no zone is read as UTC (said in zoneNote); a
 * bare date or anything else is a 400, since the interval would be a guess.
 */
export function parseIntervalStart(input: unknown): ParsedInterval {
  const raw = String(input ?? '').trim();
  if (!raw) throw new LiveInputError('interval_start is required (an ISO 8601 date and time, e.g. 2026-12-22T19:00:00Z)');
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) throw new LiveInputError(`interval_start "${raw}" is a date without a time; day-ahead prices are hourly, so give the hour (e.g. ${raw}T19:00:00Z)`);
  const m = ISO_DT.exec(raw);
  if (!m) throw new LiveInputError(`interval_start "${raw.slice(0, 40)}" is not an ISO 8601 date and time (e.g. 2026-12-22T19:00:00Z)`);
  const [, y, mo, d, h, mi, s, zone] = m;
  const fields = [Number(y), Number(mo), Number(d), Number(h), Number(mi), Number(s ?? 0)] as const;
  const base = Date.UTC(fields[0], fields[1] - 1, fields[2], fields[3], fields[4], fields[5]);
  const check = new Date(base);
  if (check.getUTCFullYear() !== fields[0] || check.getUTCMonth() !== fields[1] - 1 || check.getUTCDate() !== fields[2] || fields[3] > 23 || fields[4] > 59 || fields[5] > 59) {
    throw new LiveInputError(`interval_start "${raw.slice(0, 40)}" is not a real date and time`);
  }
  let offsetMin = 0;
  let zoneNote: string | null = null;
  if (!zone) zoneNote = `"${raw}" has no time zone, so it was read as UTC`;
  else if (/^[+-]/.test(zone)) {
    const z = zone.replace(':', '');
    offsetMin = (z[0] === '-' ? -1 : 1) * (Number(z.slice(1, 3)) * 60 + Number(z.slice(3, 5)));
  }
  const exact = base - offsetMin * 60_000;
  const startMs = Math.floor(exact / HOUR_MS) * HOUR_MS;
  const flooredNote = startMs !== exact ? `${isoZ(exact)} is inside the hourly interval starting ${isoZ(startMs)}, which is the interval priced` : null;
  return { startMs, zoneNote, flooredNote };
}

export const isoZ = (ms: number) => new Date(ms).toISOString().replace('.000Z', 'Z');

/** OASIS datetime parameter: YYYYMMDDTHH:MM-0000. */
const oasisTime = (ms: number) => { const s = new Date(ms).toISOString(); return `${s.slice(0, 4)}${s.slice(5, 7)}${s.slice(8, 10)}T${s.slice(11, 16)}-0000`; };

const PACIFIC = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'short' });
/** "02:00-03:00 PST" for the interval [startMs, startMs + 1 h). */
export function pacificSpan(startMs: number): string {
  const part = (ms: number) => {
    const p = PACIFIC.formatToParts(new Date(ms));
    const get = (t: string) => p.find((x) => x.type === t)?.value ?? '';
    return { hm: `${get('hour')}:${get('minute')}`, tz: get('timeZoneName') };
  };
  const a = part(startMs), b = part(startMs + HOUR_MS);
  return `${a.hm}-${b.hm} ${a.tz === b.tz ? a.tz : `${a.tz}/${b.tz}`}`;
}

// ---------------------------------------------------------------- OASIS reply parsing

/** The single member of an OASIS SingleZip reply (central directory; stored or deflated). */
export function unzipSingle(buf: Buffer): { name: string; data: Buffer } {
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0 || eocd + 22 > buf.length) throw new Error('not a zip file');
  const cd = buf.readUInt32LE(eocd + 16);
  if (cd + 46 > buf.length || buf.readUInt32LE(cd) !== 0x02014b50) throw new Error('bad zip central directory');
  const method = buf.readUInt16LE(cd + 10), csize = buf.readUInt32LE(cd + 20), nlen = buf.readUInt16LE(cd + 28), local = buf.readUInt32LE(cd + 42);
  const name = buf.subarray(cd + 46, cd + 46 + nlen).toString('utf8');
  if (local + 30 > buf.length || buf.readUInt32LE(local) !== 0x04034b50) throw new Error('bad zip local header');
  const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
  const raw = buf.subarray(start, start + csize);
  if (method === 0) return { name, data: Buffer.from(raw) };
  if (method === 8) return { name, data: inflateRawSync(raw) };
  throw new Error(`zip compression method ${method} not supported`);
}

export interface LmpRow {
  node: string;
  startMs: number;
  endMs: number;
  operatingDate: string;
  operatingHour: number;
  /** The total and its components, as CAISO's decimal strings. */
  lmp: string;
  energy: string | null;
  congestion: string | null;
  loss: string | null;
  ghg: string | null;
}

export type OasisReply = { kind: 'rows'; rows: LmpRow[]; file: string } | { kind: 'error'; code: string; description: string; file: string };

const DECIMAL = /^-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?$/;

/** Parse an OASIS PRC_LMP SingleZip reply: the CSV's hourly rows by node, or the XML error it carries. */
export function parseOasisReply(buf: Buffer): OasisReply {
  const { name, data } = unzipSingle(buf);
  const text = data.toString('utf8');
  if (/\.xml$/i.test(name) || text.trimStart().startsWith('<')) {
    const code = /<m:ERR_CODE>([^<]*)<\/m:ERR_CODE>/.exec(text)?.[1]?.trim();
    const description = /<m:ERR_DESC>([^<]*)<\/m:ERR_DESC>/.exec(text)?.[1]?.trim();
    if (!code) throw new Error(`OASIS returned XML without an error code (${name})`);
    return { kind: 'error', code, description: description ?? '', file: name };
  }
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) throw new Error(`OASIS CSV ${name} is empty`);
  const head = lines[0]!.split(',');
  const col = (n: string) => { const i = head.indexOf(n); if (i < 0) throw new Error(`OASIS CSV has no ${n} column`); return i; };
  const c = { start: col('INTERVALSTARTTIME_GMT'), end: col('INTERVALENDTIME_GMT'), date: col('OPR_DT'), hour: col('OPR_HR'), node: col('NODE'), type: col('LMP_TYPE'), mw: col('MW'), market: col('MARKET_RUN_ID') };
  const byKey = new Map<string, LmpRow>();
  for (const line of lines.slice(1)) {
    const f = line.split(',');
    if (f[c.market] !== 'DAM') continue;
    const value = (f[c.mw] ?? '').trim();
    if (!DECIMAL.test(value)) throw new Error(`OASIS CSV has a non-numeric price "${value.slice(0, 20)}"`);
    const startMs = Date.parse(f[c.start]!), endMs = Date.parse(f[c.end]!);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) throw new Error(`OASIS CSV has an unreadable interval "${f[c.start]}"`);
    const node = f[c.node]!;
    const key = `${node}|${startMs}`;
    const row = byKey.get(key) ?? { node, startMs, endMs, operatingDate: f[c.date]!, operatingHour: Number(f[c.hour]), lmp: '', energy: null, congestion: null, loss: null, ghg: null };
    const type = f[c.type];
    if (type === 'LMP') row.lmp = value;
    else if (type === 'MCE') row.energy = value;
    else if (type === 'MCC') row.congestion = value;
    else if (type === 'MCL') row.loss = value;
    else if (type === 'MGHG') row.ghg = value;
    byKey.set(key, row);
  }
  const rows = [...byKey.values()].filter((r) => r.lmp !== '').sort((a, b) => a.node.localeCompare(b.node) || a.startMs - b.startMs);
  return { kind: 'rows', rows, file: name };
}

/**
 * A decimal string as a number with at most 6 decimals, rounded half away
 * from zero on the digits (no float arithmetic), so the same published price
 * always gives the same number.
 */
export function toSixDecimals(value: string): number {
  if (!DECIMAL.test(value)) throw new Error(`not a decimal: ${value}`);
  if (/e/i.test(value)) return Number(Number(value).toFixed(6));
  const neg = value.startsWith('-');
  const [int, frac = ''] = value.replace('-', '').split('.');
  if (frac.length <= 6) return Number(value);
  let scaled = BigInt(int! + frac.slice(0, 6));
  if (Number(frac[6]) >= 5) scaled += 1n;
  const s = scaled.toString().padStart(7, '0');
  return Number(`${neg ? '-' : ''}${s.slice(0, -6)}.${s.slice(-6)}`);
}

// ---------------------------------------------------------------- fetching (throttled, cached)

export const oasisUrl = (node: string, fromMs: number, toMs: number) =>
  `${OASIS_BASE}?queryname=PRC_LMP&market_run_id=DAM&version=12&resultformat=6&startdatetime=${oasisTime(fromMs)}&enddatetime=${oasisTime(toMs)}&node=${encodeURIComponent(node)}`;

interface DayData { rows: LmpRow[]; url: string; file: string; readAt: string; noData: boolean }
const dayCache = new Map<string, { at: number; ttl: number; value: DayData }>();
const inflight = new Map<string, Promise<DayData>>();
let lastEnd = 0;
let queued = 0;
let chain: Promise<unknown> = Promise.resolve();

/**
 * Run fn in OASIS's queue: one request at a time, each starting at least
 * `spacing` after the previous one finished (OASIS answers HTTP 429 to a
 * request that starts less than about 5 s after the last one ended).
 */
function throttled<T>(fn: () => Promise<T>): Promise<T> {
  const wait = queued * (spacing + 1_500) + Math.max(0, lastEnd + spacing - Date.now());
  if (wait > MAX_QUEUE_WAIT_MS) return Promise.reject(new LiveUpstreamError(`CAISO OASIS allows about one request every 5 seconds and ${Math.ceil(wait / 1000)} s of requests are already queued; try again shortly`));
  queued++;
  const run = chain.then(async () => {
    const delay = lastEnd + spacing - Date.now();
    if (delay > 0) await new Promise((r) => setTimeout(r, delay));
    queued--;
    try { return await fn(); } finally { lastEnd = Date.now(); }
  });
  chain = run.catch(() => undefined);
  return run;
}

export class OasisHttpError extends LiveUpstreamError { constructor(public status: number) { super(`CAISO OASIS answered HTTP ${status}`); } }

/** The real OASIS read: the zip's bytes, or an OasisHttpError for a non-2xx status. */
export const defaultOasisFetch = async (url: string): Promise<Buffer> => {
  const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/zip, */*' }, signal: AbortSignal.timeout(25_000) });
  if (!res.ok) throw new OasisHttpError(res.status);
  return Buffer.from(await res.arrayBuffer());
};
let oasisFetch: (url: string) => Promise<Buffer> = defaultOasisFetch;

/** One OASIS read through the queue; a 429 (too soon) is retried once after a full spacing. */
async function oasisRead(url: string): Promise<Buffer> {
  try {
    return await throttled(() => oasisFetch(url));
  } catch (err) {
    if (!(err instanceof OasisHttpError && err.status === 429)) throw err;
    lastEnd = Math.max(lastEnd, Date.now());
    return throttled(() => oasisFetch(url));
  }
}
/** Test hook: swap the fetcher and the spacing; clears the cache and the queue clock. */
export function setOasisFetch(f: (url: string) => Promise<Buffer> = defaultOasisFetch, spacingMs = MIN_SPACING_MS): void { oasisFetch = f; spacing = spacingMs; dayCache.clear(); inflight.clear(); lastEnd = 0; }

/** One node's day-ahead prices for the UTC day starting dayMs (24 hourly rows when published). */
async function readDay(node: string, dayMs: number): Promise<DayData> {
  const key = `${node}|${dayMs}`;
  const hit = dayCache.get(key);
  if (hit && Date.now() - hit.at < hit.ttl) return hit.value;
  const pending = inflight.get(key);
  if (pending) return pending;
  const url = oasisUrl(node, dayMs, dayMs + 24 * HOUR_MS);
  const p = (async () => {
    let buf: Buffer;
    try {
      buf = await oasisRead(url);
    } catch (err) {
      if (err instanceof LiveUpstreamError) throw err;
      throw new LiveUpstreamError(`CAISO OASIS could not be read: ${err instanceof Error ? err.message : String(err)}`);
    }
    let reply: OasisReply;
    try {
      reply = parseOasisReply(buf);
    } catch (err) {
      throw new LiveUpstreamError(`CAISO OASIS sent a reply that could not be read: ${err instanceof Error ? err.message : String(err)}`);
    }
    const readAt = new Date().toISOString();
    if (reply.kind === 'error') {
      // 1000 is "No data returned for the specified selection": an unknown node or an unpublished day.
      if (reply.code !== '1000') throw new LiveUpstreamError(`CAISO OASIS error ${reply.code}: ${reply.description}`);
      const value: DayData = { rows: [], url, file: reply.file, readAt, noData: true };
      dayCache.set(key, { at: Date.now(), ttl: 5 * 60_000, value });
      return value;
    }
    const rows = reply.rows.filter((r) => r.node === node);
    const value: DayData = { rows, url, file: reply.file, readAt, noData: rows.length === 0 };
    dayCache.set(key, { at: Date.now(), ttl: rows.length >= 24 ? 12 * HOUR_MS : 5 * 60_000, value });
    return value;
  })();
  inflight.set(key, p);
  try { return await p; } finally { inflight.delete(key); }
}

// ---------------------------------------------------------------- the answer

export interface GridPriceAnswer {
  answer: string;
  brief: string;
  lmp_usd_per_mwh: number;
  node_or_zone: string;
  market: 'day-ahead';
  interval_start: string;
  currency: 'USD';
  interval_end: string;
  iso: 'CAISO';
  market_run_id: 'DAM';
  node_label: string | null;
  lmp_published: string;
  components_usd_per_mwh: { energy: number | null; congestion: number | null; loss: number | null; ghg: number | null };
  operating_date: string;
  operating_hour_ending: number;
  pacific_interval: string;
  interpretation: string[];
  method: string;
  sources: Array<{ name: string; url: string }>;
  source: string;
  terms: string;
  read_at: string;
}

const DAY_AHEAD = /^(dam|da|day[- ]?ahead|ifm|day[- ]?ahead market|integrated forward market)$/i;

const money = (s: string) => (s.startsWith('-') ? `-$${s.slice(1)}` : `$${s}`);

export async function gridPrice(input: { node_or_zone?: unknown; interval_start?: unknown; market?: unknown }): Promise<GridPriceAnswer> {
  const market = String(input.market ?? '').trim();
  if (market && !DAY_AHEAD.test(market)) throw new LiveInputError(`only the CAISO day-ahead market is served, not "${market.slice(0, 30)}"`);
  const node = parseNode(input.node_or_zone);
  const t = parseIntervalStart(input.interval_start);
  const now = Date.now();
  // Day-ahead results for operating day D are published around 13:00 Pacific on D-1, so nothing starts later than ~35 h ahead.
  if (t.startMs > now + 36 * HOUR_MS) throw new LiveNotFoundError(`the CAISO day-ahead price for the interval starting ${isoZ(t.startMs)} is not published yet: day-ahead results for a Pacific operating day come out around 13:00 Pacific the day before`);
  const dayMs = Math.floor(t.startMs / (24 * HOUR_MS)) * 24 * HOUR_MS;
  const day = await readDay(node.id, dayMs);
  const row = day.rows.find((r) => r.startMs === t.startMs);
  if (!row) {
    if (day.noData) {
      throw new LiveNotFoundError(t.startMs > now
        ? `CAISO OASIS has no day-ahead price for ${node.id} on ${isoZ(dayMs).slice(0, 10)} (UTC) yet: either the node does not exist or the day-ahead results for that day are not published (they come out around 13:00 Pacific the day before)`
        : `CAISO OASIS has no day-ahead price for ${node.id} on ${isoZ(dayMs).slice(0, 10)} (UTC): it is not a CAISO pricing node with day-ahead prices on that day, or the day is outside OASIS's archive`);
    }
    throw new LiveNotFoundError(`CAISO OASIS lists day-ahead prices for ${node.id} on ${isoZ(dayMs).slice(0, 10)} (UTC) but none for the interval starting ${isoZ(t.startMs)}${t.startMs > now ? ' (not published yet)' : ''}`);
  }
  const lmp = toSixDecimals(row.lmp);
  const comp = (s: string | null) => (s === null ? null : toSixDecimals(s));
  const components = { energy: comp(row.energy), congestion: comp(row.congestion), loss: comp(row.loss), ghg: comp(row.ghg) };
  const span = pacificSpan(row.startMs);
  const start = isoZ(row.startMs), end = isoZ(row.endMs);
  const where = node.label ? `${node.id} (${node.label})` : node.id;
  const interpretation = [node.resolvedFrom, t.zoneNote, t.flooredNote].filter((x): x is string => !!x);
  const parts = [row.energy && `energy ${money(row.energy)}`, row.congestion && `congestion ${money(row.congestion)}`, row.loss && `losses ${money(row.loss)}`, row.ghg && `greenhouse gas ${money(row.ghg)}`].filter(Boolean);
  const answer = `${money(row.lmp)} per MWh: the CAISO day-ahead locational marginal price at ${where} for the hourly settlement interval ${start} to ${end} (${span}, operating day ${row.operatingDate} hour ending ${row.operatingHour}).`
    + (parts.length ? ` Components: ${parts.join(', ')}.` : '')
    + ` Source: California ISO OASIS, PRC_LMP day-ahead market (DAM), LMP_TYPE LMP, as published.`
    + (interpretation.length ? ` Read as: ${interpretation.join('; ')}.` : '');
  return {
    answer,
    brief: `CAISO DAM ${node.id} ${start.slice(0, 13)}Z $${lmp}/MWh`.slice(0, 80),
    lmp_usd_per_mwh: lmp,
    node_or_zone: node.id,
    market: 'day-ahead',
    interval_start: start,
    currency: 'USD',
    interval_end: end,
    iso: 'CAISO',
    market_run_id: 'DAM',
    node_label: node.label,
    lmp_published: row.lmp,
    components_usd_per_mwh: components,
    operating_date: row.operatingDate,
    operating_hour_ending: row.operatingHour,
    pacific_interval: span,
    interpretation,
    method: 'CAISO OASIS PRC_LMP (version 12, market_run_id DAM) for the node over the UTC day containing the interval; the row whose INTERVALSTARTTIME_GMT equals the interval start, LMP_TYPE LMP (the total; MCE, MCC, MCL and MGHG are its parts), MW column as published (USD/MWh). Requests are spaced at least 5 s apart and each node-day is cached.',
    sources: [
      { name: 'California ISO OASIS PRC_LMP (day-ahead)', url: day.url },
      { name: 'California ISO terms of use', url: TERMS_URL },
    ],
    source: 'California ISO OASIS',
    terms: 'Data: California ISO (CAISO) OASIS, public market information credited to the California ISO; provided as is, subject to change without notice.',
    read_at: day.readAt,
  };
}
