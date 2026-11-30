/**
 * Proof run: start the truvian-telegraph MCP server over stdio as an agent
 * would, list its tools, and call them for real. Writes the transcript to
 * examples/runs/. Reads TELEGRAPH_API_KEY from the environment or from the
 * repo's .env (never printed).
 *
 *   cd integrations/agents/mcp && npm run demo
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const here = dirname(fileURLToPath(import.meta.url));
const mcpDir = here;
function envFromFile(file: string, name: string): string | undefined {
  if (!existsSync(file)) return undefined;
  const line = readFileSync(file, 'utf8').split('\n').find((l) => l.startsWith(`${name}=`));
  return line?.slice(name.length + 1).trim().replace(/^["']|["']$/g, '') || undefined;
}
const key = process.env.TELEGRAPH_API_KEY ?? envFromFile(resolve(here, '../../../.env'), 'TELEGRAPH_API_KEY');

const transport = new StdioClientTransport({
  command: join(mcpDir, 'node_modules/.bin/tsx'),
  args: [join(mcpDir, 'server.ts')],
  env: { PATH: process.env.PATH ?? '', ...(key ? { TELEGRAPH_API_KEY: key } : {}), TELEGRAPH_MAX_USD: '0.05' },
});
const client = new Client({ name: 'truvian-demo-client', version: '0.1.0' });
await client.connect(transport);

const log: Array<{ step: string; at: string; result: unknown }> = [];
const step = async (name: string, tool: string, args: Record<string, unknown>) => {
  const t0 = Date.now();
  const r: any = await client.callTool({ name: tool, arguments: args }, undefined, { timeout: 300_000 });
  const parsed = (() => { try { return JSON.parse(r.content?.[0]?.text ?? 'null'); } catch { return r.content?.[0]?.text; } })();
  log.push({ step: name, at: new Date().toISOString(), result: { tool, args, isError: r.isError ?? false, ms: Date.now() - t0, output: parsed } });
  console.log(`\n== ${name} (${Date.now() - t0} ms)${r.isError ? ' ERROR' : ''}\n${JSON.stringify(parsed, null, 2).slice(0, 1600)}`);
  return parsed;
};

const tools = await client.listTools();
console.log('tools:', tools.tools.map((t) => t.name).join(', '));
log.push({ step: 'list tools', at: new Date().toISOString(), result: tools.tools.map((t) => t.name) });

await step('find gas intents', 'telegraph_intents', { search: 'gas' });
await step('GAS_PRICE_GENERAL schema', 'telegraph_intents', { intent: 'GAS_PRICE_GENERAL' });
await step('buy: gas price on Base', 'telegraph_ask', { intent: 'GAS_PRICE_GENERAL', params: { chain: 'base' } });
await step('escrow balance', 'telegraph_balance', {});
const pf = await step('Truvian listing review: UNI on Ethereum, issuer screened', 'truvian_preflight', {
  mode: 'listing', chain: 'ethereum', token: '0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984', issuer: 'Uniswap Labs',
});
if (pf?.memo?.id) await step('verify the memo', 'truvian_memo', { id: pf.memo.id });

await client.close();
const out = join(here, '../examples/runs', `mcp-demo-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
writeFileSync(out, JSON.stringify(log, null, 2));
console.log(`\ntranscript -> ${out}`);
