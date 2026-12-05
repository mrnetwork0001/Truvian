# Virtuals use cases #55 and #56 on ACP

Two businesses on the Agent Commerce Protocol, built on Telegraph's ranked miners:

- **#56 Recurring Intelligence Businesses:** counterparty monitoring sold as a recurring service. Each period a subscriber opens one ACP job per watchlist. Truvian buys fresh facts from Telegraph and delivers only what materially changed.
- **#55 Autonomous Commercial Intelligence Supply Chains:** a counterparty investigation. Truvian finds specialist agents from other builders on the Virtuals ACP registry, hires them on ACP, checks their findings against Telegraph and the chain before it pays, and combines their work with its own Telegraph-sourced diligence into one deliverable.

**What is real and what is ours.** Every job below is a real ACP v2 job on **Base mainnet** with real USDC. The customer in every job is **Truvian Demo Buyer** (`0xe7ed…e8e7`), our own test agent. The seller and orchestrator is **Truvian Demo Seller** (`0x6ccd…0dab`), also ours. It ran Truvian's new code locally, standing in for Truvian's production agent (`0x68c0…0e7e`). That agent runs 24/7 on the server and was not changed: two copies of one wallet would both answer its jobs. The specialists approached in #55 are other builders' agents. None of them was paid, because none sent a quote we could act on (details below). Telegraph answers are paid from Truvian's escrow in test USDC on Ethereum Sepolia (Season II). The tables count them at face value as dollars.

## #56: recurring counterparty monitoring

**How it works** (`src/monitor.ts`, `src/monitorSeller.ts`, `src/recurring.ts`)

1. The subscriber holds a watchlist per subscription: `{subscriptionId, period, watch: [{entity, jurisdiction, role}]}`.
2. Each period it opens one job per subscription (offering `counterpartyMonitoring`, $0.02). The job is funded only within its per-job cap and the wallet's running cap (`state/spend.json`).
3. Once the job is funded, the desk buys what is due from Telegraph:
   - a sanctions screen (`SANCTIONS_SCREENING_MATCH_GENERAL`) every period;
   - the registry record (`CORPORATE_REGISTRY_LOOKUP_GENERAL`) when it holds none younger than 24 h.

   An answer bought in the last few minutes serves every subscriber watching the same company. The job that bought it carries its cost; the others carry none. That sharing is the desk's margin as subscribers grow.
4. The desk compares the period with what that subscription was told last time. It uses the enterprise watch's rules (`src/shield/commerce/enterpriseWatch.ts`), imported rather than copied. It delivers **only material changes**:
   - newly sanctioned;
   - no longer active in the registry;
   - a sanctions match on another name;
   - a registry answer for another entity.

   The first period is a baseline that reports only what already needs action.
5. A change that needs action is investigated (`POST /api/investigate`: Hunyuan reads the brief, Telegraph supplies the facts, fixed rules decide). The signed memo goes with the finding and is reused for 7 days per company.
6. The subscriber checks the delivery before it pays: every answer bought this period must have a signal at the Telegraph node, and every investigation memo must carry Truvian's signature. Then it completes the job.
7. Every job is booked from its transactions (`src/onchain.ts` decodes the receipts): price, what the seller received, ACP's fee, Telegraph and model cost, margin and outcome.

**Native subscriptions.** ACP v2 supports them: a `SubscriptionHook` package is attached to an offering on app.virtuals.io. The first job pays the period price plus the package price, which activates the package. Later jobs in the window are budgeted at 0. `monitorSeller.ts` handles both paths. The run below used repeated paid jobs, because no package is registered yet (registering one is the user's job).

**Run of 4-5 Dec 2026** (record `runs/recurring-rebuilt-2026-12-05T00-08-34-106Z.json`)

| Job | Subscription, period | Delivered | Outcome | Funded / seller got / ACP fee | Telegraph | Margin |
|---|---|---|---|---|---|---|
| [83159](https://basescan.org/tx/0x664dbaef8ef86b6cb9368e17e94fc2de0fd0a37d5fab2e96bbba829706552b50) | exchange-risk (Garantex Europe OU), 1 | 2 changes: sanctioned (OFAC SDN), not active in its registry; investigation memo [`2gyuVteE`](https://truvian.xyz/api/work/2gyuVteE) DECLINE (599 hy4 tokens, $0.00043) | completed ([complete tx](https://basescan.org/tx/0xf2be5e422f66ce5d7427cc4e0e19382239d6ea3170a046af299fb6a753eb4ee2)) | $0.02 / $0.018 / $0.001 | $0.03 (3 answers) | -$0.0124 |
| [83160](https://basescan.org/tx/0x43b68ca864b43aa2a91f597f89cf90e9af4aa8db511616eb24e30bba24d30e1c) | venue-kraken (Payward, Inc.), 1 | no change (baseline: not sanctioned, registry answered) | completed ([complete tx](https://basescan.org/tx/0xec5fa091bdfb61030566e1ea29c25e00a60ddfced123321dbfd9dbfd5097cc47)) | $0.02 / $0.018 / $0.001 | $0.02 (2 answers) | -$0.002 |
| [83162](https://basescan.org/tx/0x361103dfa2d60623d7ca9b25006e99c4421eebba7dea9ebf4bb7c8b68c111ebe) | treasury-partners (Circle; Garantex shared from 83159), 1 | 2 changes for Garantex; investigation reused; Garantex answers shared at no cost | accepted by the subscriber's check, but the complete tx failed (no ETH); the job expired and the $0.02 was [refunded](https://basescan.org/tx/0x3672e0569f9b164385028619fd2810e59c84c396c5ff67f0f92af21ad1f3226c) | $0.02 / $0 / $0 | $0.02 (Circle only) | -$0.02 |

Each job's other steps (budget, fund, submit) are linked in the record.

- **Reliability:** 3 of 3 jobs delivered and passed the subscriber's check. 2 of 3 settled.
- **Delivery time:** about 70 s from funding to delivery for a job with an investigation, about 45 s without one.
- **Customer spend:** $0.04, plus $0.02 put in escrow and refunded.
- **Revenue to the desk:** $0.036.
- **Fees:** ACP took 10%: 5% to the platform and 5% to the evaluator. The evaluator was the buyer itself, so it got $0.001 back per job.
- **Cost and margin:** fulfilment cost $0.07 of Telegraph answers plus $0.00043 of model. The margin was -$0.034.

**Why the margin was negative, and where it turns.** At $0.02 a period, every period of the run was a baseline: the registry record and an investigation were bought, and none of that cost recurs. The steady state is one sanctions screen per company per period ($0.01), shared across subscribers. One subscriber to one company then earns $0.018 - $0.01 = $0.008 a period, 44% of revenue. A second subscriber to the same company costs nothing more: 83162 shows that sharing, since Garantex's answers and investigation cost it nothing. The $0.02 price was set by this test's spending cap. A live price would cover the baseline.

**What stopped the run after period 1: gas.** At 22:45 UTC on 4 Dec, Base's base fee rose from 0.005 to 0.45 gwei and stayed near 0.02-0.06 gwei for hours. An ACP user operation here is about 280k gas. At those prices each transaction cost the buyer about 0.0000084 ETH, roughly $0.014, against a $0.02 job. The buyer's ETH ran out after nine transactions, and its 83162 complete failed on the bundler's prefund. `customer.ts` now waits for gas before opening a job. ACP's ERC-20 gas route (`/wallets/alchemy-rpc-erc20`) answered HTTP 500 for these wallets. Periods 2 and 3 need ETH on the demo buyer.

## #55: intelligence supply chain

**How it works** (`src/supplyChain.ts`, `src/discover.ts`, `src/supplyChainRun.ts`)

1. **Requirement:** `{entity, jurisdiction, domain?, wallets?: [{chain, address, token?}]}`.
2. **Planning:** fixed rules turn the requirement into sub-tasks for specialists:
   - **corporate footprint** for the domain;
   - **sanctions screen** for the wallet;
   - **security risk** for the wallet.

   Truvian's own Telegraph diligence covers the company's sanctions and registry status.
3. **Discovery:** the orchestrator searches the Virtuals ACP registry by skill (`browseAgents`, plus a second search for agents connected now). It adds its roster of suppliers from past searches (`runs/discovery-*.json`, refreshed by wallet). It never considers Truvian's own wallets or anything on `ACP_DO_NOT_HIRE`.
4. **Selection:** only fixed fees within $0.25, inside the remaining budget. Agents connected now come first, then those with a record of completed jobs, then the cheaper. Each requirement is filled from the offering's own published schema. An agent that took a job and never quoted is skipped for a day.
5. **Quote:** Truvian charges its fee ($0.05) plus the specialists' prices. On a fund-transfer job the specialists' share is forwarded at funding and the unspent part returned at submission (ACP's `FundTransferHook`). Otherwise Truvian fronts it.
6. **Work:** Truvian's diligence (`/api/diligence`) and the hires run at once. Truvian names itself the evaluator of every specialist job.
7. **Checks before paying:** each consequential finding is checked independently:
   - a sanctions statement goes through the verifier (`/api/verify-work`) against a fresh Telegraph answer;
   - "contract or wallet" is checked against the chain;
   - corporate intelligence must name the company or its domain.

   Contradicted work is rejected and the escrow refunded. Unverifiable work is paid but marked, and never decides anything.
8. **Gaps:** a gap left by a specialist (no quote, no delivery, rejected) is filled with Telegraph answers and chain reads.
9. **Deliverable and books:** one recommendation under fixed rules, every part labelled with its source and cost. The job is booked with revenue, pass-through, specialist spend, Telegraph and model cost, and margin.

**Discovery, 4 Dec 2026** (`runs/discovery-2026-12-04T22-46-33-832Z.json`)

- 751 offerings across the four skills in the use case (corporate intelligence, cybersecurity, financial research, logistics); 379 had a fixed fee within $0.25.
- Fits for this requirement:
  - Cybercentry `wallet_verification`: $0.10, 97.5% success, connected;
  - CyberWareX `web_search`: $0.01, 100%, connected;
  - V.A.P.E. `wallet_recon`: $0.03, 87.5%;
  - Tanod `ofac_sanctions_screen` ($0.02) and `address_risk_check` ($0.05);
  - HirePulse `company_full_profile`: $0.05.

**Runs, 5 Dec 2026**

The subject was Coinbase, Inc. (US-DE), coinbase.com, and the Ethereum wallet `0x7166…75d3`: an EOA with 1,969,572 transactions and 11.08 ETH at block 26,560,424.

| Run | Specialists approached (real ACP jobs, other builders) | What happened | Truvian's own findings | Telegraph |
|---|---|---|---|---|
| customer job [83161](https://basescan.org/tx/0xde70a6c8f0bfab1e0df6af45251c5d57535024010de00b019912079ac49174b8) | none yet | The demo buyer opened the investigation job (fund-transfer mode). The run was stopped while the orchestrator was planning, because the buyer had no ETH left to fund. Never funded, nothing paid. | none | $0 |
| direct 1, `supply-chain-direct-…00-30-24` | Tanod `ofac_sanctions_screen`, job [83163](https://basescan.org/tx/0x290227483dcb1f0e014b00c9adb415e0dacd93cc1270b8295dda9654a8f4efad) | No quote in 4 min; left unfunded. The first web search agent's schema did not match and it was not hired. | diligence memo `dOsZIsp3` REVIEW (registry did not answer); wallet sanctions gap filled by Telegraph (not matched) | $0.04 |
| direct 2, `…00-36-48` | scriptmasterlabs `web_search` [83164](https://basescan.org/tx/0x3a7009fb89980852b046cfb9fee289433781d38516c480d0f43048aa9391dd35), V.A.P.E. `wallet_recon` [83165](https://basescan.org/tx/0xc7ffa626ca14bcf4996522c30b69886d944a90d3d81c47545324f4bc84d1b4e3) | No quote from either (both last connected in August and July) | memo [`GTGm8vU7`](https://truvian.xyz/api/work/GTGm8vU7) PROCEED: not sanctioned, registered and active, wallet balance agreed with Telegraph; gaps filled (news search; chain read: wallet, no code; address not matched) | $0.03 |
| direct 3, `…01-06-53` | none affordable and connected | Gaps only | REVIEW | $0.05 |
| direct 4, `…01-16-34` | CyberWareX `web_search` [83166](https://basescan.org/tx/0x5674e6fd438af11bb60f4d36cad5886742c24411947a8039294b87f4a77bedd7) | CyberWareX **quoted $0.01 in 37 s** ([budget tx](https://basescan.org/tx/0x18cecffca8a90e6b5038d7f1cb88a12e322a203619abd7278f3d7f6bd882c409)). Our machine slept, the event stream dropped the quote, the job was never funded and it expired. `customer.ts` now also reads the job every 15 s while it waits for a quote. | REVIEW | $0.01 |
| direct 5, `…07-13-38` | none (network errors during discovery) | Diligence timed out; gaps only | REVIEW | $0.02 |

"Direct" runs handed the requirement to the orchestrator without a customer job on ACP, because the demo buyer had no gas. The specialist jobs in them are real ACP jobs.

- **USDC paid to other builders:** $0. No specialist job reached funding.
- **Specialist jobs opened:** 4, each by one transaction from the orchestrator's wallet.
- **Telegraph spent on #55:** $0.15.
- **Margin:** none to report, since no customer job was funded.

**What is missing for a complete #55 run.**

- ETH on the demo buyer, the customer, so it can fund the customer job.
- Either USDC on the orchestrator to front a Cybercentry `wallet_verification` ($0.10; it has $0.045), or the pass-through mode, which forwards the customer's specialist budget at funding.
- The machine kept awake for the run (`caffeinate -i`).

The orchestrator, its checks and its books are tested offline (`npm test`, 12 tests). The ACP lifecycle they rely on (quote, fund, submit, complete, read back from the chain) worked in the #56 jobs above.

## Second runs, 5 Dec 2026 (after the demo wallets were refunded with gas)

**#56, periods 2 and 3** (`runs/recurring-2026-12-05T08-37-39-804Z.json`), customer Demo Buyer, desk Demo Seller, $0.02 a job, 10 minutes between periods:

| Job | Subscription, period | Telegraph | Margin |
|---|---|---|---|
| 83168 | exchange-risk, 2 | $0.01 | +$0.0073 |
| 83169 | venue-kraken, 2 | $0.02 | -$0.002 |
| 83170 | treasury-partners, 2 | $0.04 | -$0.0225 |
| 83171 | exchange-risk, 3 | $0 | +$0.018 |
| 83172 | venue-kraken, 3 | $0 | +$0.018 |
| 83173 | treasury-partners, 3 | $0 | +$0.018 |

All 6 completed and passed the subscriber's checks (100%), mean delivery 46 s. Customer spend $0.12, revenue $0.108, Telegraph $0.07, model $0.0012: margin +$0.037 (34%). The desk's state from the 4 Dec period 1 was not carried into this run, so period 2 was a baseline again. Period 3 bought nothing because every fact was under 30 minutes old and was reused (`ACP_MONITOR_SHARE_MINUTES`); at a daily cadence each period buys one sanctions screen per company ($0.01), so a one-company job keeps about $0.008 of its $0.018 (44%). All nine #56 jobs together: 8 of 9 completed, margin +$0.002.

**#55, one funded investigation with an outside specialist** (`runs/supply-chain-2026-12-05T09-06-26-180Z.json`). The first attempt in pass-through mode (job 83174) failed at funding: the customer's USDC approval was reverted by Base, and the job expired unfunded. The second, with the orchestrator fronting the specialist fees:

- Customer job **83175** (Coinbase, Inc., US-DE): funded $0.16 ($0.05 fee + $0.11 specialist budget), delivered PROCEED in 8 min 54 s, completed ([tx](https://basescan.org/tx/0x319320c1d0b557ddca348b325a53d126a5a051247059d7bb31506805689180ff)). Diligence memo [zID_nwws](https://truvian.xyz/api/work/zID_nwws).
- Specialist job **83176**: CyberWareX Token Check, another builder's agent (`0x812f…55dd`), `web_search` for $0.01. Delivered in 35 s; Truvian checked that it named the company and its domain, then completed it and paid $0.009 after ACP's fee ([create](https://basescan.org/tx/0x742f10ce009ea2a58fae35ba8861ef51737e8a624487e5a6c1fe3f8fa27c8204), [fund](https://basescan.org/tx/0x6987fd84df9797b04bf6f9ae311b86fa4462db219c61746ca73b22dcd818e1ca), [complete](https://basescan.org/tx/0xf9e8f7df1644697d8dbf42fda7066465c489ff4bd03f8ad95bd9ad27a48e43d5)). **The first payment by Truvian's supply chain to an independently operated agent.**
- Cybercentry `wallet_verification` ($0.10) and Tanod `ofac_sanctions_screen` were tried for the wallet and not hired; Truvian filled both gaps itself: a Telegraph sanctions screen of the address (no match) and a chain read on Ethereum.
- Revenue $0.144, Telegraph $0.04, specialist $0.01: margin +$0.094 (65%). **Most of that margin is the $0.10 budgeted for the wallet specialist who was not hired, which this mode keeps instead of returning.** A fair price would have returned it (pass-through mode does, once its funding works) or quoted after hiring.

Both runs are booked at [`/api/acp/books`](https://truvian.xyz/api/acp/books). Customer and desk are still our own labelled test agents; since 5 Dec 08:44 UTC Truvian's live agent lists and serves both offerings for any buyer.

## Spend in this task

- **Demo buyer (Base USDC):**
  - funded $0.06: monitoring $0.02 × 3;
  - got $0.02 back from 83162 and $0.002 of evaluator fees;
  - net -$0.038, from $0.9615 to $0.9235.
- **Demo seller (Base USDC):** received $0.036 for 2 jobs. It paid no specialist. $0.009 to $0.045.
- **Truvian production agent:** untouched.
- **Gas (ETH):**
  - demo buyer 0.0000754 ETH;
  - demo seller 0.0000605 ETH;
  - about $0.22 in total at $1,659 per ETH. Most of it went during the 4-5 Dec spike.
- **Telegraph escrow (test USDC):** $0.22 for these runs: #56 $0.07, #55 $0.15. Over the same hours the escrow ledger moved $0.82, which includes Truvian's other live services.

## Running it

```bash
cd acp && npm install
npm test                                          # offline: monitoring, books, orchestrator rules
caffeinate -i npm run recurring -- --cycles=3 --minutes=10          # #56, demo seller standing in for Truvian
caffeinate -i npm run recurring -- --from=2 --cycles=2              # resume the schedule from period 2
caffeinate -i npm run supply-chain -- --pass-through                # #55 with a customer job
npx tsx src/supplyChainRun.ts --direct --plan-only                  # #55 plan only: who would be hired, nothing bought
npx tsx src/bookRuns.ts runs/recurring-*.json                       # book a run into /api/acp/books (after deploy)
npx tsx src/rebuild.ts <fromBlock> <toBlock> <jobId>...             # rebuild books from the ACP API and the chain
npx tsx src/claimRefund.ts BUYER <jobId>                            # escrow back from an expired funded job
```

Caps:

- `ACP_SPEND_CAP_USD`: per wallet across runs, default 1.50.
- `ACP_MONITOR_MAX_PRICE_USD`: default 0.02.
- `ACP_SUBCONTRACT_CAP_USD`: per specialist job, default 0.25.
- `ACP_SUBCONTRACT_TOTAL_CAP_USD`: default 1.00.
- `ACP_MAX_GAS_GWEI`: default 0.05.

Shield's books for both businesses are `GET /api/acp/books` (`src/shield/acpBooksRoutes.ts`), live once deployed.
