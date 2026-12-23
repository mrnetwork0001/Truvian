/**
 * ASX equities: the current share price of an ASX-listed company in
 * Australian dollars (STOCK_PRICE_ASX_EQUITY), the S&P/ASX 200 level, and the
 * share-price reaction around a dated event (for incident "follow the money"
 * work: how far a company's shares moved after a disclosure, against the
 * market).
 *
 * The price is the median of four services read live, each with its own
 * feed: the ASX's own market data API (the one asx.com.au company pages call),
 * CNBC's quote service, TradingView's Australian screener and Yahoo Finance's
 * chart API. A service more than 1% from the first-pass median is dropped and
 * the median taken again. All four carry delayed quotes during trading (about
 * 20 minutes); after the close they carry the closing price.
 *
 * Daily closes for the reaction come from two histories, CNBC's chart service
 * and Yahoo Finance's chart API, and a close is used only where they agree
 * (or, when only one history reaches the date, the answer says so).
 *
 * Trading-day status uses the ASX trading calendar's published exceptions
 * (asx.com.au, read 23 Dec 2026): normal trading 09:59:45-16:00 Sydney time,
 * early close 14:10 on the last business days before Christmas and New Year.
 */
import {
  BROWSER_UA, LiveInputError, LiveNotFoundError, LiveUpstreamError, TtlCache, gather, getListed, num, postJson, robustMedian, round, sig,
  type SourceMiss, type SourceValue,
} from './common.js';

const UA = 'Truvian intelligence (+https://truvian.xyz)';
const ASX_API = 'https://asx.api.cmfyapp.com/asx-research/1.0';
const CALENDAR_URL = 'https://www.asx.com.au/markets/market-resources/trading-hours-calendar/cash-market-trading-hours/trading-calendar';

/** ASX codes are three to six letters or digits (BHP, A2M, 360, CBAPM). */
const CODE = /^[A-Z0-9]{3,6}$/;
const INDEX_ALIASES = new Map<string, string>([
  ['XJO', 'XJO'], ['^AXJO', 'XJO'], ['.AXJO', 'XJO'], ['AXJO', 'XJO'], ['ASX200', 'XJO'], ['ASX 200', 'XJO'], ['S&P/ASX 200', 'XJO'], ['S&P ASX 200', 'XJO'],
]);

export interface ParsedCode { code: string | null; name: string | null; index: string | null }

/**
 * Split what was asked into an ASX code or a name to look up. "BHP", "bhp",
 * "ASX:BHP", "BHP.AX", "BHP.AU", "BHP AU", "$BHP", "BHP Group Limited
 * (ASX:BHP)" and "BHP Group (BHP)" are the code BHP; "Woolworths" and "BHP
 * Group" are names. "XJO", "^AXJO" and "S&P/ASX 200" are the index.
 */
export function parseAsxCode(raw: unknown): ParsedCode {
  let s = String(raw ?? '').trim();
  if (!s) throw new LiveInputError('ticker is required: an ASX code such as BHP, or a company name');
  if (s.length > 80) throw new LiveInputError('the ticker or company name may be at most 80 characters');
  const idx = INDEX_ALIASES.get(s.toUpperCase().replace(/\s+/g, ' '));
  if (idx) return { code: null, name: null, index: idx };
  let marked = false;
  const bracketed = /^(.+?)\s*\(\s*(?:ASX\s*:\s*)?([A-Za-z0-9]{3,6})(?:\.AX|\.AU)?\s*\)$/i.exec(s);
  if (bracketed) { s = bracketed[2]!; marked = true; }
  if (/^\$/.test(s)) { s = s.slice(1); marked = true; }
  const ex = /^(?:ASX)\s*:\s*(.+)$/i.exec(s);
  if (ex) { s = ex[1]!; marked = true; }
  const suffixed = /^([A-Za-z0-9]{3,6})(?:\.AX|\.AU|\s+AU|\s+AX)$/i.exec(s);
  if (suffixed) { s = suffixed[1]!; marked = true; }
  s = s.replace(/\s+(?:stock|shares?|share price|equity|ordinary shares)$/i, '').trim();
  const up = s.toUpperCase();
  // Marked ("ASX:QAN", "QAN.AX", "(ASX:QAN)") or three capitals ("QAN"): a code.
  if (CODE.test(up) && (marked || (s === up && up.length === 3))) return { code: up, name: null, index: null };
  if (!/[A-Za-z]/.test(s)) throw new LiveInputError(`"${String(raw).slice(0, 24)}" is not an ASX code or a company name`);
  // "bhp", "Wow", "QANTAS", "CBAPM": a code or a word, so the ASX's own listing is tried first, then a name search.
  return { code: CODE.test(up) && !/\s/.test(s) ? up : null, name: s.replace(/\s+/g, ' '), index: null };
}

interface Listing { code: string; name: string }
const nameCache = new TtlCache<Listing | null>(24 * 3600_000, 2000);

/** TradingView's Australian screener, matching the company name, largest listing first. */
async function tradingViewByName(name: string): Promise<Listing | null> {
  const d = await postJson('https://scanner.tradingview.com/australia/scan', {
    filter: [{ left: 'description', operation: 'match', right: name }, { left: 'exchange', operation: 'equal', right: 'ASX' }],
    columns: ['name', 'description', 'type', 'market_cap_basic'],
    sort: { sortBy: 'market_cap_basic', sortOrder: 'desc' },
    range: [0, 5],
  }, { timeoutMs: 6_000, headers: { 'User-Agent': UA } });
  const rows: Array<{ s: string; d: unknown[] }> = Array.isArray(d?.data) ? d.data : [];
  const row = rows.find((r) => /^ASX:/.test(r.s) && /^(stock|fund|dr)$/i.test(String(r.d[2] ?? 'stock')));
  return row ? { code: String(row.d[0]).toUpperCase(), name: String(row.d[1] ?? '') } : null;
}

/** Yahoo Finance's symbol search, the first ASX equity it lists. */
async function yahooByName(name: string): Promise<Listing | null> {
  const d = await getListed(`https://query2.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(name)}&quotesCount=6&newsCount=0`, { timeoutMs: 6_000, headers: { 'User-Agent': UA } });
  const rows: Array<{ symbol?: string; exchange?: string; quoteType?: string; longname?: string; shortname?: string }> = Array.isArray(d?.quotes) ? d.quotes : [];
  const row = rows.find((r) => r.exchange === 'ASX' && /\.AX$/i.test(String(r.symbol ?? '')) && /^(EQUITY|ETF)$/i.test(String(r.quoteType ?? '')));
  return row ? { code: String(row.symbol).replace(/\.AX$/i, '').toUpperCase(), name: String(row.longname ?? row.shortname ?? '') } : null;
}

/** The ASX's own company header: the listing as the ASX itself holds it (null when it does not list the code). */
async function asxHeader(code: string): Promise<any | null> {
  const d = await getListed(`${ASX_API}/companies/${encodeURIComponent(code)}/header`, { timeoutMs: 6_000, headers: { 'User-Agent': UA } });
  return d?.data && typeof d.data === 'object' ? d.data : null;
}

/** The code to quote: as written, or found by name (TradingView's screener, then Yahoo's search). */
export async function resolveAsx(raw: unknown): Promise<{ code: string; resolvedFrom: string | null }> {
  const p = parseAsxCode(raw);
  if (p.index) throw new LiveInputError(`${String(raw).trim()} is the S&P/ASX 200 index, not a listed company: ask /index for its level`);
  if (p.code && !p.name) return { code: p.code, resolvedFrom: null };
  // A lower-case code ("wow"): the ASX's own listing decides before any name search.
  if (p.code) {
    try {
      if (await asxHeader(p.code)) return { code: p.code, resolvedFrom: null };
    } catch { /* the ASX header is down: fall through to the name search */ }
  }
  const key = p.name!.toLowerCase();
  let found = nameCache.get(key);
  if (found === undefined) {
    const errors: string[] = [];
    found = null;
    for (const [label, fn] of [['TradingView', tradingViewByName], ['Yahoo Finance', yahooByName]] as const) {
      try {
        found = await fn(p.name!);
        if (found) { found = { ...found, name: `${found.name} (${label}'s search)` }; break; }
      } catch (err) { errors.push(`${label}: ${err instanceof Error ? err.message : String(err)}`); }
    }
    if (!found && errors.length === 2) throw new LiveUpstreamError(`no name search answered for "${p.name}": ${errors.join('; ')}`);
    nameCache.set(key, found);
  }
  if (found) return { code: found.code, resolvedFrom: `"${p.name}" resolved to ASX:${found.code}, ${found.name}` };
  throw new LiveNotFoundError(`no ASX listing found for "${p.name}" (TradingView's and Yahoo Finance's searches)`);
}

// ------------------------------------------------------------------ trading calendar

/** Days the ASX cash market is closed or closes early (14:10 Sydney), from its published trading calendar. */
const CLOSED = new Set(['2026-12-25', '2026-12-28', '2027-01-01', '2027-01-26', '2027-03-26', '2027-03-29', '2027-06-14', '2027-12-27', '2027-12-28']);
const EARLY_CLOSE = new Set(['2026-12-24', '2026-12-31', '2027-12-24', '2027-12-31']);
const CALENDAR_THROUGH = '2027-12-31';

interface SydneyClock { date: string; weekday: string; seconds: number; label: string }

export function sydneyClock(at: Date): SydneyClock {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-AU', {
    timeZone: 'Australia/Sydney', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false, weekday: 'short', timeZoneName: 'short',
  }).formatToParts(at).map((p) => [p.type, p.value]));
  const hour = Number(parts.hour) % 24;
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    weekday: String(parts.weekday),
    seconds: hour * 3600 + Number(parts.minute) * 60 + Number(parts.second),
    label: `${parts.weekday} ${parts.day}/${parts.month}/${parts.year} ${String(hour).padStart(2, '0')}:${parts.minute} ${parts.timeZoneName}`,
  };
}

export interface MarketStatus { status: 'open' | 'pre-open' | 'closing' | 'closed'; note: string; sydney_time: string }

/** Where the ASX cash market stands at a moment (Sydney time). */
export function marketStatus(at: Date): MarketStatus {
  const c = sydneyClock(at);
  const t = (h: number, m: number, s = 0) => h * 3600 + m * 60 + s;
  if (c.weekday === 'Sat' || c.weekday === 'Sun') return { status: 'closed', note: `the ASX is closed at the weekend (${c.label})`, sydney_time: c.label };
  if (CLOSED.has(c.date)) return { status: 'closed', note: `the ASX is closed for a public holiday (${c.label}; ASX trading calendar)`, sydney_time: c.label };
  const early = EARLY_CLOSE.has(c.date);
  const close = early ? t(14, 10) : t(16, 0);
  const tail = c.date > CALENDAR_THROUGH ? ' (holiday calendar not loaded for this date)' : '';
  if (c.seconds < t(7, 0)) return { status: 'closed', note: `the ASX has not opened yet (${c.label})${tail}`, sydney_time: c.label };
  if (c.seconds < t(9, 59, 45)) return { status: 'pre-open', note: `the ASX is in pre-open, before normal trading starts at about 10:00 (${c.label})${tail}`, sydney_time: c.label };
  if (c.seconds < close) return { status: 'open', note: `the ASX is trading${early ? ' (early close at 14:10 today)' : ''}, quotes delayed about 20 minutes (${c.label})${tail}`, sydney_time: c.label };
  if (!early && c.seconds < t(16, 11)) return { status: 'closing', note: `the ASX is in its closing auction (${c.label})`, sydney_time: c.label };
  return { status: 'closed', note: `the ASX has closed for the day${early ? ' (early close at 14:10)' : ''}, so prices are closing prices (${c.label})${tail}`, sydney_time: c.label };
}

// ------------------------------------------------------------------ current quotes

interface Quote { value: number; as_of?: string | null; name?: string | null; currency?: string | null; previousClose?: number | null }
type Reader = { name: string; url?: string; read: () => Promise<Quote | null> };

function epochIso(s: unknown): string | null {
  const n = typeof s === 'number' ? s : Number(s);
  return Number.isFinite(n) && n > 0 ? new Date(n * 1000).toISOString() : null;
}

/** CNBC writes times like 2026-12-23T15:14:55.000+1000 (an absolute time; Sydney is +11:00 in summer). */
function cnbcIso(s: unknown): string | null {
  const m = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.\d+)?([+-])(\d{2})(\d{2})$/.exec(String(s ?? ''));
  if (!m) return null;
  const d = new Date(`${m[1]}${m[2]}${m[3]}:${m[4]}`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** The four quote readers for one ASX code (cnbc and yahoo symbols differ: BHP-AU, BHP.AX; the index is .AXJO and ^AXJO). */
function readers(code: string, isIndex: boolean, extras: Map<string, Quote>): Reader[] {
  const keep = (name: string, q: Quote | null) => { if (q) extras.set(name, q); return q; };
  const cnbcSym = isIndex ? '.AXJO' : `${code}-AU`;
  const yahooSym = isIndex ? '^AXJO' : `${code}.AX`;
  const out: Reader[] = [
    {
      name: 'ASX', url: `${ASX_API}/companies/${code}/header`,
      read: async () => {
        const h = await asxHeader(code);
        const value = num(h?.priceLast);
        if (!h || !value || (h.symbol && String(h.symbol).toUpperCase() !== code)) return null;
        return keep('ASX', { value, name: h.displayName ?? null, currency: 'AUD', previousClose: h.priceChange != null && num(h.priceLast) ? sig(Number(h.priceLast) - Number(h.priceChange), 8) : null });
      },
    },
    {
      name: 'CNBC', url: `https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol?symbols=${encodeURIComponent(cnbcSym)}&requestMethod=itv&noform=1&partnerId=2&fund=1&exthrs=1&output=json&events=1`,
      read: async () => {
        const d = await getListed(`https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol?symbols=${encodeURIComponent(cnbcSym)}&requestMethod=itv&noform=1&partnerId=2&fund=1&exthrs=1&output=json&events=1`, { timeoutMs: 6_000, headers: { 'User-Agent': BROWSER_UA } });
        const q = d?.FormattedQuoteResult?.FormattedQuote?.[0];
        if (!q || String(q.symbol ?? '').toUpperCase() !== cnbcSym.toUpperCase()) return null;
        if (!isIndex && q.currencyCode && q.currencyCode !== 'AUD') return null;
        const value = num(q.last);
        if (!value) return null;
        return keep('CNBC', { value, as_of: cnbcIso(q.last_time), name: q.name ?? null, currency: q.currencyCode ?? null, previousClose: num(q.previous_day_closing) });
      },
    },
    {
      name: 'Yahoo Finance', url: `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSym)}?range=1d&interval=1d`,
      read: async () => {
        const d = await getListed(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSym)}?range=1d&interval=1d`, { timeoutMs: 6_000, headers: { 'User-Agent': UA } });
        const meta = d?.chart?.result?.[0]?.meta;
        if (!meta || String(meta.symbol ?? '').toUpperCase() !== yahooSym.toUpperCase()) return null;
        if (!isIndex && meta.currency && meta.currency !== 'AUD') return null;
        const value = num(meta.regularMarketPrice);
        if (!value) return null;
        return keep('Yahoo Finance', { value, as_of: epochIso(meta.regularMarketTime), name: meta.longName ?? meta.shortName ?? null, currency: meta.currency ?? null, previousClose: num(meta.chartPreviousClose) });
      },
    },
  ];
  if (!isIndex) {
    out.push({
      name: 'TradingView', url: 'https://scanner.tradingview.com/australia/scan',
      read: async () => {
        const d = await postJson('https://scanner.tradingview.com/australia/scan', {
          symbols: { tickers: [`ASX:${code}`] },
          columns: ['name', 'description', 'close', 'currency', 'update_mode'],
        }, { timeoutMs: 6_000, headers: { 'User-Agent': UA } });
        const row = (Array.isArray(d?.data) ? d.data : []).find((r: { s?: string }) => r.s === `ASX:${code}`);
        if (!row || row.d[3] !== 'AUD') return null;
        const value = num(row.d[2]);
        return value ? keep('TradingView', { value, name: String(row.d[1] ?? '') || null, currency: 'AUD' }) : null;
      },
    });
  }
  return out;
}

export interface AsxPriceAnswer {
  answer: string; brief: string; ticker: string; asx_code: string; company: string | null;
  price_aud: number; last_price: number; currency: 'AUD'; previous_close_aud: number | null; day_change_pct: number | null;
  market_status: MarketStatus['status']; market_status_note: string; as_of: string | null; delay: string;
  method: string; resolved_from: string | null; sources: SourceValue[]; dropped: SourceValue[]; missed: SourceMiss[];
  source: string; read_at: string;
}

const priceCache = new TtlCache<AsxPriceAnswer>(15_000, 1000);

/** AUD with the ASX tick: 2 decimals from A$2, 3 below (half-cent and 0.1c ticks), never fewer than 2. */
function fmt(x: number): string {
  if (x >= 2) return x.toFixed(2);
  const t = x.toFixed(3);
  return t.endsWith('0') ? t.slice(0, -1) : t;
}

/** A value most sources agree on (within `tol`), else null: used for the previous close. */
function agreed(values: Array<number | null | undefined>, tol: number): number | null {
  const xs = values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0);
  if (xs.length < 2) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = s[s.length >> 1]!;
  const near = xs.filter((v) => Math.abs(v - mid) <= mid * tol);
  return near.length >= 2 ? sig(near.reduce((a, b) => a + b, 0) / near.length, 8) : null;
}

/** STOCK_PRICE_ASX_EQUITY: the current share price of an ASX-listed company, AUD. */
export async function asxPrice(input: { ticker?: unknown; symbol?: unknown; company?: unknown }): Promise<AsxPriceAnswer> {
  const { code, resolvedFrom } = await resolveAsx(input.ticker ?? input.symbol ?? input.company);
  const hit = priceCache.get(code);
  if (hit) return resolvedFrom ? { ...hit, resolved_from: resolvedFrom } : hit;
  const quotes = new Map<string, Quote>();
  const { ok, missed } = await gather(readers(code, false, quotes));
  if (!ok.length) {
    if (missed.filter((m) => m.error === 'no value for this request').length >= 2) throw new LiveNotFoundError(`ASX:${code} is not a listing that the ASX, CNBC, TradingView or Yahoo Finance quote`);
    throw new LiveUpstreamError(`no quote service answered for ASX:${code}: ${missed.map((m) => `${m.name}: ${m.error}`).join('; ')}`);
  }
  const { value, kept, dropped } = robustMedian(ok, 0.01);
  const price = sig(value, 8);
  const keptQuotes = kept.map((s) => quotes.get(s.name)).filter((q): q is Quote => !!q);
  const company = quotes.get('ASX')?.name ?? keptQuotes.map((q) => q.name).find((n) => n) ?? null;
  const prev = agreed(keptQuotes.map((q) => q.previousClose), 0.002);
  const change = prev ? round((price / prev - 1) * 100, 2) : null;
  const now = new Date();
  const ms = marketStatus(now);
  const asOf = [quotes.get('Yahoo Finance')?.as_of, quotes.get('CNBC')?.as_of].find((a) => a) ?? null;
  const priceText = `A$${fmt(price)}`;
  const listing = `ASX:${code}${company ? ` (${company})` : ''}`;
  const lead = ms.status === 'closed'
    ? `${listing} last traded at ${priceText} a share, its latest closing price`
    : ms.status === 'closing'
      ? `${listing} last traded at ${priceText} a share (the closing auction is under way, so the close is not final yet)`
      : ms.status === 'pre-open'
        ? `${listing} last traded at ${priceText} a share, its previous closing price (the market is in pre-open)`
        : `${listing} is trading at ${priceText} a share (quotes delayed about 20 minutes)`;
  const out: AsxPriceAnswer = {
    answer: `${lead}: the median of ${kept.length} market data service${kept.length === 1 ? '' : 's'} read live (${kept.map((s) => `${s.name} ${fmt(s.value)}`).join(', ')}).`
      + (prev && change !== null ? ` Previous close ${`A$${fmt(prev)}`}, so ${change >= 0 ? 'up' : 'down'} ${Math.abs(change).toFixed(2)}% on the day.` : '')
      + ` Market: ${ms.note}.`
      + (dropped.length ? ` Left out as more than 1% from the others: ${dropped.map((s) => `${s.name} ${fmt(s.value)}`).join(', ')}.` : '')
      + (missed.length ? ` Not read: ${missed.map((m) => m.name).join(', ')}.` : '')
      + (resolvedFrom ? ` (${resolvedFrom}.)` : ''),
    brief: `ASX:${code} A$${fmt(price)}`,
    ticker: code,
    asx_code: code,
    company,
    price_aud: price,
    last_price: price,
    currency: 'AUD',
    previous_close_aud: prev,
    day_change_pct: change,
    market_status: ms.status,
    market_status_note: ms.note,
    as_of: asOf,
    delay: 'ASX quotes from these services are delayed about 20 minutes during trading; after the close they are closing prices',
    method: `median of ${kept.length} market data services' latest price (outliers beyond 1% dropped); market status from the clock in Sydney and the ASX trading calendar (${CALENDAR_URL})`,
    resolved_from: resolvedFrom,
    sources: kept.map((s) => ({ ...s, value: sig(s.value, 10) })),
    dropped,
    missed,
    source: kept.map((s) => s.name).join('; '),
    read_at: now.toISOString(),
  };
  priceCache.set(code, out);
  return out;
}

export interface AsxIndexAnswer {
  answer: string; brief: string; index: string; name: string; level_points: number; previous_close_points: number | null; day_change_pct: number | null;
  market_status: MarketStatus['status']; market_status_note: string; as_of: string | null; method: string;
  sources: SourceValue[]; dropped: SourceValue[]; missed: SourceMiss[]; read_at: string;
}

const indexCache = new TtlCache<AsxIndexAnswer>(15_000, 10);

/** The S&P/ASX 200 level (points): the median of the ASX, CNBC and Yahoo Finance. */
export async function asxIndex(input: { code?: unknown; index?: unknown }): Promise<AsxIndexAnswer> {
  const raw = String(input.code ?? input.index ?? 'XJO').trim() || 'XJO';
  const idx = INDEX_ALIASES.get(raw.toUpperCase().replace(/\s+/g, ' '));
  if (idx !== 'XJO') throw new LiveInputError(`only the S&P/ASX 200 (XJO) is served here, not "${raw.slice(0, 24)}"`);
  const hit = indexCache.get(idx);
  if (hit) return hit;
  const quotes = new Map<string, Quote>();
  const { ok, missed } = await gather(readers('XJO', true, quotes));
  if (!ok.length) throw new LiveUpstreamError(`no market data service answered for the S&P/ASX 200: ${missed.map((m) => `${m.name}: ${m.error}`).join('; ')}`);
  const { value, kept, dropped } = robustMedian(ok, 0.01);
  const level = round(value, 2);
  const prev = agreed(kept.map((s) => quotes.get(s.name)?.previousClose), 0.002);
  const change = prev ? round((level / prev - 1) * 100, 2) : null;
  const now = new Date();
  const ms = marketStatus(now);
  const out: AsxIndexAnswer = {
    answer: `The S&P/ASX 200 (XJO) stands at ${level.toFixed(2)} points: the median of ${kept.length} services read live (${kept.map((s) => `${s.name} ${s.value.toFixed(2)}`).join(', ')}).`
      + (prev && change !== null ? ` Previous close ${prev.toFixed(2)}, so ${change >= 0 ? 'up' : 'down'} ${Math.abs(change).toFixed(2)}% on the day.` : '')
      + ` Market: ${ms.note}.`
      + (missed.length ? ` Not read: ${missed.map((m) => m.name).join(', ')}.` : ''),
    brief: `S&P/ASX 200 ${level.toFixed(2)} points`,
    index: 'XJO',
    name: 'S&P/ASX 200',
    level_points: level,
    previous_close_points: prev,
    day_change_pct: change,
    market_status: ms.status,
    market_status_note: ms.note,
    as_of: [quotes.get('Yahoo Finance')?.as_of, quotes.get('CNBC')?.as_of].find((a) => a) ?? null,
    method: `median of ${kept.length} market data services' latest index level (outliers beyond 1% dropped)`,
    sources: kept,
    dropped,
    missed,
    read_at: now.toISOString(),
  };
  indexCache.set(idx, out);
  return out;
}

// ------------------------------------------------------------------ share-price reaction around an event

/** Daily closes keyed by Sydney trading date (YYYY-MM-DD), and the shares traded that day where the history gives it. */
type Closes = Map<string, number>;
type Volumes = Map<string, number>;
interface History { name: string; url: string; closes: Closes; volumes: Volumes; first: string | null; last: string | null }

const historyCache = new TtlCache<History | null>(3600_000, 400);

/** CNBC's chart service: its "1Y" series is about two years of daily bars, "6M" about three (the labels are not the spans). */
async function cnbcHistory(sym: string, span: '1Y' | '6M'): Promise<History | null> {
  const key = `cnbc|${sym}|${span}`;
  const hit = historyCache.get(key);
  if (hit !== undefined) return hit;
  const url = `https://ts-api.cnbc.com/harmony/app/charts/${span}.json?symbol=${encodeURIComponent(sym)}`;
  const d = await getListed(url, { timeoutMs: 10_000, headers: { 'User-Agent': BROWSER_UA } });
  const bars: Array<{ close?: string; tradeTime?: string; volume?: string | number }> = Array.isArray(d?.barData?.priceBars) ? d.barData.priceBars : [];
  const closes: Closes = new Map();
  const volumes: Volumes = new Map();
  for (const b of bars) {
    const t = String(b.tradeTime ?? '');
    const c = num(b.close);
    if (!/^\d{14}$/.test(t) || !c) continue;
    const day = `${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6, 8)}`;
    closes.set(day, c);
    const v = Number(b.volume);
    if (b.volume !== undefined && b.volume !== null && b.volume !== '' && Number.isFinite(v) && v >= 0) volumes.set(day, v);
  }
  const dates = [...closes.keys()].sort();
  const out = closes.size ? { name: 'CNBC', url, closes, volumes, first: dates[0] ?? null, last: dates.at(-1) ?? null } : null;
  historyCache.set(key, out);
  return out;
}

/** Yahoo Finance's chart API, daily bars over an explicit range; bar times are each session's open, converted to the Sydney date. */
async function yahooHistory(sym: string, range: '2y' | '5y' | '10y'): Promise<History | null> {
  const key = `yahoo|${sym}|${range}`;
  const hit = historyCache.get(key);
  if (hit !== undefined) return hit;
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=${range}&interval=1d`;
  const d = await getListed(url, { timeoutMs: 10_000, headers: { 'User-Agent': UA } });
  const r = d?.chart?.result?.[0];
  const ts: number[] = Array.isArray(r?.timestamp) ? r.timestamp : [];
  const cl: Array<number | null> = r?.indicators?.quote?.[0]?.close ?? [];
  const vol: Array<number | null> = r?.indicators?.quote?.[0]?.volume ?? [];
  const closes: Closes = new Map();
  const volumes: Volumes = new Map();
  ts.forEach((t, i) => {
    const c = cl[i];
    if (typeof c !== 'number' || !Number.isFinite(c) || c <= 0) return;
    const day = sydneyClock(new Date(t * 1000)).date;
    closes.set(day, c);
    const v = vol[i];
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) volumes.set(day, v);
  });
  const dates = [...closes.keys()].sort();
  const out = closes.size ? { name: 'Yahoo Finance', url, closes, volumes, first: dates[0] ?? null, last: dates.at(-1) ?? null } : null;
  historyCache.set(key, out);
  return out;
}

/** Both histories for a symbol pair, reaching back to `from` where they can. */
async function histories(cnbcSym: string, yahooSym: string, from: string): Promise<{ got: History[]; missed: SourceMiss[] }> {
  const ageDays = (Date.now() - new Date(`${from}T00:00:00Z`).getTime()) / 86400_000;
  const cnbcSpan: '1Y' | '6M' = ageDays > 700 ? '6M' : '1Y';
  const yahooRange: '2y' | '5y' | '10y' = ageDays > 1700 ? '10y' : ageDays > 700 ? '5y' : '2y';
  const tasks: Array<[string, () => Promise<History | null>]> = [
    ['CNBC', () => cnbcHistory(cnbcSym, cnbcSpan)],
    ['Yahoo Finance', () => yahooHistory(yahooSym, yahooRange)],
  ];
  const settled = await Promise.allSettled(tasks.map(([, fn]) => fn()));
  const got: History[] = [];
  const missed: SourceMiss[] = [];
  settled.forEach((s, i) => {
    const name = tasks[i]![0];
    if (s.status === 'fulfilled' && s.value) got.push(s.value);
    else missed.push({ name, error: s.status === 'rejected' ? (s.reason instanceof Error ? s.reason.message : String(s.reason)).slice(0, 160) : 'no daily history for this symbol' });
  });
  return { got, missed };
}

/** traded: false when every history that gives volume shows no shares traded (a trading halt, a suspension, or no trades), null when none gives volume. */
interface DayClose { date: string; close: number; by: Record<string, number>; agreement: 'agree' | 'one source'; traded: boolean | null }

/**
 * The close on one trading date, from every history that holds it. Two
 * histories must agree within 0.5% (a close is a published fact); otherwise
 * the date is refused rather than averaged.
 */
function closeOn(date: string, hs: History[]): DayClose | null {
  const by: Record<string, number> = {};
  const vols: number[] = [];
  for (const h of hs) {
    const c = h.closes.get(date);
    if (!c) continue;
    by[h.name] = round(c, 3); // 0.1c, the finest ASX tick: drops the float noise in the histories (3.4000001)
    const v = h.volumes.get(date);
    if (v !== undefined) vols.push(v);
  }
  const vals = Object.values(by);
  if (!vals.length) return null;
  const traded = vols.length ? vols.some((v) => v > 0) : null;
  if (vals.length === 1) return { date, close: vals[0]!, by, agreement: 'one source', traded };
  const lo = Math.min(...vals), hi = Math.max(...vals);
  if (hi - lo > lo * 0.005) throw new LiveUpstreamError(`the daily histories disagree on the ${date} close (${Object.entries(by).map(([k, v]) => `${k} ${v}`).join(', ')}), so no reaction is computed`);
  return { date, close: round(vals.reduce((a, b) => a + b, 0) / vals.length, 3), by, agreement: 'agree', traded };
}

export interface ReactionWindow { trading_days_after: number; date: string; close: number; traded: boolean | null; return_pct: number; index_return_pct: number | null; market_adjusted_pct: number | null; market_value_change_aud_m: number | null }

export interface AsxReactionAnswer {
  answer: string; brief: string; ticker: string; company: string | null; event_date: string; event_note: string | null;
  base: DayClose; event_day: DayClose; windows: ReactionWindow[]; first_trade: ReactionWindow | null; no_trade_days: string[]; index_base: DayClose | null; index_closes: DayClose[];
  shares_on_issue_estimate: number | null; method: string; assumptions: string[]; sources: Array<{ name: string; url: string; first: string | null; last: string | null }>;
  missed: SourceMiss[]; read_at: string;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * How an ASX share moved around a dated event: the last close before the
 * event (base), the close on the first trading day on or after it, and the
 * closes a set number of trading days later, each against the S&P/ASX 200 over
 * the same days (market-adjusted move = the share's move minus the index's).
 */
export async function asxReaction(input: { ticker?: unknown; date?: unknown; windows?: unknown; note?: unknown }): Promise<AsxReactionAnswer> {
  const { code, resolvedFrom } = await resolveAsx(input.ticker);
  const date = String(input.date ?? '').trim();
  if (!ISO_DATE.test(date) || Number.isNaN(new Date(`${date}T00:00:00Z`).getTime())) throw new LiveInputError('date is required as YYYY-MM-DD: the day the event became public');
  const today = sydneyClock(new Date()).date;
  if (date > today) throw new LiveInputError(`${date} is in the future (Sydney date ${today})`);
  if (date < '2017-01-01') throw new LiveInputError('the daily histories read here reach back about ten years: use a date from 2017 on');
  const rawWindows = String(input.windows ?? '1,5,20');
  const windows = [...new Set(rawWindows.split(',').map((w) => Number(w.trim())).filter((w) => Number.isInteger(w) && w >= 0 && w <= 60))].sort((a, b) => a - b);
  if (!windows.length) throw new LiveInputError('windows must be whole numbers of trading days from 0 to 60, e.g. 1,5,20');
  const note = input.note ? String(input.note).slice(0, 200) : null;

  const [stock, index] = await Promise.all([histories(`${code}-AU`, `${code}.AX`, date), histories('.AXJO', '^AXJO', date)]);
  if (!stock.got.length) {
    if (stock.missed.every((m) => m.error === 'no daily history for this symbol')) throw new LiveNotFoundError(`no daily price history found for ASX:${code} (CNBC, Yahoo Finance)`);
    throw new LiveUpstreamError(`no daily history could be read for ASX:${code}: ${stock.missed.map((m) => `${m.name}: ${m.error}`).join('; ')}`);
  }
  const days = [...new Set(stock.got.flatMap((h) => [...h.closes.keys()]))].sort();
  const t0 = days.findIndex((d) => d >= date);
  if (t0 < 0) throw new LiveNotFoundError(`no trading day on or after ${date} is in the histories yet (latest ${days.at(-1)})`);
  if (t0 === 0) throw new LiveNotFoundError(`the histories read start on ${days[0]}, so there is no close before ${date}`);
  const base = closeOn(days[t0 - 1]!, stock.got)!;
  const eventDay = closeOn(days[t0]!, stock.got)!;
  const idxBase = index.got.length ? closeOn(days[t0 - 1]!, index.got) : null;

  let shares: number | null = null;
  let company: string | null = null;
  try {
    const h = await asxHeader(code);
    company = h?.displayName ?? null;
    const cap = Number(h?.marketCap), last = Number(h?.priceLast);
    if (Number.isFinite(cap) && cap > 0 && Number.isFinite(last) && last > 0) shares = Math.round(cap / last);
  } catch { /* shares stay unknown; the dollar change is then left out */ }

  const indexCloses: DayClose[] = [];
  const windowAt = (w: number): ReactionWindow | null => {
    const d = days[t0 + w];
    if (!d) return null;
    const c = closeOn(d, stock.got);
    if (!c) return null;
    const ic = idxBase ? closeOn(d, index.got) : null;
    if (ic && !indexCloses.some((x) => x.date === ic.date)) indexCloses.push(ic);
    const r = round((c.close / base.close - 1) * 100, 2);
    const ir = ic && idxBase ? round((ic.close / idxBase.close - 1) * 100, 2) : null;
    return {
      trading_days_after: w,
      date: d,
      close: c.close,
      traded: c.traded,
      return_pct: r,
      index_return_pct: ir,
      market_adjusted_pct: ir === null ? null : round(r - ir, 2),
      market_value_change_aud_m: shares ? round(((c.close - base.close) * shares) / 1e6, 1) : null,
    };
  };
  const out: ReactionWindow[] = [];
  for (const w of [0, ...windows]) {
    if (out.some((o) => o.trading_days_after === w)) continue;
    if (!days[t0 + w]) break;
    const win = windowAt(w);
    if (win) out.push(win);
  }
  const pending = windows.filter((w) => !out.some((o) => o.trading_days_after === w));
  const first = out[0]!;
  // A halt or suspension: the histories carry the last trade forward with no shares traded. Name those days, and the first day it traded again.
  const span = Math.max(0, ...out.map((o) => o.trading_days_after));
  const noTradeDays = days.slice(t0, t0 + span + 1).filter((d) => closeOn(d, stock.got)?.traded === false);
  let firstTrade: ReactionWindow | null = null;
  if (eventDay.traded === false) {
    for (let w = 1; t0 + w < days.length && w <= 60; w++) {
      if (closeOn(days[t0 + w]!, stock.got)?.traded === false) continue;
      firstTrade = windowAt(w);
      break;
    }
  }
  const lastTradeBefore = base.traded === false ? days.slice(0, t0).reverse().find((d) => closeOn(d, stock.got)?.traded !== false) ?? null : null;
  const oneSource = [base, eventDay, ...out.map((o) => closeOn(o.date, stock.got)!)].some((c) => c.agreement === 'one source');
  const listing = `ASX:${code}${company ? ` (${company})` : ''}`;
  const pct = (x: number) => `${x >= 0 ? '+' : ''}${x.toFixed(2)}%`;
  const worth = (o: ReactionWindow) => (o.market_value_change_aud_m ? ` (about A$${Math.abs(o.market_value_change_aud_m).toLocaleString('en-AU')} million of market value ${o.market_value_change_aud_m < 0 ? 'lost' : 'gained'}, at today's share count)` : '');
  const days1 = (n: number) => `${n} trading day${n === 1 ? '' : 's'}`;
  const lead = eventDay.traded === false
    ? `${listing} did not trade on ${first.date}: no shares changed hands (a trading halt or suspension), so the histories carry its last trade, A$${fmt(base.close)}, forward.`
      + (firstTrade
        ? ` It next traded on ${firstTrade.date}, ${days1(firstTrade.trading_days_after)} after ${first.date}, closing at A$${fmt(firstTrade.close)}, ${pct(firstTrade.return_pct)} from A$${fmt(base.close)} on ${base.date}, the last close before ${date}`
          + (firstTrade.index_return_pct !== null ? `; the S&P/ASX 200 moved ${pct(firstTrade.index_return_pct)} over the same days, so the market-adjusted move was ${pct(firstTrade.market_adjusted_pct!)}` : '')
          + `${worth(firstTrade)}.`
        : ' It had not traded again in the days the histories hold.')
    : `${listing} closed at A$${fmt(first.close)} on ${first.date}, ${pct(first.return_pct)} from A$${fmt(base.close)} on ${base.date}, the last close before ${date}`
      + (first.index_return_pct !== null ? `; the S&P/ASX 200 moved ${pct(first.index_return_pct)} over the same day, so the market-adjusted move was ${pct(first.market_adjusted_pct!)}` : '')
      + `${worth(first)}.`;
  const answer = lead
    + (lastTradeBefore ? ` ASX:${code} had not traded since ${lastTradeBefore}, so the base is its last trade before a halt that began before ${date}.` : '')
    + out.slice(1).map((o) => ` After ${o.trading_days_after} trading day${o.trading_days_after === 1 ? '' : 's'} (${o.date}): A$${fmt(o.close)}, ${pct(o.return_pct)}${o.market_adjusted_pct !== null ? `, market-adjusted ${pct(o.market_adjusted_pct)}` : ''}${o.traded === false ? ', no shares traded that day' : ''}.`).join('')
    + (noTradeDays.length ? ` Days with no shares traded in this span: ${noTradeDays.join(', ')}.` : '')
    + (pending.length ? ` Not yet available: ${pending.map((w) => `${w} trading days`).join(', ')} after the event.` : '')
    + ` Closes from ${stock.got.map((h) => h.name).join(' and ')}${oneSource ? ' (some dates held by one history only)' : ', which agree'}.`
    + ' A price move around a date shows what the market did, not why: other news on the same days can move it too.'
    + (resolvedFrom ? ` (${resolvedFrom}.)` : '');
  return {
    answer,
    brief: (eventDay.traded === false
      ? (firstTrade ? `ASX:${code} halted ${first.date}, ${pct(firstTrade.return_pct)} on ${firstTrade.date}` : `ASX:${code} not traded from ${first.date}`)
      : `ASX:${code} ${pct(first.return_pct)} on ${first.date} (vs ${base.date})`).slice(0, 80),
    ticker: code,
    company,
    event_date: date,
    event_note: note,
    base,
    event_day: eventDay,
    windows: out,
    first_trade: firstTrade,
    no_trade_days: noTradeDays,
    index_base: idxBase,
    index_closes: indexCloses,
    shares_on_issue_estimate: shares,
    method: 'Base = last close before the event date; returns are close-to-close from the base to each later trading day; market-adjusted move = the share\'s return minus the S&P/ASX 200\'s over the same days. Closes come from two daily histories and are used only where they agree within 0.5%.',
    assumptions: [
      'The event date is the day the news became public; if it came after the close, the first reaction is on the next trading day, which this treats as day 0 only when the date given is that next day.',
      'Market value change uses the current number of shares on issue (ASX market capitalisation divided by the latest price), not the count on the event date.',
      'The market-adjusted move is a simple difference from the index, not a fitted event-study model.',
      'On a day with no shares traded (a trading halt or suspension) the histories carry the last trade forward, so that day shows no move; first_trade gives the first day it traded again.',
    ],
    sources: [...stock.got, ...index.got].map((h) => ({ name: `${h.name} daily history (${h.url.includes('AXJO') ? 'S&P/ASX 200' : `ASX:${code}`})`, url: h.url, first: h.first, last: h.last })),
    missed: [...stock.missed, ...index.missed.map((m) => ({ ...m, name: `${m.name} (index)` }))],
    read_at: new Date().toISOString(),
  };
}
