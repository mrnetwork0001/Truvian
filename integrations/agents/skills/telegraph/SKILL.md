---
name: telegraph
description: Buy specialist intelligence from Telegraph's ranked miners (prices, gas, yields, sanctions, corporate registries, security reviews, news and 130+ other intents) and get signed go/no-go decisions from Truvian, with a receipt and public proof for every answer. Use when a task needs a live fact you cannot know or must not guess.
version: 0.1.0
homepage: https://github.com/mrnetwork0001/Truvian/tree/main/integrations/agents
metadata:
  openclaw:
    emoji: "📡"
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
        description: Telegraph API key from anjoman.ai (Dashboard -> API keys); its escrow pays about $0.01 per answer.
      - name: TELEGRAPH_MAX_USD
        required: false
        description: Spend cap per MCP server process in USD (default 0.25).
  hermes:
    tags: [intelligence, onchain, compliance, research, telegraph]
    category: research
required_environment_variables:
  - name: TELEGRAPH_API_KEY
    prompt: Telegraph API key
    help: Create one at https://anjoman.ai (Dashboard -> API keys) and fund its escrow.
    required_for: buying answers (telegraph_ask)
---

# Telegraph intelligence

Telegraph routes each question to the best-ranked specialist miner for it and
charges per answer from your API key's escrow. This skill uses the
`truvian-telegraph` MCP server, which exposes five tools (prefixed by your
agent, e.g. Hermes registers `mcp_truvian_telegraph_telegraph_ask`).

## When to Use

- The task depends on a live fact: a token price, gas, a lending yield, TVL, a
  wallet balance or total supply, a transaction's status, a sanctions match, a
  company's registry record, regulatory filings, news, a contract security
  review, and more. Never answer these from memory.
- Before acting with money or reputation at stake: buying a token, listing it,
  paying or onboarding a company, accepting another agent's work. Use
  `truvian_preflight` for a signed decision.
- Someone hands you a Truvian memo id: check it with `truvian_memo`.

## Procedure

1. Find the intent: `telegraph_intents` with a `search` word (e.g. "sanction",
   "gas", "yield"), then `telegraph_intents` with `intent` to get its exact
   params and response fields.
2. Buy the answer: `telegraph_ask` with `intent` and `params`. Read `fields`.
   If `ok` is false or a field you need is missing, say so; do not fill the
   gap yourself. One extra ask pinned to another miner (`miner`) is a fair
   second opinion when the first answer is empty or implausible.
3. Report the value with its proof: the miner, `cost_usd`, and `signal_url`
   (anyone can open it) or the receipt hash.
4. For a decision, call `truvian_preflight`:
   - trade: `{mode:"trade", chain, token, pool, tradeUsd}` -> HOLD / REVIEW / REJECT
   - listing: `{mode:"listing", chain, token, issuer?, treasury?}` -> LIST / REVIEW / REJECT
   Relay the decision, the findings that drove it and the memo URL. A REVIEW
   means a person must look; never present it as a pass.

## Pitfalls

- Budget: each answer is about $0.01; the server refuses asks beyond
  `TELEGRAPH_MAX_USD` for its process. Check `telegraph_balance` first on long tasks.
- Some miners answer a yield in percent where the field is specified in basis
  points (3.04 for 304 bps). A USDC lending yield under 50 is percent.
- A Telegraph 504 means the gateway gave up; the miner may still have been
  billed. Do not retry in a loop.
- Season II runs on Telegraph's devnode: answers are real, payment is test USDC.

## Verification

Every answer carries `signal_hash`; `GET https://devnode.telegraphprotocol.com/engine/v1/signal/<hash>`
returns the node's record of it. Truvian memos verify with `truvian_memo`
(the signer must be `0x956aECB0b0DEfC2f2631C26ec0FF7366Ebb53245`).
