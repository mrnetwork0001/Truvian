# RPC assurance: is the chain data an institution reads actually right?

P2P.org use case **#49, Institutional Blockchain Infrastructure Assurance**,
and the evidence for **#48, Commercialisation of Institutional Blockchain
Intelligence** ([`PROVIDER.md`](PROVIDER.md)).

An institution that reports balances, settles transfers or reconciles
staking rewards reads the chain through someone's RPC endpoint. This probe
measures, on a schedule, whether those endpoints are fresh, correct,
complete, available and fast, and when they disagree it asks independently
ranked Telegraph miners which of them is right.

## What was measured

Three chains, Ethereum, Base and Arbitrum One. On each, every keyless public
endpoint that answered a discovery probe on 30 Nov 2026 (10 on Ethereum, 8 on
Base, 8 on Arbitrum) is measured every cycle; 16 more endpoints were tried
and failed it, and are listed in `src/rpcAssurance/providers.ts` and
[`discovery.json`](discovery.json) with what each answered (API key
required, HTTP 521/525, rate-limited on the first call, timed out, no
connection).

Per provider and cycle (about 30 small JSON-RPC calls, a provider's reads
200 ms apart):

| Dimension | How |
|---|---|
| Block freshness | `eth_blockNumber` from every provider at the same moment, three rounds 15 s apart. Lag is taken against the highest head, corrected for reply time (a slow reply is not counted as behind for blocks produced while it was in flight). |
| Finality view | `eth_getBlockByNumber("finalized")`: which finalized block each provider reports. The majority's is the reference block F. |
| RPC correctness | At F: the block (hash, tx count, state root), the receipt of one of its transactions (status, block, gasUsed, effectiveGasPrice, log count, and `l1Fee` on Base). At a state block S just below the head (Ethereum 8, Base 30, Arbitrum 240 blocks): block hash, ETH balance of WETH and of a quiet address, USDC `totalSupply()` and `balanceOf(USDC/WETH pool)` via `eth_call`. Each is judged against the majority of the providers that answered. |
| Archive truth | The same block, receipt, balance and supply reads through `src/truth` (Truvian's truth API): two archive endpoints run by different operators must agree, or there is no answer. |
| Data completeness | USDC `Transfer` logs over the 10 blocks ending at F, compared as a set (missing and extra entries); `eth_getLogs` range limits at 10, 50, 100, 1,000 and 10,000 blocks; whether the provider serves state at F. |
| Availability | Every call's outcome, classified: timeout, rate limited, unsupported (the plan declines: a range, archive state, a method), HTTP, RPC error. Availability leaves out range probes and unsupported requests. |
| Performance under load | A burst of 12 light calls, 4 at a time, on top of the reads; p50 and p95 over every successful call. |
| Independent check | On a spot audit (every third cycle) or a disagreement: a pinned Telegraph ask to the best-ranked miner that is not Truvian's (`ONCHAIN_TX_LOOKUP_GENERAL` for the sampled transaction's block, `WALLET_BALANCE_CHECK_GENERAL` for the quiet address), with the payment receipt and signal hash. |

Score per provider (0-100): availability 30, freshness 20, correctness 30,
latency 10 (p95 at or under 300 ms full, 3 s or more none), completeness 10.
The rules are pure functions in `src/rpcAssurance/score.ts`, tested without
the network in `src/scripts/test-rpc-assurance.ts`.

## Run it

```bash
npx tsx src/scripts/test-rpc-assurance.ts             # no-network tests
npx tsx src/scripts/rpc-assurance.ts --discover        # re-probe every candidate endpoint
npx tsx src/scripts/rpc-assurance.ts --no-telegraph    # one cycle, no paid asks
npx tsx src/scripts/rpc-assurance.ts --loop 11 --every 12 --audit-every 3 --max-asks 40 --max-usd 1.00
npx tsx src/scripts/rpc-assurance.ts --report          # summary.json, RESULTS.md, eval-material.json
npx tsx src/scripts/provider-profile.ts               # PROVIDER.md's numbers: miner 6194 on the node
```

Every cycle file in [`runs/`](runs/) is signed like a Shield memo: the
sha256 of its canonical JSON, signed by the memo key
(`signer` in each file; verify with `POST https://truvian.xyz/api/memo/verify`
or `verifyMemo` in `src/shield/memo.ts`).

## Results

See [`RESULTS.md`](RESULTS.md) (generated; every number comes from the signed
runs) and the findings below.

### Findings: 7 cycles, 30 Nov 2026 23:09 to 23:52 UTC

The run was meant to last a few hours; it was stopped after 7 cycles (43
minutes) to meet the hand-off. It is a short time series, not a long one.

- **No provider returned wrong data.** 84 judged reads per provider-chain at
  most (block, receipt, logs, five state reads per cycle): zero dissents on
  any chain. Truvian's archive-agreement truth (`src/truth`) agreed with the
  provider majority on all 84 of its reads. Every Telegraph check that
  answered confirmed the majority (below).
- **The failures are availability and completeness, not correctness.**
  1RPC answered nothing after its usage limit was reached during cycle 1, on
  all three chains (210 rate-limited calls each; its errors also showed it
  relays to Nodies and gateway.fm). OnFinality (Base) answered 13.7% of
  calls, MeowRPC (Arbitrum) 21.8%, drpc (Ethereum) 44.5%, thirdweb 54-65%
  on every chain; MEV Blocker timed out on 29 calls (84.3%). ZAN refuses
  `eth_call` and `eth_getLogs` to keyless callers with HTTP 200 and a plain
  text error.
- **State older than a few minutes is not guaranteed.** On Arbitrum,
  PublicNode refused even the state block 240 blocks (one minute) below the
  head ("Archive requests require a personal token") and drpc answered
  "Unknown state"; both, and MeowRPC, could not serve state at the finalized
  block. An institution reporting positions at a finalized block on Arbitrum
  could not use them.
- **`eth_getLogs` range limits differ by three orders of magnitude**:
  Blast API and BlockRazor 10 blocks, 1RPC 50 (its own message), Nodies 50,
  drpc 100, thirdweb 1,000, PublicNode 1,000 (Ethereum) to 10,000 (Base),
  Arbitrum Foundation and MEV Blocker 10,000 or more. Base's own endpoint
  rate-limited every `eth_getLogs`.
- **Finality is not one number on Base.** The majority finalized block was
  164 to 225 minutes behind the head; in 2 of 7 cycles no finalized block had
  a majority, and PublicNode (3 cycles) and Nodies (1) reported a finalized
  block 1,994 blocks (66 min) older than the majority's. Ethereum (14-18 min)
  and Arbitrum (13-18 min) had no split.
- **Freshness**: Ethereum and Arbitrum providers were within tolerance in
  almost every round. On Base, OnFinality, when it answered, reported a head
  3 to 5 blocks (6-10 s) above the other seven after the reply-time
  correction, so they are marked behind in 24-48% of rounds; whether
  OnFinality serves a pre-confirmation head was not established.
- **Telegraph as an independent checker**: 21 checks, $0.18 of test-USDC
  escrow. 12 answered checks on the transaction block and the quiet
  address's balance all confirmed the provider majority, on all three chains
  (ChainWire/zk-txcontext and zk-txbrief for `ONCHAIN_TX_LOOKUP_GENERAL`,
  TxLens for `WALLET_BALANCE_CHECK_GENERAL`). In cycle 4 the node refused
  all three pinned asks to the rank-1 tx-lookup miner ("request is predicted
  to fail", HTTP 422, not charged); from cycle 7 the probe asks the next
  ranked miner instead. The rank-1 `TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL` miner
  (Circle Stable Supply) answered about 69.29 billion for "USDC on
  Ethereum", "on Base" and "on Arbitrum One" alike, Circle's all-chain
  figure, while the chains' own `totalSupply()` read 45.08 billion, 4.23
  billion and 2.54 billion: an answer to a different question.

Caveat: all reads came from one client IP that other Truvian agents shared
the same evening, so per-IP rate limits (drpc, thirdweb, 1RPC) may be
stricter here than for a dedicated client. Cycles 1 and 2 used a mid-call
head correction (the conservative one from cycle 3 on), and in cycles 1 to
3 ZAN's text refusals were recorded as "rpc undefined" (23 calls, counted as
RPC errors).

