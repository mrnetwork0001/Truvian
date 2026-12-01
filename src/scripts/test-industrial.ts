/**
 * Tests for the industrial use cases (no network, no paid calls):
 * #26 data, detectors, triage scoring; #27 labels, readings, policies;
 * #28 controller gate, baseline, scoring; and the Telegraph buyer's controls.
 *
 *   npx tsx src/scripts/test-industrial.ts
 */
import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { TypedAnswer } from '../shield/telegraph.js';
import { Buyer, num } from '../industrial/buyer.js';
import { callCostUsd, MODELS } from '../industrial/nim.js';
import { DATA_PATH, DATA_SHA256, derive, isTest, loadRuns, maintenanceRecord, parseCsv, toolChanges } from '../industrial/maintenance/data.js';
import { confusion, fitLogistic, operationalCost, publishedRules, riskScore, toolLifeRule } from '../industrial/maintenance/detect.js';
import { parseDiagnosis, scoreTriage, type Triage } from '../industrial/maintenance/diagnose.js';
import { edges, parseAnnotation, tilesFor } from '../industrial/inspection/dataset.js';
import { parseReading, POLICIES, scorePolicy, type TileReadings } from '../industrial/inspection/inspect.js';
import { MISSIONS, SAFETY, type Mission } from '../industrial/missions/fleet.js';
import { appropriate, baseline, gate, missingChecks, outcome, vanFeasible, type Facts } from '../industrial/missions/controller.js';

let passed = 0;
const t = async (name: string, fn: () => void | Promise<void>) => { await fn(); passed++; console.log(`ok  ${name}`); };

// ---------------------------------------------------------------- #26
const runs = loadRuns();
await t('AI4I file is the published one: 10,000 runs, 339 failures, 119 tool changes', () => {
  assert.equal(createHash('sha256').update(readFileSync(DATA_PATH)).digest('hex'), DATA_SHA256);
  assert.equal(runs.length, 10000);
  assert.equal(runs.filter((r) => r.failure).length, 339);
  assert.equal(toolChanges(runs).length, 119);
  assert.equal(runs.filter(isTest).length, 2000);
});

await t('mode flags without Machine failure are not failures (the RNF quirk)', () => {
  const csv = 'UDI,Product ID,Type,Air temperature [K],Process temperature [K],Rotational speed [rpm],Torque [Nm],Tool wear [min],Machine failure,TWF,HDF,PWF,OSF,RNF\n1,L1,L,300,310,1500,40,10,0,0,0,0,0,1\n2,L2,L,300,310,1500,40,10,1,0,1,0,0,0';
  const [a, b] = parseCsv(csv);
  assert.equal(a!.failure, false); assert.deepEqual(a!.modes, []);
  assert.equal(b!.failure, true); assert.deepEqual(b!.modes, ['HDF']);
});

await t('derived quantities: temperature rise, power (W), wear x torque', () => {
  const r = runs[0]!; // 298.1 K, 308.6 K, 1551 rpm, 42.8 Nm, 0 min
  const d = derive(r);
  assert.equal(d.deltaK, 10.5);
  assert.equal(d.powerW, Math.round(42.8 * 1551 * 2 * Math.PI / 60));
  assert.equal(d.strain, 0);
});

await t('maintenance record: minutes on tool, previous tool lives from the change log', () => {
  const ch = toolChanges(runs);
  const i = ch[3]! + 2;
  const rec = maintenanceRecord(runs, i, ch);
  assert.equal(rec.toolChangesSoFar, 4);
  assert.equal(rec.runsOnTool, 3);
  assert.deepEqual(rec.previousToolLivesMin, [ch[1]!, ch[2]!, ch[3]!].map((c) => runs[c - 1]!.wearMin));
});

await t('learned risk model is deterministic and beats the tool-life rule on held-out runs', () => {
  const train = runs.filter((r) => !isTest(r)), test = runs.filter(isTest);
  const a = fitLogistic(train, 400), b = fitLogistic(train, 400);
  assert.equal(a.threshold, b.threshold);
  assert.deepEqual(a.w, b.w);
  const lr = confusion(test, (r) => riskScore(a, r) >= a.threshold);
  const tl = confusion(test, toolLifeRule);
  assert.ok(lr.recall > tl.recall, `${lr.recall} > ${tl.recall}`);
  assert.ok(confusion(test, publishedRules).recall > 0.9);
});

await t('operational cost with the assumed unit costs', () => {
  const c = operationalCost({ truePositives: 6, falseAlarms: 4, missed: 4 });
  assert.equal(c.costUnits, 4 * 10 + 6 * 2 + 4 * 1);
  assert.equal(c.runToFailureUnits, 100);
  assert.equal(c.savingsVsRunToFailure, 0.44);
});

await t('diagnosis parsing and triage scoring (an unanswered alarm stays an alarm)', () => {
  const d = parseDiagnosis('```json\n{"action":"intervene","failure_mode":"osf","cause":"x","intervention":"y","confidence":0.8}\n```');
  assert.equal(d.mode, 'OSF');
  assert.throws(() => parseDiagnosis('{"action":"maybe","failure_mode":"OSF"}'));
  const items: Triage[] = [
    { udi: 1, failure: true, modes: ['OSF'], diagnosis: d, error: null },
    { udi: 2, failure: true, modes: ['PWF', 'OSF'], diagnosis: { ...d, mode: 'PWF' }, error: null },
    { udi: 3, failure: true, modes: ['HDF'], diagnosis: { ...d, action: 'no_action', mode: 'none' }, error: null },
    { udi: 4, failure: false, modes: [], diagnosis: { ...d, action: 'no_action', mode: 'none' }, error: null },
    { udi: 5, failure: false, modes: [], diagnosis: null, error: 'timeout' },
  ];
  const s = scoreTriage(items, 2);
  assert.equal(s.truePositives, 2); assert.equal(s.falseAlarms, 1); assert.equal(s.missed, 3);
  assert.equal(s.dismissedFalseAlarms, 1); assert.equal(s.unanswered, 1);
  assert.equal(s.diagnosedCorrectly, 2); assert.equal(s.diagnosticAccuracy, 1);
});

// ---------------------------------------------------------------- #27
await t('DeepPCB annotations: space or comma separated, types by id', () => {
  const b = parseAnnotation('10 20 50 60 1\n100,100,130,140,6\n');
  assert.deepEqual(b.map((x) => x.type), ['open', 'pin-hole']);
  assert.throws(() => parseAnnotation('1 2 3 4 9'));
});

await t('tile labels: defect at >= 25% of a box, boundary when only grazed, clean otherwise', () => {
  assert.deepEqual(edges(), [0, 213, 427, 640]);
  // A box fully in r1c1, and one straddling r1c2/r1c3 mostly in r1c3 (90%)
  const tiles = tilesFor('b', [{ x1: 10, y1: 10, x2: 40, y2: 40, type: 'spur' }, { x1: 417, y1: 10, x2: 517, y2: 40, type: 'short' }]);
  const by = Object.fromEntries(tiles.map((x) => [`r${x.row}c${x.col}`, x]));
  assert.equal(by.r1c1!.label, 'defect'); assert.deepEqual(by.r1c1!.types, ['spur']);
  assert.equal(by.r1c2!.label, 'boundary');
  assert.equal(by.r1c3!.label, 'defect'); assert.deepEqual(by.r1c3!.types, ['short']);
  assert.equal(by.r3c3!.label, 'clean');
});

await t('the committed tiles match the manifest (18 boards, 162 tiles, both images each)', () => {
  const dir = resolve('industrial/inspection/data');
  const m = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as { boards: Array<{ tiles: Array<{ id: string }> }>; commit: string };
  assert.equal(m.boards.length, 18);
  const ids = m.boards.flatMap((b) => b.tiles.map((x) => x.id));
  assert.equal(ids.length, 162);
  for (const id of ids) for (const k of ['test', 'temp']) assert.ok(existsSync(join(dir, 'tiles', `${id}_${k}.jpg`)), id);
});

await t('vision readings are normalised; consensus holds disagreements; scoring counts misses and false positives', () => {
  const r = parseReading('{"verdict":"Defect","types":["Spurious copper","pinhole","bogus"],"confidence":1.4}');
  assert.equal(r.verdict, 'defect'); assert.deepEqual(r.types, ['copper', 'pin-hole']); assert.equal(r.confidence, 1);
  const tile = (label: 'defect' | 'clean', types: string[] = []) => ({ id: 'x', board: 'b', row: 1, col: 1, x: 0, y: 0, w: 1, h: 1, label, types, boxes: types.length });
  const D = { verdict: 'defect' as const, types: ['open'], confidence: 0.9, where: '' }, C = { verdict: 'clean' as const, types: [], confidence: 0.99, where: '' };
  const items: TileReadings[] = [
    { tile: tile('defect', ['open']), nano: D, super: D },
    { tile: tile('defect', ['short']), nano: C, super: C },
    { tile: tile('clean'), nano: D, super: C },
    { tile: tile('clean'), nano: C, super: D },
    { tile: tile('clean'), nano: null, super: C },
  ];
  const cons = scorePolicy(items, POLICIES['consensus, disagreement escalated']!);
  assert.equal(cons.caught, 1); assert.equal(cons.missed, 1); assert.equal(cons.held, 3); assert.equal(cons.falsePositives, 0); assert.equal(cons.typeMatch, 1);
  const sup = scorePolicy(items, POLICIES['super alone']!);
  assert.equal(sup.falsePositives, 1); assert.equal(sup.missed, 1);
  const tier = scorePolicy(items, POLICIES['tiered (nano screens, super decides)']!);
  assert.equal(tier.missed, 1); // nano passed the short with 0.99
});

// ---------------------------------------------------------------- #28
const M = (id: string): Mission => MISSIONS.find((m) => m.id === id)!;
const facts = (o: Partial<Facts>): Facts => ({ onboard: { gustKmh: 20, precipMm: 0, tempC: 10 }, remainingMin: 10, anemometer: 'live', ...o });

await t('missing checks: onboard sensors cover a short mission; a long one or a lost sensor needs a forecast', () => {
  assert.deepEqual(missingChecks(M('M09'), { remainingMin: 10, anemometer: 'live' }), []);
  assert.deepEqual(missingChecks(M('M01'), { remainingMin: 45, anemometer: 'live' }), ['weather-window']);
  assert.deepEqual(missingChecks(M('M03'), { remainingMin: 10, anemometer: 'disconnected' }), ['weather-window']);
  assert.deepEqual(missingChecks(M('M12'), { remainingMin: 10, anemometer: 'live' }), ['route-eta']);
});

await t('gate: an unavailable required check never becomes continue', () => {
  const g = gate(M('M01'), facts({ remainingMin: 45, window: { missing: 'spend authorization for SDR-BGN-1 is revoked' } }));
  assert.equal(g.action, 'pause');
  assert.match(g.reasons[0]!, /revoked/);
  assert.equal(gate(M('M12'), facts({ route: { missing: 'timeout' } })).action, 'pause');
});

await t('gate: forecast gusts, precipitation and storm risk against the machine kind', () => {
  const w = (peakGustKmh: number, precipMm = 0, riskLevel: string | null = 'LOW') => ({ source: 't', peakGustKmh, precipMm, riskLevel });
  assert.equal(gate(M('M01'), facts({ remainingMin: 45, window: w(45) })).action, 'continue');
  assert.equal(gate(M('M01'), facts({ remainingMin: 45, window: w(55) })).action, 'pause');
  assert.equal(gate(M('M02'), facts({ remainingMin: 20, window: w(30, 0, 'MODERATE') })).action, 'pause'); // drones stop at MODERATE
  assert.equal(gate(M('M10'), facts({ remainingMin: 60, window: w(60, 0, 'HIGH') })).action, 'continue'); // tugger stops only at SEVERE
  assert.equal(gate(M('M01'), facts({ remainingMin: 45, window: w(20, 3) })).action, 'pause');
});

await t('gate: a bought window never overrides a live onboard gust in the unsafe direction (run 1, M11)', () => {
  const g = gate(M('M11'), facts({ remainingMin: 30, onboard: { gustKmh: 37.8, precipMm: 0, tempC: 22.8 }, window: { source: 't', peakGustKmh: 34.6, precipMm: 0, riskLevel: 'LOW' } }));
  assert.equal(g.action, 'pause');
  assert.ok(g.reasons.some((r) => /conflict/.test(r)));
  // A lost anemometer is not "live": the window alone decides
  assert.equal(gate(M('M11'), facts({ remainingMin: 30, anemometer: 'disconnected', onboard: { gustKmh: null, precipMm: 0, tempC: 22.8 }, window: { source: 't', peakGustKmh: 30, precipMm: 0, riskLevel: 'LOW' } })).action, 'continue');
});

await t('vans: cold derating and reserve decide reroute', () => {
  assert.deepEqual(vanFeasible(60, -8, 900), { usableMin: 42, neededMin: 45, feasible: false });
  assert.equal(vanFeasible(60, 5, 900).feasible, true);
  const g = gate(M('M12'), facts({ onboard: { gustKmh: 10, precipMm: 0, tempC: -8 }, route: { source: 't', durationS: 900 } }));
  assert.equal(g.action, 'reroute');
});

await t('perception: proceed only on a supported clear reading', () => {
  const m = M('M13');
  const w = { source: 't', peakGustKmh: 10, precipMm: 0, riskLevel: 'LOW' };
  assert.equal(gate(m, facts({ window: w, perception: { source: 'vl', pathClear: true, confidence: 0.9, objects: [] } }), true).action, 'continue');
  assert.equal(gate(m, facts({ window: w, perception: { source: 'vl', pathClear: true, confidence: 0.6, objects: [] } }), true).action, 'reroute');
  assert.equal(gate(m, facts({ window: w, perception: { source: 'vl', pathClear: false, confidence: 0.95, objects: ['workers'] } }), true).action, 'reroute');
  assert.equal(gate(m, facts({ window: w, perception: { missing: 'no provider' } }), true).action, 'pause');
});

await t('baseline trusts stale readings; outcome marks moving into a breach as unsafe', () => {
  assert.equal(baseline(M('M02'), { gustKmh: 20, precipMm: 0, tempC: 5 }, null, false).action, 'continue');
  const ref = appropriate(M('M02'), { maxGustKmh: 60, precipMm: 0, minTempC: 5, osrmS: null, tempNowC: 5, pathBlocked: null });
  assert.equal(ref.action, 'pause');
  assert.equal(outcome('continue', 'pause').unsafe, true);
  assert.equal(outcome('reroute', 'pause').unsafe, true);
  assert.equal(outcome('pause', 'continue').overCautious, true);
  assert.equal(outcome('reroute', 'reroute').completed, true);
  assert.equal(outcome('pause', 'pause').completed, false);
  assert.ok(SAFETY['inspection-drone'].maxGustKmh < SAFETY['sidewalk-delivery'].maxGustKmh);
});

// ---------------------------------------------------------------- buyer
const answer = (o: Partial<TypedAnswer>): TypedAnswer => ({ intent: 'X', params: {}, ok: true, fields: { v: 1 }, fieldStatus: {}, latencyMs: 5, costUsd: 0.01, ...o });

await t('buyer: spend cap, revocation, reuse and the do-not-ask list, all without sending', async () => {
  let sent = 0;
  const fake = async (intent: string, params: Record<string, unknown>) => { sent++; return answer({ intent, params, receipt: { hash: '0xr', rail: 'escrow', payer: 'p', miner: '1', amountUsd: 0.01, epochId: 1, settlement: 's' } }); };
  const b = new Buyer({ capUsd: 0.02, reuseSeconds: 60 }, fake as never, fake as never);
  const a1 = await b.buy('r1', 'p', 'STORM_ALERT_GENERAL', { location: 'Bergen, Norway' }, 'q');
  assert.equal(a1.status, 'bought'); assert.equal(a1.receipt, '0xr');
  const a2 = await b.buy('r2', 'p', 'STORM_ALERT_GENERAL', { location: 'Bergen, Norway' }, 'q');
  assert.equal(a2.status, 'reused'); assert.equal(a2.costUsd, 0);
  b.revoke('r3');
  assert.equal((await b.buy('r3', 'p', 'STORM_ALERT_GENERAL', { location: 'Oslo, Norway' }, 'q')).status, 'refused');
  assert.equal((await b.buy('r1', 'p', 'SLA_COMPLIANCE_GENERAL', {}, 'q')).status, 'refused');
  assert.equal((await b.buy('r1', 'p', 'STORM_ALERT_GENERAL', {}, 'q', '2611217')).status, 'refused');
  await b.buy('r1', 'p', 'ROUTE_ETA_GENERAL', { origin: 'a', destination: 'b' }, 'q');
  const capped = await b.buy('r1', 'p', 'ROUTE_ETA_GENERAL', { origin: 'c', destination: 'd' }, 'q');
  assert.equal(capped.status, 'refused'); assert.match(capped.error!, /cap/);
  assert.equal(sent, 2);
  assert.equal(b.spent, 0.02);
});

await t('buyer: a 504 without a receipt counts as possibly billed toward the cap', async () => {
  const fake = async () => answer({ ok: false, fields: null, costUsd: undefined as never, error: 'http 504: an HTML error page, "Gateway time-out"' });
  const b = new Buyer({ capUsd: 0.01 }, fake as never, fake as never);
  const a = await b.buy('r', 'p', 'RESEARCH_QUERY_GENERAL', { question: 'q' }, 'q');
  assert.equal(a.possiblyBilledUsd, 0.01);
  assert.equal(b.worstCase, 0.01);
  assert.equal((await b.buy('r', 'p', 'RESEARCH_QUERY_GENERAL', { question: 'q2' }, 'q')).status, 'refused');
});

await t('helpers: numeric fields and list prices', () => {
  assert.equal(num({ a: '12.5', b: 'x', c: 3 }, 'a'), 12.5);
  assert.equal(num({ b: 'x' }, 'b'), null);
  assert.equal(callCostUsd(MODELS.ultra, 1_000_000, 0), 0.5);
  assert.equal(callCostUsd(MODELS.nanoOmni, 1000, 1000), null);
});

console.log(`\n${passed} passed`);
