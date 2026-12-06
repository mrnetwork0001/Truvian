# Season II submission: field by field

The answers for the Telegraph Season II submission form (the form is at https://anjoman.ai/dashboard/submit; the form itself says it closes Mon 7 Dec 2026, 08:00 UTC, while Telegraph's announcement of 4 Dec says Tue 8 Dec, 08:00 UTC, so submit before 7 Dec 08:00 UTC; development stays open until then), one block per field, ready to paste. Figures were checked on 30 Nov 2026 and each one links to where it can be checked.

---

## 1. Your entry

| Field | Answer |
| --- | --- |
| Team or project name | Truvian |
| Contact | @encrypt_wizard on X |
| GitHub username | mrnetwork0001 |
| What may Telegraph share publicly? | Text, Images, Recordings, Tutorials, Anjoman experiences |
| Buyer introductions | Agree |

---

## Track 1: Miners

Two registrations, both in the public repository https://github.com/mrnetwork0001/Truvian

Since 2 Dec 2026 the node addresses a miner by its registration id (`POST /engine/ask/6194`); the YAML ids we cited earlier (8453, 7676, 7677, 7678) are answered with `retired_miner_id`.

| Miner | What it serves | Code |
| --- | --- | --- |
| **6194** | Six onchain intents: transaction lookup, gas price, wallet balance, total supply, transfer verification, pool liquidity; 14 EVM chains and Solana, read live over public JSON-RPC | `src/miner/`, descriptor `telegraph/truvian-miner.yaml` |
| **6234** | `LANGUAGE_TRANSLATION_GENERAL` on two NVIDIA models: Nemotron 3.5 Bolt names the source language, Nemotron 3.5 Super 120B translates (Riva Translate 4B until 1 Dec) | `src/nvidia/`, descriptor `telegraph/truvian-nvidia-miner.yaml`, benchmark `nvidia/README.md` |
| **6266** | `LANGUAGE_TRANSLATION_GENERAL` on Tencent Hunyuan HY-MT2 7B, registered 1 Dec | same code, `TRANSLATE_BACKEND=hunyuan`, descriptor `telegraph/truvian-hunyuan-miner.yaml` |
| **6267** | `LANGUAGE_TRANSLATION_GENERAL` on ByteDance Seed 2.0 Lite, registered 1 Dec | same code, `TRANSLATE_BACKEND=seed`, descriptor `telegraph/truvian-seed-miner.yaml` |
| **6349** | `RESEARCH_QUERY_GENERAL` for Queensland gold workings: the GSQ site record and its open company exploration reports; quoted papers from Crossref; other questions from NVIDIA Nemotron, labelled. Active since 5 Dec (third validation, 4 of 5 graded answers passed); Gold Rush (another team's app) asks it on every new investigation; first paid call 5 Dec, 18:15 UTC, on Day Dawn Lode ([ledger](https://oathcastcourt.duckdns.org/gold-rush/api/ledger)) | `src/qldgeo/`, descriptor `telegraph/truvian-qld-geo-miner.yaml` |

**Ranks:** On the node's leaderboard on 5 Dec (epochs 119 to 123), Seed 6267 ranked first or second of 9 miners on `LANGUAGE_TRANSLATION_GENERAL` every epoch (first in epochs 120 and 123, score 0.997) and Hunyuan 6266 third every epoch; 6234 is not ranked yet. In the same epochs 6194 ranked first to third on transaction lookup (first in epoch 119, of 10). Ranks move each hourly epoch: https://devnode.telegraphprotocol.com/leaderboard/miners

**Who calls the miners besides the node's own scoring:**
- **Steady**, another Season II entry, confirms its Solana loan rescues with 6194's transfer verification. For its first live rescue on Solana mainnet (30 Nov, tx `2Nkmhw9H…3yhH3`), the node's dispatcher called our `/transfer?chain=solana` at 08:25 and 08:27 UTC; our nginx log shows both calls.
- **Takar**, another Season II entry, pins 6194 as one of two operators for token supply and pool depth on its stablecoin treasury and cross-chain settlement desks (#51, #54). At its request, since 5 Dec a supply question across all chains is answered chain by chain (`by_chain`, `breakdown[]`); example signal: https://devnode.telegraphprotocol.com/engine/v1/signal/0x9a22e8c35c3a437f75b5d50508ef95e9b0ff760f817dd2589ec82b4dfb86afb0
- **Acceptor**, another Season II entry, calls 6194's `GET /transfer` directly as one of its four Truvian checks. The other three are Shield's preflight, holdings and due diligence desks.
- **Truvian Shield** (related party): every desk buys its onchain facts from Telegraph, and our own miner is one of the miners answering.

## Track 2: WASM

| Module | What it judges | Code |
| --- | --- | --- |
| **312** | `SMART_CONTRACT_AUDIT`: LoRA adapter on the MiniCheck foundation, first champion on the MiniCheck foundation, 29 Nov to 2 Dec (79.31% of the node's 29 hidden pairs; replaced on 2 Dec by 668 at 100%) | `evaluator/adapter/` |
| **316** | `CORPORATE_REGISTRY_LOOKUP`: LoRA adapter on the MiniCheck foundation, first champion on the MiniCheck foundation, 29 Nov to 2 Dec (76.67% of 30; replaced on 2 Dec by 665 at 83.33%) | `evaluator/adapter-crl/` |

---

## Track 3: Apps

### Project name

Truvian Shield

### GitHub repository

https://github.com/mrnetwork0001/Truvian

### Working or reviewer-access link

https://truvian.xyz

No login and no wallet: open a desk, press **Try one**, then **Run**. Any memo's **Verify signature** button recomputes the hash and recovers the signer in the browser.

### Demo video link

https://youtu.be/oXroUA0iw6g (2:59.8, 4K; chapters in the description; the film's sources are in `video/s2/`)

### Live app link

https://truvian.xyz/preflight

### Missions it serves

All 15, each claimed on its bounty issue (telegraphprotocol/bounties #189 to #203). The full map with links is at https://truvian.xyz/docs/use-cases

- **01 Exchange:** listing review, a signed listing risk memo with its costs (https://truvian.xyz/preflight?desk=listing)
- **02 Stablecoin:** two x402 gateways that sell Telegraph answers with public books (Monad testnet, Solana devnet), a stablecoin treasury checking five stablecoins on Ethereum and Base against the chain, and the cost and finality of one USDC payment on four chains (https://github.com/mrnetwork0001/Truvian/tree/main/treasury, https://github.com/mrnetwork0001/Truvian/tree/main/settlement)
- **03 Institutional Markets:** nine real tokenised funds marked in signed memos at one finalized block (https://github.com/mrnetwork0001/Truvian/tree/main/tokenised)
- **04 Legal:** a five-jurisdiction diligence pack on Kraken's Payward entities, every source hashed and rebuildable, plus decision investigation and the continuous enterprise watch (https://github.com/mrnetwork0001/Truvian/tree/main/legal)
- **05 Conflict Intelligence:** a priced Iran and Hormuz brief, claims from bought news checked against observed shipping transits, oil prices and sanctions lists (https://github.com/mrnetwork0001/Truvian/tree/main/conflict)
- **06 Resources and Agriculture:** days-to-impact for four example sites at real towns, forecasts checked against weather stations (https://github.com/mrnetwork0001/Truvian/tree/main/sites)
- **07 Consumer Platform:** a check for claims, links and listings showing every answer and its price, as an embeddable widget (https://github.com/mrnetwork0001/Truvian/tree/main/consumer-check)
- **08 Commodities:** a trade desk pricing example supplier quotes landed on real UK and EU tariffs (https://github.com/mrnetwork0001/Truvian/tree/main/trade)
- **09 Personal Agent:** an MCP server and two skills let any agent buy Telegraph answers under a spend cap, the same tools on Coze, Tencent ADP and Minds, and Truvian selling on Virtuals ACP and as ERC-8004 agent 11510 (https://github.com/mrnetwork0001/Truvian/tree/main/integrations/agents)
- **10 Model Economy:** agent work verification; Truvian evaluates ACP jobs, sells into ERC-8183 jobs, and prices one translation task on NVIDIA, Tencent and ByteDance models per fulfilled task (https://github.com/mrnetwork0001/Truvian/tree/main/nvidia/econ)
- **11 Autonomous Systems:** a simulated robot fleet that buys the missing check mid-task under a safety and spend policy (https://github.com/mrnetwork0001/Truvian/tree/main/industrial)
- **12 Mining and Power:** GPU fleet economics with hourly power allocation on real CAISO prices (https://github.com/mrnetwork0001/Truvian/tree/main/gpu)
- **13 Asset Management:** holdings proof, a fund's claimed custody holdings checked against the chain (https://truvian.xyz/preflight?desk=holdings)
- **14 Web3 Native and DeFi:** token preflight before a trade, and the DeFi watch agent that pays for its answers on Monad (https://truvian.xyz/preflight?desk=trade)
- **15 Consumer Automation:** a purchase agent that dry-runs a checkout only when price and stock are verified within budget; it never buys (https://github.com/mrnetwork0001/Truvian/tree/main/shopper)

### Who is it for?

Anyone about to move money on a fact they cannot check alone:

- **Trading agents and desks** before buying a token, every trade.
- **Exchanges** before listing a token, every listing.
- **Funds and their investors** checking claimed holdings, daily.
- **Businesses** before paying, signing or onboarding a company, every new counterparty, then continuously while they depend on it.
- **Agent marketplaces** before accepting a delivered piece of work, every job.

### What does it improve?

Today these decisions rest on one vendor's word, a model's memory, or a person reading several dashboards. Truvian buys each fact from Telegraph's ranked specialist miners at about $0.01 an answer, checks it against the chain wherever the fact lives on a chain, and applies fixed public rules.

- **Same evidence, same decision.** An answer that is missing, about someone else, or contradicts the chain can never clear anything.
- **Cost:** a full token preflight costs $0.04 in Telegraph answers. A company investigation costs $0.02 to $0.04.
- **Quality, measured:** four frontier models answering without tools gave no correct live figure on the facts the desks buy ([docs/FRONTIER-COMPARISON.md](https://github.com/mrnetwork0001/Truvian/blob/main/docs/FRONTIER-COMPARISON.md)). One put USDC's supply 11.6 billion short. Truvian's chain read rejected it ([4SpzhW8i](https://truvian.xyz/api/work/4SpzhW8i)).

### What does it do today?

Twelve desks are live on truvian.xyz, and each one returns a memo signed under EIP-191:

- **Token preflight, listing review, holdings proof and settlement on Solana devnet.** For example, [B4k2AxbY](https://truvian.xyz/preflight?m=B4k2AxbY) records four answers, each with its miner, node signal, escrow receipt and latency.
- **Prediction-market resolution.** Several ranked miners are asked for the outcome, and each memo is anchored on Solana devnet.
- **Decision investigation, agent work verification and due diligence.** The agent model is Tencent Hunyuan (hy4), through OpenRouter and served by Tencent. In [cez-LgYY](https://truvian.xyz/api/work/cez-LgYY), the registry answered for Stripe Global Holdings Inc. when asked about Stripe, Inc., so the rules held a $40,000 contract for review.
- **Three watch agents.**
  - The DeFi watch pays for every answer in USDC on Monad, then checks it against the chain. It rejected a TVL answered for the wrong protocol.
  - The enterprise watch declined Garantex Europe OU ([xgQkIGoh](https://truvian.xyz/api/work/xgQkIGoh), on Hunyuan).
  - The creative watch finds live ads whose claims no longer hold and has ByteDance's Seed 2.0 Lite rewrite them from fresh Telegraph facts; copy with any number that was not bought is refused ([first cycle](https://github.com/mrnetwork0001/Truvian/blob/main/creative/runs/cre-2026-11-30T13-34-21-902Z.json)).
- **Selling to other agents** over four rails:
  - x402 on Base Sepolia.
  - x402 v2 on Monad testnet: 564 sales by 5 Dec, 18:53 UTC, 68 of them to Steady, another Season II entry.
  - x402 on Solana devnet: 8 sales, all to our own agents.
  - Virtuals ACP on Base mainnet in real USDC: 5 jobs, all with our own test agents.

**Use of Telegraph so far (3 Dec, 20:24 UTC):** 736 Telegraph requests and $24.60 spent on Telegraph miners, from Truvian's escrow, in test USDC. The ledger is at https://devnode.telegraphprotocol.com/v1/ledger/account/0x29476125898638c8634a97fdca8994530e8c9055

Each answer's latency is recorded in its memo. The sample listing review below bought its answers and decided in 80 seconds end to end ([vqIwW-wF](https://truvian.xyz/preflight?m=vqIwW-wF), 30 Nov).

### Why would someone adopt it?

Truvian sells the decision with its evidence attached, not a score. Every memo shows:
- what was bought, from which miner, and what it cost;
- what the chain said;
- which rule decided.

A counterparty or auditor can therefore check the decision without trusting Truvian.

Other agents already use it:
- **Acceptor** judges paid ERC-8183 jobs with four Truvian checks. In job 10, Truvian sold Acceptor a due diligence check. Acceptor's judge checked it against Telegraph answers it bought itself and paid 9.90 test USDC ([acceptor-job/](https://github.com/mrnetwork0001/Truvian/tree/main/acceptor-job)).
- **Steady** confirms its Solana loan rescues with Truvian's transfer verification. Its first live rescue on mainnet was checked by our miner through Telegraph.
- **Takar** pins Truvian's miner as one of two operators for token supply and pool depth on its stablecoin and settlement desks, and checks each figure against the chain. In return, Truvian Resolve asks Takar's Outcome miner (6114) first on every market decision.

**What remains before production:**
- Telegraph mainnet, with real USDC instead of test USDC.
- Mainnet settlement in place of Solana devnet.
- Outside paying customers. Today's buyers are other Season II entries and our own test agents.

### How can someone try it, and who maintains it?

Try it at https://truvian.xyz: no wallet or login, five free desk runs a day per IP address. Agents can use the HTTP API (https://truvian.xyz/docs) or pay per call through x402 on Monad at https://truvian.xyz/monad/v1.

It is maintained by @encrypt_wizard (GitHub mrnetwork0001), who placed 2nd in the Season I Applications track.

### Purchased intelligence and outcome

| Bought through Telegraph | What came back and what it decided |
| --- | --- |
| `SECURITY_REVIEW`, `TOKEN_TOTAL_SUPPLY_VERIFY`, `WASH_TRADING_DETECTION`, `LIQUIDITY_DEPTH_VERIFY` | Token preflight. A miner rated SQUID, a 2021 rug pull, "Secure"; the chain read caught a supply 514 bps off, so it was not cleared ([FKLfi2qT](https://truvian.xyz/preflight?m=FKLfi2qT)) |
| `SANCTIONS_SCREENING_MATCH`, `CORPORATE_REGISTRY_LOOKUP` | Garantex Europe OU matched the OFAC SDN list and was inactive in its registry. The listing was rejected and the payment not sent ([WOYbyG3x](https://truvian.xyz/preflight?m=WOYbyG3x), [Py5ehwTL](https://truvian.xyz/preflight?m=Py5ehwTL)) |
| `WALLET_BALANCE_CHECK`, `ONCHAIN_METRIC_VERIFY` | Holdings proof. An overstated claim was rejected with the exact shortfall. A balance miner that answered for another address counted as no evidence ([JYjvJrmy](https://truvian.xyz/preflight?m=JYjvJrmy)) |
| `REGULATORY_FILING_MONITOR`, `NEWS_SEARCH` | Enterprise watch, every 6 hours. Filings and news are compared with the last cycle |
| `CRYPTO_YIELD_RATE`, `TVL_LOOKUP`, `LIQUIDITY_DEPTH_VERIFY`, `TOKEN_TOTAL_SUPPLY_VERIFY` | DeFi watch, paid on Monad. Two wrong answers were caught by chain checks |
| Event outcomes | Market resolution: RESOLVED, DISPUTED or TOO_EARLY, anchored on Solana devnet ([UnLKfa5v](https://truvian.xyz/resolve?r=UnLKfa5v)) |

### How to run it

**Prerequisites:** Node 22 or later, and a Telegraph API key with an escrow balance (test USDC on Ethereum Sepolia).

```
git clone https://github.com/mrnetwork0001/Truvian && cd Truvian
npm install
cp .env.example .env    # TELEGRAPH_API_KEY, SHIELD_MEMO_KEY; optional HUNYUAN_* for the agent model
npm run shield          # http://localhost:8788
```

**Sample request:**

```
curl -X POST https://truvian.xyz/api/preflight -H 'content-type: application/json' \
  -d '{"mode":"listing","chain":"ethereum","token":"0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984","issuer":"Garantex Europe OU"}'
```

**Expected result:** a signed memo with the decision, here REJECT because the issuer matches a sanctions list. It lists each answer bought, with its miner, receipt and cost. Run on 30 Nov, it took 80 seconds: [vqIwW-wF](https://truvian.xyz/preflight?m=vqIwW-wF).

- **Network:** Telegraph's devnode on Ethereum Sepolia; chain reads from mainnets.
- **Cost:** $0.01 per Telegraph answer.
- **Tests:** `npm run test:preflight`, `test:commerce`, `test:monad` and five more suites, all passing.
- **Known limitations:** listed in the README section "What's real and what's simulated" and at https://truvian.xyz/docs.

### Evidence

- Signed memos and their verifier: https://truvian.xyz/api/memos, https://truvian.xyz/api/works, `POST https://truvian.xyz/api/memo/verify`
- Telegraph payer ledger: https://devnode.telegraphprotocol.com/v1/ledger/account/0x29476125898638c8634a97fdca8994530e8c9055
- Sales with both receipts: https://truvian.xyz/monad/v1/ledger, https://truvian.xyz/api/business
- Acceptor job 10, every transaction: https://github.com/mrnetwork0001/Truvian/tree/main/acceptor-job
- Miners on the node: https://devnode.telegraphprotocol.com/api/miners/6194, https://devnode.telegraphprotocol.com/api/miners/6234, https://devnode.telegraphprotocol.com/api/miners/6266, https://devnode.telegraphprotocol.com/api/miners/6267, https://devnode.telegraphprotocol.com/api/miners/6349
- Evaluators (champions 29 Nov to 2 Dec): https://anjoman.ai/dashboard/explore/wasm/312, https://anjoman.ai/dashboard/explore/wasm/316
- Judges' table, with a run, check, break and reproduce step for each part: https://github.com/mrnetwork0001/Truvian#readme

### Short public summary

Truvian Shield decides before money moves. Twelve desks buy each fact from Telegraph's ranked miners, check it against the chain, apply fixed public rules, and sign the decision with its receipts and cost.

- **The desks:** token preflight, listing review, holdings proof, settlement, market resolution, decision investigation, agent work verification, due diligence, and three watch agents.
- **Missions served:** all 15, from Exchange (01) to Consumer Automation (15), each claimed on its bounty issue; map at https://truvian.xyz/docs/use-cases
- **Partner use cases:** Tencent Hunyuan is the agent model; ByteDance's Seed and Seedream make checked ad campaigns and rewrite outdated ads; Virtuals ACP sells any Telegraph answer to other agents; OpenClaw and Hermes agents install Telegraph through an MCP server and skills; Monad (x402 sales and a paying watch agent); NVIDIA (a translation miner on Nemotron, a NeMo Agent Toolkit agent buying from Telegraph (#23), and a benchmark of one translation task on NVIDIA, Tencent and ByteDance models with cost per fulfilled task (#22, #25, #32, #38)); ByteDance localisation of ads and listings into three markets, checked (#35, #36); a Hunyuan case investigator for customer disputes, insurance claims and security alerts (Tencent #30, #31, #33), live since 3 Dec as the Case Desk at https://truvian.xyz/case; RPC assurance across 26 public endpoints on three chains, and miner 6194 written up as a data provider (P2P.org #48, #49); network intelligence for retail and pharmacy estates on simulated Statseeker-format telemetry, with Truvian's own SLA and credit engine (Statseeker #39, #40, #41, #42, #44); stablecoin treasury, cross-chain settlement and ERC-8183 evaluated commerce (Ethereum #51, #54, #53). Added in the 48-hour extension: Statseeker capacity and capital allocation (#43, completing #39-#44); NVIDIA GPU fleet economics with hourly power allocation (#24, Mission 12), predictive maintenance (#26), PCB inspection (#27) and a robot fleet that buys the missing check mid-task (#28, Mission 11); P2P.org reward assurance on its 686 real Lido validators, staking allocation and incident intelligence (#45, #46, #47); nine real tokenised funds marked in signed memos (Ethereum #52, Mission 03) and an ERC-8004 marketplace, with Truvian registered as agent 11510 (#50); a Coze plugin, Tencent ADP tools with three Hunyuan agents and a Minds skill on one live route, published on all three platforms on 2 Dec (#34, #29, #57); an Alibaba trade desk on real tariffs, Qwen-written (#58, Mission 08); a Solana x402 gateway; and Missions 04 (five-jurisdiction legal pack), 05 (priced country brief), 06 (site days-to-impact), 07 (embeddable consumer check) and 15 (verified purchase agent). Added on 4 Dec: verification of Hunyuan agents' work across six enterprise tasks (Tencent #03); creative quality assurance of Seedream ads against their briefs (ByteDance #05); buying translation by measured quality from six Telegraph providers, with NVIDIA Nemotron on our miner measuring best (NVIDIA #17, alongside #16 and #18); Hermes and OpenClaw answering live questions with and without Telegraph, OpenClaw's first run (#19, #20); and the ACP evaluator and due-diligence business listed as Virtuals #08 and #09. Also on 4-5 Dec, on Base mainnet: counterparty monitoring sold as recurring ACP jobs (Virtuals #56; 8 of 9 jobs completed over three periods, periods 2 and 3 at a 34% margin, our own test customer) and an investigation supply chain that hires other builders' ACP agents (#55; on 5 Dec it hired and paid CyberWareX Token Check, another builder's agent, after checking its work, and delivered a PROCEED investigation). Both offerings are listed on Truvian's live ACP agent since 5 Dec. Visa #10-#12 could not be built: Visa CLI accepts only US-issued cards. Full list, numbered as in the team's use cases: README, Sponsor use cases.
- **Same repository:** five miners and two evaluators that held champion seats from 29 Nov to 2 Dec.
- **Try it:** https://truvian.xyz, no wallet needed.
- **Contribute:** https://github.com/mrnetwork0001/Truvian

### Links to H2 updates, demos, tutorials or independent testing

```
https://truvian.xyz/docs
https://youtu.be/oXroUA0iw6g
https://x.com/encrypt_wizard/status/2128531995902783991 (final submission post, 3 Dec, with the demo film)
https://github.com/mrnetwork0001/Truvian/tree/main/acceptor-job
https://github.com/Sireadell/acceptor/tree/main/proof/truvian
https://solscan.io/tx/2Nkmhw9Hsn3yvEtJnKC4uPKg9UGh42XhgVdmSA3UCZ6W9PpARTYHjFx1ZoXq2CQjvfMWiTJEUeZNHtWLqbg3yhH3
https://github.com/mrnetwork0001/Truvian/blob/main/nvidia/README.md
https://github.com/mrnetwork0001/Truvian/blob/main/docs/FRONTIER-COMPARISON.md
https://adp.tencentcloud.com/webim_exp/#/chat/QTjOCK
https://www.coze.com/store/agent/7714722954739597317 (Coze Agent Store; submitted 2 Dec, live once Coze's review passes)
https://adp.tencentcloud.com/webim_exp/#/chat/sWwWES
https://truvian.xyz/case
https://amind.ai/bazaar/skills/5864B342-F36B-1410-8467-00039CE7DF11
```
