/**
 * An enterprise agent that works through the platform tools: the model
 * (Tencent Hunyuan in the ADP runs) chooses the next tool call, the core runs
 * it under the agent's spend cap, and the model writes the report. Then the
 * report is checked against the evidence: every finding must cite answers that
 * exist and were usable, and every figure it states must appear in what it cites.
 *
 * The protocol is one JSON object per turn, so it runs on any chat model:
 *   {"thought": "...", "call": {"tool": "<name>", "args": {...}}}
 *   {"thought": "...", "final": {"title", "decision", "findings": [{"statement", "evidence": ["E1"]}], "gaps", "next_steps"}}
 */
import { firstJson } from '../shield/commerce/llm.js';
import { ToolInputError, type Evidence, type SpendGuard } from './core.js';
import { TOOLS } from './catalog.js';
import { agentToolText } from './specs.js';

/** Free catalog lookups an agent may make on top of its paid calls */
export const MAX_FREE_LOOKUPS = 4;
import type { ToolEnvelope, ToolHandler, ToolName } from './tools.js';

export interface AgentDef {
  id: string;
  name: string;
  /** Who the agent is, in the platform's "role / persona" field */
  role: string;
  /** The job, as a user would give it */
  task: string;
  tools: ToolName[];
  budget: { capUsd: number; perCallCapUsd: number };
  maxSteps: number;
}

export type ChatFn = (system: string, user: string) => Promise<{ text: string; promptTokens: number | null; completionTokens: number | null; servedBy: string | null; ms: number }>;

export interface Finding { statement: string; evidence: string[] }
export interface Report { title: string; decision: string; findings: Finding[]; gaps: string[]; next_steps: string[] }

export interface Step {
  n: number;
  thought: string | null;
  call: { tool: string; args: Record<string, unknown> } | null;
  outcome: { ok: boolean; summary: string; evidence: string[]; callUsd: number; refusals: string[]; error?: string } | null;
  model: { ms: number; promptTokens: number | null; completionTokens: number | null; servedBy: string | null };
  raw?: string;
}

export interface FindingCheck extends Finding {
  status: 'grounded' | 'no-citation' | 'unknown-evidence' | 'cites-no-answer' | 'figure-not-in-evidence';
  problems: string[];
}

export interface Transcript {
  agent: string;
  task: string;
  steps: Step[];
  report: Report | null;
  verification: { findings: FindingCheck[]; grounded: number; total: number };
  spend: ReturnType<SpendGuard['summary']>;
  recoveries: Array<{ intent: string; outcome: string; detail: string }>;
  error: string | null;
}

export function systemPrompt(def: AgentDef): string {
  return `${def.role}

You work inside Tencent Cloud ADP with one plugin, "Truvian Telegraph Intelligence". Its tools:
${agentToolText(def.tools)}

Rules:
1. Facts, figures, dates and verdicts come only from tool results. Never use your own knowledge for them.
2. Every finding cites the evidence ids (E1, E2, ...) of the tool answers it rests on, and states figures exactly as the evidence gives them.
3. Spending: your budget is $${def.budget.capUsd.toFixed(2)} and one call may cost at most $${def.budget.perCallCapUsd.toFixed(2)}. Do not buy the same fact twice. Use list_intents (free) before ask_intent when unsure of the intent name or params. If a tool refuses for budget, finish with what you have.
4. If an answer is missing or doubtful, ask once more another way (second_opinion excluding that miner, or a different intent) and list whatever is still missing under "gaps".
5. When a tool returns a recommendation, status, verdict or rating from fixed rules, report it as the tool's result; do not overrule it.
6. Reply with ONE JSON object and nothing else, either
{"thought":"<one sentence>","call":{"tool":"<tool name>","args":{...}}}
or, when done (at most ${def.maxSteps} paid calls; list_intents is free, at most ${MAX_FREE_LOOKUPS} lookups),
{"thought":"<one sentence>","final":{"title":"...","decision":"<one line>","findings":[{"statement":"...","evidence":["E1"]}],"gaps":["..."],"next_steps":["..."]}}`;
}

/** A tool result as the model sees it on its next turn: short, with every evidence id. */
export function compactOutcome(env: ToolEnvelope): string {
  const ev = env.evidence.map((e) => `${e.id} ${e.intent} ${e.ok ? 'ok' : 'FAILED'} miner=${e.minerName ?? e.minerId ?? '-'} cost=$${e.costUsd}${e.purpose === 'second-opinion' ? ' (second opinion)' : ''}${e.ok ? ` fields=${JSON.stringify(e.fields).slice(0, 500)}` : ` error=${(e.error ?? '').slice(0, 160)}`}`);
  const r = env.result;
  const keyResult: Record<string, unknown> = {};
  for (const k of ['recommendation', 'status', 'verdict', 'rating', 'findings', 'reasons', 'flags', 'claims', 'recovery', 'refused', 'error', 'count', 'intents', 'params', 'fields', 'reasoning']) if (r[k] !== undefined && r[k] !== null) keyResult[k] = r[k];
  return `summary: ${env.summary}\nresult: ${JSON.stringify(keyResult).slice(0, 1600)}\nevidence:\n${ev.join('\n') || '(none bought)'}\nspend: this call $${env.spend.callUsd}, spent $${env.spend.sessionSpentUsd} of $${env.spend.sessionCapUsd}${env.spend.refusals.length ? `; REFUSED: ${env.spend.refusals.join('; ')}` : ''}`;
}

function readTurn(text: string): { thought: string | null; call: Step['call']; final: Report | null } {
  const o = firstJson(text) as Record<string, unknown>;
  const thought = typeof o.thought === 'string' ? o.thought : null;
  if (o.final && typeof o.final === 'object') {
    const f = o.final as Record<string, unknown>;
    const list = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);
    const findings = (Array.isArray(f.findings) ? f.findings : []).map((x) => {
      const r = (x ?? {}) as Record<string, unknown>;
      return { statement: String(r.statement ?? ''), evidence: Array.isArray(r.evidence) ? r.evidence.map(String) : [] };
    }).filter((x) => x.statement);
    return { thought, call: null, final: { title: String(f.title ?? ''), decision: String(f.decision ?? ''), findings, gaps: list(f.gaps), next_steps: list(f.next_steps) } };
  }
  const c = o.call as Record<string, unknown> | undefined;
  if (c && typeof c.tool === 'string') return { thought, call: { tool: c.tool, args: c.args && typeof c.args === 'object' ? (c.args as Record<string, unknown>) : {} }, final: null };
  throw new Error('the reply is neither a call nor a final report');
}

/** Numbers stated in a sentence, as plain decimals (commas dropped). Pure. */
export function figures(text: string): number[] {
  return [...text.matchAll(/(?<![A-Za-z0-9])-?\d[\d,]*(?:\.\d+)?/g)].map((m) => Number(m[0].replace(/,/g, ''))).filter((n) => Number.isFinite(n));
}

/** Every number found anywhere in a value (numbers, and numbers inside strings). Pure. */
function numbersIn(v: unknown, out: number[] = []): number[] {
  if (typeof v === 'number') out.push(v);
  else if (typeof v === 'string') out.push(...figures(v));
  else if (Array.isArray(v)) v.forEach((x) => numbersIn(x, out));
  else if (v && typeof v === 'object') Object.values(v).forEach((x) => numbersIn(x, out));
  return out;
}

const near = (a: number, b: number) => a === b || (b !== 0 && Math.abs(a - b) / Math.abs(b) <= 0.005) || Math.abs(a * 100 - b) < 1e-9 || Math.abs(a - b * 100) < 1e-6;

/**
 * Check a report against the evidence. A figure is grounded when it appears in
 * a cited answer's fields (within 0.5%, or as the same value in percent), in
 * what the cited answers cost (or the session's cap and spend), or in the task
 * itself (ids, dates and amounts the user gave). Pure.
 */
export function verifyReport(report: Report | null, evidence: Evidence[], task: string, spend: number[] = []): Transcript['verification'] {
  if (!report) return { findings: [], grounded: 0, total: 0 };
  const byId = new Map(evidence.map((e) => [e.id, e]));
  const given = figures(task);
  const out: FindingCheck[] = report.findings.map((f) => {
    const problems: string[] = [];
    if (f.evidence.length === 0) return { ...f, status: 'no-citation', problems: ['cites no evidence'] };
    const unknown = f.evidence.filter((id) => !byId.has(id));
    if (unknown.length) return { ...f, status: 'unknown-evidence', problems: [`cites ${unknown.join(', ')}, which no tool returned`] };
    const cited = f.evidence.map((id) => byId.get(id)!);
    if (!cited.some((e) => e.ok)) return { ...f, status: 'cites-no-answer', problems: ['every cited answer failed'] };
    // What the cited answers say, and what they cost: each receipt, any two together, all together, and the session's cap and total
    const costs = cited.map((e) => e.costUsd);
    const pairs = costs.flatMap((a, i) => costs.slice(i + 1).map((b) => Number((a + b).toFixed(6))));
    const pool = [...cited.flatMap((e) => numbersIn(e.fields)), ...costs, ...pairs, Number(costs.reduce((a, b) => a + b, 0).toFixed(6)), ...spend];
    for (const n of figures(f.statement)) {
      if (Math.abs(n) <= 10 && Number.isInteger(n)) continue; // counts and list numbers ("2 suppliers", "P1")
      if (given.some((g) => near(n, g))) continue;
      if (!pool.some((p) => near(n, p))) problems.push(`${n} is not in ${f.evidence.join(', ')}`);
    }
    return { ...f, status: problems.length ? 'figure-not-in-evidence' : 'grounded', problems };
  });
  return { findings: out, grounded: out.filter((f) => f.status === 'grounded').length, total: out.length };
}

export async function runAgent(def: AgentDef, tools: Record<ToolName, ToolHandler>, guard: SpendGuard, chat: ChatFn, log: (s: string) => void = () => {}): Promise<Transcript> {
  const system = systemPrompt(def);
  const steps: Step[] = [];
  const recoveries: Transcript['recoveries'] = [];
  let report: Report | null = null;
  let error: string | null = null;
  let history = '';
  const turn = async (extra: string) => chat(system, `TASK:\n${def.task}\n\nBudget left: $${guard.remainingUsd.toFixed(2)} of $${def.budget.capUsd.toFixed(2)}.\n\n${history ? `What you have done so far:\n${history}\n` : 'No tool called yet.\n'}${extra}`);

  let paidCalls = 0;
  let freeCalls = 0;
  for (let n = 1; n <= def.maxSteps + MAX_FREE_LOOKUPS + 1 && !report; n++) {
    const last = paidCalls >= def.maxSteps || n > def.maxSteps + MAX_FREE_LOOKUPS;
    let reply = await turn(last ? 'You have used all your calls: reply now with the final report.' : `Reply with your next call or the final report. Paid calls left: ${def.maxSteps - paidCalls}; free lookups left: ${MAX_FREE_LOOKUPS - freeCalls}.`);
    let parsed: ReturnType<typeof readTurn> | null = null;
    try {
      parsed = readTurn(reply.text);
    } catch (err) {
      log(`  step ${n}: unreadable reply (${(err as Error).message}); asking again`);
      reply = await turn(`Your last reply could not be read (${(err as Error).message}). Reply with ONE JSON object exactly as the rules say.`);
      try { parsed = readTurn(reply.text); } catch (err2) { error = `step ${n}: the model's reply could not be read twice: ${(err2 as Error).message}`; }
    }
    const model = { ms: reply.ms, promptTokens: reply.promptTokens, completionTokens: reply.completionTokens, servedBy: reply.servedBy };
    if (!parsed) { steps.push({ n, thought: null, call: null, outcome: null, model, raw: reply.text.slice(0, 2000) }); break; }
    if (parsed.final) { report = parsed.final; steps.push({ n, thought: parsed.thought, call: null, outcome: null, model }); break; }
    if (last) { error = 'no final report after the last call'; steps.push({ n, thought: parsed.thought, call: parsed.call, outcome: null, model }); break; }
    const call = parsed.call!;
    const step: Step = { n, thought: parsed.thought, call, outcome: null, model };
    const free = def.tools.includes(call.tool as ToolName) && !TOOLS.find((t) => t.name === call.tool)?.paid;
    if (!def.tools.includes(call.tool as ToolName)) {
      step.outcome = { ok: false, summary: `no tool ${call.tool} in this agent's plugin`, evidence: [], callUsd: 0, refusals: [], error: 'unknown tool' };
      history += `\n[${n}] ${call.tool}(${JSON.stringify(call.args)}) -> ERROR: no such tool. Available: ${def.tools.join(', ')}\n`;
    } else if (free && freeCalls >= MAX_FREE_LOOKUPS) {
      step.outcome = { ok: false, summary: `free lookups used up (${MAX_FREE_LOOKUPS})`, evidence: [], callUsd: 0, refusals: [], error: 'free lookups used up' };
      history += `\n[${n}] ${call.tool} -> ERROR: the ${MAX_FREE_LOOKUPS} free lookups are used up; use the intents you know\n`;
    } else {
      if (free) freeCalls++;
      else paidCalls++;
      try {
        const env = await tools[call.tool as ToolName](call.args);
        step.outcome = { ok: env.ok, summary: env.summary, evidence: env.evidence.map((e) => e.id), callUsd: env.spend.callUsd, refusals: env.spend.refusals };
        const rec = (env.result.recovery ?? null) as { outcome?: string; detail?: string } | null;
        for (const r of [rec, ...['sanctions', 'registry', 'telegraph'].map((k) => ((env.result[k] as Record<string, unknown> | undefined)?.recovery ?? null) as typeof rec)]) {
          if (r?.outcome) recoveries.push({ intent: String(env.result.intent ?? call.tool), outcome: r.outcome, detail: r.detail ?? '' });
        }
        history += `\n[${n}] ${call.tool}(${JSON.stringify(call.args).slice(0, 300)}) ->\n${compactOutcome(env)}\n`;
      } catch (err) {
        const msg = err instanceof ToolInputError ? `invalid input: ${err.message}` : `tool failed: ${err instanceof Error ? err.message : String(err)}`;
        step.outcome = { ok: false, summary: msg, evidence: [], callUsd: 0, refusals: [], error: msg };
        history += `\n[${n}] ${call.tool}(${JSON.stringify(call.args).slice(0, 300)}) -> ERROR: ${msg}\n`;
      }
    }
    log(`  step ${n}: ${call.tool} -> ${step.outcome?.summary.slice(0, 160)}`);
    steps.push(step);
  }
  return { agent: def.id, task: def.task, steps, report, verification: verifyReport(report, guard.evidence, def.task, [def.budget.capUsd, guard.spentUsd, def.budget.perCallCapUsd]), spend: guard.summary(), recoveries, error };
}
