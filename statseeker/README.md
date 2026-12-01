# Truvian x Statseeker: enterprise network intelligence (use cases #39, #40, #41, #42, #44)

One data layer, five use cases. A **simulated** retail estate (stores, in-house pharmacies,
distribution centres, one data centre) emits telemetry in **Statseeker's documented REST API
shapes**; incident packs, a six-month history and carrier service-credit claims are built on it,
each with known ground truth; and competing engines are scored against that truth:

| Engine | What it is |
|---|---|
| **Rules** (conventional baseline) | Static thresholds (util > 90 %, RxErrorPercent > 1 %, loss > 5 %), change correlation (a change on an alarmed CI within 60 min), a topology service map, canned runbooks, a static priority by alarm count |
| **Nemotron** | NVIDIA Nemotron 3 Ultra (`nvidia/nemotron-3-ultra-550b-a55b`) on NVIDIA's hosted API (build.nvidia.com), reasoning off, temperature 0, reading the same case file |
| **Nemotron + Telegraph** | The same investigator, which names one checkable claim about a real public event; Truvian buys a fact-check of that claim from Telegraph's ranked miners (`FACT_CHECK_GENERAL`) and the investigator revises with it |

For #42 the providers are static thresholds, a linear forecast, a precursor model tuned on the
train months only, a Nemotron weekly digest, and each with an external warning confirmed through
Telegraph. For #44, claims are decided by **Truvian's own SLA and credit engine** (built here,
deterministic, reasons citing the records); an uptime report and Nemotron are the comparisons. The
only Telegraph answer #44 uses is one fact-check of a public event an exclusion turns on (was
Hurricane Milton a declared disaster?), recorded as supporting evidence; it changes no amount.

> **What is simulated and what is real.** The estate, every device and circuit, the telemetry,
> the business KPIs, the change log, the carriers ("Carrier A", "Carrier B"), their service
> agreements and the claims are **invented** and labelled `SIMULATED` in every file and record.
> Nothing here is, or describes, a real customer's network. What is real: the Statseeker API shapes
> (from its public docs, below), the public events six incidents are dated to, the Telegraph
> answers (paid, with receipts and signal hashes in the run record), and the Nemotron calls.

## Statseeker API shapes used (sources)

Read on 30 Nov 2026 (UTC) from Statseeker's public documentation:

- REST API guide (v2.1, Statseeker 26.3): <https://docs.statseeker.com/api/restful-api-latest/>:
  root `/api/v2.1/{resource}`, bearer-token auth via `/ss-auth`, the response envelope
  `{version, revision, info, data: {success, errmsg, time, objects: [{type, sequence, status: {success, errcode}, data_total, data}]}, links}`,
  timeseries fields returned as objects keyed by format (`"TxUtil": {"min": .., "avg": .., "95th": ..}`, `"ping_rtt": {"vals": [..], "avg": ..}`),
  the `event_record` fields (`id, time, event, eventid, state, stateid, delta, device, deviceid, entity, entityid, entityTypeName, entityTypeTitle, note`)
  with the documented events `IF-MIB.ifOperStatus` and `.ping_state`, and the `syslog` fields (`id, time, device, deviceid, entity, entityid, text, type`).
- Resource reference: <https://docs.statseeker.com/api/api-reference/>: `cdt_device` fields
  (`id, name, ipaddress, site, region, vendor, sysDescr, ping_state` with states up/down/..., `ping_rtt`, `ping_lost_percent`, ...).
- Resource reference, API v2.1 r15 (legacy page, Statseeker 5.6.1): <https://docs.statseeker.com/v5-6-1/api_r15>:
  `cdt_port` fields (`id, deviceid, name, ifName, ifAlias, ifDescr, ifSpeed, ifType, ifAdminStatus, ifOperStatus, RxUtil, TxUtil, InErrors, RxErrorPercent, ...`).
- Filters, formats, timefilters: <https://docs.statseeker.com/api/api-filters/> (formats `avg, min, max, vals, total, count, percentile/95th`; `{field}_timefilter=range=...`).

Deviations, on purpose: every envelope carries `"simulated": true`; telemetry is polled every
5 minutes (Statseeker defaults to 1 minute) to keep the files small; UPS, temperature and
application health are not modelled as Statseeker resources (their field lists were not
checked), so power appears as syslog lines and applications through a separate, simulated
**ops feed** (business KPIs per service and site), **synthetic probes** of third parties and a
**change log**, all marked "not Statseeker".

## Layout

```
src/statseeker/estate.ts       simulated estate, business-service map, impact rates, priority policy, seeded PRNG
src/statseeker/incidents.ts    12 incident packs with ground truth (#39 #40 #41)
src/statseeker/telemetry.ts    Statseeker-shaped generator (cdt_device, cdt_port, event_record, syslog) + case file
src/statseeker/diagnose.ts     rules baseline, investigator prompts and parsing, scoring
src/statseeker/predict.ts      #42 history, failures, providers, time-separated evaluation
src/statseeker/contracts.ts    #44 agreements, claims, availability, contract engine, uptime baseline
src/statseeker/nim.ts          NVIDIA hosted API client (the only network code under src/statseeker)
src/scripts/statseeker-run.ts      the paid run: writes statseeker/data/ and statseeker/runs/<time>/report.json (signed)
src/scripts/statseeker-offline.ts  the deterministic engines alone, no network
src/scripts/test-statseeker.ts     no-network tests
src/scripts/statseeker-probe.ts    two probe asks used to pick Telegraph intents
statseeker/data/INC-xx/        the simulated Statseeker API responses and the case file for each incident
statseeker/runs/               signed run records
```

## How to run

```bash
npx tsx src/scripts/test-statseeker.ts        # no network
npx tsx src/scripts/statseeker-offline.ts     # rules, forecasts, contract engine: no network, no cost
npx tsx src/scripts/statseeker-run.ts         # paid: NVIDIA_API_KEY, TELEGRAPH_API_KEY; SHIELD_MEMO_KEY signs
STATSEEKER_ONLY=claims npx tsx src/scripts/statseeker-run.ts   # or incidents | predict
```

The run record is `report.json`: `{report, sha256, message, signature, signer}`, where
`sha256` is over the canonical JSON of `report` and `signature` is EIP-191 over
`"Truvian Shield memo sha256:<sha256>"` (verify with `POST /api/memo/verify` or any EIP-191 library).

## The use cases, as built

**#43 Network Capacity & Capital Allocation** is built on the same simulated estate: see [`capacity/README.md`](capacity/README.md).


**#39 Retail.** Nine incidents hit payments, store inventory, store connectivity and fulfilment.
Every engine names the root cause, the affected business capabilities and sites, the severity, a
recovery priority under one written policy (`PRIORITY_POLICY` in `estate.ts`), and a recovery
plan. Financial impact is computed the same way for every engine from the capabilities, sites and
severity it names (simulated revenue at risk per site-hour: payments 9,000 USD, fulfilment 25,000
USD, prescription processing 2,500 USD...; a degradation counts 30 %), so naming the wrong services
gives the wrong impact.

**#40 Pharmacy.** Four incidents hit pharmacy application availability, prescription processing
and pharmacy inventory connectivity (plus the all-sites endpoint crash and the Tampa power loss,
which also take pharmacies down). One is a redundant WAN2 failure with no business impact, to test
over-prioritisation. The "uncertain findings" step is the investigator's own: it names one claim
about an outside event and buys a fact-check of it on Telegraph before deciding.

**#41 Competitive root cause.** All twelve incidents, Statseeker-shaped telemetry (devices,
interfaces, ping, event records, syslog), the topology and service map, the change log and, through
Telegraph, outside evidence. Providers are measured on accuracy (root cause, root entity),
completeness (entity, services, sites, recovery), time per investigation and the quality of the
recommended response (required actions present, harmful actions absent).

**#42 Predictive reliability.** A six-month hourly history (1 Jun to 29 Nov 2024) with ten failures,
seven with precursors in the telemetry and three without. Providers are tuned on June to August
only and scored on September to November: useful warning (1 hour to 14 days ahead), missed
failures, false alarms; against static thresholds and a linear forecast.

**#44 Service assurance and contract.** Two simulated carrier schedules (availability target,
credit bands, time-to-restore credit, cap, exclusions, filing deadline) and nine claims (2 valid,
2 partly valid, 5 invalid) whose evidence is in Statseeker `event_record` and `syslog` shapes.
Truvian's own SLA and credit engine (`adjudicate` in `contracts.ts`) computes each circuit's
availability from the event records, applies the exclusions (notified maintenance, customer
equipment or power, filing deadline) and the credit schedule with its time-to-restore credit and
cap, and writes its reasons citing the records. No Telegraph miner decides a claim; Truvian builds
this part itself. The comparisons are an uptime report (every down minute counts) and Nemotron
reading the agreement and the records.

**Real events the incidents are dated to:** CrowdStrike channel file 291 (19 Jul 2024, INC-07),
Change Healthcare cyberattack (21 Feb 2024, INC-08), Hurricane Milton (9-10 Oct 2024, INC-05),
the Square card-payment outage (7 Sep 2023, INC-06), the AWS us-east-1 outage (20 Oct 2025,
INC-09), and the Cloudflare outage of 18 Nov 2025 as a confounder that is *not* the cause of INC-02
(an internal firewall change at 09:05 UTC, before Cloudflare's outage began). The telemetry around
them is invented.

## Results

One full run, signed: `statseeker/runs/2026-11-30T23-52-16-993Z/report.json` (version
`truvian-statseeker/2`). Nemotron's answers vary between runs even at temperature 0; the tables are
this run only.

#### #39 / #40 / #41: incident investigation (12 incidents, run 2026-11-30T23:52:16.993Z)

**All 12 incidents (#41 competitive root cause)** (n = 12)

| Engine | Root cause | Root entity | Completeness | Services F1 | Priority | Impact within 25% | Recovery actions | Harmful actions | Time per investigation |
|---|---|---|---|---|---|---|---|---|---|
| Rules (baseline) | 83.3% | 91.7% | 0.78 | 0.732 | 58.3% | 58.3% | 0.542 | 0 | 0.0 s |
| Nemotron | 91.7% | 83.3% | 0.913 | 0.983 | 75% | 100% | 0.833 | 0 | 11.7 s |
| Nemotron + Telegraph | 91.7% | 83.3% | 0.913 | 0.983 | 75% | 100% | 0.833 | 0 | 56.7 s |

**Retail incidents (#39)** (n = 9)

| Engine | Root cause | Root entity | Completeness | Services F1 | Priority | Impact within 25% | Recovery actions | Harmful actions |
|---|---|---|---|---|---|---|---|---|
| Rules (baseline) | 77.8% | 88.9% | 0.776 | 0.754 | 55.6% | 66.7% | 0.5 | 0 |
| Nemotron | 88.9% | 88.9% | 0.925 | 0.978 | 77.8% | 100% | 0.833 | 0 |
| Nemotron + Telegraph | 88.9% | 88.9% | 0.925 | 0.978 | 77.8% | 100% | 0.833 | 0 |

**Pharmacy incidents (#40)** (n = 4)

| Engine | Root cause | Root entity | Completeness | Services F1 | Priority | Impact within 25% | Recovery actions | Harmful actions |
|---|---|---|---|---|---|---|---|---|
| Rules (baseline) | 100% | 100% | 0.781 | 0.75 | 75% | 50% | 0.5 | 0 |
| Nemotron | 100% | 50% | 0.813 | 1 | 75% | 100% | 0.75 | 0 |
| Nemotron + Telegraph | 100% | 50% | 0.813 | 1 | 75% | 100% | 0.75 | 0 |

**Incidents tied to a real public event** (n = 6)

| Engine | Root cause | Root entity | Completeness | Services F1 | Priority | Impact within 25% | Recovery actions | Harmful actions |
|---|---|---|---|---|---|---|---|---|
| Rules (baseline) | 83.3% | 83.3% | 0.748 | 0.881 | 83.3% | 83.3% | 0.333 | 0 |
| Nemotron | 100% | 83.3% | 0.896 | 1 | 100% | 100% | 0.75 | 0 |
| Nemotron + Telegraph | 100% | 83.3% | 0.896 | 1 | 100% | 100% | 0.75 | 0 |

**Per incident** (truth / rules / Nemotron / Nemotron + Telegraph; root cause and priority)

| Incident | Truth | Rules | Nemotron | Nemotron + Telegraph | Claim Nemotron asked Telegraph to check | Telegraph verdict |
|---|---|---|---|---|---|---|
| INC-01 ST-103 Columbus: tills slow, stock sync failing | isp_outage P3 | isp_outage P2 | failing_optic P2 | failing_optic P2 | No Carrier A fibre outage was reported in the Columbus, OH area on 2025-09-03 per public FCC outage maps or Carrier A status page. | Unverified |
| INC-02 All stores: handheld stock sync failing | config_change P2 | config_change P1 | config_change P2 | config_change P2 | none asked |  |
| INC-03 DIST-1 Reno: WMS intermittently unreachable, picking stalled | failing_optic P1 | failing_optic P2 | failing_optic P1 | failing_optic P1 | none asked |  |
| INC-04 ST-105 Fresno: card payments timing out at opening | saturated_link P3 | saturated_link P3 | saturated_link P2 | saturated_link P2 | none asked |  |
| INC-05 Tampa: store and pharmacy offline overnight | power_environment P1 | power_environment P1 | power_environment P1 | power_environment P1 | A widespread power outage was reported in the Tampa, FL area on 2024-10-10 due to severe thunderstorms and wind gusts exceeding 60 mph, with over 120,000 customers affected per TECO Energy outage maps and National Weather Service storm reports. | Unverified |
| INC-06 All stores: card payments declining | upstream_payment_processor P1 | upstream_payment_processor P1 | upstream_payment_processor P1 | upstream_payment_processor P1 | On 2023-09-07, the major US card processor Worldpay (FIS) reported a multi-hour API/DNS outage affecting retail authorisations nationwide, beginning approximately 14:30 ET. | Unverified |
| INC-07 All stores: tills blue-screening | upstream_software_update P1 | unknown P1 | upstream_software_update P1 | upstream_software_update P1 | On 2024-07-19, CrowdStrike released a faulty Rapid Response Content update (Channel File 291) for the Falcon sensor on Windows, causing widespread BSOD boot loops globally across multiple industries including retail, healthcare, and aviation. | Mostly True |
| INC-08 All pharmacies: claims rejected or hanging | upstream_clearinghouse P1 | upstream_clearinghouse P1 | upstream_clearinghouse P1 | upstream_clearinghouse P1 | On 2024-02-21, Change Healthcare (a major US pharmacy claims clearinghouse) suffered a ransomware attack that disrupted claims processing nationwide for weeks, beginning on February 21st. | Unverified |
| INC-09 Both distribution centres: no new orders reaching the WMS | upstream_cloud P1 | upstream_cloud P1 | upstream_cloud P1 | upstream_cloud P1 | On 2025-10-20, the major public cloud provider (AWS us-east-1 / Azure East US / GCP us-east4) reported a regional control-plane and DNS outage lasting approximately 6 hours starting ~07:00 UTC, causing widespread 5xx errors and DNS resolution failure | Unverified |
| INC-10 RX-202 Albany: pharmacy app slow, wholesaler orders failing | config_change P3 | config_change P3 | config_change P1 | config_change P1 | none asked |  |
| INC-11 RX-203 Atlanta: WAN2 down alarm | isp_outage P4 | isp_outage P2 | isp_outage P4 | isp_outage P4 | No widespread Carrier B broadband outage was reported in the Atlanta, GA metro area on 2025-07-08. | Unverified |
| INC-12 ST-102 Dallas: WAN1 utilisation alarm on Black Friday | expected_load P4 | saturated_link P3 | expected_load P4 | expected_load P4 | Adobe Analytics reported U.S. online Black Friday 2025 sales hit a record $10.8 B (+10.2% YoY), confirming elevated retail traffic on 2025-11-28 that would naturally increase store WAN utilisation. | Unverified |

#### #42: predictive reliability (test window 2024-09-01 to 2024-11-29, 6 failures; useful warning 1 h to 14 days ahead)

| Provider | Failures warned | Missed | False alarms | Median warning | Warning per failure (h) |
|---|---|---|---|---|---|
| static threshold | 3/6 | F-05, F-06, F-07 | 42 | 48.7 h | F-08: 48.7, F-09: 28, F-10: 174 |
| linear forecast (72 h trend) | 3/6 | F-05, F-06, F-07 | 1 | 34.7 h | F-08: 34.7, F-09: 19, F-10: 43 |
| precursor model (tuned on Jun-Aug: k=2, m=6) | 4/6 | F-05, F-07 | 0 | 56 h | F-06: 49, F-08: 98.7, F-09: 56, F-10: 284 |
| Nemotron weekly digest (nvidia/nemotron-3-ultra-550b-a55b) | 2/6 | F-05, F-06, F-07, F-09 | 7 | 64.7 h | F-08: 64.7, F-10: 88 |
| precursor model + Telegraph external warning | 4/6 | F-05, F-07 | 0 | 56 h | F-06: 49, F-08: 98.7, F-09: 56, F-10: 284 |
| Nemotron weekly + Telegraph external warning | 2/6 | F-05, F-06, F-07, F-09 | 7 | 64.7 h | F-08: 64.7, F-10: 88 |

Telegraph external precursor: claim "By 8 October 2024 the US National Hurricane Center had issued a hurricane warning for the Tampa Bay area of Florida ahead of Hurricane Milton." -> verdict **Unverified** (not confirmed, so no alarm was raised).

#### #44: service-credit claims (9 claims, run 2026-11-30T23:52:16.993Z)

| Engine | Outcome accuracy | Credit exact | Total credit (USD) |
|---|---|---|---|
| Ground truth | | | 711 (claimed 2851) |
| Truvian SLA and credit engine (deterministic) | 100% | 100% | 711 |
| Uptime report (baseline) | 44.4% | 44.4% | 1691 |
| Nemotron | 66.7% | 66.7% | 673 |

| Claim | Truth | Truvian engine | Uptime report | Nemotron | Telegraph evidence |
|---|---|---|---|---|---|
| CLM-1 CA-ST-103-01 2025-09 (claimed 420) | valid 420 | valid 420 | partly_valid 300 | valid 420 | none |
| CLM-2 CA-ST-105-01 2025-08 (claimed 120) | invalid 0 | invalid 0 | invalid 0 | invalid 0 | none |
| CLM-3 CA-DIST-1-01 2025-10 (claimed 350) | partly_valid 175 | partly_valid 175 | valid 350 | partly_valid 175 | none |
| CLM-4 CA-DC-1-01 2025-11 (claimed 600) | invalid 0 | invalid 0 | invalid 0 | invalid 0 | none |
| CLM-5 CB-ST-102-01 2025-05 (claimed 25) | invalid 0 | invalid 0 | valid 25 | invalid 0 | none |
| CLM-6 CA-ST-101-01 2024-10 (claimed 600) | invalid 0 | invalid 0 | valid 600 | invalid 0 | fact-check: Unverified |
| CLM-7 CB-RX-203-01 2025-07 (claimed 36) | valid 36 | valid 36 | valid 36 | partly_valid 18 | none |
| CLM-8 CA-RX-202-01 2025-06 (claimed 400) | partly_valid 80 | partly_valid 80 | partly_valid 80 | invalid 0 | none |
| CLM-9 CA-ST-104-01 2025-06 (claimed 300) | invalid 0 | invalid 0 | valid 300 | partly_valid 60 | none |

#### Telegraph asks and cost

| Run | Purpose | Intent | Answered | Miner | Cost | Receipt | Signal |
|---|---|---|---|---|---|---|---|
| 2026-11-30T23:52 | INC-01 | FACT_CHECK_GENERAL | yes | TelegraphIntent | 0.01 | `0xb5a940d727…` | [0xda95450d…](https://devnode.telegraphprotocol.com/engine/v1/signal/0xda95450d35a23cca90fd2662f06668b425db9c537e10074756e485fae29e1f8e) |
| 2026-11-30T23:52 | INC-05 | FACT_CHECK_GENERAL | yes | TelegraphIntent | 0.01 | `0x28c7484317…` | [0x38666bfa…](https://devnode.telegraphprotocol.com/engine/v1/signal/0x38666bfad6cd4f39fa6ffa45824bf25e40abc640f0230e808ef4cf309b91a8b6) |
| 2026-11-30T23:52 | INC-06 | FACT_CHECK_GENERAL | yes | TelegraphIntent | 0.01 | `0x3d0c3c91f9…` | [0xd3da50b3…](https://devnode.telegraphprotocol.com/engine/v1/signal/0xd3da50b3364dc2bb89481d2ce2436b3656b7ca570b73b67075812fcb557c3099) |
| 2026-11-30T23:52 | INC-07 | FACT_CHECK_GENERAL | yes | TelegraphIntent | 0.01 | `0x394d4985be…` | [0x29aeb800…](https://devnode.telegraphprotocol.com/engine/v1/signal/0x29aeb800857e8f3f26c748aba65e7258c7f23818ed87bce67705f60e5f69d621) |
| 2026-11-30T23:52 | INC-08 | FACT_CHECK_GENERAL | yes | TelegraphIntent | 0.01 | `0x034c761642…` | [0x22b34bb1…](https://devnode.telegraphprotocol.com/engine/v1/signal/0x22b34bb143c046060b38dd162e1590913953af9b89d52de93e15549c68c3f6d3) |
| 2026-11-30T23:52 | INC-09 | FACT_CHECK_GENERAL | yes | TelegraphIntent | 0.01 | `0x16671f5277…` | [0x78f19377…](https://devnode.telegraphprotocol.com/engine/v1/signal/0x78f193775d1c93559498aef6beb7e98ad0a0b0f85dada4f926fb5ef98b562aad) |
| 2026-11-30T23:52 | INC-11 | FACT_CHECK_GENERAL | yes | TelegraphIntent | 0.01 | `0xa627e1e122…` | [0x3f42d025…](https://devnode.telegraphprotocol.com/engine/v1/signal/0x3f42d0251c58b15e7d8f973e5b6f6b705c1f244f945afc9b52176a8bbbd521a5) |
| 2026-11-30T23:52 | INC-12 | FACT_CHECK_GENERAL | yes | TelegraphIntent | 0.01 | `0x9c87472dd6…` | [0x84282f87…](https://devnode.telegraphprotocol.com/engine/v1/signal/0x84282f8711eecf868b7b7e9cc5afb6b159f41848e1e99625ce5f1c4987df8764) |
| 2026-11-30T23:52 | #42 hurricane warning | FACT_CHECK_GENERAL | yes | TelegraphIntent | 0.01 | `0xa06542d428…` | [0x65c053e1…](https://devnode.telegraphprotocol.com/engine/v1/signal/0x65c053e1151b889554a4ca4733fa4196cc93647f430baa38b15f3616a25fbde5) |
| 2026-11-30T23:52 | CLM-6 force-majeure exclusion | FACT_CHECK_GENERAL | yes | TelegraphIntent | 0.01 | `0xc3d3ac8e18…` | [0x5e742ddf…](https://devnode.telegraphprotocol.com/engine/v1/signal/0x5e742ddf4acb915b9082294c48eef8164c0df7c03973ffa02d0611460ae1fe47) |

- Run 2026-11-30T23:52:16.993Z (all): Telegraph 10 asks, 10 answered, 0.1 USD billed per receipts; Nemotron 42 calls, 96007 tokens, 0 failures, 322 s of model time.

## What the results say

- **Incidents (#39, #40, #41).** Nemotron beat the rules baseline on root cause (11/12 against
  10/12), completeness (0.91 against 0.78), services affected (F1 0.98 against 0.73), priority
  (9/12 against 7/12), impact (12/12 within 25 % against 7/12) and recovery actions (0.83 against
  0.54), at about 12 s per investigation. The rules engine had no explanation for the
  endpoint-update crash (INC-07) and called the Black Friday peak a saturated link (INC-12).
  Nemotron misread a carrier fibre outage as a failing optic (INC-01) and over-prioritised two
  degraded single sites (INC-04 as P2, INC-10 as P1).
- **Telegraph evidence did not change one incident decision.** Nemotron asked for eight
  fact-checks (none for the INC-02 confounder, where it judged the evidence internal) and all eight
  were answered (`FACT_CHECK_GENERAL`, miner "TelegraphIntent"). Only CrowdStrike came back
  "Mostly True"; the other seven were "Unverified", including two real events (Change Healthcare,
  the AWS us-east-1 outage) whose sources the miner's passages did not cover. Two of Nemotron's
  claims were wrong and were not confirmed: it blamed "TECO thunderstorms" for the Tampa outage
  (it was Hurricane Milton) and named Worldpay for the 7 Sep 2023 card outage (it was Square).
  "Unverified" means the miner did not catch those errors, it only declined to confirm them.
  Asking added about 45 s per investigation.
- **#42.** The precursor model, tuned on the train months only, warned of 4 of 6 test failures with
  no false alarms (median 56 h ahead); static thresholds warned of 3 with 42 false alarms; the
  linear forecast of 3 with 1; Nemotron reading weekly digests of 2 with 7 false alarms. The fibre
  cut (F-05) is unpredictable for all. The hurricane (F-07) has no telemetry precursor; the
  Telegraph fact-check of the public NHC hurricane warning came back "Unverified", so no external
  alarm was raised and the "+ Telegraph" rows equal the base rows.
- **#44.** Truvian's SLA and credit engine matched every outcome and every credit (711 USD owed of
  2,851 USD claimed). The uptime report would have paid 1,691 USD: it ignores the notified
  maintenance, the customer-caused outages and the filing deadline. Nemotron got 6 of 9 (673 USD),
  under-paying a valid claim (CLM-7) and a partly valid one (CLM-8) and part-paying an invalid one
  (CLM-9, fixed by the customer's own optic). The one Telegraph answer in #44, a fact-check that
  Hurricane Milton was a presidentially declared disaster (CLM-6's force-majeure exclusion), came
  back "Unverified"; the engine's ruling rests on the records (the customer router was unpowered
  for the whole outage) and does not depend on it.

## Changes from the first runs

The first two runs (30 Nov, 23:19 and 23:36 UTC) also asked a contract-audit intent for each #44
claim. That leg was removed: #44 now asks no monitoring or contract-audit intent (the runner
refuses `SLA_COMPLIANCE_GENERAL`, `SERVER_UPTIME_MONITOR_GENERAL`, `API_HEALTH_CHECK_GENERAL` and
`CONTRACT_OBLIGATION_AUDIT_GENERAL`), both earlier records were deleted, and this run replaces
them. Against the first full run: every Telegraph ask was answered this time (8 of 16 had timed
out or returned 504); Nemotron's incident priority rose from 8/12 to 9/12 (INC-02 now P2), its #42
digest provider from 1/6 to 2/6 warned, and its #44 accuracy from 5/9 to 6/9; the rules, forecast,
precursor and SLA-engine results are identical, as they are deterministic.

## Cost

| Item | Amount |
|---|---|
| Telegraph, this run | 10 asks (8 incident fact-checks, 1 for #42, 1 for #44), 10 answered, 0.10 USD per receipts |
| NVIDIA Nemotron 3 Ultra, this run | 42 calls, 96,007 tokens, no failures, 322 s of model time; build.nvidia.com hosted API |
| Per incident investigation | rules < 1 ms; Nemotron 11.7 s; Nemotron + Telegraph 56.7 s and 0.01 USD per fact-check |
| Earlier, superseded | two intent probes (0.02 USD recorded, 2 earlier asks presumably 0.02 USD with answers lost) and the two deleted runs (0.13 USD per receipts) |

## Limits

- Everything about the estate is simulated. The incidents are written to have a knowable answer,
  and the rules baseline and the scoring were written by the same people as the incidents. The
  results compare engines on this pack; they measure no real network.
- Recovery quality and root-entity matching are pattern checks (`mustDo`/`mustNot` in
  `incidents.ts`), not expert review.
- Each table is a single run; model answers vary between runs.
- Telegraph asks time out at 90 s in this client and were not retried.
- Statseeker fields not checked in the docs (UPS, temperature, application health) are not emitted
  as Statseeker resources.
