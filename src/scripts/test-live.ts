/**
 * Tests for the live-data miners (src/live).
 *
 *   npx tsx src/scripts/test-live.ts          offline: input parsing and the median rules
 *   LIVE=1 npx tsx src/scripts/test-live.ts   also every endpoint against the live sources
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { marketStatus, parseAsxCode } from '../live/asx.js';
import { parseValidator } from '../live/beacon.js';
import { LiveInputError, median, robustMedian } from '../live/common.js';
import { parseSymbol } from '../live/crypto.js';
import { parseMoney, words } from '../live/financial.js';
import { parseAmount, parseCurrency } from '../live/fx.js';
import { parseGasChain } from '../live/gas.js';
import { parseHolderChain, parseTokenInput } from '../live/holders.js';
import { isPublic, parseIp } from '../live/ipgeo.js';
import { buildLiveMiner } from '../live/miner.js';
import { parseTicker } from '../live/stock.js';
import { parseWindow } from '../live/weather.js';

let passed = 0;
const failures: string[] = [];
async function test(name: string, fn: () => unknown | Promise<unknown>) {
  try {
    await fn();
    passed++;
  } catch (err) {
    failures.push(`${name}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

// ---------------------------------------------------------------- parsing

await test('currency codes', () => {
  assert.equal(parseCurrency('EUR'), 'EUR');
  assert.equal(parseCurrency('sek'), 'SEK');
  assert.equal(parseCurrency('USD/CAD'), 'CAD');
  assert.equal(parseCurrency('EURUSD'), 'EUR');
  assert.equal(parseCurrency(' usd-jpy '), 'JPY');
  assert.throws(() => parseCurrency(''), LiveInputError);
  assert.throws(() => parseCurrency('EURO!X'), LiveInputError);
  assert.equal(parseCurrency('US dollars'), 'USD');
  assert.equal(parseCurrency('euros'), 'EUR');
  assert.equal(parseCurrency('Japanese yen'), 'JPY');
  assert.equal(parseCurrency('pounds sterling'), 'GBP');
  assert.equal(parseAmount('100'), 100);
  assert.equal(parseAmount('1,000.50'), 1000.5);
  assert.equal(parseAmount('$100'), 100);
  assert.equal(parseAmount('100 USD'), 100);
  assert.equal(parseAmount(''), 1);
  assert.throws(() => parseAmount('lots'), LiveInputError);
});

await test('crypto symbols', () => {
  assert.equal(parseSymbol('BTC'), 'BTC');
  assert.equal(parseSymbol('btc-usd'), 'BTC');
  assert.equal(parseSymbol('ETH/USD'), 'ETH');
  assert.equal(parseSymbol('XBT'), 'BTC');
  assert.equal(parseSymbol('Bitcoin'), 'BTC');
  assert.equal(parseSymbol('SOLUSD'), 'SOL');
  assert.equal(parseSymbol('PYUSD'), 'PYUSD');
  assert.throws(() => parseSymbol(''), LiveInputError);
});

await test('forecast window', () => {
  assert.equal(parseWindow(undefined), 24);
  assert.equal(parseWindow(''), 24);
  assert.equal(parseWindow('48'), 48);
  assert.equal(parseWindow(72), 72);
  assert.equal(parseWindow('3 days'), 72);
  assert.equal(parseWindow('12h'), 12);
  assert.throws(() => parseWindow(0), LiveInputError);
  assert.throws(() => parseWindow(241), LiveInputError);
  assert.throws(() => parseWindow('soon'), LiveInputError);
});

await test('IP addresses', () => {
  assert.equal(parseIp('8.8.8.8'), '8.8.8.8');
  assert.equal(parseIp('[2a00:1450:4001:80b::200e]'), '2a00:1450:4001:80b::200e');
  assert.equal(isPublic('10.1.2.3'), false);
  assert.equal(isPublic('172.20.0.1'), false);
  assert.equal(isPublic('100.64.0.1'), false);
  assert.equal(isPublic('192.0.2.10'), false);
  assert.equal(isPublic('fd00::1'), false);
  assert.equal(isPublic('172.32.0.1'), true);
  assert.throws(() => parseIp('192.168.1.1'), LiveInputError);
  assert.throws(() => parseIp('not-an-ip'), LiveInputError);
});

await test('validator ids', () => {
  assert.equal(parseValidator('1000'), '1000');
  assert.equal(parseValidator(42), '42');
  assert.equal(parseValidator('1.234567e+06'), '1234567'); // the node's float form of a large index
  assert.throws(() => parseValidator('1.5e+00'), LiveInputError);
  assert.equal(parseValidator('0x' + 'a'.repeat(96)), '0x' + 'a'.repeat(96));
  assert.throws(() => parseValidator('-1'), LiveInputError);
  assert.throws(() => parseValidator('abc'), LiveInputError);
});

await test('stock tickers and names', () => {
  assert.deepEqual(parseTicker('AAPL'), { ticker: 'AAPL', name: null });
  assert.deepEqual(parseTicker('$aapl'), { ticker: 'AAPL', name: null });
  assert.deepEqual(parseTicker('NASDAQ:MSFT'), { ticker: 'MSFT', name: null });
  assert.deepEqual(parseTicker('NVDA US'), { ticker: 'NVDA', name: null });
  assert.deepEqual(parseTicker('brk-b'), { ticker: 'BRK.B', name: null });
  assert.deepEqual(parseTicker('BRK/B'), { ticker: 'BRK.B', name: null });
  assert.deepEqual(parseTicker('Apple'), { ticker: null, name: 'Apple' });
  assert.deepEqual(parseTicker('Tesla stock'), { ticker: null, name: 'Tesla' });
  assert.deepEqual(parseTicker('aapl'), { ticker: null, name: 'aapl' });
  assert.deepEqual(parseTicker('Microsoft Corporation (MSFT)'), { ticker: 'MSFT', name: null });
  assert.deepEqual(parseTicker('Apple Inc. (NASDAQ: AAPL)'), { ticker: 'AAPL', name: null });
  assert.deepEqual(parseTicker('Berkshire Hathaway (BRK-B)'), { ticker: 'BRK.B', name: null });
  assert.deepEqual(parseTicker('Vision 2030 (2030)'), { ticker: null, name: 'Vision 2030 (2030)' });
  assert.throws(() => parseTicker(''), LiveInputError);
  assert.throws(() => parseTicker('123'), LiveInputError);
});

await test('gas chains', () => {
  assert.equal(parseGasChain('Ethereum'), 'ethereum');
  assert.equal(parseGasChain('eth'), 'ethereum');
  assert.equal(parseGasChain('Base Mainnet'), 'base');
  assert.equal(parseGasChain('BNB Smart Chain'), 'bsc');
  assert.equal(parseGasChain('eip155:42161'), 'arbitrum');
  assert.equal(parseGasChain('Polygon PoS'), 'polygon');
  assert.equal(parseGasChain('avalanche c-chain'), 'avalanche');
  assert.equal(parseGasChain('zkSync Era'), 'zksync');
  assert.throws(() => parseGasChain('bitcoin'), /not an EVM chain/);
  assert.throws(() => parseGasChain('narnia'), LiveInputError);
  assert.throws(() => parseGasChain(''), LiveInputError);
});

await test('holder chains and token inputs', () => {
  assert.equal(parseHolderChain('Ethereum'), 'ethereum');
  assert.equal(parseHolderChain('BEP20'), 'bsc');
  assert.equal(parseHolderChain('polygon'), 'polygon');
  assert.equal(parseHolderChain('Solana'), 'solana');
  assert.throws(() => parseHolderChain('narnia'), LiveInputError);
  assert.deepEqual(parseTokenInput('0xdAC17F958D2ee523a2206206994597C13D831ec7', 'ethereum'), { address: '0xdAC17F958D2ee523a2206206994597C13D831ec7', symbol: null, from: 'the request' });
  assert.deepEqual(parseTokenInput('Pepe (PEPE)', 'ethereum'), { address: null, query: 'PEPE' });
  assert.deepEqual(parseTokenInput('USDC', 'base'), { address: null, query: 'USDC' });
  assert.equal((parseTokenInput('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', 'solana') as { address: string }).address, 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v');
  assert.throws(() => parseTokenInput('0x1234', 'ethereum'), LiveInputError);
  assert.throws(() => parseTokenInput('0xdAC17F958D2ee523a2206206994597C13D831ec7', 'solana'), LiveInputError);
});

await test('money strings', () => {
  assert.equal(parseMoney('4.965T'), 4.965e12);
  assert.equal(parseMoney('640.004B'), 640.004e9);
  assert.equal(parseMoney('3,240,000,000,000'), 3.24e12);
  assert.equal(parseMoney('$12.5M'), 12.5e6);
  assert.equal(parseMoney('n/a'), null);
  assert.equal(words(4965504342790), '4.97 trillion');
  assert.equal(words(640004000000), '640.00 billion');
});

await test('ASX codes and names', () => {
  for (const raw of ['BHP', 'ASX:BHP', 'asx: bhp', 'BHP.AX', 'bhp.au', 'BHP AU', '$BHP', 'BHP Group Limited (ASX:BHP)', 'BHP Group (BHP)']) {
    assert.deepEqual(parseAsxCode(raw), { code: 'BHP', name: null, index: null }, raw);
  }
  // Lower-case or longer words may be a code or a name: both are tried.
  assert.deepEqual(parseAsxCode('wow'), { code: 'WOW', name: 'wow', index: null });
  assert.deepEqual(parseAsxCode('QANTAS'), { code: 'QANTAS', name: 'QANTAS', index: null });
  assert.deepEqual(parseAsxCode('Woolworths'), { code: null, name: 'Woolworths', index: null });
  assert.deepEqual(parseAsxCode('BHP Group shares'), { code: null, name: 'BHP Group', index: null });
  for (const raw of ['XJO', '^AXJO', 'S&P/ASX 200', 'asx200']) assert.equal(parseAsxCode(raw).index, 'XJO', raw);
  for (const raw of ['', '1234', 'x'.repeat(81)]) assert.throws(() => parseAsxCode(raw), LiveInputError, raw);
});

await test('ASX market status by the Sydney clock and trading calendar', () => {
  const at = (iso: string) => marketStatus(new Date(iso)).status;
  assert.equal(at('2026-12-23T01:00:00Z'), 'open');      // Wed 12:00 AEDT
  assert.equal(at('2026-12-22T22:30:00Z'), 'pre-open');  // Wed 09:30 AEDT
  assert.equal(at('2026-12-23T05:05:00Z'), 'closing');   // Wed 16:05 AEDT, closing auction
  assert.equal(at('2026-12-23T06:00:00Z'), 'closed');    // Wed 17:00 AEDT
  assert.equal(at('2026-12-24T03:00:00Z'), 'open');      // Thu 24 Dec 14:00 AEDT, early close at 14:10
  assert.equal(at('2026-12-24T03:15:00Z'), 'closed');    // Thu 24 Dec 14:15 AEDT
  assert.equal(at('2026-12-25T01:00:00Z'), 'closed');    // Christmas Day
  assert.equal(at('2026-12-28T01:00:00Z'), 'closed');    // Boxing Day holiday, observed Monday
  assert.equal(at('2026-12-26T01:00:00Z'), 'closed');    // Saturday
  assert.equal(at('2026-12-29T01:00:00Z'), 'open');      // Tue 29 Dec 12:00 AEDT
  assert.equal(at('2027-06-14T02:00:00Z'), 'closed');    // King's Birthday, 12:00 AEST
  assert.equal(at('2027-06-15T02:00:00Z'), 'open');      // 12:00 AEST (UTC+10 in winter)
});

await test('median and outlier guard', () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 3, 2]), 2.5);
  const r = robustMedian([
    { name: 'a', value: 100 }, { name: 'b', value: 101 }, { name: 'c', value: 99.5 }, { name: 'd', value: 110 },
  ], 0.02);
  assert.equal(r.value, 100);
  assert.deepEqual(r.dropped.map((s) => s.name), ['d']);
});

// ---------------------------------------------------------------- server shape (no network)

const app = buildLiveMiner({ logger: false });

await test('health lists every miner', async () => {
  const res = await app.inject({ method: 'GET', url: '/health' });
  assert.equal(res.statusCode, 200);
  const d = res.json();
  const endpoints = d.miners.map((m: { endpoint: string }) => m.endpoint);
  for (const e of ['/fx/rate', '/crypto/price', '/stock/price', '/gas/price', '/holders/count', '/financial/data', '/convert/currency', '/vuln/triage', '/intel/asx/price', '/intel/asx/index', '/intel/asx/reaction', '/intel/asx/announcements', '/intel/threat/indicator', '/intel/deps/lookup', '/intel/io/impact', '/intel/soci/classify', '/intel/news/search', '/intel/headlines/list', '/intel/grid/price']) {
    assert.ok(endpoints.includes(e), `${e} missing from /health`);
  }
  assert.deepEqual(d.miners.find((m: { endpoint: string }) => m.endpoint === '/intel/asx/price').intents, ['STOCK_PRICE_ASX_EQUITY']);
  const asx = (await app.inject({ method: 'GET', url: '/intel/asx/health' })).json();
  assert.equal(asx.ok, true);
  assert.equal(asx.endpoints.length, 4); // price, index, reaction, announcements
  const grid = (await app.inject({ method: 'GET', url: '/intel/grid/health' })).json();
  assert.deepEqual(grid.intents, ['GRID_POWER_PRICE_GENERAL']);
});

await test('the app serves the /intel YAML descriptors byte for byte', async () => {
  for (const name of ['truvian-asx-price-miner', 'truvian-grid-price-miner']) {
    const local = readFileSync(new URL(`../../telegraph/${name}.yaml`, import.meta.url));
    const sha12 = createHash('sha256').update(local).digest('hex').slice(0, 12);
    const res = await app.inject({ method: 'GET', url: `/intel/yaml/${name}-${sha12}.yaml` });
    assert.equal(res.statusCode, 200, `served copy of ${name} for sha ${sha12} missing: copy the YAML to telegraph/served/`);
    assert.match(String(res.headers['content-type']), /yaml/);
    assert.equal(createHash('sha256').update(res.rawPayload).digest('hex').slice(0, 12), sha12);
  }
  for (const url of ['/intel/yaml/..%2F..%2F.env', '/intel/yaml/truvian-asx-price-miner-000000000000.yaml', '/intel/yaml/x.yaml']) {
    assert.equal((await app.inject({ method: 'GET', url })).statusCode, 404, url);
  }
});

await test('bad input is a 400 with an answer', async () => {
  for (const url of ['/fx/rate', '/crypto/price?symbol=', '/ipgeo/locate?ip=10.0.0.1', '/beacon/validator?validator_index=x', '/forecast/window?location=Lisbon&window_hours=999', '/onchain/metric?address=0x12&block=1', '/vuln/triage?cve_id=CVE-ABC',
    "/convert/currency?from_currency=USD&to_currency=EUR&amount=lots", '/stock/price?ticker=', '/gas/price?chain=bitcoin', '/holders/count?token=0x12&chain=ethereum', '/holders/count?token=ETH&chain=ethereum', '/financial/data?asset=',
    '/intel/asx/price?ticker=', '/intel/asx/price?ticker=XJO', '/intel/asx/price?ticker=1234', '/intel/asx/index?code=SPX', '/intel/asx/reaction?ticker=WOW&date=2099-01-01', '/intel/asx/reaction?ticker=WOW&date=14%20Dec', '/intel/asx/reaction?ticker=WOW&date=2026-12-14&windows=500',
    '/intel/grid/price?node_or_zone=NP15', '/intel/grid/price?node_or_zone=NP15&interval_start=2026-12-22']) {
    const res = await app.inject({ method: 'GET', url });
    assert.equal(res.statusCode, 400, `${url} → ${res.statusCode}`);
    assert.match(res.json().answer, /^Not answered/);
  }
});

// ---------------------------------------------------------------- live

if (process.env.LIVE === '1') {
  const get = async (url: string) => {
    const res = await app.inject({ method: 'GET', url });
    assert.equal(res.statusCode, 200, `${url} → ${res.statusCode} ${res.body.slice(0, 200)}`);
    return res.json();
  };
  await test('live FX EUR, SEK, CAD', async () => {
    for (const [c, lo, hi] of [['EUR', 0.5, 1.5], ['SEK', 5, 20], ['CAD', 1, 2]] as const) {
      const d = await get(`/fx/rate?currency=${c}`);
      assert.ok(d.rate > lo && d.rate < hi, `${c} ${d.rate}`);
      assert.ok(d.sources.length >= 2, `${c} only ${d.sources.length} sources`);
    }
  });
  await test('live crypto BTC, ETH, SOL, BNB, XRP', async () => {
    for (const s of ['BTC', 'ETH', 'SOL', 'BNB', 'XRP']) {
      const d = await get(`/crypto/price?symbol=${s}`);
      assert.ok(d.price_usd > 0, `${s} ${d.price_usd}`);
      assert.ok(d.sources.length >= 2, `${s} only ${d.sources.length} venues`);
    }
  });
  await test('live temperature London, Karachi, Tokyo', async () => {
    for (const p of ['London', 'Karachi', 'Tokyo']) {
      const d = await get(`/temperature/now?location=${p}`);
      assert.ok(d.temperature_c > -60 && d.temperature_c < 60, `${p} ${d.temperature_c}`);
    }
  });
  await test('live forecast', async () => {
    const d = await get('/forecast/window?location=Lisbon&window_hours=24');
    assert.ok(d.temp_max_c >= d.temp_min_c);
    assert.equal(d.hours, 24);
  });
  await test('live IP geolocation', async () => {
    const d = await get('/ipgeo/locate?ip=81.2.69.142');
    assert.equal(d.country_code, 'GB');
    assert.ok(Math.abs(d.latitude - 51.5) < 1);
  });
  await test('live validator', async () => {
    const d = await get('/beacon/validator?validator_index=1');
    assert.ok(d.effective_balance >= 0);
    const missing = await app.inject({ method: 'GET', url: '/beacon/validator?validator_index=999999999' });
    assert.equal(missing.statusCode, 404);
  });
  await test('live onchain metric', async () => {
    const d = await get('/onchain/metric?chain=ethereum&address=0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045&block=20000000');
    assert.equal(d.balance_gwei_exact, '495394228822.711118729');
    assert.equal(d.tx_count, 1253);
  });
  await test('live currency conversion', async () => {
    const eur = await get('/convert/currency?from_currency=USD&to_currency=EUR&amount=100');
    const rate = await get('/fx/rate?currency=EUR');
    assert.ok(Math.abs(eur.converted_amount - 100 * rate.rate) < 0.01 * 100 * rate.rate, `${eur.converted_amount} vs ${rate.rate}`);
    const jpy = await get('/convert/currency?from_currency=EUR&to_currency=JPY&amount=50');
    assert.ok(jpy.converted_amount > 1000 && jpy.legs.length === 2, JSON.stringify(jpy).slice(0, 200));
    const words = await get('/convert/currency?from_currency=US%20dollars&to_currency=GBP&amount=100');
    assert.equal(words.from_currency, 'USD');
  });
  await test('live stock prices', async () => {
    for (const t of ['AAPL', 'MSFT', 'GOOGL', 'AMZN', 'NVDA', 'BRK.B', 'SPY']) {
      const d = await get(`/stock/price?ticker=${t}`);
      assert.ok(d.price_usd > 1, `${t} ${d.price_usd}`);
      assert.equal(d.price_usd, d.last_price);
      assert.ok(d.sources.length >= 3, `${t} only ${d.sources.length} services: ${JSON.stringify(d.missed)}`);
    }
    const byName = await get('/stock/price?ticker=Apple');
    assert.equal(byName.ticker, 'AAPL');
    const missing = await app.inject({ method: 'GET', url: '/stock/price?ticker=ZZZZQ' });
    assert.equal(missing.statusCode, 404, missing.body.slice(0, 200));
  });
  await test('live gas prices', async () => {
    for (const c of ['ethereum', 'base', 'arbitrum', 'optimism', 'polygon', 'bsc', 'avalanche', 'linea', 'scroll', 'zksync', 'gnosis', 'mantle', 'celo', 'sonic', 'unichain', 'monad']) {
      const d = await get(`/gas/price?chain=${c}`);
      assert.ok(d.gas_price_gwei >= 0 && d.gas_price_gwei < 100000, `${c} ${d.gas_price_gwei}`);
      assert.ok(d.sources.length >= 2, `${c} only ${d.sources.length} endpoints: ${JSON.stringify(d.missed)}`);
      assert.ok(d.transfer_fee_usd === null || d.transfer_fee_usd >= 0, `${c} fee ${d.transfer_fee_usd}`);
    }
  });
  await test('live token holders', async () => {
    const usdt = await get('/holders/count?token=0xdAC17F958D2ee523a2206206994597C13D831ec7&chain=ethereum');
    assert.ok(usdt.holders_count > 1_000_000, String(usdt.holders_count));
    assert.equal(usdt.token_symbol, 'USDT');
    const usdcBase = await get('/holders/count?token=USDC&chain=base');
    assert.equal(usdcBase.token_address, '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913');
    const pepe = await get('/holders/count?token=PEPE&chain=ethereum');
    assert.ok(pepe.holders_count > 10_000);
    const bsc = await get('/holders/count?token=0x55d398326f99059fF775485246999027B3197955&chain=bsc');
    assert.ok(bsc.sources.length >= 2, JSON.stringify(bsc.missed));
  });
  await test('live market caps', async () => {
    const btc = await get('/financial/data?asset=Bitcoin');
    assert.equal(btc.asset_type, 'crypto');
    assert.equal(btc.symbol, 'BTC');
    assert.ok(btc.market_cap_usd > 1e11 && btc.sources.length >= 2, JSON.stringify(btc.sources));
    const apple = await get('/financial/data?asset=Apple');
    assert.equal(apple.asset_type, 'stock');
    assert.equal(apple.symbol, 'AAPL');
    assert.ok(apple.market_cap_usd > 1e12 && apple.sources.length >= 3, JSON.stringify(apple.sources));
    const nvda = await get('/financial/data?asset=NVDA');
    assert.equal(nvda.asset_type, 'stock');
    const eth = await get('/financial/data?asset=ETH');
    assert.equal(eth.asset_type, 'crypto');
    // A US-dollar pair is the crypto asset; a name with its symbol in brackets is crypto only under a crypto name.
    for (const pair of ['ETH-USD', 'sol/usdt', 'XRPUSD']) {
      const d = await get(`/financial/data?asset=${encodeURIComponent(pair)}`);
      assert.equal(d.asset_type, 'crypto', pair);
    }
    const msft = await get(`/financial/data?asset=${encodeURIComponent('Microsoft Corporation (MSFT)')}`);
    assert.equal(msft.symbol, 'MSFT');
    const dogeNamed = await get(`/financial/data?asset=${encodeURIComponent('Dogecoin (DOGE)')}`);
    assert.equal(dogeNamed.asset_type, 'crypto');
    assert.equal(dogeNamed.symbol, 'DOGE');
    const market = await get('/financial/data?asset=total crypto market cap');
    assert.equal(market.asset_type, 'crypto market');
    assert.ok(market.market_cap_usd > btc.market_cap_usd);
  });
  await test('live ASX share prices', async () => {
    for (const t of ['BHP', 'CBA', 'CSL', 'NAB', 'WBC', 'WOW']) {
      const d = await get(`/intel/asx/price?ticker=${t}`);
      assert.equal(d.asx_code, t);
      assert.equal(d.currency, 'AUD');
      assert.ok(d.price_aud > 1 && d.price_aud < 1000, `${t} ${d.price_aud}`);
      assert.equal(d.price_aud, d.last_price);
      assert.ok(d.sources.length >= 3, `${t} only ${d.sources.length} services: ${JSON.stringify(d.missed)}`);
      assert.ok(['open', 'pre-open', 'closing', 'closed'].includes(d.market_status));
    }
    const byName = await get('/intel/asx/price?ticker=Woolworths');
    assert.equal(byName.asx_code, 'WOW');
    assert.match(byName.resolved_from, /Woolworths/);
    const marked = await get(`/intel/asx/price?ticker=${encodeURIComponent('BHP Group Limited (ASX:BHP)')}`);
    assert.equal(marked.asx_code, 'BHP');
    const missing = await app.inject({ method: 'GET', url: '/intel/asx/price?ticker=ZZZ' });
    assert.equal(missing.statusCode, 404, missing.body.slice(0, 200));
    const idx = await get('/intel/asx/index');
    assert.ok(idx.level_points > 4000 && idx.level_points < 20000, String(idx.level_points));
  });
  await test('live ASX reactions, trading halts included', async () => {
    // Woolworths after its second intrusion (8 Dec 2026): the 14 Dec close against the 11 Dec close.
    const wow = await get('/intel/asx/reaction?ticker=WOW&date=2026-12-14&windows=1,5');
    assert.equal(wow.base.date, '2026-12-11');
    assert.equal(wow.event_day.date, '2026-12-14');
    assert.equal(wow.windows[0].return_pct, -4.72);
    assert.equal(wow.first_trade, null);
    // Medibank disclosed its cyber incident on 13 Oct 2022 and was in a trading halt that day and the next.
    const mpl = await get('/intel/asx/reaction?ticker=MPL&date=2022-10-13&windows=1,5,20');
    assert.equal(mpl.event_day.traded, false);
    assert.equal(mpl.first_trade.date, '2022-10-17');
    assert.equal(mpl.first_trade.return_pct, -3.41);
    assert.ok(mpl.no_trade_days.includes('2022-10-14'));
    assert.match(mpl.answer, /did not trade on 2022-10-13/);
  });
  await test('live vulnerability triage', async () => {
    const d = await get('/vuln/triage?cve_id=CVE-2021-44228');
    assert.equal(d.cvss_base_score, 10);
    assert.equal(d.cvss_version, '3.1');
  });
}

await app.close();
if (failures.length) {
  console.error(`${passed} passed, ${failures.length} failed:\n  ${failures.join('\n  ')}`);
  process.exit(1);
}
console.log(`${passed} passed`);
