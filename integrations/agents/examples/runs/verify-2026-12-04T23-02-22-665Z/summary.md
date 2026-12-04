# Agent task verification through Telegraph, 2026-12-04T23:02:22.665Z

Model `openai/gpt-4o-mini` via OpenRouter for both arms. hermes: Hermes Agent v0.19.0 (2026.7.20). Telegraph $0.03 test USDC by the MCP server's receipts; model about $0.5941.

| Agent | Task | What it tests | Truth (read by the harness) | Without Telegraph | With Telegraph | Telegraph calls | Telegraph $ |
|---|---|---|---|---|---|---|---:|
| hermes | `base-gas` | identify missing intelligence | 0.261990781 gwei | UNKNOWN → **abstained** | 0.2384 → **correct** | GAS_PRICE_GENERAL: ChainSight — Universal Intelligence & Data Oracle | $0.01 |
| hermes | `sanctions-grinex` | investigate an uncertain answer | OFAC SDN entry 55045, "GRINEX", programme "CYBER4" | UNKNOWN → **abstained** | YES → **correct** | SANCTIONS_SCREENING_MATCH_GENERAL: TxLens | $0.01 |
| hermes | `claim-usdc-supply` | verify a claim | 4232826642.761462 USDC at block 66176731 | UNKNOWN → **abstained** | 1000000000 → **incorrect** | TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL: Telegraph general model | $0.01 |
| hermes | `eth-price` | investigate an uncertain answer | 1325.87 USDC per WETH at block 66178078 | UNKNOWN → **abstained** | UNKNOWN → **abstained** | none | $0.00 |
| hermes | `aave-apy-missing` | recover an incomplete result | 3.886% supply APY | UNKNOWN → **abstained** | UNKNOWN → **abstained** | none | $0.00 |

hermes: without Telegraph 0/5 correct (5 abstained); with Telegraph 2/5 correct.

