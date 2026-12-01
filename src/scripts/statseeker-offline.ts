/**
 * The deterministic parts of the Statseeker product, with no network: the
 * rules baseline on every incident, the #42 providers that need no model, and
 * the #44 contract engine and uptime-report baseline. Prints a summary.
 *
 *   npx tsx src/scripts/statseeker-offline.ts
 */
import { INCIDENTS } from '../statseeker/incidents.js';
import { buildCase } from '../statseeker/telemetry.js';
import { baselineDiagnose, scoreDiagnosis, summarise } from '../statseeker/diagnose.js';
import { buildHistory, evaluateAlarms, forecastAlarms, precursorAlarms, staticThresholdAlarms, tunePrecursor, TRAIN_END, HISTORY_END } from '../statseeker/predict.js';
import { CLAIMS, adjudicate, uptimeReportBaseline } from '../statseeker/contracts.js';

const scores = INCIDENTS.map((inc) => {
  const d = baselineDiagnose(inc, buildCase(inc));
  const s = scoreDiagnosis(inc, d);
  console.log(inc.id, d.rootCause, '|', d.priority, inc.truth.priority, '|', d.affectedServices.join(','), '|', JSON.stringify(s));
  return s;
});
console.log('baseline', summarise(scores));
const h = buildHistory();
const p = tunePrecursor(h);
const test = { from: Date.parse(TRAIN_END) / 1000, to: Date.parse(HISTORY_END) / 1000 };
console.log('tuned', p.k, p.m, JSON.stringify(p.trainScore));
for (const [n, a] of [['static', staticThresholdAlarms(h)], ['forecast', forecastAlarms(h)], ['precursor', precursorAlarms(h, p)]] as const) console.log(n, JSON.stringify(evaluateAlarms(a, test)));
for (const c of CLAIMS) {
  const a = adjudicate(c), b = uptimeReportBaseline(c);
  console.log(c.id, c.truth.outcome, c.truth.creditUsd, '| engine', a.outcome, a.creditUsd, '| uptime', b.outcome, b.creditUsd);
}
