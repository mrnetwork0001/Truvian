# Grid power prices: `GRID_POWER_PRICE_GENERAL`

One module, `src/live/grid.ts`, served by the live-data app (`src/live/miner.ts`, pm2 `truvian-live`, port 8815) under `https://truth.truvian.xyz/intel/grid/`. It answers one question: what was the CAISO day-ahead locational marginal price (LMP) at a pricing node or zone for one hourly settlement interval, in US dollars per MWh?

| Miner slug | Telegraph intent | Base URL | Endpoint | Handler |
|---|---|---|---|---|
| `truvian-grid-price` | `GRID_POWER_PRICE_GENERAL` | `https://truth.truvian.xyz/intel/grid` | `GET /price?node_or_zone=TH_NP15_GEN-APND&interval_start=2026-12-22T19:00:00Z` (POST JSON too) | `gridPrice(input)` |
| | | same | `GET /health` | |

Files:

- `src/live/grid.ts`: node names, time parsing, the OASIS zip and CSV reader, the request queue and cache, and the answer.
- `telegraph/truvian-grid-price-miner.yaml`: the miner descriptor (inputs `node_or_zone` and `interval_start`, scored output `lmp_usd_per_mwh`). The app serves a byte-identical copy at `/intel/yaml/truvian-grid-price-miner-<sha12>.yaml` from `telegraph/served/` (the first 12 hex digits of the file's SHA-256).
- `src/scripts/test-grid.ts`: offline tests on three OASIS replies captured on 23 Dec 2026 (`src/scripts/fixtures/grid/`) and, with `LIVE=1`, real OASIS reads.

## The intent

`GET /engine/v1/intents/GRID_POWER_PRICE` on the Telegraph node (read 23 Dec 2026): request `node_or_zone` (string) and `interval_start` (datetime); response `lmp_usd_per_mwh` (scored, number, 6 decimals, range -2000 to 20000), described as "CAISO day-ahead locational marginal price for settlement interval {key}, in US dollars per MWh", plus off-chain `node_or_zone`, `market`, `interval_start` and `currency`. The family is a judgment family: answers are judged by the family's evaluator adapter, with no comparator code or tolerance published. So the scored number is exactly CAISO's published day-ahead LMP, and the `answer` sentence leads with that number and says which node, market, interval and source it is.

## Method

**Source.** CAISO OASIS, the California ISO's public market data API. No key, no account.

```
https://oasis.caiso.com/oasisapi/SingleZip?queryname=PRC_LMP&market_run_id=DAM&version=12&resultformat=6
  &startdatetime=20261222T00:00-0000&enddatetime=20261223T00:00-0000&node=TH_NP15_GEN-APND
```

The reply is a zip holding one CSV (or, when there is nothing to return, one XML error). Plain `http://` redirects to `https://`. Each CSV row is one node, one hour and one price component:

| Column | Meaning |
|---|---|
| `INTERVALSTARTTIME_GMT`, `INTERVALENDTIME_GMT` | the hour, in GMT (`2026-12-22T19:00:00-00:00`) |
| `OPR_DT`, `OPR_HR` | CAISO operating day (Pacific) and hour ending, 1 to 24 (25 for the repeated hour when daylight saving ends) |
| `NODE` | the node ID |
| `MARKET_RUN_ID` | `DAM` |
| `LMP_TYPE` | `LMP` (the total), `MCE` (energy), `MCC` (congestion), `MCL` (losses), `MGHG` (greenhouse gas) |
| `MW` | the price, USD/MWh, five decimals (the column is named MW in every OASIS report) |

**The answer.** The module asks OASIS for the node over the UTC day containing the interval (one request, 24 hourly prices), takes the row whose `INTERVALSTARTTIME_GMT` equals the interval start and `LMP_TYPE` is `LMP`, and returns its `MW` value as published. It does not add up the components or compute anything; the components are reported next to the total. The published string is kept in `lmp_published` and turned into `lmp_usd_per_mwh` by rounding on the digits to at most six decimals (OASIS publishes five, so in practice the number is the published value), so identical OASIS data always gives byte-identical scored fields.

In the 22 Dec 2026 NP15 file, the total equals the sum of the four components in every hour to within CAISO's own rounding (at most two units in the fifth decimal).

**Output.** `answer`, `brief`, `lmp_usd_per_mwh` (scored), `node_or_zone` (the CAISO node ID priced), `market` (`day-ahead`), `interval_start` and `interval_end` (UTC, `Z`), `currency` (`USD`), `iso`, `market_run_id`, `node_label`, `lmp_published`, `components_usd_per_mwh`, `operating_date`, `operating_hour_ending`, `pacific_interval`, `interpretation` (how a name or time was read), `method`, `sources` (the exact OASIS query), `source`, `terms`, `read_at`.

**Errors.** HTTP 400 for a missing node or time, a date without an hour, a time that is not ISO 8601 or not a real date, or a market other than day-ahead. HTTP 404 for a name that is not a CAISO node, a node OASIS has no day-ahead price for (OASIS error 1000, "No data returned for the specified selection"), or an interval not published yet. HTTP 502 when OASIS cannot be read, answers an HTTP error, or sends something that is not a readable zip. Nothing is ever estimated or filled in.

## Nodes and names

Any CAISO node ID is passed to OASIS verbatim (upper-cased): trading hubs (`TH_NP15_GEN-APND`), DLAPs (`DLAP_SCE-APND`), EDAM areas that have day-ahead prices (`ELAP_PACE-APND`, `ELAP_PACW-APND`, `TH_PACE_GEN-APND` were checked), and resource nodes, some of which contain spaces or dots (`POD_OAK C_7_UNIT 1-APND`). OASIS decides whether the node exists.

Everyday names go through a fixed alias table, never a fuzzy match. Every target was checked against OASIS's own APnode list (`queryname=ATL_APNODE&APnode_type=ALL`, 22 Dec 2026; types `TH` and `DPZ`) and returns day-ahead prices:

| Names (case and punctuation ignored; "CAISO", "hub", "DLAP", "trading", "zone" and similar words dropped) | Node |
|---|---|
| NP15, NP-15, North of Path 15, TH_NP15_GEN | `TH_NP15_GEN-APND` |
| SP15, SP 15, South of Path 15 | `TH_SP15_GEN-APND` |
| ZP26, Path 26 | `TH_ZP26_GEN-APND` |
| PG&E, PG and E, PGAE, Pacific Gas and Electric, DLAP_PGAE | `DLAP_PGAE-APND` |
| SCE, Southern California Edison | `DLAP_SCE-APND` |
| SDG&E, SDGE, San Diego Gas & Electric | `DLAP_SDGE-APND` |
| VEA, Valley Electric (Association) | `DLAP_VEA-APND` |

Ambiguous names are refused rather than guessed: `PGE` could be PG&E or Portland General Electric (`ELAP_PGE-APND`), and `PACE` could be the PacifiCorp East hub or its load area. Names from other markets (`ERCOT North`, `PJM West Hub`, `Germany`) are a 404 that says the miner serves CAISO.

## Time zones

- OASIS stamps every interval in GMT, which is what the module matches on. The Pacific operating day and hour ending come from the same row.
- `interval_start` is read as an instant. `Z`, `UTC`, `GMT` and offsets (`-08:00`, `-0800`, `+05:30`) are honoured. A time with no zone is read as UTC, and the answer says so under "Read as".
- A time inside an hour (`19:45Z`) is answered with the hourly interval that contains it (`19:00Z`), and the answer says so. CAISO's day-ahead market prices whole hours.
- A bare date is a 400, because which hour is meant would be a guess.
- Daylight saving: the repeated 01:00 hour when it ends is two distinct GMT intervals (08:00Z is hour ending 2 at 01:00 PDT, 09:00Z is hour ending 25 at 01:00 PST), so asking by instant is never ambiguous. The fixture `oasis-dam-hubs-dlaps-2026-11-01.zip` covers this for six nodes.
- Publication: CAISO publishes day-ahead results around 13:00 Pacific on the day before the operating day. An interval more than 36 hours ahead is refused as not published without asking OASIS. A nearer one that is not out yet is a 404 saying so.

## Real responses (23 Dec 2026)

Each was cross-checked against a separate raw OASIS request over the Pacific operating day (a different query window from the module's), reading the `LMP` row by hand.

| Input | `lmp_usd_per_mwh` | Interval read | Raw OASIS row |
|---|---|---|---|
| `TH_NP15_GEN-APND`, `2026-12-22T19:00:00Z` | 33.91192 | 11:00-12:00 PST, 22 Dec, HE 12 | `2026-12-22T19:00:00-00:00, … ,LMP,LMP_PRC, … ,33.91192` |
| `PG&E`, `2026-11-01T01:00:00-08:00` | 51.46365 | 09:00Z, 01:00-02:00 PST, 1 Nov, HE 25 | `DLAP_PGAE-APND, LMP, 51.46365` (MCE 45.9937, MCC -0.31571, MCL 0.56844, MGHG 5.21721) |
| `SP15 hub`, `2026-12-24T20:00:00Z` | 23.75062 | 12:00-13:00 PST, 24 Dec, HE 13 | `TH_SP15_GEN-APND, LMP, 23.75062` (published 23 Dec) |

The first answer in full:

> $33.91192 per MWh: the CAISO day-ahead locational marginal price at TH_NP15_GEN-APND (NP15 trading hub, North of Path 15) for the hourly settlement interval 2026-12-22T19:00:00Z to 2026-12-22T20:00:00Z (11:00-12:00 PST, operating day 2026-12-22 hour ending 12). Components: energy $22.3352, congestion $11.30423, losses $0.27249, greenhouse gas $0. Source: California ISO OASIS, PRC_LMP day-ahead market (DAM), LMP_TYPE LMP, as published.

An unknown node, `NOT_A_NODE`: OASIS returns its XML error 1000 inside the zip, and the miner answers 404.

## Rate and caching

OASIS answers HTTP 429 to a request that starts less than about 5 seconds after the previous one ended. Measured on 23 Dec 2026, requests 5.3 s apart, counted from the end of the last one, all succeeded. A request 4.1 s after the last one ended got a 429. So the module:

- sends one OASIS request at a time, each starting at least 5.2 s after the previous one finished;
- retries a 429 once, after another full gap;
- refuses with a 502 ("try again shortly") instead of queueing more than about 21 s of requests;
- shares one request among concurrent asks for the same node and UTC day;
- caches a complete node-day (24 hours) for 12 hours, since a published day-ahead price is final, and a partial or empty day (not yet published, or no such node) for 5 minutes.

The health route never calls OASIS.

## Limitations

- CAISO day-ahead only. Real-time (RTM 5-minute, RTPD 15-minute) and other ISOs (ERCOT, NYISO, MISO, PJM, European zones) are not served, because the scored field is defined as the CAISO day-ahead LMP. A `market` other than day-ahead is a 400.
- A time without a zone is read as UTC. A caller who meant Pacific time has to give the offset (`-08:00` or `-07:00`).
- How far back OASIS goes is OASIS's decision (its FAQ says availability differs by report). Older days come back as OASIS error 1000, which is a 404 here.
- CAISO occasionally republishes market results after a correction. A complete day stays cached for up to 12 hours, so a correction can take that long to show.
- The rate limit means a cold request takes about 1 to 6 seconds, and bursts of distinct node-days queue behind each other.
- The OASIS Interface Specification and Acceptable Use Policy are on developer.caiso.com, which needs a registered organisational account. They were not read. The 5-second spacing comes from the 429 behaviour measured above.

## Terms

- CAISO's website Terms of Use (<https://www.caiso.com/privacy-terms-of-use>, last updated 2 Oct 2018, read 23 Dec 2026) say most material is "freely available for public use consistent with the general policies of the Public Records Act … and may be used by you provided that you keep intact all copyright, trademark and other proprietary notices and that you credit the California ISO". Every answer names the California ISO OASIS as its source, and the `terms` field credits CAISO and repeats the "as is, subject to change without notice" gist of the OASIS disclaimer.
- The same page's API Terms of Use (22 Aug 2019) grant a revocable, limited licence. They forbid use that "adversely impacts the performance of CAISO's systems" or is "excessive or unnecessary", and forbid using the API "for purposes of monitoring the availability, performance or functionality of any of CAISO's systems … or for any other benchmarking or competitive purposes". CAISO keeps ownership of "CAISO Data". The throttle and cache above are the answer to the first point. The miner reads prices and does not monitor CAISO's systems: its health route never calls OASIS.
- Concern: the API terms reserve CAISO's ownership of its data and let it revoke the licence, and "benchmarking or competitive purposes" is not defined. Reselling CAISO prices per request through Telegraph is redistribution of public-record market data with credit, which the website terms allow. It is still worth confirming with CAISO (through its contact form) before charging for answers at volume.
