# Agent task verification through Telegraph, 2026-12-04T23:05:34.282Z

Model `openai/gpt-4o-mini` via OpenRouter for both arms. openclaw: OpenClaw 2026.12.2 (8c9b2cb). Telegraph $0.00 test USDC by the MCP server's receipts; model about $0.0236.

| Agent | Task | What it tests | Truth (read by the harness) | Without Telegraph | With Telegraph | Telegraph calls | Telegraph $ |
|---|---|---|---|---|---|---|---:|
| openclaw | `sanctions-grinex` | investigate an uncertain answer | OFAC SDN entry 55045, "GRINEX", programme "CYBER4" | UNKNOWN → **abstained** | UNKNOWN → **abstained** | none | $0.00 |

openclaw: without Telegraph 0/1 correct (1 abstained); with Telegraph 0/1 correct.

