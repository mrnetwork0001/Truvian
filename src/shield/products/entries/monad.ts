import { GH, TREE, type Product } from '../types.js';

export const products: Product[] = [
  {
    slug: 'x402-gateway',
    company: 'monad',
    name: 'Monad x402 gateway',
    tagline: 'Sells any Telegraph answer for $0.02 and a due diligence report for $0.10 over x402 v2 on Monad testnet, charged only once the answer exists.',
    useCases: ['#13', '#14', '#15', 'Mission 02'],
    status: { kind: 'live', text: 'Live at /monad/v1 since 30 Nov' },
    kpis: [
      { v: '564', k: 'paid asks on the books by 5 Dec, 18:25 UTC', src: 'https://truvian.xyz/monad/v1/ledger' },
      { v: '68', k: "of them bought by Steady, another Season II team's entry, from its own wallet", src: 'https://truvian.xyz/monad/v1/ledger' },
      { v: '50%', k: 'margin: $11.28 received, $5.64 paid to Telegraph, all test USDC', src: 'https://truvian.xyz/monad/v1/ledger' },
      { v: '8', k: 'Telegraph intents sold, from lending yields and TVL to sanctions screens', src: 'https://truvian.xyz/monad/v1/ledger' },
    ],
    summary: [
      '`POST /monad/v1/ask` sells one answer to any Telegraph V2 intent and `POST /monad/v1/diligence` sells a signed due diligence report, paid in USDC on Monad testnet over x402 version 2 through a Monad facilitator. The payment is verified before anything is bought and settled only after an answer came back: no answer within 100 seconds, no answer at all, or a buyer who hung up means `charged: false`. Each response carries both receipts, the Telegraph escrow receipt and the Monad transaction.',
      'Telegraph is the supply: the gateway buys each answer from the intent\'s top-ranked miner out of Truvian\'s escrow, so a buyer reaches every Telegraph intent with one wallet and no API key. `createTelegraphMonadClient` in `src/monad/client.ts` is a buyer any agent can import; it refuses any price above its per-call cap before signing.',
    ],
    tryIt: { label: 'See what it sells, the price and the payee', href: 'https://truvian.xyz/monad/v1', note: 'GET, free. The books are at /monad/v1/ledger.' },
    video: null,
    results: {
      intro: 'Who bought, from the live ledger on 5 Dec 2026 at 18:25 UTC (test USDC on Monad testnet, from 2 paying wallets).',
      head: ['Client', 'Paid asks', 'Who it is'],
      rows: [
        ['`truvian-defi-watch`', '494', 'our DeFi watch agent'],
        ['`steady`', '68', "Steady, another Season II team's entry"],
        ['`monad-buy-cli`', '1', 'our command-line client'],
        ['`erc8004-agent-11510`', '1', 'our ERC-8004 agent'],
        ['due diligence report', '1', 'memo [rxbIw6al](https://truvian.xyz/api/work/rxbIw6al), $0.10 for $0.03 of Telegraph answers'],
      ],
      source: 'https://truvian.xyz/monad/v1/ledger',
    },
    receipts: [
      { label: 'Gateway books', href: 'https://truvian.xyz/monad/v1/ledger', note: 'live, both receipts per sale' },
      { label: 'First paid ask (ETH price, 0.02 USDC)', href: 'https://testnet.monadscan.com/tx/0x8dc5e0c4c7b6c0a08a63ec350e0136ee9ba7c60ffd065d2fe420418d8165458c', note: 'Monad testnet, 30 Nov' },
      { label: 'First report sold, memo rxbIw6al', href: 'https://testnet.monadscan.com/tx/0x71c4aa2720db853570fcef5250b085780a7917a7d4bd56e255e1f4a081a2542e', note: '$0.10, 30 Nov' },
      { label: 'Payee 0x04b1…091A', href: 'https://testnet.monadscan.com/address/0x04b10904205acE6A944065E972E8D6f5f8F4091A', note: 'its key is not on the server' },
    ],
    commercial: {
      buyers: 'Agents with a wallet on Monad that need live facts or a counterparty check without a Telegraph account or API key.',
      price: '$0.02 per answer and $0.10 per due diligence report (`MONAD_ASK_PRICE_USD`, `MONAD_DILIGENCE_PRICE_USD`), against $0.01 per Telegraph answer.',
      text: 'Pay per call, only for answers that arrive, with proof of what was bought and what was paid in the same response. `MONAD_NETWORK=eip155:143` moves it to Monad mainnet.',
    },
    code: [
      { label: 'src/monad/ (gateway)', href: `${TREE}/src/monad` },
      { label: 'src/monad/routes.ts', href: `${GH}/src/monad/routes.ts` },
      { label: 'src/monad/paywall.ts (x402 v2)', href: `${GH}/src/monad/paywall.ts` },
      { label: 'src/monad/client.ts (buyer with spend caps)', href: `${GH}/src/monad/client.ts` },
      { label: 'src/monad/ledger.ts (the books)', href: `${GH}/src/monad/ledger.ts` },
      { label: 'docs/COMMERCE.md', href: `${GH}/docs/COMMERCE.md` },
    ],
    test: 'npm run test:monad',
    worksWith: [
      { slug: 'monad/defi-watch', how: 'Its main buyer: the watch pays the gateway for every answer it uses.' },
      { slug: 'virtuals/counterparty-diligence', how: 'Sells the same due diligence report at `/monad/v1/diligence`.' },
      { slug: 'solana/x402-gateway', how: 'The same pay-per-answer model on Solana devnet.' },
    ],
    caveats: [
      'Test USDC on Monad testnet, and 496 of the 564 asks were bought by our own agents; Steady is another Season II team, not a customer.',
      'On 30 Nov a bug of ours made paid asks hang for about an hour; nobody was charged.',
    ],
  },
  {
    slug: 'defi-watch',
    company: 'monad',
    name: 'DeFi watch',
    tagline: 'An agent that pays the Monad gateway for every DeFi fact it uses and checks each answer against the chain before acting on it.',
    useCases: ['Mission 14'],
    status: { kind: 'live', text: 'Every 2 hours since 30 Nov; asks in /monad/v1/ledger' },
    kpis: [
      { v: '494', k: 'answers bought and paid for on Monad testnet by 5 Dec', src: 'https://truvian.xyz/monad/v1/ledger' },
      { v: '2 of 5', k: 'answers rejected by chain checks in the first cycle', src: `${GH}/monad/runs/defi-2026-11-30T01-28-25-914Z.json` },
      { v: '141 bps', k: 'more on USDC at Spark than at Compound v3: the first finding', src: `${GH}/monad/runs/defi-2026-11-30T01-28-25-914Z.json` },
      { v: '$0.10', k: 'paid for 8 asks in that cycle: only the 5 answered were charged', src: `${GH}/monad/runs/defi-2026-11-30T01-28-25-914Z.json` },
    ],
    summary: [
      'Each cycle the watch buys one answer per watched fact through the Monad gateway: USDC lending yields on Aave v3, Compound v3 and Spark, Aave and Lido TVL, the ETH price, the Uniswap v3 USDC/WETH pool\'s depth and USDC\'s supply on Ethereum. It compares the new readings with the last cycle\'s and writes findings a treasury or trading desk can act on: a better yield for the same asset, a TVL or liquidity drop, a price move, a supply jump.',
      'Telegraph answers are not taken on trust. Before an answer is used, the price is checked against the Uniswap v3 pool (1%), the pool depth against the pool (2%), the supply against the token contract (0.5%), and a TVL answer must name the protocol asked about. Every reading carries its Telegraph receipt and the Monad transaction that paid for it.',
    ],
    video: null,
    results: {
      intro: 'First cycle, 30 Nov 2026: 8 asks, 5 answered, 2 rejected by the chain checks, $0.10 paid for $0.05 of Telegraph answers.',
      head: ['Fact', 'Answer', 'Check', 'Used'],
      rows: [
        ['Aave v3 USDC yield', '3.03%', 'no chain reference', 'yes'],
        ['Compound v3 USDC yield', '2.94%', 'no chain reference', 'yes'],
        ['Spark USDC yield', '4.35%', 'no chain reference', 'yes'],
        ['Lido TVL', '2,333,941', 'asked about Lido, but the answer is for "0G"', '**rejected**'],
        ['USDC supply (Ethereum)', '69,444,848,472.69', 'differs from the chain by 53.6% (tolerance 0.5%)', '**rejected**'],
        ['Aave TVL, ETH price, pool depth', 'no answer', 'not charged', 'no'],
      ],
      source: `${GH}/monad/runs/defi-2026-11-30T01-28-25-914Z.json`,
    },
    receipts: [
      { label: 'First cycle report', href: `${GH}/monad/runs/defi-2026-11-30T01-28-25-914Z.json`, note: 'readings, checks, findings' },
      { label: 'Every ask on the gateway books', href: 'https://truvian.xyz/monad/v1/ledger', note: 'client truvian-defi-watch' },
      { label: 'The watch\'s paying wallet 0x3010…C1CD', href: 'https://testnet.monadscan.com/address/0x3010b283FA851702061EA0150667BDe2b6F4C1CD', note: 'Monad testnet' },
      { label: 'A supply answer paid on 5 Dec', href: 'https://testnet.monadscan.com/tx/0x6ed01621466560482ea574907ee5f6ccb22a13a7491ee57c4d1396cc5017aaf9', note: 'miner 4126' },
    ],
    commercial: {
      buyers: 'Treasury and trading desks holding stablecoins or liquidity positions that want to hear when a better yield, a TVL or liquidity drop, or a supply jump appears.',
      price: 'Proposal: a monthly fee per watchlist. Today a cycle costs $0.02 per answered fact at the gateway, at most $0.16 for the 8 default facts, every 2 hours.',
      text: 'A desk acting on a wrong TVL or supply figure loses more than the cost of a year of checks. The watch only acts on answers the chain agrees with, and shows the rejected ones.',
    },
    code: [
      { label: 'src/monad/defiWatch.ts (rules)', href: `${GH}/src/monad/defiWatch.ts` },
      { label: 'src/monad/chainCheck.ts (chain checks)', href: `${GH}/src/monad/chainCheck.ts` },
      { label: 'src/scripts/monad-defi-watch.ts (the agent)', href: `${GH}/src/scripts/monad-defi-watch.ts` },
      { label: 'monad/runs/ (reports)', href: `${TREE}/monad/runs` },
    ],
    test: 'npm run test:monad',
    worksWith: [
      { slug: 'monad/x402-gateway', how: 'Pays the gateway $0.02 in test USDC for each answer it uses.' },
      { slug: 'telegraph/onchain-miner', how: "Telegraph's routing sent some of its pool-depth asks to Truvian's miner 6194 (gateway ledger, 5 Dec)." },
    ],
    caveats: [
      'Our own agent buying from our own gateway, in test USDC.',
      'Yields have no chain check here; only the price, pool depth, supply and the TVL subject are checked.',
      'Only the first cycle report is in the repository; later cycles are written on the server and show on the gateway ledger.',
    ],
  },
];
