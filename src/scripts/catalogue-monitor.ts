/**
 * Catalogue change monitor for localised listings and ads (ByteDance use case #35).
 *
 *   npx tsx src/scripts/catalogue-monitor.ts [campaigns/localised/<run>]
 *
 * Reads a localisation run, collects every figure its accepted assets state
 * (a supply rate, a local-currency conversion) and the fact each came from,
 * re-buys those facts from Telegraph once each, and flags every asset whose
 * figure no longer holds within the creative watch's tolerance (0.25 points
 * for a rate, 2% for an exchange rate). A fact with no usable answer leaves
 * the asset unverified, never "current". It flags; it does not rewrite: run
 * the localisation again (or the creative watch) for the flagged assets.
 *
 * Output: campaigns/localised/monitor/<time>.json (with its sha256).
 */
import 'dotenv/config';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { askTypedIntent, type TypedAnswer } from '../shield/telegraph.js';
import { memoDigest } from '../shield/memo.js';
import { AAVE_BRIEF, factFrom } from '../shield/commerce/adCampaign.js';
import { assetVerdict, fxPer1000, judgeStated, type LocaliseReport } from '../shield/commerce/localise.js';

const root = resolve('campaigns/localised');
const runDir = resolve(process.argv[2] ?? join(root, readdirSync(root).filter((d) => /^\d{4}-/.test(d)).sort().at(-1) ?? ''));
const { report } = JSON.parse(readFileSync(join(runDir, 'report.json'), 'utf8')) as { report: LocaliseReport };
const startedAt = new Date().toISOString();
const watched = report.assets.filter((a) => a.accepted);
const keys = [...new Set(watched.flatMap((a) => a.stated.map((s) => s.key)))];
console.error(`monitor ${runDir}: ${watched.length} accepted asset(s), ${keys.length} fact(s): ${keys.join(', ')}`);

async function buy(key: string): Promise<{ key: string; value: number | null; note: string | null; answer: TypedAnswer }> {
  const y = AAVE_BRIEF.research.find((s) => s.key === key);
  if (y) {
    const a = await askTypedIntent(y.intent, y.params, y.label);
    const f = factFrom(y, a.ok ? a.fields : null, { minerId: null, minerName: null, receipt: null, signal: null, costUsd: null, error: null });
    return { key, value: f.value, note: f.note, answer: a };
  }
  const cur = key.replace(/^fx-usd-/, '').toUpperCase() as 'EUR' | 'JPY' | 'BRL';
  const a = await askTypedIntent('CURRENCY_EXCHANGE_CONVERT', { from_currency: 'USD', to_currency: cur, amount: 1000 }, `1000 USD in ${cur}`);
  const r = a.ok ? fxPer1000(cur, a.fields?.converted_amount) : { value: null, note: a.error ?? 'no answer' };
  return { key, value: r.value, note: r.note, answer: a };
}

// Two asks in flight at most
const bought: Awaited<ReturnType<typeof buy>>[] = [];
for (let i = 0; i < keys.length; i += 2) bought.push(...(await Promise.all(keys.slice(i, i + 2).map(buy))));
const now = new Map(bought.map((b) => [b.key, b.value]));
for (const b of bought) console.error(`  ${b.key}: ${b.value ?? 'none'} ${b.note ?? ''} (${b.answer.minerName ?? b.answer.error})`);

const assets = watched.map((a) => {
  const results = judgeStated(a.stated, now);
  const verdict = assetVerdict(results);
  console.error(`  ${a.id}: ${verdict}${verdict !== 'current' ? ` (${results.filter((r) => r.status !== 'holds').map((r) => r.text).join('; ')})` : ''}`);
  return { id: a.id, market: a.market, kind: a.kind, verdict, results };
});
const out = {
  version: 'truvian-catalogue-monitor/1', startedAt, finishedAt: new Date().toISOString(), run: runDir.split('/').slice(-2).join('/'),
  facts: bought.map((b) => ({
    key: b.key, value: b.value, note: b.note, minerId: b.answer.minerId ?? null, minerName: b.answer.minerName ?? null, receipt: b.answer.receipt?.hash ?? null,
    signal: b.answer.signalHash ? `https://devnode.telegraphprotocol.com/engine/v1/signal/${b.answer.signalHash}` : null, costUsd: b.answer.costUsd ?? null, error: b.answer.ok ? null : b.answer.error ?? null,
  })),
  assets,
  summary: { watched: assets.length, current: assets.filter((a) => a.verdict === 'current').length, outdated: assets.filter((a) => a.verdict === 'outdated').length, unverified: assets.filter((a) => a.verdict === 'unverified').length, telegraphUsd: Number(bought.reduce((t, b) => t + (b.answer.costUsd ?? 0), 0).toFixed(4)) },
};
const dir = join(root, 'monitor');
mkdirSync(dir, { recursive: true });
const file = join(dir, `${startedAt.replace(/[:.]/g, '-')}.json`);
writeFileSync(file, JSON.stringify({ monitor: out, sha256: memoDigest(out) }, null, 2));
console.error(`monitor: ${out.summary.current} current, ${out.summary.outdated} outdated, ${out.summary.unverified} unverified; Telegraph $${out.summary.telegraphUsd} -> ${file}`);
