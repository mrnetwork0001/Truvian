/**
 * NEWS_SEARCH_GENERAL and NEWS_HEADLINES_GENERAL: live news coverage of a
 * topic, entity or event, and current headlines for a topic or region.
 *
 * Both handlers read several keyless news feeds at once and merge them:
 *
 *   - Google News RSS search (news.google.com/rss/search, with a when:Nd
 *     operator), in the Australian locale (hl=en-AU, gl=AU, ceid=AU:en) when
 *     the query concerns Australia or an Australian organisation, otherwise
 *     en-US;
 *   - Google News RSS top stories for a region (news.google.com/rss);
 *   - Bing News RSS (bing.com/news/search?format=rss, market en-AU or en-US);
 *     the article URL is taken from the redirect link's `url` parameter and
 *     the publisher from the item's News:Source element;
 *   - ABC News (Australia) RSS feeds (Top Stories, Just In) and Guardian
 *     Australia RSS, whose general items are kept only when every significant
 *     query word appears in the headline or summary;
 *   - Hacker News (Algolia search API) for technology and cyber queries.
 *
 * Items are de-duplicated by normalised title, kept only inside a stated time
 * window (search: past 7 days, widened to 30 days when fewer than 3 items are
 * found; headlines: past 24 hours, widened to 7 days when fewer than 3 items
 * are found) and ordered newest first. Every item keeps its publisher, its
 * publication time in UTC, and the URL the feed gave: Google News article
 * links are Google redirect URLs and are kept as given.
 *
 * The answers are attributed headline facts ("ABC News reported on 22 Dec
 * 2026 that ..."), not verified claims. An empty result is a 200 answer that
 * says no items were found in the window; a 502 means no source could be read.
 */
import { LiveInputError, LiveUpstreamError, TtlCache } from './common.js';

export const NEWS_UA = 'Truvian intelligence (+https://truvian.xyz)';

const DAY = 86_400_000;
const HOUR = 3_600_000;
const SKEW = HOUR;
const MAX_QUERY = 200;
const MAX_TOPIC = 120;
const MAX_SEARCH_ITEMS = 25;
const MAX_HEADLINES = 10;
const MAX_CITED = 5;
const CACHE_TTL_MS = 5 * 60_000;

const ABC_TOP = 'https://www.abc.net.au/news/feed/45910/rss.xml';
const ABC_JUST_IN = 'https://www.abc.net.au/news/feed/51120/rss.xml';
const GUARDIAN_AU = 'https://www.theguardian.com/au/rss';

interface Locale { hl: string; gl: string; ceid: string; market: string; label: string }
const AU: Locale = { hl: 'en-AU', gl: 'AU', ceid: 'AU:en', market: 'en-AU', label: 'en-AU' };
const US: Locale = { hl: 'en-US', gl: 'US', ceid: 'US:en', market: 'en-US', label: 'en-US' };

// ------------------------------------------------------------------ input

function cleanParam(raw: unknown, field: 'query' | 'topic'): string {
  const max = field === 'query' ? MAX_QUERY : MAX_TOPIC;
  let s = typeof raw === 'string' ? raw : raw == null ? '' : typeof raw === 'number' ? String(raw) : '';
  if (!s.trim()) throw new LiveInputError(`${field} is required, e.g. ${field === 'query' ? 'query=Woolworths cyber attack' : 'topic=Australia'}`);
  if (/[\u0000-\u001f\u007f]/.test(s)) throw new LiveInputError(`${field} contains control characters`);
  s = s.replace(/\s+/g, ' ').trim();
  if (s.length > max) throw new LiveInputError(`${field} may be at most ${max} characters`);
  if (!/[\p{L}\p{N}]/u.test(s)) throw new LiveInputError(`${field} must contain letters or digits`);
  return s;
}

function pick(input: unknown, keys: string[]): unknown {
  if (typeof input === 'string') return input;
  if (!input || typeof input !== 'object') return undefined;
  const o = input as Record<string, unknown>;
  for (const k of keys) {
    const v = o[k];
    if (typeof v === 'string' && v.trim()) return v;
    if (typeof v === 'number') return String(v);
  }
  return undefined;
}

/** True when the text names Australia, an Australian place, or an Australian organisation. */
const AU_WORDS = [
  'australia', 'australian', 'australians', 'nsw', 'new south wales', 'victoria', 'queensland', 'tasmania', 'south australia', 'western australia',
  'northern territory', 'sydney', 'melbourne', 'brisbane', 'perth', 'adelaide', 'canberra', 'hobart', 'darwin', 'gold coast', 'newcastle',
  'woolworths', 'woolies', 'coles', 'bunnings', 'kmart', 'target australia', 'qantas', 'virgin australia', 'telstra', 'optus', 'tpg telecom',
  'medibank', 'bupa australia', 'hcf', 'wesfarmers', 'australia post', 'auspost', 'nab', 'national australia bank', 'westpac', 'commonwealth bank',
  'commonwealth bank', 'anz', 'macquarie bank', 'macquarie group', 'asx', 'australian securities', 'asic', 'ato', 'australian taxation office',
  'myer', 'david jones', 'kikki.k', 'kathmandu', 'mydeal', 'latrobe', 'latitudefinancial', 'latitude financial', 'santos', 'rio tinto', 'bhp',
  'woodside', 'iag', 'qbe', 'ramsay health', 'sonic healthcare', 'flight centre', 'harvey norman', 'jb hi-fi', 'the good guys', 'domino',
  'super retail', 'blackmores', 'foxtel', 'nine entertainment', 'seven west media', 'news corp', 'abc news australia', 'sbs',
  'qld', 'vic', 'tas',
  'home affairs', 'department of home affairs', 'services australia', 'mygov', 'my gov', 'reserve bank of australia', 'rba',
  'australian federal police', 'afp', 'australian cyber security centre', 'acsc', 'cyber.gov.au', 'oaic', 'information commissioner',
  'australian competition', 'accc', 'australian energy market', 'aemo', 'australian stock exchange', 'australian government', 'federal government',
  'nbn', 'nbn co', 'suncorp', 'amp', 'link administration', 'computershare', 'orica', 'transurban', 'atlassian', 'canva', 'afterpay', 'block inc',
  'ticketek', 'ticketmaster australia', 'dymocks', 'amart', 'sephora australia', 'tangerine', 'oxfam australia', 'the iconic', 'catch',
];
const AU_RE = new RegExp(`(?:^|[^a-z0-9])(?:${AU_WORDS.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?=$|[^a-z0-9])`, 'i');

export function isAustralianQuery(text: string): boolean {
  return AU_RE.test(text);
}

const TECH_RE = /\b(cyber|cybersecurity|security|hack|hacked|hacker|hackers|breach|breached|data|ransomware|malware|phishing|privacy|software|technology|tech|ai|artificial intelligence|llm|chip|chips|semiconductor|cloud|saas|startup|app|apps|platform|outage|vulnerability|vulnerabilities|cve|encryption|password|passwords|internet|online|digital|computer|computers|server|servers|network|networks|telecom|telecommunications|nvidia|openai|microsoft|google|apple|meta|amazon|tesla|spacex|quantum|robot|robots|robotics|database|databases|it|saas|api|apis|devops|linux|windows|android|iphone|chatgpt|gemini|claude|deepseek|anthropic|samsung|tsmc|amd|intel|qualcomm|oracle|ibm|adobe|salesforce|tiktok|bytedance)\b/i;

export function isTechQuery(text: string): boolean {
  return TECH_RE.test(text);
}

// ------------------------------------------------------------ region map

interface Region { code: string; label: string; aliases: string[]; locale: Locale }
const REGIONS: Region[] = [
  { code: 'AU', label: 'Australia', aliases: ['australia', 'au', 'aus', 'commonwealth of australia'], locale: AU },
  { code: 'NZ', label: 'New Zealand', aliases: ['new zealand', 'nz', 'aotearoa'], locale: { hl: 'en-NZ', gl: 'NZ', ceid: 'NZ:en', market: 'en-NZ', label: 'en-NZ' } },
  { code: 'US', label: 'United States', aliases: ['united states', 'us', 'usa', 'u.s.', 'u.s.a.', 'america', 'united states of america'], locale: US },
  { code: 'GB', label: 'United Kingdom', aliases: ['united kingdom', 'uk', 'u.k.', 'gb', 'great britain', 'britain', 'england'], locale: { hl: 'en-GB', gl: 'GB', ceid: 'GB:en', market: 'en-GB', label: 'en-GB' } },
  { code: 'CA', label: 'Canada', aliases: ['canada', 'ca'], locale: { hl: 'en-CA', gl: 'CA', ceid: 'CA:en', market: 'en-CA', label: 'en-CA' } },
  { code: 'IN', label: 'India', aliases: ['india', 'in'], locale: { hl: 'en-IN', gl: 'IN', ceid: 'IN:en', market: 'en-IN', label: 'en-IN' } },
  { code: 'IE', label: 'Ireland', aliases: ['ireland', 'ie'], locale: { hl: 'en-IE', gl: 'IE', ceid: 'IE:en', market: 'en-IE', label: 'en-IE' } },
  { code: 'SG', label: 'Singapore', aliases: ['singapore', 'sg'], locale: { hl: 'en-SG', gl: 'SG', ceid: 'SG:en', market: 'en-SG', label: 'en-SG' } },
  { code: 'ZA', label: 'South Africa', aliases: ['south africa', 'za'], locale: { hl: 'en-ZA', gl: 'ZA', ceid: 'ZA:en', market: 'en-ZA', label: 'en-ZA' } },
];

/** The region a headlines topic names, or null when the topic is not a region. */
export function parseRegion(topic: string): Region | null {
  const base = topic.toLowerCase().replace(/[.,!?]+$/g, '').replace(/\s+(?:news|headlines|top news|latest news|news headlines)$/i, '').replace(/\s+/g, ' ').trim();
  // Dots are ignored so "U.S.", "U.S.A." and "U.K." match the same regions as "US" and "UK".
  const norm = base.replace(/\./g, '');
  for (const r of REGIONS) if (r.aliases.some((a) => a.replace(/\./g, '') === norm)) return r;
  return null;
}

// --------------------------------------------------------------- decoding

const NAMED: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”',
  hellip: '…', copy: '©', reg: '®', trade: '™', laquo: '«', raquo: '»', middot: '·', bull: '•', euro: '€', pound: '£', deg: '°', times: '×',
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]{1,6}|#\d{1,7}|[a-zA-Z]{2,8});/g, (m, e: string) => {
    if (e[0] === '#') {
      const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
    }
    const v = NAMED[e.toLowerCase()];
    return v !== undefined ? v : m;
  });
}

export function stripHtml(s: string): string {
  return s.replace(/<[^>]*>/g, ' ');
}

export function collapse(s: string): string {
  return s.replace(/[\u00a0\u2009\u202f]/g, ' ').replace(/\s+/g, ' ').trim();
}

function unwrapCdata(s: string): string {
  return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** The decoded text of the first <tag> in an XML block, or null. */
function tagText(block: string, tag: string): string | null {
  const m = new RegExp(`<${escapeRe(tag)}(?:\\s[^>]*)?>([\\s\\S]*?)</${escapeRe(tag)}>`, 'i').exec(block);
  if (!m) return null;
  return decodeEntities(unwrapCdata(m[1]!)).trim();
}

export interface RawRssItem { title: string; link: string; pubDate: string | null; source: string | null; description: string | null; newsSource: string | null }

/** Split an RSS document into its <item> blocks and read the fields used here. */
export function parseRssItems(xml: string): RawRssItem[] {
  const out: RawRssItem[] = [];
  const re = /<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const b = m[1]!;
    const rawTitle = tagText(b, 'title');
    if (!rawTitle) continue;
    const rawDesc = tagText(b, 'description');
    out.push({
      title: collapse(stripHtml(rawTitle)),
      link: (tagText(b, 'link') ?? '').trim(),
      pubDate: tagText(b, 'pubDate'),
      source: tagText(b, 'source'),
      description: rawDesc == null ? null : collapse(stripHtml(rawDesc)),
      newsSource: tagText(b, 'News:Source'),
    });
  }
  return out;
}

/** Remove the " - Publisher" suffix Google News appends to every title. */
export function stripPublisherSuffix(title: string, source: string | null): string {
  let t = collapse(title);
  if (!source) return t;
  const s = collapse(source);
  if (!s) return t;
  const cands = [s, s.split(/\s+[–—-]\s+/)[0]!.trim()].filter((c) => c.length >= 2);
  for (const c of cands) {
    const suf = ` - ${c}`;
    if (t.length > suf.length && t.slice(-suf.length).toLowerCase() === suf.toLowerCase()) {
      t = t.slice(0, -suf.length).trim();
      break;
    }
  }
  return t;
}

/** Lower-case, accent-free, punctuation-free form of a headline, used only for de-duplication. */
export function normalizeTitle(title: string): string {
  return title
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[’‘`´]/g, "'")
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .toLowerCase().trim();
}

// -------------------------------------------------------------- publishers

const HOST_OUTLETS: Array<[RegExp, string]> = [
  [/(^|\.)abc\.net\.au$/, 'ABC News'], [/(^|\.)sbs\.com\.au$/, 'SBS News'], [/(^|\.)theguardian\.com$/, 'The Guardian'],
  [/(^|\.)afr\.com$/, 'Australian Financial Review'], [/(^|\.)smh\.com\.au$/, 'The Sydney Morning Herald'], [/(^|\.)theage\.com\.au$/, 'The Age'],
  [/(^|\.)news\.com\.au$/, 'news.com.au'], [/(^|\.)theaustralian\.com\.au$/, 'The Australian'], [/(^|\.)9news\.com\.au$/, '9News'],
  [/(^|\.)7news\.com\.au$/, '7NEWS'], [/(^|\.)skynews\.com\.au$/, 'Sky News Australia'], [/(^|\.)theconversation\.com$/, 'The Conversation'],
  [/finance\.yahoo\.com$/, 'Yahoo Finance'], [/(^|\.)yahoo\.com$/, 'Yahoo'], [/(^|\.)msn\.com$/, 'MSN'], [/(^|\.)reuters\.com$/, 'Reuters'],
  [/(^|\.)bbc\.(co\.uk|com)$/, 'BBC'], [/(^|\.)nytimes\.com$/, 'The New York Times'], [/(^|\.)1news\.co\.nz$/, '1News'],
  [/(^|\.)nzherald\.co\.nz$/, 'NZ Herald'], [/(^|\.)independent\.co\.uk$/, 'The Independent'], [/(^|\.)businessinsider\.com$/, 'Business Insider'],
  [/(^|\.)themandarin\.com\.au$/, 'The Mandarin'], [/(^|\.)acs\.org\.au$/, 'Information Age'], [/(^|\.)smartcompany\.com\.au$/, 'SmartCompany'],
  [/(^|\.)cairnspost\.com\.au$/, 'The Cairns Post'], [/(^|\.)couriermail\.com\.au$/, 'The Courier-Mail'], [/(^|\.)perthnow\.com\.au$/, 'PerthNow'],
  [/(^|\.)heraldsun\.com\.au$/, 'Herald Sun'], [/(^|\.)dailytelegraph\.com\.au$/, 'The Daily Telegraph'], [/(^|\.)thewest\.com\.au$/, 'The West Australian'],
  [/(^|\.)tickernews\.co$/, 'Ticker News'], [/(^|\.)nypost\.com$/, 'New York Post'], [/(^|\.)thehill\.com$/, 'The Hill'], [/(^|\.)cnbc\.com$/, 'CNBC'],
  [/(^|\.)bloomberg\.com$/, 'Bloomberg'], [/(^|\.)ft\.com$/, 'Financial Times'], [/(^|\.)wsj\.com$/, 'The Wall Street Journal'], [/(^|\.)forbes\.com$/, 'Forbes'],
];

function bareHost(host: string): string {
  let h = host.toLowerCase();
  for (let i = 0; i < 3; i++) h = h.replace(/^(?:www|m|amp|au|news|finance|money)\./, '');
  return h;
}

/** A publisher name derived from an article URL's domain, for feeds that do not name one. */
export function hostToPublisher(url: string): string | null {
  let host: string;
  try { host = new URL(url).hostname.toLowerCase(); } catch { return null; }
  for (const [re, name] of HOST_OUTLETS) if (re.test(host)) return name;
  return bareHost(host) || null;
}

const OUTLET_ALIASES: Array<[RegExp, string]> = [
  [/australian broadcasting|\babc news\b|^abc$/i, 'ABC News'],
  [/^sbs\b/i, 'SBS News'],
  [/^(the )?guardian\b/i, 'The Guardian'],
  [/^afr$|australian financial review/i, 'Australian Financial Review'],
  [/^smh$|sydney morning herald/i, 'The Sydney Morning Herald'],
  [/^the age$/i, 'The Age'],
  [/^news\.com\.au$/i, 'news.com.au'],
  [/^the australian$/i, 'The Australian'],
  [/^9news$/i, '9News'],
  [/^7news$/i, '7NEWS'],
  [/^sky news australia$/i, 'Sky News Australia'],
  [/^the conversation$/i, 'The Conversation'],
  [/^woolworths group$/i, 'Woolworths Group'],
  [/^yahoo finance$/i, 'Yahoo Finance'],
  [/^the motley fool$/i, 'The Motley Fool'],
  [/^new york times$/i, 'The New York Times'],
  [/^bbc( news)?$/i, 'BBC'],
  [/^reuters$/i, 'Reuters'],
  [/^business insider$/i, 'Business Insider'],
  [/^the independent$/i, 'The Independent'],
  [/^1news$/i, '1News'],
  [/^nz herald$/i, 'NZ Herald'],
  [/^msn$/i, 'MSN'],
  [/^the mandarin$/i, 'The Mandarin'],
  [/^information age/i, 'Information Age'],
  [/^smartcompany$/i, 'SmartCompany'],
  [/^the cairns post$/i, 'The Cairns Post'],
  [/^the courier-mail$/i, 'The Courier-Mail'],
  [/^herald sun$/i, 'Herald Sun'],
  [/^the daily telegraph$/i, 'The Daily Telegraph'],
  [/^the west australian$/i, 'The West Australian'],
  [/^australian cyber security magazine$/i, 'Australian Cyber Security Magazine'],
  [/^crypto news australia$/i, 'Crypto News Australia'],
  [/^ticker news$/i, 'Ticker News'],
  [/^yourlifechoices$/i, 'YourLifeChoices'],
  [/^cnbc$/i, 'CNBC'],
  [/^bloomberg$/i, 'Bloomberg'],
  [/^financial times$/i, 'Financial Times'],
  [/^the wall street journal$/i, 'The Wall Street Journal'],
  [/^forbes$/i, 'Forbes'],
  [/^the hill$/i, 'The Hill'],
  [/^new york post$/i, 'New York Post'],
  [/^hacker news$/i, 'Hacker News'],
];

/** A stable display name for an outlet: known aliases are mapped, anything else is kept as given. */
export function canonicalOutlet(name: string | null | undefined, url?: string): string {
  let n = collapse(name ?? '').replace(/\s+on MSN$/i, '').trim();
  if (!n && url) n = hostToPublisher(url) ?? '';
  if (!n) return 'Unknown publisher';
  for (const [re, canon] of OUTLET_ALIASES) if (re.test(n)) return canon;
  // A domain-form source name ("SMH.com.au", "Bloomberg.com") is the same outlet as its plain name.
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(n)) {
    for (const [re, canon] of HOST_OUTLETS) if (re.test(n.toLowerCase())) return canon;
  }
  return n;
}

// ------------------------------------------------------------- item model

export interface NewsItem {
  title: string;
  url: string;
  publisher: string;
  published_at: string;
  link_type: 'direct' | 'google_news_redirect';
  feed: string;
  snippet: string | null;
}

export interface RawItem {
  title: string;
  url: string;
  publisher: string;
  publishedMs: number;
  link_type: 'direct' | 'google_news_redirect';
  feed: string;
  priority: number;
  snippet: string | null;
}

export interface SourceCheck { name: string; feed: string; url: string; status: string; items_returned: number; items_in_window: number }

const FEED_PRIORITY: Record<string, number> = {
  'Google News RSS': 1,
  'Bing News RSS': 2,
  'ABC News RSS (Top Stories)': 3,
  'ABC News RSS (Just In)': 4,
  'Guardian Australia RSS': 5,
  'Hacker News (Algolia)': 6,
};

function snippetOf(s: string | null): string | null {
  if (!s) return null;
  const t = collapse(s);
  if (!t) return null;
  return t.length > 280 ? `${t.slice(0, 277).trimEnd()}...` : t;
}

function parseDate(s: string | null | undefined): number | null {
  if (!s) return null;
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : null;
}

function httpUrl(s: string): string | null {
  try {
    const u = new URL(s.trim());
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : null;
  } catch {
    return null;
  }
}

function googleLinkType(url: string): 'direct' | 'google_news_redirect' {
  try { return new URL(url).hostname.toLowerCase() === 'news.google.com' ? 'google_news_redirect' : 'direct'; } catch { return 'direct'; }
}

function toRaw(partial: Omit<RawItem, 'priority'>): RawItem {
  return { ...partial, priority: FEED_PRIORITY[partial.feed] ?? 9 };
}

// ---------------------------------------------------------- source readers

interface HttpResult { ok: boolean; status: number | null; text: string; error: string | null }

function sleep(ms: number): Promise<void> { return new Promise((r) => setTimeout(r, ms)); }

const RETRY_WAITS_MS = [2_000, 4_000];
const GOOGLE_GAP_MS = 1_500;
let googleNextPerf = 0;

/** Space Google News requests at least 1.5 s apart across concurrent calls, so a burst does not trigger HTTP 429. */
async function googleGate(): Promise<void> {
  const perf = performance.now();
  const wait = Math.max(0, googleNextPerf - perf);
  googleNextPerf = Math.max(perf, googleNextPerf) + GOOGLE_GAP_MS;
  if (wait > 0) await sleep(wait);
}

/**
 * GET a feed. Google News rate-limits bursts with HTTP 429, so its requests
 * (retry429) are spaced 1.5 s apart, retried after 2 s and again after 4 s,
 * and a timeout is retried once. Every other failure is reported as it
 * happened, never hidden.
 */
async function httpGet(url: string, opts: { retry429?: boolean; timeoutMs?: number } = {}): Promise<HttpResult> {
  const attempts = opts.retry429 ? RETRY_WAITS_MS.length + 1 : 1;
  let last: HttpResult = { ok: false, status: null, text: '', error: 'request failed' };
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (opts.retry429) await googleGate();
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': NEWS_UA, Accept: 'application/rss+xml, application/xml, application/json, text/xml, */*' },
        signal: AbortSignal.timeout(opts.timeoutMs ?? 9_000),
      });
      const text = await res.text();
      if (res.ok) return { ok: true, status: res.status, text, error: null };
      last = { ok: false, status: res.status, text: '', error: res.status === 429 ? 'rate limited (HTTP 429)' : res.status === 403 ? 'blocked (HTTP 403)' : `HTTP ${res.status}` };
      if (res.status === 429 && attempt < RETRY_WAITS_MS.length) { await sleep(RETRY_WAITS_MS[attempt]!); continue; }
      return last;
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      const msg = err instanceof Error ? err.message : String(err);
      last = { ok: false, status: null, text: '', error: /timeout|abort/i.test(name + ' ' + msg) ? 'timeout' : `network error: ${msg}` };
      if (attempt === 0 && opts.retry429 && /timeout|abort/i.test(name + ' ' + msg)) continue;
      return last;
    }
  }
  return last;
}

function parseGoogle(xml: string, feed: string): RawItem[] {
  const out: RawItem[] = [];
  for (const r of parseRssItems(xml)) {
    const url = httpUrl(r.link);
    const ms = parseDate(r.pubDate);
    if (!url || ms == null) continue;
    const title = stripPublisherSuffix(r.title, r.source);
    if (!title) continue;
    const publisher = canonicalOutlet(r.source, url);
    out.push(toRaw({ title, url, publisher, publishedMs: ms, link_type: googleLinkType(url), feed, snippet: null }));
  }
  return out;
}

function parseBing(xml: string): RawItem[] {
  const out: RawItem[] = [];
  for (const r of parseRssItems(xml)) {
    const ms = parseDate(r.pubDate);
    if (ms == null) continue;
    let url = httpUrl(r.link);
    if (!url) continue;
    let host = '';
    try { host = new URL(url).hostname.toLowerCase(); } catch { /* url already checked */ }
    if (/(^|\.)bing\.com$/.test(host)) {
      // A Bing redirect: the article URL is the `url` parameter of the apiclick link.
      const target = httpUrl(new URL(url).searchParams.get('url') ?? '');
      if (!target) continue;
      url = target;
    }
    const title = collapse(r.title);
    if (!title) continue;
    const publisher = canonicalOutlet(r.newsSource ?? hostToPublisher(url) ?? '', url);
    out.push(toRaw({ title, url, publisher, publishedMs: ms, link_type: 'direct', feed: 'Bing News RSS', snippet: snippetOf(r.description) }));
  }
  return out;
}

function parsePublisherFeed(xml: string, feed: string, publisher: string): RawItem[] {
  const out: RawItem[] = [];
  for (const r of parseRssItems(xml)) {
    const url = httpUrl(r.link);
    const ms = parseDate(r.pubDate);
    if (!url || ms == null) continue;
    const title = collapse(r.title);
    if (!title) continue;
    out.push(toRaw({ title, url, publisher, publishedMs: ms, link_type: 'direct', feed, snippet: snippetOf(r.description) }));
  }
  return out;
}

function parseHackerNews(json: string): RawItem[] {
  let d: { hits?: Array<{ objectID?: string; title?: string; url?: string | null; created_at?: string; story_text?: string | null }> };
  try { d = JSON.parse(json); } catch { throw new Error('response is not JSON'); }
  const out: RawItem[] = [];
  for (const h of Array.isArray(d?.hits) ? d.hits : []) {
    const ms = parseDate(h.created_at);
    const title = collapse(h.title ?? '');
    if (ms == null || !title) continue;
    const article = h.url ? httpUrl(h.url) : null;
    const url = article ?? (h.objectID ? `https://news.ycombinator.com/item?id=${encodeURIComponent(h.objectID)}` : null);
    if (!url) continue;
    const publisher = article ? canonicalOutlet(hostToPublisher(article), article) : 'Hacker News';
    out.push(toRaw({ title, url, publisher, publishedMs: ms, link_type: 'direct', feed: 'Hacker News (Algolia)', snippet: snippetOf(h.story_text ?? null) }));
  }
  return out;
}

// ------------------------------------------------------------- query terms

const STOPWORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'been', 'by', 'for', 'from', 'has', 'have', 'how', 'in', 'is', 'it', 'its', 'latest', 'news',
  'of', 'on', 'or', 'recent', 'the', 'to', 'update', 'updates', 'was', 'were', 'what', 'when', 'where', 'which', 'who', 'why', 'with',
]);

export function queryTerms(query: string): string[] {
  const seen = new Set<string>();
  for (const w of query.toLowerCase().split(/[^a-z0-9]+/)) {
    if (w.length < 2 || STOPWORDS.has(w)) continue;
    seen.add(w);
  }
  return [...seen];
}

function matchesTerms(haystack: string, terms: string[]): boolean {
  if (!terms.length) return false;
  const h = haystack.toLowerCase();
  return terms.every((t) => h.includes(t));
}

// ------------------------------------------------------------------ merge

function better(a: RawItem, b: RawItem): boolean {
  const ad = a.link_type === 'direct' ? 0 : 1;
  const bd = b.link_type === 'direct' ? 0 : 1;
  if (ad !== bd) return ad < bd;
  if (a.publishedMs !== b.publishedMs) return a.publishedMs > b.publishedMs;
  if (a.priority !== b.priority) return a.priority < b.priority;
  return a.url < b.url;
}

/** Keep items inside [startMs, endMs], collapse duplicates by normalised title, order newest first. */
export function mergeItems(raw: RawItem[], startMs: number, endMs: number): RawItem[] {
  const byKey = new Map<string, RawItem>();
  for (const r of raw) {
    if (r.publishedMs < startMs || r.publishedMs > endMs) continue;
    const key = normalizeTitle(r.title);
    if (!key) continue;
    const prev = byKey.get(key);
    if (!prev || better(r, prev)) byKey.set(key, r);
  }
  return [...byKey.values()].sort((a, b) => b.publishedMs - a.publishedMs || a.title.localeCompare(b.title, 'en') || a.url.localeCompare(b.url, 'en'));
}

function toNewsItem(r: RawItem): NewsItem {
  return {
    title: r.title, url: r.url, publisher: r.publisher, published_at: new Date(r.publishedMs).toISOString(),
    link_type: r.link_type, feed: r.feed, snippet: r.snippet,
  };
}

// ----------------------------------------------------------------- wording

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatDay(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** One plain sentence of at most 80 characters. */
export function clampBrief(s: string): string {
  const one = collapse(s).replace(/[.;]+$/, '');
  if (one.length <= 80) return one;
  return `${one.slice(0, 79).trimEnd()}…`;
}

function quoted(s: string): string { return `"${s}"`; }

/** "ABC News reported on 22 Dec 2026 that <headline>", or "published ... the headline: ..." for questions and exclamations. */
export function attribution(publisher: string, publishedAt: string, title: string): string {
  const day = formatDay(Date.parse(publishedAt));
  const t = collapse(title).replace(/\.+$/, '');
  if (/[?!]$/.test(t)) return `${publisher} published on ${day} the headline ${quoted(t)}`;
  return `${publisher} reported on ${day} that ${t}`;
}

interface Cited { item: NewsItem; outletKey: string }

const WORD_SUFFIX = /^(?:s|es|ed|d|ing|ings|er|ers|y)$/;

/**
 * Does one word of a normalised headline match a query word? Exact words
 * always match; a query word of four or more letters also matches its common
 * inflections ("breach" -> "breaches", "hack" -> "hacked"); a query word of
 * five or more letters also matches a longer word starting with it
 * ("australia" -> "australian", "cyber" -> "cyberattack", "qantas" ->
 * "qantaslink"). Short words match only themselves, so "post" does not match
 * "postal" and "us" does not match "business".
 */
function wordMatches(word: string, term: string): boolean {
  if (word === term) return true;
  if (word.length > term.length && word.startsWith(term)) {
    if (term.length >= 4 && WORD_SUFFIX.test(word.slice(term.length))) return true;
    if (term.length >= 5) return true;
  }
  return false;
}

function termInText(normalizedText: string, term: string): boolean {
  for (const w of normalizedText.split(' ')) if (w && wordMatches(w, term)) return true;
  return false;
}

/** True when `seq` appears in `normalizedText` as consecutive whole-word matches, in order. */
function sequenceIn(normalizedText: string, seq: string[]): boolean {
  const words = normalizedText.split(' ');
  for (let i = 0; i + seq.length <= words.length; i++) {
    let ok = true;
    for (let j = 0; j < seq.length; j++) if (!wordMatches(words[i + j]!, seq[j]!)) { ok = false; break; }
    if (ok) return true;
  }
  return false;
}

/**
 * How well a headline (and, when present, its summary) matches the query
 * words, which are given in the order they appear in the query. Coverage
 * comes before everything else: a headline that matches more of the query
 * words ranks higher, so a story about Medibank that also says "data" is
 * cited before a generic "data breach" story, and ties go to the headline
 * that names the subject (the first query word):
 *   +50 for each distinct query word that appears in the headline (so
 *       matching all of them adds the most);
 *   +50 more when every query word appears in the headline;
 *   +40 when the first query word (the subject, e.g. "medibank" or
 *       "qantas") appears in the headline;
 *   +100 when the whole query appears as a phrase in the headline (+40 when
 *       only in the summary);
 *   +40 for the first pair of adjacent query words in the headline, +25 for
 *       any other pair (+15 / +10 when only in the summary);
 *   +10 for each query word in the headline, +4 when only in the summary.
 * Word matching follows wordMatches. 0 means no query word was found.
 */
export function relevanceScore(item: { title: string; snippet: string | null }, terms: string[], phrase: string | null): number {
  if (!terms.length) return 0;
  const nt = normalizeTitle(item.title);
  const ns = item.snippet ? normalizeTitle(item.snippet) : '';
  const inTitle = terms.map((t) => termInText(nt, t));
  const inSnip = terms.map((t, i) => !inTitle[i] && !!ns && termInText(ns, t));
  let s = 0;
  s += 50 * inTitle.filter(Boolean).length;
  if (inTitle.every(Boolean)) s += 50;
  if (inTitle[0]) s += 40;
  if (phrase && terms.length >= 2) {
    if (sequenceIn(nt, terms)) s += 100;
    else if (ns && sequenceIn(ns, terms)) s += 40;
  }
  for (let i = 0; i + 1 < terms.length; i++) {
    const pair = [terms[i]!, terms[i + 1]!];
    const weight = i === 0 ? 40 : 25;
    if (sequenceIn(nt, pair)) s += weight;
    else if (ns && sequenceIn(ns, pair)) s += i === 0 ? 15 : 10;
  }
  for (let i = 0; i < terms.length; i++) {
    if (inTitle[i]) s += 10;
    else if (inSnip[i]) s += 4;
  }
  return s;
}

/**
 * Up to `max` items the answer cites: the items most relevant to the query
 * (see relevanceScore), newest first on ties, at most one per outlet until
 * each outlet has had a turn. Items that share no word with the query are
 * not cited unless no item shares one. The chosen items are returned most
 * relevant first, newest first on ties.
 */
export function pickCited(items: NewsItem[], terms: string[], max = MAX_CITED): Cited[] {
  const phrase = terms.length >= 2 ? terms.join(' ') : null;
  const scored = items.map((item) => ({ item, rel: relevanceScore(item, terms, phrase), ms: Date.parse(item.published_at) }));
  const relevant = scored.filter((s) => s.rel > 0);
  const pool = (relevant.length ? relevant : scored).sort((a, b) => b.rel - a.rel || b.ms - a.ms || a.item.title.localeCompare(b.item.title, 'en') || a.item.url.localeCompare(b.item.url, 'en'));
  const picked: typeof pool = [];
  const used = new Set<string>();
  for (const c of pool) {
    if (picked.length >= max) break;
    const key = c.item.publisher.toLowerCase();
    if (used.has(key)) continue;
    used.add(key);
    picked.push(c);
  }
  if (picked.length < max) {
    const taken = new Set(picked.map((c) => c.item.url));
    for (const c of pool) {
      if (picked.length >= max) break;
      if (taken.has(c.item.url)) continue;
      picked.push(c);
    }
  }
  return picked.map((c) => ({ item: c.item, outletKey: c.item.publisher.toLowerCase() }));
}

function outletCount(items: Array<{ publisher: string }>): number {
  return new Set(items.map((i) => i.publisher.toLowerCase())).size;
}

function failedNote(checks: SourceCheck[]): string {
  const bad = checks.filter((c) => c.status !== 'ok');
  if (!bad.length) return '';
  return ` Could not be read: ${bad.map((c) => `${c.name} (${c.status})`).join('; ')}.`;
}

function okFeeds(checks: SourceCheck[]): string[] {
  return [...new Set(checks.filter((c) => c.status === 'ok').map((c) => c.feed))];
}

// ------------------------------------------------------------- fetch plans

interface Spec { name: string; feed: string; url: string; retry429?: boolean; parse: (text: string) => RawItem[] }

function googleSearchSpec(query: string, locale: Locale, days: number, widened = false): Spec {
  const q = `${query} when:${days}d`;
  return {
    name: widened ? 'Google News RSS (widened window)' : 'Google News RSS',
    feed: 'Google News RSS',
    url: `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=${locale.hl}&gl=${locale.gl}&ceid=${encodeURIComponent(locale.ceid)}`,
    retry429: true,
    parse: (text) => parseGoogle(text, 'Google News RSS'),
  };
}

function googleTopSpec(locale: Locale): Spec {
  return {
    name: 'Google News RSS (top stories)',
    feed: 'Google News RSS',
    url: `https://news.google.com/rss?hl=${locale.hl}&gl=${locale.gl}&ceid=${encodeURIComponent(locale.ceid)}`,
    retry429: true,
    parse: (text) => parseGoogle(text, 'Google News RSS'),
  };
}

function bingSpec(query: string, locale: Locale): Spec {
  return {
    name: 'Bing News RSS',
    feed: 'Bing News RSS',
    url: `https://www.bing.com/news/search?q=${encodeURIComponent(query)}&format=rss&setmkt=${locale.market}&setlang=${locale.market}`,
    parse: parseBing,
  };
}

function abcSpecs(terms: string[] | null): Spec[] {
  const filter = (items: RawItem[]) => (terms ? items.filter((i) => matchesTerms(`${i.title} ${i.snippet ?? ''}`, terms)) : items);
  return [
    { name: 'ABC News RSS (Top Stories)', feed: 'ABC News RSS (Top Stories)', url: ABC_TOP, parse: (text) => filter(parsePublisherFeed(text, 'ABC News RSS (Top Stories)', 'ABC News')) },
    { name: 'ABC News RSS (Just In)', feed: 'ABC News RSS (Just In)', url: ABC_JUST_IN, parse: (text) => filter(parsePublisherFeed(text, 'ABC News RSS (Just In)', 'ABC News')) },
  ];
}

function guardianSpec(terms: string[] | null): Spec {
  return {
    name: 'Guardian Australia RSS',
    feed: 'Guardian Australia RSS',
    url: GUARDIAN_AU,
    parse: (text) => {
      const items = parsePublisherFeed(text, 'Guardian Australia RSS', 'The Guardian');
      return terms ? items.filter((i) => matchesTerms(`${i.title} ${i.snippet ?? ''}`, terms)) : items;
    },
  };
}

function hnSpec(query: string, now: number): Spec {
  const since = Math.floor((now - 30 * DAY) / 1000);
  return {
    name: 'Hacker News (Algolia)',
    feed: 'Hacker News (Algolia)',
    url: `https://hn.algolia.com/api/v1/search_by_date?query=${encodeURIComponent(query)}&tags=story&hitsPerPage=30&numericFilters=created_at_i%3E${since}`,
    parse: parseHackerNews,
  };
}

async function runSpecs(specs: Spec[]): Promise<{ raw: RawItem[]; checks: SourceCheck[] }> {
  const results = await Promise.all(specs.map(async (s) => {
    const res = await httpGet(s.url, { retry429: s.retry429 === true });
    if (!res.ok) {
      return { spec: s, items: [] as RawItem[], check: { name: s.name, feed: s.feed, url: s.url, status: res.error ?? 'failed', items_returned: 0, items_in_window: 0 } as SourceCheck };
    }
    try {
      const items = s.parse(res.text);
      return { spec: s, items, check: { name: s.name, feed: s.feed, url: s.url, status: 'ok', items_returned: items.length, items_in_window: 0 } as SourceCheck };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { spec: s, items: [] as RawItem[], check: { name: s.name, feed: s.feed, url: s.url, status: `unreadable response: ${msg.slice(0, 80)}`, items_returned: 0, items_in_window: 0 } as SourceCheck };
    }
  }));
  const raw: RawItem[] = [];
  const checks: SourceCheck[] = [];
  for (const r of results) { raw.push(...r.items); checks.push(r.check); }
  return { raw, checks };
}

function fillWindowCounts(checks: SourceCheck[], raw: RawItem[], startMs: number, endMs: number): void {
  for (const c of checks) {
    if (c.status !== 'ok') continue;
    c.items_in_window = raw.filter((r) => r.feed === c.feed && r.publishedMs >= startMs && r.publishedMs <= endMs).length;
  }
}

// ------------------------------------------------------------------ search

export interface CitedItem { title: string; publisher: string; published_at: string; url: string }

export interface NewsSearchAnswer {
  answer: string;
  brief: string;
  query: string;
  result_count: number;
  sources: string[];
  cited: CitedItem[];
  items: NewsItem[];
  item_count: number;
  outlet_count: number;
  window: string;
  window_widened: boolean;
  window_start: string;
  window_end: string;
  locale: string;
  method: string;
  source_checks: SourceCheck[];
  read_at: string;
}

export interface NewsHeadlinesAnswer {
  answer: string;
  brief: string;
  topic: string;
  top_headline: string | null;
  headlines: string[];
  urls: string[];
  window: string;
  window_widened: boolean;
  window_start: string;
  window_end: string;
  kind: 'region' | 'topic';
  region: string | null;
  locale: string;
  items: NewsItem[];
  item_count: number;
  outlet_count: number;
  method: string;
  sources: SourceCheck[];
  read_at: string;
}

let searchCache = new TtlCache<NewsSearchAnswer>(CACHE_TTL_MS, 500);
let headlinesCache = new TtlCache<NewsHeadlinesAnswer>(CACHE_TTL_MS, 500);

/** Empty the 5-minute response caches (used by the tests so a stubbed result is never served live). */
export function resetNewsCache(): void {
  searchCache = new TtlCache<NewsSearchAnswer>(CACHE_TTL_MS, 500);
  headlinesCache = new TtlCache<NewsHeadlinesAnswer>(CACHE_TTL_MS, 500);
}

export async function newsSearch(input: unknown): Promise<NewsSearchAnswer> {
  const query = cleanParam(pick(input, ['query', 'q', 'topic', 'question', 'search']), 'query');
  const cacheKey = query.toLowerCase();
  const hit = searchCache.get(cacheKey);
  if (hit) return hit;

  const now = Date.now();
  const au = isAustralianQuery(query);
  const locale = au ? AU : US;
  const tech = isTechQuery(query);
  const terms = queryTerms(query);

  const baseSpecs: Spec[] = [bingSpec(query, locale)];
  if (au) baseSpecs.push(...abcSpecs(terms), guardianSpec(terms));
  if (tech) baseSpecs.push(hnSpec(query, now));

  // Pass 1: past 7 days. Pass 2 (only when pass 1 yields fewer than 3 items): past 30 days.
  const first = await runSpecs([googleSearchSpec(query, locale, 7), ...baseSpecs]);
  const endMs = now + SKEW;
  let startMs = now - 7 * DAY;
  let raw = first.raw;
  let checks = first.checks;
  let window = 'past 7 days';
  let widened = false;
  let items = mergeItems(raw, startMs, endMs);
  const firstCount = items.length;

  if (items.length < 3) {
    widened = true;
    window = 'past 30 days';
    startMs = now - 30 * DAY;
    const second = await runSpecs([googleSearchSpec(query, locale, 30, true)]);
    raw = [...raw, ...second.raw];
    checks = [...checks, ...second.checks];
    items = mergeItems(raw, startMs, endMs);
  }
  fillWindowCounts(checks, raw, startMs, endMs);

  const answered = checks.filter((c) => c.status === 'ok').length;
  if (!answered) {
    throw new LiveUpstreamError(`no news feed could be read for ${quoted(query)}: ${checks.map((c) => `${c.name}: ${c.status}`).join('; ')}`);
  }

  // Every item in the window is eligible for citation; `items` shows the newest 25.
  const all = items.map(toNewsItem);
  const top = all.slice(0, MAX_SEARCH_ITEMS);
  const cited = pickCited(all, terms, MAX_CITED);
  const outletsCited = new Set(cited.map((c) => c.outletKey)).size;
  const outletsAll = outletCount(items);
  const citedItems: CitedItem[] = cited.map((c) => ({ title: c.item.title, publisher: c.item.publisher, published_at: c.item.published_at, url: c.item.url }));
  const citeUrls = cited.map((c) => c.item.url);
  const feedsOk = okFeeds(checks);
  const readAt = new Date(now).toISOString();
  const method = `Google News RSS search (${locale.label}, when:${window === 'past 7 days' ? 7 : 30}d)${au ? ' because the query concerns Australia' : ''}; Bing News RSS (market ${locale.market})${au ? '; ABC News RSS (Top Stories, Just In) and Guardian Australia RSS, filtered to items containing every significant query word' : ''}${tech ? '; Hacker News Algolia search' : ''}; merged, de-duplicated by normalised title, ordered newest first, restricted to the ${window} (widened from past 7 days when fewer than 3 items were found: ${widened ? 'yes' : 'no'}).`;

  let answer: string;
  if (cited.length) {
    const clauses = cited.map((c) => attribution(c.item.publisher, c.item.published_at, c.item.title));
    answer = `Latest coverage on ${quoted(query)} (${window}): ${clauses.join('; ')}.`
      + ` These are headlines as published by each outlet, not claims verified by this service.`
      + ` ${items.length} item${items.length === 1 ? '' : 's'} from ${feedsOk.length} feed${feedsOk.length === 1 ? '' : 's'} (${feedsOk.join(', ')}) after de-duplication by normalised title, from ${outletsAll} distinct outlet${outletsAll === 1 ? '' : 's'}, newest first.`
      + (widened ? ` Only ${firstCount} item${firstCount === 1 ? '' : 's'} fell in the past 7 days, so the window was widened to the past 30 days.` : '')
      + ` Google News article links are Google redirect URLs; other links are the article URLs the feeds gave.`
      + failedNote(checks);
  } else {
    answer = `No news coverage of ${quoted(query)} was found in the ${widened ? 'past 7 days or the past 30 days' : 'past 7 days'}: the ${feedsOk.length} feed${feedsOk.length === 1 ? '' : 's'} read (${feedsOk.join(', ')}) returned no items for this query in the window.`
      + ` This is an empty result from those feeds, not a finding that the event did not happen.`
      + failedNote(checks);
  }
  const brief = cited.length
    ? clampBrief(`${quoted(query)}: ${items.length} item${items.length === 1 ? '' : 's'}, ${outletsAll} outlet${outletsAll === 1 ? '' : 's'} (${window})`)
    : clampBrief(`No coverage of ${quoted(query)} in ${window}`);

  const out: NewsSearchAnswer = {
    answer,
    brief,
    query,
    result_count: outletsCited,
    sources: citeUrls,
    cited: citedItems,
    items: top,
    item_count: items.length,
    outlet_count: outletsAll,
    window,
    window_widened: widened,
    window_start: new Date(startMs).toISOString(),
    window_end: readAt,
    locale: locale.label,
    method,
    source_checks: checks,
    read_at: readAt,
  };
  searchCache.set(cacheKey, out);
  return out;
}

// --------------------------------------------------------------- headlines

export async function newsHeadlines(input: unknown): Promise<NewsHeadlinesAnswer> {
  const topic = cleanParam(pick(input, ['topic', 'query', 'q', 'region', 'subject']), 'topic');
  const cacheKey = topic.toLowerCase();
  const hit = headlinesCache.get(cacheKey);
  if (hit) return hit;

  const now = Date.now();
  const region = parseRegion(topic);
  const au = region ? region.code === 'AU' : isAustralianQuery(topic);
  const locale = region ? region.locale : au ? AU : US;
  const tech = !region && isTechQuery(topic);
  const terms = queryTerms(topic);
  const endMs = now + SKEW;

  let startMs = now - 24 * HOUR;
  let raw: RawItem[];
  let checks: SourceCheck[];
  let window = 'past 24 hours';
  let widened = false;
  let items: RawItem[];
  let firstCount: number;

  if (region) {
    const specs: Spec[] = [googleTopSpec(locale)];
    if (region.code === 'AU') specs.push(...abcSpecs(null));
    const first = await runSpecs(specs);
    raw = first.raw;
    checks = first.checks;
    items = mergeItems(raw, startMs, endMs);
    firstCount = items.length;
    if (items.length < 3) {
      widened = true;
      window = 'past 7 days';
      startMs = now - 7 * DAY;
      items = mergeItems(raw, startMs, endMs);
    }
  } else {
    const baseSpecs: Spec[] = [bingSpec(topic, locale)];
    if (au) baseSpecs.push(...abcSpecs(terms), guardianSpec(terms));
    if (tech) baseSpecs.push(hnSpec(topic, now));
    const first = await runSpecs([googleSearchSpec(topic, locale, 1), ...baseSpecs]);
    raw = first.raw;
    checks = first.checks;
    items = mergeItems(raw, startMs, endMs);
    firstCount = items.length;
    if (items.length < 3) {
      widened = true;
      window = 'past 7 days';
      startMs = now - 7 * DAY;
      const second = await runSpecs([googleSearchSpec(topic, locale, 7, true)]);
      raw = [...raw, ...second.raw];
      checks = [...checks, ...second.checks];
      items = mergeItems(raw, startMs, endMs);
    }
  }
  fillWindowCounts(checks, raw, startMs, endMs);

  const answered = checks.filter((c) => c.status === 'ok').length;
  if (!answered) {
    throw new LiveUpstreamError(`no news feed could be read for ${quoted(topic)}: ${checks.map((c) => `${c.name}: ${c.status}`).join('; ')}`);
  }

  const shown = items.slice(0, MAX_HEADLINES);
  const newsItems = shown.map(toNewsItem);
  const headlines = newsItems.map((i) => i.title);
  const urls = newsItems.map((i) => i.url);
  const topHeadline = headlines[0] ?? null;
  const outletsAll = outletCount(items);
  const feedsOk = okFeeds(checks);
  const readAt = new Date(now).toISOString();
  const kind: 'region' | 'topic' = region ? 'region' : 'topic';
  const method = region
    ? `Google News RSS top stories (${locale.label})${region.code === 'AU' ? '; ABC News RSS (Top Stories, Just In)' : ''}; merged, de-duplicated by normalised title, ordered newest first, restricted to the ${window} (widened from past 24 hours when fewer than 3 items were found: ${widened ? 'yes' : 'no'}).`
    : `Google News RSS search (${locale.label}, when:${window === 'past 24 hours' ? 1 : 7}d)${au ? ' because the topic concerns Australia' : ''}; Bing News RSS (market ${locale.market})${au ? '; ABC News RSS (Top Stories, Just In) and Guardian Australia RSS, filtered to items containing every significant query word' : ''}${tech ? '; Hacker News Algolia search' : ''}; merged, de-duplicated by normalised title, ordered newest first, restricted to the ${window} (widened from past 24 hours when fewer than 3 items were found: ${widened ? 'yes' : 'no'}).`;

  let answer: string;
  if (topHeadline) {
    const first = newsItems[0]!;
    const rest = newsItems.slice(1, MAX_CITED).map((i) => `${quoted(i.title)} (${i.publisher}, ${formatDay(Date.parse(i.published_at))})`);
    answer = `Top headline for ${quoted(topic)} in the ${window}: ${quoted(topHeadline)} (${first.publisher}, ${formatDay(Date.parse(first.published_at))}).`
      + (rest.length ? ` Next, newest first: ${rest.join('; ')}.` : '')
      + ` ${headlines.length} headline${headlines.length === 1 ? '' : 's'} listed from ${items.length} item${items.length === 1 ? '' : 's'} after de-duplication by normalised title (${outletsAll} distinct outlet${outletsAll === 1 ? '' : 's'}), drawn from ${feedsOk.length} feed${feedsOk.length === 1 ? '' : 's'} (${feedsOk.join(', ')}), newest first.`
      + ` These are headlines as published by each outlet, not claims verified by this service.`
      + (widened ? ` Only ${firstCount} item${firstCount === 1 ? '' : 's'} fell in the past 24 hours, so the window was widened to the past 7 days.` : '')
      + ` Google News article links are Google redirect URLs; other links are the article URLs the feeds gave.`
      + failedNote(checks);
  } else {
    answer = `No headlines were found for ${quoted(topic)} in the ${widened ? 'past 24 hours or the past 7 days' : 'past 24 hours'}: the ${feedsOk.length} feed${feedsOk.length === 1 ? '' : 's'} read (${feedsOk.join(', ')}) returned no items for this topic in the window.`
      + ` This is an empty result from those feeds, not a finding that there is no news.`
      + failedNote(checks);
  }
  const brief = topHeadline ? clampBrief(`Top: ${topHeadline}`) : clampBrief(`No headlines for ${quoted(topic)} in ${window}`);

  const out: NewsHeadlinesAnswer = {
    answer,
    brief,
    topic,
    top_headline: topHeadline,
    headlines,
    urls,
    window,
    window_widened: widened,
    window_start: new Date(startMs).toISOString(),
    window_end: readAt,
    kind,
    region: region ? region.code : null,
    locale: locale.label,
    items: newsItems,
    item_count: items.length,
    outlet_count: outletsAll,
    method,
    sources: checks,
    read_at: readAt,
  };
  headlinesCache.set(cacheKey, out);
  return out;
}
