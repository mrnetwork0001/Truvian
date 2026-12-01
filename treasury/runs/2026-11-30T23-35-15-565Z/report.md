# Stablecoin treasury report, 2026-11-30T23:35:15.565Z

> Stablecoins, contracts, chain reads, Telegraph answers and issuer pages are real and read on this run. The three portfolios are EXAMPLES, not a client's holdings. Disclosure quotes were read from the issuers' pages on 2026-11-30 and re-fetched on this run (status and marker recorded).

Signed: `0x956aECB0b0DEfC2f2631C26ec0FF7366Ebb53245`, sha256 `6a341cb6ee74d4316fe61a79ca4b6df8dbb84a0ab4951a1edad6964ecd10721c`. Telegraph: 31 asks, 27 answered, $0.29. ETH/USD (Chainlink) 1,664.43.

## Facts per stablecoin

| Coin | Price (Chainlink) | Telegraph price | Supply Ethereum (chain) | Telegraph | Supply Base (chain) | Telegraph | Base issuance |
|---|---|---|---|---|---|---|---|
| USDC | 0.99985 | 0.9998 (agrees, [miner 20260828](https://devnode.telegraphprotocol.com/engine/v1/signal/0x0f94e9591d009d555063dea531c8658cdf7e650f081cfcef3fcf522fb1c0054e)) | 45,084,463,955 | 69,289,304,491 (disagrees, [miner 154005](https://devnode.telegraphprotocol.com/engine/v1/signal/0xfebd87cd6e05cd762881688cd8578a77cefdbaebfdcd5b040004a038b3649ddb)) | 4,234,880,081 | 69,289,304,491 (disagrees, [miner 154005](https://devnode.telegraphprotocol.com/engine/v1/signal/0x828567b40bd5ad91c4337b02feddad9938e379eda0383e6024bd3d6666e75ea5)) | issuer-native: issuer-native contract |
| USDT | 0.9988 | 0.9988 (agrees, [miner 20260828](https://devnode.telegraphprotocol.com/engine/v1/signal/0x37e1f514e90a1246300ade8d180c36cb8287326d0ebaaca2002e110bef7e17aa)) | 80,281,676,137 | 69,287,334,982 (disagrees, [miner 154005](https://devnode.telegraphprotocol.com/engine/v1/signal/0x9fd90110884d8d3528f41ea581e1541cec63068d6636b798eea2740530830fd2)) | 24,446,031 | 69,287,334,982 (disagrees, [miner 154005](https://devnode.telegraphprotocol.com/engine/v1/signal/0x651bd55c59a0734212eefbf359c0a47ba52acb8ac9b28d0fd7f4d61ac80f3642)) | bridged: l1Token() on Base returns 0xdAC17F958D2ee523a2206206994597C13D831ec7, the Ethereum USDT contract |
| DAI | 0.99948 | 0.99984 (agrees, [miner 20260828](https://devnode.telegraphprotocol.com/engine/v1/signal/0x6414ed3ad9961a222f3e399225b54155ef76def972f68e3ce0eda3c797c66485)) | 4,310,924,521 | 69,287,536,218 (disagrees, [miner 154005](https://devnode.telegraphprotocol.com/engine/v1/signal/0x43d209e6c5855832ef072a26bb9071b404e60c78199438bfb737b5957654fd60)) | 1,700,607 | 69,287,536,218 (disagrees, [miner 154005](https://devnode.telegraphprotocol.com/engine/v1/signal/0x1d1999747bd980f83958c57fbb7b710da48e4c64b20e01f3e3d99685ad485558)) | bridged: remoteToken() on Base returns 0x6B175474E89094C44Da98b954EedeAC495271d0F, the Ethereum DAI contract |
| USDS | 0.99986 | 0.99994 (agrees, [miner 20260828](https://devnode.telegraphprotocol.com/engine/v1/signal/0xaf6227e699abdbac66cf6426a564c408b06e648aa8963840a7bc29c503056af7)) | 3,103,147,977 | 69,291,295,847 (disagrees, [miner 154005](https://devnode.telegraphprotocol.com/engine/v1/signal/0xecb568ca6206bf90805e4dfabd18b15047a050bc6ff04c26d90fee2c83f39d42)) | 4,075,130 | 69,291,295,847 (disagrees, [miner 154005](https://devnode.telegraphprotocol.com/engine/v1/signal/0x8c0b10e68239bcccc9d8356c4f6b31960cc5b9f9b30dbb7637926906c2214319)) | unknown: the token has neither remoteToken() nor l1Token() |
| PYUSD | 0.99989 | 1 (agrees, [miner 20260828](https://devnode.telegraphprotocol.com/engine/v1/signal/0x24bde713201c94778cb1fe8caabdffb26a6607fbe7ef20ffb12b0003a491bfd7)) | 1,321,702,623 | 1,321,702,623 (agrees, [miner 4433](https://devnode.telegraphprotocol.com/engine/v1/signal/0x97f160ceb141119d04bf2c8ec52113e6a6e85bbc8bb6811471d717ceed3d9a03)) | n/a | - | not on Base |

## Yield and withdrawable liquidity (Aave v3)

| Reserve | APY read from Aave | Telegraph APY | Available to withdraw now |
|---|---|---|---|
| USDC on ethereum | 3.04% | 3% (agrees, [miner 9002](https://devnode.telegraphprotocol.com/engine/v1/signal/0x8dcc0bae3a50f403a1cffaadaa30e9ae47fc37f278ad8da50a3f5eab23d43e38)) | $887,675,400 |
| USDC on base | 4.39% | 4.27% (agrees, [miner 9002](https://devnode.telegraphprotocol.com/engine/v1/signal/0xffa32e4d77c7a9037ab782f5ef1481b63ef363433eba56d3260cb11cfc724a6c)) | $14,326,416 |
| USDT on ethereum | 3.08% | 3.03% (agrees, [miner 9002](https://devnode.telegraphprotocol.com/engine/v1/signal/0x84a80d6cbcbd3e50e1f256d1d18fcb59d329036318d229b13156314cfda711c6)) | $520,378,309 |
| PYUSD on ethereum | 3.88% | 3.8% (agrees, [miner 9002](https://devnode.telegraphprotocol.com/engine/v1/signal/0x0c365d3c9ff5a6302b93091d8aaaab60790be0e6292f937cfce255d409d06d25)) | $1,019,500 |
| USDS savings rate (sUSDS ssr) | 3.8% | not asked | - |

## Exit liquidity and redemption routes

| Pool / route | Measured on chain | Telegraph |
|---|---|---|
| Curve 3pool (DAI/USDC/USDT) | $160,296,309 | n/a (unanswered, failed: the node could not read the answer into LIQUIDITY_DEPTH_VERI) |
| Uniswap v3 USDC/USDT 0.01% | $33,348,707 | n/a (unanswered, failed: the node could not read the answer into LIQUIDITY_DEPTH_VERI) |
| Curve PYUSD/USDC | $21,579,017 | 21,620,685 (agrees, [miner 20260828](https://devnode.telegraphprotocol.com/engine/v1/signal/0x7b107a78deab3238a634e0050a7f8872dcbe0402d7eb4fe2012b6d5a75d2c11f)) |
| Sky LitePSM (DAI/USDS to USDC) | $2,114,238,003 USDC, fee in 0% / out 0% | not asked |
| Base withdrawal to Ethereum | proof maturity 86400 s, dispute game finality 0 s (OptimismPortal) | not asked |

## Settlement cost (one USDC transfer, to a fresh address that holds no USDC)

| Chain | Gas | Gas price (chain) | Telegraph gas price | L1 fee bound | Cost |
|---|---|---|---|---|---|
| ethereum | 63078 | 0.061183 gwei | 0.068477 (agrees, [miner 4433](https://devnode.telegraphprotocol.com/engine/v1/signal/0x3657534064516a33d9a2fd6120b905746453dbf47f9a80bc0c2068c4af6f9ea9)) | 0 wei | $0.00642 |
| base | 62989 | 0.006 gwei | 0.006 (agrees, [miner 4433](https://devnode.telegraphprotocol.com/engine/v1/signal/0xa835bb9946043cbb207dec6d485c4fc844949059f912e454cfa0dc4b87460c9a)) | 762997868 wei | $0.00063 |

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

- **USDC** ([miner 501](https://devnode.telegraphprotocol.com/engine/v1/signal/0xdda7354fd6d81c363eafc00265eeaad4e4b7240f4e4ba9f545951cd4f1781ce1)): 1. Circle vs. SoFi: Which Fintech Stock Is a Better Investment Right Now? - Yahoo Finance [Yahoo Finance, Mon, 30 Nov 2026 17:32:00 GMT] 2. Circle given 'hold' rating by Jefferies as stablecoin competition raises execution risks - Proactive financial news [Proactive financial news, Mon, 30 Nov 2026 19:43:00 GMT] 3. USDC Treasury mints 250 million USDC on Solana as Circle’s pattern continues - Cryp
- **USDT** (failed: The operation was aborted due to timeout): no usable answer
- **DAI** ([miner 501](https://devnode.telegraphprotocol.com/engine/v1/signal/0xd832107353b7cf707724e1498ae70b1abf7fc36b70f724a094a18f25c0787313)): 1. Sky's USDS stablecoin shrinks 35% as $1.5 billion exits reserves after illicit-finance report - CoinDesk [CoinDesk, Thu, 19 Nov 2026 08:00:00 GMT] 2. A Guide To Stablecoins: Multi-Collateral-Backed Stablecoins—DAI, USDS - Ark Invest [Ark Invest, Thu, 25 Jun 2026 07:00:00 GMT] 3. Sky’s USDS stablecoin shrinks 35% as $1.5B exits reserves - Crypto Briefing [Crypto Briefing, Thu, 19 Nov 2026 08:00:
- **USDS** ([miner 501](https://devnode.telegraphprotocol.com/engine/v1/signal/0x5cba317c13babb2f14859fc3f3d28169a1ca9d52779e57f22364d56238f5614f)): 1. Sky price today, SKY to USD live price, marketcap and chart - CoinMarketCap [CoinMarketCap, Sun, 29 Nov 2026 20:39:38 GMT] 2. Galaxy-led investors buy $103M in SKY tokens to ease liquidity crunch - TradingView [TradingView, Mon, 30 Nov 2026 22:16:24 GMT] 3. Why Is SKY Going Down? stUSDS Crunch Spurs $25M Plan - Bitcoin Foundation [Bitcoin Foundation, Sun, 29 Nov 2026 10:15:14 GMT] 4. Galaxy-Led
- **PYUSD** (failed: The operation was aborted due to timeout): no usable answer

## Information the desk could not trust (investigated, rejected or missing)

- **USDC** (uncertain): USDC supply on ethereum: the Telegraph answer (69289304490.70319) differs from the chain (45084463955.22049) by 53.6878% (tolerance 0.5%); the answer was rejected and the chain value used.
- **USDC** (uncertain): USDC supply on base: the Telegraph answer (69289304490.70319) differs from the chain (4234880080.708245) by 1536.1574% (tolerance 0.5%); the answer was rejected and the chain value used.
- **USDC** (uncertain): USDC reserve attestation answered $69,289,304,491 (answered 69,289,304,490.703, which in the intent's micro-units would be only 69,289; read as whole units), but its source is "defillama", a supply aggregator, not an attestation: it restates circulating supply and says nothing about reserves. Use the issuer's own report.
- **USDT** (uncertain): USDT supply on ethereum: the Telegraph answer (69287334982.06627) differs from the chain (80281676136.94473) by -13.6947% (tolerance 0.5%); the answer was rejected and the chain value used.
- **USDT** (uncertain): USDT supply on base: the Telegraph answer (69287334982.06627) differs from the chain (24446031.363426) by 283329.7885% (tolerance 0.5%); the answer was rejected and the chain value used.
- **USDT** (uncertain): USDT reserves: the page gives no date for "All Tether tokens are pegged at 1-to-1 with a matching fiat currency and are backed 100% b" (https://tether.to/en/transparency/).
- **USDT** (uncertain): USDT redemption: the page gives no date for "Minimum Tether Token acquisition or redemption amount: 100,000 USD. Fee per redemption: th" (https://tether.to/en/fees/).
- **USDT** (uncertain): USDT reserve attestation answered $179,164,630,051 (answered 179,164,630,051.176, which in the intent's micro-units would be only 179,165; read as whole units) (source: Tether transparency report (https://app.tether.to/transparency.json) and the USDT contract on Ethereum), at least the $80,306,122,168 on Ethereum and Base; the issuer's own report is the authority.
- **DAI** (uncertain): DAI supply on ethereum: the Telegraph answer (69287536217.73302) differs from the chain (4310924521.409928) by 1507.2547% (tolerance 0.5%); the answer was rejected and the chain value used.
- **DAI** (uncertain): DAI supply on base: the Telegraph answer (69287536217.73302) differs from the chain (1700607.051930716) by 4074182.5416% (tolerance 0.5%); the answer was rejected and the chain value used.
- **DAI** (uncertain): DAI redemption: the page gives no date for "1:1 USDC to USDS conversion. Both ways. Swap anytime. No fees, no slippage." (https://sky.money/).
- **USDS** (uncertain): USDS supply on ethereum: the Telegraph answer (69291295846.51918) differs from the chain (3103147976.773851) by 2132.9356% (tolerance 0.5%); the answer was rejected and the chain value used.
- **USDS** (uncertain): USDS supply on base: the Telegraph answer (69291295846.51918) differs from the chain (4075129.7112696124) by 1700245.7744% (tolerance 0.5%); the answer was rejected and the chain value used.
- **USDS** (uncertain): USDS reserves: the page gives no date for "USDS Collateral $9.62B; USDS Supply 6.21B (total and circulating supply across USDS and DA" (https://sky.money/).
- **PYUSD** (uncertain): PYUSD reserves: the page gives no date for "Reserves are held 100% in US dollar deposits, US treasuries and cash equivalents. $2.5B+ P" (https://www.paxos.com/pyusd).
- **PYUSD** (uncertain): PYUSD reserve attestation answered $2,754,709,360, but its source is "defillama", a supply aggregator, not an attestation: it restates circulating supply and says nothing about reserves. Use the issuer's own report.
- **Curve 3pool (DAI/USDC/USDT)** (uncertain): Curve 3pool (DAI/USDC/USDT): no usable Telegraph liquidity answer; the chain figure is used alone.
- **Uniswap v3 USDC/USDT 0.01%** (uncertain): Uniswap v3 USDC/USDT 0.01%: no usable Telegraph liquidity answer; the chain figure is used alone.
- **miner 154005** (uncertain): Miner 154005 answered about 69,289,304,491 for USDC on Ethereum, USDC on Base, USDT on Ethereum, USDT on Base, DAI on Ethereum, DAI on Base, USDS on Ethereum, USDS on Base alike: one figure for 8 different questions, so it is not answering the question asked. All 8 of these answers were rejected.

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
| watch | liquidity | USDC on Ethereum: selling it through the measured DEX pools would take 43.7% of the $45,749,991 of USDC they hold (policy 5%); expect slippage, and use redemption or OTC instead. |
| watch | liquidity | USDT on Ethereum: selling it through the measured DEX pools would take 5.8% of the $137,745,112 of USDT they hold (policy 5%); expect slippage, and use redemption or OTC instead. |
| watch | liquidity | PYUSD on Ethereum: selling it through the measured DEX pools would take 57.6% of the $6,939,448 of PYUSD they hold (policy 5%); expect slippage, and use redemption or OTC instead. |
| info | redemption | USDC on Ethereum: redeemable with Circle Mint by Circle Mint account holders (not individuals or small businesses); fee not stated on the issuer page read. |
| info | redemption | USDC on Base: redeemable with Circle Mint by Circle Mint account holders (not individuals or small businesses); fee not stated on the issuer page read. |
| info | redemption | USDT on Ethereum: redeeming it with Tether costs $8,000 (0.100%), for verified Tether customers (150 USD verification fee). |
| info | redemption | PYUSD on Ethereum: redeemable with Paxos by Paxos customers; fee none. |
| info | settlement | Moving a holding on ethereum costs about $0.00642 per USDC transfer now. |
| info | settlement | Moving a holding on base costs about $0.00063 per USDC transfer now. |
| uncertain | information | USDC supply on ethereum: the Telegraph answer (69289304490.70319) differs from the chain (45084463955.22049) by 53.6878% (tolerance 0.5%); the answer was rejected and the chain value used. |
| uncertain | information | USDC supply on base: the Telegraph answer (69289304490.70319) differs from the chain (4234880080.708245) by 1536.1574% (tolerance 0.5%); the answer was rejected and the chain value used. |
| uncertain | information | USDC reserve attestation answered $69,289,304,491 (answered 69,289,304,490.703, which in the intent's micro-units would be only 69,289; read as whole units), but its source is "defillama", a supply aggregator, not an attestation: it restates circulating supply and says nothing about reserves. Use the issuer's own report. |
| uncertain | information | USDT supply on ethereum: the Telegraph answer (69287334982.06627) differs from the chain (80281676136.94473) by -13.6947% (tolerance 0.5%); the answer was rejected and the chain value used. |
| uncertain | information | USDT supply on base: the Telegraph answer (69287334982.06627) differs from the chain (24446031.363426) by 283329.7885% (tolerance 0.5%); the answer was rejected and the chain value used. |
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
| watch | exposure | USDC on Base (supplied to Aave v3): Aave v3 has $14,326,416 of USDC available to withdraw now; this position is 14.0% of it, earning 4.39% APY (read from Aave). Smart-contract and utilisation risk of Aave apply. |
| info | redemption | USDC on Ethereum (supplied to Aave v3): redeemable with Circle Mint by Circle Mint account holders (not individuals or small businesses); fee not stated on the issuer page read. |
| info | exposure | USDC on Ethereum (supplied to Aave v3): Aave v3 has $887,675,400 of USDC available to withdraw now; this position is 0.7% of it, earning 3.04% APY (read from Aave). Smart-contract and utilisation risk of Aave apply. |
| info | redemption | USDT on Ethereum (supplied to Aave v3): redeeming it with Tether costs $4,000 (0.100%), for verified Tether customers (150 USD verification fee). |
| info | exposure | USDT on Ethereum (supplied to Aave v3): Aave v3 has $520,378,309 of USDT available to withdraw now; this position is 0.8% of it, earning 3.08% APY (read from Aave). Smart-contract and utilisation risk of Aave apply. |
| info | redemption | USDS on Ethereum: the exit to USDC is the LitePSM, which holds $2,114,238,003 USDC now (fees in 0%, out 0%); this holding is 0.1% of it. |
| info | redemption | USDC on Base (supplied to Aave v3): redeemable with Circle Mint by Circle Mint account holders (not individuals or small businesses); fee not stated on the issuer page read. |
| info | settlement | Moving a holding on ethereum costs about $0.00642 per USDC transfer now. |
| info | settlement | Moving a holding on base costs about $0.00063 per USDC transfer now. |
| uncertain | information | USDC supply on ethereum: the Telegraph answer (69289304490.70319) differs from the chain (45084463955.22049) by 53.6878% (tolerance 0.5%); the answer was rejected and the chain value used. |
| uncertain | information | USDC supply on base: the Telegraph answer (69289304490.70319) differs from the chain (4234880080.708245) by 1536.1574% (tolerance 0.5%); the answer was rejected and the chain value used. |
| uncertain | information | USDC reserve attestation answered $69,289,304,491 (answered 69,289,304,490.703, which in the intent's micro-units would be only 69,289; read as whole units), but its source is "defillama", a supply aggregator, not an attestation: it restates circulating supply and says nothing about reserves. Use the issuer's own report. |
| uncertain | information | USDT supply on ethereum: the Telegraph answer (69287334982.06627) differs from the chain (80281676136.94473) by -13.6947% (tolerance 0.5%); the answer was rejected and the chain value used. |
| uncertain | information | USDT supply on base: the Telegraph answer (69287334982.06627) differs from the chain (24446031.363426) by 283329.7885% (tolerance 0.5%); the answer was rejected and the chain value used. |
| uncertain | disclosure | USDT reserves: the page gives no date for "All Tether tokens are pegged at 1-to-1 with a matching fiat currency and are backed 100% b" (https://tether.to/en/transparency/). |
| uncertain | disclosure | USDT redemption: the page gives no date for "Minimum Tether Token acquisition or redemption amount: 100,000 USD. Fee per redemption: th" (https://tether.to/en/fees/). |
| uncertain | information | USDT reserve attestation answered $179,164,630,051 (answered 179,164,630,051.176, which in the intent's micro-units would be only 179,165; read as whole units) (source: Tether transparency report (https://app.tether.to/transparency.json) and the USDT contract on Ethereum), at least the $80,306,122,168 on Ethereum and Base; the issuer's own report is the authority. |
| uncertain | information | USDS supply on ethereum: the Telegraph answer (69291295846.51918) differs from the chain (3103147976.773851) by 2132.9356% (tolerance 0.5%); the answer was rejected and the chain value used. |
| uncertain | information | USDS supply on base: the Telegraph answer (69291295846.51918) differs from the chain (4075129.7112696124) by 1700245.7744% (tolerance 0.5%); the answer was rejected and the chain value used. |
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
| info | settlement | Moving a holding on ethereum costs about $0.00642 per USDC transfer now. |
| info | settlement | Moving a holding on base costs about $0.00063 per USDC transfer now. |
| uncertain | information | USDC supply on ethereum: the Telegraph answer (69289304490.70319) differs from the chain (45084463955.22049) by 53.6878% (tolerance 0.5%); the answer was rejected and the chain value used. |
| uncertain | information | USDC supply on base: the Telegraph answer (69289304490.70319) differs from the chain (4234880080.708245) by 1536.1574% (tolerance 0.5%); the answer was rejected and the chain value used. |
| uncertain | information | USDC reserve attestation answered $69,289,304,491 (answered 69,289,304,490.703, which in the intent's micro-units would be only 69,289; read as whole units), but its source is "defillama", a supply aggregator, not an attestation: it restates circulating supply and says nothing about reserves. Use the issuer's own report. |
| uncertain | information | USDT supply on ethereum: the Telegraph answer (69287334982.06627) differs from the chain (80281676136.94473) by -13.6947% (tolerance 0.5%); the answer was rejected and the chain value used. |
| uncertain | information | USDT supply on base: the Telegraph answer (69287334982.06627) differs from the chain (24446031.363426) by 283329.7885% (tolerance 0.5%); the answer was rejected and the chain value used. |
| uncertain | disclosure | USDT reserves: the page gives no date for "All Tether tokens are pegged at 1-to-1 with a matching fiat currency and are backed 100% b" (https://tether.to/en/transparency/). |
| uncertain | disclosure | USDT redemption: the page gives no date for "Minimum Tether Token acquisition or redemption amount: 100,000 USD. Fee per redemption: th" (https://tether.to/en/fees/). |
| uncertain | information | USDT reserve attestation answered $179,164,630,051 (answered 179,164,630,051.176, which in the intent's micro-units would be only 179,165; read as whole units) (source: Tether transparency report (https://app.tether.to/transparency.json) and the USDT contract on Ethereum), at least the $80,306,122,168 on Ethereum and Base; the issuer's own report is the authority. |
| uncertain | disclosure | PYUSD reserves: the page gives no date for "Reserves are held 100% in US dollar deposits, US treasuries and cash equivalents. $2.5B+ P" (https://www.paxos.com/pyusd). |
| uncertain | information | PYUSD reserve attestation answered $2,754,709,360, but its source is "defillama", a supply aggregator, not an attestation: it restates circulating supply and says nothing about reserves. Use the issuer's own report. |

## Every Telegraph answer bought

| Key | Intent | Params | Miner | Receipt | Signal | Cost | Result |
|---|---|---|---|---|---|---|---|
| price-USDC | CRYPTO_PRICE_USD | `{"symbol":"USDC"}` | 20260828 PREFLIGHT Infrastructure Signals | `0x6a557f24fffbbbad…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x0f94e9591d009d555063dea531c8658cdf7e650f081cfcef3fcf522fb1c0054e) | 0.01 | `{"price_usd":0.9997987999999999}` |
| supply-USDC-ethereum | TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL | `{"token":"USDC 0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48 on Ethereum"}` | 154005 Circle Stable Supply | `0x5ea72e059ae83b9f…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xfebd87cd6e05cd762881688cd8578a77cefdbaebfdcd5b040004a038b3649ddb) | 0.01 | `{"total_supply":69289304490.70319}` |
| supply-USDC-base | TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL | `{"token":"USDC 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913 on Base"}` | 154005 Circle Stable Supply | `0x1ec9207fb3f6fe81…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x828567b40bd5ad91c4337b02feddad9938e379eda0383e6024bd3d6666e75ea5) | 0.01 | `{"total_supply":69289304490.70319}` |
| yield-USDC-ethereum | CRYPTO_YIELD_RATE_GENERAL | `{"project":"aave-v3","symbol":"USDC","chain":"Ethereum"}` | 9002 TxLens | `0xc1d166b08af4c13b…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x8dcc0bae3a50f403a1cffaadaa30e9ae47fc37f278ad8da50a3f5eab23d43e38) | 0.01 | `{"supply_apy":3}` |
| yield-USDC-base | CRYPTO_YIELD_RATE_GENERAL | `{"project":"aave-v3","symbol":"USDC","chain":"Base"}` | 9002 TxLens | `0xdf54e048fc104e84…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xffa32e4d77c7a9037ab782f5ef1481b63ef363433eba56d3260cb11cfc724a6c) | 0.01 | `{"supply_apy":4.27}` |
| reserve-USDC | ASSET_RESERVE_ATTESTATION_GENERAL | `{"asset":"USDC"}` | 81007 Circle Stablecoin Supply | `0x8776dd8d651ce184…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xb15d9e26cb430d507331689addfccb56e8a74d59b5e08f794b0062788736a07b) | 0.01 | `{"attested_reserve":69289304490.70319,"asset":"USDC","block":"USDC","source":"defillama"}` |
| news-USDC | NEWS_SEARCH_GENERAL | `{"query":"Circle USDC"}` | 501 Telegraph Sentinel Risk Intelligence | `0x0896a46565dfea7e…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xdda7354fd6d81c363eafc00265eeaad4e4b7240f4e4ba9f545951cd4f1781ce1) | 0.01 | `{"answer":"1. Circle vs. SoFi: Which Fintech Stock Is a Better Investment Right Now? - Yahoo Finance [Yahoo Finance, Mon, 30 Nov 2026 17:32:` |
| price-USDT | CRYPTO_PRICE_USD | `{"symbol":"USDT"}` | 20260828 PREFLIGHT Infrastructure Signals | `0x667619e09a434a44…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x37e1f514e90a1246300ade8d180c36cb8287326d0ebaaca2002e110bef7e17aa) | 0.01 | `{"price_usd":0.9988}` |
| supply-USDT-ethereum | TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL | `{"token":"USDT 0xdAC17F958D2ee523a2206206994597C13D831ec7 on Ethereum"}` | 154005 Circle Stable Supply | `0xa32182cfd4e2d502…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x9fd90110884d8d3528f41ea581e1541cec63068d6636b798eea2740530830fd2) | 0.01 | `{"total_supply":69287334982.06627}` |
| supply-USDT-base | TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL | `{"token":"USDT 0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2 on Base"}` | 154005 Circle Stable Supply | `0xcb330191580c3981…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x651bd55c59a0734212eefbf359c0a47ba52acb8ac9b28d0fd7f4d61ac80f3642) | 0.01 | `{"total_supply":69287334982.06627}` |
| yield-USDT-ethereum | CRYPTO_YIELD_RATE_GENERAL | `{"project":"aave-v3","symbol":"USDT","chain":"Ethereum"}` | 9002 TxLens | `0x8319605d7d49bdc5…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x84a80d6cbcbd3e50e1f256d1d18fcb59d329036318d229b13156314cfda711c6) | 0.01 | `{"supply_apy":3.03}` |
| reserve-USDT | ASSET_RESERVE_ATTESTATION_GENERAL | `{"asset":"USDT"}` | 81007 Circle Stablecoin Supply | `0xdbab997ffdb3add6…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x3d03b6f751c9175b0a6b48ac3c1f72b9e9394965f6ec5ec47df0632e4f4129c6) | 0.01 | `{"attested_reserve":179164630051.1762,"asset":"USDT","block":"2026-09-30","source":"Tether transparency report (https://app.tether.to/transp` |
| news-USDT | NEWS_SEARCH_GENERAL | `{"query":"Tether USDT"}` | -  | - | - | - | failed: The operation was aborted due to timeout |
| price-DAI | CRYPTO_PRICE_USD | `{"symbol":"DAI"}` | 20260828 PREFLIGHT Infrastructure Signals | `0x70bb4536c3646359…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x6414ed3ad9961a222f3e399225b54155ef76def972f68e3ce0eda3c797c66485) | 0.01 | `{"price_usd":0.9998438761480873}` |
| supply-DAI-ethereum | TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL | `{"token":"DAI 0x6B175474E89094C44Da98b954EedeAC495271d0F on Ethereum"}` | 154005 Circle Stable Supply | `0x091a1aee8fa15cfb…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x43d209e6c5855832ef072a26bb9071b404e60c78199438bfb737b5957654fd60) | 0.01 | `{"total_supply":69287536217.73302}` |
| supply-DAI-base | TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL | `{"token":"DAI 0x50c5725949A6F0c72E6C4a641F24049A917DB0Cb on Base"}` | 154005 Circle Stable Supply | `0x6b20976ed236d0a3…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x1d1999747bd980f83958c57fbb7b710da48e4c64b20e01f3e3d99685ad485558) | 0.01 | `{"total_supply":69287536217.73302}` |
| news-DAI | NEWS_SEARCH_GENERAL | `{"query":"Sky USDS DAI stablecoin"}` | 501 Telegraph Sentinel Risk Intelligence | `0x497664eb25d0ad2d…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xd832107353b7cf707724e1498ae70b1abf7fc36b70f724a094a18f25c0787313) | 0.01 | `{"answer":"1. Sky's USDS stablecoin shrinks 35% as $1.5 billion exits reserves after illicit-finance report - CoinDesk [CoinDesk, Thu, 19 No` |
| price-USDS | CRYPTO_PRICE_USD | `{"symbol":"USDS"}` | 20260828 PREFLIGHT Infrastructure Signals | `0x114dcef880e0c52a…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xaf6227e699abdbac66cf6426a564c408b06e648aa8963840a7bc29c503056af7) | 0.01 | `{"price_usd":0.999944}` |
| supply-USDS-ethereum | TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL | `{"token":"USDS 0xdC035D45d973E3EC169d2276DDab16f1e407384F on Ethereum"}` | 154005 Circle Stable Supply | `0x836b62d309a1e901…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xecb568ca6206bf90805e4dfabd18b15047a050bc6ff04c26d90fee2c83f39d42) | 0.01 | `{"total_supply":69291295846.51918}` |
| supply-USDS-base | TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL | `{"token":"USDS 0x820C137fa70C8691f0e44Dc420a5e53c168921Dc on Base"}` | 154005 Circle Stable Supply | `0xcfdb1c4afe1490b3…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x8c0b10e68239bcccc9d8356c4f6b31960cc5b9f9b30dbb7637926906c2214319) | 0.01 | `{"total_supply":69291295846.51918}` |
| news-USDS | NEWS_SEARCH_GENERAL | `{"query":"Sky USDS"}` | 501 Telegraph Sentinel Risk Intelligence | `0xd7c552d97074ebb4…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x5cba317c13babb2f14859fc3f3d28169a1ca9d52779e57f22364d56238f5614f) | 0.01 | `{"answer":"1. Sky price today, SKY to USD live price, marketcap and chart - CoinMarketCap [CoinMarketCap, Sun, 29 Nov 2026 20:39:38 GMT] 2. ` |
| price-PYUSD | CRYPTO_PRICE_USD | `{"symbol":"PYUSD"}` | 20260828 PREFLIGHT Infrastructure Signals | `0xde9dd9543eb6ed94…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x24bde713201c94778cb1fe8caabdffb26a6607fbe7ef20ffb12b0003a491bfd7) | 0.01 | `{"price_usd":1}` |
| supply-PYUSD-ethereum | TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL | `{"token":"PYUSD 0x6c3ea9036406852006290770BEdFcAbA0e23A0e8 on Ethereum"}` | 4433 LiveCert — Sourced Answers for Agents | `0x36cb717bff6d82d7…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x97f160ceb141119d04bf2c8ec52113e6a6e85bbc8bb6811471d717ceed3d9a03) | 0.01 | `{"total_supply":1321702622.844932}` |
| yield-PYUSD-ethereum | CRYPTO_YIELD_RATE_GENERAL | `{"project":"aave-v3","symbol":"PYUSD","chain":"Ethereum"}` | 9002 TxLens | `0x509a113d5f943a3c…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x0c365d3c9ff5a6302b93091d8aaaab60790be0e6292f937cfce255d409d06d25) | 0.01 | `{"supply_apy":3.8}` |
| reserve-PYUSD | ASSET_RESERVE_ATTESTATION_GENERAL | `{"asset":"PYUSD"}` | 81007 Circle Stablecoin Supply | `0x21eb3ad73cff6b0a…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xde00996dbdcc25e94098c4d953b88c711b9233789f7cd309a36b305b507d0886) | 0.01 | `{"attested_reserve":2754709360000000,"asset":"PYUSD","block":"USDC","source":"defillama"}` |
| news-PYUSD | NEWS_SEARCH_GENERAL | `{"query":"PayPal PYUSD"}` | -  | - | - | - | failed: The operation was aborted due to timeout |
| pool-curve-3pool | LIQUIDITY_DEPTH_VERIFY_GENERAL | `{"pool":"0xbEbc44782C7dB0a1A60Cb6fe97d0b483032FF1C7","chain":"ethereum"}` | 190137 Liq Bitstamp Book | `0x0a75ba472069f182…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xc37bf1baf55d08caaa2ce745f56ba171063a878355814d1d8707b7815069ed7b) | 0.01 | failed: the node could not read the answer into LIQUIDITY_DEPTH_VERIFY_GENERAL's response fields (result_sha |
| pool-univ3-usdc-usdt | LIQUIDITY_DEPTH_VERIFY_GENERAL | `{"pool":"0x3416cF6C708Da44DB2624D63ea0AAef7113527C6","chain":"ethereum"}` | 190137 Liq Bitstamp Book | `0x74eb8e05dac7e574…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x7ffc4411acf65fdd58d4922241797c157ffad1a2e416553b6843f160d7de1620) | 0.01 | failed: the node could not read the answer into LIQUIDITY_DEPTH_VERIFY_GENERAL's response fields (result_sha |
| pool-curve-pyusd-usdc | LIQUIDITY_DEPTH_VERIFY_GENERAL | `{"pool":"0x383E6b4437b59fff47B619CBA855CA29342A8559","chain":"ethereum"}` | 20260828 PREFLIGHT Infrastructure Signals | `0x187ba7dd13ad1af6…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x7b107a78deab3238a634e0050a7f8872dcbe0402d7eb4fe2012b6d5a75d2c11f) | 0.01 | `{"liquidity_usd":21620685.2421}` |
| gas-ethereum | GAS_PRICE_GENERAL | `{"chain":"ethereum"}` | 4433 LiveCert — Sourced Answers for Agents | `0x7ca8acea5272d5a8…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x3657534064516a33d9a2fd6120b905746453dbf47f9a80bc0c2068c4af6f9ea9) | 0.01 | `{"chain":"ethereum","gas_price_gwei":0.068476987,"transfer_fee_usd":0.0021,"as_of":"2026-11-30T23:46:19.423Z"}` |
| gas-base | GAS_PRICE_GENERAL | `{"chain":"base"}` | 4433 LiveCert — Sourced Answers for Agents | `0x48a10180695e8833…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xa835bb9946043cbb207dec6d485c4fc844949059f912e454cfa0dc4b87460c9a) | 0.01 | `{"chain":"base","gas_price_gwei":0.006,"transfer_fee_usd":0.0002,"as_of":"2026-11-30T23:46:54.245Z"}` |
