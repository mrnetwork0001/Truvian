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
