# Game-token intelligence skill: evaluation (2026-12-01)

Run locally through the skill's tool (the same code the HTTP route serves), not inside Minds: publishing a Skill needs the operator's Minds account. Telegraph answers are real and paid in test USDC (Season II devnode). Labels come from the chain at block 26536931 and were written before any Telegraph answer was bought; claims are ours. Supply, decimals and upgradeability verdicts rest on the chain, so the skill's accuracy there measures its plumbing and tolerance rules, not a model; the comparison that matters is with Telegraph-only judgement. Holder counts and prices have no ground truth in this set.

| Measure | Result |
|---|---|
| Skill's claim verdicts right | **11 of 11** |
| Supply claims right, skill (chain-checked) | 7 of 7 |
| Supply claims right on Telegraph's answer alone | 7 of 7 |
| Telegraph's total supply within 50 bps of the chain | 7 of 7 (disagreed 0, no answer 0) |
| Holder count answered | 7 of 7 |
| USD price answered | 7 of 7 |
| Address that is not a token | rated NOT_A_TOKEN, $0 spent |
| Second opinions bought | 0 |
| Telegraph spend | $0.21 for 21 answers; $0.03 per token profile |
| Time per profile | 21.7 s |

## Claims

| Token | Field | Claimed | Label | Skill | Telegraph only | Basis |
|---|---|---|---|---|---|---|
| SAND | total_supply | 3000000000 | TRUE | TRUE | TRUE | chain |
| SAND | upgradeable | true | FALSE | FALSE | - | chain |
| MANA | total_supply | 10000000000 | FALSE | FALSE | FALSE | chain |
| AXS | total_supply | 270000000 | TRUE | TRUE | TRUE | chain |
| APE | total_supply | 1000000000 | TRUE | TRUE | TRUE | chain |
| GALA | total_supply | 50000000000 | FALSE | FALSE | FALSE | chain |
| GALA | decimals | 18 | FALSE | FALSE | - | chain |
| GALA | upgradeable | true | TRUE | TRUE | - | chain |
| ILV | total_supply | 10000000 | FALSE | FALSE | FALSE | chain |
| REVV | total_supply | 3000000000 | TRUE | TRUE | TRUE | chain |
| NOT-A-TOKEN | total_supply | 1000000000 | UNVERIFIED | UNVERIFIED | null | none |

## Telegraph supply against the chain

| Token | Chain (label) | Telegraph | Check |
|---|---|---|---|
| SAND | 3000000000 | 3000000000 | Telegraph's 3000000000 agrees with the chain's 3000000000 (0.00 bps) |
| MANA | 2193179327.320146244857883456 | 2193179327.320146 | Telegraph's 2193179327.320146 agrees with the chain's 2193179327.320146244857883456 (0.00 bps) |
| AXS | 270000000 | 270000000 | Telegraph's 270000000 agrees with the chain's 270000000 (0.00 bps) |
| APE | 1000000000 | 1000000000 | Telegraph's 1000000000 agrees with the chain's 1000000000 (0.00 bps) |
| GALA | 46264069400.59914092 | 46264069400.599144 | Telegraph's 46264069400.599144 agrees with the chain's 46264069400.59914092 (0.00 bps) |
| ILV | 9178509.862957967251321975 | 9178509.862957967 | Telegraph's 9178509.862957967 agrees with the chain's 9178509.862957967251321975 (0.00 bps) |
| REVV | 3000000000 | 3000000000 | Telegraph's 3000000000 agrees with the chain's 3000000000 (0.00 bps) |

## Profiles

| Token | Rating | Flags | Holders | Price | Cost | Time |
|---|---|---|---|---|---|---|
| SAND | CLEAR | - | 217376 | $0.034385 | $0.03 | 28 s |
| MANA | WATCH | owner | 293059 | $0.05654 | $0.03 | 17 s |
| AXS | CLEAR | - | 82577 | $0.6541 | $0.03 | 18 s |
| APE | CLEAR | - | 191910 | $0.07190750000000001 | $0.03 | 18 s |
| GALA | WATCH | upgradeable | 208652 | $0.001398120002390704 | $0.03 | 16 s |
| ILV | CLEAR | - | 54327 | $2.25275 | $0.03 | 32 s |
| REVV | CLEAR | - | 9948 | $0.0000714771019478 | $0.03 | 44 s |
| NOT-A-TOKEN | NOT_A_TOKEN | not_a_token | - | - | $0 | 1 s |

## Full profile (SAND, with liquidity, news and one named wallet)

SAND on ethereum: CLEAR. Supply 3000000000 (chain, block 26537020; Telegraph's 3000000000 agrees with the chain's 3000000000 (0.00 bps)); holders 217372 [E2: PREFLIGHT Infrastructure Signals, signal 0x4044f910…]; price $0.034385, market cap about $103,155,000

Cost $0.04, 37 s.

## Receipts

| Item | Intent | OK | Purpose | Miner | Cost | Signal |
|---|---|---|---|---|---|---|
| SAND | TOKEN_HOLDER_COUNT_GENERAL | yes | answer | PREFLIGHT Infrastructure Signals | $0.01 | [0xac8bea0e91…](https://devnode.telegraphprotocol.com/engine/v1/signal/0xac8bea0e913f6a774723f1bc7de7283bc977620e7f8d33d55f408acb164cd9e9) |
| SAND | CRYPTO_PRICE_USD | yes | answer | VeriReceipt Deterministic Oracle | $0.01 | [0x4599385215…](https://devnode.telegraphprotocol.com/engine/v1/signal/0x45993852154fc83871f18a87a5d251f49015dddbaf31829d5d5732a7201851ba) |
| SAND | TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL | yes | answer | VerifyWire Pinned Token Supply | $0.01 | [0x5d085004ea…](https://devnode.telegraphprotocol.com/engine/v1/signal/0x5d085004ead990c1ce257a215df708cd0d7b9eb3a664dbf88ebd4275d0175144) |
| MANA | CRYPTO_PRICE_USD | yes | answer | Cp Kraken | $0.01 | [0x471d1f249b…](https://devnode.telegraphprotocol.com/engine/v1/signal/0x471d1f249b949c2cdf21599707743adcc35aff86796e061bed1bb401d8db2c29) |
| MANA | TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL | yes | answer | VerifyWire Token Total Supply | $0.01 | [0x3c8adb3206…](https://devnode.telegraphprotocol.com/engine/v1/signal/0x3c8adb320610101285a6a6ee9ee8de788b084c9dc4bcf69b21cab092a62e6d57) |
| MANA | TOKEN_HOLDER_COUNT_GENERAL | yes | answer | PREFLIGHT Infrastructure Signals | $0.01 | [0xba13c3085e…](https://devnode.telegraphprotocol.com/engine/v1/signal/0xba13c3085e576429e77f0963555879b221a99c3e3eceeb997a6e25e357bd312f) |
| AXS | TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL | yes | answer | VerifyWire Token Total Supply | $0.01 | [0xd14f69b956…](https://devnode.telegraphprotocol.com/engine/v1/signal/0xd14f69b956dfa07481ac9b154f48084508c99e9f0e98a90584b51e5ec4623088) |
| AXS | TOKEN_HOLDER_COUNT_GENERAL | yes | answer | PREFLIGHT Infrastructure Signals | $0.01 | [0x55488a6a28…](https://devnode.telegraphprotocol.com/engine/v1/signal/0x55488a6a28bbd763027b8a823c3e01fb9caed70afc8099003598a5fb91c397d4) |
| AXS | CRYPTO_PRICE_USD | yes | answer | ZK USD Spot Price (alias) | $0.01 | [0x1eccaae626…](https://devnode.telegraphprotocol.com/engine/v1/signal/0x1eccaae626196953eb1511ae444ec92737be8508066ca43893f965bfffaf0e98) |
| APE | CRYPTO_PRICE_USD | yes | answer | VeriReceipt Deterministic Oracle | $0.01 | [0x56ce9967e9…](https://devnode.telegraphprotocol.com/engine/v1/signal/0x56ce9967e99c1b084720feb9e5c1bb7bd305e32d7bc61285e4ba10bfc024d15d) |
| APE | TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL | yes | answer | VerifyWire Token Total Supply | $0.01 | [0x3112349cdf…](https://devnode.telegraphprotocol.com/engine/v1/signal/0x3112349cdf0a1643f1128745e3ae150432728c84481f6bdb56dd7b0ef97a244e) |
| APE | TOKEN_HOLDER_COUNT_GENERAL | yes | answer | PREFLIGHT Infrastructure Signals | $0.01 | [0xe57f7ed1de…](https://devnode.telegraphprotocol.com/engine/v1/signal/0xe57f7ed1dee5eda3daae0e8c2bafe0ad83007890fe47a305d9392dc4ae6b5ab2) |
| GALA | CRYPTO_PRICE_USD | yes | answer | VeriReceipt Deterministic Oracle | $0.01 | [0x4145cadebf…](https://devnode.telegraphprotocol.com/engine/v1/signal/0x4145cadebf10ad70cd7aa780851fb5168f2a02ded8bdca17d02cd434d3dadecf) |
| GALA | TOKEN_HOLDER_COUNT_GENERAL | yes | answer | LiveCert — Sourced Answers for Agents | $0.01 | [0x8103571c5f…](https://devnode.telegraphprotocol.com/engine/v1/signal/0x8103571c5f40d4de22c4e11455eef7f9f833be2be33e317358acd8e703d0f752) |
| GALA | TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL | yes | answer | VerifyWire Token Total Supply | $0.01 | [0x55dd633ace…](https://devnode.telegraphprotocol.com/engine/v1/signal/0x55dd633ace6f90ec6cca2112d359425555f3cb2a4c20338593aeaf0ae8ffa2f5) |
| ILV | TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL | yes | answer | VerifyWire Token Total Supply | $0.01 | [0x3352b5e8ea…](https://devnode.telegraphprotocol.com/engine/v1/signal/0x3352b5e8eafc506aed7db064e5d7e7b3e983a4e13538821da9c80d02a746cfe1) |
| ILV | TOKEN_HOLDER_COUNT_GENERAL | yes | answer | PREFLIGHT Infrastructure Signals | $0.01 | [0x4ef9ddee39…](https://devnode.telegraphprotocol.com/engine/v1/signal/0x4ef9ddee39ce56c8208b5757d1b84796ec6272a56c964a3c104c393ed9c13a0e) |
| ILV | CRYPTO_PRICE_USD | yes | answer | VeriReceipt Deterministic Oracle | $0.01 | [0x4b742a833b…](https://devnode.telegraphprotocol.com/engine/v1/signal/0x4b742a833bdad4dfc68f35dd81c6429451d5c192bb56ba6cb83a80ccc79ad6f0) |
| REVV | TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL | yes | answer | VerifyWire Token Total Supply | $0.01 | [0x460620fb2c…](https://devnode.telegraphprotocol.com/engine/v1/signal/0x460620fb2c471209bd4e194e6489211da09fc39d0709ebe41a2c0bd199bb4520) |
| REVV | TOKEN_HOLDER_COUNT_GENERAL | yes | answer | PREFLIGHT Infrastructure Signals | $0.01 | [0x3980b93537…](https://devnode.telegraphprotocol.com/engine/v1/signal/0x3980b935376e382b15b2bb73aee2f707718078bc2a265804734cb563dc989491) |
| REVV | CRYPTO_PRICE_USD | yes | answer | Coinbase Spot Price | $0.01 | [0x4912870031…](https://devnode.telegraphprotocol.com/engine/v1/signal/0x4912870031eec8666c1591655b728665568998946eb993a31410cd33559d17c9) |
| full-profile | CRYPTO_PRICE_USD | yes | answer | VeriReceipt Deterministic Oracle | $0.01 | [0xbd0bcbe040…](https://devnode.telegraphprotocol.com/engine/v1/signal/0xbd0bcbe0405bc161ecaff6cb38fc1328800ce6663a3dc58573acfb1e7d331463) |
| full-profile | TOKEN_HOLDER_COUNT_GENERAL | yes | answer | PREFLIGHT Infrastructure Signals | $0.01 | [0x4044f91044…](https://devnode.telegraphprotocol.com/engine/v1/signal/0x4044f91044418e3e88b1e63ff2ba8c98db158378ab4a2a2261bacb2240ee04bd) |
| full-profile | TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL | yes | answer | VerifyWire Pinned Token Supply | $0.01 | [0xbb6254a226…](https://devnode.telegraphprotocol.com/engine/v1/signal/0xbb6254a22644f56444bba2fc69df63de83732442d674e83d8e5e7d5c04e09c29) |
| full-profile | NEWS_SEARCH_GENERAL | yes | answer | ChainSight — Universal Intelligence & Data Oracle | $0.01 | [0x644e08eee1…](https://devnode.telegraphprotocol.com/engine/v1/signal/0x644e08eee156b00ee35396f8e0b83ca00daaaad176c661e004a2f7acfa0b4348) |
