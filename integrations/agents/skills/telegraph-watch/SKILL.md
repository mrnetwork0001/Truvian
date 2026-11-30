---
name: telegraph-watch
description: Continuously monitor prices, gas, yields, sanctions and other live facts by buying them from Telegraph's ranked miners on a schedule, within a per-run budget, verifying them against the chain, and notifying the user only when something significant changes.
version: 0.1.0
homepage: https://github.com/mrnetwork0001/Truvian/tree/main/integrations/agents
metadata:
  openclaw:
    emoji: "🛰️"
    homepage: https://github.com/mrnetwork0001/Truvian/tree/main/integrations/agents
    requires:
      env:
        - TELEGRAPH_API_KEY
      bins:
        - node
    primaryEnv: TELEGRAPH_API_KEY
    envVars:
      - name: TELEGRAPH_API_KEY
        required: true
        description: Telegraph API key from anjoman.ai; its escrow pays about $0.01 per answer.
      - name: WATCH_MAX_USD
        required: false
        description: Budget per run in USD (default 0.05).
      - name: WATCH_DIR
        required: false
        description: Where state and run reports are kept (default ~/.telegraph-watch).
  hermes:
    tags: [monitoring, intelligence, onchain, compliance, telegraph]
    category: monitoring
required_environment_variables:
  - name: TELEGRAPH_API_KEY
    prompt: Telegraph API key
    help: Create one at https://anjoman.ai (Dashboard -> API keys) and fund its escrow.
    required_for: every watch run
---

# Telegraph watch

A scheduled job that keeps watching what the user cares about (investment
monitoring, counterparty compliance, market research) without a model in the
loop: `telegraph-watch.mjs` buys each fact, verifies it, compares it with the
last run and prints an alert only when something crosses a threshold or moves.
A silent run prints nothing, so the scheduler sends nothing.

## When to Use

The user asks to be told when something changes: "tell me if gas on Base
spikes", "watch ETH and warn me on a 3% move", "alert me if this counterparty
becomes sanctioned", "track the Aave USDC rate".

## Procedure

1. Write the watchlist (JSON) from the user's request. Each item: `id`, `label`,
   `intent`, `params`, `field`, and when to alert: `above` / `below` (absolute),
   `movePct` / `moveAbs` (since the last run), or `alertWhen: true` for a
   boolean such as a sanctions match. Add a `check` where the chain can confirm
   it (`evm-gas` with an RPC, `univ3-usdc-weth-price` with a pool). Get intents
   and params from the `telegraph` skill's `telegraph_intents` tool.
   Start from `watchlist.example.json` next to the script.
2. Agree a budget per run with the user (`WATCH_MAX_USD`; about $0.01 per item)
   and a cadence (every 1-6 hours is typical).
3. Schedule it with the agent's own scheduler (see Install), delivering to the
   user's channel.
4. When an alert arrives, explain it in one or two sentences and include the
   proof link it carries. Never claim more than the alert says.

## Pitfalls

- An answer the chain contradicts is discarded, and a missing answer raises no
  alert: silence is not proof that nothing changed. The run report in
  `WATCH_DIR/runs/` says what was and was not answered.
- The first run records a baseline; moves are measured from the second run.
- Season II: Telegraph's devnode is paid in test USDC; the answers are real.

## Verification

`WATCH_DIR/runs/watch-<time>.json` holds each answer's miner, cost, chain
check, node signal hash and payment receipt. Signals resolve at
`https://devnode.telegraphprotocol.com/engine/v1/signal/<hash>`.

## Install

Copy `telegraph-watch.mjs` and your watchlist where the scheduler can run them.

Hermes Agent (no-agent cron: stdout is delivered verbatim, empty stdout is a silent tick):

    mkdir -p ~/.hermes/scripts && cp telegraph-watch.mjs watchlist.json ~/.hermes/scripts/
    printf '#!/bin/bash\nexec node ~/.hermes/scripts/telegraph-watch.mjs ~/.hermes/scripts/watchlist.json\n' > ~/.hermes/scripts/telegraph-watch.sh
    hermes cron create "every 2h" --no-agent --script telegraph-watch.sh --deliver telegram --name telegraph-watch

(`TELEGRAPH_API_KEY` goes in `~/.hermes/.env`.)

OpenClaw (command automation: non-empty stdout is the delivered message):

    openclaw automations create "0 */2 * * *" --name telegraph-watch \
      --command "node ~/telegraph-watch/telegraph-watch.mjs ~/telegraph-watch/watchlist.json" \
      --command-env TELEGRAPH_API_KEY=$TELEGRAPH_API_KEY --announce --channel telegram --to "<chat id>"
