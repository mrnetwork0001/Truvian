/**
 * The intelligence supply chain on ACP, end to end (use case #55).
 *
 * The customer (Truvian Demo Buyer, our own test customer) orders a full
 * counterparty investigation from the orchestrator. The orchestrator finds
 * specialists from other builders on the Virtuals ACP registry, hires them on
 * ACP with real USDC, checks their deliveries against Telegraph and the chain
 * before paying, adds Truvian's own Telegraph-sourced diligence, and delivers
 * one investigation. The customer checks the memos' signatures and completes
 * the job. Every job (the customer's and each specialist's) is read back from
 * the chain and booked.
 *
 * The orchestrator runs in this process under ACP_ORCHESTRATOR (default
 * DEMO_PROVIDER, "Truvian Demo Seller"), for the same reason as recurring.ts:
 * Truvian's own wallet is answered by the agent on the server.
 *
 *   npx tsx src/supplyChainRun.ts [--pass-through]
 *
 * --pass-through  the customer's job is a fund-transfer job: the specialists'
 *                 prices are forwarded to the orchestrator at funding and the
 *                 unspent part returned at submission (ACP's FundTransferHook).
 *                 Without it the orchestrator fronts the specialists' fees from
 *                 its own wallet and charges them in the job's budget.
 *
 * When no specialist quotes in time, nothing is faked: the gap is filled from
 * Telegraph and the chain and the deliverable says so.
 *
 * Caps: ACP_SUBCONTRACT_CAP_USD per specialist job (0.25),
 * ACP_SUBCONTRACT_TOTAL_CAP_USD across all specialist jobs for the
 * orchestrator's wallet (1.00), ACP_SPEND_CAP_USD for the customer (1.50).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import type { AcpAgentOffering } from '@virtuals-protocol/acp-node-v2';
import { createAgent, log } from './agent.js';
import { usdcBalance } from './balances.js';
import { marginOf, r6, summarize, type BookLine, type Outcome } from './books.js';
import { network, settlementNetwork, shieldUrl, wallet, type Role } from './config.js';
import { Customer, dispatch, type Judgement, type OrderResult } from './customer.js';
import { instrument, settle, type Settlement, type TxBook } from './onchain.js';
import { LABELS, SPEND_FILE } from './recurring.js';
import { memoUrl } from './shield.js';
import { INVESTIGATION_OFFERING, investigationRequestOf, orchestrator, SUPPLY_POLICY, type InvestigationDeliverable } from './supplyChain.js';

export const INVESTIGATION_OFFERING_DEF: AcpAgentOffering = {
  name: INVESTIGATION_OFFERING,
  description: 'Full counterparty investigation: Truvian buys sanctions and registry facts from Telegraph\'s ranked miners, hires specialist agents on ACP for the company\'s web footprint and its wallet\'s sanctions and security risk, checks every specialist finding against Telegraph or the chain before paying for it, and delivers one recommendation with every source and cost.',
  deliverable: 'JSON: recommendation and rule, Truvian\'s signed diligence memo, each specialist\'s job, checks and payment, gaps filled, cost',
  requirements: {
    type: 'object', required: ['entity', 'jurisdiction'],
    properties: {
      service: { type: 'string', description: 'counterpartyInvestigation' },
      entity: { type: 'string', description: 'the counterparty\'s legal name' },
      jurisdiction: { type: 'string', description: 'where it is registered: country or ISO code' },
      domain: { type: 'string', description: 'its web domain, e.g. example.com' },
      wallets: { type: 'array', maxItems: 1, items: { type: 'object', required: ['chain', 'address'], properties: { chain: { type: 'string', enum: ['base', 'ethereum'] }, address: { type: 'string' }, token: { type: 'string' } } } },
    },
  },
  slaMinutes: 60,
  priceType: 'fixed',
  priceValue: 0.05,
  requiredFunds: false,
  isHidden: false,
  isPrivate: false,
};

/** The subject: a real exchange, with the hot wallet the customer says it will pay from (an EOA with ~2M transactions, read 4 Dec 2026). */
export const SUBJECT = {
  service: INVESTIGATION_OFFERING,
  entity: 'Coinbase, Inc.', jurisdiction: 'US-DE', domain: 'coinbase.com',
  wallets: [{ chain: 'ethereum', address: '0x71660c4005BA85c37ccec55d0C4493E66Fe775d3', token: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48' }],
};

async function signed(id: string): Promise<boolean> {
  if (!id) return false;
  const stored = (await (await fetch(memoUrl(id), { signal: AbortSignal.timeout(20_000) })).json()) as { memo?: unknown; signature?: string };
  if (!stored.memo) return false;
  const v = (await (await fetch(`${shieldUrl()}/api/memo/verify`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ memo: stored.memo, signature: stored.signature }) })).json()) as { signedByThisShield?: boolean };
  return v.signedByThisShield === true;
}

/** The customer's check: Truvian's diligence memo and every verifier memo are signed, and every specialist named a job. */
export async function judgeInvestigation(d: unknown): Promise<Judgement> {
  const x = d as Partial<InvestigationDeliverable>;
  if (!x || x.product !== INVESTIGATION_OFFERING || !x.recommendation) return { accept: false, reason: 'not an investigation delivery' };
  if (!(await signed(x.truvian?.memoId ?? ''))) return { accept: false, reason: 'Truvian\'s diligence memo is missing or not signed' };
  for (const s of x.specialists ?? []) if (s.verifyMemo && !(await signed(s.verifyMemo))) return { accept: false, reason: `verifier memo ${s.verifyMemo} is not signed` };
  const paid = (x.specialists ?? []).filter((s) => s.paid);
  return { accept: true, reason: `${x.recommendation}: ${x.rule}. Diligence memo ${x.truvian!.memoId} signed; ${paid.length} specialist(s) paid after checks, ${(x.gapsFilled ?? []).length} gap(s) filled from Telegraph or the chain.` };
}

async function main() {
  const passThrough = process.argv.includes('--pass-through');
  const orchRole = (process.env.ACP_ORCHESTRATOR ?? 'DEMO_PROVIDER') as Role;
  if (orchRole === 'TRUVIAN') throw new Error('Truvian\'s own wallet is answered by the agent on the server');
  const buyerW = wallet('BUYER'), orchW = wallet(orchRole);
  const own = new Set(['TRUVIAN', 'BUYER', 'DEMO_PROVIDER'].map((r) => process.env[`ACP_${r}_WALLET_ADDRESS`]?.trim().toLowerCase()).filter((a): a is string => !!a));
  const before = { customer: await usdcBalance(buyerW.walletAddress), orchestrator: await usdcBalance(orchW.walletAddress) };
  log('run', `customer has $${before.customer} USDC; orchestrator has $${before.orchestrator}`);

  const txs: TxBook = new Map();
  const orch = await createAgent(orchRole);
  instrument(orch, txs);
  const hirer = new Customer(orch, { role: 'orchestrator-buying', wallet: orchW.walletAddress, capUsd: SUPPLY_POLICY.totalCapUsd, spendFile: SPEND_FILE });
  let planned: unknown = null;
  let delivered: { d: InvestigationDeliverable; hires: OrderResult[]; fundedAt: number; submittedAt: number } | null = null;
  const desk = orchestrator(orch, {
    role: 'orchestrator', wallet: orchW.walletAddress, hirer, ownAgents: own, silentFile: SPEND_FILE.replace(/spend.json$/, 'silent-agents.json'),
    hooks: { onPlanned: (_j, p) => { planned = p; }, onDelivered: (_j, d, hires, t) => { delivered = { d, hires, ...t }; } },
  });
  dispatch(orch, [desk, hirer.handle], 'orchestrator');
  await orch.start(() => log('orchestrator', `listening as ${LABELS[orchRole]}`));

  if (process.argv.includes('--direct')) {
    // The requirement is handed to the orchestrator directly, not through a customer job on ACP; the
    // specialists are still found on the registry, hired, checked and paid on ACP with real USDC.
    const startedAt = new Date().toISOString();
    const req = investigationRequestOf(SUBJECT);
    if (typeof req === 'string') throw new Error(req);
    const p = await desk.plan(req, false);
    if (process.argv.includes('--plan-only')) { // nothing is bought: the plan only
      console.log(JSON.stringify(p.hires.map((h) => ({ agent: h.candidate.agent.name, offering: h.candidate.offering.name, priceUsd: h.candidate.offering.priceUsd, online: h.candidate.agent.lastActiveAt, skills: h.subtasks.map((t) => t.skill), requirement: h.requirement })), null, 1));
      process.exit(0);
    }
    const { d, orders } = await desk.run(p, `direct run ${startedAt}`);
    await new Promise((res) => setTimeout(res, 15_000));
    const subs: Array<{ hire: OrderResult; settlement: Settlement }> = [];
    for (const h of orders) subs.push({ hire: h, settlement: await settle(h.jobId, txs.get(h.jobId) ?? [], { client: orchW.walletAddress, provider: h.provider }) });
    const after = { customer: await usdcBalance(buyerW.walletAddress), orchestrator: await usdcBalance(orchW.walletAddress) };
    await orch.stop();
    const record = {
      useCase: '#55 Autonomous Commercial Intelligence Supply Chains', network: network(), settlement: settlementNetwork(), startedAt, finishedAt: new Date().toISOString(),
      mode: 'direct: the requirement was handed to the orchestrator, not sold through a customer job on ACP (the demo buyer had no ETH left for gas); every specialist job is a real ACP job paid in USDC on Base',
      orchestrator: { address: orchW.walletAddress, label: LABELS[orchRole] }, subject: SUBJECT,
      plan: { candidates: p.candidates, hires: p.hires.map((h) => ({ agent: h.candidate.agent.name, wallet: h.candidate.agent.walletAddress, offering: h.candidate.offering.name, priceUsd: h.candidate.offering.priceUsd, successRate: h.candidate.stats.successRate ?? null, skills: h.subtasks.map((t) => t.skill), alternates: h.alternates.map((a) => `${a.agent.name}/${a.offering.name} $${a.offering.priceUsd}`) })) },
      deliverable: d,
      specialistJobs: subs.map((s) => ({ jobId: s.hire.jobId, provider: s.hire.provider, offering: s.hire.offering, outcome: s.hire.outcome, budgetUsd: s.hire.budgetUsd, judgement: s.hire.judgement, reason: s.hire.reason, deliveryMs: s.hire.t.submitted ? s.hire.t.submitted - s.hire.t.created : null, settlement: s.settlement, delivery: s.hire.deliverable })),
      balances: { before, after },
    };
    mkdirSync(new URL('../runs/', import.meta.url), { recursive: true });
    const file = new URL(`../runs/supply-chain-direct-${startedAt.replace(/[:.]/g, '-')}.json`, import.meta.url).pathname;
    writeFileSync(file, JSON.stringify(record, null, 1));
    console.log(JSON.stringify({ recommendation: d.recommendation, cost: d.cost, specialists: record.specialistJobs.map((s) => ({ job: s.jobId, offering: s.offering, outcome: s.outcome, funded: s.settlement.fundedUsd, paid: s.settlement.releasedUsd })) }, null, 1));
    console.log(`record: ${file}`);
    process.exit(0);
  }

  const buyer = await createAgent('BUYER');
  instrument(buyer, txs);
  const customer = new Customer(buyer, { role: 'customer', wallet: buyerW.walletAddress, capUsd: Number(process.env.ACP_SPEND_CAP_USD ?? '1.50'), spendFile: SPEND_FILE });
  dispatch(buyer, [customer.handle], 'customer');
  await buyer.start(() => log('customer', 'connected'));

  const listed = (await buyer.getAgentByWalletAddress(orchW.walletAddress))?.offerings.find((o) => o.name === INVESTIGATION_OFFERING);
  const startedAt = new Date().toISOString();
  const r = await customer.order(listed ?? INVESTIGATION_OFFERING_DEF, orchW.walletAddress, SUBJECT, {
    maxUsd: Number(process.env.ACP_INVESTIGATION_MAX_USD ?? '0.40'), timeoutMs: 75 * 60_000, quoteTimeoutMs: 10 * 60_000,
    fundTransfer: passThrough, evaluate: judgeInvestigation,
  });
  log('run', `investigation job ${r.jobId}: ${r.outcome}${r.reason ? ` (${r.reason.slice(0, 160)})` : ''}`);
  // let the orchestrator's last transactions land
  await new Promise((res) => setTimeout(res, 15_000));

  const d = (delivered as { d: InvestigationDeliverable; hires: OrderResult[]; fundedAt: number; submittedAt: number } | null);
  const main = await settle(r.jobId, txs.get(r.jobId) ?? [], { client: buyerW.walletAddress, provider: orchW.walletAddress });
  const subs: Array<{ hire: OrderResult; settlement: Settlement }> = [];
  for (const h of d?.hires ?? []) subs.push({ hire: h, settlement: await settle(h.jobId, txs.get(h.jobId) ?? [], { client: orchW.walletAddress, provider: h.provider }) });

  const cost = d?.d.cost ?? { telegraphUsd: 0, telegraphAnswers: 0, modelTokens: 0, modelUsd: 0, model: null, subcontractUsd: 0, feeUsd: 0, specialistBudgetUsd: 0, returnedUsd: 0 };
  // Specialist spend from the chain where it could be read
  const paidOnChain = subs.reduce((t, s) => t + (s.settlement.fundedUsd !== null && s.settlement.releasedUsd !== null ? s.settlement.fundedUsd : 0), 0);
  const subcontractUsd = paidOnChain > 0 ? r6(paidOnChain) : cost.subcontractUsd;
  const forwarded = main.transfers.filter((t) => t.from === buyerW.walletAddress.toLowerCase() && t.to === orchW.walletAddress.toLowerCase()).reduce((a, t) => a + t.usd, 0);
  const returned = main.transfers.filter((t) => t.from === orchW.walletAddress.toLowerCase() && t.to === buyerW.walletAddress.toLowerCase()).reduce((a, t) => a + t.usd, 0);
  const outcome: Outcome = r.outcome === 'not-funded' ? 'failed' : r.outcome === 'submitted' ? 'timeout' : r.outcome;
  const base = {
    useCase: '#55' as const, offering: INVESTIGATION_OFFERING, jobId: r.jobId, customer: buyerW.walletAddress, provider: orchW.walletAddress,
    labels: { customer: LABELS.BUYER, provider: LABELS[orchRole] }, priceUsd: r.budgetUsd ?? 0,
    fundedUsd: main.fundedUsd, receivedUsd: main.releasedUsd, acpFeeUsd: main.feeUsd,
    passThroughUsd: r6(forwarded), returnedUsd: r6(returned), outcome,
    deliveryMs: r.t.submitted ? r.t.submitted - r.t.created : null, settleMs: r.t.settled ? r.t.settled - r.t.created : null,
    telegraphUsd: cost.telegraphUsd, telegraphAnswers: cost.telegraphAnswers, modelTokens: cost.modelTokens, modelUsd: cost.modelUsd, model: cost.model, subcontractUsd,
  };
  const line: BookLine = {
    ...base, marginUsd: marginOf(base),
    txs: main.txs.map((t) => ({ step: t.step, tx: t.tx, url: t.url })),
    note: `${d ? `${d.d.recommendation}; ${d.d.specialists.filter((s) => s.paid).length} specialist(s) paid` : 'no delivery'}${r.judgement ? `; customer: ${r.judgement.reason}` : ''}`,
    at: new Date(r.t.created).toISOString(),
  };
  const after = { customer: await usdcBalance(buyerW.walletAddress), orchestrator: await usdcBalance(orchW.walletAddress) };
  await buyer.stop();
  await orch.stop();

  const record = {
    useCase: '#55 Autonomous Commercial Intelligence Supply Chains', network: network(), settlement: settlementNetwork(), startedAt, finishedAt: new Date().toISOString(),
    customer: { address: buyerW.walletAddress, label: LABELS.BUYER }, orchestrator: { address: orchW.walletAddress, label: LABELS[orchRole] },
    mode: passThrough ? 'pass-through (fund-transfer job)' : 'orchestrator fronts specialist fees',
    offering: { name: INVESTIGATION_OFFERING, listedOnRegistry: !!listed }, subject: SUBJECT, plan: planned,
    deliverable: d?.d ?? null,
    specialistJobs: subs.map((s) => ({ jobId: s.hire.jobId, provider: s.hire.provider, offering: s.hire.offering, outcome: s.hire.outcome, budgetUsd: s.hire.budgetUsd, judgement: s.hire.judgement, deliveryMs: s.hire.t.submitted ? s.hire.t.submitted - s.hire.t.created : null, settlement: s.settlement, delivery: s.hire.deliverable })),
    customerJob: { result: { ...r, deliverable: undefined }, settlement: main },
    lines: [line], summary: summarize([line]), balances: { before, after },
  };
  mkdirSync(new URL('../runs/', import.meta.url), { recursive: true });
  const file = new URL(`../runs/supply-chain-${startedAt.replace(/[:.]/g, '-')}.json`, import.meta.url).pathname;
  writeFileSync(file, JSON.stringify(record, null, 1));
  console.log(JSON.stringify({ job: r.jobId, outcome, line, specialists: record.specialistJobs.map((s) => ({ job: s.jobId, offering: s.offering, outcome: s.outcome, paid: s.settlement.releasedUsd })) }, null, 1));
  console.log(`record: ${file}`);
  process.exit(0);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.stack ?? err.message : err);
    process.exit(1);
  });
}
