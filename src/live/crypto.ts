/**
 * CRYPTO_PRICE_USD: the current price of a crypto asset in US dollars.
 *
 * The price is the median of the last trade on US-dollar markets read live
 * from Coinbase, Kraken, Bitstamp, Gemini and Binance.US, plus CoinGecko's
 * aggregate price. Only USD books are used: USDT books trade at a small
 * premium or discount to the dollar. A venue more than 2% from the first-pass
 * median is dropped (a thin book, such as Gemini's BNB market), then the
 * median is taken again.
 */
import { LiveInputError, LiveNotFoundError, LiveUpstreamError, TtlCache, gather, getJson, robustMedian, sig, type SourceMiss, type SourceValue } from './common.js';

/** CoinGecko ids for the symbols people ask about most. */
export const GECKO: Record<string, string> = {
  BTC: 'bitcoin', ETH: 'ethereum', SOL: 'solana', BNB: 'binancecoin', XRP: 'ripple', ADA: 'cardano', DOGE: 'dogecoin',
  TRX: 'tron', DOT: 'polkadot', POL: 'polygon-ecosystem-token', MATIC: 'matic-network', LTC: 'litecoin', AVAX: 'avalanche-2',
  LINK: 'chainlink', ATOM: 'cosmos', XLM: 'stellar', BCH: 'bitcoin-cash', UNI: 'uniswap', TON: 'the-open-network',
  SHIB: 'shiba-inu', NEAR: 'near', APT: 'aptos', ARB: 'arbitrum', OP: 'optimism', SUI: 'sui', USDT: 'tether',
  USDC: 'usd-coin', DAI: 'dai', PEPE: 'pepe', HBAR: 'hedera-hashgraph', ETC: 'ethereum-classic', FIL: 'filecoin',
  ICP: 'internet-computer', XMR: 'monero', AAVE: 'aave', MKR: 'maker', HYPE: 'hyperliquid', TAO: 'bittensor',
  WBTC: 'wrapped-bitcoin', STETH: 'staked-ether', SEI: 'sei-network', INJ: 'injective-protocol', TIA: 'celestia',
  RENDER: 'render-token', FET: 'fetch-ai', ALGO: 'algorand', VET: 'vechain', CRO: 'crypto-com-chain', KAS: 'kaspa',
  // The own coins of the chains the gas miner prices a transfer on (checked against CoinGecko 2026-12-22).
  MNT: 'mantle', CELO: 'celo', S: 'sonic-3', MON: 'monad', XDAI: 'xdai',
};

export const NAMES: Record<string, string> = {
  BITCOIN: 'BTC', ETHEREUM: 'ETH', ETHER: 'ETH', SOLANA: 'SOL', RIPPLE: 'XRP', CARDANO: 'ADA', DOGECOIN: 'DOGE',
  LITECOIN: 'LTC', POLKADOT: 'DOT', CHAINLINK: 'LINK', AVALANCHE: 'AVAX', TRON: 'TRX', STELLAR: 'XLM', XBT: 'BTC',
};

/** "BTC", "btc", "BTC-USD", "BTC/USD", "BTCUSD", "Bitcoin" → "BTC". */
export function parseSymbol(raw: string): string {
  let s = String(raw ?? '').trim().toUpperCase();
  if (!s) throw new LiveInputError('symbol is required, e.g. BTC');
  s = s.replace(/\s+/g, '');
  s = s.replace(/[-/_:](USD|USDT|USDC)$/, '').replace(/^(USD|USDT)[-/_:]/, '');
  // "BTCUSD" → BTC, but a stablecoin whose own ticker ends in USD (PYUSD, FDUSD) is left whole.
  if (/^[A-Z0-9]{2,10}USD$/.test(s) && (GECKO[s.slice(0, -3)] || NAMES[s.slice(0, -3)])) s = s.slice(0, -3);
  s = NAMES[s] ?? s;
  if (!/^[A-Z0-9]{1,12}$/.test(s)) throw new LiveInputError(`"${String(raw).slice(0, 24)}" is not an asset symbol: use a ticker such as BTC or ETH`);
  return s;
}

const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** A 404/400 from a venue means it does not list the market: a miss, not an outage. */
async function venue(url: string): Promise<any | null> {
  try {
    return await getJson(url, { timeoutMs: 6_000 });
  } catch (err) {
    const status = (err as { status?: number }).status;
    if (status === 404 || status === 400) return null;
    throw err;
  }
}

function readers(sym: string) {
  const lower = sym.toLowerCase();
  const krakenSym = sym === 'BTC' ? 'XBT' : sym;
  const list: Array<{ name: string; url?: string; read: () => Promise<{ value: number; as_of?: string | null } | null> }> = [
    {
      name: 'Coinbase', url: `https://api.coinbase.com/v2/prices/${sym}-USD/spot`,
      read: async () => { const d = await venue(`https://api.coinbase.com/v2/prices/${sym}-USD/spot`); const v = num(d?.data?.amount); return v ? { value: v } : null; },
    },
    {
      name: 'Kraken', url: `https://api.kraken.com/0/public/Ticker?pair=${krakenSym}USD`,
      read: async () => {
        const d = await venue(`https://api.kraken.com/0/public/Ticker?pair=${krakenSym}USD`);
        if (!d || (Array.isArray(d.error) && d.error.length)) return null;
        const first = d.result ? (Object.values(d.result)[0] as any) : null;
        const v = num(first?.c?.[0]);
        return v ? { value: v } : null;
      },
    },
    {
      name: 'Bitstamp', url: `https://www.bitstamp.net/api/v2/ticker/${lower}usd/`,
      read: async () => { const d = await venue(`https://www.bitstamp.net/api/v2/ticker/${lower}usd/`); const v = num(d?.last); return v ? { value: v } : null; },
    },
    {
      name: 'Gemini', url: `https://api.gemini.com/v1/pubticker/${lower}usd`,
      read: async () => { const d = await venue(`https://api.gemini.com/v1/pubticker/${lower}usd`); const v = num(d?.last); return v ? { value: v } : null; },
    },
    {
      name: 'Binance.US', url: `https://api.binance.us/api/v3/ticker/price?symbol=${sym}USD`,
      read: async () => { const d = await venue(`https://api.binance.us/api/v3/ticker/price?symbol=${sym}USD`); const v = num(d?.price); return v ? { value: v } : null; },
    },
  ];
  const id = GECKO[sym];
  if (id) {
    list.push({
      name: 'CoinGecko', url: `https://api.coingecko.com/api/v3/simple/price?ids=${id}&vs_currencies=usd`,
      read: async () => { const d = await venue(`https://api.coingecko.com/api/v3/simple/price?ids=${id}&vs_currencies=usd`); const v = num(d?.[id]?.usd); return v ? { value: v } : null; },
    });
  }
  return list;
}

export interface CryptoAnswer {
  answer: string; brief: string; symbol: string; price_usd: number; method: string;
  sources: SourceValue[]; dropped: SourceValue[]; missed: SourceMiss[]; source: string; read_at: string;
}

const cache = new TtlCache<CryptoAnswer>(15_000, 500);

export async function cryptoPrice(raw: string): Promise<CryptoAnswer> {
  const sym = parseSymbol(raw);
  const hit = cache.get(sym);
  if (hit) return hit;
  const { ok, missed } = await gather(readers(sym));
  if (!ok.length) {
    if (missed.filter((m) => m.error === 'no value for this request').length >= 2) throw new LiveNotFoundError(`${sym} has no US-dollar market on Coinbase, Kraken, Bitstamp, Gemini or Binance.US${GECKO[sym] ? ' and no CoinGecko price' : ''}`);
    throw new LiveUpstreamError(`no market answered for ${sym}: ${missed.map((m) => `${m.name}: ${m.error}`).join('; ')}`);
  }
  const { value, kept, dropped } = robustMedian(ok, 0.02);
  const price = sig(value, 8);
  const out: CryptoAnswer = {
    answer: `${sym} is trading at ${price} US dollars: the median of ${kept.length} US-dollar market${kept.length === 1 ? '' : 's'} read live (${kept.map((s) => `${s.name} ${sig(s.value, 8)}`).join(', ')}).${dropped.length ? ` Left out as more than 2% from the others: ${dropped.map((s) => `${s.name} ${sig(s.value, 8)}`).join(', ')}.` : ''}`,
    brief: `${sym} $${price}`,
    symbol: sym,
    price_usd: price,
    method: `median of ${kept.length} USD markets (outliers beyond 2% dropped)`,
    sources: kept.map((s) => ({ ...s, value: sig(s.value, 10) })),
    dropped,
    missed,
    source: kept.map((s) => s.name).join('; '),
    read_at: new Date().toISOString(),
  };
  cache.set(sym, out);
  return out;
}
