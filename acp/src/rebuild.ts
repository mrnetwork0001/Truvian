/**
 * Rebuild the books of monitoring jobs (#56) from the ACP server and the
 * chain alone, for a run that stopped before writing its record (5 Dec 2026:
 * the demo buyer ran out of ETH mid-run). For each job: the job and its
 * deliverable from the ACP API, every transaction from the ACP contract's
 * events in the given block window, the amounts from their receipts.
 *
 *   npx tsx src/rebuild.ts <fromBlock> <toBlock> <jobId> [jobId...]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { ACP_ABI, ACP_CONTRACT_ADDRESSES } from '@virtuals-protocol/acp-node-v2';
import { createPublicClient, decodeEventLog, http } from 'viem';
import { createAgent } from './agent.js';
import { marginOf, summarize, type BookLine, type Outcome } from './books.js';
import { chain, network, settlementNetwork } from './config.js';
import { MONITOR_OFFERING, type MonitorDeliverable } from './monitor.js';
import { settle, type TxStep } from './onchain.js';
import { deliverableOf } from './requirement.js';
import { LABELS } from './recurring.js';

const EVENT_STEP: Record<string, string> = { JobCreated: 'CreateJob', BudgetSet: 'SetBudget', JobFunded: 'Fund', JobSubmitted: 'Submit', JobCompleted: 'Complete', JobRejected: 'Reject', PaymentReleased: 'Complete', EvaluatorFeePaid: 'Complete', Refunded: 'Refund' };

/** The ACP contract's transactions for these jobs, in 500-block windows. */
export async function findTxs(from: bigint, to: bigint, jobIds: string[]): Promise<Map<string, TxStep[]>> {
  const c = createPublicClient({ chain: chain(), transport: http('https://base-rpc.publicnode.com') });
  const address = ACP_CONTRACT_ADDRESSES[chain().id] as `0x${string}`;
  const want = new Set(jobIds);
  const out = new Map<string, TxStep[]>(jobIds.map((j) => [j, []]));
  for (let b = from; b <= to; b += 500n) {
    const e = b + 499n > to ? to : b + 499n;
    const logs = await c.getLogs({ address, fromBlock: b, toBlock: e });
    for (const l of logs) {
      try {
        const ev = decodeEventLog({ abi: ACP_ABI, data: l.data, topics: l.topics });
        const id = String((ev.args as Record<string, unknown>).jobId ?? '');
        if (!want.has(id)) continue;
        const list = out.get(id)!;
        if (!list.some((s) => s.tx === l.transactionHash)) list.push({ step: EVENT_STEP[ev.eventName] ?? ev.eventName, tx: l.transactionHash! });
      } catch { /* another event */ }
    }
  }
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [from, to, ...ids] = process.argv.slice(2);
  if (!from || !to || !ids.length) throw new Error('usage: npx tsx src/rebuild.ts <fromBlock> <toBlock> <jobId> [jobId...]');
  const buyer = await createAgent('BUYER');
  await buyer.start();
  await new Promise((r) => setTimeout(r, 6000)); // hydrate the job rooms: the deliverable is in the room, not on the job
  const txs = await findTxs(BigInt(from), BigInt(to), ids);
  const lines: BookLine[] = [];
  const deliveries: Record<string, unknown> = {};
  for (const id of ids) {
    const job = await buyer.getApi().getJob(chain().id, id);
    if (!job) { console.log(`job ${id}: not found`); continue; }
    let d: MonitorDeliverable | null = null;
    const room = buyer.getSession(chain().id, id);
    d = (room ? deliverableOf(room) : null) as MonitorDeliverable | null;
    deliveries[id] = d;
    const s = await settle(id, txs.get(id) ?? [], { client: job.clientAddress, provider: job.providerAddress });
    const outcome: Outcome = job.jobStatus === 'COMPLETED' ? 'completed' : job.jobStatus === 'REJECTED' ? 'rejected' : job.jobStatus === 'EXPIRED' ? 'expired' : 'timeout';
    const cost = d?.cost ?? { telegraphUsd: 0, telegraphAnswers: 0, modelTokens: 0, modelUsd: 0, model: null, subcontractUsd: 0 };
    const base = {
      useCase: '#56' as const, offering: job.description || MONITOR_OFFERING, jobId: id, customer: job.clientAddress, provider: job.providerAddress,
      labels: { customer: LABELS.BUYER, provider: LABELS.DEMO_PROVIDER }, priceUsd: Number(job.budget ?? 0) > 1000 ? Number(job.budget) / 1e6 : Number(job.budget ?? 0),
      fundedUsd: s.fundedUsd, receivedUsd: s.releasedUsd, acpFeeUsd: s.feeUsd, passThroughUsd: 0, returnedUsd: 0, outcome,
      deliveryMs: null, settleMs: null, ...cost,
    };
    lines.push({
      ...base, marginUsd: marginOf(base), txs: s.txs.map((t) => ({ step: t.step, tx: t.tx, url: t.url })),
      note: `${d ? `${d.subscriptionId} period ${d.period}: ${d.materialChanges.length} material change(s)${d.baseline ? ', baseline' : ''}` : 'no delivery'}; status ${job.jobStatus}; rebuilt from the ACP API and the chain`,
      at: new Date().toISOString(),
    });
    console.log(`job ${id}: ${job.jobStatus} budget ${job.budget} funded ${s.fundedUsd} released ${s.releasedUsd} fee ${s.feeUsd}; ${s.txs.length} txs`);
  }
  const rec = { useCase: '#56 Recurring Intelligence Businesses on ACP', network: network(), settlement: settlementNetwork(), rebuiltAt: new Date().toISOString(), blocks: { from, to }, deliveries, lines, summary: summarize(lines) };
  mkdirSync(new URL('../runs/', import.meta.url), { recursive: true });
  const file = new URL(`../runs/recurring-rebuilt-${new Date().toISOString().replace(/[:.]/g, '-')}.json`, import.meta.url).pathname;
  writeFileSync(file, JSON.stringify(rec, null, 1));
  console.log(JSON.stringify(rec.summary, null, 1), `\nrecord: ${file}`);
  process.exit(0);
}
