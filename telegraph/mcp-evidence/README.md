# Telegraph MCP usage evidence (Season II, Part 2)

Real asks made through the Telegraph MCP server, for the Business & Commerce
mission (#266): supplier due diligence before a payment.

- **Client:** Claude Code 2.1.337, MCP server `@telegraphprotocol/telegraph-protocol-mcp` 2.4.2 (stdio), user scope
- **Payment:** Anjoman account through an API key (key mode), escrow rail; caps set in the client: $0.30 per ask, $3 per UTC day
- **Network:** Telegraph testnet node `https://devnode.telegraphprotocol.com`, Diamond `0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b` (Ethereum Sepolia)
- **Payer (escrow):** `0x29476125898638c8634a97fdca8994530e8c9055`

Each row is one paid ask: the tool, the request, what came back and the
escrow receipt. Receipts settle in the epoch's ledger root.

## 18 December 2026 (epoch 217)

| Tool | Request | Miner | Result | Cost | Receipt |
|---|---|---|---|---|---|
| `telegraph_ask_miner` | SANCTIONS_SCREENING_MATCH_GENERAL, `name=Mahan Air` (screen a carrier before paying a freight invoice) | 6390 truvian-sanctions-truth | `matched: true`, OFAC SDN MAHAN AIR (SDGT, NPWMD, IFSR); lists dated 17 Dec (OFAC), 18 Dec (UN), 17 Dec (UK) | $0.01 | `0xee0e977440364ac1270d6fa160f122448c3c0a338847e1b8d62dbfe6b3fe7053` |
| `telegraph_ask_miner` | CORPORATE_REGISTRY_LOOKUP_GENERAL, `company=Thomas Cook Group plc`, `jurisdiction=GB` (supplier onboarding) | 6389 truvian-registry-truth | `active: false`, Companies House 06091951, status "Liquidation" | $0.01 | `0xec0cb67e0c04665e776048d0dd8e3d013c4cfe307cb2e6db54816358b44d94ae` |
| `telegraph_ask_miner` | VENDOR_VERIFY_GENERAL, `vendor=Equinor ASA`, `vat_number=NO923609016MVA` (accounts payable) | 6389 truvian-registry-truth | `valid: true`, registered to EQUINOR ASA, name match exact (Brønnøysund VAT register) | $0.01 | `0x33e57459d5746f093724d21fa8628a2b65bed590c9654e1495193ce2f69d00d8` |
| `telegraph_ask` (ranked routing) | SANCTIONS_SCREENING_MATCH_GENERAL, `name=Sovcomflot` | 6255 a1-preflight | `matched: true`, OFAC SDN JOINT STOCK COMPANY SOVCOMFLOT | $0.01 | `0x8e1729ecfcf07019506a71e0c0133a1db5500568752ac30ac712cc76322b6a22` |
| `telegraph_ask` (ranked routing) | CORPORATE_REGISTRY_LOOKUP_GENERAL, `company=Credit Suisse Group AG`, `jurisdiction=Switzerland` | 6229 sentinel-risk-oracle | `active: false` (GLEIF LEI status INACTIVE) | $0.01 | `0x8561c54db158453aafdc2d9c43607a094fc0107f428de0878da72c452df1bfe3` |

## 19 December 2026 (epoch 225)

Second UTC date, with different inputs from 18 December, one ask to each of
our five active Part 2 miners. This is the "repeated use" evidence: three or
more distinct inputs on two UTC dates.

| Tool | Request | Miner | Result | Cost | Receipt |
|---|---|---|---|---|---|
| `telegraph_ask_miner` | REGULATORY_FILING_MONITOR_GENERAL, `entity=Microsoft Corp. (MSFT) Form 10-Q`, `period=2025-01-01 to 2025-12-31` | 6479 truvian-filings | `filing_count: 3` (10-Q filed 2025-01-29, 2025-04-30, 2025-10-29), each with its EDGAR URL | $0.01 | `0x09553187aa831f4324e5c5f00c9bde1a55443a9c1456ef702d510f3da3763049` |
| `telegraph_ask_miner` | ACADEMIC_SEARCH_GENERAL, `query=randomized controlled trials of tirzepatide in type 2 diabetes since 2022` | 6478 truvian-scholar | `total_matches: 77` in PubMed, randomised controlled trials, 2022-01-01 to 2026-12-19, peer reviewed; top 8 titles and DOIs | $0.01 | `0x3b3a3b33e1b2ebeec2914619b3239d04565c8a0f4de0710f908c94172afccfb4` |
| `telegraph_ask_miner` | MACRO_ECONOMIC_INDICATOR_GENERAL, `indicator=unemployment rate`, `country=Brazil`, `year=2023` | 6480 truvian-macro | `rate_pct: 7.947` (World Bank SL.UEM.TOTL.ZS, updated 2026-12-16) | $0.01 | `0x1d03fb53d8bad32e7ec4766ff62fe53bc34de1528ecafb3a958e0fb460f832d4` |
| `telegraph_ask_miner` | CORPORATE_REGISTRY_LOOKUP_GENERAL, `company=Siemens AG`, `jurisdiction=DE` | 6389 truvian-registry-truth | `active: true`, Siemens Aktiengesellschaft, GLEIF LEI W38RGI023J3WT1HWRP32 (HRB 6684) | $0.01 | `0x5d0fc91ec6fde47bded83590a8d061b3b89115b89ac7bc5e6bcf6db065e3c3e4` |
| `telegraph_ask_miner` | SANCTIONS_SCREENING_MATCH_GENERAL, `name=Gazprombank` | 6390 truvian-sanctions-truth | `matched: true`, UK Sanctions List RUS1072; three possible matches on OFAC (Gazprombank Switzerland Ltd, Gazprombank Leasing ZAO) | $0.01 | `0xcf2376743b489354e0c91b36550b03ae7929782100a06b320f6c404f44ba8dad` |

Two asks on the same day were refused before any payment and are kept for
the record:

- **VENDOR_VERIFY_GENERAL, `vendor=Tesco PLC`, `vat_number=GB220430257`:** the node answered 500, the miner 422 `UNSUPPORTED`: UK VAT numbers are checked by HMRC, whose API needs an authorised application; only Northern Ireland (XI) numbers are in VIES. A gap for UK vendor checks.
- **MACRO_ECONOMIC_INDICATOR_GENERAL, `indicator=inflation`:** the node's request schema for the intent allows only `indicator=unemployment rate`, so a structured ask for any other macro series is refused at the node. The miner serves them when called directly at `truth.truvian.xyz/macro/indicator`.

### Findings from the ranked asks

Reproducible with the same requests:

- **6255, sanctions:** the answer says its lists were built on 2026-11-17, a
  month before the ask, and it checks OFAC and the UN but not the UK
  Sanctions List. A designation made since mid-November would be missed.
- **6229, corporate registry:** one answer reads "Active legal entity …
  Status: INACTIVE", and the `incorporated` field holds the word "Verified"
  rather than a date. The scored `active: false` is right (Credit Suisse
  Group AG was merged into UBS in 2023), but the text contradicts it. Its
  source is the GLEIF LEI record, not the Swiss commercial register (Zefix),
  which lists the company as deleted.
