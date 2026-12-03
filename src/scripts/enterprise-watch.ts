/**
 * Run the continuous enterprise intelligence watch (Tencent use case #02).
 *
 *   npx tsx src/scripts/enterprise-watch.ts                         one cycle
 *   ENTERPRISE_WATCH_CYCLES=1000 ENTERPRISE_WATCH_MINUTES=360 npx tsx src/scripts/enterprise-watch.ts
 *
 * Each cycle buys four Telegraph answers per company (sanctions, registry,
 * regulatory filings, news) from Truvian's escrow at about $0.01 each, compares
 * them with the last cycle, and sends each significant event to the decision
 * investigation desk (POST /api/investigate on SHIELD_URL, authorised with
 * SHIELD_INTERNAL_KEY), which returns a signed memo with the recommendation.
 * Reports go to enterprise/runs/ (ENTERPRISE_WATCH_DIR). The watchlist is
 * ENTERPRISE_WATCHLIST (a JSON file of {company, jurisdiction, role}) or the default.
 */
import 'dotenv/config';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { askTypedIntent, type TypedAnswer } from '../shield/telegraph.js';
import { briefFor, DEFAULT_COMPANIES, events, snapshotFrom, type CycleReport, type Snapshot, type WatchedCompany } from '../shield/commerce/enterpriseWatch.js';

const dir = resolve(process.env.ENTERPRISE_WATCH_DIR ?? 'enterprise/runs');
mkdirSync(dir, { recursive: true });
const cycles = Math.max(1, Number(process.env.ENTERPRISE_WATCH_CYCLES) || 1);
const minutes = Math.max(5, Number(process.env.ENTERPRISE_WATCH_MINUTES) || 360);
const shield = (process.env.SHIELD_URL ?? 'https://truvian.xyz').replace(/\/+$/, '');
const internalKey = process.env.SHIELD_INTERNAL_KEY?.trim() ?? '';
const watchlist: WatchedCompany[] = process.env.ENTERPRISE_WATCHLIST
  ? (JSON.parse(readFileSync(process.env.ENTERPRISE_WATCHLIST, 'utf8')) as WatchedCompany[])
  : DEFAULT_COMPANIES;

function lastReport(): CycleReport | null {
  const files = readdirSync(dir).filter((f) => /^ent-.*\.json$/.test(f)).sort();
  const last = files[files.length - 1];
  return last ? (JSON.parse(readFileSync(join(dir, last), 'utf8')) as CycleReport) : null;
}

const ev = (a: TypedAnswer) => ({
  minerId: a.minerId ?? null, receipt: a.receipt?.hash ?? null,
  signal: a.signalHash ? `https://devnode.telegraphprotocol.com/engine/v1/signal/${a.signalHash}` : null,
  costUsd: a.costUsd ?? null, error: a.ok ? null : (a.error ?? 'no answer').slice(0, 200),
});

async function watchOne(w: WatchedCompany): Promise<{ snap: Snapshot; answers: TypedAnswer[] }> {
  const [sanctions, registry, filings, news] = await Promise.all([
    askTypedIntent('SANCTIONS_SCREENING_MATCH_GENERAL', { name: w.company }, `Is ${w.company} on a sanctions list?`),
    askTypedIntent('CORPORATE_REGISTRY_LOOKUP_GENERAL', { company: w.company, jurisdiction: w.jurisdiction }, `Registry record of ${w.company} (${w.jurisdiction})`),
    askTypedIntent('REGULATORY_FILING_MONITOR_GENERAL', { entity: w.company, period: 'last 30 days' }, `Regulatory filings by ${w.company} in the last 30 days`),
    askTypedIntent('NEWS_SEARCH_GENERAL', { query: `${w.company} lawsuit OR investigation OR sanctions OR fine OR bankruptcy` }, `Recent adverse news about ${w.company}`),
  ]);
  const snap = snapshotFrom(w, { sanctions: sanctions.fields, registry: registry.fields, filings: filings.fields, news: news.fields },
    { sanctions: ev(sanctions), registry: ev(registry), filings: ev(filings), news: ev(news) });
  return { snap, answers: [sanctions, registry, filings, news] };
}

// The subject is always the watched company as named on the watchlist: a registry answer can name another entity (2 Dec)
async function investigate(brief: string, s: Snapshot) {
  if (!internalKey) return { memoId: null, recommendation: null, url: null, error: 'SHIELD_INTERNAL_KEY is not set, so no investigation was opened' };
  try {
    const res = await fetch(`${shield}/api/investigate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${internalKey}` },
      body: JSON.stringify({ brief, subject: { entity: s.company, jurisdiction: s.jurisdiction, purpose: 'continuous enterprise monitoring' } }),
      signal: AbortSignal.timeout(280_000),
    });
    const body = (await res.json()) as { id?: string; url?: string; memo?: { recommendation?: string }; message?: string };
    if (!res.ok || !body.id) return { memoId: null, recommendation: null, url: null, error: `${res.status}: ${body.message ?? 'no memo'}` };
    return { memoId: body.id, recommendation: body.memo?.recommendation ?? null, url: `${shield}/api/work/${body.id}`, error: null };
  } catch (err) {
    return { memoId: null, recommendation: null, url: null, error: err instanceof Error ? err.message : String(err) };
  }
}

async function cycle(): Promise<void> {
  const startedAt = new Date().toISOString();
  const previous = lastReport();
  const results: Array<{ snap: Snapshot; answers: TypedAnswer[] }> = [];
  for (const w of watchlist) results.push(await watchOne(w)); // one company at a time keeps the escrow's ask slots free for the desks
  const companies = results.map((r) => r.snap);
  const found = events(companies, previous?.companies ?? null);
  const investigations: CycleReport['investigations'] = [];
  // One investigation per company, covering every significant event it raised this cycle
  for (const s of companies) {
    const es = found.filter((x) => x.investigate && x.company === s.company);
    if (es.length === 0) continue;
    investigations.push({ company: s.company, kinds: es.map((x) => x.kind), ...(await investigate(briefFor(es, s), s)) });
  }
  const all = results.flatMap((r) => r.answers);
  const report: CycleReport = {
    version: 'truvian-enterprise-watch/1', startedAt, finishedAt: new Date().toISOString(), companies, events: found, investigations,
    comparedWith: previous?.startedAt ?? null,
    cost: { answers: all.length, answered: all.filter((a) => a.ok).length, telegraphUsd: Number(all.reduce((t, a) => t + (a.costUsd ?? 0), 0).toFixed(4)) },
  };
  const file = join(dir, `ent-${startedAt.replace(/[:.]/g, '-')}.json`);
  writeFileSync(file, JSON.stringify(report, null, 2));
  for (const s of companies) console.error(`  ${s.company}: sanctioned=${s.sanctioned} active=${s.registryActive} filings=${s.filingCount}`);
  for (const e of found) console.error(`  [${e.severity}] ${e.text}`);
  for (const i of investigations) console.error(`  investigation ${i.company}: ${i.recommendation ?? i.error} ${i.url ?? ''}`);
  console.error(`cycle ${startedAt}: ${report.cost.answered}/${report.cost.answers} answered, $${report.cost.telegraphUsd}; ${found.length} events, ${investigations.length} investigations -> ${file}`);
}

for (let i = 0; i < cycles; i++) {
  await cycle();
  if (i < cycles - 1) await new Promise((r) => setTimeout(r, minutes * 60_000));
}
