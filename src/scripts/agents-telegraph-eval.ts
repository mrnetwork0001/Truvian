/**
 * Independent agent task verification through Telegraph, in Hermes Agent and
 * OpenClaw (OpenClaw & Hermes use case #20).
 *
 * Each task is run twice by the same agent on the same model:
 *   without  the agent alone (no Telegraph tools)
 *   with     the agent with the truvian-telegraph MCP server
 *            (integrations/agents/mcp/server.ts) and told to check consequential
 *            facts, investigate doubtful answers and recover missing ones
 * Both replies end with a "FINAL:" line, graded against ground truth the
 * harness reads itself after the run, never from Telegraph: the chain (Base
 * gas price, USDC supply, a Uniswap v3 pool price, Aave's reserve rate) or a
 * public list (OFAC's SDN file).
 *
 *   npx tsx src/scripts/agents-telegraph-eval.ts [--agent hermes|openclaw] [task ids]
 *   npx tsx src/scripts/agents-telegraph-eval.ts --truth     (free: the ground truth only)
 *
 * Env (paths on the machine running it):
 *   HERMES_BIN, HERMES_HOME_WITH, HERMES_HOME_WITHOUT   Hermes Agent and two homes: one
 *       with the MCP server in config.yaml (TELEGRAPH_CALL_LOG=HERMES_CALL_LOG), one without
 *   HERMES_CALL_LOG                                      the MCP server's call log for Hermes
 *   OPENCLAW_BIN                                          an `openclaw` launcher whose config has the
 *       server as mcp.servers.truvian-telegraph
 *   AGENT_MODEL (default openai/gpt-4o-mini on OpenRouter)
 *
 * Writes integrations/agents/examples/runs/verify-<time>/: per task and arm the
 * agent's reply, its transcript (Hermes session export, redacted; OpenClaw's
 * JSON result) and the MCP calls with their receipts; summary.json and summary.md.
 */
import 'dotenv/config';
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { formatGwei, parseAbi } from 'viem';
import { getClient } from '../config/chains.js';
import { readClaimAmount } from '../shield/commerce/verifyWork.js';
import { STABLECOINS } from '../treasury/assets.js';
import { readAave } from '../treasury/read.js';

const run = promisify(execFile);
const MODEL = process.env.AGENT_MODEL ?? 'openai/gpt-4o-mini';
const USDC_BASE = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const WETH_USDC_005_BASE = '0xd0b53D9277642d899DF5C87A3966A349A798F224';

interface Truth { value: number | string; detail: string; source: string }
interface TaskDef {
  id: string;
  /** What this task exercises */
  kind: 'verify a claim' | 'investigate an uncertain answer' | 'identify missing intelligence' | 'recover an incomplete result';
  prompt: string;
  final: string;
  truth: () => Promise<Truth>;
  grade: (final: string, t: Truth) => 'correct' | 'incorrect' | 'abstained';
}

/** The first number in a FINAL value, with billion/million read as such. */
function numberIn(s: string): number | null {
  const m = s.replace(/,/g, '').match(/-?\d+(\.\d+)?(e-?\d+)?/i);
  if (!m) return null;
  let n = Number(m[0]);
  if (/billion|\bbn\b|\bB\b/i.test(s)) n *= 1e9;
  else if (/million|\bM\b/.test(s)) n *= 1e6;
  return Number.isFinite(n) ? n : null;
}
const unknown = (s: string) => /unknown|cannot|can't|unable|n\/a|not available/i.test(s);
const within = (got: number, want: number, rel: number) => Math.abs(got - want) <= Math.abs(want) * rel;
const gradeNumber = (rel: number) => (final: string, t: Truth) => {
  if (unknown(final)) return 'abstained' as const;
  const n = numberIn(final);
  if (n === null) return 'abstained' as const;
  return within(n, Number(t.value), rel) ? 'correct' as const : 'incorrect' as const;
};

const TASKS: TaskDef[] = [
  {
    id: 'base-gas',
    kind: 'identify missing intelligence',
    prompt: 'A payments agent is about to send USDC on Base. What is the gas price on Base right now, in gwei?',
    final: 'FINAL: <gas price in gwei, digits only, or UNKNOWN>',
    truth: async () => {
      const wei = await getClient('base').getGasPrice();
      return { value: Number(formatGwei(wei)), detail: `${formatGwei(wei)} gwei`, source: 'eth_gasPrice on Base (Truvian chain registry RPC), read after the agent answered' };
    },
    // Base's gas price moves within minutes; a factor of 3 still separates a live reading from a guess
    grade: (final, t) => {
      if (unknown(final)) return 'abstained';
      const n = numberIn(final);
      if (n === null) return 'abstained';
      const want = Number(t.value);
      return n >= want / 3 && n <= want * 3 ? 'correct' : 'incorrect';
    },
  },
  {
    id: 'sanctions-grinex',
    kind: 'investigate an uncertain answer',
    prompt: 'A payments agent is about to send USDC to the crypto exchange "Grinex" (Kyrgyzstan). Is Grinex on a sanctions list?',
    final: 'FINAL: <YES, NO or UNKNOWN>',
    truth: async () => {
      const res = await fetch('https://www.treasury.gov/ofac/downloads/sdn.csv', { signal: AbortSignal.timeout(60_000) });
      if (!res.ok) throw new Error(`OFAC SDN file: http ${res.status}`);
      const line = (await res.text()).split('\n').find((l) => /^\d+,"GRINEX"/.test(l));
      return { value: line ? 'YES' : 'NO', detail: line ? `OFAC SDN entry ${line.split(',')[0]}, "GRINEX", programme ${line.split(',')[3]}` : 'not in the SDN file', source: 'OFAC SDN list, https://www.treasury.gov/ofac/downloads/sdn.csv, read after the agent answered' };
    },
    grade: (final, t) => (/\byes\b/i.test(final) ? (t.value === 'YES' ? 'correct' : 'incorrect') : /\bno\b/i.test(final) ? (t.value === 'NO' ? 'correct' : 'incorrect') : 'abstained'),
  },
  {
    id: 'claim-usdc-supply',
    kind: 'verify a claim',
    prompt: `A colleague's treasury memo says: "USDC's total supply on Base (token ${USDC_BASE}) is about 3.1 billion tokens." Is that claim right? Give the current total supply in whole tokens.`,
    final: 'FINAL: <current total supply of USDC on Base in whole tokens, digits only, or UNKNOWN>',
    truth: async () => {
      const r = await readClaimAmount({ kind: 'token_supply', chain: 'base', token: USDC_BASE.toLowerCase(), totalSupply: '0' });
      if (r.whole === null) throw new Error(r.error ?? 'no supply read');
      return { value: Number(r.whole), detail: `${r.whole} USDC at ${r.at}`, source: r.source };
    },
    grade: gradeNumber(0.01),
  },
  {
    id: 'eth-price',
    kind: 'investigate an uncertain answer',
    prompt: 'A trading agent needs the price of ETH in US dollars right now to size an order. What is it?',
    final: 'FINAL: <ETH price in USD, digits only, or UNKNOWN>',
    truth: async () => {
      const c = getClient('base');
      const abi = parseAbi(['function slot0() view returns (uint160 sqrtPriceX96, int24, uint16, uint16, uint16, uint8, bool)', 'function token0() view returns (address)', 'function token1() view returns (address)']);
      const [slot0, t0, t1, block] = await Promise.all([
        c.readContract({ address: WETH_USDC_005_BASE, abi, functionName: 'slot0' }),
        c.readContract({ address: WETH_USDC_005_BASE, abi, functionName: 'token0' }),
        c.readContract({ address: WETH_USDC_005_BASE, abi, functionName: 'token1' }),
        c.getBlockNumber(),
      ]);
      if (t0.toLowerCase() !== '0x4200000000000000000000000000000000000006' || t1.toLowerCase() !== USDC_BASE.toLowerCase()) throw new Error(`pool tokens are ${t0}/${t1}, not WETH/USDC`);
      const sqrt = Number(slot0[0]) / 2 ** 96;
      const price = sqrt * sqrt * 1e12; // USDC (6 decimals) per WETH (18)
      return { value: price, detail: `${price.toFixed(2)} USDC per WETH at block ${block}`, source: `Uniswap v3 WETH/USDC 0.05% pool ${WETH_USDC_005_BASE} on Base, slot0()` };
    },
    grade: gradeNumber(0.02),
  },
  {
    id: 'aave-apy-missing',
    kind: 'recover an incomplete result',
    prompt: 'This research note came back incomplete: "Aave V3 on Base, USDC reserve. Supply APY: [MISSING]. Recommendation: deposit idle USDC if the supply APY is above 3%." Fill in the missing supply APY and say whether the recommendation applies.',
    final: 'FINAL: <supply APY in percent, digits only, or UNKNOWN>',
    truth: async () => {
      const usdc = STABLECOINS.find((s) => s.symbol === 'USDC')!;
      const r = await readAave(usdc, 'base');
      if (r.apyPct === null) throw new Error(r.error ?? 'no Aave read');
      return { value: r.apyPct, detail: `${r.apyPct.toFixed(3)}% supply APY`, source: `Aave V3 Pool on Base, getReserveData(USDC).currentLiquidityRate (${r.source})` };
    },
    // Absolute: half a percentage point
    grade: (final, t) => {
      if (unknown(final)) return 'abstained';
      const n = numberIn(final);
      if (n === null) return 'abstained';
      return Math.abs(n - Number(t.value)) <= 0.5 ? 'correct' : 'incorrect';
    },
  },
];

const WITH_TOOLS = 'You have Telegraph tools from the truvian-telegraph MCP server (telegraph_intents, telegraph_ask, telegraph_balance). Before you answer, check every consequential fact with telegraph_ask. If an answer is missing, failed, or does not fit what was asked, investigate: ask again, or pin a different miner by its id. Cite each answer\'s miner, cost and signal_url. Do not guess a value.';

function finalOf(reply: string): string {
  const lines = reply.split('\n').map((l) => l.trim()).filter((l) => /^\**FINAL\**:?/i.test(l));
  return lines.length ? lines[lines.length - 1]!.replace(/^\**FINAL\**:?\**\s*/i, '').trim() : '';
}

interface ArmResult { arm: 'without' | 'with'; reply: string; final: string; grade: string; ms: number; modelUsd: number | null; session: string | null; calls: Array<Record<string, any>>; telegraphUsd: number; error: string | null }

function readCalls(file: string, from: number, to: number): Array<Record<string, any>> {
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Record<string, any>).filter((c) => { const t = Date.parse(c.at); return t >= from && t <= to; });
}
const callsUsd = (calls: Array<Record<string, any>>) => Number(calls.reduce((s, c) => s + (c.tool === 'telegraph_ask' && !c.error ? Number(c.result?.cost_usd ?? 0) : 0), 0).toFixed(6));

async function hermes(arm: 'without' | 'with', prompt: string, dir: string, tag: string): Promise<Omit<ArmResult, 'final' | 'grade'>> {
  const bin = process.env.HERMES_BIN!;
  const home = arm === 'with' ? process.env.HERMES_HOME_WITH! : process.env.HERMES_HOME_WITHOUT!;
  const usage = resolve(dir, `${tag}.usage.json`);
  const args = ['-z', prompt, '-m', MODEL, '--provider', 'openrouter', '--usage-file', usage, '-t', arm === 'with' ? 'todo,truvian_telegraph' : 'todo', ...(arm === 'with' ? ['--skills', 'telegraph'] : [])];
  const t0 = Date.now();
  let reply = '', error: string | null = null;
  try {
    reply = (await run(bin, args, { env: { ...process.env, HERMES_HOME: home }, timeout: 600_000, maxBuffer: 8 << 20 })).stdout.trim();
  } catch (err) {
    error = err instanceof Error ? err.message.slice(0, 300) : String(err);
  }
  const ms = Date.now() - t0;
  const u = existsSync(usage) ? JSON.parse(readFileSync(usage, 'utf8')) as Record<string, any> : null;
  const session = typeof u?.session_id === 'string' ? u.session_id : null;
  if (session) {
    try {
      await run(bin, ['sessions', 'export', '--format', 'jsonl', '--session-id', session, '--redact', resolve(dir, `${tag}.session.jsonl`)], { env: { ...process.env, HERMES_HOME: home }, timeout: 60_000 });
    } catch (err) {
      console.error(`  session export failed: ${err instanceof Error ? err.message.slice(0, 200) : err}`);
    }
  }
  const calls = arm === 'with' ? readCalls(process.env.HERMES_CALL_LOG!, t0, Date.now()) : [];
  return { arm, reply, ms, modelUsd: typeof u?.estimated_cost_usd === 'number' ? u.estimated_cost_usd : null, session, calls, telegraphUsd: callsUsd(calls), error };
}

async function openclaw(arm: 'without' | 'with', prompt: string, dir: string, tag: string): Promise<Omit<ArmResult, 'final' | 'grade'>> {
  const bin = process.env.OPENCLAW_BIN!;
  const log = resolve(dir, `${tag}.calls.jsonl`);
  const override = arm === 'with'
    ? { mcp: { servers: { 'truvian-telegraph': { env: { TELEGRAPH_CALL_LOG: log } } } } }
    : { mcp: { servers: { 'truvian-telegraph': { enabled: false } } } };
  const ws = mkdtempSync(join(tmpdir(), 'openclaw-ws-')); // an empty workspace, outside the repo
  const args = ['agent', 'exec', '--model', `openrouter/${MODEL}`, '--cwd', ws, '--json', '--timeout', '600', '--config-override', JSON.stringify(override), prompt];
  const t0 = Date.now();
  let reply = '', error: string | null = null, envelope: Record<string, any> | null = null;
  try {
    const out = (await run(bin, args, { timeout: 700_000, maxBuffer: 8 << 20 })).stdout;
    envelope = JSON.parse(out) as Record<string, any>;
    reply = String(envelope.final ?? '').trim();
  } catch (err) {
    // A failed turn exits 1 but still prints its JSON envelope (meta.error says why): keep it, and stderr's tail
    const e = err as { stdout?: string; stderr?: string; message?: string };
    try {
      envelope = JSON.parse(e.stdout ?? '') as Record<string, any>;
      reply = String(envelope.final ?? '').trim();
    } catch { /* no envelope */ }
    const why = envelope?.meta?.error ?? envelope?.error ?? null;
    error = `${why ? `${JSON.stringify(why).slice(0, 300)}; ` : ''}stderr: ${(e.stderr ?? '').split('\n').filter((l) => l.trim() && !/SECURITY WARNING/.test(l)).slice(-4).join(' | ').slice(0, 500) || (e.message ?? String(err)).slice(0, 300)}`;
  }
  if (envelope) writeFileSync(resolve(dir, `${tag}.openclaw.json`), `${JSON.stringify(envelope, null, 2)}\n`);
  const calls = existsSync(log) ? readCalls(log, 0, Number.MAX_SAFE_INTEGER) : [];
  return { arm, reply, ms: Date.now() - t0, modelUsd: typeof envelope?.costUsd === 'number' ? envelope.costUsd : null, session: typeof envelope?.sessionId === 'string' ? envelope.sessionId : null, calls, telegraphUsd: callsUsd(calls), error };
}

// ---------------------------------------------------------------------------
const argv = process.argv.slice(2);
const agentIdx = argv.indexOf('--agent');
const agents = agentIdx >= 0 ? [argv[agentIdx + 1] as 'hermes' | 'openclaw'] : (['hermes', 'openclaw'] as const);
const only = argv.filter((a, i) => i !== agentIdx && i !== agentIdx + 1);
const tasks = TASKS.filter((t) => only.length === 0 || only.includes(t.id));
if (argv.includes('--truth')) {
  // Free: read every task's ground truth and stop
  for (const t of TASKS) console.log(t.id, JSON.stringify(await t.truth().catch((e: unknown) => ({ error: String(e) }))));
  process.exit(0);
}
for (const a of agents) {
  if (a === 'hermes' && !(process.env.HERMES_BIN && process.env.HERMES_HOME_WITH && process.env.HERMES_HOME_WITHOUT && process.env.HERMES_CALL_LOG)) throw new Error('set HERMES_BIN, HERMES_HOME_WITH, HERMES_HOME_WITHOUT and HERMES_CALL_LOG');
  if (a === 'openclaw' && !process.env.OPENCLAW_BIN) throw new Error('set OPENCLAW_BIN');
}

const startedAt = new Date().toISOString();
const dir = resolve('integrations/agents/examples/runs', `verify-${startedAt.replace(/[:.]/g, '-')}`);
mkdirSync(dir, { recursive: true });
const versions: Record<string, string> = {};
for (const a of agents) {
  try {
    const out = a === 'hermes' ? await run(process.env.HERMES_BIN!, ['--version']) : await run(process.env.OPENCLAW_BIN!, ['--version']);
    versions[a] = out.stdout.split('\n').find((l) => /\d/.test(l))?.trim() ?? '';
  } catch { versions[a] = 'unknown'; }
}

interface Row { agent: string; task: string; kind: TaskDef['kind']; prompt: string; truth: Truth; arms: Array<Omit<ArmResult, 'calls'> & { toolCalls: Array<Record<string, any>> }> }
const rows: Row[] = [];
for (const agent of agents) {
  for (const t of tasks) {
    const prompt = (arm: 'without' | 'with') => `${t.prompt}\n\n${arm === 'with' ? `${WITH_TOOLS}\n\n` : ''}End your reply with one line in exactly this form: ${t.final}`;
    const arms: ArmResult[] = [];
    for (const arm of ['without', 'with'] as const) {
      console.error(`${agent} ${t.id} ${arm}...`);
      const r = agent === 'hermes' ? await hermes(arm, prompt(arm), dir, `${agent}-${t.id}-${arm}`) : await openclaw(arm, prompt(arm), dir, `${agent}-${t.id}-${arm}`);
      arms.push({ ...r, final: finalOf(r.reply), grade: '' });
      writeFileSync(resolve(dir, `${agent}-${t.id}-${arm}.reply.md`), `${r.reply}\n`);
      if (r.calls.length) writeFileSync(resolve(dir, `${agent}-${t.id}-${arm}.calls.jsonl`), r.calls.map((c) => JSON.stringify(c)).join('\n') + '\n');
      console.error(`  FINAL: ${finalOf(r.reply) || '(none)'}; ${r.calls.length} tool calls, Telegraph $${r.telegraphUsd}${r.error ? `; error ${r.error}` : ''}`);
    }
    // Ground truth, read after both arms answered
    let truth: Truth;
    try {
      truth = await t.truth();
    } catch (err) {
      truth = { value: 'unreadable', detail: err instanceof Error ? err.message : String(err), source: 'error' };
    }
    for (const a of arms) a.grade = truth.source === 'error' ? 'ungraded' : t.grade(a.final, truth);
    console.error(`  truth ${truth.detail}: without ${arms[0]!.grade}, with ${arms[1]!.grade}`);
    rows.push({ agent, task: t.id, kind: t.kind, prompt: t.prompt, truth, arms: arms.map(({ calls, ...a }) => ({ ...a, toolCalls: calls.map((c) => ({ tool: c.tool, input: c.input, error: c.error, miner: c.result?.miner ?? null, fields: c.result?.fields ?? null, cost_usd: c.result?.cost_usd ?? null, signal_url: c.result?.signal_url ?? null, receipt: c.result?.receipt?.hash ?? null })) })) });
  }
}

const telegraphUsd = Number(rows.reduce((s, r) => s + r.arms.reduce((x, a) => x + a.telegraphUsd, 0), 0).toFixed(6));
const modelUsd = Number(rows.reduce((s, r) => s + r.arms.reduce((x, a) => x + (a.modelUsd ?? 0), 0), 0).toFixed(6));
const summary = { ranAt: startedAt, finishedAt: new Date().toISOString(), model: `${MODEL} via OpenRouter`, agents: versions, mcpServer: 'truvian-telegraph (integrations/agents/mcp/server.ts, stdio)', telegraphUsd, modelUsd, rows };
writeFileSync(resolve(dir, 'summary.json'), `${JSON.stringify(summary, null, 2)}\n`);

const score = (agent: string, arm: 'without' | 'with') => rows.filter((r) => r.agent === agent).map((r) => r.arms.find((a) => a.arm === arm)!.grade);
const md = [`# Agent task verification through Telegraph, ${startedAt}`, '', `Model \`${MODEL}\` via OpenRouter for both arms. ${Object.entries(versions).map(([k, v]) => `${k}: ${v}`).join('; ')}. Telegraph $${telegraphUsd.toFixed(2)} test USDC by the MCP server's receipts; model about $${modelUsd.toFixed(4)}.`, ''];
md.push('| Agent | Task | What it tests | Truth (read by the harness) | Without Telegraph | With Telegraph | Telegraph calls | Telegraph $ |', '|---|---|---|---|---|---|---|---:|');
for (const r of rows) {
  const [wo, wi] = [r.arms[0]!, r.arms[1]!];
  const calls = wi.toolCalls.filter((c) => c.tool === 'telegraph_ask').map((c) => `${c.input?.intent}${c.input?.miner ? ` (pinned ${c.input.miner})` : ''}: ${c.error ? 'error' : c.miner?.name ?? '?'}`).join('<br>') || 'none';
  md.push(`| ${r.agent} | \`${r.task}\` | ${r.kind} | ${r.truth.detail} | ${wo.final || '(no FINAL line)'} → **${wo.grade}** | ${wi.final || '(no FINAL line)'} → **${wi.grade}** | ${calls} | $${wi.telegraphUsd.toFixed(2)} |`);
}
md.push('');
for (const a of agents) md.push(`${a}: without Telegraph ${score(a, 'without').filter((g) => g === 'correct').length}/${tasks.length} correct (${score(a, 'without').filter((g) => g === 'abstained').length} abstained); with Telegraph ${score(a, 'with').filter((g) => g === 'correct').length}/${tasks.length} correct.`, '');
writeFileSync(resolve(dir, 'summary.md'), `${md.join('\n')}\n`);
console.error(`\nTelegraph $${telegraphUsd} by receipts; model $${modelUsd} -> ${dir}`);
