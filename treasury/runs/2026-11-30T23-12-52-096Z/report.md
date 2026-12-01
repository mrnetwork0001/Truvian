# Stablecoin treasury report, 2026-11-30T23:12:52.096Z

> Stablecoins, contracts, chain reads, Telegraph answers and issuer pages are real and read on this run. The three portfolios are EXAMPLES, not a client's holdings. Disclosure quotes were read from the issuers' pages on 2026-11-30 and re-fetched on this run (status and marker recorded).

Signed: `0x956aECB0b0DEfC2f2631C26ec0FF7366Ebb53245`, sha256 `343b2ccfb5954e5eb444f8e1bb2231e69c407168b1a97df2fed29fd95e05a557`. Telegraph: 31 asks, 24 answered, $0.25. ETH/USD (Chainlink) 1,664.43.

## Facts per stablecoin

| Coin | Price (Chainlink) | Telegraph price | Supply Ethereum (chain) | Telegraph | Supply Base (chain) | Telegraph | Base issuance |
|---|---|---|---|---|---|---|---|
| USDC | 0.99985 | 0.99977 (agrees, [miner 20260828](https://devnode.telegraphprotocol.com/engine/v1/signal/0xd9e922dc8f9d35e004bcd152c13e82db915b6a01fc17345bf35c17edcf73f32c)) | 45,083,234,453 | 69,294,247,464 (disagrees, [miner 154005](https://devnode.telegraphprotocol.com/engine/v1/signal/0x82227c6ad93c9c077847e5029dd3b96b7ce42ac9c1f71d103208f74470f75e37)) | 4,233,765,953 | 69,295,125,420 (disagrees, [miner 154005](https://devnode.telegraphprotocol.com/engine/v1/signal/0x2349ecf173e2a5b2f5d0499b53b56f74967912cb926aaadd910630f6a146b1d6)) | issuer-native: issuer-native contract |
| USDT | 0.9988 | 0.9987 (agrees, [miner 20260828](https://devnode.telegraphprotocol.com/engine/v1/signal/0x153562e58d0fcddc19c7dc52ce12e7f426a211a896ddac11f0acb781b414dd2e)) | 80,281,676,137 | 69,294,474,410 (disagrees, [miner 154005](https://devnode.telegraphprotocol.com/engine/v1/signal/0xef71a1d6f094cc0f0729379ba90b040bdeba7041202447efedd2aa7aff3fc308)) | 24,446,031 | 69,294,474,410 (disagrees, [miner 154005](https://devnode.telegraphprotocol.com/engine/v1/signal/0x1c24b9be6a8d1b224a949140b2e737d25087e8ac6b0883f2695e3dfa2b57c22c)) | bridged: l1Token() on Base returns 0xdAC17F958D2ee523a2206206994597C13D831ec7, the Ethereum USDT contract |
| DAI | 0.99948 | 0.99974 (agrees, [miner 20260828](https://devnode.telegraphprotocol.com/engine/v1/signal/0x09c792360a62dcc532fe7cdc520958df1de5d2195f3588286c865274384af8ad)) | 4,311,505,740 | 69,292,777,452 (disagrees, [miner 154005](https://devnode.telegraphprotocol.com/engine/v1/signal/0x1d6125ed774fc4abcdaf4537e2b4e4a0f1e218f062b666bf81e168f2fe049fb6)) | 1,700,607 | 69,292,998,754 (disagrees, [miner 154005](https://devnode.telegraphprotocol.com/engine/v1/signal/0x99f732e2964aab21b52783d5c05eb2d87cde2be8e9e49e6c65b3152531f06345)) | bridged: remoteToken() on Base returns 0x6B175474E89094C44Da98b954EedeAC495271d0F, the Ethereum DAI contract |
| USDS | 0.99986 | 0.99998 (agrees, [miner 20260828](https://devnode.telegraphprotocol.com/engine/v1/signal/0x5333411da77458dba86119da25554cb37916b3895eb134084e4c9e069f7ff59b)) | 3,101,479,907 | 69,292,996,070 (disagrees, [miner 154005](https://devnode.telegraphprotocol.com/engine/v1/signal/0x122fb59fa9ec25d81614317d0dd7cfdb96feff0cc7e574bdc865e4159479bb79)) | 4,075,130 | 4,075,130 (agrees, [miner 4433](https://devnode.telegraphprotocol.com/engine/v1/signal/0x9f31de280c69f2b7b51e762260cfe1f3bbd8cd1cc50b9d3f816bad1956afcf79)) | unknown: the token has neither remoteToken() nor l1Token() |
| PYUSD | 0.99989 | 0.99995 (agrees, [miner 20260828](https://devnode.telegraphprotocol.com/engine/v1/signal/0x09035fb467ec1eec258e94f253214b5968c758aaac4549dbf4d43d9b5a16e6d8)) | 1,321,702,346 | 1,321,702,346 (agrees, [miner 4433](https://devnode.telegraphprotocol.com/engine/v1/signal/0x3f9e3dec071a09a3db53d46eec872c9f8e1d1f90e3635cb9e7c547df3bdc1e45)) | n/a | - | not on Base |

## Yield and withdrawable liquidity (Aave v3)

| Reserve | APY read from Aave | Telegraph APY | Available to withdraw now |
|---|---|---|---|
| USDC on ethereum | 3.04% | 3.02% (agrees, [miner 9002](https://devnode.telegraphprotocol.com/engine/v1/signal/0x94a796fc0edab57f5555da5bdf82e2ca6705b1278acdca9ca913cc46e3decbf2)) | $890,016,349 |
| USDC on base | 4.35% | 4.37% (agrees, [miner 9002](https://devnode.telegraphprotocol.com/engine/v1/signal/0xcaac798b72fe4b712cef7bfad5195fb049cbe60f05ee53883e28f25b91827d63)) | $14,382,384 |
| USDT on ethereum | 3.08% | 3.03% (agrees, [miner 501](https://devnode.telegraphprotocol.com/engine/v1/signal/0x487f656f1be182ae2a9bee37c33b2a9630387f135a6a5bc7acd9f4db6e772a08)) | $519,562,382 |
| PYUSD on ethereum | 3.88% | 3.8% (agrees, [miner 9002](https://devnode.telegraphprotocol.com/engine/v1/signal/0x9aabfbd9213e7459f06946651058a6af509f687c96bde13eba4c6b7df313c1a6)) | $1,019,500 |
| USDS savings rate (sUSDS ssr) | 3.8% | not asked | - |

## Exit liquidity and redemption routes

| Pool / route | Measured on chain | Telegraph |
|---|---|---|
| Curve 3pool (DAI/USDC/USDT) | $160,296,255 | n/a (unanswered, failed: The operation was aborted due to timeout) |
| Uniswap v3 USDC/USDT 0.01% | $33,347,312 | n/a (unanswered, failed: the node could not read the answer into LIQUIDITY_DEPTH_VERI) |
| Curve PYUSD/USDC | $21,579,019 | 21,582,504 (agrees, [miner 20260828](https://devnode.telegraphprotocol.com/engine/v1/signal/0xd808db9d89891712922ee60292ac1bc8ab62faafc1c26a8bd2fb483c6c3e1ce6)) |
| Sky LitePSM (DAI/USDS to USDC) | $2,113,725,718 USDC, fee in 0% / out 0% | not asked |
| Base withdrawal to Ethereum | proof maturity 86400 s, dispute game finality 0 s (OptimismPortal) | not asked |

## Settlement cost (one USDC transfer, to a new holder)

| Chain | Gas | Gas price (chain) | Telegraph gas price | L1 fee bound | Cost |
|---|---|---|---|---|---|
| ethereum | 45528 | 0.086144 gwei | n/a (unanswered, [miner 190172](https://devnode.telegraphprotocol.com/engine/v1/signal/0x3b39037e7fd0120f354d6a40f4a570d05ac46e291ecc44b84e8b3ce976441865)) | 0 wei | $0.00653 |
| base | 45439 | 0.006003 gwei | 0.006002 (agrees, [miner 190172](https://devnode.telegraphprotocol.com/engine/v1/signal/0x7ee0a67475b507c4aa0b6d52e8946fc3b69ce7c5fa0b7253103b0f4f4a5d648f)) | 1116905619 wei | $0.00046 |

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

- **USDC** (failed: The operation was aborted due to timeout): no usable answer
- **USDT** (failed: The operation was aborted due to timeout): no usable answer
- **DAI** (failed: http 504: an HTML error page, "telegraphprotocol.com | 504: ): no usable answer
- **USDS** (failed: http 504: an HTML error page, "telegraphprotocol.com | 504: ): no usable answer
- **PYUSD** (failed: The operation was aborted due to timeout): no usable answer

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
| watch | liquidity | USDC on Ethereum: selling it through the measured DEX pools would take 43.7% of the $45,769,182 of USDC they hold (policy 5%); expect slippage, and use redemption or OTC instead. |
| watch | liquidity | USDT on Ethereum: selling it through the measured DEX pools would take 5.8% of the $137,729,160 of USDT they hold (policy 5%); expect slippage, and use redemption or OTC instead. |
| watch | liquidity | PYUSD on Ethereum: selling it through the measured DEX pools would take 57.6% of the $6,939,173 of PYUSD they hold (policy 5%); expect slippage, and use redemption or OTC instead. |
| info | redemption | USDC on Ethereum: redeemable with Circle Mint by Circle Mint account holders (not individuals or small businesses); fee not stated on the issuer page read. |
| info | redemption | USDC on Base: redeemable with Circle Mint by Circle Mint account holders (not individuals or small businesses); fee not stated on the issuer page read. |
| info | redemption | USDT on Ethereum: redeeming it with Tether costs $8,000 (0.100%), for verified Tether customers (150 USD verification fee). |
| info | redemption | PYUSD on Ethereum: redeemable with Paxos by Paxos customers; fee none. |
| info | settlement | Moving a holding on ethereum costs about $0.00653 per USDC transfer now. |
| info | settlement | Moving a holding on base costs about $0.00046 per USDC transfer now. |
| uncertain | information | USDC supply on ethereum: the Telegraph answer (69294247463.6819) differs from the chain (45083234453.21275) by 53.7029% (tolerance 0.5%); the answer was rejected and the chain value used. |
| uncertain | information | USDC supply on base: the Telegraph answer (69295125419.6287) differs from the chain (4233765953.222698) by 1536.7255% (tolerance 0.5%); the answer was rejected and the chain value used. |
| uncertain | information | USDC reserve attestation answered $69,295 (source: defillama), less than the $49,317,000,406 on Ethereum and Base alone: the answer is stale, partial or wrong. Use the issuer's own report. |
| uncertain | information | USDT supply on ethereum: the Telegraph answer (69294474409.69212) differs from the chain (80281676136.94473) by -13.6858% (tolerance 0.5%); the answer was rejected and the chain value used. |
| uncertain | information | USDT supply on base: the Telegraph answer (69294474409.69212) differs from the chain (24446031.363426) by 283358.9933% (tolerance 0.5%); the answer was rejected and the chain value used. |
| uncertain | disclosure | USDT reserves: the page gives no date for "All Tether tokens are pegged at 1-to-1 with a matching fiat currency and are backed 100% b" (https://tether.to/en/transparency/). |
| uncertain | disclosure | USDT redemption: the page gives no date for "Minimum Tether Token acquisition or redemption amount: 100,000 USD. Fee per redemption: th" (https://tether.to/en/fees/). |
| uncertain | information | USDT reserve attestation answered $179,165 (source: Tether transparency report (https://app.tether.to/transparency.json) and the USDT contract on Ethereum), less than the $80,306,122,168 on Ethereum and Base alone: the answer is stale, partial or wrong. Use the issuer's own report. |
| uncertain | disclosure | PYUSD reserves: the page gives no date for "Reserves are held 100% in US dollar deposits, US treasuries and cash equivalents. $2.5B+ P" (https://www.paxos.com/pyusd). |
| info | information | PYUSD reserve attestation answered $2,754,709,360 (source: defillama), at least the $1,321,702,346 on Ethereum and Base. |

### EX-2 EXAMPLE: fund yield sleeve, $15M

Stablecoins a fund lends on Aave v3 and holds in USDS; must be able to leave within a day.

- USDC on ethereum (Aave v3): $6,000,000
- USDT on ethereum (Aave v3): $4,000,000
- USDS on ethereum: $3,000,000
- USDC on base (Aave v3): $2,000,000

| Severity | Topic | Finding |
|---|---|---|
| watch | exposure | USDC on Base (supplied to Aave v3): Aave v3 has $14,382,384 of USDC available to withdraw now; this position is 13.9% of it, earning 4.35% APY (read from Aave). Smart-contract and utilisation risk of Aave apply. |
| info | redemption | USDC on Ethereum (supplied to Aave v3): redeemable with Circle Mint by Circle Mint account holders (not individuals or small businesses); fee not stated on the issuer page read. |
| info | exposure | USDC on Ethereum (supplied to Aave v3): Aave v3 has $890,016,349 of USDC available to withdraw now; this position is 0.7% of it, earning 3.04% APY (read from Aave). Smart-contract and utilisation risk of Aave apply. |
| info | redemption | USDT on Ethereum (supplied to Aave v3): redeeming it with Tether costs $4,000 (0.100%), for verified Tether customers (150 USD verification fee). |
| info | exposure | USDT on Ethereum (supplied to Aave v3): Aave v3 has $519,562,382 of USDT available to withdraw now; this position is 0.8% of it, earning 3.08% APY (read from Aave). Smart-contract and utilisation risk of Aave apply. |
| info | redemption | USDS on Ethereum: the exit to USDC is the LitePSM, which holds $2,113,725,718 USDC now (fees in 0%, out 0%); this holding is 0.1% of it. |
| info | redemption | USDC on Base (supplied to Aave v3): redeemable with Circle Mint by Circle Mint account holders (not individuals or small businesses); fee not stated on the issuer page read. |
| info | settlement | Moving a holding on ethereum costs about $0.00653 per USDC transfer now. |
| info | settlement | Moving a holding on base costs about $0.00046 per USDC transfer now. |
| uncertain | information | USDC supply on ethereum: the Telegraph answer (69294247463.6819) differs from the chain (45083234453.21275) by 53.7029% (tolerance 0.5%); the answer was rejected and the chain value used. |
| uncertain | information | USDC supply on base: the Telegraph answer (69295125419.6287) differs from the chain (4233765953.222698) by 1536.7255% (tolerance 0.5%); the answer was rejected and the chain value used. |
| uncertain | information | USDC reserve attestation answered $69,295 (source: defillama), less than the $49,317,000,406 on Ethereum and Base alone: the answer is stale, partial or wrong. Use the issuer's own report. |
| uncertain | information | USDT supply on ethereum: the Telegraph answer (69294474409.69212) differs from the chain (80281676136.94473) by -13.6858% (tolerance 0.5%); the answer was rejected and the chain value used. |
| uncertain | information | USDT supply on base: the Telegraph answer (69294474409.69212) differs from the chain (24446031.363426) by 283358.9933% (tolerance 0.5%); the answer was rejected and the chain value used. |
| uncertain | disclosure | USDT reserves: the page gives no date for "All Tether tokens are pegged at 1-to-1 with a matching fiat currency and are backed 100% b" (https://tether.to/en/transparency/). |
| uncertain | disclosure | USDT redemption: the page gives no date for "Minimum Tether Token acquisition or redemption amount: 100,000 USD. Fee per redemption: th" (https://tether.to/en/fees/). |
| uncertain | information | USDT reserve attestation answered $179,165 (source: Tether transparency report (https://app.tether.to/transparency.json) and the USDT contract on Ethereum), less than the $80,306,122,168 on Ethereum and Base alone: the answer is stale, partial or wrong. Use the issuer's own report. |
| uncertain | information | USDS supply on ethereum: the Telegraph answer (69292996070.23804) differs from the chain (3101479907.194189) by 2134.1914% (tolerance 0.5%); the answer was rejected and the chain value used. |
| uncertain | disclosure | USDS reserves: the page gives no date for "USDS Collateral $9.62B; USDS Supply 6.21B (total and circulating supply across USDS and DA" (https://sky.money/). |

### EX-3 EXAMPLE: payments company settlement float, $2M

Float a payments company keeps on Base and Ethereum to settle merchant payouts.

- USDC on base: $1,400,000
- PYUSD on ethereum: $550,000
- USDT on base: $50,000

| Severity | Topic | Finding |
|---|---|---|
| act | redemption | USDT on Base: $50,000 is below USDT's $100,000 redemption minimum, so it cannot be redeemed with the issuer; it can only be sold in the market. |
| watch | liquidity | PYUSD on Ethereum: selling it through the measured DEX pools would take 7.9% of the $6,939,173 of PYUSD they hold (policy 5%); expect slippage, and use redemption or OTC instead. |
| watch | bridge | USDT on Base is a bridged token (l1Token() on Base returns 0xdAC17F958D2ee523a2206206994597C13D831ec7, the Ethereum USDT contract), not issued on Base by USDT's issuer: redemption first needs a withdrawal to Ethereum, which waits at least 24 h after it is proven (Base portal), and the holding carries the bridge's risk. |
| info | redemption | USDC on Base: redeemable with Circle Mint by Circle Mint account holders (not individuals or small businesses); fee not stated on the issuer page read. |
| info | redemption | PYUSD on Ethereum: redeemable with Paxos by Paxos customers; fee none. |
| info | redemption | USDT on Base: redeeming it with Tether costs $1,000 (2.000%), for verified Tether customers (150 USD verification fee). |
| info | settlement | Moving a holding on ethereum costs about $0.00653 per USDC transfer now. |
| info | settlement | Moving a holding on base costs about $0.00046 per USDC transfer now. |
| uncertain | information | USDC supply on ethereum: the Telegraph answer (69294247463.6819) differs from the chain (45083234453.21275) by 53.7029% (tolerance 0.5%); the answer was rejected and the chain value used. |
| uncertain | information | USDC supply on base: the Telegraph answer (69295125419.6287) differs from the chain (4233765953.222698) by 1536.7255% (tolerance 0.5%); the answer was rejected and the chain value used. |
| uncertain | information | USDC reserve attestation answered $69,295 (source: defillama), less than the $49,317,000,406 on Ethereum and Base alone: the answer is stale, partial or wrong. Use the issuer's own report. |
| uncertain | information | USDT supply on ethereum: the Telegraph answer (69294474409.69212) differs from the chain (80281676136.94473) by -13.6858% (tolerance 0.5%); the answer was rejected and the chain value used. |
| uncertain | information | USDT supply on base: the Telegraph answer (69294474409.69212) differs from the chain (24446031.363426) by 283358.9933% (tolerance 0.5%); the answer was rejected and the chain value used. |
| uncertain | disclosure | USDT reserves: the page gives no date for "All Tether tokens are pegged at 1-to-1 with a matching fiat currency and are backed 100% b" (https://tether.to/en/transparency/). |
| uncertain | disclosure | USDT redemption: the page gives no date for "Minimum Tether Token acquisition or redemption amount: 100,000 USD. Fee per redemption: th" (https://tether.to/en/fees/). |
| uncertain | information | USDT reserve attestation answered $179,165 (source: Tether transparency report (https://app.tether.to/transparency.json) and the USDT contract on Ethereum), less than the $80,306,122,168 on Ethereum and Base alone: the answer is stale, partial or wrong. Use the issuer's own report. |
| uncertain | disclosure | PYUSD reserves: the page gives no date for "Reserves are held 100% in US dollar deposits, US treasuries and cash equivalents. $2.5B+ P" (https://www.paxos.com/pyusd). |
| info | information | PYUSD reserve attestation answered $2,754,709,360 (source: defillama), at least the $1,321,702,346 on Ethereum and Base. |

## Every Telegraph answer bought

| Key | Intent | Params | Miner | Receipt | Signal | Cost | Result |
|---|---|---|---|---|---|---|---|
| price-USDC | CRYPTO_PRICE_USD | `{"symbol":"USDC"}` | 20260828 PREFLIGHT Infrastructure Signals | `0xbb141ea6dbcea1de…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xd9e922dc8f9d35e004bcd152c13e82db915b6a01fc17345bf35c17edcf73f32c) | 0.01 | `{"price_usd":0.9997687699999999}` |
| supply-USDC-ethereum | TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL | `{"token":"USDC 0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48 on Ethereum"}` | 154005 Circle Stable Supply | `0x120d1460420072bf…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x82227c6ad93c9c077847e5029dd3b96b7ce42ac9c1f71d103208f74470f75e37) | 0.01 | `{"total_supply":69294247463.6819}` |
| supply-USDC-base | TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL | `{"token":"USDC 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913 on Base"}` | 154005 Circle Stable Supply | `0x833fbf5f672ee82f…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x2349ecf173e2a5b2f5d0499b53b56f74967912cb926aaadd910630f6a146b1d6) | 0.01 | `{"total_supply":69295125419.6287}` |
| yield-USDC-ethereum | CRYPTO_YIELD_RATE_GENERAL | `{"project":"aave-v3","symbol":"USDC","chain":"Ethereum"}` | 9002 TxLens | `0xd94f0082e24c87ac…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x94a796fc0edab57f5555da5bdf82e2ca6705b1278acdca9ca913cc46e3decbf2) | 0.01 | `{"supply_apy":3.02}` |
| yield-USDC-base | CRYPTO_YIELD_RATE_GENERAL | `{"project":"aave-v3","symbol":"USDC","chain":"Base"}` | 9002 TxLens | `0x0a914e3c79153f41…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xcaac798b72fe4b712cef7bfad5195fb049cbe60f05ee53883e28f25b91827d63) | 0.01 | `{"supply_apy":4.37}` |
| reserve-USDC | ASSET_RESERVE_ATTESTATION_GENERAL | `{"asset":"USDC"}` | 81007 Circle Stablecoin Supply | `0xc8de2172c4ecde17…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xf085a317d53bcbe8dce87677e1daa4bb618a3f9df8c995496230a3c64c9c4202) | 0.01 | `{"attested_reserve":69295125419.6287,"asset":"USDC","block":"USDC","source":"defillama"}` |
| news-USDC | NEWS_SEARCH_GENERAL | `{"query":"Circle USDC"}` | -  | - | - | - | failed: The operation was aborted due to timeout |
| price-USDT | CRYPTO_PRICE_USD | `{"symbol":"USDT"}` | 20260828 PREFLIGHT Infrastructure Signals | `0xffa69b337615e2ce…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x153562e58d0fcddc19c7dc52ce12e7f426a211a896ddac11f0acb781b414dd2e) | 0.01 | `{"price_usd":0.998695}` |
| supply-USDT-ethereum | TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL | `{"token":"USDT 0xdAC17F958D2ee523a2206206994597C13D831ec7 on Ethereum"}` | 154005 Circle Stable Supply | `0xfc71cd8dbc8b338b…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xef71a1d6f094cc0f0729379ba90b040bdeba7041202447efedd2aa7aff3fc308) | 0.01 | `{"total_supply":69294474409.69212}` |
| supply-USDT-base | TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL | `{"token":"USDT 0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2 on Base"}` | 154005 Circle Stable Supply | `0x978b696436266744…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x1c24b9be6a8d1b224a949140b2e737d25087e8ac6b0883f2695e3dfa2b57c22c) | 0.01 | `{"total_supply":69294474409.69212}` |
| yield-USDT-ethereum | CRYPTO_YIELD_RATE_GENERAL | `{"project":"aave-v3","symbol":"USDT","chain":"Ethereum"}` | 501 Telegraph Sentinel Risk Intelligence | `0xeec22fcd2f67ab24…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x487f656f1be182ae2a9bee37c33b2a9630387f135a6a5bc7acd9f4db6e772a08) | 0.01 | `{"supply_apy":303}` |
| reserve-USDT | ASSET_RESERVE_ATTESTATION_GENERAL | `{"asset":"USDT"}` | 81007 Circle Stablecoin Supply | `0x843ff71015f02139…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xc51f1114471d5eaaeb80db770d7892711c9c1f50e7169993ceae6c0840f34280) | 0.01 | `{"attested_reserve":179164630051.1762,"asset":"USDT","block":"USDC","source":"Tether transparency report (https://app.tether.to/transparency` |
| news-USDT | NEWS_SEARCH_GENERAL | `{"query":"Tether USDT"}` | -  | - | - | - | failed: The operation was aborted due to timeout |
| price-DAI | CRYPTO_PRICE_USD | `{"symbol":"DAI"}` | 20260828 PREFLIGHT Infrastructure Signals | `0x28707b5b67224c11…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x09c792360a62dcc532fe7cdc520958df1de5d2195f3588286c865274384af8ad) | 0.01 | `{"price_usd":0.999741}` |
| supply-DAI-ethereum | TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL | `{"token":"DAI 0x6B175474E89094C44Da98b954EedeAC495271d0F on Ethereum"}` | 154005 Circle Stable Supply | `0x0d965c507cf41e0a…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x1d6125ed774fc4abcdaf4537e2b4e4a0f1e218f062b666bf81e168f2fe049fb6) | 0.01 | `{"total_supply":69292777451.66614}` |
| supply-DAI-base | TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL | `{"token":"DAI 0x50c5725949A6F0c72E6C4a641F24049A917DB0Cb on Base"}` | 154005 Circle Stable Supply | `0x44a8875d2ca4d8cc…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x99f732e2964aab21b52783d5c05eb2d87cde2be8e9e49e6c65b3152531f06345) | 0.01 | `{"total_supply":69292998753.61995}` |
| news-DAI | NEWS_SEARCH_GENERAL | `{"query":"Sky USDS DAI stablecoin"}` | -  | - | - | - | failed: http 504: an HTML error page, "telegraphprotocol.com / 504: Gateway time-out" |
| price-USDS | CRYPTO_PRICE_USD | `{"symbol":"USDS"}` | 20260828 PREFLIGHT Infrastructure Signals | `0x4165858e114e8906…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x5333411da77458dba86119da25554cb37916b3895eb134084e4c9e069f7ff59b) | 0.01 | `{"price_usd":0.9999787680000001}` |
| supply-USDS-ethereum | TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL | `{"token":"USDS 0xdC035D45d973E3EC169d2276DDab16f1e407384F on Ethereum"}` | 154005 Circle Stable Supply | `0x20e3421bff088888…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x122fb59fa9ec25d81614317d0dd7cfdb96feff0cc7e574bdc865e4159479bb79) | 0.01 | `{"total_supply":69292996070.23804}` |
| supply-USDS-base | TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL | `{"token":"USDS 0x820C137fa70C8691f0e44Dc420a5e53c168921Dc on Base"}` | 4433 LiveCert — Sourced Answers for Agents | `0xeefc35ecc6204bbd…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x9f31de280c69f2b7b51e762260cfe1f3bbd8cd1cc50b9d3f816bad1956afcf79) | 0.01 | `{"total_supply":4075129.7112696124}` |
| news-USDS | NEWS_SEARCH_GENERAL | `{"query":"Sky USDS"}` | -  | - | - | - | failed: http 504: an HTML error page, "telegraphprotocol.com / 504: Gateway time-out" |
| price-PYUSD | CRYPTO_PRICE_USD | `{"symbol":"PYUSD"}` | 20260828 PREFLIGHT Infrastructure Signals | `0x707bb4031b49aa43…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x09035fb467ec1eec258e94f253214b5968c758aaac4549dbf4d43d9b5a16e6d8) | 0.01 | `{"price_usd":0.99995}` |
| supply-PYUSD-ethereum | TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL | `{"token":"PYUSD 0x6c3ea9036406852006290770BEdFcAbA0e23A0e8 on Ethereum"}` | 4433 LiveCert — Sourced Answers for Agents | `0xd2a3f009c4f86463…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x3f9e3dec071a09a3db53d46eec872c9f8e1d1f90e3635cb9e7c547df3bdc1e45) | 0.01 | `{"total_supply":1321702345.804932}` |
| yield-PYUSD-ethereum | CRYPTO_YIELD_RATE_GENERAL | `{"project":"aave-v3","symbol":"PYUSD","chain":"Ethereum"}` | 9002 TxLens | `0x9dccc473b5ca373b…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x9aabfbd9213e7459f06946651058a6af509f687c96bde13eba4c6b7df313c1a6) | 0.01 | `{"supply_apy":3.8}` |
| reserve-PYUSD | ASSET_RESERVE_ATTESTATION_GENERAL | `{"asset":"PYUSD"}` | 81007 Circle Stablecoin Supply | `0x63e6fb628602cc20…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x164d52359be62af49370eb9002b0bd7ca1119abe84ddca286ae7f06f6ecb3966) | 0.01 | `{"attested_reserve":2754709360000000,"asset":"PYUSD","block":"USDC","source":"defillama"}` |
| news-PYUSD | NEWS_SEARCH_GENERAL | `{"query":"PayPal PYUSD"}` | -  | - | - | - | failed: The operation was aborted due to timeout |
| pool-curve-3pool | LIQUIDITY_DEPTH_VERIFY_GENERAL | `{"pool":"0xbEbc44782C7dB0a1A60Cb6fe97d0b483032FF1C7","chain":"ethereum"}` | -  | - | - | - | failed: The operation was aborted due to timeout |
| pool-univ3-usdc-usdt | LIQUIDITY_DEPTH_VERIFY_GENERAL | `{"pool":"0x3416cF6C708Da44DB2624D63ea0AAef7113527C6","chain":"ethereum"}` | 190137 Liq Bitstamp Book | `0xb0d147955371be43…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x9ab514ad98715be1e7a8551d1ea5e9169cc11025b643e1f22a4e1526b2d80c11) | 0.01 | failed: the node could not read the answer into LIQUIDITY_DEPTH_VERIFY_GENERAL's response fields (result_sha |
| pool-curve-pyusd-usdc | LIQUIDITY_DEPTH_VERIFY_GENERAL | `{"pool":"0x383E6b4437b59fff47B619CBA855CA29342A8559","chain":"ethereum"}` | 20260828 PREFLIGHT Infrastructure Signals | `0x84be3961605f7f98…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xd808db9d89891712922ee60292ac1bc8ab62faafc1c26a8bd2fb483c6c3e1ce6) | 0.01 | `{"liquidity_usd":21582503.74}` |
| gas-ethereum | GAS_PRICE_GENERAL | `{"chain":"ethereum"}` | 190172 Gas Publicnode Rpc | `0xcdacc5a1bc1a8e08…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x3b39037e7fd0120f354d6a40f4a570d05ac46e291ecc44b84e8b3ce976441865) | 0.01 | `{"chain":"ethereum","gas_price_gwei":null,"transfer_fee_usd":null,"as_of":null}` |
| gas-base | GAS_PRICE_GENERAL | `{"chain":"base"}` | 190172 Gas Publicnode Rpc | `0x970f8a268e40f6e2…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x7ee0a67475b507c4aa0b6d52e8946fc3b69ce7c5fa0b7253103b0f4f4a5d648f) | 0.01 | `{"chain":"base","gas_price_gwei":0.006001773,"transfer_fee_usd":null,"as_of":null}` |
