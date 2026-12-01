/**
 * Run the Tencent Cloud ADP enterprise agents end to end on Tencent Hunyuan
 * (Tencent use case #29): each agent in integrations/platforms/tencent-adp/agents
 * gets the plugin's tools (the same core and tool definitions the ADP plugin
 * imports), its own spend cap, and works its task; its report is then checked
 * against the evidence it cites.
 *
 *   DOTENV_CONFIG_PATH=/path/to/.env npx tsx src/scripts/platforms-adp-agents.ts [agent-id ...]
 *
 * Env: HUNYUAN_API_KEY, HUNYUAN_BASE_URL, HUNYUAN_MODEL (tencent/hy4 through
 * OpenRouter, pinned to the Tencent provider, no fallbacks, reasoning off: see
 * src/shield/commerce/llm.ts), TELEGRAPH_API_KEY.
 *
 * Writes integrations/platforms/runs/tencent-adp-<time>.json and .md, and
 * appends every answer bought to the runs' spend ledger.
 */
import 'dotenv/config';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chat, llmConfig, newUse } from '../shield/commerce/llm.js';
import { llmUsd, HY4_PRICE } from '../shield/commerce/caseInvestigator.js';
import { Desk, livePort, SpendGuard } from '../platforms/core.js';
import { runAgent, systemPrompt, type AgentDef, type ChatFn, type Transcript } from '../platforms/agent.js';
import { appendLedger, ledgerSpent, RUNS_DIR, runCap, runId } from '../platforms/runLedger.js';
import { createTools } from '../platforms/tools.js';

const cfg = llmConfig();
if (!cfg || cfg.provider !== 'tencent-hunyuan') throw new Error('Hunyuan is not configured (HUNYUAN_API_KEY, HUNYUAN_BASE_URL, HUNYUAN_MODEL): these agents run on Hunyuan only');
if (!process.env.TELEGRAPH_API_KEY) throw new Error('TELEGRAPH_API_KEY is not set');

const RUN = runId('tencent-adp');
const dir = resolve('integrations/platforms/tencent-adp/agents');
const only = process.argv.slice(2);
const defs = readdirSync(dir).filter((f) => f.endsWith('.json')).sort()
  .map((f) => JSON.parse(readFileSync(resolve(dir, f), 'utf8')) as AgentDef)
  .filter((d) => only.length === 0 || only.includes(d.id));

const startedAt = new Date().toISOString();
const results: Array<{ def: AgentDef; transcript: Transcript; model: { calls: number; promptTokens: number | null; completionTokens: number | null; usd: number | null; servedBy: string | null; ms: number }; ms: number }> = [];

for (const def of defs) {
  const cap = runCap(def.budget.capUsd);
  if (cap < 0.02) { console.error(`${def.id}: skipped, the recorded-runs budget is spent ($${ledgerSpent()})`); continue; }
  console.error(`\n${def.id}: cap $${cap.toFixed(2)}`);
  const guard = new SpendGuard({ capUsd: cap, perCallCapUsd: def.budget.perCallCapUsd }, (e) => appendLedger(RUN, 'tencent-adp', { ...e, tool: `${def.id}/${e.tool}` }));
  const use = newUse(cfg);
  const hunyuan: ChatFn = async (system, user) => {
    const before = { p: use.promptTokens, c: use.completionTokens, ms: use.latencyMs };
    const { text } = await chat(system, user, use, 1500);
    return {
      text,
      promptTokens: use.promptTokens === null || before.p === null ? null : use.promptTokens - before.p,
      completionTokens: use.completionTokens === null || before.c === null ? null : use.completionTokens - before.c,
      servedBy: use.servedBy ?? null, ms: use.latencyMs - before.ms,
    };
  };
  const t0 = Date.now();
  let transcript: Transcript;
  try {
    transcript = await runAgent({ ...def, budget: { ...def.budget, capUsd: cap } }, createTools(new Desk(livePort, guard)), guard, hunyuan, (s) => console.error(s));
  } catch (err) {
    transcript = { agent: def.id, task: def.task, steps: [], report: null, verification: { findings: [], grounded: 0, total: 0 }, spend: guard.summary(), recoveries: [], error: err instanceof Error ? err.message : String(err) };
  }
  const ms = Date.now() - t0;
  results.push({ def, transcript, ms, model: { calls: use.calls, promptTokens: use.promptTokens, completionTokens: use.completionTokens, usd: llmUsd(use.promptTokens, use.completionTokens), servedBy: use.servedBy ?? null, ms: use.latencyMs } });
  console.error(`  report: ${transcript.report?.decision ?? transcript.error}`);
  console.error(`  grounded ${transcript.verification.grounded}/${transcript.verification.total}; Telegraph $${transcript.spend.spentUsd} on ${transcript.spend.answers} answers`);
}

const finishedAt = new Date().toISOString();
const record = {
  run: RUN, platform: 'tencent-adp', useCase: 'Tencent #29 Tencent Cloud ADP / Hunyuan Enterprise Intelligence Marketplace', startedAt, finishedAt,
  honesty: 'The agents run on Tencent Hunyuan (tencent/hy4) reached through OpenRouter pinned to the Tencent provider with no fallbacks, not through a Tencent Cloud ADP account: publishing to ADP needs the operator\'s account. They call the same tool definitions the ADP plugin imports, executed by the same core the HTTP route runs, in-process. Telegraph answers are real and paid in test USDC (Season II devnode). The tasks are examples we wrote; the companies, CVE, hash and domain are real.',
  model: { provider: 'Tencent (via OpenRouter)', model: cfg.model, pinnedProvider: cfg.pinProvider ?? null, allowFallbacks: false, reasoning: 'disabled', price: HY4_PRICE },
  agents: results.map((r) => ({
    id: r.def.id, name: r.def.name, task: r.def.task, tools: r.def.tools, budget: r.def.budget, ms: r.ms, steps: r.transcript.steps.length,
    systemPrompt: systemPrompt(r.def),
    hunyuan: r.model,
    telegraph: r.transcript.spend,
    report: r.transcript.report, verification: r.transcript.verification, recoveries: r.transcript.recoveries, error: r.transcript.error,
    transcript: r.transcript.steps,
  })),
  receipts: readFileSync(resolve(RUNS_DIR, 'spend-ledger.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((e) => e.run === RUN)
    .map((e) => ({ agentTool: e.tool, id: e.id, intent: e.intent, params: e.params, ok: e.ok, purpose: e.purpose, mode: e.mode, miner: e.minerName ?? e.minerId, servedRank: e.servedRank, costUsd: e.costUsd, signal: e.signalUrl, receipt: e.receipt?.hash ?? null, error: e.error })),
};
writeFileSync(resolve(RUNS_DIR, `${RUN}.json`), `${JSON.stringify(record, null, 2)}\n`);

// A readable transcript
const md: string[] = [`# Tencent Cloud ADP agents on Hunyuan: run ${RUN}`, '', `${record.honesty}`, '', `Model: ${cfg.model}, provider pinned to ${cfg.pinProvider ?? '-'}, no fallbacks, reasoning disabled. Started ${startedAt}, finished ${finishedAt}.`, ''];
for (const a of record.agents) {
  md.push(`## ${a.name}`, '', `**Task.** ${a.task}`, '', `Budget $${a.budget.capUsd} (per call $${a.budget.perCallCapUsd}); Telegraph spent $${a.telegraph.spentUsd} on ${a.telegraph.answers} answers (${a.telegraph.answered} usable, ${a.telegraph.refused} refused by the cap); Hunyuan ${a.hunyuan.calls} calls, ${a.hunyuan.promptTokens}+${a.hunyuan.completionTokens} tokens, about $${a.hunyuan.usd?.toFixed(4)}; ${Math.round(a.ms / 1000)} s.`, '', '### Steps', '');
  for (const s of a.transcript) {
    if (s.call) md.push(`${s.n}. *${s.thought ?? ''}* \`${s.call.tool}(${JSON.stringify(s.call.args)})\`  \n   -> ${s.outcome?.summary ?? '-'}${s.outcome?.evidence.length ? ` (evidence ${s.outcome.evidence.join(', ')}, $${s.outcome.callUsd})` : ''}`);
    else md.push(`${s.n}. *${s.thought ?? ''}* final report`);
  }
  md.push('', '### Report', '');
  if (a.report) {
    md.push(`**${a.report.title}**`, '', `Decision: ${a.report.decision}`, '');
    for (const f of a.verification.findings) md.push(`- ${f.statement} [${f.evidence.join(', ')}] - **${f.status}**${f.problems.length ? ` (${f.problems.join('; ')})` : ''}`);
    if (a.report.gaps.length) md.push('', `Gaps: ${a.report.gaps.join('; ')}`);
    if (a.report.next_steps.length) md.push('', `Next steps: ${a.report.next_steps.join('; ')}`);
  } else md.push(`No report: ${a.error}`);
  if (a.recoveries.length) md.push('', `Recovery: ${a.recoveries.map((r) => `${r.intent} ${r.outcome} (${r.detail})`).join('; ')}`);
  md.push('', `Evidence check: ${a.verification.grounded} of ${a.verification.total} findings grounded in the answers they cite.`, '');
}
md.push('## Receipts', '', '| Agent / tool | Id | Intent | OK | Purpose | Miner | Cost | Signal |', '|---|---|---|---|---|---|---|---|');
for (const r of record.receipts) md.push(`| ${r.agentTool} | ${r.id} | ${r.intent} | ${r.ok ? 'yes' : 'no'} | ${r.purpose} | ${r.miner ?? '-'} | $${r.costUsd} | ${r.signal ? `[${String(r.signal).split('/').pop()!.slice(0, 12)}…](${r.signal})` : '-'} |`);
writeFileSync(resolve(RUNS_DIR, `${RUN}.md`), `${md.join('\n')}\n`);
console.error(`\nwrote ${RUN}.json and .md`);
