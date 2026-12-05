/**
 * The seller side of counterparty monitoring on ACP (use case #56): quote,
 * fulfil once funded, deliver only material changes. Attach it to any seller
 * agent: Truvian's own (truvian.ts, once the `counterpartyMonitoring`
 * offering is registered) or a stand-in wallet for a local run.
 *
 * Native ACP subscriptions: when the subscriber's requirement carries a
 * subscription package id and that package is active between the two
 * wallets, the period's job is budgeted at 0 (the package was paid when it was
 * activated); when it is not active, the job's budget is the period price
 * plus the package price, which activates it. Without a package every period
 * is one paid job.
 */
import { AssetToken, type AcpAgent, type JobRoomEntry, type JobSession } from '@virtuals-protocol/acp-node-v2';
import { log } from './agent.js';
import { fulfil, loadState, monitorRequestOf, MONITOR_OFFERING, saveState, type Buyer, type MonitorDeliverable } from './monitor.js';
import { requirementOf } from './requirement.js';

export function monitorPriceUsd(): number {
  const n = Number(process.env.ACP_MONITOR_PRICE_USD ?? '0.02');
  if (!Number.isFinite(n) || n < 0 || n > 100) throw new Error('ACP_MONITOR_PRICE_USD must be between 0 and 100');
  return n;
}

export interface MonitorSellerHooks {
  /** Called after the deliverable is submitted */
  onDelivered?(jobId: string, d: MonitorDeliverable, ms: { fundedAt: number; submittedAt: number }): void;
  /** Called when the job settles */
  onSettled?(jobId: string, outcome: 'completed' | 'rejected' | 'expired', reason: string | null): void;
}

/** The package id the subscriber's requirement message carries, if any. */
function packageOf(session: JobSession): number | null {
  const m = session.entries.find((e) => e.kind === 'message' && e.contentType === 'requirement');
  return m && m.kind === 'message' && typeof m.packageId === 'number' && m.packageId > 0 ? m.packageId : null;
}

/**
 * Handle monitoring jobs for this agent. Returns true when the entry belonged
 * to a monitoring job (so a combined seller can skip its other handlers).
 */
export function monitorSeller(agent: AcpAgent, opts: { role: string; buyer: Buyer; stateFile: string; hooks?: MonitorSellerHooks }) {
  const done = new Set<string>();
  const once = (k: string) => (done.has(k) ? false : (done.add(k), true));
  const fundedAt = new Map<string, number>();
  return async function handle(session: JobSession, entry: JobRoomEntry): Promise<boolean> {
    if (!session.roles.includes('provider')) return false;
    const req = monitorRequestOf(requirementOf(session));
    if (req === null && session.job?.description !== MONITOR_OFFERING) return false;
    if (entry.kind === 'message' && entry.contentType === 'requirement' && session.status === 'open' && once(`${session.jobId}:budget`)) {
      if (req === null || typeof req === 'string') {
        const why = req ?? 'the requirement must list the counterparties to watch: {"subscriptionId", "period", "watch": [{"entity", "jurisdiction"}]}';
        log(opts.role, `job ${session.jobId}: cannot quote monitoring: ${why}`);
        await session.sendMessage(`Truvian cannot take this job: ${why}.`);
        return true;
      }
      const price = monitorPriceUsd();
      const pkg = packageOf(session);
      if (pkg !== null) {
        const me = await agent.getMe();
        const sub = me.offerings.find((o) => o.name === MONITOR_OFFERING)?.subscriptions?.find((s) => s.packageId === pkg);
        if (!sub) {
          await session.sendMessage(`Truvian has no subscription package ${pkg} on ${MONITOR_OFFERING}.`);
          return true;
        }
        const client = session.job?.clientAddress ?? (await session.fetchJob()).clientAddress;
        const active = await agent.isSubscriptionActive(session.chainId, client, await agent.getAddress(), pkg);
        const amount = active ? 0 : price + sub.price;
        log(opts.role, `job ${session.jobId}: subscription ${req.subscriptionId} period ${req.period}, package ${pkg} ${active ? 'active: budget 0' : `not active: $${amount} activates it`}`);
        await session.setBudgetWithSubscription(AssetToken.usdc(amount, session.chainId), BigInt(sub.duration), BigInt(pkg));
        return true;
      }
      log(opts.role, `job ${session.jobId}: quoting $${price} for period ${req.period} of ${req.subscriptionId} (${req.watch.map((w) => w.company).join(', ')})`);
      await session.setBudget(AssetToken.usdc(price, session.chainId));
      return true;
    }
    if (entry.kind !== 'system') return true;
    const t = entry.event.type;
    if (t === 'job.funded' && session.status === 'funded' && req && typeof req !== 'string' && once(`${session.jobId}:submit`)) {
      fundedAt.set(session.jobId, Date.now());
      const client = session.job?.clientAddress ?? (await session.fetchJob()).clientAddress;
      log(opts.role, `job ${session.jobId}: funded; monitoring ${req.watch.length} counterparty(ies) for ${req.subscriptionId}, period ${req.period}`);
      const state = loadState(opts.stateFile);
      const d = await fulfil(opts.buyer, state, client, session.jobId, req);
      await session.submit(JSON.stringify(d));
      saveState(opts.stateFile, state);
      log(opts.role, `job ${session.jobId}: delivered ${d.materialChanges.length} material change(s)${d.baseline ? ' (baseline)' : ''}; Telegraph $${d.cost.telegraphUsd} for ${d.cost.telegraphAnswers} answer(s)`);
      opts.hooks?.onDelivered?.(session.jobId, d, { fundedAt: fundedAt.get(session.jobId)!, submittedAt: Date.now() });
      return true;
    }
    if ((t === 'job.completed' || t === 'job.rejected' || t === 'job.expired') && once(`${session.jobId}:settled`)) {
      const reason = t === 'job.expired' ? null : entry.event.reason;
      opts.hooks?.onSettled?.(session.jobId, t === 'job.completed' ? 'completed' : t === 'job.rejected' ? 'rejected' : 'expired', reason);
    }
    return true;
  };
}
