/**
 * Run example cases through the live Case Desk code path (the same function POST /api/case serves).
 *   npx tsx src/scripts/case-desk-try.ts IC-3 SO-3
 * Each case buys real Telegraph answers (about $0.01 each) and makes Hunyuan calls.
 */
import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { normalizeCaseDeskRequest, runCaseDesk } from '../shield/commerce/caseDesk.js';

for (const id of process.argv.slice(2)) {
  const c = JSON.parse(readFileSync(`cases/files/${id}.json`, 'utf8'));
  const m = await runCaseDesk(normalizeCaseDeskRequest({ type: c.type, title: c.title, document: c.document }));
  console.log(`${id}: designed ${c.expected} -> ${m.recommendation} | ${Math.round(m.latencyMs / 1000)} s | Telegraph $${m.cost.telegraphUsd} (${m.facts.length} asks, ${m.cost.failedRequests} failed) | model $${m.cost.llmUsd?.toFixed(4)} | checks ${JSON.stringify(m.checks)}`);
  for (const f of m.facts) console.log(`   round ${f.round} ${f.intent}: ${f.ok ? `answered by ${f.minerName ?? f.minerId}` : `FAILED ${(f.error ?? '').slice(0, 90)}`}`);
  console.log(`   reasons: ${m.reasons.slice(0, 2).join(' | ').slice(0, 300)}`);
}
