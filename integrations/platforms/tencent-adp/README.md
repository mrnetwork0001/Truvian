# Tencent Cloud ADP plugin and three enterprise agents on Hunyuan (Tencent #29)

The shared platform tools ([`../core`](../core/README.md)) as a Tencent Cloud Agent
Development Platform (ADP) custom plugin, and three enterprise agents running on
Tencent Hunyuan (`tencent/hy4`) that complete different jobs through it with
expenditure controls, receipts, evidence verification and recovery of missing
intelligence.

| File | What it is |
|---|---|
| [`openapi.json`](openapi.json) | OpenAPI 3.0.0, seven tools, API key in header `X-Api-Key`: import it into ADP |
| [`plugin.json`](plugin.json) | The same tools as ADP's manual-form values (name, method, URL, inputs, outputs), and the auth settings |
| [`agents/research-analyst.json`](agents/research-analyst.json) | Research: investment-committee brief on Aave V3 USDC (TVL, supply APY, news) |
| [`agents/procurement-compliance.json`](agents/procurement-compliance.json) | Procurement/compliance: screen two suppliers, fact-check a sales claim, decide the PO |
| [`agents/security-triage.json`](agents/security-triage.json) | Cybersecurity: triage an alert (CVE, file hash, domain), give a priority and containment |

Each agent file holds what ADP's application form takes: role (persona), task,
plugin tools enabled, a spend cap and a per-call cap, and a call limit.

## How the agents work

[`src/platforms/agent.ts`](../../../src/platforms/agent.ts), run by
[`src/scripts/platforms-adp-agents.ts`](../../../src/scripts/platforms-adp-agents.ts):

- **Model.** Hunyuan `tencent/hy4` through OpenRouter, every request pinned to the
  Tencent provider with `allow_fallbacks: false` and reasoning disabled
  ([`src/shield/commerce/llm.ts`](../../../src/shield/commerce/llm.ts)). The model
  chooses tools and writes the report; fixed rules inside the tools make every
  PROCEED/DECLINE/verdict.
- **Expenditure controls.** A `SpendGuard` per agent: session cap ($0.08-0.10),
  per-call cap ($0.03-0.05), checked against the intent's worst-case price before
  anything is bought; at most N paid calls and 4 free catalog lookups.
- **Receipts.** Every answer is an evidence record (E1, E2, ...) with miner,
  rank, cost, escrow receipt and signal; all are in the run file and
  [`../runs/spend-ledger.jsonl`](../runs/spend-ledger.jsonl).
- **Evidence verification.** The final report's findings must cite evidence ids;
  each is checked: ids exist, cited answers were usable, and every figure in the
  statement appears in the cited answers (or their receipts, or the task).
- **Recovery of missing intelligence.** A failed answer, or one missing the
  intent's scored field, is re-asked once from the best-ranked other miner
  (`askPinnedIntent`), automatically; the agent can also call `second_opinion`.

## What ran (1 Dec 2026)

Four recorded runs; the first exposed two flaws, fixed before the later runs.

| Agent | Run | Telegraph | Hunyuan | Result | Evidence check |
|---|---|---|---|---|---|
| Procurement/compliance | [run 1](../runs/tencent-adp-2026-12-01T18-17-00-565Z.md) | 5 answers, $0.05 | 4 calls, $0.0039, 111 s | Siemens AG **PROCEED** (not listed; registered, active); Rosoboronexport **DECLINE** (sanctions match; registry shows inactive); "Siemens AG is headquartered in Munich" SUPPORTED. "The purchase order may go to Siemens AG only." | 3 of 4 grounded; the 4th was a spend line (later accepted: the check now admits receipt amounts) |
| Research analyst | run 1 | 0 answers, $0 | 8 calls | Spent all 7 calls on free lookups and bought nothing; reported that honestly ("no bought evidence supports either") | 0 of 5 (no citations) |
| Research analyst | [run 2](../runs/tencent-adp-2026-12-01T18-21-00-302Z.md) | 5 answers, $0.05 | 10 calls, $0.0101, 163 s | Kept the deposit. Its "second opinions" went back to the same miner (it named the miner by display name): fixed | 5 of 6 |
| Research analyst | [run 3](../runs/tencent-adp-2026-12-01T20-20-09-786Z.md) | 4 answers, $0.04 | 9 calls, $0.0083, 149 s | "Do not withdraw... keep the USDC deposit, subject to a news-risk follow-up." TVL 2,333,941 (E1), supply APY 386.000174 bps (E2), first news miner failed to search ("news index did not respond"), second opinion gave Crypto Briefing on Securitize/HINC and Aave Horizon | **5 of 5** |
| Security triage | run 1 | 1 answer, $0.01 | 8 calls | CVE-2024-3094 CVSS 10, CRITICAL; ran out of calls on lookups: P1 with hash and domain unverified | 1 of 3 |
| Security triage | run 2 | - | - | Stopped by a network drop (Hunyuan "fetch failed") | - |
| Security triage | [run 3](../runs/tencent-adp-2026-12-01T20-17-49-264Z.md) | 6 answers, $0.05 | 8 calls, $0.0082, 200 s | **P1**: CVE-2024-3094 CVSS 10 CRITICAL; the hash and the domain both reported malicious; isolate the build server. **Three recoveries**: the CVE ask timed out and was recovered from ChainSight (rank 1); both malware asks first went to a miner whose answer the node could not read into the intent's fields, and were recovered from PREFLIGHT Infrastructure Signals (rank 2) | **4 of 4** |

Totals across the ADP runs: 22 Telegraph answers (18 usable), $0.20 test USDC; Hunyuan about
$0.047 at OpenRouter's list price for hy4 (read 30 Nov), every call served by Tencent.

**What the evidence check cannot catch.** "Grounded" means a figure is in the
answer it cites, not that the answer is true. Run 3's research brief reports
Aave's TVL as $2,333,941 from the rank-1 TVL miner (E1); DefiLlama's public API
(`api.llama.fi/tvl/aave`, read 1 Dec 2026) gave $16,054,141,501. The model may not
use its own knowledge, the rules had no second source, and the brief went out
wrong. The supply APY also differs between miners in its unit: 4.61 in run 2
(TxLens) against 386.000174 in run 3 (VerifyWire); the intent says basis points.
A research brief needs a second source on every figure it leads with; the
`second_opinion` tool now makes that independent (it excludes every miner that
already answered, by id, slug or name).

## Install in Tencent Cloud ADP (needs your Tencent Cloud account)

1. **Server and key.** The operator deploys the route
   ([`../coze/README.md`](../coze/README.md#server-for-the-operator)) and adds
   `adp:<secret>:<daily cap>` to `PLATFORM_API_KEYS`.
2. **Create the plugin.** ADP console → Plugin Marketplace (plugin plaza) → Custom
   Plugins → **Create New Plugin** → **Based on API**. Name and description from
   [`plugin.json`](plugin.json).
3. **Authorization.** Choose **APIKey**, location **Header**, parameter name
   `X-Api-Key`, value: your key.
4. **Tools.** Import [`openapi.json`](openapi.json) (YAML/JSON, OpenAPI 3.0.0), or
   add tools by hand from `plugin.json` → `tools`.
5. **Trial run** each tool (ADP saves a plugin only after verification passes):
   `list_intents` `{"search":"cve"}` first (free), then `counterparty_check`
   `{"name":"Siemens AG","jurisdiction":"Germany"}`. Calls can take 15-60 s.
6. **Save** the plugin.
7. **Create the three agents** (Applications → create an agent application,
   model: Hunyuan). Paste each agent file's `role` as the role/persona, enable the
   plugin tools listed in `tools`, and put the spend rules from
   [`systemPrompt()`](../../../src/platforms/agent.ts) into the instructions (budget,
   cite evidence ids, never state a figure no tool returned, second opinion on
   doubt). Test with each file's `task`.
8. **Publish** the applications (and, if you wish, list the plugin for your
   organisation).

ADP also offers "Based on MCP": Truvian's MCP server
([`../../agents/mcp`](../../agents/README.md)) is stdio only, so it cannot be
added there without an HTTP transport; the API plugin is the supported path.

## What is real / not run

- **Real:** Hunyuan hy4 calls (served by Tencent through OpenRouter), the Telegraph
  answers (test USDC, Season II devnode), the companies, CVE, hash and domain.
- **Examples:** the tasks and the treasury/PO scenarios are ours.
- **Published 2 Dec:** the plugin was imported into Tencent Cloud ADP (all seven
  tools, descriptions cut to ADP's 200-character limit), and a public
  [procurement agent](https://adp.tencentcloud.com/webim_exp/#/chat/QTjOCK) built on it (Multi-Agent mode, five tools) screened
  Siemens AG (PROCEED) and Rosoboronexport (DECLINE) and fact-checked the
  Munich claim inside ADP. A second public agent, [security triage](https://adp.tencentcloud.com/webim_exp/#/chat/sWwWES) (three
  tools), set P1 on an xz-backdoor alert (CVE-2024-3094, CVSS 10.0) and listed the
  file hash no miner could rate as a gap, for $0.05 of Telegraph answers. ADP ends a tool call between about 26 s and 45 s, so
  its key gives a miner at most 25 s; slow miners come back as "no answer" and
  the agent lists them under Gaps.
- **Earlier runs:** Hunyuan was reached through OpenRouter, not a Tencent Cloud
  account; those three agents ran in-process on the same tool code the HTTP route
  serves. The research and security agents were not rebuilt in ADP. The procurement agent ran once, before the fixes (its result did
  not depend on them). One run per agent after the fixes; not repeated.
