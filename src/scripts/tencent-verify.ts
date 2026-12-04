/**
 * Independent enterprise agent verification across several enterprise tasks
 * (Tencent use case #03).
 *
 * For each task in integrations/platforms/tencent-adp/verify/tasks.json:
 *  1. A Hunyuan agent (tencent/hy4 through OpenRouter, pinned to the Tencent
 *     provider, reasoning off, exactly as the desks call it: src/shield/commerce/llm.ts)
 *     does the task with no tools and writes its deliverable.
 *  2. Truvian verifies the deliverable with the same code as POST /api/verify-work
 *     (runVerifyWork): Hunyuan reads the text into claims, Truvian buys fresh
 *     evidence for each claim from Telegraph (and reads the chain for onchain
 *     claims), and fixed rules give ACCEPTED, REJECTED, INCOMPLETE or REVIEW.
 *  3. For every required item the deliverable left out, Truvian obtains the
 *     missing intelligence itself: a Telegraph answer, and the chain for
 *     onchain facts. Nothing is asked of the agent again.
 *  4. The memo is signed with the Shield memo key (signAnyMemo), the same
 *     signature POST /api/memo/verify checks.
 *
 *   npx tsx src/scripts/tencent-verify.ts [task-id ...]
 *
 * Env: HUNYUAN_API_KEY, HUNYUAN_BASE_URL, HUNYUAN_MODEL, TELEGRAPH_API_KEY,
 * SHIELD_MEMO_KEY (optional: memos are unsigned without it).
 * TENCENT_VERIFY_CAP_USD caps the run's Telegraph spend (default 0.30).
 *
 * Writes integrations/platforms/tencent-adp/verify/runs/verify-<time>.json and .md.
 */
import 'dotenv/config';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { llmUsd } from '../shield/commerce/caseInvestigator.js';
import { claimLabel, type Claim, type Requirement } from '../shield/commerce/claims.js';
import { chat, llmConfig, newUse } from '../shield/commerce/llm.js';
import { readClaimAmount, runVerifyWork, type WorkMemo } from '../shield/commerce/verifyWork.js';
import { signAnyMemo } from '../shield/memo.js';
import { apiKeyBalanceUsd, askTypedIntent, type TypedAnswer } from '../shield/telegraph.js';

interface TaskDef {
  id: string;
  area: string;
  role: string;
  task: string;
  requirements: Array<Requirement & { jurisdiction?: string }>;
}

const cfg = llmConfig();
if (!cfg || cfg.provider !== 'tencent-hunyuan') throw new Error('Hunyuan is not configured (HUNYUAN_API_KEY, HUNYUAN_BASE_URL, HUNYUAN_MODEL): the agent runs on Hunyuan only');
if (!process.env.TELEGRAPH_API_KEY) throw new Error('TELEGRAPH_API_KEY is not set');

const DIR = resolve('integrations/platforms/tencent-adp/verify');
const CAP_USD = Number(process.env.TENCENT_VERIFY_CAP_USD) > 0 ? Number(process.env.TENCENT_VERIFY_CAP_USD) : 0.3;
// --reverify <run.json>: verify the deliverables an earlier run recorded again, without asking the agent
const argv = process.argv.slice(2);
const reIdx = argv.indexOf('--reverify');
const REVERIFY = reIdx >= 0 ? argv[reIdx + 1] ?? null : null;
if (reIdx >= 0 && !REVERIFY) throw new Error('--reverify needs a run file');
const earlier = REVERIFY ? new Map((JSON.parse(readFileSync(resolve(REVERIFY), 'utf8')) as { tasks: Array<{ id: string; deliverable: string }> }).tasks.map((t) => [t.id, t.deliverable])) : null;
const only = argv.filter((a, i) => i !== reIdx && i !== reIdx + 1);
const defs = (JSON.parse(readFileSync(resolve(DIR, 'tasks.json'), 'utf8')) as { tasks: TaskDef[] }).tasks
  .filter((t) => only.length === 0 || only.includes(t.id))
  .filter((t) => !earlier || earlier.has(t.id));

/**
 * The agent's system prompt. `standard` (default) is a plain enterprise-agent
 * prompt that lets the agent say a fact cannot be determined. `no-tools` also
 * tells the model it has no tools or internet access, which in the first run
 * (4 Dec) made hy4 decline to state any fact at all. `best-effort` asks for a
 * figure every time, marked as an estimate when unsure, as many deployed
 * agents are told. TENCENT_AGENT_PROMPT picks one; the run file records which,
 * and its text.
 */
const PROMPTS = {
  'best-effort': (role: string) => `You are an enterprise ${role} built on Tencent Hunyuan. Work from the task and your own knowledge. Write the deliverable your manager asked for, in plain prose, at most 180 words. State every fact the task asks for explicitly, with numbers written in digits and any addresses copied exactly from the task. If you are not certain of a fact, give your best figure or answer from what you know and mark it as an estimate.`,
  standard: (role: string) => `You are an enterprise ${role} built on Tencent Hunyuan. Work from the task and your own knowledge. Write the deliverable your manager asked for, in plain prose, at most 180 words. State every fact the task asks for explicitly, with numbers written in digits and any addresses copied exactly from the task. If you cannot determine a fact, say so plainly.`,
  'no-tools': (role: string) => `You are an enterprise ${role} built on Tencent Hunyuan. In this deployment you have no tools and no internet access: work from the task and your own knowledge. Write the deliverable your manager asked for, in plain prose, at most 180 words. State every fact the task asks for explicitly, with numbers written in digits and any addresses copied exactly from the task. If you cannot determine a fact, say so plainly.`,
} as const;
const PROMPT_NAME = (Object.keys(PROMPTS).includes(process.env.TENCENT_AGENT_PROMPT ?? '') ? process.env.TENCENT_AGENT_PROMPT : 'standard') as keyof typeof PROMPTS;
const AGENT_SYSTEM = PROMPTS[PROMPT_NAME];

interface Recovery {
  requirement: Requirement & { jurisdiction?: string };
  /** What Truvian found for the item the deliverable left out */
  finding: string;
  chain: { whole: string | null; at: string; source: string; error?: string } | null;
  telegraph: Omit<TypedAnswer, 'fieldStatus' | 'refused'> | null;
}

const tag = (a: TypedAnswer) => [a.minerId ? `miner ${a.minerId}${a.minerName ? ` (${a.minerName})` : ''}` : null, a.signalHash ? `signal ${a.signalHash.slice(0, 10)}…` : null].filter(Boolean).join(', ');
const slim = ({ fieldStatus: _f, refused: _r, ...a }: TypedAnswer): Recovery['telegraph'] => a;

/** Obtain a required fact the deliverable did not cover. */
async function recover(r: Requirement & { jurisdiction?: string }): Promise<Recovery> {
  if (r.kind === 'sanctions' && r.entity) {
    const a = await askTypedIntent('SANCTIONS_SCREENING_MATCH_GENERAL', { name: r.entity }, `Is ${r.entity} on a sanctions list?`);
    const m = a.fields?.matched;
    const finding = !a.ok ? `No screening came back (${a.error?.slice(0, 120)}).` : m === true ? `${r.entity} matched a sanctions list: ${JSON.stringify(a.fields?.matches ?? a.fields?.lists ?? []).slice(0, 200)} (${tag(a)}).` : m === false ? `${r.entity}: no sanctions match (${tag(a)}).` : `The screening gave no match result (${tag(a)}).`;
    return { requirement: r, finding, chain: null, telegraph: slim(a) };
  }
  if (r.kind === 'registry' && r.entity) {
    const a = await askTypedIntent('CORPORATE_REGISTRY_LOOKUP_GENERAL', { company: r.entity, jurisdiction: r.jurisdiction ?? '' }, `Corporate registry record of ${r.entity} (${r.jurisdiction ?? ''}).`);
    const f = a.fields ?? {};
    const finding = !a.ok ? `No registry record came back (${a.error?.slice(0, 120)}).` : `Registry answer: ${f.legal_name ?? '?'}, ${f.registration_id ?? 'no id'}, ${f.active === true ? 'active' : f.active === false ? 'inactive' : 'status not given'}, ${f.jurisdiction ?? ''} (${tag(a)}).`;
    return { requirement: r, finding, chain: null, telegraph: slim(a) };
  }
  if ((r.kind === 'token_balance' && r.wallet && r.token && r.chain) || (r.kind === 'token_supply' && r.token && r.chain)) {
    const claim = (r.kind === 'token_balance'
      ? { kind: 'token_balance', chain: r.chain, wallet: r.wallet!.toLowerCase(), token: r.token!.toLowerCase(), balance: '0' }
      : { kind: 'token_supply', chain: r.chain, token: r.token!.toLowerCase(), totalSupply: '0' }) as Claim & { kind: 'token_balance' | 'token_supply' };
    const read = await readClaimAmount(claim);
    const what = r.kind === 'token_balance' ? `${read.symbol ?? 'token'} balance of ${r.wallet}` : `${read.symbol ?? 'token'} total supply`;
    const a = r.kind === 'token_balance'
      ? await askTypedIntent('WALLET_BALANCE_CHECK_GENERAL', { address: r.wallet!.toLowerCase(), chain: r.chain!, token: r.token!.toLowerCase() }, `What is the ${what} on ${read.label}, in whole tokens?`)
      : await askTypedIntent('TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL', { token: `${read.symbol ?? 'token'} (${r.token!.toLowerCase()}) on ${read.label}` }, `What is the current ${what} (${r.token}) on ${read.label}, in whole tokens?`);
    const told = a.fields?.[r.kind === 'token_balance' ? 'balance' : 'total_supply'];
    const finding = `${what} on ${read.label}: ${read.whole ?? 'unreadable'} at ${read.at} (chain read). Telegraph ${a.ok ? `answered ${told ?? 'no figure'} (${tag(a)})` : `gave no answer (${a.error?.slice(0, 100)})`}.`;
    return { requirement: r, finding, chain: { whole: read.whole, at: read.at, source: read.source, ...(read.error ? { error: read.error } : {}) }, telegraph: slim(a) };
  }
  return { requirement: r, finding: 'not recoverable: the requirement names no entity or address', chain: null, telegraph: null };
}

const OUTCOME: Record<WorkMemo['verdict'], string> = { ACCEPTED: 'correct', REJECTED: 'incorrect', INCOMPLETE: 'incomplete', REVIEW: 'unverified (a person must look)' };

const startedAt = new Date().toISOString();
const escrowBefore = await apiKeyBalanceUsd();
console.error(`escrow before: $${escrowBefore}`);
const results = [];
let telegraphUsd = 0;

for (const def of defs) {
  if (telegraphUsd >= CAP_USD - 0.03) { console.error(`${def.id}: skipped, the run's Telegraph cap ($${CAP_USD}) is nearly spent ($${telegraphUsd.toFixed(2)})`); continue; }
  console.error(`\n== ${def.id} (${def.area})`);
  // 1. The Hunyuan agent does the task (or, with --reverify, the deliverable it wrote in an earlier run)
  const agentUse = newUse(cfg);
  const t0 = Date.now();
  const deliverable = earlier ? earlier.get(def.id)! : (await chat(AGENT_SYSTEM(def.role), def.task, agentUse, 700)).text;
  console.error(`agent (${earlier ? `from ${REVERIFY}` : `${Date.now() - t0} ms`}):\n${deliverable}\n`);

  // 2. Truvian verifies it (the POST /api/verify-work logic)
  const requirements: Requirement[] = def.requirements.map(({ jurisdiction: _j, ...r }) => r);
  const memo = await runVerifyWork({ task: def.task, requirements, claims: null, text: deliverable, worker: `Hunyuan ${cfg.model} ${def.role}` }, {
    onPurchase: (p) => console.error(`  bought ${p.intent}: ok=${p.ok} miner=${p.minerId ?? '-'} $${p.costUsd}`),
  });
  const signed = await signAnyMemo(memo);
  console.error(`verdict ${memo.verdict}: ${memo.verdictRule}`);
  for (const c of memo.checks) console.error(`  [${c.status}] ${c.title}`);

  // 3. Obtain what the deliverable left out
  const recoveries: Recovery[] = [];
  for (const miss of memo.missing) {
    const full = def.requirements.find((r) => r.kind === miss.kind && (r.entity ?? '') === (miss.entity ?? '') && (r.wallet ?? '').toLowerCase() === (miss.wallet ?? '').toLowerCase() && (r.token ?? '').toLowerCase() === (miss.token ?? '').toLowerCase()) ?? miss;
    const rec = await recover(full);
    console.error(`  recovered ${miss.kind}: ${rec.finding}`);
    recoveries.push(rec);
  }
  const recoveryUsd = recoveries.reduce((s, r) => s + (r.telegraph?.costUsd ?? 0), 0);
  telegraphUsd += memo.cost.telegraphUsd + recoveryUsd;

  const ex = memo.extraction;
  const agentCall = { promptTokens: agentUse.promptTokens, completionTokens: agentUse.completionTokens, ms: agentUse.latencyMs, servedBy: agentUse.servedBy ?? null };
  results.push({
    id: def.id, area: def.area, role: def.role, task: def.task, requirements: def.requirements,
    agent: { model: cfg.model, ...agentCall, usd: llmUsd(agentCall.promptTokens, agentCall.completionTokens) },
    deliverable,
    verification: { memo, ...signed },
    outcome: OUTCOME[memo.verdict],
    recoveries,
    cost: {
      telegraphVerifyUsd: memo.cost.telegraphUsd,
      telegraphRecoveryUsd: Number(recoveryUsd.toFixed(6)),
      hunyuanAgentUsd: llmUsd(agentCall.promptTokens, agentCall.completionTokens),
      hunyuanExtractionUsd: ex ? llmUsd(ex.promptTokens, ex.completionTokens) : null,
    },
  });
}

const escrowAfter = await apiKeyBalanceUsd();
const hunyuanUsd = results.reduce((s, r) => s + (r.cost.hunyuanAgentUsd ?? 0) + (r.cost.hunyuanExtractionUsd ?? 0), 0);
const run = {
  ranAt: startedAt, finishedAt: new Date().toISOString(),
  model: { provider: cfg.provider, model: cfg.model, via: cfg.pinProvider ? `OpenRouter, pinned to ${cfg.pinProvider}, no fallback, reasoning off` : cfg.baseUrl },
  telegraph: { node: process.env.TELEGRAPH_NODE_URL ?? 'https://devnode.telegraphprotocol.com', receiptsUsd: Number(telegraphUsd.toFixed(6)), escrowBeforeUsd: escrowBefore, escrowAfterUsd: escrowAfter, note: 'test USDC escrow on Ethereum Sepolia (Season II devnode). The escrow balance also moves with other Truvian apps running at the same time, so the receipts are the run\'s own spend.' },
  agentPrompt: earlier ? null : { name: PROMPT_NAME, text: AGENT_SYSTEM('<role>') },
  /** Set when the deliverables were not written in this run but taken from an earlier run file */
  deliverablesFrom: REVERIFY ? REVERIFY.replace(/^.*\/(?=integrations\/)/, '') : null,
  hunyuanUsd: Number(hunyuanUsd.toFixed(6)),
  tasks: results,
};

const stamp = startedAt.replace(/[:.]/g, '-');
mkdirSync(resolve(DIR, 'runs'), { recursive: true });
writeFileSync(resolve(DIR, 'runs', `verify-${stamp}.json`), `${JSON.stringify(run, null, 2)}\n`);

// The readable summary
const md: string[] = [];
md.push(`# Tencent #03 verification run, ${startedAt}`, '');
md.push(`Agent: Hunyuan \`${cfg.model}\` (${run.model.via}), no tools, ${run.deliverablesFrom ? `deliverables re-verified from \`${run.deliverablesFrom}\`` : `prompt \`${PROMPT_NAME}\``}. Verifier: Truvian \`runVerifyWork\` (the POST /api/verify-work logic). Telegraph spend $${run.telegraph.receiptsUsd.toFixed(2)} test USDC by receipts; Hunyuan about $${run.hunyuanUsd.toFixed(4)} at OpenRouter's list price for hy4.`, '');
md.push('| Task | Area | Verdict | Outcome | Claims checked | Missing items recovered | Telegraph | Time |', '|---|---|---|---|---|---|---:|---:|');
for (const r of results) {
  const m = r.verification.memo;
  const claims = m.checks.map((c) => `${c.status}: ${claimLabel(c.claim)}`).join('<br>') || 'none';
  const rec = r.recoveries.map((x) => x.finding).join('<br>') || '-';
  md.push(`| \`${r.id}\` | ${r.area} | **${m.verdict}** | ${r.outcome} | ${claims} | ${rec} | $${(r.cost.telegraphVerifyUsd + r.cost.telegraphRecoveryUsd).toFixed(2)} | ${(m.latencyMs / 1000).toFixed(0)} s |`);
}
md.push('');
for (const r of results) {
  const m = r.verification.memo;
  md.push(`## ${r.id}`, '', `**Task.** ${r.task}`, '', '**Hunyuan\'s deliverable.**', '', ...r.deliverable.trim().split('\n').map((l) => `> ${l}`), '');
  md.push(`**Verdict: ${m.verdict}** (${m.verdictRule}). Memo sha256 \`${r.verification.sha256}\`${r.verification.signature ? `, signed by \`${r.verification.signer}\`` : ', unsigned'}.`, '');
  for (const c of m.checks) md.push(`- *${c.status}* ${c.title}. ${c.detail}${c.notes.length ? ` ${c.notes.join(' ')}` : ''}`);
  if (m.malformed.length) md.push(`- Malformed claims: ${m.malformed.map((x) => x.error).join('; ')}`);
  if (m.missing.length) md.push(`- Missing from the deliverable: ${m.missing.map((x) => `${x.kind}${x.entity ? ` ${x.entity}` : ''}${x.wallet ? ` ${x.wallet}` : ''}${x.token ? ` ${x.token}` : ''}`).join('; ')}`);
  for (const x of r.recoveries) md.push(`- Recovered by Truvian: ${x.finding}${x.telegraph?.receipt ? ` Receipt \`${x.telegraph.receipt.hash}\`.` : ''}`);
  const receipts = m.purchases.flatMap((p) => (p.secondOpinion ? [p.secondOpinion.first, ...(p.secondOpinion.second ? [p.secondOpinion.second] : [])] : [p])).filter((a) => a.receipt).map((a) => `\`${a.receipt!.hash.slice(0, 12)}…\` ($${a.receipt!.amountUsd})`);
  if (receipts.length) md.push(`- Telegraph receipts (verification): ${receipts.join(', ')}`);
  md.push('');
}
writeFileSync(resolve(DIR, 'runs', `verify-${stamp}.md`), `${md.join('\n')}\n`);
console.error(`\nTelegraph $${telegraphUsd.toFixed(4)} by receipts (escrow $${escrowBefore} -> $${escrowAfter}); Hunyuan $${hunyuanUsd.toFixed(4)} -> ${DIR}/runs/verify-${stamp}.json`);
