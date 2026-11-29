/**
 * The gateway's books: one line per paid ask. What the buyer paid on Monad,
 * what the Telegraph answer cost from Truvian's escrow, and the margin, with
 * both receipts (the Monad settlement and the Telegraph escrow receipt).
 */
import { readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';

export interface AskEntry {
  at: string;
  intent: string;
  /** The buyer's agent or app, as it named itself (X-Client header), else null */
  client: string | null;
  payer: string | null;
  priceUsd: number;
  telegraphUsd: number;
  marginUsd: number;
  minerId: string | null;
  telegraphReceipt: string | null;
  signalHash: string | null;
  network: string;
  transaction: string;
}

export interface AskSummary {
  asks: number;
  revenueUsd: number;
  telegraphUsd: number;
  marginUsd: number;
  marginPct: number | null;
  payers: number;
  clients: Record<string, number>;
  byIntent: Record<string, { asks: number; revenueUsd: number; telegraphUsd: number }>;
}

export interface AskLedger {
  record(e: Omit<AskEntry, 'at' | 'marginUsd'>): AskEntry;
  entries(limit?: number): AskEntry[];
  summary(): AskSummary;
}

const r6 = (n: number) => Number(n.toFixed(6));

export function createAskLedger(file: string | null, max = 5000): AskLedger {
  let items: AskEntry[] = [];
  if (file) {
    try {
      const parsed = JSON.parse(readFileSync(file, 'utf8')) as unknown;
      if (Array.isArray(parsed)) items = (parsed as AskEntry[]).filter((e) => typeof e?.transaction === 'string');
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
      const entry: AskEntry = { ...e, at: new Date().toISOString(), priceUsd: r6(e.priceUsd), telegraphUsd: r6(e.telegraphUsd), marginUsd: r6(e.priceUsd - e.telegraphUsd) };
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
      const clients: Record<string, number> = {};
      const byIntent: AskSummary['byIntent'] = {};
      for (const e of items) {
        revenue += e.priceUsd;
        tg += e.telegraphUsd;
        if (e.payer) payers.add(e.payer.toLowerCase());
        const c = e.client ?? 'unnamed';
        clients[c] = (clients[c] ?? 0) + 1;
        const b = (byIntent[e.intent] ??= { asks: 0, revenueUsd: 0, telegraphUsd: 0 });
        b.asks++;
        b.revenueUsd = r6(b.revenueUsd + e.priceUsd);
        b.telegraphUsd = r6(b.telegraphUsd + e.telegraphUsd);
      }
      return {
        asks: items.length,
        revenueUsd: r6(revenue),
        telegraphUsd: r6(tg),
        marginUsd: r6(revenue - tg),
        marginPct: revenue > 0 ? Number((((revenue - tg) / revenue) * 100).toFixed(1)) : null,
        payers: payers.size,
        clients,
        byIntent,
      };
    },
  };
}
