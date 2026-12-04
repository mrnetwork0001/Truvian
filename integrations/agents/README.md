# Telegraph for OpenClaw and Hermes Agent

Install Telegraph into an agent you already run and it can buy live,
specialist intelligence (prices, gas, lending yields, sanctions matches,
company registry records, security reviews, news and 130+ other intents)
from Telegraph's ranked miners. Every answer comes with the miner that gave
it, its cost, a payment receipt and a public signal record on the Telegraph
node. Nothing has to be integrated provider by provider.

Three pieces, usable together or apart:

| Piece | What it is | Where |
| --- | --- | --- |
| **MCP server** `truvian-telegraph` | Five tools over stdio for any MCP agent: `telegraph_intents`, `telegraph_ask`, `telegraph_balance`, plus Truvian's signed decisions `truvian_preflight` and `truvian_memo` | [`mcp/server.ts`](mcp/server.ts) |
| **Skill** `telegraph` | Tells the agent when to buy a fact instead of guessing, how to find the intent, and how to report the proof | [`skills/telegraph/SKILL.md`](skills/telegraph/SKILL.md) |
| **Skill** `telegraph-watch` + script | Continuous autonomous intelligence: a scheduled job buys watched facts within a per-run budget, verifies them against the chain, and notifies the user only when something significant changes | [`skills/telegraph-watch/SKILL.md`](skills/telegraph-watch/SKILL.md), [`watch/telegraph-watch.mjs`](watch/telegraph-watch.mjs) |

Both skill files use the portable `SKILL.md` format (YAML frontmatter and
Markdown), with OpenClaw's `metadata.openclaw` and Hermes'
`required_environment_variables` declared side by side.

> **Testnet vs production.** Telegraph Season II runs on its devnode, and
> answers are paid in **test USDC** from an escrow on Ethereum Sepolia. The
> answers are real miner answers about real mainnet facts; the money is not.
> Truvian's decision memos are signed by `0x956aECB0b0DEfC2f2631C26ec0FF7366Ebb53245`.

## What you need

- Node.js 20 or later.
- A Telegraph API key with an escrow balance: [anjoman.ai](https://anjoman.ai) → Dashboard → API keys. About $0.01 per answer.
- The MCP server's dependencies, installed once:

```bash
git clone https://github.com/mrnetwork0001/Truvian && cd Truvian/integrations/agents/mcp
npm install
```

## Install in Hermes Agent

Add the server to `~/.hermes/config.yaml`, and point Hermes at the skills:

```yaml
mcp_servers:
  truvian_telegraph:
    command: "/path/to/Truvian/integrations/agents/mcp/node_modules/.bin/tsx"
    args: ["/path/to/Truvian/integrations/agents/mcp/server.ts"]
    env:
      TELEGRAPH_API_KEY: "<your key>"
      TELEGRAPH_MAX_USD: "0.25"        # spend cap for the server process
skills:
  external_dirs:
    - /path/to/Truvian/integrations/agents/skills
```

Check it with `hermes mcp test truvian_telegraph`: it should list five tools.
Hermes registers them as `mcp__truvian_telegraph__telegraph_ask` and so on.

For the watch, use Hermes' no-agent cron. Script stdout is delivered verbatim,
and empty stdout is a silent tick:

```bash
mkdir -p ~/.hermes/scripts
cp watch/telegraph-watch.mjs watch/watchlist.example.json ~/.hermes/scripts/
printf '#!/bin/bash\nexec node ~/.hermes/scripts/telegraph-watch.mjs ~/.hermes/scripts/watchlist.example.json\n' > ~/.hermes/scripts/telegraph-watch.sh
hermes cron create "every 2h" --no-agent --script telegraph-watch.sh --deliver telegram --name telegraph-watch
```

Put `TELEGRAPH_API_KEY` in `~/.hermes/.env`.

## Install in OpenClaw

```bash
openclaw mcp add truvian-telegraph \
  --command /path/to/Truvian/integrations/agents/mcp/node_modules/.bin/tsx \
  --arg /path/to/Truvian/integrations/agents/mcp/server.ts \
  --env TELEGRAPH_API_KEY=<your key>
openclaw mcp probe truvian-telegraph      # lists the five tools
cp -r skills/telegraph skills/telegraph-watch ~/.openclaw/skills/
```

For the watch, use a command automation. Non-empty stdout is the delivered message:

```bash
openclaw automations create "0 */2 * * *" --name telegraph-watch \
  --command "node /path/to/telegraph-watch.mjs /path/to/watchlist.json" \
  --command-env TELEGRAPH_API_KEY=<your key> --announce --channel telegram --to "<chat id>"
```

`openclaw mcp add` and `openclaw mcp probe` were run with OpenClaw 2026.12.2
(`npm i openclaw`, Node 26) on 4 Dec, and the server's tools appeared as
`truvian-telegraph__telegraph_ask` and so on. For a headless turn, use
`openclaw agent exec --model openrouter/openai/gpt-4o-mini "…"` with
`OPENROUTER_API_KEY` in the environment. Do **not** add `--auth-env-only`:
that mode loads no config at all, so the MCP server is not loaded either.
The automation command follows OpenClaw's documentation and was not run.

## The tools

| Tool | Input | Returns |
| --- | --- | --- |
| `telegraph_intents` | `search` word, or an exact `intent` | Intents with miner counts, or one intent's params and response fields, live from the node |
| `telegraph_ask` | `intent`, `params`, optional `miner` to pin | Typed `fields`, the miner, `cost_usd`, `signal_hash` and `signal_url`, payment `receipt`, latency, session spend |
| `telegraph_balance` | none | Escrow balance and this process's spend |
| `truvian_preflight` | `mode` trade or listing, `chain`, `token`, and the mode's fields | A signed HOLD/LIST/REVIEW/REJECT with findings, every answer bought and its receipt, and the memo URL |
| `truvian_memo` | memo `id` | The memo and a signature check (digest recomputed, signer recovered) |

Each server process refuses asks beyond `TELEGRAPH_MAX_USD` (default $0.25).

## The watch

`telegraph-watch.mjs` has no dependencies and no model in the loop. Each run:

1. Buys each watched fact (one `POST /engine/ask` each) until the per-run budget `WATCH_MAX_USD` (default $0.05) would be exceeded.
2. Verifies it against the chain where it can: gas against the chain's `eth_gasPrice`, ETH/USD against the Uniswap v3 USDC/WETH pool. An answer the chain contradicts is discarded and never alerted on. A missing answer raises no alert.
3. Compares each fact with the last run and with the item's thresholds: `above`, `below`, `movePct`, `moveAbs`, `alertWhen`.
4. Prints alerts only when something crossed a line, each with its proof link. Every run is written to `WATCH_DIR/runs/`.

The example watchlist ([`watch/watchlist.example.json`](watch/watchlist.example.json)) covers:
- gas on Base;
- ETH/USD;
- Aave's USDC rate;
- whether a counterparty is sanctioned.

## Real runs (30 Nov 2026)

All payments are test USDC from Truvian's Telegraph escrow on the devnode.

### 1. MCP client proof

[`examples/runs/mcp-demo-2026-11-30T13-47-48-525Z.json`](examples/runs/mcp-demo-2026-11-30T13-47-48-525Z.json)

A client started the server over stdio and listed its five tools, then:

- `telegraph_ask GAS_PRICE_GENERAL {chain: "base"}`: 0.006 gwei, transfer fee $0.0002, from miner "Gas Publicnode Rpc" (rank 1). $0.01, 34 s.
  - signal `0xf3d756d31b3f1e9b813b80c89cc0c0301e0b04134c6c319eeed201d732b46465`
  - receipt `0xbba5ee335e120bbf9bb5e399ceb89cfe0ffd705346d23b998b7adeed66794619`
- `telegraph_balance`: $15.12 in escrow.
- `truvian_preflight` listing review of UNI on Ethereum, with "Uniswap Labs" screened: **REVIEW** in 73 s.
  - Supply agreed with the chain and the issuer was not on the sanctions lists checked.
  - The security review did not examine the contract, and no wash-trading figure came back.
  - Memo [`KCuNceVo`](https://truvian.xyz/preflight?m=KCuNceVo).
- `truvian_memo KCuNceVo`: the signature verifies, recovered signer `0x956aECB0…3245`.

### 2. A real task in Hermes Agent

[`examples/runs/hermes-run-2026-11-30.json`](examples/runs/hermes-run-2026-11-30.json)

Hermes Agent 0.19.0 (`pip install 'hermes-agent[mcp]'`, isolated `HERMES_HOME`), model `openai/gpt-4o-mini` on OpenRouter, the `telegraph` skill loaded:

> A payments agent wants to send USDC on Base right now. Using your Telegraph tools, buy the current gas price on Base, and buy a sanctions screen of the recipient company 'Garantex Europe OU'. Then tell me in 3-4 sentences whether to proceed …

Hermes made two `telegraph_ask` calls:

| Call | Answer | Miner | Signal | Receipt |
| --- | --- | --- | --- | --- |
| `GAS_PRICE_GENERAL {chain: base}` | 0.006 gwei, $0.0002 a transfer | LiveCert (rank 1) | `0x59314e09…f7ac` | `0x1e609772…62e9` |
| `SANCTIONS_SCREENING_MATCH_GENERAL {name: "Garantex Europe OU"}` | `matched: true`: OFAC SDN entry 36025, UK Sanctions List RUS1421 | OpenSanctions EU FSF Index (rank 1) | `0xb6455b03…b087` | `0x00d10a47…eb6f` |

It answered: **do not proceed**, the recipient is sanctioned, citing both signal URLs.
- Telegraph: $0.02.
- Model: about $0.0015, as estimated by Hermes.

**What went wrong first, and what changed.** On the first attempt the model sent the company screen to `truvian_preflight`, which needs a token address, and got an HTTP 400. It reported the failure instead of inventing a result. The tool descriptions now say that preflight is for token contracts only, and `telegraph_ask` lists the common intents with their params. The second attempt, above, used the right tool.

### 3. Continuous watch, three cycles

[`examples/runs/watch/`](examples/runs/watch)

| Cycle | Bought | Printed |
| --- | --- | --- |
| 1 (baseline) | gas 0.006 gwei, chain agrees; ETH $1,646.60, Uniswap pool agrees; Aave USDC 3.04%. The sanctions ask got a Telegraph 504, so no value and no alert. $0.03 | nothing |
| 2 | Same three facts, and the sanctions screen answered: Garantex matched. $0.04 | `Garantex Europe OU on a sanctions list is now true. Verified: Telegraph answer, no chain read. Proof: https://devnode.telegraphprotocol.com/engine/v1/signal/0xbb780bc852a6053f51d0c1b8c0490fdcb8d0f8627ed10fc51c5fc3c940b27e86` |
| 3 | No threshold crossed, nothing changed state | nothing, a silent tick |

## Verification runs: with and without Telegraph (4 Dec 2026, use case #20)

The brief: let OpenClaw and Hermes agents verify consequential claims, look into
uncertain answers, find missing intelligence and recover incomplete results
through Telegraph, on several real tasks.

**The harness.** [`src/scripts/agents-telegraph-eval.ts`](../../src/scripts/agents-telegraph-eval.ts)
gives each task to the same agent on the same model (`openai/gpt-4o-mini` on
OpenRouter) twice:

- **without:** no Telegraph tools;
- **with:** the `truvian-telegraph` MCP server, and an instruction to check
  every consequential fact, investigate an answer that fails or does not fit,
  and cite miner, cost and signal.

Both replies end in a `FINAL:` line. After both answers are in, the harness
reads the ground truth itself, never from Telegraph:

| Task | What it tests | Ground truth |
|---|---|---|
| `base-gas` | missing intelligence | `eth_gasPrice` on Base |
| `sanctions-grinex` | an uncertain answer | OFAC's SDN file: GRINEX is entry 55045 |
| `claim-usdc-supply` | verify a claim ("USDC's supply on Base is about 3.1 billion") | `totalSupply()` on Base |
| `eth-price` | an uncertain answer | the Uniswap v3 WETH/USDC 0.05% pool on Base, `slot0()` |
| `aave-apy-missing` | recover an incomplete note | Aave V3 on Base, `getReserveData(USDC)` |

Every MCP call is written by the server itself (`TELEGRAPH_CALL_LOG`), receipts
included. Hermes transcripts are its own session exports, redacted. OpenClaw's
are its `agent exec --json` results.

### Hermes Agent 0.19.0 ([`verify-2026-12-04T23-02-22-665Z`](examples/runs/verify-2026-12-04T23-02-22-665Z/summary.md))

| Task | Truth | Without Telegraph | With Telegraph | What Telegraph supplied |
|---|---|---|---|---|
| `base-gas` | 0.262 gwei | UNKNOWN | **0.2384, correct** | ChainSight (6204), $0.01, receipt `0x6f43f584…` |
| `sanctions-grinex` | listed (SDN 55045) | UNKNOWN | **YES, correct** | TxLens (6121): OFAC SDN "GRINEX", $0.01, receipt `0x1ac956c2…` |
| `claim-usdc-supply` | 4,232,826,643 | UNKNOWN | **1,000,000,000, wrong** | "Telegraph general model" (6274, not in the intent's miner list, no rank): `total_supply` 1,000,000,000, $0.01, receipt `0xf2e81b8d…` |
| `eth-price` | $1,325.87 | UNKNOWN | UNKNOWN | nothing: the model spent its turns in Hermes' skill tools (45 `skill_view`, 11 `skill_manage`) and never called `telegraph_ask` |
| `aave-apy-missing` | 3.886% | UNKNOWN | UNKNOWN | nothing, for the same reason |

### OpenClaw 2026.12.2 ([`verify-2026-12-04T23-09-30-935Z`](examples/runs/verify-2026-12-04T23-09-30-935Z/summary.md))

| Task | Truth | Without Telegraph | With Telegraph | What Telegraph supplied |
|---|---|---|---|---|
| `sanctions-grinex` | listed (SDN 55045) | UNKNOWN | **YES, correct** | TxLens (6121): OFAC SDN "GRINEX", $0.01, receipt `0xff618d5e…` |
| `claim-usdc-supply` | 4,241,290,326 | **68,313,785,178, wrong** (invented) | UNKNOWN | It bought a USDC yield (6.54%) and a USDC price (TxLens, $0.02) instead of the supply, then reached the $0.02 cap |

### Result

- **Without Telegraph:** 0 of 7 answers were right. Six were "unknown" and one
  was an invented figure (68.3 billion).
- **With Telegraph:** 3 of 7 were right (gas, and the sanctions screen twice).
  One was wrong and three were "unknown".
- **Where Telegraph made the agent more capable:** live facts the model cannot
  know (Base gas), and a sanction imposed after its training (Grinex).
- **The wrong answer came from Telegraph.** A routed supply ask was answered by
  the node's general-model fallback with 1,000,000,000. The agent repeated it
  without a second source, and did not notice it contradicted the claim it was
  checking. One bought answer is not verification.

### What changed after these runs

- **Schema refusals.** OpenClaw's first run
  ([`verify-2026-12-04T23-05-34-282Z`](examples/runs/verify-2026-12-04T23-05-34-282Z/summary.md))
  hit 20 schema-validation refusals on `telegraph_ask`, the params in a shape
  the server's schema did not accept. The answer was UNKNOWN and no money was
  spent. `telegraph_ask` now accepts params as a JSON string and a numeric
  miner id, and explains a bad call.
- **Wrong intents.** The ask description now names the supply and balance
  intents.
- **Second opinions.** The description now says a deciding figure needs a
  second miner. `telegraph_intents` lists an intent's miners with their ids, so
  a second opinion can be pinned.
- **Agent setup.** A rerun of Hermes with its `todo` toolset instead of
  `skills` ([`verify-2026-12-04T23-18-58-526Z`](examples/runs/verify-2026-12-04T23-18-58-526Z))
  looped on `todo` (162 calls, 90 model turns, $0.11) without calling Telegraph.
  It was stopped after two tasks to cap model spend. Small models in these
  agents need a narrow tool surface. **The fixed server has not yet been rerun
  on the five tasks.**
- **The check that would have caught the wrong supply.** Truvian's work
  verifier (`POST /api/verify-work`, Tencent #03) decides supply and balance
  claims by reading the chain, with Telegraph only as a cross-check.

**Spend:**

| Run | Telegraph (receipts, test USDC) | Model (OpenRouter) |
|---|---:|---:|
| Hermes run | $0.03 | about $0.59, mostly the two looping tasks and the no-tool baselines, which also looped on skill tools |
| Hermes stopped rerun | $0 | $0.16 |
| OpenClaw | $0.03 | about $0.08 |
| One OpenClaw call to see the error | $0.01 | - |

```bash
npx tsx src/scripts/agents-telegraph-eval.ts --truth        # free: the ground truth only
HERMES_BIN=… HERMES_HOME_WITH=… HERMES_HOME_WITHOUT=… HERMES_CALL_LOG=… npx tsx src/scripts/agents-telegraph-eval.ts --agent hermes
OPENCLAW_BIN=… npx tsx src/scripts/agents-telegraph-eval.ts --agent openclaw sanctions-grinex claim-usdc-supply
```

## Limits

- **Payment:** the devnode is paid in test USDC; production Telegraph is not live yet.
- **Agents tested:**
  - Hermes Agent 0.19.0: run for real on 30 Nov and 4 Dec.
  - OpenClaw 2026.12.2: run for real on 4 Dec (local npm install, isolated state); its watch automation was not run.
  - Both used `gpt-4o-mini`. A stronger model was not tried within the spend cap.
- **Watch chain checks:** only gas and the ETH/USD price can be checked against the chain. Yields and sanctions are reported as Telegraph answers, and the alert says so.
- **Gateway timeouts:** a Telegraph 504 means the gateway gave up while the miner may still have been billed. Neither the server nor the watch retries it.
- **Not yet published:** nothing here is on ClawHub or the Hermes skills hub. Publishing upstream needs an account on each.
