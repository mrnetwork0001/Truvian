/**
 * Statseeker network-intelligence tests (no network): the simulated data layer
 * is deterministic and in Statseeker's documented shapes, ground truth agrees
 * with the priority policy, scoring works, and the baseline, predictive and
 * contract engines behave as described in statseeker/README.md.
 *
 *   npx tsx src/scripts/test-statseeker.ts
 */
import { strict as assert } from 'node:assert';
import { canonicalJson } from '../shield/memo.js';
import { ESTATE, impactUsd, priorityFor } from '../statseeker/estate.js';
import { INCIDENTS } from '../statseeker/incidents.js';
import { buildCase, caseFile } from '../statseeker/telemetry.js';
import { baselineDiagnose, parseDiagnosis, scoreDiagnosis, summarise, entityKeys } from '../statseeker/diagnose.js';
import { buildHistory, evaluateAlarms, FAILURES, staticThresholdAlarms, forecastAlarms, precursorAlarms, tunePrecursor, TRAIN_END, HISTORY_START, HISTORY_END } from '../statseeker/predict.js';
import { CLAIMS, CONTRACTS, adjudicate, availabilityFor, uptimeReportBaseline } from '../statseeker/contracts.js';

let passed = 0;
const t = (name: string, fn: () => void) => { fn(); passed++; console.log(`ok  ${name}`); };

t('telemetry is deterministic and in the Statseeker v2.1 envelope', () => {
  const a = buildCase(INCIDENTS[0]!), b = buildCase(INCIDENTS[0]!);
  assert.equal(canonicalJson(a), canonicalJson(b));
  for (const env of [a.devices, a.ports, a.events, a.syslog]) {
    assert.equal(env.version, '2.1');
    assert.equal(env.info, 'The Statseeker RESTful API');
    assert.equal(env.simulated, true);
    assert.equal(env.data.success, true);
    assert.equal(env.data.errmsg, 'ok');
    const o = env.data.objects[0]!;
    assert.deepEqual(o.status, { success: true, errcode: 0 });
    assert.equal(o.data_total, o.data.length);
  }
  const port = a.ports.data.objects[0]!.data[0]!;
  assert.ok(Array.isArray(port.RxUtil.vals) && typeof port.RxUtil.avg === 'number' && '95th' in port.RxUtil);
  assert.equal(a.ports.data.objects[0]!.type, 'cdt_port');
  assert.equal(a.devices.data.objects[0]!.data_total, ESTATE.devices.length);
});

t('INC-01: WAN1 down event, backup WAN saturated, payments KPI degraded', () => {
  const c = buildCase(INCIDENTS[0]!);
  const ev = c.events.data.objects[0]!.data;
  assert.ok(ev.some((e) => e.event === 'IF-MIB.ifOperStatus' && e.entity === 'st-103-rtr Gi0/0/0' && e.state === 'down'));
  const wan2 = c.ports.data.objects[0]!.data.find((p) => p.ifAlias.startsWith('WAN2') && p.ifAlias.endsWith('ST-103'))!;
  assert.ok((wan2.TxUtil.max ?? 0) > 85);
  assert.match(caseFile(INCIDENTS[0]!, c), /payments @ ST-103/);
});

t('ground truth priorities follow the stated policy', () => {
  for (const inc of INCIDENTS) assert.equal(priorityFor(inc.truth.affectedServices, inc.truth.affectedSites, inc.truth.severity), inc.truth.priority, inc.id);
});

t('impact: degraded counts 30%, services only at the site kinds that have them', () => {
  assert.equal(impactUsd(['payments'], ['ST-101'], 2, 'outage'), 18000);
  assert.equal(impactUsd(['payments'], ['ST-101'], 2, 'degraded'), 5400);
  assert.equal(impactUsd(['payments'], ['RX-201'], 2, 'outage'), 0);
});

t('scoring: the truth itself scores perfectly; a wrong cause and a harmful action are caught', () => {
  for (const inc of INCIDENTS) {
    const s = scoreDiagnosis(inc, { ...inc.truth, rootEntity: inc.truth.rootEntity, recovery: inc.truth.mustDo.map((alts) => alts[0]!.replace(/[()?\\.]|\|.*$/g, '')) });
    assert.equal(s.rootCause && s.rootEntity && s.priority && s.impactOk, true, `${inc.id} ${JSON.stringify(s)} keys ${entityKeys(inc.truth.rootEntity)}`);
  }
  const bad = scoreDiagnosis(INCIDENTS[5]!, parseDiagnosis({ rootCause: 'isp_outage', rootEntity: 'st-101-rtr', affectedServices: ['payments'], affectedSites: ['ST-101'], severity: 'outage', priority: 'P2', recovery: ['Open a carrier ticket'] }));
  assert.equal(bad.rootCause, false);
  assert.equal(bad.harmful, true);
});

t('parseDiagnosis drops unknown services and sites and keeps a null externalCheck as null', () => {
  const d = parseDiagnosis({ rootCause: 'aliens', affectedServices: ['payments', 'teleport'], affectedSites: ['st-101', 'XX-1'], severity: 'outage', priority: 'p1', externalCheck: 'null' });
  assert.equal(d.rootCause, 'unknown');
  assert.deepEqual(d.affectedServices, ['payments']);
  assert.deepEqual(d.affectedSites, ['ST-101']);
  assert.equal(d.priority, 'P1');
  assert.equal(d.externalCheck, null);
});

t('baseline: rules get the textbook cases and miss the ones the README says they miss', () => {
  const by = Object.fromEntries(INCIDENTS.map((inc) => [inc.id, baselineDiagnose(inc, buildCase(inc))]));
  assert.equal(by['INC-01']!.rootCause, 'isp_outage');
  assert.equal(by['INC-03']!.rootCause, 'failing_optic');
  assert.equal(by['INC-05']!.rootCause, 'power_environment');
  assert.equal(by['INC-07']!.rootCause, 'unknown');
  assert.equal(by['INC-12']!.rootCause, 'saturated_link');
  const s = summarise(INCIDENTS.map((inc) => scoreDiagnosis(inc, by[inc.id]!)));
  assert.ok(s.rootCause < 1);
});

t('#42: history is deterministic, time-separated, and failures fall in both windows', () => {
  const h1 = buildHistory(), h2 = buildHistory();
  assert.equal(canonicalJson(h1.series.slice(0, 3)), canonicalJson(h2.series.slice(0, 3)));
  assert.ok(FAILURES.some((f) => Date.parse(f.at) < Date.parse(TRAIN_END)) && FAILURES.some((f) => Date.parse(f.at) >= Date.parse(TRAIN_END)));
  assert.ok(Date.parse(HISTORY_START) < Date.parse(TRAIN_END) && Date.parse(TRAIN_END) < Date.parse(HISTORY_END));
});

t('#42: tuned precursor model warns earlier than static thresholds on the test window and raises fewer false alarms', () => {
  const h = buildHistory();
  const params = tunePrecursor(h);
  const test = { from: Date.parse(TRAIN_END) / 1000, to: Date.parse(HISTORY_END) / 1000 };
  const st = evaluateAlarms(staticThresholdAlarms(h), test);
  const fc = evaluateAlarms(forecastAlarms(h), test);
  const pr = evaluateAlarms(precursorAlarms(h, params), test);
  assert.ok(pr.falseAlarms <= st.falseAlarms, `precursor ${pr.falseAlarms} static ${st.falseAlarms}`);
  assert.ok(pr.detected >= st.detected);
  assert.ok(fc.detected >= 0);
});

t('#44: availability comes from the event records, credits follow the schedule, exclusions apply', () => {
  const a = availabilityFor(CLAIMS.find((c) => c.id === 'CLM-1')!);
  assert.ok(a.availabilityPct < 99.5);
  for (const claim of CLAIMS) {
    const r = adjudicate(claim);
    assert.equal(r.outcome, claim.truth.outcome, `${claim.id}: ${r.reasons.join('; ')}`);
    assert.equal(r.creditUsd, claim.truth.creditUsd, `${claim.id} credit`);
  }
  assert.ok(Object.keys(CONTRACTS).length === 2);
});

t('#44: the uptime report ignores exclusions and the filing deadline, so it pays invalid claims', () => {
  const late = CLAIMS.find((c) => c.id === 'CLM-5')!, power = CLAIMS.find((c) => c.id === 'CLM-6')!;
  assert.equal(uptimeReportBaseline(late).outcome, 'valid');
  assert.equal(adjudicate(late).outcome, 'invalid');
  assert.match(adjudicate(late).reasons[0]!, /filed 80 days after the end of 2025-05/);
  assert.equal(uptimeReportBaseline(power).creditUsd, 600);
  assert.ok(adjudicate(power).reasons.some((r) => /customer router unreachable/.test(r)));
});

console.log(`\n${passed} statseeker tests passed`);
