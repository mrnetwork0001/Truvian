/**
 * Evaluate the Animoca Minds skill (game-token intelligence, Animoca #57) on its
 * labelled set, then run one full profile (liquidity, news, a named wallet).
 *
 *   DOTENV_CONFIG_PATH=/path/to/.env npx tsx src/scripts/platforms-minds-eval.ts
 *
 * Each item runs the skill's one tool, token_intel, exactly as the HTTP route
 * runs it (same core, same tool), under a per-profile cap. Measured: the
 * skill's claim verdicts against the labels; the same supply claims judged on
 * Telegraph's answer alone; Telegraph's supply against the chain; coverage of
 * holders and price; cost and time per profile.
 *
 * Writes integrations/platforms/animoca-minds/eval/results.{json,md} and
 * integrations/platforms/runs/minds-<time>.json; appends answers to the ledger.
 * With --full-only, runs only the full profile (runs/minds-<time>.json).
 */
import 'dotenv/config';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Desk, livePort, SpendGuard } from '../platforms/core.js';
import { appendLedger, ledgerSpent, RUNS_DIR, runCap, runId } from '../platforms/runLedger.js';
import { createTools, type ToolEnvelope } from '../platforms/tools.js';

interface Item { id: string; about: string; chain: string; token: string; labels: Record<string, unknown>; claims: Array<{ field: string; value: string; label: string; why?: string }> }
const SET = resolve('integrations/platforms/animoca-minds/eval/labelled-set.json');
const set = JSON.parse(readFileSync(SET, 'utf8')) as { name: string; items: Item[] };
const RUN = runId('minds');
const PER_PROFILE = 0.06;
const total = runCap(Number(process.env.MINDS_RUN_CAP_USD) > 0 ? Number(process.env.MINDS_RUN_CAP_USD) : 0.3);
if (total < 0.05) throw new Error(`the recorded-runs budget is spent ($${ledgerSpent()})`);
if (!process.env.TELEGRAPH_API_KEY) throw new Error('TELEGRAPH_API_KEY is not set');

let left = total;
const profile = async (args: Record<string, unknown>) => {
  const cap = Math.min(PER_PROFILE, left);
  const guard = new SpendGuard({ capUsd: cap, perCallCapUsd: 0.03 }, (e) => appendLedger(RUN, 'animoca-minds', e));
  const t0 = Date.now();
  const env = await createTools(new Desk(livePort, guard)).token_intel(args);
  left = Number((left - guard.spentUsd).toFixed(6));
  return { env, ms: Date.now() - t0 };
};

// One full profile: liquidity by pool name, news, and a named exchange wallet's share
const FULL = { chain: 'ethereum', token: '0x3845badAde8e6dFF049820680d1F14bD3903a5d0', pool: 'SAND/WETH Uniswap V3', include_news: true, wallets: ['0x28C6c06298d514Db089934071355E5743bf21d60'] };
if (process.argv.includes('--full-only')) {
  const t = new Date().toISOString();
  const full = await profile(FULL);
  const honesty = 'One token_intel call run locally through the skill\'s tool; Telegraph answers real, paid in test USDC (Season II devnode).';
  writeFileSync(resolve(RUNS_DIR, `${RUN}.json`), `${JSON.stringify({ run: RUN, kind: 'full-profile', startedAt: t, finishedAt: new Date().toISOString(), honesty, args: FULL, ms: full.ms, envelope: full.env }, null, 2)}\n`);
  console.error(`${full.env.summary}\n$${full.env.spend.callUsd}, ${Math.round(full.ms / 1000)} s; refusals: ${full.env.spend.refusals.join('; ') || 'none'}; wrote runs/${RUN}.json`);
  process.exit(0);
}

const startedAt = new Date().toISOString();
const rows: Array<{ item: Item; env: ToolEnvelope; ms: number }> = [];
for (const item of set.items) {
  console.error(`${item.id} ${item.token}`);
  const { env, ms } = await profile({ chain: item.chain, token: item.token, claims: item.claims.map((c) => ({ field: c.field, value: c.value })) });
  console.error(`  ${env.summary.slice(0, 260)}  ($${env.spend.callUsd}, ${Math.round(ms / 1000)} s)`);
  rows.push({ item, env, ms });
}

// Measurements
type R = Record<string, any>;
const claimRows = rows.flatMap(({ item, env }) => item.claims.map((c, i) => {
  const got = ((env.result as R).claims?.[i] ?? {}) as R;
  return { item: item.id, field: c.field, value: c.value, label: c.label, skill: got.verdict ?? null, basis: got.basis ?? null, telegraphOnly: got.telegraphOnly ?? null, detail: got.detail ?? null };
}));
const tokens = rows.filter((r) => r.item.labels.is_token === true);
const supplyClaims = claimRows.filter((c) => c.field === 'total_supply' && c.label !== 'UNVERIFIED');
const tg = (r: (typeof rows)[number], k: string) => ((r.env.result as R).telegraph?.[k] ?? null) as R | null;
const supplyAnswers = tokens.map((r) => ({ id: r.item.id, chain: r.item.labels.total_supply, answer: tg(r, 'totalSupply')?.answer?.total_supply ?? null, check: (r.env.result as R).supplyCheck ?? null }));
const metrics = {
  skillClaimAccuracy: { correct: claimRows.filter((c) => c.skill === c.label).length, of: claimRows.length },
  telegraphOnlySupplyClaimAccuracy: { correct: supplyClaims.filter((c) => c.telegraphOnly === c.label).length, of: supplyClaims.length, note: 'the same supply claims judged on Telegraph\'s supply answer alone (UNVERIFIED when there was none)' },
  skillSupplyClaimAccuracy: { correct: supplyClaims.filter((c) => c.skill === c.label).length, of: supplyClaims.length },
  telegraphSupplyAgreesWithChain: { agrees: supplyAnswers.filter((s) => s.check?.status === 'agrees').length, disagrees: supplyAnswers.filter((s) => s.check?.status === 'disagrees').length, noAnswer: supplyAnswers.filter((s) => s.check?.status === 'no-answer').length, of: supplyAnswers.length, toleranceBps: 50 },
  holdersAnswered: { answered: tokens.filter((r) => (r.env.result as R).holdersCount !== null && (r.env.result as R).holdersCount !== undefined).length, of: tokens.length },
  priceAnswered: { answered: tokens.filter((r) => (r.env.result as R).priceUsd !== null && (r.env.result as R).priceUsd !== undefined).length, of: tokens.length },
  notATokenSpentUsd: rows.filter((r) => r.item.labels.is_token === false).reduce((s, r) => s + r.env.spend.callUsd, 0),
  notATokenRating: rows.filter((r) => r.item.labels.is_token === false).map((r) => (r.env.result as R).rating),
  secondOpinions: rows.reduce((s, r) => s + r.env.evidence.filter((e) => e.purpose === 'second-opinion').length, 0),
  telegraphUsd: Number(rows.reduce((s, r) => s + r.env.spend.callUsd, 0).toFixed(6)),
  answers: rows.reduce((s, r) => s + r.env.evidence.length, 0),
  costPerTokenProfileUsd: tokens.length ? Number((tokens.reduce((s, r) => s + r.env.spend.callUsd, 0) / tokens.length).toFixed(4)) : null,
  secondsPerProfile: Number((rows.reduce((s, r) => s + r.ms, 0) / rows.length / 1000).toFixed(1)),
};

console.error('\nfull profile: SAND with liquidity, news and a named wallet');
const full = await profile(FULL);
console.error(`  ${full.env.summary.slice(0, 300)}`);

const finishedAt = new Date().toISOString();
const results = {
  run: RUN, set: set.name, startedAt, finishedAt,
  honesty: 'Run locally through the skill\'s tool (the same code the HTTP route serves), not inside Minds: publishing a Skill needs the operator\'s Minds account. Telegraph answers are real and paid in test USDC (Season II devnode). Labels come from the chain at block 26536931 and were written before any Telegraph answer was bought; claims are ours. Supply, decimals and upgradeability verdicts rest on the chain, so the skill\'s accuracy there measures its plumbing and tolerance rules, not a model; the comparison that matters is with Telegraph-only judgement. Holder counts and prices have no ground truth in this set.',
  metrics,
  claims: claimRows,
  supply: supplyAnswers,
  profiles: rows.map((r) => ({ id: r.item.id, token: r.item.token, rating: (r.env.result as R).rating, flags: ((r.env.result as R).flags ?? []).map((f: R) => f.key), holders: (r.env.result as R).holdersCount ?? null, priceUsd: (r.env.result as R).priceUsd ?? null, marketCapUsd: (r.env.result as R).marketCapUsd ?? null, costUsd: r.env.spend.callUsd, ms: r.ms, summary: r.env.summary, refusals: r.env.spend.refusals })),
  fullProfile: { summary: full.env.summary, costUsd: full.env.spend.callUsd, ms: full.ms, result: full.env.result },
  receipts: [...rows.map((r) => ({ id: r.item.id, evidence: r.env.evidence })), { id: 'full-profile', evidence: full.env.evidence }].flatMap((x) => x.evidence.map((e) => ({ item: x.id, evidenceId: e.id, intent: e.intent, params: e.params, ok: e.ok, purpose: e.purpose, miner: e.minerName ?? e.minerId, servedRank: e.servedRank, costUsd: e.costUsd, signal: e.signalUrl, receipt: e.receipt?.hash ?? null, error: e.error }))),
};
writeFileSync(resolve('integrations/platforms/animoca-minds/eval/results.json'), `${JSON.stringify(results, null, 2)}\n`);
writeFileSync(resolve(RUNS_DIR, `${RUN}.json`), `${JSON.stringify({ ...results, items: rows.map((r) => ({ id: r.item.id, envelope: r.env })), fullProfileEnvelope: full.env }, null, 2)}\n`);

const m = metrics;
const md = [
  `# Game-token intelligence skill: evaluation (${startedAt.slice(0, 10)})`, '',
  results.honesty, '',
  '| Measure | Result |', '|---|---|',
  `| Skill's claim verdicts right | **${m.skillClaimAccuracy.correct} of ${m.skillClaimAccuracy.of}** |`,
  `| Supply claims right, skill (chain-checked) | ${m.skillSupplyClaimAccuracy.correct} of ${m.skillSupplyClaimAccuracy.of} |`,
  `| Supply claims right on Telegraph's answer alone | ${m.telegraphOnlySupplyClaimAccuracy.correct} of ${m.telegraphOnlySupplyClaimAccuracy.of} |`,
  `| Telegraph's total supply within 50 bps of the chain | ${m.telegraphSupplyAgreesWithChain.agrees} of ${m.telegraphSupplyAgreesWithChain.of} (disagreed ${m.telegraphSupplyAgreesWithChain.disagrees}, no answer ${m.telegraphSupplyAgreesWithChain.noAnswer}) |`,
  `| Holder count answered | ${m.holdersAnswered.answered} of ${m.holdersAnswered.of} |`,
  `| USD price answered | ${m.priceAnswered.answered} of ${m.priceAnswered.of} |`,
  `| Address that is not a token | rated ${m.notATokenRating.join(', ')}, $${m.notATokenSpentUsd} spent |`,
  `| Second opinions bought | ${m.secondOpinions} |`,
  `| Telegraph spend | $${m.telegraphUsd} for ${m.answers} answers; $${m.costPerTokenProfileUsd} per token profile |`,
  `| Time per profile | ${m.secondsPerProfile} s |`, '',
  '## Claims', '', '| Token | Field | Claimed | Label | Skill | Telegraph only | Basis |', '|---|---|---|---|---|---|---|',
  ...claimRows.map((c) => `| ${c.item} | ${c.field} | ${c.value} | ${c.label} | ${c.skill}${c.skill === c.label ? '' : ' (wrong)'} | ${c.field === 'total_supply' ? c.telegraphOnly : '-'} | ${c.basis} |`),
  '', '## Telegraph supply against the chain', '', '| Token | Chain (label) | Telegraph | Check |', '|---|---|---|---|',
  ...supplyAnswers.map((s) => `| ${s.id} | ${s.chain} | ${s.answer ?? 'no answer'} | ${s.check?.text ?? '-'} |`),
  '', '## Profiles', '', '| Token | Rating | Flags | Holders | Price | Cost | Time |', '|---|---|---|---|---|---|---|',
  ...results.profiles.map((p) => `| ${p.id} | ${p.rating} | ${p.flags.join(', ') || '-'} | ${p.holders ?? '-'} | ${p.priceUsd === null ? '-' : `$${p.priceUsd}`} | $${p.costUsd} | ${Math.round(p.ms / 1000)} s |`),
  '', '## Full profile (SAND, with liquidity, news and one named wallet)', '', full.env.summary, '', `Cost $${full.env.spend.callUsd}, ${Math.round(full.ms / 1000)} s.`, '',
  '## Receipts', '', '| Item | Intent | OK | Purpose | Miner | Cost | Signal |', '|---|---|---|---|---|---|---|',
  ...results.receipts.map((r) => `| ${r.item} | ${r.intent} | ${r.ok ? 'yes' : 'no'} | ${r.purpose} | ${r.miner ?? '-'} | $${r.costUsd} | ${r.signal ? `[${String(r.signal).split('/').pop()!.slice(0, 12)}…](${r.signal})` : '-'} |`),
];
writeFileSync(resolve('integrations/platforms/animoca-minds/eval/results.md'), `${md.join('\n')}\n`);
console.error(`\n${JSON.stringify(metrics, null, 2)}\nwrote eval/results.json, results.md and runs/${RUN}.json`);
