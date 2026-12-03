# Coze plugin: Truvian Telegraph Intelligence (ByteDance #34)

A Coze plugin that gives any Coze bot or workflow Telegraph Protocol's ranked
specialist miners, with a spend cap, a receipt and a public signal for every
answer, and three ready workflows for commercial jobs that differ in kind:
**supplier due diligence** (sanctions and registry), **ad-claim fact check**
(editorial) and **crypto payment verification** (on-chain).

| File | What it is |
|---|---|
| [`openapi.json`](openapi.json) | OpenAPI 3.0.1, seven tools, API-key auth in `X-Api-Key`. Import this into Coze |
| [`plugin.json`](plugin.json) | The values Coze's "Create plugin" form asks for (name, description, auth). Not an import format |
| [`workflows/supplier_due_diligence.json`](workflows/supplier_due_diligence.json) | Start → Loop(`counterparty_check`) → Code → End |
| [`workflows/ad_claim_fact_check.json`](workflows/ad_claim_fact_check.json) | Start → Loop(`verify_claim`) → Code → End |
| [`workflows/crypto_payment_verification.json`](workflows/crypto_payment_verification.json) | Start → Plugin(`payment_check`) → Code → End |

Tools: `list_intents` (free), `ask_intent`, `second_opinion`, `verify_claim`,
`counterparty_check`, `payment_check`, `token_intel`. They are the shared core in
[`../core`](../core/README.md); the HTTP route they call is
[`src/platforms/routes.ts`](../../../src/platforms/routes.ts).

## What ran (1 Dec 2026)

`npx tsx src/scripts/platforms-coze-run.ts` started the plugin's HTTP route on
127.0.0.1 with a key capped at $0.15 and ran each workflow on its example inputs
the way Coze runs them: every plugin node an HTTP call, every code node the
workflow file's own code. Record:
[`../runs/coze-2026-12-01T18-16-08-990Z.json`](../runs/coze-2026-12-01T18-16-08-990Z.json).

| Workflow | Input | Result |
|---|---|---|
| Ad-claim fact check | An example wallet ad with 3 claims | **BLOCK**: "Aave V3 is deployed on the Base network" SUPPORTED, "Bitcoin's supply is capped at 21 million coins" SUPPORTED, "USDC is issued by Tether" CONTRADICTED (the miner: issued by Circle). 3 answers, $0.03, 58 s |
| Crypto payment verification | Order paid with real Base tx `0x654e0206…` (settlement record S-1) | **RELEASE_ORDER**: 3,007.588864 USDC reached the payee in block 64,441,254, final; Telegraph's lookup agreed with the chain. $0.01, 19 s |
| Crypto payment verification | Order paid with real Base tx `0xf9bbcf6f…` (S-4) | **REJECT_PAYMENT**: no USDC reached the agreed payee; the 15 USDC went to `0x3075…7d31`. Telegraph agreed. $0.01, 43 s |
| Supplier due diligence | Robert Bosch GmbH (Germany), PAO Sovcomflot (Russia) | **PO may not be issued**: Sovcomflot BLOCK (matched "PAO SOVCOMFLOT" on the lists the miner checked, score 1); Bosch HOLD_FOR_COMPLIANCE: not listed, registry active (LEI `529900F0LT5OP4SV6122`), but the record's legal name is the long form "Robert Bosch Gesellschaft mit beschränkter Haftung", which Shield's name rule does not equate with "GmbH", so a person must confirm it. 4 answers, $0.04, 61 s |

Totals: 9 Telegraph answers, all usable, **$0.09** (test USDC), no second
opinion needed; 8 of 8 plugin responses matched the response shape the OpenAPI
document declares. Every answer's miner, signal and escrow receipt is in the
record and in [`../runs/spend-ledger.jsonl`](../runs/spend-ledger.jsonl).

## Install in Coze (needs your Coze account)

The plugin's server side must be live first (see "Server" below).

1. **Get a key.** On the server, add a key for Coze to `PLATFORM_API_KEYS`
   (`coze:<secret>:<daily cap in USD>`; secret from `openssl rand -hex 24`).
2. **Create the plugin.** coze.com (or coze.cn) → your workspace → Resources /
   Plugins → **Create plugin** → **Import** → *Import from file* with
   [`openapi.json`](openapi.json), or *Import from URL* with
   `https://truvian.xyz/api/platform/v1/openapi/coze`.
3. **Auth.** In the plugin's settings choose **Service** authentication, location
   **Header**, parameter name `X-Api-Key`, value: the secret from step 1.
4. **Test each tool** in the plugin editor (Coze requires a successful test run before
   publishing). Start with `list_intents` `{"search":"sanction"}` (free), then
   `counterparty_check` `{"name":"Siemens AG","jurisdiction":"Germany"}`.
   Calls can take 15-60 s: Telegraph routes each question to a live miner.
5. **Publish the plugin**, then to list it in the Coze Store choose *Publish to
   Store*, category Utilities / Finance, with the description from
   [`plugin.json`](plugin.json).
6. **Build the workflows.** Workflows → Create → add the nodes listed in each file
   (Start inputs; a Loop node over the array with the plugin tool inside, or a
   Plugin node; a Code node, JavaScript, pasting the file's `code`; an End node
   returning the code node's output). Map inputs as the `args` show
   (`{{item.name}}` is the loop item's `name`). Run each on its `example_inputs`.
   Coze has no public import format for workflows, so these files are rebuilt in
   the canvas rather than imported.
7. **Attach to a bot** (optional): add the plugin and the workflows to a bot and
   tell it, in its persona, to call `verify_claim` before repeating a fact.

## Server (for the operator)

New route module [`src/platforms/routes.ts`](../../../src/platforms/routes.ts),
registered in [`src/shield/server.ts`](../../../src/shield/server.ts) only when
`PLATFORM_API_KEYS` is set. To deploy: pull, set the env on the VPS, then
`pm2 restart truvian-shield --update-env`. nginx already proxies `/api/` with a
300 s timeout.

| Env | Default | |
|---|---|---|
| `PLATFORM_API_KEYS` | (route off) | `label:secret:dailyCapUsd`, comma-separated; secret ≥ 24 chars |
| `PLATFORM_MAX_CALL_USD` | 0.10 | most one call may spend |
| `PLATFORM_SPEND_FILE` | `.shield-platform-spend.json` | daily spend per key, survives restarts |
| `PLATFORM_RECEIPTS_FILE` | `.shield-platform-receipts.jsonl` | every answer bought |

`TELEGRAPH_API_KEY` (already set for Shield) pays. Check with
`curl https://truvian.xyz/api/platform/v1` and
`curl -X POST https://truvian.xyz/api/platform/v1/list-intents -H 'content-type: application/json' -d '{"search":"fact"}'`.

## What is real / not run

- **Real:** the Telegraph answers (routed to each intent's rank-1 miner, paid in
  test USDC from Truvian's escrow on the Season II devnode), the Base receipts and
  USDC transfers, the HTTP route and the workflows' code as run.
- **Examples:** the ad, the brand, the order ids and the purchase order; the two
  suppliers are real companies screened for the example.
- **Published 2 Dec:** the plugin was imported into Coze, all seven tools passed
  Coze's test runs with live paid asks, and the Truvian Fact Desk agent built
  on it was submitted to the Coze Agent Store on 2 Dec 17:50 UTC (bot id
  7714722954739597317). Still "Under review" in Coze on 3 Dec; the store page,
  https://www.coze.com/store/agent/7714722954739597317, opens once Coze approves it. Coze needed two changes to
  the file: no OpenAPI security block (it sets `X-Api-Key` at plugin level) and a
  description within 50 characters. Tool calls end at about a minute in Coze, so
  a miner gets at most 45 s and a recovery starts only in the first 15 s.
- **Not run:** the workflows ran through the local runner
  ([`src/platforms/workflow.ts`](../../../src/platforms/workflow.ts)), not Coze's
  engine; they were not rebuilt in Coze's canvas. The route is live at https://truvian.xyz/api/platform/v1 since 1 Dec.
- **Found:** Shield's legal-name rule treats "Gesellschaft mit beschränkter Haftung"
  and "GmbH" as different names, and a registry record in Cyrillic as another
  entity; both send the supplier to a person (REVIEW), never to PROCEED.
