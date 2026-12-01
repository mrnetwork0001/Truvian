# Institutional tokenised asset intelligence (Ethereum use case #52; Telegraph Mission 03)

An institution that holds, accepts or issues tokenised funds on Ethereum
needs answers to the same questions for each asset:

- Who is the issuer, and does that entity exist and stand in good order?
- What backs the asset, and what is it worth?
- Who may hold it, and does the token actually enforce that?
- Who can pause, mint, burn or upgrade it?
- How, and on what terms, can it be redeemed?
- What is happening to it now?

Truvian's tokenised-asset desk answers these for **nine real assets on
Ethereum mainnet**. It reads the chain itself at one pinned block, buys
reconciling facts from Telegraph's ranked miners, and quotes the issuers' own
disclosures with their URL, date and fetch time. It then writes **one dated,
signed memo per asset**.

```bash
npx tsx src/scripts/tokenised-intel.ts                 # live: Telegraph budget $0.45 (39 asks)
TOKENISED_DRY=1 npx tsx src/scripts/tokenised-intel.ts # chain and pages only, no asks
npx tsx src/scripts/test-tokenised.ts                  # no network
```

The run writes `tokenised/runs/<time>/`:

- `memos/<SYMBOL>.json`, one signed memo per asset;
- `report.json`, signed;
- `report.md`, for people.

Signatures are EIP-191 over the sha256 of the canonical JSON, made with
Truvian's memo key. Check one with `POST https://truvian.xyz/api/memo/verify`.

## Mission 03: an evidence-backed mark and diligence decision you can rebuild

Telegraph's Season II Mission 03 (institutional markets,
`telegraphprotocol/bounties` #191) asks for "an evidence-backed private asset
mark, issuance memo or bilateral diligence decision whose inputs, dates and
costs can be reconstructed". Each memo here is one of those. It holds:

- **asOf**: the Ethereum **finalized** block number, hash and time. Every
  chain read in the memo was made at that block, so anyone with an archive
  node can read it again and must get the same value.
- **mark**: Ethereum `totalSupply` at that block × NAV, with the NAV's source.
  The NAV comes from the issuer's on-chain oracle (OUSG, USDY, USTB, USYC), or
  from the issuer's stated $1.00 for the money-market funds (BUIDL, BENJI,
  WTGXX). bIB01 and bCSPX have no NAV on chain, so they get no mark.
- **decision**, with its **conditions**:
  - PROCEED_IF_ELIGIBLE or PROCEED_WITH_CONDITIONS;
  - REVIEW, when an `act` finding is unresolved;
  - REDEEM_OR_EXIT, when the issuer has announced termination;
  - DO_NOT_PROCEED, when the token is paused.

  The rules are in [`src/tokenised/rules.ts`](../src/tokenised/rules.ts).
- **findings**: every discrepancy and fact, each tied to the ids of the
  inputs it rests on, with a severity of `act`, `watch`, `uncertain` or `info`.
- **inputs**, each with an id:
  - **chain** (`C`): contract, call, block, value and the endpoint that
    answered. Failed reads are kept with their error.
  - **disclosures** (`D`): URL, quote, the date the page gives, how it was
    read, and this run's re-fetch (time, HTTP status, sha256, whether the
    quoted words are still there, and any live figure read from the page).
  - **Telegraph** (`T`): intent, params, miner, served rank, escrow receipt,
    signal URL, cost and fields.
- **cost**: what Telegraph billed for this memo's answers. Chain reads are
  free.
- **investigations**: the questions the chain cannot answer, and how each
  was handled.

## How each fact is established

| Fact | Read from the chain (at the pinned block) | Bought from Telegraph | From the issuer |
|---|---|---|---|
| Identity | `name()`, `symbol()`, `decimals()`; the address must be the one the issuer lists | - | address pages (Ondo, Superstate, Franklin, WisdomTree, Backed, Circle) |
| Supply | `totalSupply()` | `TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL` (0.5%) | all-chain AUM / outstanding, read live from the page where shown |
| Holders | BUIDL's `walletCount()` | `TOKEN_HOLDER_COUNT_GENERAL` (BUIDL, OUSG, USDY, USTB) | Form D investor count (BUIDL) |
| A real holder's balance | `balanceOf` of the largest recent recipient | `WALLET_BALANCE_CHECK_GENERAL` (0.5%) | - |
| Transfer restrictions | `eth_call` of `transfer()` from that holder to a fresh address (nothing signed); allowlist, KYC registry, blocklist and sanctions-oracle addresses | - | what the issuer says about who may hold and transfer |
| Control | `owner`, admin roles, pauser, minter and burner, EIP-1967 implementation and admin slots, and `paused()`. Each control address is profiled as a single key, a contract, or a Safe *m* of *n*. | - | Superstate: "upgradable … gated behind the Superstate Admin Address" |
| NAV | OndoOracle, USDYOracleWrapper, Superstate's continuous NAV/S oracle, USYC oracle (`description()` checked) | - | fixed $1.00 funds; ETF-tracking bTokens |
| Activity | 7 days of `Transfer` logs: mints, burns, transfers, counterparties | - | - |
| Issuer entity | - | `CORPORATE_REGISTRY_LOOKUP_GENERAL`; the legal name must match | entity and jurisdiction from the issuer or SEC filings |
| Filings, news | - | `REGULATORY_FILING_MONITOR_GENERAL` (funds with SEC filings), `NEWS_SEARCH_GENERAL` | termination notice (Backed) |

## Results, run of 1 Dec 2026 20:22 UTC (pinned block 26,537,545)

Record: [`runs/2026-12-01T20-22-39-357Z/report.md`](runs/2026-12-01T20-22-39-357Z/report.md).
The signed `report.json` has sha256 `e84a7059…3ee3`; the nine signed memos are
in [`memos/`](runs/2026-12-01T20-22-39-357Z/memos).

- **Pinned block:** finalized block 26,537,545 (20:06:47 UTC, hash `0xd5d4bc27…14b7`).
- **Telegraph:** 39 asks, 35 answered, **$0.39**. The escrow ledger moved from
  $16.41 to $17.61 over the same minutes, but Truvian's live services share
  that escrow; this run's own spend is the $0.39 its receipts add up to.

| Asset (issuer) | Ethereum supply | NAV | Mark | Fresh-address transfer | Decision |
|---|---|---|---|---|---|
| BUIDL (BlackRock fund, BVI) | 167,073,798 | $1 (fixed) | $167.07M | reverts | PROCEED_WITH_CONDITIONS |
| OUSG (Ondo I LP) | 1,106,567 | $117.454761 (OndoOracle) | $129.97M | reverts | PROCEED_WITH_CONDITIONS |
| USDY (Ondo Global Markets (BVI)) | 1,100,329,049 | $1.15515234 (USDYOracleWrapper) | $1,271.05M | **goes through** | PROCEED_WITH_CONDITIONS |
| USTB (Invesco fund, Superstate TA) | 39,899,702 | $11.29929 (continuous NAV/S oracle) | $450.84M | reverts | PROCEED_WITH_CONDITIONS |
| BENJI (Franklin FOBXX) | 16,121,123 | $1 (fixed) | $16.12M | reverts | PROCEED_IF_ELIGIBLE |
| WTGXX (WisdomTree) | 657,267,583 | $1 (fixed) | $657.27M | reverts | PROCEED_IF_ELIGIBLE |
| bIB01 (Backed Assets (JE)) | 45,327 | off chain (ETF) | none | goes through | **REDEEM_OR_EXIT** (31 Dec 2026) |
| bCSPX (Backed Assets (JE)) | 3,343 | off chain (ETF) | none | goes through | **REDEEM_OR_EXIT** (31 Dec 2026) |
| USYC (Circle Intl. Bermuda) | 28,445,111 | $1.14548031 (USYC oracle) | $32.58M | reverts | PROCEED_IF_ELIGIBLE |

### Discrepancies and findings

**Issuer disclosures against the chain:**

- **OUSG: two KYC registries.** Ondo's address page says holders are stored in
  `OndoIDRegistry 0xcf69…97df`. The token itself reads `kycRegistry()` =
  `0x56A5…63e7` (KYC group 1). Ask Ondo which list decides who may hold OUSG.
- **WTGXX: renamed fund, old token name.** The token still answers
  `name()` = "WisdomTree **Government** Money Market Digital Fund". WisdomTree
  now calls the fund "WisdomTree **Treasury** Money Market Digital Fund"
  (release of 24 Feb 2026).
- **BUIDL: address not on an issuer page.** No issuer page read lists the
  Ethereum address; the asset is identified only by its on-chain name and symbol.
- **Restrictions hold where the issuer says so.** For BUIDL, OUSG, USTB,
  BENJI and USYC, an `eth_call` transfer from a real holder to a fresh,
  never-onboarded address reverts at the pinned block. Those issuers say
  transfers are restricted, and the chain agrees. WTGXX reverts too, though
  no WisdomTree page read says it should.
- **Open where the issuer says so.** USDY's transfer goes through, matching
  Ondo's "Freely Transferrable"; the checks USDY does run are a blocklist and
  the Chainalysis sanctions oracle. bIB01 and bCSPX also go through; their
  only on-chain check is that same sanctions oracle.
- **USTB: allowlist confirmed.** The token's `allowlist()` is the
  AllowlistV4 contract Superstate's docs name.
- **Who controls each token:**
  - OUSG: DEFAULT_ADMIN is a Safe, 4 of 7.
  - Backed (bIB01, bCSPX): owner, minter and pauser are a Safe, 2 of 3; the
    burner is a single key.
  - BUIDL (owner), USTB (owner) and USYC (owner): single keys.
  - Every token except BUIDL showed an upgradeable proxy: an EIP-1967
    implementation slot, or `getImplementation()` for WTGXX. BUIDL's upgrade
    pattern was not read.

**The issuers' disclosures disagree with each other:**

- **BUIDL:** the Securitize page gives the Ethereum class as 50 bps with a
  $5M minimum in one table, and 20 bps with a $1M minimum in another. The
  Form D/A (27 Jul 2026) says the minimum investment accepted is 100,000.
- **USTB:** the minimum investment is "$1,000,000" on the fund page and
  "$100,000 unless waived" in the docs.
- **USDY:** the page names the issuer as a "British Virgin Islands business
  company", and its own fact table says "Issuer Domicile United States".

**Termination:** Backed's notice of 13 Nov 2026 ends bIB01 and bCSPX on 31 Dec
2026, 30 days after this memo. 45,327 bIB01 and 3,343 bCSPX were still
outstanding. 3,333.5 bCSPX (99.7%) sits with Backed's burner address
`0x5F7A…a2aD`, so most of it has already come back for redemption.

**Issuer totals against the Ethereum mark:**

- OUSG: Ethereum holds 41.1% of Ondo's stated TVL ($316.16M).
- USTB: Ethereum holds 68.5% of Superstate's stated AUM ($658,517,321, read
  from the page on this run).
- USDY: the run could not extract Ondo's "Value of USDY Outstanding" from the
  page, so no comparison was made.

**Telegraph against the chain:**

- **Supply: 6 of 9 agreed to the token.** Miner 9002 answered every one it
  was routed exactly. Miner **154005** answered about **68.9 billion** for
  WTGXX, bIB01 and bCSPX alike. That is the same failure the #51 treasury desk
  found (it gave about 69.29B for four stablecoins on 30 Nov). All three
  answers were rejected and the chain was used.
- **Holders:** miner 73102 counted **54** BUIDL holders, exactly the token's
  own `walletCount()` at the pinned block. OUSG 53, USDY 1,378 and USTB 80
  could not be checked on chain.
- **A real holder's balance:** miner 7107303 matched BUIDL (55,177,283.68),
  OUSG (65,856.58) and bCSPX (3,333.50). For USDY, USTB, BENJI, WTGXX and USYC
  it read the **token contract** as the wallet and answered 0, so those
  answers were rejected. bIB01's holder holds dust below 0.000001, which
  agreed with 0.
- **Issuer registry (miner 9002):** six entities confirmed active, with an
  LEI or company number:
  - BlackRock USD Institutional Digital Liquidity Fund Ltd. (529900P1LBVZISCTYK24)
  - Ondo Global Markets (BVI) Limited (984500Z0Q6A5E8BE2B61)
  - Franklin Templeton Trust (254900NKWTMXPL7XHW39)
  - WisdomTree Digital Trust (549300NY04UPBR9ODB18)
  - Backed Assets (JE) Limited (152608)
  - Circle International Bermuda Limited (254900HOS8Z6JFRRCO30)

  Two were not confirmed. **"Ondo I LP"** came back as "OnDosis AB", a
  different entity, and was rejected. "Superstate Services LLC" came back
  with no name. Both memos ask for a certificate of good standing.
- **Filings and news:**
  - All four `REGULATORY_FILING_MONITOR` asks (BUIDL, USTB, BENJI, WTGXX)
    came back unreadable (`parser_unavailable`) and were billed anyway.
  - News answered for OUSG, USDY and bCSPX. USDY's answer cites "Ondo Moves
    USDY to Continuous Pricing for Weekend Yield Accrual" (TokenPost, 3 Nov
    2026), which matches Ondo's oracle change of 1 Nov.
  - The USYC news index did not respond.
  - The bIB01 news answer found **no** coverage of the termination. The
    desk's watch-word rule flagged "terminat" only because the answer
    repeated the query; the termination itself comes from Backed's notice.

**Activity, 7 days (50,400 blocks):**

- USTB: 55 mints, 199 burns, 363 transfers.
- USDY: 46 mints, 31 burns, 242 transfers among 157 addresses.
- BUIDL: 116 mints, which are the daily dividends paid in tokens.
- BUIDL issuance: 2.27B BUIDL issued on Ethereum to date against 167.07M
  outstanding, so 92.6% of all issuance has been redeemed.

An earlier dry run (no Telegraph asks, chain and pages only, same block) is
not kept.

## What is real, and what is an example

- **Real, from the run:**
  - every chain read, each at the pinned block with the endpoint that
    answered;
  - every `eth_call` transfer simulation (a read: nothing signed or sent);
  - every Telegraph answer, with its escrow receipt and signal URL in each
    memo;
  - every issuer page re-fetch (time, status, sha256, quoted words found or
    not, live figures).
- **Read once, on 1 Dec 2026 (17:35-18:45 UTC):** the issuer quotes in
  [`src/tokenised/assets.ts`](../src/tokenised/assets.ts).
  - `raw` quotes were checked against the raw page, and the run re-checks
    them.
  - Quotes from securitize.io (a JavaScript page) and sec.gov (refuses
    scripted fetches) were read from a rendered fetch, so the run cannot
    re-check them.
  - Backed's termination notice was read from the PDF's text.
- **Not advice:** the decisions are the desk's rules applied for an
  *eligible* institution. They do not replace the issuer's onboarding, and
  no holding of anyone's is assessed.
- **Limits:**
  - The NAVs are the issuers' own on-chain figures; none is an independent
    price.
  - bTokens have no on-chain price, so no mark is struck for them.
  - Holder counts other than BUIDL's cannot be read from the chain.
  - Revert reasons are not decoded: these tokens revert without a string
    reason, or with custom errors.
  - The registry asks name the entity the issuer names; for USTB that is the
    transfer agent, since the trust's own name is not on the pages read.
  - Only Ethereum is read; every issuer here is also on other chains.
