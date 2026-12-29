# Industry consequences: ABS input-output tables, 2023-24

Package `industry-consequences` for Cascade (multi-order consequences, scenarios and Follow the Money). It turns an industry and an assumed loss of sales into first-round supplier effects, total (Leontief) output effects by industry, an employment equivalent and explicit best/baseline/worst scenarios, using the Australian Bureau of Statistics (ABS) *Australian National Accounts: Input-Output Tables*, 2023-24 financial year (cat. 5209.0.55.001), released 25 March 2026.

**Telegraph intent: none.** No Telegraph intent asks for input-output multipliers or industry consequences. Since 27 Dec 2026 the three routes are declared as endpoints of miner 7052 (`/io/industry`, `/io/impact`, `/io/scenarios`, served at `/intel/asx/io/*`; updateMiner tx `0x76c51fd7f3aed63320bf0191f2b071b9cf8ff8245deb84610911cd41094bf8b2`), so they can be called through Telegraph as direct endpoint calls. 7052's scored answer stays `/price`. Since 28 Dec 2026 four more are declared on 7052: `/io/situation`, `/io/chain`, `/io/paths` and `/io/spillover` (updateMiner tx `0x5642a61ffb4ad24483f9629dbb470f562ce7b3c9d6b2daf86735991147ad09d6`, block 12432664, then `0xf77219a15545bbfff84b58c556affc2d58b1fec50af7b4725718ade1e3aa9dae`, block 12432702, which makes `/io/situation` a POST); see section 11.

| | |
|---|---|
| Module | `src/live/io.ts` (exports `ioIndustry`, `ioImpact`, `ioScenarios`, `matchIndustries`, `fmt`, `DEFAULT_SCENARIO_PARAMETERS`); `src/live/chains.ts` (`ioSituation`, `ioChain`, `ioPaths`, `ioSpillover`); `src/live/activities.ts` (ANZSIC primary activities) |
| Data | `data/abs-io/2023-24/` (JSON matrices, concordance, aliases, `provenance.json`); `data/anzsic/anzsic2006r2_activities.json` (4,449 primary activities for 506 ANZSIC classes) |
| Builder | `src/scripts/build_abs_io.py` (stdlib only, run with `python3 -I`); `src/scripts/refresh_io_aliases.py` (aliases only, no downloads); `src/scripts/build_anzsic_activities.py` |
| Tests | `src/scripts/test-io.ts` (113 offline checks; `LIVE=1` adds checks against the ABS URLs); `src/scripts/test-chains.ts` (240 offline checks); `src/scripts/eval-situation.ts` (two sets of 25 unseen descriptions and one of 15 on what a business buys) |
| Public routes | `GET https://truth.truvian.xyz/intel/io/industry?q=…`, `GET\|POST https://truth.truvian.xyz/intel/io/impact`, `GET\|POST https://truth.truvian.xyz/intel/io/scenarios`, and `situation?text=…`, `chain?industry=…`, `paths?from=…&to=…`, `spillover?industry=…` under the same base |
| Wiring | `src/live/miner.ts` mounts all seven routes under `/intel/io/*` and, for miner 7052, under `/intel/asx/io/*`. Handlers take plain input objects (query or JSON body fields). |

## 1. What it does

* **`ioIndustry`** — for a query (IOIG code, IOIG name, ABS ANZSIC06 class name, or an everyday name such as "supermarkets"), returns the matching 115-industry IOIG industries, then for the best match: total output, employment, the seven final demand components, the top 10 direct suppliers (Table 6 coefficient and Table 5 flow in $m), the top 10 intermediate customers (Table 5 flow in $m), Truvian's Type I output and employment multipliers, the ANZSIC06 classes the ABS concordance places inside that IOIG, and the everyday names that map to it.
* **`ioImpact`** — for an industry and either `loss_aud_m` (direct output loss, AUD million) or `share` (0–1 of annual output) with `days`, and optional `recapture` (0–1): the first-round supplier effects (Table 6 × net loss), the total output effect for all 115 industries (Table 7 × net loss), the top affected industries, the employment equivalent in FTE-years, and the method, assumptions, limitations and status of every number.
* **`ioScenarios`** — the same calculation under `best`, `baseline` and `worst` cases, each defined only by explicit, returned parameters (`days`, `share`, `recapture`); default parameters are Truvian's illustrative assumptions and are documented as not predictions; the confirmed ABS facts are identical in every case.

The ABS **has not published input-output multipliers since 1998-99** and says it does not plan to. Every multiplier and every effect here is therefore a Truvian derivation from the published tables (Tables 5, 6, 7 and 20), labelled as such in every response, with the ABS caveats paraphrased in `limitations` (the `assumptions` and `limitations` lists are returned verbatim from the code).

## 2. Routes, handlers and errors

| Handler | Route | Input |
|---|---|---|
| `ioIndustry(input)` | `GET /intel/io/industry?q=<words or IOIG code>` | `q` (aliases accepted: `query`, `code`, `industry`, `name`); a bare string is also accepted |
| `ioImpact(input)` | `GET\|POST /intel/io/impact` | `industry` (or `q`/`query`/`code`), then `loss_aud_m` **or** `share` + `days`, optional `recapture` |
| `ioScenarios(input)` | `GET\|POST /intel/io/scenarios` | `industry` (or `q`/`query`/`code`), optional top-level `days`/`share`/`recapture` (override the baseline), optional `best`/`baseline`/`worst` objects with `days`, `share`, `recapture` |

* Errors use the shared classes in `src/live/common.ts`: `LiveInputError` → HTTP 400 (missing or invalid fields, ambiguous industry name, loss larger than the industry's annual output), `LiveNotFoundError` → HTTP 404 (no IOIG industry, ANZSIC class or everyday name matches; unknown 4-digit code). `LiveUpstreamError` (502) is not raised at request time: there are no network calls per request.
* Numbers may be sent as JSON numbers or as numeric strings (GET query strings), with optional commas.
* Unknown top-level fields are ignored (so proxy parameters do not break GET); unknown fields inside a `best`/`baseline`/`worst` case object are rejected with 400, because a typo such as `day` would otherwise silently change a case.
* No state, no cache: identical inputs give identical numbers; only `read_at` changes between calls.

## 3. Data, provenance and build

All data comes from five static XLSX files on `www.abs.gov.au`, downloaded keyless with User-Agent `Truvian intelligence (+https://truvian.xyz)` on 2026-12-23 (recorded in `data/abs-io/2023-24/provenance.json` with URL, HTTP status, bytes, sha256 and download time):

| File | ABS table | Bytes | sha256 |
|---|---|---|---|
| [520905500105.xlsx](https://www.abs.gov.au/statistics/economy/national-accounts/australian-national-accounts-input-output-tables/2023-24/520905500105.xlsx) | Table 5. Industry by industry flow table (direct allocation of imports), $m | 328,462 | `158bb6273b29a12571627a942f73b79b63c69ef9e96d6b2f2b7add64152e516b` |
| [520905500106.xlsx](https://www.abs.gov.au/statistics/economy/national-accounts/australian-national-accounts-input-output-tables/2023-24/520905500106.xlsx) | Table 6. Direct requirement coefficients, $ per $100 of output | 321,172 | `c6548af0c27756b8f4eec3af783be0885443b2cef1c139de462447a838da2a0f` |
| [520905500107.xlsx](https://www.abs.gov.au/statistics/economy/national-accounts/australian-national-accounts-input-output-tables/2023-24/520905500107.xlsx) | Table 7. Total requirement coefficients (Leontief inverse × 100), $ per $100 of output | 300,042 | `f529c52046fc3626cc99f1f49cc968be7dd57d2293b46e9fce99036c097532cb` |
| [520905500120.xlsx](https://www.abs.gov.au/statistics/economy/national-accounts/australian-national-accounts-input-output-tables/2023-24/520905500120.xlsx) | Table 20. Employment by industry ('000 persons; FTE = full-time + 50% part-time) | 201,561 | `1b913fe692f92747d1263ef21ae5e9ff1a75618c998e76dba1016461f98d3210` |
| [Industry and Product Concordance Tables 2023-24.xlsx](https://www.abs.gov.au/methodologies/australian-national-accounts-input-output-tables-methodology/2023-24/Industry%20and%20Product%20Concordance%20Tables%202023-24.xlsx) | Sheet `IOIG(2022) to ANZSIC06` | 531,705 | `5b8922628b58ac5a3e44722abc8030cf974b0ea2ef5173c5954051c10e700987` |

Reference pages: the [release page](https://www.abs.gov.au/statistics/economy/national-accounts/australian-national-accounts-input-output-tables/2023-24) (released 25/03/2026 11:30am AEDT, next release 24/03/2027) and the [methodology page](https://www.abs.gov.au/methodologies/australian-national-accounts-input-output-tables-methodology/2023-24) (tables, confidentiality, multipliers statement, concordance description). Both are fetched by the builder and their bytes and time recorded; they are rendered live, so their sha256 is a record of the build-time fetch, not a stable identifier.

**Rebuild** (needs network; downloads into a fresh directory, verifies and writes the JSON):

```
python3 -I src/scripts/build_abs_io.py --download-dir /private/tmp/abs-io-dl --out data/abs-io/2023-24 --download
python3 -I src/scripts/build_abs_io.py --selftest     # offline: parses a tiny synthetic XLSX and checks the helpers
```

The script reads the XLSX with `zipfile` + `xml.etree` (no openpyxl/pandas), finds rows by their ABS labels rather than fixed row numbers, and fails (non-zero exit) if any check fails.

**Files written to `data/abs-io/2023-24/`:**

| File | Content |
|---|---|
| `industries.json` | 115 industries: code, name, Australian production, total intermediate use, compensation of employees, gross operating surplus, taxes/subsidies rows, imports, value added, the seven final demand components (Q1–Q7), total final uses, total supply, and employment (full-time, part-time, FTE, thousand) |
| `table5_intermediate_flows_aud_m.json` | 115 × 115 intermediate flows, `flow[i][j]` = output of supplying industry *i* used by using industry *j* (AUD million) |
| `table6_direct_requirements_pct.json` | 115 × 115 direct requirement coefficients as published ($ per $100 of output; divide by 100 for $ per $) |
| `table7_total_requirements_pct.json` | 115 × 115 total requirement coefficients as published (Leontief inverse × 100) |
| `ioig_anzsic_concordance.json` | the 507 ANZSIC06 class-to-IOIG entries (506 distinct class codes; 6711 appears in two IOIGs) the ABS concordance places across the 115 IOIGs |
| `aliases.json` | 161 everyday names (928 terms), each pointing at one of those ANZSIC06 classes and its IOIG |
| `provenance.json` | dataset, release date/time, catalogue number, the five sources with URL/status/bytes/sha256/download time, reference pages, build metadata, validation results, derived multiplier ranges, ABS caveats |

**Checks recorded in `provenance.json` (all passed at build):**

| Check | Result |
|---|---|
| Table 6 coefficient ÷ 100 × Table 5 Australian production vs Table 5 intermediate flow, all 13,225 cells | max abs diff **0.001744 $m** (1501 Pulp, paper and paperboard manufacturing → 3201 Construction services); max relative diff 0.104% where the flow is at least $1m (1302 → 3201) |
| Gauss-Jordan inverse of (I − A), A = Table 6 ÷ 100, computed in the builder, × 100 vs published Table 7 | max abs diff **0.000002 percentage points** (6901 → 0201 Aquaculture); max relative diff 1.0% at a cell whose published value is 0.000075% (6001 → 9502) |
| Table 7 ÷ 100 satisfies L = I + A·L | max residual 1.3 × 10⁻⁸ |
| Table 5: intermediate rows sum to T1; T1 + P1…P6 = Australian production; value added = P1 + P2 + P4; Q1…Q7 = total final uses; T1 + final uses = total supply = Australian production | max diffs 0.0009, 0.0001, 0, 0.0003, 0, 0 $m |
| Table 20: FTE = full-time + 50% part-time | max diff 0.001 thousand |
| Table 7 diagonal | minimum 100.0% |
| Concordance | 115 of 115 IOIGs have ANZSIC06 classes; 507 classes; concordance IOIGs 1203 and 1204 merged into 1205 (as the published tables do) |
| Aliases | 161 entries, 928 terms; every alias points at an ANZSIC06 class the concordance really places in the named IOIG (build stops otherwise) |

Two source-date details are preserved rather than smoothed over: the release page gives **25 March 2026** 11:30am AEDT as the release date, while the concordance workbook's own header says "Released at 11.30am (Canberra time) 26 March 2026". The API uses the release page date. Also, the concordance lists IOIGs 1203 (wine, spirits) and 1204 (tobacco) separately; the published tables combine them into **1205 Wine, spirits and tobacco** for confidentiality (ABS methodology, Confidentiality), so their classes are attached to 1205. ANZSIC06 class 6711 Residential Property Operators is the one class the concordance splits across two IOIGs (6700 imputed rent and 6701 actual rent for housing); a class-descriptor query for it returns both.

## 4. Industry names a non-economist would use

The ABS publishes 115 **Input-Output Industry Groups (IOIG(2022))**, not the finer ANZSIC06 classes. "Retail trade" (IOIG 3901) is one industry covering 37 ANZSIC06 classes from car retailing to supermarkets; "Finance" (6201) covers central and retail banking, credit unions and financial asset investing; "Postal and courier pick-up and delivery service" (5101) covers both postal services and couriers. The API never invents an IOIG code. Everyday names are resolved in this order:

1. **IOIG code** — `3901`, or the 3-digit form `101` for `0101`; a unique 2–3 digit prefix such as `39` also works.
2. **IOIG name** — exact, then a name that starts with the query ("retail" → 3901 Retail trade), then all query words in the name, then a substring.
3. **Alias** — one of 161 colloquial entries (`aliases.json`), each tied to an ANZSIC06 class code from the ABS concordance and verified at build time to sit in the named IOIG. Examples: `supermarkets` → ANZSIC06 4110 Supermarket and Grocery Stores → **IOIG 3901 Retail trade**; `banks` → 6221 Banking → **6201 Finance**; `Australia Post` / `post` → 5101 Postal Services → **5101 Postal and courier pick-up and delivery service**; `hospitals` → 8401 Hospitals → **8401 Health care services**; `aged care` and `childcare` → **8601 Residential care and social assistance services**; `telcos` → 5809 → **5801 Telecommunication services**; `airlines` → 4900 → **4901 Air and space transport**; `petrol stations` → 4000 Fuel Retailing → **3901 Retail trade**.
4. **ANZSIC06 class descriptor** — any of the 507 class-to-IOIG entries (506 distinct class codes) from the ABS concordance, exact ("Supermarket and Grocery Stores") or as a substring ("supermarket", "hospital").

The matched response says which path was used and, for aliases and ANZSIC classes, gives the class code and name and the sentence: *"ANZSIC06 class 4110 Supermarket and Grocery Stores sits inside IOIG 3901 Retail trade in the ABS IOIG(2022) to ANZSIC06 concordance; the ABS 115-industry input-output tables do not publish Supermarket and Grocery Stores as a separate industry."* `common_names` lists the everyday terms mapped to the industry; `anzsic_classes` lists all its ABS classes.

Some queries are deliberately ambiguous and say so: `electricity` matches 2601 Electricity generation and 2605 Electricity transmission, distribution, on selling and electricity market operation at the same score. `ioIndustry` returns both in `matches` (best first); `ioImpact` and `ioScenarios` need one industry and answer 400 listing the candidates until a code or more specific name is given. **Company names are not mapped**: `woolworths` returns 404 rather than guessing which of Woolworths' businesses (supermarkets, wholesale, hotels, fuel) is meant. Queries that are only part of an alias rank below an IOIG name that starts with the query ("retail" picks 3901 Retail trade, not 6201 Finance via "retail bank").

### ANZSIC06 divisions (A to S)

A division letter is accepted on all three routes: `G`, `Division G`, `ANZSIC division G` or `ANZSIC06 G` (case-insensitive). A class belongs to the division of its two-digit subdivision (ANZSIC 2006, ABS 1292.0: A = 01-05, B = 06-10, C = 11-25, D = 26-29, E = 30-32, F = 33-38, G = 39-43, H = 44-45, I = 46-53, J = 54-60, K = 62-64, L = 66-67, M = 69-70, N = 72-73, O = 75-77, P = 80-82, Q = 84-87, R = 89-92, S = 94-96), and an IOIG industry is in a division when its concordance classes are; it is "whole" when all of them are. Every one of the 115 IOIG industries falls in some division.

* A division that is one whole IOIG industry resolves to it everywhere: `G` is **3901 Retail trade** (match `anzsic_division`), on `/industry`, `/impact` and `/scenarios`.
* A division spanning several IOIG industries returns a division overview on `/intel/io/industry` (`division`, `industries` with output, FTE and whole/partial, `output_of_whole_industries_aud_m` summing only whole industries, and `next_step`). `/impact` and `/scenarios` answer 400 listing the industries, because the spread is calculated per IOIG industry and a division-wide loss would need an assumption about how it splits. Example: `C` (Manufacturing) spans 51 IOIG industries with AUD 487,047.0 million of output in 2023-24; `K` (Financial and Insurance Services) spans 3.

## 5. Method, assumptions, limitations

### 5.1 Multipliers (Truvian derivation, not ABS)

The ABS publishes no multipliers. Each response carries this note:

> Type I multipliers are Truvian derivations, not ABS figures: the ABS has not published input-output multipliers since 1998-99. Output multiplier = column sum of ABS Table 7 / 100 (dollars of Australian gross output per dollar of final demand). Employment multiplier = sum over industries of (Table 20 FTE x 1000 / Table 5 Australian production) x Table 7 / 100 (FTE per AUD 1 million of final demand, direct plus indirect).

* **Type I output multiplier** for industry *j* = Σᵢ Lᵢⱼ where L = Table 7 ÷ 100. It counts the direct and indirect Australian industry output required per dollar of final demand for *j*; household consumption induced by wages (Type II) is excluded. Range across the 115 industries: **1.1322** (9502 Other services) to **2.6194** (2102 Basic non-ferrous metal manufacturing), mean 1.8828.
* **Type I employment multiplier** for *j* = Σᵢ (FTEᵢ × 1000 / outputᵢ) × Lᵢⱼ, in FTE per AUD 1 million of final demand. Range: **0.558** (6700 Imputed rent for owner-occupiers, which has no employees in Table 20) to **9.7036** (1305 Clothing manufacturing), mean 4.695. The direct employment coefficient (FTE per AUD 1 million of output) ranges from 0 to 8.0454 (1305).
* Because Tables 5–7 use the ABS "direct allocation of imports" convention (imports are allocated to using industries and appear as primary inputs), the coefficients and the Leontief inverse cover **Australian industry output only**; imports enter as a fixed-share primary input.

### 5.2 Impact model (`ioImpact`)

1. Gross output loss: `loss_aud_m` as given, or `annual_output × share × days / 365` (shown as `loss.basis.arithmetic`). `share × days / 365` must not exceed 1; `loss_aud_m` must not exceed the industry's 2023-24 annual output; `days` ≤ 3650.
2. Net output loss = gross loss × (1 − recapture). Default `recapture` = 0.
3. First-round supplier effect on industry *i* = (Table 6[i][j] ÷ 100) × net loss, where *j* is the affected industry. The sum over all suppliers is `first_round.total_aud_m` (the industry's direct intermediate purchases, including purchases from itself where the diagonal coefficient is positive).
4. Total output effect on industry *i* = (Table 7[i][j] ÷ 100) × net loss. The sum over all 115 industries is `total_output_effect.total_aud_m` = output multiplier × net loss; the affected industry's own total effect includes the direct loss plus the output it loses because its suppliers buy less from it. `by_industry` lists all 115 industries sorted by total effect.
5. Employment equivalent: direct = (Table 20 FTEⱼ × 1000 ÷ Table 5 outputⱼ) × net loss; total = employment multiplier × net loss; indirect = total − direct. Reported in FTE-years: FTE supported by that output for one year at the 2023-24 labour-output ratio, not a prediction of layoffs.

`status_of_numbers` in each response separates: `confirmed_from_abs` (output, flows, coefficients, FTE, concordance), `derived_by_truvian_from_abs` (the two multipliers), `estimates_from_your_input` (the loss, recapture, first-round effects, total effects, employment equivalent) and `unknown` (who actually supplies or absorbs the lost sales; price, substitution, capacity, insurance and recovery effects; regional, firm and product detail; whether the incident lasts as long or loses as much as assumed).

**Assumptions (returned verbatim as `assumptions`):**

1. National: the ABS 2023-24 tables describe Australia as a whole; there is no state, city or regional detail.
2. Annual, 2023-24 structure: effects come from one year of published flows (released 25 March 2026), not from the current cost or supply structure.
3. Linear: the effect scales in proportion to the loss; twice the loss gives twice the effect.
4. Fixed technical coefficients: every industry is assumed to buy the same inputs per dollar of output as in 2023-24, with no input substitution and no change in the fixed 2023-24 import shares.
5. No supply-side constraints and fixed prices: suppliers are assumed able to produce less (or more) without hitting capacity, and prices are assumed not to change. The ABS notes this tends to overstate effects.
6. The loss is a fall in demand for the affected industry's output (sales lost), passed on to its suppliers in proportion to 2023-24 direct requirements.
7. Type I only: household spending induced by lost wages (Type II effects) is not counted.
8. Recapture: the recapture share of lost sales is assumed to be absorbed by other Australian businesses with the same input structure as the affected industry, so it has no net upstream effect; the model does not know which businesses actually absorb it.
9. Share and days: the loss is assumed to be spread evenly over the period at the annual average rate: annual output x share x days / 365.
10. Employment: FTE-years = FTE per dollar of output (Table 20 FTE / Table 5 output) held fixed; it is the employment supported by that output for one year, not a prediction of who is laid off.
11. No recovery dynamics: no rebound, restocking or catch-up spending after the period is modelled.

**Limitations (returned verbatim as `limitations`):**

1. Not a forecast: this is a static accounting estimate of how the 2023-24 structure links industries, not a prediction of what a specific incident will do. Actual effects depend on substitution, inventories, insurance, prices, capacity, government support and recovery.
2. The ABS has not published input-output multipliers since 1998-99 and says multipliers are likely to significantly overstate the impacts of projects or events; it says more complex methods such as computable general equilibrium models are required to overcome the shortcomings.
3. No regional detail: the ABS says national multipliers are not appropriate for small regions, where inter-industry linkages are shallower and multipliers tend to be smaller.
4. One of 115 IOIG industries: an incident affecting one firm, store network or product line is represented by the whole industry's average input structure.
5. ABS data are confidentialised (suppression, perturbation, collapsing of categories); IOIGs 1203 and 1204 are combined into 1205; cells under $500,000 are modelled and not shown, so components may not sum exactly to published totals.
6. Direct allocation of imports: imports are treated as primary inputs with fixed 2023-24 shares, so the model counts Australian industry output only and assumes the same import share at the margin.
7. Employment is FTE (full-time + 50% of part-time) from the ABS Labour Account; the ABS notes a person can work in more than one industry, so industry employment cannot be summed to a total.
8. The 2023-24 tables keep the SNA1968 transport-margin treatment (a $46.8 billion adjustment); the ABS will change to the SNA2008 treatment in the 2024-25 release due March 2027.

(Item 2 in the response reads "computable general equilibrium models"; it is quoted from the ABS methodology.)

### 5.3 Scenarios (`ioScenarios`)

Each case is the `ioImpact` calculation with the case's parameters. Default parameters, returned in `default_parameters` and beside every case:

| Case | days | share of annual output lost | recapture | Total output effect, 3901 Retail trade |
|---|---|---|---|---|
| best | 3 | 0.02 | 0.5 | AUD 26.59 million |
| baseline | 7 | 0.05 | 0 | AUD 310.19 million |
| worst | 21 | 0.10 | 0 | AUD 1,861.16 million |

They are **illustrative assumptions chosen by Truvian to show a range, not predictions, forecasts, ABS figures or estimates of any incident**, and the response says so in `default_parameters.note` and in `answer`. Overrides: `best`, `baseline`, `worst` objects replace any subset of `days`, `share`, `recapture` for that case (the rest stay at the default and `parameters_source` becomes `caller`); top-level `days`, `share`, `recapture` override the baseline case only. `ordering` reports whether the supplied parameters keep best ≤ baseline ≤ worst in total output effect, and says so plainly when they do not. `confirmed_facts` (ABS output, FTE, multipliers, direct input share) is one object outside the cases and is identical in every case; the `assumptions` list is the 11 above plus "Scenario parameters … are caller inputs or Truvian defaults, not observations", and `limitations` adds "A scenario is not a probability-weighted forecast…".

## 6. API reference

### 6.1 `ioIndustry` — `GET /intel/io/industry?q=…`

Input: `q` (required, ≤ 120 characters). Accepted aliases: `query`, `code`, `industry`, `name`.

Output fields:

| Field | Meaning |
|---|---|
| `answer`, `brief` | Plain-language answer (numbers and date first) and one sentence of ≤ 80 characters |
| `query` | The query as received |
| `matched` | `{code, name, match, via, anzsic_class, note}` — the chosen industry, how it matched (`code`, `name`, `alias`, `anzsic_class`, `code_prefix`), the alias term or ANZSIC descriptor used, the ANZSIC class `{code, name}` if any, and the classification sentence |
| `matches` | Up to 15 matching industries `{code, name, match, via}`, best first |
| `industry` | `code`, `name`, `total_output_aud_m` (Table 5 Australian production), `total_intermediate_use_aud_m`, `value_added_aud_m`, `compensation_of_employees_aud_m`, `employment {fte_thousand, fte, full_time_thousand, part_time_thousand}`, `final_demand_aud_m {households_fce, general_government_fce, private_gfcf, public_corporations_gfcf, general_government_gfcf, changes_in_inventories, exports, total}`, `type_i_output_multiplier`, `type_i_employment_multiplier_fte_per_aud_m`, `type_i_note` |
| `direct_suppliers` | Top 10 supplying industries by Table 6 direct requirement coefficient: `rank`, `code`, `name`, `direct_requirement_pct` (Table 6, $ per $100), `direct_requirement_aud_per_aud` (÷100), `flow_aud_m` (Table 5 flow), `total_requirement_pct` (Table 7), `is_self` |
| `main_customers` | Top 10 intermediate-use industries by Table 5 flow from this industry: `rank`, `code`, `name`, `flow_aud_m`, `share_of_output_pct`, `is_self` |
| `final_demand_components` | The seven Table 5 final-use columns: `key`, `abs_code` (Q1–Q7), `label`, `value_aud_m`, `share_of_final_uses_pct` |
| `total_final_uses_aud_m` | Table 5 total final uses of this industry's output |
| `anzsic_classes` | Every ANZSIC06 class the ABS concordance places in this IOIG: `{code, name}` |
| `common_names` | Everyday terms mapped to this IOIG: `{term, anzsic_code, anzsic_name}` |
| `classification_note` | One or two sentences on which IOIG holds the class and how many classes the IOIG covers |
| `method`, `assumptions`, `limitations` | As in section 5 |
| `sources` | Table 5, 6, 7, 20, concordance and release page: `name`, `url`, `status`, `http_status`, `value` (what it was used for), `sha256`, `downloaded_at`, `release_date` |
| `data` | Dataset name, catalogue number, release, release date, next release, classification, units, release and methodology URLs, ABS attribution |
| `read_at` | ISO UTC time the response was formed |

### 6.2 `ioImpact` — `GET|POST /intel/io/impact`

Input:

| Field | Type | Notes |
|---|---|---|
| `industry` (or `q`, `query`, `code`) | string | IOIG code or name; must resolve to exactly one industry |
| `loss_aud_m` | number > 0 | Direct output loss in AUD million; ≤ the industry's 2023-24 annual output. Mutually exclusive with `share`/`days` |
| `share` | number 0 < share ≤ 1 | Share of the industry's annual output lost; requires `days` |
| `days` | number 0 < days ≤ 3650 | Duration; `share × days / 365` ≤ 1 |
| `recapture` | number 0 ≤ r ≤ 1, default 0 | Share of the lost sales other businesses absorb |

Output fields:

| Field | Meaning |
|---|---|
| `answer`, `brief` | Plain-language answer and one sentence of ≤ 80 characters |
| `input` | The resolved input: `industry`, `industry_code`, `industry_name`, `loss_aud_m`, `share`, `days`, `recapture` |
| `matched`, `matches` | As in `ioIndustry` |
| `industry` | `code`, `name`, `total_output_aud_m`, `fte_thousand`, `type_i_output_multiplier`, `type_i_employment_multiplier_fte_per_aud_m`, `direct_intermediate_input_share_pct` (Table 5 intermediate use ÷ output) |
| `loss` | `gross_output_loss_aud_m`, `recapture`, `recaptured_aud_m`, `net_output_loss_aud_m`, `basis` (`{type: "loss_aud_m", loss_aud_m, arithmetic: null}` or `{type: "share_days", annual_output_aud_m, share, days, arithmetic}`) |
| `first_round` | `total_aud_m` (Σ Table 6 × net loss), `supplier_count`, `note`, `top_suppliers` (top 10 by first-round effect: `rank`, `code`, `name`, `direct_requirement_pct`, `direct_requirement_aud_per_aud`, `first_round_effect_aud_m`, `is_target`) |
| `total_output_effect` | `total_aud_m`, `direct_loss_aud_m`, `upstream_beyond_direct_aud_m`, `industries_with_effect`, `top_industries` (top 10: `rank`, `code`, `name`, `total_output_effect_aud_m`, `first_round_effect_aud_m`, `share_of_total_output_effect_pct`) |
| `by_industry` | All 115 industries, sorted by total effect: `code`, `name`, `total_output_effect_aud_m`, `first_round_effect_aud_m`, `share_of_total_output_effect_pct`, `is_target` |
| `employment_equivalent` | `direct_fte_years`, `indirect_fte_years`, `total_fte_years`, `direct_fte_per_aud_m`, `total_fte_per_aud_m`, `note` |
| `status_of_numbers` | `confirmed_from_abs`, `derived_by_truvian_from_abs`, `estimates_from_your_input`, `unknown` |
| `method`, `assumptions`, `limitations`, `sources`, `data`, `read_at` | As in section 5 |

Rounding: AUD million to 0.01; coefficients to 6 significant digits; multipliers to 4 significant digits; FTE-years to 0.1. Calculations use unrounded values; sums of rounded rows can differ from a rounded total by a few cents.

### 6.3 `ioScenarios` — `GET|POST /intel/io/scenarios`

Input: `industry` (or `q`, `query`, `code`); optional top-level `days`, `share`, `recapture` (baseline only); optional `best`, `baseline`, `worst` objects, each with any subset of `days`, `share`, `recapture` (unknown keys rejected). Each case must satisfy the same limits as `ioImpact` (`days` ≤ 3650, `share × days / 365` ≤ 1).

Output fields: `answer`, `brief`, `query`, `matched`, `matches`, `confirmed_facts {source, industry {code, name}, total_output_aud_m, fte_thousand, type_i_output_multiplier, type_i_employment_multiplier_fte_per_aud_m, direct_intermediate_input_share_pct, note}`, `cases` (best, baseline, worst in that order; each: `case`, `label`, `parameters {days, share, recapture}`, `parameters_source` (`default` or `caller`), `arithmetic`, `gross_output_loss_aud_m`, `recaptured_aud_m`, `net_output_loss_aud_m`, `first_round_supplier_total_aud_m`, `total_output_effect_aud_m`, `upstream_beyond_direct_aud_m`, `employment_equivalent {direct_fte_years, indirect_fte_years, total_fte_years}`, `top_affected_industries` (top 5: `rank`, `code`, `name`, `total_output_effect_aud_m`, `share_of_total_output_effect_pct`)), `ordering {best_le_baseline, baseline_le_worst, note}`, `default_parameters {values, note}`, `status_of_numbers`, `method`, `assumptions`, `limitations`, `sources`, `data`, `read_at`.

## 7. Captured examples

Captured on 2026-12-23 from the module (`node node_modules/tsx/dist/cli.mjs`, offline: the data is local). These are the actual responses. Long arrays are trimmed and marked with a string beginning `...`; `read_at` is the capture time. Each response also carries the full `method`, `assumptions`, `limitations`, `sources` and `data` listed in sections 5 and 6.

### Example 1 — `GET /intel/io/industry?q=supermarkets`

The everyday name resolves through ANZSIC06 class 4110 to IOIG 3901 Retail trade.

```json
{
  "answer": "IOIG 3901 Retail trade produced AUD 191,956.0 million of output in 2023-24 and employed 1,107.6 thousand full-time-equivalent people (ABS input-output tables, released 25 March 2026). Its largest direct supplier is Professional, scientific and technical services (6901): 6.21 cents per dollar of output (AUD 11,923.5 million of purchases). Its largest intermediate customer is Construction services (3201), buying AUD 3,841.6 million. Final demand is led by households final consumption expenditure at AUD 134,712.1 million of AUD 151,960.5 million total. Truvian's Type I output multiplier is 1.685 (each AUD 1 million of final demand supports AUD 1.685 million of Australian gross output across all industries) and the Type I employment multiplier is 7.561 FTE-years per AUD 1 million (derived from ABS Tables 7, 20 and 5; the ABS has not published multipliers since 1998-99). \"Supermarket and Grocery Stores\" is ANZSIC06 class 4110, which the ABS concordance places inside IOIG 3901 Retail trade; the 115-industry tables do not publish it as a separate industry.",
  "brief": "3901 Retail trade: AUD 191,956m output; Type I multiplier 1.685",
  "query": "supermarkets",
  "matched": {
    "code": "3901",
    "name": "Retail trade",
    "match": "alias",
    "via": "supermarket",
    "anzsic_class": {
      "code": "4110",
      "name": "Supermarket and Grocery Stores"
    },
    "note": "ANZSIC06 class 4110 Supermarket and Grocery Stores sits inside IOIG 3901 Retail trade in the ABS IOIG(2022) to ANZSIC06 concordance; the ABS 115-industry input-output tables do not publish Supermarket and Grocery Stores as a separate industry."
  },
  "matches": [
    {
      "code": "3901",
      "name": "Retail trade",
      "match": "alias",
      "via": "supermarket"
    }
  ],
  "industry": {
    "code": "3901",
    "name": "Retail trade",
    "total_output_aud_m": 191956,
    "total_intermediate_use_aud_m": 71057.7758,
    "value_added_aud_m": 114575,
    "compensation_of_employees_aud_m": 71894,
    "employment": {
      "fte_thousand": 1107.57,
      "fte": 1107570,
      "full_time_thousand": 733.246,
      "part_time_thousand": 748.647
    },
    "final_demand_aud_m": {
      "households_fce": 134712.0833,
      "general_government_fce": 5037.9823,
      "private_gfcf": 3974.7936,
      "public_corporations_gfcf": 190.4244,
      "general_government_gfcf": 819.1214,
      "changes_in_inventories": 5.2616,
      "exports": 7220.7847,
      "total": 151960.4513
    },
    "type_i_output_multiplier": 1.685,
    "type_i_employment_multiplier_fte_per_aud_m": 7.561,
    "type_i_note": "Type I multipliers are Truvian derivations, not ABS figures: the ABS has not published input-output multipliers since 1998-99. Output multiplier = column sum of ABS Table 7 / 100 (dollars of Australian gross output per dollar of final demand). Employment multiplier = sum over industries of (Table 20 FTE x 1000 / Table 5 Australian production) x Table 7 / 100 (FTE per AUD 1 million of final demand, direct plus indirect)."
  },
  "direct_suppliers": [
    {
      "rank": 1,
      "code": "6901",
      "name": "Professional, scientific and technical services",
      "direct_requirement_pct": 6.21157,
      "direct_requirement_aud_per_aud": 0.0621157,
      "flow_aud_m": 11923.48,
      "total_requirement_pct": 11.3766,
      "is_self": false
    },
    {
      "rank": 2,
      "code": "6702",
      "name": "Non-residential property operators and real estate services",
      "direct_requirement_pct": 5.62333,
      "direct_requirement_aud_per_aud": 0.0562333,
      "flow_aud_m": 10794.32,
      "total_requirement_pct": 7.53338,
      "is_self": false
    },
    {
      "rank": 3,
      "code": "3301",
      "name": "Wholesale trade",
      "direct_requirement_pct": 2.05702,
      "direct_requirement_aud_per_aud": 0.0205702,
      "flow_aud_m": 3948.57,
      "total_requirement_pct": 3.26795,
      "is_self": false
    },
    "... 7 more suppliers (top 10 in the response)"
  ],
  "main_customers": [
    {
      "rank": 1,
      "code": "3201",
      "name": "Construction services",
      "flow_aud_m": 3841.56,
      "share_of_output_pct": 2.00127,
      "is_self": false
    },
    {
      "rank": 2,
      "code": "3901",
      "name": "Retail trade",
      "flow_aud_m": 3291.81,
      "share_of_output_pct": 1.71488,
      "is_self": true
    },
    {
      "rank": 3,
      "code": "4601",
      "name": "Road transport",
      "flow_aud_m": 2402.22,
      "share_of_output_pct": 1.25144,
      "is_self": false
    },
    "... 7 more customers (top 10 in the response)"
  ],
  "final_demand_components": [
    {
      "key": "households_fce",
      "abs_code": "Q1",
      "label": "Households final consumption expenditure",
      "value_aud_m": 134712.08,
      "share_of_final_uses_pct": 88.6494
    },
    {
      "key": "general_government_fce",
      "abs_code": "Q2",
      "label": "General government final consumption expenditure",
      "value_aud_m": 5037.98,
      "share_of_final_uses_pct": 3.31532
    },
    {
      "key": "private_gfcf",
      "abs_code": "Q3",
      "label": "Private gross fixed capital formation",
      "value_aud_m": 3974.79,
      "share_of_final_uses_pct": 2.61568
    },
    {
      "key": "public_corporations_gfcf",
      "abs_code": "Q4",
      "label": "Public corporations gross fixed capital formation",
      "value_aud_m": 190.42,
      "share_of_final_uses_pct": 0.125312
    },
    {
      "key": "general_government_gfcf",
      "abs_code": "Q5",
      "label": "General government gross fixed capital formation",
      "value_aud_m": 819.12,
      "share_of_final_uses_pct": 0.539036
    },
    {
      "key": "changes_in_inventories",
      "abs_code": "Q6",
      "label": "Changes in inventories",
      "value_aud_m": 5.26,
      "share_of_final_uses_pct": 0.00346248
    },
    {
      "key": "exports",
      "abs_code": "Q7",
      "label": "Exports of goods and services",
      "value_aud_m": 7220.78,
      "share_of_final_uses_pct": 4.75175
    }
  ],
  "total_final_uses_aud_m": 151960.4513,
  "anzsic_classes": [
    {
      "code": "3911",
      "name": "Car Retailing"
    },
    {
      "code": "3912",
      "name": "Motor Cycle Retailing"
    },
    {
      "code": "3913",
      "name": "Trailer and Other Motor Vehicle Retailing"
    },
    {
      "code": "3921",
      "name": "Motor Vehicle Parts Retailing"
    },
    "... 33 more ANZSIC06 classes"
  ],
  "common_names": [
    {
      "term": "supermarket",
      "anzsic_code": "4110",
      "anzsic_name": "Supermarket and Grocery Stores"
    },
    {
      "term": "supermarkets",
      "anzsic_code": "4110",
      "anzsic_name": "Supermarket and Grocery Stores"
    },
    {
      "term": "grocery store",
      "anzsic_code": "4110",
      "anzsic_name": "Supermarket and Grocery Stores"
    },
    {
      "term": "grocery stores",
      "anzsic_code": "4110",
      "anzsic_name": "Supermarket and Grocery Stores"
    },
    "... 47 more everyday terms"
  ],
  "classification_note": "ANZSIC06 class 4110 Supermarket and Grocery Stores sits inside IOIG 3901 Retail trade in the ABS IOIG(2022) to ANZSIC06 concordance; the ABS 115-industry input-output tables do not publish Supermarket and Grocery Stores as a separate industry. IOIG 3901 Retail trade covers 37 ANZSIC06 classes in the ABS concordance (36 besides 4110).",
  "method": "Read from the ABS Australian National Accounts: Input-Output Tables, 2023-24 financial year (cat. 5209.0.55.001, released 25 March 2026): industry output, final demand and flows from Table 5 (direct allocation of imports); direct requirement coefficients from Table 6; total requirement coefficients from Table 7; employment from Table 20; industry names and everyday ANZSIC06 names from the ABS IOIG(2022) to ANZSIC06 concordance. Type I multipliers are Truvian derivations, not ABS figures: the ABS has not published input-output multipliers since 1998-99. Output multiplier = column sum of ABS Table 7 / 100 (dollars of Australian gross output per dollar of final demand). Employment multiplier = sum over industries of (Table 20 FTE x 1000 / Table 5 Australian production) x Table 7 / 100 (FTE per AUD 1 million of final demand, direct plus indirect).",
  "assumptions": [
    "None beyond arithmetic on the ABS tables: the figures are as published or derived by the stated formulas. The multipliers carry the ABS caveats listed under limitations."
  ],
  "limitations": [
    "... 8 items: the ABS caveats listed in section 5.2 (identical text)"
  ],
  "sources": [
    {
      "name": "ABS Table 5. Industry by industry flow table (direct allocation of imports), 2023-24",
      "url": "https://www.abs.gov.au/statistics/economy/national-accounts/australian-national-accounts-input-output-tables/2023-24/520905500105.xlsx",
      "status": "ok",
      "http_status": 200,
      "value": "intermediate flows, final demand components, Australian production, primary inputs (AUD million)",
      "sha256": "158bb6273b29a12571627a942f73b79b63c69ef9e96d6b2f2b7add64152e516b",
      "downloaded_at": "2026-12-23T07:37:52Z",
      "release_date": "2026-03-25"
    },
    "... 5 more sources (all listed in full in the response)"
  ],
  "data": {
    "dataset": "ABS Australian National Accounts: Input-Output Tables, 2023-24 financial year",
    "catalogue_number": "5209.0.55.001",
    "release": "2023-24",
    "release_date": "2026-03-25",
    "next_release": "2027-03-24",
    "industry_classification": "IOIG(2022): 115 Input-Output Industry Groups (ANZSIC06 based)",
    "units": "AUD million at basic prices; coefficients in dollars per $100 of output; employment in thousand persons",
    "release_page": "https://www.abs.gov.au/statistics/economy/national-accounts/australian-national-accounts-input-output-tables/2023-24",
    "methodology_page": "https://www.abs.gov.au/methodologies/australian-national-accounts-input-output-tables-methodology/2023-24",
    "attribution": "Source: Australian Bureau of Statistics, Australian National Accounts: Input-Output Tables, 2023-24 financial year (cat. no. 5209.0.55.001), released 25 March 2026; ABS material is licensed under Creative Commons Attribution 4.0 International (CC BY 4.0). Type I multipliers are Truvian derivations from the ABS tables, not ABS figures."
  },
  "read_at": "2026-12-23T07:40:30.464Z"
}
```

### Example 2 — `GET /intel/io/impact?industry=supermarkets&loss_aud_m=180`

Supermarkets (Retail Trade) losing AUD 180 million of sales, no recapture.

```json
{
  "answer": "A net loss of AUD 180.00 million of sales in Retail trade (IOIG 3901) reduces Australian gross output by an estimated AUD 303.34 million: the AUD 180.00 million direct loss plus AUD 123.34 million of output in supplying industries (Truvian's Type I output multiplier 1.685, from ABS 2023-24 Tables 7, 20 and 5). The first round of supplier purchases is AUD 66.63 million across 113 industries. The employment equivalent is about 1,361.0 FTE-years: 1,038.6 in Retail trade and 322.4 in supplying industries (Type I employment multiplier 7.561 FTE per AUD 1 million). Largest total output effects: Retail trade (3901) AUD 184.08 million, Professional, scientific and technical services (6901) AUD 20.48 million, Non-residential property operators and real estate services (6702) AUD 13.56 million. These are modelled estimates from the national 2023-24 input-output structure, assuming fixed proportions and no price, supply, regional or recovery effects; they are not a forecast and not a measure of any specific incident.",
  "brief": "3901 Retail trade: est. AUD 303.34m total output effect",
  "input": {
    "industry": "supermarkets",
    "industry_code": "3901",
    "industry_name": "Retail trade",
    "loss_aud_m": 180,
    "share": null,
    "days": null,
    "recapture": 0
  },
  "matched": {
    "code": "3901",
    "name": "Retail trade",
    "match": "alias",
    "via": "supermarket",
    "anzsic_class": {
      "code": "4110",
      "name": "Supermarket and Grocery Stores"
    },
    "note": "ANZSIC06 class 4110 Supermarket and Grocery Stores sits inside IOIG 3901 Retail trade in the ABS IOIG(2022) to ANZSIC06 concordance; the ABS 115-industry input-output tables do not publish Supermarket and Grocery Stores as a separate industry."
  },
  "matches": [
    {
      "code": "3901",
      "name": "Retail trade",
      "match": "alias",
      "via": "supermarket"
    }
  ],
  "industry": {
    "code": "3901",
    "name": "Retail trade",
    "total_output_aud_m": 191956,
    "fte_thousand": 1107.57,
    "type_i_output_multiplier": 1.685,
    "type_i_employment_multiplier_fte_per_aud_m": 7.561,
    "direct_intermediate_input_share_pct": 37.0177
  },
  "loss": {
    "gross_output_loss_aud_m": 180,
    "recapture": 0,
    "recaptured_aud_m": 0,
    "net_output_loss_aud_m": 180,
    "basis": {
      "type": "loss_aud_m",
      "loss_aud_m": 180,
      "arithmetic": null
    }
  },
  "first_round": {
    "total_aud_m": 66.63,
    "supplier_count": 113,
    "note": "Direct requirement coefficient (Table 6) x net output loss, for each supplying industry: what the affected industry would have bought from that industry. The affected industry's purchases from itself appear with is_target true.",
    "top_suppliers": [
      {
        "rank": 1,
        "code": "6901",
        "name": "Professional, scientific and technical services",
        "direct_requirement_pct": 6.21157,
        "direct_requirement_aud_per_aud": 0.0621157,
        "first_round_effect_aud_m": 11.18,
        "is_target": false
      },
      {
        "rank": 2,
        "code": "6702",
        "name": "Non-residential property operators and real estate services",
        "direct_requirement_pct": 5.62333,
        "direct_requirement_aud_per_aud": 0.0562333,
        "first_round_effect_aud_m": 10.12,
        "is_target": false
      },
      {
        "rank": 3,
        "code": "3301",
        "name": "Wholesale trade",
        "direct_requirement_pct": 2.05702,
        "direct_requirement_aud_per_aud": 0.0205702,
        "first_round_effect_aud_m": 3.7,
        "is_target": false
      },
      "... 7 more suppliers in top_suppliers"
    ]
  },
  "total_output_effect": {
    "total_aud_m": 303.34,
    "direct_loss_aud_m": 180,
    "upstream_beyond_direct_aud_m": 123.34,
    "industries_with_effect": 113,
    "top_industries": [
      {
        "rank": 1,
        "code": "3901",
        "name": "Retail trade",
        "total_output_effect_aud_m": 184.08,
        "first_round_effect_aud_m": 3.09,
        "share_of_total_output_effect_pct": 60.6858
      },
      {
        "rank": 2,
        "code": "6901",
        "name": "Professional, scientific and technical services",
        "total_output_effect_aud_m": 20.48,
        "first_round_effect_aud_m": 11.18,
        "share_of_total_output_effect_pct": 6.75081
      },
      {
        "rank": 3,
        "code": "6702",
        "name": "Non-residential property operators and real estate services",
        "total_output_effect_aud_m": 13.56,
        "first_round_effect_aud_m": 10.12,
        "share_of_total_output_effect_pct": 4.47028
      },
      "... 7 more in top_industries; the full ranking is by_industry"
    ]
  },
  "by_industry": [
    {
      "code": "3901",
      "name": "Retail trade",
      "total_output_effect_aud_m": 184.08,
      "first_round_effect_aud_m": 3.09,
      "share_of_total_output_effect_pct": 60.6858,
      "is_target": true
    },
    {
      "code": "6901",
      "name": "Professional, scientific and technical services",
      "total_output_effect_aud_m": 20.48,
      "first_round_effect_aud_m": 11.18,
      "share_of_total_output_effect_pct": 6.75081,
      "is_target": false
    },
    {
      "code": "6702",
      "name": "Non-residential property operators and real estate services",
      "total_output_effect_aud_m": 13.56,
      "first_round_effect_aud_m": 10.12,
      "share_of_total_output_effect_pct": 4.47028,
      "is_target": false
    },
    {
      "code": "7210",
      "name": "Employment, travel agency and other administrative services",
      "total_output_effect_aud_m": 6.05,
      "first_round_effect_aud_m": 2.87,
      "share_of_total_output_effect_pct": 1.9959,
      "is_target": false
    },
    "... 111 more entries: all 115 industries, sorted by total_output_effect_aud_m"
  ],
  "employment_equivalent": {
    "direct_fte_years": 1038.6,
    "indirect_fte_years": 322.4,
    "total_fte_years": 1361,
    "direct_fte_per_aud_m": 5.77,
    "total_fte_per_aud_m": 7.561,
    "note": "FTE-years of employment supported by the lost output for one year: full-time equivalent persons (full-time + 50% part-time, ABS Table 20) per dollar of output held at the 2023-24 ratio. An estimate of the employment linked to that output, not a prediction of layoffs."
  },
  "status_of_numbers": {
    "confirmed_from_abs": [
      "industry output, intermediate use, final demand components and primary inputs (Table 5, 2023-24)",
      "direct requirement coefficients (Table 6) and total requirement coefficients (Table 7)",
      "employment, full-time equivalent (Table 20)",
      "ANZSIC06 class to IOIG mapping (ABS IOIG(2022) to ANZSIC06 concordance)"
    ],
    "derived_by_truvian_from_abs": [
      "Type I output multiplier and Type I employment multiplier (arithmetic on Tables 7, 20 and 5; the ABS publishes no multipliers)"
    ],
    "estimates_from_your_input": [
      "the gross output loss (your scenario input, or annual output x share x days / 365)",
      "the recapture adjustment",
      "first-round supplier effects (Table 6 direct requirement coefficient x net loss)",
      "total output effect by industry (Table 7 total requirement coefficient x net loss)",
      "employment equivalent in FTE-years"
    ],
    "unknown": [
      "which firms actually supply the affected business or absorb its lost sales",
      "price, substitution, capacity, insurance and recovery effects",
      "regional, firm-level and product-level detail",
      "whether the incident lasts as long, or loses as much, as the scenario assumes"
    ]
  },
  "method": "First-round supplier effects: ABS Table 6 direct requirement coefficient (dollars of supplier output per dollar of the a ... (full text in section 5.2)",
  "assumptions": [
    "... 11 items: the assumptions listed in section 5.2 (identical text)"
  ],
  "limitations": [
    "... 8 items: the limitations listed in section 5.2 (identical text)"
  ],
  "sources": [
    {
      "name": "ABS Table 5. Industry by industry flow table (direct allocation of imports), 2023-24",
      "url": "https://www.abs.gov.au/statistics/economy/national-accounts/australian-national-accounts-input-output-tables/2023-24/520905500105.xlsx",
      "status": "ok",
      "http_status": 200,
      "value": "intermediate flows, final demand components, Australian production, primary inputs (AUD million)",
      "sha256": "158bb6273b29a12571627a942f73b79b63c69ef9e96d6b2f2b7add64152e516b",
      "downloaded_at": "2026-12-23T07:37:52Z",
      "release_date": "2026-03-25"
    },
    {
      "name": "ABS Table 6. Direct requirement coefficients (direct allocation of imports), 2023-24",
      "url": "https://www.abs.gov.au/statistics/economy/national-accounts/australian-national-accounts-input-output-tables/2023-24/520905500106.xlsx",
      "status": "ok",
      "http_status": 200,
      "value": "direct requirement coefficients (Table 6, $ per $100 of output)",
      "sha256": "c6548af0c27756b8f4eec3af783be0885443b2cef1c139de462447a838da2a0f",
      "downloaded_at": "2026-12-23T07:37:52Z",
      "release_date": "2026-03-25"
    },
    "... 3 more sources (all listed in full in the response)"
  ],
  "data": {
    "dataset": "ABS Australian National Accounts: Input-Output Tables, 2023-24 financial year",
    "catalogue_number": "5209.0.55.001",
    "release": "2023-24",
    "release_date": "2026-03-25",
    "next_release": "2027-03-24",
    "industry_classification": "IOIG(2022): 115 Input-Output Industry Groups (ANZSIC06 based)",
    "units": "AUD million at basic prices; coefficients in dollars per $100 of output; employment in thousand persons",
    "release_page": "https://www.abs.gov.au/statistics/economy/national-accounts/australian-national-accounts-input-output-tables/2023-24",
    "methodology_page": "https://www.abs.gov.au/methodologies/australian-national-accounts-input-output-tables-methodology/2023-24",
    "attribution": "Source: Australian Bureau of Statistics, Australian National Accounts: Input-Output Tables, 2023-24 financial year (cat. no. 5209.0.55.001), released 25 March 2026; ABS material is licensed under Creative Commons Attribution 4.0 International (CC BY 4.0). Type I multipliers are Truvian derivations from the ABS tables, not ABS figures."
  },
  "read_at": "2026-12-23T07:40:30.466Z"
}
```

### Example 3 — `GET /intel/io/impact?industry=3901&share=0.05&days=7`

A 7-day loss of 5% of Retail trade's annual output; the arithmetic is shown in `loss.basis.arithmetic` and in `answer`.

```json
{
  "answer": "A 7-day loss of 5% of Retail trade's 2023-24 output (AUD 191,956.00 million x 0.05 x 7 / 365 = AUD 184.07 million gross) reduces Australian gross output by an estimated AUD 310.19 million: the AUD 184.07 million direct loss plus AUD 126.13 million of output in supplying industries (Truvian's Type I output multiplier 1.685, from ABS 2023-24 Tables 7, 20 and 5). The first round of supplier purchases is AUD 68.14 million across 113 industries. The employment equivalent is about 1,391.7 FTE-years: 1,062.1 in Retail trade and 329.7 in supplying industries (Type I employment multiplier 7.561 FTE per AUD 1 million). Largest total output effects: Retail trade (3901) AUD 188.24 million, Professional, scientific and technical services (6901) AUD 20.94 million, Non-residential property operators and real estate services (6702) AUD 13.87 million. These are modelled estimates from the national 2023-24 input-output structure, assuming fixed proportions and no price, supply, regional or recovery effects; they are not a forecast and not a measure of any specific incident.",
  "brief": "3901 Retail trade: est. AUD 310.19m total output effect",
  "input": {
    "industry": "3901",
    "industry_code": "3901",
    "industry_name": "Retail trade",
    "loss_aud_m": null,
    "share": 0.05,
    "days": 7,
    "recapture": 0
  },
  "matched": {
    "code": "3901",
    "name": "Retail trade",
    "match": "code",
    "via": "3901",
    "anzsic_class": null,
    "note": null
  },
  "matches": "... (same field as example 2; omitted here for length)",
  "industry": {
    "code": "3901",
    "name": "Retail trade",
    "total_output_aud_m": 191956,
    "fte_thousand": 1107.57,
    "type_i_output_multiplier": 1.685,
    "type_i_employment_multiplier_fte_per_aud_m": 7.561,
    "direct_intermediate_input_share_pct": 37.0177
  },
  "loss": {
    "gross_output_loss_aud_m": 184.07,
    "recapture": 0,
    "recaptured_aud_m": 0,
    "net_output_loss_aud_m": 184.07,
    "basis": {
      "type": "share_days",
      "annual_output_aud_m": 191956,
      "share": 0.05,
      "days": 7,
      "arithmetic": "AUD 191,956.00 million x 0.05 x 7 / 365 = AUD 184.07 million"
    }
  },
  "first_round": "... (same field as example 2; omitted here for length)",
  "total_output_effect": {
    "total_aud_m": 310.19,
    "direct_loss_aud_m": 184.07,
    "upstream_beyond_direct_aud_m": 126.13,
    "industries_with_effect": 113,
    "top_industries": [
      {
        "rank": 1,
        "code": "3901",
        "name": "Retail trade",
        "total_output_effect_aud_m": 188.24,
        "first_round_effect_aud_m": 3.16,
        "share_of_total_output_effect_pct": 60.6858
      },
      {
        "rank": 2,
        "code": "6901",
        "name": "Professional, scientific and technical services",
        "total_output_effect_aud_m": 20.94,
        "first_round_effect_aud_m": 11.43,
        "share_of_total_output_effect_pct": 6.75081
      },
      "... 8 more (same as example 2)"
    ]
  },
  "by_industry": "... (same field as example 2; omitted here for length)",
  "employment_equivalent": {
    "direct_fte_years": 1062.1,
    "indirect_fte_years": 329.7,
    "total_fte_years": 1391.7,
    "direct_fte_per_aud_m": 5.77,
    "total_fte_per_aud_m": 7.561,
    "note": "FTE-years of employment supported by the lost output for one year: full-time equivalent persons (full-time + 50% part-time, ABS Table 20) per dollar of output held at the 2023-24 ratio. An estimate of the employment linked to that output, not a prediction of layoffs."
  },
  "status_of_numbers": "... (same field as example 2; omitted here for length)",
  "method": "... (same field as example 2; omitted here for length)",
  "assumptions": "... (same field as example 2; omitted here for length)",
  "limitations": "... (same field as example 2; omitted here for length)",
  "sources": "... (same field as example 2; omitted here for length)",
  "data": "... (same field as example 2; omitted here for length)",
  "read_at": "2026-12-23T07:40:30.467Z"
}
```

### Example 4 — `GET /intel/io/scenarios?industry=Retail+trade`

The same case under the default best / baseline / worst parameters (baseline = example 3).

```json
{
  "answer": "For Retail trade (IOIG 3901), the baseline case (7 days, 5% of annual output, 0% recapture) gives an estimated total Australian output effect of AUD 310.19 million (net output loss AUD 184.07 million x Type I output multiplier 1.685) and 1,391.7 FTE-years. The best case (3 days, 2% of annual output, 50% recapture) gives AUD 26.59 million and the worst case (21 days, 10% of annual output, 0% recapture) AUD 1,861.16 million. Case parameters are Truvian's illustrative defaults and are not predictions; the confirmed facts (ABS 2023-24 output of AUD 191,956.00 million, coefficients and Type I multipliers) are identical in every case. Estimates use the national 2023-24 input-output structure with fixed proportions and no price, supply-constraint, regional or recovery effects.",
  "brief": "3901 scenarios: AUD 26.6m best, 310.2m base, 1,861.2m worst",
  "query": "Retail trade",
  "matched": {
    "code": "3901",
    "name": "Retail trade",
    "match": "name",
    "via": null,
    "anzsic_class": null,
    "note": null
  },
  "matches": [
    {
      "code": "3901",
      "name": "Retail trade",
      "match": "name",
      "via": null
    }
  ],
  "confirmed_facts": {
    "source": "ABS Australian National Accounts: Input-Output Tables, 2023-24 financial year (cat. 5209.0.55.001), released 25 March 2026",
    "industry": {
      "code": "3901",
      "name": "Retail trade"
    },
    "total_output_aud_m": 191956,
    "fte_thousand": 1107.57,
    "type_i_output_multiplier": 1.685,
    "type_i_employment_multiplier_fte_per_aud_m": 7.561,
    "direct_intermediate_input_share_pct": 37.0177,
    "note": "These ABS-published figures and Truvian derivations from them are identical in every case; only the caller-visible case parameters and the effects computed from them change."
  },
  "cases": [
    {
      "case": "best",
      "label": "Best case",
      "parameters": {
        "days": 3,
        "share": 0.02,
        "recapture": 0.5
      },
      "parameters_source": "default",
      "arithmetic": "AUD 191,956.00 million x 0.02 x 3 / 365 = AUD 31.55 million; net of 50% recapture: AUD 15.78 million",
      "gross_output_loss_aud_m": 31.55,
      "recaptured_aud_m": 15.78,
      "net_output_loss_aud_m": 15.78,
      "first_round_supplier_total_aud_m": 5.84,
      "total_output_effect_aud_m": 26.59,
      "upstream_beyond_direct_aud_m": 10.81,
      "employment_equivalent": {
        "direct_fte_years": 91,
        "indirect_fte_years": 28.3,
        "total_fte_years": 119.3
      },
      "top_affected_industries": [
        {
          "rank": 1,
          "code": "3901",
          "name": "Retail trade",
          "total_output_effect_aud_m": 16.14,
          "share_of_total_output_effect_pct": 60.6858
        },
        {
          "rank": 2,
          "code": "6901",
          "name": "Professional, scientific and technical services",
          "total_output_effect_aud_m": 1.79,
          "share_of_total_output_effect_pct": 6.75081
        },
        "... 3 more of the top 5"
      ]
    },
    {
      "case": "baseline",
      "label": "Baseline",
      "parameters": {
        "days": 7,
        "share": 0.05,
        "recapture": 0
      },
      "parameters_source": "default",
      "arithmetic": "AUD 191,956.00 million x 0.05 x 7 / 365 = AUD 184.07 million",
      "gross_output_loss_aud_m": 184.07,
      "recaptured_aud_m": 0,
      "net_output_loss_aud_m": 184.07,
      "first_round_supplier_total_aud_m": 68.14,
      "total_output_effect_aud_m": 310.19,
      "upstream_beyond_direct_aud_m": 126.13,
      "employment_equivalent": {
        "direct_fte_years": 1062.1,
        "indirect_fte_years": 329.7,
        "total_fte_years": 1391.7
      },
      "top_affected_industries": [
        {
          "rank": 1,
          "code": "3901",
          "name": "Retail trade",
          "total_output_effect_aud_m": 188.24,
          "share_of_total_output_effect_pct": 60.6858
        },
        {
          "rank": 2,
          "code": "6901",
          "name": "Professional, scientific and technical services",
          "total_output_effect_aud_m": 20.94,
          "share_of_total_output_effect_pct": 6.75081
        },
        "... 3 more of the top 5"
      ]
    },
    {
      "case": "worst",
      "label": "Worst case",
      "parameters": {
        "days": 21,
        "share": 0.1,
        "recapture": 0
      },
      "parameters_source": "default",
      "arithmetic": "AUD 191,956.00 million x 0.1 x 21 / 365 = AUD 1,104.40 million",
      "gross_output_loss_aud_m": 1104.4,
      "recaptured_aud_m": 0,
      "net_output_loss_aud_m": 1104.4,
      "first_round_supplier_total_aud_m": 408.83,
      "total_output_effect_aud_m": 1861.16,
      "upstream_beyond_direct_aud_m": 756.76,
      "employment_equivalent": {
        "direct_fte_years": 6372.3,
        "indirect_fte_years": 1977.9,
        "total_fte_years": 8350.2
      },
      "top_affected_industries": [
        {
          "rank": 1,
          "code": "3901",
          "name": "Retail trade",
          "total_output_effect_aud_m": 1129.46,
          "share_of_total_output_effect_pct": 60.6858
        },
        {
          "rank": 2,
          "code": "6901",
          "name": "Professional, scientific and technical services",
          "total_output_effect_aud_m": 125.64,
          "share_of_total_output_effect_pct": 6.75081
        },
        "... 3 more of the top 5"
      ]
    }
  ],
  "ordering": {
    "best_le_baseline": true,
    "baseline_le_worst": true,
    "note": "The three cases are ordered as labelled: best <= baseline <= worst in total output effect."
  },
  "default_parameters": {
    "values": {
      "best": {
        "days": 3,
        "share": 0.02,
        "recapture": 0.5
      },
      "baseline": {
        "days": 7,
        "share": 0.05,
        "recapture": 0
      },
      "worst": {
        "days": 21,
        "share": 0.1,
        "recapture": 0
      }
    },
    "note": "Illustrative assumptions chosen by Truvian to show a range: best = 3 days, 2% of annual output lost, 50% recapture; baseline = 7 days, 5% of annual output lost, no recapture; worst = 21 days, 10% of annual output lost, no recapture. They are not predictions, forecasts, ABS figures or estimates of any specific incident. Override any case with best / baseline / worst objects ({days, share, recapture}); top-level days, share and recapture override the baseline case only."
  },
  "status_of_numbers": "... (as example 2)",
  "method": "First-round supplier effects: ABS Table 6 direct requirement coefficient (dollars of supplier output per dollar of the a ... (full text in section 5.3)",
  "assumptions": [
    "... 12 items: the 11 assumptions of section 5.2 plus the scenario-parameters assumption"
  ],
  "limitations": [
    "... 9 items: the 8 limitations of section 5.2 plus the \"not a probability-weighted forecast\" item"
  ],
  "sources": [
    {
      "name": "ABS Table 5. Industry by industry flow table (direct allocation of imports), 2023-24",
      "url": "https://www.abs.gov.au/statistics/economy/national-accounts/australian-national-accounts-input-output-tables/2023-24/520905500105.xlsx",
      "status": "ok",
      "http_status": 200,
      "value": "intermediate flows, final demand components, Australian production, primary inputs (AUD million)",
      "sha256": "158bb6273b29a12571627a942f73b79b63c69ef9e96d6b2f2b7add64152e516b",
      "downloaded_at": "2026-12-23T07:37:52Z",
      "release_date": "2026-03-25"
    },
    "... 4 more sources (all listed in full in the response)"
  ],
  "data": {
    "dataset": "ABS Australian National Accounts: Input-Output Tables, 2023-24 financial year",
    "catalogue_number": "5209.0.55.001",
    "release": "2023-24",
    "release_date": "2026-03-25",
    "next_release": "2027-03-24",
    "industry_classification": "IOIG(2022): 115 Input-Output Industry Groups (ANZSIC06 based)",
    "units": "AUD million at basic prices; coefficients in dollars per $100 of output; employment in thousand persons",
    "release_page": "https://www.abs.gov.au/statistics/economy/national-accounts/australian-national-accounts-input-output-tables/2023-24",
    "methodology_page": "https://www.abs.gov.au/methodologies/australian-national-accounts-input-output-tables-methodology/2023-24",
    "attribution": "Source: Australian Bureau of Statistics, Australian National Accounts: Input-Output Tables, 2023-24 financial year (cat. no. 5209.0.55.001), released 25 March 2026; ABS material is licensed under Creative Commons Attribution 4.0 International (CC BY 4.0). Type I multipliers are Truvian derivations from the ABS tables, not ABS figures."
  },
  "read_at": "2026-12-23T07:40:30.468Z"
}
```

## 8. How answers are verified

**Build time** (section 3): the parsed tables are checked against each other and against the ABS-published values; the Leontief inverse is recomputed independently and compared with Table 7. A failed check stops the build and is recorded in `provenance.json`.

**Test time**: `node node_modules/tsx/dist/cli.mjs src/scripts/test-io.ts` runs 101 offline checks: the Python builder's fixture-XLSX self-test; shapes and provenance fields; Table 6 × output = Table 5; L = I + A·L; independent recomputation of both multipliers from the JSON; the examples and edge cases above (matching paths, ambiguity, 400/404, recapture, share × days arithmetic, ordering flags, determinism, brief length, no `undefined`/`NaN`); and a sweep of all 115 industries through all three handlers. `LIVE=1` adds 7 checks: each of the five ABS XLSX files is fetched again and its sha256 must equal `provenance.json` (if the ABS has reissued a file, the test says to rebuild), and the release and methodology pages must still show the 2023-24 release, the 25/03/2026 date and the multipliers statement. Both modes were run on 2026-12-23: `all 101 checks passed` offline and `all 108 checks passed` with `LIVE=1`.

**By a caller, without running code**: every effect is one coefficient times the net loss, and both inputs are in the response.

* Example 2: net loss = 180 (no recapture). Output multiplier for 3901 = 1.685 (column sum of Table 7 ÷ 100). Total output effect = 180 × 1.6852 = **303.34**. Upstream beyond the direct loss = 303.34 − 180 = **123.34**. First round = 180 × (Table 6 column 3901 sum ÷ 100 = 0.37018) = **66.63**; the largest single supplier is 6901 at 6.21157% → 180 × 0.0621157 = **11.18**. Direct FTE-years = 180 × (Table 20 FTE 1,107.57 thousand × 1000 ÷ Table 5 output 191,956 $m = 5.7700 FTE per $1m) = **1,038.6**; total = 180 × 7.5608 = **1,361.0**; indirect = **322.4**.
* Example 3: 191,956 × 0.05 × 7 ÷ 365 = **184.07** gross; 184.07 × 1.6852 = **310.19**.
* The ABS XLSX files can be checked directly against the sha256 values in `provenance.json` and section 3; the cells behind any number are the named row and column of Tables 5, 6, 7 and 20.

## 9. Known limitations and unresolved issues

* **Routes.** `src/live/miner.ts` mounts the handlers at `/intel/io/…` and again at `/intel/asx/io/…`, where 7052 declares them. The handler contract is a plain object in, response object out, with `LiveInputError` / `LiveNotFoundError` thrown for the server's error mapper.
* **Not a forecast, and not a causal claim.** The model is a static accounting identity on 2023-24 national tables. It does not know which suppliers a specific firm uses, which other businesses absorb lost sales, or how prices, inventories, insurance, capacity, substitution, government support or recovery respond. ABS itself says multipliers are likely to overstate impacts.
* **National, annual, 115-industry averages.** No state, city, firm or product detail; a store network or a single distribution centre is represented by the whole industry's input structure. An IOIG such as Retail trade mixes supermarkets with car dealers, fuel retailing and pharmacies.
* **Recapture is a caller assumption.** It is treated as absorbed by other Australian businesses with the same input structure, so it produces no upstream effect; if the absorbing businesses buy differently, the true effect differs.
* **Linear in the loss and in time.** `share × days / 365` spreads the loss evenly at the annual average rate; effects are capped at one year's output (`share × days / 365` ≤ 1, `loss_aud_m` ≤ annual output, `days` ≤ 3650). No recovery, restocking or catch-up spending.
* **Type I only.** No induced household consumption (Type II) and no budget constraints.
* **Direct allocation of imports.** Imports are primary inputs with fixed 2023-24 shares; the effects count Australian industry output only.
* **Ambiguous everyday names.** `electricity` (2601 or 2605), `food` (resolves to 4501 Food and beverage services, with the alternatives listed in `matches`), `clothing` (resolves to 1305 Clothing manufacturing) and similar words reflect real ambiguity in the 115-industry classification; `ioImpact` and `ioScenarios` answer 400 when two industries tie within 5 points, and a single top-ranked industry is used otherwise. Company names are never mapped.
* **ABS Data API.** `data.api.abs.gov.au` answered 503 during recon on 2026-12-23 ("expected to be back online from 9am 4 January 2027 AEDT"); the capability does not use it and reads only the static XLSX files, which returned 200.
* **Source-date and classification details** (section 3): concordance header says 26 March 2026 vs release page 25 March 2026; IOIGs 1203/1204 merged into 1205 in the tables but not in the concordance; ANZSIC class 6711 appears in two IOIGs (6700, 6701); Table 5's 2301 name contains a line break in the ABS file, collapsed to one space.
* **Next release.** The ABS will publish the 2024-25 tables on 24 March 2027 and will then switch to the SNA2008 transport-margin treatment (the 2023-24 tables keep the SNA1968 adjustment, $46.8 billion). Rebuild with `build_abs_io.py --download` and check `provenance.json`; the module's data path and validation are tied to `2023-24`.
* **English only**, and the alias list is a curated set of everyday Australian terms (161 entries); other terms are still found through the ABS ANZSIC06 class descriptors, and any missing everyday term can be added to `ALIASES` in the builder (the build rejects a term whose ANZSIC class is not in the ABS concordance).

## 10. Licensing and terms

* **Source**: Australian Bureau of Statistics, *Australian National Accounts: Input-Output Tables, 2023-24 financial year* (cat. no. 5209.0.55.001). The ABS website states that material on it is provided under a **Creative Commons Attribution 4.0 International (CC BY 4.0)** licence, except for the Commonwealth Coat of Arms, the ABS logo, trade-mark material, unit record data, third-party content and listed sub-brands; the XLSX files carry "© Commonwealth of Australia 2026". Reuse requires attribution. Every response carries it in `data.attribution`: *"Source: Australian Bureau of Statistics, Australian National Accounts: Input-Output Tables, 2023-24 financial year (cat. no. 5209.0.55.001), released 25 March 2026; ABS material is licensed under Creative Commons Attribution 4.0 International (CC BY 4.0). Type I multipliers are Truvian derivations from the ABS tables, not ABS figures."* `sources` lists each ABS table with its URL.
* **ABS disclaimer**: the ABS does not warrant the accuracy of the data and the tables are estimates compiled with modelling; the caveats in section 5 are the ABS's own.
* **Access**: static files on `www.abs.gov.au`, no API key, no sign-up, no bot-protection circumvention; requests use the User-Agent `Truvian intelligence (+https://truvian.xyz)`.
* **Truvian's additions** (`aliases.json`, the derived multipliers, the impact and scenario arithmetic, the JSON matrices) are Truvian's own work built on the ABS tables and inherit the CC BY 4.0 attribution requirement for the underlying ABS data.

## 11. Supply chains, situation reading and spillover (added 28 Dec 2026)

Built for the Cascade asks of 28 Dec: let anyone describe their own circumstances in plain words, follow dependencies in both directions without stopping at the third order, show substitution pressure between providers, and quantify where the tables allow it. All four routes are deterministic (no network calls, no model) and run in 10-20 ms.

| Route | Input | Answers |
|---|---|---|
| `/io/situation` (POST through Telegraph, so the words travel in the body; GET also works on the public route) | `text` (the person's own words); optional `grow_or_sell`, `activity_kind` (answers to follow-up questions) | What they sell, the services they use, suppliers at every order, who buys from them, a watchlist, and follow-up questions where the words fit more than one industry |
| `/io/chain` | `industry` | Every order upstream and downstream until a further order adds under 0.5% of what remains; hidden dependencies (50% or more indirect) flagged; imports per dollar |
| `/io/paths` | `from`, `to`; optional `loss_aud_m` | Total link from Table 7, split into direct and indirect and by chain length, the strongest chains step by step, the reverse link, and a loss example |
| `/io/spillover` | `industry`; optional `share`, `recapture`, `spare`, `days` (top level or per case) | Extra work on the other providers when one stops, the part served on time, backlog and days to clear it, output lost where work cannot move (passed through Table 7), and who feels it |

**How words become industries.** Two passes. First, the ABS IOIG names, ANZSIC class names and 189 checked everyday-name entries (1,184 terms, such as "roadside stall", "truckie", "FedEx", "GoDaddy", "Shopify", "laundromat"), each checked by `refresh_io_aliases.py` to sit in the IOIG the ABS concordance gives for its ANZSIC class. Second, for words left over, the 4,449 primary activities the ABS lists under the 506 ANZSIC 2006 Rev 2.0 classes (taken from the Internet Archive copy of the ABS publication of 6 Jan 2026, sha256 recorded in the JSON, because the ABS site is offline until 4 Jan 2027). Words after "on", "via", "by", "use" and similar are read as services the person uses, not their own work. Place and country names are set aside first (so "Gold Coast" is not gold mining). Products named with a shop are read as what the shop sells, and retail is measured as a margin, as the ABS does. When a product could be grown or bought in, or an activity fits several kinds, the answer asks instead of guessing.

**How chains are counted.** With A from Table 6 (supplier i per dollar of buyer j), chains of exactly n steps sum to (A^n); their sum over all n is the Leontief inverse in Table 7, which the tests check order by order. Strongest chains are found by depth-first search over A, keeping chains that carry at least 0.2% of the link, up to 8 steps. Imports are outside the chains (Table 7 is domestic); imports per dollar are shown beside them.

**Spillover arithmetic.** With the stopped provider's share s, the share of its customers who move r, the others' spare capacity c and the outage length d days: extra work on the others is s·r/(1−s); work beyond c becomes backlog, (extra−c)·d days of normal work, cleared at c a day. Work that does not move, s·(1−r) of the industry's output over d days, is a lost-output event passed through Table 7. Default cases: best s 0.1, r 0.8, c 0.15, d 2; baseline 0.3, 0.7, 0.1, 5; worst 0.5, 0.6, 0.05, 14. They are illustrative assumptions, stated in every answer, and the caller can replace any of them.

**Captured answers (production, 28 Dec 2026).**

* `situation?text=I sell apples and use FedEx`: Other agriculture ("apples"), using Postal and courier pick-up and delivery ("fedex"); 83.54 cents of other industries' output per dollar across 8 orders, largest Agriculture, forestry and fishing support services (12.85 cents); asks "Do you grow what you sell, or buy it in to sell?" and the state.
* `situation?text=online store hosted on GoDaddy`: Retail trade ("online store"), using Internet service providers, internet publishing and broadcasting, websearch portals and data processing ("godaddy"), 1.02 cents per dollar directly; asks the state.
* `situation?text=truck driver Sydney to Melbourne`: Road transport, in New South Wales and Victoria; 79.87 cents per dollar across 7 orders, 13 cents imported directly; 55% of output goes to final buyers.
* `paths?from=telecommunications&to=retail&loss_aud_m=10`: 2.5 cents of telecommunications per dollar of retail, 1.48 direct and 1.01 indirect (40.6%); by chain length 1 step 59.4%, 2 steps 24.5%, 3 steps 9.2%, 4 steps 3.8%; a A$10m retail loss cuts telecommunications output by about A$0.25m.
* `spillover?industry=postal`: baseline, other providers' work rises 30% against 10% spare capacity, about 33% of moved work served on time, 1 day of backlog taking about 10 days to clear; work that does not move (A$30.65m) passes upstream as A$61.44m; best case 8.9% more work, within capacity; worst 60%, 7.7 days of backlog.

**Measured on unseen descriptions.** `eval-situation.ts` holds two sets of 25 descriptions written before the matcher saw them. First sight: 15 of 25 and 16 of 25. After fixes that were general (verbs, places, use cues, compounds), not per-example: 22 and 21. Remaining misses are listed in the script header (e.g. "coffee van", "racehorses", "t-shirts").

**What a business buys in (added 29 Dec 2026).** A paid ask on 29 Dec ("I run a small plumbing business in Brisbane and buy pipes and fittings from a hardware wholesaler") read the pipes and fittings as things the plumber sells, and "pipes" as tobacco pipes. Three general changes fixed it (commits `0ecd021`, `4eaaf41`):
* a phrase is bought in when the nearest earlier verb in its sentence is one of buying (buy, purchase, order, source), up to the next verb of the person's own work; importing stays the person's own trade;
* the rest of the sentence is read against each candidate ANZSIC class's title ("plumbing" names Plumbing Goods Wholesaling, not Cigarette and Tobacco Product Manufacturing);
* a bought good is the class that makes or grows it, weighted by how many of the class's published activities name the word ("cable" is five activities of Electric Cable and Wire Manufacturing and one of Rope, Cordage and Twine).

A third set of 15 descriptions of buying, written with expected IOIGs before its first run, scored 0 of 15 with the 28 Dec reader and 8 of 15 with the new one; sets 1 and 2 are unchanged at 22 and 21. Its misses are mostly about the person's own work, not about what they buy (a builder read as wholesale trade, a boat builder as motor vehicles, a hair salon as health care), and a two-word good such as "copper pipe" is still read word by word.

**Limits.** National industry averages for 2023-24, not facts about one business or region; no capacity data exists in the tables, so spillover capacity is an assumption; the tables do not separate firms within an industry, so "one provider stops" is modelled as a share of the industry.

