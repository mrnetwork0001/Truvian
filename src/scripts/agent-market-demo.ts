/**
 * Ethereum agent intelligence marketplace (Ethereum use case #50): an example
 * agent flow, end to end, with nothing sent.
 *
 *   npx tsx src/scripts/agent-market-demo.ts                 # reads, quotes, 2 escrow asks (<= $0.05)
 *   AGENT_MARKET_SAMPLE=10 npx tsx src/scripts/agent-market-demo.ts
 *
 *  1. Reads the official ERC-8004 identity registries on Ethereum and Ethereum
 *     Sepolia (read only): identity, highest agent id, the latest agents and
 *     their registration files.
 *  2. Maps each agent's stated capabilities to live Telegraph intents.
 *  3. Example agent flow: for the intents one real registered agent's
 *     description maps to, gets Truvian's x402 price (the real 402 challenge
 *     from https://truvian.xyz/monad/v1/ask), checks it against a spending
 *     policy, and STOPS: no payment is signed (a payment would spend from a
 *     wallet). The same answers are bought through Truvian's Telegraph escrow
 *     (the gateway's own upstream), with receipts.
 *  4. Verifies the gateway's latest paid x402 receipts independently: the
 *     USDC transfer on Monad testnet and the answer's signal at the node.
 *  5. Prepares Truvian's ERC-8004 registration (file + calldata), dry-run by
 *     eth_call on Sepolia; NOT sent.
 *
 * Output: agent-market/runs/<time>/{run.json (signed), run.md}
 */
import 'dotenv/config';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { signAnyMemo } from '../shield/memo.js';
import { BLOCKED_INTENTS } from '../shield/telegraph.js';
import { createBuyer } from '../treasury/buyer.js';
import { mapCapabilities, type CatalogIntent } from '../agentMarket/capabilities.js';
import { checkQuote, createAgentMarketClient } from '../agentMarket/client.js';
import { ERC8004_REGISTRIES, ERC8004_SOURCE, IDENTITY_ABI, onNet, readAgent, registryInfo, type AgentRecord } from '../agentMarket/registry.js';
import { dataUri, prepareRegisterTx, truvianRegistrationFile } from '../agentMarket/registration.js';

const sample = Number(process.env.AGENT_MARKET_SAMPLE ?? 12);
const budget = Number(process.env.AGENT_MARKET_BUDGET_USD ?? 0.05);
const startedAt = new Date().toISOString();
const dir = resolve(process.env.AGENT_MARKET_DIR ?? 'agent-market/runs', startedAt.replace(/[:.]/g, '-'));
mkdirSync(dir, { recursive: true });
const log = (s: string) => console.error(s);

/** Params for intents the example agent can ask about (each matches the intent's request.params). */
const EXAMPLE_PARAMS: Record<string, Record<string, string>> = {
  CRYPTO_PRICE_USD: { symbol: 'ETH' },
  GAS_PRICE_GENERAL: { chain: 'ethereum' },
  NEWS_SEARCH_GENERAL: { query: 'ERC-8004 trustless agents Ethereum' },
  TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL: { token: 'USDC 0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48 on Ethereum' },
  WEB_SEARCH_GENERAL: { query: 'ERC-8004 identity registry' },
};

// 1. The live intent catalogue
const catalog = ((await (await fetch('https://devnode.telegraphprotocol.com/engine/v1/intents')).json()) as { intents: CatalogIntent[] }).intents;
log(`agent-market: ${catalog.length} intents in the catalogue`);

// 2. Registries and their latest agents
const registries = [];
const agents: Array<AgentRecord & { map: ReturnType<typeof mapCapabilities> }> = [];
for (const net of ['ethereum', 'sepolia'] as const) {
  const info = await registryInfo(net);
  registries.push(info);
  log(`  ${net}: ${info.name} ${info.symbol} v${info.version}, highest agent id ${info.highestAgentId} at block ${info.block}`);
  const ids = Array.from({ length: Math.min(sample, info.highestAgentId) }, (_, i) => info.highestAgentId - i);
  for (let i = 0; i < ids.length; i += 4) {
    const batch = await Promise.all(ids.slice(i, i + 4).map((id) => readAgent(net, id)));
    for (const a of batch) agents.push({ ...a, map: mapCapabilities(a.file, catalog, BLOCKED_INTENTS) });
  }
}
const withFile = agents.filter((a) => a.file);
const byIntent = new Map<string, number>();
for (const a of agents) for (const i of a.map.intents) byIntent.set(i, (byIntent.get(i) ?? 0) + 1);
log(`agent-market: ${agents.length} agents read, ${withFile.length} registration files parsed, ${agents.filter((a) => a.map.intents.length).length} map to an intent`);

// 3. The example agent flow
const market = createAgentMarketClient();
const offer = await market.offer();
// The agent whose stated capabilities map to the most intents the flow can ask (mainnet first on a tie)
const askable = (a: (typeof agents)[number]) => a.map.intents.filter((i) => EXAMPLE_PARAMS[i]).length;
const example = [...agents].filter((a) => askable(a) > 0).sort((x, y) => askable(y) - askable(x) || (x.net === 'ethereum' ? -1 : 1))[0] ?? null;
const exampleIntents = example ? example.map.intents.filter((i) => EXAMPLE_PARAMS[i]).slice(0, 2) : ['GAS_PRICE_GENERAL', 'CRYPTO_PRICE_USD'];
const policy = { maxUsd: 0.05, network: offer.network, asset: offer.asset.address, payTo: offer.payTo, payer: null, chainId: Number(offer.network.split(':')[1]) };
const buyer = createBuyer({ budgetUsd: budget, maxInFlight: 1, log });
const flow = [];
for (const intent of exampleIntents) {
  const params = EXAMPLE_PARAMS[intent]!;
  const quote = await market.quote(intent, params);
  const check = checkQuote(quote, policy);
  const bought = await buyer.ask(`example-${intent}`, `${intent} for the example agent`, intent, params);
  flow.push({ intent, params, quote: { status: quote.status, resource: quote.resource, description: quote.description, accepts: quote.accepts }, check, x402: 'DRY RUN: quote checked, nothing signed or paid', escrowPurchase: bought });
  log(`  ${intent}: 402 ${quote.status === 402 ? 'received' : `missing (${quote.status})`}, $${check.priceUsd}, would pay: ${check.pay}; escrow answer ${bought.ok ? `miner ${bought.minerId}` : `failed: ${bought.error}`}`);
}

// 4. Receipts of real paid x402 asks, verified independently
const ledger = await market.ledger(3);
const receipts = [];
for (const e of ledger) receipts.push({ entry: e, check: await market.verifyReceipt(e, offer.payTo) });
log(`agent-market: ${receipts.filter((r) => r.check.verified).length}/${receipts.length} gateway receipts verified on Monad and at the node`);

// 5. Truvian's registration, prepared and dry-run, NOT sent
const advertised = [...byIntent.keys()].sort();
const file = truvianRegistrationFile(advertised.length ? advertised : exampleIntents);
const uri = dataUri(file);
const tx = prepareRegisterTx(ERC8004_REGISTRIES.sepolia.identity as `0x${string}`, ERC8004_REGISTRIES.sepolia.chainId, uri);
const placeholder = '0x000000000000000000000000000000000000dEaD' as const;
const dryRun = await onNet('sepolia', async (c) => {
  const res = await c.call({ account: placeholder, to: tx.to, data: tx.data as `0x${string}` });
  return { returnedAgentId: res.data ? BigInt(res.data).toString() : null, gas: (await c.estimateGas({ account: placeholder, to: tx.to, data: tx.data as `0x${string}` })).toString() };
}).then((r) => ({ ...r.value, from: placeholder, source: r.source, error: null }), (err: Error) => ({ returnedAgentId: null, gas: null, from: placeholder, source: null, error: err.message.split('\n')[0]!.slice(0, 160) }));
void IDENTITY_ABI;
log(`agent-market: register() dry-run on Sepolia: would be agent ${dryRun.returnedAgentId}, gas ${dryRun.gas} (NOT sent)`);

const run = {
  version: 'truvian-agent-market/1' as const,
  useCase: 'Ethereum #50 Agent Intelligence Marketplace',
  startedAt, finishedAt: new Date().toISOString(),
  honesty: 'Registry reads, registration files, the 402 quotes, the escrow answers and the receipt checks are real and made on this run. The "example agent" is a real registered agent whose description chose the intents; it did not take part and Truvian bought the answers. No x402 payment was signed, no identity registered, no transaction sent.',
  registries: { source: ERC8004_SOURCE, deployments: ERC8004_REGISTRIES, read: registries },
  agents: agents.map((a) => ({ net: a.net, agentId: a.agentId, owner: a.owner, agentWallet: a.agentWallet, uriScheme: a.uriScheme, name: a.file?.name ?? null, x402Support: a.file?.x402Support ?? null, services: a.map.services, intents: a.map.intents, matches: a.map.matches, fileError: a.fileError })),
  intentDemand: Object.fromEntries([...byIntent.entries()].sort((x, y) => y[1] - x[1])),
  exampleAgent: example ? { net: example.net, agentId: example.agentId, name: example.file?.name ?? null, intents: example.map.intents } : null,
  offer, flow, receipts,
  registration: { file, agentURIBytes: uri.length, tx, dryRun, approvalNeeded: 'The user must approve and send this from a wallet of their choosing (not the Telegraph payer 0xcd0a…3c02).' },
  cost: { telegraphUsd: buyer.spentUsd(), asks: buyer.bought.length, answered: buyer.bought.filter((b) => b.ok).length, x402PaidUsd: 0 },
};
const signed = await signAnyMemo(run);
writeFileSync(join(dir, 'run.json'), JSON.stringify({ run, ...signed }, null, 2));
const md = [
  `# Agent intelligence marketplace, ${startedAt}`, '', `> ${run.honesty}`, '',
  `Signed by \`${signed.signer ?? 'unsigned'}\`, sha256 \`${signed.sha256}\`. Telegraph escrow: ${run.cost.asks} asks, $${run.cost.telegraphUsd}. x402 paid: $0 (dry run).`, '',
  '## ERC-8004 identity registries (read only)', '', `Addresses from ${ERC8004_SOURCE}.`, '',
  '| Network | Registry | name / symbol / version | Highest agent id | Block |', '|---|---|---|---|---|',
  ...registries.map((r) => `| ${r.net} | \`${r.address}\` | ${r.name} / ${r.symbol} / ${r.version} | ${r.highestAgentId} | ${r.block} |`),
  '', `## The latest ${sample} agents per network, mapped to Telegraph intents`, '',
  '| Network | Agent | Name | URI | x402 | Services | Telegraph intents |', '|---|---|---|---|---|---|---|',
  ...agents.map((a) => `| ${a.net} | ${a.agentId} | ${(a.file?.name ?? '-').slice(0, 40).replace(/\|/g, '/')} | ${a.uriScheme ?? '-'}${a.fileError ? ` (${a.fileError.slice(0, 40)})` : ''} | ${a.file?.x402Support ?? '-'} | ${a.map.services.join(', ').slice(0, 40)} | ${a.map.intents.join(', ') || '-'} |`),
  '', '## Example agent flow', '', example ? `Agent ${example.agentId} on ${example.net} ("${example.file?.name ?? ''}") maps to ${example.map.intents.join(', ')}; the flow asks ${exampleIntents.join(' and ')}.` : 'No agent mapped to an example intent; the flow uses gas and price.', '',
  '| Intent | 402 quote | Price | Would pay | Why not / signed? | Escrow answer (miner, receipt, signal, cost) |', '|---|---|---|---|---|---|',
  ...flow.map((f) => `| ${f.intent} | ${f.quote.status} ${f.quote.accepts[0]?.network ?? ''} | $${f.check.priceUsd} | ${f.check.pay} | ${f.check.reasons.join('; ') || 'within policy'}; nothing signed | ${f.escrowPurchase.ok ? `miner ${f.escrowPurchase.minerId}, \`${(f.escrowPurchase.receipt ?? '').slice(0, 18)}…\`, [signal](${f.escrowPurchase.signal}), $${f.escrowPurchase.costUsd}` : `failed: ${f.escrowPurchase.error}`} |`),
  '', '## Gateway receipts verified independently', '',
  '| Intent | Monad tx | USDC transfer on chain | Signal at the node | Verified |', '|---|---|---|---|---|',
  ...receipts.map((r) => `| ${r.entry.intent} | [${r.entry.transaction.slice(0, 12)}…](${r.check.explorer}) | ${r.check.onChain.transfer ? `${r.check.onChain.transfer.value} from ${r.check.onChain.transfer.from.slice(0, 8)}… to ${r.check.onChain.transfer.to.slice(0, 8)}…` : r.check.onChain.error ?? 'none'} | ${r.check.signal.intent ?? r.check.signal.error ?? '-'} (subnet ${r.check.signal.minerSubnet ?? '-'}) | ${r.check.verified} |`),
  '', '## Truvian ERC-8004 registration: PREPARED, NOT SENT', '',
  `To \`${tx.to}\` on chain ${tx.chainId}, \`${tx.function}\`, calldata ${tx.data.length / 2 - 1} bytes. eth_call from \`${placeholder}\`: would mint agent ${dryRun.returnedAgentId ?? 'n/a'}, gas ${dryRun.gas ?? 'n/a'}${dryRun.error ? ` (error: ${dryRun.error})` : ''}. ${run.registration.approvalNeeded}`,
];
writeFileSync(join(dir, 'run.md'), md.join('\n') + '\n');
log(`agent-market: done -> ${dir}`);
