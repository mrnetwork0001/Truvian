/**
 * ASX company announcements (continuous-disclosure filings) for Australian
 * listed issuers, read live from ASX's own public lists:
 *
 *   - the historical announcements list, one page per calendar year:
 *     https://www.asx.com.au/asx/v2/statistics/announcements.do?by=asxCode&asxCode=WOW&timeframe=Y&year=2026
 *     (HTML table: Sydney date and time, price-sensitive marker, headline, page count, idsId link;
 *     covers 3-character company codes from 1998)
 *   - the latest-announcements JSON feed (the 5 most recent items, with the documentKey of the PDF):
 *     https://asx.api.cmfyapp.com/asx-research/1.0/companies/WOW/announcements
 *     (fallback host https://asx.api.markitdigital.com/asx-research/1.0/...)
 *
 * The two lists are merged by UTC minute and headline; historical rows keep
 * their page count and idsId link and take the documentKey and announcement
 * type from the JSON feed. A period is covered by fetching every calendar
 * year it touches, so "December 2026", "2022" and "last 30 days" all read the
 * complete ASX list for those years. Times are reported in Sydney local time
 * (AEST/AEDT) with the offset and in UTC.
 *
 * Names are resolved to ASX codes with TradingView's Australia scanner and,
 * as a fallback, Yahoo Finance search. A topic named in the question or
 * entity ("cyber incident", "data breach", "outage", "trading halt", ...)
 * filters headlines by the documented keyword lists in TOPICS.
 *
 * Two entry points:
 *   asxAnnouncements(input)                      GET|POST /intel/asx/announcements
 *   monitorAsxFilings({ plan, period, ... })     the ASX branch of monitorFilings (REGULATORY_FILING_MONITOR_GENERAL)
 *
 * ASX's terms: company announcements are published for investors' private and
 * personal use; commercial use needs ASX's express written authority (see
 * docs/cascade/asx-announcements.md).
 */
import { LiveInputError, LiveNotFoundError, LiveUpstreamError, TtlCache, getJson, postJson } from '../live/common.js';
import { compareNames, coreKey } from '../registry/names.js';

export const ASX_UA = 'Truvian intelligence (+https://truvian.xyz)';
const ASX_HIST = 'https://www.asx.com.au/asx/v2/statistics/announcements.do';
const ASX_DISPLAY = 'https://www.asx.com.au/asx/v2/statistics/displayAnnouncement.do';
const ASX_FILE_BASE = 'https://asx.api.cmfyapp.com/asx-research/1.0/file';
const ASX_JSON_HOSTS = [
  { name: 'ASX latest announcements JSON (asx.api.cmfyapp.com)', base: 'https://asx.api.cmfyapp.com/asx-research/1.0' },
  { name: 'ASX latest announcements JSON (asx.api.markitdigital.com)', base: 'https://asx.api.markitdigital.com/asx-research/1.0' },
] as const;
const TV_NAME = 'TradingView ASX scanner';
const TV_URL = 'https://scanner.tradingview.com/australia/scan';
const YAHOO_NAME = 'Yahoo Finance search';
const YAHOO_URL = 'https://query2.finance.yahoo.com/v1/finance/search';

const FIRST_YEAR = 1998;
const MAX_YEARS = 10;
export const LIST_MAX = 25;
export const MAX_LIMIT = 500;
const SOURCE_NAME = 'ASX announcements (asx.com.au historical list and ASX latest-announcements feed)';

const msg = (err: unknown) => (err instanceof Error ? err.message : String(err));

// ---------------------------------------------------------------- time (Australia/Sydney)

interface Wall { y: number; mo: number; d: number; h: number; mi: number; s: number }
const sydneyFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Australia/Sydney', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});
const pad2 = (n: number) => String(n).padStart(2, '0');

/** The wall-clock date and time in Sydney at a UTC instant. */
export function sydneyWall(utcMs: number): Wall {
  const parts = sydneyFmt.formatToParts(new Date(utcMs));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return { y: get('year'), mo: get('month'), d: get('day'), h: get('hour'), mi: get('minute'), s: get('second') };
}
const isoDate = (w: Wall) => `${w.y}-${pad2(w.mo)}-${pad2(w.d)}`;

/** Sydney's UTC offset in minutes at a UTC instant (+660 in daylight saving, +600 otherwise). */
export function sydneyOffsetMin(utcMs: number): number {
  const w = sydneyWall(utcMs);
  const asUtc = Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi, w.s);
  return Math.round((asUtc - Math.floor(utcMs / 1000) * 1000) / 60000);
}
function offStr(min: number): string {
  const sign = min >= 0 ? '+' : '-';
  const a = Math.abs(min);
  return `${sign}${pad2(Math.floor(a / 60))}:${pad2(a % 60)}`;
}
/** UTC instant to ISO strings: 2026-12-16T17:10:08+11:00 and 2026-12-16T06:10:08Z. */
export function sydneyTimeFromUtc(utcMs: number): { sydney_time: string; utc_time: string } {
  const w = sydneyWall(utcMs);
  const off = sydneyOffsetMin(utcMs);
  const utc = new Date(Math.floor(utcMs / 1000) * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
  return {
    sydney_time: `${isoDate(w)}T${pad2(w.h)}:${pad2(w.mi)}:${pad2(w.s)}${offStr(off)}`,
    utc_time: utc,
  };
}
/** A Sydney wall-clock time (as the ASX table prints it) to the UTC instant. */
export function utcFromSydneyWall(y: number, mo: number, d: number, h: number, mi: number, s = 0): number {
  const guess = Date.UTC(y, mo - 1, d, h, mi, s);
  let off = sydneyOffsetMin(guess);
  let utc = guess - off * 60000;
  const off2 = sydneyOffsetMin(utc);
  if (off2 !== off) utc = guess - off2 * 60000;
  return utc;
}
/** Today's date in Sydney (YYYY-MM-DD). */
export function todaySydney(now = new Date()): string {
  return isoDate(sydneyWall(now.getTime()));
}

// ---------------------------------------------------------------- HTML parsing (historical list)

export interface RawRow {
  date: string;          // Sydney calendar date, YYYY-MM-DD
  time: string;          // 24-hour Sydney time, HH:mm
  price_sensitive: boolean;
  headline: string;
  pages: number | null;
  document_url: string;
  document_id: string;
}
export interface ParsedPage { displayName: string | null; rows: RawRow[]; invalidCode: boolean; noAnnouncements: boolean }

const decodeEntities = (s: string) => s
  .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'");
const textOf = (s: string) => decodeEntities(s.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

/** Parse one year page of ASX's historical announcements list (https://www.asx.com.au/asx/v2/statistics/announcements.do?...). */
export function parseHistoricalPage(html: string): ParsedPage {
  const invalidCode = /does not match any companies code/i.test(html);
  const noAnnouncements = /No announcements were released by/i.test(html);
  const head = /Company announcements for\s*<br\s*\/?>\s*([\s\S]*?)\s*\(([A-Za-z0-9]{1,6})\)\s*<br/i.exec(html);
  const displayName = head ? textOf(head[1]!) : null;
  const rows: RawRow[] = [];
  const tb = /<tbody>([\s\S]*?)<\/tbody>/i.exec(html);
  if (tb) {
    for (const r of tb[1]!.matchAll(/<tr>([\s\S]*?)<\/tr>/gi)) {
      const tds = [...r[1]!.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => m[1]!);
      if (tds.length < 3) continue;
      const dm = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(tds[0]!);
      const tm = /dates-time[^>]*>\s*(\d{1,2}):(\d{2})\s*(am|pm)/i.exec(tds[0]!);
      if (!dm || !tm) continue;
      const d = Number(dm[1]), mo = Number(dm[2]), y = Number(dm[3]);
      let h = Number(tm[1]) % 12;
      if (/pm/i.test(tm[3]!)) h += 12;
      const mi = Number(tm[2]);
      const priceSensitive = /title="price sensitive"|icon-price-sensitive|alt="asterix"/i.test(tds[1]!);
      const a = /<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i.exec(tds[2]!);
      if (!a) continue;
      const href = decodeEntities(a[1]!);
      const inner = a[2]!;
      const headline = textOf(inner.split(/<img\b/i)[0]!);
      if (!headline) continue;
      const pm = /class="page"[^>]*>\s*([\d,]+)\s*pages?\b/i.exec(inner);
      const pages = pm ? Number(pm[1]!.replace(/,/g, '')) : null;
      let documentId: string;
      let documentUrl: string;
      const ids = /[?&](?:amp;)?idsId=(\d+)/.exec(href);
      const num = /[?&](?:amp;)?documentNumber=(\d+)/.exec(href);
      if (ids) {
        documentId = ids[1]!;
        documentUrl = `${ASX_DISPLAY}?display=pdf&idsId=${ids[1]!}`;
      } else {
        documentUrl = /^https?:\/\//i.test(href) ? href : `https://www.asx.com.au${href.startsWith('/') ? '' : '/'}${href}`;
        documentId = num ? num[1]! : href;
      }
      rows.push({
        date: `${y}-${pad2(mo)}-${pad2(d)}`, time: `${pad2(h)}:${pad2(mi)}`, price_sensitive: priceSensitive,
        headline, pages, document_url: documentUrl, document_id: documentId,
      });
    }
  }
  return { displayName, rows, invalidCode, noAnnouncements };
}

function rowToAnnouncement(r: RawRow): AsxAnnouncement {
  const [y, mo, d] = r.date.split('-').map(Number) as [number, number, number];
  const [h, mi] = r.time.split(':').map(Number) as [number, number];
  const utcMs = utcFromSydneyWall(y, mo, d, h, mi);
  const t = sydneyTimeFromUtc(utcMs);
  return {
    headline: r.headline, sydney_time: t.sydney_time, utc_time: t.utc_time, price_sensitive: r.price_sensitive,
    pages: r.pages, document_url: r.document_url, document_id: r.document_id,
    document_key: null, announcement_type: null, source: 'asx.com.au historical announcements',
  };
}

// ---------------------------------------------------------------- JSON parsing (latest announcements)

export interface JsonItem { headline: string; utcMs: number; price_sensitive: boolean; document_key: string; announcement_type: string | null; file_size: string | null }
export interface ParsedJson { displayName: string; issueType: string | null; items: JsonItem[] }

export function parseLatestJson(data: any): ParsedJson {
  const d = data?.data;
  if (!d || !Array.isArray(d.items)) throw new Error('unexpected JSON shape (no data.items array)');
  const items: JsonItem[] = [];
  for (const it of d.items) {
    const headline = String(it?.headline ?? '').replace(/\s+/g, ' ').trim();
    const key = String(it?.documentKey ?? '').trim();
    const ms = Date.parse(String(it?.date ?? ''));
    if (!headline || !key || !Number.isFinite(ms)) continue;
    items.push({
      headline, utcMs: ms, price_sensitive: it?.isPriceSensitive === true, document_key: key,
      announcement_type: typeof it?.announcementType === 'string' && it.announcementType ? it.announcementType : null,
      file_size: typeof it?.fileSize === 'string' && it.fileSize ? it.fileSize : null,
    });
  }
  return { displayName: String(d.displayName ?? '').replace(/\s+/g, ' ').trim(), issueType: typeof d.issueType === 'string' ? d.issueType : null, items };
}

// ---------------------------------------------------------------- announcements

export interface AsxAnnouncement {
  headline: string;
  sydney_time: string;      // 2026-12-16T17:10:00+11:00
  utc_time: string;         // 2026-12-16T06:10:00Z
  price_sensitive: boolean;
  pages: number | null;     // null when only the latest-announcements JSON feed listed it
  document_url: string;
  document_id: string;      // ASX idsId (historical list) or documentKey (latest-announcements feed only)
  document_key: string | null;      // ASX documentKey when the latest-announcements feed gave it
  announcement_type: string | null; // ASX announcement type when known (latest-announcements feed)
  source: string;
}

export interface AsxSource { name: string; url: string; status: string; value?: number | string | null }

const minuteKey = (headline: string, utcMinute: string) => `${utcMinute}|${headline.toLowerCase().replace(/\s+/g, ' ').trim()}`;

/** Merge historical rows with latest-announcements JSON items, dedupe by UTC minute + headline (or documentKey), newest first. */
export function mergeAnnouncements(rows: AsxAnnouncement[], jsonItems: JsonItem[]): AsxAnnouncement[] {
  const htmlIndex = new Map<string, AsxAnnouncement>();
  for (const a of rows) {
    const k = minuteKey(a.headline, a.utc_time.slice(0, 16));
    if (!htmlIndex.has(k)) htmlIndex.set(k, a);
  }
  const seenJson = new Set<string>();
  const extra: AsxAnnouncement[] = [];
  for (const item of jsonItems) {
    const t = sydneyTimeFromUtc(item.utcMs);
    const k = minuteKey(item.headline, t.utc_time.slice(0, 16));
    const hit = htmlIndex.get(k);
    if (hit) {
      if (!hit.document_key) { hit.document_key = item.document_key; hit.announcement_type = item.announcement_type; }
      continue;
    }
    if (seenJson.has(item.document_key)) continue;
    seenJson.add(item.document_key);
    extra.push({
      headline: item.headline, sydney_time: t.sydney_time, utc_time: t.utc_time, price_sensitive: item.price_sensitive,
      pages: null, document_url: `${ASX_FILE_BASE}/${encodeURIComponent(item.document_key)}`, document_id: item.document_key,
      document_key: item.document_key, announcement_type: item.announcement_type, source: 'ASX latest announcements JSON',
    });
  }
  return sortAnnouncements([...rows, ...extra]);
}

/** Newest first; ties broken by headline then document id so the order is stable. */
export function sortAnnouncements(list: AsxAnnouncement[]): AsxAnnouncement[] {
  return [...list].sort((a, b) =>
    a.utc_time < b.utc_time ? 1 : a.utc_time > b.utc_time ? -1
      : a.headline < b.headline ? -1 : a.headline > b.headline ? 1
        : a.document_id < b.document_id ? -1 : a.document_id > b.document_id ? 1 : 0);
}

// ---------------------------------------------------------------- topics

function kwRegex(keywords: string[]): RegExp {
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[ -]/g, '[\\s-]+');
  return new RegExp(`\\b(?:${keywords.map(esc).join('|')})\\b`, 'i');
}

export interface TopicDef { id: string; label: string; detect: RegExp; keywords: string[]; headline: RegExp }

/**
 * Documented topics. `detect` recognises the topic in a question, entity or
 * `topic` parameter; `headline` is the keyword list applied to announcement
 * headlines. Both are published in docs/cascade/asx-announcements.md.
 */
export const TOPICS: TopicDef[] = [
  {
    id: 'cyber', label: 'cyber security',
    detect: /\bcyber(?:security|[- ]?(?:security|attack|incident|crime|event|breach|threat))?\b|\bdata breach\b|\bbreach(?:ed|es)?\b|\bhack(?:ed|ing|er|ers)?\b|\bransomware\b|\bmalware\b|\bphishing\b|\bsecurity incident\b|\bunauthori[sz]ed access\b|\bdata leak\b|\bdata theft\b|\bincidents?\b/i,
    keywords: ['cyber', 'cybercrime', 'cybersecurity', 'cyber security', 'cyber attack', 'cyber incident', 'cyber event', 'data breach', 'breach', 'breached', 'breaches', 'hacked', 'hacking', 'hacker', 'ransomware', 'malware', 'phishing', 'unauthorised access', 'unauthorized access', 'security incident', 'data leak', 'data theft'],
  },
  {
    id: 'ransomware', label: 'ransomware',
    detect: /\bransomware\b|\bransom\b/i,
    keywords: ['ransomware', 'ransom', 'extortion', 'cybercrime', 'cyber attack', 'cyber incident', 'data breach', 'hacked', 'hacking'],
  },
  {
    id: 'data-breach', label: 'data breach',
    detect: /\bdata breach\b|\bdata leak\b|\bdata theft\b|\bbreach(?:ed|es)?\b|\bexfiltrat\w*\b|\bunauthori[sz]ed access\b/i,
    keywords: ['data breach', 'breach', 'breached', 'breaches', 'data leak', 'data theft', 'unauthorised access', 'unauthorized access', 'exposed', 'exfiltration', 'cybercrime', 'cyber attack', 'cyber incident', 'hacked', 'hacking', 'ransomware'],
  },
  {
    id: 'privacy', label: 'privacy',
    detect: /\bprivacy\b|\bOAIC\b|\binformation commissioner\b/i,
    keywords: ['privacy', 'OAIC', 'Office of the Australian Information Commissioner', 'Privacy Act', 'privacy complaint', 'privacy breach', 'data breach', 'cybercrime'],
  },
  {
    id: 'outage', label: 'outage',
    detect: /\boutages?\b|\bdisruptions?\b|\bservice interruption\b|\bsystems? (?:down|failure)\b|\bservice (?:down|unavailable)\b/i,
    keywords: ['outage', 'outages', 'disruption', 'disruptions', 'interruption', 'service unavailable', 'systems down', 'system down', 'network failure', 'IT failure', 'systems failure', 'offline'],
  },
  {
    id: 'incident-update', label: 'incident update',
    detect: /\bincident updates?\b|\bfurther updates?\b|\bupdate on (?:the )?(?:cyber |security )?incident\b|\bcyber (?:security )?updates?\b|\bupdates? (?:on|about) (?:the )?(?:cyber|security )?incident\b/i,
    keywords: ['incident', 'incidents', 'cyber', 'cybercrime', 'breach', 'ransomware', 'outage', 'security update', 'cyber update'],
  },
  {
    id: 'trading-halt', label: 'trading halt',
    detect: /\btrading halts?\b|\bhalt(?:ed)?\b|\bsuspen(?:ded|sion)\b|\breinstatement\b/i,
    keywords: ['trading halt', 'halt', 'halted', 'suspension', 'suspended', 'reinstatement'],
  },
  {
    id: 'dividend', label: 'dividend or distribution',
    detect: /\bdividends?\b|\bdistributions?\b/i,
    keywords: ['dividend', 'dividends', 'distribution', 'distributions'],
  },
  {
    id: 'capital-raising', label: 'capital raising',
    detect: /\bcapital raisings?\b|\bplacements?\b|\bentitlement offers?\b|\bshare purchase plans?\b|\bSPP\b|\bbuy-?backs?\b|\bcapital returns?\b/i,
    keywords: ['capital raising', 'placement', 'entitlement', 'entitlement offer', 'share purchase plan', 'buy-back', 'buyback', 'capital return', 'institutional offer', 'retail offer', 'rights issue'],
  },
  {
    id: 'results', label: 'results or guidance',
    detect: /\bresults\b|\bearnings\b|\bguidance\b|\bhalf[- ]years?\b|\bfull[- ]years?\b|\btrading updates?\b|\bprofit\b|\brevenue\b/i,
    keywords: ['results', 'guidance', 'earnings', 'half year', 'half-year', 'full year', 'full-year', 'trading update', 'profit', 'revenue', 'EBIT', 'EBITDA', 'Appendix 4D', 'Appendix 4E', 'annual report', 'financial report'],
  },
  {
    id: 'agm', label: 'annual general meeting',
    detect: /\bAGMs?\b|\bannual general meetings?\b|\bgeneral meetings?\b|\bnotice of meeting\b/i,
    keywords: ['AGM', 'annual general meeting', 'general meeting', 'notice of meeting', 'proxy', 'voting'],
  },
  {
    id: 'board', label: 'board or director changes',
    detect: /\bboard\b|\bdirectors?\b|\bCEOs?\b|\bchief executives?\b|\bchair(?:man|person|woman)?\b|\bappointments?\b|\bresignations?\b/i,
    keywords: ['director', 'directors', 'board', 'CEO', 'chief executive', 'chair', 'chairman', 'chairperson', 'appointment', 'appointed', 'resignation', 'resigned', 'retirement', 'Appendix 3X', 'Appendix 3Y', 'Appendix 3Z'],
  },
].map((t) => ({ ...t, headline: kwRegex(t.keywords) }));

const TOPIC_STRIP_RE = new RegExp(TOPICS.map((t) => t.detect.source).join('|'), 'gi');
const NAME_NOISE_RE = /\b(?:asx|announcements?|announced|disclosures?|filings?)\b/gi;

/** The documented topics named in a piece of text, in table order. */
export function detectTopics(text: string): TopicDef[] {
  if (!text) return [];
  return TOPICS.filter((t) => t.detect.test(text));
}

export interface TopicMatch {
  requested: string | null;   // the topic text the caller gave, if any
  ids: string[];
  label: string;
  keywords: string[];
  literal: boolean;           // true when the text matched none of the documented topics and is matched as literal words
  test: (headline: string) => boolean;
}

/**
 * The topic filter for a request: the explicit `topic` text when given,
 * otherwise the topic named in the question or entity text. Returns null when
 * no topic is named (list every announcement). An unrecognised topic text is
 * matched literally (every word must appear in the headline).
 */
export function resolveTopic(topicRaw: string | null, text: string): TopicMatch | null {
  const explicit = topicRaw?.trim() ?? '';
  if (explicit) {
    const defs = detectTopics(explicit);
    if (defs.length) return fromDefs(explicit, defs, false);
    const words = explicit.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return null;
    return {
      requested: explicit, ids: [], label: `"${explicit}"`, keywords: words, literal: true,
      test: (h) => { const x = h.toLowerCase(); return words.every((w) => x.includes(w)); },
    };
  }
  const defs = detectTopics(text);
  return defs.length ? fromDefs(null, defs, false) : null;
}
function fromDefs(requested: string | null, defs: TopicDef[], literal: boolean): TopicMatch {
  const keywords: string[] = [];
  for (const d of defs) for (const k of d.keywords) if (!keywords.includes(k)) keywords.push(k);
  return {
    requested, ids: defs.map((d) => d.id), label: defs.map((d) => d.label).join(' or '), keywords, literal,
    test: (h) => defs.some((d) => d.headline.test(h)),
  };
}

// ---------------------------------------------------------------- name resolution

const GENERIC_NAME_WORDS = new Set([
  'australia', 'australian', 'group', 'holdings', 'holding', 'limited', 'ltd', 'pty', 'the', 'of', 'and', 'company',
  'corporation', 'corp', 'inc', 'incorporated', 'plc', 'asx', 'exchange', 'listed', 'services', 'solutions',
  'australasia', 'international', 'co',
  // Question and filing words that are not part of a company name: "ASX news for Woolworths" names Woolworths,
  // not News Corp, and "price sensitive announcements by Woolworths" names Woolworths, not Caprice Resources.
  'news', 'price', 'prices', 'sensitive', 'media', 'release', 'releases', 'update', 'updates', 'latest', 'recent',
  'current', 'new', 'full', 'for', 'by', 'about', 'on', 'in', 'to', 'at', 'from', 'with', 'as', 'or', 'its', 'their',
  'this', 'that', 'which', 'what', 'how', 'many', 'did', 'do', 'does', 'was', 'were', 'are', 'is', 'have', 'has', 'had',
  'any', 'all', 'during', 'since', 'over', 'regarding', 'please', 'list', 'show', 'give', 'find', 'tell', 'more', 'most',
  'been', 'being', 'after', 'before', 'between', 'into', 'than', 'then', 'there', 'here', 'when', 'where', 'who', 'why',
  'can', 'could', 'would', 'should', 'will', 'may', 'might', 'must', 'not', 'no', 'but', 'if', 'so', 'up', 'out', 'per',
]);
/** Leading words dropped to find the company name in a phrase ("news for Woolworths" -> "for Woolworths" -> "Woolworths"). */
const LEADING_FILLER = new Set([
  'news', 'price', 'prices', 'sensitive', 'media', 'release', 'releases', 'update', 'updates', 'latest', 'recent',
  'current', 'new', 'full', 'listed', 'for', 'by', 'about', 'on', 'in', 'to', 'at', 'from', 'with', 'the', 'as', 'and',
  'of', 'or', 'its', 'their', 'this', 'that', 'please', 'list', 'show', 'give', 'find', 'tell', 'all', 'any',
]);
const LEGAL_TAIL = /\s+(?:limited|ltd\.?|pty\.?\s*ltd\.?|pty|corporation|corp\.?|incorporated|inc\.?|plc|nl|n\.v\.|se|ag)$/i;

/** Candidate names to search, from the most to the least specific. */
export function nameVariants(raw: string): string[] {
  const out: string[] = [];
  const push = (s: string) => {
    const v = s.replace(/\s+/g, ' ').replace(/^[\s,.;:-]+|[\s,.;:-]+$/g, '').trim();
    if (v && v.length >= 2 && /[A-Za-z]/.test(v) && !out.some((x) => x.toLowerCase() === v.toLowerCase())) out.push(v);
  };
  const base = raw.replace(/\s+/g, ' ').trim();
  push(base);
  let s = base.replace(NAME_NOISE_RE, ' ').replace(/\s+/g, ' ').trim();
  if (s) push(s);
  const noTopic = s.replace(TOPIC_STRIP_RE, ' ').replace(NAME_NOISE_RE, ' ').replace(/\s+/g, ' ').trim();
  if (noTopic) { push(noTopic); s = noTopic; }
  let t = s;
  for (let i = 0; i < 3 && LEGAL_TAIL.test(t); i++) t = t.replace(LEGAL_TAIL, '').trim();
  push(t);
  push(t.replace(/\s+(?:group|holdings|holding)$/i, '').trim());
  // Drop leading question words so the company name inside a phrase is tried as a query of its own.
  let tail = t.split(' ').filter(Boolean);
  while (tail.length > 1 && LEADING_FILLER.has(tail[0]!.toLowerCase().replace(/^[^a-z0-9]+/, ''))) {
    tail = tail.slice(1);
    push(tail.join(' '));
  }
  const words = t.split(' ').filter(Boolean);
  if (words.length > 2) push(words.slice(0, 2).join(' '));
  if (words.length > 1) push(words[0]!);
  return out.filter((v) => {
    const tokens = coreKey(v).split(' ').filter((w) => w.length >= 2 && !GENERIC_NAME_WORDS.has(w));
    return tokens.length > 0 || compareNames(v, base) !== 'different';
  });
}

/** Whether a search result's description can plausibly be the company named. */
export function plausibleName(given: string, description: string): boolean {
  if (!description) return false;
  if (compareNames(given, description) !== 'different') return true;
  const gTokens = coreKey(given).split(' ').filter((w) => w.length >= 2 && !GENERIC_NAME_WORDS.has(w));
  const d = coreKey(description);
  const dTokens = new Set(d.split(' '));
  if (!gTokens.length) return false;
  return gTokens.some((w) => dTokens.has(w) || d.includes(w));
}

interface SearchRow { code: string; description: string; type: string }
const typeRank = (t: string) => (/^(stock|dr)$/i.test(t) ? 0 : 1);
/** Pick the search row that names the given company, ordinary shares before funds and ETFs. */
export function chooseRow(given: string, rows: SearchRow[]): SearchRow | null {
  const ordered = [...rows].sort((a, b) => typeRank(a.type) - typeRank(b.type));
  return ordered.find((r) => /^[A-Z0-9]{1,6}$/.test(r.code) && plausibleName(given, r.description)) ?? null;
}

async function tvSearch(query: string): Promise<SearchRow[]> {
  const d = await postJson(TV_URL, {
    filter: [{ left: 'description', operation: 'match', right: query }, { left: 'exchange', operation: 'equal', right: 'ASX' }],
    columns: ['name', 'description', 'type', 'market_cap_basic'],
    sort: { sortBy: 'market_cap_basic', sortOrder: 'desc' },
    range: [0, 5],
  }, { timeoutMs: 10_000, headers: { 'User-Agent': ASX_UA } });
  const rows: any[] = Array.isArray(d?.data) ? d.data : [];
  return rows.map((r) => {
    const dd: unknown[] = Array.isArray(r?.d) ? r.d : [];
    const s = String(r?.s ?? '');
    return { code: (s.startsWith('ASX:') ? s.slice(4) : String(dd[0] ?? '')).toUpperCase(), description: String(dd[1] ?? ''), type: String(dd[2] ?? '') };
  }).filter((r) => !/^(index|crypto|forex|futures?)$/i.test(r.type));
}

async function yahooSearch(query: string): Promise<SearchRow[]> {
  const d = await getJson(`${YAHOO_URL}?q=${encodeURIComponent(query)}&quotesCount=6&newsCount=0`, { timeoutMs: 10_000, headers: { 'User-Agent': ASX_UA, Accept: 'application/json' } });
  const quotes: any[] = Array.isArray(d?.quotes) ? d.quotes : [];
  return quotes
    .filter((q) => q?.exchange === 'ASX' && /\.AX$/i.test(String(q?.symbol ?? '')) && /^(EQUITY|ETF)$/i.test(String(q?.quoteType ?? '')))
    .map((q) => ({ code: String(q.symbol).replace(/\.AX$/i, '').toUpperCase(), description: String(q.longname ?? q.shortname ?? ''), type: String(q.quoteType ?? '') }));
}

export interface NameResolution { code: string; displayName: string; by: 'tradingview' | 'yahoo'; query: string; variant: string }
const resolutionCache = new TtlCache<{ resolution: NameResolution | null; attempts: AsxSource[] }>(24 * 3600_000, 1000);

/** Resolve a company name to an ASX code: TradingView's Australia scanner first, Yahoo Finance search second. */
export async function resolveAsxName(raw: string): Promise<{ resolution: NameResolution | null; attempts: AsxSource[] }> {
  const key = raw.replace(/\s+/g, ' ').trim().toLowerCase();
  const hit = resolutionCache.get(key);
  if (hit !== undefined) return hit;
  const variants = nameVariants(raw);
  const attempts: AsxSource[] = [];
  let tvError: string | null = null;
  let yahooError: string | null = null;
  for (const v of variants) {
    try {
      const pick = chooseRow(raw, await tvSearch(v));
      if (pick) {
        const resolution: NameResolution = { code: pick.code, displayName: pick.description, by: 'tradingview', query: v, variant: v };
        attempts.push({ name: TV_NAME, url: TV_URL, status: 'ok', value: `ASX:${pick.code} (query "${v}")` });
        const out = { resolution, attempts };
        resolutionCache.set(key, out);
        return out;
      }
    } catch (err) { tvError = msg(err); break; }
  }
  attempts.push({ name: TV_NAME, url: TV_URL, status: tvError ? `failed: ${tvError}` : 'no ASX match', value: null });
  for (const v of variants) {
    try {
      const pick = chooseRow(raw, await yahooSearch(v));
      if (pick) {
        const resolution: NameResolution = { code: pick.code, displayName: pick.description, by: 'yahoo', query: v, variant: v };
        attempts.push({ name: YAHOO_NAME, url: `${YAHOO_URL}?q=${encodeURIComponent(v)}&quotesCount=6&newsCount=0`, status: 'ok', value: `ASX:${pick.code} (query "${v}")` });
        const out = { resolution, attempts };
        resolutionCache.set(key, out);
        return out;
      }
    } catch (err) { yahooError = msg(err); break; }
  }
  attempts.push({ name: YAHOO_NAME, url: YAHOO_URL, status: yahooError ? `failed: ${yahooError}` : 'no ASX match', value: null });
  // A resolver that failed is not a "no match": only conclude that when every resolver answered.
  if (tvError || yahooError) {
    const parts = [tvError ? `${TV_NAME} failed (${tvError})` : '', yahooError ? `${YAHOO_NAME} failed (${yahooError})` : ''].filter(Boolean);
    throw new LiveUpstreamError(`could not resolve "${raw}" to an ASX listing: ${parts.join('; ')}`);
  }
  const out = { resolution: null, attempts };
  resolutionCache.set(key, out);
  return out;
}

// ---------------------------------------------------------------- mentions (routing)

export interface AsxMention {
  code: string | null;   // a code written as ASX:WOW, ASX WOW, ASX-WOW or WOW.AX
  marked: boolean;       // true when the entity wrote the code with an ASX marker
  cleaned: string;       // the entity with those markers removed
  mentionsAsx: boolean;  // the entity or question mentions ASX or Australia/Australian
}
const MARKER_PATTERNS: RegExp[] = [
  /\bASX\s*:\s*([A-Za-z0-9]{1,6})\b/gi,
  /\bASX[\s-]+([A-Z]{1,5})\b/g,
  /\b([A-Za-z0-9]{1,6})\.AX\b/gi,
];

/** Find an explicitly marked ASX code in the entity, and whether the request mentions ASX or Australia. */
export function parseAsxMentions(entityRaw: string, questionRaw = ''): AsxMention {
  let code: string | null = null;
  let cleaned = entityRaw;
  for (const re of MARKER_PATTERNS) {
    cleaned = cleaned.replace(re, (...args) => {
      const m = args[0] as string;
      const g = args[1] as string;
      if (!code && g) code = g.toUpperCase();
      return ' ';
    });
  }
  const text = `${entityRaw} ${questionRaw}`;
  const mentionsAsx = /\bASX\b/i.test(text) || /\bAustralia(?:n)?\b/i.test(text);
  return { code, marked: code !== null, cleaned: cleaned.replace(/\s+/g, ' ').trim(), mentionsAsx };
}

/** An ASX code written directly (WOW, asx:wow, ASX:WOW, WOW.AX) reduced to its code, or null when it is not one. */
export function cleanAsxCode(raw: string): string | null {
  const s = raw.trim()
    .replace(/\.AX$/i, '')
    .replace(/^ASX\s*[:\-]\s*(?=.)/i, '')
    .replace(/^ASX\s+(?=[A-Za-z0-9])/i, '')
    .toUpperCase();
  return /^[A-Z0-9]{1,6}$/.test(s) ? s : null;
}

// ---------------------------------------------------------------- upstream reads

interface JsonHostResult {
  name: string; url: string;
  kind: 'ok' | 'not_found' | 'failed';
  data?: any;
  error?: string;
}

const jsonCache = new TtlCache<JsonHostResult[]>(60_000, 400);

async function fetchJsonHost(code: string): Promise<JsonHostResult[]> {
  const key = code;
  const hit = jsonCache.get(key);
  if (hit) return hit;
  const out: JsonHostResult[] = [];
  for (const h of ASX_JSON_HOSTS) {
    const url = `${h.base}/companies/${encodeURIComponent(code)}/announcements`;
    let res: Response;
    try {
      res = await fetch(url, { headers: { 'User-Agent': ASX_UA, Accept: 'application/json' }, signal: AbortSignal.timeout(12_000) });
    } catch (err) {
      out.push({ name: h.name, url, kind: 'failed', error: msg(err) });
      continue;
    }
    if (res.status === 400) { out.push({ name: h.name, url, kind: 'not_found' }); continue; }
    if (!res.ok) { out.push({ name: h.name, url, kind: 'failed', error: `HTTP ${res.status}` }); continue; }
    try {
      const data = await res.json();
      parseLatestJson(data);
      out.push({ name: h.name, url, kind: 'ok', data });
    } catch (err) {
      out.push({ name: h.name, url, kind: 'failed', error: `unreadable response: ${msg(err)}` });
    }
  }
  jsonCache.set(key, out);
  return out;
}

export const histUrl = (code: string, year: number) => `${ASX_HIST}?by=asxCode&asxCode=${encodeURIComponent(code)}&timeframe=Y&year=${year}`;

const yearCache = new TtlCache<ParsedPage>(10 * 60_000, 500);

async function fetchYearPage(code: string, year: number): Promise<ParsedPage> {
  const key = `${code}|${year}`;
  const hit = yearCache.get(key);
  if (hit) return hit;
  const url = histUrl(code, year);
  let res: Response;
  try {
    res = await fetch(url, { headers: { 'User-Agent': ASX_UA, Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'en-AU,en;q=0.9' }, signal: AbortSignal.timeout(30_000) });
  } catch (err) {
    throw new LiveUpstreamError(`ASX historical announcements list did not answer for ${code} ${year}: ${msg(err)}`);
  }
  if (!res.ok) {
    throw new LiveUpstreamError(`ASX historical announcements list answered HTTP ${res.status}${res.status === 403 || res.status === 429 ? ' (the request was blocked)' : ''} for ${code} ${year}`);
  }
  const html = await res.text();
  if (/invalid search year/i.test(html)) throw new LiveUpstreamError(`ASX rejected the search year ${year}`);
  const page = parseHistoricalPage(html);
  yearCache.set(key, page);
  return page;
}

// ---------------------------------------------------------------- code probe

export interface ProbeResult { state: 'valid' | 'invalid' | 'unknown'; code: string; displayName: string | null; issueType: string | null; error?: string }
const probeCache = new TtlCache<ProbeResult>(5 * 60_000, 1000);

/**
 * Is this an ASX code? The latest-announcements JSON feed knows listed
 * companies and securities (400 "Symbol not found" otherwise); ASX's
 * historical list knows company codes (3 characters), including delisted
 * ones, and says "does not match any companies code" for anything else.
 */
export async function probeAsxCode(code: string, allowHistorical = true): Promise<ProbeResult> {
  // Keyed by scope too: a JSON-only probe cannot tell a delisted company code (still on the historical
  // list) from an unknown one, so its "invalid" must not answer a later probe that reads the historical list.
  const cacheKey = `${code}|${allowHistorical ? 'h' : 'j'}`;
  const hit = probeCache.get(cacheKey);
  if (hit) return hit;
  const hosts = await fetchJsonHost(code);
  const okHost = hosts.find((h) => h.kind === 'ok');
  if (okHost) {
    const parsed = parseLatestJson(okHost.data);
    const out: ProbeResult = { state: 'valid', code, displayName: parsed.displayName || null, issueType: parsed.issueType };
    probeCache.set(cacheKey, out);
    return out;
  }
  const anyNotFound = hosts.some((h) => h.kind === 'not_found');
  const allFailed = hosts.every((h) => h.kind === 'failed');
  let histError: string | null = null;
  if (allowHistorical) {
    try {
      const page = await fetchYearPage(code, Number(todaySydney().slice(0, 4)));
      if (page.invalidCode) {
        const out: ProbeResult = { state: 'invalid', code, displayName: null, issueType: null };
        probeCache.set(cacheKey, out);
        return out;
      }
      if (page.displayName) {
        const out: ProbeResult = { state: 'valid', code, displayName: page.displayName, issueType: null };
        probeCache.set(cacheKey, out);
        return out;
      }
    } catch (err) { histError = msg(err); }
  }
  if (anyNotFound) {
    if (allFailed) {
      // The JSON feed is down and the historical page did not answer either: cannot tell.
      return { state: 'unknown', code, displayName: null, issueType: null, error: histError ?? 'ASX feeds unavailable' };
    }
    const out: ProbeResult = { state: 'invalid', code, displayName: null, issueType: null };
    probeCache.set(cacheKey, out);
    return out;
  }
  return {
    state: 'unknown', code, displayName: null, issueType: null,
    error: histError ?? (hosts.map((h) => (h.kind === 'failed' ? h.error : '')).filter(Boolean).join('; ') || 'ASX feeds unavailable'),
  };
}

// ---------------------------------------------------------------- plan (routing decision)

export interface AsxPlanInput {
  code: string | null;        // a code written with an ASX marker (ASX:WOW, WOW.AX)
  ticker: string | null;      // a symbol written in brackets such as (WOW), when not marked as a US exchange symbol
  name: string;               // the remaining company name (may be '')
  mentionsAsx: boolean;       // the entity or question mentions ASX or Australia
  secOnlyForms: boolean;      // an SEC-only form (10-K, 8-K, ...) was named
  allowName: boolean;         // a company name may be resolved to an ASX listing
  allowCode: boolean;         // a bare single token may be read as an ASX code
}
export interface AsxPlan {
  code: string;
  displayName: string;
  resolvedBy: 'given' | 'tradingview' | 'yahoo';
  given: string;              // the code or name as written in the request
  query: string | null;       // the search query that matched (name resolution only)
  matchedName: string;        // the text that identified the company (for removing it from topic detection)
  attempts: AsxSource[];      // resolver attempts (empty when the code was given)
}

/** A single token that could be an ASX code: 1-6 letters or digits, written in capitals, in lower case, or with an ASX mention. */
export function isBareCodeCandidate(token: string, mentionsAsx: boolean): boolean {
  if (!/^[A-Za-z0-9]{1,6}$/.test(token)) return false;
  return token === token.toUpperCase() || token === token.toLowerCase() || mentionsAsx;
}

/**
 * Decide whether a request names an ASX entity and which code it is.
 * Returns null when the request should go to the SEC/UK path. Throws
 * LiveNotFoundError for an explicitly marked code that ASX does not list, and
 * LiveUpstreamError when ASX could not be read to confirm a marked code.
 */
export async function planAsx(input: AsxPlanInput): Promise<AsxPlan | null> {
  const name = input.name.replace(/\s+/g, ' ').trim();
  const givenCode = input.code ?? input.ticker;
  if (givenCode) {
    const code = cleanAsxCode(givenCode);
    if (code) {
      const probe = await probeAsxCode(code, true);
      if (probe.state === 'valid') {
        return { code, displayName: probe.displayName ?? code, resolvedBy: 'given', given: input.code ? givenCode.toUpperCase() : (name || givenCode.toUpperCase()), query: null, matchedName: input.code ? givenCode.toUpperCase() : name, attempts: [] };
      }
      if (probe.state === 'invalid' && input.code) {
        throw new LiveNotFoundError(`"${input.code.toUpperCase()}" is not an ASX code: ASX lists no company or security with that code`);
      }
      if (probe.state === 'unknown' && input.code) {
        throw new LiveUpstreamError(`could not confirm ASX code "${input.code.toUpperCase()}": ${probe.error ?? 'ASX feeds unavailable'}`);
      }
    }
  }
  if (!name) return null;
  if (/^[A-Za-z0-9]{1,6}$/.test(name) && input.allowCode && !input.secOnlyForms && isBareCodeCandidate(name, input.mentionsAsx)) {
    const probe = await probeAsxCode(name.toUpperCase(), false);
    if (probe.state === 'valid') {
      return { code: name.toUpperCase(), displayName: probe.displayName ?? name.toUpperCase(), resolvedBy: 'given', given: name, query: null, matchedName: name, attempts: [] };
    }
  }
  if (input.allowName) {
    const { resolution, attempts } = await resolveAsxName(name);
    if (resolution) {
      return { code: resolution.code, displayName: resolution.displayName, resolvedBy: resolution.by, given: name, query: resolution.query, matchedName: resolution.variant, attempts };
    }
  }
  return null;
}

// ---------------------------------------------------------------- data for one code and period

export interface AsxPeriod { from: string; to: string; label: string; assumed: boolean }

export interface ClampedPeriod { from: string; to: string; future: boolean; notes: string[] }

/** Effective period for the ASX list: dates are Sydney calendar dates; the list begins in 1998 and ends today. */
export function clampPeriod(from: string, to: string, now = new Date()): ClampedPeriod {
  const today = todaySydney(now);
  const notes: string[] = [];
  let f = from, t = to;
  const first = `${FIRST_YEAR}-01-01`;
  if (f < first) { f = first; notes.push(`ASX's online announcements list begins in ${FIRST_YEAR}, so the period was read from ${first}.`); }
  if (t > today) { t = today; notes.push(`The period ended after today (${today}), so it was read to ${today}.`); }
  const future = f > today;
  if (future) { notes.push(`The period begins after today (${today}), so no announcements have been released in it yet.`); return { from: f, to: t, future, notes }; }
  const years = Number(t.slice(0, 4)) - Number(f.slice(0, 4)) + 1;
  if (years > MAX_YEARS) {
    throw new LiveInputError(`the period spans ${years} calendar years; ASX's list is read one calendar year per request, so ask for at most ${MAX_YEARS} years (e.g. "since ${Number(t.slice(0, 4)) - MAX_YEARS + 1}")`);
  }
  return { from: f, to: t, future, notes };
}

export interface AsxData {
  displayName: string;
  announcements: AsxAnnouncement[];   // in the period, unfiltered, newest first
  sources: AsxSource[];
  notes: string[];
  years: number[];
  historicalAvailable: boolean;
}

async function fetchAsxData(code: string, from: string, to: string, future: boolean, fallbackDisplayName: string): Promise<AsxData> {
  const sources: AsxSource[] = [];
  const notes: string[] = [];
  const years: number[] = [];
  let displayName: string | null = null;
  let invalidCode = false;
  let historicalAvailable = true;
  const rows: AsxAnnouncement[] = [];
  const startYear = Number(from.slice(0, 4));
  const endYear = Number(to.slice(0, 4));
  if (!future) {
    for (let y = startYear; y <= endYear; y++) {
      const url = histUrl(code, y);
      const page = await fetchYearPage(code, y);   // throws LiveUpstreamError on HTTP or network failure
      if (page.invalidCode) {
        invalidCode = true;
        sources.push({ name: `ASX historical announcements ${y}`, url, status: 'code not found on the historical list', value: 0 });
        break;
      }
      if (page.displayName && !displayName) displayName = page.displayName;
      years.push(y);
      sources.push({ name: `ASX historical announcements ${y}`, url, status: 'ok', value: page.rows.length });
      for (const r of page.rows) if (r.date >= from && r.date <= to) rows.push(rowToAnnouncement(r));
    }
  }
  if (invalidCode || future) historicalAvailable = false;

  const hosts = await fetchJsonHost(code);
  let jsonOk = 0;
  const jsonItems: JsonItem[] = [];
  for (const h of hosts) {
    if (h.kind === 'ok') {
      jsonOk++;
      const parsed = parseLatestJson(h.data);
      if (parsed.displayName && !displayName) displayName = parsed.displayName;
      sources.push({ name: h.name, url: h.url, status: 'ok', value: parsed.items.length });
      for (const it of parsed.items) {
        const t = sydneyTimeFromUtc(it.utcMs);
        const date = t.sydney_time.slice(0, 10);
        if (date >= from && date <= to) jsonItems.push(it);
      }
    } else if (h.kind === 'not_found') {
      sources.push({ name: h.name, url: h.url, status: 'symbol not found (HTTP 400)', value: 0 });
    } else {
      sources.push({ name: h.name, url: h.url, status: `failed: ${h.error ?? 'error'}`, value: null });
      notes.push(`The ${h.name} feed could not be read (${h.error ?? 'error'}), so announcements made after the historical list was last updated may be missing.`);
    }
  }
  if (invalidCode) {
    if (jsonOk === 0) {
      if (hosts.every((h) => h.kind === 'failed')) {
        throw new LiveUpstreamError(`could not confirm whether "${code}" is an ASX code: ${hosts.map((h) => `${h.name}: ${h.error ?? 'error'}`).join('; ')}`);
      }
      throw new LiveNotFoundError(`ASX lists no company or security with the code "${code}"`);
    }
    notes.push(`ASX's historical announcements list covers company codes only and does not hold ${code}, so this answer comes from ASX's latest-announcements feed alone, which carries only the most recent announcements and may be incomplete.`);
  }

  const announcements = mergeAnnouncements(rows, jsonItems);
  return { displayName: displayName ?? fallbackDisplayName, announcements, sources, notes, years, historicalAvailable };
}

// ---------------------------------------------------------------- response

export interface BuildInput {
  code: string;
  displayName: string;
  askedFrom: string;                  // the period as requested (the answer names this window)
  askedTo: string;
  period: AsxPeriod;                  // the effective window read from ASX (clamped to 1998..today)
  topic: TopicMatch | null;
  announcements: AsxAnnouncement[];   // all in the period, unfiltered, newest first
  resolvedFrom: string | null;
  notes: string[];
  sources: AsxSource[];
  years: number[];
  limit: number;                      // how many matched announcements the `announcements` array carries
  mode: 'direct' | 'monitor';
}

export interface AsxResponse {
  answer: string;
  brief: string;
  entity: string;
  identifier: string;
  code: string;
  company: string;
  filing_count: number;               // matching announcements (after the topic filter)
  filing_count_in_period: number;     // every announcement in the period
  price_sensitive_count: number;      // matching announcements that are price-sensitive
  price_sensitive_count_in_period: number;
  filings: string[];                  // titles, newest first (at most 25)
  urls: string[];                     // document URLs, same order
  announcements: AsxAnnouncement[];   // matching announcements, newest first, up to `limit`
  announcements_truncated: boolean;
  topic: { requested: string | null; label: string; ids: string[]; keywords: string[]; literal: boolean } | null;
  period: { from: string; to: string; read_from: string; read_to: string; label: string; assumed: boolean };
  latest: { date: string; form: string; url: string; headline: string } | null;
  forms: string[];
  resolved_from: string | null;
  source: string;
  source_url: string;
  sources: AsxSource[];
  method: string;
  read_at: string;
}

const MONTH_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "16 Dec 2026, 5:10 pm Sydney (06:10 UTC)" from the stored ISO times. */
export function formatTime(a: { sydney_time: string; utc_time: string }): string {
  const sd = a.sydney_time.slice(0, 10), st = a.sydney_time.slice(11, 16);
  const [y, mo, d] = sd.split('-').map(Number) as [number, number, number];
  const [h, mi] = st.split(':').map(Number) as [number, number];
  const h12 = h % 12 === 0 ? 12 : h % 12;
  const ampm = h < 12 ? 'am' : 'pm';
  const ud = a.utc_time.slice(0, 10), ut = a.utc_time.slice(11, 16);
  const utcText = ud === sd ? `${ut} UTC` : `${ud} ${ut} UTC`;
  return `${d} ${MONTH_ABBR[mo - 1]} ${y}, ${h12}:${pad2(mi)} ${ampm} Sydney (${utcText})`;
}

export function brief80(s: string): string {
  const t = s.replace(/\s+/g, ' ').trim();
  if (t.length <= 80) return t;
  const cut = t.slice(0, 80);
  const sp = cut.lastIndexOf(' ');
  return (sp > 40 ? cut.slice(0, sp) : cut).trim();
}

export function announcementTitle(a: AsxAnnouncement, code: string): string {
  return `${a.headline}${a.price_sensitive ? ' [price-sensitive]' : ''} (${a.sydney_time.slice(0, 10)}, ASX:${code})`;
}

/** Build the answer, brief, scored fields and structured lists from announcements already read. */
export function buildAsxResponse(input: BuildInput): AsxResponse {
  const { code, displayName, period, topic, announcements: all, limit } = input;
  const id = `${displayName} (ASX:${code})`;
  const when = input.askedFrom === input.askedTo ? `on ${input.askedFrom}` : `from ${input.askedFrom} to ${input.askedTo}`;
  const assumedNote = period.assumed ? ' (the last 12 months, as no period was given)' : '';
  const ordered = sortAnnouncements(all);
  const matched = topic ? ordered.filter((a) => topic.test(a.headline)) : ordered;
  const k = matched.length;
  const total = ordered.length;
  const psMatched = matched.filter((a) => a.price_sensitive).length;
  const psTotal = ordered.filter((a) => a.price_sensitive).length;
  const shown = matched.slice(0, LIST_MAX);
  const listed = matched.slice(0, limit);
  const latest = matched[0] ?? null;

  let text: string;
  if (total === 0) {
    text = `${id} released no ASX announcements ${when}${assumedNote}.`;
  } else if (topic) {
    const topicPhrase = topic.literal
      ? `the words "${topic.requested}" (matched literally; not one of the documented topics)`
      : `${topic.label} (headline keywords: ${topic.keywords.join(', ')})`;
    text = `${id}: ${k} of ${total} announcement${total === 1 ? '' : 's'} in the period ${when}${assumedNote} ${k === 1 ? 'mentions' : 'mention'} ${topicPhrase}.`;
    if (k > 0) {
      text += ` Latest: ${formatTime(latest!)}: ${latest!.headline}${latest!.price_sensitive ? ' [price-sensitive]' : ''}, ${latest!.document_url}.`;
      text += psMatched === 0
        ? (k === 1 ? ' It is not price-sensitive.' : ` None of the ${k} are price-sensitive.`)
        : (k === 1 ? ' It is price-sensitive.' : ` ${psMatched} of the ${k} are price-sensitive.`);
    } else {
      text += ` None of the ${total} announcements in the period match those ${topic.literal ? 'words' : 'keywords'}.`;
    }
  } else {
    text = `${id} released ${total} ASX announcement${total === 1 ? '' : 's'} ${when}${assumedNote}, ${total === 1 ? `which is ${psTotal ? '' : 'not '}price-sensitive` : `${psTotal} of them price-sensitive`}.`;
    text += ` Latest: ${formatTime(latest!)}: ${latest!.headline}${latest!.price_sensitive ? ' [price-sensitive]' : ''}, ${latest!.document_url}.`;
  }
  if (input.mode === 'monitor' && k > LIST_MAX) text += ` The filings list shows the newest ${LIST_MAX} of ${k}; every match is in "announcements".`;
  if (k > limit) text += ` The announcements list shows the newest ${limit} of ${k}.`;

  const coverage = input.years.length
    ? `Announcements come from ASX's historical announcements list (asx.com.au, calendar year${input.years.length === 1 ? '' : 's'} ${input.years.join(', ')}) merged with ASX's latest-announcements feed; times are Sydney local (AEST/AEDT) with the UTC equivalent.`
    : `Announcements come from ASX's latest-announcements feed; times are Sydney local (AEST/AEDT) with the UTC equivalent.`;
  text += ` ${coverage}`;
  for (const n of input.notes) if (n) text += ` ${n}`;
  if (input.resolvedFrom) text += ` ${input.resolvedFrom}`;

  const brief = topic
    ? brief80(`${code} ${k} of ${total} ASX announcement${total === 1 ? '' : 's'} ${k === 1 ? 'mentions' : 'mention'} ${topic.literal ? `"${topic.requested}"` : topic.label}`)
    : brief80(`${code} ${total} ASX announcement${total === 1 ? '' : 's'}, ${period.label}`);

  return {
    answer: text,
    brief,
    entity: displayName,
    identifier: `ASX:${code}`,
    code,
    company: displayName,
    filing_count: k,
    filing_count_in_period: total,
    price_sensitive_count: psMatched,
    price_sensitive_count_in_period: psTotal,
    filings: shown.map((a) => announcementTitle(a, code)),
    urls: shown.map((a) => a.document_url),
    announcements: listed,
    announcements_truncated: k > listed.length,
    topic: topic ? { requested: topic.requested, label: topic.label, ids: topic.ids, keywords: topic.keywords, literal: topic.literal } : null,
    period: { from: input.askedFrom, to: input.askedTo, read_from: period.from, read_to: period.to, label: period.label, assumed: period.assumed },
    latest: latest ? { date: latest.sydney_time.slice(0, 10), form: 'ASX announcement', url: latest.document_url, headline: latest.headline } : null,
    forms: [],
    resolved_from: input.resolvedFrom,
    source: SOURCE_NAME,
    source_url: `https://www.asx.com.au/markets/company/${code}`,
    sources: input.sources,
    method: 'ASX announcements: the historical announcements list (asx.com.au, one page per calendar year touched by the period) merged by UTC minute and headline with ASX\'s latest-announcements JSON feed (two hosts); dates and times converted to Australia/Sydney with the UTC offset; topic filter by the documented headline keywords; newest first',
    read_at: new Date().toISOString(),
  };
}

// ---------------------------------------------------------------- handlers

function leftoverText(entityRaw: string, plan: AsxPlan): string {
  let s = entityRaw;
  for (const re of MARKER_PATTERNS) s = s.replace(re, ' ');
  if (plan.matchedName && plan.matchedName.length >= 3) {
    const esc = plan.matchedName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    s = s.replace(new RegExp(esc, 'ig'), ' ');
  }
  return s.replace(/\b(?:asx|announcements?|announced|disclosures?|filings?)\b/gi, ' ').replace(/\s+/g, ' ').trim();
}

function resolutionSentence(plan: AsxPlan, displayName: string): string | null {
  if (plan.resolvedBy === 'given') {
    return plan.given.toUpperCase() !== plan.code ? `The ASX code ${plan.code} was given in the request with the name "${plan.given}".` : null;
  }
  const by = plan.resolvedBy === 'tradingview' ? 'TradingView ASX scanner' : 'Yahoo Finance search';
  return `The name "${plan.given}" was resolved to ASX:${plan.code} (${displayName}) by the ${by}${plan.query ? ` (query "${plan.query}")` : ''}.`;
}

export interface MonitorAsxInput {
  plan: AsxPlan;
  period: AsxPeriod;
  question: string;
  entityRaw: string;
  formLabels: string[];
  now?: Date;
}

/**
 * The ASX branch of REGULATORY_FILING_MONITOR_GENERAL: the same answer shape
 * as the SEC EDGAR and Companies House branches (entity, filing_count,
 * filings newest first, urls in the same order), built from ASX announcements.
 */
export async function monitorAsxFilings(input: MonitorAsxInput): Promise<AsxResponse> {
  const now = input.now ?? new Date();
  const { plan, period } = input;
  const leftover = leftoverText(input.entityRaw, plan);
  const topic = resolveTopic(null, `${input.question} ${leftover}`);
  const clamped = clampPeriod(period.from, period.to, now);
  const notes = [...clamped.notes];
  if (input.formLabels.length) {
    notes.push(`ASX announcements carry no SEC or UK form types, so the ${input.formLabels.join(' / ')} filter was not applied; every announcement in the period was counted.`);
  }
  const data = await fetchAsxData(plan.code, clamped.from, clamped.to, clamped.future, plan.displayName);
  const resolvedFrom = resolutionSentence(plan, data.displayName);
  return buildAsxResponse({
    code: plan.code, displayName: data.displayName, askedFrom: period.from, askedTo: period.to, period: { from: clamped.from, to: clamped.to, label: period.label, assumed: period.assumed },
    topic, announcements: data.announcements, resolvedFrom, notes: [...notes, ...data.notes],
    sources: [...plan.attempts, ...data.sources], years: data.years,
    limit: MAX_LIMIT, mode: 'monitor',
  });
}

const isoDateRe = /^(\d{4})-(\d{2})-(\d{2})/;

function normIsoDate(raw: string, field: string): string {
  const m = isoDateRe.exec(raw.trim());
  if (!m) throw new LiveInputError(`${field} "${raw.slice(0, 40)}" is not an ISO date: use YYYY-MM-DD, e.g. 2026-12-01`);
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) throw new LiveInputError(`${field} "${raw.slice(0, 40)}" is not a real date`);
  return `${m[1]}-${m[2]}-${m[3]}`;
}

function shiftYears(iso: string, years: number): string {
  const [y, mo, d] = iso.split('-').map(Number) as [number, number, number];
  const lastDay = new Date(Date.UTC(y + years, mo, 0)).getUTCDate();
  return `${String(y + years).padStart(4, '0')}-${pad2(mo)}-${pad2(Math.min(d, lastDay))}`;
}

/**
 * GET|POST /intel/asx/announcements
 *   input: { code | company, from, to, topic?, limit? }  (also accepts entity/ticker/symbol/q, start/end)
 *   from and to are ISO dates read as Sydney calendar dates; when omitted the period is the last 12 months.
 * Returns every matching announcement (newest first, up to limit; default and maximum 500) with
 * headline, sydney_time, utc_time, price_sensitive, pages, document_url, document_id, plus the
 * answer, brief, sources, method and read_at fields.
 */
export async function asxAnnouncements(input: unknown = {}): Promise<AsxResponse> {
  const i = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const pick = (...keys: string[]): string => {
    for (const k of keys) {
      const v = i[k];
      if (typeof v === 'string' && v.trim()) return v.trim();
      if (typeof v === 'number' && Number.isFinite(v)) return String(v);
    }
    return '';
  };
  const now = new Date();
  const codeField = pick('code', 'ticker', 'symbol');
  const companyField = pick('company', 'entity', 'issuer', 'q');
  const topicRaw = pick('topic', 'about', 'subject').slice(0, 80);
  const limitRaw = pick('limit', 'max');
  const fromRaw = pick('from', 'start', 'date_from', 'since');
  const toRaw = pick('to', 'end', 'date_to', 'until');

  if (!codeField && !companyField) {
    throw new LiveInputError('code or company is required: an ASX code such as WOW, ASX:WOW or WOW.AX, or a company name such as Woolworths Group');
  }
  if (codeField.length > 80 || companyField.length > 200) throw new LiveInputError('code may be at most 80 characters and company at most 200');
  let limit = MAX_LIMIT;
  if (limitRaw) {
    if (!/^\d+$/.test(limitRaw) || Number(limitRaw) < 1 || Number(limitRaw) > MAX_LIMIT) throw new LiveInputError(`limit must be a whole number from 1 to ${MAX_LIMIT}`);
    limit = Number(limitRaw);
  }
  const today = todaySydney(now);
  const to = toRaw ? normIsoDate(toRaw, 'to') : today;
  const from = fromRaw ? normIsoDate(fromRaw, 'from') : shiftYears(to, -1);
  if (from > to) throw new LiveInputError(`from (${from}) is after to (${to})`);
  if (from > today) throw new LiveInputError(`from (${from}) is after today (${today}): ASX lists only announcements already released`);

  let plan: AsxPlan | null = null;
  let companyTopicText = '';
  if (codeField) {
    const code = cleanAsxCode(codeField);
    if (!code) throw new LiveInputError(`"${codeField.slice(0, 40)}" is not an ASX code: give 1-6 letters or digits, e.g. WOW, ASX:WOW or WOW.AX`);
    const probe = await probeAsxCode(code, true);
    if (probe.state === 'invalid') throw new LiveNotFoundError(`ASX lists no company or security with the code "${code}"`);
    if (probe.state === 'unknown') throw new LiveUpstreamError(`could not confirm ASX code "${code}": ${probe.error ?? 'ASX feeds unavailable'}`);
    plan = { code, displayName: probe.displayName ?? code, resolvedBy: 'given', given: code, query: null, matchedName: code, attempts: [] };
  } else {
    const mention = parseAsxMentions(companyField, '');
    if (mention.code) {
      const probe = await probeAsxCode(mention.code, true);
      if (probe.state === 'invalid') throw new LiveNotFoundError(`"${mention.code}" is not an ASX code: ASX lists no company or security with that code`);
      if (probe.state === 'unknown') throw new LiveUpstreamError(`could not confirm ASX code "${mention.code}": ${probe.error ?? 'ASX feeds unavailable'}`);
      plan = { code: mention.code, displayName: probe.displayName ?? mention.code, resolvedBy: 'given', given: mention.code, query: null, matchedName: mention.code, attempts: [] };
    } else {
      const name = mention.cleaned.replace(NAME_NOISE_RE, ' ').replace(/\s+/g, ' ').replace(/^[\s,.;:()\-]+|[\s,.;:()\-]+$/g, '').trim();
      if (!name) throw new LiveInputError('name the ASX code or the company, e.g. WOW or Woolworths Group');
      if (/^[A-Za-z0-9]{1,6}$/.test(name)) {
        // The historical list is consulted too, so a delisted company code (e.g. NCM) answers here as it does with `code`.
        const probe = await probeAsxCode(name.toUpperCase(), true);
        if (probe.state === 'valid') {
          plan = { code: name.toUpperCase(), displayName: probe.displayName ?? name.toUpperCase(), resolvedBy: 'given', given: name, query: null, matchedName: name, attempts: [] };
        }
      }
      if (!plan) {
        const { resolution, attempts } = await resolveAsxName(name);
        if (!resolution) throw new LiveNotFoundError(`no ASX-listed company matches "${name}" (${TV_NAME} and ${YAHOO_NAME})`);
        plan = { code: resolution.code, displayName: resolution.displayName, resolvedBy: resolution.by, given: name, query: resolution.query, matchedName: resolution.variant, attempts };
      }
    }
    companyTopicText = leftoverText(companyField, plan);
  }
  const topic = resolveTopic(topicRaw || null, companyTopicText);
  const clamped = clampPeriod(from, to, now);
  const data = await fetchAsxData(plan.code, clamped.from, clamped.to, false, plan.displayName);
  const resolvedFrom = resolutionSentence(plan, data.displayName);
  return buildAsxResponse({
    code: plan.code, displayName: data.displayName, askedFrom: from, askedTo: to, period: { from: clamped.from, to: clamped.to, label: from === to ? from : `${from} to ${to}`, assumed: false },
    topic, announcements: data.announcements, resolvedFrom, notes: [...clamped.notes, ...data.notes],
    sources: [...plan.attempts, ...data.sources], years: data.years,
    limit, mode: 'direct',
  });
}
