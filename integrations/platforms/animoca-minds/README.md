# Minds Skill: Game-Token Intelligence (Animoca #57)

One specialist capability packaged as a Minds Skill and callable by any external
app: a **game or digital-asset token profile** in which every fact is either read
from the chain at one block or bought from Telegraph's ranked miners with a
receipt, plus verdicts on claims made about the token.

For a token address it returns: total supply, decimals, upgradeability and owner
(chain); holder count, USD price and supply (Telegraph, supply cross-checked
against the chain within 50 bps); optional pool liquidity and news (Telegraph);
the share of supply held by wallets you name (chain); flags; and a rating
(CLEAR / WATCH / RISK / NOT_A_TOKEN). Claims (`total_supply`, `holders_count`,
`decimals`, `upgradeable`) come back TRUE / FALSE / UNVERIFIED with what they
rest on. An address that is not a token costs nothing.

## The package

Minds builds a Skill from four parts (build.hellominds.ai, Skill Building Guide):
a registry offering, an app manifest, tool schemas and a playbook.

| Part | File |
|---|---|
| Registry Offering (the Bazaar listing) | [`skill/registry-offering.json`](skill/registry-offering.json) |
| App Manifest (how it connects) | [`skill/app-manifest.json`](skill/app-manifest.json) |
| Tool Schemas (what it can do) | [`skill/tool-schemas.json`](skill/tool-schemas.json) |
| Skill Playbook (how it behaves) | [`skill/SKILL.md`](skill/SKILL.md) (also a portable agent-skill file) |
| The message to send your Mind | [`skill/describe-to-your-mind.md`](skill/describe-to-your-mind.md) |
| For external apps | [`openapi.json`](openapi.json) (OpenAPI 3.0.1, `POST /api/platform/v1/token-intel`, `X-Api-Key`) |
| Evaluation | [`eval/labelled-set.json`](eval/labelled-set.json), [`eval/results.md`](eval/results.md), [`eval/results.json`](eval/results.json) |

The tool is `token_intel` in the shared core ([`../core`](../core/README.md),
[`src/platforms/tools.ts`](../../../src/platforms/tools.ts),
rules in [`src/platforms/tokenIntel.ts`](../../../src/platforms/tokenIntel.ts)).
The JSON parts are generated from the catalog; regenerate with
`npx tsx src/scripts/platforms-generate.ts`.

### Call it from any app

```bash
curl -X POST https://truvian.xyz/api/platform/v1/token-intel \
  -H "X-Api-Key: $TRUVIAN_PLATFORM_KEY" -H 'content-type: application/json' \
  -d '{"chain":"ethereum","token":"0x3845badAde8e6dFF049820680d1F14bD3903a5d0",
       "claims":[{"field":"total_supply","value":"3000000000"}],"max_usd":0.06}'
```

(Live once the operator deploys the route and issues a key; see
[`../coze/README.md`](../coze/README.md#server-for-the-operator).)

## Evaluation (1 Dec 2026)

`npx tsx src/scripts/platforms-minds-eval.ts`. The labelled set has 8 addresses
(7 game and digital-asset tokens on Ethereum: SAND, MANA, AXS, APE, GALA, ILV, REVV;
and one wallet given as if it were a token) and 11 claims. Labels were read from
the chain at block 26,536,931 before any Telegraph answer was bought; false claims
are off by a stated amount (MANA 4.6x, GALA +8.1% and 18 decimals instead of 8,
ILV +9.0%, SAND "upgradeable").

| Measure | Result |
|---|---|
| Claim verdicts right | **11 of 11** |
| Supply claims right on Telegraph's answer alone | 7 of 7 |
| Telegraph's supply within 50 bps of the chain | 7 of 7 |
| Holder count answered / price answered | 7 of 7 / 7 of 7 |
| Not-a-token address | NOT_A_TOKEN, $0 spent |
| Cost | $0.21 for 21 answers: $0.03 per profile; 21.7 s per profile |

Ratings: SAND, AXS, APE, ILV, REVV CLEAR; MANA WATCH (has an `owner()`); GALA
WATCH (upgradeable proxy). Holders reported: SAND 217,376, MANA 293,059, AXS 82,577,
APE 191,910, GALA 208,652, ILV 54,327, REVV 9,948. Every answer's miner and signal
is in [`eval/results.md`](eval/results.md).

**What the numbers do and do not show.** Supply, decimals and upgradeability
verdicts rest on the chain, so 11 of 11 measures the skill's plumbing and tolerance
rules, not judgement. On this set Telegraph's supply miners were right every time,
so the chain cross-check changed no verdict; it is there because miners are not
always right (Truvian's stablecoin treasury run of 30 Nov found one miner giving
about 69.29B as the supply of four different coins, [`treasury/`](../../../treasury/README.md)).
Holder counts and prices have no ground truth in the set: only their coverage was
measured. One run, not repeated.

**The full profile** (SAND with a pool, news and one named wallet) ran last in the
evaluation with $0.04 of the run's cap left: the skill bought supply, holders, price
and news and **refused the liquidity ask before buying it**, because its worst-case
price no longer fitted the cap. The named wallet (`0x28C6…1d60`, an exchange hot
wallet) held 3.00088098 SAND, 0% of supply.

A second full-profile run with its own $0.06 cap
([`../runs/minds-2026-12-01T20-17-49-264Z.json`](../runs/minds-2026-12-01T20-17-49-264Z.json))
hit a network drop: news, price and liquidity timed out with no answer and no
receipt, supply agreed with the chain, and **the holder-count miner answered about
USDC (`0xA0b8…eB48`, 9,651,466 holders) instead of SAND**. The skill took it. It now
refuses a holder count that names another token address or symbol, which also
triggers a second opinion
([`aboutToken`](../../../src/platforms/tools.ts), tested). The fix is not re-run
live: liquidity and news have therefore not yet been shown working end to end.

## Publish on Minds (needs your Minds account)

1. **Server and key.** The operator deploys the route and adds a key for Minds to
   `PLATFORM_API_KEYS` (`minds:<secret>:<daily cap>`).
2. **Describe.** Send your Mind (Telegram or email) the message in
   [`skill/describe-to-your-mind.md`](skill/describe-to-your-mind.md), with the three
   JSON files and `SKILL.md` attached or linked.
3. **Refine.** Check the Mind's plain-language proposal against `SKILL.md` (one call
   per token, never guess an address, rating first, cite signals), then confirm:
   "That's it. Build it."
4. **Connect.** Minds profile → **My Connections** → find the app (Truvian, or a
   generic HTTP/API connection if Truvian is not listed) → enter the key → **Save Key**.
5. **Run.** Ask: "Profile 0x3845badAde8e6dFF049820680d1F14bD3903a5d0 on Ethereum and
   check the claim that its total supply is 3,000,000,000." Compare with
   [`eval/results.md`](eval/results.md).
6. **Inspect.** Ask the Mind what the Skill reads and changes; it should read only
   and spend only Telegraph answers under the key's cap.
7. **Publish** to the Bazaar with the text from
   [`skill/registry-offering.json`](skill/registry-offering.json).

## What is real / not run

- **Real:** the chain reads, the Telegraph answers (rank-1 miners, test USDC on
  the Season II devnode), the labels and the measured results above.
- **Ours:** the claims in the labelled set, and the choice of tokens.
- **Published 2 Dec:** the operator's Mind built the skill from the playbook and
  the OpenAPI document, and listed it on the [Ethoswarm Bazaar](https://amind.ai/bazaar/skills/5864B342-F36B-1410-8467-00039CE7DF11). Its first
  run inside Minds profiled SAND: CLEAR, chain supply 3,000,000,000 with Telegraph
  agreeing (0.00 bps), the supply claim TRUE, three Telegraph answers for $0.03.
  **My Connections** has no custom HTTP API, so the key lives in the Mind's own
  credential store; a Mind that equips the public skill uses its own Truvian key.
  The Bazaar has no price field, so the cost is stated in the description. The route is live at https://truvian.xyz/api/platform/v1 since 1 Dec, so external apps with a key can call it.
