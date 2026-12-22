/**
 * Tests for the live-data miners (src/live).
 *
 *   npx tsx src/scripts/test-live.ts          offline: input parsing and the median rules
 *   LIVE=1 npx tsx src/scripts/test-live.ts   also every endpoint against the live sources
 */
import assert from 'node:assert/strict';
import { parseValidator } from '../live/beacon.js';
import { LiveInputError, median, robustMedian } from '../live/common.js';
import { parseSymbol } from '../live/crypto.js';
import { parseCurrency } from '../live/fx.js';
import { isPublic, parseIp } from '../live/ipgeo.js';
import { buildLiveMiner } from '../live/miner.js';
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
  assert.throws(() => parseCurrency('EURO'), LiveInputError);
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
  assert.equal(parseValidator('0x' + 'a'.repeat(96)), '0x' + 'a'.repeat(96));
  assert.throws(() => parseValidator('-1'), LiveInputError);
  assert.throws(() => parseValidator('abc'), LiveInputError);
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
  assert.equal(d.miners.length, 8);
});

await test('bad input is a 400 with an answer', async () => {
  for (const url of ['/fx/rate', '/crypto/price?symbol=', '/ipgeo/locate?ip=10.0.0.1', '/beacon/validator?validator_index=x', '/forecast/window?location=Lisbon&window_hours=999', '/onchain/metric?address=0x12&block=1', '/vuln/triage?cve_id=CVE-ABC']) {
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
