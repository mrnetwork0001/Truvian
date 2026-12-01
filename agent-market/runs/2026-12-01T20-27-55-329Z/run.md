# Agent intelligence marketplace, 2026-12-01T20:27:55.329Z

> Registry reads, registration files, the 402 quotes, the escrow answers and the receipt checks are real and made on this run. The "example agent" is a real registered agent whose description chose the intents; it did not take part and Truvian bought the answers. No x402 payment was signed, no identity registered, no transaction sent.

Signed by `0x956aECB0b0DEfC2f2631C26ec0FF7366Ebb53245`, sha256 `06a57e1d5f19ca455f04c0d5c7e467a953b3d3e48b827fde6bc85f402eb317f5`. Telegraph escrow: 2 asks, $0.02. x402 paid: $0 (dry run).

## ERC-8004 identity registries (read only)

Addresses from https://github.com/erc-8004/erc-8004-contracts/blob/b9e466c250744a7e06b13dff9d3c2844ed64f825/README.md.

| Network | Registry | name / symbol / version | Highest agent id | Block |
|---|---|---|---|---|
| ethereum | `0x8004A169FB4a3325136EB29fA0ceB6D2e539a432` | AgentIdentity / AGENT / 2.0.0 | 56829 | 26537651 |
| sepolia | `0x8004A818BFB912233c491871b3d84c89A494BD9e` | AgentIdentity / AGENT / 2.0.0 | 11509 | 12252464 |

## The latest 10 agents per network, mapped to Telegraph intents

| Network | Agent | Name | URI | x402 | Services | Telegraph intents |
|---|---|---|---|---|---|---|
| ethereum | 56829 | - | ipfs (fetch failed) | - |  | - |
| ethereum | 56828 | Normie #4753 - Fune | https | false | web, A2A | WEB_SEARCH_GENERAL |
| ethereum | 56827 | Normie #71 - Ulbel | https | false | web, A2A | WEB_SEARCH_GENERAL |
| ethereum | 56826 | WATCH-156 | https | - |  | SECURITY_REVIEW_GENERAL |
| ethereum | 56825 | WATCH-155 | https | - |  | SECURITY_REVIEW_GENERAL |
| ethereum | 56824 | WATCH-154 | https | - |  | SECURITY_REVIEW_GENERAL |
| ethereum | 56823 | Normie #2414 - Lena | https | false | web, A2A | ONCHAIN_TX_LOOKUP_GENERAL, WEB_SEARCH_GENERAL |
| ethereum | 56822 | - | ipfs (fetch failed) | - |  | - |
| ethereum | 56821 | - | ipfs (fetch failed) | - |  | - |
| ethereum | 56820 | - | ipfs (fetch failed) | - |  | - |
| sepolia | 11509 | - |  (empty agentURI) | - |  | - |
| sepolia | 11508 | - | ipfs (fetch failed) | - |  | - |
| sepolia | 11507 | - | ipfs (fetch failed) | - |  | - |
| sepolia | 11506 | Paydate treasury intelligence | https | false | web, MCP, OpenAPI | CRYPTO_PRICE_USD, CRYPTO_YIELD_RATE_GENERAL, GAS_PRICE_GENERAL, ONCHAIN_TX_LOOKUP_GENERAL, TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL, WALLET_BALANCE_CHECK_GENERAL, WEB_SEARCH_GENERAL |
| sepolia | 11505 | entitytest | https | - | ENS, Entity.ID | - |
| sepolia | 11504 | - |  (empty agentURI) | - |  | - |
| sepolia | 11503 | - |  (empty agentURI) | - |  | - |
| sepolia | 11502 | - |  (empty agentURI) | - |  | - |
| sepolia | 11501 | - |  (empty agentURI) | - |  | - |
| sepolia | 11500 | - |  (empty agentURI) | - |  | - |

## Example agent flow

Agent 11506 on sepolia ("Paydate treasury intelligence") maps to CRYPTO_PRICE_USD, CRYPTO_YIELD_RATE_GENERAL, GAS_PRICE_GENERAL, ONCHAIN_TX_LOOKUP_GENERAL, TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL, WALLET_BALANCE_CHECK_GENERAL, WEB_SEARCH_GENERAL; the flow asks CRYPTO_PRICE_USD and GAS_PRICE_GENERAL.

| Intent | 402 quote | Price | Would pay | Why not / signed? | Escrow answer (miner, receipt, signal, cost) |
|---|---|---|---|---|---|
| CRYPTO_PRICE_USD | 402 eip155:10143 | $0.02 | true | within policy; nothing signed | miner 9107, `0xd706f2a6c751e804…`, [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x1eae2af75cefc4f13b0872f19d75ed8900c71853f5d246da6521a985755a10d5), $0.01 |
| GAS_PRICE_GENERAL | 402 eip155:10143 | $0.02 | true | within policy; nothing signed | miner 20260828, `0x664363cdea4292c3…`, [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x14441e8601bdee04f528362fc2f87d73fb658948375b29be9e6de217ea362e3b), $0.01 |

## Gateway receipts verified independently

| Intent | Monad tx | USDC transfer on chain | Signal at the node | Verified |
|---|---|---|---|---|
| TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL | [0x9d5a6be0a0…](https://testnet.monadscan.com/tx/0x9d5a6be0a0d2c4b74fbeaf226ea00d823174e806bd1f13fde7302c124420b524) | 20000 from 0x3010b2… to 0x04b109… | TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL (subnet 154005) | true |
| LIQUIDITY_DEPTH_VERIFY_GENERAL | [0x6297d206b3…](https://testnet.monadscan.com/tx/0x6297d206b3bd4359b19df1f54c506598a87093c64bedf340bf8504b84844e8ce) | 20000 from 0x3010b2… to 0x04b109… | LIQUIDITY_DEPTH_VERIFY_GENERAL (subnet 20260828) | true |
| CRYPTO_PRICE_USD | [0x4fbf0b40d0…](https://testnet.monadscan.com/tx/0x4fbf0b40d0c916ab7416b6f2dfe3b4bd56c544310970e8d72ac4c124462a6402) | 20000 from 0x3010b2… to 0x04b109… | CRYPTO_PRICE_USD (subnet 9107) | true |

## Truvian ERC-8004 registration: PREPARED, NOT SENT

To `0x8004A818BFB912233c491871b3d84c89A494BD9e` on chain 11155111, `register(string agentURI)`, calldata 1284 bytes. eth_call from `0x000000000000000000000000000000000000dEaD`: would mint agent 11510, gas 4679120. The user must approve and send this from a wallet of their choosing (not the Telegraph payer 0xcd0a…3c02).
