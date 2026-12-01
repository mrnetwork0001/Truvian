# Platform core: one set of tools for Coze, Tencent Cloud ADP and Animoca Minds

The three platform packages in [`../`](..) are descriptions of the same seven tools.
The tools are implemented once, in [`src/platforms/`](../../../src/platforms), and
everything platform-specific is generated from one catalog.

| File | What it does |
|---|---|
| [`core.ts`](../../../src/platforms/core.ts) | `TelegraphPort` (live: `askTypedIntent`, `askPinnedIntent`, `intentRanking` from `src/shield/telegraph.ts`), `SpendGuard` (hard cap per session and per call, checked before any ask against the most an active miner charges for the intent), `Evidence` (one record per answer: miner, rank, cost, escrow receipt, signal), `Desk` (routed ask, then one second opinion pinned to the best-ranked other miner the cap allows when the answer failed or lacks the intent's scored field) |
| [`tools.ts`](../../../src/platforms/tools.ts) | The seven tools. Decisions reuse Shield's own rules: `sanctionsJudge`, `registryJudge` and `recommend` for counterparties, `readTxEvidence`, `checkTxAnswer` and `decide` (settlement records, Ethereum #54) for payments, `readTokenFacts` for tokens |
| [`tokenIntel.ts`](../../../src/platforms/tokenIntel.ts) | Pure rules for the token skill: supply cross-check (50 bps), claim verdicts, flags, rating |
| [`catalog.ts`](../../../src/platforms/catalog.ts) | The one description of the tools: purpose, input and output JSON Schema, example |
| [`specs.ts`](../../../src/platforms/specs.ts) | Generates each platform's package from the catalog (OpenAPI 3.0 for Coze and ADP import, Coze and ADP plugin form values, the Minds Skill parts, the agents' tool list) |
| [`routes.ts`](../../../src/platforms/routes.ts) | The HTTP route the plugins call: `/api/platform/v1/<tool>`, per-key daily caps, public receipts list |
| [`agent.ts`](../../../src/platforms/agent.ts) | A model-agnostic tool loop (one JSON object per turn) and the evidence check of the final report |
| [`workflow.ts`](../../../src/platforms/workflow.ts) | Runs a Coze-style workflow file (start, plugin, loop, code, end) against the HTTP route |
| [`runLedger.ts`](../../../src/platforms/runLedger.ts) | One spend ledger across all recorded runs ([`../runs/spend-ledger.jsonl`](../runs/spend-ledger.jsonl)), capping them together |

Generated here: [`tools.json`](tools.json) (the catalog with full schemas) and
[`openapi.json`](openapi.json) (all tools). Regenerate after changing the catalog:

```bash
npx tsx src/scripts/platforms-generate.ts
npx tsx src/scripts/test-platforms.ts     # fails if a committed package is stale
```

## The tools

| Tool | Paid | What it returns |
|---|---|---|
| `list_intents` | free | the node's live intents, or one intent's params and fields (scored field marked) |
| `ask_intent` | ~$0.01 | one answer to any intent, with evidence and spend; one second opinion when the answer is no evidence |
| `second_opinion` | ~$0.01 | one answer pinned to the best-ranked miner not yet asked |
| `verify_claim` | ~$0.01-0.02 | SUPPORTED / CONTRADICTED / DISPUTED / UNVERIFIED from `FACT_CHECK_GENERAL`; "Unverified" retried once on another miner |
| `counterparty_check` | ~$0.02 | PROCEED / REVIEW / DECLINE from sanctions screening and the corporate registry, under Shield's rules |
| `payment_check` | ~$0.01 | delivered / not_delivered / needs_investigation for a USDC payment on Ethereum, Base, OP Mainnet or Arbitrum; the chain decides, Telegraph's lookup is a recorded second opinion |
| `token_intel` | ~$0.03 | a token profile and claim verdicts (the Animoca Minds skill) |

Every response has the same envelope: `ok`, `summary`, `result`, `evidence[]`
(miner, cost, receipt hash, payer, epoch, signal URL), `spend` (this call, the
session, the cap, refusals) and `network`.

## Spend controls

- **Before an ask**: the worst case (the highest price any active miner charges for
  the intent, read from the node's catalog; the pinned miner's own price for a
  second opinion) must fit under the per-call cap and what is left of the session
  cap, counting asks in flight. An intent of unknown price is not asked.
- **HTTP route**: each key (`PLATFORM_API_KEYS="label:secret:dailyCapUsd"`) has a
  daily cap; each call runs under the smallest of the caller's `max_usd`,
  `PLATFORM_MAX_CALL_USD` (default $0.10) and what is left of the key's day.
- **Recorded runs**: together capped at `PLATFORM_RUNS_BUDGET_USD` ($0.70).
- **Do-not-ask list**: `BLOCKED_MINER_IDS` and `BLOCKED_INTENTS` from
  `src/shield/telegraph.ts` hold everywhere: such an intent is refused, such a miner
  is never pinned, and an answer that arrives from one is discarded.
