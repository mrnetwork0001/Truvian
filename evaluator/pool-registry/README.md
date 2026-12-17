# Registry evaluation-pool material

Preference pairs for Telegraph's evaluation pool, built from live official
company registers by [`src/scripts/build-registry-pool.ts`](../../src/scripts/build-registry-pool.ts)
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
