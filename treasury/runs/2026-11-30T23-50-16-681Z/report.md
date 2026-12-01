# Stablecoin treasury report, 2026-11-30T23:50:16.681Z

> Stablecoins, contracts, chain reads, Telegraph answers and issuer pages are real and read on this run. The three portfolios are EXAMPLES, not a client's holdings. Disclosure quotes were read from the issuers' pages on 2026-11-30 and re-fetched on this run (status and marker recorded).

Signed: `0x956aECB0b0DEfC2f2631C26ec0FF7366Ebb53245`, sha256 `b5d041797cc5b807e6ed136439412f1ee855f9182487595e0cdffeb5b42f9e72`. Telegraph: 31 asks, 25 answered, $0.28. ETH/USD (Chainlink) 1,664.43.

## Facts per stablecoin

| Coin | Price (Chainlink) | Telegraph price | Supply Ethereum (chain) | Telegraph | Supply Base (chain) | Telegraph | Base issuance |
|---|---|---|---|---|---|---|---|
| USDC | 0.99985 | 0.99979 (agrees, [miner 20260828](https://devnode.telegraphprotocol.com/engine/v1/signal/0x53de14a4675130086ab4a96661bc338eb9a1e70f0a218a49c479a643fe079831)) | 45,087,175,742 | 69,291,466,946 (disagrees, [miner 154005](https://devnode.telegraphprotocol.com/engine/v1/signal/0xc3f2e1cabb8830e2eac28a2019576221945799f0427a47ca9bc6cfcf596f83ac)) | 4,235,337,202 | 69,291,466,946 (disagrees, [miner 154005](https://devnode.telegraphprotocol.com/engine/v1/signal/0xeaf6cab5525e4df0f1f519608f061db351919020c68ff8fb84d82afb040c90ee)) | issuer-native: issuer-native contract |
| USDT | 0.9988 | 0.99874 (agrees, [miner 20260828](https://devnode.telegraphprotocol.com/engine/v1/signal/0x9c5a77bf3960ca9e86ec828b0b08275ac39ad27b1980c04f9aeed3d40827acea)) | 80,281,676,137 | 69,292,419,961 (disagrees, [miner 154005](https://devnode.telegraphprotocol.com/engine/v1/signal/0xa6e0c83f6007fc086c11bcd30ff5f68b7e5f1d7093c98cab4680a79cbac65d67)) | 24,446,031 | 69,292,419,961 (disagrees, [miner 154005](https://devnode.telegraphprotocol.com/engine/v1/signal/0x19534286dbadfe73eb5a5ee514b29d8cee6c281a0c8c39e937c1618a63f3279c)) | bridged: l1Token() on Base returns 0xdAC17F958D2ee523a2206206994597C13D831ec7, the Ethereum USDT contract |
| DAI | 0.99954 | 0.99998 (agrees, [miner 20260828](https://devnode.telegraphprotocol.com/engine/v1/signal/0x4281e839844fffa783fbe584e66e718e79e5172b5c19e26dbadabdaa91f210c3)) | 4,308,870,886 | 69,293,023,774 (disagrees, [miner 154005](https://devnode.telegraphprotocol.com/engine/v1/signal/0xa505dcea0e5a442a101acbc059b15fac79e11d6075c692936c68a6a4d49df890)) | 1,700,607 | 69,293,023,774 (disagrees, [miner 154005](https://devnode.telegraphprotocol.com/engine/v1/signal/0x1fedd6044dede8cbaef0e27a075acdba678c8e24d8154d8d6b18e697e376722f)) | bridged: remoteToken() on Base returns 0x6B175474E89094C44Da98b954EedeAC495271d0F, the Ethereum DAI contract |
| USDS | 0.99986 | 0.99991 (agrees, [miner 20260828](https://devnode.telegraphprotocol.com/engine/v1/signal/0xe9d55af662c32d5c7955d1c1d86b0ee7293b11df8bc7f7f4c928f8a69ea083d9)) | 3,105,223,725 | 69,294,503,743 (disagrees, [miner 154005](https://devnode.telegraphprotocol.com/engine/v1/signal/0x40828ab54f901f34b5f06418b7a8e1babdcb470768930c2932a27d713f1c3a9b)) | 4,075,130 | 69,293,257,404 (disagrees, [miner 154005](https://devnode.telegraphprotocol.com/engine/v1/signal/0x1017f8771c8e5953efa287d13f0b80f0d19ae6e064d5a47fa2f93424ab423d08)) | unknown: the token has neither remoteToken() nor l1Token() |
| PYUSD | 0.99989 | 0.99991 (agrees, [miner 20260828](https://devnode.telegraphprotocol.com/engine/v1/signal/0xd33d16d0ae8dcceecc73426081f6d98a66557524924b9a5624d9708e5303e1e3)) | 1,321,704,831 | 1,321,704,831 (agrees, [miner 4433](https://devnode.telegraphprotocol.com/engine/v1/signal/0xc959304ff044a363abbf8a565833e48291b723675e2555c679fe06c5eed2226a)) | n/a | - | not on Base |

## Yield and withdrawable liquidity (Aave v3)

| Reserve | APY read from Aave | Telegraph APY | Available to withdraw now |
|---|---|---|---|
| USDC on ethereum | 3.04% | 3% (agrees, [miner 9002](https://devnode.telegraphprotocol.com/engine/v1/signal/0xe02801069c1cb1ab43101e0b5ac896b6e4f0ff630700468ee7116a46e4c28a63)) | $887,802,256 |
| USDC on base | 4.4% | 4.27% (agrees, [miner 9002](https://devnode.telegraphprotocol.com/engine/v1/signal/0xd68802a2c1e38702efb9f2bb0aaa72e9a41e138eb6697e0d1b74fa2198064809)) | $14,312,243 |
| USDT on ethereum | 3.08% | 3.03% (agrees, [miner 501](https://devnode.telegraphprotocol.com/engine/v1/signal/0x9604a535a242951e83a5a7d449546fc3f5e0f501ebac95278b574a5136f3e64a)) | $520,565,267 |
| PYUSD on ethereum | 3.88% | 3.8% (agrees, [miner 9002](https://devnode.telegraphprotocol.com/engine/v1/signal/0xb9fcbb30d9ed3970f70c986f569be097d938f0209e59e331efcdebf7da4f24b9)) | $1,019,500 |
| USDS savings rate (sUSDS ssr) | 3.8% | not asked | - |

## Exit liquidity and redemption routes

| Pool / route | Measured on chain | Telegraph |
|---|---|---|
| Curve 3pool (DAI/USDC/USDT) | $160,297,770 | n/a (unanswered, failed: the node could not read the answer into LIQUIDITY_DEPTH_VERI) |
| Uniswap v3 USDC/USDT 0.01% | $33,361,331 | n/a (unanswered, failed: the node could not read the answer into LIQUIDITY_DEPTH_VERI) |
| Curve PYUSD/USDC | $21,579,017 | n/a (unanswered, failed: the node could not read the answer into LIQUIDITY_DEPTH_VERI) |
| Sky LitePSM (DAI/USDS to USDC) | $2,116,612,595 USDC, fee in 0% / out 0% | not asked |
| Base withdrawal to Ethereum | proof maturity 86400 s, dispute game finality 0 s (OptimismPortal) | not asked |

## Settlement cost (one USDC transfer, to a fresh address that holds no USDC)

| Chain | Gas | Gas price (chain) | Telegraph gas price | L1 fee bound | Cost |
|---|---|---|---|---|---|
| ethereum | 63078 | 0.053183 gwei | 0.048003 (agrees, [miner 4433](https://devnode.telegraphprotocol.com/engine/v1/signal/0x2c7dbe5b2ecda106899565c9aad50ae46201147915160b695fcdcc5525f8b4c9)) | 0 wei | $0.00558 |
| base | 62989 | 0.006005 gwei | 0.006 (agrees, [miner 4433](https://devnode.telegraphprotocol.com/engine/v1/signal/0x213d5c8528d7676ba3731d401ecf2639396d6c0d82161a676f0f414f4a3235c2)) | 591675564 wei | $0.00063 |

## Issuer disclosures

| Coin | Topic | Quote | As of | Page (re-fetched this run) |
|---|---|---|---|---|
| USDC | reserves | The majority of the USDC reserve is held in the Circle Reserve Fund (USDXX), an SEC-registered 2a-7 government money market fund. | 2026-11-23 | [www.circle.com/transparency](https://www.circle.com/transparency): HTTP 200, marker found |
| USDC | attestation | Circle publishes monthly reserve attestations by a Big Four accounting firm. (Latest linked report: October 2026.) | 2026-10 | [www.circle.com/transparency](https://www.circle.com/transparency): HTTP 200, marker found |
| USDC | supply | $67.8B USDC in circulation | 2026-11-23 | [www.circle.com/usdc](https://www.circle.com/usdc): HTTP 200, marker found |
| USDC | redemption | You may not redeem USDC with Circle unless and until you open a Circle Mint account. / Mint is not available to individuals or small businesses. | 2026-10-15 | [www.circle.com/legal/usdc-terms](https://www.circle.com/legal/usdc-terms): HTTP 200, marker found |
| USDT | reserves | All Tether tokens are pegged at 1-to-1 with a matching fiat currency and are backed 100% by Tether's Reserves. | no date on page | [tether.to/en/transparency/](https://tether.to/en/transparency/): HTTP 200, marker found |
| USDT | redemption | Minimum Tether Token acquisition or redemption amount: 100,000 USD. Fee per redemption: the greater of $1,000 or 0.1%. Verification: 150 USD in Tether Tokens. | no date on page | [tether.to/en/fees/](https://tether.to/en/fees/): HTTP 200, marker found |
| USDS | reserves | USDS Collateral $9.62B; USDS Supply 6.21B (total and circulating supply across USDS and DAI). | no date on page | [sky.money/](https://sky.money/): HTTP 200, marker found |
| DAI | redemption | 1:1 USDC to USDS conversion. Both ways. Swap anytime. No fees, no slippage. | no date on page | [sky.money/](https://sky.money/): HTTP 200, marker found |
| PYUSD | attestation | Attestation reports posted on or after February 28, 2025 are issued by KPMG LLP. (Latest linked report: October 2026.) | 2026-10 | [www.paxos.com/pyusd-transparency](https://www.paxos.com/pyusd-transparency): HTTP 200, marker found |
| PYUSD | reserves | Reserves are held 100% in US dollar deposits, US treasuries and cash equivalents. $2.5B+ PYUSD in circulation. | no date on page | [www.paxos.com/pyusd](https://www.paxos.com/pyusd): HTTP 200, marker found |
| PYUSD | redemption | Only Customers may purchase USD Stablecoins from us or redeem USD Stablecoins from us. / Paxos will not charge you fees for redeeming USD Stablecoins. | 2026-06-30 | [paxos.com/stablecoin-terms-conditions/](https://paxos.com/stablecoin-terms-conditions/): HTTP 200, marker found |

## Recent news (Telegraph NEWS_SEARCH)

- **USDC** ([miner 501](https://devnode.telegraphprotocol.com/engine/v1/signal/0x02fc9847aec9eef0f111e8b03f14b3a1ecffb10d3aa00576a73b81d86f432251)): 1. Circle vs. SoFi: Which Fintech Stock Is a Better Investment Right Now? - Yahoo Finance [Yahoo Finance, Mon, 30 Nov 2026 17:32:00 GMT] 2. Circle given 'hold' rating by Jefferies as stablecoin competition raises execution risks - Proactive financial news [Proactive financial news, Mon, 30 Nov 2026 19:43:00 GMT] 3. USDC Treasury mints 250 million USDC on Solana as Circle’s pattern continues - Cryp
- **USDT** (failed: The operation was aborted due to timeout): no usable answer
- **DAI** ([miner 501](https://devnode.telegraphprotocol.com/engine/v1/signal/0xea2656efaa1eca6855a9a5196a0de31521b37d14b16e676243830d797c036dca)): 1. Sky's USDS stablecoin shrinks 35% as $1.5 billion exits reserves after illicit-finance report - CoinDesk [CoinDesk, Thu, 19 Nov 2026 08:00:00 GMT] 2. A Guide To Stablecoins: Multi-Collateral-Backed Stablecoins—DAI, USDS - Ark Invest [Ark Invest, Thu, 25 Jun 2026 07:00:00 GMT] 3. Sky’s USDS stablecoin shrinks 35% as $1.5B exits reserves - Crypto Briefing [Crypto Briefing, Thu, 19 Nov 2026 08:00: **Flagged words:** shrinks, exits, illicit
- **USDS** (failed: http 504: an HTML error page, "telegraphprotocol.com | 504: ): no usable answer
- **PYUSD** (failed: The operation was aborted due to timeout): no usable answer

## Information the desk could not trust (investigated, rejected or missing)

- **USDC** (uncertain): USDC supply on ethereum: the Telegraph answer (69291466945.5169) differs from the chain (45087175741.93888) by 53.6833% (tolerance 0.5%); the answer was rejected and the chain value used.
- **USDC** (uncertain): USDC supply on base: the Telegraph answer (69291466945.5169) differs from the chain (4235337201.63498) by 1536.0319% (tolerance 0.5%); the answer was rejected and the chain value used.
- **USDC** (uncertain): USDC reserve attestation answered $69,291,466,946 (answered 69,291,466,945.517, which in the intent's micro-units would be only 69,291; read as whole units), but its source is "defillama", a supply aggregator, not an attestation: it restates circulating supply and says nothing about reserves. Use the issuer's own report.
- **USDT** (uncertain): USDT supply on ethereum: the Telegraph answer (69292419960.51573) differs from the chain (80281676136.94473) by -13.6884% (tolerance 0.5%); the answer was rejected and the chain value used.
- **USDT** (uncertain): USDT supply on base: the Telegraph answer (69292419960.51573) differs from the chain (24446031.363426) by 283350.5893% (tolerance 0.5%); the answer was rejected and the chain value used.
- **USDT** (uncertain): USDT reserves: the page gives no date for "All Tether tokens are pegged at 1-to-1 with a matching fiat currency and are backed 100% b" (https://tether.to/en/transparency/).
- **USDT** (uncertain): USDT redemption: the page gives no date for "Minimum Tether Token acquisition or redemption amount: 100,000 USD. Fee per redemption: th" (https://tether.to/en/fees/).
- **USDT** (uncertain): USDT reserve attestation answered $179,164,630,051 (answered 179,164,630,051.176, which in the intent's micro-units would be only 179,165; read as whole units) (source: Tether transparency report (https://app.tether.to/transparency.json) and the USDT contract on Ethereum), at least the $80,306,122,168 on Ethereum and Base; the issuer's own report is the authority.
- **DAI** (uncertain): DAI supply on ethereum: the Telegraph answer (69293023773.9381) differs from the chain (4308870885.856293) by 1508.1481% (tolerance 0.5%); the answer was rejected and the chain value used.
- **DAI** (uncertain): DAI supply on base: the Telegraph answer (69293023773.9381) differs from the chain (1700607.051930716) by 4074505.2238% (tolerance 0.5%); the answer was rejected and the chain value used.
- **DAI** (uncertain): DAI redemption: the page gives no date for "1:1 USDC to USDS conversion. Both ways. Swap anytime. No fees, no slippage." (https://sky.money/).
- **DAI** (watch): DAI news mentions "shrinks", "exits", "illicit": read before adding exposure. "1. Sky's USDS stablecoin shrinks 35% as $1.5 billion exits reserves after illicit-finance report - CoinDesk [CoinDesk, Thu, 19 Nov 2026 08:00:00 GMT] 2. A Guide To Stablecoins: Multi-Collateral-Backed"
- **USDS** (uncertain): USDS supply on ethereum: the Telegraph answer (69294503742.55945) differs from the chain (3105223724.73789) by 2131.5463% (tolerance 0.5%); the answer was rejected and the chain value used.
- **USDS** (uncertain): USDS supply on base: the Telegraph answer (69293257404.48628) differs from the chain (4075129.7112696124) by 1700293.9093% (tolerance 0.5%); the answer was rejected and the chain value used.
- **USDS** (uncertain): USDS reserves: the page gives no date for "USDS Collateral $9.62B; USDS Supply 6.21B (total and circulating supply across USDS and DA" (https://sky.money/).
- **PYUSD** (uncertain): PYUSD reserves: the page gives no date for "Reserves are held 100% in US dollar deposits, US treasuries and cash equivalents. $2.5B+ P" (https://www.paxos.com/pyusd).
- **PYUSD** (uncertain): PYUSD reserve attestation answered $2,754,709,360, but its source is "defillama", a supply aggregator, not an attestation: it restates circulating supply and says nothing about reserves. Use the issuer's own report.
- **Curve 3pool (DAI/USDC/USDT)** (uncertain): Curve 3pool (DAI/USDC/USDT): no usable Telegraph liquidity answer; the chain figure is used alone.
- **Uniswap v3 USDC/USDT 0.01%** (uncertain): Uniswap v3 USDC/USDT 0.01%: no usable Telegraph liquidity answer; the chain figure is used alone.
- **Curve PYUSD/USDC** (uncertain): Curve PYUSD/USDC: no usable Telegraph liquidity answer; the chain figure is used alone.
- **miner 154005** (uncertain): Miner 154005 answered about 69,291,466,946 for USDC on Ethereum, USDC on Base, USDT on Ethereum, USDT on Base, DAI on Ethereum, DAI on Base, USDS on Ethereum, USDS on Base alike: one figure for 8 different questions, so it is not answering the question asked. All 8 of these answers were rejected.

## Example portfolios

### EX-1 EXAMPLE: corporate operating treasury, $40M

Operating cash a company holds on chain to pay suppliers; must be redeemable with the issuer.

- USDC on ethereum: $20,000,000
- USDC on base: $8,000,000
- USDT on ethereum: $8,000,000
- PYUSD on ethereum: $4,000,000

| Severity | Topic | Finding |
|---|---|---|
| watch | concentration | 70.0% of the portfolio depends on one issuer (USDC), above the policy's 60%. |
| watch | liquidity | USDC on Ethereum: selling it through the measured DEX pools would take 43.7% of the $45,791,351 of USDC they hold (policy 5%); expect slippage, and use redemption or OTC instead. |
| watch | liquidity | USDT on Ethereum: selling it through the measured DEX pools would take 5.8% of the $137,745,226 of USDT they hold (policy 5%); expect slippage, and use redemption or OTC instead. |
| watch | liquidity | PYUSD on Ethereum: selling it through the measured DEX pools would take 57.6% of the $6,939,448 of PYUSD they hold (policy 5%); expect slippage, and use redemption or OTC instead. |
| info | redemption | USDC on Ethereum: redeemable with Circle Mint by Circle Mint account holders (not individuals or small businesses); fee not stated on the issuer page read. |
| info | redemption | USDC on Base: redeemable with Circle Mint by Circle Mint account holders (not individuals or small businesses); fee not stated on the issuer page read. |
| info | redemption | USDT on Ethereum: redeeming it with Tether costs $8,000 (0.100%), for verified Tether customers (150 USD verification fee). |
| info | redemption | PYUSD on Ethereum: redeemable with Paxos by Paxos customers; fee none. |
| info | settlement | Moving a holding on ethereum costs about $0.00558 per USDC transfer now. |
| info | settlement | Moving a holding on base costs about $0.00063 per USDC transfer now. |
| uncertain | information | USDC supply on ethereum: the Telegraph answer (69291466945.5169) differs from the chain (45087175741.93888) by 53.6833% (tolerance 0.5%); the answer was rejected and the chain value used. |
| uncertain | information | USDC supply on base: the Telegraph answer (69291466945.5169) differs from the chain (4235337201.63498) by 1536.0319% (tolerance 0.5%); the answer was rejected and the chain value used. |
| uncertain | information | USDC reserve attestation answered $69,291,466,946 (answered 69,291,466,945.517, which in the intent's micro-units would be only 69,291; read as whole units), but its source is "defillama", a supply aggregator, not an attestation: it restates circulating supply and says nothing about reserves. Use the issuer's own report. |
| uncertain | information | USDT supply on ethereum: the Telegraph answer (69292419960.51573) differs from the chain (80281676136.94473) by -13.6884% (tolerance 0.5%); the answer was rejected and the chain value used. |
| uncertain | information | USDT supply on base: the Telegraph answer (69292419960.51573) differs from the chain (24446031.363426) by 283350.5893% (tolerance 0.5%); the answer was rejected and the chain value used. |
| uncertain | disclosure | USDT reserves: the page gives no date for "All Tether tokens are pegged at 1-to-1 with a matching fiat currency and are backed 100% b" (https://tether.to/en/transparency/). |
| uncertain | disclosure | USDT redemption: the page gives no date for "Minimum Tether Token acquisition or redemption amount: 100,000 USD. Fee per redemption: th" (https://tether.to/en/fees/). |
| uncertain | information | USDT reserve attestation answered $179,164,630,051 (answered 179,164,630,051.176, which in the intent's micro-units would be only 179,165; read as whole units) (source: Tether transparency report (https://app.tether.to/transparency.json) and the USDT contract on Ethereum), at least the $80,306,122,168 on Ethereum and Base; the issuer's own report is the authority. |
| uncertain | disclosure | PYUSD reserves: the page gives no date for "Reserves are held 100% in US dollar deposits, US treasuries and cash equivalents. $2.5B+ P" (https://www.paxos.com/pyusd). |
| uncertain | information | PYUSD reserve attestation answered $2,754,709,360, but its source is "defillama", a supply aggregator, not an attestation: it restates circulating supply and says nothing about reserves. Use the issuer's own report. |

### EX-2 EXAMPLE: fund yield sleeve, $15M

Stablecoins a fund lends on Aave v3 and holds in USDS; must be able to leave within a day.

- USDC on ethereum (Aave v3): $6,000,000
- USDT on ethereum (Aave v3): $4,000,000
- USDS on ethereum: $3,000,000
- USDC on base (Aave v3): $2,000,000

| Severity | Topic | Finding |
|---|---|---|
| watch | exposure | USDC on Base (supplied to Aave v3): Aave v3 has $14,312,243 of USDC available to withdraw now; this position is 14.0% of it, earning 4.40% APY (read from Aave). Smart-contract and utilisation risk of Aave apply. |
| info | redemption | USDC on Ethereum (supplied to Aave v3): redeemable with Circle Mint by Circle Mint account holders (not individuals or small businesses); fee not stated on the issuer page read. |
| info | exposure | USDC on Ethereum (supplied to Aave v3): Aave v3 has $887,802,256 of USDC available to withdraw now; this position is 0.7% of it, earning 3.04% APY (read from Aave). Smart-contract and utilisation risk of Aave apply. |
| info | redemption | USDT on Ethereum (supplied to Aave v3): redeeming it with Tether costs $4,000 (0.100%), for verified Tether customers (150 USD verification fee). |
| info | exposure | USDT on Ethereum (supplied to Aave v3): Aave v3 has $520,565,267 of USDT available to withdraw now; this position is 0.8% of it, earning 3.08% APY (read from Aave). Smart-contract and utilisation risk of Aave apply. |
| info | redemption | USDS on Ethereum: the exit to USDC is the LitePSM, which holds $2,116,612,595 USDC now (fees in 0%, out 0%); this holding is 0.1% of it. |
| info | redemption | USDC on Base (supplied to Aave v3): redeemable with Circle Mint by Circle Mint account holders (not individuals or small businesses); fee not stated on the issuer page read. |
| info | settlement | Moving a holding on ethereum costs about $0.00558 per USDC transfer now. |
| info | settlement | Moving a holding on base costs about $0.00063 per USDC transfer now. |
| uncertain | information | USDC supply on ethereum: the Telegraph answer (69291466945.5169) differs from the chain (45087175741.93888) by 53.6833% (tolerance 0.5%); the answer was rejected and the chain value used. |
| uncertain | information | USDC supply on base: the Telegraph answer (69291466945.5169) differs from the chain (4235337201.63498) by 1536.0319% (tolerance 0.5%); the answer was rejected and the chain value used. |
| uncertain | information | USDC reserve attestation answered $69,291,466,946 (answered 69,291,466,945.517, which in the intent's micro-units would be only 69,291; read as whole units), but its source is "defillama", a supply aggregator, not an attestation: it restates circulating supply and says nothing about reserves. Use the issuer's own report. |
| uncertain | information | USDT supply on ethereum: the Telegraph answer (69292419960.51573) differs from the chain (80281676136.94473) by -13.6884% (tolerance 0.5%); the answer was rejected and the chain value used. |
| uncertain | information | USDT supply on base: the Telegraph answer (69292419960.51573) differs from the chain (24446031.363426) by 283350.5893% (tolerance 0.5%); the answer was rejected and the chain value used. |
| uncertain | disclosure | USDT reserves: the page gives no date for "All Tether tokens are pegged at 1-to-1 with a matching fiat currency and are backed 100% b" (https://tether.to/en/transparency/). |
| uncertain | disclosure | USDT redemption: the page gives no date for "Minimum Tether Token acquisition or redemption amount: 100,000 USD. Fee per redemption: th" (https://tether.to/en/fees/). |
| uncertain | information | USDT reserve attestation answered $179,164,630,051 (answered 179,164,630,051.176, which in the intent's micro-units would be only 179,165; read as whole units) (source: Tether transparency report (https://app.tether.to/transparency.json) and the USDT contract on Ethereum), at least the $80,306,122,168 on Ethereum and Base; the issuer's own report is the authority. |
| uncertain | information | USDS supply on ethereum: the Telegraph answer (69294503742.55945) differs from the chain (3105223724.73789) by 2131.5463% (tolerance 0.5%); the answer was rejected and the chain value used. |
| uncertain | information | USDS supply on base: the Telegraph answer (69293257404.48628) differs from the chain (4075129.7112696124) by 1700293.9093% (tolerance 0.5%); the answer was rejected and the chain value used. |
| uncertain | disclosure | USDS reserves: the page gives no date for "USDS Collateral $9.62B; USDS Supply 6.21B (total and circulating supply across USDS and DA" (https://sky.money/). |

### EX-3 EXAMPLE: payments company settlement float, $2M

Float a payments company keeps on Base and Ethereum to settle merchant payouts.

- USDC on base: $1,400,000
- PYUSD on ethereum: $550,000
- USDT on base: $50,000

| Severity | Topic | Finding |
|---|---|---|
| act | redemption | USDT on Base: $50,000 is below USDT's $100,000 redemption minimum, so it cannot be redeemed with the issuer; it can only be sold in the market. |
| watch | liquidity | PYUSD on Ethereum: selling it through the measured DEX pools would take 7.9% of the $6,939,448 of PYUSD they hold (policy 5%); expect slippage, and use redemption or OTC instead. |
| watch | bridge | USDT on Base is a bridged token (l1Token() on Base returns 0xdAC17F958D2ee523a2206206994597C13D831ec7, the Ethereum USDT contract), not issued on Base by USDT's issuer: redemption first needs a withdrawal to Ethereum, which waits at least 24 h after it is proven (Base portal), and the holding carries the bridge's risk. |
| info | redemption | USDC on Base: redeemable with Circle Mint by Circle Mint account holders (not individuals or small businesses); fee not stated on the issuer page read. |
| info | redemption | PYUSD on Ethereum: redeemable with Paxos by Paxos customers; fee none. |
| info | redemption | USDT on Base: redeeming it with Tether costs $1,000 (2.000%), for verified Tether customers (150 USD verification fee). |
| info | settlement | Moving a holding on ethereum costs about $0.00558 per USDC transfer now. |
| info | settlement | Moving a holding on base costs about $0.00063 per USDC transfer now. |
| uncertain | information | USDC supply on ethereum: the Telegraph answer (69291466945.5169) differs from the chain (45087175741.93888) by 53.6833% (tolerance 0.5%); the answer was rejected and the chain value used. |
| uncertain | information | USDC supply on base: the Telegraph answer (69291466945.5169) differs from the chain (4235337201.63498) by 1536.0319% (tolerance 0.5%); the answer was rejected and the chain value used. |
| uncertain | information | USDC reserve attestation answered $69,291,466,946 (answered 69,291,466,945.517, which in the intent's micro-units would be only 69,291; read as whole units), but its source is "defillama", a supply aggregator, not an attestation: it restates circulating supply and says nothing about reserves. Use the issuer's own report. |
| uncertain | information | USDT supply on ethereum: the Telegraph answer (69292419960.51573) differs from the chain (80281676136.94473) by -13.6884% (tolerance 0.5%); the answer was rejected and the chain value used. |
| uncertain | information | USDT supply on base: the Telegraph answer (69292419960.51573) differs from the chain (24446031.363426) by 283350.5893% (tolerance 0.5%); the answer was rejected and the chain value used. |
| uncertain | disclosure | USDT reserves: the page gives no date for "All Tether tokens are pegged at 1-to-1 with a matching fiat currency and are backed 100% b" (https://tether.to/en/transparency/). |
| uncertain | disclosure | USDT redemption: the page gives no date for "Minimum Tether Token acquisition or redemption amount: 100,000 USD. Fee per redemption: th" (https://tether.to/en/fees/). |
| uncertain | information | USDT reserve attestation answered $179,164,630,051 (answered 179,164,630,051.176, which in the intent's micro-units would be only 179,165; read as whole units) (source: Tether transparency report (https://app.tether.to/transparency.json) and the USDT contract on Ethereum), at least the $80,306,122,168 on Ethereum and Base; the issuer's own report is the authority. |
| uncertain | disclosure | PYUSD reserves: the page gives no date for "Reserves are held 100% in US dollar deposits, US treasuries and cash equivalents. $2.5B+ P" (https://www.paxos.com/pyusd). |
| uncertain | information | PYUSD reserve attestation answered $2,754,709,360, but its source is "defillama", a supply aggregator, not an attestation: it restates circulating supply and says nothing about reserves. Use the issuer's own report. |

## Every Telegraph answer bought

| Key | Intent | Params | Miner | Receipt | Signal | Cost | Result |
|---|---|---|---|---|---|---|---|
| price-USDC | CRYPTO_PRICE_USD | `{"symbol":"USDC"}` | 20260828 PREFLIGHT Infrastructure Signals | `0xc37a2eb17076132a…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x53de14a4675130086ab4a96661bc338eb9a1e70f0a218a49c479a643fe079831) | 0.01 | `{"price_usd":0.9997888119999999}` |
| supply-USDC-ethereum | TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL | `{"token":"USDC 0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48 on Ethereum"}` | 154005 Circle Stable Supply | `0x2fd0cc9fd9f3f203…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xc3f2e1cabb8830e2eac28a2019576221945799f0427a47ca9bc6cfcf596f83ac) | 0.01 | `{"total_supply":69291466945.5169}` |
| supply-USDC-base | TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL | `{"token":"USDC 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913 on Base"}` | 154005 Circle Stable Supply | `0xae55a2feb60717d7…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xeaf6cab5525e4df0f1f519608f061db351919020c68ff8fb84d82afb040c90ee) | 0.01 | `{"total_supply":69291466945.5169}` |
| yield-USDC-ethereum | CRYPTO_YIELD_RATE_GENERAL | `{"project":"aave-v3","symbol":"USDC","chain":"Ethereum"}` | 9002 TxLens | `0x32f1362bb5510a86…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xe02801069c1cb1ab43101e0b5ac896b6e4f0ff630700468ee7116a46e4c28a63) | 0.01 | `{"supply_apy":3}` |
| yield-USDC-base | CRYPTO_YIELD_RATE_GENERAL | `{"project":"aave-v3","symbol":"USDC","chain":"Base"}` | 9002 TxLens | `0x5838e5a6c16c2f7c…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xd68802a2c1e38702efb9f2bb0aaa72e9a41e138eb6697e0d1b74fa2198064809) | 0.01 | `{"supply_apy":4.27}` |
| reserve-USDC | ASSET_RESERVE_ATTESTATION_GENERAL | `{"asset":"USDC"}` | 81007 Circle Stablecoin Supply | `0xe0926698e7f1ae81…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xd21033a3df2bfb40752b8b96638f386c9b08a80e71ac42b3160ab71a8d730984) | 0.01 | `{"attested_reserve":69291466945.5169,"asset":"USDC","block":"USDC","source":"defillama"}` |
| news-USDC | NEWS_SEARCH_GENERAL | `{"query":"Circle USDC"}` | 501 Telegraph Sentinel Risk Intelligence | `0x26dabc2c735309cc…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x02fc9847aec9eef0f111e8b03f14b3a1ecffb10d3aa00576a73b81d86f432251) | 0.01 | `{"answer":"1. Circle vs. SoFi: Which Fintech Stock Is a Better Investment Right Now? - Yahoo Finance [Yahoo Finance, Mon, 30 Nov 2026 17:32:` |
| price-USDT | CRYPTO_PRICE_USD | `{"symbol":"USDT"}` | 20260828 PREFLIGHT Infrastructure Signals | `0x3951706b5d6242e1…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x9c5a77bf3960ca9e86ec828b0b08275ac39ad27b1980c04f9aeed3d40827acea) | 0.01 | `{"price_usd":0.99874}` |
| supply-USDT-ethereum | TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL | `{"token":"USDT 0xdAC17F958D2ee523a2206206994597C13D831ec7 on Ethereum"}` | 154005 Circle Stable Supply | `0x8f20160eaf94e79b…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xa6e0c83f6007fc086c11bcd30ff5f68b7e5f1d7093c98cab4680a79cbac65d67) | 0.01 | `{"total_supply":69292419960.51573}` |
| supply-USDT-base | TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL | `{"token":"USDT 0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2 on Base"}` | 154005 Circle Stable Supply | `0x8183d8c87aeed2a9…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x19534286dbadfe73eb5a5ee514b29d8cee6c281a0c8c39e937c1618a63f3279c) | 0.01 | `{"total_supply":69292419960.51573}` |
| yield-USDT-ethereum | CRYPTO_YIELD_RATE_GENERAL | `{"project":"aave-v3","symbol":"USDT","chain":"Ethereum"}` | 501 Telegraph Sentinel Risk Intelligence | `0xa6621551dbb03622…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x9604a535a242951e83a5a7d449546fc3f5e0f501ebac95278b574a5136f3e64a) | 0.01 | `{"supply_apy":303}` |
| reserve-USDT | ASSET_RESERVE_ATTESTATION_GENERAL | `{"asset":"USDT"}` | 81007 Circle Stablecoin Supply | `0x635199ed1bb85c6e…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x2a1e8dcf764b188ea75c96db48a8c85fb8e3dbb8df7257762ebda38bcd5b0fb7) | 0.01 | `{"attested_reserve":179164630051.1762,"asset":"USDT","block":"USDC","source":"Tether transparency report (https://app.tether.to/transparency` |
| news-USDT | NEWS_SEARCH_GENERAL | `{"query":"Tether USDT"}` | -  | - | - | - | failed: The operation was aborted due to timeout |
| price-DAI | CRYPTO_PRICE_USD | `{"symbol":"DAI"}` | 20260828 PREFLIGHT Infrastructure Signals | `0xa10fbca2cd2742b2…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x4281e839844fffa783fbe584e66e718e79e5172b5c19e26dbadabdaa91f210c3) | 0.01 | `{"price_usd":0.999981}` |
| supply-DAI-ethereum | TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL | `{"token":"DAI 0x6B175474E89094C44Da98b954EedeAC495271d0F on Ethereum"}` | 154005 Circle Stable Supply | `0x2cd293590301b26c…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xa505dcea0e5a442a101acbc059b15fac79e11d6075c692936c68a6a4d49df890) | 0.01 | `{"total_supply":69293023773.9381}` |
| supply-DAI-base | TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL | `{"token":"DAI 0x50c5725949A6F0c72E6C4a641F24049A917DB0Cb on Base"}` | 154005 Circle Stable Supply | `0x076f3cb1b881a36f…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x1fedd6044dede8cbaef0e27a075acdba678c8e24d8154d8d6b18e697e376722f) | 0.01 | `{"total_supply":69293023773.9381}` |
| news-DAI | NEWS_SEARCH_GENERAL | `{"query":"Sky USDS DAI stablecoin"}` | 501 Telegraph Sentinel Risk Intelligence | `0xbc3a9057f2bf3f93…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xea2656efaa1eca6855a9a5196a0de31521b37d14b16e676243830d797c036dca) | 0.01 | `{"answer":"1. Sky's USDS stablecoin shrinks 35% as $1.5 billion exits reserves after illicit-finance report - CoinDesk [CoinDesk, Thu, 19 No` |
| price-USDS | CRYPTO_PRICE_USD | `{"symbol":"USDS"}` | 20260828 PREFLIGHT Infrastructure Signals | `0x598e77270d9d5ebe…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xe9d55af662c32d5c7955d1c1d86b0ee7293b11df8bc7f7f4c928f8a69ea083d9) | 0.01 | `{"price_usd":0.999912}` |
| supply-USDS-ethereum | TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL | `{"token":"USDS 0xdC035D45d973E3EC169d2276DDab16f1e407384F on Ethereum"}` | 154005 Circle Stable Supply | `0x26d5ca1186509786…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x40828ab54f901f34b5f06418b7a8e1babdcb470768930c2932a27d713f1c3a9b) | 0.01 | `{"total_supply":69294503742.55945}` |
| supply-USDS-base | TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL | `{"token":"USDS 0x820C137fa70C8691f0e44Dc420a5e53c168921Dc on Base"}` | 154005 Circle Stable Supply | `0x697512c35388e49e…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x1017f8771c8e5953efa287d13f0b80f0d19ae6e064d5a47fa2f93424ab423d08) | 0.01 | `{"total_supply":69293257404.48628}` |
| news-USDS | NEWS_SEARCH_GENERAL | `{"query":"Sky USDS"}` | -  | - | - | - | failed: http 504: an HTML error page, "telegraphprotocol.com / 504: Gateway time-out" |
| price-PYUSD | CRYPTO_PRICE_USD | `{"symbol":"PYUSD"}` | 20260828 PREFLIGHT Infrastructure Signals | `0xe1fa53d283a8e46d…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xd33d16d0ae8dcceecc73426081f6d98a66557524924b9a5624d9708e5303e1e3) | 0.01 | `{"price_usd":0.999914}` |
| supply-PYUSD-ethereum | TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL | `{"token":"PYUSD 0x6c3ea9036406852006290770BEdFcAbA0e23A0e8 on Ethereum"}` | 4433 LiveCert — Sourced Answers for Agents | `0xd82a472089282b6d…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xc959304ff044a363abbf8a565833e48291b723675e2555c679fe06c5eed2226a) | 0.01 | `{"total_supply":1321704831.094932}` |
| yield-PYUSD-ethereum | CRYPTO_YIELD_RATE_GENERAL | `{"project":"aave-v3","symbol":"PYUSD","chain":"Ethereum"}` | 9002 TxLens | `0x720133ac8073c336…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xb9fcbb30d9ed3970f70c986f569be097d938f0209e59e331efcdebf7da4f24b9) | 0.01 | `{"supply_apy":3.8}` |
| reserve-PYUSD | ASSET_RESERVE_ATTESTATION_GENERAL | `{"asset":"PYUSD"}` | 81007 Circle Stablecoin Supply | `0x416411e5a31b4981…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x1dab0764b4382df87df1d45caf2675212d11db0e3a0fd0f1eab3c438fc412c10) | 0.01 | `{"attested_reserve":2754709360000000,"asset":"PYUSD","block":"USDC","source":"defillama"}` |
| news-PYUSD | NEWS_SEARCH_GENERAL | `{"query":"PayPal PYUSD"}` | -  | - | - | - | failed: The operation was aborted due to timeout |
| pool-curve-3pool | LIQUIDITY_DEPTH_VERIFY_GENERAL | `{"pool":"0xbEbc44782C7dB0a1A60Cb6fe97d0b483032FF1C7","chain":"ethereum"}` | 190137 Liq Bitstamp Book | `0x2e77db5dc6a4bb88…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xa30aaa1a798a1d1b5a575a9fd8cb8efafac12beb83e549de8680a3d21380a7e4) | 0.01 | failed: the node could not read the answer into LIQUIDITY_DEPTH_VERIFY_GENERAL's response fields (result_sha |
| pool-univ3-usdc-usdt | LIQUIDITY_DEPTH_VERIFY_GENERAL | `{"pool":"0x3416cF6C708Da44DB2624D63ea0AAef7113527C6","chain":"ethereum"}` | 190137 Liq Bitstamp Book | `0x87f22a5b34ba229c…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x2b0bcfafb005d74998aa429143effdbfbc4231c8ded0cd53500b7ae24b531340) | 0.01 | failed: the node could not read the answer into LIQUIDITY_DEPTH_VERIFY_GENERAL's response fields (result_sha |
| pool-curve-pyusd-usdc | LIQUIDITY_DEPTH_VERIFY_GENERAL | `{"pool":"0x383E6b4437b59fff47B619CBA855CA29342A8559","chain":"ethereum"}` | 190137 Liq Bitstamp Book | `0x9b2fb34b36c8c60b…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xb9e86e28e05848c9239ea064ca8011348f35881274ef7579bb6807d068a288ad) | 0.01 | failed: the node could not read the answer into LIQUIDITY_DEPTH_VERIFY_GENERAL's response fields (result_sha |
| gas-ethereum | GAS_PRICE_GENERAL | `{"chain":"ethereum"}` | 4433 LiveCert — Sourced Answers for Agents | `0x543c33edcf77433a…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x2c7dbe5b2ecda106899565c9aad50ae46201147915160b695fcdcc5525f8b4c9) | 0.01 | `{"chain":"ethereum","gas_price_gwei":0.048003212,"transfer_fee_usd":0.0017,"as_of":"2026-12-01T00:00:07.927Z"}` |
| gas-base | GAS_PRICE_GENERAL | `{"chain":"base"}` | 4433 LiveCert — Sourced Answers for Agents | `0xaa16f9382ceae7da…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x213d5c8528d7676ba3731d401ecf2639396d6c0d82161a676f0f414f4a3235c2) | 0.01 | `{"chain":"base","gas_price_gwei":0.006,"transfer_fee_usd":0.0002,"as_of":"2026-12-01T00:00:26.015Z"}` |
