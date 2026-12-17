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
