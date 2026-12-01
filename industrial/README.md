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

<!-- RESULTS-26 -->

<!-- RESULTS-27 -->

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

<!-- SPEND -->

<!-- REAL -->
