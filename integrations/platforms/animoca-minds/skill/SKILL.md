---
name: game-token-intel
description: Profile a game or digital-asset token (supply, holders, price, liquidity, news, named-wallet concentration) with every fact checked against the chain or bought from Telegraph's ranked miners with a receipt, and judge claims about it (a whitepaper's supply, a deck's holder count) TRUE, FALSE or UNVERIFIED. Use before listing, buying, partnering on or writing about a token.
version: 1.0.0
author: Truvian
metadata:
  minds:
    parts: [registry-offering.json, app-manifest.json, tool-schemas.json, SKILL.md (playbook)]
    connection: Truvian (API key in My Connections, header X-Api-Key)
  endpoint: POST https://truvian.xyz/api/platform/v1/token-intel
  openapi: https://truvian.xyz/api/platform/v1/openapi/minds
required_environment_variables:
  - name: TRUVIAN_PLATFORM_KEY
    prompt: Truvian platform key (each key has a daily spend cap)
---

# Game-token intelligence (playbook)

## When to use it

- Someone asks what a token is worth, how many hold it, how deep its market is, or what is in the news about it.
- A document states facts about a token: "total supply 3,000,000,000", "200,000 holders", "fixed, non-upgradeable contract".
- Before a listing, a treasury purchase, a partnership, a payment in the token, or an article.

Do not use it for a company (use a counterparty check) or a payment (use a payment check).

## How to call it

One tool, `token_intel`, over HTTP:

```
POST /api/platform/v1/token-intel
X-Api-Key: <key>
{"chain": "ethereum", "token": "0x3845badAde8e6dFF049820680d1F14bD3903a5d0",
 "claims": [{"field": "total_supply", "value": "3000000000"}],
 "pool": "SAND/WETH Uniswap V3", "include_news": true,
 "wallets": ["0x28C6c06298d514Db089934071355E5743bf21d60"], "max_usd": 0.06}
```

- `token` is required and must be the contract address. If you only have a name or symbol, ask the user for the address (or the project's official page): never guess an address.
- `claims` fields: `total_supply`, `holders_count`, `decimals`, `upgradeable`.
- `pool` (address or name) and `include_news` each buy one more answer (about $0.01). Leave them out unless the question needs them.
- `wallets`: up to 5 addresses (team, treasury, exchange) whose share of supply is read from the chain.

## The routine

1. Call `token_intel` once per token. Do not repeat a call for the same token in the same conversation unless the user asks for fresh figures.
2. Lead with `result.rating`: CLEAR (no flags), WATCH (watch flags such as an upgradeable proxy or an owner), RISK (few holders, named wallets over 50% of supply), NOT_A_TOKEN (nothing was bought).
3. Give supply from `result.chain.totalSupply` (the chain, with its block). Say whether Telegraph agreed (`result.supplyCheck.text`); when it disagreed, the chain figure stands and the miner was wrong.
4. Give holders, price, market cap, liquidity and news only as returned. If a figure is null, say it is unavailable; never fill it in.
5. For each claim give `verdict` and `detail`. TRUE and FALSE on supply, decimals and upgradeability rest on the chain; on holders they rest on one Telegraph answer, so say so.
6. Cite the evidence: for every Telegraph fact, the miner and the signal link from `evidence[].signalUrl`. Mention the cost from `spend.callUsd`.

## Spending

Each profile costs about $0.03 (supply, holders, price), more with liquidity and news. The key's daily cap and the call's `max_usd` are enforced before anything is bought; a refused ask appears in `spend.refusals` and the fact stays null. When an answer fails or lacks its scored field, the skill buys one second opinion from the next-ranked miner within the cap.

## What it is not

Not investment advice and not a full holder-distribution analysis: concentration is measured only for the wallets given. Season II: Telegraph answers are real but paid in test USDC on Telegraph's devnode.
