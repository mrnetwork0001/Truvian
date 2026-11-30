# Truvian on-chain truth: an institutional blockchain-intelligence provider on Telegraph

P2P.org use case **#48, Commercialisation of Institutional Blockchain
Intelligence**. What Truvian's on-chain miner sells, how the node ranks it,
the evaluation material it contributes, and what can and cannot be shown
about who buys it. Every number here is read from the Telegraph node's own
free APIs by `npx tsx src/scripts/provider-profile.ts`, which writes
[`provider-6194.json`](provider-6194.json) signed with the memo key.

## What it sells

Registration **6194** on the Telegraph Diamond, node id **8453** (the id a
pinned ask takes), slug `truvian-onchain-truth`, served at
`https://miner.truvian.xyz`, **$0.01 an answer**, active since 25 Nov 2026.
Six intents, each an exact reading of public chain state anchored to one
block, never an estimate:

| Intent | What an institution gets |
|---|---|
| `ONCHAIN_TX_LOOKUP_GENERAL` | A transaction's inclusion block, status, sender, recipient and value, with the true total fee (OP-stack L1 data fee included); `pending` and `not_found` are said, never guessed. |
| `CRYPTO_TRANSFER_VERIFY_GENERAL` | Whether a transfer settled, its confirmations, fee (burned base fee, L1 fee) and the token amounts moved: settlement evidence for treasury and custody operations. |
| `WALLET_BALANCE_CHECK_GENERAL` | Native or ERC-20/SPL balance of an address or ENS name, decimals applied, anchored to a block: position reporting. |
| `TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL` | An ERC-20's (or SPL mint's) supply at a block: stablecoin and collateral reporting. |
| `LIQUIDITY_DEPTH_VERIFY_GENERAL` | A DEX pool's USD liquidity from its on-chain reserves at one block (prices from DefiLlama, checked against GeckoTerminal): DeFi position risk. |
| `GAS_PRICE_GENERAL` | `eth_gasPrice` at an explicit block with base fee, priority-fee percentiles and the L1 base fee on OP-stack chains. |

Chains: Ethereum, Base, Arbitrum One, OP Mainnet, Polygon, BNB Smart Chain,
Avalanche C-Chain, X Layer, two testnets, and Solana wallets and mints.

## How the node ranks it

Read from the node on 30 Nov 2026 at about 23:55 UTC (latest scored epoch
90; `provider-6194.json` holds epochs 80 to 90):

| Intent | Rank, epoch 90 | Score | Best score | Of best | Ranked range, epochs 80-89 |
|---|---|---|---|---|---|
| `ONCHAIN_TX_LOOKUP_GENERAL` | 6 of 15 | 0.1529 | 0.1572 | 0.973 | 5 to 16 |
| `CRYPTO_TRANSFER_VERIFY_GENERAL` | 8 of 19 | 0.1503 | 0.1917 | 0.784 | 11 to 16 |
| `LIQUIDITY_DEPTH_VERIFY_GENERAL` | 9 of 20 | 0.1369 | 0.1787 | 0.766 | 9 to 18 |
| `TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL` | 7 of 12 | 0.1212 | 0.1829 | 0.663 | 6 to 12 |
| `WALLET_BALANCE_CHECK_GENERAL` | 7 of 8 | 0.1141 | 0.2137 | 0.534 | 3 to 8 |
| `GAS_PRICE_GENERAL` | 12 of 15 | 0.0633 | 0.1906 | 0.332 | 2 to 7 |

Scores are low for every miner (the leaders sit at 0.16 to 0.21). Its best
showing is transaction lookup, within 3% of the leader; gas price fell from
2nd (epoch 87) to 12th.


## Evaluation material it contributes

- **Transaction-lookup ground truth from the RPC assurance runs**
  ([`eval-material.json`](eval-material.json)): finalized transactions on
  Ethereum, Base and Arbitrum whose inclusion block every answering public
  provider, two archive endpoints of different operators (`src/truth`) and,
  where a spot audit ran, an independent ranked Telegraph miner gave
  identically, with the providers that failed to answer named. They are
  exact test cases for `ONCHAIN_TX_LOOKUP_GENERAL` (scored field
  `block_number`).
- **Provider disagreement and failure cases** from the same runs
  ([`RESULTS.md`](RESULTS.md), "Discrepancies"): what a miner that reads one
  public endpoint would have answered wrongly or not at all.
- **The truth API** (`truth.truvian.xyz`, `src/truth/`): every answer agreed
  by two archive endpoints run by different operators, the reference our
  evaluation-pool truth sources serve.

Not done: this material has not been uploaded to the node's evaluation pool
(`POST /api/evalpool/submissions` must be signed by the contributor wallet,
and this work made no wallet signature).

## Who consumes it

- The node's catalog reports **`total_requests_served: 181`** for the miner
  since its registration on 25 Nov 2026 (read 30 Nov, about 23:55 UTC).
- The node does not say who sent them. Truvian's own Shield desks, its
  tests and the node's validation traffic all reach the miner, and none can
  be told apart from an outside buyer through the public APIs.
- The miner wallet's ledger account on the node
  (`/v1/ledger/account/0xcd0a…3c02`) reads 0 credited and 0 charged, so it
  does not record miner earnings either.
- **So external consumption cannot be determined, and none is claimed.**
  The request log the miner keeps on its server would settle it; it was not
  read for this write-up.

Consumption by outside applications in this work is the other direction:
the RPC assurance probe is itself an autonomous agent consuming independent
Telegraph providers (21 checks, $0.18, every receipt in `runs/`). That is
Truvian buying, not anyone buying from Truvian.

