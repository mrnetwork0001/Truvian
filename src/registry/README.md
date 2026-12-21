# Truvian Registry miner

Supplier due diligence from official registers, for two Telegraph intents:

| Intent | Endpoint | Scored field | Sources |
|---|---|---|---|
| `CORPORATE_REGISTRY_LOOKUP_GENERAL` | `GET /company?company=&jurisdiction=` | `active` | NO Brønnøysund, FR INSEE Sirene, CZ ARES, FI PRH, GB Companies House, CH Zefix; GLEIF for every other jurisdiction (and for GB/CH names the national register does not hold) |
| `VENDOR_VERIFY_GENERAL` | `GET /vendor?vendor=&vat_number=` | `valid` | EU VIES (EU 27 + XI), Brønnøysund VAT flag (NO) |

Every source is official, free and keyless, and is read at request time.

## Rules the answers follow

- "Active" is what the register says: not deleted, ceased, deregistered,
  bankrupt or in liquidation. The register's own status words are in `status`.
- A company the register does not hold is a 404 `NOT_FOUND`, never "inactive".
  A register or VAT authority that cannot be reached is a 502, never "invalid".
- Names match on the register's legal name with case, accents, punctuation and
  the legal form normalised: "Siemens AG" finds "Siemens Aktiengesellschaft",
  "Siemens Energy AG" does not. An identifier in brackets
  ("Siemens AG (HRB 6684)") decides between namesakes; German HRB numbers repeat
  across courts, so the name is still checked.
- A valid VAT number registered to someone other than the vendor given is
  answered `valid: true` with `name_match: different` and a warning in `answer`.
- When VIES reports a member state busy or down, a number confirmed in the last
  7 days is answered from that check, dated, with `stale: true`.

## Not covered

UK VAT numbers (HMRC's API needs an authorised application), and companies
outside NO/FR/CZ/FI/GB/CH that hold no LEI. Denmark's CVR needs an API key.

Companies House is read from its public service pages
(find-and-update.company-information.service.gov.uk), since its REST API needs a
key; Zefix from the search the public zefix.ch site uses, deleted companies
included. Zefix's name search is accent-sensitive ("Nestle S.A." finds nothing),
so a GB or CH name the national register does not hold is also looked up in
GLEIF. A name with a winding-up suffix ("Ecogrow SA en liquidation", "X AG in
Liquidation") compares equal to the name without it.

These were added on 17 Dec 2026 after Telegraph's validator asked registration
6389 about `03877937` (GB, dissolved) and `Ecogrow SA` (CH, deleted 2025), which
had been answered "not found".

## Run and test

```bash
npx tsx src/registry/miner.ts            # port REGISTRY_MINER_PORT, default 8795
npx tsx src/scripts/test-registry.ts     # live: 21 register cases + unit checks
```

Deployed on 38.49.209.147 (since 21 Dec 2026; before that on the scorer VPS 38.9.97.25) as systemd `truvian-registry` from
`/opt/truvian-registry` (a copy of `package*.json`, `tsconfig.json` and
`src/registry`), as a throwaway unprivileged user with a read-only system view.
nginx serves it at `https://truth.truvian.xyz/registry/` and the descriptor at
`https://truth.truvian.xyz/registry/yaml/truvian-registry-miner-<sha256>.yaml`.
Descriptor: `telegraph/truvian-registry-miner.yaml`.
