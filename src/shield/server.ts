/**
 * Truvian Shield API server (Track 3).
 *
 * Execution-safety checkpoint: before an agent signs a transaction it POSTs
 * the proposed action here; Shield fans out to LIVE Telegraph miners (never
 * mocked data) and returns a go/no-go CheckReport with per-check evidence.
 *
 * Routes:
 *   POST /api/check            {chain?, to?, valueEth?, txHash?, protocol?} -> CheckReport
 *   POST /api/preflight        {mode: trade|listing, chain, token, pool?, tradeUsd?, issuer?, treasury?}
 *                              -> signed HOLD/LIST/REVIEW/REJECT memo (preflight.ts, memo.ts)
 *                              {mode: holdings, chain, wallet, holdings: [{token, claimed, pool?}]}
 *                              -> signed VERIFIED/REVIEW/REJECT holdings proof (holdings.ts)
 *   GET  /api/memo/:id         a stored memo with its sha256 and signature
 *   POST /api/memo/verify      {memo, signature} -> digest and recovered signer
 *   GET  /api/verify/:txHash   single ONCHAIN_TX_LOOKUP-based verification report
 *   GET  /healthz              {ok:true}
 *   GET  /api/stats            {checksRun, telegraphRequests, byIntent}
 *   GET  /, /*                 static dashboard from src/shield/public/
 */
// Load /opt/truvian/.env (or the repo's .env) so pm2 gets TELEGRAPH_PAYER_KEY
// and SHIELD_* without duplicating secrets in the ecosystem file.
import 'dotenv/config';
import Fastify from 'fastify';
import { readFileSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { askIntent, askTypedIntent, escrowLedger, type EscrowLedger } from './telegraph.js';
import { createAskLedger } from '../monad/ledger.js';
import { registerIntelligenceRoutes } from './intelligenceRoutes.js';
import { createMonadPaywall, MONAD_MAINNET, MONAD_TESTNET } from '../monad/paywall.js';
import { registerMonadRoutes } from '../monad/routes.js';
import { mountSolanaPay } from '../solana-pay/mount.js';
import {
  assessTxVerification,
  buildCheckReport,
  normalizeCheckRequest,
  ShieldInputError,
  type SignalOutcome,
} from './verdict.js';
import { createLimiter, type Limiter, type LimiterState } from './limits.js';
import { createReceiptStore } from './receipts.js';
import { normalizePreflightRequest, PreflightInputError, runPreflight, type PreflightRequest } from './preflight.js';
import { normalizeHoldingsRequest, runHoldings, type HoldingsRequest } from './holdings.js';
import { normalizeSettlementRequest, runSettlement, SolanaReadError, type SettlementRequest } from './settlement.js';
import { createMemoStore, memoSigner, signMemo, verifyMemo } from './memo.js';
import { TokenFactsError } from './tokenFacts.js';
import { registerResolveRoutes } from './resolveRoutes.js';
import { registerCommerceRoutes } from './commerceRoutes.js';
import { createCommerceService } from './commerce/service.js';
import { createAcpBook, createLedger, createWorkStore } from './commerce/store.js';
import { registerAcpBooksRoutes } from './acpBooksRoutes.js';
import { registerDocsRoutes } from './docs.js';
import { livePort } from '../platforms/core.js';
import { parsePlatformKeys, registerPlatformRoutes } from '../platforms/routes.js';
import { payerAddress, payerUsdcBalance } from './payer.js';
import {
  buildRequirements,
  challengeBody,
  encodeSettlement,
  paymentsEnabled,
  payToAddress,
  priceUsd,
  readPaymentHeader,
  settlePayment,
  verifyPayment,
  type PaymentPayload,
  type PaymentRequirements,
} from './x402server.js';
import type { CheckReport, CheckRequest, ShieldIntent, ShieldStats, ShieldTransport } from './types.js';
import { isPaidTransport } from './types.js';

const PUBLIC_DIR = resolve(dirname(fileURLToPath(import.meta.url)), 'public');
const STATS_FILE = process.env.SHIELD_STATS_FILE ?? resolve(process.cwd(), '.shield-stats.json');
const RECEIPTS_FILE = process.env.SHIELD_RECEIPTS_FILE ?? resolve(process.cwd(), '.shield-receipts.json');
const MEMOS_FILE = process.env.SHIELD_MEMOS_FILE ?? resolve(process.cwd(), '.shield-memos.json');

/** Mirror of telegraph.ts transport selection, used only to label errored checks. */
function defaultTransport(): ShieldTransport {
  const t = process.env.SHIELD_TRANSPORT;
  if (t === 'direct' || t === 'x402' || t === 'apikey') return t;
  if (process.env.TELEGRAPH_API_KEY?.trim()) return 'apikey';
  return process.env.TELEGRAPH_PAYER_KEY ? 'x402' : 'direct';
}

// ---------- stats (best-effort persistence) ----------

/** What actually lands on disk: public counters plus today's spend budget. */
interface PersistedStats extends ShieldStats {
  limits?: LimiterState;
}

function emptyStats(): ShieldStats {
  return {
    checksRun: 0,
    telegraphRequests: 0,
    byIntent: { GAS_PRICE: 0, ONCHAIN_TX_LOOKUP: 0, CRYPTO_PRICE: 0, TVL_LOOKUP: 0 },
    paidUsd: 0,
    earnedUsd: 0,
    paidChecks: 0,
    preflightsRun: 0,
  };
}

function loadStats(): { stats: ShieldStats; limits?: LimiterState } {
  const stats = emptyStats();
  try {
    const parsed = JSON.parse(readFileSync(STATS_FILE, 'utf8')) as Partial<PersistedStats>;
    stats.checksRun = Number(parsed.checksRun) || 0;
    stats.telegraphRequests = Number(parsed.telegraphRequests) || 0;
    stats.paidUsd = Number(parsed.paidUsd) || 0;
    stats.earnedUsd = Number(parsed.earnedUsd) || 0;
    stats.paidChecks = Number(parsed.paidChecks) || 0;
    stats.preflightsRun = Number(parsed.preflightsRun) || 0;
    const by = parsed.byIntent;
    if (typeof by === 'object' && by !== null) {
      for (const key of Object.keys(stats.byIntent) as ShieldIntent[]) {
        stats.byIntent[key] = Number((by as Record<string, unknown>)[key]) || 0;
      }
    }
    return parsed.limits ? { stats, limits: parsed.limits } : { stats };
  } catch {
    // first run or unreadable file - start from zeros
  }
  return { stats };
}

let persistChain: Promise<void> = Promise.resolve();
function persistStats(stats: ShieldStats, limits: LimiterState): void {
  const snapshot = JSON.stringify({ ...stats, limits }, null, 2);
  // fire-and-forget, serialized so concurrent checks never interleave writes
  persistChain = persistChain.then(() => writeFile(STATS_FILE, snapshot, 'utf8')).catch(() => {});
}

/** Real USD a finished report paid to miners (paid transports only). */
function reportSpendUsd(report: CheckReport): number {
  let total = 0;
  for (const check of report.checks) {
    if (isPaidTransport(check.transport) && typeof check.costUsd === 'number' && Number.isFinite(check.costUsd)) {
      total += check.costUsd;
    }
  }
  return total;
}

// ---------- tiny safe static handler (no @fastify/static in package.json) ----------

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
};

/** Resolve a request path inside PUBLIC_DIR; null on any traversal attempt. */
function resolvePublicPath(relRaw: string): string | null {
  let rel: string;
  try {
    rel = decodeURIComponent(relRaw);
  } catch {
    return null;
  }
  if (rel.includes('\0')) return null;
  const abs = normalize(join(PUBLIC_DIR, rel));
  if (abs !== PUBLIC_DIR && !abs.startsWith(PUBLIC_DIR + sep)) return null;
  return abs;
}

/** Shown at / until the dashboard's index.html lands in src/shield/public/. */
const FALLBACK_HTML = `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Truvian Shield</title>
<style>
body{margin:0;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;background:#0a0a0a;color:#e8e8e8;display:flex;min-height:100vh;align-items:center;justify-content:center}
main{max-width:640px;padding:2.5rem 1.5rem}h1{font-size:1.5rem;margin:0 0 .5rem}
p{color:#9a9a9a;line-height:1.6;font-size:.9rem}
code{background:#161616;border:1px solid #262626;border-radius:4px;padding:.15rem .4rem;font-size:.85rem}
ul{list-style:none;padding:0}li{margin:.6rem 0}
</style></head><body><main>
<h1>Truvian Shield</h1>
<p>Execution-safety checkpoint over live Telegraph miners. The dashboard has not been deployed to <code>src/shield/public/</code> yet - the API is live:</p>
<ul>
<li><code>POST /api/check</code> - body <code>{chain?, to?, valueEth?, txHash?, protocol?}</code> &rarr; go/no-go CheckReport</li>
<li><code>GET /api/verify/:txHash</code> - single-transaction verification report</li>
<li><code>GET /api/stats</code> - live Telegraph request counters</li>
<li><code>GET /healthz</code> - liveness</li>
</ul>
</main></body></html>`;

// ---------- server ----------

export function buildShieldServer() {
  // Behind nginx the socket address is always 127.0.0.1, so per-IP limits need
  // the forwarded address. Set SHIELD_TRUST_PROXY=0 when exposing Shield
  // directly, where a client could otherwise forge the header.
  const app = Fastify({ logger: true, trustProxy: process.env.SHIELD_TRUST_PROXY !== '0' });
  const loaded = loadStats();
  const stats = loaded.stats;
  const limiter: Limiter = createLimiter();
  limiter.hydrate(loaded.limits);
  const receipts = createReceiptStore(RECEIPTS_FILE);
  const memos = createMemoStore(MEMOS_FILE);

  const save = (): void => persistStats(stats, limiter.serialize());

  /** Public origin used in the x402 `resource` field. */
  const resourceUrl = (req: { protocol: string; hostname: string; url: string }): string => {
    const base = (process.env.SHIELD_PUBLIC_URL ?? `${req.protocol}://${req.hostname}`).replace(/\/+$/, '');
    return `${base}${req.url.split('?')[0]}`;
  };

  interface Admission {
    admitted: boolean;
    /** Present when the caller paid: settle this after the work succeeds. */
    paid?: { payment: PaymentPayload; requirements: PaymentRequirements };
  }

  /**
   * Decide whether a paid endpoint may run. Two ways in:
   *   1. a valid x402 payment - bypasses the free caps, because the payment
   *      more than covers the miner queries it triggers;
   *   2. the free daily allowance - rate limited per IP and globally.
   * When the free allowance is gone and payments are on, the answer is 402
   * with a price rather than a flat refusal, so a caller can simply pay.
   * Returns admitted:false only after a response has been sent.
   */
  const admit = async (
    req: { ip: string; headers: Record<string, unknown>; protocol: string; hostname: string; url: string },
    reply: { status: (c: number) => { send: (b: unknown) => unknown }; header: (k: string, v: string) => unknown },
  ): Promise<Admission> => {
    const payTo = payToAddress(payerAddress());
    const charging = paymentsEnabled(payerAddress()) && payTo !== null;
    const requirements = charging && payTo ? buildRequirements(resourceUrl(req), payTo) : null;

    if (requirements) {
      const payment = readPaymentHeader(req.headers);
      if (payment) {
        const verdict = await verifyPayment(payment, requirements);
        if (verdict.valid) return { admitted: true, paid: { payment, requirements } };
        reply.status(402).send(challengeBody(requirements, `payment rejected: ${verdict.reason ?? 'unknown reason'}`));
        return { admitted: false };
      }
    }

    const gate = limiter.consume(req.ip);
    if (gate.allowed) return { admitted: true };

    if (gate.retryAfterSec !== undefined) reply.header('Retry-After', String(gate.retryAfterSec));
    if (requirements) {
      // Out of free checks, but payment is open: quote the price.
      reply.status(402).send({
        ...challengeBody(requirements, `${gate.reason ?? 'free allowance used'} Pay $${priceUsd().toFixed(2)} in USDC to run this check now.`),
        freeTier: { scope: gate.scope, retryAfterSec: gate.retryAfterSec, checksLeftToday: gate.remainingForIp },
      });
      return { admitted: false };
    }
    reply.status(429).send({
      error: 'RATE_LIMITED',
      scope: gate.scope,
      message: gate.reason,
      retryAfterSec: gate.retryAfterSec,
      checksLeftToday: gate.remainingForIp,
    });
    return { admitted: false };
  };

  /** Collect a verified payment after the work succeeded. Never throws. */
  const collect = async (
    admission: Admission,
    reply: { header: (k: string, v: string) => unknown },
  ): Promise<void> => {
    if (!admission.paid) return;
    const settlement = await settlePayment(admission.paid.payment, admission.paid.requirements);
    reply.header('X-PAYMENT-RESPONSE', encodeSettlement(settlement));
    if (!settlement.success) {
      app.log.warn({ reason: settlement.reason }, 'x402 settlement failed after work was delivered');
      return;
    }
    const collected = Number(admission.paid.requirements.maxAmountRequired) / 1_000_000;
    stats.earnedUsd = Number((stats.earnedUsd + collected).toFixed(6));
    stats.paidChecks += 1;
  };

  /** Refresh the payer balance; cached 60s inside payerUsdcBalance. */
  const refreshBalance = (): Promise<void> =>
    payerUsdcBalance()
      .then((balance) => limiter.setBalanceUsdc(balance))
      .catch(() => limiter.setBalanceUsdc(null));
  void refreshBalance();

  /**
   * One live Telegraph query. Counts stats up-front (a launched request is a
   * real Telegraph request whether or not it succeeds) and never rejects -
   * failures become ok:false outcomes the verdict engine renders as evidence.
   */
  const ask = async (
    intent: ShieldIntent,
    params: Record<string, string>,
    onSettled?: (outcome: SignalOutcome) => void,
  ): Promise<SignalOutcome> => {
    stats.telegraphRequests++;
    stats.byIntent[intent]++;
    const started = Date.now();
    let outcome: SignalOutcome;
    try {
      const result = await askIntent(intent, params);
      // askIntent reports a failure as an answer starting "unavailable:"
      // rather than throwing. It must reach the verdict engine as a failure:
      // read as an answer, the error text was parsed for figures, and a
      // "$0.01" price quoted in a payment error became "ETH at $0.01" and a
      // passing VALUE check.
      outcome = result.answer.startsWith('unavailable:')
        ? { ok: false, reason: result.answer.slice('unavailable:'.length).trim(), transport: result.transport, latencyMs: result.latencyMs }
        : { ok: true, result };
    } catch (err) {
      outcome = {
        ok: false,
        reason: err instanceof Error ? err.message : String(err),
        transport: defaultTransport(),
        latencyMs: Date.now() - started,
      };
    }
    if (onSettled) onSettled(outcome);
    return outcome;
  };

  app.get('/healthz', async () => ({ ok: true }));

  // The node's own ledger for Shield's escrow: the exact spend on Telegraph answers, read at most once a minute.
  let ledgerCache: { at: number; value: EscrowLedger | null } | null = null;
  const ledger = async (): Promise<EscrowLedger | null> => {
    if (ledgerCache && Date.now() - ledgerCache.at < 60_000) return ledgerCache.value;
    const value = await escrowLedger();
    ledgerCache = { at: Date.now(), value: value ?? ledgerCache?.value ?? null };
    return ledgerCache.value;
  };

  app.get('/api/stats', async (req) => {
    // The first request can arrive before the boot-time balance read lands.
    // Wait briefly for it rather than reporting an unknown balance, but never
    // hold the response hostage to a slow RPC.
    if (limiter.snapshot().balanceUsdc === null) {
      await Promise.race([refreshBalance(), new Promise((r) => setTimeout(r, 2500))]);
    } else {
      void refreshBalance();
    }
    const budget = limiter.snapshot();
    const you = limiter.peek(req.ip);
    const payTo = payToAddress(payerAddress());
    return {
      ...stats,
      budget,
      payer: payerAddress(),
      pricing: paymentsEnabled(payerAddress()) && payTo ? { priceUsd: priceUsd(), payTo, asset: 'USDC', network: 'base-sepolia' } : null,
      you: { checksLeftToday: you.remainingForIp, perDay: budget.perIpDailyCap },
      /** What the node itself records for Shield's escrow (paidUsd above is Shield's own count, which misses some calls) */
      telegraphLedger: await ledger(),
    };
  });

  app.post('/api/check', async (req, reply) => {
    // Validate first: it costs nothing, and a malformed request should hear
    // "that input is wrong" rather than "you are out of checks".
    let parsed: CheckRequest;
    try {
      parsed = normalizeCheckRequest(req.body ?? {});
    } catch (err) {
      if (err instanceof ShieldInputError) {
        return reply.status(400).send({ error: 'INVALID_INPUT', message: err.message });
      }
      throw err;
    }

    // Brakes BEFORE any miner is paid: one script must not be able to drain
    // the payer wallet or take the service down. A caller who pays skips them.
    const admission = await admit(req, reply);
    if (!admission.admitted) return reply;

    // A streaming caller watches each paid miner answer land instead of
    // staring at a spinner for ten seconds. NDJSON, because unlike EventSource
    // it works over POST and so keeps the x402 payment header flow.
    const q = (req.query ?? {}) as Record<string, unknown>;
    const streaming = q.stream === '1' || String(req.headers.accept ?? '').includes('application/x-ndjson');
    let emit: (event: Record<string, unknown>) => void = () => {};
    if (streaming) {
      reply.raw.setHeader('content-type', 'application/x-ndjson; charset=utf-8');
      reply.raw.setHeader('cache-control', 'no-store');
      reply.raw.setHeader('x-accel-buffering', 'no'); // nginx must not buffer this
      reply.raw.flushHeaders();
      emit = (event) => {
        try {
          reply.raw.write(`${JSON.stringify(event)}\n`);
        } catch {
          // client hung up mid-check; the work still finishes and is recorded
        }
      };
    }

    const chain = parsed.chain ?? 'base';
    // Fan out only the intents this request can use - every one is a paid
    // (or at minimum live) Telegraph query, so unused signals are not burned.
    const planned: Array<{ name: string; intent: ShieldIntent }> = [{ name: 'FEE', intent: 'GAS_PRICE' }];
    if (parsed.txHash !== undefined) planned.push({ name: 'COUNTERPARTY', intent: 'ONCHAIN_TX_LOOKUP' });
    if (parsed.valueEth !== undefined) planned.push({ name: 'VALUE', intent: 'CRYPTO_PRICE' });
    if (parsed.protocol !== undefined) planned.push({ name: 'LIQUIDITY', intent: 'TVL_LOOKUP' });
    emit({ type: 'start', checks: planned, startedAt: new Date().toISOString() });

    /** Announce a miner answer the moment it lands, before grading. */
    const announce = (name: string, intent: ShieldIntent) => (outcome: SignalOutcome) => {
      emit({
        type: 'signal',
        name,
        intent,
        ok: outcome.ok,
        minerName: outcome.ok ? outcome.result.minerName : undefined,
        minerId: outcome.ok ? outcome.result.minerId : undefined,
        latencyMs: outcome.ok ? outcome.result.latencyMs : outcome.latencyMs,
        costUsd: outcome.ok ? outcome.result.costUsd : undefined,
        transport: outcome.ok ? outcome.result.transport : outcome.transport,
        signalHash: outcome.ok ? outcome.result.signalHash : undefined,
        answer: outcome.ok ? outcome.result.answer : outcome.reason,
      });
    };

    const jobs: Array<Promise<SignalOutcome> | undefined> = [
      ask('GAS_PRICE', { chain }, announce('FEE', 'GAS_PRICE')),
      parsed.txHash !== undefined
        ? ask('ONCHAIN_TX_LOOKUP', { chain, hash: parsed.txHash }, announce('COUNTERPARTY', 'ONCHAIN_TX_LOOKUP'))
        : undefined,
      parsed.valueEth !== undefined ? ask('CRYPTO_PRICE', { symbol: 'ETH' }, announce('VALUE', 'CRYPTO_PRICE')) : undefined,
      parsed.protocol !== undefined ? ask('TVL_LOOKUP', { protocol: parsed.protocol }, announce('LIQUIDITY', 'TVL_LOOKUP')) : undefined,
    ];
    const settled = await Promise.allSettled(jobs.map((j) => j ?? Promise.resolve(undefined)));
    const outcome = (i: number): SignalOutcome | undefined => {
      const s = settled[i];
      if (!s) return undefined;
      if (s.status === 'fulfilled') return s.value;
      // ask() never rejects, but allSettled keeps this airtight regardless
      return { ok: false, reason: String(s.reason), transport: defaultTransport(), latencyMs: 0 };
    };

    const report = buildCheckReport(parsed, {
      gas: outcome(0),
      tx: outcome(1),
      price: outcome(2),
      tvl: outcome(3),
    });
    const spent = reportSpendUsd(report);
    stats.checksRun++;
    stats.paidUsd = Number((stats.paidUsd + spent).toFixed(6));
    limiter.recordSpend(spent);
    const receipt = receipts.add(parsed, report);

    if (streaming) {
      emit({ type: 'report', report, id: receipt.id, url: `/app?r=${receipt.id}` });
      if (admission.paid) {
        const settlement = await settlePayment(admission.paid.payment, admission.paid.requirements);
        if (settlement.success) {
          stats.earnedUsd = Number((stats.earnedUsd + Number(admission.paid.requirements.maxAmountRequired) / 1_000_000).toFixed(6));
          stats.paidChecks += 1;
        } else {
          app.log.warn({ reason: settlement.reason }, 'x402 settlement failed after work was delivered');
        }
        emit({ type: 'payment', success: settlement.success, transaction: settlement.transaction ?? null, reason: settlement.reason });
      }
      emit({ type: 'done', checksLeftToday: limiter.peek(req.ip).remainingForIp });
      save();
      reply.raw.end();
      return reply;
    }

    await collect(admission, reply);
    save();
    reply.header('X-Shield-Checks-Left', String(limiter.peek(req.ip).remainingForIp));
    reply.header('X-Shield-Receipt', receipt.id);
    return report;
  });

  /** Public feed of recent checks - the "no mocked data" claim, clickable. */
  app.get('/api/recent', async (req) => {
    const q = (req.query ?? {}) as Record<string, unknown>;
    const limit = Number(q.limit);
    return { checks: receipts.recent(Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : 12), total: receipts.size() };
  });

  /** A single stored report, by permalink id. */
  app.get('/api/report/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const entry = /^[0-9a-f]{10}$/.test(id) ? receipts.get(id) : undefined;
    if (!entry) return reply.status(404).send({ error: 'NOT_FOUND', message: 'no stored report with that id' });
    return entry;
  });

  /**
   * Resolve a Telegraph signal hash on the node, so a receipt can be verified
   * without leaving the page or trusting Truvian. Free: no miner is queried.
   */
  app.get('/api/signal/:hash', async (req, reply) => {
    const { hash } = req.params as { hash: string };
    if (!/^0x?[0-9a-fA-F]{16,128}$/.test(hash)) {
      return reply.status(400).send({ error: 'INVALID_INPUT', message: 'that does not look like a signal hash' });
    }
    const node = (process.env.TELEGRAPH_NODE_URL ?? 'https://devnode.telegraphprotocol.com').replace(/\/+$/, '');
    const url = `${node}/engine/v1/signal/${hash}`;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      if (!res.ok || !body) {
        return { found: false, hash, url, status: res.status, message: 'the node did not recognise this signal hash' };
      }
      const record = (body.signal ?? body) as Record<string, unknown>;
      const pick = (...keys: string[]): string | undefined => {
        for (const key of keys) {
          const value = record[key];
          if (typeof value === 'string' && value.trim() !== '') return value;
        }
        return undefined;
      };
      return {
        found: true,
        hash,
        url,
        minerSlug: pick('miner_slug', 'minerSlug', 'miner_name', 'minerName'),
        minerId: pick('miner_id', 'minerId'),
        recordedAt: pick('created_at', 'createdAt', 'timestamp', 'recorded_at'),
        intent: pick('intent_id', 'intent', 'intentId'),
        raw: body,
      };
    } catch (err) {
      return reply.status(502).send({
        error: 'NODE_UNREACHABLE',
        message: err instanceof Error ? err.message : String(err),
        hash,
        url,
      });
    }
  });

  /**
   * Token preflight (trade), listing review (listing) and holdings proof (holdings): direct chain reads,
   * one routed Telegraph request per fact, fixed rules, and a signed memo.
   * Draws on the same free allowance (or x402 payment) as a check.
   */
  app.post('/api/preflight', async (req, reply) => {
    let parsed: PreflightRequest | HoldingsRequest | SettlementRequest;
    try {
      const raw = (req.body ?? {}) as Record<string, unknown>;
      const mode = String(raw.mode ?? '').trim().toLowerCase();
      parsed = mode === 'holdings' ? normalizeHoldingsRequest(raw) : mode === 'settlement' ? normalizeSettlementRequest(raw) : normalizePreflightRequest(raw);
    } catch (err) {
      if (err instanceof PreflightInputError) return reply.status(400).send({ error: 'INVALID_INPUT', message: err.message });
      throw err;
    }
    const admission = await admit(req, reply);
    if (!admission.admitted) return reply;

    const q = (req.query ?? {}) as Record<string, unknown>;
    const streaming = q.stream === '1' || String(req.headers.accept ?? '').includes('application/x-ndjson');
    let emit: (event: Record<string, unknown>) => void = () => {};
    if (streaming) {
      reply.raw.setHeader('content-type', 'application/x-ndjson; charset=utf-8');
      reply.raw.setHeader('cache-control', 'no-store');
      reply.raw.setHeader('x-accel-buffering', 'no');
      reply.raw.flushHeaders();
      emit = (event) => {
        try {
          reply.raw.write(`${JSON.stringify(event)}\n`);
        } catch {
          // client hung up; the work still finishes and the memo is stored
        }
      };
    }
    emit({ type: 'start', input: parsed, startedAt: new Date().toISOString() });

    let result: Record<string, unknown>;
    let status = 200;
    try {
      const memo = 'counterparty' in parsed
        ? await runSettlement(parsed, {
          onChainRead: (reads) => emit({ type: 'solana', reads }),
          onPlan: (plan, escrowUsd) => emit({ type: 'plan', plan, escrowUsd }),
          onPurchase: (purchase) => emit({ type: 'purchase', purchase }),
          onExecution: (execution) => emit({ type: 'execution', execution }),
        })
        : 'wallet' in parsed
        ? await runHoldings(parsed, {
          onHoldingsRead: (reads) => emit({ type: 'holdings', reads }),
          onPlan: (plan, escrowUsd) => emit({ type: 'plan', plan, escrowUsd }),
          onPurchase: (purchase) => emit({ type: 'purchase', purchase }),
        })
        : await runPreflight(parsed, {
          onChainRead: (facts) => emit({ type: 'chain', facts }),
          onPlan: (plan, escrowUsd) => emit({ type: 'plan', plan, escrowUsd }),
          onPurchase: (purchase) => emit({ type: 'purchase', purchase }),
        });
      stats.preflightsRun++;
      stats.telegraphRequests += memo.cost.paidRequests + memo.cost.failedRequests;
      stats.paidUsd = Number((stats.paidUsd + memo.cost.telegraphUsd).toFixed(6));
      limiter.recordSpend(memo.cost.telegraphUsd);
      const stored = memos.add(await signMemo(memo));
      result = { type: 'memo', ...stored, url: `/preflight?m=${stored.id}` };
    } catch (err) {
      // The chain did not answer: no decision is possible and nothing was bought.
      if (err instanceof SolanaReadError) {
        status = 503;
        result = { type: 'error', error: 'SOLANA_READ_FAILED', message: `${err.message}. Nothing was bought and no decision was made.` };
      } else {
        if (!(err instanceof TokenFactsError)) throw err;
        status = 503;
        result = { type: 'error', error: err.code, message: `${err.message}. Nothing was bought and no decision was made.` };
      }
    }

    if (streaming) {
      emit(result);
      if (admission.paid && status === 200) {
        const settlement = await settlePayment(admission.paid.payment, admission.paid.requirements);
        if (settlement.success) {
          stats.earnedUsd = Number((stats.earnedUsd + Number(admission.paid.requirements.maxAmountRequired) / 1_000_000).toFixed(6));
          stats.paidChecks += 1;
        }
        emit({ type: 'payment', success: settlement.success, transaction: settlement.transaction ?? null, reason: settlement.reason });
      }
      emit({ type: 'done', checksLeftToday: limiter.peek(req.ip).remainingForIp });
      save();
      reply.raw.end();
      return reply;
    }
    if (status === 200) await collect(admission, reply);
    save();
    reply.header('X-Shield-Checks-Left', String(limiter.peek(req.ip).remainingForIp));
    return reply.status(status).send(result);
  });

  app.get('/api/memo/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const entry = /^[A-Za-z0-9_-]{8}$/.test(id) ? memos.get(id) : undefined;
    if (!entry) return reply.status(404).send({ error: 'NOT_FOUND', message: 'no stored memo with that id' });
    return entry;
  });

  app.get('/api/memos', async (req) => {
    const q = (req.query ?? {}) as Record<string, unknown>;
    const limit = Number(q.limit);
    return { memos: memos.recent(Number.isFinite(limit) && limit > 0 ? Math.min(50, Math.floor(limit)) : 12), signer: memoSigner() };
  });

  /** Recompute a memo's digest and recover who signed it. Free, no Telegraph request. */
  app.post('/api/memo/verify', async (req, reply) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (typeof body.memo !== 'object' || body.memo === null) {
      return reply.status(400).send({ error: 'INVALID_INPUT', message: 'body must be {memo, signature}' });
    }
    return verifyMemo(body.memo, body.signature);
  });

  app.get('/api/verify/:txHash', async (req, reply) => {
    const { txHash } = req.params as { txHash: string };
    if (!/^0x[0-9a-fA-F]{64}$/.test(txHash)) {
      return reply.status(400).send({ error: 'INVALID_INPUT', message: 'txHash must be a 32-byte 0x-hex string' });
    }
    // One paid ONCHAIN_TX_LOOKUP, so it draws on the same allowance as a check.
    const admission = await admit(req, reply);
    if (!admission.admitted) return reply;
    const q = (req.query ?? {}) as Record<string, unknown>;
    const chain = typeof q.chain === 'string' && q.chain.trim() !== '' ? q.chain.trim().toLowerCase() : 'base';
    const result = await ask('ONCHAIN_TX_LOOKUP', { chain, hash: txHash.toLowerCase() });
    if (result.ok && isPaidTransport(result.result.transport) && typeof result.result.costUsd === 'number') {
      stats.paidUsd = Number((stats.paidUsd + result.result.costUsd).toFixed(6));
      limiter.recordSpend(result.result.costUsd);
    }
    await collect(admission, reply);
    save();
    return assessTxVerification(txHash, result);
  });

  // --- static dashboard ---

  const sendPublicFile = async (reply: { type: (t: string) => unknown; send: (b: Buffer) => unknown }, relPath: string): Promise<boolean> => {
    const abs = resolvePublicPath(relPath);
    if (!abs) return false;
    try {
      let target = abs;
      let data: Buffer;
      try {
        data = await readFile(target);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'EISDIR') {
          target = join(abs, 'index.html');
          data = await readFile(target);
        } else {
          throw err;
        }
      }
      reply.type(MIME[extname(target).toLowerCase()] ?? 'application/octet-stream');
      reply.send(data);
      return true;
    } catch {
      return false;
    }
  };

  app.get('/', async (_req, reply) => {
    if (await sendPublicFile(reply, 'index.html')) return reply;
    return reply.type('text/html; charset=utf-8').send(FALLBACK_HTML);
  });

  // The landing page's "Launch App" target: the check tool itself.
  app.get('/app', async (_req, reply) => {
    if (await sendPublicFile(reply, 'app.html')) return reply;
    return reply.type('text/html; charset=utf-8').send(FALLBACK_HTML);
  });

  // Token preflight, listing review and holdings proof desks.
  app.get('/preflight', async (_req, reply) => {
    if (await sendPublicFile(reply, 'preflight.html')) return reply;
    return reply.type('text/html; charset=utf-8').send(FALLBACK_HTML);
  });

  // The Case Desk: insurance claims, security alerts and customer disputes (POST /api/case).
  app.get('/case', async (_req, reply) => {
    if (await sendPublicFile(reply, 'case.html')) return reply;
    return reply.type('text/html; charset=utf-8').send(FALLBACK_HTML);
  });

  // Investors and partners: the business, the proof and how to integrate.
  app.get('/investors', async (_req, reply) => {
    if (await sendPublicFile(reply, 'investors.html')) return reply;
    return reply.type('text/html; charset=utf-8').send(FALLBACK_HTML);
  });

  // Truvian Resolve: prediction-market resolution desk (./resolveRoutes.ts).
  registerResolveRoutes(app, {
    admit,
    settle: async (admission, reply) => {
      if (!admission.paid) return null;
      const settlement = await settlePayment(admission.paid.payment, admission.paid.requirements);
      reply.header('X-PAYMENT-RESPONSE', encodeSettlement(settlement));
      if (settlement.success) {
        stats.earnedUsd = Number((stats.earnedUsd + Number(admission.paid.requirements.maxAmountRequired) / 1_000_000).toFixed(6));
        stats.paidChecks += 1;
      } else {
        app.log.warn({ reason: settlement.reason }, 'x402 settlement failed after work was delivered');
      }
      return { success: settlement.success, transaction: settlement.transaction ?? null, reason: settlement.reason };
    },
    // Called once per resolution, so a resolution counts as a desk decision like a preflight
    recordSpend: (usd, requests) => {
      stats.preflightsRun++;
      stats.telegraphRequests += requests;
      stats.paidUsd = Number((stats.paidUsd + usd).toFixed(6));
      limiter.recordSpend(usd);
    },
    checksLeft: (ip) => limiter.peek(ip).remainingForIp,
    save,
    sendPage: (reply, file) => sendPublicFile(reply, file),
  });

  // Commerce desks: due diligence, investigation, work verification, and the business ledger (./commerceRoutes.ts).
  const commerce = createCommerceService({
    store: createWorkStore(process.env.SHIELD_WORK_MEMOS_FILE ?? resolve(process.cwd(), '.shield-work-memos.json')),
    ledger: createLedger(process.env.SHIELD_LEDGER_FILE ?? resolve(process.cwd(), '.shield-ledger.json')),
    // One job counts as a desk decision, like a preflight or a resolution
    recordSpend: (usd, requests) => {
      stats.preflightsRun++;
      stats.telegraphRequests += requests;
      stats.paidUsd = Number((stats.paidUsd + usd).toFixed(6));
      limiter.recordSpend(usd);
    },
  });
  registerCommerceRoutes(app, commerce, {
    admit,
    settle: async (admission, reply) => {
      if (!admission.paid) return null;
      const settlement = await settlePayment(admission.paid.payment, admission.paid.requirements);
      reply.header('X-PAYMENT-RESPONSE', encodeSettlement(settlement));
      if (settlement.success) {
        stats.earnedUsd = Number((stats.earnedUsd + Number(admission.paid.requirements.maxAmountRequired) / 1_000_000).toFixed(6));
        stats.paidChecks += 1;
      } else {
        app.log.warn({ reason: settlement.reason }, 'x402 settlement failed after work was delivered');
      }
      return { success: settlement.success, transaction: settlement.transaction ?? null, reason: settlement.reason };
    },
    priceUsd,
    checksLeft: (ip) => limiter.peek(ip).remainingForIp,
    save,
  });

  // Telegraph intelligence sold on Virtuals ACP by Truvian's agent (./intelligenceRoutes.ts, use case #07).
  registerIntelligenceRoutes(app, {
    ask: askTypedIntent,
    ledger: createAskLedger(process.env.SHIELD_ACP_INTEL_LEDGER_FILE ?? resolve(process.cwd(), '.shield-acp-intel-ledger.json')),
    recordSpend: (usd, requests) => {
      stats.telegraphRequests += requests;
      stats.paidUsd = Number((stats.paidUsd + usd).toFixed(6));
      limiter.recordSpend(usd);
    },
    deadlineMs: 150_000,
    save,
  });

  // The books of the recurring monitoring (#56) and investigation supply chain (#55) on ACP (./acpBooksRoutes.ts).
  registerAcpBooksRoutes(app, {
    book: createAcpBook(process.env.SHIELD_ACP_BOOKS_FILE ?? resolve(process.cwd(), '.shield-acp-books.json')),
    save,
  });

  // Telegraph tools for agent platforms (Coze, Tencent Cloud ADP, Animoca Minds): ../platforms/routes.ts.
  // On only when PLATFORM_API_KEYS is set; each key has its own daily spend cap.
  const platformKeys = parsePlatformKeys(process.env.PLATFORM_API_KEYS);
  if (platformKeys.length > 0) {
    const maxCall = Number(process.env.PLATFORM_MAX_CALL_USD);
    registerPlatformRoutes(app, {
      port: livePort,
      keys: platformKeys,
      maxCallUsd: Number.isFinite(maxCall) && maxCall > 0 ? maxCall : 0.1,
      origin: (process.env.SHIELD_PUBLIC_URL ?? 'https://truvian.xyz').replace(/\/+$/, ''),
      spendFile: process.env.PLATFORM_SPEND_FILE ?? resolve(process.cwd(), '.shield-platform-spend.json'),
      receiptsFile: process.env.PLATFORM_RECEIPTS_FILE ?? resolve(process.cwd(), '.shield-platform-receipts.jsonl'),
      recordSpend: (usd, requests) => {
        stats.telegraphRequests += requests;
        stats.paidUsd = Number((stats.paidUsd + usd).toFixed(6));
        limiter.recordSpend(usd);
      },
    });
  }

  // Telegraph intelligence over x402, settled in USDC on Monad (../monad/). On only when a payee is set.
  const monadPayTo = process.env.MONAD_PAYTO_ADDRESS?.trim();
  if (monadPayTo && /^0x[0-9a-fA-F]{40}$/.test(monadPayTo)) {
    const price = (name: string, fallback: number) => {
      const n = Number(process.env[name]);
      return Number.isFinite(n) && n > 0 ? n : fallback;
    };
    registerMonadRoutes(app, {
      paywall: createMonadPaywall({
        payTo: monadPayTo as `0x${string}`,
        network: process.env.MONAD_NETWORK === MONAD_MAINNET ? MONAD_MAINNET : MONAD_TESTNET,
        ...(process.env.MONAD_FACILITATOR_URL ? { facilitatorUrl: process.env.MONAD_FACILITATOR_URL } : {}),
      }),
      ledger: createAskLedger(process.env.SHIELD_MONAD_LEDGER_FILE ?? resolve(process.cwd(), '.shield-monad-ledger.json')),
      commerce,
      ask: askTypedIntent,
      recordSpend: (usd, requests) => {
        stats.telegraphRequests += requests;
        stats.paidUsd = Number((stats.paidUsd + usd).toFixed(6));
        limiter.recordSpend(usd);
      },
      origin: (process.env.SHIELD_PUBLIC_URL ?? 'https://truvian.xyz').replace(/\/+$/, ''),
      askPriceUsd: price('MONAD_ASK_PRICE_USD', 0.02),
      askDeadlineMs: price('MONAD_ASK_DEADLINE_SECONDS', 100) * 1000,
      diligencePriceUsd: price('MONAD_DILIGENCE_PRICE_USD', 0.1),
      save,
    });
  }

  // Telegraph intelligence over x402, settled on Solana devnet (../solana-pay/). On only when SOLANA_PAY_PAYTO is set.
  mountSolanaPay(app, {
    recordSpend: (usd, requests) => {
      stats.telegraphRequests += requests;
      stats.paidUsd = Number((stats.paidUsd + usd).toFixed(6));
      limiter.recordSpend(usd);
    },
    save,
  });

  // Documentation at /docs (./docs.ts), rendered from public/docs/nav.json and public/docs/pages/*.html.
  registerDocsRoutes(app, PUBLIC_DIR);

  app.get('/*', async (req, reply) => {
    const rel = (req.params as Record<string, string>)['*'] ?? '';
    if (rel !== '' && (await sendPublicFile(reply, rel))) return reply;
    return reply.status(404).send({ error: 'NOT_FOUND', message: 'no such route or file' });
  });

  return app;
}

// Run directly (npx tsx src/shield/server.ts)
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop()!)) {
  const app = buildShieldServer();
  // SHIELD_* wins (that is what .env.example ships), then the generic names
  // the pm2 config sets. Default to loopback: Shield is meant to sit behind
  // nginx, and binding 0.0.0.0 by accident would expose it directly.
  const port = Number(process.env.SHIELD_PORT ?? process.env.PORT ?? 8788);
  const host = process.env.SHIELD_HOST ?? process.env.HOST ?? '127.0.0.1';
  app.listen({ port, host }).catch((err) => {
    app.log.error(err);
    process.exit(1);
  });
}
