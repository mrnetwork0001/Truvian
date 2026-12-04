/**
 * Recurring counterparty monitoring on ACP, end to end (use case #56).
 *
 * The subscriber (Truvian Demo Buyer, our own test customer) holds a few
 * monitoring subscriptions. Every period it opens one ACP job per
 * subscription; the monitoring desk quotes, is funded, buys fresh facts from
 * Telegraph, delivers only what materially changed, and the subscriber checks
 * the delivery (every answer's node signal, every investigation memo's
 * signature) before completing the job, which pays the desk. Every job is
 * booked: price, what the chain says was paid and kept, Telegraph cost,
 * model cost, margin, latency and outcome.
 *
 * The desk runs in this process under ACP_MONITOR_SELLER (default
 * DEMO_PROVIDER, "Truvian Demo Seller"), because Truvian's own agent runs 24/7
 * on the server and two copies of one wallet would both answer its jobs. The
 * desk's code is the same one truvian.ts attaches once the
 * `counterpartyMonitoring` offering is registered on Truvian's agent.
 *
 *   npx tsx src/recurring.ts --cycles=3 --minutes=10
 *
 * Caps: ACP_MONITOR_MAX_PRICE_USD per job (default 0.02), ACP_SPEND_CAP_USD
 * for the subscriber's wallet across runs (default 1.50, kept in
 * state/spend.json). Writes runs/recurring-<time>.json.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import type { AcpAgentOffering, JobSession } from '@virtuals-protocol/acp-node-v2';
import { createAgent, log } from './agent.js';
import { usdcBalance } from './balances.js';
import { marginOf, summarize, type BookLine, type Outcome } from './books.js';
import { network, settlementNetwork, shieldUrl, wallet, type Role } from './config.js';
import { Customer, dispatch, type Judgement, type OrderResult } from './customer.js';
import { MONITOR_OFFERING, type MonitorDeliverable } from './monitor.js';
import { monitorPriceUsd, monitorSeller } from './monitorSeller.js';
import { instrument, settle, type TxBook } from './onchain.js';
import { investigate, intelligence, memoUrl } from './shield.js';

const here = new URL('..', import.meta.url).pathname;
export const STATE_DIR = process.env.ACP_STATE_DIR ?? `${here}state`;
export const SPEND_FILE = `${STATE_DIR}/spend.json`;

export const LABELS: Record<Role, string> = {
  TRUVIAN: 'Truvian (our production agent)',
  BUYER: 'Truvian Demo Buyer (our own test customer)',
  DEMO_PROVIDER: 'Truvian Demo Seller (our own test wallet, standing in for Truvian)',
};

/** The monitoring offering as registered, or as it will be registered (name, price, schema) when the seller has not listed it. */
export const MONITOR_OFFERING_DEF: AcpAgentOffering = {
  name: MONITOR_OFFERING,
  description: 'Recurring counterparty monitoring: each period Truvian buys fresh sanctions and registry facts from Telegraph\'s ranked miners and delivers only what materially changed, with an investigation memo for anything that needs action.',
  deliverable: 'JSON: materialChanges (only what changed), status per counterparty, Telegraph evidence (miner, receipt, signal), cost',
  requirements: {
    type: 'object', required: ['subscriptionId', 'period', 'watch'],
    properties: {
      subscriptionId: { type: 'string', description: 'the subscriber\'s id for this watchlist; deliveries are compared per subscription' },
      period: { type: 'integer', minimum: 1, description: '1 for the first period, then 2, 3, ...' },
      watch: { type: 'array', minItems: 1, maxItems: 3, items: { type: 'object', required: ['entity', 'jurisdiction'], properties: { entity: { type: 'string' }, jurisdiction: { type: 'string' }, role: { type: 'string', enum: ['supplier', 'customer', 'counterparty', 'competitor'] } } } },
    },
  },
  slaMinutes: 15,
  priceType: 'fixed',
  priceValue: 0.02,
  requiredFunds: false,
  isHidden: false,
  isPrivate: false,
};

export const SUBSCRIPTIONS = [
  { subscriptionId: 'demo-buyer:exchange-risk', watch: [{ entity: 'Garantex Europe OU', jurisdiction: 'Estonia', role: 'counterparty' }] },
  { subscriptionId: 'demo-buyer:venue-kraken', watch: [{ entity: 'Payward, Inc.', jurisdiction: 'United States', role: 'counterparty' }] },
  { subscriptionId: 'demo-buyer:treasury-partners', watch: [{ entity: 'Circle Internet Financial, LLC', jurisdiction: 'United States', role: 'supplier' }, { entity: 'Garantex Europe OU', jurisdiction: 'Estonia', role: 'counterparty' }] },
];

async function signalExists(url: string): Promise<boolean> {
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000) }).catch(() => null);
  return res?.ok === true;
}

async function memoSigned(id: string): Promise<boolean> {
  const stored = (await (await fetch(memoUrl(id), { signal: AbortSignal.timeout(20_000) })).json()) as { memo?: unknown; signature?: string };
  if (!stored.memo) return false;
  const v = (await (await fetch(`${shieldUrl()}/api/memo/verify`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ memo: stored.memo, signature: stored.signature }) })).json()) as { signedByThisShield?: boolean };
  return v.signedByThisShield === true;
}

/** The subscriber's check of one period's delivery. */
export async function judgeMonitoring(d: unknown, want: { subscriptionId: string; period: number; companies: string[] }): Promise<Judgement> {
  const m = d as Partial<MonitorDeliverable>;
  if (!m || m.product !== MONITOR_OFFERING) return { accept: false, reason: 'not a monitoring delivery' };
  if (m.subscriptionId !== want.subscriptionId || m.period !== want.period) return { accept: false, reason: `delivered for ${m.subscriptionId} period ${m.period}, not ${want.subscriptionId} period ${want.period}` };
  const missing = want.companies.filter((c) => !m.status?.some((s) => s.company === c));
  if (missing.length) return { accept: false, reason: `no status for ${missing.join(', ')}` };
  const bought = (m.evidence ?? []).filter((e) => e.boughtByThisJob && e.signal);
  const bad: string[] = [];
  for (const e of bought) if (!(await signalExists(e.signal!))) bad.push(`${e.company} ${e.fact}`);
  if (bad.length) return { accept: false, reason: `the Telegraph node has no signal for: ${bad.join(', ')}` };
  for (const c of m.materialChanges ?? []) {
    if (c.investigation && !(await memoSigned(c.investigation.memoId))) return { accept: false, reason: `investigation memo ${c.investigation.memoId} is not signed by Truvian` };
  }
  const answered = (m.evidence ?? []).filter((e) => !e.error).length;
  return { accept: true, reason: `Period ${want.period}: ${m.materialChanges?.length ?? 0} material change(s); ${bought.length} answer(s) bought this period, each with a node signal; ${answered}/${m.evidence?.length ?? 0} facts answered${m.materialChanges?.some((c) => c.investigation) ? '; investigation memo signature checked' : ''}.` };
}

async function main() {
  const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
  const cycles = Number(arg('cycles', '3'));
  const fromPeriod = Number(arg('from', '1')); // resume a schedule: the desk keeps each subscription's last delivery in its state file
  const minutes = Number(arg('minutes', '10'));
  const sellerRole = (process.env.ACP_MONITOR_SELLER ?? 'DEMO_PROVIDER') as Role;
  const capUsd = Number(process.env.ACP_SPEND_CAP_USD ?? '1.50');
  const maxPrice = Number(process.env.ACP_MONITOR_MAX_PRICE_USD ?? '0.02');
  if (sellerRole === 'TRUVIAN') throw new Error('Truvian\'s own wallet is served by the agent on the server; run this against it by registering the offering there, not here');
  if (monitorPriceUsd() > maxPrice) throw new Error(`ACP_MONITOR_PRICE_USD $${monitorPriceUsd()} is over the subscriber's $${maxPrice} cap`);

  const buyerW = wallet('BUYER'), sellerW = wallet(sellerRole);
  const before = { buyer: await usdcBalance(buyerW.walletAddress), seller: await usdcBalance(sellerW.walletAddress) };
  log('run', `subscriber ${buyerW.walletAddress} has $${before.buyer} USDC; desk ${sellerW.walletAddress} has $${before.seller}`);

  const txs: TxBook = new Map();
  const deliveries = new Map<string, { d: MonitorDeliverable; fundedAt: number; submittedAt: number }>();
  const seller = await createAgent(sellerRole);
  instrument(seller, txs);
  const desk = monitorSeller(seller, {
    role: 'desk', stateFile: `${STATE_DIR}/monitor-${sellerRole}.json`,
    buyer: { ask: (intent, params, question) => intelligence({ intent, params, question }), investigate: (brief, subject) => investigate({ brief, subject }), memoUrl },
    hooks: { onDelivered: (jobId, d, ms) => deliveries.set(jobId, { d, ...ms }) },
  });
  dispatch(seller, [desk], 'desk');
  await seller.start(() => log('desk', `monitoring desk listening as ${LABELS[sellerRole]}`));

  const buyer = await createAgent('BUYER');
  instrument(buyer, txs);
  const customer = new Customer(buyer, { role: 'subscriber', wallet: buyerW.walletAddress, capUsd, spendFile: SPEND_FILE });
  dispatch(buyer, [customer.handle], 'subscriber');
  await buyer.start(() => log('subscriber', 'connected'));

  // The registered offering if the desk has one, else the definition above
  const listed = (await buyer.getAgentByWalletAddress(sellerW.walletAddress))?.offerings.find((o) => o.name === MONITOR_OFFERING);
  const offering = listed ?? MONITOR_OFFERING_DEF;
  log('run', listed ? 'the desk lists counterpartyMonitoring' : 'the desk does not list counterpartyMonitoring yet: jobs are opened from its definition (the job description still names it)');

  const results: Array<{ period: number; subscriptionId: string; r: OrderResult }> = [];
  const startedAt = new Date().toISOString();
  for (let period = fromPeriod; period < fromPeriod + cycles; period++) {
    log('run', `period ${period} (${period - fromPeriod + 1} of ${cycles} in this run)`);
    for (const sub of SUBSCRIPTIONS) {
      if (customer.headroom() < maxPrice) { log('run', `stopping: the subscriber's cap of $${capUsd} is reached`); break; }
      const req = { subscriptionId: sub.subscriptionId, period, watch: sub.watch };
      let r: OrderResult;
      try {
        r = await customer.order(offering, sellerW.walletAddress, req, {
          maxUsd: maxPrice, timeoutMs: 15 * 60_000,
          evaluate: (d) => judgeMonitoring(d, { subscriptionId: sub.subscriptionId, period, companies: sub.watch.map((w) => w.entity) }),
        });
      } catch (err) {
        log('run', `${sub.subscriptionId} period ${period}: ${err instanceof Error ? err.message : String(err)}`);
        continue;
      }
      results.push({ period, subscriptionId: sub.subscriptionId, r });
      log('run', `${sub.subscriptionId} period ${period}: job ${r.jobId} ${r.outcome}`);
    }
    if (period < fromPeriod + cycles - 1) await new Promise((res) => setTimeout(res, minutes * 60_000));
  }

  const lines: BookLine[] = [];
  for (const { period, subscriptionId, r } of results) {
    const del = deliveries.get(r.jobId);
    const s = await settle(r.jobId, txs.get(r.jobId) ?? [], { client: buyerW.walletAddress, provider: sellerW.walletAddress });
    const cost = del?.d.cost ?? { telegraphUsd: 0, telegraphAnswers: 0, modelTokens: 0, modelUsd: 0, model: null, subcontractUsd: 0 };
    const outcome: Outcome = r.outcome === 'not-funded' ? 'failed' : r.outcome === 'submitted' ? 'timeout' : r.outcome;
    const base = {
      useCase: '#56' as const, offering: MONITOR_OFFERING, jobId: r.jobId, customer: buyerW.walletAddress, provider: sellerW.walletAddress,
      labels: { customer: LABELS.BUYER, provider: LABELS[sellerRole] }, priceUsd: r.budgetUsd ?? 0,
      fundedUsd: s.fundedUsd, receivedUsd: s.releasedUsd, acpFeeUsd: s.feeUsd, passThroughUsd: 0, returnedUsd: 0, outcome,
      deliveryMs: r.t.submitted ? r.t.submitted - r.t.created : null, settleMs: r.t.settled ? r.t.settled - r.t.created : null,
      ...cost,
    };
    lines.push({
      ...base, marginUsd: marginOf(base),
      txs: s.txs.map((t) => ({ step: t.step, tx: t.tx, url: t.url })),
      note: `${subscriptionId} period ${period}: ${del ? `${del.d.materialChanges.length} material change(s)${del.d.baseline ? ', baseline' : ''}` : 'no delivery'}${r.judgement ? `; subscriber: ${r.judgement.reason}` : ''}${r.reason && !r.judgement ? `; ${r.reason}` : ''}`,
      at: new Date(r.t.created).toISOString(),
    });
  }
  const after = { buyer: await usdcBalance(buyerW.walletAddress), seller: await usdcBalance(sellerW.walletAddress) };
  await buyer.stop();
  await seller.stop();

  const summary = summarize(lines);
  const record = {
    useCase: '#56 Recurring Intelligence Businesses on ACP', network: network(), settlement: settlementNetwork(), startedAt, finishedAt: new Date().toISOString(),
    cadence: { cycles, fromPeriod, minutesBetween: minutes, shareMinutes: Number(process.env.ACP_MONITOR_SHARE_MINUTES ?? 30) },
    customer: { address: buyerW.walletAddress, label: LABELS.BUYER }, desk: { address: sellerW.walletAddress, label: LABELS[sellerRole] },
    offering: { name: offering.name, listedOnRegistry: !!listed, priceUsd: monitorPriceUsd() },
    subscriptions: SUBSCRIPTIONS, balances: { before, after },
    deliveries: Object.fromEntries([...deliveries.entries()].map(([k, v]) => [k, v.d])),
    lines, summary,
  };
  mkdirSync(`${here}runs`, { recursive: true });
  const file = `${here}runs/recurring-${startedAt.replace(/[:.]/g, '-')}.json`;
  writeFileSync(file, JSON.stringify(record, null, 1));
  for (const l of lines) console.log(`job ${l.jobId} ${l.outcome.padEnd(9)} price $${l.priceUsd} received ${l.receivedUsd ?? '?'} fee ${l.acpFeeUsd ?? '?'} telegraph $${l.telegraphUsd} model $${l.modelUsd ?? '?'} margin $${l.marginUsd} ${l.deliveryMs ?? '?'} ms  ${l.note.slice(0, 90)}`);
  console.log(JSON.stringify(summary, null, 1));
  console.log(`record: ${file}`);
  process.exit(0);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.stack ?? err.message : err);
    process.exit(1);
  });
}
