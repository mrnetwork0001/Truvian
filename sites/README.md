# Sites: days-to-impact with observed-versus-forecast accountability (Mission 06)

Telegraph Season II, Mission 06 Resources & Agriculture ([bounties#194](https://github.com/telegraphprotocol/bounties/issues/194)), route 1 "Site days-to-impact".

**Customers:** a grain grower at harvest, a mine-site superintendent, a cattle station manager and a feedlot manager. Each has an operating threshold, and each today uses a generic town forecast with no record of how good it was. **Result:** for each site and threshold, the number of days until the threshold is forecast to be crossed, how sure that is, what to do, the Telegraph evidence behind it with its cost, and how far off the forecasts made 1 to 5 days earlier turned out at the site's weather station.

## Sites (examples at real places)

The sites are **example operator sites** placed at real towns' coordinates. They are not named businesses. The thresholds are **example operator rules** we chose, not agronomic or regulatory standards ([`src/sites/sites.ts`](../src/sites/sites.ts)). The stations are real.

| Site | Thresholds (example) | Station |
|---|---|---|
| Moree district grain harvest, NSW (-29.47, 149.85) | rain ≥ 5 mm/day stops harvest; heat ≥ 40 °C | BOM Moree Aero 95527 |
| Newman iron-ore mining hub, Pilbara WA (-23.36, 119.73) | heat ≥ 42 °C (heat roster); gusts ≥ 70 km/h (no lifting) | BOM Newman Airport 94317 |
| Longreach cattle district, QLD (-23.44, 144.25) | heat ≥ 40 °C (daily water runs); rain ≥ 25 mm/day cuts roads | BOM Longreach Aero 94346 |
| Dodge City feedlot district, Kansas (37.75, -100.02) | min ≤ -10 °C (cold stress); precipitation ≥ 10 mm/day (wet pens) | NWS KDDC |

## Method

All the logic is in [`src/sites/`](../src/sites); every rule is a pure function.

1. **Independent forecast.** Daily values for 14 days from two independent global models, ECMWF IFS 0.25° and NOAA GFS, through the [Open-Meteo API](https://open-meteo.com/en/docs).
2. **Days to impact.** This is the first local day each model crosses the threshold.
   - **firm:** both models cross within a day of each other.
   - **models-differ:** both cross, more than a day apart.
   - **one-model:** only one model crosses.
   - **clear:** neither crosses up to the horizon.
   Hours of warning are counted from the run time to the start of the impact day.
3. **Telegraph evidence**, three routed asks per site, using the exact live intents and params:
   - `WEATHER_FORECAST_GENERAL {location, window_hours: 72}` and `STORM_ALERT_GENERAL {location, window_hours: 72}` are compared with the two-model mean over the same 72 hours (±3 °C, rain ±max(5 mm, 50%), gust ±20 km/h);
   - `WEATHER_FORECAST_VERIFY_GENERAL {location, date: yesterday}` is compared with the station's observed maximum (±2 °C). If it does not check out, one pinned second opinion is bought from a station-based miner (METAR archive 170041, then 9603).
   An answer counts only when its location echo is the site and it agrees with the models. An answer for another place, or far from both models, is reported and not used.
4. **Decision** ([`decide.ts`](../src/sites/decide.ts)):
   - **ACT:** a firm impact within 7 days, and no conflict with the counted 72-hour evidence.
   - **WATCH:** one model only, models more than a day apart, more than 7 days out, or a conflict in the 72-hour window.
   - **CLEAR:** none of the above.
5. **Observed versus forecast.**
   - Station observations (BOM's last 72 h, NWS's last ~4 days) give observed daily highs and lows for complete local days.
   - The [Open-Meteo previous-runs API](https://open-meteo.com/en/docs/previous-runs-api) gives what the forecast said 1, 2, 3 and 5 days before each of those days, so each run reports forecast error by site and lead time.
   - Each run also appends its own 7-day forecasts to [`runs/forecast-ledger.jsonl`](runs/forecast-ledger.jsonl), and later runs re-check them against the station once those days have been observed (`ledgerRechecks`).

## Run of 1 Dec 2026

The run was taken at 18:22 UTC, which is 2 Dec local in Australia. Files:
- [`runs/2026-12-01T18-22-09-503Z.json`](runs/2026-12-01T18-22-09-503Z.json): the four sites.
- [`…-rejudged.json`](runs/2026-12-01T18-22-09-503Z-rejudged.json): the same answers re-read under the place rule, which was added after this run, without buying again.
- [`runs/2026-12-01T20-20-37-322Z.json`](runs/2026-12-01T20-20-37-322Z.json): Dodge City again, because a network outage cut its recorded-weather asks in the first run (35 min timeout).

| Site | Threshold | ECMWF / GFS first crossing | Decision | Days (hours) of warning |
|---|---|---|---|---|
| Longreach | heat ≥ 40 °C | 8 Dec 40.0 / 7 Dec 40.3 | **ACT**: start daily water-point runs from 6 Dec | 5 d (116 h) |
| Longreach | rain ≥ 25 mm | none / none to 15 Dec | CLEAR | – |
| Newman | heat ≥ 42 °C | 3 Dec 43.0 / none | **WATCH**: one model only; prepare the heat roster | 1 d (22 h) |
| Newman | gust ≥ 70 km/h | none / 14 Dec 85.7 | WATCH | 12 d |
| Moree | rain ≥ 5 mm | none / 8 Dec 5.4 | WATCH | 6 d (139 h) |
| Moree | heat ≥ 40 °C | 14 Dec 41.4 / none | WATCH | 12 d |
| Dodge City | min ≤ -10 °C | none / none to 14 Dec | CLEAR | – |
| Dodge City | precip ≥ 10 mm | 6 Dec 29.3 (37.5 at 20:20 UTC) / none | WATCH | 5 d (108 h) |

**What the Telegraph answers said** (signals resolve at `devnode.telegraphprotocol.com/engine/v1/signal/<hash>`):

| Intent | Miner | Result |
|---|---|---|
| WEATHER_FORECAST_VERIFY_GENERAL | Pinpoint Weather 3672120 (routed, three AU sites) | **3 of 3 agree with the BOM station**: Moree 31.0 vs 31.6 °C observed, Newman 41.1 vs 40.6, Longreach 35.7 vs 37.1. The answers echo the right coordinates. |
| WEATHER_FORECAST_VERIFY_GENERAL | 20260828 (Dodge City re-run) | agrees: 15.1 vs 15 °C at KDDC |
| WEATHER_FORECAST_GENERAL | Amanat Weather Risk 20260821 (routed, all sites) | Longreach agrees (35.7 vs 36.95 °C). **Newman was answered for "Newman, California, United States"** (16.9 °C), so it is not used ([`0xffbe4264…7a52`](https://devnode.telegraphprotocol.com/engine/v1/signal/0xffbe4264056023652dd561aa09882cf465ec7e8f3d4588d886ef71e34d2d7a52)). **Moree high of 6.9 °C** against 35.6 °C from both models in summer is doubtful and not used ([`0xd7d5e2cb…4f4b`](https://devnode.telegraphprotocol.com/engine/v1/signal/0xd7d5e2cb1aaa28843d3a2e182420d29e423e85f919a18c0524c2733a1ec74f4b)). Dodge City high 15.8 to 16 vs 19.7 to 20 °C: doubtful. |
| STORM_ALERT_GENERAL | 20260821 (routed, run 1) | 0 mm rain at every site (Longreach models 7.6 mm: doubtful), gusts 16 to 45 km/h; Newman again answered for California |
| STORM_ALERT_GENERAL | TxLens 9002 (Dodge City re-run) | 2.5 mm, 53 km/h: agrees with the models |

The place mix-up is a failure case the mission's tests ask for: an answer that is plausible, paid and well-formed, but about another town of the same name. The first run's rule only checked for the word "Newman" and let it through. We caught it reading the run, added the region rule, and re-judged the run without buying again. No decision changed, because the Newman decision was already WATCH on the models, but the reasons are now right.

**Forecast error at the stations** (mean absolute error of the daily maximum, °C, by lead time, on the complete observed days; n = 2 days per Australian site, 3 at Dodge City):

| Site | 1 day | 2 days | 3 days | 5 days | Low (min) at 5 days |
|---|---|---|---|---|---|
| Moree | 0.85 | 1.15 | 0.65 | 1.05 | 2.25 |
| Newman | 0.55 | 0.60 | 0.80 | 0.10 | 0.90 |
| Longreach | 1.05 | 0.50 | 0.50 | 0.30 | 1.85 |
| Dodge City | 2.77 | 1.00 | 0.47 | 2.23 | 5.53 |

These are small samples from one run. BOM keeps only 72 h of station data, so the error table grows only if the tool runs daily: the ledger keeps every forecast, and later runs re-check it. The first run had no earlier forecasts to re-check (0 ledger re-checks). Station highs and lows come from half-hourly (BOM) or hourly (NWS) samples, so they can sit slightly inside the true extremes.

**Measures.**
- 8 site decisions: 1 ACT, 5 WATCH, 2 CLEAR.
- Recorded-weather answers: 4 of 4 answered asks agreed with the station; the 3 that failed were during the network outage.
- Forecast and storm field readings that agreed with the models (and so were used): 6 of 16 in run 1 (4 of the misses were the Newman answers for California). On the Dodge City re-run, 3 of 4 agreed.
- **Cost:** run 1 cost $0.11 on receipts for 14 asks ($0.14 if the failed ones were billed); the re-run cost $0.03. That is about $0.03 per site per run, and $0.018 per alert (6 alerts, run 1). Latency was 29 to 45 s per site when the network was up.

## Run it

```bash
DOTENV_CONFIG_PATH=/path/to/.env npx tsx src/scripts/sites-run.ts                     # all sites, budget $0.16
SITES_ONLY=newman-mine SITES_BUDGET_USD=0.05 npx tsx src/scripts/sites-run.ts
SITES_REJUDGE=sites/runs/2026-12-01T18-22-09-503Z.json npx tsx src/scripts/sites-run.ts   # re-judge, buys nothing
npx tsx src/scripts/test-sites.ts                                                       # no network
```

Run it once a day, for example from cron, to grow the ledger and the forecast-error table.

## What is real

- **Real:** the forecasts (Open-Meteo, ECMWF and GFS), the previous-run forecasts, the station observations (BOM, © Commonwealth of Australia; US NWS), and the Telegraph answers. These were paid from Truvian's Anjoman escrow in **test USDC on Ethereum Sepolia**, with receipts and signals in the run files.
- **Example:** the sites (real towns, no real operator), the thresholds and the actions.
- **Not done:** no action was taken at any site. No imagery, port or route intents were bought. `AIR_QUALITY_INDEX_GENERAL` is listed but has no request schema (`request: null` on 1 Dec), so it is not a callable intent. The error table covers 2 to 3 days per site, not a season.
