/**
 * Truvian's evaluator on the three deliverables of the job-10 order
 * (Ethereum use case #53): correct, incorrect (sanctions flipped) and
 * incomplete (sanctions left out). Each is checked by runVerifyWork, the same
 * code that judges ACP jobs: claims checked against answers Truvian buys from
 * Telegraph itself, fixed rules, a signed memo.
 *
 *   npx tsx src/scripts/erc8183-evaluate.ts
 *
 * Output: agentic-commerce/evaluations/<time>.json: per deliverable its bytes,
 * keccak256 (what `submit` puts on chain), the verdict, and the memo whose
 * sha256 becomes the bytes32 `reason` of `complete` or `reject`. Nothing is
 * sent on chain here; src/scripts/erc8183-plan.ts prepares and dry-runs that.
 */
import 'dotenv/config';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { keccak256, toBytes } from 'viem';
import { canonicalJson, signAnyMemo } from '../shield/memo.js';
import { normalizeVerifyRequest, runVerifyWork } from '../shield/commerce/verifyWork.js';
import { escrowLedger } from '../shield/telegraph.js';
import { deliverable, ORDER, settlementFor, type Fixture } from '../agentCommerce/erc8183.js';
import { isBannedMiner } from '../treasury/buyer.js';

process.env.SHIELD_VERIFY_BUDGET_USD ??= '0.06';
const startedAt = new Date().toISOString();
const dir = resolve('agentic-commerce/evaluations');
mkdirSync(dir, { recursive: true });
const before = await escrowLedger();
const out = [];
for (const kind of ['correct', 'incorrect', 'incomplete'] as Fixture[]) {
  const d = deliverable(kind);
  const bytes = canonicalJson(d);
  const req = normalizeVerifyRequest({
    task: ORDER.ask,
    requirements: [{ kind: 'registry', entity: ORDER.entity }, { kind: 'sanctions', entity: ORDER.entity }],
    deliverable: { claims: d.claims },
    worker: `demo provider (fixture: ${kind})`,
  });
  const memo = await runVerifyWork(req);
  // Never use an answer from a miner on the do-not-ask list as evidence: refuse the whole evaluation.
  const banned = (memo.purchases as unknown as Array<{ minerId?: string; minerName?: string }>).filter((p) => isBannedMiner(p.minerId, p.minerName));
  if (banned.length) throw new Error(`${kind}: an answer came from a banned miner (${banned.map((p) => p.minerId).join(', ')}); evaluation discarded, nothing written`);
  const signed = await signAnyMemo(memo);
  const onChain = settlementFor(memo.verdict);
  console.error(`  ${kind}: ${memo.verdict} (${memo.verdictRule}) -> ${onChain}; ${memo.purchases.length} purchase(s)`);
  out.push({
    fixture: kind, deliverable: d, deliverableBytes: bytes, deliverableKeccak256: keccak256(toBytes(bytes)),
    verdict: memo.verdict, rule: memo.verdictRule, onChain,
    reasonBytes32: `0x${signed.sha256}`, memo, memoSignature: signed.signature, memoSigner: signed.signer, memoMessage: signed.message,
  });
}
const after = await escrowLedger();
const record = { version: 'truvian-erc8183-evaluations/1', startedAt, finishedAt: new Date().toISOString(), order: ORDER, note: 'The three deliverables are test fixtures written for this demonstration (demoFixture in each). The evaluation is real: Telegraph answers bought on this run, checked by the same code that judges ACP jobs.', evaluations: out, escrowSpent: { before: before?.spentUsd ?? null, after: after?.spentUsd ?? null } };
const signed = await signAnyMemo(record);
const file = join(dir, `${startedAt.replace(/[:.]/g, '-')}.json`);
writeFileSync(file, JSON.stringify({ record, ...signed }, null, 2));
console.error(`evaluations -> ${file}; escrow spent ${before?.spentUsd ?? '?'} -> ${after?.spentUsd ?? '?'}`);
