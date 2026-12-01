/**
 * Run the three Coze workflows end to end over HTTP (ByteDance use case #34).
 *
 * Starts the platform route (src/platforms/routes.ts) on 127.0.0.1 with a
 * one-off key capped at what is left of the recorded-runs budget, then runs
 * every workflow in integrations/platforms/coze/workflows on its example
 * inputs exactly as Coze would: each plugin node is an HTTP call to the route,
 * each code node runs the workflow file's own code. Real Telegraph answers,
 * real chain reads.
 *
 *   DOTENV_CONFIG_PATH=/path/to/.env npx tsx src/scripts/platforms-coze-run.ts
 *
 * Writes integrations/platforms/runs/coze-<time>.json and appends every answer
 * bought to integrations/platforms/runs/spend-ledger.jsonl.
 */
import 'dotenv/config';
import { randomBytes } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import Fastify from 'fastify';
import { livePort, type Evidence } from '../platforms/core.js';
import { registerPlatformRoutes } from '../platforms/routes.js';
import { appendLedger, ledgerSpent, RUNS_DIR, runCap, runId } from '../platforms/runLedger.js';
import { runWorkflow, type Workflow } from '../platforms/workflow.js';
import { openApi } from '../platforms/specs.js';

const RUN = runId('coze');
const cap = runCap(Number(process.env.COZE_RUN_CAP_USD) > 0 ? Number(process.env.COZE_RUN_CAP_USD) : 0.15);
if (cap < 0.03) throw new Error(`the recorded-runs budget is spent ($${ledgerSpent()} so far)`);
if (!process.env.TELEGRAPH_API_KEY) throw new Error('TELEGRAPH_API_KEY is not set');

const only = process.argv.slice(2);
const dir = resolve('integrations/platforms/coze/workflows');
const workflows = readdirSync(dir).filter((f) => f.endsWith('.json')).sort()
  .map((f) => JSON.parse(readFileSync(resolve(dir, f), 'utf8')) as Workflow)
  .filter((w) => only.length === 0 || only.includes(w.name));

const secret = randomBytes(24).toString('hex');
const app = Fastify({ logger: false });
registerPlatformRoutes(app, { port: livePort, keys: [{ label: 'coze-run', secret, dailyCapUsd: cap }], origin: 'http://127.0.0.1', deadlineMs: 170_000 });
const address = await app.listen({ host: '127.0.0.1', port: 0 });
console.error(`platform route at ${address}, key capped at $${cap.toFixed(2)} for this run`);

// The response the OpenAPI document promises, checked at its top level on every call.
const spec = openApi('coze') as { paths: Record<string, { post: { operationId: string; responses: Record<string, { content: Record<string, { schema: { properties?: Record<string, { type: string }> } }> }> } }> };
const declared = new Map(Object.values(spec.paths).map((p) => [p.post.operationId, p.post.responses['200']!.content['application/json']!.schema.properties ?? {}]));
function conforms(tool: string, body: Record<string, unknown>): string[] {
  const props = declared.get(tool) ?? {};
  const problems: string[] = [];
  for (const [k, s] of Object.entries(props)) {
    const v = body[k];
    if (v === undefined) { problems.push(`missing ${k}`); continue; }
    const type = Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v === 'number' ? 'number' : typeof v;
    if (type !== s.type && !(s.type === 'integer' && type === 'number')) problems.push(`${k} is ${type}, declared ${s.type}`);
  }
  return problems;
}

const evidence: Evidence[] = [];
const conformance: Array<{ tool: string; status: number; problems: string[] }> = [];
const call = async (tool: string, args: Record<string, unknown>) => {
  const t0 = Date.now();
  const res = await fetch(`${address}/api/platform/v1/${tool.replace(/_/g, '-')}`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': secret }, body: JSON.stringify(args), signal: AbortSignal.timeout(200_000),
  });
  const body = (await res.json()) as Record<string, unknown>;
  if (res.status === 200) {
    conformance.push({ tool, status: res.status, problems: conforms(tool, body) });
    for (const e of (body.evidence as Evidence[]) ?? []) { evidence.push(e); appendLedger(RUN, 'coze', e); }
  } else conformance.push({ tool, status: res.status, problems: [`HTTP ${res.status}: ${String(body.message ?? body.error)}`] });
  console.error(`  ${tool} ${res.status} ${String(body.summary ?? body.message ?? '').slice(0, 200)}`);
  return { status: res.status, body, ms: Date.now() - t0 };
};

const startedAt = new Date().toISOString();
const smoke = await call('list_intents', { search: 'fact' });
const runs = [];
for (const wf of workflows) {
  for (const ex of wf.example_inputs) {
    console.error(`\n${wf.name}: ${ex.label}`);
    const t0 = Date.now();
    try {
      const out = await runWorkflow(wf, ex.input, call);
      runs.push({ workflow: wf.name, label: ex.label, input: ex.input, ms: Date.now() - t0, output: out.output, nodes: out.nodes });
      console.error(`  -> ${JSON.stringify(out.output).slice(0, 400)}`);
    } catch (err) {
      runs.push({ workflow: wf.name, label: ex.label, input: ex.input, ms: Date.now() - t0, error: err instanceof Error ? err.message : String(err) });
    }
  }
}
await app.close();

const spent = Number(evidence.reduce((s, e) => s + e.costUsd, 0).toFixed(6));
const record = {
  run: RUN, platform: 'coze', useCase: 'ByteDance #34 Coze Intelligence Marketplace Integration', startedAt, finishedAt: new Date().toISOString(),
  honesty: 'Run locally against the plugin\'s HTTP route (the same code truvian.xyz serves once deployed), not inside Coze: publishing to Coze needs the operator\'s Coze account. Telegraph answers and chain reads are real; Telegraph is paid in test USDC (Season II devnode). Suppliers, orders and the ad are examples; the Base transactions are real (settlement records S-1 and S-4).',
  capUsd: cap, spentUsd: spent, answers: evidence.length, answered: evidence.filter((e) => e.ok).length, secondOpinions: evidence.filter((e) => e.purpose === 'second-opinion').length,
  conformance: { calls: conformance.length, conforming: conformance.filter((c) => c.status === 200 && c.problems.length === 0).length, problems: conformance.filter((c) => c.problems.length) },
  smoke: { listIntents: smoke.body.summary },
  runs,
  receipts: evidence.map((e) => ({ id: e.id, intent: e.intent, ok: e.ok, purpose: e.purpose, miner: e.minerName ?? e.minerId, servedRank: e.servedRank, costUsd: e.costUsd, signal: e.signalUrl, receipt: e.receipt?.hash ?? null, error: e.error })),
};
const file = resolve(RUNS_DIR, `${RUN}.json`);
writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`);
console.error(`\nspent $${spent} on ${evidence.length} answers; wrote ${file}`);
