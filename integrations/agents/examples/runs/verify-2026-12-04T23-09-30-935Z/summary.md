# Agent task verification through Telegraph, 2026-12-04T23:09:30.935Z

Model `openai/gpt-4o-mini` via OpenRouter for both arms. openclaw: OpenClaw 2026.12.2 (8c9b2cb). Telegraph $0.03 test USDC by the MCP server's receipts; model about $0.0493.

| Agent | Task | What it tests | Truth (read by the harness) | Without Telegraph | With Telegraph | Telegraph calls | Telegraph $ |
|---|---|---|---|---|---|---|---:|
| openclaw | `sanctions-grinex` | investigate an uncertain answer | OFAC SDN entry 55045, "GRINEX", programme "CYBER4" | UNKNOWN → **abstained** | YES → **correct** | SANCTIONS_SCREENING_MATCH_GENERAL: TxLens | $0.01 |
| openclaw | `claim-usdc-supply` | verify a claim | 4241290326.068554 USDC at block 66177712 | 68313785178 → **incorrect** | UNKNOWN → **abstained** | CRYPTO_YIELD_RATE_GENERAL: TxLens<br>CRYPTO_PRICE_USD: TxLens<br>TVL_LOOKUP_GENERAL: error | $0.02 |

openclaw: without Telegraph 0/2 correct (1 abstained); with Telegraph 1/2 correct.

