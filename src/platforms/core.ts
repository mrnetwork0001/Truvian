/**
 * The shared core behind Truvian's agent-platform integrations (Coze, Tencent
 * Cloud ADP, Animoca Minds): one way to buy Telegraph answers with a spend cap,
 * a receipt for every answer, and recovery of a missing answer through a
 * second, pinned miner.
 *
 *   TelegraphPort   what the core needs from Telegraph (live: src/shield/telegraph.ts;
 *                   tests: a fake), so every platform buys through the same code
 *   SpendGuard      a hard cap per session and per call, checked BEFORE an ask
 *                   against the most any active miner charges for the intent
 *   Evidence        one record per answer bought: miner, cost, signal hash,
 *                   escrow receipt; tools return them, agents must cite them
 *   Desk            ask (routed) -> if the answer failed or lacks the intent's
 *                   scored field, one second opinion pinned to the best-ranked
 *                   other miner the cap allows (askPinnedIntent)
 *
 * Nothing here is platform-specific: the platform folders only describe these
 * tools in each platform's format (src/platforms/specs.ts).
 */
import {
  askPinnedIntent,
  askTypedIntent,
  BLOCKED_INTENTS,
  BLOCKED_MINER_IDS,
  intentRanking,
  type IntentRanking,
  type TypedAnswer,
} from '../shield/telegraph.js';

export const NODE_URL = (process.env.TELEGRAPH_NODE_URL ?? 'https://devnode.telegraphprotocol.com').replace(/\/+$/, '');
export const SIGNAL_URL = `${NODE_URL}/engine/v1/signal/`;
export const NETWORK_NOTE = 'Telegraph devnode (Season II): answers are real miner answers about real facts, paid in test USDC from an escrow on Ethereum Sepolia';

// ---------------------------------------------------------------------------
// Telegraph port
// ---------------------------------------------------------------------------

export interface IntentSummary { intent: string; miners: number; state: string; about: string }
export interface IntentParam { name: string; type: string; required: boolean; description: string }
export interface IntentField { name: string; type: string; scored: boolean; description: string }
export interface IntentDetail { intent: string; family: string | null; miners: number; params: IntentParam[]; fields: IntentField[] }

export interface TelegraphPort {
  routed(intent: string, params: Record<string, unknown>, question: string): Promise<TypedAnswer>;
  pinned(minerId: string, intent: string, params: Record<string, unknown>): Promise<TypedAnswer>;
  ranking(intent: string): Promise<IntentRanking>;
  /** The most any active miner charges for one answer to the intent, USD; null when unknown */
  priceCeiling(intent: string): Promise<number | null>;
  intents(): Promise<IntentSummary[]>;
  intent(name: string): Promise<IntentDetail | null>;
}

const TTL_MS = 5 * 60_000;
const cache = new Map<string, { at: number; value: Promise<unknown> }>();
function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value as Promise<T>;
  const value = load();
  const entry = { at: Date.now(), value };
  cache.set(key, entry);
  value.catch(() => { if (cache.get(key) === entry) cache.delete(key); });
  return value;
}

async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`http ${res.status} from ${url}`);
  return res.json();
}

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** Parse GET /engine/v1/intents/<name>. Pure. */
export function readIntentDetail(body: unknown): IntentDetail | null {
  const b = rec(body);
  if (typeof b.intent_name !== 'string') return null;
  const params = (Array.isArray(rec(b.request).params) ? (rec(b.request).params as unknown[]) : []).map((p) => {
    const o = rec(p);
    return { name: String(o.name ?? ''), type: String(o.type ?? 'string'), required: o.required === true, description: String(o.description ?? '') };
  });
  const fields = (Array.isArray(rec(b.response).fields) ? (rec(b.response).fields as unknown[]) : []).map((f) => {
    const o = rec(f);
    return { name: String(o.name ?? ''), type: String(o.type ?? ''), scored: o.scored === true, description: String(o.description ?? '') };
  });
  return { intent: b.intent_name, family: typeof b.family === 'string' ? b.family : null, miners: Number(b.miner_count) || 0, params, fields };
}

/** Telegraph as it is: the node's public catalog, and paid asks from TELEGRAPH_API_KEY's escrow. */
export const livePort: TelegraphPort = {
  routed: askTypedIntent,
  pinned: askPinnedIntent,
  ranking: intentRanking,
  priceCeiling: (intent) => cached(`price:${intent}`, async () => {
    const body = await getJson(`${NODE_URL}/api/miners?intent=${encodeURIComponent(intent)}`);
    if (!Array.isArray(body)) return null;
    const prices = body
      .map(rec)
      .filter((m) => (m.activation_status ?? 'active') === 'active' && typeof m.min_price_usdc === 'number')
      .map((m) => (m.min_price_usdc as number) / 1_000_000);
    return prices.length ? Math.max(...prices) : null;
  }).catch(() => null),
  intents: () => cached('intents', async () => {
    const body = rec(await getJson(`${NODE_URL}/engine/v1/intents`));
    const list = Array.isArray(body.intents) ? body.intents.map(rec) : [];
    return list
      .filter((i) => i.lifecycle_state !== 'retired' && typeof i.intent_name === 'string')
      .map((i) => ({ intent: i.intent_name as string, miners: Number(i.miner_count) || 0, state: String(i.lifecycle_state ?? ''), about: String(i.description ?? '').split('. ')[0]!.slice(0, 160) }));
  }),
  intent: (name) => cached(`intent:${name}`, async () => {
    const res = await fetch(`${NODE_URL}/engine/v1/intents/${encodeURIComponent(name)}`, { signal: AbortSignal.timeout(20_000) });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`http ${res.status} for intent ${name}`);
    return readIntentDetail(await res.json());
  }),
};

// ---------------------------------------------------------------------------
// Evidence: one record per answer bought
// ---------------------------------------------------------------------------

export interface Evidence {
  /** Stable within a session: E1, E2, ... Agents cite these ids */
  id: string;
  tool: string;
  intent: string;
  params: Record<string, unknown>;
  mode: 'routed' | 'pinned';
  purpose: 'answer' | 'second-opinion';
  ok: boolean;
  fields: Record<string, unknown> | null;
  minerId: string | null;
  minerName: string | null;
  servedRank: number | null;
  costUsd: number;
  signalHash: string | null;
  signalUrl: string | null;
  receipt: { hash: string; payer: string; minerRegistration: string; amountUsd: number; epoch: number | null; rail: string; settlement: string } | null;
  latencyMs: number;
  error: string | null;
  at: string;
}

export function toEvidence(id: string, tool: string, a: TypedAnswer, mode: Evidence['mode'], purpose: Evidence['purpose']): Evidence {
  return {
    id, tool, intent: a.intent, params: a.params, mode, purpose, ok: a.ok, fields: a.fields,
    minerId: a.minerId ?? null, minerName: a.minerName ?? null, servedRank: a.servedRank ?? null,
    costUsd: Number((a.costUsd ?? 0).toFixed(6)),
    signalHash: a.signalHash ?? null, signalUrl: a.signalHash ? `${SIGNAL_URL}${a.signalHash}` : null,
    receipt: a.receipt ? { hash: a.receipt.hash, payer: a.receipt.payer, minerRegistration: a.receipt.miner, amountUsd: a.receipt.amountUsd, epoch: a.receipt.epochId, rail: a.receipt.rail, settlement: a.receipt.settlement } : null,
    latencyMs: a.latencyMs, error: a.ok ? null : (a.error ?? 'no answer').slice(0, 300), at: new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------------
// Spend guard
// ---------------------------------------------------------------------------

export interface SpendPolicy {
  /** The most this session may spend on Telegraph, USD */
  capUsd: number;
  /** The most one ask may cost, USD */
  perCallCapUsd: number;
}

export interface Refusal { tool: string; intent: string; reason: string; at: string }

/**
 * A hard budget. An ask is admitted only when its worst-case price (the most
 * any active miner charges for the intent, or the pinned miner's own price)
 * fits under both the per-call cap and what is left of the session cap,
 * counting asks already in flight. What an answer was actually billed is what
 * is spent.
 */
export class SpendGuard {
  spentUsd = 0;
  private reservedUsd = 0;
  private seq = 0;
  readonly evidence: Evidence[] = [];
  readonly refusals: Refusal[] = [];

  constructor(readonly policy: SpendPolicy, private readonly onEvidence?: (e: Evidence) => void, private readonly prefix = 'E') {}

  get remainingUsd(): number {
    return Math.max(0, Number((this.policy.capUsd - this.spentUsd - this.reservedUsd).toFixed(6)));
  }

  /** Reserve the worst case for one ask; returns a refusal reason instead when it does not fit. */
  reserve(tool: string, intent: string, worstUsd: number | null, callCapUsd?: number): { ok: true; amount: number } | { ok: false; reason: string } {
    const callCap = Math.min(this.policy.perCallCapUsd, callCapUsd ?? Infinity);
    let reason: string | null = null;
    if (worstUsd === null) reason = `the price of ${intent} is unknown (the node's catalog did not answer), so the ask cannot be bounded`;
    else if (worstUsd > callCap + 1e-9) reason = `${intent} can cost up to $${worstUsd.toFixed(2)} an answer, above the per-call cap of $${callCap.toFixed(2)}`;
    else if (worstUsd > this.remainingUsd + 1e-9) reason = `${intent} can cost up to $${worstUsd.toFixed(2)}; only $${this.remainingUsd.toFixed(2)} of the $${this.policy.capUsd.toFixed(2)} cap is left`;
    if (reason !== null) {
      this.refusals.push({ tool, intent, reason, at: new Date().toISOString() });
      return { ok: false, reason };
    }
    this.reservedUsd += worstUsd!;
    return { ok: true, amount: worstUsd! };
  }

  /** Settle a reservation at what the answer was billed, and keep its evidence. */
  settle(reserved: number, tool: string, a: TypedAnswer, mode: Evidence['mode'], purpose: Evidence['purpose']): Evidence {
    this.reservedUsd = Math.max(0, this.reservedUsd - reserved);
    const e = toEvidence(`${this.prefix}${++this.seq}`, tool, a, mode, purpose);
    this.spentUsd = Number((this.spentUsd + e.costUsd).toFixed(6));
    this.evidence.push(e);
    this.onEvidence?.(e);
    return e;
  }

  summary() {
    return {
      capUsd: this.policy.capUsd, perCallCapUsd: this.policy.perCallCapUsd, spentUsd: this.spentUsd, remainingUsd: this.remainingUsd,
      answers: this.evidence.length, answered: this.evidence.filter((e) => e.ok).length, refused: this.refusals.length,
    };
  }
}

// ---------------------------------------------------------------------------
// Desk: ask, and recover a missing answer
// ---------------------------------------------------------------------------

export interface AskOptions {
  question?: string;
  /** Per-call cap for this ask, USD (never above the guard's) */
  maxUsd?: number;
  /** Ask this miner (node catalog id) only: no routing */
  pin?: string;
  /** On a failed answer, or one without the intent's scored field, ask the best-ranked other miner once. Default true */
  recover?: boolean;
  /** Extra acceptance test: a reason the answer is no evidence, or null */
  accept?: (fields: Record<string, unknown>) => string | null;
}

export interface Recovery {
  reason: string;
  outcome: 'recovered' | 'still-missing' | 'not-attempted';
  detail: string;
}

export interface AskResult {
  intent: string;
  ok: boolean;
  /** The fields of the answer used (the second opinion's when it recovered the fact) */
  fields: Record<string, unknown> | null;
  /** The evidence id of the answer used */
  used: string | null;
  /** Every answer bought for this question */
  evidence: Evidence[];
  recovery: Recovery | null;
  /** Set when the guard refused to ask at all */
  refused: string | null;
  error: string | null;
}

export class ToolInputError extends Error {}

export function checkIntentName(intent: string): void {
  if (!/^[A-Z][A-Z0-9_]{2,80}$/.test(intent)) throw new ToolInputError('intent must be a Telegraph V2 intent name, e.g. CRYPTO_PRICE_USD (list_intents shows them)');
  if (BLOCKED_INTENTS.has(intent)) throw new ToolInputError(`${intent} is not asked by Truvian: a routed ask could reach a miner on its do-not-ask list`);
}

export class Desk {
  /**
   * recoverBy: the time (epoch ms) after which no second-opinion recovery is started. Platform plugins
   * (Coze, ADP) give a tool about a minute; a miner can take 45 s to answer, so a recovery that starts
   * late turns a usable first answer into a timeout. Undefined: no limit.
   */
  constructor(readonly port: TelegraphPort, readonly guard: SpendGuard, readonly recoverBy?: number,
    /** The time (epoch ms) by which a miner must have answered; a later answer is treated as none (it is still paid for). Undefined: no limit. */
    readonly answerBy?: number) {}

  private tooLateToRecover(): string | null {
    return this.recoverBy !== undefined && Date.now() > this.recoverBy
      ? 'no time left for a second opinion within the calling platform\'s time limit; the first answer is returned as it is'
      : null;
  }

  /** Why an answer is no evidence: failed, or the intent's scored field missing, or the caller's test. Null when usable. */
  async rejectReason(a: TypedAnswer, accept?: AskOptions['accept']): Promise<string | null> {
    if (!a.ok || !a.fields) return a.error ?? 'no answer';
    const detail = await this.port.intent(a.intent).catch(() => null);
    const scored = detail?.fields.find((f) => f.scored);
    if (scored && (a.fields[scored.name] === undefined || a.fields[scored.name] === null || a.fields[scored.name] === '')) return `the answer has no ${scored.name}, the intent's scored field`;
    return accept ? accept(a.fields) : null;
  }

  private async one(tool: string, intent: string, params: Record<string, unknown>, opts: AskOptions, purpose: Evidence['purpose'], pin: { minerId: string; priceUsd: number } | null): Promise<{ answer: TypedAnswer; evidence: Evidence } | { refused: string }> {
    const worst = pin ? pin.priceUsd : await this.port.priceCeiling(intent);
    const r = this.guard.reserve(tool, intent, worst, opts.maxUsd);
    if (!r.ok) return { refused: r.reason };
    let answer: TypedAnswer;
    try {
      const asked = pin ? this.port.pinned(pin.minerId, intent, params) : this.port.routed(intent, params, opts.question ?? `${intent} ${JSON.stringify(params)}`);
      const left = this.answerBy === undefined ? null : Math.max(0, this.answerBy - Date.now());
      if (left === null) answer = await asked;
      else {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const late = new Promise<TypedAnswer>((resolve) => {
          timer = setTimeout(() => resolve({ intent, params, ok: false, fields: null, fieldStatus: {}, latencyMs: left,
            error: 'no answer within the calling platform\'s time limit' }), left);
        });
        asked.catch(() => undefined);
        answer = await Promise.race([asked, late]).finally(() => clearTimeout(timer));
      }
    } catch (err) {
      answer = { intent, params, ok: false, fields: null, fieldStatus: {}, latencyMs: 0, error: err instanceof Error ? err.message : String(err) };
    }
    if (answer.minerId && BLOCKED_MINER_IDS.has(answer.minerId)) answer = { ...answer, ok: false, fields: null, error: `answer from a miner on Truvian's do-not-ask list, discarded` };
    return { answer, evidence: this.guard.settle(r.amount, tool, answer, pin ? 'pinned' : 'routed', purpose) };
  }

  /** The best-ranked active miner other than `exclude`, whose price fits the caps. */
  async secondMiner(intent: string, exclude: Array<string | null>, maxUsd?: number): Promise<{ minerId: string; priceUsd: number; rank: number; name: string } | string> {
    const ranking = await this.port.ranking(intent);
    if (ranking.miners.length === 0) return ranking.error ?? `the node ranks no miner for ${intent}`;
    const cap = Math.min(this.guard.policy.perCallCapUsd, maxUsd ?? Infinity, this.guard.remainingUsd);
    const skip = new Set(exclude.filter((x): x is string => !!x));
    // Agents name miners by id, slug or display name: any of them excludes the miner
    const named = (m: { minerId: string; slug: string; name: string }) => skip.has(m.minerId) || skip.has(m.slug) || skip.has(m.name);
    const pick = ranking.miners.find((m) => !named(m) && !BLOCKED_MINER_IDS.has(m.minerId) && m.priceUsd <= cap + 1e-9);
    if (!pick) return `no other ranked miner for ${intent} within $${cap.toFixed(2)}`;
    return { minerId: pick.minerId, priceUsd: pick.priceUsd, rank: pick.rank, name: pick.name };
  }

  async ask(tool: string, intent: string, params: Record<string, unknown>, opts: AskOptions = {}): Promise<AskResult> {
    checkIntentName(intent);
    if (opts.pin && BLOCKED_MINER_IDS.has(opts.pin)) throw new ToolInputError(`miner ${opts.pin} is on Truvian's do-not-ask list`);
    let pin: { minerId: string; priceUsd: number } | null = null;
    if (opts.pin) {
      const ranking = await this.port.ranking(intent);
      const m = ranking.miners.find((x) => x.minerId === opts.pin);
      const price = m?.priceUsd ?? await this.port.priceCeiling(intent);
      pin = { minerId: opts.pin, priceUsd: price ?? Number.POSITIVE_INFINITY };
    }
    const first = await this.one(tool, intent, params, opts, 'answer', pin);
    if ('refused' in first) return { intent, ok: false, fields: null, used: null, evidence: [], recovery: null, refused: first.refused, error: first.refused };
    const evidence = [first.evidence];
    const why = await this.rejectReason(first.answer, opts.accept);
    if (why === null) return { intent, ok: true, fields: first.answer.fields, used: first.evidence.id, evidence, recovery: null, refused: null, error: null };
    const out: AskResult = { intent, ok: false, fields: first.answer.fields, used: first.answer.fields ? first.evidence.id : null, evidence, recovery: null, refused: null, error: why };
    if (opts.recover === false || opts.pin) return out;
    if (first.answer.refused) {
      out.recovery = { reason: why, outcome: 'not-attempted', detail: 'the request itself was refused, so another miner would refuse it the same way' };
      return out;
    }
    const late = this.tooLateToRecover();
    if (late) {
      out.recovery = { reason: why, outcome: 'not-attempted', detail: late };
      return out;
    }
    const second = await this.secondMiner(intent, [first.answer.minerId ?? null], opts.maxUsd);
    if (typeof second === 'string') {
      out.recovery = { reason: why, outcome: 'not-attempted', detail: second };
      return out;
    }
    const again = await this.one(tool, intent, params, opts, 'second-opinion', { minerId: second.minerId, priceUsd: second.priceUsd });
    if ('refused' in again) {
      out.recovery = { reason: why, outcome: 'not-attempted', detail: again.refused };
      return out;
    }
    evidence.push(again.evidence);
    const why2 = await this.rejectReason(again.answer, opts.accept);
    if (why2 === null) {
      return { intent, ok: true, fields: again.answer.fields, used: again.evidence.id, evidence, refused: null, error: null,
        recovery: { reason: why, outcome: 'recovered', detail: `second opinion from ${second.name} (rank ${second.rank}, $${second.priceUsd.toFixed(2)})` } };
    }
    out.recovery = { reason: why, outcome: 'still-missing', detail: `second opinion from ${second.name} (rank ${second.rank}) was no evidence either: ${why2}` };
    return out;
  }

  /** One extra answer from the best-ranked miner not already asked. */
  async secondOpinion(tool: string, intent: string, params: Record<string, unknown>, exclude: string[], maxUsd?: number): Promise<AskResult> {
    checkIntentName(intent);
    // A second opinion is from someone else: every miner that already answered this question in the session is excluded too
    const same = JSON.stringify(params);
    const asked = this.guard.evidence.filter((e) => e.intent === intent && JSON.stringify(e.params) === same && e.minerId).map((e) => e.minerId!);
    const second = await this.secondMiner(intent, [...exclude, ...asked], maxUsd);
    if (typeof second === 'string') return { intent, ok: false, fields: null, used: null, evidence: [], recovery: null, refused: second, error: second };
    const got = await this.one(tool, intent, params, maxUsd === undefined ? {} : { maxUsd }, 'second-opinion', { minerId: second.minerId, priceUsd: second.priceUsd });
    if ('refused' in got) return { intent, ok: false, fields: null, used: null, evidence: [], recovery: null, refused: got.refused, error: got.refused };
    const why = await this.rejectReason(got.answer);
    return { intent, ok: why === null, fields: got.answer.fields, used: got.evidence.id, evidence: [got.evidence], recovery: null, refused: null, error: why };
  }
}
