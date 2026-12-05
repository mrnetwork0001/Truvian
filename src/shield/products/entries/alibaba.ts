import { GH, TREE, type Product } from '../types.js';

export const products: Product[] = [
  {
    slug: 'trade-desk',
    company: 'alibaba',
    name: 'Global trade desk',
    tagline: 'Prices supplier quotes landed against real UK and EU tariffs, origin rules and FX before an importer signs; Qwen writes the brief.',
    useCases: ['#58', 'Mission 08'],
    status: { kind: 'run', text: 'Runs in trade/runs, 1 Dec' },
    kpis: [
      { v: '£19,616', k: 'avoided on 400 bicycles: the quote-only pick missed a 48.5% anti-dumping duty', src: `${GH}/trade/README.md` },
      { v: '€44,446', k: "avoided on 150 e-bikes: the cheapest quote's 6% was really 85.3% with trade remedies", src: `${GH}/trade/README.md` },
      { v: '$0.27', k: 'for 27 Telegraph answers across the decision and monitor runs; they changed no pick', src: `${GH}/trade/README.md` },
      { v: '0', k: "numbers in Qwen's buyer briefs that were not in the computed facts", src: `${GH}/trade/README.md` },
    ],
    summary: [
      'For each supplier quotation (USD, FOB its port) the desk works out the duty, including the lowest tariff preference whose rule of origin is actually met and any trade remedy on an exporter the tariff does not name; freight with the carriers\' surcharge; FX at the ECB rate; landed cost; arrival against the need-by date; margin; and the product rules the goods must meet. It picks the cheapest landed option that arrives in time, says "order" or "renegotiate", lists every unmet requirement as a condition, and prices what the quote-only view would have cost. A monitor re-checks placed orders for anything that moves under them.',
      'Telegraph supplies what the public sources do not: port waiting times at origin and destination, live shelf prices of comparables, a sanctions screen of the named exporter, lane news and an FX cross-check, each with its receipt and signal. Alibaba\'s Qwen (`qwen/qwen3.7-plus`, served by Alibaba through OpenRouter) writes the buyer brief from the computed facts only, and every number in it is checked against them.',
    ],
    video: null,
    results: {
      intro: 'Decision run of 1 Dec 2026. Importers, quotes, freight quotes, need-by dates and retail plans are examples we wrote; the tariffs, origin rules, rates, index and regulations are real and read on the run.',
      head: ['Case', 'Quote-only pick', 'Landed pick', 'Avoided'],
      rows: [
        ['UK, 20,000 cotton T-shirts', 'Vietnam: claims 0%, but the origin rule fails, so 12% applies (£2.12 landed, not £1.84)', '**Bangladesh**, £1.96 landed, margin 70.66%, add a fibre-composition label', '£3,185.19'],
        ['UK, 400 hybrid bicycles', 'Cambodia: claims 0%, but 48.5% anti-dumping applies (£181.18 landed)', '**Vietnam**, 2.8% under CPTPP, £132.14 landed incl. brake re-cabling', '£19,616.09'],
        ['Germany, 150 e-bikes', 'China: claims 6%, but 85.3% applies with trade remedies (€1,071.96 landed)', '**Vietnam**, €775.65 landed, reissue the declaration of conformity', '€44,445.68'],
      ],
      source: `${GH}/trade/README.md`,
    },
    receipts: [
      { label: 'Decision report (signed report.json alongside)', href: `${GH}/trade/runs/2026-12-01T20-23-13-303Z/report.md`, note: '1 Dec, 20 answers' },
      { label: 'Monitor report: the CPTPP rate ends before the bikes arrive', href: `${GH}/trade/runs/2026-12-01T20-23-53-318Z-monitor/report.md`, note: '1 Dec, 7 answers' },
      { label: 'First live run', href: `${GH}/trade/runs/2026-12-01T18-16-20-997Z/report.md`, note: '18 routed asks' },
      { label: 'Mission 08 bounty issue', href: 'https://github.com/telegraphprotocol/bounties/issues/196' },
    ],
    commercial: {
      buyers: 'Importers sourcing from several overseas suppliers the way Alibaba.com and Accio buyers do, and the sourcing agents working for them.',
      price: 'Proposal: a fee per purchase order checked. The decision run cost $0.20 of Telegraph answers for three cases, plus the model; the losses it flagged were £3,185 to €44,446 per order.',
      text: 'A pro-forma that claims a preference the goods do not qualify for, or omits an anti-dumping duty, is the importer\'s loss at the border. The desk reads the real tariff and origin rules for each option before the order is signed.',
    },
    code: [
      { label: 'trade/ (runs and write-up)', href: `${TREE}/trade` },
      { label: 'trade/README.md', href: `${GH}/trade/README.md` },
      { label: 'src/trade/ (the desk)', href: `${TREE}/src/trade` },
      { label: 'src/trade/tariff.ts (duty and origin rules)', href: `${GH}/src/trade/tariff.ts` },
      { label: 'src/scripts/trade-intel.ts (decide and monitor)', href: `${GH}/src/scripts/trade-intel.ts` },
      { label: 'src/scripts/test-trade.ts (18 tests, no network)', href: `${GH}/src/scripts/test-trade.ts` },
    ],
    worksWith: [
      { slug: 'ethereum/stablecoin-treasury', how: 'Reuses the treasury\'s Telegraph buyer and page re-check (`src/treasury/buyer.ts`, `src/treasury/read.ts`).' },
    ],
    caveats: [
      'The importers, supplier quotes, freight quotes and plans are examples we wrote; no real order was placed.',
      'The Telegraph answers changed no pick: the value came from free public sources. Port waits were weak evidence and shelf prices came back null.',
      'The US is not covered, and trade remedies are costed at the residual rate because the example suppliers are not exporters the tariff names.',
    ],
  },
];
