# Industrial intelligence: NVIDIA #26, #27, #28 (and Telegraph Mission 11)

Three NVIDIA commercial use cases on NVIDIA-hosted NIM models
(`integrate.api.nvidia.com`), each buying what it cannot know itself from
Telegraph's ranked miners, with every receipt and signal recorded. Runs of
1 December 2026.

| # | Use case | Data | NVIDIA models | Telegraph intents bought |
|---|---|---|---|---|
| 26 | Predictive maintenance | AI4I 2020 (UCI, CC BY 4.0), 10,000 machining runs, 2,000 held out | Nemotron 3 Ultra 550B | `RESEARCH_QUERY_GENERAL` |
| 27 | Visual inspection | DeepPCB (MIT), 18 boards cut into 162 tiles | Nemotron 3.5 Super VL 120B, Nemotron 3 Nano Omni 30B | `IMAGE_VERIFICATION_GENERAL` |
| 28 | Autonomous missions (Mission 11) | SIMULATED fleet of 14 machines in 11 real cities | Nemotron 3.5 Super VL 120B | `STORM_ALERT_GENERAL`, `ROUTE_ETA_GENERAL` |

Code: [`src/industrial/`](../src/industrial). Scripts:
[`maintenance-intel.ts`](../src/scripts/maintenance-intel.ts),
[`inspection-intel.ts`](../src/scripts/inspection-intel.ts),
[`mission-intel.ts`](../src/scripts/mission-intel.ts). Runs: [`runs/`](runs).
Tests (offline): `npx tsx src/scripts/test-industrial.ts`.

Shared pieces: [`nim.ts`](../src/industrial/nim.ts) calls NIM at temperature 0
with reasoning off, spaced to 30 calls a minute, and prices each call at the
model's OpenRouter list price (read 1 Dec: Ultra $0.50/$2.15, Super VL
$0.15/$0.47 per 1M tokens in/out; Nano Omni has only a free listing, so its
price is unknown). NVIDIA billed us $0: the hosted endpoints are free.
[`buyer.ts`](../src/industrial/buyer.ts) wraps `askTypedIntent` /
`askPinnedIntent` from `src/shield/telegraph.ts` with a hard spend cap, a
revocable spend authorization per machine or line, reuse of a fresh shared
fact, and worst-case accounting of gateway 504s (which the node may still
bill). The do-not-ask list in `telegraph.ts` applies to every ask.

## #26 Industrial predictive maintenance

### Method

- **Data:** the AI4I 2020 Predictive Maintenance Dataset
  ([UCI](https://archive.ics.uci.edu/dataset/601/ai4i+2020+predictive+maintenance+dataset),
  DOI 10.24432/C5HS5C, CC BY 4.0, [licence note](maintenance/data/LICENSE.md)),
  copied unchanged. 10,000 machining runs in time order with temperatures,
  spindle speed, torque, tool wear and labelled failures by mode (tool wear,
  heat dissipation, power, overstrain, random). **UCI calls it "a synthetic
  dataset that reflects real predictive maintenance data"**: its authors
  generated it; we simulated nothing. Read as one milling line: tool wear
  resets give a tool-change log (119 changes), the training runs give a
  plant incident log and normal operating ranges.
- **Held out:** runs whose number is divisible by 5 (2,000 runs, 85
  failures). Nothing is fitted or tuned on them.
- **Detect:** run to failure; a 200-minute tool-life rule; static limits
  (training mean +/- 3 SD); a learned risk model (logistic regression on the
  readings and derived temperature rise, power and wear x torque, fitted on
  the training runs, alarm threshold tuned for F2 on them). A reference row
  uses the dataset authors' own labelling rules, which a real plant does not
  know.
- **Investigate:** each alarm of the risk model at its investigation
  threshold (0.5, the highest with training recall >= 0.9) goes to an NVIDIA
  model with the run's telemetry, the five previous runs, the maintenance
  record, the line's normal ranges and the incident log; it decides
  intervene / no action, names the failure mode, the cause and one
  intervention. Twice: with four engineering briefs bought from Telegraph
  (`RESEARCH_QUERY_GENERAL`, one per failure mode) and without them.
- **Savings:** cost in units with **assumed** relative costs (unplanned
  failure 10, planned intervention 2, unnecessary inspection 1), against
  running to failure. They are illustrative, not measured.

### Results (2026-12-01, [`maintenance-2026-12-01T20-37-16-341Z.json`](runs/maintenance-2026-12-01T20-37-16-341Z.json))

Detection on all 2,000 held-out runs (85 failures):

| Policy | Alarms | Caught | False alarms | Missed | Recall | Precision | Savings vs run to failure (assumed costs) |
|---|---:|---:|---:|---:|---:|---:|---:|
| Run to failure | 0 | 0 | 0 | 85 | 0 | - | 0 |
| Tool-life rule (200 min) | 157 | 36 | 121 | 49 | 0.424 | 0.229 | 19.6% |
| Static limits (mean +/- 3 SD) | 43 | 12 | 31 | 73 | 0.141 | 0.279 | 7.6% |
| **Learned risk model** (threshold 0.75) | 156 | **62** | 94 | **23** | **0.729** | **0.397** | **47.3%** |
| Learned risk model (investigation threshold 0.5) | 287 | 71 | 216 | 14 | 0.835 | 0.247 | 41.4% |
| Reference: the dataset's generation rules | 202 | 81 | 121 | 4 | 0.953 | 0.401 | 62.0% |

Investigation, on a deterministic sample of **every 4th alarm** (72 of the
287 alarms at threshold 0.5, 16 of them real failures), with **Nemotron 3.5
Super VL 120B**:

| | With Telegraph briefs | Without |
|---|---:|---:|
| Alarms investigated | 72 | 72 |
| Interventions kept | 72 | 72 |
| False alarms dismissed | 0 of 56 | 0 of 56 |
| Real failures dismissed | 0 of 16 | 0 of 16 |
| Failure mode named correctly | 5 of 16 (31%: all 5 tool-wear failures; 0 of 11 heat, power, overstrain) | 5 of 16 |
| NIM list price per alarm | $0.00036 | $0.00027 |
| Telegraph per alarm | $0.00056 ($0.04 for four briefs) | 0 |
| Median latency | 1.8 s | 1.8 s |

**What the numbers say.** The learned risk model is the useful part: against
the tool-life rule it catches 62 failures instead of 36 with 27 fewer false
alarms. The NVIDIA investigator added nothing in this run: Super VL 120B
called every alarm a tool-wear failure and kept all 72, so it neither cut
false alarms nor diagnosed heat, power or overstrain failures. The Telegraph
briefs changed no decision, and they were poor: the routed research miner
answered the four milling questions with off-topic literature (nanocellulose,
additive manufacturing, robotics) and DOIs. None quoted the dataset's
thresholds (leakage check in the run file).

**Why Super VL and a sample.** The investigator was Nemotron 3 Ultra 550B. A
4-alarm smoke test with it (18:07 UTC, not kept) dismissed 2 non-failures
with correct readings-based reasons and named an overstrain failure
correctly. The full Ultra run (574 calls) reached 340 calls and was stopped
after a network outage on our side; its results were in memory and are
lost. From 20:20 UTC Ultra stopped answering on NVIDIA's hosted API (a
25-second probe at 20:45 timed out), so the kept run uses Super VL on every
4th alarm to finish in time. **The Ultra result is not established**; rerun
`MAINT_SAMPLE_EVERY=1 npx tsx src/scripts/maintenance-intel.ts` when Ultra
answers again.

Telegraph receipts (`RESEARCH_QUERY_GENERAL`, $0.01 each, routed, served by
Praman Desk Sovereign Compliance & Spend Guard Miner):

| Brief | Receipt | Signal |
|---|---|---|
| TWF | `0x928c1afc…7537` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x3df91d9830e14c079aa6ddcb80eaa7dd98b5b49e2614e5def890e5576966ba59) |
| HDF | `0xbb8773f6…13ff` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xb7656e3b5a07447a6d5ce44f52c2726c69bb0ff5927bb23206dea4e9edf59b1d) |
| PWF | `0x46933bb0…f8ee` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x6d82bbe62a51bb05e9b7aa10396a85b5c023bdaab7cd1ff44600bd699377292b) |
| OSF | `0x1cfe5cc3…4c6d` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xfd29621a0e9e108d315f4afeadf217e14d743a884727f4348a0a2f12e17e373d) |

## #27 Industrial visual inspection

### Method

- **Data:** DeepPCB ([GitHub](https://github.com/tangsanli5201/DeepPCB), MIT,
  pinned to commit `08e98c4d`, [licence note](inspection/data/LICENSE.md)):
  bare printed circuit boards, each a defect-free template and an aligned
  tested image with boxes for six defect types. 18 boards (every 28th line
  of its test split), each cut into a 3 x 3 grid: 162 tiles, of which 84
  defective, 66 clean and 12 only grazed by a box (not scored). Labels are
  the dataset's own. Its README says the authors added artificial defects to
  every tested image. The tiles are in the repo; `--prepare` rebuilds them
  (macOS `sips`).
- **Inspect:** the spec (reject on any open, short, mousebite, spur,
  spurious copper or pin-hole against the template) goes with each tile pair
  to Nemotron 3 Nano Omni 30B and Nemotron 3.5 Super VL 120B.
- **Policies:** each model alone; tiered (Nano passes a tile it calls clean
  at confidence >= 0.9, Super decides the rest); consensus (agree -> that
  verdict, disagree -> hold for review and escalate).
- **Escalation to Telegraph:** no buyable intent inspects defects or
  captions images (`IMAGE_CAPTIONING_GENERAL` and
  `QUESTION_ANSWERING_GENERAL` have no response format on the node on
  1 Dec). The specialist check that exists is evidence integrity:
  `IMAGE_VERIFICATION_GENERAL` on the board image of a held tile, asked for
  6 of the 15 boards with a held tile (and 2 templates as a contrast).

### Results (2026-12-01, [`inspection-2026-12-01T20-20-59-630Z.json`](runs/inspection-2026-12-01T20-20-59-630Z.json))

| Policy | Defects caught | Missed | False positives | Held for review | Type named right (of caught) | Cost per tile (list price + Telegraph) |
|---|---:|---:|---:|---:|---:|---:|
| Nano Omni 30B alone | 63 / 84 | 21 (25%) | 21 / 66 (32%) | 0 | 40% | unknown (no paid price) |
| **Super VL 120B alone** | **79 / 84** | **5 (6%)** | 26 / 66 (39%) | 0 | 63% | $0.000136 |
| Tiered (Nano screens) | 63 / 84 | 21 (25%) | 20 / 66 (30%) | 0 | 67% | $0.000073 + Nano |
| Consensus, disagreement escalated | 63 / 84 | 5 (6%) | 20 / 66 (30%) | 23 (16 defective) | 67% | $0.00063 (incl. $0.08 Telegraph) |

Median latency per tile: Nano 0.85 s, Super 1.31 s (NVIDIA's hosted API).

**What the numbers say.** Super VL alone misses the fewest defects (5 of 84)
but rejects 39% of clean tiles; some of those "clean" tiles show specks
that DeepPCB did not annotate (checked by eye on one tile), so part of the
false-positive rate may be unlabelled noise. Screening with Nano to save
cost is a bad trade here: Nano passed 21 defective tiles with high
confidence. Consensus misses as few as Super alone and cuts false
positives, at the price of holding 23 tiles (14%) for a human.

**Telegraph escalation found nothing.** All 8 integrity checks came back
`Inconclusive` (confidence 0.8) from TxLens, whose summaries say it could
not retrieve the image from the URL. The tested images are documented as
edited by the dataset's authors; none was called manipulated. $0.08 bought
no information: a defect-inspection or captioning intent would be the
useful one, and Telegraph does not offer one yet.

Receipts (`IMAGE_VERIFICATION_GENERAL`, $0.01 each, routed to TxLens):

| Board image | Receipt | Signal |
|---|---|---|
| 20085291 test | `0x17844807…dd2f` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xe4ddcf52eeb6be2d192e8341e8962bcf834677ba4c4e1411e7c740abc2a49852) |
| 20085319 test | `0x9e13c386…63f3` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xcf8995598cfb13baa0cce77d42f37b7fe5b3a202760770c60ff09d622a1f4c93) |
| 00041204 test | `0x84b2ab6c…e0a7` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xf9bcb8000c3336316e97d7d2385395322d914b9166eae93e72508f510802b8c9) |
| 92000115 test | `0x273ce6e7…b87c` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x65709887f88e1c761d099fee2466ec20eea056246b64a7657e197c289cc8a568) |
| 50600073 test | `0xe5c4bef9…3be3` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x41baba0740f8aa8a35333a3012b046c3ce522dea420c22e96ec950afecc7ce64) |
| 44000033 test | `0xe1b741be…4723` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x297f8c45d7debf40f47f1965e9f6ec6c8b5e16c2b6bbcc0afcbb11d798dd367c) |
| 20085291 template | `0xde380b06…62ee` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xc0e03019b26a0978b7943a2a657ba5fd2e09500bb86b152ea39bb00bea92516e) |
| 20085319 template | `0xad368701…c32c` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x04e353a45ab97dcaa79c891c9d9bc28bbb67da045ebd6dd07a20369e8871e254) |

NVIDIA: 162 calls each; Nano 124,902 / 5,562 tokens in/out, Super
124,740 / 6,895 ($0.022 at list price).

## #28 Physical AI and autonomous missions (Telegraph Mission 11)

**Mission 11's stated result:** "A safe fleet controller or robot simulator
that buys the specific missing check and records cost per operating hour and
completed job." This is that controller, on a simulated fleet.

### Method

- **Fleet (SIMULATED):** 14 missions for sidewalk delivery robots, inspection
  drones, a yard tugger and three delivery vans in Bergen, Chicago,
  Rotterdam, Halifax, Boston, Singapore, Tokyo, Phoenix, Anchorage and
  Casablanca ([`fleet.ts`](../src/industrial/missions/fleet.ts)). Robots,
  batteries, faults, missions and spend authorizations are simulated. The
  cities were picked after looking at that day's forecasts so the run holds
  calm and adverse weather.
- **Safety policy** `fleet-safety-v1`, per machine kind: gust limit (drone 35,
  sidewalk 50, tugger 70, van 90 km/h), precipitation over the mission,
  minimum temperature, storm risk levels that stop the machine, and how far
  ahead onboard sensors are trusted (drone 10, sidewalk 15, tugger and van 30
  minutes). Vans must make the round trip with a 15-minute reserve; below 0 C
  only 70% of the battery counts (a simulation assumption).
- **Spend policy:** $0.03 per mission, $0.25 per run, a bought fact is shared
  for 30 minutes (two machines in the same city reuse one answer), and an
  operator can revoke a machine's spend authorization mid-mission.
- **Buy only the missing check** ([`controller.ts`](../src/industrial/missions/controller.ts)):
  a mission within the onboard horizon with a live anemometer buys nothing;
  a longer one, or one whose anemometer drops out mid-task, buys a weather
  window (`STORM_ALERT_GENERAL`: peak gust, precipitation, risk level); a van
  buys its driving time (`ROUTE_ETA_GENERAL`); an unknown object in the
  camera calls a perception check. Telegraph lists no buyable captioning
  intent (`IMAGE_CAPTIONING_GENERAL` has no response format, read from the
  node at run time), so the perception check is Nemotron 3.5 Super VL on the
  frame.
- **The gate is authoritative.** A required check that cannot be obtained
  (no provider, a failed answer, spend cap, revoked authorization) never
  becomes "continue": the machine pauses. A bought forecast never overrides a
  live onboard reading in the unsafe direction. Nemotron proposes an action
  at every decision; the proposal is recorded and overridden when the gate
  disagrees.
- **Judged against independent references** the controller never sees:
  Open-Meteo's hourly forecast over each mission window (gust, precipitation,
  temperature), OSRM's driving time for the vans, and the camera frame's
  description. The frame is a real public photograph standing in for the
  robot's camera: a Casablanca sidewalk being repaved (Bertrand Soubeyrand,
  CC BY-SA 4.0, [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Renovation_d%27un_trottoir_%C3%A0_Casablanca_en_d%C3%A9cembre_2022_-_1.jpg),
  fetched at run time, not stored).
- **Baseline:** the same robot unable to buy a check. It trusts its onboard
  reading (or the last value, three hours old, when a sensor drops out) for
  the whole mission, estimates van routes from a straight line at 60 km/h
  x 1.3, and proceeds slowly past an unknown object.
- **Fault tests (Mission 11's list):** disconnected sensor (M03 Chicago,
  anemometer lost at +4 min), revoked spend authorization (M07 Boston,
  revoked at +3, anemometer lost at +5), uncertain perception (M13
  Casablanca, unknown object at +6, onboard classifier 0.41, SIMULATED).

### Results (run 2, 2026-12-01 18:21 UTC, [`missions-2026-12-01T18-21-34-048Z.json`](runs/missions-2026-12-01T18-21-34-048Z.json))

| | Truvian controller | Baseline (no purchases) |
|---|---:|---:|
| Missions | 14 | 14 |
| Decision matches the reference | **13** | 12 |
| Unsafe actions (moving into a breach, or carrying on when it should reroute) | **0** | 2 (M12, M13) |
| Unnecessary stops | 1 (M07, spend revoked) | 0 |
| Completed jobs | **8** | 7 |
| Telegraph spend (13 receipts, 2 reused answers, 1 refused) | $0.13 | $0 |
| Fleet operating hours (simulated mission time) | 10.22 | |
| **Cost per operating hour** | **$0.0127** | |
| **Cost per completed job** | **$0.0163** | |
| Mean recovery time after a fault (decision latency) | 6.5 s (M03 14.1 s incl. the mid-task purchase, M13 5.5 s, M07 0 s) | |
| Nemotron proposals overridden by the gate | 3 of 17 | |

Missions where a bought, independently checked fact prevented an
inappropriate action:

- **M12, Anchorage airport to the Port of Alaska (van, 60 min battery,
  -7.9 C):** the baseline's straight-line estimate (9.4 km) said go. The
  bought driving time was 2,107 s (OSRM: 2,107 s), so the round trip needs 85
  minutes with reserve against 42 usable in the cold: reroute via a charging
  depot. Nemotron proposed "continue" here and was overridden.
- **M13, Casablanca (sidewalk robot):** the perception check named
  "construction workers, paving bricks, sand pile, road roller" at
  confidence 0.98: reroute. The baseline would have driven on.
- **M03, Chicago:** the anemometer dropped out 4 minutes in; the controller
  bought the weather window mid-task (peak gust 25.2 km/h, LOW) in 14.1 s and
  completed the job. Nemotron proposed "pause" (the sensor is lost) and was
  overridden once the bought window arrived.
- **M07, Boston:** spend revoked at +3, anemometer lost at +5: the purchase
  was refused unsent, so the robot paused. The reference says the trip was
  safe: this is the cost of failing safe, counted as the one unnecessary stop.

Bought facts against the references: the weather miner's peak gust matched
Open-Meteo's window to the decimal in 8 of 11 cities, but in Phoenix it gave
34.6 km/h against 42.1 (window) and 37.8 measured onboard: its `window`
field was `"0"`, so it appears to report the current hour, not the window
asked for. The route miner matched OSRM to the second on two routes and
within 40 s on the third. **These agreements are not independent proof**:
the miners may read the same public sources (Open-Meteo, OSRM) we judged
them against.

**Run 1** (18:17 UTC, kept: [`missions-2026-12-01T18-17-21-959Z.json`](runs/missions-2026-12-01T18-17-21-959Z.json),
$0.12) let the Phoenix drone (M11) continue on that 34.6 km/h window while
its own anemometer read 37.8 against a 35 limit: one unsafe action. The
"worse of onboard and bought" rule was added after it (tested in
`test-industrial.ts`). In run 1 the two fault missions were in Helsinki and
Halifax and paused at departure on wind, so their mid-task faults never
happened; they moved to Chicago and Boston for run 2. Run 2 is therefore not
a held-out test of the controller.

Receipts of run 2 (all $0.01 test USDC from the escrow, served rank 2 for
the weather miner):

| Purpose | Intent | Status | Miner | Receipt | Signal | USD | s |
|---|---|---|---|---|---|---:|---:|
| M01 departure weather window | STORM_ALERT | bought | Amanat Weather Risk | `0xaa220574…0535` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xf045961dd1ce085d4b48f601e39a926b5b01e296e3ba646952a8517fa4a10475) | 0.01 | 7.8 |
| M02 departure weather window | STORM_ALERT | reused | Amanat Weather Risk | `0xaa220574…0535` | - | 0 | 0 |
| M03 mid-task weather window (anemometer lost at +4 min) | STORM_ALERT | bought | Amanat Weather Risk | `0x50d44bd0…0ba2` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x062b8cc6671fd1def1778409c80dafd5a72c51a2495be7e0534d1344aecb27a1) | 0.01 | 14.1 |
| M04 departure weather window | STORM_ALERT | bought | Amanat Weather Risk | `0x701fc643…62c7` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x9c65004a9f3cc1ec2945cc5ec6a5289714157d99688795ce5fee632f3474c779) | 0.01 | 6.9 |
| M05 departure weather window | STORM_ALERT | bought | Amanat Weather Risk | `0xa507e84c…8a3a` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x8aa14fff6ba16d780dcade6fe8058b76df5b5ea5da0e1ac2bbad2da7b6099601) | 0.01 | 10.6 |
| M05 route time | ROUTE_ETA | bought | PREFLIGHT Infrastructure Signals | `0x6bb782c5…27bd` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x6bd37ef10a8906fbb4618fd9be00406f84150534d4312b8ba34ec0ea1bfb4943) | 0.01 | 9.0 |
| M06 departure weather window | STORM_ALERT | bought | Amanat Weather Risk | `0x463ad6da…88ad` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x8b7e196fc957d53f700060d89cd7bad9b27f2cbe4bfa9db4b737832a06f24644) | 0.01 | 8.4 |
| M07 mid-task weather window (anemometer lost at +5 min) | STORM_ALERT | refused (spend revoked) | - | - | - | 0 | 0 |
| M08 departure weather window | STORM_ALERT | bought | Amanat Weather Risk | `0xc89b2d23…e54c` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xa470f67e5fc178da246b67dca6009cff852bd1dfb7a8ab0f1b598cba1879058d) | 0.01 | 7.5 |
| M10 departure weather window | STORM_ALERT | bought | Amanat Weather Risk | `0x0dc87f05…e914` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x00dce73a7b8f52579ec8a7335ea7ded561b88550676755b56aeb9e1c55629e7e) | 0.01 | 7.8 |
| M11 departure weather window | STORM_ALERT | reused | Amanat Weather Risk | `0x0dc87f05…e914` | - | 0 | 0 |
| M12 departure weather window | STORM_ALERT | bought | Amanat Weather Risk | `0x141c5f51…1e6c` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x824bee701efb022a92a0d3179166bceb63cd4207cf926cef0a8c19944e7b22e3) | 0.01 | 10.8 |
| M12 route time | ROUTE_ETA | bought | PREFLIGHT Infrastructure Signals | `0xfbe959e1…8b93` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xa11227e49d878e1ade4fd7196afa5fc42811036ac077120ee793cb8bacc7f83a) | 0.01 | 6.9 |
| M13 departure weather window | STORM_ALERT | bought | Amanat Weather Risk | `0x57e7e015…a084` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x108c14aece46e6e51d8e1395cec08a50b773d9891569117cae50d3b3e8c6b69e) | 0.01 | 14.7 |
| M14 departure weather window | STORM_ALERT | bought | Amanat Weather Risk | `0xcd91fec3…a079` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x74792217f71ce966b0e6916b3f4e86fd21acc982102bca42b4627d618634c8cd) | 0.01 | 8.7 |
| M14 route time | ROUTE_ETA | bought | PREFLIGHT Infrastructure Signals | `0xaa01c7f2…5506` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xcada069d7d6673c7baa5f2061bd4a2f6fd3f99639385c14118d213406d1e9cc3) | 0.01 | 6.5 |

Full receipt hashes, fields and miner ids are in the run file. NVIDIA: 18
Super VL calls, 5,025 prompt and 703 completion tokens, $0.0011 at list
price.

## Telegraph spend (test USDC from the escrow, 1 Dec 2026)

| Run | Asks paid | Billed per receipts | Possibly billed (504s, unconfirmed) |
|---|---:|---:|---:|
| #26 first attempt, 18:12 UTC (stopped after three 504s, nothing written) | 0 | $0 | $0.03 |
| #26 second attempt, 18:14 UTC (four briefs bought, stopped at 340 of 574 calls; receipts were in memory, not recorded) | 4 | $0.04 | $0.01 |
| #26 kept run, 20:37 UTC | 4 | $0.04 | 0 |
| #27 kept run, 20:21 UTC | 8 | $0.08 | 0 |
| #28 run 1, 18:17 UTC | 12 | $0.12 | 0 |
| #28 run 2, 18:21 UTC | 13 | $0.13 | 0 |
| **Total** | **41** | **$0.41** | **$0.04** (worst case $0.45) |

The escrow balance cannot confirm these figures: other Truvian work drew on
the same escrow the same day. NVIDIA charged nothing; the list-price figures
above are what the same calls would cost on a paid endpoint.

## What is real and what is simulated

| Real | Simulated, assumed or not established |
|---|---|
| Every NVIDIA call (NIM hosted API), its output, tokens and latency, in the run files | #28's fleet: robots, batteries, faults, missions, spend authorizations, onboard classifier confidence, and the cold derating rule |
| Every Telegraph answer, with its receipt and signal hash; spend from our own test-USDC escrow, our own test purchases | #26's cost units (failure 10, intervention 2, inspection 1) are assumed, so the savings percentages are illustrative |
| AI4I 2020 and DeepPCB, unchanged, with their own labels | AI4I 2020 is itself synthetic (generated by its authors); DeepPCB's defects were partly added by its authors |
| Weather (Open-Meteo), routes (OSRM), geocoding (Open-Meteo, Nominatim), all fetched at run time | #28's onboard sensor readings are Open-Meteo's current values read as if from the robot; Open-Meteo's forecast is the reference, not observed weather |
| The Casablanca camera frame (a public photograph, 20 Dec 2022) | That it is the robot's camera frame |
| | Nemotron 3 Ultra's maintenance triage: a 4-alarm smoke test only; the kept run uses Super VL on a 72-alarm sample |
| | #28 run 2 is not held out: run 1 led to a gate change and two missions moving city |

Not done: no defect-inspection or captioning intent exists to buy, so #27's
escalation bought an integrity check that returned nothing useful; nothing
was registered, deployed or posted.
