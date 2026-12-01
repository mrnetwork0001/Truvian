/**
 * The Solana gateway's public books: one line per paid answer. What the buyer
 * paid on Solana (with the transaction signature and the slot it was read back
 * at), what the Telegraph answers cost from Truvian's escrow (with each
 * escrow receipt and signal), and the margin.
 *
 * Also the spend caps' memory: what each payer wallet spent in the last 24
 * hours, so a cap holds across restarts.
 */
import { readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';

export interface TelegraphLine {
  intent: string;
  minerId: string | null;
  costUsd: number;
  receipt: string | null;
  signalHash: string | null;
}

export interface SolanaSale {
  at: string;
  product: 'ask' | 'pretrade';
  /** The intent asked (ask), or the pool checked (pretrade) */
  subject: string;
  client: string | null;
  payer: string;
  asset: string;
  mint: string;
  priceUsd: number;
  telegraphUsd: number;
  marginUsd: number;
  telegraph: TelegraphLine[];
  network: string;
  signature: string;
  slot: number | null;
  /** True when the answer was bought for an earlier, unsettled request and held for this one */
  held: boolean;
}

export interface SalesSummary {
  sales: number;
  revenueUsd: number;
  telegraphUsd: number;
  marginUsd: number;
  payers: number;
  byProduct: Record<string, { sales: number; revenueUsd: number; telegraphUsd: number }>;
  clients: Record<string, number>;
}

export interface SolanaLedger {
  record(e: Omit<SolanaSale, 'at' | 'marginUsd' | 'priceUsd' | 'telegraphUsd'> & { priceUsd: number; telegraphUsd: number }): SolanaSale;
  entries(limit?: number): SolanaSale[];
  summary(): SalesSummary;
  /** USD a payer settled since `sinceMs` (epoch ms) */
  spentBy(payer: string, sinceMs: number): number;
  hasSignature(signature: string): boolean;
}

const r6 = (n: number) => Number(n.toFixed(6));

export function createSolanaLedger(file: string | null, max = 5000): SolanaLedger {
  let items: SolanaSale[] = [];
  if (file) {
    try {
      const parsed = JSON.parse(readFileSync(file, 'utf8')) as unknown;
      if (Array.isArray(parsed)) items = (parsed as SolanaSale[]).filter((e) => typeof e?.signature === 'string');
    } catch {
      // no ledger yet
    }
  }
  let writing: Promise<void> = Promise.resolve();
  const persist = () => {
    if (!file) return;
    const snapshot = JSON.stringify(items);
    writing = writing.then(() => writeFile(file, snapshot, 'utf8')).catch(() => {});
  };
  return {
    record(e) {
      const entry: SolanaSale = { ...e, at: new Date().toISOString(), priceUsd: r6(e.priceUsd), telegraphUsd: r6(e.telegraphUsd), marginUsd: r6(e.priceUsd - e.telegraphUsd) };
      items.push(entry);
      if (items.length > max) items = items.slice(-max);
      persist();
      return entry;
    },
    entries(limit = 50) {
      return items.slice(-limit).reverse();
    },
    summary() {
      let revenue = 0, tg = 0;
      const payers = new Set<string>();
      const byProduct: SalesSummary['byProduct'] = {};
      const clients: Record<string, number> = {};
      for (const e of items) {
        revenue += e.priceUsd;
        tg += e.telegraphUsd;
        payers.add(e.payer);
        const b = (byProduct[e.product] ??= { sales: 0, revenueUsd: 0, telegraphUsd: 0 });
        b.sales++;
        b.revenueUsd = r6(b.revenueUsd + e.priceUsd);
        b.telegraphUsd = r6(b.telegraphUsd + e.telegraphUsd);
        const c = e.client ?? 'unnamed';
        clients[c] = (clients[c] ?? 0) + 1;
      }
      return { sales: items.length, revenueUsd: r6(revenue), telegraphUsd: r6(tg), marginUsd: r6(revenue - tg), payers: payers.size, byProduct, clients };
    },
    spentBy(payer, sinceMs) {
      return r6(items.filter((e) => e.payer === payer && Date.parse(e.at) >= sinceMs).reduce((s, e) => s + e.priceUsd, 0));
    },
    hasSignature(signature) {
      return items.some((e) => e.signature === signature);
    },
  };
}
