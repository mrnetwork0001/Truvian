# Institutional stablecoin treasury (Ethereum use case #51)

A treasury holding stablecoins needs to know, for each coin it holds and on
each chain: is it on its peg, how much exists, what it earns where it sits,
how much can actually be withdrawn or sold, who can redeem it with the issuer
and on what terms, what the issuer discloses about its reserves and how
recent that is, what it costs to move, and what is happening that it should
read about. Truvian's treasury desk answers each of these for **USDC, USDT,
DAI, USDS and PYUSD on Ethereum and Base**, buys the answers it can from
Telegraph's independently ranked miners, checks each against the chain, and
flags what is material for a portfolio: **act**, **watch**, **uncertain**
(information missing, stale or contradicted: investigate first) or **info**.

```bash
npx tsx src/scripts/treasury-report.ts           # live: Telegraph budget $0.45 (about 31 asks, $0.28), at most 2 in flight
npx tsx src/scripts/test-ethereum-cases.ts       # no network
```

Output: `treasury/runs/<time>/report.json`, signed with Truvian's memo key
(EIP-191 over the sha256 of the canonical JSON; check it with
`POST https://truvian.xyz/api/memo/verify`), and `report.md` for people.

## How each fact is established

| Fact | Bought from Telegraph | Read from the chain (accepted only if they agree) |
|---|---|---|
| Price / peg | `CRYPTO_PRICE_USD` | Chainlink `<SYMBOL> / USD` on Ethereum, `description()` checked (0.5%) |
| Supply per chain | `TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL` | `totalSupply()` after checking `symbol()` and `decimals()` (0.5%) |
| Issuance on Base | - | `remoteToken()` / `l1Token()`: is the Base token a bridged copy of the Ethereum one? |
| Yield | `CRYPTO_YIELD_RATE_GENERAL` (Aave v3) | Aave `getReserveData().currentLiquidityRate`, compounded per second (0.5 points) |
| Withdrawable now | - | the underlying held by the aToken |
| Exit liquidity | `LIQUIDITY_DEPTH_VERIFY_GENERAL` | pool `coins()`/`token0/1()` checked, balances at Chainlink prices (10%) |
| Redemption routes | - | Sky LitePSM `gem()`, `pocket()` USDC, `tin`/`tout`; sUSDS `ssr()`; Base `OptimismPortal.proofMaturityDelaySeconds()` |
| Reserves | `ASSET_RESERVE_ATTESTATION_GENERAL` | compared with the supply on Ethereum + Base; aggregator sources refused |
| Disclosures | - | the issuers' pages, quoted with their dates, re-fetched each run (HTTP status, marker) |
| News | `NEWS_SEARCH_GENERAL` | words a treasury must read (depeg, freeze, exploit, illicit, outflows, crunch, ...) |
| Cost to move | `GAS_PRICE_GENERAL` | `estimateGas` of a USDC transfer to a fresh address + OP-stack L1 fee bound, at Chainlink ETH/USD |

## Results, run of 30 Nov 2026 23:50 UTC (the current record)

[`runs/2026-11-30T23-50-16-681Z/report.md`](runs/2026-11-30T23-50-16-681Z/report.md)
(signed `report.json`, sha256 `b5d04179…9e72`). 31 Telegraph asks, 25 answered, **$0.28**.

**Market facts (chain)**: all five coins within 0.12% of $1 on Chainlink
(USDT lowest at $0.9988). Supply on Ethereum: USDT 80.28B, USDC 45.09B, DAI
4.31B, USDS 3.11B, PYUSD 1.32B; on Base: USDC 4.23B (issuer-native), USDT
24.4M and DAI 1.7M (both **bridged**: `l1Token()` / `remoteToken()` return
the Ethereum contracts), USDS 4.1M (origin not readable on chain). Aave v3
supply APY: USDC 3.04% (Ethereum) / 4.40% (Base), USDT 3.08%, PYUSD 3.88%;
withdrawable now: $888M USDC on Ethereum but only **$14.3M USDC on Base** and
**$1.0M PYUSD**. USDS savings rate 3.80%. Sky's LitePSM holds $2.12B USDC
(0% fees both ways). One USDC transfer to a new holder: $0.0056 on Ethereum,
$0.0006 on Base.

**Telegraph against the chain**: prices (5/5) and Aave yields (4/4) agreed.
**Every supply answer from miner 154005 was wrong**: it gave about 69.29B for
USDC, USDT, DAI and USDS on both chains alike (8 questions, one figure; that
is roughly USDC's all-chain supply), so all 8 were rejected and the chain
used; miner 4433's PYUSD answer matched to the token. The reserve answers
(miner 81007) cited **DefiLlama** for USDC and PYUSD, a supply aggregator,
not an attestation, and both were refused; for USDT it cited Tether's
transparency report (179.16B, answered in whole units where the intent
specifies micro-units), at least the 80.3B on Ethereum and Base. All three
pool-liquidity asks came back unreadable (`parser_unavailable`); news
answered for USDC and DAI, timed out or hit a 504 for USDT, USDS and PYUSD.

**Material findings for the example portfolios** (the portfolios are
EXAMPLES, not anyone's holdings):

| Portfolio (example) | Act | Watch | What stands out |
|---|---|---|---|
| EX-1 corporate operating treasury, $40M | 0 | 4 | 70% depends on Circle (policy 60%); selling the $20M USDC through the measured Ethereum pools would take 43.7% of their USDC, and the $4M PYUSD 57.6% of the PYUSD in Curve's pool: redeem with the issuer or trade OTC instead. USDT redemption would cost $8,000 (0.1%). |
| EX-2 fund yield sleeve, $15M | 0 | 1 | the $2M USDC on Aave **Base** is 14% of what Aave Base can pay out now (Ethereum positions are under 1%). USDS has no issuer redemption: the exit is the LitePSM (this holding is 0.1% of it). The DAI/USDS news below applies here. |
| EX-3 payments float, $2M | **1** | 2 | the $50,000 USDT on Base is **below Tether's 100,000 USD redemption minimum** and is a **bridged** token: it can only be sold, or bridged back (a withdrawal from Base waits at least 24 h after it is proven) before it could be redeemed. |

**Investigate (news)**: the DAI news answer leads with "Sky's USDS
stablecoin shrinks 35% as $1.5 billion exits reserves after illicit-finance
report" (CoinDesk, 19 Nov 2026), and the USDS answer of the run before
reported a Galaxy-led $103M SKY purchase "to ease liquidity crunch" and an
"stUSDS crunch". The desk flags it under DAI; in this run the EX-2 table did
not carry it because EX-2 holds USDS (Sky's DAI and USDS now share issuer
information in the code).

**Uncertain information** in every portfolio: undated issuer pages (Tether's
transparency and fees pages, sky.money, paxos.com/pyusd give no date for the
quoted text), the rejected supply and reserve answers above, and the failed
liquidity asks (chain figures used alone).

### Issuer disclosures quoted (read 30 Nov 2026; re-fetched on each run)

| Coin | Disclosure | As of | Source |
|---|---|---|---|
| USDC | majority of reserves in the Circle Reserve Fund (USDXX), a 2a-7 government MMF; monthly attestations by a Big Four firm (latest linked: October 2026); $67.8B in circulation | 23 Nov 2026 | [circle.com/transparency](https://www.circle.com/transparency), [circle.com/usdc](https://www.circle.com/usdc) |
| USDC | redemption only through a Circle Mint account, not available to individuals or small businesses | terms of 15 Oct 2026 | [USDC terms](https://www.circle.com/legal/usdc-terms) |
| USDT | backed 100% by Tether's reserves; redemption minimum 100,000 USD, fee the greater of $1,000 or 0.1%, verification 150 USD | no date on page | [tether.to/transparency](https://tether.to/en/transparency/), [tether.to/fees](https://tether.to/en/fees/) |
| USDS / DAI | collateral $9.62B, supply 6.21B; 1:1 USDC conversion both ways, no fees | no date on page | [sky.money](https://sky.money/) |
| PYUSD | attestations by KPMG LLP since 28 Feb 2025 (latest linked: October 2026); reserves in USD deposits, treasuries and cash equivalents; redemption for Paxos customers, no fee | terms of 30 Jun 2026 | [paxos.com/pyusd-transparency](https://www.paxos.com/pyusd-transparency), [Paxos terms](https://paxos.com/stablecoin-terms-conditions/) |

Every page answered HTTP 200 on the run and still carried its quoted marker.

### Earlier runs (kept as they ran)

- [`2026-11-30T23-12-52-096Z`](runs/2026-11-30T23-12-52-096Z/report.md), $0.25: read
  every reserve answer in micro-units, which turned two whole-unit answers
  into "$69,295" and "$179,165"; all five news asks failed.
- [`2026-11-30T23-35-15-565Z`](runs/2026-11-30T23-35-15-565Z/report.md), $0.29: first
  with the unit and aggregator rules and the repeated-figure check; the news
  word list did not yet catch "shrinks / exits / illicit"; transfer gas was
  estimated to an address that already holds USDC.

## What is real, and what is an example

- Real, from each run: every chain read, Telegraph answer (with its escrow
  receipt and signal URL in `report.json`), and page re-fetch.
- Read once, by hand-checked web fetch on 30 Nov 2026: the disclosure quotes
  (in `src/treasury/assets.ts`, with URL and date).
- Examples: the three portfolios (`EXAMPLE_PORTFOLIOS`) and their policy limits.

## Limits

- Exit liquidity is measured in three Ethereum pools only (Curve 3pool,
  Uniswap v3 USDC/USDT 0.01%, Curve PYUSD/USDC); Base pools, CEX depth and
  OTC are not measured, so the liquidity flags are conservative.
- Redemption terms come from the issuers' pages, not from a signed
  agreement; fees Circle "may" charge are not stated on the page read.
- The attestation PDFs were not opened; the desk quotes the pages that link them.
- A single Telegraph answer per fact (the node routes each ask to its ranked
  miner); when it is wrong, the chain value is used and the fact is flagged,
  but no second miner is asked.
