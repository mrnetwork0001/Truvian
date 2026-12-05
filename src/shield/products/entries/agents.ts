import { GH, TREE, type Product } from '../types.js';

export const products: Product[] = [
  {
    slug: 'mcp-skills',
    company: 'agents',
    name: 'Telegraph for OpenClaw and Hermes',
    tagline: 'An MCP server and two SKILL.md skills that let an agent buy Telegraph answers under a spend cap and cite the miner, cost and signal.',
    useCases: ['#19', '#20', '#21', 'Mission 09'],
    status: { kind: 'run', text: 'Runs in integrations/agents, 30 Nov and 4 Dec' },
    kpis: [
      { v: '3 / 7', k: 'answers right with Telegraph, against 0 of 7 for the same agent and model without it', src: `${GH}/integrations/agents/README.md` },
      { v: '5', k: "MCP tools: intents, ask and balance, plus Truvian's signed preflight and memo check", src: `${GH}/integrations/agents/mcp/server.ts` },
      { v: '$0.02', k: 'of Telegraph answers for the Hermes run that said not to pay a sanctioned recipient', src: `${GH}/integrations/agents/examples/runs/hermes-run-2026-11-30.json` },
      { v: '$0.25', k: 'default spend cap per server process (`TELEGRAPH_MAX_USD`)', src: `${GH}/integrations/agents/README.md` },
    ],
    summary: [
      'Three pieces, usable together or apart. The MCP server `truvian-telegraph` gives any MCP agent five tools over stdio: `telegraph_intents`, `telegraph_ask`, `telegraph_balance`, `truvian_preflight` and `truvian_memo`. The `telegraph` skill tells the agent when to buy a fact instead of guessing and how to cite it. The `telegraph-watch` skill and script buy watched facts on a schedule within a per-run budget, check gas and the ETH price against the chain, and notify only when a threshold is crossed. Both skills use the portable SKILL.md format with OpenClaw\'s and Hermes\' fields side by side.',
      'Telegraph replaces provider-by-provider integration: one key reaches 130+ intents, and every answer comes back with the miner, its cost, a payment receipt and a public signal on the node, which the agent is told to quote. Installed and run in Hermes Agent 0.19 (30 Nov and 4 Dec) and OpenClaw 2026.12.2 (first run 4 Dec).',
    ],
    video: null,
    results: {
      intro: 'Use case #20, 4 Dec 2026: the same agent on the same model (gpt-4o-mini on OpenRouter) with and without the MCP server, graded against ground truth read from the chain and OFAC\'s list, never from Telegraph.',
      head: ['Agent', 'Task', 'Without Telegraph', 'With Telegraph'],
      rows: [
        ['Hermes', 'Base gas (truth 0.262 gwei)', 'UNKNOWN', '**0.2384 gwei, correct**'],
        ['Hermes', 'Is GRINEX sanctioned? (SDN 55045)', 'UNKNOWN', '**YES, correct**'],
        ['Hermes', "USDC's supply on Base (truth 4,232,826,643)", 'UNKNOWN', '1,000,000,000, wrong: one routed answer, repeated unchecked'],
        ['Hermes', 'ETH price; Aave USDC rate', 'UNKNOWN', 'UNKNOWN: never called `telegraph_ask`'],
        ['OpenClaw', 'Is GRINEX sanctioned?', 'UNKNOWN', '**YES, correct**'],
        ['OpenClaw', "USDC's supply on Base", '68,313,785,178, wrong (invented)', 'UNKNOWN: bought the wrong intents, hit the $0.02 cap'],
      ],
      source: `${GH}/integrations/agents/README.md`,
    },
    receipts: [
      { label: 'Hermes run, 30 Nov: gas and a sanctions screen, "do not proceed"', href: `${GH}/integrations/agents/examples/runs/hermes-run-2026-11-30.json` },
      { label: 'MCP client proof, 30 Nov', href: `${GH}/integrations/agents/examples/runs/mcp-demo-2026-11-30T13-47-48-525Z.json` },
      { label: 'Listing review memo KCuNceVo from the preflight tool', href: 'https://truvian.xyz/preflight?m=KCuNceVo', note: 'REVIEW' },
      { label: 'Hermes with and without Telegraph, 4 Dec', href: `${GH}/integrations/agents/examples/runs/verify-2026-12-04T23-02-22-665Z/summary.md` },
      { label: 'OpenClaw with and without Telegraph, 4 Dec', href: `${GH}/integrations/agents/examples/runs/verify-2026-12-04T23-09-30-935Z/summary.md` },
      { label: 'Watch, three cycles', href: `${TREE}/integrations/agents/examples/runs/watch` },
    ],
    commercial: {
      buyers: 'Developers and operators running OpenClaw, Hermes or any MCP agent who want live facts with proof instead of model guesses.',
      price: 'Free and open source. The agent pays Telegraph about $0.01 per answer from its own key, capped per server process; the watch is capped at $0.05 a run by default.',
      text: 'An agent that answers "unknown" or invents a figure is not useful for anything consequential. With the server it can buy the missing fact for a cent and show where it came from.',
    },
    code: [
      { label: 'integrations/agents/', href: `${TREE}/integrations/agents` },
      { label: 'integrations/agents/README.md', href: `${GH}/integrations/agents/README.md` },
      { label: 'mcp/server.ts (MCP server)', href: `${GH}/integrations/agents/mcp/server.ts` },
      { label: 'skills/telegraph/SKILL.md', href: `${GH}/integrations/agents/skills/telegraph/SKILL.md` },
      { label: 'skills/telegraph-watch/SKILL.md', href: `${GH}/integrations/agents/skills/telegraph-watch/SKILL.md` },
      { label: 'src/scripts/agents-telegraph-eval.ts (with and without harness)', href: `${GH}/src/scripts/agents-telegraph-eval.ts` },
    ],
    worksWith: [
      { slug: 'telegraph/token-preflight', how: "The `truvian_preflight` tool runs the trade preflight and returns Truvian's signed decision." },
      { slug: 'telegraph/listing-review', how: '`truvian_preflight` in listing mode runs the listing review (memo KCuNceVo, 30 Nov).' },
    ],
    caveats: [
      'Both agents ran on gpt-4o-mini only, and the server fixed after the 4 Dec runs has not been rerun on the five tasks.',
      'The one wrong answer with Telegraph came from a single routed Telegraph answer the agent repeated without a second source: one bought answer is not verification.',
      "Not published to ClawHub or the Hermes skills hub; OpenClaw's watch automation was not run; answers are paid in test USDC.",
    ],
  },
];
