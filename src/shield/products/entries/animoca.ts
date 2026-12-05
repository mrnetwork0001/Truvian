import { GH, TREE, type Product } from '../types.js';

export const products: Product[] = [
  {
    slug: 'game-token-skill',
    company: 'animoca',
    name: 'Game-Token Intelligence (Minds Skill)',
    tagline: 'A Minds Skill that profiles a game token from chain reads and Telegraph answers, and rates claims about it TRUE, FALSE or UNVERIFIED.',
    useCases: ['#57'],
    status: { kind: 'live', text: 'On the Ethoswarm Bazaar since 2 Dec' },
    kpis: [
      { v: '11 / 11', k: 'claim verdicts right on a labelled set of 8 addresses', src: `${GH}/integrations/platforms/animoca-minds/eval/results.md` },
      { v: '7 / 7', k: "Telegraph supply answers within 50 bps of the chain", src: `${GH}/integrations/platforms/animoca-minds/eval/results.md` },
      { v: '$0.03', k: 'per token profile (3 Telegraph answers), 21.7 s each', src: `${GH}/integrations/platforms/animoca-minds/eval/results.md` },
      { v: '$0', k: 'spent on an address that is not a token: rated NOT_A_TOKEN', src: `${GH}/integrations/platforms/animoca-minds/eval/results.md` },
    ],
    summary: [
      'For a token address the skill returns total supply, decimals, upgradeability and owner read from the chain at one block; holder count, USD price and supply bought from Telegraph, with the supply cross-checked against the chain within 50 bps; optional pool liquidity and news; the share of supply held by wallets the caller names; flags; and a rating (CLEAR, WATCH, RISK or NOT_A_TOKEN). Claims about `total_supply`, `holders_count`, `decimals` and `upgradeable` come back TRUE, FALSE or UNVERIFIED with what they rest on.',
      'It is packaged in the four parts Minds builds a Skill from (registry offering, app manifest, tool schemas, playbook) plus an OpenAPI document for outside apps, on the live route `POST /api/platform/v1/token-intel`. Telegraph supplies the facts the chain does not hold, each with its miner and signal; on 2 Dec a Mind built the skill from the playbook and listed it on the Ethoswarm Bazaar.',
    ],
    video: null,
    results: {
      intro: 'Evaluation of 1 Dec 2026: 7 game and digital-asset tokens on Ethereum and one wallet given as if it were a token, labels read from the chain at block 26,536,931 before any Telegraph answer was bought. Holder counts are Telegraph answers with no ground truth in the set.',
      head: ['Token', 'Rating', 'Flags', 'Holders (Telegraph)'],
      rows: [
        ['SAND', 'CLEAR', '-', '217,376'],
        ['MANA', 'WATCH', 'has an `owner()`', '293,059'],
        ['AXS', 'CLEAR', '-', '82,577'],
        ['APE', 'CLEAR', '-', '191,910'],
        ['GALA', 'WATCH', 'upgradeable proxy', '208,652'],
        ['ILV', 'CLEAR', '-', '54,327'],
        ['REVV', 'CLEAR', '-', '9,948'],
        ['a wallet, not a token', 'NOT_A_TOKEN', 'not a token', '- ($0 spent)'],
      ],
      source: `${GH}/integrations/platforms/animoca-minds/eval/results.md`,
    },
    receipts: [
      { label: 'Listing on the Ethoswarm Bazaar', href: 'https://amind.ai/bazaar/skills/5864B342-F36B-1410-8467-00039CE7DF11', note: 'published 2 Dec' },
      { label: 'Evaluation results, every answer with its miner and signal', href: `${GH}/integrations/platforms/animoca-minds/eval/results.md` },
      { label: 'Labelled set', href: `${GH}/integrations/platforms/animoca-minds/eval/labelled-set.json` },
      { label: 'Full-profile run with the wrong-token holder answer', href: `${GH}/integrations/platforms/runs/minds-2026-12-01T20-17-49-264Z.json` },
      { label: 'Spend ledger for all platform runs', href: `${GH}/integrations/platforms/runs/spend-ledger.jsonl`, note: 'receipts and signals' },
    ],
    commercial: {
      buyers: 'Game studios, launchpads, wallets and community tools on Minds that need to check claims about a token before repeating them.',
      price: '$0.03 per profile in Telegraph answers, stated in the Bazaar description (the Bazaar has no price field); each caller uses its own Truvian key with a daily cap.',
      text: 'A wrong supply or holder figure in a game economy announcement is public and hard to retract. The skill says which figures rest on the chain, which on a bought answer, and refuses an answer about the wrong token.',
    },
    code: [
      { label: 'integrations/platforms/animoca-minds/', href: `${TREE}/integrations/platforms/animoca-minds` },
      { label: 'README.md', href: `${GH}/integrations/platforms/animoca-minds/README.md` },
      { label: 'skill/SKILL.md (the playbook)', href: `${GH}/integrations/platforms/animoca-minds/skill/SKILL.md` },
      { label: 'openapi.json (for outside apps)', href: `${GH}/integrations/platforms/animoca-minds/openapi.json` },
      { label: 'src/platforms/tokenIntel.ts (rules)', href: `${GH}/src/platforms/tokenIntel.ts` },
      { label: 'src/scripts/platforms-minds-eval.ts (evaluation)', href: `${GH}/src/scripts/platforms-minds-eval.ts` },
    ],
    worksWith: [
      { slug: 'bytedance/coze-plugin', how: 'Built on the same shared core (`src/platforms/`) and served from the same route, `/api/platform/v1`.' },
      { slug: 'tencent/adp-plugin', how: 'Built on the same shared core (`src/platforms/`) and served from the same route, `/api/platform/v1`.' },
    ],
    caveats: [
      'Supply, decimals and upgradeability verdicts rest on the chain, so 11 of 11 measures the plumbing and tolerance rules, not judgement; the claims and tokens were chosen by us, in one run.',
      'In a second full-profile run the holder-count miner answered about USDC instead of SAND and the skill took it; it now refuses such answers, but the fix was not re-run live, so liquidity and news have not yet been shown end to end.',
    ],
  },
];
