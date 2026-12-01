/**
 * Cross-chain commercial settlement intelligence (Ethereum use case #54).
 *
 *   npx tsx src/scripts/settlement-intel.ts           # buys from Telegraph (budget $0.25)
 *
 * 1. Settlement alternatives: what one USDC transfer costs on Ethereum, Base,
 *    OP Mainnet and Arbitrum right now, and how far finality runs behind the
 *    tip on each (chain reads), with Telegraph's GAS_PRICE answers compared.
 * 2. Existing public settlement records: real USDC transactions checked
 *    against EXAMPLE agreements (payee, amount, deadline, chain), each decided
 *    delivered / not delivered / needs investigation from receipts read on
 *    archive endpoints, with Telegraph's ONCHAIN_TX_LOOKUP answer compared
 *    (and CROSS_CHAIN_STATE_VERIFY for the CCTP transfer).
 *
 * Output: settlement/runs/<time>/report.json (signed) and report.md.
 */
import 'dotenv/config';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { signAnyMemo } from '../shield/memo.js';
import { escrowLedger } from '../shield/telegraph.js';
import { createBuyer, num, type Bought } from '../treasury/buyer.js';
import { txUrl, type EvmChain } from '../treasury/rpc.js';
import { readEthUsd, SETTLE_CHAINS, settlementCosts, USDC } from '../settlementIntel/cost.js';
import { newestEthereumTransfer, readCctp, readTxEvidence } from '../settlementIntel/evidence.js';
import { AGREEMENTS, checkTxAnswer, decide, decideCrossChain, fmtUsdc, type Decision, type SettlementAgreement } from '../settlementIntel/records.js';

const budget = Number(process.env.SETTLEMENT_BUDGET_USD ?? 0.25);
const startedAt = new Date().toISOString();
const dir = resolve(process.env.SETTLEMENT_DIR ?? 'settlement/runs', startedAt.replace(/[:.]/g, '-'));
mkdirSync(dir, { recursive: true });
const log = (s: string) => console.error(s);
const buyer = createBuyer({ budgetUsd: budget, maxInFlight: 2, log });
const escrowBefore = await escrowLedger();

// 1. Alternatives
const ethUsd = await readEthUsd();
const priceAsk = buyer.ask('price-ETH', 'ETH price in USD', 'CRYPTO_PRICE_USD', { symbol: 'ETH' });
const costs = await settlementCosts(buyer, SETTLE_CHAINS, ethUsd.value);
const ethPrice = await priceAsk;

// 2. Records: the fixed ones plus the newest Ethereum transfer (picked now, so it cannot be final yet)
const agreements: SettlementAgreement[] = [...AGREEMENTS];
const newest = await newestEthereumTransfer();
if (newest) agreements.splice(5, 0, {
  id: 'S-6', label: 'EXAMPLE agreement on a real Ethereum transfer picked from the newest block at run time', chain: 'ethereum', txHash: newest.hash,
  payee: newest.to, minUsdc: fmtUsdc(newest.raw), why: 'paid as agreed, but seconds ago: not final yet',
});
else log('  S-6: no USDC transfer() in the newest Ethereum block; skipped this run');

const records: Array<{ agreement: SettlementAgreement; evidence: unknown; telegraph: Bought; crossChainTelegraph: Bought | null; check: unknown; decision: Decision; explorer: string }> = [];
for (const a of agreements) {
  const ev = await readTxEvidence(a.chain as EvmChain, a.txHash);
  const tg = await buyer.ask(`tx-${a.id}`, `Status of ${a.txHash} on ${a.chain}`, 'ONCHAIN_TX_LOOKUP_GENERAL', { tx_hash: a.txHash, chain: a.chain });
  const check = checkTxAnswer(ev, tg.ok ? tg.fields : null);
  let decision: Decision;
  let crossChainTelegraph: Bought | null = null;
  let evidence: unknown = { ...ev, receipt: undefined };
  if (a.crossChain) {
    const cctp = await readCctp(a.chain as EvmChain, a.crossChain.destChain as EvmChain, a.txHash, ev.receipt);
    crossChainTelegraph = await buyer.ask(`xchain-${a.id}`, `Cross-chain state of ${a.txHash}`, 'CROSS_CHAIN_STATE_VERIFY_GENERAL', { reference: a.txHash, chains: `${a.chain},${a.crossChain.destChain}` });
    const said = crossChainTelegraph.ok ? crossChainTelegraph.fields?.consistent : undefined;
    const saidBool = said === true || said === 'true' ? true : said === false || said === 'false' ? false : null;
    const xc = { consistent: saidBool === null || cctp.destinationUsed === null ? null : saidBool === cctp.destinationUsed, note: saidBool === null ? 'no usable cross-chain answer' : `the miner says the transfer ${saidBool ? 'completed' : 'did not complete'} on the destination; the chain says ${cctp.destinationUsed === null ? 'unknown' : cctp.destinationUsed ? 'minted' : 'not minted'}` };
    decision = decideCrossChain(a, ev, cctp, xc);
    if (check.consistent === false) decision.reasons.push(check.note);
    evidence = { source: evidence, cctp };
  } else decision = decide(a, ev, check);
  log(`  ${a.id} ${a.chain} ${a.txHash.slice(0, 12)}: ${decision.verdict.toUpperCase()} - ${decision.reasons[0]}`);
  records.push({ agreement: a, evidence, telegraph: tg, crossChainTelegraph, check, decision, explorer: txUrl(a.chain as EvmChain, a.txHash) });
}

const escrowAfter = await escrowLedger();
const report = {
  version: 'truvian-settlement-intel/1' as const,
  useCase: 'Ethereum #54 Cross-Chain Commercial Settlement',
  startedAt, finishedAt: new Date().toISOString(),
  honesty: 'Every transaction is a real public USDC transaction and every reading is from this run. The agreements (payee, amount, deadline, chain) are EXAMPLES written around those transactions to show each outcome; no party to them is a Truvian customer.',
  ethUsd, telegraphEthPrice: { answered: num(ethPrice.fields, 'price_usd'), miner: ethPrice.minerId, signal: ethPrice.signal },
  alternatives: costs.map((c) => ({ ...c, usdcExplorer: `${txUrl(c.chain, '').replace(/\/tx\/$/, '')}/token/${USDC[c.chain]}` })),
  records, telegraph: buyer.bought,
  cost: { telegraphUsd: buyer.spentUsd(), asks: buyer.bought.length, answered: buyer.bought.filter((b) => b.ok).length, budgetUsd: budget, escrowSpentBefore: escrowBefore?.spentUsd ?? null, escrowSpentAfter: escrowAfter?.spentUsd ?? null },
};
const signed = await signAnyMemo(report);
writeFileSync(join(dir, 'report.json'), JSON.stringify({ report, ...signed }, (_, v) => (typeof v === 'bigint' ? v.toString() : v), 2));

const fmt = (n: number | null, d = 2) => (n === null ? 'n/a' : n.toLocaleString('en-US', { maximumFractionDigits: d }));
const tgl = (b: Bought | null) => (b ? (b.ok ? `[miner ${b.minerId}](${b.signal ?? ''})` : `failed: ${(b.error ?? '').slice(0, 70).replace(/\|/g, '/')}`) : '-');
const md = [
  `# Settlement intelligence, ${startedAt}`, '', `> ${report.honesty}`, '',
  `Signed: \`${signed.signer ?? 'unsigned'}\`, sha256 \`${signed.sha256}\`. Telegraph: ${report.cost.asks} asks, ${report.cost.answered} answered, $${report.cost.telegraphUsd}. ETH/USD Chainlink ${fmt(ethUsd.value)}; Telegraph ${fmt(report.telegraphEthPrice.answered)} (${tgl(ethPrice)}).`, '',
  '## Settling one USDC transfer: alternatives now', '', `Gas is eth_estimateGas of a 1 USDC transfer() from Aave's aUSDC to \`${costs[0]?.estimatedTo ?? 'n/a'}\`, an address made for this run that holds no USDC (the dearer, new-holder case). Cost = gas x gas price + the OP-stack L1 data fee bound, at Chainlink ETH/USD.`, '',
  '| Chain | USDC contract | Gas | Gas price (chain) | Telegraph gas price | L1 data fee bound | Cost per transfer | Finality behind tip |', '|---|---|---|---|---|---|---|---|',
  ...costs.map((c) => `| ${c.chain} | \`${c.usdc}\` | ${c.gasUnits ?? 'n/a'} | ${fmt(c.gasPriceGwei, 6)} gwei | ${fmt(c.telegraph.answered, 6)} (${c.telegraph.status}, ${tgl(buyer.bought.find((b) => b.key === c.telegraph.key) ?? null)}) | ${c.l1FeeWei === '0' ? '-' : `${c.l1FeeWei} wei`} | $${fmt(c.costUsd, 5)} | ${c.finalityLagSec === null ? 'n/a' : `${Math.round(c.finalityLagSec / 60)} min (finalized ${c.finalized?.number}, tip ${c.latest?.number})`} |`),
  '', '## Settlement records', '',
  '| Id | Agreement (example) | Transaction | Verdict | Why | Telegraph |', '|---|---|---|---|---|---|',
  ...records.map((r) => `| ${r.agreement.id} | ${r.agreement.why}: ${r.agreement.minUsdc} USDC to \`${r.agreement.payee.slice(0, 10)}…\` on ${r.agreement.chain}${r.agreement.crossChain ? ` -> ${r.agreement.crossChain.destChain}` : ''} | [${r.agreement.txHash.slice(0, 12)}…](${r.explorer}) | **${r.decision.verdict.replace('_', ' ')}** | ${r.decision.reasons.join('; ').replace(/\|/g, '/')} | ONCHAIN_TX_LOOKUP ${tgl(r.telegraph)}: ${(r.check as { note: string }).note}${r.crossChainTelegraph ? `; CROSS_CHAIN_STATE_VERIFY ${tgl(r.crossChainTelegraph)}` : ''} |`),
  '', '## Every Telegraph answer bought', '',
  '| Key | Intent | Params | Miner | Receipt | Cost | Result |', '|---|---|---|---|---|---|---|',
  ...buyer.bought.map((b) => `| ${b.key} | ${b.intent} | \`${JSON.stringify(b.params)}\` | ${b.minerId ?? '-'} ${b.minerName ?? ''} | ${b.receipt ? `\`${b.receipt.slice(0, 18)}…\`` : '-'} | ${b.costUsd ?? '-'} | ${b.ok ? `\`${JSON.stringify(b.fields).slice(0, 160).replace(/\|/g, '/')}\`` : `failed: ${(b.error ?? '').slice(0, 100).replace(/\|/g, '/')}`} |`),
];
writeFileSync(join(dir, 'report.md'), md.join('\n') + '\n');
log(`settlement: ${records.map((r) => `${r.agreement.id}=${r.decision.verdict}`).join(', ')}; Telegraph $${report.cost.telegraphUsd} (${report.cost.answered}/${report.cost.asks}) -> ${dir}`);
