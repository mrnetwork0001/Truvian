# Truvian x NVIDIA #24: GPU infrastructure and inference economics, with Telegraph Mission 12

Continuous intelligence for a GPU cloud: a week of GPU telemetry in **NVIDIA DCGM field names**
from a **simulated** fleet with injected incidents of known ground truth. Three engines are scored
against that truth: a conventional DCGM rules baseline, an NVIDIA-hosted model, and the same
model with one specialist answer bought through Telegraph. The same week drives an **hourly
compute allocation on real CAISO electricity prices** (Telegraph Season II **Mission 12**, Mining
& Power): every hour's inputs and decision are time-stamped, priced and reproducible.

> **SIMULATED:** the fleet (6 servers: 32 H100 SXM, 16 L40S), its workloads, all telemetry, the
> incidents, the change log, the software inventory and the operating-cost model are invented.
> Nothing here describes a real data centre. The real inputs are listed under "What is real".

## Method

**Fleet and telemetry** ([`src/gpu/fleet.ts`](../src/gpu/fleet.ts), [`telemetry.ts`](../src/gpu/telemetry.ts)).
The week runs from 24 Nov 2026 00:00 PST to 1 Dec 2026 00:00 PST, the CAISO operating days 24-30
Nov, with 15-minute samples. The fleet serves Llama 3.1 70B (h100-01, h100-02), runs a fine-tune
(h100-03) and a flex pool for batch evaluation (h100-04), and serves a retail chat model and
embeddings on L40S. Each GPU emits `DCGM_FI_DEV_GPU_UTIL`, `DCGM_FI_DEV_FB_USED`/`FB_FREE`,
`DCGM_FI_DEV_GPU_TEMP`, `DCGM_FI_DEV_POWER_USAGE`, `DCGM_FI_DEV_SM_CLOCK`, `DCGM_FI_DEV_XID_ERRORS`,
`DCGM_FI_DEV_PCIE_REPLAY_COUNTER`, `DCGM_FI_DEV_UNCORRECTABLE_REMAPPED_ROWS`,
`DCGM_FI_DEV_ROW_REMAP_FAILURE` and `DCGM_FI_PROF_GR_ENGINE_ACTIVE`, `_SM_ACTIVE`,
`_PIPE_TENSOR_ACTIVE`, `_DRAM_ACTIVE`, `_PCIE_RX_BYTES`, `_NVLINK_TX_BYTES`. Names and units are
taken from dcgm-exporter's `etc/default-counters.csv` at tag 4.4.1-4.6.0
(<https://github.com/NVIDIA/dcgm-exporter/blob/4.4.1-4.6.0/etc/default-counters.csv>, read 1 Dec 2026).
dcgm-exporter 4.10 renamed its metrics with unit suffixes (`DCGM_FI_DEV_GPU_UTIL_RATIO`...); we use
the DCGM field names. Scrapes are written in its Prometheus format. They carry the labels `gpu`
and `UUID` from its README, plus `Hostname` and `modelName`, which we added. Serving metrics
(tokens/s, p95 latency, KV cache use, queue) are **not DCGM**; they stand for the inference
server's own metrics.

**Incidents** ([`incidents.ts`](../src/gpu/incidents.ts)): 10 problems and 3 benign look-alikes,
each with a category, the right actions, actions that would do harm, severity, fix time and
GPU-hours lost per hour. The expected Xid actions follow NVIDIA's Xid catalog
(<https://docs.nvidia.com/deploy/xid-errors/analyzing-xid-catalog.html>, read 1 Dec 2026).

| Id | What | Right action |
|---|---|---|
| G01 | Xid 79, GPU fell off the bus; its tensor-parallel replica stopped | drain, RMA / contact support |
| G02 | Xid 48 double-bit ECC, then Xid 64 row-remap failure | drain, RMA / contact support |
| G03 | rack cooling fault, 8 GPUs throttle to 89 C | facility ticket, shift load |
| G04 | Black Friday surge on the chat model: KV cache full, queueing (framebuffer looks normal) | scale out |
| G05 | finished job's pods still hold 8 H100s (framebuffer used, util 0) | reclaim |
| G06 | fine-tune relaunched without mixed precision: util 97 %, tensor pipe 0.03 | enable mixed precision |
| G07 | embedding backfill starved by CPU tokenisation (util oscillates, PCIe low) | add CPU workers |
| G08 | Xid 74 NVLink error, step time up | drain, contact support |
| G09 | new image crash-loops a replica with Xid 13 on 4 GPUs (application bug) | roll back, **not** drain |
| G10 | PCIe replay counter climbing, no impact yet | schedule reseat |
| B1, B2, B3 | planned burn-in at 84 C; GPU cordoned for a driver upgrade; one Xid 43 (application fault, GPU healthy) | no action |

**Engines** ([`detect.ts`](../src/gpu/detect.ts)). *Rules*: any Xid -> drain and RMA; GPU not
reporting; temperature > 83 C for 30 min; allocated GPU idle 2 h; framebuffer > 95 %; service p95
over SLO -> scale out. *Nemotron*: a change screen picks 30 node-windows (6 h) worth a look; the
NVIDIA-hosted `nvidia/nemotron-3.5-super-vl-120b-a12b` (reasoning off, temperature 0) reads each
case file (hourly DCGM per GPU, serving metrics, change log, alerts) and returns category, GPUs,
action and severity. *Nemotron + Telegraph*: when the model names one specialist question, Truvian
buys an answer on Telegraph (`RESEARCH_QUERY_GENERAL`) and the model revises.

**Scoring and $ impact.** Each finding is assigned to the event that best explains it. An incident
is resolved at detection + fix time when the engine named a right action, else at the next daily
review (24 h, SIMULATED). Lost GPU-hours are priced at **real rental prices** (below); a latency
SLO breach costs 200 USD/h, an alert an engineer-hour (150 USD), a wrong drain 4 h of 8 GPUs (all
SIMULATED).

**Mission 12** ([`power.ts`](../src/gpu/power.ts)). Inputs per hour: the CAISO day-ahead LMP at
TH_NP15_GEN-APND (OASIS `PRC_LMP`, DAM, CSV; file stored with its sha256), the fleet's measured
inference power (SIMULATED DCGM), the flex pool's free GPUs and fine-tune efficiency under the
watch's incident resolution times, and any Telegraph answer for that hour (receipt, signal, cost).
Each Pacific day, the day's batch work (48 GPU-h of evaluation and 192 GPU-h of fine-tune) goes
into that day's cheapest hours, which are known a day ahead. An hour is curtailed when its price
exceeds the break-even, the price at which a batch GPU-hour costs more in power than it is worth
(2.69 USD, the cited H100 community rate). The recorded schedule (evaluation from 00:00, fine-tune
round the clock) is the baseline. Each hourly record holds the sha256 of its inputs and of the
previous record. `verifyChain` re-derives every decision from the stored inputs.

## Results (run `gpu/runs/2026-12-01T20-22-36-818Z/report.json`, signed; hourly chain in `hourly.json`)

| Engine | Detected | Missed | False alarms | Harmful actions | Category acc. | Action acc. | GPU-h lost | SLO-breach h | Cost (USD) |
|---|---|---|---|---|---|---|---|---|---|
| No monitoring (daily review only) | 0/10 | all | 0 | 0 | 0 | 0 | 885 | 85 | 20,426 |
| Rules (classic DCGM alerts) | 8/10 | G06, G10 | 2 (B1, B3) | 3 | 0.5 | 0.6 | 528.6 | 34.3 | 10,690 |
| Nemotron 3.5 Super 120B | **10/10** | none | 4 | 2 | **0.8** | 0.6 | **477.3** | 33.5 | 11,072 |
| Nemotron + Telegraph | 10/10 | none | 4 | 2 | 0.8 | 0.6 | 477.3 | 33.5 | 11,072 |

- **Nemotron found the two problems the rules cannot see.** These were the fine-tune running
  without mixed precision (G06: util 97 % but tensor pipe 0.03) and the climbing PCIe replay counter
  (G10). It also lost 51 fewer GPU-hours than the rules. Its action accuracy was no better (6 of
  10). It chose "rollback_deploy" for G06, which is not counted right: the truth requires
  re-enabling mixed precision, though rolling back the launcher config would restore it. It drained
  the G09 replica as the rules did, and it tried to scale out the CPU-starved embeddings (G07). It
  raised 4 false alarms (two on the flex pool's normal idle hours, the cordoned GPU, the Xid 43),
  so with engineer time its total cost was 382 USD above the rules.
- **Telegraph changed no diagnosis.** The model asked 8 specialist questions (what Xid 13, 43, 48,
  74 and 79 mean; PCIe replays; cooling). All 8 were answered (`RESEARCH_QUERY_GENERAL`, one miner,
  0.08 USD), but the answers were off-topic research summaries (one opens on the ATLAS detector,
  two on "In 2004, the U.S. Department...") or empty. The model kept every first answer. The Xid
  meanings it needed are in NVIDIA's catalog, cited above.
- **CVE check.** `CVE_LOOKUP_CVSS` for CVE-2024-0132 (NVIDIA Container Toolkit <= 1.16.1, on h100-03
  and h100-04) returned **9.0 CRITICAL**. That is NVIDIA's own CNA score; NVD's primary score is
  8.3 HIGH (read on NVD 1 Dec 2026). Under the simulated policy the Telegraph answer means "patch
  within 48 h"; NVD's score would mean "within 7 days". The rules baseline does nothing, since it
  does not read the inventory.

**Mission 12 (hourly allocation, 168 hours, real prices 35.70 to 64.80 USD/MWh, mean 47.28):**

| | Decided (Truvian) | Recorded schedule |
|---|---|---|
| Batch GPU-hours run | **1,737** | 1,552 |
| Batch work not finished (GPU-h) | 170 (days 1, 5, 6) | 274 (days 0, 1, 5, 6) |
| Mean price paid for batch (USD/MWh) | 47.38 | 47.10 |
| Fleet energy cost for the week (USD) | 241.73 (5.106 MWh) | 232.27 (4.916 MWh) |
| Hours curtailed | 0 (break-even 2,616 USD/MWh; no hour above it) | 0 |

On the three days both schedules finished the same work (26, 27 and 28 Nov), choosing the
cheapest day-ahead hours cut batch energy cost from 10.74 to 10.59, 10.87 to 10.79 and 11.20 to
10.99 USD: 0.7 to 1.9 %. Most of the gain came from allocation, not price: the allocator used idle
flex GPUs to run 185 GPU-hours the recorded schedule left undone, for 9.46 USD more energy. At the
2.69 USD batch value those hours are worth 498 USD. GPU power is cheap next to GPU time; at these
prices curtailing would never pay. The chain verifies (`chainVerifies: true`; head in the report).
Three hours were cross-checked on Telegraph (`GRID_POWER_PRICE_GENERAL`, 0.03 USD). All three came
back **0 USD/MWh** from the same miner, against OASIS prices of 35.70, 46.35 and 64.80, so they
were recorded as disagreeing and not used.

**Cost of the run:** Telegraph 12 asks, 12 answered, **0.12 USD** (receipts and signals in
`report.telegraph`); Nemotron 38 calls, 377,758 tokens, no failures.

## What is real / what is simulated

| Real (source, read 1 Dec 2026) | Simulated |
|---|---|
| CAISO OASIS day-ahead LMP, TH_NP15_GEN-APND, 24-30 Nov 2026 (`oasis.caiso.com/oasisapi`, file in `gpu/data/caiso/` with sha256) | the fleet, workloads, load curves, all DCGM values |
| GPU-hour prices: RunPod H100 SXM 4.39 and L40S 1.09 USD/h on Secure Cloud, and H100 SXM 2.69 on Community Cloud (<https://www.runpod.io/pricing>, page "Updated November 26, 2026"); Lambda HGX H100 4.59 USD/GPU-h (<https://lambda.com/pricing>) | the incidents, benign events, change log and inventory |
| GPU power: H100 SXM up to 700 W, L40S 350 W (<https://www.nvidia.com/en-us/data-center/h100/>, <https://www.nvidia.com/en-us/data-center/l40s/>) | serving metrics (not DCGM) |
| DCGM field names (dcgm-exporter 4.4.1-4.6.0 counters file); Xid meanings (NVIDIA Xid catalog) | the cost model: SLO 200 USD/h, engineer 150 USD/h, 24 h review, server overhead 35 %, PUE 1.3, batch board power 656 W, idle 70 W |
| CVE-2024-0132 scores (NVD API: 8.3 NVD, 9.0 NVIDIA CNA) | the patch policy |
| Telegraph answers (paid, receipts and signal hashes in the report) and the Nemotron calls | the work queue (48 + 192 GPU-h a day) |

## Run

```bash
npx tsx src/scripts/test-gpu.ts                         # no network
GPU_OFFLINE=1 npx tsx src/scripts/gpu-watch.ts          # rules + allocation; downloads CAISO, no model, no Telegraph
DOTENV_CONFIG_PATH=/path/.env npx tsx src/scripts/gpu-watch.ts   # NVIDIA_API_KEY, TELEGRAPH_API_KEY; SHIELD_MEMO_KEY signs
```

`report.json` is `{report, sha256, message, signature, signer}` (EIP-191 over
`"Truvian Shield memo sha256:<sha256>"`, as for the Statseeker runs).

## Limits

- One run; model answers vary between runs. The incidents were written alongside the scoring, so
  the results compare engines on this pack and measure no real fleet.
- Telemetry shows the week as if nothing was fixed. Findings about an incident after an engine
  resolved it are ignored in scoring.
- Mission 12 uses the day-ahead price for every hour; real settlement would also involve the
  real-time market.
