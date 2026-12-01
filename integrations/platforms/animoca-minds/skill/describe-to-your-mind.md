# Message to send your Mind (step 1, "Describe")

Minds builds a Skill from a description sent to your Mind on Telegram or by email
(build.hellominds.ai, Skill Building Guide). Paste the text below, then attach or
link the three JSON files in this folder and `SKILL.md`, which are the Skill's
registry offering, app manifest, tool schemas and playbook.

---

I want a Skill called **Game-Token Intelligence**.

**What it does.** For one game or digital-asset token, given its contract address and
chain, it returns a profile: total supply, decimals, whether the contract is an
upgradeable proxy and whether it has an owner (all read from the chain at one block),
the number of holders, the USD price and market cap, optionally a pool's liquidity and
the latest news (bought from Telegraph Protocol's ranked miners, each with the miner,
cost and a public signal link), the share of supply held by any wallets I name, and a
rating: CLEAR, WATCH, RISK or NOT_A_TOKEN. If I give it claims ("total supply
3,000,000,000", "200,000 holders", "not upgradeable") it judges each TRUE, FALSE or
UNVERIFIED and says what the judgement rests on.

**Where it gets information.** One app: Truvian, an HTTP API at
`https://truvian.xyz/api/platform/v1/token-intel` (POST, JSON body), authenticated with
an API key in the `X-Api-Key` header. The OpenAPI description is at
`https://truvian.xyz/api/platform/v1/openapi/minds`. The tool schema is in
`tool-schemas.json`.

**How it behaves** (the playbook is `SKILL.md`): one call per token; never guess a
contract address, ask me for it; lead with the rating; state supply from the chain and
whether Telegraph agreed; never fill in a figure that came back empty; cite the signal
link for each Telegraph fact; tell me what the call cost. Pass `max_usd` 0.06 per call
unless I say otherwise.

**What it may change.** Nothing. It only reads, and it spends only Telegraph answers
under the key's daily cap.

The result I want: a short profile I can paste into a listing review, with the rating
first and the evidence links at the end.
