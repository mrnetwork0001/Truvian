import { GH, TREE, type Product } from '../types.js';

export const products: Product[] = [
  {
    slug: 'network-intelligence',
    company: 'statseeker',
    name: 'Network intelligence for retail and pharmacy estates',
    tagline: 'Root cause, business impact, failure prediction and carrier credit claims, scored against known answers on a simulated estate in Statseeker API shapes.',
    useCases: ['#39', '#40', '#41', '#42', '#44'],
    status: { kind: 'run', text: 'Run in statseeker/runs, 30 Nov' },
    kpis: [
      { v: '11 / 12', k: 'incident root causes named by Nemotron 3 Ultra, against 10 / 12 for the rules baseline (services F1 0.98 against 0.73)', src: `${GH}/statseeker/README.md` },
      { v: '9 / 9', k: 'carrier credit claims decided exactly by Truvian\'s SLA engine: 711 USD owed of 2,851 claimed; an uptime report would pay 1,691', src: `${GH}/statseeker/README.md` },
      { v: '4 / 6', k: 'held-out failures warned by the precursor model, with 0 false alarms and a median 56 h ahead', src: `${GH}/statseeker/README.md` },
      { v: '0', k: 'incident decisions changed by the 10 Telegraph fact-checks ($0.10); only CrowdStrike came back "Mostly True"', src: `${GH}/statseeker/runs/2026-11-30T23-52-16-993Z/report.json` },
    ],
    summary: [
      'A **simulated** retail estate (stores, in-house pharmacies, distribution centres, one data centre) emits telemetry in Statseeker\'s documented REST API v2.1 shapes (`cdt_device`, `cdt_port`, `event_record`, `syslog`). On it sit 12 incident packs (six dated to real public events such as CrowdStrike channel file 291, the Change Healthcare attack and Hurricane Milton), a six-month history with ten failures, and nine carrier service-credit claims, each with known ground truth. Rules, Nemotron 3 Ultra 550B on NVIDIA\'s hosted API, and Nemotron with Telegraph evidence are scored on root cause, affected services and sites, priority, financial impact and recovery actions (#39 retail, #40 pharmacy, #41 all twelve), on useful warning time (#42), and on claim outcome and credit (#44).',
      'Telegraph supplies outside evidence: when the investigator names a checkable claim about a public event, Truvian buys a fact-check (`FACT_CHECK_GENERAL`) and the investigator revises. In this run it changed no decision, and two of Nemotron\'s claims that were wrong (TECO thunderstorms for Tampa, Worldpay for the 7 Sep 2023 card outage) came back "Unverified" rather than corrected. Claims under #44 are decided by Truvian\'s own deterministic SLA and credit engine, not by a miner; one Telegraph fact-check is recorded there as supporting evidence and changes no amount.',
    ],
    video: null,
    results: {
      intro: 'All 12 incidents (#41), run of 30 Nov 2026 23:52 UTC, signed. The estate and incidents are simulated; one run, and Nemotron\'s answers vary between runs.',
      head: ['Engine', 'Root cause', 'Root entity', 'Completeness', 'Services F1', 'Priority', 'Impact within 25%', 'Recovery actions', 'Time per investigation'],
      rows: [
        ['Rules (baseline)', '83.3%', '91.7%', '0.78', '0.732', '58.3%', '58.3%', '0.542', '0.0 s'],
        ['**Nemotron 3 Ultra**', '**91.7%**', '83.3%', '**0.913**', '**0.983**', '**75%**', '**100%**', '**0.833**', '11.7 s'],
        ['Nemotron + Telegraph', '91.7%', '83.3%', '0.913', '0.983', '75%', '100%', '0.833', '56.7 s'],
      ],
      source: `${GH}/statseeker/README.md`,
    },
    receipts: [
      { label: 'Signed run record (report.json)', href: `${GH}/statseeker/runs/2026-11-30T23-52-16-993Z/report.json`, note: 'EIP-191, 10 Telegraph receipts' },
      { label: 'Simulated Statseeker API responses per incident', href: `${TREE}/statseeker/data`, note: 'INC-01 to INC-12' },
      { label: 'CrowdStrike fact-check (INC-07), signal 0x29aeb800…', href: 'https://devnode.telegraphprotocol.com/engine/v1/signal/0x29aeb800857e8f3f26c748aba65e7258c7f23818ed87bce67705f60e5f69d621', note: 'Mostly True' },
      { label: 'Tampa outage fact-check (INC-05), signal 0x38666bfa…', href: 'https://devnode.telegraphprotocol.com/engine/v1/signal/0x38666bfad6cd4f39fa6ffa45824bf25e40abc640f0230e808ef4cf309b91a8b6', note: 'Unverified, wrong claim not caught' },
      { label: 'CLM-6 force-majeure fact-check, signal 0x5e742ddf…', href: 'https://devnode.telegraphprotocol.com/engine/v1/signal/0x5e742ddf4acb915b9082294c48eef8164c0df7c03973ffa02d0611460ae1fe47', note: 'Unverified, ruling rests on records' },
    ],
    commercial: {
      buyers: 'Network operations teams at retailers, pharmacy chains and distribution businesses that already monitor with Statseeker, and Statseeker itself as an analysis layer on its API.',
      price: 'No price has been set. As a proposal it would be priced per monitored site per month, with claim review priced per carrier claim; in this run an investigation cost 11.7 s of model time and $0.01 per fact-check.',
      text: 'The SLA engine is the clearest value: on these claims it recovered the exact 711 USD owed, where an uptime report would have paid 1,691 USD by ignoring notified maintenance, customer-caused outages and the filing deadline. The model investigator priced business impact within 25% on every incident, against 7 of 12 for rules.',
    },
    code: [
      { label: 'statseeker/', href: `${TREE}/statseeker` },
      { label: 'statseeker/README.md', href: `${GH}/statseeker/README.md` },
      { label: 'src/statseeker/ (estate, incidents, telemetry, engines)', href: `${TREE}/src/statseeker` },
      { label: 'src/statseeker/contracts.ts (SLA and credit engine)', href: `${GH}/src/statseeker/contracts.ts` },
      { label: 'src/statseeker/predict.ts (#42)', href: `${GH}/src/statseeker/predict.ts` },
      { label: 'src/scripts/statseeker-run.ts', href: `${GH}/src/scripts/statseeker-run.ts` },
    ],
    worksWith: [
      { slug: 'statseeker/capacity-planning', how: 'Runs on the same simulated estate and Statseeker-shaped telemetry (`estate.ts`, `telemetry.ts`).' },
      { slug: 'nvidia/gpu-fleet', how: 'Same design (rules against Nemotron against Nemotron plus a Telegraph answer, on known ground truth) and the same signed run record.' },
    ],
    caveats: [
      'Everything about the estate is simulated, and the incidents, rules baseline and scoring were written by the same people: the results compare engines on this pack and measure no real network.',
      '"Unverified" from the fact-check miner means it declined to confirm, not that it caught an error; two real events (Change Healthcare, AWS us-east-1) also came back Unverified.',
      'Single run; recovery quality is a pattern check, not expert review.',
    ],
  },
  {
    slug: 'capacity-planning',
    company: 'statseeker',
    name: 'Network capacity and capital allocation',
    tagline: 'Backtested busy-hour forecasts and an exact capex optimiser on a simulated estate, with two real facts bought on Telegraph deciding part of the plan.',
    useCases: ['#43'],
    status: { kind: 'run', text: 'Runs in statseeker/capacity/runs, 1 Dec' },
    kpis: [
      { v: '6.76%', k: 'forecast error (MAPE) for the driver-aware forecaster on held-out months, against 10.25% for seasonal growth', src: `${GH}/statseeker/capacity/README.md` },
      { v: '2 / 2', k: 'held-out capacity breaches caught by the driver-aware forecast; no other forecaster caught both', src: `${GH}/statseeker/capacity/README.md` },
      { v: '3 to 0', k: 'upgrades on routers past end of software maintenance once Telegraph\'s lifecycle answers were used; the plan lands within 800 USD of the oracle', src: `${GH}/statseeker/capacity/README.md` },
      { v: '$0.04', k: 'for 4 Telegraph answers; the FX rate came back inverted (caught by cross-check) and the research answer gave wrong dates', src: `${GH}/statseeker/capacity/runs/2026-12-01T18-11-21-570Z/report.json` },
    ],
    summary: [
      'On the same **simulated** estate as #39-#44, 26 WAN, internet and optic links get 48 months of daily busy-hour demand, written as Statseeker `cdt_port` rows with a `TxUtil` timeseries; the first 24 months are observed and the last 24 are hidden truth used only for scoring. A business plan of eight initiatives (some slipped, one cancelled) drives the demand. Five forecasters are backtested, including Nemotron 3 Ultra reading the monthly table, and an exact dynamic programme picks one upgrade per link under a 15,000 USD capex budget, minimising capex, monthly charges and expected congestion. Each plan is replayed against the simulated truth.',
      'Telegraph supplies the two real facts the plan turns on: the USD/EUR rate for choosing between a US and an EU router quote (`FX_NOW_EUR`, `CURRENCY_EXCHANGE_CONVERT`), and when the Cisco ISR4331 left software maintenance (`FACT_CHECK_GENERAL`, `RESEARCH_QUERY_GENERAL`). The lifecycle answers changed the plan: no new investment on unsupported routers. Neither lifecycle answer was right in full, and the FX answer was the inverse of the rate asked for; the plan uses them only through cross-checks scored against the ECB rate and Cisco\'s notice.',
    ],
    video: null,
    results: {
      intro: 'The December 2026 plan (driver-aware forecast, 15,000 USD budget), realised over Dec 2026 to Nov 2028 against the simulated truth. Final run of 1 Dec, replaying the paid run\'s answers.',
      head: ['Plan', 'Capex (USD)', 'Realised cost (USD)', 'Upgrades on an unsupported router', 'Sites without busy-hour backup'],
      rows: [
        ['Without Telegraph (budget FX 0.95, no lifecycle facts)', '4,700', '71,300', '3', '5'],
        ['FX from Telegraph only', '4,700', '71,300', '3', '5'],
        ['Lifecycle from Telegraph only', '11,568', '84,577', '0', '2'],
        ['**With Telegraph (FX and lifecycle)**', '11,700', '**84,536**', '**0**', '**2**'],
        ['Oracle (true future, true facts)', '10,900', '83,736', '0', '2'],
        ['Nemotron 3 Ultra as planner (paid run, no lifecycle facts)', '5,000', '99,600', '4', '-'],
      ],
      source: `${GH}/statseeker/capacity/README.md`,
    },
    receipts: [
      { label: 'Paid run record (4 Telegraph asks)', href: `${GH}/statseeker/capacity/runs/2026-12-01T18-11-21-570Z/report.json`, note: 'signed, $0.04' },
      { label: 'Final run record (replays the paid answers)', href: `${GH}/statseeker/capacity/runs/2026-12-01T20-23-50-890Z/report.json`, note: 'signed, nothing bought twice' },
      { label: 'FX_NOW_EUR answer, signal 0x3f1c9312…', href: 'https://devnode.telegraphprotocol.com/engine/v1/signal/0x3f1c9312ba45fa4b6e588736773febd56a3d1691462ae8e4b61bc5d7e96b79ab', note: '1.0907, inverted' },
      { label: 'Currency conversion answer, signal 0xae80097e…', href: 'https://devnode.telegraphprotocol.com/engine/v1/signal/0xae80097e1385c83524a5b0129f097178409e852168d3b640ec5439027391a013', note: 'matched the ECB' },
      { label: 'ISR4331 lifecycle fact-check, signal 0x3fd30d92…', href: 'https://devnode.telegraphprotocol.com/engine/v1/signal/0x3fd30d923679e95298349f7cfa0a6ff861e13770bb7bf61c29159bf60c79d13b', note: 'Unverified, reasoning gives 31 Aug 2025' },
      { label: 'Cisco end-of-life notice EOL14896 (reference)', href: 'https://www.cisco.com/c/en/us/products/collateral/routers/4000-series-integrated-services-routers-isr/select-isr4k-series-platform-eol.html', note: 'read 1 Dec 2026' },
    ],
    commercial: {
      buyers: 'Network planning and finance teams deciding where to spend a capex budget across many sites, and Statseeker customers who already hold the utilisation history.',
      price: 'No price has been set. As a proposal it would be priced per planning cycle on the customer\'s estate; the run bought its facts for $0.04.',
      text: 'In the June 2026 decision backtest, the driver-aware plan cost 73,660 USD over 24 months against 1.1 to 1.45 million USD for plans from the other forecasts, because they missed one planned initiative that saturates a distribution centre link. Bought lifecycle facts keep money off unsupported hardware.',
    },
    code: [
      { label: 'statseeker/capacity/', href: `${TREE}/statseeker/capacity` },
      { label: 'statseeker/capacity/README.md', href: `${GH}/statseeker/capacity/README.md` },
      { label: 'src/statseeker/capacity.ts (forecasters, optimiser)', href: `${GH}/src/statseeker/capacity.ts` },
      { label: 'src/scripts/capacity-plan.ts', href: `${GH}/src/scripts/capacity-plan.ts` },
      { label: 'Simulated business plan, options and cdt_port history', href: `${TREE}/statseeker/capacity/data` },
    ],
    worksWith: [
      { slug: 'statseeker/network-intelligence', how: 'Built on its simulated estate and Statseeker-shaped telemetry (`estate.ts`, `telemetry.ts`).' },
    ],
    caveats: [
      'The estate, its future, the business plan, options, prices, budget and lifecycle policy are simulated, and the forecasters, options and scoring were written by the same people.',
      'The fact logic (cross-checking FX, reading stated dates) was written after the paid answers came back, because the first version accepted the inverted rate and the "Unverified" verdict as they stood.',
      'Nemotron\'s figures come from the paid run; in the final run both Nemotron calls timed out and its rows there are a persistence fallback.',
    ],
  },
];
