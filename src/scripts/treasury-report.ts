/**
 * Institutional stablecoin treasury report (Ethereum use case #51).
 *
 *   npx tsx src/scripts/treasury-report.ts            # buys from Telegraph (budget $0.45)
 *   TREASURY_BUDGET_USD=0.3 npx tsx src/scripts/treasury-report.ts
 *
 * For USDC, USDT, DAI, USDS and PYUSD on Ethereum and Base:
 *  1. Buys from Telegraph's ranked miners: supply per chain, price, Aave v3
 *     supply yield, DEX pool liquidity, reserve attestation, recent news and
 *     gas price (one routed ask per fact, at most two in flight).
 *  2. Reads the same facts from the chain (totalSupply, Chainlink, Aave
 *     getReserveData, pool balances) plus what only the chain has: Aave's
 *     withdrawable liquidity, Sky's LitePSM USDC and fees, the sUSDS rate,
 *     Base's withdrawal delay, and the cost of a USDC transfer.
 *  3. Accepts a Telegraph answer only if it agrees with the chain; a
 *     disagreeing or missing answer is flagged as uncertain information.
 *  4. Re-fetches the issuers' disclosure pages quoted in src/treasury/assets.ts.
 *  5. Applies the facts to three EXAMPLE institutional portfolios and flags
 *     material risks (act / watch / uncertain / info).
 *
 * Output: treasury/runs/<time>/report.json (signed like every memo) and report.md.
 */
import 'dotenv/config';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { signAnyMemo } from '../shield/memo.js';
import { escrowLedger } from '../shield/telegraph.js';
import { DISCLOSURES, DISCLOSURES_READ_ON, EXAMPLE_PORTFOLIOS, EXIT_POOLS, STABLECOINS, type Symbol } from '../treasury/assets.js';
import { agreement, createBuyer, num, type Bought } from '../treasury/buyer.js';
import { readAave, readBaseWithdrawalDelay, readChainlink, readPool, readPsm, readSavingsRate, readSupply, recheckPage } from '../treasury/read.js';
import { assessPortfolio, informationFlags, newsHits, repeatedAnswers, yieldAnswerPct, type CoinFacts, type MarketFacts, type PoolFact } from '../treasury/rules.js';
import { readEthUsd, settlementCosts } from '../settlementIntel/cost.js';
import { addressUrl } from '../treasury/rpc.js';

const budget = Number(process.env.TREASURY_BUDGET_USD ?? 0.45);
const startedAt = new Date().toISOString();
const today = startedAt.slice(0, 10);
const dir = resolve(process.env.TREASURY_DIR ?? 'treasury/runs', startedAt.replace(/[:.]/g, '-'));
mkdirSync(dir, { recursive: true });
const log = (s: string) => console.error(s);
const buyer = createBuyer({ budgetUsd: budget, maxInFlight: 2, log });
const escrowBefore = await escrowLedger();
log(`treasury: budget $${budget}, escrow spent before $${escrowBefore?.spentUsd ?? '?'}`);

const label = (ch: string) => (ch === 'ethereum' ? 'Ethereum' : 'Base');

// 1. Telegraph asks (queued; the buyer keeps two in flight)
const asks: Array<Promise<Bought>> = [];
const bought = new Map<string, Promise<Bought>>();
const ask = (key: string, lbl: string, intent: string, params: Record<string, unknown>, q?: string) => {
  const p = buyer.ask(key, lbl, intent, params, q);
  bought.set(key, p);
  asks.push(p);
  return p;
};
for (const s of STABLECOINS) {
  ask(`price-${s.symbol}`, `${s.symbol} price in USD`, 'CRYPTO_PRICE_USD', { symbol: s.symbol });
  for (const d of s.deployments) ask(`supply-${s.symbol}-${d.chain}`, `${s.symbol} total supply on ${label(d.chain)}`, 'TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL', { token: `${s.symbol} ${d.address} on ${label(d.chain)}` });
  for (const ch of s.yieldAsks) ask(`yield-${s.symbol}-${ch}`, `Aave v3 ${s.symbol} supply APY on ${label(ch)}`, 'CRYPTO_YIELD_RATE_GENERAL', { project: 'aave-v3', symbol: s.symbol, chain: label(ch) });
  if (s.reserveAsk) ask(`reserve-${s.symbol}`, `${s.symbol} attested reserve`, 'ASSET_RESERVE_ATTESTATION_GENERAL', { asset: s.symbol });
  ask(`news-${s.symbol}`, `Recent news: ${s.news}`, 'NEWS_SEARCH_GENERAL', { query: s.news });
}
for (const p of EXIT_POOLS) ask(`pool-${p.key}`, `${p.label} liquidity`, 'LIQUIDITY_DEPTH_VERIFY_GENERAL', { pool: p.address, chain: 'ethereum' });

// 2. Chain reads (free), in parallel with the asks
const ethUsdP = readEthUsd();
const usdcEth = STABLECOINS[0]!.deployments[0]!.address;
const usdsEth = STABLECOINS.find((s) => s.symbol === 'USDS')!.deployments[0]!.address;
const [prices, supplies, aaves, pools, psm, ssr, portal, pages] = await Promise.all([
  Promise.all(STABLECOINS.map(readChainlink)),
  Promise.all(STABLECOINS.map((s) => Promise.all(s.deployments.map((d) => readSupply(s, d))))),
  Promise.all(STABLECOINS.map((s) => Promise.all(s.aave.map((ch) => readAave(s, ch))))),
  Promise.all(EXIT_POOLS.map((p) => readPool(p, STABLECOINS))),
  readPsm(usdcEth),
  readSavingsRate(usdsEth),
  readBaseWithdrawalDelay(),
  Promise.all(DISCLOSURES.map((d) => recheckPage(d.url, d.marker))),
]);
const ethUsd = await ethUsdP;
const costs = await settlementCosts(buyer, ['ethereum', 'base'], ethUsd.value);
const answers = new Map<string, Bought>();
for (const b of await Promise.all(asks)) answers.set(b.key, b);
log(`treasury: ${answers.size} Telegraph answers (${[...answers.values()].filter((b) => b.ok).length} with fields), spent $${buyer.spentUsd()}`);

// 3. Facts, each Telegraph answer checked against the chain
const priceOf = new Map<Symbol, number>();
const coins: Partial<Record<Symbol, CoinFacts>> = {};
for (const [i, s] of STABLECOINS.entries()) {
  const cl = prices[i]!;
  const pa = answers.get(`price-${s.symbol}`)!;
  const pAgree = agreement(num(pa.fields, 'price_usd'), cl.value, 0.5);
  const used = cl.value;
  if (used !== null) priceOf.set(s.symbol, used);
  const reserveB = answers.get(`reserve-${s.symbol}`);
  const reserveRaw = reserveB ? num(reserveB.fields, 'attested_reserve') : null;
  const newsB = answers.get(`news-${s.symbol}`)!;
  const newsText = newsB.ok ? String(newsB.fields?.answer ?? newsB.fields?.brief ?? '').trim() || null : null;
  coins[s.symbol] = {
    symbol: s.symbol,
    price: { key: `price-${s.symbol}`, chainlink: cl.value, chainlinkAt: cl.updatedAt, telegraph: pAgree, used },
    supply: s.deployments.map((d, j) => {
      const r = supplies[i]![j]!;
      const b = answers.get(`supply-${s.symbol}-${d.chain}`)!;
      return { key: `supply-${s.symbol}-${d.chain}`, chain: d.chain, chainWhole: r.whole, telegraph: agreement(num(b.fields, 'total_supply'), r.whole, 0.5), issuance: r.issuance, issuanceEvidence: r.issuanceEvidence };
    }),
    aave: s.aave.map((ch, j) => {
      const r = aaves[i]![j]!;
      const b = answers.get(`yield-${s.symbol}-${ch}`);
      return { key: `yield-${s.symbol}-${ch}`, chain: ch, chainApyPct: r.apyPct, availableUsd: r.availableUsdUnits !== null && used !== null ? r.availableUsdUnits * used : r.availableUsdUnits, telegraph: agreement(b ? yieldAnswerPct(num(b.fields, 'supply_apy')) : null, r.apyPct, 15, 0.5) };
    }),
    reserve: s.reserveAsk ? { key: `reserve-${s.symbol}`, answeredRaw: reserveRaw, source: reserveB?.fields?.source ? String(reserveB.fields.source).slice(0, 160) : null, error: reserveB?.error ?? null } : null,
    news: { key: `news-${s.symbol}`, text: newsText, hits: newsHits(newsText) },
    disclosures: DISCLOSURES.map((d, k) => ({ d, k })).filter(({ d }) => d.symbol === s.symbol).map(({ d, k }) => ({ ...d, live: { status: pages[k]!.status, markerFound: pages[k]!.markerFound, error: pages[k]!.error } })),
  };
}
const poolFacts: PoolFact[] = pools.map((p) => {
  const perCoinUsd: Partial<Record<Symbol, number>> = {};
  let total: number | null = p.error ? null : 0;
  for (const [sym, bal] of Object.entries(p.balances) as Array<[Symbol, number]>) {
    const px = priceOf.get(sym) ?? null;
    if (px === null) { total = null; continue; }
    perCoinUsd[sym] = bal * px;
    if (total !== null) total += bal * px;
  }
  const b = answers.get(`pool-${p.pool.key}`)!;
  return { key: `pool-${p.pool.key}`, label: p.pool.label, chainUsd: total, perCoinUsd, telegraph: agreement(num(b.fields, 'liquidity_usd'), total, 10) };
});
const market: MarketFacts = {
  asOf: startedAt, coins, pools: poolFacts,
  psm: { pocketUsdc: psm.pocketUsdc, tinPct: psm.tinPct, toutPct: psm.toutPct },
  baseWithdrawalDelaySec: portal.proofMaturitySec,
  settlement: costs.map((c) => ({ chain: c.chain, usdPerTransfer: c.costUsd })),
};

// 4. Flags
const coinFlags = Object.values(coins).flatMap((c) => informationFlags(c!, today));
for (const p of poolFacts) {
  if (p.telegraph.status === 'disagrees') coinFlags.push({ severity: 'uncertain', topic: 'information', subject: p.label, text: `${p.label}: the Telegraph liquidity answer (${p.telegraph.answered}) differs from the pool's balances (${Math.round(p.chainUsd ?? 0)}) by ${p.telegraph.deviationPct}%; rejected, the chain figure is used.`, evidence: [p.key] });
  if (p.telegraph.status === 'unanswered') coinFlags.push({ severity: 'uncertain', topic: 'information', subject: p.label, text: `${p.label}: no usable Telegraph liquidity answer; the chain figure is used alone.`, evidence: [p.key] });
}
for (const c of costs) if (c.telegraph.status === 'disagrees' || c.telegraph.status === 'unanswered') coinFlags.push({ severity: 'uncertain', topic: 'information', subject: `gas on ${c.chain}`, text: `Gas on ${c.chain}: Telegraph ${c.telegraph.status === 'unanswered' ? 'gave no usable answer' : `answered ${c.telegraph.answered} gwei against ${c.gasPriceGwei} gwei read from the chain`}; the chain figure is used.`, evidence: [c.telegraph.key] });
coinFlags.push(...repeatedAnswers(STABLECOINS.flatMap((s) => s.deployments.map((d) => {
  const b = answers.get(`supply-${s.symbol}-${d.chain}`)!;
  return { key: b.key, subject: `${s.symbol} on ${label(d.chain)}`, minerId: b.minerId, answered: num(b.fields, 'total_supply') };
}))));
const portfolios = EXAMPLE_PORTFOLIOS.map((p) => {
  // Issuer-level information follows the issuer: Sky's DAI and USDS share news, collateral and the PSM.
  const held = new Set<Symbol>(p.holdings.flatMap((h) => (h.symbol === 'DAI' || h.symbol === 'USDS' ? ['DAI', 'USDS'] as Symbol[] : [h.symbol])));
  const a = assessPortfolio(p, market);
  return { ...p, ...a, informationFlags: coinFlags.filter((f) => held.has(f.subject as Symbol)) };
});

const escrowAfter = await escrowLedger();
const report = {
  version: 'truvian-treasury/1' as const,
  useCase: 'Ethereum #51 Institutional Stablecoin Treasury',
  startedAt, finishedAt: new Date().toISOString(),
  honesty: 'Stablecoins, contracts, chain reads, Telegraph answers and issuer pages are real and read on this run. The three portfolios are EXAMPLES, not a client\'s holdings. Disclosure quotes were read from the issuers\' pages on ' + DISCLOSURES_READ_ON + ' and re-fetched on this run (status and marker recorded).',
  ethUsd, market,
  chain: {
    prices: STABLECOINS.map((s, i) => ({ symbol: s.symbol, feed: s.chainlinkUsd, ...prices[i]! })),
    supplies: STABLECOINS.flatMap((s, i) => s.deployments.map((d, j) => ({ symbol: s.symbol, chain: d.chain, address: d.address, explorer: addressUrl(d.chain, d.address), ...supplies[i]![j]! }))),
    aave: STABLECOINS.flatMap((s, i) => s.aave.map((ch, j) => ({ symbol: s.symbol, chain: ch, ...aaves[i]![j]! }))),
    pools: pools.map((p) => ({ key: p.pool.key, address: p.pool.address, balances: p.balances, source: p.source, error: p.error })),
    psm, sUsdsSavingsRate: ssr, basePortal: portal,
  },
  settlementCosts: costs,
  disclosures: DISCLOSURES.map((d, k) => ({ ...d, readOn: DISCLOSURES_READ_ON, recheck: pages[k]! })),
  telegraph: [...answers.values(), ...buyer.bought.filter((b) => b.key.startsWith('gas-'))],
  coinFlags, portfolios,
  cost: {
    telegraphUsd: buyer.spentUsd(), asks: buyer.bought.length, answered: buyer.bought.filter((b) => b.ok).length, budgetUsd: budget,
    escrowSpentBefore: escrowBefore?.spentUsd ?? null, escrowSpentAfter: escrowAfter?.spentUsd ?? null, escrowAccount: escrowAfter?.url ?? null,
  },
};
const signed = await signAnyMemo(report);
writeFileSync(join(dir, 'report.json'), JSON.stringify({ report, ...signed }, null, 2));

// Markdown for people
const fmt = (n: number | null, d = 2) => (n === null ? 'n/a' : n.toLocaleString('en-US', { maximumFractionDigits: d }));
const tg = (k: string) => { const b = answers.get(k) ?? buyer.bought.find((x) => x.key === k); return b ? (b.ok ? `[miner ${b.minerId}](${b.signal ?? ''})` : `failed: ${(b.error ?? '').slice(0, 60)}`) : 'not asked'; };
const md: string[] = [
  `# Stablecoin treasury report, ${startedAt}`, '',
  `> ${report.honesty}`, '',
  `Signed: \`${signed.signer ?? 'unsigned'}\`, sha256 \`${signed.sha256}\`. Telegraph: ${report.cost.asks} asks, ${report.cost.answered} answered, $${report.cost.telegraphUsd}. ETH/USD (Chainlink) ${fmt(ethUsd.value)}.`, '',
  '## Facts per stablecoin', '',
  '| Coin | Price (Chainlink) | Telegraph price | Supply Ethereum (chain) | Telegraph | Supply Base (chain) | Telegraph | Base issuance |',
  '|---|---|---|---|---|---|---|---|',
  ...STABLECOINS.map((s) => {
    const c = coins[s.symbol]!;
    const se = c.supply.find((x) => x.chain === 'ethereum');
    const sb = c.supply.find((x) => x.chain === 'base');
    return `| ${s.symbol} | ${fmt(c.price.chainlink, 5)} | ${fmt(c.price.telegraph.answered, 5)} (${c.price.telegraph.status}, ${tg(c.price.key)}) | ${fmt(se?.chainWhole ?? null, 0)} | ${se ? `${fmt(se.telegraph.answered, 0)} (${se.telegraph.status}, ${tg(se.key)})` : '-'} | ${fmt(sb?.chainWhole ?? null, 0)} | ${sb ? `${fmt(sb.telegraph.answered, 0)} (${sb.telegraph.status}, ${tg(sb.key)})` : '-'} | ${sb ? `${sb.issuance}: ${sb.issuanceEvidence}` : 'not on Base'} |`;
  }),
  '', '## Yield and withdrawable liquidity (Aave v3)', '',
  '| Reserve | APY read from Aave | Telegraph APY | Available to withdraw now |', '|---|---|---|---|',
  ...Object.values(coins).flatMap((c) => c!.aave.map((a) => `| ${c!.symbol} on ${a.chain} | ${fmt(a.chainApyPct)}% | ${fmt(a.telegraph.answered)}% (${a.telegraph.status}, ${tg(a.key)}) | $${fmt(a.availableUsd, 0)} |`)),
  `| USDS savings rate (sUSDS ssr) | ${fmt(ssr.apyPct)}% | not asked | - |`,
  '', '## Exit liquidity and redemption routes', '',
  '| Pool / route | Measured on chain | Telegraph |', '|---|---|---|',
  ...poolFacts.map((p) => `| ${p.label} | $${fmt(p.chainUsd, 0)} | ${fmt(p.telegraph.answered, 0)} (${p.telegraph.status}, ${tg(p.key)}) |`),
  `| Sky LitePSM (DAI/USDS to USDC) | $${fmt(psm.pocketUsdc, 0)} USDC, fee in ${fmt(psm.tinPct)}% / out ${fmt(psm.toutPct)}% | not asked |`,
  `| Base withdrawal to Ethereum | proof maturity ${portal.proofMaturitySec ?? 'n/a'} s, dispute game finality ${portal.gameFinalitySec ?? 'n/a'} s (OptimismPortal) | not asked |`,
  '', '## Settlement cost (one USDC transfer, to a fresh address that holds no USDC)', '',
  '| Chain | Gas | Gas price (chain) | Telegraph gas price | L1 fee bound | Cost |', '|---|---|---|---|---|---|',
  ...costs.map((c) => `| ${c.chain} | ${c.gasUnits ?? 'n/a'} | ${fmt(c.gasPriceGwei, 6)} gwei | ${fmt(c.telegraph.answered, 6)} (${c.telegraph.status}, ${tg(c.telegraph.key)}) | ${c.l1FeeWei ?? 'n/a'} wei | $${fmt(c.costUsd, 5)} |`),
  '', '## Issuer disclosures', '',
  '| Coin | Topic | Quote | As of | Page (re-fetched this run) |', '|---|---|---|---|---|',
  ...report.disclosures.map((d) => `| ${d.symbol} | ${d.topic} | ${d.quote} | ${d.asOf ?? 'no date on page'} | [${new URL(d.url).host}${new URL(d.url).pathname}](${d.url}): HTTP ${d.recheck.status ?? 'failed'}, marker ${d.recheck.markerFound === null ? 'n/a' : d.recheck.markerFound ? 'found' : 'not in raw HTML'} |`),
  '', '## Recent news (Telegraph NEWS_SEARCH)', '',
  ...Object.values(coins).map((c) => `- **${c!.symbol}** (${tg(c!.news!.key)}): ${c!.news!.text ? c!.news!.text.slice(0, 400).replace(/\n+/g, ' ') : 'no usable answer'}${c!.news!.hits.length ? ` **Flagged words:** ${c!.news!.hits.join(', ')}` : ''}`),
  '', '## Information the desk could not trust (investigated, rejected or missing)', '',
  ...coinFlags.filter((f) => f.severity !== 'info').map((f) => `- **${f.subject}** (${f.severity}): ${f.text}`),
  '', '## Example portfolios', '',
  ...portfolios.flatMap((p) => [
    `### ${p.id} ${p.label}`, '', p.purpose, '',
    ...p.holdings.map((h) => `- ${h.symbol} on ${h.chain}${h.venue === 'aave-v3' ? ' (Aave v3)' : ''}: $${fmt(h.usd, 0)}`), '',
    '| Severity | Topic | Finding |', '|---|---|---|',
    ...p.flags.map((f) => `| ${f.severity} | ${f.topic} | ${f.text} |`),
    ...p.informationFlags.map((f) => `| ${f.severity} | ${f.topic} | ${f.text} |`), '',
  ]),
  '## Every Telegraph answer bought', '',
  '| Key | Intent | Params | Miner | Receipt | Signal | Cost | Result |', '|---|---|---|---|---|---|---|---|',
  ...report.telegraph.map((b) => `| ${b.key} | ${b.intent} | \`${JSON.stringify(b.params)}\` | ${b.minerId ?? '-'} ${b.minerName ?? ''} | ${b.receipt ? `\`${b.receipt.slice(0, 18)}…\`` : '-'} | ${b.signal ? `[signal](${b.signal})` : '-'} | ${b.costUsd ?? '-'} | ${b.ok ? `\`${JSON.stringify(b.fields).slice(0, 140).replace(/\|/g, '/')}\`` : `failed: ${(b.error ?? '').slice(0, 100).replace(/\|/g, '/')}`} |`),
];
writeFileSync(join(dir, 'report.md'), md.join('\n') + '\n');
const sev = (p: (typeof portfolios)[number]) => ['act', 'watch', 'uncertain'].map((s) => `${p.flags.concat(p.informationFlags).filter((f) => f.severity === s).length} ${s}`).join(', ');
for (const p of portfolios) log(`  ${p.id}: ${sev(p)}`);
log(`treasury: Telegraph $${report.cost.telegraphUsd} (${report.cost.answered}/${report.cost.asks} answered); escrow spent ${escrowBefore?.spentUsd ?? '?'} -> ${escrowAfter?.spentUsd ?? '?'} -> ${dir}`);
