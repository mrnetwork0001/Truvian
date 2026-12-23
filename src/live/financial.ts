/**
 * FINANCIAL_DATA_GENERAL: the market capitalisation of a crypto asset, a
 * US-listed company or the whole crypto market, in US dollars, with 24-hour
 * trading volume and the other figures the sources report.
 *
 *  - A crypto asset: the median market cap of CoinGecko, CoinPaprika and
 *    CoinLore (each its own circulating supply times price). A source more
 *    than 5% from the first-pass median is dropped (a different supply count).
 *  - A US-listed company or ETF: the median market cap of Robinhood, Webull,
 *    Nasdaq, CNBC and TradingView (shares outstanding times price), outliers
 *    beyond 3% dropped. Volume is today's shares traded times the last price.
 *  - The crypto market ("crypto market", "total crypto market cap"): the
 *    total market cap of all crypto assets from CoinGecko, CoinPaprika and
 *    CoinLore, outliers beyond 10% dropped (they track different asset sets).
 *
 * Which one an asset is: a US-dollar pair ("LTC-USD", "ETH/USDT") is a
 * crypto asset; words such as "stock", "shares", "Inc" or "Corp" make it a
 * company; otherwise a symbol or name of one of the 500 largest crypto
 * assets (exact match) makes it crypto; otherwise it is a company, found with
 * Nasdaq's symbol search (Yahoo Finance's search as the fallback); a smaller crypto asset (CoinGecko's coin search,
 * exact match) is the last resort. A name with its symbol in brackets
 * ("Intel Corporation (INTC)", "Litecoin (LTC)") is crypto only when the name
 * is a crypto asset's name; otherwise the bracketed symbol is the ticker.
 */
import { BROWSER_UA, LiveInputError, LiveNotFoundError, LiveUpstreamError, TtlCache, gather, getJson, getListed, num, postJson, robustMedian, type SourceMiss, type SourceValue } from './common.js';
import { GECKO, NAMES } from './crypto.js';
import { BRACKETED, resolveTicker } from './stock.js';

const BROWSER = { 'User-Agent': BROWSER_UA };
const NASDAQ_HEADERS = { 'User-Agent': BROWSER_UA, 'Accept-Language': 'en-US,en;q=0.9', Origin: 'https://www.nasdaq.com', Referer: 'https://www.nasdaq.com/' };

const MARKET = /^(?:the\s+)?(?:total\s+|global\s+|overall\s+|whole\s+|entire\s+)?(?:crypto(?:currency|currencies)?|cryptocurrency|digital\s+asset)s?\s*(?:market)?(?:\s+cap(?:italisation|italization)?)?$/i;
/** "LTC-USD", "eth/usdt", "BTC USD": a crypto asset quoted in US dollars, as exchanges and quote sites write it. */
const PAIR = /^([A-Za-z0-9]{2,10})(?:\s*[-/_:]\s*|\s+)(?:USD|USDT|USDC)$/i;
/** "LTCUSD", "BTCUSDT": the same without a separator, read so only when the base is a crypto asset. */
const JOINED_PAIR = /^([A-Za-z0-9]{2,10}?)(?:USDT|USDC|USD)$/i;
const COMPANY_WORDS = /\b(?:stock|shares?|equity|inc\.?|incorporated|corp\.?|corporation|company|co\.|plc|ltd\.?|limited|holdings?|group|n\.?v\.?|s\.?a\.?|ag)$/i;

/** "$1.2T", "4.965T", "640.004B", "3,240,000,000,000" → dollars. */
export function parseMoney(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? v : null;
  const m = /^\$?\s*([0-9][0-9,]*(?:\.[0-9]+)?)\s*([KMBT])?$/i.exec(String(v ?? '').trim());
  if (!m) return null;
  const n = Number(m[1]!.replace(/,/g, ''));
  const mult = { K: 1e3, M: 1e6, B: 1e9, T: 1e12 }[(m[2] ?? '').toUpperCase() as 'K' | 'M' | 'B' | 'T'] ?? 1;
  const out = n * mult;
  return Number.isFinite(out) && out > 0 ? out : null;
}

/** 4965504342790 → "4.97 trillion". */
export function words(x: number): string {
  for (const [d, w] of [[1e12, 'trillion'], [1e9, 'billion'], [1e6, 'million']] as const) {
    if (x >= d) return `${(x / d).toFixed(2)} ${w}`;
  }
  return Math.round(x).toLocaleString('en-US');
}

// ------------------------------------------------------------------ crypto

interface GeckoMarket {
  id: string; symbol: string; name: string; market_cap: number | null; total_volume: number | null; current_price: number | null;
  market_cap_rank: number | null; circulating_supply: number | null; fully_diluted_valuation: number | null;
  price_change_percentage_24h: number | null; last_updated: string | null;
}

let topList: { at: number; rows: GeckoMarket[] } | null = null;

/** CoinGecko's 500 largest crypto assets by market cap, read at most every 5 minutes. */
async function geckoTop(): Promise<GeckoMarket[]> {
  if (topList && Date.now() - topList.at < 5 * 60_000) return topList.rows;
  const pages = await Promise.all([1, 2].map((p) => getJson(`https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=250&page=${p}`, { timeoutMs: 8_000 })));
  const rows = pages.flat().filter((r: GeckoMarket) => r && r.id);
  topList = { at: Date.now(), rows };
  return rows;
}

interface CryptoId { id: string; symbol: string; name: string; rank: number | null }

/** A crypto asset by symbol or name among the 500 largest, or null. */
async function findTopCrypto(text: string): Promise<CryptoId | null> {
  const upper = text.toUpperCase().replace(/\s+/g, '');
  const sym = NAMES[upper] ?? upper;
  let rows: GeckoMarket[] = [];
  try {
    rows = await geckoTop();
  } catch {
    // CoinGecko's list could not be read: the static map still knows the large assets.
  }
  const lower = text.toLowerCase();
  const hit = rows.find((r) => r.symbol.toUpperCase() === sym) ?? rows.find((r) => r.name.toLowerCase() === lower);
  if (hit) return { id: hit.id, symbol: hit.symbol.toUpperCase(), name: hit.name, rank: hit.market_cap_rank };
  if (GECKO[sym]) return { id: GECKO[sym]!, symbol: sym, name: sym, rank: null };
  return null;
}

/** "Litecoin (LTC)": the crypto asset the name names, or the one the symbol names when it carries that name. */
async function bracketedCrypto(name: string, symbol: string): Promise<CryptoId | null> {
  const [byName, bySymbol] = await Promise.all([findTopCrypto(name), findTopCrypto(symbol)]);
  if (byName) return byName;
  const flat = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, '');
  return bySymbol && flat(bySymbol.name) === flat(name) ? bySymbol : null;
}

/** Any crypto asset CoinGecko's coin search matches exactly, best-ranked first. */
async function searchCrypto(text: string): Promise<CryptoId | null> {
  const d = await getListed(`https://api.coingecko.com/api/v3/search?query=${encodeURIComponent(text)}`, { timeoutMs: 8_000 });
  const coins: Array<{ id: string; symbol: string; name: string; market_cap_rank: number | null }> = Array.isArray(d?.coins) ? d.coins : [];
  const lower = text.toLowerCase();
  const exact = coins.filter((c) => c.symbol?.toLowerCase() === lower || c.name?.toLowerCase() === lower)
    .sort((a, b) => (a.market_cap_rank ?? 1e9) - (b.market_cap_rank ?? 1e9))[0];
  return exact ? { id: exact.id, symbol: exact.symbol.toUpperCase(), name: exact.name, rank: exact.market_cap_rank } : null;
}

const paprikaIds = new TtlCache<string | null>(24 * 3600_000, 2000);

async function paprikaId(c: CryptoId): Promise<string | null> {
  const hit = paprikaIds.get(c.id);
  if (hit !== undefined) return hit;
  const d = await getListed(`https://api.coinpaprika.com/v1/search?q=${encodeURIComponent(c.name)}&c=currencies&limit=10`, { timeoutMs: 8_000 });
  const rows: Array<{ id: string; symbol: string; name: string; rank: number }> = Array.isArray(d?.currencies) ? d.currencies : [];
  const same = rows.filter((r) => r.symbol?.toUpperCase() === c.symbol).sort((a, b) => (a.rank || 1e9) - (b.rank || 1e9));
  const id = (same.find((r) => r.name.toLowerCase() === c.name.toLowerCase()) ?? same[0])?.id ?? null;
  paprikaIds.set(c.id, id);
  return id;
}

let loreList: { at: number; rows: Array<Record<string, unknown>> } | null = null;

/** CoinLore's 300 largest assets, read at most every 5 minutes. */
async function loreTop(): Promise<Array<Record<string, unknown>>> {
  if (loreList && Date.now() - loreList.at < 5 * 60_000) return loreList.rows;
  const pages = await Promise.all([0, 100, 200].map((start) => getJson(`https://api.coinlore.net/api/tickers/?start=${start}&limit=100`, { timeoutMs: 8_000 })));
  const rows = pages.flatMap((p) => (Array.isArray(p?.data) ? p.data : []));
  loreList = { at: Date.now(), rows };
  return rows;
}

interface Extra { volume?: number | null; price?: number | null; supply?: number | null; fdv?: number | null; rank?: number | null; change24h?: number | null; metrics?: string[]; name?: string | null }

async function cryptoFigures(c: CryptoId) {
  const extras = new Map<string, Extra>();
  const { ok, missed } = await gather([
    {
      name: 'CoinGecko', url: `https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=${c.id}`,
      read: async () => {
        let row = (topList?.rows ?? []).find((r) => r.id === c.id);
        if (!row || !topList || Date.now() - topList.at > 5 * 60_000) {
          const d = await getListed(`https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=${encodeURIComponent(c.id)}`, { timeoutMs: 8_000 });
          row = Array.isArray(d) ? d[0] : undefined;
        }
        const value = num(row?.market_cap);
        if (!row || !value) return null;
        extras.set('CoinGecko', { volume: num(row.total_volume), price: num(row.current_price), supply: num(row.circulating_supply), fdv: num(row.fully_diluted_valuation), rank: row.market_cap_rank, change24h: row.price_change_percentage_24h, name: row.name });
        return { value, as_of: row.last_updated };
      },
    },
    {
      name: 'CoinPaprika', url: 'https://api.coinpaprika.com/v1/tickers/',
      read: async () => {
        const id = await paprikaId(c);
        if (!id) return null;
        const d = await getListed(`https://api.coinpaprika.com/v1/tickers/${encodeURIComponent(id)}`, { timeoutMs: 8_000 });
        const q = d?.quotes?.USD;
        const value = num(q?.market_cap);
        if (!value) return null;
        extras.set('CoinPaprika', { volume: num(q.volume_24h), price: num(q.price), supply: num(d.circulating_supply), rank: d.rank ?? null, change24h: q.percent_change_24h ?? null });
        return { value, as_of: d.last_updated ?? null };
      },
    },
    {
      name: 'CoinLore', url: 'https://api.coinlore.net/api/tickers/',
      read: async () => {
        const rows = await loreTop();
        const same = rows.filter((r) => String(r.symbol ?? '').toUpperCase() === c.symbol);
        const row = same.find((r) => String(r.name ?? '').toLowerCase() === c.name.toLowerCase()) ?? same[0];
        const value = row ? num(row.market_cap_usd) : null;
        if (!row || !value) return null;
        extras.set('CoinLore', { volume: num(row.volume24), price: num(row.price_usd), supply: num(row.csupply), rank: Number(row.rank) || null, change24h: Number(row.percent_change_24h) });
        return { value };
      },
    },
  ]);
  return { ok, missed, extras };
}

// ------------------------------------------------------------------ stocks

async function stockFigures(t: string) {
  const extras = new Map<string, Extra>();
  const enc = encodeURIComponent(t);
  const { ok, missed } = await gather([
    {
      name: 'Robinhood', url: `https://api.robinhood.com/fundamentals/${enc}/`,
      read: async () => {
        const d = await getListed(`https://api.robinhood.com/fundamentals/${enc}/`, { timeoutMs: 6_000, headers: BROWSER });
        const value = num(d?.market_cap);
        if (!value) return null;
        const m: string[] = [];
        if (num(d.pe_ratio)) m.push(`P/E ${Number(d.pe_ratio).toFixed(2)}`);
        if (num(d.dividend_yield)) m.push(`dividend yield ${Number(d.dividend_yield).toFixed(2)}%`);
        if (num(d.low_52_weeks) && num(d.high_52_weeks)) m.push(`52-week range ${Number(d.low_52_weeks)} to ${Number(d.high_52_weeks)} US dollars`);
        if (num(d.shares_outstanding)) m.push(`shares outstanding ${words(Number(d.shares_outstanding))}`);
        extras.set('Robinhood', { volume: num(d.volume), metrics: m });
        return { value };
      },
    },
    {
      name: 'Webull', url: 'https://quotes-gw.webullfintech.com/api/stock/tickerRealTime/getQuote',
      read: async () => {
        const s = await getListed(`https://quotes-gw.webullfintech.com/api/search/pc/tickers?keyword=${enc}&pageIndex=1&pageSize=5`, { timeoutMs: 6_000, headers: BROWSER });
        const id = (Array.isArray(s?.data) ? s.data : []).find((r: { symbol?: string; regionId?: number }) => String(r.symbol ?? '').toUpperCase() === t && r.regionId === 6)?.tickerId;
        if (!id) return null;
        const d = await getListed(`https://quotes-gw.webullfintech.com/api/stock/tickerRealTime/getQuote?tickerId=${id}&includeSecu=1&includeQuote=1&more=1`, { timeoutMs: 6_000, headers: BROWSER });
        const value = num(d?.marketValue);
        if (!value) return null;
        extras.set('Webull', { volume: num(d.volume), price: num(d.close), name: d.name ?? null });
        return { value, as_of: d.tradeTime ?? null };
      },
    },
    {
      name: 'Nasdaq', url: `https://api.nasdaq.com/api/quote/${enc}/summary?assetclass=stocks`,
      read: async () => {
        const d = await getListed(`https://api.nasdaq.com/api/quote/${enc}/summary?assetclass=stocks`, { timeoutMs: 6_000, headers: NASDAQ_HEADERS });
        const value = parseMoney(d?.data?.summaryData?.MarketCap?.value);
        return value ? { value } : null;
      },
    },
    {
      name: 'CNBC', url: `https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol?symbols=${enc}&requestMethod=itv&noform=1&partnerId=2&fund=1&exthrs=1&output=json`,
      read: async () => {
        const d = await getListed(`https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol?symbols=${enc}&requestMethod=itv&noform=1&partnerId=2&fund=1&exthrs=1&output=json`, { timeoutMs: 6_000, headers: BROWSER });
        const q = d?.FormattedQuoteResult?.FormattedQuote?.[0];
        if (!q || String(q.symbol ?? '').toUpperCase() !== t) return null;
        const value = parseMoney(q.mktcapView);
        if (!value) return null;
        const m: string[] = [];
        if (q.eps) m.push(`EPS (TTM) ${q.eps} US dollars`);
        if (q.revenuettm) m.push(`revenue (TTM) ${q.revenuettm} US dollars`);
        if (q.beta) m.push(`beta ${q.beta}`);
        extras.set('CNBC', { volume: parseMoney(q.volume), price: num(q.last), name: q.name ?? null, metrics: m });
        return { value, as_of: q.last_time ?? null };
      },
    },
    {
      name: 'TradingView (15 min delayed)', url: 'https://scanner.tradingview.com/america/scan',
      read: async () => {
        const d = await postJson('https://scanner.tradingview.com/america/scan', {
          filter: [{ left: 'name', operation: 'equal', right: t }], columns: ['name', 'market_cap_basic', 'exchange', 'currency', 'description'], range: [0, 5],
        }, { timeoutMs: 6_000, headers: BROWSER });
        const row = (Array.isArray(d?.data) ? d.data : []).find((r: { d: unknown[] }) => String(r.d[0]).toUpperCase() === t && r.d[3] === 'USD' && /^(NASDAQ|NYSE|AMEX|ARCA|BATS|CBOE)$/i.test(String(r.d[2])));
        const value = row ? num(row.d[1]) : null;
        if (!value) return null;
        extras.set('TradingView (15 min delayed)', { name: String(row.d[4] ?? '') || null });
        return { value };
      },
    },
  ]);
  return { ok, missed, extras };
}

// ------------------------------------------------------------------ whole crypto market

async function marketFigures() {
  const extras = new Map<string, Extra>();
  const { ok, missed } = await gather([
    {
      name: 'CoinGecko', url: 'https://api.coingecko.com/api/v3/global',
      read: async () => {
        const d = (await getJson('https://api.coingecko.com/api/v3/global', { timeoutMs: 8_000 }))?.data;
        const value = num(d?.total_market_cap?.usd);
        if (!value) return null;
        extras.set('CoinGecko', { volume: num(d.total_volume?.usd), metrics: [`Bitcoin dominance ${Number(d.market_cap_percentage?.btc ?? 0).toFixed(2)}% (CoinGecko)`, `${d.active_cryptocurrencies} assets tracked by CoinGecko`] });
        return { value, as_of: d.updated_at ? new Date(Number(d.updated_at) * 1000).toISOString() : null };
      },
    },
    {
      name: 'CoinPaprika', url: 'https://api.coinpaprika.com/v1/global',
      read: async () => {
        const d = await getJson('https://api.coinpaprika.com/v1/global', { timeoutMs: 8_000 });
        const value = num(d?.market_cap_usd);
        if (!value) return null;
        extras.set('CoinPaprika', { volume: num(d.volume_24h_usd) });
        return { value, as_of: d.last_updated ? new Date(Number(d.last_updated) * 1000).toISOString() : null };
      },
    },
    {
      name: 'CoinLore', url: 'https://api.coinlore.net/api/global/',
      read: async () => {
        const d = (await getJson('https://api.coinlore.net/api/global/', { timeoutMs: 8_000 }))?.[0];
        const value = num(d?.total_mcap);
        if (!value) return null;
        extras.set('CoinLore', { volume: num(d.total_volume) });
        return { value };
      },
    },
  ]);
  return { ok, missed, extras };
}

// ------------------------------------------------------------------ answer

export interface FinancialAnswer {
  answer: string; brief: string; asset: string; asset_type: 'crypto' | 'stock' | 'crypto market'; symbol: string | null;
  market_cap_usd: number; volume_24h_usd: number | null; price_usd: number | null; metrics: string; as_of: string;
  method: string; sources: SourceValue[]; dropped: SourceValue[]; missed: SourceMiss[]; source: string; read_at: string;
}

const cache = new TtlCache<FinancialAnswer>(60_000, 1000);

/** Company sources whose market cap is rounded to a few significant digits. */
const ROUNDED = new Set(['Nasdaq', 'CNBC']);

function medianOf(xs: Array<number | null | undefined>): number | null {
  const v = xs.filter((x): x is number => typeof x === 'number' && Number.isFinite(x) && x > 0).sort((a, b) => a - b);
  if (!v.length) return null;
  const mid = v.length >> 1;
  return v.length % 2 ? v[mid]! : (v[mid - 1]! + v[mid]!) / 2;
}

export async function financialData(raw: unknown): Promise<FinancialAnswer> {
  const text = String(raw ?? '').trim().replace(/\s+/g, ' ');
  if (!text) throw new LiveInputError('asset is required: a company, crypto asset or market');
  if (text.length > 120) throw new LiveInputError('the asset may be at most 120 characters');
  const key = text.toLowerCase();
  const hit = cache.get(key);
  if (hit) return hit;

  let kind: FinancialAnswer['asset_type'];
  let crypto: CryptoId | null = null;
  let ticker: string | null = null;
  let resolvedFrom: string | null = null;
  if (MARKET.test(text)) {
    kind = 'crypto market';
  } else {
    const stripped = text.replace(/^\$/, '');
    const pair = PAIR.exec(stripped);
    const bracketed = pair ? null : BRACKETED.exec(stripped);
    const name = bracketed ? bracketed[1]!.trim() : stripped;
    const companyWords = COMPANY_WORDS.test(name) || /^\$|^[A-Z]+\s*:/.test(text) || (bracketed !== null && stripped.slice(bracketed[1]!.length).includes(':'));
    if (pair) {
      // A US-dollar pair is a crypto asset, never a company.
      crypto = (await findTopCrypto(pair[1]!)) ?? (await searchCrypto(pair[1]!));
      if (!crypto) throw new LiveNotFoundError(`"${text}" reads as a US-dollar pair, but CoinGecko lists no crypto asset ${pair[1]!.toUpperCase()}`);
      resolvedFrom = `"${text}" read as ${crypto.name} (${crypto.symbol}) priced in US dollars`;
    } else if (!companyWords) {
      crypto = bracketed ? await bracketedCrypto(name, bracketed[2]!) : await findTopCrypto(stripped);
      const joined = crypto || bracketed ? null : JOINED_PAIR.exec(stripped);
      if (joined) {
        crypto = await findTopCrypto(joined[1]!);
        if (crypto) resolvedFrom = `"${text}" read as ${crypto.name} (${crypto.symbol}) priced in US dollars`;
      }
    }
    if (crypto) {
      kind = 'crypto';
    } else {
      try {
        const r = await resolveTicker(text);
        ticker = r.ticker;
        resolvedFrom = r.resolvedFrom;
        kind = 'stock';
      } catch (err) {
        if (!(err instanceof LiveNotFoundError) || companyWords) throw err;
        crypto = await searchCrypto(stripped);
        if (!crypto) throw new LiveNotFoundError(`"${text}" is neither a US-listed company (Nasdaq's and Yahoo Finance's symbol searches) nor a crypto asset (CoinGecko coin search)`);
        kind = 'crypto';
      }
    }
  }

  const { ok, missed, extras } = kind === 'crypto market' ? await marketFigures() : kind === 'crypto' ? await cryptoFigures(crypto!) : await stockFigures(ticker!);
  if (!ok.length) {
    const what = kind === 'crypto market' ? 'the crypto market' : kind === 'crypto' ? `${crypto!.name} (${crypto!.symbol})` : ticker!;
    if (kind === 'stock' && missed.filter((m) => m.error === 'no value for this request').length >= 3) throw new LiveNotFoundError(`no source reports a market cap for ${what}`);
    throw new LiveUpstreamError(`no source answered for ${what}: ${missed.map((m) => `${m.name}: ${m.error}`).join('; ')}`);
  }
  const guard = kind === 'crypto market' ? 0.10 : kind === 'crypto' ? 0.05 : 0.03;
  const { value: all, kept, dropped } = robustMedian(ok, guard);
  // Nasdaq and CNBC give a company's market cap to 3 or 4 significant digits ("4.971T"): they
  // check the others, but the figure is the median of the exact ones when at least two answered.
  const exact = kind === 'stock' ? kept.filter((s) => !ROUNDED.has(s.name)) : kept;
  const value = exact.length >= 2 ? medianOf(exact.map((s) => s.value))! : all;
  const cap = Math.round(value);
  const keptValues = kept.map((s) => s.value);
  const spread = keptValues.length > 1 ? (Math.max(...keptValues) - Math.min(...keptValues)) / value : 0;
  const ex = kept.map((s) => extras.get(s.name) ?? {});
  const allEx = [...extras.values()];
  let price = medianOf(ex.map((e) => e.price));
  let volume = medianOf(ex.map((e) => e.volume));
  const metrics: string[] = [];
  let label: string;
  let symbol: string | null = null;
  if (kind === 'stock') {
    // Volume for a company is shares traded today; in dollars at the last price.
    price = medianOf(allEx.map((e) => e.price));
    volume = volume !== null && price !== null ? Math.round(volume * price) : null;
    const name = allEx.map((e) => e.name).find((n) => n) ?? null;
    label = `${name ? `${name} ` : ''}(${ticker})`;
    symbol = ticker;
    if (price !== null) metrics.push(`share price ${Number(price.toPrecision(8))} US dollars`);
    for (const e of allEx) for (const m of e.metrics ?? []) if (!metrics.some((x) => x.split(' ')[0] === m.split(' ')[0])) metrics.push(m);
  } else if (kind === 'crypto') {
    const g = extras.get('CoinGecko');
    label = `${g?.name ?? crypto!.name} (${crypto!.symbol})`;
    symbol = crypto!.symbol;
    if (price !== null) metrics.push(`price ${Number(price.toPrecision(8))} US dollars`);
    const change = g?.change24h ?? extras.get('CoinPaprika')?.change24h;
    if (typeof change === 'number' && Number.isFinite(change)) metrics.push(`24h change ${change >= 0 ? '+' : ''}${change.toFixed(2)}%`);
    const supply = medianOf(ex.map((e) => e.supply));
    if (supply !== null) metrics.push(`circulating supply ${Math.round(supply).toLocaleString('en-US')} ${crypto!.symbol}`);
    const rank = g?.rank ?? crypto!.rank;
    if (rank) metrics.push(`market cap rank ${rank}`);
    if (g?.fdv) metrics.push(`fully diluted valuation ${Math.round(g.fdv).toLocaleString('en-US')} US dollars`);
  } else {
    label = 'the total crypto market';
    for (const e of allEx) metrics.push(...(e.metrics ?? []));
  }
  const vol = volume === null ? null : Math.round(volume);
  const asOf = kept.map((s) => s.as_of).filter((a): a is string => !!a).sort().pop() ?? new Date().toISOString();
  const out: FinancialAnswer = {
    answer: `The market capitalisation of ${label} is ${cap.toLocaleString('en-US')} US dollars (about ${words(cap)}): the median of ${exact.length >= 2 && exact.length < kept.length
      ? `${exact.length} sources read live (${exact.map((s) => `${s.name} ${Math.round(s.value).toLocaleString('en-US')}`).join(', ')}), which ${kept.filter((s) => ROUNDED.has(s.name)).map((s) => `${s.name} (${words(s.value)})`).join(' and ')} confirm${kept.filter((s) => ROUNDED.has(s.name)).length === 1 ? 's' : ''}`
      : `${kept.length} source${kept.length === 1 ? '' : 's'} read live (${kept.map((s) => `${s.name} ${words(s.value)}`).join(', ')})`}.`
      + (dropped.length ? ` Left out as more than ${guard * 100}% from the others: ${dropped.map((s) => `${s.name} ${words(s.value)}`).join(', ')}.` : '')
      + (spread > guard ? ` The sources differ by ${(spread * 100).toFixed(1)}%, more than the ${guard * 100}% a median absorbs, so treat this figure as approximate${kind === 'stock' ? ' (funds and multi-class companies are counted differently by each source)' : ''}.` : '')
      + (vol !== null ? ` ${kind === 'stock' ? "Today's trading volume" : '24-hour trading volume'}: ${vol.toLocaleString('en-US')} US dollars (about ${words(vol)}).` : '')
      + (metrics.length ? ` Also: ${metrics.join('; ')}.` : '')
      + (resolvedFrom ? ` (${resolvedFrom}.)` : ''),
    brief: `${symbol ?? 'Crypto market'} market cap $${words(cap)}`,
    asset: label,
    asset_type: kind,
    symbol,
    market_cap_usd: cap,
    volume_24h_usd: vol,
    price_usd: price === null ? null : Number(price.toPrecision(8)),
    metrics: metrics.join('; '),
    as_of: asOf,
    method: `median market cap of ${exact.length >= 2 ? exact.length : kept.length} sources (outliers beyond ${guard * 100}% dropped${exact.length >= 2 && exact.length < kept.length ? '; rounded figures used as a check only' : ''})`,
    sources: kept.map((s) => ({ ...s, value: Math.round(s.value) })),
    dropped: dropped.map((s) => ({ ...s, value: Math.round(s.value) })),
    missed,
    source: kept.map((s) => s.name).join('; '),
    read_at: new Date().toISOString(),
  };
  cache.set(key, out);
  return out;
}
