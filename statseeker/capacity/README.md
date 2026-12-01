# Truvian x Statseeker #43: network capacity and capital allocation

Where does network investment deliver the most value? This use case runs on the same
**simulated** retail and pharmacy estate as #39-#44 ([`../README.md`](../README.md)), in
Statseeker API v2.1 shapes. It forecasts busy-hour utilisation with business-growth assumptions and
backtests the forecasts on held-out months. It investigates the bottlenecks, then chooses upgrades
under a capex budget and scores each plan against what the simulated estate does next. Real facts
bought through Telegraph (the USD/EUR rate and a router's vendor lifecycle) decide part of the plan.
This README shows where they changed it and where they did not.

> **SIMULATED:** the utilisation history and its future, the business plan, the upgrade options,
> prices, lead times, budget, the congestion cost model and the lifecycle policy are invented and
> labelled `SIMULATED` in every file. Real: the Statseeker API shapes (cited in `../README.md`),
> the Telegraph answers (paid, with receipts and signals), the ECB reference rate, Cisco's
> end-of-life notice for the ISR4331, and the Nemotron calls.

## Method ([`src/statseeker/capacity.ts`](../../src/statseeker/capacity.ts), [`src/scripts/capacity-plan.ts`](../../src/scripts/capacity-plan.ts))

- **History.** For each of the estate's 26 WAN, internet and optic links: 48 months of daily
  busy-hour demand, per-site growth, retail and pharmacy seasonality, weekday shape and noise,
  plus the steps from the business plan's initiatives. The first 24 months (Dec 2024 to Nov 2026)
  are "observed". They are written as Statseeker `cdt_port` rows with a `TxUtil` timeseries
  (`vals`, `avg`, `max`, `95th`), capped at 100 % as Statseeker would record them
  (`data/cdt_port_capacity.json`). The last 24 months are hidden truth, used only for scoring.
  Deviation: `vals` holds daily busy-hour peaks, not raw polls.
- **Business plan** (`data/business_plan.json`). Eight initiatives, each with the planned date and
  uplift and what really happened: one went live as planned, two slipped, one was cancelled, and
  one cuts traffic. A planner at month t sees only initiatives announced before t. A cancellation
  becomes known once its date passes without a go-live.
- **Forecasters.** Seasonal naive; linear trend (last 12 months); seasonal growth (year-on-year);
  driver-aware (seasonal growth on the history with the plan's past steps taken out, plus the
  plan's future steps: Truvian's); and Nemotron 3 Ultra reading the monthly table and the plan.
  Backtest: fitted on Dec 2024 to May 2026, scored on Jun to Nov 2026.
- **Options and costs** (`data/options.json`, SIMULATED). Per link: QoS, a circuit upgrade, a
  router refresh (Cisco's named replacement for the ISR4331, the C8200-1N-4T) plus a circuit
  upgrade, SD-WAN active-active over WAN2, and load-sharing at the data centre. Each has capex,
  a monthly charge, a capacity multiple and a lead time. Congestion cost: a month with busy-hour p95
  demand u > 85 % has 360 x min(1, ((u - 85)/30)^2) degraded hours, priced per link type (store 400,
  pharmacy 200, distribution centre 2,000, data centre 1,500 USD per hour). The optimiser picks one
  option per link to minimise capex + charges + expected congestion over 24 months, with capex
  within a 15,000 USD budget. It is an exact dynamic programme.
- **Realised cost.** Each plan is replayed against the simulated truth: what it spent, plus what
  congestion still cost. The report also flags the sites where SD-WAN or load-sharing uses up the
  backup path at the busy hour, and upgrades left on an unsupported router.
- **Telegraph facts, used by the plan only through these answers.**
  1. *FX.* The router can be bought from a US reseller (2,450 USD) or an EU distributor
     (2,190 + 75 EUR); the break-even is 0.9245 EUR per USD (quotes SIMULATED). `FX_NOW_EUR` gives the
     rate, and `CURRENCY_EXCHANGE_CONVERT` converts the EU quote. The two are cross-checked, and a
     quote given the wrong way round is detected and inverted.
  2. *Lifecycle.* A fact-check (`FACT_CHECK_GENERAL`) and a research ask (`RESEARCH_QUERY_GENERAL`)
     on when the ISR4331's software maintenance ended. The decision only needs "is it past end of
     software maintenance on 1 Dec 2026?", so the rule reads the dates the answers state. If every
     date given is in the past, the SIMULATED policy applies: no new capacity investment on such a
     router without a refresh.
  3. *References*, used only to score the answers and to realise the plans: the ECB rate via
     Frankfurter (<https://api.frankfurter.dev/v1/latest?base=USD&symbols=EUR>, fetched at run
     time) and Cisco's notice EOL14896
     (<https://www.cisco.com/c/en/us/products/collateral/routers/4000-series-integrated-services-routers-isr/select-isr4k-series-platform-eol.html>,
     read 1 Dec 2026). ISR4331/K9 end of sale 7 Nov 2023, **end of software maintenance releases
     31 Aug 2025**, last date of support 30 Nov 2028; replacement C8200-1N-4T.

## Results

Runs: `runs/2026-12-01T18-11-21-570Z/report.json` (the paid run: the 4 Telegraph asks, 0.04 USD)
and `runs/2026-12-01T20-23-50-890Z/report.json` (the final run). The final run replays that run's
paid answers through the final fact logic; the replay is recorded in `report.telegraphReplay`, and
nothing was bought twice. Both are signed. The deterministic engines give identical numbers in
every run. **Nemotron's figures come from the paid run.** In the final run both Nemotron calls
timed out on NVIDIA's hosted API. Its report records that (`backtest.nemotron.error`; every link
was filled with the last observed value), so its "nemotron" rows are a persistence fallback, not
the model. The paid run's planner was given the facts as the first fact logic read them: FX
inverted-as-given and no lifecycle policy.

**Forecast backtest (11 primary links, held out Jun to Nov 2026; breach = busy hour at or over 85 %)**

| Forecaster | MAPE | Bias (pts) | Breaches caught |
|---|---|---|---|
| Seasonal naive | 16.12 % | -9.02 | 0/2 |
| Linear trend | 12.07 % | -7.18 | 0/2 |
| Seasonal growth | 10.25 % | -2.94 | 1/2 (missed dist-2, robotic picking) |
| **Driver-aware (Truvian)** | **6.76 %** | +0.47 | **2/2** |
| Nemotron 3 Ultra (paid run) | 11.47 % | -2.27 | 1/2 (missed dist-2) |

Across all 26 links the order is the same: driver-aware 6.6 % against 9.0 % for seasonal growth.

**Decision backtest: plan made in June 2026, realised over the next 24 months (simulated truth)**

| Plan from | Realised cost (USD) | Regret against the oracle |
|---|---|---|
| Oracle (perfect foresight, true facts) | 54,156 | 0 |
| **Driver-aware** | **73,660** | 19,504 |
| Seasonal growth | 1,118,860 | 1,064,704 |
| Linear trend / seasonal naive | 1,452,740 | 1,398,584 |
| Nemotron 3 Ultra forecast (paid run) | 1,096,880 | 1,042,724 |

Missing the robotic-picking step at distribution centre 2 is what costs the other plans: that link
runs above 100 % from July 2026.

**The December 2026 plan (driver-aware forecast, budget 15,000 USD), realised over Dec 2026 to Nov 2028**

| Plan | Capex | Realised cost | Upgrades on an unsupported router | Sites without busy-hour backup |
|---|---|---|---|---|
| Without Telegraph (budget FX 0.95, no lifecycle facts) | 4,700 | 71,300 | 3 (ST-102, ST-103, ST-105) | 5 |
| FX from Telegraph only | 4,700 | 71,300 | 3 | 5 |
| Lifecycle from Telegraph only | 11,568 | 84,577 | 0 | 2 |
| **With Telegraph (FX and lifecycle)** | 11,700 | **84,536** | **0** | **2** |
| With Telegraph, but FX_NOW taken as given | 10,953 (planned) | 84,577 | 0 | 2 |
| Oracle (true future, true facts) | 10,900 | 83,736 | 0 | 2 |
| Nemotron 3 Ultra as planner (paid run, given no lifecycle facts: compare with the first row) | 5,000 | 99,600 | 4 | |

**Where Telegraph changed the plan, and where it did not**

- **Lifecycle: changed it.** Without the fact, the cheapest plan keeps three stores on ISR4331
  routers past end of software maintenance and adds SD-WAN on them. With it, ST-102 and ST-105 get
  a router refresh and ST-101 and ST-103 get QoS. That costs 13,236 USD more over 24 months; what
  it buys is no new investment on an unsupported router (3 before, 0 after), two stores on
  supported routers, and backup paths kept at three more sites. It is a
  policy cost, not a saving, and it lands within 800 USD of the oracle plan that knows the truth.
  How Telegraph got there matters. The fact-check said **"Unverified"** although its own reasoning
  gives 31 Aug 2025 (correct, per Cisco). The research answer gave **wrong dates** (31 Oct 2021
  for end of software maintenance and 31 Oct 2026 for last date of support; Cisco says 31 Aug 2025
  and 30 Nov 2028). Both put the end of software maintenance before 1 Dec 2026, so the decision
  stands, but no single answer was right in full.
- **FX: changed the supplier, by a little.** `FX_NOW_EUR` answered **1.0907**, which is USD per
  EUR, the inverse of the 0.91684 EUR per USD the intent asks for (ECB 1 Dec 2026: 0.91684). The
  conversion answer (2,265 EUR = 2,470.44 USD) matched the ECB exactly. The cross-check caught the
  inversion and used 0.91684, at which the US reseller is cheaper. Taken as given, the inverted
  rate prices the EU router at 2,077 USD instead of 2,471 and picks the wrong supplier for both
  routers: 41 USD more in the realised plan. The budget rate (0.95) would also have picked the EU
  distributor. The quotes are simulated and were set with the 1 Dec ECB rate already known, so the
  flip demonstrates the mechanism, not a finding.

**Bottlenecks found at December 2026 (driver-aware forecast)**

| Link | First over 85 % | Peak in horizon | Why |
|---|---|---|---|
| dist-2-rtr Gi0/0/0 | 2026-12 | 130 % | already saturated at the busy hour (Statseeker shows 100 %) |
| st-102-rtr Gi0/0/0 | 2026-12 | 108 % | over the threshold at the seasonal peak |
| st-105-rtr Gi0/0/0 | 2026-12 | 123 % | organic growth (21 % a year) |
| st-103-rtr Gi0/0/0 | 2027-11 | 93 % | planned initiative (video signage, Feb 2027) |
| dc-1-core-rtr et-0/0/0 | 2027-11 | 123 % | planned initiative (e-commerce migration) |
| dist-1-rtr Gi0/0/0 | 2027-12 | 91 % | organic growth |
| st-101-rtr Gi0/0/0 | 2028-11 | 88 % | organic growth |

**Cost:** Telegraph 4 asks, 4 answered, **0.04 USD** (FX_NOW_EUR, CURRENCY_EXCHANGE_CONVERT,
FACT_CHECK_GENERAL, RESEARCH_QUERY_GENERAL; receipts and signals in the paid run's
`report.telegraph`). Nemotron 3 Ultra: 2 calls in the paid run; 2 timed out in the final run.

## What is real / what is simulated

| Real | Simulated |
|---|---|
| Statseeker API v2.1 shapes (`cdt_port`, `TxUtil` formats; sources in `../README.md`) | the estate, all utilisation history and its future |
| Telegraph answers and their receipts and signals | the business plan and what became of it |
| ECB USD/EUR via Frankfurter, 1 Dec 2026: 0.91684 | the options, prices, lead times, budget, congestion cost |
| Cisco EOL14896 for ISR4331/K9 (dates above), read 1 Dec 2026 | the router quotes (US 2,450 USD; EU 2,190 + 75 EUR) and the budget FX rate 0.95 |
| Nemotron 3 Ultra calls (NVIDIA hosted API) | the lifecycle policy |

## Run

```bash
npx tsx src/scripts/test-capacity.ts                    # no network
CAPACITY_OFFLINE=1 npx tsx src/scripts/capacity-plan.ts # deterministic parts, no cost
DOTENV_CONFIG_PATH=/path/.env npx tsx src/scripts/capacity-plan.ts                     # buys 4 answers (cap CAPACITY_TELEGRAPH_BUDGET, default 0.10 USD)
CAPACITY_REPLAY=statseeker/capacity/runs/<paid run>/report.json npx tsx src/scripts/capacity-plan.ts   # re-use paid answers
```

## Limits

- The estate and its future are simulated, and the forecasters, the options and the scoring were
  written by the same people, so the tables compare methods on this data and measure no real network.
- The fact logic (cross-checking FX, reading the stated dates) was written after the paid answers
  came back, because the first version accepted the inverted rate and the "Unverified" verdict as
  they stood. Its tests use those answers.
- One run of each Nemotron call; its numbers vary between runs.
