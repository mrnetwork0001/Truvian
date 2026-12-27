# Regulatory obligations — Australian critical-infrastructure classification and cyber-incident reporting

Package: `regulatory-obligations` (Cascade). Module: `src/live/soci.ts`. Tests: `src/scripts/test-soci.ts`.

This is a deterministic rule table of Australian critical-infrastructure classification and cyber-incident reporting duties, for Cascade's enterprise and government exposure views. It answers two questions: which of the 11 critical infrastructure sectors and 22 deemed asset classes in the Security of Critical Infrastructure Act 2018 an entity or asset description points to, and which reporting or program regimes may apply to it after an incident of a stated type.

It is general information only, not legal advice. Whether a given asset is a critical infrastructure asset depends on the definitions in the Act, the rules made under it and any declaration by the Minister (s 51), and the Register of Critical Infrastructure Assets is not public (s 22). Every response says so in `answer` and in `disclaimer`.

## Telegraph intent

None. No Telegraph intent in the Season II list fits a static legal rule table. Since 27 Dec 2026 both routes are declared as endpoints of miner 7052 (`/soci/sectors`, `/soci/classify`, served at `/intel/asx/soci/*`; updateMiner tx `0x76c51fd7f3aed63320bf0191f2b071b9cf8ff8245deb84610911cd41094bf8b2`), so they can be called through Telegraph as direct endpoint calls. 7052's scored answer stays `/price`.

## How to call it

Public route (once wired into the live miner and nginx):

- `GET https://truth.truvian.xyz/intel/soci/sectors` (optional `?sector=food and grocery`) — the 11 sectors and their asset classes.
- `GET|POST https://truth.truvian.xyz/intel/soci/classify` — which regimes may apply. GET takes query parameters; POST takes the same fields as a JSON body.

Handler exports in `src/live/soci.ts`:

- `sociSectors(input)` → the response object for `GET /intel/soci/sectors`
- `sociClassify(input)` → the response object for `GET|POST /intel/soci/classify`

Both are async: they take a plain object and resolve to the response object (so they fit the miner's `Promise<unknown>` route handlers with `await`). Invalid input throws (rejects with) `LiveInputError` (HTTP 400); a sector filter that matches no sector throws `LiveNotFoundError` (HTTP 404). No network call is made at request time and no 502 path exists: the rule table is compiled into the module from the legislation read on 2026-12-23.

Every response leads with `answer` (plain sentences, result first), then `brief` (one sentence, at most 80 characters), then structured fields, `sources` (each with its own value or status and URL), `method`, and `read_at` (ISO UTC, the time the legislation was read; it is a constant so identical input gives byte-identical output).

## Inputs

### `sociSectors`

| Field | Aliases | Meaning |
|---|---|---|
| `sector` | `query`, `q`, `name` | Optional. A sector name or key (`food and grocery`, `transport`, `energy`, `financial-services-markets`), or words that match a sector or an asset class (`bank` → financial services and markets; `port` → transport). Omit for all 11 sectors. No match → 404. |

### `sociClassify`

| Field | Aliases | Values | Notes |
|---|---|---|---|
| `sector` | `industry`, `industry_words`, `query`, `q` | free text | Sector or industry words, e.g. `supermarket retailer`, `bank`, `port operator`, `energy`. |
| `asset` | `asset_description`, `description`, `asset_class` | free text | An asset description, e.g. `distribution network supplying 40 supermarkets`. Joined with `sector` words before matching. At most 600 characters. |
| `entity_type` | `entity`, `organisation_type`, `organization_type` | `company` (default), `commonwealth_body`, `state_body`, `government_business_enterprise`, `individual`, `partnership`, `trust`, `unincorporated_association` | Aliases are accepted: `federal government department`, `federal_government_department`, `commonwealth department`, `agency` → `commonwealth_body`; `state government`, `territory government`, `local government`, `council` → `state_body`; `GBE` → `government_business_enterprise`; `business`, `corporation`, `pty ltd`, `retailer`, `bank`, `port operator` → `company`; `sole trader` → `individual`. When omitted it is treated as `company` and listed in `assumptions`. |
| `annual_turnover_aud` | `annual_turnover`, `turnover`, `turnover_aud` | number or string | Annual turnover in Australian dollars for the previous financial year: `50000000`, `"50000000"`, `"$50,000,000"`, `"50m"`, `"1.5b"`, `0`. When omitted the turnover tests are conditional and the missing fact is listed. |
| `incident_type` | `incident`, `incident_kind` | `ransomware_payment`, `data_breach`, `availability`, `integrity`, `other` | Aliases: `ransomware`/`ransom`/`ransom payment` → `ransomware_payment`; `breach`, `privacy breach`, `data leak`, `exfiltration` → `data_breach`; `outage`, `downtime`, `disruption`, `ddos` → `availability`; `tampering`, `modification`, `corruption` → `integrity`; `unknown`, `unspecified` → `other`. When omitted it is treated as `other` and listed in `assumptions`. |
| `carries_on_business_in_australia` | — | `yes`/`no` (or `true`/`false`) | Optional. For business entity types it is taken as `yes` when omitted (listed in `assumptions`); pass `no` for an entity that does not carry on a business in Australia, which removes the Cyber Security Act turnover limb. |

At least one of: sector/asset words, `entity_type`, or `incident_type` must be given; an empty request is a 400.

## Outputs

### `sociSectors`

| Field | Type | Meaning |
|---|---|---|
| `answer` | string | Result first, then how it was formed, then the disclaimer. |
| `brief` | string | ≤ 80 characters. |
| `sector_count` | number | 11 (or 1 when filtered). |
| `asset_class_count` | number | 22 (or the filtered sector's count). |
| `sectors[]` | array | `key`, `name` (as in s 8D), `paragraph` (`s 8D(a)` … `s 8D(k)`), `asset_class_count`, `note`, `asset_classes[]`. |
| `sectors[].asset_classes[]` | array | `key`, `name`, `definition` (section), `critical_infrastructure_asset` (s 9(1) paragraph), `deemed_sector_asset` (s 8E paragraph), `statutory_test` (plain-language test), `rules_threshold` (thresholds from the Definitions Rules and other instruments, or null), `responsible_entity` (s 12L subsection), and three objects `register_part2`, `cirmp_part2a`, `incident_reporting_part2b`, each with `applies_if_asset_is_ci_asset` (boolean), `basis` (rules reference) and `note`. |
| `legislation` | object | For each Act or instrument read: `name`, `id`, `compilation`, `compilation_date`, `registered`, `url`. |
| `disclaimer`, `not_legal_advice` | string, boolean | The disclaimer and `true`. |
| `method` | string | How the answer was formed. |
| `sources[]` | array | Each source with `name`, `url`, `status` (`read`, or `blocked: HTTP 403 …`), `value` (what it was used for) and `read_at` where read. |
| `read_at` | string | ISO UTC constant `2026-12-23T07:40:10.000Z`. |

### `sociClassify`

| Field | Type | Meaning |
|---|---|---|
| `answer` | string | Classification first, then each regime that applies or may apply (certain first), then the regimes that do not apply, then the disclaimer. |
| `brief` | string | ≤ 80 characters, e.g. `ransomware report applies; register may apply; CIRMP may apply`. |
| `query` | object | The normalised input: `words`, `entity_type`, `entity_type_stated`, `annual_turnover_aud`, `annual_turnover_stated`, `incident_type`, `incident_type_stated`, `carries_on_business_in_australia`, `carries_on_business_stated`. |
| `assumptions[]` | array of strings | Defaults applied because an input was not given. |
| `status_counts` | object | Regime ids grouped into `certain`, `conditional`, `does_not_apply`. |
| `soci_classification` | object | `status` (`conditional`, `does_not_apply`, or `not_determined` when no sector or asset words were given), `summary`, `sectors[]` (`key`, `name`, `paragraph`, `matched_terms`), `asset_classes[]`, `facts_missing[]`, `notes[]`. |
| `soci_classification.asset_classes[]` | array | `key`, `name`, `sector`, `sector_name`, `definition`, `critical_infrastructure_asset`, `deemed_sector_asset`, `responsible_entity`, `statutory_test`, `rules_threshold`, `matched_terms` (the keywords that matched), `matched_by` (`asset class keywords` or `sector name only`), `status` (always `conditional` for a candidate), `missing_facts[]`, `regimes` (the three application objects as above). |
| `regimes[]` | array of 5 | Always in this order: `soci_register`, `soci_cirmp`, `soci_incident_reporting`, `ransomware_payment_reporting`, `notifiable_data_breach`. Each has `id`, `name`, `status` (`certain`, `conditional`, `does_not_apply`), `applies` (`true`, `null`, `false`), `summary`, `basis`, `conditions[]`, `missing_facts[]`, `obligations[]`, `note`. |
| `regimes[].obligations[]` | array | Only for regimes that are not `does_not_apply`. Each obligation: `id`, `regime`, `requirement`, `legal_source`, `deadline` (or null for standing duties), `deadline_trigger`, `recipient` (or null), `penalty`, `applies_if`, `notes`. |
| `obligations[]` | array | Every obligation from every regime, flattened, with `regime_name` and `regime_status` added. |
| `disclaimer`, `not_legal_advice` | string, boolean | The disclaimer and `true`. |
| `legislation`, `method`, `sources[]`, `read_at` | as above | |

Status meanings: `certain` — the input determines every element of the statutory test (for example a company with turnover above $3 million and no critical infrastructure asset class matched, after a ransomware payment: the Cyber Security Act Part 3 turnover limb is met); `conditional` — a regime may apply, and `missing_facts` lists what the input does not state; `does_not_apply` — on the stated facts the regime does not apply, and `note` usually says what would change that.

## The rule table

### Sources read (all on 2026-12-23, keyless, `User-Agent: Truvian intelligence (+https://truvian.xyz)`)

| Instrument | Register id | Compilation / date | URL |
|---|---|---|---|
| Security of Critical Infrastructure Act 2018 | C2018A00029 | Compilation 9, 4 Jun 2026 (registered C2026C00213) | https://www.legislation.gov.au/C2018A00029/2026-06-04/2026-06-04/text/original/pdf |
| Cyber Security Act 2024 | C2024A00098 | Compilation 0, as made 29 Nov 2024 (PDF served 2026-12-23 is marked "Replaced Authorised Version registered 03/06/2025") | https://www.legislation.gov.au/C2024A00098/asmade/2024-11-29/text/1/pdf |
| Cyber Security (Ransomware Payment Reporting) Rules 2025 | F2025L00278 | As made, 3 Mar 2025 | https://www.legislation.gov.au/F2025L00278/asmade/2025-03-03/text/original/pdf |
| Privacy Act 1988 | C2004A03712 | Compilation 105, 10 Dec 2026 (registered C2026C00555) | https://www.legislation.gov.au/C2004A03712/2026-12-10/2026-12-10/text/original/pdf |
| SOCI (Application) Rules (LIN 22/026) 2022 | F2022L00562 | Compilation 1, 4 Apr 2025 (F2025C00404) | https://www.legislation.gov.au/F2022L00562/2025-04-04/2025-04-04/text/original/pdf |
| SOCI (Definitions) Rules (LIN 21/039) 2021 | F2021L01769 | Compilation 2, 4 Jan 2023 (F2023C00097) | https://www.legislation.gov.au/F2021L01769/2023-01-04/2023-01-04/text/original/pdf |
| SOCI (Critical infrastructure risk management program) Rules (LIN 23/006) 2023 | F2023L00112 | Compilation 2, 10 Jun 2026 (F2026C00562) | https://www.legislation.gov.au/F2023L00112/2026-06-10/2026-06-10/text/original/pdf |
| SOCI (Telecommunications Security and Risk Management Program) Rules 2025 | F2025L00325 | As made, 11 Mar 2025 | https://www.legislation.gov.au/F2025L00325/2025-03-11/2025-03-11/text/original/pdf |
| SOCI (Australian National University) Rules (LIN 22/041) 2022 | F2022L00315 | As made, 15 Mar 2022 | https://www.legislation.gov.au/F2022L00315/2022-03-15/2022-03-15/text/original/pdf |
| SOCI (Naval shipbuilding precinct) Rules (LIN 23/007) 2023 | F2023L00113 | Compilation 1, 15 Feb 2024 (F2024C00177) | https://www.legislation.gov.au/F2023L00113/2024-02-15/2024-02-15/text/original/pdf |

Compilation numbers and dates were confirmed through the Federal Register OData API (`https://api.prod.legislation.gov.au/v1/titles`, `/v1/versions`, `/v1/documents`). The pages on `cisc.gov.au`, `cyber.gov.au`, `homeaffairs.gov.au` and `oaic.gov.au` returned HTTP 403 (Access Denied / bot protection) to this client on 2026-12-23; they were not used and are listed in `sources` as blocked. Nothing here was taken from them or from secondary commentary: every rule below is quoted from the legislation text.

### Security of Critical Infrastructure Act 2018

**Sectors (s 8D).** Each of the following is a critical infrastructure sector: (a) communications; (b) data storage or processing; (c) financial services and markets; (d) water and sewerage; (e) energy; (f) health care and medical; (g) higher education and research; (h) food and grocery; (i) transport; (j) space technology; (k) defence industry. s 8D was added by the Security Legislation Amendment (Critical Infrastructure) Act 2021 (No 124, 2021), which commenced 3 Dec 2021 (endnote 3).

**Sector assets (s 8E).** An asset is a critical infrastructure sector asset if it relates to a critical infrastructure sector (s 8E(1)). s 8E(2)–(11) deem which assets relate to which sector: communications — critical telecommunications asset, critical broadcasting asset, critical domain name system; data storage or processing — critical data storage or processing asset; financial services and markets — critical banking, superannuation, insurance and financial market infrastructure assets; water and sewerage — critical water asset; energy — critical electricity, gas, energy market operator and liquid fuel assets; health care and medical — critical hospital; higher education and research — critical education asset; food and grocery — critical food and grocery asset; transport — critical port, critical freight infrastructure asset, critical freight services asset, critical public transport asset, critical aviation asset; defence industry — critical defence industry asset. **No asset class is deemed to relate to the space technology sector**: an asset could be a critical infrastructure asset only if declared under s 51 (s 9(1)(e)) or prescribed by the rules (s 9(1)(f)); no such rule was found on 2026-12-23.

**Critical infrastructure assets (s 9).** s 9(1) lists the 22 deemed asset classes — (a) telecommunications, (b) broadcasting, (c) DNS, (d) data storage or processing, (da) banking, (db) superannuation, (dc) insurance, (dd) financial market infrastructure, (de) water, (df) electricity, (dg) gas, (dh) energy market operator, (di) liquid fuel, (dj) hospital, (dk) education, (dl) food and grocery, (dm) port, (dn) freight infrastructure, (do) freight services, (dp) public transport, (dq) aviation, (dr) defence industry — plus an asset declared under s 51 (s 9(1)(e)) or prescribed by the rules (s 9(1)(f)). The rules may prescribe that a specified asset is not a critical infrastructure asset (s 9(2)). Under s 9(2A) an asset owned by the Commonwealth or by a body corporate established by a law of the Commonwealth (other than a government business enterprise) is not a critical infrastructure asset unless declared under s 51 or prescribed by the rules. Under s 9(2B) an asset located outside Australia is not a critical infrastructure asset, subject to s 9(2C)–(2D) (satellites and submarine cables). Under s 9(7) a data storage system meeting the four conditions in s 9(7)(a)–(d) is taken to be part of a critical infrastructure asset.

**Asset-class definitions and thresholds.** s 5 defines critical telecommunications asset, critical aviation asset, critical defence industry asset, critical education asset, critical energy market operator asset, critical hospital ("a hospital that has a general intensive care unit"), critical public transport asset ("managed by a single entity; and capable of handling at least 5 million passenger journeys per month"), critical telecommunications asset and critical water asset ("at least 100,000 water connections or 100,000 sewerage connections"). s 10 critical electricity asset (transmission or distribution network serving at least 100,000 customers, or a generation station critical to a State or Territory network). s 11 critical port (land forming part of 20 named security regulated ports — Broome Port, Port Adelaide, Port of Brisbane, Port of Cairns, Port of Christmas Island, Port of Dampier, Port of Darwin, Port of Eden, Port of Fremantle, Port of Geelong, Port of Gladstone, Port of Hay Point, Port of Hobart, Port of Melbourne, Port of Newcastle, Port of Port Botany, Port of Port Hedland, Port of Rockhampton, Port of Sydney Harbour, Port of Townsville — or a port prescribed by the rules). s 12 critical gas asset (processing ≥ 300 TJ/day, storage withdrawal ≥ 75 TJ/day, distribution to ≥ 100,000 customers, or a critical transmission pipeline). s 12A critical liquid fuel asset. s 12B critical freight infrastructure asset. s 12C critical freight services asset. s 12D critical financial market infrastructure asset. s 12E critical broadcasting asset. s 12F critical data storage or processing asset (business critical data for the Commonwealth, a State, a Territory, their bodies, or the responsible entity for a critical infrastructure asset). s 12G critical banking asset. s 12H critical insurance asset. s 12J critical superannuation asset. s 12K critical food and grocery asset (a network used for the distribution or supply of essential food or essential groceries, owned or operated by a critical supermarket retailer, critical food wholesaler or critical grocery wholesaler). s 12KA critical domain name system.

The Definitions Rules 2021 supply the thresholds and named entities, all encoded in `rules_threshold`:

- r 5 electricity generation station: system restart ancillary service, or installed capacity ≥ 30 MW and connected to a wholesale electricity market.
- r 6 gas transmission pipelines: Tasmanian Gas Pipeline, Carpentaria Gas Pipeline, or nameplate rating Eastern 200 TJ/day, Northern 80 TJ/day, Western 150 TJ/day.
- r 7 liquid fuel: refineries at Corio (Vic) and Lytton (Qld); eight named pipelines; storage capacity over 50 megalitres.
- r 8 and Schedule 1: intermodal transfer facilities.
- r 9 freight services business: annual revenue ≥ $150 million and the goods listed in r 9(c).
- r 10 financial market infrastructure: Tier 1 market licence and turnover thresholds; RBA financial stability standards; s 908AC(2) Corporations Act benchmark; ≥ $20 trillion average daily notional value; payment systems listed in r 10(5) (Mastercard, Visa, EFTPOS, New Payments Platform).
- r 11 broadcasting: TX Australia Pty Ltd is critical to the transmission of a broadcasting service.
- r 12 banking: assets over $50 billion.
- r 13 insurance: assets over $2 billion (general), $5 billion (life), $500 million (health).
- r 14 superannuation: registrable superannuation entity with assets over $20 billion.
- r 15 food and grocery: critical supermarket retailers — Aldi Pty Limited (ABN 68 086 493 950), Coles Group Limited (ABN 11 004 089 936), Woolworths Group Limited (ABN 88 000 014 675); critical grocery wholesaler — MetCash Trading Limited (ABN 61 000 031 569); no critical food wholesaler is named.
- r 16 DNS: .au Domain Administration Ltd; the .au ccTLD registry database, WHOIS service and listed name servers.

**Responsible entity (s 12L).** The responsible entity is generally the owner or operator of the asset (s 12L(1)–(22); s 12L(23) for an asset prescribed by the rules); for a critical port it is the port operator within the meaning of the Maritime Transport and Offshore Facilities Security Act 2003 (s 12L(17)); for a critical freight infrastructure asset, the Commonwealth, a State, a Territory or the body responsible for managing it (s 12L(18)); another entity may be prescribed by the rules. The responsible entity is the entity on which the Part 2, 2A and 2B duties fall.

**Part 2 — Register of Critical Infrastructure Assets (ss 18–30).** s 18A: Part 2 applies to an asset specified in the rules (s 18A(1)(a)), the subject of a s 51 declaration determining that Part 2 applies (s 18A(1)(b)), or a critical infrastructure asset immediately before s 18A commenced (s 18A(1)(c)). s 18A was added by No 124, 2021 (commenced 3 Dec 2021). The Application Rules r 4(1) specify: broadcasting, DNS, data storage or processing, financial market infrastructure that is a payment system, food and grocery, hospital, freight infrastructure, freight services, public transport, liquid fuel, energy market operator, electricity and gas (only those that were not critical infrastructure assets immediately before s 18A commenced), and telecommunications owned or operated by a carrier or a relevant carriage service provider asset. Banking, superannuation, insurance, water, ports, education, aviation and defence industry assets are **not** specified in r 4(1); Part 2 would apply to them only through s 18A(1)(b) or (c). s 19–21 the Secretary keeps the Register; s 22 the Register must not be made public; s 23 the reporting entity gives the Secretary operational information in the approved form by the later of the end of the grace period and 30 days after becoming a reporting entity (civil penalty 50 penalty units); s 24 a notifiable event is notified within 30 days (civil penalty 50 penalty units); s 26 defines notifiable event (information held becomes incorrect or incomplete, an entity becomes a reporting entity, or a reporting entity becomes an entity to which the Act applies).

**Part 2A — critical infrastructure risk management program (ss 30AA–30AN).** s 30AB: Part 2A applies to an asset specified in the rules (s 30AB(1)(a)) or the subject of a s 51 declaration determining that Part 2A applies (s 30AB(1)(b)); s 30AB(3)–(6) exemptions (grace period, hosting certification, other laws). Part 2A was added by the Security Legislation Amendment (Critical Infrastructure Protection) Act 2022 (No 33, 2022), commenced 2 Apr 2022. The CIRMP Rules 2023 r 4(1) specify: broadcasting, DNS, data storage or processing, electricity, energy market operator, gas, a designated hospital (Schedule 1 lists named hospitals in NSW, Vic, Qld, WA, SA, Tas, ACT and NT), food and grocery, freight infrastructure, freight services, liquid fuel, financial market infrastructure that is a payment system (s 12D(1)(i)), water. The Telecommunications Security and Risk Management Program Rules 2025 r 7(1) specify a relevant critical infrastructure asset (a critical telecommunications asset owned or operated by a carrier, or a relevant carriage service provider asset; r 5). The Naval shipbuilding precinct Rules 2023 r 5(1) apply Part 2A to the prescribed Osborne precinct assets (r 4), 12 months after the asset becomes a critical infrastructure asset (r 5(2)). No instrument specifying banking, superannuation, insurance, ports, public transport, aviation or education for Part 2A was found on 2026-12-23. Obligations: s 30AC adopt and maintain a program (civil penalty 200 penalty units); s 30AD comply (200); s 30AE review on a regular basis (200); s 30AF keep it up to date (200); s 30AG annual report within 90 days after the end of the financial year to the relevant Commonwealth regulator or the Secretary (150 penalty units), not admissible in civil proceedings relating to a civil penalty contravention (s 30AG(3)). s 30AH(1) defines the program: identify each hazard where there is a material risk of a relevant impact on the asset, minimise or eliminate that risk so far as reasonably practicable, and mitigate the relevant impact so far as reasonably practicable.

**Part 2B — mandatory cyber incident reporting (ss 30BA–30BF).** s 30BB: Part 2B applies to an asset specified in the rules (s 30BB(1)(a)) or the subject of a s 51 declaration determining that Part 2B applies (s 30BB(1)(b)). Part 2B was added by No 124, 2021 (commenced 3 Dec 2021). The Application Rules r 5(1) specify every deemed asset class except the critical defence industry asset: broadcasting, DNS, data storage or processing, banking, superannuation, insurance, financial market infrastructure, food and grocery, hospital, education, freight infrastructure, freight services, public transport, liquid fuel, energy market operator, aviation (only the class in r 5(2): designated airports, screened air services departing a designated airport, and cargo terminals of regulated air cargo agents at designated airports), ports, electricity, gas, water, and telecommunications owned or operated by a carrier or a relevant carriage service provider asset. r 5(4) excludes an asset that becomes a critical aviation or maritime asset on or after the commencement of the Transport Security Amendment (Critical Infrastructure) Act 2022; that Act was not found on the Federal Register on 2026-12-23 (see Unresolved).

- **s 30BC (critical cyber security incidents):** if the responsible entity becomes aware that a cyber security incident has occurred or is occurring and has had, or is having, a **significant impact (whether direct or indirect) on the availability** of the asset, it must give the relevant Commonwealth body a report about the incident (including any information prescribed by the rules) **as soon as practicable, and in any event within 12 hours**, after becoming aware. Civil penalty: 50 penalty units. A report may be oral or written; if oral, a written record in the approved form must be given within **84 hours** after the oral report (s 30BC(3); civil penalty 50 penalty units).
- **s 30BD (other cyber security incidents):** if the responsible entity becomes aware that a cyber security incident has occurred, is occurring or is imminent and has had, is having, or is likely to have, a **relevant impact** on the asset, it must give the relevant Commonwealth body a report **as soon as practicable, and in any event within 72 hours**, after becoming aware. Civil penalty: 50 penalty units. If oral, a written record in the approved form within **48 hours** (s 30BD(3)).
- **s 8G(2) relevant impact** of an incident on a critical infrastructure asset: an impact (direct or indirect) on the availability, integrity or reliability of the asset, or on the confidentiality of information about the asset, information stored in the asset, or computer data.
- **s 30BF relevant Commonwealth body:** a Department specified in the rules, a Commonwealth body specified in the rules, or — if no such rules are in force — **ASD** (s 30BF(c)). The SOCI (Definitions) Rules (LIN 21/039) 2021 r 18 specifies the Department for s 30BF(a), but only for the head's exemption powers over written records in ss 30BC(5) and 30BD(5); the note to r 18 states that for other provisions of Part 2B the relevant Commonwealth body is **ASD**. The reports under s 30BC(1) and s 30BD(1) therefore go to ASD; the table says so and cites r 18 and the note.

### Cyber Security Act 2024, Part 3 — ransomware payment reporting

**Commencement.** s 2 table item 3: Part 3 commences on a single day fixed by Proclamation, or if not within 6 months of Royal Assent (29 Nov 2024) the day after; column 3 records **29 May 2025**. Part 5 also commenced 29 May 2025; Parts 1, 4, 6 and 7 on 30 November 2024.

**s 26 — who and when.** Part 3 applies if an incident has occurred, is occurring or is imminent; it is a cyber security incident; it has had, is having, or could reasonably be expected to have, a direct or indirect impact on a reporting business entity; an extorting entity makes a demand of the entity or another entity to benefit from the incident or impact; and the entity provides, or is aware another entity has provided on its behalf, a payment or benefit (a ransomware payment) directly related to the demand (s 26(1)). An entity is a **reporting business entity** if, at the time the payment is made: (a) it is carrying on a business in Australia with an annual turnover for the previous financial year that **exceeds** the turnover threshold, and is not a Commonwealth body or a State body, and is **not** a responsible entity for a critical infrastructure asset; **or** (b) it is a responsible entity for a critical infrastructure asset to which Part 2B of the SOCI Act applies (s 26(2)). "Commonwealth body" and "State body" are defined in s 8 (Definitions); a Commonwealth body or State body can therefore only be a reporting business entity through limb (b). A government business enterprise established by a Commonwealth law is treated as a Commonwealth body for this exclusion (a body established for a public purpose by a Commonwealth law and not an authority of the Crown is a Commonwealth body: s 8).

**Turnover threshold.** s 26(3) sets the threshold by the rules. The Cyber Security (Ransomware Payment Reporting) Rules 2025 r 6(1): **$3 million** for the previous financial year; r 6(2): a business carried on for part of the previous financial year uses $3 million × (days in the part ÷ days in the previous financial year).

**s 27 — the report.** The reporting business entity must give the designated Commonwealth body a ransomware payment report **within 72 hours of making the ransomware payment or becoming aware that the ransomware payment has been made (whichever is applicable)** (s 27(1)). The report must contain, in accordance with the rules and to the extent the entity knows or can find out by reasonable search or enquiry: contact and business details of the paying entity; the cyber security incident and its impact; the demand; the payment; and communications with the extorting entity (s 27(2)). It must be in the form approved by the Secretary and the manner prescribed by the rules (s 27(4); Rules r 7). Civil penalty: **60 penalty units** (s 27(5)). s 28 protects from liability for acts done in good faith in compliance; s 32 makes information in a ransomware payment report inadmissible against the reporting entity in the proceedings listed there (with exceptions).

**s 8 — designated Commonwealth body.** A Department or body established by a Commonwealth law specified in the rules, or if no such rules are made, **the Department and ASD**. No rules specifying a Department or body for s 8 were found on the Federal Register on 2026-12-23, so the table names "the Department and ASD" and says why. ("The Department" is not defined in the Cyber Security Act; under the Acts Interpretation Act 1901 s 2B a Department is a Department of State of the Commonwealth and a Minister is a Minister of State, and the Act does not name which Department.)

### Privacy Act 1988, Part IIIC — notifiable data breaches scheme

**Commencement and compilation.** Part IIIC was added by the Privacy Amendment (Notifiable Data Breaches) Act 2017 (No 12, 2017); the endnote legislation history records Schedule 1 commencing **22 February 2018**. Read from compilation 105 (10 December 2026, registered C2026C00555, "Includes amendments: Act No. 128, 2024"). Sections 26WA and 26WK were amended by No 83, 2022 and s 26WA also by No 128, 2024; the obligations in s 26WE, 26WH, 26WK and 26WL are unchanged since 2017 apart from the s 26WK amendment. The Register shows further compilations commencing 1 Jan 2027 and 2 Dec 2027; they were not read.

**Who is covered.** s 26WE(1) applies where an **APP entity** holds personal information and is required under s 15 not to breach Australian Privacy Principle 11.1 in relation to it, or a credit reporting body holds credit reporting information (s 20Q), a credit provider holds credit eligibility information (s 21S(1)), or a file number recipient holds tax file number information (s 18 and s 17 rules). An **APP entity** is an agency or an organisation (s 6(1)). An **agency** is a Commonwealth Minister, a Department, or a body or tribunal established or appointed for a public purpose by or under a Commonwealth law, not being an incorporated company, society or association (s 6(1)) — so a Commonwealth department is covered and a State or Territory authority is not. An **organisation** is an individual, body corporate, partnership, unincorporated association or trust that is **not a small business operator**, a registered political party, an agency, a State or Territory authority or a prescribed State/Territory instrumentality (s 6C(1)).

**Small business exemption and its exceptions.** A business is a **small business** if its annual turnover for the previous financial year is **$3,000,000 or less** (s 6D(1)); a new business is tested on the current year (s 6D(2)); a small business operator is an entity that carries on only small businesses (s 6D(3)). An entity is **not** a small business operator if it: carries on a business that has had annual turnover of more than $3,000,000 for a financial year that ended after the later of the time it started the business and the commencement of s 6D (s 6D(4)(a)); provides a health service to another individual and holds any health information except in an employee record (s 6D(4)(b)); discloses personal information about another individual to anyone else for a benefit, service or advantage (s 6D(4)(c)); provides a benefit, service or advantage to collect personal information about another individual from anyone else (s 6D(4)(d)); is a contracted service provider for a Commonwealth contract (s 6D(4)(e)); or is a credit reporting body (s 6D(4)(f)). A body corporate is not a small business operator if it is related to a body corporate that carries on a business that is not a small business (s 6D(9)). s 6DA defines annual turnover. A small business operator is treated as an organisation if it is an AML/CTF reporting entity or authorised agent (s 6E(1A)), a protected action ballot agent (s 6E(1B)), a registered employee association (s 6E(1C)), accredited under the consumer data right (s 6E(1D)), prescribed by the regulations (s 6E(1)–(2)), or has chosen to be treated as an organisation and the choice is registered (s 6EA).

**Eligible data breach (s 26WE(2)).** Unauthorised access to, or unauthorised disclosure of, personal information where a reasonable person would conclude that the access or disclosure would be likely to result in **serious harm** to any of the individuals to whom the information relates; or loss of the information where unauthorised access or disclosure is likely to occur and, if it did, a reasonable person would conclude serious harm would be likely. s 26WF (remedial action), s 26WN (enforcement related activities), s 26WP (secrecy provisions) and s 26WQ (Commissioner declaration) provide exceptions; s 26WD excepts matters notified under s 75 of the My Health Records Act 2012; s 26WC deems overseas recipients' holdings to be the APP entity's.

**Obligations.**

- **s 26WH(2):** if an entity is aware of reasonable grounds to suspect that there may have been an eligible data breach and is not aware of reasonable grounds to believe one has happened, it must carry out a reasonable and expeditious assessment and take all reasonable steps to ensure it is completed **within 30 days** after becoming aware.
- **s 26WK(2):** if aware of reasonable grounds to believe there has been an eligible data breach, the entity must prepare a statement complying with s 26WK(3) (identity and contact details; description of the breach; kinds of information; recommended steps for individuals) and give a copy to the Commissioner **as soon as practicable**.
- **s 26WL(2)–(3):** the entity must notify the contents of the statement to each individual to whom the information relates (or each individual at risk) as is reasonable, or if neither is practicable publish the statement on its website and take reasonable steps to publicise it, **as soon as practicable** after the statement is prepared.
- **Penalty:** a contravention of s 26WH(2), 26WK(2), s 26WL(3) or s 26WR(10) is taken to be an act that is an interference with the privacy of an individual (s 13(4A)).
- **The Commissioner** is the Information Commissioner within the meaning of the Australian Information Commissioner Act 2010 (s 6(1)) — the OAIC.

### Asset class applicability table

Generated from `sociSectors({})` on 2026-12-23. "yes/no" is whether the class is specified in the rules for that Part (if the asset is a critical infrastructure asset); a "no" can still be changed by a s 51 declaration or, for Part 2, s 18A(1)(c).

| Sector (s 8D) | Asset class | Definition | s 9(1) / s 8E | Part 2 register | Part 2A CIRMP | Part 2B incident reporting |
|---|---|---|---|---|---|---|
| s 8D(a) communications | critical telecommunications asset | s 5 (definition of critical telecommunications asset) | s 9(1)(a) / s 8E(2)(a) | yes: Application Rules r 4(1)(n) | yes: Telecommunications Security and Risk Management Program Rules 2025 (F2025L00325) r 7(1) | yes: Application Rules r 5(1)(u) |
| s 8D(a) communications | critical broadcasting asset | s 12E | s 9(1)(b) / s 8E(2)(b) | yes: Application Rules r 4(1)(a) | yes: CIRMP Rules r 4(1)(a) | yes: Application Rules r 5(1)(a) |
| s 8D(a) communications | critical domain name system | s 12KA | s 9(1)(c) / s 8E(2)(c) | yes: Application Rules r 4(1)(b) | yes: CIRMP Rules r 4(1)(b) | yes: Application Rules r 5(1)(b) |
| s 8D(b) data storage or processing | critical data storage or processing asset | s 12F | s 9(1)(d) / s 8E(3) | yes: Application Rules r 4(1)(c) | yes: CIRMP Rules r 4(1)(c) | yes: Application Rules r 5(1)(c) |
| s 8D(c) financial services and markets | critical banking asset | s 12G | s 9(1)(da) / s 8E(4)(a) | no: not specified in the Application Rules (LIN 22/026) 2022 r 4(1) | no: not specified in the CIRMP Rules (LIN 23/006) 2023 r 4(1) or another instrument found | yes: Application Rules r 5(1)(d) |
| s 8D(c) financial services and markets | critical superannuation asset | s 12J | s 9(1)(db) / s 8E(4)(b) | no: not specified in the Application Rules (LIN 22/026) 2022 r 4(1) | no: not specified in the CIRMP Rules (LIN 23/006) 2023 r 4(1) or another instrument found | yes: Application Rules r 5(1)(e) |
| s 8D(c) financial services and markets | critical insurance asset | s 12H | s 9(1)(dc) / s 8E(4)(c) | no: not specified in the Application Rules (LIN 22/026) 2022 r 4(1) | no: not specified in the CIRMP Rules (LIN 23/006) 2023 r 4(1) or another instrument found | yes: Application Rules r 5(1)(f) |
| s 8D(c) financial services and markets | critical financial market infrastructure asset | s 12D | s 9(1)(dd) / s 8E(4)(d) | yes: Application Rules r 4(1)(d) | yes: CIRMP Rules r 4(1)(l) | yes: Application Rules r 5(1)(g) |
| s 8D(d) water and sewerage | critical water asset | s 5 (definition of critical water asset) | s 9(1)(de) / s 8E(5) | no: not specified in the Application Rules (LIN 22/026) 2022 r 4(1) | yes: CIRMP Rules r 4(1)(m) | yes: Application Rules r 5(1)(t) |
| s 8D(e) energy | critical electricity asset | s 10 | s 9(1)(df) / s 8E(6)(a) | yes: Application Rules r 4(1)(l) | yes: CIRMP Rules r 4(1)(d) | yes: Application Rules r 5(1)(r) |
| s 8D(e) energy | critical gas asset | s 12 | s 9(1)(dg) / s 8E(6)(b) | yes: Application Rules r 4(1)(m) | yes: CIRMP Rules r 4(1)(f) | yes: Application Rules r 5(1)(s) |
| s 8D(e) energy | critical energy market operator asset | s 5 (definition of critical energy market operator asset) | s 9(1)(dh) / s 8E(6)(c) | yes: Application Rules r 4(1)(k) | yes: CIRMP Rules r 4(1)(e) | yes: Application Rules r 5(1)(o) |
| s 8D(e) energy | critical liquid fuel asset | s 12A | s 9(1)(di) / s 8E(6)(d) | yes: Application Rules r 4(1)(j) | yes: CIRMP Rules r 4(1)(k) | yes: Application Rules r 5(1)(n) |
| s 8D(f) health care and medical | critical hospital | s 5 (definition of critical hospital) | s 9(1)(dj) / s 8E(7) | yes: Application Rules r 4(1)(f) | yes: CIRMP Rules r 4(1)(g) | yes: Application Rules r 5(1)(i) |
| s 8D(g) higher education and research | critical education asset | s 5 (definition of critical education asset) | s 9(1)(dk) / s 8E(8) | no: not specified in the Application Rules (LIN 22/026) 2022 r 4(1) | no: not specified in the CIRMP Rules (LIN 23/006) 2023 r 4(1) or another instrument found | yes: Application Rules r 5(1)(j) |
| s 8D(h) food and grocery | critical food and grocery asset | s 12K | s 9(1)(dl) / s 8E(9) | yes: Application Rules r 4(1)(e) | yes: CIRMP Rules r 4(1)(h) | yes: Application Rules r 5(1)(h) |
| s 8D(i) transport | critical port | s 11 | s 9(1)(dm) / s 8E(10)(a) | no: not specified in the Application Rules (LIN 22/026) 2022 r 4(1) | no: not specified in the CIRMP Rules (LIN 23/006) 2023 r 4(1) or another instrument found | yes: Application Rules r 5(1)(q) |
| s 8D(i) transport | critical freight infrastructure asset | s 12B | s 9(1)(dn) / s 8E(10)(b) | yes: Application Rules r 4(1)(g) | yes: CIRMP Rules r 4(1)(i) | yes: Application Rules r 5(1)(k) |
| s 8D(i) transport | critical freight services asset | s 12C | s 9(1)(do) / s 8E(10)(c) | yes: Application Rules r 4(1)(h) | yes: CIRMP Rules r 4(1)(j) | yes: Application Rules r 5(1)(l) |
| s 8D(i) transport | critical public transport asset | s 5 (definition of critical public transport asset) | s 9(1)(dp) / s 8E(10)(d) | yes: Application Rules r 4(1)(i) | no: not specified in the CIRMP Rules (LIN 23/006) 2023 r 4(1) or another instrument found | yes: Application Rules r 5(1)(m) |
| s 8D(i) transport | critical aviation asset | s 5 (definition of critical aviation asset) | s 9(1)(dq) / s 8E(10)(e) | no: not specified in the Application Rules (LIN 22/026) 2022 r 4(1) | no: not specified in the CIRMP Rules (LIN 23/006) 2023 r 4(1) or another instrument found | yes: Application Rules r 5(1)(p) and r 5(2) |
| s 8D(j) space technology | (no asset class deemed by s 8E) | — | — | — | — | — |
| s 8D(k) defence industry | critical defence industry asset | s 5 (definition of critical defence industry asset) | s 9(1)(dr) / s 8E(11) | no: not specified in the Application Rules (LIN 22/026) 2022 r 4(1) | yes: Naval shipbuilding precinct Rules (LIN 23/007) 2023 r 5(1) | no: not specified in the Application Rules (LIN 22/026) 2022 r 5(1) |

## How answers are verified

- The rule table is transcribed from the authorised legislation PDFs listed above, downloaded on 2026-12-23, with the compilation number and date confirmed through the Federal Register OData API at the same time. Section numbers, paragraph letters, deadlines, penalty units, thresholds and named entities in `src/live/soci.ts` were each read from that text; `src/scripts/test-soci.ts` checks the deadlines and references, the completeness of the 11 sectors and 22 asset classes, and the statuses for the four Cascade examples and a set of edge cases.
- Re-probing: the source URLs are plain `curl`-able PDFs; `https://api.prod.legislation.gov.au/v1/versions?$filter=titleId eq 'C2018A00029'&$orderby=start desc` shows whether a newer compilation exists. If a compilation changes, update `LEGISLATION`, `SOURCES`, `READ_AT` and the rule text together.
- The tests are offline: `node node_modules/tsx/dist/cli.mjs src/scripts/test-soci.ts` (30 checks). `LIVE=1 node node_modules/tsx/dist/cli.mjs src/scripts/test-soci.ts` runs the four examples and, if the public route is deployed, checks that it returns `answer`, `brief` (≤ 80 characters) and `sources`. On 2026-12-23 the public route returned HTTP 404 (not yet wired into the live miner).
- Determinism: no network call, no clock read, no randomness; `read_at` is the constant time the legislation was read, and outputs for identical input are byte-identical (checked by deep-equality tests).
- No protected inputs (validator or client asks to Truvian miners) were used in code, tests, fixtures or these examples. The examples are Australian Cascade scenarios: a supermarket retailer (food and grocery), a bank (financial services and markets), a port operator (transport) and a federal government department.

## Examples (actual responses, captured 2026-12-23)

Trimmed for length; the notes say what was removed. Responses were produced by calling the handler functions directly (the public route is not deployed yet).

### 1. `GET /intel/soci/sectors?sector=food%20and%20grocery`

Request: `sociSectors({ sector: 'food and grocery' })`. The full response has `sources` (15 entries) and `legislation` (10 instruments); both are trimmed here. `sectors[].asset_classes[0]` is shown in full.

```json
{
 "answer": "SOCI Act 2018 s 8D lists 11 critical infrastructure sectors; \"food and grocery\" is the food and grocery sector (s 8D(h)), with 1 deemed asset class. An asset is a critical infrastructure asset only if it meets the definition in s 9 and the asset-class rules (s 5, 10-12K and the Definitions Rules); General information only, not legal advice. Whether an asset is a critical infrastructure asset depends on the definitions in the Security of Critical Infrastructure Act 2018, the rules made under it and any declaration by the Minister (s 51); the Register of Critical Infrastructure Assets is not public (s 22).",
 "brief": "SOCI s 8D: food and grocery (1 asset class)",
 "sector_count": 1,
 "asset_class_count": 1,
 "sectors": [
  {
   "key": "food-grocery",
   "name": "the food and grocery sector",
   "paragraph": "s 8D(h)",
   "asset_class_count": 1,
   "note": null,
   "asset_classes": [
    {
     "key": "critical_food_and_grocery_asset",
     "name": "critical food and grocery asset",
     "definition": "s 12K",
     "critical_infrastructure_asset": "s 9(1)(dl)",
     "deemed_sector_asset": "s 8E(9)",
     "statutory_test": "A network used for the distribution or supply of essential food or essential groceries, owned or operated by a critical supermarket retailer, a critical food wholesaler or a critical grocery wholesaler (s 12K(1)).",
     "rules_threshold": "Definitions Rules r 15: critical supermarket retailers are Aldi Pty Limited (ABN 68 086 493 950), Coles Group Limited (ABN 11 004 089 936) and Woolworths Group Limited (ABN 88 000 014 675); the critical grocery wholesaler is MetCash Trading Limited (ABN 61 000 031 569). No critical food wholesaler is named in the Definitions Rules.",
     "responsible_entity": "s 12L(16)",
     "register_part2": {
      "applies_if_asset_is_ci_asset": true,
      "basis": "Application Rules r 4(1)(e)",
      "note": null
     },
     "cirmp_part2a": {
      "applies_if_asset_is_ci_asset": true,
      "basis": "CIRMP Rules r 4(1)(h)",
      "note": null
     },
     "incident_reporting_part2b": {
      "applies_if_asset_is_ci_asset": true,
      "basis": "Application Rules r 5(1)(h)",
      "note": null
     }
    }
   ]
  }
 ],
 "disclaimer": "General information only, not legal advice. Whether an asset is a critical infrastructure asset depends on the definitions in the Security of Critical Infrastructure Act 2018, the rules made under it and any declaration by the Minister (s 51); the Register of Critical Infrastructure Assets is not public (s 22).",
 "not_legal_advice": true,
 "read_at": "2026-12-23T07:40:10.000Z",
 "legislation": {
  "soci": {
   "name": "Security of Critical Infrastructure Act 2018",
   "id": "C2018A00029",
   "compilation": 9,
   "compilation_date": "2026-06-04",
   "registered": "C2026C00213 (registered 05/06/2026)",
   "url": "https://www.legislation.gov.au/C2018A00029/2026-06-04/2026-06-04/text/original/pdf"
  },
  "_note": "nine more instruments in the full response"
 },
 "method": "Static rule table read from the authorised legislation text (legislation.gov.au PDFs, downloaded 2026-12-23) and the Federal Register OData API; no network call is made at request time. Matching is keyword-based on the words given and the result is always conditional unless every element of a statutory test is stated in the input. Sectors and deeming provisions are quoted from SOCI Act s 8D, s 8E and s 9; asset-class tests from s 5, s 10-12K and the rules listed in legislation; Part 2, 2A and 2B application from the Application Rules, CIRMP Rules, Telecommunications Rules and Naval shipbuilding precinct Rules.",
 "sources": [
  {
   "name": "Security of Critical Infrastructure Act 2018 (C2018A00029), compilation 9, 4 Jun 2026",
   "url": "https://www.legislation.gov.au/C2018A00029/2026-06-04/2026-06-04/text/original/pdf",
   "status": "read",
   "value": "ss 5, 8D, 8E, 8G, 9, 10-12L, 18A, 22-24, 26, 30AB-30AH, 30BB-30BF",
   "read_at": "2026-12-23T07:37:04.000Z"
  },
  {
   "name": "(remaining 14 sources omitted for brevity)",
   "url": "(omitted)",
   "status": "omitted",
   "value": "the full response lists all 15: 11 legislation texts and the OData API as read, and 4 blocked (HTTP 403) pages: cisc.gov.au, cyber.gov.au, homeaffairs.gov.au and oaic.gov.au"
  }
 ]
}
```

The same request without `sector` returns all 11 sectors and 22 asset classes (`sector_count: 11`, `asset_class_count: 22`, brief `SOCI Act s 8D: 11 critical infrastructure sectors`).

### 2. `GET|POST /intel/soci/classify` — a supermarket retailer after a ransomware payment

Request: `{ "sector": "supermarket retailer", "entity_type": "company", "annual_turnover_aud": "50000000", "incident_type": "ransomware_payment" }`

Trimmed: `sources` and `legislation` trimmed as above; for the regimes other than `ransomware_payment_reporting` and `soci_incident_reporting`, `missing_facts` is trimmed and `obligations` are ids only; the full obligation objects kept are the ransomware report and the two Part 2B reports. `obligations_omitted_ids` lists the rest.

```json
{
 "answer": "Critical infrastructure asset classification: may be a critical food and grocery asset (s 12K; s 9(1)(dl); s 8E(9)), which depends on facts the input does not state. Part 3 (ransomware payment reporting): applies — the entity is a reporting business entity and must report the payment to the Department and ASD within 72 hours of making it or becoming aware it was made (s 27(1)); the turnover threshold is $3 million (Cyber Security (Ransomware Payment Reporting) Rules 2025 r 6(1); a business carried on for part of the previous financial year uses the formula in r 6(2)). Part 2 (Register of Critical Infrastructure Assets): may apply if the asset is a critical infrastructure asset to which Part 2 applies — the responsible entity must give the Secretary the operational information for the asset in the approved form by the later of the end of the grace period and 30 days after becoming a reporting entity (s 23(3)), and notify notifiable events within 30 days (s 24(2)(b)); the Register is not public (s 22). Part 2A (critical infrastructure risk management program): may apply if the asset is a critical infrastructure asset to which Part 2A applies — the responsible entity must adopt and maintain a critical infrastructure risk management program, comply with it, review it, keep it up to date, and give an annual report within 90 days after the end of the financial year (s 30AC-30AG; civil penalties of 150-200 penalty units). Part 2B (mandatory cyber incident reporting): may apply if the asset is a critical infrastructure asset to which Part 2B applies and the entity is its responsible entity — report to ASD within 12 hours after becoming aware of a significant impact on availability (s 30BC) or within 72 hours after becoming aware of any other relevant impact (s 30BD), depending on the incident's impact on the asset; the recipient is ASD (the note to Definitions Rules r 18; s 30BF). Part IIIC (notifiable data breaches): may apply — annual turnover above $3,000,000 means the entity is not a small business operator (s 6D(1)) and so is an organisation and an APP entity (s 6C(1)); if the incident is an eligible data breach of personal information, assess within 30 days (s 26WH(2)), give a statement to the OAIC as soon as practicable (s 26WK(2)) and notify affected individuals as soon as practicable (s 26WL). General information only, not legal advice. Whether an asset is a critical infrastructure asset depends on the definitions in the Security of Critical Infrastructure Act 2018, the rules made under it and any declaration by the Minister (s 51); the Register of Critical Infrastructure Assets is not public (s 22).",
 "brief": "ransomware report applies; register may apply; CIRMP may apply",
 "query": {
  "words": "supermarket retailer",
  "entity_type": "company",
  "entity_type_stated": true,
  "annual_turnover_aud": 50000000,
  "annual_turnover_stated": true,
  "incident_type": "ransomware_payment",
  "incident_type_stated": true,
  "carries_on_business_in_australia": true,
  "carries_on_business_stated": false
 },
 "assumptions": [
  "carries_on_business_in_australia was not given; taken as yes from entity_type (pass carries_on_business_in_australia=no if it is not)"
 ],
 "status_counts": {
  "certain": [
   "ransomware_payment_reporting"
  ],
  "conditional": [
   "soci_register",
   "soci_cirmp",
   "soci_incident_reporting",
   "notifiable_data_breach"
  ],
  "does_not_apply": []
 },
 "soci_classification": {
  "status": "conditional",
  "summary": "Critical infrastructure asset classification: may be a critical food and grocery asset (s 12K; s 9(1)(dl); s 8E(9)), which depends on facts the input does not state.",
  "sectors": [
   {
    "key": "food-grocery",
    "name": "the food and grocery sector",
    "paragraph": "s 8D(h)",
    "matched_terms": [
     "supermarket"
    ]
   }
  ],
  "asset_classes": [
   {
    "key": "critical_food_and_grocery_asset",
    "name": "critical food and grocery asset",
    "sector": "food-grocery",
    "sector_name": "the food and grocery sector",
    "definition": "s 12K",
    "critical_infrastructure_asset": "s 9(1)(dl)",
    "deemed_sector_asset": "s 8E(9)",
    "responsible_entity": "s 12L(16)",
    "statutory_test": "A network used for the distribution or supply of essential food or essential groceries, owned or operated by a critical supermarket retailer, a critical food wholesaler or a critical grocery wholesaler (s 12K(1)).",
    "rules_threshold": "Definitions Rules r 15: critical supermarket retailers are Aldi Pty Limited (ABN 68 086 493 950), Coles Group Limited (ABN 11 004 089 936) and Woolworths Group Limited (ABN 88 000 014 675); the critical grocery wholesaler is MetCash Trading Limited (ABN 61 000 031 569). No critical food wholesaler is named in the Definitions Rules.",
    "matched_terms": [
     "supermarket",
     "supermarket retailer"
    ],
    "matched_by": "asset class keywords",
    "status": "conditional",
    "missing_facts": [
     "whether the entity is a critical supermarket retailer, a critical food wholesaler or a critical grocery wholesaler under s 12K(1)(b) and the rules (Definitions Rules r 15(1) names Aldi Pty Limited, Coles Group Limited and Woolworths Group Limited as critical supermarket retailers and r 15(2) names MetCash Trading Limited as a critical grocery wholesaler; no critical food wholesaler is named)",
     "whether the asset is a network used for the distribution or supply of essential food or essential groceries (s 12K(1)(a))",
     "whether the entity is the responsible entity for the asset (s 12L(16))"
    ],
    "regimes": {
     "register_part2": {
      "applies_if_asset_is_ci_asset": true,
      "basis": "Application Rules r 4(1)(e)",
      "note": null
     },
     "cirmp_part2a": {
      "applies_if_asset_is_ci_asset": true,
      "basis": "CIRMP Rules r 4(1)(h)",
      "note": null
     },
     "incident_reporting_part2b": {
      "applies_if_asset_is_ci_asset": true,
      "basis": "Application Rules r 5(1)(h)",
      "note": null
     }
    }
   }
  ],
  "facts_missing": [
   "whether the entity is a critical supermarket retailer, a critical food wholesaler or a critical grocery wholesaler under s 12K(1)(b) and the rules (Definitions Rules r 15(1) names Aldi Pty Limited, Coles Group Limited and Woolworths Group Limited as critical supermarket retailers and r 15(2) names MetCash Trading Limited as a critical grocery wholesaler; no critical food wholesaler is named)",
   "whether the asset is a network used for the distribution or supply of essential food or essential groceries (s 12K(1)(a))",
   "whether the entity is the responsible entity for the asset (s 12L(16))"
  ],
  "notes": []
 },
 "regimes": [
  {
   "id": "soci_register",
   "name": "Security of Critical Infrastructure Act 2018 Part 2 — Register of Critical Infrastructure Assets",
   "status": "conditional",
   "applies": null,
   "summary": "Part 2 (Register of Critical Infrastructure Assets): may apply if the asset is a critical infrastructure asset to which Part 2 applies — the responsible entity must give the Secretary the operational information for the asset in the approved form by the later of the end of the grace period and 30 days after becoming a reporting entity (s 23(3)), and notify notifiable events within 30 days (s 24(2)(b)); the Register is not public (s 22).",
   "basis": "Part 2 applies to an asset specified in the Application Rules r 4(1), declared under s 51 with a determination that Part 2 applies, or a critical infrastructure asset immediately before s 18A commenced (s 18A(1))",
   "conditions": [
    "critical food and grocery asset: specified in Application Rules r 4(1)(e)"
   ],
   "note": null,
   "missing_facts": [
    "critical food and grocery asset: whether the entity is a critical supermarket retailer, a critical food wholesaler or a critical grocery wholesaler under s 12K(1)(b) and the rules (Definitions Rules r 15(1) names Aldi Pty Limited, Coles Group Limited and Woolworths Group Limited as critical supermarket retailers and r 15(2) names MetCash Trading Limited as a critical grocery wholesaler; no critical food wholesaler is named)",
    "(3 more omitted)"
   ],
   "obligations": [
    "soci_part2_initial_information",
    "soci_part2_notifiable_event"
   ],
   "obligations_note": "ids only; full objects are in the top-level \"obligations\" array"
  },
  {
   "id": "soci_cirmp",
   "name": "Security of Critical Infrastructure Act 2018 Part 2A — critical infrastructure risk management program",
   "status": "conditional",
   "applies": null,
   "summary": "Part 2A (critical infrastructure risk management program): may apply if the asset is a critical infrastructure asset to which Part 2A applies — the responsible entity must adopt and maintain a critical infrastructure risk management program, comply with it, review it, keep it up to date, and give an annual report within 90 days after the end of the financial year (s 30AC-30AG; civil penalties of 150-200 penalty units).",
   "basis": "Part 2A applies to an asset specified in the rules (CIRMP Rules r 4(1), the Telecommunications Rules r 7(1), the Naval shipbuilding precinct Rules r 5(1), or another instrument) or declared under s 51 with a determination that Part 2A applies (s 30AB(1))",
   "conditions": [
    "critical food and grocery asset: specified in CIRMP Rules r 4(1)(h)"
   ],
   "note": null,
   "missing_facts": [
    "critical food and grocery asset: whether the entity is a critical supermarket retailer, a critical food wholesaler or a critical grocery wholesaler under s 12K(1)(b) and the rules (Definitions Rules r 15(1) names Aldi Pty Limited, Coles Group Limited and Woolworths Group Limited as critical supermarket retailers and r 15(2) names MetCash Trading Limited as a critical grocery wholesaler; no critical food wholesaler is named)",
    "(3 more omitted)"
   ],
   "obligations": [
    "soci_part2a_adopt_cirmp",
    "soci_part2a_comply",
    "soci_part2a_review",
    "soci_part2a_update",
    "soci_part2a_annual_report"
   ],
   "obligations_note": "ids only; full objects are in the top-level \"obligations\" array"
  },
  {
   "id": "soci_incident_reporting",
   "name": "Security of Critical Infrastructure Act 2018 Part 2B — mandatory cyber incident reporting",
   "status": "conditional",
   "applies": null,
   "summary": "Part 2B (mandatory cyber incident reporting): may apply if the asset is a critical infrastructure asset to which Part 2B applies and the entity is its responsible entity — report to ASD within 12 hours after becoming aware of a significant impact on availability (s 30BC) or within 72 hours after becoming aware of any other relevant impact (s 30BD), depending on the incident's impact on the asset; the recipient is ASD (the note to Definitions Rules r 18; s 30BF).",
   "basis": "Part 2B applies to an asset specified in the Application Rules r 5(1) or declared under s 51 with a determination that Part 2B applies (s 30BB(1)); the responsible entity for the asset is the entity liable (s 30BC(1)(a), 30BD(1)(a))",
   "conditions": [
    "critical food and grocery asset: specified in Application Rules r 5(1)(h)"
   ],
   "note": null,
   "missing_facts": [
    "critical food and grocery asset: whether the entity is a critical supermarket retailer, a critical food wholesaler or a critical grocery wholesaler under s 12K(1)(b) and the rules (Definitions Rules r 15(1) names Aldi Pty Limited, Coles Group Limited and Woolworths Group Limited as critical supermarket retailers and r 15(2) names MetCash Trading Limited as a critical grocery wholesaler; no critical food wholesaler is named)",
    "critical food and grocery asset: whether the asset is a network used for the distribution or supply of essential food or essential groceries (s 12K(1)(a))",
    "critical food and grocery asset: whether the entity is the responsible entity for the asset (s 12L(16))",
    "whether the entity is the responsible entity for the asset (s 12L)"
   ],
   "obligations": [
    {
     "id": "soci_part2b_12_hour_report",
     "regime": "soci_incident_reporting",
     "requirement": "Give the relevant Commonwealth body a report about the incident, in writing in the approved form or orally (if oral, a written record in the approved form must follow).",
     "legal_source": "SOCI Act s 30BC(1), (2), (3)",
     "deadline": "as soon as practicable, and in any event within 12 hours, after the entity becomes aware",
     "deadline_trigger": "becoming aware that a cyber security incident has occurred or is occurring and has had, or is having, a significant impact (whether direct or indirect) on the availability of the asset (s 30BC(1)(b))",
     "recipient": "ASD (the relevant Commonwealth body for a report under s 30BC(1) or s 30BD(1): the SOCI (Definitions) Rules (LIN 21/039) 2021 r 18 specifies the Department for s 30BF(a) only for the exemption powers in ss 30BC(5) and 30BD(5), and the note to r 18 states that for other provisions of Part 2B the relevant Commonwealth body is ASD)",
     "penalty": "civil penalty: 50 penalty units (s 30BC(1)); a further 50 penalty units for failing to give the written record (s 30BC(3))",
     "applies_if": "only if the incident has had, or is having, a significant impact (whether direct or indirect) on the availability of the asset (not indicated by incident_type=ransomware_payment)",
     "notes": "If the report is given orally, the written record in the approved form must be given to the body within 84 hours after the oral report (s 30BC(3)(b)). Section 30BEA defines a significant impact on availability: the asset is used in connection with the provision of essential goods or services and the incident has materially disrupted the availability of those essential goods or services, or circumstances specified in the rules exist."
    },
    {
     "id": "soci_part2b_72_hour_report",
     "regime": "soci_incident_reporting",
     "requirement": "Give the relevant Commonwealth body a report about the incident, in writing in the approved form or orally (if oral, a written record in the approved form must follow).",
     "legal_source": "SOCI Act s 30BD(1), (2), (3); s 8G(2) (relevant impact)",
     "deadline": "as soon as practicable, and in any event within 72 hours, after the entity becomes aware",
     "deadline_trigger": "becoming aware that a cyber security incident has occurred, is occurring or is imminent and has had, is having, or is likely to have, a relevant impact on the asset — an impact on availability, integrity, reliability or the confidentiality of information about the asset, information stored in the asset, or computer data (s 30BD(1)(b); s 8G(2))",
     "recipient": "ASD (the relevant Commonwealth body for a report under s 30BC(1) or s 30BD(1): the SOCI (Definitions) Rules (LIN 21/039) 2021 r 18 specifies the Department for s 30BF(a) only for the exemption powers in ss 30BC(5) and 30BD(5), and the note to r 18 states that for other provisions of Part 2B the relevant Commonwealth body is ASD)",
     "penalty": "civil penalty: 50 penalty units (s 30BD(1)); a further 50 penalty units for failing to give the written record (s 30BD(3))",
     "applies_if": "the incident has had, is having, or is likely to have, a relevant impact on the asset (not stated by incident_type=ransomware_payment)",
     "notes": "If the report is given orally, the written record in the approved form must be given to the body within 48 hours after the oral report (s 30BD(3)(b))."
    }
   ]
  },
  {
   "id": "ransomware_payment_reporting",
   "name": "Cyber Security Act 2024 Part 3 — ransomware payment reporting",
   "status": "certain",
   "applies": true,
   "summary": "Part 3 (ransomware payment reporting): applies — the entity is a reporting business entity and must report the payment to the Department and ASD within 72 hours of making it or becoming aware it was made (s 27(1)); the turnover threshold is $3 million (Cyber Security (Ransomware Payment Reporting) Rules 2025 r 6(1); a business carried on for part of the previous financial year uses the formula in r 6(2)).",
   "basis": "turnover above $3 million satisfies the turnover limb (s 26(2)(a)) unless the entity is a responsible entity for a critical infrastructure asset; if it is, the matched asset class (critical food and grocery asset) is one to which Part 2B applies, so s 26(2)(b) is satisfied (the input does not say whether the entity carries on a business in Australia; entity_type is taken to mean that it does)",
   "conditions": [
    "s 26(2)(a): carrying on a business in Australia with annual turnover for the previous financial year exceeding $3 million, and not a Commonwealth body or State body, and not a responsible entity for a critical infrastructure asset; or s 26(2)(b): a responsible entity for a critical infrastructure asset to which Part 2B of the SOCI Act applies"
   ],
   "note": null,
   "missing_facts": [
    "critical food and grocery asset: whether the entity is a critical supermarket retailer, a critical food wholesaler or a critical grocery wholesaler under s 12K(1)(b) and the rules (Definitions Rules r 15(1) names Aldi Pty Limited, Coles Group Limited and Woolworths Group Limited as critical supermarket retailers and r 15(2) names MetCash Trading Limited as a critical grocery wholesaler; no critical food wholesaler is named)",
    "critical food and grocery asset: whether the asset is a network used for the distribution or supply of essential food or essential groceries (s 12K(1)(a))",
    "critical food and grocery asset: whether the entity is the responsible entity for the asset (s 12L(16))"
   ],
   "obligations": [
    {
     "id": "csa_part3_ransomware_payment_report",
     "regime": "ransomware_payment_reporting",
     "requirement": "Give the designated Commonwealth body a ransomware payment report containing the matters in s 27(2) that the entity knows or can find out by reasonable search or enquiry (contact and business details, the cyber security incident and its impact, the demand, the payment, and communications with the extorting entity), in the approved form and manner (s 27(4); Rules r 7).",
     "legal_source": "Cyber Security Act 2024 s 27(1), (2), (4); Cyber Security (Ransomware Payment Reporting) Rules 2025 r 7",
     "deadline": "within 72 hours",
     "deadline_trigger": "after making the ransomware payment or becoming aware that the ransomware payment has been made (whichever is applicable) (s 27(1))",
     "recipient": "the designated Commonwealth body: the Department and ASD (Cyber Security Act s 8(b); no rules specifying a Department or body for s 8 were found on the Federal Register on 2026-12-23)",
     "penalty": "civil penalty: 60 penalty units (s 27(5))",
     "applies_if": null,
     "notes": "Part 3 commenced 29 May 2025 (s 2, table item 3). Information in a ransomware payment report is not admissible in evidence against the reporting business entity in the proceedings listed in s 32; protection from liability for acts done in good faith in compliance with s 27 (s 28)."
    }
   ]
  },
  {
   "id": "notifiable_data_breach",
   "name": "Privacy Act 1988 Part IIIC — notifiable data breaches scheme",
   "status": "conditional",
   "applies": null,
   "summary": "Part IIIC (notifiable data breaches): may apply — annual turnover above $3,000,000 means the entity is not a small business operator (s 6D(1)) and so is an organisation and an APP entity (s 6C(1)); if the incident is an eligible data breach of personal information, assess within 30 days (s 26WH(2)), give a statement to the OAIC as soon as practicable (s 26WK(2)) and notify affected individuals as soon as practicable (s 26WL).",
   "basis": "annual turnover AUD 50,000,000 is above $3,000,000, so the entity is not a small business operator (s 6D(1)) and is an organisation (s 6C(1))",
   "conditions": [
    "the incident is an eligible data breach: unauthorised access to, unauthorised disclosure of, or loss of, personal information held by the entity that a reasonable person would conclude is likely to result in serious harm to the individuals (s 26WE(2))",
    "the entity is an APP entity: an organisation is a body corporate, partnership, trust, unincorporated association or individual that is not a small business operator, a registered political party, an agency or a State or Territory authority (s 6C(1))"
   ],
   "note": "A ransomware payment does not itself trigger Part IIIC; the scheme applies only if the incident was also an eligible data breach of personal information (s 26WE(2)).",
   "missing_facts": [
    "whether the information involved is personal information (s 6(1))",
    "(3 more omitted)"
   ],
   "obligations": [
    "privacy_ndb_assessment_30_days",
    "privacy_ndb_statement_to_commissioner",
    "privacy_ndb_notify_individuals"
   ],
   "obligations_note": "ids only; full objects are in the top-level \"obligations\" array"
  }
 ],
 "obligations": [
  {
   "id": "soci_part2b_12_hour_report",
   "regime": "soci_incident_reporting",
   "requirement": "Give the relevant Commonwealth body a report about the incident, in writing in the approved form or orally (if oral, a written record in the approved form must follow).",
   "legal_source": "SOCI Act s 30BC(1), (2), (3)",
   "deadline": "as soon as practicable, and in any event within 12 hours, after the entity becomes aware",
   "deadline_trigger": "becoming aware that a cyber security incident has occurred or is occurring and has had, or is having, a significant impact (whether direct or indirect) on the availability of the asset (s 30BC(1)(b))",
   "recipient": "ASD (the relevant Commonwealth body for a report under s 30BC(1) or s 30BD(1): the SOCI (Definitions) Rules (LIN 21/039) 2021 r 18 specifies the Department for s 30BF(a) only for the exemption powers in ss 30BC(5) and 30BD(5), and the note to r 18 states that for other provisions of Part 2B the relevant Commonwealth body is ASD)",
   "penalty": "civil penalty: 50 penalty units (s 30BC(1)); a further 50 penalty units for failing to give the written record (s 30BC(3))",
   "applies_if": "only if the incident has had, or is having, a significant impact (whether direct or indirect) on the availability of the asset (not indicated by incident_type=ransomware_payment)",
   "notes": "If the report is given orally, the written record in the approved form must be given to the body within 84 hours after the oral report (s 30BC(3)(b)). Section 30BEA defines a significant impact on availability: the asset is used in connection with the provision of essential goods or services and the incident has materially disrupted the availability of those essential goods or services, or circumstances specified in the rules exist.",
   "regime_name": "Security of Critical Infrastructure Act 2018 Part 2B — mandatory cyber incident reporting",
   "regime_status": "conditional"
  },
  {
   "id": "soci_part2b_72_hour_report",
   "regime": "soci_incident_reporting",
   "requirement": "Give the relevant Commonwealth body a report about the incident, in writing in the approved form or orally (if oral, a written record in the approved form must follow).",
   "legal_source": "SOCI Act s 30BD(1), (2), (3); s 8G(2) (relevant impact)",
   "deadline": "as soon as practicable, and in any event within 72 hours, after the entity becomes aware",
   "deadline_trigger": "becoming aware that a cyber security incident has occurred, is occurring or is imminent and has had, is having, or is likely to have, a relevant impact on the asset — an impact on availability, integrity, reliability or the confidentiality of information about the asset, information stored in the asset, or computer data (s 30BD(1)(b); s 8G(2))",
   "recipient": "ASD (the relevant Commonwealth body for a report under s 30BC(1) or s 30BD(1): the SOCI (Definitions) Rules (LIN 21/039) 2021 r 18 specifies the Department for s 30BF(a) only for the exemption powers in ss 30BC(5) and 30BD(5), and the note to r 18 states that for other provisions of Part 2B the relevant Commonwealth body is ASD)",
   "penalty": "civil penalty: 50 penalty units (s 30BD(1)); a further 50 penalty units for failing to give the written record (s 30BD(3))",
   "applies_if": "the incident has had, is having, or is likely to have, a relevant impact on the asset (not stated by incident_type=ransomware_payment)",
   "notes": "If the report is given orally, the written record in the approved form must be given to the body within 48 hours after the oral report (s 30BD(3)(b)).",
   "regime_name": "Security of Critical Infrastructure Act 2018 Part 2B — mandatory cyber incident reporting",
   "regime_status": "conditional"
  },
  {
   "id": "csa_part3_ransomware_payment_report",
   "regime": "ransomware_payment_reporting",
   "requirement": "Give the designated Commonwealth body a ransomware payment report containing the matters in s 27(2) that the entity knows or can find out by reasonable search or enquiry (contact and business details, the cyber security incident and its impact, the demand, the payment, and communications with the extorting entity), in the approved form and manner (s 27(4); Rules r 7).",
   "legal_source": "Cyber Security Act 2024 s 27(1), (2), (4); Cyber Security (Ransomware Payment Reporting) Rules 2025 r 7",
   "deadline": "within 72 hours",
   "deadline_trigger": "after making the ransomware payment or becoming aware that the ransomware payment has been made (whichever is applicable) (s 27(1))",
   "recipient": "the designated Commonwealth body: the Department and ASD (Cyber Security Act s 8(b); no rules specifying a Department or body for s 8 were found on the Federal Register on 2026-12-23)",
   "penalty": "civil penalty: 60 penalty units (s 27(5))",
   "applies_if": null,
   "notes": "Part 3 commenced 29 May 2025 (s 2, table item 3). Information in a ransomware payment report is not admissible in evidence against the reporting business entity in the proceedings listed in s 32; protection from liability for acts done in good faith in compliance with s 27 (s 28).",
   "regime_name": "Cyber Security Act 2024 Part 3 — ransomware payment reporting",
   "regime_status": "certain"
  }
 ],
 "obligations_omitted_ids": [
  "soci_part2_initial_information",
  "soci_part2_notifiable_event",
  "soci_part2a_adopt_cirmp",
  "soci_part2a_comply",
  "soci_part2a_review",
  "soci_part2a_update",
  "soci_part2a_annual_report",
  "privacy_ndb_assessment_30_days",
  "privacy_ndb_statement_to_commissioner",
  "privacy_ndb_notify_individuals"
 ],
 "disclaimer": "General information only, not legal advice. Whether an asset is a critical infrastructure asset depends on the definitions in the Security of Critical Infrastructure Act 2018, the rules made under it and any declaration by the Minister (s 51); the Register of Critical Infrastructure Assets is not public (s 22).",
 "not_legal_advice": true,
 "legislation": {
  "soci": {
   "name": "Security of Critical Infrastructure Act 2018",
   "id": "C2018A00029",
   "compilation": 9,
   "compilation_date": "2026-06-04",
   "registered": "C2026C00213 (registered 05/06/2026)",
   "url": "https://www.legislation.gov.au/C2018A00029/2026-06-04/2026-06-04/text/original/pdf"
  },
  "cyber": {
   "name": "Cyber Security Act 2024",
   "id": "C2024A00098",
   "compilation": 0,
   "compilation_date": "2024-11-29",
   "registered": "C2024A00098 (as made; PDF served 2026-12-23 marked replaced authorised version registered 03/06/2025)",
   "url": "https://www.legislation.gov.au/C2024A00098/asmade/2024-11-29/text/1/pdf"
  },
  "ransom_rules": {
   "name": "Cyber Security (Ransomware Payment Reporting) Rules 2025",
   "id": "F2025L00278",
   "compilation": 0,
   "compilation_date": "2025-03-03",
   "registered": "F2025L00278 (as made)",
   "url": "https://www.legislation.gov.au/F2025L00278/asmade/2025-03-03/text/original/pdf"
  },
  "privacy": {
   "name": "Privacy Act 1988",
   "id": "C2004A03712",
   "compilation": 105,
   "compilation_date": "2026-12-10",
   "registered": "C2026C00555 (registered 17/12/2026)",
   "url": "https://www.legislation.gov.au/C2004A03712/2026-12-10/2026-12-10/text/original/pdf"
  },
  "_note": "six more instruments in the full response"
 },
 "method": "Static rule table read from the authorised legislation text (legislation.gov.au PDFs, downloaded 2026-12-23) and the Federal Register OData API; no network call is made at request time. Matching is keyword-based on the words given and the result is always conditional unless every element of a statutory test is stated in the input. Each regime's status is certain only when the input determines every element of its statutory test; otherwise conditional, with the facts the input does not state listed in missing_facts.",
 "sources": [
  {
   "name": "Security of Critical Infrastructure Act 2018 (C2018A00029), compilation 9, 4 Jun 2026",
   "url": "https://www.legislation.gov.au/C2018A00029/2026-06-04/2026-06-04/text/original/pdf",
   "status": "read",
   "value": "ss 5, 8D, 8E, 8G, 9, 10-12L, 18A, 22-24, 26, 30AB-30AH, 30BB-30BF",
   "read_at": "2026-12-23T07:37:04.000Z"
  },
  {
   "name": "(remaining 14 sources omitted for brevity)",
   "url": "(omitted)",
   "status": "omitted",
   "value": "the full response lists all 15: 11 legislation texts and the OData API as read, and 4 blocked (HTTP 403) pages: cisc.gov.au, cyber.gov.au, homeaffairs.gov.au and oaic.gov.au"
  }
 ],
 "read_at": "2026-12-23T07:40:10.000Z"
}
```

### 3. `GET|POST /intel/soci/classify` — a bank after an availability outage

Request: `{ "sector": "bank", "entity_type": "company", "annual_turnover_aud": "200000000", "incident_type": "availability" }`

Trimmed: as example 2; the focus regime is `soci_incident_reporting`.

```json
{
 "answer": "Critical infrastructure asset classification: may be a critical banking asset (s 12G; s 9(1)(da); s 8E(4)(a)), which depends on facts the input does not state. Part 2B (mandatory cyber incident reporting): may apply if the asset is a critical infrastructure asset to which Part 2B applies and the entity is its responsible entity — report to ASD as soon as practicable and within 12 hours after becoming aware of a significant impact on the availability of the asset (s 30BC), or within 72 hours after becoming aware of any other relevant impact (s 30BD); the recipient is ASD (the note to Definitions Rules r 18; s 30BF). Does not apply on the stated facts: Security of Critical Infrastructure Act 2018 Part 2 (Register of Critical Infrastructure Assets); Security of Critical Infrastructure Act 2018 Part 2A (critical infrastructure risk management program); Cyber Security Act 2024 Part 3 (ransomware payment reporting); Privacy Act 1988 Part IIIC (notifiable data breaches scheme). General information only, not legal advice. Whether an asset is a critical infrastructure asset depends on the definitions in the Security of Critical Infrastructure Act 2018, the rules made under it and any declaration by the Minister (s 51); the Register of Critical Infrastructure Assets is not public (s 22).",
 "brief": "incident report may apply; register no; CIRMP no; ransomware report no",
 "query": {
  "words": "bank",
  "entity_type": "company",
  "entity_type_stated": true,
  "annual_turnover_aud": 200000000,
  "annual_turnover_stated": true,
  "incident_type": "availability",
  "incident_type_stated": true,
  "carries_on_business_in_australia": true,
  "carries_on_business_stated": false
 },
 "assumptions": [
  "carries_on_business_in_australia was not given; taken as yes from entity_type (pass carries_on_business_in_australia=no if it is not)"
 ],
 "status_counts": {
  "certain": [],
  "conditional": [
   "soci_incident_reporting"
  ],
  "does_not_apply": [
   "soci_register",
   "soci_cirmp",
   "ransomware_payment_reporting",
   "notifiable_data_breach"
  ]
 },
 "soci_classification": {
  "status": "conditional",
  "summary": "Critical infrastructure asset classification: may be a critical banking asset (s 12G; s 9(1)(da); s 8E(4)(a)), which depends on facts the input does not state.",
  "sectors": [
   {
    "key": "financial-services-markets",
    "name": "the financial services and markets sector",
    "paragraph": "s 8D(c)",
    "matched_terms": [
     "bank"
    ]
   }
  ],
  "asset_classes": [
   {
    "key": "critical_banking_asset",
    "name": "critical banking asset",
    "sector": "financial-services-markets",
    "sector_name": "the financial services and markets sector",
    "definition": "s 12G",
    "critical_infrastructure_asset": "s 9(1)(da)",
    "deemed_sector_asset": "s 8E(4)(a)",
    "responsible_entity": "s 12L(5)",
    "statutory_test": "An asset owned or operated by an authorised deposit-taking institution (ADI) that is critical to the security and reliability of the financial services and markets sector and used in connection with the carrying on of banking business (s 12G(1)(a)), or owned or operated by a related body corporate of such an ADI (s 12G(1)(b)).",
    "rules_threshold": "Definitions Rules r 12: an ADI, or a body corporate, with assets over $50 billion is critical to the security and reliability of the financial services and markets sector.",
    "matched_terms": [
     "bank"
    ],
    "matched_by": "asset class keywords",
    "status": "conditional",
    "missing_facts": [
     "whether the entity is an authorised deposit-taking institution with assets over $50 billion, or a related body corporate of one (s 12G; Definitions Rules r 12)",
     "whether the asset is used in connection with the carrying on of banking business (s 12G(1)(a)(iii))",
     "whether the entity is the ADI or related body corporate (s 12L(5))"
    ],
    "regimes": {
     "register_part2": {
      "applies_if_asset_is_ci_asset": false,
      "basis": "not specified in the Application Rules (LIN 22/026) 2022 r 4(1)",
      "note": "Part 2 would apply only if the asset is the subject of a declaration under s 51 determining that Part 2 applies (s 18A(1)(b)) or was a critical infrastructure asset immediately before s 18A commenced (s 18A(1)(c))."
     },
     "cirmp_part2a": {
      "applies_if_asset_is_ci_asset": false,
      "basis": "not specified in the CIRMP Rules (LIN 23/006) 2023 r 4(1) or another instrument found",
      "note": "Part 2A would apply only if the asset is the subject of a declaration under s 51 determining that Part 2A applies (s 30AB(1)(b))."
     },
     "incident_reporting_part2b": {
      "applies_if_asset_is_ci_asset": true,
      "basis": "Application Rules r 5(1)(d)",
      "note": null
     }
    }
   }
  ],
  "facts_missing": [
   "whether the entity is an authorised deposit-taking institution with assets over $50 billion, or a related body corporate of one (s 12G; Definitions Rules r 12)",
   "whether the asset is used in connection with the carrying on of banking business (s 12G(1)(a)(iii))",
   "whether the entity is the ADI or related body corporate (s 12L(5))"
  ],
  "notes": []
 },
 "regimes": [
  {
   "id": "soci_register",
   "name": "Security of Critical Infrastructure Act 2018 Part 2 — Register of Critical Infrastructure Assets",
   "status": "does_not_apply",
   "applies": false,
   "summary": "Part 2 (Register of Critical Infrastructure Assets): does not apply to the matched asset class (critical banking asset) under the Application Rules r 4(1) as it stands — Part 2 is not specified for it there, and would apply only if the asset was a critical infrastructure asset immediately before s 18A commenced (s 18A(1)(c)) or is declared under s 51 (s 18A(1)(b)).",
   "basis": "critical banking asset: not specified in the Application Rules (LIN 22/026) 2022 r 4(1)",
   "conditions": [],
   "note": "Part 2 would apply only if the asset is the subject of a declaration under s 51 determining that Part 2 applies (s 18A(1)(b)) or was a critical infrastructure asset immediately before s 18A commenced (s 18A(1)(c)).",
   "missing_facts": [],
   "obligations": [],
   "obligations_note": "ids only; full objects are in the top-level \"obligations\" array"
  },
  {
   "id": "soci_cirmp",
   "name": "Security of Critical Infrastructure Act 2018 Part 2A — critical infrastructure risk management program",
   "status": "does_not_apply",
   "applies": false,
   "summary": "Part 2A (critical infrastructure risk management program): does not apply to the matched asset class (critical banking asset) — Part 2A is not specified for it in the rules found.",
   "basis": "critical banking asset: not specified in the CIRMP Rules (LIN 23/006) 2023 r 4(1) or another instrument found",
   "conditions": [],
   "note": "Part 2A would apply only if the asset is the subject of a declaration under s 51 determining that Part 2A applies (s 30AB(1)(b)).",
   "missing_facts": [],
   "obligations": [],
   "obligations_note": "ids only; full objects are in the top-level \"obligations\" array"
  },
  {
   "id": "soci_incident_reporting",
   "name": "Security of Critical Infrastructure Act 2018 Part 2B — mandatory cyber incident reporting",
   "status": "conditional",
   "applies": null,
   "summary": "Part 2B (mandatory cyber incident reporting): may apply if the asset is a critical infrastructure asset to which Part 2B applies and the entity is its responsible entity — report to ASD as soon as practicable and within 12 hours after becoming aware of a significant impact on the availability of the asset (s 30BC), or within 72 hours after becoming aware of any other relevant impact (s 30BD); the recipient is ASD (the note to Definitions Rules r 18; s 30BF).",
   "basis": "Part 2B applies to an asset specified in the Application Rules r 5(1) or declared under s 51 with a determination that Part 2B applies (s 30BB(1)); the responsible entity for the asset is the entity liable (s 30BC(1)(a), 30BD(1)(a))",
   "conditions": [
    "critical banking asset: specified in Application Rules r 5(1)(d)"
   ],
   "note": null,
   "missing_facts": [
    "critical banking asset: whether the entity is an authorised deposit-taking institution with assets over $50 billion, or a related body corporate of one (s 12G; Definitions Rules r 12)",
    "critical banking asset: whether the asset is used in connection with the carrying on of banking business (s 12G(1)(a)(iii))",
    "critical banking asset: whether the entity is the ADI or related body corporate (s 12L(5))",
    "whether the entity is the responsible entity for the asset (s 12L)"
   ],
   "obligations": [
    {
     "id": "soci_part2b_12_hour_report",
     "regime": "soci_incident_reporting",
     "requirement": "Give the relevant Commonwealth body a report about the incident, in writing in the approved form or orally (if oral, a written record in the approved form must follow).",
     "legal_source": "SOCI Act s 30BC(1), (2), (3)",
     "deadline": "as soon as practicable, and in any event within 12 hours, after the entity becomes aware",
     "deadline_trigger": "becoming aware that a cyber security incident has occurred or is occurring and has had, or is having, a significant impact (whether direct or indirect) on the availability of the asset (s 30BC(1)(b))",
     "recipient": "ASD (the relevant Commonwealth body for a report under s 30BC(1) or s 30BD(1): the SOCI (Definitions) Rules (LIN 21/039) 2021 r 18 specifies the Department for s 30BF(a) only for the exemption powers in ss 30BC(5) and 30BD(5), and the note to r 18 states that for other provisions of Part 2B the relevant Commonwealth body is ASD)",
     "penalty": "civil penalty: 50 penalty units (s 30BC(1)); a further 50 penalty units for failing to give the written record (s 30BC(3))",
     "applies_if": "the incident has had, or is having, a significant impact (whether direct or indirect) on the availability of the asset; the input states an availability incident but not whether the impact is significant",
     "notes": "If the report is given orally, the written record in the approved form must be given to the body within 84 hours after the oral report (s 30BC(3)(b)). Section 30BEA defines a significant impact on availability: the asset is used in connection with the provision of essential goods or services and the incident has materially disrupted the availability of those essential goods or services, or circumstances specified in the rules exist."
    },
    {
     "id": "soci_part2b_72_hour_report",
     "regime": "soci_incident_reporting",
     "requirement": "Give the relevant Commonwealth body a report about the incident, in writing in the approved form or orally (if oral, a written record in the approved form must follow).",
     "legal_source": "SOCI Act s 30BD(1), (2), (3); s 8G(2) (relevant impact)",
     "deadline": "as soon as practicable, and in any event within 72 hours, after the entity becomes aware",
     "deadline_trigger": "becoming aware that a cyber security incident has occurred, is occurring or is imminent and has had, is having, or is likely to have, a relevant impact on the asset — an impact on availability, integrity, reliability or the confidentiality of information about the asset, information stored in the asset, or computer data (s 30BD(1)(b); s 8G(2))",
     "recipient": "ASD (the relevant Commonwealth body for a report under s 30BC(1) or s 30BD(1): the SOCI (Definitions) Rules (LIN 21/039) 2021 r 18 specifies the Department for s 30BF(a) only for the exemption powers in ss 30BC(5) and 30BD(5), and the note to r 18 states that for other provisions of Part 2B the relevant Commonwealth body is ASD)",
     "penalty": "civil penalty: 50 penalty units (s 30BD(1)); a further 50 penalty units for failing to give the written record (s 30BD(3))",
     "applies_if": "the incident has had, is having, or is likely to have, a relevant impact on the asset (s 8G(2)); a significant availability impact is a relevant impact, and so is a lesser availability impact",
     "notes": "If the report is given orally, the written record in the approved form must be given to the body within 48 hours after the oral report (s 30BD(3)(b))."
    }
   ]
  },
  {
   "id": "ransomware_payment_reporting",
   "name": "Cyber Security Act 2024 Part 3 — ransomware payment reporting",
   "status": "does_not_apply",
   "applies": false,
   "summary": "Cyber Security Act 2024 Part 3 does not apply on the stated facts: incident_type=availability states no ransomware payment; Part 3 applies only if a ransomware payment is made, or the entity becomes aware that another entity provided one on its behalf (s 26(1)(e)).",
   "basis": "s 26(1)(e): the Part applies only where the entity provides, or is aware another entity has provided on its behalf, a ransomware payment to the extorting entity",
   "conditions": [],
   "note": "If a ransomware payment is made or becomes known, re-run with incident_type=ransomware_payment.",
   "missing_facts": [],
   "obligations": [],
   "obligations_note": "ids only; full objects are in the top-level \"obligations\" array"
  },
  {
   "id": "notifiable_data_breach",
   "name": "Privacy Act 1988 Part IIIC — notifiable data breaches scheme",
   "status": "does_not_apply",
   "applies": false,
   "summary": "Part IIIC (notifiable data breaches): does not apply on the stated incident type (availability) — an eligible data breach requires unauthorised access to, unauthorised disclosure of, or loss of, personal information that a reasonable person would conclude is likely to result in serious harm (s 26WE(2)).",
   "basis": "s 26WE(2) (meaning of eligible data breach)",
   "conditions": [],
   "note": "If personal information was also accessed, disclosed or lost, re-run with incident_type=data_breach.",
   "missing_facts": [],
   "obligations": [],
   "obligations_note": "ids only; full objects are in the top-level \"obligations\" array"
  }
 ],
 "obligations": [
  {
   "id": "soci_part2b_12_hour_report",
   "regime": "soci_incident_reporting",
   "requirement": "Give the relevant Commonwealth body a report about the incident, in writing in the approved form or orally (if oral, a written record in the approved form must follow).",
   "legal_source": "SOCI Act s 30BC(1), (2), (3)",
   "deadline": "as soon as practicable, and in any event within 12 hours, after the entity becomes aware",
   "deadline_trigger": "becoming aware that a cyber security incident has occurred or is occurring and has had, or is having, a significant impact (whether direct or indirect) on the availability of the asset (s 30BC(1)(b))",
   "recipient": "ASD (the relevant Commonwealth body for a report under s 30BC(1) or s 30BD(1): the SOCI (Definitions) Rules (LIN 21/039) 2021 r 18 specifies the Department for s 30BF(a) only for the exemption powers in ss 30BC(5) and 30BD(5), and the note to r 18 states that for other provisions of Part 2B the relevant Commonwealth body is ASD)",
   "penalty": "civil penalty: 50 penalty units (s 30BC(1)); a further 50 penalty units for failing to give the written record (s 30BC(3))",
   "applies_if": "the incident has had, or is having, a significant impact (whether direct or indirect) on the availability of the asset; the input states an availability incident but not whether the impact is significant",
   "notes": "If the report is given orally, the written record in the approved form must be given to the body within 84 hours after the oral report (s 30BC(3)(b)). Section 30BEA defines a significant impact on availability: the asset is used in connection with the provision of essential goods or services and the incident has materially disrupted the availability of those essential goods or services, or circumstances specified in the rules exist.",
   "regime_name": "Security of Critical Infrastructure Act 2018 Part 2B — mandatory cyber incident reporting",
   "regime_status": "conditional"
  },
  {
   "id": "soci_part2b_72_hour_report",
   "regime": "soci_incident_reporting",
   "requirement": "Give the relevant Commonwealth body a report about the incident, in writing in the approved form or orally (if oral, a written record in the approved form must follow).",
   "legal_source": "SOCI Act s 30BD(1), (2), (3); s 8G(2) (relevant impact)",
   "deadline": "as soon as practicable, and in any event within 72 hours, after the entity becomes aware",
   "deadline_trigger": "becoming aware that a cyber security incident has occurred, is occurring or is imminent and has had, is having, or is likely to have, a relevant impact on the asset — an impact on availability, integrity, reliability or the confidentiality of information about the asset, information stored in the asset, or computer data (s 30BD(1)(b); s 8G(2))",
   "recipient": "ASD (the relevant Commonwealth body for a report under s 30BC(1) or s 30BD(1): the SOCI (Definitions) Rules (LIN 21/039) 2021 r 18 specifies the Department for s 30BF(a) only for the exemption powers in ss 30BC(5) and 30BD(5), and the note to r 18 states that for other provisions of Part 2B the relevant Commonwealth body is ASD)",
   "penalty": "civil penalty: 50 penalty units (s 30BD(1)); a further 50 penalty units for failing to give the written record (s 30BD(3))",
   "applies_if": "the incident has had, is having, or is likely to have, a relevant impact on the asset (s 8G(2)); a significant availability impact is a relevant impact, and so is a lesser availability impact",
   "notes": "If the report is given orally, the written record in the approved form must be given to the body within 48 hours after the oral report (s 30BD(3)(b)).",
   "regime_name": "Security of Critical Infrastructure Act 2018 Part 2B — mandatory cyber incident reporting",
   "regime_status": "conditional"
  }
 ],
 "obligations_omitted_ids": [],
 "disclaimer": "General information only, not legal advice. Whether an asset is a critical infrastructure asset depends on the definitions in the Security of Critical Infrastructure Act 2018, the rules made under it and any declaration by the Minister (s 51); the Register of Critical Infrastructure Assets is not public (s 22).",
 "not_legal_advice": true,
 "legislation": {
  "soci": {
   "name": "Security of Critical Infrastructure Act 2018",
   "id": "C2018A00029",
   "compilation": 9,
   "compilation_date": "2026-06-04",
   "registered": "C2026C00213 (registered 05/06/2026)",
   "url": "https://www.legislation.gov.au/C2018A00029/2026-06-04/2026-06-04/text/original/pdf"
  },
  "cyber": {
   "name": "Cyber Security Act 2024",
   "id": "C2024A00098",
   "compilation": 0,
   "compilation_date": "2024-11-29",
   "registered": "C2024A00098 (as made; PDF served 2026-12-23 marked replaced authorised version registered 03/06/2025)",
   "url": "https://www.legislation.gov.au/C2024A00098/asmade/2024-11-29/text/1/pdf"
  },
  "ransom_rules": {
   "name": "Cyber Security (Ransomware Payment Reporting) Rules 2025",
   "id": "F2025L00278",
   "compilation": 0,
   "compilation_date": "2025-03-03",
   "registered": "F2025L00278 (as made)",
   "url": "https://www.legislation.gov.au/F2025L00278/asmade/2025-03-03/text/original/pdf"
  },
  "privacy": {
   "name": "Privacy Act 1988",
   "id": "C2004A03712",
   "compilation": 105,
   "compilation_date": "2026-12-10",
   "registered": "C2026C00555 (registered 17/12/2026)",
   "url": "https://www.legislation.gov.au/C2004A03712/2026-12-10/2026-12-10/text/original/pdf"
  },
  "_note": "six more instruments in the full response"
 },
 "method": "Static rule table read from the authorised legislation text (legislation.gov.au PDFs, downloaded 2026-12-23) and the Federal Register OData API; no network call is made at request time. Matching is keyword-based on the words given and the result is always conditional unless every element of a statutory test is stated in the input. Each regime's status is certain only when the input determines every element of its statutory test; otherwise conditional, with the facts the input does not state listed in missing_facts.",
 "sources": [
  {
   "name": "Security of Critical Infrastructure Act 2018 (C2018A00029), compilation 9, 4 Jun 2026",
   "url": "https://www.legislation.gov.au/C2018A00029/2026-06-04/2026-06-04/text/original/pdf",
   "status": "read",
   "value": "ss 5, 8D, 8E, 8G, 9, 10-12L, 18A, 22-24, 26, 30AB-30AH, 30BB-30BF",
   "read_at": "2026-12-23T07:37:04.000Z"
  },
  {
   "name": "(remaining 14 sources omitted for brevity)",
   "url": "(omitted)",
   "status": "omitted",
   "value": "the full response lists all 15: 11 legislation texts and the OData API as read, and 4 blocked (HTTP 403) pages: cisc.gov.au, cyber.gov.au, homeaffairs.gov.au and oaic.gov.au"
  }
 ],
 "read_at": "2026-12-23T07:40:10.000Z"
}
```

### 4. `GET|POST /intel/soci/classify` — a port operator after a data breach

Request: `{ "sector": "port operator", "entity_type": "company", "annual_turnover_aud": "80000000", "incident_type": "data_breach" }`

Trimmed: `sources`, `legislation` and `method` omitted; `soci_classification.asset_classes` keeps the identification fields only; each regime keeps its status, summary, basis, conditions, note and obligation ids; the `obligations` array keeps id, regime, legal_source, deadline, deadline_trigger, recipient, penalty and applies_if.

```json
{
 "answer": "Critical infrastructure asset classification: may be a critical port (s 11; s 9(1)(dm); s 8E(10)(a)), which depends on facts the input does not state. Part 2B (mandatory cyber incident reporting): may apply if the asset is a critical infrastructure asset to which Part 2B applies and the entity is its responsible entity — report to ASD as soon as practicable and within 72 hours after becoming aware of a relevant impact on the asset, which includes a confidentiality impact on information about the asset or information stored in it (s 30BD; s 8G(2)(d)); 12 hours applies only for a significant impact on availability (s 30BC); the recipient is ASD (the note to Definitions Rules r 18; s 30BF). Part IIIC (notifiable data breaches): may apply — annual turnover above $3,000,000 means the entity is not a small business operator (s 6D(1)) and so is an organisation and an APP entity (s 6C(1)); if the incident is an eligible data breach of personal information, assess within 30 days (s 26WH(2)), give a statement to the OAIC as soon as practicable (s 26WK(2)) and notify affected individuals as soon as practicable (s 26WL). Does not apply on the stated facts: Security of Critical Infrastructure Act 2018 Part 2 (Register of Critical Infrastructure Assets); Security of Critical Infrastructure Act 2018 Part 2A (critical infrastructure risk management program); Cyber Security Act 2024 Part 3 (ransomware payment reporting). General information only, not legal advice. Whether an asset is a critical infrastructure asset depends on the definitions in the Security of Critical Infrastructure Act 2018, the rules made under it and any declaration by the Minister (s 51); the Register of Critical Infrastructure Assets is not public (s 22).",
 "brief": "incident report may apply; data breach may apply; register no; CIRMP no",
 "query": {
  "words": "port operator",
  "entity_type": "company",
  "entity_type_stated": true,
  "annual_turnover_aud": 80000000,
  "annual_turnover_stated": true,
  "incident_type": "data_breach",
  "incident_type_stated": true,
  "carries_on_business_in_australia": true,
  "carries_on_business_stated": false
 },
 "status_counts": {
  "certain": [],
  "conditional": [
   "soci_incident_reporting",
   "notifiable_data_breach"
  ],
  "does_not_apply": [
   "soci_register",
   "soci_cirmp",
   "ransomware_payment_reporting"
  ]
 },
 "soci_classification": {
  "status": "conditional",
  "summary": "Critical infrastructure asset classification: may be a critical port (s 11; s 9(1)(dm); s 8E(10)(a)), which depends on facts the input does not state.",
  "asset_classes": [
   {
    "key": "critical_port",
    "name": "critical port",
    "sector": "transport",
    "definition": "s 11",
    "critical_infrastructure_asset": "s 9(1)(dm)",
    "deemed_sector_asset": "s 8E(10)(a)",
    "responsible_entity": "s 12L(17)",
    "matched_terms": [
     "port",
     "port operator"
    ],
    "matched_by": "asset class keywords"
   }
  ],
  "notes": []
 },
 "regimes": [
  {
   "id": "soci_register",
   "status": "does_not_apply",
   "applies": false,
   "summary": "Part 2 (Register of Critical Infrastructure Assets): does not apply to the matched asset class (critical port) under the Application Rules r 4(1) as it stands — Part 2 is not specified for it there, and would apply only if the asset was a critical infrastructure asset immediately before s 18A commenced (s 18A(1)(c)) or is declared under s 51 (s 18A(1)(b)).",
   "basis": "critical port: not specified in the Application Rules (LIN 22/026) 2022 r 4(1)",
   "conditions": [],
   "note": "Part 2 would apply only if the asset is the subject of a declaration under s 51 determining that Part 2 applies (s 18A(1)(b)) or was a critical infrastructure asset immediately before s 18A commenced (s 18A(1)(c)).",
   "obligation_ids": []
  },
  {
   "id": "soci_cirmp",
   "status": "does_not_apply",
   "applies": false,
   "summary": "Part 2A (critical infrastructure risk management program): does not apply to the matched asset class (critical port) — Part 2A is not specified for it in the rules found.",
   "basis": "critical port: not specified in the CIRMP Rules (LIN 23/006) 2023 r 4(1) or another instrument found",
   "conditions": [],
   "note": "Part 2A would apply only if the asset is the subject of a declaration under s 51 determining that Part 2A applies (s 30AB(1)(b)).",
   "obligation_ids": []
  },
  {
   "id": "soci_incident_reporting",
   "status": "conditional",
   "applies": null,
   "summary": "Part 2B (mandatory cyber incident reporting): may apply if the asset is a critical infrastructure asset to which Part 2B applies and the entity is its responsible entity — report to ASD as soon as practicable and within 72 hours after becoming aware of a relevant impact on the asset, which includes a confidentiality impact on information about the asset or information stored in it (s 30BD; s 8G(2)(d)); 12 hours applies only for a significant impact on availability (s 30BC); the recipient is ASD (the note to Definitions Rules r 18; s 30BF).",
   "basis": "Part 2B applies to an asset specified in the Application Rules r 5(1) or declared under s 51 with a determination that Part 2B applies (s 30BB(1)); the responsible entity for the asset is the entity liable (s 30BC(1)(a), 30BD(1)(a))",
   "conditions": [
    "critical port: specified in Application Rules r 5(1)(q)"
   ],
   "note": null,
   "obligation_ids": [
    "soci_part2b_12_hour_report",
    "soci_part2b_72_hour_report"
   ]
  },
  {
   "id": "ransomware_payment_reporting",
   "status": "does_not_apply",
   "applies": false,
   "summary": "Cyber Security Act 2024 Part 3 does not apply on the stated facts: incident_type=data_breach states no ransomware payment; Part 3 applies only if a ransomware payment is made, or the entity becomes aware that another entity provided one on its behalf (s 26(1)(e)).",
   "basis": "s 26(1)(e): the Part applies only where the entity provides, or is aware another entity has provided on its behalf, a ransomware payment to the extorting entity",
   "conditions": [],
   "note": "If a ransomware payment is made or becomes known, re-run with incident_type=ransomware_payment.",
   "obligation_ids": []
  },
  {
   "id": "notifiable_data_breach",
   "status": "conditional",
   "applies": null,
   "summary": "Part IIIC (notifiable data breaches): may apply — annual turnover above $3,000,000 means the entity is not a small business operator (s 6D(1)) and so is an organisation and an APP entity (s 6C(1)); if the incident is an eligible data breach of personal information, assess within 30 days (s 26WH(2)), give a statement to the OAIC as soon as practicable (s 26WK(2)) and notify affected individuals as soon as practicable (s 26WL).",
   "basis": "annual turnover AUD 80,000,000 is above $3,000,000, so the entity is not a small business operator (s 6D(1)) and is an organisation (s 6C(1))",
   "conditions": [
    "the incident is an eligible data breach: unauthorised access to, unauthorised disclosure of, or loss of, personal information held by the entity that a reasonable person would conclude is likely to result in serious harm to the individuals (s 26WE(2))",
    "the entity is an APP entity: an organisation is a body corporate, partnership, trust, unincorporated association or individual that is not a small business operator, a registered political party, an agency or a State or Territory authority (s 6C(1))"
   ],
   "note": null,
   "obligation_ids": [
    "privacy_ndb_assessment_30_days",
    "privacy_ndb_statement_to_commissioner",
    "privacy_ndb_notify_individuals"
   ]
  }
 ],
 "obligations": [
  {
   "id": "soci_part2b_12_hour_report",
   "regime": "soci_incident_reporting",
   "legal_source": "SOCI Act s 30BC(1), (2), (3)",
   "deadline": "as soon as practicable, and in any event within 12 hours, after the entity becomes aware",
   "deadline_trigger": "becoming aware that a cyber security incident has occurred or is occurring and has had, or is having, a significant impact (whether direct or indirect) on the availability of the asset (s 30BC(1)(b))",
   "recipient": "ASD (the relevant Commonwealth body for a report under s 30BC(1) or s 30BD(1): the SOCI (Definitions) Rules (LIN 21/039) 2021 r 18 specifies the Department for s 30BF(a) only for the exemption powers in ss 30BC(5) and 30BD(5), and the note to r 18 states that for other provisions of Part 2B the relevant Commonwealth body is ASD)",
   "penalty": "civil penalty: 50 penalty units (s 30BC(1)); a further 50 penalty units for failing to give the written record (s 30BC(3))",
   "applies_if": "only if the incident has had, or is having, a significant impact (whether direct or indirect) on the availability of the asset (not indicated by incident_type=data_breach)"
  },
  {
   "id": "soci_part2b_72_hour_report",
   "regime": "soci_incident_reporting",
   "legal_source": "SOCI Act s 30BD(1), (2), (3); s 8G(2) (relevant impact)",
   "deadline": "as soon as practicable, and in any event within 72 hours, after the entity becomes aware",
   "deadline_trigger": "becoming aware that a cyber security incident has occurred, is occurring or is imminent and has had, is having, or is likely to have, a relevant impact on the asset — an impact on availability, integrity, reliability or the confidentiality of information about the asset, information stored in the asset, or computer data (s 30BD(1)(b); s 8G(2))",
   "recipient": "ASD (the relevant Commonwealth body for a report under s 30BC(1) or s 30BD(1): the SOCI (Definitions) Rules (LIN 21/039) 2021 r 18 specifies the Department for s 30BF(a) only for the exemption powers in ss 30BC(5) and 30BD(5), and the note to r 18 states that for other provisions of Part 2B the relevant Commonwealth body is ASD)",
   "penalty": "civil penalty: 50 penalty units (s 30BD(1)); a further 50 penalty units for failing to give the written record (s 30BD(3))",
   "applies_if": "the incident has had, is having, or is likely to have, a relevant impact on the asset — a confidentiality impact on information about the asset, information stored in the asset, or computer data is a relevant impact (s 8G(2)(d))"
  },
  {
   "id": "privacy_ndb_assessment_30_days",
   "regime": "notifiable_data_breach",
   "legal_source": "Privacy Act 1988 s 26WH(2)",
   "deadline": "within 30 days (take all reasonable steps to ensure the assessment is completed within 30 days)",
   "deadline_trigger": "after the entity becomes aware of reasonable grounds to suspect that there may have been an eligible data breach of the entity (s 26WH(1)(a))",
   "recipient": null,
   "penalty": "a contravention is taken to be an interference with the privacy of an individual (s 13(4A))",
   "applies_if": "the entity is aware of reasonable grounds to suspect an eligible data breach but is not yet aware of reasonable grounds to believe one has happened (s 26WH(1))"
  },
  {
   "id": "privacy_ndb_statement_to_commissioner",
   "regime": "notifiable_data_breach",
   "legal_source": "Privacy Act 1988 s 26WK(2), (3)",
   "deadline": "as soon as practicable",
   "deadline_trigger": "after the entity becomes aware that there are reasonable grounds to believe that there has been an eligible data breach of the entity (s 26WK(1))",
   "recipient": "the Commissioner (Information Commissioner, Office of the Australian Information Commissioner, OAIC)",
   "penalty": "a contravention is taken to be an interference with the privacy of an individual (s 13(4A))",
   "applies_if": null
  },
  {
   "id": "privacy_ndb_notify_individuals",
   "regime": "notifiable_data_breach",
   "legal_source": "Privacy Act 1988 s 26WL(2), (3)",
   "deadline": "as soon as practicable",
   "deadline_trigger": "after the completion of the preparation of the statement (s 26WL(3))",
   "recipient": "the affected individuals (or the entity's website if individual notification is not practicable) (s 26WL(2))",
   "penalty": "a contravention is taken to be an interference with the privacy of an individual (s 13(4A))",
   "applies_if": null
  }
 ],
 "disclaimer": "General information only, not legal advice. Whether an asset is a critical infrastructure asset depends on the definitions in the Security of Critical Infrastructure Act 2018, the rules made under it and any declaration by the Minister (s 51); the Register of Critical Infrastructure Assets is not public (s 22).",
 "not_legal_advice": true,
 "read_at": "2026-12-23T07:40:10.000Z"
}
```

### 5. `GET|POST /intel/soci/classify` — a federal government department after a data breach

Request: `{ "entity_type": "commonwealth_body", "incident_type": "data_breach" }`

Trimmed: as example 4.

```json
{
 "answer": "Critical infrastructure asset classification: no sector or asset description was given, so no asset class in s 9(1) was tested. An asset owned by the Commonwealth or by a body corporate established by a law of the Commonwealth (other than a government business enterprise) is not a critical infrastructure asset unless it is declared under s 51 or prescribed by the rules (s 9(2A)). Part 2 (Register of Critical Infrastructure Assets): may apply if the entity is the responsible entity for a critical infrastructure asset to which Part 2 applies; no sector or asset description was given to test that. Part 2A (critical infrastructure risk management program): may apply if the entity is the responsible entity for a critical infrastructure asset to which Part 2A applies; no sector or asset description was given to test that. Part 2B (mandatory cyber incident reporting): may apply if the entity is the responsible entity for a critical infrastructure asset to which Part 2B applies — report to ASD within 12 hours after becoming aware of a significant impact on the availability of the asset (s 30BC) or within 72 hours after becoming aware of any other relevant impact (s 30BD); no sector or asset description was given to test that. Part IIIC (notifiable data breaches): may apply — a Commonwealth department or a body established for a public purpose by a Commonwealth law is an agency (s 6(1)), so an APP entity (s 6(1)); if the incident is an eligible data breach of personal information, assess within 30 days (s 26WH(2)), give a statement to the OAIC as soon as practicable (s 26WK(2)) and notify affected individuals as soon as practicable (s 26WL). Does not apply on the stated facts: Cyber Security Act 2024 Part 3 (ransomware payment reporting). General information only, not legal advice. Whether an asset is a critical infrastructure asset depends on the definitions in the Security of Critical Infrastructure Act 2018, the rules made under it and any declaration by the Minister (s 51); the Register of Critical Infrastructure Assets is not public (s 22).",
 "brief": "register may apply; CIRMP may apply; incident report may apply",
 "query": {
  "words": null,
  "entity_type": "commonwealth_body",
  "entity_type_stated": true,
  "annual_turnover_aud": null,
  "annual_turnover_stated": false,
  "incident_type": "data_breach",
  "incident_type_stated": true,
  "carries_on_business_in_australia": false,
  "carries_on_business_stated": false
 },
 "status_counts": {
  "certain": [],
  "conditional": [
   "soci_register",
   "soci_cirmp",
   "soci_incident_reporting",
   "notifiable_data_breach"
  ],
  "does_not_apply": [
   "ransomware_payment_reporting"
  ]
 },
 "soci_classification": {
  "status": "not_determined",
  "summary": "Critical infrastructure asset classification: no sector or asset description was given, so no asset class in s 9(1) was tested. An asset owned by the Commonwealth or by a body corporate established by a law of the Commonwealth (other than a government business enterprise) is not a critical infrastructure asset unless it is declared under s 51 or prescribed by the rules (s 9(2A)).",
  "asset_classes": [],
  "notes": [
   "An asset owned by the Commonwealth or by a body corporate established by a law of the Commonwealth (other than a government business enterprise) is not a critical infrastructure asset unless it is declared under s 51 or prescribed by the rules (s 9(2A))."
  ]
 },
 "regimes": [
  {
   "id": "soci_register",
   "status": "conditional",
   "applies": null,
   "summary": "Part 2 (Register of Critical Infrastructure Assets): may apply if the entity is the responsible entity for a critical infrastructure asset to which Part 2 applies; no sector or asset description was given to test that.",
   "basis": "no sector or asset description was given; Part 2 applies only to a critical infrastructure asset specified in the Application Rules r 4(1), declared under s 51 or a critical infrastructure asset immediately before s 18A commenced (s 18A)",
   "conditions": [
    "the asset is a critical infrastructure asset to which Part 2 applies (s 18A)"
   ],
   "note": null,
   "obligation_ids": [
    "soci_part2_initial_information",
    "soci_part2_notifiable_event"
   ]
  },
  {
   "id": "soci_cirmp",
   "status": "conditional",
   "applies": null,
   "summary": "Part 2A (critical infrastructure risk management program): may apply if the entity is the responsible entity for a critical infrastructure asset to which Part 2A applies; no sector or asset description was given to test that.",
   "basis": "no sector or asset description was given; Part 2A applies only to a critical infrastructure asset specified in the rules or declared under s 51 with a determination that Part 2A applies (s 30AB)",
   "conditions": [
    "the asset is a critical infrastructure asset to which Part 2A applies (s 30AB)"
   ],
   "note": null,
   "obligation_ids": [
    "soci_part2a_adopt_cirmp",
    "soci_part2a_comply",
    "soci_part2a_review",
    "soci_part2a_update",
    "soci_part2a_annual_report"
   ]
  },
  {
   "id": "soci_incident_reporting",
   "status": "conditional",
   "applies": null,
   "summary": "Part 2B (mandatory cyber incident reporting): may apply if the entity is the responsible entity for a critical infrastructure asset to which Part 2B applies — report to ASD within 12 hours after becoming aware of a significant impact on the availability of the asset (s 30BC) or within 72 hours after becoming aware of any other relevant impact (s 30BD); no sector or asset description was given to test that.",
   "basis": "no sector or asset description was given; Part 2B applies only to a critical infrastructure asset specified in the Application Rules r 5(1) or declared under s 51 with a determination that Part 2B applies (s 30BB)",
   "conditions": [
    "the asset is a critical infrastructure asset to which Part 2B applies (s 30BB)"
   ],
   "note": null,
   "obligation_ids": [
    "soci_part2b_12_hour_report",
    "soci_part2b_72_hour_report"
   ]
  },
  {
   "id": "ransomware_payment_reporting",
   "status": "does_not_apply",
   "applies": false,
   "summary": "Cyber Security Act 2024 Part 3 does not apply on the stated facts: incident_type=data_breach states no ransomware payment; Part 3 applies only if a ransomware payment is made, or the entity becomes aware that another entity provided one on its behalf (s 26(1)(e)).",
   "basis": "s 26(1)(e): the Part applies only where the entity provides, or is aware another entity has provided on its behalf, a ransomware payment to the extorting entity",
   "conditions": [],
   "note": "If a ransomware payment is made or becomes known, re-run with incident_type=ransomware_payment.",
   "obligation_ids": []
  },
  {
   "id": "notifiable_data_breach",
   "status": "conditional",
   "applies": null,
   "summary": "Part IIIC (notifiable data breaches): may apply — a Commonwealth department or a body established for a public purpose by a Commonwealth law is an agency (s 6(1)), so an APP entity (s 6(1)); if the incident is an eligible data breach of personal information, assess within 30 days (s 26WH(2)), give a statement to the OAIC as soon as practicable (s 26WK(2)) and notify affected individuals as soon as practicable (s 26WL).",
   "basis": "an agency is an APP entity (Privacy Act s 6(1)); s 26WE(1)(a) applies to an APP entity that holds personal information and must not breach APP 11.1",
   "conditions": [
    "the incident is an eligible data breach: unauthorised access to, unauthorised disclosure of, or loss of, personal information held by the entity that a reasonable person would conclude is likely to result in serious harm to the individuals (s 26WE(2))",
    "the entity is an APP entity: a Commonwealth department, or a body or tribunal established or appointed for a public purpose by or under a Commonwealth law (whether incorporated or not, but not an incorporated company, society or association), is an agency (s 6(1) \"agency\")"
   ],
   "note": null,
   "obligation_ids": [
    "privacy_ndb_assessment_30_days",
    "privacy_ndb_statement_to_commissioner",
    "privacy_ndb_notify_individuals"
   ]
  }
 ],
 "obligations": [
  {
   "id": "soci_part2_initial_information",
   "regime": "soci_register",
   "legal_source": "SOCI Act s 23(2)(a), (3)",
   "deadline": "by the later of the end of the grace period for the asset and the end of 30 days after the day the entity becomes a reporting entity for the asset",
   "deadline_trigger": "the entity is, or will be, a reporting entity for the asset at the end of the grace period (s 23(1))",
   "recipient": "the Secretary of the Department (Register of Critical Infrastructure Assets)",
   "penalty": "civil penalty: 50 penalty units (s 23(2))",
   "applies_if": null
  },
  {
   "id": "soci_part2_notifiable_event",
   "regime": "soci_register",
   "legal_source": "SOCI Act s 24(2), (3); s 26 (meaning of notifiable event)",
   "deadline": "within 30 days after the event occurs",
   "deadline_trigger": "a notifiable event occurs in relation to the asset: the operational or interest and control information held by the Secretary becomes incorrect or incomplete, an entity becomes a reporting entity, or a reporting entity becomes an entity to which the Act applies (s 26)",
   "recipient": "the Secretary of the Department (Register of Critical Infrastructure Assets)",
   "penalty": "civil penalty: 50 penalty units (s 24(2))",
   "applies_if": null
  },
  {
   "id": "soci_part2a_adopt_cirmp",
   "regime": "soci_cirmp",
   "legal_source": "SOCI Act s 30AC; s 30AH(1)",
   "deadline": null,
   "deadline_trigger": null,
   "recipient": null,
   "penalty": "civil penalty: 200 penalty units (s 30AC)",
   "applies_if": null
  },
  {
   "id": "soci_part2a_comply",
   "regime": "soci_cirmp",
   "legal_source": "SOCI Act s 30AD",
   "deadline": null,
   "deadline_trigger": null,
   "recipient": null,
   "penalty": "civil penalty: 200 penalty units (s 30AD)",
   "applies_if": null
  },
  {
   "id": "soci_part2a_review",
   "regime": "soci_cirmp",
   "legal_source": "SOCI Act s 30AE",
   "deadline": null,
   "deadline_trigger": null,
   "recipient": null,
   "penalty": "civil penalty: 200 penalty units (s 30AE)",
   "applies_if": null
  },
  {
   "id": "soci_part2a_update",
   "regime": "soci_cirmp",
   "legal_source": "SOCI Act s 30AF",
   "deadline": null,
   "deadline_trigger": null,
   "recipient": null,
   "penalty": "civil penalty: 200 penalty units (s 30AF)",
   "applies_if": null
  },
  {
   "id": "soci_part2a_annual_report",
   "regime": "soci_cirmp",
   "legal_source": "SOCI Act s 30AG(2)",
   "deadline": "within 90 days after the end of the financial year",
   "deadline_trigger": "the entity was the responsible entity for an asset and had a critical infrastructure risk management program during the financial year",
   "recipient": "the relevant Commonwealth regulator, or the Secretary if there is none (s 30AG(2)(a)-(b))",
   "penalty": "civil penalty: 150 penalty units (s 30AG(2))",
   "applies_if": null
  },
  {
   "id": "soci_part2b_12_hour_report",
   "regime": "soci_incident_reporting",
   "legal_source": "SOCI Act s 30BC(1), (2), (3)",
   "deadline": "as soon as practicable, and in any event within 12 hours, after the entity becomes aware",
   "deadline_trigger": "becoming aware that a cyber security incident has occurred or is occurring and has had, or is having, a significant impact (whether direct or indirect) on the availability of the asset (s 30BC(1)(b))",
   "recipient": "ASD (the relevant Commonwealth body for a report under s 30BC(1) or s 30BD(1): the SOCI (Definitions) Rules (LIN 21/039) 2021 r 18 specifies the Department for s 30BF(a) only for the exemption powers in ss 30BC(5) and 30BD(5), and the note to r 18 states that for other provisions of Part 2B the relevant Commonwealth body is ASD)",
   "penalty": "civil penalty: 50 penalty units (s 30BC(1)); a further 50 penalty units for failing to give the written record (s 30BC(3))",
   "applies_if": "only if the incident has had, or is having, a significant impact (whether direct or indirect) on the availability of the asset (not indicated by incident_type=data_breach)"
  },
  {
   "id": "soci_part2b_72_hour_report",
   "regime": "soci_incident_reporting",
   "legal_source": "SOCI Act s 30BD(1), (2), (3); s 8G(2) (relevant impact)",
   "deadline": "as soon as practicable, and in any event within 72 hours, after the entity becomes aware",
   "deadline_trigger": "becoming aware that a cyber security incident has occurred, is occurring or is imminent and has had, is having, or is likely to have, a relevant impact on the asset — an impact on availability, integrity, reliability or the confidentiality of information about the asset, information stored in the asset, or computer data (s 30BD(1)(b); s 8G(2))",
   "recipient": "ASD (the relevant Commonwealth body for a report under s 30BC(1) or s 30BD(1): the SOCI (Definitions) Rules (LIN 21/039) 2021 r 18 specifies the Department for s 30BF(a) only for the exemption powers in ss 30BC(5) and 30BD(5), and the note to r 18 states that for other provisions of Part 2B the relevant Commonwealth body is ASD)",
   "penalty": "civil penalty: 50 penalty units (s 30BD(1)); a further 50 penalty units for failing to give the written record (s 30BD(3))",
   "applies_if": "the incident has had, is having, or is likely to have, a relevant impact on the asset — a confidentiality impact on information about the asset, information stored in the asset, or computer data is a relevant impact (s 8G(2)(d))"
  },
  {
   "id": "privacy_ndb_assessment_30_days",
   "regime": "notifiable_data_breach",
   "legal_source": "Privacy Act 1988 s 26WH(2)",
   "deadline": "within 30 days (take all reasonable steps to ensure the assessment is completed within 30 days)",
   "deadline_trigger": "after the entity becomes aware of reasonable grounds to suspect that there may have been an eligible data breach of the entity (s 26WH(1)(a))",
   "recipient": null,
   "penalty": "a contravention is taken to be an interference with the privacy of an individual (s 13(4A))",
   "applies_if": "the entity is aware of reasonable grounds to suspect an eligible data breach but is not yet aware of reasonable grounds to believe one has happened (s 26WH(1))"
  },
  {
   "id": "privacy_ndb_statement_to_commissioner",
   "regime": "notifiable_data_breach",
   "legal_source": "Privacy Act 1988 s 26WK(2), (3)",
   "deadline": "as soon as practicable",
   "deadline_trigger": "after the entity becomes aware that there are reasonable grounds to believe that there has been an eligible data breach of the entity (s 26WK(1))",
   "recipient": "the Commissioner (Information Commissioner, Office of the Australian Information Commissioner, OAIC)",
   "penalty": "a contravention is taken to be an interference with the privacy of an individual (s 13(4A))",
   "applies_if": null
  },
  {
   "id": "privacy_ndb_notify_individuals",
   "regime": "notifiable_data_breach",
   "legal_source": "Privacy Act 1988 s 26WL(2), (3)",
   "deadline": "as soon as practicable",
   "deadline_trigger": "after the completion of the preparation of the statement (s 26WL(3))",
   "recipient": "the affected individuals (or the entity's website if individual notification is not practicable) (s 26WL(2))",
   "penalty": "a contravention is taken to be an interference with the privacy of an individual (s 13(4A))",
   "applies_if": null
  }
 ],
 "disclaimer": "General information only, not legal advice. Whether an asset is a critical infrastructure asset depends on the definitions in the Security of Critical Infrastructure Act 2018, the rules made under it and any declaration by the Minister (s 51); the Register of Critical Infrastructure Assets is not public (s 22).",
 "not_legal_advice": true,
 "read_at": "2026-12-23T07:40:10.000Z"
}
```

## Known limitations and unresolved issues

- **Not legal advice.** The table states what the legislation says as at the compilation dates above. It cannot say whether a particular asset is a critical infrastructure asset, whether an entity is the responsible entity, whether a cyber incident had a "significant" or "relevant" impact, or whether an eligible data breach occurred. The Register of Critical Infrastructure Assets is not public (s 22), so registration cannot be confirmed from public sources.
- **Ministerial declarations under s 51 were not searched.** s 51 declarations can add assets to s 9(1)(e) or apply Part 2, 2A or 2B to an asset; the table covers only the deemed asset classes, the prescribed assets and the rules it read.
- **Keyword matching is a heuristic.** Words are matched against a fixed keyword list per sector and asset class; the matched terms are returned in `matched_terms`. A description that names no keyword returns `does_not_apply` (no asset identified), not a finding that no obligation exists. Sector names alone return every asset class in the sector as a candidate.
- **Recipients.** For SOCI Act Part 2B reports, the Definitions Rules r 18 specifies the Department for s 30BF(a) only for the exemption powers in ss 30BC(5) and 30BD(5), and its note gives ASD as the relevant Commonwealth body for other provisions of Part 2B; no other instrument specifying a Department or body for s 30BF was found on the Federal Register on 2026-12-23. For Cyber Security Act s 8, no instrument specifying a Department or body was found on the Federal Register on 2026-12-23, so the recipient is "the Department and ASD" (s 8(b)); if one is made, that recipient changes. The filing channel (for example an online portal) is not encoded because the CISC and ASD pages were blocked to this client (HTTP 403) and the Acts do not name a portal.
- **Part 2 application for pre-existing asset classes.** Application Rules r 4(1) does not list ports, aviation, banking, superannuation, insurance, education, water or defence industry assets; Part 2 continues to apply to assets that were critical infrastructure assets immediately before s 18A commenced (s 18A(1)(c); r 4(1) Note 1). Which asset classes were critical infrastructure assets before 3 Dec 2021 was not determined from the earlier compilations, so those classes are reported `does_not_apply` under r 4(1) with the s 18A(1)(c) note.
- **Part 2A coverage.** No instrument specifying banking, superannuation, insurance, ports, public transport, aviation or education for Part 2A was found. The CIRMP Rules r 4(1)(g) cover only designated hospitals listed in Schedule 1 (not every critical hospital), and the Naval shipbuilding precinct Rules cover only assets in the Osborne precinct. The CIRMP Rules r 4A (compilation 2) also subject nine asset classes to enhanced CIRMP requirements; those enhanced requirements are not encoded here, only the Part 2A application and the core ss 30AC–30AG duties.
- **Excluded assets.** Definitions Rules r 19 and Application Rules r 4(2) and r 5(3) exclude four named Queensland sugar mills (critical electricity assets) from being critical infrastructure assets and from Parts 2 and 2B. This is not encoded: a description matching the electricity keywords returns the critical electricity asset candidate with the statutory test, and the exclusion is noted here.
- **Application Rules r 5(4) (aviation).** r 5(4) excludes an asset that becomes a critical aviation or maritime asset on or after the commencement of the Transport Security Amendment (Critical Infrastructure) Act 2022. That Act was not found on the Federal Register on 2026-12-23, so the exclusion appears not to be in effect; this is recorded but unverified.
- **Space technology.** s 8E deems no asset class for the space technology sector and no rules prescribing a space asset were found. Any such asset would come only from s 9(1)(e) or (f).
- **Part 2C and Part 2D (enhanced cyber security obligations and enhanced security regulation for systems of national significance) and Part 2AA are not encoded.** They depend on a system being declared a system of national significance or on other determinations, and were outside this package.
- **Other regimes are not encoded**: the Privacy Act's Australian Privacy Principles themselves, State and Territory privacy and breach-notification laws, the My Health Records Act 2012, APRA/ASIC reporting, the Criminal Code, and contractual notification duties. A State or Territory body is reported as outside the Privacy Act NDB scheme with a note that State and Territory laws may apply.
- **Privacy Act compilations after 10 Dec 2026** (commencing 1 Jan 2027 and 2 Dec 2027 per the versions API) were not read. The Privacy Act amendments commencing 10 Dec 2026 (No 128, 2024) are included in compilation 105; they changed s 26WA and added Division 5 of Part IIIC, not the obligations encoded here.
- **"Significant" and "likely" are not decided.** For SOCI Part 2B, `incident_type=availability` states an availability incident but not whether the impact is significant, so s 30BC is always conditional, with s 30BD as the 72-hour fallback. s 30BEA defines a significant impact on availability as an asset used in connection with the provision of essential goods or services whose availability the incident has materially disrupted, or circumstances specified in the rules; the obligation notes quote that definition and the output lists the impact as a missing fact. For the Privacy Act, "likely to result in serious harm" and the s 26WF remedial-action exception are listed as missing facts.
- **The Cyber Security Act limb gap.** An entity that is a responsible entity for a critical infrastructure asset to which Part 2B does **not** apply (for example a critical defence industry asset) is excluded from the turnover limb by s 26(2)(a)(iii) and is not caught by s 26(2)(b); the output reports this as conditional with the gap stated.
- **`entity_type` and `incident_type` defaults.** When omitted they default to `company` and `other` and are listed in `assumptions`; `carries_on_business_in_australia` defaults to yes for business entity types.
- **Public route.** As at 2026-12-23 `https://truth.truvian.xyz/intel/soci/sectors` and `/classify` returned HTTP 404; the handlers are ready to be wired into `src/live/miner.ts` and nginx.

## Licensing and terms of the sources

- **legislation.gov.au**: the authorised versions of Commonwealth Acts and legislative instruments are published by the Office of Parliamentary Counsel under the Legislation Act 2003. The Federal Register of Legislation and its OData API are public and keyless. Quotation of the legislation in this table is for information; the authorised version on the Register prevails.
- **Federal Register OData API** (`api.prod.legislation.gov.au/v1`): public, no key, no registration.
- **cisc.gov.au, cyber.gov.au, homeaffairs.gov.au, oaic.gov.au**: not used (HTTP 403 to this client on 2026-12-23). No bot protection was bypassed.
- No third-party data, paid service or API key is used by this package.
