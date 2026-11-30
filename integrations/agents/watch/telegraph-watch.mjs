#!/usr/bin/env node
/**
 * telegraph-watch: continuous autonomous intelligence for OpenClaw and Hermes
 * Agent (and any scheduler). One run = one cycle:
 *
 *   1. buy each watched fact from Telegraph's ranked miners, within a per-run
 *      USD budget (WATCH_MAX_USD, default 0.05);
 *   2. verify it against the chain where a chain read exists (gas against the
 *      chain's eth_gasPrice, ETH/USD against a Uniswap v3 pool); an answer the
 *      chain contradicts is discarded, never alerted on;
 *   3. compare with the last cycle and the item's thresholds;
 *   4. print a short alert ONLY when something significant happened.
 *
 * Silent runs print nothing on stdout or stderr, so Hermes' no-agent cron
 * ("empty stdout -> silent tick") and OpenClaw command automations (stdout is
 * the delivered message) notify the user only when it matters. Every run,
 * silent or not, is written to WATCH_DIR (state.json and runs/<time>.json)
 * with each answer's miner, cost, node signal hash and payment receipt.
 *
 *   TELEGRAPH_API_KEY=... node telegraph-watch.mjs [watchlist.json]
 *
 * Env: TELEGRAPH_API_KEY (required), WATCH_MAX_USD (0.05), WATCH_DIR
 * (~/.telegraph-watch), WATCH_VERBOSE=1 (diagnostics on stderr),
 * TELEGRAPH_API_URL, TELEGRAPH_NODE_URL. Node 20+, no dependencies.
 *
 * Season II: Telegraph's devnode is paid in TEST USDC; answers are real.
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const API = (process.env.TELEGRAPH_API_URL ?? 'https://backend.telegraphprotocol.com').replace(/\/+$/, '');
const NODE = (process.env.TELEGRAPH_NODE_URL ?? 'https://devnode.telegraphprotocol.com').replace(/\/+$/, '');
const KEY = process.env.TELEGRAPH_API_KEY?.trim();
const MAX_USD = Number(process.env.WATCH_MAX_USD ?? '0.05');
const DIR = resolve((process.env.WATCH_DIR ?? join(homedir(), '.telegraph-watch')).replace(/^~/, homedir()));
const verbose = process.env.WATCH_VERBOSE === '1';
const dbg = (...a) => { if (verbose) console.error(...a); };

const listFile = process.argv[2] ?? process.env.WATCH_LIST ?? join(here, 'watchlist.example.json');
const watchlist = JSON.parse(readFileSync(listFile, 'utf8'));
mkdirSync(join(DIR, 'runs'), { recursive: true });
const stateFile = join(DIR, 'state.json');
const state = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, 'utf8')) : {};

if (!KEY) { console.log('telegraph-watch: TELEGRAPH_API_KEY is not set, nothing was bought.'); process.exit(1); }

// Truvian's do-not-ask list: intents served by a miner the operator chose not to buy from.
const BLOCKED_INTENTS = new Set(['SLA_COMPLIANCE_GENERAL', 'SERVER_UPTIME_MONITOR_GENERAL', 'API_HEALTH_CHECK_GENERAL', 'CONTRACT_OBLIGATION_AUDIT_GENERAL']);

async function ask(intent, params) {
  if (BLOCKED_INTENTS.has(intent)) throw new Error(`${intent} is on Truvian's do-not-ask list`);
  const t0 = Date.now();
  const res = await fetch(`${API}/engine/ask`, {
    method: 'POST', headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ intent, params }), signal: AbortSignal.timeout(90_000),
  });
  const text = await res.text();
  let body; try { body = JSON.parse(text); } catch { body = text; }
  if (!res.ok) return { ok: false, error: `HTTP ${res.status}: ${String(typeof body === 'string' ? body : JSON.stringify(body)).slice(0, 160)}`, latencyMs: Date.now() - t0, costUsd: 0 };
  const env = body.result ?? {}, r = body.receipt ?? null;
  return {
    ok: env.result_shape === 'intent', fields: env.result_shape === 'intent' ? env.result : null,
    miner: env.miner_name ?? env.miner_id ?? null,
    costUsd: r ? Number(r.amount_uusdc) / 1e6 : Number(env.cost_usd ?? 0),
    signal: env.signal_hash ?? null, signalUrl: env.signal_hash ? `${NODE}/engine/v1/signal/${env.signal_hash}` : null,
    receipt: r?.receipt_hash ?? null, latencyMs: Date.now() - t0,
  };
}

async function rpc(url, method, params) {
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(15_000) });
  const j = await res.json();
  if (j.error) throw new Error(j.error.message);
  return j.result;
}

/** Chain checks: returns {status: agrees|disagrees|unchecked, chainValue, note}. */
async function check(spec, value) {
  if (!spec) return { status: 'unchecked', chainValue: null, note: 'no chain read for this fact' };
  try {
    let chain;
    if (spec.method === 'evm-gas') chain = Number(BigInt(await rpc(spec.rpc, 'eth_gasPrice', []))) / 1e9;
    else if (spec.method === 'univ3-usdc-weth-price') {
      // slot0() of a USDC(token0, 6 dp)/WETH(token1, 18 dp) pool -> ETH in USD
      const out = await rpc(spec.rpc, 'eth_call', [{ to: spec.pool, data: '0x3850c7bd' }, 'latest']);
      const sqrt = Number(BigInt('0x' + out.slice(2, 66))) / 2 ** 96;
      chain = 1 / (sqrt * sqrt * 1e-12);
    } else return { status: 'unchecked', chainValue: null, note: `unknown check ${spec.method}` };
    const ratio = value / chain;
    const ok = spec.factor ? ratio <= spec.factor && ratio >= 1 / spec.factor : Math.abs(ratio - 1) * 100 <= (spec.tolerancePct ?? 1);
    return { status: ok ? 'agrees' : 'disagrees', chainValue: Number(chain.toPrecision(6)), note: ok ? 'agrees with the chain' : `chain says ${Number(chain.toPrecision(6))}` };
  } catch (err) {
    return { status: 'unchecked', chainValue: null, note: `chain read failed: ${err.message}` };
  }
}

function read(item, fields) {
  const raw = fields?.[item.field];
  if (typeof raw === 'boolean') return raw;
  let n = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN;
  if (!Number.isFinite(n)) return null;
  // a yield field specified in bps but answered in percent by some miners (3.04 for 304 bps)
  if (item.unit === 'pct-from-bps') n = n > 0 && n < 50 ? n : n / 100;
  return n;
}

const startedAt = new Date().toISOString();
let spent = 0;
const results = [];
const alerts = [];
for (const item of watchlist.items) {
  if (spent + 0.01 > MAX_USD + 1e-9) { results.push({ id: item.id, skipped: `budget: $${spent.toFixed(2)} of $${MAX_USD} spent` }); continue; }
  const a = await ask(item.intent, item.params);
  spent += a.costUsd || 0;
  let value = a.ok ? read(item, a.fields) : null;
  const c = value === null || typeof value === 'boolean' ? { status: 'unchecked', chainValue: null, note: 'not numeric or no answer' } : await check(item.check, value);
  if (c.status === 'disagrees') value = null; // the chain contradicts it: no evidence, never alerted on
  const prev = state[item.id]?.value ?? null;
  const why = [];
  if (value !== null) {
    if (typeof value === 'boolean') { if (item.alertWhen === value && prev !== value) why.push(`${item.label} is now ${value}`); }
    else {
      if (item.above !== undefined && value > item.above && !(prev !== null && prev > item.above)) why.push(`${item.label} is ${value}${item.suffix ?? ''}, above ${item.above}`);
      if (item.below !== undefined && value < item.below && !(prev !== null && prev < item.below)) why.push(`${item.label} is ${value}${item.suffix ?? ''}, below ${item.below}`);
      if (prev !== null && typeof prev === 'number' && item.movePct !== undefined && prev !== 0 && Math.abs((value - prev) / prev) * 100 >= item.movePct)
        why.push(`${item.label} moved ${(((value - prev) / prev) * 100).toFixed(1)}% (${prev} -> ${value}${item.suffix ?? ''})`);
      if (prev !== null && typeof prev === 'number' && item.moveAbs !== undefined && Math.abs(value - prev) >= item.moveAbs)
        why.push(`${item.label} moved ${(value - prev).toFixed(4)} (${prev} -> ${value}${item.suffix ?? ''})`);
    }
    state[item.id] = { value, at: startedAt, signal: a.signal };
  }
  for (const w of why) alerts.push(`${w}. Verified: ${c.status === 'agrees' ? 'chain agrees' : 'Telegraph answer, no chain read'}. Proof: ${a.signalUrl ?? 'n/a'}`);
  results.push({ id: item.id, intent: item.intent, params: item.params, ok: a.ok, value, chainCheck: c, miner: a.miner, costUsd: a.costUsd, signal: a.signal, receipt: a.receipt, latencyMs: a.latencyMs, error: a.error ?? null, alerts: why });
  dbg(item.id, value, c.status, a.miner, a.costUsd);
}

writeFileSync(stateFile, JSON.stringify(state, null, 2));
const report = { startedAt, finishedAt: new Date().toISOString(), watchlist: listFile, budgetUsd: MAX_USD, spentUsd: Number(spent.toFixed(4)), results, alerts, network: 'Telegraph devnode, test USDC (Season II)' };
const runFile = join(DIR, 'runs', `watch-${startedAt.replace(/[:.]/g, '-')}.json`);
writeFileSync(runFile, JSON.stringify(report, null, 2));
dbg('report ->', runFile);
if (alerts.length) console.log(`Telegraph watch, ${alerts.length} alert(s), $${spent.toFixed(2)} spent:\n- ${alerts.join('\n- ')}`);
