/**
 * Mission 06 site days-to-impact: one run over every site.
 *
 *   DOTENV_CONFIG_PATH=/path/.env npx tsx src/scripts/sites-run.ts
 *   SITES_ONLY=newman-mine SITES_BUDGET_USD=0.05 npx tsx src/scripts/sites-run.ts
 *
 * For each site: reads two independent models (ECMWF IFS, GFS via Open-Meteo),
 * the station's observations (BOM or NWS) and the models' previous runs; buys
 * three Telegraph answers (72 h forecast, 72 h storm risk, yesterday's recorded
 * weather) plus a second opinion when the recorded weather does not check out;
 * decides ACT / WATCH / CLEAR per threshold; scores the forecasts made 1, 2, 3
 * and 5 days earlier against the station; and re-checks the forecasts that
 * earlier runs recorded in sites/runs/forecast-ledger.jsonl.
 *
 * Writes sites/runs/<time>.json (signed like every memo) and appends this
 * run's forecasts to the ledger. Sites and thresholds are examples (see
 * src/sites/sites.ts); every forecast, observation and answer is live.
 */
import 'dotenv/config';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { signAnyMemo } from '../shield/memo.js';
import { escrowLedger } from '../shield/telegraph.js';
import { createBuyer } from '../treasury/buyer.js';
import { SITES } from '../sites/sites.js';
import { runSite, type SiteRun } from '../sites/run.js';
import { placeMatches, type LedgerForecast } from '../sites/impact.js';
import { rejudge } from '../sites/decide.js';
import { KNOWN_ISSUES } from '../consumerCheck/trust.js';

const dir = resolve('sites/runs');
mkdirSync(dir, { recursive: true });

if (process.env.SITES_REJUDGE) {
  // Re-judge a recorded run under the current rules; buys nothing.
  const src = resolve(process.env.SITES_REJUDGE);
  const recorded = JSON.parse(readFileSync(src, 'utf8')) as { report: { runs: SiteRun[] }; signature: { sha256: string } };
  const out = recorded.report.runs.map((r) => {
    const site = SITES.find((s) => s.id === r.site.id) ?? r.site;
    const { checks, decisions } = rejudge(r.impacts, r.telegraph, (e) => placeMatches(site, e));
    return { site: r.site.id, checks, decisions, before: r.decisions.map((d) => ({ threshold: d.threshold, status: d.status })) };
  });
  const report = {
    kind: 'truvian.sites.rejudge',
    of: { file: src.split('/').slice(-3).join('/'), sha256: recorded.signature.sha256 },
    at: new Date().toISOString(),
    changes: [
      'a location echo must name the site\'s state or country when it names more than the town (src/sites/impact.ts placeMatches): "Newman, California, United States" is not Newman, WA',
      'a Telegraph answer far from both models is reported as doubtful and not used; it holds a near-term impact at WATCH (src/sites/decide.ts)',
    ],
    runs: out,
  };
  const file = src.replace(/\.json$/, '-rejudged.json');
  writeFileSync(file, JSON.stringify({ report, signature: await signAnyMemo(report) }, null, 2) + '\n');
  for (const r of out) for (const d of r.decisions) console.log(`${r.site.padEnd(17)} ${d.threshold.padEnd(14)} ${(r.before.find((b) => b.threshold === d.threshold)?.status ?? '').padEnd(5)} -> ${d.status.padEnd(5)} ${d.why.slice(1).join(' | ')}`);
  console.log(`wrote ${file}`);
  process.exit(0);
}
const ledgerFile = join(dir, 'forecast-ledger.jsonl');
const prior: LedgerForecast[] = existsSync(ledgerFile)
  ? readFileSync(ledgerFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as LedgerForecast)
  : [];

const only = (process.env.SITES_ONLY ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const sites = only.length ? SITES.filter((s) => only.includes(s.id)) : SITES;
const budget = Number(process.env.SITES_BUDGET_USD ?? 0.16);
const log = (s: string) => console.error(s);
const buyer = createBuyer({ budgetUsd: budget, maxInFlight: 2, log });
const startedAt = new Date().toISOString();
const escrowBefore = await escrowLedger();

const runs: SiteRun[] = [];
for (const site of sites) {
  log(`site ${site.id}`);
  const r = await runSite(site, buyer, prior);
  for (const d of r.decisions) log(`  ${d.status.padEnd(5)} ${d.threshold}: ${d.action}`);
  runs.push(r);
}
const escrowAfter = await escrowLedger();

const alerts = runs.flatMap((r) => r.decisions.filter((d) => d.status !== 'CLEAR'));
const spent = buyer.spentUsd();
const attempted = buyer.bought.filter((b) => !b.error?.startsWith('not asked')).length;
const report = {
  kind: 'truvian.sites.run',
  mission: 'Telegraph Season II Mission 06 (Resources & Agriculture), route 1: site days-to-impact',
  startedAt,
  finishedAt: new Date().toISOString(),
  note: 'Sites are example operator sites at real towns; thresholds are example operator rules. Forecasts, observations and Telegraph answers are live. No action was taken on any site.',
  sources: {
    models: 'Open-Meteo forecast API, models ecmwf_ifs025 and gfs_seamless (https://open-meteo.com/en/docs)',
    previousRuns: 'Open-Meteo previous-runs API (https://open-meteo.com/en/docs/previous-runs-api)',
    observations: 'Bureau of Meteorology station observations (© Commonwealth of Australia), US NWS api.weather.gov station observations',
  },
  telegraph: {
    budgetUsd: budget, spentUsd: spent, asks: buyer.bought.length, worstCaseUsd: Number((attempted * 0.01).toFixed(2)),
    escrowSpentBeforeUsd: escrowBefore?.spentUsd ?? null, escrowSpentAfterUsd: escrowAfter?.spentUsd ?? null,
    escrowNote: "the escrow is shared with Truvian's other apps; spentUsd sums this run's receipts, worstCaseUsd counts every ask made at $0.01 in case failed asks were billed",
  },
  measures: {
    alerts: alerts.length,
    act: alerts.filter((a) => a.status === 'ACT').length,
    watch: alerts.filter((a) => a.status === 'WATCH').length,
    costPerAlertUsd: alerts.length ? Number((spent / alerts.length).toFixed(4)) : null,
    telegraphChecks: Object.fromEntries(['agrees', 'disagrees', 'unanswered', 'unchecked', 'wrong-place'].map((k) => [k, runs.flatMap((r) => r.telegraph).filter((c) => c.result === k).length])),
  },
  knownIssues: KNOWN_ISSUES.filter((k) => k.intent.startsWith('WEATHER')),
  runs,
};
const signature = await signAnyMemo(report);
const file = join(dir, `${startedAt.replace(/[:.]/g, '-')}.json`);
writeFileSync(file, JSON.stringify({ report, signature }, null, 2) + '\n');
for (const r of runs) for (const f of r.ledger) appendFileSync(ledgerFile, JSON.stringify(f) + '\n');

for (const r of runs) {
  console.log(`\n${r.site.name} (today ${r.localToday}, $${r.costUsd.toFixed(2)}, ${r.asks} asks)`);
  for (const d of r.decisions) console.log(`  ${d.status.padEnd(5)} ${d.threshold.padEnd(14)} ${d.daysToImpact ?? '-'} d  ${d.why[0]}`);
  for (const c of r.telegraph) console.log(`  tg ${c.intent.padEnd(32)} ${String(c.minerId).padEnd(10)} ${c.field.padEnd(17)} ${String(c.answered).padEnd(7)} ref ${String(c.reference).padEnd(7)} ${c.result}`);
  console.log(`  forecast error by lead (station obs): ${JSON.stringify(r.accountability.maeByLead)}; ledger re-checks: ${r.ledgerRechecks.length}`);
}
console.log(`\nspent $${spent} (worst case $${report.telegraph.worstCaseUsd}) on ${report.telegraph.asks} asks; ${alerts.length} alerts; wrote ${file}`);
