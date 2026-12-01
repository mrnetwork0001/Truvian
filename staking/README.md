# Staking assurance, allocation and incident intelligence (P2P.org #45, #46, #47)

Three P2P.org use cases for Telegraph Season II, built on public chain data
and the protocols' own APIs. Every run writes a dated JSON file to
[`runs/`](runs/), signed like a Shield memo (sha256 of the canonical JSON,
signed by the memo key; `signer` in each file). Every Telegraph purchase in a
run file carries its miner, payment receipt and signal link.

| # | Use case | Script | Run file |
|---|---|---|---|
| #45 | Institutional Staking Reward & Performance Assurance | `src/scripts/staking-assure.ts` | `runs/assure-*.json` |
| #46 | Institutional Staking Allocation Intelligence | `src/scripts/staking-allocate.ts` | `runs/allocate-*.json` |
| #47 | Validator Reliability & Incident Intelligence | `src/scripts/validator-incidents.ts` | `runs/incidents-*.json` |

```bash
npx tsx src/scripts/test-staking.ts                     # no-network tests
DOTENV_CONFIG_PATH=/path/to/.env npx tsx src/scripts/staking-assure.ts --epochs 225 --baseline 600
DOTENV_CONFIG_PATH=/path/to/.env npx tsx src/scripts/staking-allocate.ts
DOTENV_CONFIG_PATH=/path/to/.env npx tsx src/scripts/validator-incidents.ts
```

`--no-telegraph` runs without paid asks; `staking-assure.ts --loop N
--every-epochs K` reconciles again each time K more epochs are finalized.
Finalized beacon and execution reads are cached in `staking/.cache/`
(gitignored), so a re-run of the same window asks the public endpoints
nothing new.

## Whose validators, and how we know

**P2P.org's Lido validators, identified on chain.** Lido's curated staking
module, `NodeOperatorsRegistry` at
[`0x5503…28d5`](https://etherscan.io/address/0x55032650b14df07b85bF18A3a3eC8E0Af2e028d5),
names operator 2 **"P2P.org"** (`getNodeOperator(2, true)`, reward address
`0xfeef…c6FD`) and holds the BLS public key of every validator P2P.org
submitted (`getSigningKeys`). All 12,919 deposited keys exist on the beacon
chain with Lido's withdrawal credentials (`0x01…b9d7…293f`, Lido's
WithdrawalVault), which is what a Lido deposit produces. On 1 Dec 2026, 686 of
them were active and 12,233 exited and withdrawn.

These are only the validators P2P.org runs **for Lido**. P2P.org runs many
more for its own clients; those are not attributable from public data
without P2P.org's list, so they are not claimed here.

For #46, P2P.org's validators on other networks were found the same way,
from what each chain itself publishes: on Solana, the vote accounts whose
on-chain validator-info (Config program) names P2P.org and links p2p.org;
on Cosmos Hub, the bonded validator with moniker "P2P.org"; on Polygon, the
staking API's validator 162 "P2P.org 0% Fee". Validator-info and monikers
are self-declared by the operator.

## Data sources

| Source | What it gives | Limits found (1 Dec 2026) |
|---|---|---|
| PublicNode beacon API (`ethereum-beacon-api.publicnode.com`, Lighthouse v8.3.3) | head and finalized state: validator records, balances, committees, Lighthouse participation totals; every historical block and header | older states refused (HTTP 403); rewards routes refused |
| QuickNode's public documentation endpoint (`docs-demo.quiknode.pro`, Lighthouse v8.3.3, archive) | attestation rewards per epoch (ideal and actual), block rewards, proposer duties and balances at any past slot, past finality checkpoints | 1-5 s a call; we ask at most 3 at a time |
| PublicNode execution RPC (`ethereum-rpc.publicnode.com`) | blocks with withdrawals, receipts, Lido and Rocket Pool contract reads | no archive state ("Archive requests require a personal token") |
| beaconcha.in API | not used | every route now needs an API key (HTTP 401) |
| Lido APIs | stETH APR (`eth-api.lido.fi`), withdrawal-queue time (`wq-api.lido.fi`) | |
| Rocket Pool API, Marinade API, DefiLlama yields | rETH APR, mSOL 30-day APY, DEX pool liquidity | |
| Solana RPC (`api.mainnet-beta.solana.com`) | vote accounts, supply, inflation, block production, epoch timing, validator-info | |
| Cosmos Hub LCD (`cosmos-rest.publicnode.com`) | staking params, inflation, pool, supply, validators, signing info | |
| Polygon staking API, StakeManager and RootChain on Ethereum | validators, uptime, checkpoint timing, withdrawal delay | |

## #45 Reward & performance assurance: P2P.org's Lido validators

**Run:** [`runs/assure-2026-12-01T20-34-32-480Z.json`](runs/assure-2026-12-01T20-34-32-480Z.json).
Window: 225 finalized epochs (one day), epochs 492823-493047, 30 Nov 19:47
to 1 Dec 19:47 UTC; balances read at slots 15770368 and 15777568. Set: the
686 P2P.org Lido validators active through the whole window. Baseline: 600
validators drawn at random (seeded by the window's first epoch, so the draw
is reproducible) from all validators active through the window.

Method, per validator and epoch: the archive node's attestation rewards give
the **ideal** reward for the validator's effective balance and the **actual**
reward paid; a vote with neither timely source nor timely target credit is a
**missed attestation**. Proposals: the epoch's proposer duties, whether the
slot has a block, its consensus reward (block rewards route) and its
execution reward to Lido's EL rewards vault (builder payment or priority
fees, from the block and its receipts). Balance reconciliation per
validator: `end - start + withdrawals` must equal `attestation rewards +
proposer rewards` (withdrawals read from every execution block of the
window, 7,167 blocks, 114,672 withdrawals). Lido's reported counts are read
from its registry and compared with each key's beacon record at the
AccountingOracle's last reference slot.

| Check | P2P.org (686 validators) | Network sample (600) |
|---|---|---|
| Attestation duties | 154,350 | 135,000 |
| Missed attestations | **0** (0.000%) | 1,442 (1.068%) |
| Effectiveness (actual / ideal reward) | **99.847%** | 98.234% |
| Rewards lost to imperfect votes | 0.001928 ETH | n/a |
| Proposal duties (expected from stake share) | 0 (3.56 expected; P(0) = 0.028) | 1, produced |
| Balance reconciliation to the gwei | **685 of 685** outside the sync committee | not read |
| Sync committee member 2386828 | residual 0.182619 ETH = 98.8% of full participation (25,670 gwei a slot x 7,200 slots) | |
| Realised consensus rate, gross | 2.392% a year | |

**Reported figures against the chain:**

| Reported by | Figure | Chain evidence | Result |
|---|---|---|---|
| Lido registry, `getNodeOperator(2)` | 12,919 deposited | 12,919 keys on the beacon chain, all with Lido's withdrawal credentials | match |
| Lido registry (AccountingOracle) | 12,233 exited | 12,233 keys with exit epoch at or before reference epoch 492974 | match |
| Lido registry summary | 0 stuck | no slashed key; 686 active, 12,233 withdrawn | consistent |
| Lido API (`eth-api.lido.fi`) | stETH APR 2.275% last, 2.298% 7-day SMA, after Lido's 10% fee (2.554% gross equivalent) | P2P set's consensus-only rate 2.392%; no P2P proposal in the window, so its execution share is 0 here | compared, not judged: one day holds too few proposals |
| Telegraph `VALIDATOR_PERFORMANCE_VERIFY` (scored field `effective_balance`, gwei) | 6 answers on 3 validators | finalized effective balance | 5 exact; Nightshift (914018) answered `32` for 32,000,000,000 gwei (ETH, not the gwei the field asks for) |

The Telegraph checks covered an active P2P.org validator (319944, 32 ETH),
an exited one (2373555, 0) and a compounding network validator (1117584, 43
ETH): ReferenceForge (routed, all three), PublicNode effective balance
(1900999023) and VerifyWire (793777) were exact. 6 asks, $0.06.

What the run shows: over this day P2P.org's Lido validators missed no
attestation at all and earned 99.85% of the ideal, 1.6 points above a random
network sample, and every balance change reconciles exactly to the rewards
the beacon chain reports. Two discrepancies were found, neither P2P.org's
fault: no proposals at all in a day where 3.56 were expected (bad luck, 2.8%
likely), and one Telegraph miner answering in the wrong unit.

## #47 Incident intelligence: real incidents reproduced from beacon data

**Run:** [`runs/incidents-2026-12-01T20-23-56-904Z.json`](runs/incidents-2026-12-01T20-23-56-904Z.json).
Seven windows: one network-wide incident, four Lido operators' incidents,
two control windows with nothing reported. The catalog with each write-up's
URL, date and quoted figures is `src/staking/incidents.ts`. For each window
the script reads, for the epochs of the window (three before, one after):
the attestation rewards of the operator's validators (P2P.org's for the
network incident: its exposure) and of a 600-validator random sample; every
slot's block; the finality distance at each epoch; proposer duties; and
slashed keys (slash epoch from the beacon record).

| Incident (write-up) | What the beacon chain shows | Measured loss vs reported |
|---|---|---|
| Loss of finality, 12 May 2023 ([ethresear.ch](https://ethresear.ch/t/cascading-network-effects-on-ethereums-finality/15871)) | 152 of 320 slots without a block (reported: median 15.5 of 32); up to 12 epochs since finality; 2 of 6 P2P.org proposals missed | P2P.org exposure (7,391 validators): 0.826 ETH; no loss reported |
| Launchnodes slashing, 11 Oct 2023 ([Lido forum](https://research.lido.fi/t/slashing-incident-involving-launchnodes-validators-oct-11-2023/5631)) | **20 slashed** at epoch 234936 (15:50:47 UTC; reported 20, first seen 15:53); the cohort active then was **2,582**, the number the write-up gives; 100% of them stopped attesting for 12 epochs | 0.53 ETH in the window vs 28.463 ETH reported (the report adds the slashing penalties and weeks of downtime) |
| Develp fleet, 14 Feb 2025 ([Lido forum](https://research.lido.fi/t/post-mortem-develp-fleet-downtime-2025-02-14/9657)) | 100% of 7,905 validators missed, 9 epochs elevated (about 58 min; reported 12:15-13:38), 2 of 3 proposals missed | **1.274 ETH vs 1.323** reported (96%) |
| Staking Facilities, 8 Jun 2025 ([Lido forum](https://research.lido.fi/t/post-mortem-staking-facilities-downtime-2025-06-08/10257)) | 44.1% of 7,422 (3,276; reported "roughly 3200") for 8 epochs (51 min; reported 50); **3 of 4 proposals missed** (reported 3) | **0.660 ETH vs 0.7171** reported (92%) |
| Launchnodes DC outage, 14 Feb 2026 ([Lido forum](https://research.lido.fi/t/post-mortem-launchnodes-dc-outage-14-february-2026/11303)) | up to 75.1% of 7,014 (5,267; reported 5,572) for 20 epochs, 2 of 4 proposals missed | 1.367 ETH vs 3.836 reported (36%; our window ends one epoch after 23:24, and missed proposals are valued at the next block's consensus reward only) |
| Control: Staking Facilities, 1 Jun 2025 | 0 missed in 7,422 validators | 0.004 ETH |
| Control: the network, 20 Nov 2025 | sample peak 1.3%, 7 of 352 slots empty | 0.004 ETH (P2P.org) |

Measured loss is the attestation rewards lost against the ideal plus, for
each missed proposal, the consensus reward of the next produced block; the
execution value of a missed block is not estimated, so it is a floor.

**Diagnosis, scored against the write-ups** (one point each for scope and
kind, one for naming the root-cause client where the write-up names one;
17 points over 7 windows):

| Method | Points | Scope right | Kind right |
|---|---|---|---|
| Rules over beacon features | 13 / 17 (0.765) | 7 / 7 | 6 / 7 |
| Hunyuan hy4 on the same features | **14 / 17 (0.824)** | 7 / 7 | 6 / 7 |
| Hunyuan hy4 + Telegraph news | 12 / 17 (0.706) | 7 / 7 | 5 / 7 |

All three got scope right everywhere and raised no false alarm on the two
controls. The rules cannot name a client or tell a failed upgrade from a
hardware fault (Develp scored 1 of 3). Hunyuan alone named Prysm for May
2023 and called Develp an operator change (right) but called the Staking
Facilities hypervisor crash an operator change (wrong). **Telegraph news did
not help here:** the 14 `NEWS_SEARCH_GENERAL` answers (LiveCert, routed;
NewsWire, pinned) found no article about any of these incidents (LiveCert:
"No news articles covering …"; NewsWire returned empty briefs), and with
those answers in its prompt Hunyuan dropped the Prysm attribution and the
Develp call. Operator post-mortems live on Lido's forum, which these news
miners do not index. 14 asks, $0.14, every receipt in the run file.

Known limit found by this run: in the May 2023 window the chain was in an
inactivity leak (no finality for more than 4 epochs), where no vote earns a
reward, so the run read those epochs as 100% missed for both the sample and
P2P.org. The fix (leak epochs are counted but not classified) is in
`src/staking/assure.ts` and tested; the run file was not regenerated. The
Fusaka/Prysm window of 4 Dec 2025 (epochs 411439-411480) is in the catalog
but was not reproduced in this run, for time.

## #46 Allocation intelligence across Ethereum, Solana, Cosmos Hub and Polygon

**Run:** [`runs/allocate-2026-12-01T20-49-21-246Z.json`](runs/allocate-2026-12-01T20-49-21-246Z.json)
(1 Dec 2026, 20:49 UTC). Every input is in the run's `facts` list with the
URL or contract call it came from. An earlier run the same evening,
[`allocate-2026-12-01T20-40-58-941Z.json`](runs/allocate-2026-12-01T20-40-58-941Z.json),
is kept: its Solana vote-credit ratio (25.3) was wrong, because vote credits
on this RPC grow with stake; the re-run compares credits per SOL staked.

Score per option, 0-100: real yield 35% (reward net of the asset's own
issuance; 6% real is full marks), exit 25% (protocol exit time, or one day
when an LST has $50M+ of DEX liquidity; 30 days is zero), decentralization
15% (Nakamoto coefficient / 20, halved when one protocol holds over 20% of
stake), operator performance 15%, protocol risk 10%. Policy: exit within 30
days, at most 40% in one network, weights proportional to score squared.

| Option | Reward | Issuance | Real yield | Exit | Concentration | P2P.org performance | Score | Weight |
|---|---|---|---|---|---|---|---|---|
| SOL, native with P2P.org | 4.96% (inflation / staked share x (1 - 7% commission); no MEV) | 3.53% | 1.38% | 1.08 days (one epoch) | Nakamoto 18; P2P.org 1.33% of stake | vote credits per SOL 1.007x the median; 0 skipped of its leader slots (cluster 0.08%) | **70.6** | 18.3% |
| POL, delegated to P2P.org | 2.81% (1% of 10.76B POL supply over 3.83B staked; 0% commission) | 2% | 0.80% | 0.84 days (80 checkpoints x 908 s measured) | Nakamoto 32 | uptime 100% (median 100%) | 68.9 | 17.5% |
| SOL via Marinade mSOL | 5.16% (30-day APY) | 3.53% | 1.57% | 1.08 days; $2.4M DEX liquidity | Nakamoto 18 | not measured | 64.3 | 15.2% |
| ETH, native, P2P.org-run | 2.55% (Lido SMA grossed up; before any operator fee) | n/a | 2.55% | 10.9 days (exit queue 7.9 + 1.1 withdrawability + half a 3.7-day sweep) | n/a | 1.016x the network sample's effectiveness (#45) | 63.3 | 14.7% |
| ETH via Lido stETH | 2.30% (7-day SMA) | n/a | 2.30% | 4.65 days queue; $193M DEX liquidity | Lido = 21.8% of active stake | not measured | 58.8 | 12.7% |
| ATOM, native with P2P.org | 14.13% (10% inflation x 0.98 / 63.8% bonded x 0.92) | 10% | 3.75% | 21 days | Nakamoto 3; P2P.org 1.08% | signed 99.99% of the slashing window | 56.6 | 11.8% |
| ETH via Rocket Pool rETH | 1.84% | n/a | 1.84% | 10.9 days: rETH collateral for instant burns was 0.00000008 ETH; $13.9M DEX liquidity | n/a | not measured | 51.7 | 9.8% |

Measured along the way: Ethereum's entry queue held 511,737 ETH of pending
deposits; Polygon's checkpoint-formula reward estimate (3.76%) is 34% above
the emission-based one (2.81%), so the lower is used; Cosmos Hub's three
largest validators hold over a third of bonded ATOM.

**Telegraph specialists, competing:** `CRYPTO_YIELD_RATE_GENERAL` for stETH,
rETH and mSOL, one routed and one or two pinned asks each, judged against the
protocol's own published rate. The routed answers (Telegraph Sentinel Risk
Intelligence, 501) agreed with all three: 227 vs 229.84 bps (Lido), 184 vs
184.43 (Rocket Pool), 560 vs 515.56 (Marinade's 30-day APY; within 10%). The
protocol-named specialists did not answer: Lido stETH Staking Rate (200006,
both runs) and Marinade mSOL Staking Rate (200005, first run) returned
answers the node could not read into the field (billed $0.01 each); the
pinned Lido stETH APR (170002) and Rocket Pool rETH APR (170003) miners were
refused by the node ("no_compatible_miner", not billed), and in the second
run so was Marinade ("could not route this question now", not billed).

**Where sourced intelligence changed the assessment:** nowhere, by the rules,
in this run. `NEWS_SEARCH_GENERAL` (LiveCert routed, NewsWire pinned) per
network: Hunyuan read one change from the answers, "Solana's new inflation
proposals cut staking yield", status **proposed**, so it is recorded and not
applied (only live or scheduled changes move a score). LiveCert also wrote
that "Cosmos Hub inflation hit 12.7% in 2026"; the chain's mint module reads
**10.0%** at the time of the run, so the claim is contradicted by the primary
source and not used. NewsWire returned empty briefs for three networks. The
same rules do move scores when a change is live or scheduled (tested in
`test-staking.ts`). Both runs together: 30 asks, $0.25.

## Telegraph: every purchase

| Run | Asks | Answered | Cost |
|---|---|---|---|
| #45 assure, 20:34 UTC | 6 `VALIDATOR_PERFORMANCE_VERIFY_GENERAL` | 6 (5 exact) | $0.06 |
| #47 incidents, 20:23 UTC | 14 `NEWS_SEARCH_GENERAL` | 14 (none relevant) | $0.14 |
| #46 allocate, 20:40 UTC | 7 `CRYPTO_YIELD_RATE_GENERAL`, 8 `NEWS_SEARCH_GENERAL` | 11 | $0.13 |
| #46 allocate, 20:49 UTC | the same 15 | 11 | $0.12 |
| **Total** | **42** | **37** | **$0.45** |

Every purchase in a run file has its miner, mode (routed or pinned),
payment receipt hash, payer, paid registration, epoch and signal URL
(`https://devnode.telegraphprotocol.com/engine/v1/signal/<hash>`). Asks go
through `src/shield/telegraph.ts`, so Truvian's do-not-ask list applies;
Truvian's own miners are never asked. The budget is enforced across all run
files (`STAKING_TG_MAX_USD`, default $0.60). Hunyuan hy4 (OpenRouter, pinned
to Tencent, reasoning off) is the model in #47 (14 calls) and reads the news
into structured changes in #46.

## What is real

- **Real:** every validator, balance, reward, duty, block, withdrawal and
  slashing (Ethereum mainnet, read from public beacon and execution
  endpoints); Lido's registry and oracle reads; Lido, Rocket Pool, Marinade,
  DefiLlama, Solana, Cosmos Hub and Polygon figures, each with its source and
  read time in the run file; the incidents and what their write-ups report
  (URLs and dates in `src/staking/incidents.ts`); every Telegraph answer,
  receipt and cost; every Hunyuan answer.
- **Not P2P.org's own data:** P2P.org's validators are identified from
  Lido's registry (Ethereum) and from on-chain validator-info and monikers
  (Solana, Cosmos Hub, Polygon). P2P.org's validators outside Lido, its fees
  and its client reports are not public, so "provider-reported figures" here
  are Lido's registry, Lido's API and Telegraph miners, not P2P.org's.
- **Estimates, labelled as such:** Solana and Cosmos rewards are computed
  from inflation, staked share and commission (no MEV); Polygon's from the
  emission schedule in its docs; native ETH's from Lido's rate grossed up for
  Lido's fee; expected proposals from stake share; a missed proposal's value
  from the next block's consensus reward.
- **Judgement, not data:** the allocation weights and policy, and the
  diagnosis scoring scheme.
- **Simulated:** nothing.
- **Short windows:** #45 covers one day (225 epochs); one day holds too few
  proposals to judge execution rewards. #47 reproduces 7 windows; the Fusaka
  window is catalogued but not run.
