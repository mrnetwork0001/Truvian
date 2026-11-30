# Telegraph for NVIDIA NeMo Agent Toolkit

An installable integration that lets any agent built on
[NVIDIA NeMo Agent Toolkit](https://github.com/NVIDIA/NeMo-Agent-Toolkit)
(NAT, pip package `nvidia-nat`) buy independently ranked external intelligence
from Telegraph's miners: gas and fees, prices, lending yields, sanctions
screens, company registry records, news, weather and 130+ other intents, all
through one integration. Every answer comes back with the miner that gave it,
its rank, its cost, a payment receipt and a public signal record on the
Telegraph node.

NVIDIA use case #23 (NVIDIA Agent Ecosystem x Telegraph).

## How it works

```
NAT workflow (tool_calling_agent)
  LLM: NVIDIA-hosted Nemotron 3 Ultra (build.nvidia.com NIM, integrate.api.nvidia.com)
  function group "telegraph": NAT's built-in mcp_client, stdio
      -> truvian-telegraph MCP server (integrations/agents/mcp/server.ts)
           telegraph_intents   list intents / one intent's params and response fields
           telegraph_ask       buy one answer from Telegraph's ranked miners (spend-capped)
           telegraph_balance   escrow balance and session spend
           truvian_preflight   Truvian's signed go/no-go on a token (trade / listing)
           truvian_memo        fetch and verify a signed Truvian memo
```

No plugin code was needed: NAT 1.9's `mcp_client` function group connects to
the same MCP server that the OpenClaw / Hermes integration
([`../agents/`](../agents/README.md)) uses, and exposes its five tools to the
agent as `telegraph__telegraph_ask` and so on. One MCP server, one Telegraph API
key, every Telegraph intent.

| File | What it is |
| --- | --- |
| [`configs/telegraph_agent.yml`](configs/telegraph_agent.yml) | The workflow: Nemotron on NIM + Telegraph over MCP, with a system prompt that says "buy live facts, never guess them, report the proof" |
| [`configs/baseline_no_tools.yml`](configs/baseline_no_tools.yml) | The same model and agent type with no Telegraph tools (only NAT's clock), for with/without comparisons |
| [`run_task.py`](run_task.py) | Runs `nat run` and turns NAT's file trace into a run record: every tool call with its output, receipts, signal links, cost, latency and the final answer |
| [`runs/`](runs/) | The real run records from 30 Nov 2026 |

## Install

Needs Python 3.11 to 3.13 (`nvidia-nat` 1.9.0 does not support 3.14) and Node.js 20+.

```bash
git clone https://github.com/mrnetwork0001/Truvian && cd Truvian

# 1. The MCP server's dependencies
(cd integrations/agents/mcp && npm install)

# 2. NeMo Agent Toolkit with its MCP and LangChain plugins
uv venv --python 3.12 integrations/nemo/.venv
uv pip install --python integrations/nemo/.venv/bin/python "nvidia-nat[mcp,langchain]==1.9.0"
#   (or: python3.12 -m venv integrations/nemo/.venv && integrations/nemo/.venv/bin/pip install "nvidia-nat[mcp,langchain]==1.9.0")

# 3. Keys
export NVIDIA_API_KEY=...      # build.nvidia.com -> API key (NIM)
export TELEGRAPH_API_KEY=...   # anjoman.ai -> Dashboard -> API keys, escrow funded
export TELEGRAPH_MAX_USD=0.10  # optional spend cap per run (default 0.10, about 10 answers)
```

Check that NAT sees the Telegraph tools:

```bash
integrations/nemo/.venv/bin/nat run --config_file integrations/nemo/configs/telegraph_agent.yml \
  --input "Check our Telegraph escrow balance with telegraph_balance and report it. Do not buy anything."
```

## Run

From the repository root:

```bash
# any task, through NAT's own CLI
integrations/nemo/.venv/bin/nat run --config_file integrations/nemo/configs/telegraph_agent.yml \
  --input "What does a USDC transfer on Base cost right now, and what is ETH in USD?"

# the same, recorded to integrations/nemo/runs/<id>.json (reads keys from the repo's .env if not exported)
integrations/nemo/.venv/bin/python integrations/nemo/run_task.py --id my-task \
  --config integrations/nemo/configs/telegraph_agent.yml --input "..."

# the same task without Telegraph, for comparison
integrations/nemo/.venv/bin/python integrations/nemo/run_task.py --id my-task-baseline \
  --config integrations/nemo/configs/baseline_no_tools.yml --input "..."
```

`NIM_MODEL` switches the model (default `nvidia/nemotron-3-ultra-550b-a55b`;
`nvidia/nemotron-3.5-lightning-30b-a3b` also called tools correctly in our
check). To use it inside your own NAT workflow, copy the `telegraph` block under
`function_groups:` into your config and add `telegraph` to your agent's
`tool_names`.

## Real runs (30 Nov 2026, about 23:00 UTC)

Model `nvidia/nemotron-3-ultra-550b-a55b` on NVIDIA's hosted NIM endpoint,
temperature 0; NAT 1.9.0 `tool_calling_agent`; Telegraph Season II devnode,
paid in **test USDC** from Truvian's escrow. These are our own test runs, not
customers. The agent chose the intents and params itself (after looking them
up with `telegraph_intents`).

### A. Treasury / payments: settle a USDC payment on Base

[`runs/task-a-treasury.json`](runs/task-a-treasury.json), 81 s, 2 asks, $0.02

> We must pay a supplier 2,500 USDC on Base today. What does one USDC transfer
> on Base cost right now in gwei and in USD, and what is the ETH price in USD?
> Recommend: send now, or wait?

| Bought | Answer | Miner (rank) | Signal | Receipt |
| --- | --- | --- | --- | --- |
| `GAS_PRICE_GENERAL {chain: base}` | 0.00605212 gwei | Gas Publicnode Rpc (1) | [`0xcc13b22a…`](https://devnode.telegraphprotocol.com/engine/v1/signal/0xcc13b22affcbc69224527c33398bef43c586ebd5194e3e3562a2fdba9f7c08d6) | `0x88be908ea6b56da3c06aed38680d1ff462e7bc6cd24a5645f6a01359dab4ab38` |
| `CRYPTO_PRICE_USD {symbol: ETH}` | $1,659.35 | PREFLIGHT Infrastructure Signals (1) | [`0x1f91ce31…`](https://devnode.telegraphprotocol.com/engine/v1/signal/0x1f91ce31c88f34fbff470861ec4cd159020c01394f4c270739a5fc2ac0856769) | `0xdd315089caa3ac687073df21b8c01c747cdadc364c565b8fd98dce7d8e231f8f` |

Agent: about 65k gas x 0.00605 gwei, about **$0.00065** at $1,659.35; "send now".
Kraken's ETH/USD read a minute later was $1,656.01. The gas miner left
`transfer_fee_usd` unavailable, so the agent's fee is the L2 execution fee only;
on Base the L1 data fee is extra (still well under a cent).

### B. Counterparty / compliance: onboard a supplier

[`runs/task-b-counterparty.json`](runs/task-b-counterparty.json), 125 s, 2 asks, $0.02

> Procurement wants to onboard a new supplier, 'Garantex Europe OU', registered
> in Estonia, and pay it in USDC. Screen it against sanctions lists and look it
> up in the company registry. APPROVE, REVIEW or REJECT?

| Bought | Answer | Miner (rank) | Signal | Receipt |
| --- | --- | --- | --- | --- |
| `SANCTIONS_SCREENING_MATCH_GENERAL {name}` | `match_score: 1` (other fields unavailable) | Cachet Sanctions (1) | [`0xc3dab80d…`](https://devnode.telegraphprotocol.com/engine/v1/signal/0xc3dab80df20c6d2c62b6e05d00102aca763bee88e272f97d1ff37e6f10078155) | `0x807c15ce538373ba64498620099c3c6f881382fffa9bd9b49ee24a120ed7ee7c` |
| `CORPORATE_REGISTRY_LOOKUP_GENERAL {company, jurisdiction: Estonia}` | no record fields returned (legal name, registration id, status all missing or unavailable) | PREFLIGHT Infrastructure Signals | [`0x9c8512d4…`](https://devnode.telegraphprotocol.com/engine/v1/signal/0x9c8512d49f364418241a68c4f44b61fed1c13c45d03434dac6d78894c671fa6e) | `0x1310b6a6e880588f768879534106de16bba2346caa3eaeef169c55b01be87d08` |

Agent: **REJECT** (sanctions hit). What to note honestly: the sanctions miner
returned only a match score, so the agent's mention of "OFAC/EU/UN" lists came
from the model, not from the answer; and the registry miner returned no record,
which the agent read as "no active registration" when it only means the miner
had nothing. The decision is still right on the bought fact (Garantex is
sanctioned), but this run shows why the proof list matters: a reviewer can see
exactly what was bought and what was inferred.

### C. Research / treasury yield: park idle USDC on Aave?

[`runs/task-c-research.json`](runs/task-c-research.json), 117 s, 2 asks, $0.02

> Our treasury holds idle USDC; should we supply it to Aave v3 on Ethereum?
> Find the current USDC supply APY and the most recent news a risk officer
> should know.

| Bought | Answer | Miner (rank) | Signal | Receipt |
| --- | --- | --- | --- | --- |
| `CRYPTO_YIELD_RATE_GENERAL {project: aave-v3, symbol: USDC, chain: ethereum}` | 3.02% supply APY | TxLens (1) | [`0x619bc6ef…`](https://devnode.telegraphprotocol.com/engine/v1/signal/0x619bc6efd49fd707f7df52a2742b7e8cbc23828752f11907d556ed39af2f00eb) | `0xaa36a6fd82cff26eeb6b5e7ccc3291a6214629ba69d50f930867a2c203b6fbfa` |
| `NEWS_SEARCH_GENERAL {query}` | dated headlines: S&P Global deep-dive (13 Oct), Aave on OKX X Layer (26 Nov), AAVE token near a two-year low | Telegraph Sentinel Risk Intelligence | [`0x6d0cb791…`](https://devnode.telegraphprotocol.com/engine/v1/signal/0x6d0cb791014b8aac7743b3b003ebeb6bc70187cbb9f93fcdc21f43155bc8d5b4) | `0x1d8331a0d3987cf37f84949761ca34b4cd08c63fd8c6f3bc89d0f8596562fc63` |

Agent: a small, time-bounded allocation with an exit trigger. DefiLlama's
Aave v3 Ethereum USDC pool read 3.02% base APY at the same time. The headlines
were not independently checked.

### D. Operations / logistics (not crypto): crane loading at Rotterdam tomorrow

[`runs/task-d-logistics.json`](runs/task-d-logistics.json), 120 s, 2 asks, $0.02

> A container ship is scheduled for outdoor crane loading at the Port of
> Rotterdam tomorrow (1 December 2026). Get tomorrow's forecast (wind and
> precipitation especially); cranes stop above about 15 m/s sustained wind.
> GO, WATCH or RESCHEDULE?

| Bought | Answer | Miner (rank) | Signal | Receipt |
| --- | --- | --- | --- | --- |
| `STORM_ALERT_GENERAL {location, window_hours: 24}` | `risk_level: LOW`; gust, precipitation and score missing | NOAA Space Weather Scales (2) | [`0xea5014b1…`](https://devnode.telegraphprotocol.com/engine/v1/signal/0xea5014b18dc8da86679cf41c5fed24a54fa8f744364077cdd74bb80c08538789) | `0xeab253ac4df434a1aa7589203fbfc8229cea2d0e8df9b43978ab0ad37d5793cf` |
| `WEATHER_FORECAST_GENERAL {location, window_hours: 24}` | Rotterdam, next 24 h: overcast, 5.2-6.9 C, 86% chance of precipitation | PREFLIGHT Infrastructure Signals (1) | [`0xd0846748…`](https://devnode.telegraphprotocol.com/engine/v1/signal/0xd084674861cd259ac7c2d8a669ceeb79f940d40235446bc1607d229480663c6b) | `0x82bd82875ad0f6031a2b6a239bcb42079fd317f1207859dbb12e1a89c8d9d5fd` |

Agent: **WATCH**. Wet conditions are likely; go ahead only while live
anemometer readings stay under 15 m/s. What to note honestly: neither answer
carried a wind speed, so the agent had no bought wind figure. The storm answer
came from a miner named for *space* weather and returned only a level. The
agent did flag the missing gust field instead of inventing one, and chose WATCH
rather than GO for that reason.

## With and without Telegraph

Same model, same agent type (`tool_calling_agent`), same task text; the
baseline has only NAT's clock tool.

| Task | Without Telegraph | With Telegraph |
| --- | --- | --- |
| A. Treasury ([baseline](runs/task-a-treasury-baseline-no-tools.json)) | "I cannot fetch live Base gas prices or ETH/USD rates". Guessed 1-3 gwei and **ETH ~$3,500**, so a transfer at **$0.18-$0.53**. Its "proof" list cites "public docs" and "recent market range (no live feed)". | 0.00605 gwei and ETH **$1,659.35** bought from rank-1 miners, a transfer at about **$0.0007**, with two receipts and signal links. The guess was off by 2.1x on ETH and roughly 300x to 800x on the fee. |
| C. Research ([baseline](runs/task-c-research-baseline-no-tools.json)) | No APY and no news: it listed where a human could look (app.aave.com, DefiLlama, the governance forum) and wrote a "template - update with live data" with `[insert specific proposal]` blanks, ending "Assign a team member to pull live data". | **3.02%** APY (matches DefiLlama) and three dated headlines, a finished recommendation, two receipts. |

The pattern: without bought facts the same Nemotron agent either invents
stale numbers (A) or stops and hands the work back to a human (C). With one
Telegraph integration it completes the task, and every number it used can be
traced to a miner, a receipt and a public signal.

## Cost

| | |
| --- | --- |
| Telegraph | **$0.08** in test USDC for the four tasks (8 paid asks at $0.01); `telegraph_intents` and `telegraph_balance` are free |
| NVIDIA | Eight NAT runs reached the hosted NIM endpoint (the four tasks, two baselines, one smoke check, one empty `chat_completion` attempt) plus two one-off tool-calling checks by curl. Each agent turn is one model call. NAT 1.9's file trace did not record LLM events for these runs, so exact call and token counts are not reported |
| Latency | 81-125 s per task with Telegraph (each paid ask took 18-59 s on the devnode); 18-25 s without |

## Notes and limits

- **Testnet money.** Answers are real miner answers about real facts; the payments are test USDC on Telegraph's Season II devnode.
- **Spend cap.** `TELEGRAPH_MAX_USD` is enforced by the MCP server per NAT run (each `nat run` starts its own server process).
- **One ask at a time.** The system prompt asks the model to call one tool at a time; NAT will otherwise run parallel tool calls concurrently.
- **Why MCP and not a native NAT plugin.** NAT's `mcp_client` worked first time against the existing server over stdio, so there is no NAT-specific Telegraph code to maintain: the same server serves NAT, OpenClaw, Hermes and Claude. Gotcha found while building: NAT interpolates `${VAR}` before parsing YAML, so env values for the stdio server must be quoted (`"${TELEGRAPH_MAX_USD:-0.10}"`) or a number like 0.10 fails validation as a float.
- **NAT's `chat_completion` workflow** returned an empty answer with this model in our first baseline attempt, so the baseline uses `tool_calling_agent` with only the clock tool instead.
- **NVIDIA AI Blueprints.** Not wired in this run. Any Blueprint whose agent is a NAT workflow can add the `telegraph` function group the same way.
