/**
 * Runs a Coze-style workflow definition (integrations/platforms/coze/workflows/*.json)
 * against the plugin's HTTP API, so the definitions a user rebuilds in Coze's
 * canvas are the same ones that ran here.
 *
 * Node types, as Coze names them:
 *   start    the workflow's inputs
 *   plugin   one plugin tool call: {tool, args} with {{node.path}} references
 *   loop     the same plugin call for each item of an array ({{item.x}} inside)
 *   code     a Coze code node: `async function main({ params }) { ... return {...} }`
 *   end      the workflow's output, from references
 */
export interface WorkflowNode {
  id: string;
  type: 'start' | 'plugin' | 'loop' | 'code' | 'end';
  title?: string;
  tool?: string;
  args?: Record<string, unknown>;
  over?: string;
  params?: Record<string, unknown>;
  code?: string;
  output?: Record<string, unknown>;
}

export interface Workflow {
  name: string;
  description: string;
  inputs: Record<string, unknown>;
  nodes: WorkflowNode[];
  /** Inputs the workflow was run on (labelled) */
  example_inputs: Array<{ label: string; input: Record<string, unknown> }>;
}

export type PluginCall = (tool: string, args: Record<string, unknown>) => Promise<{ status: number; body: Record<string, unknown>; ms: number }>;

export interface NodeRun { id: string; type: string; ms: number; calls: Array<{ tool: string; args: Record<string, unknown>; status: number; body: Record<string, unknown>; ms: number }>; output: unknown }

function lookup(ctx: Record<string, unknown>, path: string): unknown {
  return path.split('.').reduce<unknown>((v, k) => (v && typeof v === 'object' ? (v as Record<string, unknown>)[k] : undefined), ctx);
}

/** Replace {{a.b}} references: a whole-string reference keeps its type, embedded ones become text. Pure. */
export function resolveRefs(v: unknown, ctx: Record<string, unknown>): unknown {
  if (typeof v === 'string') {
    const whole = /^\{\{\s*([\w.]+)\s*\}\}$/.exec(v);
    if (whole) return lookup(ctx, whole[1]!);
    return v.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_m, p: string) => { const x = lookup(ctx, p); return x === undefined || x === null ? '' : typeof x === 'string' ? x : JSON.stringify(x); });
  }
  if (Array.isArray(v)) return v.map((x) => resolveRefs(x, ctx));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, resolveRefs(x, ctx)]));
  return v;
}

/** A Coze code node's `main`, run on its params. */
export async function runCode(code: string, params: Record<string, unknown>): Promise<unknown> {
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  const main = new Function(`${code}\nreturn main;`)() as (a: { params: Record<string, unknown> }) => Promise<unknown>;
  return main({ params });
}

export async function runWorkflow(wf: Workflow, input: Record<string, unknown>, call: PluginCall): Promise<{ nodes: NodeRun[]; output: unknown }> {
  const ctx: Record<string, unknown> = {};
  const nodes: NodeRun[] = [];
  let output: unknown = null;
  for (const node of wf.nodes) {
    const t0 = Date.now();
    const run: NodeRun = { id: node.id, type: node.type, ms: 0, calls: [], output: null };
    if (node.type === 'start') run.output = input;
    else if (node.type === 'plugin') {
      const args = resolveRefs(node.args ?? {}, ctx) as Record<string, unknown>;
      const r = await call(node.tool!, args);
      run.calls.push({ tool: node.tool!, args, ...r });
      run.output = r.body;
    } else if (node.type === 'loop') {
      const items = resolveRefs(node.over, ctx);
      if (!Array.isArray(items)) throw new Error(`loop ${node.id}: ${node.over} is not an array`);
      const outs: unknown[] = [];
      for (const item of items) {
        const args = resolveRefs(node.args ?? {}, { ...ctx, item }) as Record<string, unknown>;
        const r = await call(node.tool!, args);
        run.calls.push({ tool: node.tool!, args, ...r });
        outs.push(r.body);
      }
      run.output = { outputs: outs };
    } else if (node.type === 'code') {
      run.output = await runCode(node.code!, resolveRefs(node.params ?? {}, ctx) as Record<string, unknown>);
    } else if (node.type === 'end') {
      output = resolveRefs(node.output ?? {}, ctx);
      run.output = output;
    }
    ctx[node.id] = run.output;
    run.ms = Date.now() - t0;
    nodes.push(run);
  }
  return { nodes, output };
}
