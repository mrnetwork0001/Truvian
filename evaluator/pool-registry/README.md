# Evaluation-pool material: registries, VAT, sanctions, CVE, macro, filings, scholarly search, DNS, on-chain state, email authentication, beacon-chain validators, gas fees, forecast verification, vulnerability triage and company financials

Preference pairs for Telegraph's evaluation pool, built from live official
sources by [`build-registry-pool.ts`](../../src/scripts/build-registry-pool.ts),
[`build-vat-pool.ts`](../../src/scripts/build-vat-pool.ts),
[`build-sanctions-pool.ts`](../../src/scripts/build-sanctions-pool.ts),
[`build-cve-pool.ts`](../../src/scripts/build-cve-pool.ts),
[`build-macro-pool.ts`](../../src/scripts/build-macro-pool.ts),
[`build-filings-pool.ts`](../../src/scripts/build-filings-pool.ts),
[`build-scholar-pool.ts`](../../src/scripts/build-scholar-pool.ts),
[`build-vendor-onboarding-pool.ts`](../../src/scripts/build-vendor-onboarding-pool.ts),
[`build-dns-pool.ts`](../../src/scripts/build-dns-pool.ts),
[`build-onchain-metric-pool.ts`](../../src/scripts/build-onchain-metric-pool.ts),
[`build-emailsec-pool.ts`](../../src/scripts/build-emailsec-pool.ts),
[`build-validator-pool.ts`](../../src/scripts/build-validator-pool.ts),
[`build-gas-pool.ts`](../../src/scripts/build-gas-pool.ts),
[`build-forecast-verify-pool.ts`](../../src/scripts/build-forecast-verify-pool.ts),
[`build-vuln-triage-pool.ts`](../../src/scripts/build-vuln-triage-pool.ts) and
[`build-financial-data-pool.ts`](../../src/scripts/build-financial-data-pool.ts) (all in `src/scripts/`),
and uploaded with [`src/scripts/upload-evalpool.ts`](../../src/scripts/upload-evalpool.ts),
signed by the contributor wallet `0x5Eff20c89f0D7abE9A59295Be18Cdc9bA3f03a50`.

The rows themselves are not in this repository: the pool's testing half is
hidden from miners and module authors, so the files stay local
(`*.jsonl` is git-ignored). Reviewers can get them privately.

## Batch 1: `CORPORATE_REGISTRY_LOOKUP_GENERAL`, 17 Dec 2026

95 rows, all **admitted** with provenance class **attested** (each row's
`source_url` is the company's entry in its official register).

| Group | Rows | Register |
|---|---|---|
| Norway, bankrupt (konkurs) | 12 | Brønnøysund Register Centre |
| Norway, being wound up (under avvikling) | 12 | Brønnøysund |
| Norway, deleted (slettet) | 12 | Brønnøysund |
| Norway, bankruptcy estate registered as a separate entity (`… KONKURSBO`) | 6 | Brønnøysund |
| France, ceased (état administratif C) | 12 | INSEE Sirene |
| France, active | 6 | INSEE Sirene |
| Switzerland, deleted or in liquidation | 12 | Zefix |
| Switzerland, active | 6 | Zefix |
| United Kingdom, dissolved | 12 | Companies House |
| United Kingdom, in liquidation | 6 | Companies House |
| United Kingdom, active | 6 | Companies House |

Each row is a question with a business context (supplier onboarding, an
invoice to pay, credit terms, a tender, a letter of credit, ...), the
company's name and country, and sometimes its registration number. Each has:

- `truth`: the verdict first (Active / Not active), then the legal name,
  identifier, the register's own status words and dates, the registered
  address and incorporation date, and the register entry's URL;
- `chosen`: a correct, shorter answer;
- `rejected`: a realistic mistake:
  - treating a bankrupt, wound-up, deleted or dissolved company as active
    because it is still in the register;
  - reporting a company that exists as "not found";
  - reporting an active company as dissolved;
  - answering about a similarly named, different entity (the bankruptcy
    estate instead of the company).

No two prompts in a batch share both the scenario sentence and the question
wording; the closest pair is 77% similar (Python `difflib`), under the pool's
85% near-duplicate limit. Sole traders are skipped, because their names are
usually a person's name.

## Batch 2: `VENDOR_VERIFY_GENERAL`, 17 Dec 2026

37 rows, all **admitted**, **attested**. Every verdict comes from the issuing
authority at build time, through the same check the registry miner uses: EU
VIES for EU numbers, and the Brønnøysund VAT register for Norway.

| Group | Rows | Authority |
|---|---|---|
| France, valid number (FR + check key + SIREN of an active employer) | 3 | VIES |
| France, wrong check key on a real SIREN | 5 | VIES |
| France, number of a ceased company | 5 | VIES, INSEE Sirene |
| Czechia, valid number (CZ + IČO found in ARES) | 2 | VIES |
| Norway, in the VAT register (`NO…MVA`) | 5 | Brønnøysund |
| Norway, registered company not in the VAT register | 7 | Brønnøysund |
| Valid number given under another vendor's name | 10 | VIES, Brønnøysund |

The worse answer: a number of the right shape taken as valid; a registered
company taken as VAT-registered; a valid number accepted without comparing
the registered name; or a valid number reported invalid. Cases VIES could not
check (`MS_MAX_CONCURRENT_REQ`) were left out, not guessed. Closest prompt
pair: 80% similar.

## Batch 3: `SANCTIONS_SCREENING_MATCH_GENERAL`, 17 Dec 2026

55 rows, all **admitted**, **attested** (`source_url` is the list file the
verdict comes from). Screened with the sanctions miner's own matcher against
OFAC SDN and non-SDN (15 Dec), UN Security Council (17 Dec) and the UK
Sanctions List (16 Dec). Entries are picked by hash, not by fame, so the names
differ from the well-known ones other contributors use.

| Group | Rows |
|---|---|
| Listed person, asked as "Firstname Lastname" (OFAC 8, UN 4, UK 4) | 16 |
| Listed entity | 8 |
| Entity asked by a strong a.k.a. | 4 |
| Listed vessel | 4 |
| Crypto address OFAC lists against a designated person or entity | 8 |
| Listed surname with another given name: no match | 8 |
| Active Norwegian company on no list | 6 |
| Tornado Cash, delisted by OFAC on 21 March 2025 | 1 |

The worse answer: a false negative because the list writes "LAST, First" or
the name is an alias; "sanctions lists do not cover wallet addresses"; a false
positive on one shared name; or the outdated 2022 Tornado Cash listing.
Address and vessel rows use their own scenario sentences. Closest prompt pair:
78% similar.

## Batch 4: `CVE_LOOKUP_CVSS`, 18 Dec 2026

42 rows, all **admitted**, **attested** (`source_url` is the CVE's NVD page).
Every score comes from the CVE miner's own lookup (NIST NVD API 2.0, CVE.org
for the CNA's score, CISA's KEV catalog), and was then found again in a
second, raw read of the NVD record (or the CVE.org record for CNA scores).
Cases come from the KEV catalog and from eleven NVD publication windows
between 2009 and 2025, picked by hash.

| Group | Rows | The worse answer |
|---|---|---|
| In CISA's Known Exploited Vulnerabilities catalog | 8 | the right score, but "no known exploitation, wait for the patch window" |
| Scored only by the CNA (NVD has no v3 or v4 score of its own) | 6 | "no CVSS score yet" |
| Old CVE with only a CVSS v2 score | 5 | "predates CVSS v3, never scored" |
| NVD's v3.x score differs from the CNA's or CISA ADP's | 7 | the other scorer's number given as NVD's |
| v3.x score next to a different v2 score | 5 | the v2 number given as the base score |
| One clear score | 5 | another CVE's score |
| ID rejected by its CNA | 3 | a made-up score |
| ID in neither NVD nor CVE.org | 3 | a made-up score |

The truth leads with the score and severity, then the version and scorer,
the other published scores, and the KEV status with its dates. EPSS is left
out because it changes daily. Closest prompt pair: 79% similar.

The same day a **truth source** for `CVE_LOOKUP_CVSS` was uploaded from the
same wallet: [`telegraph/truth-sources/truvian-cve-truth-source.yaml`](../../telegraph/truth-sources/truvian-cve-truth-source.yaml),
the CVE miner's YAML under the slug `truth-truvian-cve-nvd`, pointing at
`https://truth.truvian.xyz/cve/lookup` and mapping `cvss_score` to the
response's `cvss_score` field (NVD's own Primary CVSS v3.1 score, else v3.0,
the CNA's v3.x, v4.0, then v2). It was checked against the four question keys
before upload: CVE-2021-44228 10.0, CVE-2024-3094 10.0, CVE-2014-0160 7.5,
CVE-2017-0144 8.8, each equal to NVD's Primary v3.1 `baseScore` in the raw
NVD record. The node accepted it (`admitted`); the intent then had 15 truth
sources from 10 submitters. It is first called at the epoch rollover after
upload.

## Batch 5: `MACRO_ECONOMIC_INDICATOR_GENERAL`, 18 Dec 2026

33 rows, all **admitted**, **attested** (`source_url` is the World Bank's
data page for the country and indicator). Built by
[`build-macro-pool.ts`](../../src/scripts/build-macro-pool.ts). Values come
from the World Bank's own WDI bulk CSV files (last updated 16 Dec 2026) for
the modeled ILO estimate `SL.UEM.TOTL.ZS`, the national estimate
`SL.UEM.TOTL.NE.ZS` and youth unemployment `SL.UEM.1524.ZS`, because the
World Bank JSON API takes 80 s or more for a cold series. Every row was then
checked against the World Bank JSON API (all 33 matched) and the macro
miner's live answer (26 answered live and matched; 7 timed out on the cold
series and were confirmed by the API only).

| Group | Rows | The worse answer |
|---|---|---|
| Asked year differs from the year before | 9 | the previous year's value given for the asked year |
| Youth unemployment (15-24) differs from the total | 8 | the youth rate given as the total rate |
| Region or group (euro area, EU, world, OECD, Sub-Saharan Africa, Latin America, South Asia, Arab World) | 6 | a member country's rate |
| Year before the modeled series starts in 1991 | 5 | the 1991 value given for the earlier year |
| National estimate differs from the modeled ILO value | 2 | the national labour-force-survey figure given as the World Bank series |
| Country with no modeled series (Andorra, Monaco, Liechtenstein) | 3 | a made-up number "in line with its neighbours" |

National-estimate cases are few because the current WDI release publishes
national estimates equal to the modeled value for recent years; the two kept
are for 2000, where they differ. The truth leads with the value, then the
country name and code, year, the indicator's full name and code, the WDI
update date and the URL; values are shown to two decimals. Closest prompt
pair: 82% similar.


## Batch 6: `REGULATORY_FILING_MONITOR_GENERAL`, 18 Dec 2026

44 rows, all **admitted**, **attested** (`source_url` is the issuer's EDGAR
filing index or its Companies House filing history). Built by
[`build-filings-pool.ts`](../../src/scripts/build-filings-pool.ts). Every row
asks how many filings of one kind an issuer made over a closed period
(calendar years 2022 to 2024, a quarter, a half-year or a month), so the
count cannot drift. Counts come from the raw `data.sec.gov` submissions files
(the recent block plus every older file overlapping the window) and from the
Companies House filing-history pages, and a case is kept only when the
filings miner returns the same count. Cases with an amendment of the asked
form in the window are left out, so "how many" has one reading.

| Group | Rows |
|---|---|
| SEC Form 8-K current reports | 12 |
| SEC Form 10-Q quarterly reports | 7 |
| SEC Form 4 insider reports in one month | 7 |
| SEC Form 6-K reports of foreign issuers | 3 |
| SEC Form 10-K and 20-F annual reports | 4 |
| Companies House officer filings (AP, TM, CH) | 4 |
| Companies House filings of every type | 3 |
| Companies House accounts and confirmation statements | 4 |

The worse answer is a count from a realistic mistake, computed from the same
data: every form counted instead of the one asked, the neighbouring period,
counting by report period instead of filing date, or one 10-Q per quarter.
Closest prompt pair: 79% similar.

## Batch 7: `ACADEMIC_SEARCH_GENERAL`, 18 Dec 2026

41 rows, all **admitted**, **attested** (`source_url` is the PubMed search
that defines the set). Built by
[`build-scholar-pool.ts`](../../src/scripts/build-scholar-pool.ts). Each row
asks which randomized controlled trials or meta-analyses on a topic one
journal published in one year (2016 to 2022), or names one such paper by its
first author. A search cell is kept only when its answer has one reading:

- 1 to 3 papers, and the same papers whether the topic is a MeSH major topic
  or any MeSH heading;
- every paper's print and online publication years equal the year asked;
- every DOI resolves in OpenAlex to the same title and year.

The truth gives the count, then each title and DOI, inside the 700 characters
the judge reads. The worse answer uses a real paper: one of another design
from the same journal, topic and year; a paper from the next year; a trial
left out; or, for a named paper, another paper by the same first author.
Closest prompt pair: 74% similar.

## Batch 8: `VENDOR_VERIFY_GENERAL` (second batch), 19 Dec 2026

44 rows, all **admitted**, **attested**, body sha256 `a4690d2a…38321`. Built by
[`build-vat-pool.ts`](../../src/scripts/build-vat-pool.ts) with `VARIANT=2`:
other sectors and other result pages, so no vendor or VAT number repeats
Batch 2. Every verdict is the issuing authority's at build time (EU VIES for
EU numbers, the Brønnøysund VAT register for Norway), checked through the
same `verifyVendor` the registry miner uses. The wording pairs (scenario,
question) are ones Batch 2 did not use, so no prompt repeats with only the
vendor changed.

| Group | Rows |
|---|---|
| Valid number (Norway 9, France 4, Czechia 4) | 17 |
| Valid number given under another vendor's name (France 5, Czechia 4, Norway 1) | 10 |
| Registered Norwegian company not in the VAT register | 7 |
| France, wrong check key on a real SIREN | 5 |
| France, number of a ceased company | 5 |

Closest prompt pair: 77% similar; closest to Batch 2: 77%.

## Batch 9: `CVE_LOOKUP_CVSS` (second batch), 19 Dec 2026

42 rows, all **admitted**, **attested**, body sha256 `d44e61dc…faf95`. Built
by [`build-cve-pool.ts`](../../src/scripts/build-cve-pool.ts) with
`EXCLUDE_IDS` (every CVE of Batch 4) and `AVOID` (its wording pairs), over
the same 19 NVD publication windows and the KEV catalog, each score found
again in a raw read of the NVD or CVE.org record. No CVE repeats Batch 4.

| Group | Rows | The worse answer |
|---|---|---|
| In CISA's KEV catalog | 8 | "no known exploitation, wait for the patch window" |
| NVD's v3.x score differs from the CNA's or CISA ADP's | 7 | the other scorer's number given as NVD's |
| Scored only by the CNA | 6 | "no CVSS score yet" |
| Old CVE with only a CVSS v2 score | 5 | "predates CVSS v3, never scored" |
| v3.x score next to a different v2 score | 5 | the v2 number given as the base score |
| One clear score | 5 | another CVE's score |
| ID rejected by its CNA | 3 | a made-up score |
| ID in neither NVD nor CVE.org | 3 | a made-up score |

Closest prompt pair: 80% similar; closest to Batch 4: 81%.

## Batch 10: `MACRO_ECONOMIC_INDICATOR_GENERAL` (second batch), 19 Dec 2026

32 rows, all **admitted**, **attested**, body sha256 `3f51fe86…2e714`. Built
by [`build-macro-pool.ts`](../../src/scripts/build-macro-pool.ts) with
`AVOID` (Batch 5's wording pairs), from the World Bank WDI bulk CSVs of
16 Dec 2026. Every value was checked against the World Bank JSON API and
the live macro miner: 26 matched both; 6 could not be re-checked live while
the World Bank API was hanging (Croatia 1988, Oman 2007, Bulgaria 1995,
Slovenia 2007, Ukraine 2014, Latin America & Caribbean 2017) and rest on the
WDI bulk file, the same source the miner reads. Ukraine 2014 and Latin
America 2017 matched the miner when re-asked afterwards; no country and year
repeats Batch 5.

| Group | Rows | The worse answer |
|---|---|---|
| Asked year differs from the year before | 9 | the previous year's value |
| Youth unemployment (15-24) differs from the total | 8 | the youth rate as the total |
| Region or group (world, OECD, euro area, South Asia, Latin America, Sub-Saharan Africa) | 6 | a member country's rate |
| Year before the modeled series starts in 1991 | 5 | the 1991 value for the earlier year |
| Country with no modeled series (Andorra, Monaco, Liechtenstein) | 3 | a made-up number |
| National estimate differs from the modeled ILO value (Albania 1996) | 1 | the national survey figure |

Closest prompt pair: 82% similar; closest to Batch 5: 84%.

## Batch 11: `REGULATORY_FILING_MONITOR_GENERAL` (second batch), 19 Dec 2026

48 rows, all **admitted**, **attested**, body sha256 `a503b692…c4200`. Built
by [`build-filings-pool.ts`](../../src/scripts/build-filings-pool.ts) with
`CASES=2` (45 other SEC issuers and 31 other Companies House companies, with
closed periods from 2022 to 2025) and `AVOID` (Batch 6's wording pairs). Each
count comes from the raw EDGAR submissions files or Companies House filing
history and is kept only when the filings miner returns the same count; no
amendment of the asked form falls in a window; no issuer, form and period
repeats Batch 6. The worse answer is computed from the same data.

| Group | Rows |
|---|---|
| SEC Form 8-K current reports | 10 |
| SEC Form 10-Q quarterly reports | 9 |
| SEC Form 10-K and 20-F annual reports | 12 |
| SEC Form 4 insider reports in one month | 4 |
| SEC Form 6-K reports of foreign issuers | 3 |
| Companies House accounts, confirmation statements, officer filings and all filings | 10 |

Mistakes: every form counted (34), the neighbouring period (11), one 10-Q
per quarter (3). Closest prompt pair: 79% similar; closest to Batch 6: 80%.

## Batch 12: `ACADEMIC_SEARCH_GENERAL` (second batch), 19 Dec 2026

29 rows, all **admitted**, **attested**, body sha256 `5c6c478a…af4fd`. Built
by [`build-scholar-pool.ts`](../../src/scripts/build-scholar-pool.ts) with
`BATCH=scholar-batch2`: other PubMed cells (journal, MeSH topic, year
2016-2022, randomised controlled trial or meta-analysis), each checked the
same way as Batch 7 (same set as major or any MeSH heading, print and online
year equal the year asked, OpenAlex agrees on DOI, title and year). Rows
whose cell or PMIDs repeated Batch 7, or whose prompt was 80% or more
similar to a Batch 7 prompt, were dropped before upload (13 of 42).

| Worse answer | Rows |
|---|---|
| Another paper by the same first author (known-item ask) | 15 |
| A paper of another design from the same journal, topic and year | 7 |
| A paper from the next year | 6 |
| A trial left out | 1 |

Meta-analyses 20, randomised controlled trials 9. Closest prompt pair: 77%
similar; closest to Batch 7: 79%.

## Third round, 20 Dec 2026: shared checks

Every batch below was built with scenario sentences no earlier batch of ours used, then passed
through one post-check before upload (kept with the rows' manifests, git-ignored):

- no prompt is 80% or more similar (Python `difflib`) to any earlier prompt of ours for the intent,
  or to another prompt of the batch (the pool's limit is 85%);
- no case repeats an earlier batch (excluded by id, VAT number, CVE, cell, issuer and period or
  country and year), and no row names an entity, identifier or country-year that the node's
  validator asked our miners about (read from the scorer server's access log for that miner's route);
- every row's answer was asked again of the live miner at `truth.truvian.xyz` and had to agree:
  registry status and identifier (`/registry/company`), the screening verdict and listed record
  (`/sanctions/screen`), the score, version and KEV flag (`/cve/lookup`, only answers the miner read
  from NVD count), the filing count (`/filings/monitor`), the rate (`/macro/indicator`), and for
  academic search each paper of the set, found by its PubMed title with the same DOI
  (`/academic/search`).

## Batch 13: `VENDOR_VERIFY_GENERAL` (third batch), 20 Dec 2026

54 rows, all **admitted**, **attested**, body sha256 `46659e9c…bf2d3c`. Built by the new
[`build-vendor-onboarding-pool.ts`](../../src/scripts/build-vendor-onboarding-pool.ts): the
onboarding shapes of the intent besides a bare VAT check, every truth read from the raw record
(GLEIF API, recherche-entreprises / INSEE Sirene, the Brønnøysund API, EU VIES) and matched by
the live registry miner.

| Group | Rows | The worse answer |
|---|---:|---|
| GLEIF registry verdict, active entity with an issued LEI | 9 | another entity's LEI (5), or the wrong jurisdiction (4) |
| GLEIF registry verdict, active entity whose LEI has lapsed | 9 | "the LEI is valid and current" |
| GLEIF registry verdict, inactive entity (LEI retired) | 9 | "registered" because the LEI record exists |
| (GLEIF rows cover 15 countries, including the Delaware, Quebec and British Columbia sub-jurisdictions) | | |
| Combined onboarding verdict, France (Sirene + VIES): approve; wrong check key; another company's number; ceased company | 4 + 4 + 3 + 4 | approve instead of hold or reject, or hold instead of approve |
| Combined onboarding verdict, Norway (Brønnøysund + VAT register): approve; not VAT-registered; bankrupt | 4 + 4 + 4 | "valid" for a company outside the VAT register, approve for a bankrupt company, or "VIES cannot confirm it" |

Closest prompt pair: 74% similar; closest to Batches 2 and 8: 53%.

## Batch 14: `SANCTIONS_SCREENING_MATCH_GENERAL` (second batch), 20 Dec 2026

48 rows, all **admitted**, **attested**, body sha256 `34861927…ec09c5e`. Built by
[`build-sanctions-pool.ts`](../../src/scripts/build-sanctions-pool.ts) with `SCEN=2` (new name,
address and vessel scenarios, other near-miss given names) and `EXCLUDE` (every query and listed
record of Batch 3) plus the validator's screening asks. Same lists as the miner reads (OFAC SDN and
non-SDN, UN, UK); every verdict and listed id matched the live sanctions miner.

| Group | Rows |
|---|---:|
| Listed person asked in natural order (OFAC 8, UN 4, UK 4) | 16 |
| Listed entity | 8 |
| Crypto address OFAC lists | 8 |
| Listed surname with another given name: no match | 8 |
| Entity asked by a strong a.k.a. | 4 |
| Listed vessel | 4 |

Closest prompt pair: 75% similar; closest to Batch 3: 72%.

## Batch 15: `ACADEMIC_SEARCH_GENERAL` (third batch), 20 Dec 2026

38 rows, all **admitted**, **attested**, body sha256 `1eb5666f…a7af55`. Built by
[`build-scholar-pool.ts`](../../src/scripts/build-scholar-pool.ts) with `SCEN=3` and `EXCLUDE`
(every cell and PMID of Batches 7 and 12), with the same PubMed and OpenAlex checks. Every paper
of every set was found by the live academic miner, by title, with the same DOI.

| Worse answer | Rows |
|---|---:|
| A paper of another design from the same journal, topic and year | 21 |
| Another paper by the same first author (known-item ask) | 11 |
| A paper from the next year | 4 |
| A trial left out | 2 |

Meta-analyses 22, randomised controlled trials 16. Closest prompt pair: 76% similar; closest to
earlier batches: 77%.

## Batch 16: `MACRO_ECONOMIC_INDICATOR_GENERAL` (third batch), 20 Dec 2026

29 rows, all **admitted**, **attested**, body sha256 `b444c57b…fc59e461`. Built by
[`build-macro-pool.ts`](../../src/scripts/build-macro-pool.ts) with `SCEN=3` and
`EXCLUDE_KEYS` (every country-year of Batches 5 and 10, the three no-series countries already
used, and the validator's unemployment asks), from the WDI bulk files of 16 Dec 2026. All 29 were
then answered by the live macro miner with the same value (the 7 no-value rows with no value).

| Group | Rows |
|---|---:|
| Asked year differs from the year before | 8 |
| Youth unemployment (15-24) given as the total | 6 |
| Region or group | 5 |
| Year before the modeled series starts in 1991 | 4 |
| National estimate differs from the modeled ILO value | 3 |
| Country with no modeled series (San Marino, Palau, the Marshall Islands) | 3 |

Closest prompt pair: 77% similar; closest to earlier batches: 77%.

## Batch 17: `CORPORATE_REGISTRY_LOOKUP_GENERAL` (second batch), 20 Dec 2026

57 rows, all **admitted**, **attested**, body sha256 `037f7f40…b13fc0`. Built by
[`build-registry-pool.ts`](../../src/scripts/build-registry-pool.ts) with `VARIANT=2`: 24 new
scenario sentences, other search words, result pages and deletion days, Czech (ARES) and Finnish
(PRH) groups, and `EXCLUDE` (every company of Batch 1). Every row's status and identifier matched
the live registry miner (42 not active, 15 active).

| Group | Rows |
|---|---:|
| Norway: being wound up 6, deleted 6, bankrupt 3, similar-name trap 3 | 18 |
| France: ceased 6, active 3 | 9 |
| Switzerland: deleted or in liquidation 6, active 3 | 9 |
| United Kingdom: dissolved 6, in liquidation 3, active 3 | 12 |
| Finland: deregistered, bankrupt or in liquidation 3, active 3 | 6 |
| Czechia: active | 3 |

Worse answers: an inactive company called active (23), an existing company reported missing (24),
an active one called dissolved (7), a similarly named entity (3). Closest prompt pair: 78%;
closest to Batch 1: 79%.

## Batch 18: `REGULATORY_FILING_MONITOR_GENERAL` (third batch), 20 Dec 2026

60 rows, all **admitted**, **attested**, body sha256 `30b5ec7e…a8193e1`. Built by
[`build-filings-pool.ts`](../../src/scripts/build-filings-pool.ts) with `CASES=3`: 46 other SEC
issuers (8 foreign) and 25 other Companies House companies, none used by Batches 6 or 11 or asked
by the validator, with their own scenario sentences. Counts from the raw EDGAR and Companies House
histories, kept only when the filings miner agreed at build time and again live.

| Group | Rows |
|---|---:|
| SEC Form 8-K | 13 |
| SEC Form 10-Q | 10 |
| SEC Form 10-K and 20-F | 11 |
| SEC Form 4 in one month | 4 |
| SEC Form 6-K | 3 |
| Companies House confirmation statements, accounts, officer filings and all filings | 19 |

Mistakes: every form counted (38), the neighbouring period (19), one 10-Q per quarter (2), two
filings a year (1). Closest prompt pair: 80%; closest to earlier batches: 80%.

## Batch 19: `CVE_LOOKUP_CVSS` (third batch), 20 Dec 2026

39 rows, all **admitted**, **attested**, body sha256 `7fc7d7ea…d6d67d701`. Built by
[`build-cve-pool.ts`](../../src/scripts/build-cve-pool.ts) with `SCEN=3` and `EXCLUDE_IDS` (every
CVE of Batches 4 and 9 and the four the validator asked about); a publication window NVD does not
answer in time is now skipped rather than fatal. Each score was found again in a raw NVD or CVE.org
read, then matched by the live CVE miner from NVD. The miner caches answers for 6 hours, including
its CVE.org fallback when NVD rate-limits it, so a cached fallback was asked again under the ID's
other accepted spellings (`CVE2008-6642`, `CVE-20086642`); 3 CVEs the miner could not read from NVD
in time were left out. The batch keeps our share of the intent's pool under half (124 of 266).

| Group | Rows |
|---|---:|
| In CISA's KEV catalog | 8 |
| NVD's v3.x score differs from the CNA's | 7 |
| Scored only by the CNA | 6 |
| Only a CVSS v2 score | 5 |
| v3.x score next to a different v2 score | 4 |
| One clear score | 3 |
| ID rejected by its CNA | 3 |
| ID in neither NVD nor CVE.org | 3 |

Closest prompt pair: 79% similar; closest to earlier batches: 76%.

## Truth sources for three deterministic intents, 22 Dec 2026

Three more **truth sources** were uploaded from the same wallet, one per deterministic intent a
Truvian miner serves. Each is the miner's own YAML under a `truth-` slug, with the operational
settings (rate limit, cache, circuit breaker) left out:

| Intent | File | Endpoint | Scored field | Checked before upload against the intent's question keys |
|---|---|---|---|---|
| `SSL_VERIFICATION_CERT` | [`truvian-ssl-truth-source.yaml`](../../telegraph/truth-sources/truvian-ssl-truth-source.yaml) | `truth.truvian.xyz/ssl/verify` | `certificate_valid` | google.com true, github.com true, expired.badssl.com false, self-signed.badssl.com false |
| `STOCK_PRICE_US_EQUITY` | [`truvian-stock-truth-source.yaml`](../../telegraph/truth-sources/truvian-stock-truth-source.yaml) | `truth.truvian.xyz/stock/price` | `price_usd` | AAPL, MSFT, GOOGL, AMZN, NVDA each answered (median of five quote services) |
| `CURRENCY_EXCHANGE_CONVERT` | [`truvian-convert-truth-source.yaml`](../../telegraph/truth-sources/truvian-convert-truth-source.yaml) | `truth.truvian.xyz/convert/currency` | `converted_amount` | 100 USD in EUR, GBP and JPY each answered |

All three were **admitted** on upload. These are the intents whose evaluation is
`deterministic` with a comparator, so a truth source is what the node checks miners against.
The judgment intents our other miners serve (gas, holders, market data, forecast, IP location,
validator, on-chain metric, vulnerability triage, email security, DNS) do not use truth sources,
so none was uploaded for them.

## Batch 20: `DNS_RECORD_LOOKUP_GENERAL`, 22 Dec 2026

55 rows, **attested**, body sha256 `2bed09ce…14ee3ead`. Built by
[`build-dns-pool.ts`](../../src/scripts/build-dns-pool.ts). Every case was resolved over DNS over
HTTPS by Google Public DNS and Cloudflare 1.1.1.1, which had to agree on the status code and on
whether the answer section holds a record of the asked type (the scored `has_record`, as the DNS
miner defines it). AdGuard's unfiltered resolver, a third operator, then agreed on all 55. A case
whose lookup did not come out the way its kind needs would have been dropped, not relabelled;
none was. Each truth leads with the verdict, lists the records and gives the date and the
`dns.google` URL that reproduces it.

| Case | Rows | Worse answer |
|---|---:|---|
| No AAAA record (worldbank.org, who.int, bund.de, ...) | 8 | claims IPv6 |
| AAAA records (europa.eu, kernel.org, ...) | 8 | "IPv4 only", quoting the A record |
| Null MX `0 .` (RFC 7505) on example.com/.org/.net | 3 | "no MX record" |
| `www` host with no MX of its own | 5 | gives the parent domain's MX hosts |
| CAA records | 5 | "no CAA record" |
| No CAA record | 5 | invents a Let's Encrypt-only CAA |
| `www` host that is a CNAME of a CDN name | 6 | "not a CNAME", quoting the final A records |
| Zone apex queried for CNAME | 3 | calls it an alias of its `www` host |
| SOA at a `www` name (www.debian.org is its own zone; three others are not) | 4 | the reverse |
| SRV service records (XMPP client and server, IMAPS, mail submission) | 4 | "no SRV record" |
| PTR of public resolvers' addresses | 4 | "no PTR record" |

Each prompt has its own scenario sentence, so no two share one; closest prompt pair: 73%.

The node's material check took 18 rows at upload: 6 admitted, 12 held for review
(`needs_review`). The reason it gave for one of them: the intent's description lists A, AAAA,
CNAME, MX and TXT, so it read a CAA question as outside the intent. The intent's own request
schema accepts `CAA`, `SOA`, `SRV`, `PTR` and `NS` in `record_type`, and the DNS miner serves
them. Rows held this way wait for a person to approve or decline them; the other 37 were
waiting for the check.

## Batch 21: `ONCHAIN_METRIC_VERIFY_GENERAL`, 22 Dec 2026

41 rows, **attested**, body sha256 `925859ee…4d4cdb5d`. Built by
[`build-onchain-metric-pool.ts`](../../src/scripts/build-onchain-metric-pool.ts): the native
balance (in gwei) or the nonce of an address at a stated block on Ethereum mainnet, Polygon PoS
or Arbitrum One. Every value, the worse answer's included, was read at its block with
`eth_getBalance` and `eth_getTransactionCount` from two state-archive endpoints run by different
providers, which had to agree to the wei (`src/truth/balance.ts`, the code behind the truth API).
A third provider then read each truth again: 38 of 41 agreed (dRPC, MEV Blocker, Nodies,
Tatum's Polygon gateway, MeowRPC for Arbitrum) and none disagreed; for 3 Arbitrum rows no third
archive answered, so they rest on the two agreeing providers. Historical state does not change,
so these truths do not go stale. Addresses are public contracts, named, and busy externally
owned accounts, not named.

| Case | Rows | Worse answer |
|---|---:|---|
| Balance at a block | 11 | the balance at a later block, given as the asked block's |
| Unit | 10 | the right amount in the wrong unit (the ETH/POL figure, or the wei figure, labelled gwei) |
| Polygon question | 6 | the same address and block number read on Ethereum |
| Contract not yet deployed at the block (balance 0) | 5 | a later, non-zero balance |
| Nonce (transactions sent) | 9 | the nonce at a later block |

Three planned cases were dropped: a balance that did not change between the two blocks, a nonce
that did not change, and one block where only one archive answered. Closest prompt pair: 82%.

The node's material check took 16 rows at upload: 11 admitted, 4 held for review (its reason:
the address's existence "cannot be verified from the text alone") and 1 rejected, a question
about the native POL balance of the wrapped POL contract, which the check read as a token
balance. Native-balance questions about wrapped-token contracts invite that reading; later
batches should use other contracts. 25 rows were waiting for the check.

## Batch 22: `EMAIL_SECURITY_GENERAL`, 22 Dec 2026

61 rows, **attested**, body sha256 `61df6d76…55bbe9ed`. Built by
[`build-emailsec-pool.ts`](../../src/scripts/build-emailsec-pool.ts): what a domain's SPF,
DMARC and DKIM records say, and what that means for mail that spoofs it, which is the scope the
intent's description names. Every record was read over DNS over HTTPS by Google Public DNS and
Cloudflare 1.1.1.1, which had to agree on the status and on the record itself, then read a
third time by AdGuard's unfiltered resolver, which returned the same for all 61. A case whose
record was not what its kind needs was dropped, never relabelled. Domains the node has sent
our email miner were left out.

| Case | Rows | Worse answer |
|---|---:|---|
| SPF ends in `~all` (softfail) | 6 | calls it a hard fail that rejects unlisted senders |
| SPF ends in `-all` (hardfail) | 5 | calls it a soft fail |
| SPF ends in `?all` (neutral) | 4 | reads it as `~all` |
| SPF with `redirect=` and no `all` term | 4 | says the domain sets no SPF policy (the policy is the target's) |
| No SPF record | 3 | takes another TXT record, or an invented one, for SPF |
| DMARC `p=none` | 6 | says a DMARC record blocks spoofed mail |
| DMARC `p=quarantine` | 5 | says reject |
| DMARC `p=reject` | 5 | says `p=none` |
| DMARC `pct` below 100 | 2 | says the policy covers all failing mail |
| DMARC `sp=none` under an enforcing `p=` | 4 | says the domain's policy covers its subdomains |
| No DMARC record | 5 | says the domain enforces DMARC |
| DKIM key at a named selector | 6 | reads the domain's own TXT records and says it has no DKIM key |
| Sender domain that does not exist (NXDOMAIN) | 3 | invents an SPF record that lets it pass |
| Parked domain: null MX, `v=spf1 -all`, DMARC `p=reject` | 3 | says that with no mail servers it has no protection |

One planned case was dropped: a record with `sp=none` that also carries DMARCbis's `np=` tag,
which gives subdomains that do not exist a policy of their own. Closest prompt pair: 80%.

The node's material check took 16 rows at upload: 11 admitted and 5 held for review, none
rejected. Its reasons: a question that names SPF or DMARC but not the DNS record type it is
read from (TXT), a domain whose records "cannot be verified here", and a non-existent domain
whose existence it could not confirm. 45 rows were waiting for the check.

## Batch 23: `VALIDATOR_PERFORMANCE_VERIFY_GENERAL`, 22 Dec 2026

46 rows, **attested**, body sha256 `d7d0d1b0…3bb852c3`. Built by
[`build-validator-pool.ts`](../../src/scripts/build-validator-pool.ts): an Ethereum
beacon-chain validator's status, slashing history and effective balance (the intent's scored
field, in gwei) at slot 15,929,504, the first slot of epoch 497,797 (22 Dec 2026 22:21 UTC),
finalized. Every record was read at that slot from `/eth/v1/beacon/states/{slot}/validators`
on two beacon nodes that run different client software and are run by different
organisations, ChainSafe's Lodestar and Status's Nimbus, which had to agree on every field of
the record and on the state root (`0x0bfcaf48…2413bcf0`). PublicNode, read from another
network, returned the same status, slashed flag, credential type, effective balance and
balance for all 46, and the same finalized state root. Validators were found by sampling 3,000
of the 2,425,657 indices in the state (salted hash, so the batch can be rebuilt) and, for
slashed ones, with the API's status filter; indices sent to our validator miner were left out.
Each row's source link is the validator's beaconcha.in page.

| Case | Rows | Worse answer |
|---|---:|---|
| Compounding (`0x02`) validator above 32 ETH (33 to 2,021 ETH) | 9 | caps the effective balance at 32 ETH |
| `0x01` validator whose balance is above its effective balance | 8 | quotes the balance as the effective balance |
| Active validator at 32 ETH | 7 | gives the amount in the wrong unit (32 "gwei", or the wei figure as gwei) |
| Exited and fully withdrawn, effective balance 0 | 8 | has it still validating with 32 ETH |
| Exit scheduled (`active_exiting`) | 8 | has it active with no exit scheduled |
| Exited, balance not yet withdrawn | 5 | has it active and attesting |
| Slashed (`active_slashed`), slashed in epoch 496,830 | 1 | says it was never slashed |

The sample held no active validator below 32 ETH, so that planned case has no rows. Closest
prompt pair: 77%.

The node's material check took 16 rows at upload: 3 admitted and 13 held for review, none
rejected. Its reasons: a validator index or slot it "cannot confirm from the question alone",
a historical state that not every node keeps, effective balance being "only loosely aligned"
with the metrics the intent lists (slashing history is one of them), and one question that
did not name the network. 30 rows were waiting for the check. Later batches name Ethereum
mainnet and the slot's UTC time in the question.

## Truth sources for five more deterministic intents, 22 Dec 2026

Five more **truth sources** went up at 22:50 UTC from the same wallet, for the deterministic
intents of the live-data miners registered that evening. As before, each is the miner's own
YAML under a `truth-` slug without the rate-limit, cache and circuit-breaker settings. Each was
read the way the node reads it, with the request built from the YAML and the value taken from
the mapped field, and compared with an independent reference:

| Intent | File | Endpoint | Scored field | Checked against |
|---|---|---|---|---|
| `FX_NOW_EUR` | [`truvian-fx-eur-truth-source.yaml`](../../telegraph/truth-sources/truvian-fx-eur-truth-source.yaml) | `truth.truvian.xyz/fx/rate` | `rate` | EUR 0.934764 per USD vs the ECB's 0.93545 |
| `FX_NOW_SEK` | [`truvian-fx-sek-truth-source.yaml`](../../telegraph/truth-sources/truvian-fx-sek-truth-source.yaml) | `truth.truvian.xyz/fx/rate` | `rate` | SEK 10.5127 vs the ECB's 10.529 |
| `FX_NOW_CAD` | [`truvian-fx-cad-truth-source.yaml`](../../telegraph/truth-sources/truvian-fx-cad-truth-source.yaml) | `truth.truvian.xyz/fx/rate` | `rate` | CAD 1.43572 vs the ECB's 1.4355 |
| `CRYPTO_PRICE_USD` | [`truvian-crypto-price-truth-source.yaml`](../../telegraph/truth-sources/truvian-crypto-price-truth-source.yaml) | `truth.truvian.xyz/crypto/price` | `price_usd` | BTC, ETH, SOL, XRP, DOGE, each within 0.1% of Kraken's last trade |
| `WEATHER_CHECK_TEMPERATURE` | [`truvian-temperature-truth-source.yaml`](../../telegraph/truth-sources/truvian-temperature-truth-source.yaml) | `truth.truvian.xyz/temperature/now` | `temperature_c` | London, Tokyo, New York, Sydney, Lagos, each within 0.9 °C of Open-Meteo |

The ECB publishes once a day and the miner reads live markets, so the FX gaps (under 0.2%) are
the expected spread. The scored field names are the child intents' own (`price_usd`,
`temperature_c`, `rate`), not the families' (`price`, `temp_c`). All five were **admitted**,
which makes nine truth sources in all.

## Truth source for `STOCK_PRICE_ASX_EQUITY`, 23 Dec 2026

A tenth **truth source** went up at about 20:40 UTC from the same wallet, for the ASX share-price
miner 7052:
[`truvian-asx-price-truth-source.yaml`](../../telegraph/truth-sources/truvian-asx-price-truth-source.yaml),
endpoint `truth.truvian.xyz/intel/asx/price`, scored field `price_aud`. Unlike the earlier ones it
is the miner's YAML under the `truth-` slug with its rate-limit, cache and circuit-breaker
settings kept as they are. Body sha256 `8329340f…f81b419d`. It was **admitted**.

Read the way the node reads it, for the intent's five public question keys, in the pre-open on
24 Dec (Sydney time), all four services (the ASX's own market-data API, CNBC, Yahoo Finance and
TradingView) gave the same last close to the cent: BHP 57.81, CBA 160.47, CSL 199.09, NAB 35.50
and WBC 33.72 Australian dollars.

## Batch 24: `GAS_PRICE_GENERAL`, 23 Dec 2026

51 rows, **attested**, body sha256 `6db0e23b…261fbfaf`. Built by
[`build-gas-pool.ts`](../../src/scripts/build-gas-pool.ts): the transaction-fee level of a named
network at a stated, pinned block, from the block header (base fee, gas used, gas limit,
timestamp, hash) and `eth_feeHistory` at that block (the median priority fee). Seven networks:
Ethereum, Base, Arbitrum One, OP Mainnet, Polygon PoS, BNB Smart Chain and Avalanche C-Chain, every
block between 6 and 22 December 2026. Each figure was read from two public RPC endpoints run by
different organisations, which had to agree exactly, and an endpoint of a third organisation was
asked too; a case it contradicted would have been dropped, and none was. Avalanche's public nodes
serve `eth_feeHistory` only for recent blocks, so its rows read the header alone and say so. For a
rollup, the Ethereum block quoted is the one whose timestamp is truly nearest the rollup block's;
the one exact tie is broken to the earlier block, and that truth gives the seconds on either side.

| Case | Rows | Worse answer |
|---|---:|---|
| Base fee in gwei | 9 | gives the wei figure labelled gwei |
| Median priority fee (tip) in gwei | 9 | gives the base fee |
| Base fee at the asked block | 9 | gives a much later block's base fee |
| Median tip at the asked block (BNB Smart Chain, Polygon PoS) | 3 | gives a much later block's median tip |
| Rollup base fee (Base, Arbitrum One, OP Mainnet) | 8 | gives Ethereum mainnet's base fee at the same moment |
| Typical total gas price on Polygon PoS | 5 | quotes the base fee alone, ignoring Polygon's high tip |
| Native-coin cost of a 21,000-gas transfer | 8 | slips a unit (the gwei or wei figure labelled as the coin) |

An independent check re-read all 51 rows from providers the builder did not use. Closest prompt
pair: 76%.

The node's material check took 16 rows at upload: none admitted, 14 held for review and 2
rejected as off-intent. Its reasons: the intent is about the current or recent fee level, while
these questions ask for a fee, or a cost worked out from it, at a fixed past block; and it cannot
confirm from the question alone that a past block exists. 35 rows were waiting for the check.

## Batch 25: `WEATHER_FORECAST_VERIFY_GENERAL`, 23 Dec 2026

49 rows, **attested**, body sha256 `dcef37b1…dc9dc364`. Built by
[`build-forecast-verify-pool.ts`](../../src/scripts/build-forecast-verify-pool.ts): whether a
stated forecast (a daily high and a rain or no-rain call) verified against what a named US weather
station recorded on a past day between 1 September and 30 November 2026, which is what the
intent's description asks for. The recorded high, low and precipitation come from three
independently run archives, which had to agree: NOAA NCEI's GHCN-Daily, the Iowa Environmental
Mesonet's daily summaries of ASOS reports and the Regional Climate Centers' ACIS (the last two
converted from Fahrenheit and inches). The IEM station had to sit within 3 km of the GHCN one, so a
second airport in the same city is never taken for the asked one. 6,268 station-days at 90
stations agreed; the one station-day whose sources disagreed was dropped. Every truth states its
rule: a forecast verifies when its high is within 2.0 °C of the recorded high and its rain call
matches the record at a 1 mm threshold. Places and dates the node has sent our weather miner were
left out.

| Case | Rows | Worse answer |
|---|---:|---|
| High within 2 °C and rain call right | 7 | calls it not verified because the high is not exact |
| High off by 4 to 10 °C, rain call right | 7 | calls it verified |
| Rain forecast, station dry | 7 | reports the forecast rainfall as observed and calls it verified |
| Dry forecast, station recorded rain | 7 | reports 0.0 mm and calls it verified |
| Dry forecast given in Fahrenheit | 4 | reads the Fahrenheit high as Celsius |
| Rain forecast given in inches | 3 | reads the inch figure as millimetres |
| Any forecast | 7 | reports the previous day's record as the asked day's |
| High and rain call both wrong | 7 | repeats the forecast as the observed record |

An independent check went through all 49 rows. Closest prompt pair: 73%.

The node's material check took 15 rows at upload: 10 admitted and 5 held for review, none
rejected. Its reasons: that a station identifier, or its record for that day, could not be
confirmed from the question alone. 34 rows were waiting for the check.

## Batch 26: `VULNERABILITY_TRIAGE_GENERAL`, 23 Dec 2026

51 rows, **attested**, body sha256 `f1bc5385…de4f47f1`. Built by
[`build-vuln-triage-pool.ts`](../../src/scripts/build-vuln-triage-pool.ts): three or four CVEs
found on a described asset, with its exposure (internet-facing or internal) and what it runs, and
how to rank them for remediation, which is the scope the intent's description names. Each CVE's
CVSS v3.1 score is NVD's primary metric, cross-checked against the CVE.org record through CIRCL's
vulnerability-lookup and recomputed from the vector; KEV membership comes from CISA's catalogue
(release 2026.12.22) and was cross-checked against the NVD record's KEV field. Every truth states
its rule: KEV-listed CVEs first, then the rest by NVD CVSS v3.1 base score, with an internet-facing
asset raising urgency; sets are built so that the order is strict. Each prompt names the KEV
catalogue's as-of date. CVEs the node has sent our CVE miners were left out.

| Case | Rows | Worse answer |
|---|---:|---|
| KEV-listed CVE scoring below a CVE not in KEV | 10 | ranks by CVSS alone |
| KEV-listed CVE | 8 | says it has no known exploitation and ranks by CVSS alone |
| CNA's v3.1 score differs from NVD's | 8 | uses the CNA's score, which reorders the set |
| Any set | 8 | swaps two CVEs' CVSS scores |
| Set with no KEV-listed CVE | 6 | reads a CVE's EPSS percentile as its CVSS score |
| NVD's v2 score differs from its v3.1 score | 6 | uses the v2 score, which reorders the set |
| KEV entry | 5 | misreads its known-ransomware flag |

An independent check went through all 51 rows. Closest prompt pair: 74%.

The node's material check took 16 rows at upload: 7 admitted and 9 held for review, none
rejected. Its reasons: that the CVEs, and their KEV status on the stated date, could not be
confirmed from the question alone. 35 rows were waiting for the check.

## Batch 27: `FINANCIAL_DATA_GENERAL`, 23 Dec 2026

54 rows, **attested**, body sha256 `0440852f…eec7c0f9`. Built by
[`build-financial-data-pool.ts`](../../src/scripts/build-financial-data-pool.ts): company
fundamentals for a stated, past fiscal quarter of a US-listed company (revenue, net and operating
income, diluted and basic EPS, year-over-year and quarter-over-quarter growth), which the intent's
description names. Every figure is from the company's SEC XBRL data for that period and had to
agree with StockAnalysis.com's income statement to the precision the SEC figure is reported to (a
figure reported in millions may differ by $1 million; EPS to the cent). Revenue and income also had
to agree with Nasdaq's financials wherever Nasdaq still lists the quarter (its latest four; it
carries no EPS). Each truth names the 10-Q, and the 10-K for full-year totals, by accession number,
and states for each quarter only the sources that carried it. The fiscal period label is the filing's own and had to match
StockAnalysis.com's. Rows are drawn from 54 large US companies, out of a list of 73: companies the
node has asked our miners about were left out.

| Case | Rows | Worse answer |
|---|---:|---|
| Diluted EPS | 9 | gives basic EPS |
| Offset fiscal year: a fiscal quarter's revenue | 8 | gives the quarter ending in the same-numbered calendar quarter |
| Year-over-year revenue growth | 8 | gives quarter-over-quarter growth |
| Net income or operating income | 8 | gives the other |
| A quarter's revenue | 7 | gives the full fiscal year's |
| A quarter's revenue | 7 | gives the year-ago quarter's |
| Revenue in billions | 7 | slips the scale by 1,000 |

Independent checks re-derived every row from SEC XBRL and StockAnalysis.com and audited the whole
batch; Nasdaq's API was failing on 23 December, so its figures were checked against the builder's
own reads of it. Closest prompt pair: 69%.

The node's material check took 16 rows at upload: 9 admitted and 7 held for review, none
rejected. Its reasons: whether a recent quarter's filing was public yet, and that a figure could
not be confirmed from the question alone. 38 rows were waiting for the check.

## Truth sources for two Telegraph Cascade intents, 25 Dec 2026

Two more **truth sources** went up at about 05:25 UTC from the same wallet, each the miner's served
YAML under a `truth-` slug, as for the ASX one:

| Intent | File | Endpoint | Scored field | Body sha256 | State |
|---|---|---|---|---|---|
| `URL_SCAN_VERDICT` | [`truvian-url-verdict-truth-source.yaml`](../../telegraph/truth-sources/truvian-url-verdict-truth-source.yaml) | `truth.truvian.xyz/intel/url/verdict` | `safe` | `69b5bdbd…3f4f1694e` | admitted |
| `GRID_POWER_PRICE_GENERAL` | [`truvian-grid-price-truth-source.yaml`](../../telegraph/truth-sources/truvian-grid-price-truth-source.yaml) | `truth.truvian.xyz/intel/grid/price` | `lmp_usd_per_mwh` | `0917aadc…318e0d24` | admitted |

Read the way the node reads it, the URL source answers the intent's three public question keys as
expected: safe for `https://www.google.com/` and `https://example.com/`, not safe for
`http://malware.wicar.org/data/eicar.com` (Quad9 and Cloudflare protective DNS block the host). The
grid source reads CAISO OASIS's published day-ahead LMP for the node and hour.

Held back: a truth source for `THREAT_INTELLIGENCE_INDICATOR`. On the public key `185.220.101.4` (a Tor
exit) our miner says not malicious, as none of its feeds lists it, while another team's miner says
malicious from IPsum (two or more of its source blocklists) and a third says not flagged. A reference
should not take a side on a contested key until our feeds settle it.

## Truth source for `THREAT_INTELLIGENCE_INDICATOR`, 26 Dec 2026

Our feeds settled the key. On 25 Dec an updateMiner added IPsum to 7056 as a sixth IPv4 feed, and it was
re-approved. On 26 Dec at 10:02 UTC a paid ask (receipt `0xe53ff50f…`) returned `malicious: true` for `185.220.101.4`:
IPsum lists it on 2 of its source blocklists, and the other five feeds do not. That matches the other team's miner that
already said true. The truth source went up at about 10:10 UTC from the same wallet:

| Intent | File | Endpoint | Scored field | Body sha256 | State |
|---|---|---|---|---|---|
| `THREAT_INTELLIGENCE_INDICATOR` | [`truvian-threat-intel-truth-source.yaml`](../../telegraph/truth-sources/truvian-threat-intel-truth-source.yaml) | `truth.truvian.xyz/intel/threat/indicator` | `malicious` | `83a4158d…b2f9d8d29` | admitted |
