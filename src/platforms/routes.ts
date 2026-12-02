/**
 * The HTTP face of the platform tools, for agent platforms that call plugins
 * over HTTP with an API key (Coze, Tencent Cloud ADP, Animoca Minds, any app):
 *
 *   GET  /api/platform/v1                     what is offered (free)
 *   GET  /api/platform/v1/openapi/:flavor     the OpenAPI 3.0 document (coze | adp | minds | full)
 *   GET  /api/platform/v1/receipts            the latest answers bought through this route (no keys, no params)
 *   POST /api/platform/v1/list-intents        free; no key needed
 *   POST /api/platform/v1/<tool>              ask-intent, second-opinion, verify-claim, counterparty-check,
 *                                             payment-check, token-intel: X-Api-Key (or Bearer) required
 *
 * Spend control: PLATFORM_API_KEYS="label:secret:dailyCapUsd,..." (secret at
 * least 24 characters). Each paid call runs under its own SpendGuard capped at
 * the smallest of the caller's max_usd, PLATFORM_MAX_CALL_USD (default 0.10)
 * and what is left of the key's daily cap (counting calls in flight), so a key
 * can never spend more than its cap in a UTC day. The daily totals are kept in
 * PLATFORM_SPEND_FILE so a restart does not hand out a fresh budget.
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { TOOLS, toolPath } from './catalog.js';
import { Desk, SpendGuard, ToolInputError, type Evidence, type TelegraphPort } from './core.js';
import { openApi, type Flavor } from './specs.js';
import { createTools, type ToolName } from './tools.js';

/** A platform call starts a second-opinion recovery only this soon after it began (plugin calls end at ~60 s) */
const RECOVERY_WINDOW_MS = 15_000;
/** ...and waits for a miner's answer only this long, so the tool replies inside the plugin's limit */
const ANSWER_WINDOW_MS = 45_000;
/** Tencent Cloud ADP ends a tool call sooner ("context deadline exceeded" at a 45 s answer, 2 Dec), so its key gets a shorter window */
const KEY_WINDOWS: Record<string, { recoverMs: number; answerMs: number }> = { adp: { recoverMs: 8_000, answerMs: 25_000 } };

export interface PlatformKey { label: string; secret: string; dailyCapUsd: number }

/** Parse PLATFORM_API_KEYS. Malformed entries are skipped, never half-used. Pure. */
export function parsePlatformKeys(raw: string | undefined): PlatformKey[] {
  if (!raw) return [];
  return raw.split(',').map((s) => s.trim()).filter(Boolean).flatMap((entry) => {
    const m = /^([a-z0-9_-]{1,32}):([^:\s]{24,200}):(\d+(?:\.\d+)?)$/i.exec(entry);
    if (!m) return [];
    const cap = Number(m[3]);
    return cap > 0 ? [{ label: m[1]!, secret: m[2]!, dailyCapUsd: cap }] : [];
  });
}

const digest = (s: string) => createHash('sha256').update(s).digest();

/** The key a request presents (X-Api-Key, or Authorization: Bearer), matched in constant time. Pure. */
export function matchKey(headers: Record<string, unknown>, keys: PlatformKey[]): PlatformKey | null {
  const h = (k: string) => { const v = headers[k]; return typeof v === 'string' ? v.trim() : Array.isArray(v) && typeof v[0] === 'string' ? v[0].trim() : ''; };
  const presented = h('x-api-key') || h('authorization').replace(/^Bearer\s+/i, '');
  if (!presented) return null;
  const d = digest(presented);
  let hit: PlatformKey | null = null;
  for (const k of keys) if (timingSafeEqual(d, digest(k.secret))) hit = k;
  return hit;
}

interface DayState { day: string; spent: Record<string, number> }

export interface PlatformDeps {
  port: TelegraphPort;
  keys: PlatformKey[];
  /** Per-call cap, USD */
  maxCallUsd?: number;
  /** Give up waiting after this long (the asks still settle and are booked) */
  deadlineMs?: number;
  /** Public origin for the OpenAPI servers entry */
  origin: string;
  /** Shield's counters: Telegraph spend and requests */
  recordSpend?: (usd: number, requests: number) => void;
  /** Daily totals per key (JSON) and the receipts log (JSONL); omit both in tests */
  spendFile?: string;
  receiptsFile?: string;
  now?: () => number;
}

export function registerPlatformRoutes(app: FastifyInstance, deps: PlatformDeps): { spentToday: (label: string) => number } {
  const now = deps.now ?? Date.now;
  const maxCall = deps.maxCallUsd ?? 0.1;
  const deadlineMs = deps.deadlineMs ?? 120_000;
  const utcDay = () => new Date(now()).toISOString().slice(0, 10);
  let state: DayState = { day: utcDay(), spent: {} };
  if (deps.spendFile && existsSync(deps.spendFile)) {
    try { const s = JSON.parse(readFileSync(deps.spendFile, 'utf8')) as DayState; if (s && typeof s.day === 'string' && s.spent) state = s; } catch { /* unreadable: the day starts from zero */ }
  }
  const inFlight: Record<string, number> = {};
  const roll = () => { const d = utcDay(); if (state.day !== d) state = { day: d, spent: {} }; };
  const spentToday = (label: string) => { roll(); return state.spent[label] ?? 0; };
  const persist = () => { if (deps.spendFile) writeFileSync(deps.spendFile, JSON.stringify(state)); };
  const recent: Array<Evidence & { key: string }> = [];
  const keep = (label: string, e: Evidence) => {
    const row = { ...e, key: label };
    recent.unshift(row);
    if (recent.length > 200) recent.pop();
    if (deps.receiptsFile) appendFileSync(deps.receiptsFile, `${JSON.stringify(row)}\n`);
  };

  const fail = (reply: FastifyReply, status: number, error: string, message: string) => reply.status(status).send({ ok: false, error, message });

  app.get('/api/platform/v1', async () => ({
    service: 'Truvian platform tools: Telegraph intelligence for agent platforms (Coze, Tencent Cloud ADP, Animoca Minds, any HTTP client)',
    auth: 'X-Api-Key: <key> (or Authorization: Bearer <key>) on paid tools; list-intents is free',
    perCallCapUsd: maxCall,
    tools: TOOLS.map((t) => ({ name: t.name, route: `POST ${toolPath(t.name)}`, paid: t.paid, title: t.title })),
    openapi: ['coze', 'adp', 'minds', 'full'].map((f) => `/api/platform/v1/openapi/${f}`),
    receipts: '/api/platform/v1/receipts',
    network: 'Telegraph devnode (Season II), paid in test USDC from Truvian\'s escrow on Ethereum Sepolia',
  }));

  // The OpenAPI files are public and are fetched by the platforms' own pages in the browser (Coze's
  // "Import plugin from URL" reads it from coze.com), so they carry an open CORS header.
  app.options('/api/platform/v1/openapi/:flavor', async (_req, reply) => {
    reply.header('access-control-allow-origin', '*').header('access-control-allow-methods', 'GET, OPTIONS').header('access-control-allow-headers', '*').code(204).send();
  });
  app.get('/api/platform/v1/openapi/:flavor', async (req, reply) => {
    reply.header('access-control-allow-origin', '*');
    const flavor = (req.params as { flavor: string }).flavor as Flavor;
    if (!['coze', 'adp', 'minds', 'full'].includes(flavor)) return fail(reply, 404, 'NOT_FOUND', 'flavor must be coze, adp, minds or full');
    return openApi(flavor, deps.origin);
  });

  app.get('/api/platform/v1/receipts', async () => ({
    note: 'Telegraph answers bought through the platform tools: miner, cost, escrow receipt and signal. key is the integration label, never the secret.',
    today: { day: state.day, spentUsd: Object.fromEntries(Object.entries(state.spent).map(([k, v]) => [k, Number(v.toFixed(6))])) },
    receipts: recent.slice(0, 50).map(({ fields: _f, params: _p, ...r }) => r),
  }));

  for (const spec of TOOLS) {
    app.post(toolPath(spec.name), async (req: FastifyRequest, reply: FastifyReply) => {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      let key: PlatformKey | null = null;
      let callCap = 0;
      if (spec.paid) {
        key = matchKey(req.headers as Record<string, unknown>, deps.keys);
        if (!key) return fail(reply, 401, 'UNAUTHORIZED', 'send your Truvian platform key as X-Api-Key (or Authorization: Bearer)');
        roll();
        const left = key.dailyCapUsd - (state.spent[key.label] ?? 0) - (inFlight[key.label] ?? 0);
        const asked = typeof body.max_usd === 'number' && body.max_usd > 0 ? body.max_usd : maxCall;
        callCap = Math.max(0, Math.min(asked, maxCall, left));
        if (callCap < 0.01 - 1e-9) return fail(reply, 429, 'SPEND_CAP_REACHED', `this key's daily cap of $${key.dailyCapUsd.toFixed(2)} is spent (or committed to calls in flight); it resets at 00:00 UTC`);
        inFlight[key.label] = (inFlight[key.label] ?? 0) + callCap;
      }
      const label = key?.label ?? 'free';
      // One call's guard: everything this call buys (a recovery included) fits under callCap.
      const guard = new SpendGuard({ capUsd: spec.paid ? callCap : 0, perCallCapUsd: spec.paid ? callCap : 0 }, (e) => keep(label, e));
      // A second opinion starts only within 15 s of the call: Coze and ADP end a tool call at about 60 s.
      const started = Date.now();
      const win = KEY_WINDOWS[label] ?? { recoverMs: RECOVERY_WINDOW_MS, answerMs: ANSWER_WINDOW_MS };
      const tools = createTools(new Desk(deps.port, guard, started + win.recoverMs, started + win.answerMs));
      const done = tools[spec.name as ToolName](body).finally(() => {
        if (key) {
          inFlight[key.label] = Math.max(0, (inFlight[key.label] ?? 0) - callCap);
          roll();
          state.spent[key.label] = Number(((state.spent[key.label] ?? 0) + guard.spentUsd).toFixed(6));
          persist();
          deps.recordSpend?.(guard.spentUsd, guard.evidence.length);
        }
      });
      done.catch(() => { /* reported below, or after the deadline it is only booked */ });
      let timer: ReturnType<typeof setTimeout> | undefined;
      const late = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), deadlineMs); });
      try {
        const out = await Promise.race([done, late]);
        if (!out) return fail(reply, 504, 'NO_ANSWER_IN_TIME', `no answer within ${Math.round(deadlineMs / 1000)} s; anything bought meanwhile is booked against the key and listed at /api/platform/v1/receipts`);
        return out;
      } catch (err) {
        if (err instanceof ToolInputError) return fail(reply, 400, 'INVALID_INPUT', err.message);
        req.log.error({ err, tool: spec.name }, 'platform tool failed');
        return fail(reply, 500, 'TOOL_FAILED', err instanceof Error ? err.message.slice(0, 200) : 'tool failed');
      } finally {
        clearTimeout(timer);
      }
    });
  }
  return { spentToday };
}
