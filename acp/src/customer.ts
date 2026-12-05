/**
 * Buying on ACP under a spending policy: open a job, fund it only if the
 * quote is within the per-job cap and the wallet's running total stays within
 * its cap, judge the delivery (the buyer is its own evaluator), and wait for
 * the job to settle. Used by the monitoring subscriber (#56), the
 * investigation customer (#55), and Truvian's orchestrator when it hires
 * specialists from other builders (#55).
 *
 * The running total is kept per wallet in a file, so separate runs share one
 * cap. A job is counted at what was funded into it; a rejected job's escrow
 * comes back, but it stays counted (the cap is on what was put at risk).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { AcpAgent, AcpAgentOffering, JobRoomEntry, JobSession } from '@virtuals-protocol/acp-node-v2';
import { log } from './agent.js';
import { chain } from './config.js';
import { waitForGas } from './onchain.js';

export type Handler = (session: JobSession, entry: JobRoomEntry) => Promise<unknown>;

/** The SDK keeps one entry handler per agent; run several in turn. */
export function dispatch(agent: AcpAgent, handlers: Handler[], role: string): void {
  agent.on('entry', async (session, entry) => {
    for (const h of handlers) {
      try {
        await h(session, entry);
      } catch (err) {
        log(role, `job ${session.jobId}: ${err instanceof Error ? err.stack ?? err.message : String(err)}`);
      }
    }
  });
}

export interface Judgement { accept: boolean; reason: string; detail?: unknown }

export interface OrderResult {
  jobId: string;
  provider: string;
  offering: string;
  outcome: 'completed' | 'rejected' | 'expired' | 'timeout' | 'not-funded' | 'submitted';
  reason: string | null;
  deliverable: unknown;
  judgement: Judgement | null;
  budgetUsd: number | null;
  /** A fund-transfer job's pass-through: what the provider asked to be forwarded at funding, and to where */
  fundRequest: { usd: number; to: string } | null;
  t: { created: number; budgetSet: number | null; funded: number | null; submitted: number | null; settled: number | null };
}

interface Order { result: OrderResult; evaluate: ((d: unknown, s: JobSession) => Promise<Judgement>) | null; resolve: (r: OrderResult) => void; maxUsd: number; abandoned: boolean }

export function readSpend(file: string, wallet: string): number {
  try {
    const j = JSON.parse(readFileSync(file, 'utf8')) as Record<string, number>;
    return j[wallet.toLowerCase()] ?? 0;
  } catch {
    return 0;
  }
}

function addSpend(file: string, wallet: string, usd: number): number {
  let j: Record<string, number> = {};
  try { j = JSON.parse(readFileSync(file, 'utf8')) as Record<string, number>; } catch { /* first spend */ }
  const k = wallet.toLowerCase();
  j[k] = Number(((j[k] ?? 0) + usd).toFixed(6));
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(j, null, 1));
  return j[k]!;
}

export class Customer {
  private orders = new Map<string, Order>();
  constructor(
    private agent: AcpAgent,
    private opts: { role: string; wallet: string; capUsd: number; spendFile: string },
  ) {}

  spent(): number {
    return readSpend(this.opts.spendFile, this.opts.wallet);
  }

  /** Room left under the wallet's cap */
  headroom(): number {
    return Number((this.opts.capUsd - this.spent()).toFixed(6));
  }

  /**
   * Open a job and see it through. `maxUsd` caps what may be funded into this
   * job, pass-through included. `evaluate` judges the delivery; with null the
   * order resolves at submission (outcome 'submitted') and the caller judges.
   */
  async order(offering: AcpAgentOffering, provider: string, requirement: Record<string, unknown>, o: { maxUsd: number; evaluate: ((d: unknown, s: JobSession) => Promise<Judgement>) | null; timeoutMs?: number; quoteTimeoutMs?: number; fundTransfer?: boolean }): Promise<OrderResult> {
    if (o.maxUsd > this.headroom()) throw new Error(`${this.opts.role}: $${o.maxUsd} would cross the $${this.opts.capUsd} cap ($${this.spent()} already funded)`);
    await waitForGas(this.opts.wallet as `0x${string}`, { log: (m) => log(this.opts.role, m) });
    const created = Date.now();
    const off = o.fundTransfer ? { ...offering, requiredFunds: true } : offering;
    const jobId = String(await this.agent.createJobFromOffering(chain().id, off, provider, requirement, { evaluatorAddress: this.opts.wallet }));
    log(this.opts.role, `job ${jobId}: opened ${offering.name} with ${provider.slice(0, 10)}…`);
    const result: OrderResult = { jobId, provider, offering: offering.name, outcome: 'timeout', reason: null, deliverable: null, judgement: null, budgetUsd: null, fundRequest: null, t: { created, budgetSet: null, funded: null, submitted: null, settled: null } };
    return new Promise((resolve) => {
      const order: Order = { result, evaluate: o.evaluate, resolve, maxUsd: o.maxUsd, abandoned: false };
      this.orders.set(jobId, order);
      setTimeout(() => resolve(result), o.timeoutMs ?? 20 * 60_000);
      // No quote in time: give the job up, and never fund it if a quote comes later
      if (o.quoteTimeoutMs) setTimeout(() => {
        if (result.t.budgetSet !== null) return;
        order.abandoned = true;
        result.reason = `no quote within ${Math.round(o.quoteTimeoutMs! / 60_000)} min; the job is left unfunded`;
        log(this.opts.role, `job ${jobId}: ${result.reason}`);
        resolve(result);
      }, o.quoteTimeoutMs);
      // The event stream can drop (5 Dec 2026: a specialist quoted job 83166 in 37 s and the
      // stream never delivered it), so while waiting for a quote, read the job itself every 15 s
      const poll = setInterval(async () => {
        if (result.t.budgetSet !== null || order.abandoned) { clearInterval(poll); return; }
        const session = this.agent.getSession(chain().id, jobId);
        const job = session ? await session.fetchJob().catch(() => null) : null;
        if (session && job && job.budget.amount > 0 && result.t.budgetSet === null) {
          clearInterval(poll);
          log(this.opts.role, `job ${jobId}: quote of $${job.budget.amount} read from the job (the event stream did not deliver it)`);
          await this.fundIfWithin(session, order, null).catch((err) => log(this.opts.role, `job ${jobId}: ${err instanceof Error ? err.message : String(err)}`));
        }
      }, 15_000);
      // Entries that arrived before the job id was known are replayed
      const s = this.agent.getSession(chain().id, jobId);
      if (s) for (const e of s.entries) void this.handle(s, e);
    });
  }

  /** A quote arrived (by event, or read from the job): fund it if it is within the caps. */
  private async fundIfWithin(session: JobSession, o: Order, pass: { usd: number; to: string } | null): Promise<void> {
    const r = o.result;
    if (r.t.budgetSet !== null) return;
    r.t.budgetSet = Date.now();
    if (o.abandoned) return;
    const job = await session.fetchJob();
    r.budgetUsd = job.budget.amount;
    r.fundRequest = pass;
    const total = Number((r.budgetUsd + (pass?.usd ?? 0)).toFixed(6));
    if (total > o.maxUsd || total > this.headroom()) {
      r.outcome = 'not-funded';
      r.reason = `quote $${total} is over ${total > o.maxUsd ? `the job's $${o.maxUsd} cap` : `the wallet's remaining $${this.headroom()}`}`;
      log(this.opts.role, `job ${session.jobId}: not funding: ${r.reason}`);
      await session.sendMessage(`Not funded: ${r.reason}.`).catch(() => {});
      o.resolve(r);
      return;
    }
    await session.fund();
    r.t.funded = Date.now();
    const after = addSpend(this.opts.spendFile, this.opts.wallet, total);
    log(this.opts.role, `job ${session.jobId}: funded $${r.budgetUsd}${pass ? ` + $${pass.usd} forwarded to ${pass.to.slice(0, 10)}…` : ''} (wallet total $${after})`);
  }

  /** The entry handler: acts only on jobs this customer opened. */
  handle = async (session: JobSession, entry: JobRoomEntry): Promise<void> => {
    const o = this.orders.get(session.jobId);
    if (!o || !session.roles.includes('client') || entry.kind !== 'system') return;
    const r = o.result;
    const ev = entry.event;
    if (ev.type === 'budget.set' && r.t.budgetSet === null) {
      await this.fundIfWithin(session, o, ev.fundRequest ? { usd: ev.fundRequest.amount, to: ev.fundRequest.recipient } : null);
    } else if (ev.type === 'job.submitted' && r.t.submitted === null) {
      r.t.submitted = Date.now();
      try { r.deliverable = JSON.parse(ev.deliverable); } catch { r.deliverable = ev.deliverable; }
      if (!session.roles.includes('evaluator')) return;
      if (!o.evaluate) { r.outcome = 'submitted'; o.resolve(r); return; }
      let j: Judgement;
      try {
        j = await o.evaluate(r.deliverable, session);
      } catch (err) {
        j = { accept: false, reason: `the delivery could not be checked: ${err instanceof Error ? err.message : String(err)}`.slice(0, 400) };
      }
      r.judgement = j;
      if (j.accept) await session.complete(j.reason.slice(0, 900));
      else await session.reject(j.reason.slice(0, 900));
      log(this.opts.role, `job ${session.jobId}: ${j.accept ? 'accepted' : 'rejected'}: ${j.reason.slice(0, 160)}`);
    } else if (ev.type === 'job.completed' || ev.type === 'job.rejected' || ev.type === 'job.expired') {
      r.t.settled = Date.now();
      r.outcome = ev.type === 'job.completed' ? 'completed' : ev.type === 'job.rejected' ? 'rejected' : 'expired';
      r.reason = ev.type === 'job.expired' ? null : ev.reason;
      o.resolve(r);
    }
  };
}
