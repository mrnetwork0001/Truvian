/**
 * No-network tests for the Mission 06 site tool: days-to-impact, the place
 * rule, the decision, observed days, forecast error by lead, the ledger
 * re-check, the source parsers, and one site end to end with fakes.
 *
 *   npx tsx src/scripts/test-sites.ts
 */
import { strict as assert } from 'node:assert';
import { createBuyer } from '../treasury/buyer.js';
import type { TypedAnswer } from '../shield/telegraph.js';
import { SITES, type Threshold } from '../sites/sites.js';
import { accountability, forecastAtLead, impactFor, maeByLead, observedDays, placeMatches, recheckLedger, type TelegraphCheck } from '../sites/impact.js';
import { decideThreshold } from '../sites/decide.js';
import { bomUtc, parseBom, parseNws, type Day, type Obs, type PreviousRuns } from '../sites/sources.js';
import { runSite } from '../sites/run.js';

let passed = 0;
const t = async (name: string, fn: () => void | Promise<void>) => { await fn(); passed++; console.log(`ok  ${name}`); };

const newman = SITES.find((s) => s.id === 'newman-mine')!;
const heat: Threshold = newman.thresholds[0]!; // temp_max_c >= 42
const days = (tmax: number[], start = '2026-12-02'): Day[] => tmax.map((v, i) => ({ date: new Date(Date.parse(`${start}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10), temp_max_c: v, temp_min_c: 20, precip_mm: 0, gust_kmh: 30 }));
const NOW = '2026-12-01T22:00:00Z'; // 06:00 on 2 Dec in Perth

await t('days to impact: firm when both models cross within a day; one-model watch; clear; no data', () => {
  const firm = impactFor(heat, { ecmwf_ifs025: days([40, 43, 41]), gfs_seamless: days([40, 41, 42.5]) }, '2026-12-02', NOW, newman.tz);
  assert.equal(firm.confidence, 'firm'); assert.equal(firm.daysToImpact, 1); assert.equal(firm.impactDate, '2026-12-03'); assert.equal(firm.hoursOfWarning, 18);
  assert.equal(impactFor(heat, { ecmwf_ifs025: days([43]), gfs_seamless: days([40]) }, '2026-12-02', NOW, newman.tz).confidence, 'one-model');
  assert.equal(impactFor(heat, { ecmwf_ifs025: days([30]), gfs_seamless: days([31]) }, '2026-12-02', NOW, newman.tz).confidence, 'clear');
  const nulls = days([0]).map((d) => ({ ...d, temp_max_c: null }));
  assert.equal(impactFor(heat, { ecmwf_ifs025: nulls }, '2026-12-02', NOW, newman.tz).confidence, 'no-data');
});

await t('place rule: "Newman, California, United States" (answered on 1 Dec) is not Newman, WA; coordinates are ignored', () => {
  assert.equal(placeMatches(newman, 'Newman, California, United States'), false);
  assert.equal(placeMatches(newman, 'Newman, Western Australia, Australia (-23.3564, 119.7355)'), true);
  assert.equal(placeMatches(newman, 'Newman'), true);
  assert.equal(placeMatches(SITES.find((s) => s.id === 'dodge-feedlot')!, 'Dodge City, Kansas, United States'), true);
});

const check = (field: string, answered: number, result: TelegraphCheck['result'], intent = 'WEATHER_FORECAST_GENERAL'): TelegraphCheck => ({ key: 'k', intent, minerId: '20260821', field, answered, reference: 41, reference_from: 'models', tolerance: '±3 °C', result, echoedLocation: null, signal: null, receipt: null, costUsd: 0.01, latencyMs: 1, error: null });

await t('decision: ACT needs a firm impact within 7 days and no conflict; a doubtful or wrong-place answer is not used', () => {
  const firm = impactFor(heat, { ecmwf_ifs025: days([40, 40, 40, 40, 43]), gfs_seamless: days([40, 40, 40, 40, 42.4]) }, '2026-12-02', NOW, newman.tz);
  assert.equal(decideThreshold(firm, [check('temp_max_c', 40.5, 'agrees')]).status, 'ACT');
  const soon = impactFor(heat, { ecmwf_ifs025: days([43]), gfs_seamless: days([42.2]) }, '2026-12-02', NOW, newman.tz);
  assert.equal(decideThreshold(soon, [check('temp_max_c', 16.9, 'disagrees')]).status, 'WATCH', 'a far-off answer inside the window holds for a person');
  assert.equal(decideThreshold(soon, [check('temp_max_c', 16.9, 'wrong-place')]).status, 'ACT', 'an answer for another town is simply ignored');
  assert.equal(decideThreshold(soon, [check('temp_max_c', 40, 'agrees')]).status, 'WATCH', 'an agreeing answer below the threshold conflicts with a near-term impact');
  const clear = impactFor(heat, { ecmwf_ifs025: days([30]), gfs_seamless: days([30]) }, '2026-12-02', NOW, newman.tz);
  assert.equal(decideThreshold(clear, [check('temp_max_c', 43, 'agrees')]).status, 'WATCH');
  assert.equal(decideThreshold(clear, []).status, 'CLEAR');
});

await t('parsers: BOM rows (UTC stamps, rain since 9 am) and NWS features', () => {
  assert.equal(bomUtc('20261201180000'), '2026-12-01T18:00:00Z');
  const bom = parseBom({ observations: { data: [{ aifstime_utc: '20261201180000', air_temp: 31.1, gust_kmh: 13, rain_trace: '0.4' }, { aifstime_utc: 'x' }] } });
  assert.deepEqual(bom, [{ utc: '2026-12-01T18:00:00Z', temp_c: 31.1, gust_kmh: 13, rainSince9am: 0.4 }]);
  const nws = parseNws({ features: [{ properties: { timestamp: '2026-12-01T17:52:00+00:00', temperature: { value: 12.2 }, windGust: { value: null } } }] });
  assert.equal(nws[0]!.temp_c, 12.2); assert.equal(nws[0]!.gust_kmh, null);
});

// Half-hourly observations over 2 Dec Perth time, max 40.6 at 14:00 local (06:00Z)
const obs: Obs[] = Array.from({ length: 50 }, (_, i) => {
  const utc = new Date(Date.parse('2026-12-01T15:30:00Z') + i * 1_800_000).toISOString();
  return { utc, temp_c: i === 29 ? 40.6 : 30, gust_kmh: null, rainSince9am: 0 };
});

await t('observed days need the whole local day covered; forecast at lead N is scored against them', () => {
  const od = observedDays(obs, newman.tz);
  assert.deepEqual(od.map((d) => [d.date, d.tmax]), [['2026-12-02', 40.6]]);
  const time = Array.from({ length: 48 }, (_, h) => `2026-12-0${h < 24 ? 2 : 3}T${String(h % 24).padStart(2, '0')}:00`);
  const pr: PreviousRuns = { ok: true, url: 'u', readAt: 't', time, temp: { 1: time.map((_, h) => (h === 14 ? 42 : 29)), 3: time.map(() => 35) }, precip: { 1: time.map(() => 0), 3: time.map(() => 0) }, error: null };
  assert.equal(forecastAtLead(pr, 1).get('2026-12-02')!.tmax, 42);
  const rows = accountability(pr, od, [], [1, 3]);
  assert.deepEqual(rows.map((r) => [r.lead, r.error_tmax]), [[1, 1.4], [3, -5.6]]);
  assert.deepEqual(maeByLead(rows), { lead_1d: { n: 1, mae_tmax: 1.4, mae_tmin: 1 }, lead_3d: { n: 1, mae_tmax: 5.6, mae_tmin: 5 } });
});

await t('ledger: a forecast recorded by an earlier run is re-checked once its day is observed', () => {
  const r = recheckLedger([{ site: 'newman-mine', issuedAt: '2026-11-29T00:00:00Z', issuedLocalDate: '2026-11-29', model: 'ecmwf_ifs025', date: '2026-12-02', temp_max_c: 41, temp_min_c: 25 }], 'newman-mine', observedDays(obs, newman.tz));
  assert.deepEqual(r.map((x) => [x.lead, x.error_tmax]), [[3, 0.4]]);
});

await t('runSite: three routed asks; a recorded-weather answer that does not check out buys one second opinion', async () => {
  const ans = (intent: string, fields: Record<string, unknown>, minerId: string): TypedAnswer => ({ intent, params: {}, ok: true, fields, fieldStatus: {}, minerId, costUsd: 0.01, latencyMs: 1 });
  const pinned: string[] = [];
  const buyer = createBuyer({
    budgetUsd: 1,
    askFn: async (intent) => intent === 'WEATHER_FORECAST_GENERAL' ? ans(intent, { location: 'Newman, Western Australia, Australia', temp_max_c: 42.5, temp_min_c: 27 }, '1')
      : intent === 'STORM_ALERT_GENERAL' ? ans(intent, { location: 'Newman, Western Australia, Australia', precipitation_mm: 1, peak_gust_kmh: 40 }, '2')
      : ans(intent, { location: 'Newman, California, United States', temp_max_c: 20 }, '3'),
    pinnedFn: async (m, intent) => { pinned.push(m); return ans(intent, { location: 'Newman, Western Australia, Australia', temp_max_c: 40.5 }, m); },
  });
  const forecast = { ok: true, url: 'u', readAt: 't', gridLat: null, gridLon: null, byModel: { ecmwf_ifs025: days([42.5, 43, 41]), gfs_seamless: days([42.1, 42.6, 40]) }, error: null };
  const run = await runSite(newman, buyer, [], {
    now: () => new Date('2026-12-02T22:00:00Z'), // 06:00 on 3 Dec in Perth; yesterday = 2 Dec
    readForecast: async () => ({ ...forecast, byModel: { ecmwf_ifs025: days([42.5, 43, 41], '2026-12-03'), gfs_seamless: days([42.1, 42.6, 40], '2026-12-03') } }),
    readObservations: async () => ({ ok: true, station: 'Newman Airport (BOM 94317)', url: 'u', readAt: 't', obs, error: null }),
    readPreviousRuns: async () => ({ ok: false, url: 'u', readAt: 't', time: [], temp: {}, precip: {}, error: 'offline' }),
  });
  assert.deepEqual(pinned, ['170041']);
  assert.equal(run.telegraph.find((c) => c.key === 'newman-mine-verify')!.result, 'wrong-place');
  assert.equal(run.telegraph.find((c) => c.key === 'newman-mine-verify-170041')!.result, 'agrees');
  assert.equal(run.decisions.find((d) => d.threshold === 'heat-stress')!.status, 'ACT');
  assert.equal(run.asks, 4); assert.equal(run.costUsd, 0.04);
  assert.equal(run.ledger.length, 4, 'days after today, both models');
});

console.log(`\n${passed} passed`);
