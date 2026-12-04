#!/usr/bin/env -S npx tsx
/**
 * truvian-telegraph: an MCP server (stdio) that gives any MCP-capable agent
 * (OpenClaw, Hermes Agent, Claude, Codex, ...) Telegraph's ranked specialist
 * intelligence and Truvian's signed decision desks, without integrating each
 * provider.
 *
 * Tools
 *   telegraph_intents   list the node's intents, or one intent's input params and response fields
 *   telegraph_ask       buy one answer to any intent from Telegraph's ranked miners (your API key's escrow)
 *   telegraph_balance   your escrow balance and what this session has spent
 *   truvian_preflight   a signed Truvian decision on a token (trade / listing), holdings claim or payment
 *   truvian_memo        fetch a signed Truvian memo by id and verify its signature
 *
 * Environment
 *   TELEGRAPH_API_KEY            required for telegraph_ask / telegraph_balance (anjoman.ai -> API keys)
 *   TELEGRAPH_MAX_USD            spend cap for this server process, default 0.25
 *   TELEGRAPH_API_URL            default https://backend.telegraphprotocol.com
 *   TELEGRAPH_NODE_URL           default https://devnode.telegraphprotocol.com
 *   TRUVIAN_URL                  default https://truvian.xyz
 *   TELEGRAPH_CALL_LOG           optional file: every tool call and its result, one JSON line each
 *
 * Endpoints used (read from Truvian's own client, src/shield/telegraph.ts):
 *   GET  {NODE}/engine/v1/intents, GET {NODE}/engine/v1/intents/<name>
 *   POST {API}/engine/ask  {intent, params}   (Bearer API key) -> {result: envelope, receipt}
 *   POST {API}/engine/ask/<nodeMinerId>       pinned to one miner
 *   GET  {API}/engine/escrow/balance          (Bearer API key)
 *   POST {TRUVIAN}/api/preflight, GET {TRUVIAN}/api/memo/<id> | /api/work/<id>, POST {TRUVIAN}/api/memo/verify
 *
 * Season II note: Telegraph's devnode settles in TEST USDC (Ethereum Sepolia
 * escrow). Answers are real miner answers; the money is not.
 */
import { appendFileSync } from 'node:fs';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

// Truvian's do-not-ask list: miner ids the operator chose not to buy from, and the intents they serve.
const BLOCKED_MINERS = new Set(['2611217', '6198', ...(process.env.TELEGRAPH_BLOCKED_MINERS ?? '').split(',').map((s) => s.trim()).filter(Boolean)]);
const BLOCKED_INTENTS = new Set(['SLA_COMPLIANCE_GENERAL', 'SERVER_UPTIME_MONITOR_GENERAL', 'API_HEALTH_CHECK_GENERAL', 'CONTRACT_OBLIGATION_AUDIT_GENERAL']);
const API = (process.env.TELEGRAPH_API_URL ?? 'https://backend.telegraphprotocol.com').replace(/\/+$/, '');
const NODE = (process.env.TELEGRAPH_NODE_URL ?? 'https://devnode.telegraphprotocol.com').replace(/\/+$/, '');
const TRUVIAN = (process.env.TRUVIAN_URL ?? 'https://truvian.xyz').replace(/\/+$/, '');
const MAX_USD = Number(process.env.TELEGRAPH_MAX_USD ?? '0.25');
let spentUsd = 0;
let asks = 0;

const text = (value: unknown) => ({ content: [{ type: 'text' as const, text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }] });
const fail = (message: string) => ({ ...text({ error: message }), isError: true });

async function getJson(url: string, init: RequestInit = {}, timeoutMs = 20_000): Promise<{ status: number; body: any }> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  const raw = await res.text();
  let body: any = raw;
  try { body = JSON.parse(raw); } catch { /* keep the text */ }
  return { status: res.status, body };
}

/**
 * With TELEGRAPH_CALL_LOG set, every tool call is appended to that file as one
 * JSON line (time, tool, input, error or not, the result the agent saw): a
 * record of what was bought and what came back, receipts included, that does
 * not depend on which agent made the call. The API key is never in it.
 */
const CALL_LOG = process.env.TELEGRAPH_CALL_LOG?.trim() || null;
type ToolResult = { content: Array<{ type: 'text'; text: string }>; isError?: boolean };
function logged<A extends unknown[]>(tool: string, handler: (...args: A) => Promise<ToolResult>): (...args: A) => Promise<ToolResult> {
  return async (...args: A) => {
    const started = Date.now();
    const out = await handler(...args);
    if (CALL_LOG) {
      let result: unknown = out.content[0]?.text ?? null;
      try { result = JSON.parse(String(result)); } catch { /* keep the text */ }
      appendFileSync(CALL_LOG, `${JSON.stringify({ at: new Date(started).toISOString(), ms: Date.now() - started, tool, input: args[0] ?? null, error: out.isError === true, result })}\n`);
    }
    return out;
  };
}

const server = new McpServer({ name: 'truvian-telegraph', version: '0.1.0' });

server.registerTool('telegraph_intents', {
  title: 'Telegraph intents',
  description: 'List the intents Telegraph miners answer (optionally filtered by a search word), or, with `intent`, that intent\'s required input params and response fields. Call this before telegraph_ask to get the exact intent name and params.',
  inputSchema: { search: z.string().optional().describe('word to filter intent names/descriptions, e.g. "gas", "sanction", "price"'), intent: z.string().optional().describe('exact intent name, e.g. GAS_PRICE_GENERAL') },
}, logged('telegraph_intents', async ({ search, intent }) => {
  try {
    if (intent) {
      const { status, body } = await getJson(`${NODE}/engine/v1/intents/${encodeURIComponent(intent)}`);
      if (status !== 200) return fail(`node answered ${status} for intent ${intent}`);
      // The intent's active miners (GET /api/miners?intent=), so a second opinion can be pinned by id; the do-not-ask list is left out
      const cat = await getJson(`${NODE}/api/miners?intent=${encodeURIComponent(intent)}`).catch(() => ({ status: 0, body: null }));
      const miners = Array.isArray(cat.body)
        ? cat.body.filter((m: any) => m.activation_status === 'active' && !BLOCKED_MINERS.has(String(m.id))).slice(0, 25).map((m: any) => ({ id: String(m.id), name: m.name, price_usd: Number(m.min_price_usdc) / 1e6 }))
        : null;
      return text({
        intent: body.intent_name, family: body.family, miner_count: body.miner_count,
        params: (body.request?.params ?? []).map((p: any) => ({ name: p.name, type: p.type, required: p.required, description: p.description })),
        response_fields: (body.response?.fields ?? []).map((f: any) => ({ name: f.name, type: f.type, unit: f.unit, scored: f.scored ?? false, description: f.description })),
        miners: miners ?? 'the miner catalog could not be read',
      });
    }
    const { status, body } = await getJson(`${NODE}/engine/v1/intents`);
    if (status !== 200) return fail(`node answered ${status}`);
    const words = (search ?? '').toLowerCase().split(/\s+/).filter(Boolean);
    const list = (body.intents ?? [])
      .filter((i: any) => i.lifecycle_state !== 'retired')
      .filter((i: any) => words.every((w) => `${i.intent_name} ${i.description ?? ''}`.toLowerCase().includes(w)))
      .map((i: any) => ({ intent: i.intent_name, miners: i.miner_count, about: String(i.description ?? '').split('. ')[0]?.slice(0, 160) }));
    return text({ count: list.length, intents: list.slice(0, 60) });
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }
}));

server.registerTool('telegraph_ask', {
  title: 'Ask Telegraph',
  description: 'Buy one answer to a Telegraph intent from its ranked miners, paid from your API key\'s escrow (about $0.01; test USDC on the Season II devnode). Returns the typed answer fields, which miner answered, the cost, the node\'s signal hash (public proof of the answer) and the payment receipt. Common intents and params: GAS_PRICE_GENERAL {chain}; CRYPTO_PRICE_USD {symbol}; SANCTIONS_SCREENING_MATCH_GENERAL {name} (screen a company or person by name); CORPORATE_REGISTRY_LOOKUP_GENERAL {company, jurisdiction}; CRYPTO_YIELD_RATE_GENERAL {project, symbol, chain}; TVL_LOOKUP_GENERAL {protocol}; NEWS_SEARCH_GENERAL {query}; TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL {token} (one string naming the token, its address and chain, e.g. "USDC (0x8335...) on Base"); WALLET_BALANCE_CHECK_GENERAL {address, chain, token}. For anything else get the exact name and params from telegraph_intents. One answer is one miner\'s word: when a figure decides something, or disagrees with what you were told, pin a second miner (telegraph_intents with {"intent": ...} lists the intent\'s miners and their ids) and compare before relying on it.',
  inputSchema: {
    intent: z.string().describe('exact intent name, e.g. GAS_PRICE_GENERAL'),
    // A JSON string and a numeric miner id are accepted too: in OpenClaw on 4 Dec, gpt-4o-mini's telegraph_ask
    // calls were refused by schema validation 20 times in one turn, before this server could say what was wrong
    params: z.union([z.record(z.unknown()), z.string()]).optional().describe('the intent\'s typed params as an object, e.g. {"chain":"base"}'),
    miner: z.union([z.string(), z.number()]).optional().describe('optional node miner id (registration id) to pin the ask to one miner (no routing, no fallback)'),
  },
}, logged('telegraph_ask', async ({ intent, params: rawParams, miner: rawMiner }) => {
  let params: Record<string, unknown>;
  try {
    params = typeof rawParams === 'string' ? JSON.parse(rawParams) : rawParams ?? (() => { throw new Error('missing'); })();
    if (typeof params !== 'object' || params === null || Array.isArray(params)) throw new Error('not an object');
  } catch {
    return fail(`params must be an object of the intent's typed params, e.g. {"name":"Acme Ltd"} for SANCTIONS_SCREENING_MATCH_GENERAL; got ${JSON.stringify(rawParams ?? null).slice(0, 120)}. telegraph_intents with {"intent": "${intent}"} lists them.`);
  }
  const miner = rawMiner === undefined || rawMiner === '' ? undefined : String(rawMiner);
  const key = process.env.TELEGRAPH_API_KEY?.trim();
  if (!key) return fail('TELEGRAPH_API_KEY is not set. Create one at https://anjoman.ai (Dashboard -> API keys) and fund its escrow.');
  if ((miner && BLOCKED_MINERS.has(miner)) || BLOCKED_INTENTS.has(intent)) return fail(`${miner && BLOCKED_MINERS.has(miner) ? `miner ${miner}` : intent} is on Truvian's do-not-ask list (TELEGRAPH_BLOCKED_MINERS adds miner ids)`);
  if (spentUsd + 0.01 > MAX_USD + 1e-9) return fail(`spend cap reached: $${spentUsd.toFixed(2)} of TELEGRAPH_MAX_USD=$${MAX_USD} spent in this session`);
  const started = Date.now();
  try {
    const { status, body } = await getJson(`${API}/engine/ask${miner ? `/${encodeURIComponent(miner)}` : ''}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ intent, params }),
    }, 90_000);
    if (status !== 200) return fail(`Telegraph answered HTTP ${status}: ${JSON.stringify(body).slice(0, 300)}`);
    const env = body?.result ?? {};
    const r = body?.receipt ?? null;
    const cost = r && Number.isFinite(Number(r.amount_uusdc)) ? Number(r.amount_uusdc) / 1e6 : Number(env.cost_usd_total ?? env.cost_usd ?? 0);
    spentUsd += cost; asks += 1;
    const signal = env.signal_hash ?? env.signalHash ?? null;
    return text({
      ok: env.result_shape === 'intent',
      intent, params,
      fields: env.result_shape === 'intent' ? env.result : null,
      field_status: env.field_status ?? null,
      raw_answer: env.result_shape === 'intent' ? undefined : env.result,
      miner: { id: env.miner_id ?? null, name: env.miner_name ?? null, served_rank: env.served_rank ?? null },
      cost_usd: cost,
      signal_hash: signal,
      signal_url: signal ? `${NODE}/engine/v1/signal/${signal}` : null,
      receipt: r ? { hash: r.receipt_hash, rail: r.rail, payer: r.payer, miner_registration: r.miner, amount_usd: Number(r.amount_uusdc) / 1e6, epoch: r.epoch_id, settlement: r.settlement } : null,
      latency_ms: Date.now() - started,
      session: { asks, spent_usd: Number(spentUsd.toFixed(4)), cap_usd: MAX_USD },
      network: 'Telegraph devnode, paid in test USDC (Season II)',
    });
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }
}));

server.registerTool('telegraph_balance', {
  title: 'Telegraph escrow balance',
  description: 'Your Telegraph escrow balance (USD) and what this server process has spent.',
  inputSchema: {},
}, logged('telegraph_balance', async () => {
  const key = process.env.TELEGRAPH_API_KEY?.trim();
  if (!key) return fail('TELEGRAPH_API_KEY is not set');
  try {
    const { status, body } = await getJson(`${API}/engine/escrow/balance`, { headers: { Authorization: `Bearer ${key}` } });
    if (status !== 200) return fail(`HTTP ${status}`);
    return text({ balance_usd: Number(body.effectiveBalance), session_spent_usd: Number(spentUsd.toFixed(4)), cap_usd: MAX_USD, note: 'test USDC on the Season II devnode' });
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }
}));

server.registerTool('truvian_preflight', {
  title: 'Truvian decision (signed memo)',
  description: 'Signed go/no-go decision on a TOKEN CONTRACT (requires a 0x token address): never use it to screen a company by name (use telegraph_ask with SANCTIONS_SCREENING_MATCH_GENERAL). mode "trade": may I buy this token through this pool (needs pool, tradeUsd)? mode "listing": should an exchange list this token (optional issuer to sanctions-screen, treasury)? Truvian buys each fact from Telegraph, checks it against the chain, applies fixed public rules and returns HOLD/REVIEW/REJECT (trade) or LIST/REVIEW/REJECT (listing) with every receipt. Free: 5 runs a day per IP. Takes up to ~2 minutes.',
  inputSchema: {
    mode: z.enum(['trade', 'listing']),
    chain: z.string().describe('ethereum, base, arbitrum, optimism, polygon or bsc'),
    token: z.string().describe('token contract address 0x...'),
    pool: z.string().optional().describe('DEX pool address (trade)'),
    tradeUsd: z.number().optional().describe('trade size in USD (trade)'),
    issuer: z.string().optional().describe('issuer legal name to screen (listing)'),
    treasury: z.string().optional().describe('issuer treasury wallet (listing)'),
  },
}, logged('truvian_preflight', async (input) => {
  try {
    const { status, body } = await getJson(`${TRUVIAN}/api/preflight`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) }, 290_000);
    if (status !== 200) return fail(`Truvian answered HTTP ${status}: ${JSON.stringify(body).slice(0, 300)}`);
    const m = body.memo ?? {};
    return text({
      decision: m.decision, rule: m.decisionRule,
      findings: (m.findings ?? []).map((f: any) => ({ severity: f.severity, rule: f.rule, title: f.title })),
      bought: (m.purchases ?? []).map((p: any) => ({ fact: p.key, intent: p.intent, ok: p.ok, miner: p.minerName ?? p.minerId, cost_usd: p.costUsd, signal: p.signalHash, receipt: p.receipt?.hash })),
      cost: m.cost,
      memo: { id: body.id, url: `${TRUVIAN}/preflight?m=${body.id}`, sha256: body.sha256, signer: body.signer, signature: body.signature },
    });
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }
}));

server.registerTool('truvian_memo', {
  title: 'Fetch and verify a Truvian memo',
  description: 'Fetch a signed Truvian memo by its 8-character id (decision memos and work memos) and verify its EIP-191 signature: the digest is recomputed from the memo and the signer recovered. Use it to check a memo someone hands you before relying on it.',
  inputSchema: { id: z.string().describe('memo id, e.g. vqIwW-wF') },
}, logged('truvian_memo', async ({ id }) => {
  try {
    let got = await getJson(`${TRUVIAN}/api/memo/${encodeURIComponent(id)}`);
    if (got.status === 404) got = await getJson(`${TRUVIAN}/api/work/${encodeURIComponent(id)}`);
    if (got.status !== 200) return fail(`no memo ${id} (HTTP ${got.status})`);
    const v = await getJson(`${TRUVIAN}/api/memo/verify`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ memo: got.body.memo, signature: got.body.signature }) });
    const m = got.body.memo ?? {};
    return text({ id, kind: m.kind ?? 'preflight', decision: m.decision ?? m.recommendation ?? null, createdAt: m.createdAt, verification: v.body, published_signer: got.body.signer });
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }
}));

await server.connect(new StdioServerTransport());
