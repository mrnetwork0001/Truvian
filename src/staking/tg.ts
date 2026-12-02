/**
 * Telegraph purchases for the staking use cases, with a ledger and a budget.
 *
 * Every ask goes through src/shield/telegraph.ts (askTypedIntent for a routed
 * ask, askPinnedIntent for one named miner), so Truvian's do-not-ask list
 * (BLOCKED_MINER_IDS, BLOCKED_INTENTS) applies: a blocked miner is never
 * pinned and an answer that came from one is discarded. Truvian's own miners
 * are never asked: they are not an independent opinion.
 *
 * Budget: every run file in staking/runs/ records what it spent; a new ask is
 * refused when the total across all of them would pass STAKING_TG_MAX_USD
 * (default $0.60), or the run's own cap.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { askPinnedIntent, askTypedIntent, BLOCKED_MINER_IDS, intentRanking, type TypedAnswer } from '../shield/telegraph.js';

export const SIGNAL_URL = 'https://devnode.telegraphprotocol.com/engine/v1/signal/';
const CATALOG = `${(process.env.TELEGRAPH_NODE_URL ?? 'https://devnode.telegraphprotocol.com').replace(/\/+$/, '')}/api/miners`;
export const OWN_SLUGS = new Set(['truvian-onchain-truth', 'truvian-nvidia-translate', 'truvian-hunyuan-translate', 'truvian-seed-translate']);
/** Truvian's own catalog ids (miner node ids): never asked */
const OWN_IDS = new Set(['8453', '7676', '7677', '7678', '6194', '6234', '6266', '6267']);
const MAX_PRICE_USD = 0.02;
export const RUNS_DIR = resolve(process.cwd(), 'staking/runs');

export interface Purchase {
  purpose: string;
  intent: string;
  params: Record<string, unknown>;
  mode: 'routed' | 'pinned';
  pinnedTo: string | null;
  ok: boolean;
  minerId: string | null;
  minerName: string | null;
  servedRank: number | null;
  fields: Record<string, unknown> | null;
  costUsd: number | null;
  receipt: { hash: string; payer: string; miner: string; amountUsd: number; epochId: number | null; settlement: string; rail: string } | null;
  signal: string | null;
  latencyMs: number;
  error: string | null;
  at: string;
}

/** USD spent by every run already written to staking/runs/. */
export function spentSoFar(dir = RUNS_DIR): number {
  if (!existsSync(dir)) return 0;
  let total = 0;
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.json')) continue;
    try {
      const j = JSON.parse(readFileSync(join(dir, f), 'utf8'));
      const spent = j?.record?.telegraph?.spentUsd;
      if (typeof spent === 'number') total += spent;
    } catch { /* not a run file */ }
  }
  return total;
}

export class TgLedger {
  purchases: Purchase[] = [];
  spentUsd = 0;
  constructor(public runCapUsd: number, public globalCapUsd = Number(process.env.STAKING_TG_MAX_USD ?? 0.6), public priorUsd = spentSoFar()) {}

  canSpend(price = 0.01): boolean {
    return this.spentUsd + price <= this.runCapUsd + 1e-9 && this.priorUsd + this.spentUsd + price <= this.globalCapUsd + 1e-9;
  }

  private record(purpose: string, mode: Purchase['mode'], pinnedTo: string | null, a: TypedAnswer): Purchase {
    const p: Purchase = {
      purpose, intent: a.intent, params: a.params, mode, pinnedTo, ok: a.ok,
      minerId: a.minerId ?? null, minerName: a.minerName ?? null, servedRank: a.servedRank ?? null,
      fields: a.fields, costUsd: a.costUsd ?? null,
      receipt: a.receipt ? { hash: a.receipt.hash, payer: a.receipt.payer, miner: a.receipt.miner, amountUsd: a.receipt.amountUsd, epochId: a.receipt.epochId, settlement: a.receipt.settlement, rail: a.receipt.rail } : null,
      signal: a.signalHash ? `${SIGNAL_URL}${a.signalHash}` : null, latencyMs: a.latencyMs, error: a.ok ? null : (a.error ?? 'no answer').slice(0, 300),
      at: new Date().toISOString(),
    };
    // An answer from Truvian's own miner is not independent: kept in the ledger, never used as evidence
    if (p.minerId && OWN_IDS.has(p.minerId)) { p.ok = false; p.error = 'answered by Truvian\'s own miner: not used as evidence'; }
    this.spentUsd += a.costUsd ?? (a.receipt ? a.receipt.amountUsd : 0);
    this.purchases.push(p);
    return p;
  }

  /** One routed ask: the node picks its ranked miner. */
  async routed(purpose: string, intent: string, params: Record<string, unknown>, question: string): Promise<Purchase | null> {
    if (!this.canSpend()) return null;
    return this.record(purpose, 'routed', null, await askTypedIntent(intent, params, question));
  }

  /** One pinned ask to a catalog miner id (never a blocked or own miner, never above $0.02). */
  async pinned(purpose: string, minerId: string, intent: string, params: Record<string, unknown>, priceUsd = 0.01): Promise<Purchase | null> {
    if (BLOCKED_MINER_IDS.has(minerId) || OWN_IDS.has(minerId)) return null;
    if (priceUsd > MAX_PRICE_USD || !this.canSpend(priceUsd)) return null;
    return this.record(purpose, 'pinned', minerId, await askPinnedIntent(minerId, intent, params));
  }

  summary() {
    return {
      asks: this.purchases.length,
      answered: this.purchases.filter((p) => p.ok).length,
      spentUsd: Math.round(this.spentUsd * 1e6) / 1e6,
      priorRunsUsd: Math.round(this.priorUsd * 1e6) / 1e6,
      purchases: this.purchases,
    };
  }
}

export interface CatalogMiner { id: string; slug: string; name: string; priceUsd: number; active: boolean }

/** Active catalog miners for an intent, without Truvian's own or blocked ones, at most $0.02 a call. */
export async function catalogMiners(intent: string): Promise<CatalogMiner[]> {
  const res = await fetch(`${CATALOG}?intent=${encodeURIComponent(intent)}`, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`catalog HTTP ${res.status}`);
  const list = (await res.json()) as any[];
  return list
    .map((m) => ({ id: String(m.id), slug: String(m.slug ?? ''), name: String(m.name ?? ''), priceUsd: Number(m.min_price_usdc) / 1e6, active: (m.activation_status ?? 'active') === 'active' }))
    .filter((m) => m.active && Number.isFinite(m.priceUsd) && m.priceUsd <= MAX_PRICE_USD && !BLOCKED_MINER_IDS.has(m.id) && !OWN_IDS.has(m.id) && !OWN_SLUGS.has(m.slug));
}

/** The node's ranking (latest epoch that ranks the intent) filtered the same way. */
export async function rankedMiners(intent: string) {
  const r = await intentRanking(intent);
  return { epoch: r.epoch, error: r.error ?? null, miners: r.miners.filter((m) => m.priceUsd <= MAX_PRICE_USD && !BLOCKED_MINER_IDS.has(m.minerId) && !OWN_IDS.has(m.minerId) && !OWN_SLUGS.has(m.slug)) };
}
