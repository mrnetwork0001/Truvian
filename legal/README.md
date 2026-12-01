# Mission 04 (Legal): five-jurisdiction diligence pack

A diligence pack on one real counterparty group, Payward (trading as Kraken), across five jurisdictions: US (Delaware), UK, Ireland (EU), Singapore and the UAE (Abu Dhabi Global Market). An independent reviewer can rebuild it. Telegraph answers are bought for each entity, and Truvian checks them against primary sources it fetches itself. Every source is kept with custody (URL, fetch time, SHA-256), the pack is versioned, and it is hashed and signed.

Mission brief: [telegraphprotocol/bounties#192](https://github.com/telegraphprotocol/bounties/issues/192), route 2 (cross-border diligence pack).

**Customer (example, not a confirmed one):** the compliance team at a payments fintech onboarding the Kraken group as a crypto liquidity and custody counterparty in five jurisdictions. Today it buys a registry extract and a screening run per entity, and an analyst reconciles them. That takes days per group. The pack does it in about 2 minutes, with each fact tied to a receipt or a hashed source.

## Method

1. **Identity.** The five entities come from GLEIF, the global LEI index. They are the Payward-named LEI holders in US-DE, GB, IE, SG and AE-AZ. Their registry numbers are GLEIF's `registeredAs` values ([subject file](subjects/kraken-payward.json)).
2. **Bought from Telegraph.** For each entity, one routed ask per fact, paid from the Anjoman escrow, with a signal hash and receipt for each:
   - `CORPORATE_REGISTRY_LOOKUP_GENERAL`
   - `SANCTIONS_SCREENING_MATCH_GENERAL`
   - `REGULATORY_FILING_MONITOR_GENERAL` (last 12 months)
   - `NEWS_SEARCH_GENERAL`
3. **Fetched by Truvian, with custody:**
   - GLEIF: the LEI record, plus the parent or the reason none is reported
   - Companies House: company page and name search
   - SEC EDGAR submissions
   - ESMA's interim MiCA register of crypto-asset service providers
   - Four official sanctions lists: OFAC SDN, UK Sanctions List, EU FSF and UN consolidated
   - Up to 3 URLs cited by each Telegraph filings or news answer
4. **Jurisdiction context.** Each jurisdiction's registry, regulator and home sanctions list is recorded, along with what a free source there can and cannot show ([`src/legal/jurisdictions.ts`](../src/legal/jurisdictions.ts)).
5. **Fixed rules decide** ([`src/legal/pack.ts`](../src/legal/pack.ts)):
   - A finding that two *independent* sources agree on counts as a verified item.
   - When sources disagree, the pack reports both values.
   - A sanctions NAME match is a listing. A TOKEN hit (only a distinctive word in common) goes to a person and is never reported as a match.
   - The recommendation is DECLINE on any block finding, REVIEW on any review finding, and PROCEED otherwise.
6. **The model writes, the rules decide.** Tencent Hunyuan (`tencent/hy4` on OpenRouter, provider pinned to Tencent, no fallbacks, reasoning off) writes the reviewer summary from the findings and cites each one by id. It cannot change a finding.
7. **Versioning and signing.**
   - Each run is version n+1 of the subject's pack. It links to the previous digest and lists the findings added, removed or changed in severity.
   - Answers bought for the previous version within 24 h are reused, not bought again.
   - The pack is hashed as canonical JSON (SHA-256), and the digest is signed with EIP-191 using Truvian's memo key.
   - `--verify` recomputes the digest, recovers the signer and **re-runs the rules over the recorded evidence**, which must give the same findings. `--refetch` also re-downloads the small sources to compare their hashes.

```
DOTENV_CONFIG_PATH=/path/to/.env npx tsx src/scripts/legal-pack.ts           # build the next version
npx tsx src/scripts/legal-pack.ts --verify legal/runs/<file>.json [--refetch]
npx tsx src/scripts/test-legal.ts                                            # 15 offline tests
```

## Worked result (pack v2, 1 Dec 2026, [`runs/legal-pack-2026-12-01T20-21-27-960Z.json`](runs/legal-pack-2026-12-01T20-21-27-960Z.json))

- Digest `8cf6406c…5ca54e`, signed by `0x956aECB0b0DEfC2f2631C26ec0FF7366Ebb53245`.
- `--verify`: digest MATCH, signature MATCH, rules re-run give the SAME findings.
- Recommendation: **REVIEW**. 70 findings; every entity is REVIEW and none is BLOCK.

**What the pack surfaced, with its evidence:**

1. **The UAE entity's LEI has lapsed.**
   - Payward MENA Holdings Limited (ADGM 000002940, LEI `254900FUMQOYNWVDC717`) has an LEI registration status of LAPSED. Renewal was due 2024-03-30, and the record was last updated 2024-12-04 (GLEIF).
   - The Telegraph registry answer still says `active: true`. This is not a contradiction: GLEIF's *entity* status is ACTIVE. But the reference data has not been re-validated for 20 months.
2. **The group structure is not shown in LEI data.**
   - None of the 5 entities reports a parent in GLEIF. The reasons given are NATURAL_PERSONS for the US, UK and Irish entities, NO_LEI for Singapore and NON_PUBLIC for the UAE.
   - The idea that they form one group rests on their names. A person must confirm it from filings.
3. **Telegraph's filings monitor missed the US filings.**
   - It reported 1 filing for PAYWARD, INC.: a Federal Register notice about another body.
   - SEC EDGAR (CIK 1785695) shows 5 filings by the entity in the last 12 months. The latest is a Form D on 2026-08-04.
   - For the UK and Irish entities, the only "filing" it reported is an LEI record.
   - For Singapore and the UAE, it returned unreadable answers twice: miner 84003, `result_shape raw`, billed anyway.
4. **The Telegraph registry answers are not independent of GLEIF.** All 5 answers (miner 6276) return the LEI as `registration_id`. Their agreement with GLEIF is counted as one source, not two. The registry number itself is verified only where Truvian reads the register:
   - Companies House: PAYWARD LTD. 08593670, Active, incorporated 2 July 2013
   - EDGAR: incorporated in DE, business address in CA
   - ESMA: Payward Europe Solutions Limited, authorised as a MiCA CASP by the Central Bank of Ireland on 25/06/2025
5. **The Telegraph sanctions screen does not cover the UK or EU home lists.**
   - It lists OFAC SDN, OFAC Consolidated and the UN Security Council list.
   - Truvian screened the UK Sanctions List (01-Dec-2026, 6,458 entries) and the EU FSF list (27/11/2026, 6,303 entries) itself. All 5 entities are named on none of the 4 lists.

**Failure tests** (the inputs are labelled examples; the asks and answers are real):

| Test | Input | Observed | Outcome |
|---|---|---|---|
| Unregistered company | "Payward Atlantis Holdings Ltd", GB (invented name) | Telegraph: `legal_name` null, `active` false. Companies House: no exact match among 20 results | PASS |
| Namesake / brand | "Kraken", GB | Telegraph returned "KRAKEN", LEI `969500D0HW8ZG236AL34` (a French entity), not PAYWARD LTD. Companies House has 2 companies named exactly "Kraken" (14701136, 08886815) | PASS: flagged as the wrong company |
| Sanctions false positive | "Tornado Cash" (delisted by Treasury on 21 Mar 2025, [sb0057](https://home.treasury.gov/news/press-releases/sb0057)) | Not named on any of the 4 lists. Telegraph: `matched` false. One token-only hit, SDN 49605 (alias "TORNADO", an unrelated individual), kept as a candidate and not reported as a match | PASS |
| Mismatched jurisdiction | "PAYWARD, INC." asked as California | GLEIF and EDGAR give Delaware. Telegraph answered US-DE instead of echoing the input. The pack records the mismatch | PASS |

**Version history.** Pack v1 ([`runs/legal-pack-2026-12-01T18-16-41-775Z.json`](runs/legal-pack-2026-12-01T18-16-41-775Z.json)) was built while the network was dropping. Six asks timed out: the UK filings and news asks and all four test asks. The agent model was unreachable, so v1 has no summary. v1 also predates the `--verify` re-derivation format. v2 reused v1's 16 good answers and bought only the other 8. Its `changesSincePrevious` lists what changed.

**Cost and latency.**

| | v1 | v2 |
|---|---|---|
| Telegraph, billed | $0.18 (18 receipts) | $0.08 (8 new asks) |
| Reused from v1 | | 16 answers, $0.16 when bought |
| Unconfirmed | 6 timeouts with no receipt; the node may still have billed up to $0.06 | |
| Model | | $0.0026 (4,515 tokens at OpenRouter's published hy4 price) |

- Full evidence cost of v2: **$0.2426**.
- 9 verified items (each agreed on by two independent sources), or **$0.027 per verified item**.
- Building v2 took 134 s. Telegraph asks took 9 to 48 s each.

## What is real

| Item | Status |
|---|---|
| Entities, LEIs, registry numbers, GLEIF statuses, Companies House, EDGAR and ESMA rows, sanctions lists | Real, public, fetched 1 Dec 2026, with SHA-256 custody |
| Telegraph answers | Real paid asks on the Season II testnet (Ethereum Sepolia escrow, test USDC). Each has a signal hash (`devnode.telegraphprotocol.com/engine/v1/signal/<hash>`) and an escrow receipt hash |
| The customer | Example, not a confirmed customer |
| Test inputs T1 to T4 | Labelled examples. T1's company name is invented on purpose |
| The summary | Written by Hunyuan from the findings. It is not legal advice; a qualified person must review the pack |

**Limits:**
- Free registers do not show Delaware good standing, ACRA profiles, the CRO or the FCA register. CRO returned HTTP 403, and the FCA, MAS and ADGM registers render in JavaScript.
- The UAE Local Terrorist List is not screened.
- Escrow balance deltas cannot be attributed to these asks. Other Truvian services draw on the same escrow; the balance went from $5.72 to $5.45 over the v2 run. The receipts are the accounting.
