# Truvian for commercial agents

Telegraph's commercial use cases for Tencent, Virtuals, Monad and NVIDIA run on the same engine: buy each fact from Telegraph's ranked miners with a receipt, read the chain where the fact is on-chain, decide under fixed rules, and sign the memo. Every memo below is live on truvian.xyz and verifiable with `POST /api/memo/verify`.

| Use case | What runs | Endpoint |
|---|---|---|
| Tencent: Enterprise Decision Assurance | An agent reads a decision brief, investigates the counterparty, follows up on missing or conflicting information, and writes the case. The rules decide. | `POST /api/investigate` |
| Tencent: Independent Enterprise Agent Verification | Any agent's deliverable is reduced to claims; each is checked against fresh evidence. ACCEPTED, REJECTED, INCOMPLETE or REVIEW. | `POST /api/verify-work` |
| Virtuals: Independent Agent Commerce Evaluation | The same verifier as the evaluator of ACP jobs: it completes or rejects the job on chain. | `acp/` (`npm run truvian`) |
| Virtuals: Autonomous Intelligence Businesses | Truvian sells counterparty due diligence on ACP and over x402, and keeps books: revenue, Telegraph cost and margin per job. | `POST /api/diligence`, `GET /api/business`, `acp/` |
| Monad: Telegraph x402 Settlement Integration | Any Telegraph intent sold over x402 version 2, settled in USDC on Monad testnet through Monad's facilitator. The buyer is charged only if an answer came back. A reusable buyer client with a spending cap is in `src/monad/client.ts`. | `POST /monad/v1/ask`, `GET /monad/v1` |
| Monad: Autonomous Financial Intelligence | A DeFi watch agent buys yields, TVL, a price, pool depth and stablecoin supply through the gateway every two hours and checks each answer against the chain before using it. | `src/scripts/monad-defi-watch.ts`, reports in `monad/runs/` |
| Monad: Machine-Operated Intelligence Businesses | The due diligence desk sold with settlement on Monad, each sale booked with its Telegraph cost and margin. | `POST /monad/v1/diligence`, `GET /monad/v1/ledger` |
| NVIDIA: Specialist Miners | A second Telegraph miner (registration 6234) translating on two NVIDIA-hosted models: Nemotron 3.5 Bolt names the language and, since 1 Dec, Nemotron 3.5 Super 120B translates (Riva Translate 4B until then). Registrations 6266 and 6267 run the same code on Tencent Hunyuan and ByteDance Seed. | `https://miner.truvian.xyz/nvidia/translate`, `src/nvidia/` |
| NVIDIA: Commercialisation of Specialist Models | Riva Translate 4B (the miner's model until 1 Dec) against Nemotron 3 Ultra 550B on 160 WMT23 sentences: the 550B model is better on every pair; the specialist reaches about 94% of its chrF with 6 times fewer tokens. | [`nvidia/README.md`](../nvidia/README.md) |

## What is real, and what is not yet

- **Real:** every Telegraph answer (routed asks paid from Truvian's escrow, each with a receipt and a signal hash), every chain read, and every verdict, recommendation and signed memo listed here.
- **Testnet:** Telegraph Season II settles in test USDC on Ethereum Sepolia. x402 payments settle on Base Sepolia.
- **Mainnet:** the ACP jobs below ran on Base with real USDC ($0.01 each), through agents registered on app.virtuals.io (still in Virtuals' unlisted sandbox stage).
- **Test inputs:** the deliverables in the verification cases were written for the run, and their task text says so. The exception is the USDC supply figure, a real answer gemini-3.1-pro-preview gave on 23 Nov. The decision briefs are written for the demo.
- **Demo fixtures:** the Truvian Demo Buyer and Truvian Demo Seller are Truvian's own test agents. The seller delivers the same real report correct, with the sanctions claim flipped, or with the registry claim left out, and says so in its delivery (`demoFixture: true`); Truvian's evaluator does not read that label. The agent model is Hunyuan when `HUNYUAN_API_KEY`, `HUNYUAN_BASE_URL` and `HUNYUAN_MODEL` are set; until then the fallback model is used and each memo names the model that ran (`llm.provider`, `llm.model`).

## Monad and NVIDIA (30 Nov 2026)

- **First paid ask on Monad:** ETH price, 0.02 USDC, transaction `0x8dc5e0c4c7b6c0a08a63ec350e0136ee9ba7c60ffd065d2fe420418d8165458c` (Monad testnet block 83963040); the Telegraph answer cost $0.01.
- **First report sold on Monad:** memo [`rxbIw6al`](https://truvian.xyz/api/work/rxbIw6al), Coinbase Global, Inc., PROCEED; $0.10 paid in transaction `0x71c4aa2720db853570fcef5250b085780a7917a7d4bd56e255e1f4a081a2542e`, $0.03 of Telegraph answers.
- **DeFi watch, first cycles:** [`monad/runs/`](../monad/runs). The chain checks rejected a TVL answered for another protocol and a USDC supply for "Ethereum" that was the all-chain total (69.4 billion against 45.2 billion on the contract). Finding: Spark paid 1.41 points more than Compound on USDC.
- **NVIDIA miner:** registered in transaction `0x034db79cc61748b55c51eeceeec2be520924eec443759130d806836aef973f02` (Ethereum Sepolia); first paid call through the node read all four fields, receipt `0xa8f7ea0b60165867c9ea2e04d801d2a0e06019a94269a62af44ed92bc59aeeb5`.
- **Not yet:** every Monad sale so far was bought by Truvian's own test client and watch agent; all of it is test USDC. The NVIDIA miner is in its 7-day grace period, so it has no rank, and from our servers it answers in about 15 to 20 seconds. Of NVIDIA's three use cases, "Performance-Based Intelligence Distribution" is not shown: it needs the rank.
- **A bug we shipped and fixed:** from 01:32 to 02:30 UTC on 30 Nov a wrong disconnect check made every paid ask on the gateway hang without settling. Nobody was charged.

## Enterprise Decision Assurance (Tencent)

The agent model reads the brief into a subject (who, where, which wallets). Truvian buys the sanctions screening and the registry record on Telegraph. When the registry has no usable record, or a record from another country, the agent proposes the company's full legal name or registering state, and Truvian buys that lookup and screens the full name for sanctions. A record found under a name the agent proposed always needs a person to confirm the identity: the agent can add evidence but never clear a counterparty on an identity it inferred. The rules decide; the agent then writes the case and cites each finding by rule id.

| Brief | Decision | What decided it | Cost | Memo |
|---|---|---|---|---|
| Approve a USD 250,000 prepayment to Garantex Europe OU (Estonia) | **DECLINE** | OFAC SDN and UN match; inactive in the Estonian registry. The brief called it "fully licensed". | $0.02, 2 answers | [wBBu-3JD](https://truvian.xyz/api/work/wBBu-3JD) |
| Sign a 3-year custody contract with Coinbase (Delaware) | **PROCEED** | Active registry record, no sanctions match | $0.02, 2 answers | [v5E-414S](https://truvian.xyz/api/work/v5E-414S) |
| Open a settlement account with "Circle" (United States) | **REVIEW** | The registry's record for "Circle" was French. The agent followed up with "Circle Internet Financial, LLC" (Delaware), found it active, screened that name too, and left the identity for a person to confirm. | $0.04, 4 answers | [QtaNDFfX](https://truvian.xyz/api/work/QtaNDFfX) |

Agent model: the memos above ran on a fallback model (`openai-compatible/gpt-6.1-sol`), about 700 to 1,300 tokens per investigation. Since 30 Nov it is Tencent Hunyuan, `tencent/hy4`, through OpenRouter and pinned to the Tencent provider, with its reasoning off (it could spend the whole token budget thinking; here it only reads and writes). [cez-LgYY](https://truvian.xyz/api/work/cez-LgYY): asked about Stripe, Inc., the registry returned STRIPE GLOBAL HOLDINGS INC., so the rules gave REVIEW and Hunyuan wrote "Do not sign yet". The first run on Hunyuan, [FDcRTBF_](https://truvian.xyz/api/work/FDcRTBF_), had passed that same holding-company record as Stripe, Inc., because one name contained the other; the registry rule now treats a record that only contains the name as a different entity until a person confirms it.

## Independent Enterprise Agent Verification (Tencent)

Run with `SHIELD_URL=https://truvian.xyz npx tsx src/scripts/commerce-cases.ts`; the record is [docs/commerce/verification-cases-2026-11-26.json](commerce/verification-cases-2026-11-26.json).

| Task | Deliverable | Verdict | Why | Memo |
|---|---|---|---|---|
| Vendor onboarding | Prose: "not sanctioned ... active and in good standing" | **REJECTED** | Both claims contradicted: OFAC SDN match, inactive registry record. The claims were extracted from the prose by the agent model. | [q6yjaOmw](https://truvian.xyz/api/work/q6yjaOmw) |
| Market research | Gemini's USDC supply, 33,246,830,704 | **REJECTED** | The chain shows 44,817,776,470.35; the Telegraph miner's cross-check agreed with the chain to 0.00 bps. | [4SpzhW8i](https://truvian.xyz/api/work/4SpzhW8i) |
| Treasury proof | ENS DAO timelock holds 2,435,008.157713 USDC | **ACCEPTED** | balanceOf at the run's block; the Telegraph miner agreed to 0.00 bps. | [VZMB3YqE](https://truvian.xyz/api/work/VZMB3YqE) |
| Supplier KYB | Sanctions only, the registry check skipped | **INCOMPLETE** | The one claim is confirmed, but the required registry record is not covered. | [jxbqkb4Q](https://truvian.xyz/api/work/jxbqkb4Q) |

Total Telegraph cost for the four: $0.05. Each fact is bought fresh for the verification, never reused from the work being checked.

**The rules.** REJECTED if any claim is contradicted. Otherwise INCOMPLETE if a required item is not covered or a claim is malformed. Otherwise REVIEW if any claim could not be verified. ACCEPTED only when every required item is covered and every claim is confirmed. On-chain claims are decided by the chain read (balances within 50 bps, supplies within 10 bps); the Telegraph answer is a cross-check, and a miner that disagrees is recorded as wrong. Sanctions and registry claims are decided by the Telegraph answer, with a second opinion from the next-ranked miner when the first is no evidence.

## Agent Commerce on Virtuals ACP

`acp/` runs one Truvian agent that sells `counterpartyDueDiligence` and evaluates other agents' jobs. Since 27 Nov it runs 24/7 on our server (systemd `truvian-acp`, see `acp/README.md`). Four ACP jobs ran on Base mainnet on 26 Nov 2026, each paid $0.01 in USDC:

| ACP job | What happened | Truvian's verdict | Memo |
|---|---|---|---|
| 83055 | Demo Buyer bought Truvian's due diligence on Coinbase, Inc. (US-DE); the buyer checked the memo's signature and completed the job | PROCEED (not sanctioned, active Delaware registration) | [yFfiYka5](https://truvian.xyz/api/work/yFfiYka5) |
| 83057 | Demo Seller delivered a correct report, Truvian evaluating | ACCEPTED, job completed | [Hehi_9kr](https://truvian.xyz/api/work/Hehi_9kr) |
| 83058 | Demo Seller delivered the sanctions claim flipped to "not listed" | REJECTED (contradicted by fresh evidence), job rejected | [pqnUapI_](https://truvian.xyz/api/work/pqnUapI_) |
| 83059 | Demo Seller left out the registry claim | INCOMPLETE (required item missing), job rejected | [DpzCNrrm](https://truvian.xyz/api/work/DpzCNrrm) |

Records: [acp/runs/2026-11-26T13-41-24-989Z.json](../acp/runs/2026-11-26T13-41-24-989Z.json) and [acp/runs/2026-11-26T15-47-40-998Z.json](../acp/runs/2026-11-26T15-47-40-998Z.json). Telegraph cost per evaluation: $0.01 to $0.02.

## The business

`GET https://truvian.xyz/api/business` returns the books: jobs, revenue, Telegraph cost, margin, by channel (free, x402, ACP) and by product. A due diligence report costs Truvian $0.02 to $0.05 in Telegraph answers (two answers, plus one per wallet checked) and sells for $0.05 over x402 or $0.10 on ACP. Free runs are booked at a price of 0, so the books show what they cost. Truvian's own test runs go through an internal key and are not booked as sales.

## Run it

```bash
npm run test:commerce                       # the rules, over live answers from memo rk43l_0A
COMMERCE_LIVE=1 npm run test:commerce       # a real report, then honest, flipped and partial deliveries (about $0.07)
npx tsx src/scripts/commerce-run.ts investigate "<decision brief>"
curl -X POST https://truvian.xyz/api/diligence -H 'content-type: application/json' \
  -d '{"entity":"Garantex Europe OU","jurisdiction":"Estonia"}'
```
