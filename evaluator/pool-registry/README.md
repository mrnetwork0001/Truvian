# Registry, VAT, sanctions, CVE and macro evaluation-pool material

Preference pairs for Telegraph's evaluation pool, built from live official
sources by [`build-registry-pool.ts`](../../src/scripts/build-registry-pool.ts),
[`build-vat-pool.ts`](../../src/scripts/build-vat-pool.ts),
[`build-sanctions-pool.ts`](../../src/scripts/build-sanctions-pool.ts),
[`build-cve-pool.ts`](../../src/scripts/build-cve-pool.ts),
[`build-macro-pool.ts`](../../src/scripts/build-macro-pool.ts),
[`build-filings-pool.ts`](../../src/scripts/build-filings-pool.ts) and
[`build-scholar-pool.ts`](../../src/scripts/build-scholar-pool.ts) (all in `src/scripts/`),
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
