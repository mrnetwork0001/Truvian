import { GH, TREE, type Product } from '../types.js';

export const products: Product[] = [
  {
    slug: 'x402-gateway',
    company: 'solana',
    name: 'Solana x402 gateway',
    tagline: 'Agents pay per Telegraph answer or per pre-trade check on Solana devnet; each payment is read back from the chain before the answer is returned.',
    useCases: ['Mission 02'],
    status: { kind: 'live', text: 'Live at /solana/v1 since 2 Dec' },
    kpis: [
      { v: '8', k: 'sales, all by our own agents in tUSD: 5 on a local gateway on 1 Dec, 3 on the live one on 2 Dec', src: `${GH}/solana-pay/README.md` },
      { v: '$0.02 / $0.05', k: 'per Telegraph answer / per GO, REVIEW or BLOCK pre-trade check', src: 'https://truvian.xyz/solana/v1' },
      { v: '28.53%', k: 'estimated price impact that made the check BLOCK a 50,000 SOL swap', src: `${GH}/solana-pay/README.md` },
      { v: '30', k: 'offline checks of the payment rules, no network', src: `${GH}/src/scripts/test-solana-pay.ts` },
    ],
    summary: [
      '`POST /solana/v1/ask` sells one answer to any Telegraph V2 intent, from its top-ranked miner or a miner the buyer pins. `POST /solana/v1/pretrade` returns GO, REVIEW or BLOCK before a swap on a Solana mainnet pool. Payment is the x402 `exact` scheme for Solana: the agent signs a token transfer to the treasury, the facilitator pays the SOL fee, and the gateway settles only after it has an answer, then reads the transaction back at confirmed commitment and checks the treasury gained exactly the price.',
      "Telegraph supplies the facts. The pre-trade check pins two miners: pool depth from Steady's miner (registration 6203, another Season II team's entry), turned into a price-impact estimate, and the token's supply from Truvian's miner 6194, checked against the mint. The issuer's powers (freeze and mint authorities, Token-2022 extensions) are read from the mint on two mainnet RPC providers.",
    ],
    tryIt: { label: 'See the catalog, prices and accepted tokens', href: 'https://truvian.xyz/solana/v1', note: 'GET, free. The books are at /solana/v1/ledger.' },
    video: null,
    results: {
      points: [
        'Pre-trade, 25 SOL ($1,824.75) into USDC on the Orca SOL/USDC Whirlpool: **GO**, impact 0.02%. Pool liquidity $18,270,686.05; USDC supply 0.000003% from the mint.',
        'Pre-trade, 50,000 SOL ($3,647,000): **BLOCK**, impact 28.53%.',
        'Refusals checked live with real signed devnet payments: the same payment sent twice got `409 PAYMENT_ALREADY_USED`; a payment one unit short got `402` before the facilitator; a payer past its 24-hour cap got `429 SPEND_CAP_REACHED`, with neither the facilitator nor Telegraph asked.',
        'Live books (2 Dec): 3 sales, $0.09 received in tUSD, $0.04 of Telegraph answers, $0.05 margin.',
      ],
      source: `${GH}/solana-pay/README.md`,
    },
    receipts: [
      { label: 'Gateway books', href: 'https://truvian.xyz/solana/v1/ledger', note: 'live' },
      { label: 'Pre-trade GO, paid in tUSD', href: 'https://explorer.solana.com/tx/5UNPxCdH5Tf7brCdWy4b74TPcdeYeDwATNMcSUDrq7nKST5tNvhSsUaNXdXWksbQiZq1rgrVSCg5MxuXNCrBByhC?cluster=devnet', note: 'Solana devnet, 1 Dec' },
      { label: 'Pre-trade BLOCK, paid in tUSD', href: 'https://explorer.solana.com/tx/5QsW7kdciB5mKzhvG6PC2TyyMeBQ4M4VnT4PpBfai8kSqUbe23nQ2vZ9TJ57ehFJiwpgNby22y5urzgdpftoVP4Z?cluster=devnet', note: 'Solana devnet, 1 Dec' },
      { label: 'Pre-trade on the live gateway', href: 'https://explorer.solana.com/tx/5SK8K7H79puRTu8VhN8NYZJAFdcTqe1jJR7gTW31xYaF64g8g24ZFnP58MxKbVz8p3fqS3ZF3F5RqqqM1TEPAZ1V?cluster=devnet', note: 'Solana devnet, 2 Dec' },
      { label: 'GO run record', href: `${GH}/solana-pay/runs/agent-2026-12-01T18-08-41-886Z.json` },
      { label: 'BLOCK run record', href: `${GH}/solana-pay/runs/agent-2026-12-01T18-10-46-982Z.json` },
    ],
    commercial: {
      buyers: 'Trading and treasury agents on Solana that want one fact, or a go/no-go before a swap, paid per call from a wallet.',
      price: '$0.02 per answer and $0.05 per pre-trade check (`SOLANA_PAY_ASK_PRICE_USD`, `SOLANA_PAY_PRETRADE_PRICE_USD`); each payer is capped at $1.00 per 24 hours by default.',
      text: 'A swap into a thin pool or a token whose issuer can freeze it costs far more than $0.05. The agent needs no SOL and no Telegraph key, and pays only when an answer arrives.',
    },
    code: [
      { label: 'src/solana-pay/ (gateway)', href: `${TREE}/src/solana-pay` },
      { label: 'solana-pay/README.md', href: `${GH}/solana-pay/README.md` },
      { label: 'src/solana-pay/routes.ts', href: `${GH}/src/solana-pay/routes.ts` },
      { label: 'src/solana-pay/pretrade.ts (the check)', href: `${GH}/src/solana-pay/pretrade.ts` },
      { label: 'src/solana-pay/svm.ts (x402 exact scheme for Solana)', href: `${GH}/src/solana-pay/svm.ts` },
      { label: 'src/scripts/test-solana-pay.ts', href: `${GH}/src/scripts/test-solana-pay.ts` },
    ],
    worksWith: [
      { slug: 'telegraph/onchain-miner', how: "The pre-trade check pins Truvian's miner 6194 for the token's supply." },
      { slug: 'monad/x402-gateway', how: 'The same pay-per-answer model on Monad testnet.' },
      { slug: 'solana/market-resolution', how: 'Both use the same Solana devnet wallet: the example agent pays from it and Resolve signs its anchors with it.' },
    ],
    caveats: [
      "Devnet, not money: the sales were paid in tUSD, Truvian's own devnet test dollar (not USDC, no value).",
      'Every sale was bought by our own agents, and the treasury is a second key derived from the same devnet key.',
      'The price impact is a constant-product estimate from the pool\'s total liquidity, and the example agent never sends the swap.',
    ],
  },
  {
    slug: 'market-resolution',
    company: 'solana',
    name: 'Truvian Resolve',
    tagline: 'Before a prediction market settles, asks several Telegraph miners what happened, counts only sourced answers, and anchors the decision on Solana devnet.',
    useCases: ['Apps track'],
    status: { kind: 'live', text: 'Live at /resolve since 25 Nov' },
    kpis: [
      { v: '12', k: 'resolutions on 25 Nov, every memo digest anchored on Solana devnet', src: 'https://truvian.xyz/api/resolutions' },
      { v: '3 / 3', k: "sourced answers agreed with Polymarket's settlement in UnLKfa5v: RESOLVED YES", src: 'https://truvian.xyz/api/resolution/UnLKfa5v' },
      { v: '$0.04', k: 'at most per decision, and at most $0.02 per pinned miner', src: `${GH}/src/shield/resolve.ts` },
      { v: '49', k: 'checks in the resolution tests, replaying recorded answers twice', src: `${GH}/README.md` },
    ],
    summary: [
      'Resolve reads a Polymarket or Kalshi market from the venue\'s free public API and decides: TOO EARLY when the market has not closed (nothing is bought), RESOLVED when at least two independent sourced answers agree with each other and with the venue\'s settlement, DISPUTED when they disagree, and REVIEW with fewer than two sourced answers. The memo is signed, and its sha256 digest is written to Solana devnet with one Memo-program instruction, so anyone can prove the decision existed, unchanged, by that slot.',
      "Telegraph supplies the answers: the node's routed pick for `EVENT_OUTCOME_RESOLUTION_GENERAL`, then up to two specialists pinned by id, at most one per operator, and never a miner that reads the market's own venue (it would only echo the market). Takar Outcome (registration 6114, another Season II team's miner) is asked first among them, by agreement with Takar since 5 Dec. An answer counts only with a yes or no and a source that names the event.",
    ],
    tryIt: { label: 'Open the UnLKfa5v resolution', href: 'https://truvian.xyz/resolve?r=UnLKfa5v', note: 'Free to view; each memo shows its answers, sources and Solana anchor.' },
    video: null,
    results: {
      intro: 'Real markets, 25 Nov 2026. Of the 12 memos: 7 REVIEW, 2 RESOLVED, 2 DISPUTED, 1 TOO EARLY.',
      head: ['Memo', 'Market', 'Decision', 'Why', 'Cost'],
      rows: [
        ['[UnLKfa5v](https://truvian.xyz/resolve?r=UnLKfa5v)', 'Polymarket 253591, Trump wins 2024', '**RESOLVED** YES', "3 sourced answers agree with each other and with the venue's settlement", '$0.03'],
        ['[gRjkzMqM](https://truvian.xyz/resolve?r=gRjkzMqM)', 'Kalshi, Dallas vs Denver, 24 Nov', '**REVIEW**', "the top-ranked miner answered from the wrong season's page, so it was not counted", '$0.03'],
        ['[Osb8KXlo](https://truvian.xyz/resolve?r=Osb8KXlo)', "Kalshi, the Fed's December 2026 decision", '**TOO EARLY**', 'still open: nothing bought', '$0'],
      ],
      source: `${GH}/src/shield/public/docs/pages/resolution.html`,
    },
    receipts: [
      { label: 'Resolution UnLKfa5v', href: 'https://truvian.xyz/resolve?r=UnLKfa5v', note: 'RESOLVED YES' },
      { label: 'Its anchor on Solana devnet', href: 'https://explorer.solana.com/tx/2pjabbtR6bAtWpNdqZB7s8e4L6cScNmn8Sk2ATxVxuZakvEgNvfrMaVXC2mnsDEZcGRXcabXk1jqzyLS6a1Y1qGn?cluster=devnet', note: 'slot 526136427' },
      { label: 'The memo as JSON, with signature and digest', href: 'https://truvian.xyz/api/resolution/UnLKfa5v' },
      { label: 'All resolutions', href: 'https://truvian.xyz/api/resolutions', note: 'live' },
    ],
    commercial: {
      buyers: 'Prediction-market operators, market makers and settlement agents that want a second, sourced opinion before paying out.',
      price: "$0.05 per resolution over x402 on Base Sepolia after five free runs a day, the same admission as Shield's desks; the Telegraph answers cost $0 to $0.04 per decision.",
      text: 'A wrong settlement is paid out to every holder of the losing side. Resolve shows which miners answered, which sources they cited, why any answer was not counted, and a public anchor that the memo was not changed afterwards.',
    },
    code: [
      { label: 'src/shield/resolve.ts (selection, judging, rules)', href: `${GH}/src/shield/resolve.ts` },
      { label: 'src/shield/solanaAnchor.ts (the anchor)', href: `${GH}/src/shield/solanaAnchor.ts` },
      { label: 'src/shield/resolveRoutes.ts', href: `${GH}/src/shield/resolveRoutes.ts` },
      { label: 'src/shield/public/resolve.html (the page)', href: `${GH}/src/shield/public/resolve.html` },
      { label: 'Docs: market resolution', href: 'https://truvian.xyz/docs/resolution' },
    ],
    test: 'npm run test:resolve',
    worksWith: [
      { slug: 'solana/x402-gateway', how: 'Both run on Solana devnet from the same devnet wallet: Resolve anchors its digests with it.' },
    ],
    caveats: [
      'Markets come from Polymarket and Kalshi: the one Solana-native market API tried (DFlow) refused every request, so the Solana part is the anchor.',
      'Few miners on the node resolve free-text events: of five settled markets tried, one reached RESOLVED.',
      'All 12 resolutions were our own runs on 25 Nov.',
    ],
  },
];
