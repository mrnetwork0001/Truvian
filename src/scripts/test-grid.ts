/**
 * Tests for the grid power price miner (src/live/grid.ts, GRID_POWER_PRICE_GENERAL).
 *
 *   npx tsx src/scripts/test-grid.ts          offline: names, times, the OASIS files captured in
 *                                             src/scripts/fixtures/grid/, the queue and the HTTP statuses
 *   LIVE=1 npx tsx src/scripts/test-grid.ts   also real CAISO OASIS reads (about 6 s apart)
 *
 * Fixtures are OASIS PRC_LMP DAM replies read on 23 Dec 2026:
 *   oasis-dam-np15-2026-12-22.zip          TH_NP15_GEN-APND, 2026-12-22T08:00Z to 2026-12-23T08:00Z
 *   oasis-dam-hubs-dlaps-2026-11-01.zip    SP15, ZP26 and the four DLAPs over the 25-hour operating day 1 Nov 2026
 *   oasis-no-data.zip                      the XML error OASIS sends for a node it does not price
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { LiveInputError, LiveNotFoundError } from '../live/common.js';
import {
  OasisHttpError, aliasKey, defaultOasisFetch, gridPrice, oasisUrl, pacificSpan, parseIntervalStart, parseNode, parseOasisReply, setOasisFetch, toSixDecimals, unzipSingle, type LmpRow,
} from '../live/grid.js';
import { buildLiveMiner } from '../live/miner.js';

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

const fixture = (name: string) => readFileSync(new URL(`./fixtures/grid/${name}`, import.meta.url));
const NP15 = fixture('oasis-dam-np15-2026-12-22.zip');
const DST = fixture('oasis-dam-hubs-dlaps-2026-11-01.zip');
const NO_DATA = fixture('oasis-no-data.zip');
const ms = (iso: string) => Date.parse(iso);

// ---------------------------------------------------------------- names

await test('everyday names resolve through the alias table', () => {
  const id = (s: string) => parseNode(s).id;
  assert.equal(id('NP15'), 'TH_NP15_GEN-APND');
  assert.equal(id('np-15'), 'TH_NP15_GEN-APND');
  assert.equal(id('CAISO NP15 hub'), 'TH_NP15_GEN-APND');
  assert.equal(id('North of Path 15'), 'TH_NP15_GEN-APND');
  assert.equal(id('TH_NP15_GEN'), 'TH_NP15_GEN-APND');
  assert.equal(id('SP15 hub'), 'TH_SP15_GEN-APND');
  assert.equal(id('SP 15 trading hub'), 'TH_SP15_GEN-APND');
  assert.equal(id('ZP26'), 'TH_ZP26_GEN-APND');
  assert.equal(id('PG&E DLAP'), 'DLAP_PGAE-APND');
  assert.equal(id('PG and E'), 'DLAP_PGAE-APND');
  assert.equal(id('Pacific Gas and Electric'), 'DLAP_PGAE-APND');
  assert.equal(id('DLAP_PGAE'), 'DLAP_PGAE-APND');
  assert.equal(id('SCE'), 'DLAP_SCE-APND');
  assert.equal(id('Southern California Edison'), 'DLAP_SCE-APND');
  assert.equal(id('SDG&E'), 'DLAP_SDGE-APND');
  assert.equal(id('San Diego Gas & Electric'), 'DLAP_SDGE-APND');
  assert.equal(id('VEA'), 'DLAP_VEA-APND');
  assert.equal(id('California ISO SP15'), 'TH_SP15_GEN-APND');
  assert.equal(aliasKey('PG&E DLAP'), 'PGANDE');
  assert.match(parseNode('SP15 hub').resolvedFrom!, /read as TH_SP15_GEN-APND/);
  assert.equal(parseNode('TH_SP15_GEN-APND').resolvedFrom, null);
});

await test('CAISO node IDs pass through verbatim; anything else is refused', () => {
  assert.deepEqual(parseNode('th_np15_gen-apnd'), { id: 'TH_NP15_GEN-APND', label: 'NP15 trading hub, North of Path 15', resolvedFrom: null });
  assert.equal(parseNode('ELAP_PACE-APND').id, 'ELAP_PACE-APND');
  assert.equal(parseNode('TH_PACE_GEN-APND').id, 'TH_PACE_GEN-APND');
  assert.equal(parseNode('POD_OAK C_7_UNIT 1-APND').id, 'POD_OAK C_7_UNIT 1-APND');
  assert.equal(parseNode('KEARNY_7_B1').label, null);
  assert.throws(() => parseNode(''), LiveInputError);
  assert.throws(() => parseNode('x'.repeat(121)), LiveInputError);
  // Ambiguous or non-CAISO names are not guessed.
  for (const s of ['PGE', 'PACE', 'ERCOT North', 'Germany', 'CAISO', 'PJM West Hub']) assert.throws(() => parseNode(s), LiveNotFoundError, s);
});

// ---------------------------------------------------------------- times

await test('interval_start is an instant floored to its hour', () => {
  assert.equal(parseIntervalStart('2026-12-22T19:00:00Z').startMs, ms('2026-12-22T19:00:00Z'));
  assert.equal(parseIntervalStart('2026-12-22T19:00Z').startMs, ms('2026-12-22T19:00:00Z'));
  assert.equal(parseIntervalStart('2026-12-22 19:00:00 UTC').startMs, ms('2026-12-22T19:00:00Z'));
  assert.equal(parseIntervalStart('2026-12-22T11:00:00-08:00').startMs, ms('2026-12-22T19:00:00Z'));
  assert.equal(parseIntervalStart('2026-12-22T11:00:00-0800').startMs, ms('2026-12-22T19:00:00Z'));
  assert.equal(parseIntervalStart('2026-12-23T00:30:00+05:30').startMs, ms('2026-12-22T19:00:00Z'));
  assert.equal(parseIntervalStart('2026-12-22T19:00:00.000Z').flooredNote, null);
  const inside = parseIntervalStart('2026-12-22T19:45:10Z');
  assert.equal(inside.startMs, ms('2026-12-22T19:00:00Z'));
  assert.match(inside.flooredNote!, /inside the hourly interval starting 2026-12-22T19:00:00Z/);
  const naive = parseIntervalStart('2026-12-22T19:00:00');
  assert.equal(naive.startMs, ms('2026-12-22T19:00:00Z'));
  assert.match(naive.zoneNote!, /read as UTC/);
  assert.equal(parseIntervalStart('2026-12-22T19:00:00Z').zoneNote, null);
  for (const s of ['', '2026-12-22', '2026-02-30T10:00:00Z', '2026-12-22T24:00:00Z', 'yesterday at noon', '22/12/2026 19:00', '1766430000']) {
    assert.throws(() => parseIntervalStart(s), LiveInputError, s);
  }
});

await test('Pacific clock for the interval, across both daylight-saving changes', () => {
  assert.equal(pacificSpan(ms('2026-12-22T19:00:00Z')), '11:00-12:00 PST');
  assert.equal(pacificSpan(ms('2026-07-01T19:00:00Z')), '12:00-13:00 PDT');
  assert.equal(pacificSpan(ms('2026-11-01T08:00:00Z')), '01:00-01:00 PDT/PST');
  assert.equal(pacificSpan(ms('2026-11-01T09:00:00Z')), '01:00-02:00 PST');
  assert.equal(pacificSpan(ms('2026-03-08T09:00:00Z')), '01:00-03:00 PST/PDT');
});

await test('prices keep at most 6 decimals, rounded on the digits', () => {
  assert.equal(toSixDecimals('41.95243'), 41.95243);
  assert.equal(toSixDecimals('-0.31571'), -0.31571);
  assert.equal(toSixDecimals('0'), 0);
  assert.equal(toSixDecimals('1000'), 1000);
  assert.equal(toSixDecimals('1.2345675'), 1.234568);
  assert.equal(toSixDecimals('-1.2345675'), -1.234568);
  assert.equal(toSixDecimals('0.0000004'), 0);
  assert.equal(toSixDecimals('0.0000005'), 0.000001);
  assert.equal(toSixDecimals('19.9999995'), 20);
  assert.throws(() => toSixDecimals('12,5'));
});

await test('the OASIS query', () => {
  assert.equal(oasisUrl('TH_NP15_GEN-APND', ms('2026-12-22T00:00:00Z'), ms('2026-12-23T00:00:00Z')),
    'https://oasis.caiso.com/oasisapi/SingleZip?queryname=PRC_LMP&market_run_id=DAM&version=12&resultformat=6&startdatetime=20261222T00:00-0000&enddatetime=20261223T00:00-0000&node=TH_NP15_GEN-APND');
  assert.match(oasisUrl('POD_OAK C_7_UNIT 1-APND', 0, 1), /node=POD_OAK%20C_7_UNIT%201-APND$/);
});

// ---------------------------------------------------------------- the captured OASIS files

await test('NP15 fixture: 24 hourly totals with their components', () => {
  assert.match(unzipSingle(NP15).name, /^20261222_20261223_PRC_LMP_DAM_.*_v12\.csv$/);
  const r = parseOasisReply(NP15);
  assert.equal(r.kind, 'rows');
  if (r.kind !== 'rows') return;
  assert.equal(r.rows.length, 24);
  assert.ok(r.rows.every((x) => x.node === 'TH_NP15_GEN-APND' && x.endMs - x.startMs === 3_600_000));
  const noon = r.rows.find((x) => x.startMs === ms('2026-12-22T19:00:00Z'))!;
  assert.deepEqual(noon, {
    node: 'TH_NP15_GEN-APND', startMs: ms('2026-12-22T19:00:00Z'), endMs: ms('2026-12-22T20:00:00Z'), operatingDate: '2026-12-22', operatingHour: 12,
    lmp: '33.91192', energy: '22.3352', congestion: '11.30423', loss: '0.27249', ghg: '0',
  });
  // The total is the sum of its parts in every hour, within CAISO's rounding (one unit in the 5th decimal per part).
  for (const x of r.rows) {
    const sum = [x.energy, x.congestion, x.loss, x.ghg].reduce((a, v) => a + Math.round(Number(v) * 1e5), 0);
    assert.ok(Math.abs(sum - Math.round(Number(x.lmp) * 1e5)) <= 2, `${new Date(x.startMs).toISOString()}: parts ${sum} vs total ${x.lmp}`);
  }
  // Rows are sorted by node then time even though OASIS sends them out of order.
  assert.deepEqual(r.rows.map((x) => x.operatingHour), Array.from({ length: 24 }, (_, i) => i + 1));
});

await test('DST fixture: the repeated 01:00 hour is hour ending 25, stamped by its own GMT start', () => {
  const r = parseOasisReply(DST);
  assert.equal(r.kind, 'rows');
  if (r.kind !== 'rows') return;
  const nodes = [...new Set(r.rows.map((x) => x.node))];
  assert.deepEqual(nodes, ['DLAP_PGAE-APND', 'DLAP_SCE-APND', 'DLAP_SDGE-APND', 'DLAP_VEA-APND', 'TH_SP15_GEN-APND', 'TH_ZP26_GEN-APND']);
  for (const n of nodes) {
    const rows: LmpRow[] = r.rows.filter((x) => x.node === n);
    assert.equal(rows.length, 25, n);
    assert.equal(rows.find((x) => x.startMs === ms('2026-11-01T08:00:00Z'))!.operatingHour, 2, n);
    assert.equal(rows.find((x) => x.startMs === ms('2026-11-01T09:00:00Z'))!.operatingHour, 25, n);
    assert.equal(rows.find((x) => x.startMs === ms('2026-11-01T10:00:00Z'))!.operatingHour, 3, n);
  }
  const sdge = r.rows.filter((x) => x.node === 'DLAP_SDGE-APND');
  assert.equal(sdge.find((x) => x.startMs === ms('2026-11-01T09:00:00Z'))!.lmp, '55.56112');
});

await test('no-data fixture: OASIS error 1000', () => {
  assert.deepEqual(parseOasisReply(NO_DATA), { kind: 'error', code: '1000', description: 'No data returned for the specified selection', file: unzipSingle(NO_DATA).name });
  assert.throws(() => parseOasisReply(Buffer.from('<html>maintenance</html>')), /not a zip/);
});

// ---------------------------------------------------------------- gridPrice over the fixtures

const calls: string[] = [];
const serve = (buf: Buffer) => setOasisFetch(async (url) => { calls.push(url); return buf; }, 20);

await test('gridPrice answers from the published row, number first', async () => {
  serve(NP15);
  calls.length = 0;
  const d = await gridPrice({ node_or_zone: 'NP15', interval_start: '2026-12-22T19:00:00Z' });
  assert.equal(d.lmp_usd_per_mwh, 33.91192);
  assert.equal(d.node_or_zone, 'TH_NP15_GEN-APND');
  assert.equal(d.market, 'day-ahead');
  assert.equal(d.interval_start, '2026-12-22T19:00:00Z');
  assert.equal(d.interval_end, '2026-12-22T20:00:00Z');
  assert.equal(d.currency, 'USD');
  assert.equal(d.lmp_published, '33.91192');
  assert.deepEqual(d.components_usd_per_mwh, { energy: 22.3352, congestion: 11.30423, loss: 0.27249, ghg: 0 });
  assert.equal(d.operating_hour_ending, 12);
  assert.equal(d.pacific_interval, '11:00-12:00 PST');
  assert.match(d.answer, /^\$33\.91192 per MWh: the CAISO day-ahead locational marginal price at TH_NP15_GEN-APND/);
  assert.match(d.answer, /California ISO OASIS/);
  assert.match(d.answer, /"NP15" read as TH_NP15_GEN-APND/);
  assert.ok(d.brief.length <= 80, d.brief);
  assert.equal(d.sources[0]!.url, oasisUrl('TH_NP15_GEN-APND', ms('2026-12-22T00:00:00Z'), ms('2026-12-23T00:00:00Z')));
  assert.equal(calls.length, 1);
  // A second hour of the same node and UTC day comes from the cache.
  const later = await gridPrice({ node_or_zone: 'TH_NP15_GEN-APND', interval_start: '2026-12-22T15:00:00-08:00' });
  assert.equal(later.interval_start, '2026-12-22T23:00:00Z');
  assert.equal(later.lmp_usd_per_mwh, 38.20412);
  assert.deepEqual(later.interpretation, []);
  assert.equal(calls.length, 1);
});

await test('identical OASIS data gives byte-identical scored fields', async () => {
  const scored = (d: Awaited<ReturnType<typeof gridPrice>>) => JSON.stringify([d.lmp_usd_per_mwh, d.node_or_zone, d.market, d.interval_start, d.currency]);
  serve(NP15);
  const a = await gridPrice({ node_or_zone: 'TH_NP15_GEN-APND', interval_start: '2026-12-22T10:00:00Z' });
  await new Promise((r) => setTimeout(r, 5));
  serve(NP15); // fresh cache, later read_at
  const b = await gridPrice({ node_or_zone: 'th_np15_gen-apnd', interval_start: '2026-12-22T10:20:00Z' });
  assert.equal(scored(a), scored(b));
  assert.equal(scored(a), '[41.95243,"TH_NP15_GEN-APND","day-ahead","2026-12-22T10:00:00Z","USD"]');
});

await test('gridPrice: no data, missing hour, bad market, future interval, broken upstream', async () => {
  serve(NO_DATA);
  await assert.rejects(gridPrice({ node_or_zone: 'NOT_A_NODE', interval_start: '2026-12-22T19:00:00Z' }), LiveNotFoundError);
  serve(NP15); // the file holds only TH_NP15_GEN-APND, so another node has no row
  await assert.rejects(gridPrice({ node_or_zone: 'SP15', interval_start: '2026-12-22T19:00:00Z' }), /no day-ahead price for TH_SP15_GEN-APND/);
  await assert.rejects(gridPrice({ node_or_zone: 'NP15', interval_start: '2026-12-22T19:00:00Z', market: 'real-time' }), LiveInputError);
  assert.equal((await gridPrice({ node_or_zone: 'NP15', interval_start: '2026-12-22T19:00:00Z', market: 'DAM' })).lmp_usd_per_mwh, 33.91192);
  calls.length = 0;
  await assert.rejects(gridPrice({ node_or_zone: 'NP15', interval_start: new Date(Date.now() + 72 * 3_600_000).toISOString() }), /not published yet/);
  assert.equal(calls.length, 0, 'a far-future interval must not reach OASIS');
  setOasisFetch(async () => Buffer.from('not a zip'), 20);
  await assert.rejects(gridPrice({ node_or_zone: 'NP15', interval_start: '2026-12-22T19:00:00Z' }), /could not be read/);
});

await test('the queue: one request at a time, spaced from the last one ending; 429 retried once', async () => {
  const log: Array<[string, number]> = [];
  setOasisFetch(async (url) => { log.push(['start', Date.now()]); await new Promise((r) => setTimeout(r, 30)); log.push(['end', Date.now()]); return url.includes('20261101') ? DST : NP15; }, 60);
  const [x, y] = await Promise.all([
    gridPrice({ node_or_zone: 'NP15', interval_start: '2026-12-22T19:00:00Z' }),
    gridPrice({ node_or_zone: 'SDGE', interval_start: '2026-11-01T09:00:00Z' }),
    gridPrice({ node_or_zone: 'NP15', interval_start: '2026-12-22T20:00:00Z' }), // same node-day: shares the first request
  ]);
  assert.equal(x.lmp_usd_per_mwh, 33.91192);
  assert.equal(y.lmp_usd_per_mwh, 55.56112);
  assert.equal(y.operating_hour_ending, 25);
  assert.deepEqual(log.map((l) => l[0]), ['start', 'end', 'start', 'end']);
  assert.ok(log[2]![1] - log[1]![1] >= 55, `second request started ${log[2]![1] - log[1]![1]} ms after the first ended`);
  let n = 0;
  setOasisFetch(async () => { n++; if (n === 1) throw new OasisHttpError(429); return NP15; }, 20);
  assert.equal((await gridPrice({ node_or_zone: 'NP15', interval_start: '2026-12-22T19:00:00Z' })).lmp_usd_per_mwh, 33.91192);
  assert.equal(n, 2);
  setOasisFetch(async () => { throw new OasisHttpError(503); }, 20);
  await assert.rejects(gridPrice({ node_or_zone: 'NP15', interval_start: '2026-12-22T19:00:00Z' }), /HTTP 503/);
});

// ---------------------------------------------------------------- the server

const app = buildLiveMiner({ logger: false });

await test('HTTP: 200 with answer first, 400, 404, 502, health', async () => {
  serve(NP15);
  const ok = await app.inject({ method: 'GET', url: '/intel/grid/price?node_or_zone=TH_NP15_GEN-APND&interval_start=2026-12-22T19:00:00Z' });
  assert.equal(ok.statusCode, 200);
  assert.equal(Object.keys(ok.json())[0], 'answer');
  assert.equal(ok.json().lmp_usd_per_mwh, 33.91192);
  const post = await app.inject({ method: 'POST', url: '/intel/grid/price', payload: { node_or_zone: 'NP15', interval_start: '2026-12-22T19:00:00Z' } });
  assert.equal(post.statusCode, 200);
  assert.equal(post.json().lmp_usd_per_mwh, 33.91192);
  for (const url of ['/intel/grid/price', '/intel/grid/price?node_or_zone=NP15', '/intel/grid/price?node_or_zone=NP15&interval_start=2026-12-22', '/intel/grid/price?interval_start=2026-12-22T19:00:00Z']) {
    const r = await app.inject({ method: 'GET', url });
    assert.equal(r.statusCode, 400, `${url} -> ${r.statusCode}`);
    assert.match(r.json().answer, /^Not answered/);
  }
  const unknown = await app.inject({ method: 'GET', url: '/intel/grid/price?node_or_zone=ERCOT%20North&interval_start=2026-12-22T19:00:00Z' });
  assert.equal(unknown.statusCode, 404);
  serve(NO_DATA);
  assert.equal((await app.inject({ method: 'GET', url: '/intel/grid/price?node_or_zone=NOT_A_NODE&interval_start=2026-12-22T19:00:00Z' })).statusCode, 404);
  setOasisFetch(async () => { throw new OasisHttpError(500); }, 20);
  const down = await app.inject({ method: 'GET', url: '/intel/grid/price?node_or_zone=NP15&interval_start=2026-12-22T19:00:00Z' });
  assert.equal(down.statusCode, 502);
  assert.equal(down.json().error, 'UPSTREAM_UNAVAILABLE');
  const health = (await app.inject({ method: 'GET', url: '/intel/grid/health' })).json();
  assert.deepEqual(health, { ok: true, endpoint: '/intel/grid/price', intents: ['GRID_POWER_PRICE_GENERAL'], sources: ['California ISO OASIS PRC_LMP, day-ahead market (DAM)'] });
});

await test('the app serves the grid YAML descriptor byte for byte', async () => {
  const local = readFileSync(new URL('../../telegraph/truvian-grid-price-miner.yaml', import.meta.url));
  const sha12 = createHash('sha256').update(local).digest('hex').slice(0, 12);
  const res = await app.inject({ method: 'GET', url: `/intel/yaml/truvian-grid-price-miner-${sha12}.yaml` });
  assert.equal(res.statusCode, 200, `served copy for sha ${sha12} missing: copy the YAML to telegraph/served/`);
  assert.equal(createHash('sha256').update(res.rawPayload).digest('hex').slice(0, 12), sha12);
});

// ---------------------------------------------------------------- live

if (process.env.LIVE === '1') {
  setOasisFetch(defaultOasisFetch);
  const get = async (url: string, status = 200) => {
    const res = await app.inject({ method: 'GET', url });
    assert.equal(res.statusCode, status, `${url} -> ${res.statusCode} ${res.body.slice(0, 200)}`);
    return res.json();
  };
  await test('live: OASIS agrees with the captured NP15 file (a published price is final)', async () => {
    const d = await get('/intel/grid/price?node_or_zone=TH_NP15_GEN-APND&interval_start=2026-12-22T19:00:00Z');
    assert.equal(d.lmp_usd_per_mwh, 33.91192);
    assert.equal(d.operating_hour_ending, 12);
  });
  await test('live: the DST hour ending 25 at the PG&E DLAP', async () => {
    const d = await get(`/intel/grid/price?node_or_zone=${encodeURIComponent('PG&E')}&interval_start=2026-11-01T01:00:00-08:00`);
    assert.equal(d.node_or_zone, 'DLAP_PGAE-APND');
    assert.equal(d.interval_start, '2026-11-01T09:00:00Z');
    assert.equal(d.operating_hour_ending, 25);
    assert.ok(d.lmp_usd_per_mwh > -2000 && d.lmp_usd_per_mwh < 20000);
  });
  await test('live: SP15 matches the captured fixture for the same hour', async () => {
    const r = parseOasisReply(DST);
    const want = r.kind === 'rows' ? r.rows.find((x) => x.node === 'TH_SP15_GEN-APND' && x.startMs === ms('2026-11-01T20:00:00Z'))!.lmp : '';
    const d = await get('/intel/grid/price?node_or_zone=SP15&interval_start=2026-11-01T20:00:00Z');
    assert.equal(d.lmp_published, want);
  });
  await test('live: a node CAISO does not price is a 404', async () => {
    await get('/intel/grid/price?node_or_zone=NOT_A_NODE&interval_start=2026-12-22T19:00:00Z', 404);
  });
}

await app.close();
if (failures.length) {
  console.error(`${passed} passed, ${failures.length} failed:\n  ${failures.join('\n  ')}`);
  process.exit(1);
}
console.log(`${passed} passed`);
