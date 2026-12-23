/**
 * STOCK_PRICE_US_EQUITY: the current share price of a US-listed stock or ETF,
 * in US dollars.
 *
 * The price is the median of the last regular-session trade read live from
 * five quote services: Nasdaq's quote API, CNBC's quote service, Robinhood's
 * public quotes and Webull's quote gateway (all real time), and TradingView's
 * screener (15 minutes delayed). A service more than 1% from the first-pass
 * median is dropped and the median taken again. In pre-market and after-hours
 * trading the median stays on the regular session (the official close once
 * the market has closed); the latest extended-hours trade is reported beside
 * it, not in it.
 *
 * A company name ("Apple", "microsoft") is resolved to its ticker with
 * Nasdaq's symbol search, or Yahoo Finance's search when Nasdaq finds nothing or
 * cannot be read. Class shares are written with a dot (BRK.B).
 */
import {
  BROWSER_UA, LiveInputError, LiveNotFoundError, LiveUpstreamError, TtlCache, gather, getListed, num, postJson, robustMedian, sig,
  type SourceMiss, type SourceValue,
} from './common.js';

const NASDAQ_HEADERS = { 'User-Agent': BROWSER_UA, 'Accept-Language': 'en-US,en;q=0.9', Origin: 'https://www.nasdaq.com', Referer: 'https://www.nasdaq.com/' };
const BROWSER = { 'User-Agent': BROWSER_UA };

const TICKER = /^[A-Z]{1,5}(?:\.[A-Z]{1,2})?$/;
/** "Intel Corporation (INTC)", "Apple Inc. (NASDAQ: AAPL)", "Litecoin (LTC)": the name, then the symbol. */
export const BRACKETED = /^(.+?)\s*\(\s*(?:(?:NASDAQ|NYSE|NYSEARCA|NYSEAMERICAN|NYSEMKT|AMEX|ARCA|BATS|CBOE)\s*:\s*)?([A-Za-z0-9]{1,10}(?:[.\-/][A-Za-z]{1,2})?)\s*\)$/i;

/**
 * Split what was asked into a ticker or a name to look up. "AAPL", "$aapl",
 * "NASDAQ:AAPL", "AAPL US", "brk-b", "BRK/B" and "BRK B" are tickers (AAPL,
 * BRK.B), and so is the symbol in "Intel Corporation (INTC)" or "Apple Inc.
 * (NASDAQ: AAPL)"; "Apple", "Apple Inc." and "Tesla stock" are names.
 */
export function parseTicker(raw: unknown): { ticker: string | null; name: string | null } {
  let s = String(raw ?? '').trim();
  if (!s) throw new LiveInputError('ticker is required, e.g. AAPL');
  if (s.length > 80) throw new LiveInputError('the ticker or company name may be at most 80 characters');
  let marked = false;
  // A name followed by its symbol in brackets: the symbol is the ticker.
  const bracketed = BRACKETED.exec(s);
  if (bracketed && TICKER.test(bracketed[2]!.toUpperCase().replace(/[-/]/, '.'))) { s = bracketed[2]!; marked = true; }
  if (/^\$/.test(s)) { s = s.slice(1); marked = true; }
  const ex = /^(?:NASDAQ|NYSE|NYSEARCA|NYSEAMERICAN|NYSEMKT|AMEX|ARCA|BATS|CBOE)\s*:\s*(.+)$/i.exec(s);
  if (ex) { s = ex[1]!; marked = true; }
  s = s.replace(/\s+(?:US|UN|UW|UQ|UA|UP)$/i, '').replace(/\s+(?:stock|shares?|share price|equity|common stock)$/i, '').trim();
  const classShare = /^([A-Za-z]{1,5})[\s./-]([A-Za-z])$/.exec(s);
  const asTicker = classShare ? `${classShare[1]!.toUpperCase()}.${classShare[2]!.toUpperCase()}` : s.toUpperCase();
  // Written in capitals (or marked with $ or an exchange): a ticker. Anything else is looked up as a name first.
  if (TICKER.test(asTicker) && (marked || classShare || s === s.toUpperCase())) return { ticker: asTicker, name: null };
  if (!/[A-Za-z]/.test(s)) throw new LiveInputError(`"${String(raw).slice(0, 24)}" is not a ticker or a company name`);
  return { ticker: null, name: s.replace(/\s+/g, ' ') };
}

type Lookup = { ticker: string; name: string; asset: string; by: string };
const symbolCache = new TtlCache<Lookup | null>(24 * 3600_000, 2000);

/** Nasdaq's symbol search: the listing whose ticker is the text itself, else the first stock or ETF it suggests. */
async function nasdaqLookup(name: string): Promise<Lookup | null> {
  const d = await getListed(`https://api.nasdaq.com/api/autocomplete/slookup/10?search=${encodeURIComponent(name)}`, { timeoutMs: 6_000, headers: NASDAQ_HEADERS });
  const rows: Array<{ symbol?: string; name?: string; asset?: string }> = Array.isArray(d?.data) ? d.data : [];
  const usable = rows.filter((r) => r.symbol && /^(STOCKS|ETF)$/i.test(String(r.asset ?? '')));
  const exact = usable.find((r) => r.symbol!.toUpperCase() === name.toUpperCase());
  const pick = exact ?? usable[0];
  return pick ? { ticker: pick.symbol!.toUpperCase().replace('/', '.'), name: String(pick.name ?? ''), asset: String(pick.asset ?? ''), by: "Nasdaq's symbol search" } : null;
}

/** Yahoo Finance's exchange codes for US listings: Nasdaq (NMS, NGM, NCM, NAS), NYSE (NYQ), NYSE American (ASE), NYSE Arca (PCX), Cboe BZX (BTS). */
const YAHOO_US = new Set(['NMS', 'NGM', 'NCM', 'NAS', 'NYQ', 'ASE', 'PCX', 'BTS']);

/** Yahoo Finance's search, US-listed stocks and ETFs only (class shares come back as BRK-B). */
async function yahooLookup(name: string): Promise<Lookup | null> {
  const d = await getListed(`https://query2.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(name)}&quotesCount=8&newsCount=0`, { timeoutMs: 6_000, headers: { 'User-Agent': 'Truvian intelligence (+https://truvian.xyz)' } });
  const rows: Array<{ symbol?: string; exchange?: string; quoteType?: string; longname?: string; shortname?: string }> = Array.isArray(d?.quotes) ? d.quotes : [];
  const usable = rows.filter((r) => YAHOO_US.has(String(r.exchange ?? '')) && /^(EQUITY|ETF)$/i.test(String(r.quoteType ?? '')) && /^[A-Z]{1,5}(?:-[A-Z]{1,2})?$/.test(String(r.symbol ?? '')));
  const exact = usable.find((r) => r.symbol!.replace('-', '.') === name.toUpperCase());
  const pick = exact ?? usable[0];
  return pick ? { ticker: pick.symbol!.replace('-', '.'), name: String(pick.longname ?? pick.shortname ?? ''), asset: /ETF/i.test(String(pick.quoteType)) ? 'ETF' : 'STOCKS', by: "Yahoo Finance's search" } : null;
}

/** A company name to its US ticker: Nasdaq's symbol search, then Yahoo Finance's when Nasdaq finds nothing or cannot be read. Throws only when neither can be read. */
export async function lookupTicker(name: string): Promise<Lookup | null> {
  const key = name.toLowerCase();
  if (symbolCache.get(key) !== undefined) return symbolCache.get(key)!;
  const errors: string[] = [];
  let out: Lookup | null = null;
  for (const [label, fn] of [["Nasdaq's symbol search", nasdaqLookup], ["Yahoo Finance's search", yahooLookup]] as const) {
    try {
      out = await fn(name);
      if (out) break;
    } catch (err) { errors.push(`${label}: ${err instanceof Error ? err.message : String(err)}`); }
  }
  if (!out && errors.length === 2) throw new Error(errors.join('; '));
  symbolCache.set(key, out);
  return out;
}

/** The ticker to quote: as written, or found by name. */
export async function resolveTicker(raw: unknown): Promise<{ ticker: string; resolvedFrom: string | null }> {
  const { ticker, name } = parseTicker(raw);
  if (ticker) return { ticker, resolvedFrom: null };
  let found: Awaited<ReturnType<typeof lookupTicker>> = null;
  try {
    found = await lookupTicker(name!);
  } catch (err) {
    // The symbol search is down: a lower-case ticker ("aapl") can still be read as written.
    if (TICKER.test(name!.toUpperCase())) return { ticker: name!.toUpperCase(), resolvedFrom: null };
    throw new LiveUpstreamError(`no symbol search could be read to find "${name}": ${err instanceof Error ? err.message : String(err)}`);
  }
  if (found) return { ticker: found.ticker, resolvedFrom: `"${name}" resolved to ${found.ticker} (${found.name}) by ${found.by}` };
  if (TICKER.test(name!.toUpperCase())) return { ticker: name!.toUpperCase(), resolvedFrom: null };
  throw new LiveNotFoundError(`no US listing found for "${name}" (Nasdaq's symbol search and Yahoo Finance's search)`);
}

interface Quote { value: number; as_of?: string | null; name?: string | null; extended?: number | null; extendedSession?: string | null; status?: string | null }
type Reader = { name: string; url?: string; read: () => Promise<Quote | null> };

/** The quote readers for one ticker; each also files its full quote (name, extended-hours trade) in `extras`. */
function readers(t: string, extras: Map<string, Quote>): Reader[] {
  const enc = encodeURIComponent(t);
  const keep = (name: string, q: Quote | null) => { if (q) extras.set(name, q); return q; };
  return [
    {
      name: 'Nasdaq', url: `https://api.nasdaq.com/api/quote/${enc}/info?assetclass=stocks`,
      read: async () => {
        for (const cls of ['stocks', 'etf']) {
          const d = await getListed(`https://api.nasdaq.com/api/quote/${enc}/info?assetclass=${cls}`, { timeoutMs: 6_000, headers: NASDAQ_HEADERS });
          const data = d?.data;
          if (!data?.primaryData) continue;
          // Outside the regular session primaryData is the pre-market or after-hours trade and
          // secondaryData the last regular-session trade.
          const extendedNow = /pre|after/i.test(String(data.marketStatus ?? '')) && num(data.secondaryData?.lastSalePrice) !== null;
          const regular = extendedNow ? data.secondaryData : data.primaryData;
          const value = num(regular?.lastSalePrice);
          if (!value) return null;
          return keep('Nasdaq', {
            value, as_of: regular.lastTradeTimestamp ?? null, name: data.companyName ?? null, status: data.marketStatus ?? null,
            extended: extendedNow ? num(data.primaryData.lastSalePrice) : null, extendedSession: extendedNow ? (/pre/i.test(String(data.marketStatus)) ? 'pre-market' : 'after-hours') : null,
          });
        }
        return null;
      },
    },
    {
      name: 'CNBC', url: `https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol?symbols=${enc}&requestMethod=itv&noform=1&partnerId=2&fund=1&exthrs=1&output=json`,
      read: async () => {
        const d = await getListed(`https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol?symbols=${enc}&requestMethod=itv&noform=1&partnerId=2&fund=1&exthrs=1&output=json`, { timeoutMs: 6_000, headers: BROWSER });
        const q = d?.FormattedQuoteResult?.FormattedQuote?.[0];
        if (!q || String(q.symbol ?? '').toUpperCase() !== t || (q.currencyCode && q.currencyCode !== 'USD')) return null;
        const value = num(q.last);
        if (!value) return null;
        // ExtendedMktQuote keeps the morning's pre-market trade all day: it is current only while
        // the market itself is in that session (curmktstatus PRE_MKT or POST_MKT).
        const ext = q.ExtendedMktQuote;
        const live = ext && /^(PRE|POST)_MKT$/.test(String(q.curmktstatus ?? '')) && ext.type === q.curmktstatus;
        const session = ext?.type === 'PRE_MKT' ? 'pre-market' : 'after-hours';
        return keep('CNBC', { value, as_of: q.last_time ?? null, name: q.name ?? null, status: q.curmktstatus ?? null, extended: live ? num(ext.last) : null, extendedSession: live ? session : null });
      },
    },
    {
      name: 'Robinhood', url: `https://api.robinhood.com/quotes/?symbols=${enc}`,
      read: async () => {
        const d = await getListed(`https://api.robinhood.com/quotes/?symbols=${enc}`, { timeoutMs: 6_000, headers: BROWSER });
        const r = d?.results?.[0];
        if (!r || String(r.symbol ?? '').toUpperCase() !== t) return null;
        const value = num(r.last_trade_price);
        if (!value) return null;
        return keep('Robinhood', { value, as_of: r.venue_last_trade_time ?? r.updated_at ?? null });
      },
    },
    {
      name: 'Webull', url: 'https://quotes-gw.webullfintech.com/api/stock/tickerRealTime/getQuote',
      read: async () => {
        const id = await webullId(t);
        if (!id) return null;
        const d = await getListed(`https://quotes-gw.webullfintech.com/api/stock/tickerRealTime/getQuote?tickerId=${id}&includeSecu=1&includeQuote=1&more=1`, { timeoutMs: 6_000, headers: BROWSER });
        const value = num(d?.close);
        if (!value) return null;
        return keep('Webull', { value, as_of: d.tradeTime ?? null, name: d.name ?? null });
      },
    },
    {
      name: 'TradingView (15 min delayed)', url: 'https://scanner.tradingview.com/america/scan',
      read: async () => {
        const d = await postJson('https://scanner.tradingview.com/america/scan', {
          filter: [{ left: 'name', operation: 'equal', right: t }],
          columns: ['name', 'close', 'exchange', 'currency', 'description'],
          range: [0, 5],
        }, { timeoutMs: 6_000, headers: BROWSER });
        const rows: Array<{ d: unknown[] }> = Array.isArray(d?.data) ? d.data : [];
        const row = rows.find((r) => String(r.d[0]).toUpperCase() === t && r.d[3] === 'USD' && /^(NASDAQ|NYSE|AMEX|ARCA|BATS|CBOE)$/i.test(String(r.d[2])));
        const value = row ? num(row.d[1]) : null;
        return value ? keep('TradingView (15 min delayed)', { value, name: String(row!.d[4] ?? '') || null }) : null;
      },
    },
  ];
}

const webullIds = new TtlCache<number | null>(7 * 24 * 3600_000, 5000);

/** Webull quotes by its own numeric ticker id, found once per ticker with its search. */
async function webullId(t: string): Promise<number | null> {
  const hit = webullIds.get(t);
  if (hit !== undefined) return hit;
  const d = await getListed(`https://quotes-gw.webullfintech.com/api/search/pc/tickers?keyword=${encodeURIComponent(t)}&pageIndex=1&pageSize=5`, { timeoutMs: 6_000, headers: BROWSER });
  const rows: Array<{ symbol?: string; tickerId?: number; regionId?: number }> = Array.isArray(d?.data) ? d.data : [];
  const row = rows.find((r) => String(r.symbol ?? '').toUpperCase() === t && r.regionId === 6);
  const id = row?.tickerId ?? null;
  webullIds.set(t, id);
  return id;
}

export interface StockAnswer {
  answer: string; brief: string; ticker: string; company: string | null; price_usd: number; last_price: number; currency: 'USD';
  market_status: string | null; extended_hours_price_usd: number | null; extended_hours_session: string | null;
  as_of: string | null; method: string; resolved_from: string | null;
  sources: SourceValue[]; dropped: SourceValue[]; missed: SourceMiss[]; source: string; read_at: string;
}

const cache = new TtlCache<StockAnswer>(15_000, 1000);

export async function stockPrice(raw: unknown): Promise<StockAnswer> {
  const { ticker: t, resolvedFrom } = await resolveTicker(raw);
  const hit = cache.get(t);
  if (hit) return resolvedFrom ? { ...hit, resolved_from: resolvedFrom } : hit;
  const quotes = new Map<string, Quote>();
  const { ok, missed } = await gather(readers(t, quotes));
  if (!ok.length) {
    if (missed.filter((m) => m.error === 'no value for this request').length >= 2) throw new LiveNotFoundError(`${t} is not a US-listed stock or ETF that Nasdaq, CNBC, Robinhood, Webull or TradingView quote`);
    throw new LiveUpstreamError(`no quote service answered for ${t}: ${missed.map((m) => `${m.name}: ${m.error}`).join('; ')}`);
  }
  const { value, kept, dropped } = robustMedian(ok, 0.01);
  const price = sig(value, 8);
  const extras = kept.map((s) => quotes.get(s.name)).filter((q): q is Quote => !!q);
  const company = extras.map((q) => q.name).find((n) => n) ?? null;
  const status = quotes.get('Nasdaq')?.status ?? quotes.get('CNBC')?.status ?? null;
  const ext = extras.find((q) => q.extended && q.extendedSession);
  const realTime = kept.filter((s) => !s.name.startsWith('TradingView'));
  const asOf = realTime.map((s) => s.as_of).find((a) => a) ?? null;
  const out: StockAnswer = {
    answer: `${t}${company ? ` (${company})` : ''} last traded at ${price} US dollars a share in the regular session: the median of ${kept.length} quote service${kept.length === 1 ? '' : 's'} read live (${kept.map((s) => `${s.name} ${sig(s.value, 8)}`).join(', ')}).`
      + (dropped.length ? ` Left out as more than 1% from the others: ${dropped.map((s) => `${s.name} ${sig(s.value, 8)}`).join(', ')}.` : '')
      + (ext ? ` Latest ${ext.extendedSession} trade: ${sig(ext.extended!, 8)} US dollars (not in the median).` : '')
      + (resolvedFrom ? ` (${resolvedFrom}.)` : ''),
    brief: `${t} $${price}`,
    ticker: t,
    company,
    price_usd: price,
    last_price: price,
    currency: 'USD',
    market_status: status,
    extended_hours_price_usd: ext ? sig(ext.extended!, 8) : null,
    extended_hours_session: ext?.extendedSession ?? null,
    as_of: asOf,
    method: `median of ${kept.length} quote services' last regular-session trade (outliers beyond 1% dropped)`,
    resolved_from: resolvedFrom,
    sources: kept.map((s) => ({ ...s, value: sig(s.value, 10) })),
    dropped,
    missed,
    source: kept.map((s) => s.name).join('; '),
    read_at: new Date().toISOString(),
  };
  cache.set(t, out);
  return out;
}
