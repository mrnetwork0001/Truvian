/**
 * Telegraph purchases for the industrial use cases, with the controls a
 * machine needs: a hard spend cap, an authorization that can be revoked
 * mid-run, reuse of a fresh shared fact instead of buying it twice, and a
 * record of every ask (receipt, signal, miner, cost, latency, error).
 *
 * Asks go through askTypedIntent (routed: the node picks its ranked miner) or
 * askPinnedIntent (one named miner) in src/shield/telegraph.ts, paid from the
 * API key's test-USDC escrow. Both refuse the intents and miners on Truvian's
 * do-not-ask list and discard any answer from such a miner; this module adds
 * nothing that could reach one.
 */
import { askPinnedIntent, askTypedIntent, blockedAsk, type TypedAnswer } from '../shield/telegraph.js';

export const SIGNAL_URL = 'https://devnode.telegraphprotocol.com/engine/v1/signal/';

export interface AskRecord {
  purpose: string;
  intent: string;
  params: Record<string, unknown>;
  /** bought: a paid ask was sent; reused: a fresh earlier answer was used; refused: not sent (budget, revoked, blocked) or refused by the node */
  status: 'bought' | 'reused' | 'refused';
  ok: boolean;
  fields: Record<string, unknown> | null;
  fieldStatus: Record<string, string>;
  minerId: string | null;
  minerName: string | null;
  servedRank: number | null;
  receipt: string | null;
  receiptMiner: string | null;
  epoch: number | null;
  signal: string | null;
  costUsd: number;
  /** A 504 from the gateway can still be billed by the node (see askApiKeyWithRetry): counted here at the listed price, unconfirmed */
  possiblyBilledUsd: number;
  /** Catalog id the ask was pinned to; null when the node routed it */
  pinnedTo: string | null;
  latencyMs: number;
  at: string;
  error: string | null;
  reusedFrom?: number;
}

export interface BuyerOptions {
  /** Hard cap for this buyer, USD, counting possibly billed 504s */
  capUsd: number;
  /** Seconds a bought answer may be reused for the same intent and params */
  reuseSeconds?: number;
  /** Price assumed before an ask, to keep under the cap (every miner on these intents lists $0.01) */
  assumedPriceUsd?: number;
}

export class Buyer {
  readonly asks: AskRecord[] = [];
  private revoked = new Set<string>();
  private spentUsd = 0;
  private possiblyUsd = 0;
  constructor(
    private readonly opts: BuyerOptions,
    private readonly ask: typeof askTypedIntent = askTypedIntent,
    private readonly pinned: typeof askPinnedIntent = askPinnedIntent,
  ) {}

  get spent(): number { return Math.round(this.spentUsd * 1e6) / 1e6; }
  /** Billed per the node's receipts plus 504s that may have been billed: the worst case */
  get worstCase(): number { return Math.round((this.spentUsd + this.possiblyUsd) * 1e6) / 1e6; }
  /** Revoke the spend authorization of one principal (a robot, a line); later asks for it are refused unsent. */
  revoke(principal: string): void { this.revoked.add(principal); }
  isRevoked(principal: string): boolean { return this.revoked.has(principal); }

  /**
   * Buy (or reuse) one answer. Never throws. `principal` is whose spend
   * authorization pays for it (a robot id, a production line). `pinTo` asks
   * one miner by catalog id instead of letting the node route.
   */
  async buy(principal: string, purpose: string, intent: string, params: Record<string, unknown>, question: string, pinTo: string | null = null): Promise<AskRecord> {
    const at = new Date().toISOString();
    const base = { purpose, intent, params, fields: null, fieldStatus: {}, minerId: null, minerName: null, servedRank: null, receipt: null, receiptMiner: null, epoch: null, signal: null, costUsd: 0, possiblyBilledUsd: 0, pinnedTo: pinTo, latencyMs: 0, at };
    const refuse = (error: string): AskRecord => { const r: AskRecord = { ...base, status: 'refused', ok: false, error }; this.asks.push(r); return r; };
    const blocked = blockedAsk(intent, pinTo);
    if (blocked) return refuse(blocked);
    if (this.revoked.has(principal)) return refuse(`spend authorization for ${principal} is revoked`);
    const key = JSON.stringify([intent, params, pinTo]);
    const reuseMs = (this.opts.reuseSeconds ?? 0) * 1000;
    if (reuseMs > 0) {
      const idx = this.asks.findIndex((a) => a.status === 'bought' && a.ok && JSON.stringify([a.intent, a.params, a.pinnedTo]) === key && Date.now() - Date.parse(a.at) <= reuseMs);
      if (idx >= 0) {
        const src = this.asks[idx]!;
        const r: AskRecord = { ...src, purpose, status: 'reused', costUsd: 0, possiblyBilledUsd: 0, latencyMs: 0, at, reusedFrom: idx };
        this.asks.push(r);
        return r;
      }
    }
    const price = this.opts.assumedPriceUsd ?? 0.01;
    if (this.spentUsd + this.possiblyUsd + price > this.opts.capUsd + 1e-9) return refuse(`spend cap $${this.opts.capUsd.toFixed(2)} would be exceeded (worst case so far $${this.worstCase.toFixed(4)})`);
    const a: TypedAnswer = pinTo ? await this.pinned(pinTo, intent, params) : await this.ask(intent, params, question);
    const cost = a.costUsd ?? 0;
    this.spentUsd += cost;
    const possibly = !a.ok && !a.receipt && /\b504\b|gateway time-?out/i.test(a.error ?? '') ? price : 0;
    this.possiblyUsd += possibly;
    const r: AskRecord = {
      ...base, status: a.refused ? 'refused' : 'bought', ok: a.ok, fields: a.fields, fieldStatus: a.fieldStatus,
      minerId: a.minerId ?? null, minerName: a.minerName ?? null, servedRank: a.servedRank ?? null,
      receipt: a.receipt?.hash ?? null, receiptMiner: a.receipt?.miner ?? null, epoch: a.receipt?.epochId ?? null,
      signal: a.signalHash ? SIGNAL_URL + a.signalHash : null, costUsd: cost, possiblyBilledUsd: possibly, latencyMs: a.latencyMs,
      error: a.ok ? null : (a.error ?? 'no answer').slice(0, 300),
    };
    this.asks.push(r);
    console.error(`  telegraph ${intent}${pinTo ? ` pinned ${pinTo}` : ''} (${purpose}): ${r.ok ? 'ok' : `FAILED ${r.error?.slice(0, 100)}`} ${r.minerName ?? ''} $${cost} ${(r.latencyMs / 1000).toFixed(1)}s`);
    return r;
  }

  summary() {
    const bought = this.asks.filter((a) => a.status === 'bought');
    return {
      asks: this.asks.length,
      bought: bought.length,
      answered: bought.filter((a) => a.ok).length,
      reused: this.asks.filter((a) => a.status === 'reused').length,
      refused: this.asks.filter((a) => a.status === 'refused').length,
      receipts: bought.filter((a) => a.receipt).length,
      spentUsd: this.spent,
      possiblyBilledUsd: Math.round(this.possiblyUsd * 1e6) / 1e6,
      worstCaseUsd: this.worstCase,
    };
  }
}

/** A number from a typed answer field, or null. */
export function num(fields: Record<string, unknown> | null, name: string): number | null {
  const v = fields?.[name];
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
}

export function str(fields: Record<string, unknown> | null, name: string): string | null {
  const v = fields?.[name];
  return typeof v === 'string' && v.trim() ? v.trim() : null;
}
