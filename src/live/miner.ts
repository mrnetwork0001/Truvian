/**
 * Truvian live-data miners: one process, one path prefix per Telegraph miner
 * registration (each registration has its own YAML and serves one intent):
 *
 *   GET|POST /fx/rate?currency=EUR                  FX_NOW_EUR, FX_NOW_SEK, FX_NOW_CAD (one registration each)
 *   GET|POST /convert/currency?from_currency=USD&to_currency=EUR&amount=100   CURRENCY_EXCHANGE_CONVERT
 *   GET|POST /crypto/price?symbol=BTC               CRYPTO_PRICE_USD
 *   GET|POST /temperature/now?location=London       WEATHER_CHECK_TEMPERATURE
 *   GET|POST /forecast/window?location=Lisbon&window_hours=24   WEATHER_FORECAST_GENERAL
 *   GET|POST /ipgeo/locate?ip=8.8.8.8               IP_GEOLOCATION_GENERAL
 *   GET|POST /beacon/validator?validator_index=1    VALIDATOR_PERFORMANCE_VERIFY_GENERAL
 *   GET|POST /onchain/metric?chain=ethereum&address=0x…&block=N&metric=balance   ONCHAIN_METRIC_VERIFY_GENERAL
 *   GET|POST /vuln/triage?cve_id=CVE-2021-44228     VULNERABILITY_TRIAGE_GENERAL
 *   GET|POST /stock/price?ticker=AAPL               STOCK_PRICE_US_EQUITY
 *   GET|POST /gas/price?chain=ethereum              GAS_PRICE_GENERAL
 *   GET|POST /holders/count?token=USDT&chain=ethereum   TOKEN_HOLDER_COUNT_GENERAL
 *   GET|POST /financial/data?asset=Apple            FINANCIAL_DATA_GENERAL
 *   GET|POST /intel/asx/price?ticker=BHP             STOCK_PRICE_ASX_EQUITY
 *   GET|POST /intel/asx/index?code=XJO               S&P/ASX 200 level (direct)
 *   GET|POST /intel/asx/reaction?ticker=WOW&date=2026-12-14&windows=1,5,20   share-price reaction (direct)
 *   GET|POST /intel/asx/announcements?company=Woolworths&from=2026-12-01&to=2026-12-31&topic=cyber   ASX announcements (direct)
 *   GET|POST /intel/threat/indicator?indicator=1.2.3.4   THREAT_INTELLIGENCE_INDICATOR
 *   GET|POST /intel/url/verdict?url=https://example.com/   URL_SCAN_VERDICT
 *   GET|POST /intel/deps/{lookup,vendor,shared,changes}   third-party dependencies seen on public sites (direct)
 *   GET|POST /intel/io/{industry,impact,scenarios}        ABS input-output consequences between industries (direct)
 *   GET|POST /intel/io/{situation,chain,paths,spillover}  dependency chains in both directions, from a person's own words (direct)
 *   GET|POST /intel/soci/{sectors,classify}               SOCI Act and Cyber Security Act obligations (direct)
 *   The same three sets also answer at /intel/url/deps/*, /intel/asx/io/* and /intel/asx/soci/*, where
 *   miners 7068 and 7052 declare them as endpoints so the node can call them.
 *   GET|POST /intel/news/search?query=...                 NEWS_SEARCH_GENERAL
 *   GET|POST /intel/headlines/list?topic=Australia        NEWS_HEADLINES_GENERAL
 *   GET|POST /intel/grid/price?node_or_zone=TH_NP15_GEN-APND&interval_start=2026-12-22T19:00:00Z   GRID_POWER_PRICE_GENERAL
 *   GET      /intel/yaml/<name>-<sha12>.yaml         the YAML descriptors of the /intel miners
 *   GET      /<prefix>/health, /health
 *
 * Every response leads with `answer`. 400 for an unusable input, 404 for
 * something the sources do not hold, 502 when the sources could not be read.
 * nginx serves each prefix at https://truth.truvian.xyz/<prefix>/; everything under /intel/
 * (the Cascade-era miners) goes through one nginx location, and this app serves
 * their YAML descriptors itself from telegraph/served/ (immutable, hash-named copies).
 *
 *   npx tsx src/live/miner.ts   (port LIVE_MINER_PORT, default 8815)
 */
import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import { CveInputError, CveNotFoundError } from '../cve/lookup.js';
import { WeatherInputError, WeatherNotFoundError, WeatherUpstreamError } from '../weather/verify.js';
import { validator } from './beacon.js';
import { asxAnnouncements } from '../filings/asx.js';
import { asxIndex, asxPrice, asxReaction } from './asx.js';
import { gridPrice } from './grid.js';
import { depsChanges, depsLookup, depsShared, depsVendor, runSweep } from './deps.js';
import { ioImpact, ioIndustryQuery, ioScenarios } from './io.js';
import { ioChain, ioPaths, ioSituation, ioSpillover } from './chains.js';
import { newsHeadlines, newsSearch } from './news.js';
import { sociClassify, sociSectors } from './soci.js';
import { threatIndicator } from './threat.js';
import { urlScanVerdict, warmUrlScanFeeds } from './urlscan.js';
import { LiveInputError, LiveNotFoundError, LiveUpstreamError } from './common.js';
import { cryptoPrice } from './crypto.js';
import { financialData } from './financial.js';
import { fxConvert, fxRate } from './fx.js';
import { gasPrice } from './gas.js';
import { holderCount } from './holders.js';
import { locateIp } from './ipgeo.js';
import { onchainMetric } from './onchain.js';
import { stockPrice } from './stock.js';
import { triage } from './vuln.js';
import { forecastWindow, temperatureNow } from './weather.js';
import { addressRisk, destinationVerify, fundsTrace, pegVerify, poisonCheck, signingRisk, simulateTx, tokenSecurity } from './wallet.js';

type Reply = { status: (n: number) => { send: (b: unknown) => unknown } };
type Input = Record<string, unknown>;
const str = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v));
const first = (input: Input, ...keys: string[]) => {
  for (const k of keys) {
    const v = str(input[k]).trim();
    if (v) return v;
  }
  return '';
};

function fail(reply: Reply, err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  if (err instanceof LiveInputError || err instanceof WeatherInputError || err instanceof CveInputError) {
    return reply.status(400).send({ answer: `Not answered: ${message}.`, error: 'INVALID_INPUT', message });
  }
  if (err instanceof LiveNotFoundError || err instanceof WeatherNotFoundError || err instanceof CveNotFoundError) {
    return reply.status(404).send({ answer: `Not found: ${message}`, error: 'NOT_FOUND', message });
  }
  const upstream = err instanceof LiveUpstreamError || err instanceof WeatherUpstreamError;
  return reply.status(502).send({ answer: `Not answered: the sources could not be read (${message}). This is not a finding about the request.`, error: 'UPSTREAM_UNAVAILABLE', message: upstream ? message : `internal: ${message}` });
}

interface Route { prefix: string; path: string; intents: string[]; sources: string[]; handle: (input: Input) => Promise<unknown> }

const ROUTES: Route[] = [
  {
    prefix: 'fx', path: 'rate', intents: ['FX_NOW_EUR', 'FX_NOW_SEK', 'FX_NOW_CAD'],
    sources: ['ExchangeRate-API (open.er-api.com)', 'Frankfurter (ECB)', 'fawazahmed0 currency-api', 'Coinbase exchange rates', 'FloatRates', 'Kraken spot FX'],
    handle: (i) => fxRate(first(i, 'currency', 'code', 'quote', 'symbol', 'to', 'pair')),
  },
  {
    prefix: 'convert', path: 'currency', intents: ['CURRENCY_EXCHANGE_CONVERT'],
    sources: ['ExchangeRate-API (open.er-api.com)', 'Frankfurter (ECB)', 'fawazahmed0 currency-api', 'Coinbase exchange rates', 'FloatRates', 'Kraken spot FX'],
    handle: (i) => fxConvert(first(i, 'from_currency', 'from', 'base', 'source_currency'), first(i, 'to_currency', 'to', 'target', 'quote', 'target_currency'), first(i, 'amount', 'value', 'quantity')),
  },
  {
    prefix: 'crypto', path: 'price', intents: ['CRYPTO_PRICE_USD'],
    sources: ['Coinbase', 'Kraken', 'Bitstamp', 'Gemini', 'Binance.US', 'CoinGecko'],
    handle: (i) => cryptoPrice(first(i, 'symbol', 'asset', 'coin', 'ticker', 'token')),
  },
  {
    prefix: 'temperature', path: 'now', intents: ['WEATHER_CHECK_TEMPERATURE'],
    sources: ['Open-Meteo geocoding', 'Open-Meteo current conditions', 'MET Norway locationforecast', 'wttr.in'],
    handle: (i) => temperatureNow(first(i, 'location', 'city', 'place', 'q', 'query')),
  },
  {
    prefix: 'forecast', path: 'window', intents: ['WEATHER_FORECAST_GENERAL'],
    sources: ['Open-Meteo geocoding', 'Open-Meteo hourly forecast'],
    handle: (i) => forecastWindow(first(i, 'location', 'city', 'place', 'q', 'query'), first(i, 'window_hours', 'hours', 'window')),
  },
  {
    prefix: 'ipgeo', path: 'locate', intents: ['IP_GEOLOCATION_GENERAL'],
    sources: ['ipinfo.io', 'ipwho.is', 'ip-api.com', 'FreeIPAPI', 'ipapi.co', 'GeoJS'],
    handle: (i) => locateIp(first(i, 'ip', 'address', 'ip_address', 'query')),
  },
  {
    prefix: 'beacon', path: 'validator', intents: ['VALIDATOR_PERFORMANCE_VERIFY_GENERAL'],
    sources: ['PublicNode beacon API', 'ChainSafe Lodestar beacon API (fallback)'],
    handle: (i) => validator(first(i, 'validator_index', 'index', 'validator', 'pubkey')),
  },
  {
    prefix: 'onchain', path: 'metric', intents: ['ONCHAIN_METRIC_VERIFY_GENERAL'],
    sources: ['two independent archive nodes per chain, which must agree exactly'],
    handle: (i) => onchainMetric({ chain: first(i, 'chain') || 'ethereum', address: first(i, 'address', 'wallet'), block: first(i, 'block', 'block_number', 'blockno'), metric: first(i, 'metric') || 'balance' }),
  },
  {
    prefix: 'vuln', path: 'triage', intents: ['VULNERABILITY_TRIAGE_GENERAL'],
    sources: ['NIST NVD API 2.0', 'CVE.org record API', 'CISA Known Exploited Vulnerabilities', 'FIRST EPSS'],
    handle: (i) => triage(first(i, 'cve_id', 'cve', 'id', 'query')),
  },
  {
    prefix: 'stock', path: 'price', intents: ['STOCK_PRICE_US_EQUITY'],
    sources: ['Nasdaq quote API', 'CNBC quote service', 'Robinhood quotes', 'Webull quotes', 'TradingView screener (15 min delayed)', 'Nasdaq symbol search (names)'],
    handle: (i) => stockPrice(first(i, 'ticker', 'symbol', 'stock', 'company', 'query')),
  },
  {
    prefix: 'gas', path: 'price', intents: ['GAS_PRICE_GENERAL'],
    sources: ['eth_gasPrice from 2 to 7 public RPC endpoints per chain', 'US-dollar markets for the native coin'],
    handle: (i) => gasPrice(first(i, 'chain', 'network', 'blockchain') || 'ethereum'),
  },
  {
    prefix: 'holders', path: 'count', intents: ['TOKEN_HOLDER_COUNT_GENERAL'],
    sources: ['GeckoTerminal token info', 'Ethplorer (Ethereum)', 'Binplorer (BNB Smart Chain)', 'GoPlus Security (cross-check)', 'CoinGecko coin search (names)'],
    handle: (i) => holderCount(first(i, 'token', 'token_address', 'address', 'contract', 'symbol'), first(i, 'chain', 'network', 'blockchain')),
  },
  {
    prefix: 'financial', path: 'data', intents: ['FINANCIAL_DATA_GENERAL'],
    sources: ['CoinGecko', 'CoinPaprika', 'CoinLore', 'Robinhood fundamentals', 'Webull', 'Nasdaq', 'CNBC', 'TradingView screener'],
    handle: (i) => financialData(first(i, 'asset', 'company', 'token', 'ticker', 'symbol', 'query')),
  },
  {
    prefix: 'intel/asx', path: 'price', intents: ['STOCK_PRICE_ASX_EQUITY'],
    sources: ['ASX market data API (asx.com.au)', 'CNBC quote service', 'TradingView Australian screener', 'Yahoo Finance chart API', 'TradingView and Yahoo Finance search (names)'],
    handle: (i) => asxPrice({ ticker: first(i, 'ticker', 'symbol', 'code', 'asx_code', 'company', 'stock', 'query') }),
  },
  {
    prefix: 'intel/asx', path: 'index', intents: [],
    sources: ['ASX market data API (asx.com.au)', 'CNBC quote service', 'Yahoo Finance chart API'],
    handle: (i) => asxIndex({ code: first(i, 'code', 'index', 'symbol', 'ticker') || 'XJO' }),
  },
  {
    prefix: 'intel/asx', path: 'reaction', intents: [],
    sources: ['CNBC daily price history', 'Yahoo Finance daily price history', 'ASX market data API (shares on issue)'],
    handle: (i) => asxReaction({ ticker: first(i, 'ticker', 'symbol', 'code', 'asx_code', 'company'), date: first(i, 'date', 'event_date', 'on'), windows: first(i, 'windows', 'window', 'days'), note: first(i, 'note', 'event') }),
  },
  {
    prefix: 'intel/asx', path: 'announcements', intents: [],
    sources: ["ASX historical announcements list (asx.com.au)", "ASX latest-announcements feed", 'TradingView and Yahoo Finance search (names)'],
    handle: (i) => asxAnnouncements(i),
  },
  {
    prefix: 'intel/threat', path: 'indicator', intents: ['THREAT_INTELLIGENCE_INDICATOR'],
    sources: ['abuse.ch (Feodo Tracker, SSLBL, URLhaus, ThreatFox, MalwareBazaar)', 'Spamhaus DROP', 'Quad9 and Cloudflare protective DNS (vs. unfiltered twins)', 'Phishing.Database ACTIVE phishing domains and links', 'CINS Army', 'blocklist.de', 'Emerging Threats', 'Tor exit list', 'CISA KEV'],
    handle: (i) => threatIndicator(i),
  },
  {
    prefix: 'intel/url', path: 'verdict', intents: ['URL_SCAN_VERDICT'],
    sources: ['Quad9 threat-blocking DNS (vs. unfiltered 9.9.9.10)', 'Cloudflare 1.1.1.1 for Families malware-blocking DNS (vs. unfiltered 1.1.1.1)', 'Phishing.Database ACTIVE phishing domains and links', 'Feodo Tracker', 'Spamhaus DROP'],
    handle: (i) => urlScanVerdict({ url: first(i, 'url', 'link', 'uri', 'query', 'value') }),
  },
  ...(['lookup', 'vendor', 'shared', 'changes'] as const).map((path) => ({
    prefix: 'intel/deps', path, intents: [] as string[],
    sources: ['live HTTPS fetch of the public site', 'DNS over HTTPS (Cloudflare, Google)', 'TLS certificate', 'dated sweep snapshots of the watchlist'],
    handle: (i: Input) => ({ lookup: depsLookup, vendor: depsVendor, shared: depsShared, changes: depsChanges })[path](i),
  })),
  ...(['industry', 'impact', 'scenarios', 'situation', 'chain', 'paths', 'spillover'] as const).map((path) => ({
    prefix: 'intel/io', path, intents: [] as string[],
    sources: ['ABS Australian National Accounts: Input-Output Tables, 2023-24 (Tables 5, 6, 7 and 20)', 'ABS ANZSIC 2006 to IOIG concordance'],
    handle: async (i: Input) => ({ industry: ioIndustryQuery, impact: ioImpact, scenarios: ioScenarios, situation: ioSituation, chain: ioChain, paths: ioPaths, spillover: ioSpillover })[path](i),
  })),
  ...(['sectors', 'classify'] as const).map((path) => ({
    prefix: 'intel/soci', path, intents: [] as string[],
    sources: ['Security of Critical Infrastructure Act 2018 (Federal Register of Legislation)', 'SOCI (Definitions) Rules 2021', 'Cyber Security Act 2024 and Rules', 'Privacy Act 1988 Part IIIC'],
    handle: (i: Input) => ({ sectors: sociSectors, classify: sociClassify })[path](i),
  })),
  {
    prefix: 'intel/news', path: 'search', intents: ['NEWS_SEARCH_GENERAL'],
    sources: ['Google News RSS', 'Bing News RSS'],
    handle: (i) => newsSearch(i),
  },
  {
    prefix: 'intel/headlines', path: 'list', intents: ['NEWS_HEADLINES_GENERAL'],
    sources: ['Google News RSS', 'Bing News RSS'],
    handle: (i) => newsHeadlines(i),
  },
  { prefix: 'intel/peg', path: 'verify', intents: ['STABLECOIN_PEG_VERIFY_GENERAL'], sources: ['Coinbase', 'Kraken', 'Bitstamp', 'Gemini', 'Binance.US', 'CoinGecko', 'ExchangeRate-API (EUR pegs)'], handle: (i) => pegVerify(i) },
  { prefix: 'intel/token', path: 'security', intents: ['TOKEN_SECURITY_VERIFY_GENERAL'], sources: ['GoPlus token security', 'public RPC (code, EIP-1967 implementation slot)'], handle: (i) => tokenSecurity(i) },
  { prefix: 'intel/address', path: 'risk', intents: ['BLOCKCHAIN_ADDRESS_RISK_GENERAL'], sources: ['GoPlus address security', 'OFAC-named addresses', 'public RPC (code, nonce)'], handle: (i) => addressRisk(i) },
  { prefix: 'intel/poison', path: 'check', intents: ['ADDRESS_POISONING_DETECTION_GENERAL'], sources: ['exact comparison with the intended address', 'Blockscout wallet history'], handle: (i) => poisonCheck(i) },
  { prefix: 'intel/destination', path: 'verify', intents: ['PAYMENT_DESTINATION_VERIFY_GENERAL'], sources: ['ENS (Ethereum mainnet)', 'public RPC (code, nonce)', 'GoPlus address security'], handle: (i) => destinationVerify(i) },
  { prefix: 'intel/simulate', path: 'tx', intents: ['TRANSACTION_SIMULATION_GENERAL'], sources: ['eth_call and eth_estimateGas on public RPCs', 'calldata decoding'], handle: (i) => simulateTx(i) },
  { prefix: 'intel/signing', path: 'risk', intents: ['TRANSACTION_SIGNING_RISK_GENERAL'], sources: ['payload rules (approvals, permits, orders, eth_sign)', 'GoPlus address security', 'GoPlus phishing sites'], handle: (i) => signingRisk(i) },
  { prefix: 'intel/funds', path: 'trace', intents: ['SOURCE_OF_FUNDS_TRACE_GENERAL'], sources: ['Blockscout transactions and address labels', 'OFAC-named addresses'], handle: (i) => fundsTrace(i) },
  {
    prefix: 'intel/grid', path: 'price', intents: ['GRID_POWER_PRICE_GENERAL'],
    sources: ['California ISO OASIS PRC_LMP, day-ahead market (DAM)'],
    handle: (i) => gridPrice({ node_or_zone: first(i, 'node_or_zone', 'node', 'zone', 'pnode', 'location', 'hub'), interval_start: first(i, 'interval_start', 'interval', 'datetime', 'time', 'start'), market: first(i, 'market', 'market_run_id') }),
  },
];

/**
 * The same direct routes again under the base_url of a registered miner, so the node can reach
 * them as declared endpoints of that miner (telegraph_ask_miner with endpoint): the dependency
 * routes on 7068 (/intel/url/deps/*), the input-output and SOCI routes on 7052
 * (/intel/asx/io/*, /intel/asx/soci/*). Same handlers, same answers; left out of /health.
 */
const ALIASES: Route[] = ROUTES.flatMap((r) => {
  const to = ({ 'intel/deps': ['intel/url', 'deps'], 'intel/io': ['intel/asx', 'io'], 'intel/soci': ['intel/asx', 'soci'] } as Record<string, [string, string]>)[r.prefix];
  return to ? [{ ...r, prefix: to[0], path: `${to[1]}/${r.path}` }] : [];
});

/** Hash-named YAML copies served for the /intel miners (telegraph/served/<name>-<sha12>.yaml). */
const SERVED_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'telegraph', 'served');
const SERVED_NAME = /^[a-z0-9][a-z0-9-]{2,80}-[0-9a-f]{12}\.yaml$/;

export function buildLiveMiner(opts: { logger?: boolean } = {}) {
  const app = Fastify({ logger: opts.logger ?? true });
  const byPrefix = new Map<string, Route[]>();
  for (const r of ROUTES) {
    const run = async (input: Input, reply: Reply) => {
      try {
        return await r.handle(input);
      } catch (err) {
        return fail(reply, err);
      }
    };
    app.get(`/${r.prefix}/${r.path}`, async (req, reply) => run((req.query ?? {}) as Input, reply));
    app.post(`/${r.prefix}/${r.path}`, async (req, reply) => run({ ...((req.query ?? {}) as Input), ...((req.body ?? {}) as Input) }, reply));
    byPrefix.set(r.prefix, [...(byPrefix.get(r.prefix) ?? []), r]);
  }
  for (const r of ALIASES) {
    const run = async (input: Input, reply: Reply) => {
      try {
        return await r.handle(input);
      } catch (err) {
        return fail(reply, err);
      }
    };
    app.get(`/${r.prefix}/${r.path}`, async (req, reply) => run((req.query ?? {}) as Input, reply));
    app.post(`/${r.prefix}/${r.path}`, async (req, reply) => run({ ...((req.query ?? {}) as Input), ...((req.body ?? {}) as Input) }, reply));
  }
  for (const [prefix, rs] of byPrefix) {
    // One route: the same body as before. Several: each endpoint with its intents and sources.
    app.get(`/${prefix}/health`, async () => (rs.length === 1
      ? { ok: true, endpoint: `/${prefix}/${rs[0]!.path}`, intents: rs[0]!.intents, sources: rs[0]!.sources }
      : { ok: true, endpoints: rs.map((r) => ({ endpoint: `/${prefix}/${r.path}`, intents: r.intents, sources: r.sources })) }));
  }
  app.get('/intel/yaml/:file', async (req, reply) => {
    const file = String((req.params as { file?: string }).file ?? '');
    if (!SERVED_NAME.test(file)) return reply.status(404).send({ error: 'NOT_FOUND', message: 'no such descriptor' });
    try {
      const body = await readFile(join(SERVED_DIR, file));
      return reply.type('text/yaml; charset=utf-8').send(body);
    } catch {
      return reply.status(404).send({ error: 'NOT_FOUND', message: 'no such descriptor' });
    }
  });
  app.get('/health', async () => ({ ok: true, miners: ROUTES.map((r) => ({ endpoint: `/${r.prefix}/${r.path}`, intents: r.intents })) }));
  return app;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop()!)) {
  const app = buildLiveMiner();
  const port = Number(process.env.LIVE_MINER_PORT ?? 8815);
  await app.listen({ port, host: process.env.LIVE_MINER_HOST ?? '127.0.0.1' });
  // Keep the URL verdict's lists loaded (the phishing-domains list is about 11 MB), so a request
  // after a start or a TTL expiry does not wait for the download (reloads copies older than 45 min; TTL 60 min).
  const warm = () => { warmUrlScanFeeds().catch((err) => app.log.error({ err: err instanceof Error ? err.message : String(err) }, 'url verdict feed warm-up failed')); };
  setTimeout(warm, 5_000).unref();
  setInterval(warm, 40 * 60_000).unref();
  // Dependency sweeps of the watchlist, so /intel/deps/vendor and /changes read fresh dated snapshots
  // (DEPS_SWEEP_HOURS=0 turns them off). The first runs two minutes after start; one runs at a time.
  const hours = Number(process.env.DEPS_SWEEP_HOURS ?? 6);
  if (hours > 0) {
    let running = false;
    const sweep = async () => {
      if (running) return;
      running = true;
      try {
        const r = await runSweep({ log: () => {} });
        app.log.info({ snapshot: r.snapshot_path, domains: r.domains_scanned, failed: r.failed_domains.length, ms: r.duration_ms }, 'dependency sweep done');
      } catch (err) {
        app.log.error({ err: err instanceof Error ? err.message : String(err) }, 'dependency sweep failed');
      } finally { running = false; }
    };
    setTimeout(sweep, 120_000).unref();
    setInterval(sweep, hours * 3600_000).unref();
  }
}
