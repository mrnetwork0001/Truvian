/**
 * Buying facts from Telegraph for the Ethereum desks (#51 treasury, #54
 * settlement), with two limits the run cannot exceed:
 *  - at most `maxInFlight` asks open at once (the escrow is shared), and
 *  - a budget in USD: an ask that could take the run past it is not made, and
 *    the fact records why.
 *
 * Every answer keeps what makes it checkable: the miner, its rank, the escrow
 * receipt and the node's signal URL. Asks go through askTypedIntent (one
 * routed, paid ask per question). Never throws.
 */
import { BLOCKED_MINER_IDS, askPinnedIntent, askTypedIntent, type TypedAnswer } from '../shield/telegraph.js';

export const SIGNAL_URL = 'https://devnode.telegraphprotocol.com/engine/v1/signal/';
/** What one routed ask has cost since 21 Nov (one miner call). Used to reserve budget before an ask. */
export const ASK_USD = 0.01;

export interface Bought {
  key: string;
  label: string;
  intent: string;
  params: Record<string, unknown>;
  ok: boolean;
  fields: Record<string, unknown> | null;
  minerId: string | null;
  minerName: string | null;
  servedRank: number | null;
  receipt: string | null;
  signal: string | null;
  costUsd: number | null;
  latencyMs: number;
  error: string | null;
  /** Set when the ask named its miner (POST /engine/ask/{minerId}) instead of being routed */
  pinnedTo?: string;
}

/** Miners on Truvian's do-not-ask list (BLOCKED_MINER_IDS in telegraph.ts): their answers are never used as evidence. */
export function isBannedMiner(minerId: string | null | undefined, _minerName?: string | null): boolean {
  return !!minerId && BLOCKED_MINER_IDS.has(String(minerId));
}

export function boughtFrom(key: string, label: string, a: TypedAnswer): Bought {
  if (isBannedMiner(a.minerId, a.minerName)) {
    return {
      key, label, intent: a.intent, params: a.params, ok: false, fields: null,
      minerId: a.minerId ?? null, minerName: a.minerName ?? null, servedRank: a.servedRank ?? null,
      receipt: a.receipt?.hash ?? null, signal: null, costUsd: a.costUsd ?? null, latencyMs: a.latencyMs,
      error: 'discarded: the routed answer came from a miner on the do-not-ask list',
    };
  }
  return {
    key, label, intent: a.intent, params: a.params, ok: a.ok, fields: a.fields,
    minerId: a.minerId ?? null, minerName: a.minerName ?? null, servedRank: a.servedRank ?? null,
    receipt: a.receipt?.hash ?? null, signal: a.signalHash ? `${SIGNAL_URL}${a.signalHash}` : null,
    costUsd: a.costUsd ?? null, latencyMs: a.latencyMs, error: a.ok ? null : (a.error ?? 'no answer').slice(0, 300),
  };
}

export interface Buyer {
  ask(key: string, label: string, intent: string, params: Record<string, unknown>, question?: string): Promise<Bought>;
  /** One pinned ask to a named miner (catalog id), within the same budget; `priceUsd` is that miner's listed price */
  askPinned(key: string, label: string, minerId: string, intent: string, params: Record<string, unknown>, priceUsd?: number): Promise<Bought>;
  readonly bought: Bought[];
  spentUsd(): number;
}

type AskFn = (intent: string, params: Record<string, unknown>, question: string) => Promise<TypedAnswer>;
type PinnedFn = (minerId: string, intent: string, params: Record<string, unknown>) => Promise<TypedAnswer>;

export function createBuyer(opts: { budgetUsd: number; maxInFlight?: number; askFn?: AskFn; pinnedFn?: PinnedFn; log?: (line: string) => void }): Buyer {
  const max = Math.max(1, Math.min(2, opts.maxInFlight ?? 2));
  const askFn = opts.askFn ?? askTypedIntent;
  const pinnedFn = opts.pinnedFn ?? askPinnedIntent;
  const bought: Bought[] = [];
  let open = 0;
  let reserved = 0;
  let spent = 0;
  const waiting: Array<() => void> = [];
  const slot = async () => {
    while (open >= max) await new Promise<void>((r) => waiting.push(r));
    open++;
  };
  const release = () => {
    open--;
    waiting.shift()?.();
  };
  const run = async (key: string, label: string, intent: string, params: Record<string, unknown>, priceUsd: number, call: () => Promise<TypedAnswer>, pinnedTo?: string) => {
    await slot();
    try {
      if (spent + reserved + priceUsd > opts.budgetUsd + 1e-9) {
        const b: Bought = { key, label, intent, params, ok: false, fields: null, minerId: pinnedTo ?? null, minerName: null, servedRank: null, receipt: null, signal: null, costUsd: null, latencyMs: 0, error: `not asked: the run's Telegraph budget of $${opts.budgetUsd} would be exceeded` };
        if (pinnedTo) b.pinnedTo = pinnedTo;
        bought.push(b);
        return b;
      }
      reserved += priceUsd;
      const a = await call();
      reserved -= priceUsd;
      spent += a.costUsd ?? 0;
      const b = boughtFrom(key, label, a);
      if (pinnedTo) {
        b.pinnedTo = pinnedTo;
        if (!b.minerId) b.minerId = pinnedTo;
      }
      bought.push(b);
      opts.log?.(`  telegraph ${key}${pinnedTo ? ` (pinned ${pinnedTo})` : ''}: ${b.ok ? `miner ${b.minerId} ${JSON.stringify(b.fields).slice(0, 120)}` : `FAILED ${b.error}`}`);
      return b;
    } finally {
      release();
    }
  };
  return {
    bought,
    spentUsd: () => Number(spent.toFixed(6)),
    ask(key, label, intent, params, question) {
      return run(key, label, intent, params, ASK_USD, () => askFn(intent, params, question ?? label));
    },
    askPinned(key, label, minerId, intent, params, priceUsd = ASK_USD) {
      return run(key, label, intent, params, priceUsd, () => pinnedFn(minerId, intent, params), minerId);
    },
  };
}

/** A number from an answer field, or null. Strings of digits count; anything else does not. Pure. */
export function num(fields: Record<string, unknown> | null, field: string): number | null {
  const raw = fields?.[field];
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw.replace(/,/g, '')) : NaN;
  return Number.isFinite(n) ? n : null;
}

/** An answer compared with the chain's value. Pure. */
export interface Agreement {
  answered: number | null;
  chain: number | null;
  deviationPct: number | null;
  /** agrees: the answer is used; disagrees: rejected, the chain value is used; unanswered/unchecked: what is missing */
  status: 'agrees' | 'disagrees' | 'unanswered' | 'unchecked';
  tolerancePct: number;
}

export function agreement(answered: number | null, chain: number | null, tolerancePct: number, absTolerance = 0): Agreement {
  if (answered === null) return { answered, chain, deviationPct: null, status: 'unanswered', tolerancePct };
  if (chain === null) return { answered, chain, deviationPct: null, status: 'unchecked', tolerancePct };
  const dev = chain === 0 ? (answered === 0 ? 0 : Infinity) : ((answered - chain) / chain) * 100;
  const ok = Math.abs(dev) <= tolerancePct || Math.abs(answered - chain) <= absTolerance;
  return { answered, chain, deviationPct: Number.isFinite(dev) ? Number(dev.toFixed(4)) : null, status: ok ? 'agrees' : 'disagrees', tolerancePct };
}
