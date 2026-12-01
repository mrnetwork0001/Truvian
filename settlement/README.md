# Cross-chain commercial settlement intelligence (Ethereum use case #54)

Before a business accepts a USDC payment as settled, it needs to know where
settling is cheapest and how long each chain takes to be final, and then
whether the payment the counterparty points to actually meets the agreed
conditions: the right payee, at least the agreed amount, on the agreed chain,
before the deadline, and final. Truvian answers both from the chain itself,
and buys the same facts from Telegraph's independently ranked miners to
check them; a miner answer that contradicts the chain is reported, never
used.

```bash
npx tsx src/scripts/settlement-intel.ts          # live: Telegraph budget $0.25, at most 2 asks in flight
npx tsx src/scripts/test-ethereum-cases.ts       # no network
```

Output: `settlement/runs/<time>/report.json` (signed by Truvian's memo key,
verifiable with `POST https://truvian.xyz/api/memo/verify`) and `report.md`.

## Results

Two signed runs, the same seven records decided the same way in both:

- [`runs/2026-12-01T00-00-42-154Z/report.md`](runs/2026-12-01T00-00-42-154Z/report.md) (current; sha256 `597720e4…b015`): 13 asks, 12 answered, **$0.12**.
- [`runs/2026-11-30T23-26-46-197Z/report.md`](runs/2026-11-30T23-26-46-197Z/report.md) (sha256 `bfdc43f9…2769`): 13 asks, 13 answered, $0.13. Its gas estimate went to `0x1111…1111`, which already holds USDC on all four chains (an existing-holder figure, about 45,500 gas); the script now estimates to a fresh address checked to hold no USDC.

### Settlement alternatives: one USDC transfer to a new holder (1 Dec 2026, 00:00 UTC)

| Chain | USDC | Gas | Cost per transfer | Gas price: chain / Telegraph | Finality behind the tip |
|---|---|---|---|---|---|
| Ethereum L1 | `0xA0b8…eB48` | 63,078 | $0.0075 (0.0717 gwei) | 0.0717 / no answer (504 at the gateway; in the first run miner 190172 returned `gas_price_gwei: null`) | 18 min |
| Base | `0x8335…2913` | 62,989 | $0.00063 (incl. an L1 data fee bound of 6.1e-10 ETH) | 0.006002 / 0.00602 (agrees, miner 190172) | 18 min |
| OP Mainnet | `0x0b2C…Ff85` | 62,989 | $0.00011 | 0.001002 / 0.001002 (agrees, miner 190172) | 18 min |
| Arbitrum One | `0xaf88…5831` | 63,298 | $0.0021 | 0.020106 / 0.020014 (agrees, miner 190172) | 19 min |

ETH/USD 1,664.43 (Chainlink); Telegraph's CRYPTO_PRICE answer 1,663.43
(miner 20260828). Gas was cheap everywhere at the time: Ethereum L1 cost
about 12x Base and 70x OP Mainnet per transfer, and all four chains reached
`finalized` 18-19 minutes behind the tip. For a payment that must be final
before goods ship, every chain means a wait of about 18 minutes; the
difference between them is cost, not finality.

### Existing public settlement records

The transactions are real; each agreement around them is an EXAMPLE.

| Id | Agreement (example) | Transaction | Verdict | Evidence |
|---|---|---|---|---|
| S-1 | 3,007.588864 USDC to `0x264b…97b5` on Base by 1 Dec | [`0x654e0206…`](https://basescan.org/tx/0x654e020614784b8e6e0759157b7a08062adf6e7a373ad0f9816c7de24d2cc0b5) | **delivered** | exact amount to the payee in block 64,441,254, final |
| S-2 | invoice of 1,000 USDC to `0x09b9…535c` on Ethereum | [`0x02f1bfc6…`](https://etherscan.io/tx/0x02f1bfc6dfaf426a1dcf537f116bfbd33b6343ae962cb19b6c3cd9503c1b7c5b) | **not delivered** | payee received 943.603783 USDC, **56.396217 short** |
| S-3 | 5,413.033344 USDC to `0x3b77…d980` on Ethereum | [`0x017adfdd…`](https://etherscan.io/tx/0x017adfdd4b00b044bcd0a75e773005f37d1c9d3155efad1d7c9b6eb24562d5de) | **not delivered** | the transaction **reverted** (block 26,530,864): no USDC moved, though a hash exists |
| S-4 | 15 USDC to `0x77b0…5ab2` on Base | [`0xf9bbcf6f…`](https://basescan.org/tx/0xf9bbcf6f0a20426cd426efc2f1f692628bbf08ae8beebfbe4ed4cf011d62f2b1) | **not delivered** | the right amount went to **a different address** (`0x3075…7d31`) |
| S-5 | 10 USDC to `0x77b0…5ab2`, agreed on **Arbitrum** | [`0x0342f31e…`](https://basescan.org/tx/0x0342f31eded92b404ab7cd2d6e5bd5de01e28b64b37ec911c695191aaec3285a) | **needs investigation** | not on Arbitrum (4 receipt archives), but the same hash is a successful transfer on **Base**: settled on the wrong chain |
| S-6 | the newest Ethereum USDC transfer at run time, as agreed (first run: 11,411 USDC; current run: 0.438776 USDC) | [`0x4f4fa7fc…`](https://etherscan.io/tx/0x4f4fa7fc4d995a2e4a868058e0f06d02c19d1ad7192673c179f0cec280ece0c0), [`0x206b97c0…`](https://etherscan.io/tx/0x206b97c086874469188f9021b0939674bf3a7a632364c1cb3fcf8ba37dc99801) | **needs investigation** | paid as agreed, but the block was **not yet final** (first run: block 26,531,384, finalized head 26,531,303; current run: block 26,531,551, finalized head 26,531,495): re-check after finality |
| S-7 | 1,242.201229 USDC from Base to `0x8694…b947` on **Arbitrum** (CCTP) | [`0x9576921e…`](https://basescan.org/tx/0x9576921e9b01a17d50cc4af9d21aee0be21f388d37e41f1015e20257266b1951) | **delivered** | burn on Base for that recipient and domain 3, fee 0; Circle attestation `complete`; the nonce `0x01eb23bb…52bc` is **used** on Arbitrum's MessageTransmitterV2, so the USDC was minted |

**Telegraph against the chain.** Miner 7377307's ONCHAIN_TX_LOOKUP answers
agreed with the chain on all seven in both runs (status and block, including `not_found`
for S-5 on Arbitrum). The CROSS_CHAIN_STATE_VERIFY miner (774921) answered
S-7 **"NOT consistent: … arbitrum: absent"** (both runs): it looked for the same hash on
Arbitrum, which is not how a CCTP transfer arrives. The chain shows the mint;
the miner's answer is recorded as a disagreement and not used.

Receipts (escrow payments) for every answer are in `report.json` under
`telegraph`; each answer's signal URL is linked in `report.md`.

## What is real, and what is an example

- Real: every transaction, receipt, block, finality reading, gas estimate,
  price, Circle attestation and Telegraph answer, read on the run.
- Examples: the agreements (payee, minimum, deadline, agreed chain) written
  around those transactions to show each outcome. None of these parties is a
  Truvian customer.

## Limits

- "Not found" is only said after every receipt archive that answered said
  so; if none answers, the verdict is "needs investigation".
- CCTP v2 only (TokenMessengerV2 / MessageTransmitterV2); other bridges are
  not decoded. A CCTP fee below `maxFee` is not read from the destination,
  so the amount is the burn minus the maximum fee.
- The L1 data fee is the GasPriceOracle's upper bound for a 112-byte
  unsigned transfer, not a quote.

