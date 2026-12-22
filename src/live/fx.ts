/**
 * FX_NOW_EUR / FX_NOW_SEK / FX_NOW_CAD (and any other currency the sources
 * quote): how many units of a currency one US dollar buys, mid-market.
 *
 * The rate is the median of up to six independent sources, each read live:
 *   - ExchangeRate-API's open endpoint (open.er-api.com, daily)
 *   - Frankfurter (the ECB's daily reference rates)
 *   - the fawazahmed0 currency-api (daily, jsDelivr with a Cloudflare mirror)
 *   - Coinbase's exchange-rate table (updated through the day)
 *   - FloatRates (updated through the day)
 *   - Kraken's spot FX books (EUR, GBP, AUD, CAD, JPY, CHF only)
 * A source more than 1% from the first-pass median is dropped (a stale or
 * broken table, or a thin book), then the median is taken again. The answer lists each
 * source's own value and date so the median can be checked by hand.
 */
import { LiveInputError, LiveUpstreamError, TtlCache, gather, getJson, robustMedian, sig, type SourceMiss, type SourceValue } from './common.js';

/** Whole USD tables are cached briefly so a burst of questions reads each source once. */
const tables = new TtlCache<any>(60_000, 20);

async function table(key: string, urls: string[]): Promise<any> {
  const hit = tables.get(key);
  if (hit) return hit;
  let last: unknown;
  for (const url of urls) {
    try {
      const body = await getJson(url, { timeoutMs: 7_000 });
      tables.set(key, body);
      return body;
    } catch (err) {
      last = err;
    }
  }
  throw last instanceof Error ? last : new Error(String(last));
}

const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** Kraken spot FX pairs: the pair name and whether its price is USD per unit (inverted to units per USD). */
const KRAKEN: Record<string, { pair: string; invert: boolean }> = {
  EUR: { pair: 'EURUSD', invert: true },
  GBP: { pair: 'GBPUSD', invert: true },
  AUD: { pair: 'AUDUSD', invert: true },
  CAD: { pair: 'USDCAD', invert: false },
  JPY: { pair: 'USDJPY', invert: false },
  CHF: { pair: 'USDCHF', invert: false },
};

function readers(code: string) {
  const lower = code.toLowerCase();
  const list: Array<{ name: string; url?: string; read: () => Promise<{ value: number; as_of?: string | null } | null> }> = [
    {
      name: 'ExchangeRate-API (open.er-api.com)',
      url: 'https://open.er-api.com/v6/latest/USD',
      read: async () => {
        const d = await table('erapi', ['https://open.er-api.com/v6/latest/USD']);
        const v = num(d?.rates?.[code]);
        return v ? { value: v, as_of: d?.time_last_update_utc ?? null } : null;
      },
    },
    {
      name: 'Frankfurter (ECB reference rates)',
      url: 'https://api.frankfurter.dev/v1/latest?base=USD',
      read: async () => {
        const d = await table('frankfurter', ['https://api.frankfurter.dev/v1/latest?base=USD']);
        const v = num(d?.rates?.[code]);
        return v ? { value: v, as_of: d?.date ?? null } : null;
      },
    },
    {
      name: 'fawazahmed0 currency-api',
      url: 'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.min.json',
      read: async () => {
        const d = await table('fawaz', [
          'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.min.json',
          'https://latest.currency-api.pages.dev/v1/currencies/usd.min.json',
        ]);
        const v = num(d?.usd?.[lower]);
        return v ? { value: v, as_of: d?.date ?? null } : null;
      },
    },
    {
      name: 'Coinbase exchange rates',
      url: 'https://api.coinbase.com/v2/exchange-rates?currency=USD',
      read: async () => {
        const d = await table('coinbase', ['https://api.coinbase.com/v2/exchange-rates?currency=USD']);
        const v = num(d?.data?.rates?.[code]);
        return v ? { value: v, as_of: null } : null;
      },
    },
    {
      name: 'FloatRates',
      url: 'https://www.floatrates.com/daily/usd.json',
      read: async () => {
        const d = await table('floatrates', ['https://www.floatrates.com/daily/usd.json']);
        const v = num(d?.[lower]?.rate);
        return v ? { value: v, as_of: d?.[lower]?.date ?? null } : null;
      },
    },
  ];
  const k = KRAKEN[code];
  if (k) {
    list.push({
      name: 'Kraken spot FX',
      url: `https://api.kraken.com/0/public/Ticker?pair=${k.pair}`,
      read: async () => {
        const d = await table(`kraken-${k.pair}`, [`https://api.kraken.com/0/public/Ticker?pair=${k.pair}`]);
        const first = d?.result ? Object.values(d.result)[0] as any : null;
        const last = num(first?.c?.[0]);
        if (!last) return null;
        return { value: k.invert ? 1 / last : last, as_of: null };
      },
    });
  }
  return list;
}

/** Currency names people write instead of codes ("US dollars", "euro", "yen"), singular, lower case. */
const CURRENCY_NAMES: Record<string, string> = {
  'us dollar': 'USD', 'u.s. dollar': 'USD', 'united states dollar': 'USD', 'american dollar': 'USD', dollar: 'USD', buck: 'USD',
  euro: 'EUR', 'british pound': 'GBP', 'pound sterling': 'GBP', pound: 'GBP', sterling: 'GBP', 'japanese yen': 'JPY', yen: 'JPY',
  'swiss franc': 'CHF', franc: 'CHF', 'canadian dollar': 'CAD', 'australian dollar': 'AUD', 'new zealand dollar': 'NZD',
  'swedish krona': 'SEK', 'swedish kronor': 'SEK', krona: 'SEK', kronor: 'SEK', 'norwegian krone': 'NOK', 'danish krone': 'DKK',
  'chinese yuan': 'CNY', yuan: 'CNY', renminbi: 'CNY', rmb: 'CNY', 'indian rupee': 'INR', rupee: 'INR', 'mexican peso': 'MXN',
  'brazilian real': 'BRL', real: 'BRL', 'south african rand': 'ZAR', rand: 'ZAR', 'turkish lira': 'TRY', lira: 'TRY',
  'south korean won': 'KRW', 'korean won': 'KRW', won: 'KRW', 'singapore dollar': 'SGD', 'hong kong dollar': 'HKD',
  'nigerian naira': 'NGN', naira: 'NGN', 'russian ruble': 'RUB', ruble: 'RUB', rouble: 'RUB', 'polish zloty': 'PLN', zloty: 'PLN',
};

/** "EUR", "eur", "USD/EUR", "USDEUR", "EUR/USD" (read as the non-USD side), "euros", "US dollars" → a code. */
export function parseCurrency(raw: string): string {
  const words = String(raw ?? '').toLowerCase().replace(/[^a-z. ]/g, ' ').replace(/\s+/g, ' ').trim();
  const singular = words.split(' ').map((w) => (w.length > 3 ? w.replace(/s$/, '') : w)).join(' ');
  for (const w of [words, singular]) {
    if (w.length > 3 && Object.hasOwn(CURRENCY_NAMES, w)) return CURRENCY_NAMES[w]!;
  }
  const s = String(raw ?? '').toUpperCase().replace(/[^A-Z]/g, '');
  if (!s) throw new LiveInputError('currency is required: a three-letter code such as EUR');
  let code = s;
  if (s.length === 6) code = s.startsWith('USD') ? s.slice(3) : s.endsWith('USD') ? s.slice(0, 3) : s;
  if (!/^[A-Z]{3}$/.test(code)) throw new LiveInputError(`"${String(raw).slice(0, 20)}" is not a currency code: use three letters such as EUR, SEK or CAD`);
  return code;
}

export interface FxAnswer {
  answer: string;
  brief: string;
  base: 'USD';
  currency: string;
  rate: number;
  inverse: number;
  unit: string;
  method: string;
  sources: SourceValue[];
  dropped: SourceValue[];
  missed: SourceMiss[];
  source: string;
  read_at: string;
}

export async function fxRate(raw: string): Promise<FxAnswer> {
  const code = parseCurrency(raw);
  if (code === 'USD') {
    return {
      answer: 'One US dollar buys exactly 1 US dollar.', brief: 'USD/USD 1', base: 'USD', currency: 'USD', rate: 1, inverse: 1,
      unit: 'USD per USD', method: 'identity', sources: [], dropped: [], missed: [], source: 'identity', read_at: new Date().toISOString(),
    };
  }
  const { ok, missed } = await gather(readers(code));
  if (!ok.length) {
    // Two or more sources answered without this code: it is not a currency they quote.
    if (missed.filter((m) => m.error === 'no value for this request').length >= 2) throw new LiveInputError(`${code} is not quoted by any of the sources that answered (ExchangeRate-API, ECB, currency-api, Coinbase, FloatRates): check the code`);
    throw new LiveUpstreamError(`no FX source answered for ${code}: ${missed.map((m) => `${m.name}: ${m.error}`).join('; ')}`);
  }
  // Sources agree within a few tenths of a percent; one more than 1% away is stale or a thin book.
  const { value, kept, dropped } = robustMedian(ok, 0.01);
  const rate = sig(value, 6);
  const inverse = sig(1 / value, 6);
  const list = kept.map((s) => `${s.name} ${sig(s.value, 6)}`).join(', ');
  return {
    answer: `One US dollar buys ${rate} ${code} (USD/${code} mid-market rate ${rate}; 1 ${code} = ${inverse} USD). This is the median of ${kept.length} independent source${kept.length === 1 ? '' : 's'} read live: ${list}.${dropped.length ? ` Left out as more than 1% from the others: ${dropped.map((s) => `${s.name} ${sig(s.value, 6)}`).join(', ')}.` : ''}`,
    brief: `USD/${code} ${rate}`,
    base: 'USD',
    currency: code,
    rate,
    inverse,
    unit: `${code} per USD`,
    method: `median of ${kept.length} live sources (outliers beyond 1% dropped)`,
    sources: kept.map((s) => ({ ...s, value: sig(s.value, 8) })),
    dropped,
    missed,
    source: kept.map((s) => s.name).join('; '),
    read_at: new Date().toISOString(),
  };
}

/** "100", "1,000.50", "100 USD", "$100" → the number; nothing → 1. */
export function parseAmount(raw: unknown): number {
  const text = String(raw ?? '').trim();
  if (!text) return 1;
  const digits = text.replace(/[,\s]/g, '').replace(/^[^0-9.+-]+|[^0-9.]+$/g, '');
  const n = /[0-9]/.test(digits) ? Number(digits) : NaN;
  if (!Number.isFinite(n) || n < 0) throw new LiveInputError(`"${text.slice(0, 30)}" is not an amount: give a number such as 100`);
  if (n > 1e15) throw new LiveInputError('the amount may be at most 10^15');
  return n;
}

export interface ConvertAnswer {
  answer: string; brief: string; from_currency: string; to_currency: string; amount: number; rate: number; inverse_rate: number;
  converted_amount: number; method: string; legs: Array<{ currency: string; usd_rate: number; sources: SourceValue[] }>; source: string; read_at: string;
}

/**
 * CURRENCY_EXCHANGE_CONVERT: an amount in one currency, in another, mid-market, now. Each currency's
 * rate against the US dollar is the FX miner's median of live sources; a cross rate (EUR to JPY) is
 * the ratio of the two.
 */
export async function fxConvert(rawFrom: string, rawTo: string, rawAmount: unknown): Promise<ConvertAnswer> {
  const from = parseCurrency(rawFrom);
  const to = parseCurrency(rawTo);
  const amount = parseAmount(rawAmount);
  const [a, b] = await Promise.all([fxRate(from), fxRate(to)]);
  const rate = sig(b.rate / a.rate, 6);
  const converted = sig(amount * (b.rate / a.rate), 10);
  const legs = [a, b].filter((x) => x.currency !== 'USD').map((x) => ({ currency: x.currency, usd_rate: x.rate, sources: x.sources }));
  const how = from === to ? 'the same currency' : from === 'USD' || to === 'USD'
    ? `the USD/${from === 'USD' ? to : from} mid-market rate ${from === 'USD' ? b.rate : a.rate}, the median of ${(from === 'USD' ? b : a).sources.length} sources read live (${(from === 'USD' ? b : a).source})`
    : `the cross rate of USD/${to} ${b.rate} over USD/${from} ${a.rate}, each the median of sources read live`;
  return {
    answer: `${amount} ${from} is ${converted} ${to} at ${rate} ${to} per ${from} (${how}).`,
    brief: `${amount} ${from} = ${converted} ${to}`,
    from_currency: from,
    to_currency: to,
    amount,
    rate,
    inverse_rate: sig(a.rate / b.rate, 6),
    converted_amount: converted,
    method: from === 'USD' || to === 'USD' ? 'amount x the median USD rate of live sources' : 'amount x cross rate of two median USD rates',
    legs,
    source: [...new Set([...a.source.split('; '), ...b.source.split('; ')].filter((x) => x && x !== 'identity'))].join('; '),
    read_at: new Date().toISOString(),
  };
}

