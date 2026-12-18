# Registry, VAT and sanctions evaluation-pool material

Preference pairs for Telegraph's evaluation pool, built from live official
sources by [`build-registry-pool.ts`](../../src/scripts/build-registry-pool.ts),
[`build-vat-pool.ts`](../../src/scripts/build-vat-pool.ts) and
[`build-sanctions-pool.ts`](../../src/scripts/build-sanctions-pool.ts) (all in `src/scripts/`),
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
