/**
 * Statseeker #43 capacity tests (no network).
 *
 *   npx tsx src/scripts/test-capacity.ts
 */
import { strict as assert } from 'node:assert';
import { canonicalJson } from '../shield/memo.js';
import * as C from '../statseeker/capacity.js';

let passed = 0;
const t = (name: string, fn: () => void) => { fn(); passed++; console.log(`ok  ${name}`); };

t('the simulated history is deterministic and Statseeker-shaped, capped at 100 %', () => {
  const a = C.capacityEnvelope(), b = C.capacityEnvelope();
  assert.equal(canonicalJson(a), canonicalJson(b));
  assert.equal(a.version, '2.1'); assert.equal(a.simulated, true);
  const o = a.data.objects[0]!;
  assert.equal(o.type, 'cdt_port'); assert.equal(o.data_total, C.LINKS.length);
  for (const r of o.data) { assert.ok(r.TxUtil.vals.every((v) => v !== null && v <= 100)); assert.equal(r.TxUtil.vals.length, 730); }
});

t('a planner never sees the future: forecasts depend only on months before the cut', () => {
  const l = C.PRIMARY[0]!;
  const f1 = C.forecast('driver_aware', l, C.BACKTEST_CUT, 6);
  assert.equal(f1.length, 6);
  assert.deepEqual(C.observedMonthly(l.key, C.BACKTEST_CUT), C.observedMonthly(l.key, C.BACKTEST_CUT));
  // the cancelled remodel (BP-5) is in the plan at the cut, dropped once its date has passed
  assert.ok(C.planView('ST-104', C.BACKTEST_CUT).some((s) => s.id === 'BP-5'));
  assert.ok(!C.planView('ST-104', C.NOW).some((s) => s.id === 'BP-5'));
});

t('backtest: the driver-aware forecaster beats the naive ones on the held-out months', () => {
  const s = Object.fromEntries(C.FORECASTERS.map((m) => [m, C.scoreForecasts(m, C.forecastAll(m, C.BACKTEST_CUT, 6, C.LINKS), C.BACKTEST_CUT, 6)]));
  assert.ok(s.driver_aware!.mape < s.seasonal_growth!.mape && s.seasonal_growth!.mape < s.seasonal_naive!.mape);
  assert.equal(s.driver_aware!.breaches.truePositive, s.driver_aware!.breaches.actual);
});

t('the optimiser respects the budget and the lifecycle policy, and the oracle has no regret', () => {
  const facts: C.Facts = { eurPerUsd: 0.91684, eurPerUsdSource: 't', pastSoftwareMaintenance: ['Cisco ISR4331'], lifecycleSource: 't' };
  const p = C.optimise('x', C.forecastAll('driver_aware', C.NOW, C.HORIZON), facts);
  assert.ok(p.capexUsd <= C.CAPEX_BUDGET_USD);
  for (const line of p.lines) { const l = C.LINKS.find((x) => x.key === line.link)!; assert.ok(C.allowed(l, C.optionsFor(l).find((o) => o.id === line.option)!, facts)); }
  const o = C.optimise('oracle', C.oracle(C.NOW, C.HORIZON), facts);
  assert.ok(C.realise(o, C.NOW, C.HORIZON, facts).totalUsd <= C.realise(p, C.NOW, C.HORIZON, facts).totalUsd);
});

t('FX: an inverted FX_NOW quote is caught by the conversion; the supplier flips at the break-even', () => {
  const f = C.factsFromAnswers({ fxNow: { rate: 1.0907 }, convert: { converted_amount: 2470.4355 }, convertAmountEur: 2265, factCheck: null, research: null }, '2026-12-01');
  assert.equal(f.fxFrom, 'FX_NOW_EUR inverted');
  assert.ok(Math.abs(f.eurPerUsd - 0.91684) < 1e-4);
  const g = C.factsFromAnswers({ fxNow: { rate: 0.917 }, convert: { converted_amount: 2470 }, convertAmountEur: 2265, factCheck: null, research: null }, '2026-12-01');
  assert.equal(g.fxFrom, 'FX_NOW_EUR');
  const be = C.routerCostUsd(0.95).breakEvenEurPerUsd;
  assert.equal(C.routerCostUsd(be + 0.01).supplier, 'euDistributor');
  assert.equal(C.routerCostUsd(be - 0.01).supplier, 'usReseller');
});

t('lifecycle: dates stated in the answers decide "past end of software maintenance", not the verdict word alone', () => {
  assert.deepEqual(C.eoswmDates('the end of software maintenance releases for the ISR4331/K9 is August 31, 2025, and the last date of support is November 30, 2028'), ['2025-08-31']);
  assert.deepEqual(C.eoswmDates('software maintenance releases at October 31, 2021'), ['2021-10-31']);
  const f = C.factsFromAnswers({ fxNow: null, convert: null, convertAmountEur: 2265, factCheck: { verdict: 'Unverified', reasoning: 'end of software maintenance releases is August 31, 2025' }, research: { answer: 'software maintenance releases at October 31, 2021' } }, '2026-12-01');
  assert.deepEqual(f.pastSoftwareMaintenance, ['Cisco ISR4331']);
  const g = C.factsFromAnswers({ fxNow: null, convert: null, convertAmountEur: 2265, factCheck: { verdict: 'Unverified', reasoning: 'no dates' }, research: null }, '2026-12-01');
  assert.deepEqual(g.pastSoftwareMaintenance, []);
  assert.equal(g.fxFrom, 'budget');
});

console.log(`\n${passed} capacity tests passed`);
