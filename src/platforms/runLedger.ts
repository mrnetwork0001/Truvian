/**
 * One spend ledger across every recorded platform run (integrations/platforms/runs/
 * spend-ledger.jsonl): each Telegraph answer bought, with its receipt, signal and
 * cost, and the run it belongs to. Run scripts cap themselves at what is left
 * of PLATFORM_RUNS_BUDGET_USD (default 0.70) across all runs, so the recorded
 * runs can never spend more than that together.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { Evidence } from './core.js';

export const RUNS_DIR = resolve('integrations/platforms/runs');
export const LEDGER_FILE = resolve(RUNS_DIR, 'spend-ledger.jsonl');
export const RUNS_BUDGET_USD = Number(process.env.PLATFORM_RUNS_BUDGET_USD) > 0 ? Number(process.env.PLATFORM_RUNS_BUDGET_USD) : 0.7;

export interface LedgerRow extends Evidence { run: string; platform: string }

export function readLedger(file = LEDGER_FILE): LedgerRow[] {
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as LedgerRow);
}

export function ledgerSpent(file = LEDGER_FILE): number {
  return Number(readLedger(file).reduce((s, r) => s + (r.costUsd ?? 0), 0).toFixed(6));
}

/** What a new run may spend: its own cap, never past what is left of the budget across runs. */
export function runCap(wantUsd: number, file = LEDGER_FILE): number {
  return Math.max(0, Math.min(wantUsd, Number((RUNS_BUDGET_USD - ledgerSpent(file)).toFixed(6))));
}

export function appendLedger(run: string, platform: string, e: Evidence, file = LEDGER_FILE): void {
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, `${JSON.stringify({ run, platform, ...e })}\n`);
}

export const runId = (platform: string) => `${platform}-${new Date().toISOString().replace(/[:.]/g, '-')}`;
