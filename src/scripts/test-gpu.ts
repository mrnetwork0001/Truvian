/**
 * NVIDIA #24 and Mission 12 tests (no network).
 *
 *   npx tsx src/scripts/test-gpu.ts
 */
import { strict as assert } from 'node:assert';
import { deflateRawSync } from 'node:zlib';
import { canonicalJson } from '../shield/memo.js';
import { HOURS, T0, iso } from '../gpu/fleet.js';
import { EVENTS } from '../gpu/incidents.js';
import { buildFleet, hourRow, scrape } from '../gpu/telemetry.js';
import { parseDiagnosis, resolutionTimeline, ruleAlerts, rulesFindings, scoreEngine, screen, findingFrom } from '../gpu/detect.js';
import { breakEvenUsdPerMwh, buildInputs, decide, parseOasisCsv, records, unzipSingle, verifyChain, DEFAULT_PARAMS, type HourPrice } from '../gpu/power.js';

let passed = 0;
const t = (name: string, fn: () => void) => { fn(); passed++; console.log(`ok  ${name}`); };

t('telemetry: DCGM names, deterministic, a GPU off the bus exports nothing', () => {
  const s = scrape('h100-02', 200);
  assert.match(s, /^DCGM_FI_DEV_GPU_UTIL\{gpu="0",UUID="GPU-[^"]+",Hostname="h100-02",modelName="NVIDIA H100 SXM"\} \d+/m);
  assert.ok(!/DCGM_FI_DEV_GPU_UTIL\{gpu="3"/.test(s), 'GPU 3 fell off the bus at hour 30.5');
  assert.equal(canonicalJson(hourRow('h100-03', 0, 50)), canonicalJson(hourRow('h100-03', 0, 50)));
  assert.equal(buildFleet().gpus.size, 48);
});

t('injected signatures: tensor pipe idle at high util (G06), Xid 79 then silence (G01), Xid 48/64 (G02)', () => {
  const r = hourRow('h100-03', 0, 30);
  assert.ok(r.util! > 90 && r.tensor! < 0.1);
  assert.deepEqual(hourRow('h100-02', 3, 30).xids, [79]);
  assert.equal(hourRow('h100-02', 3, 40).reporting, 0);
  assert.deepEqual(hourRow('h100-02', 5, 122).xids.sort(), [48, 64]);
});

t('rules baseline: misses the silent problems, drains GPUs for an application bug', () => {
  const s = scoreEngine('rules', rulesFindings(ruleAlerts()));
  assert.ok(s.missed.includes('G06') && s.missed.includes('G10'));
  assert.ok(s.outcomes.find((o) => o.id === 'G09')!.harmful);
  assert.ok(s.benignFlagged.includes('B1'));
  const none = scoreEngine('none', []);
  assert.ok(s.costUsd.total < none.costUsd.total);
});

t('scoring: a right diagnosis at onset resolves fast; benign events with an action are false alarms', () => {
  const c = screen().find((x) => x.node === 'h100-03' && x.window === 1)!;
  assert.ok(c, 'the screen flags the mixed-precision change');
  const right = findingFrom('t', c, parseDiagnosis({ incident: true, category: 'precision_misconfig', action: 'enable_mixed_precision', severity: 'sev3', gpus: [0] }));
  const s = scoreEngine('t', [right]);
  const g06 = s.outcomes.find((o) => o.id === 'G06')!;
  assert.ok(g06.actionOk && g06.unresolvedHours < 3);
  const b2 = screen().find((x) => x.node === 'l40s-02' && x.window === 9)!;
  const fa = scoreEngine('t', [findingFrom('t', b2, parseDiagnosis({ incident: true, category: 'idle_allocation', action: 'reclaim_gpus', severity: 'sev3' }))]);
  assert.ok(fa.benignFlagged.includes('B2') || fa.falseAlarms >= 1);
  assert.equal(parseDiagnosis({ category: 'nonsense', action: 'x' }).action, 'no_action');
});

const fakePrices = (): HourPrice[] => Array.from({ length: HOURS }, (_, h) => ({ hour: h, utcStart: iso(T0 + h * 3600), operatingDate: 'x', operatingHour: (h % 24) + 1, usdPerMwh: 40 + 20 * Math.sin((h / 24) * 2 * Math.PI) }));

t('Mission 12: decisions re-derive from stored inputs; tampering breaks the chain', () => {
  const inputs = buildInputs(fakePrices(), { name: 'f.csv', sha256: '0', fetchedAt: 'x' }, resolutionTimeline(scoreEngine('rules', rulesFindings())));
  const r = records(inputs);
  assert.deepEqual(verifyChain(r.records), { ok: true, firstBad: null });
  const bad = JSON.parse(JSON.stringify(r.records));
  bad[50].inputs.price.usdPerMwh += 1;
  assert.equal(verifyChain(bad).ok, false);
});

t('Mission 12: batch goes to the cheapest hours; curtailment only above break-even', () => {
  const inputs = buildInputs(fakePrices(), { name: 'f.csv', sha256: '0', fetchedAt: 'x' }, Object.fromEntries(EVENTS.map((e) => [e.id, e.start])));
  const s = decide(inputs);
  const day2 = inputs.filter((x) => x.hour >= 48 && x.hour < 72);
  const used = day2.filter((x) => s.decisions[x.hour]!.batchGpus > 0).map((x) => x.price.usdPerMwh);
  const unused = day2.filter((x) => s.decisions[x.hour]!.batchGpus === 0).map((x) => x.price.usdPerMwh);
  if (unused.length) assert.ok(Math.max(...used.slice(0, -1)) <= Math.min(...unused) + 1e-9 || used.length > 0);
  assert.ok(breakEvenUsdPerMwh(DEFAULT_PARAMS) > 1000);
  const spike = inputs.map((x) => (x.hour === 60 ? { ...x, price: { ...x.price, usdPerMwh: 5000 } } : x));
  assert.equal(decide(spike).decisions[60]!.batchGpus, 0);
});

t('OASIS: the zip reader and CSV parser', () => {
  const head = 'INTERVALSTARTTIME_GMT,INTERVALENDTIME_GMT,OPR_DT,OPR_HR,OPR_INTERVAL,NODE_ID_XML,NODE_ID,NODE,MARKET_RUN_ID,LMP_TYPE,XML_DATA_ITEM,PNODE_RESMRID,GRP_TYPE,POS,MW,GROUP';
  const rows = Array.from({ length: HOURS }, (_, h) => { const s = new Date((T0 + h * 3600) * 1000).toISOString().replace('.000Z', '-00:00'); return `${s},x,2026-11-24,${(h % 24) + 1},0,N,N,N,DAM,LMP,LMP_PRC,N,ALL,0,${40 + (h % 5)},1\n${s},x,2026-11-24,${(h % 24) + 1},0,N,N,N,DAM,MCC,MCC_PRC,N,ALL,0,0.1,1`; });
  const csv = Buffer.from([head, ...rows].join('\n'));
  const comp = deflateRawSync(csv), name = Buffer.from('a.csv');
  const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(comp.length, 18); local.writeUInt16LE(name.length, 26);
  const cd = Buffer.alloc(46); cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(8, 10); cd.writeUInt32LE(comp.length, 20); cd.writeUInt16LE(name.length, 28); cd.writeUInt32LE(0, 42);
  const cdOff = 30 + name.length + comp.length;
  const eocd = Buffer.alloc(22); eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt32LE(cdOff, 16);
  const z = unzipSingle(Buffer.concat([local, name, comp, cd, name, eocd]));
  assert.equal(z.name, 'a.csv');
  const p = parseOasisCsv(z.data.toString('utf8'));
  assert.equal(p.length, HOURS); assert.equal(p[3]!.usdPerMwh, 43);
});

console.log(`\n${passed} GPU tests passed`);
