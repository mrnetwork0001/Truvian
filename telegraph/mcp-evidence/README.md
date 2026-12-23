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

## 20 December 2026 (epoch 234)

Third UTC date, new inputs again: asks to seven active Truvian miners, the five from 18-19
December plus the SSL and DNS miners registered on 20 December (6560, 6561), whose first paid
asks these are. Six were paid; the registry ask was refused before payment (below).

| Tool | Request | Miner | Result | Cost | Receipt |
|---|---|---|---|---|---|
| `telegraph_ask_miner` | SSL_VERIFICATION_CERT, "Is the TLS certificate for www.ecb.europa.eu currently valid and trusted?" | 6560 truvian-ssl | `certificate_valid: true` (Sectigo Limited, valid to 2027-02-15, 57 days left; live TLS handshake) | $0.01 | `0x435de90c7266ed32e3a49047e9110c281f7690351082ab20734f875e00a48ca4` |
| `telegraph_ask_miner` | DNS_RECORD_LOOKUP_GENERAL, "What MX records does bundesbank.de have?" | 6561 truvian-dns | `has_record: true`, 2 MX records (10 cluster4.eu.messagelabs.com., 20 cluster4a.eu.messagelabs.com.), Cloudflare DoH, NOERROR | $0.01 | `0x5706e25307019ef1d0f9d19d7c89b58f4d90efadffe8674d861126ac84091c05` |
| `telegraph_ask_miner` | SANCTIONS_SCREENING_MATCH_GENERAL, "Is the company Sovcomflot on any official sanctions list?" | 6390 truvian-sanctions-truth | `matched: true`, OFAC SDN 34741 and UK Sanctions List RUS1097 (listed as PAO SOVCOMFLOT) | $0.01 | `0x5c2aaca9607d5e18bf1dcd3bdef1df471f6fd71e501cd7b26b20b186fd9e8789` |
| `telegraph_ask_miner` | ACADEMIC_SEARCH_GENERAL, "Find systematic reviews on air pollution and childhood asthma published since 2022." | 6478 truvian-scholar | `total_matches: 20` in PubMed, systematic reviews, 2022-01-01 to 2026-12-20, peer reviewed; top 8 titles and DOIs | $0.01 | `0xb450892d55d415371b0a55058497056261b3e53f66bcab4a2f9cfbb789da8570` |
| `telegraph_ask_miner` | REGULATORY_FILING_MONITOR_GENERAL, "How many 8-K filings did NVIDIA file with the SEC between 2026-10-01 and 2026-12-15?" | 6479 truvian-filings | `filing_count: 28` (all forms: 15 Form 4, 4 Form 144, 4 8-K, 1 10-Q, 1 NT 10-Q, 1 Form 3), each with its EDGAR URL | $0.01 | `0xacaa4eee27636ea949d59a6b11e0e6464b1b937d09c87af65dd84d28af2620c4` |
| `telegraph_ask_miner` | MACRO_ECONOMIC_INDICATOR_GENERAL, `indicator=unemployment rate`, `country=Spain`, `year=2023` | 6480 truvian-macro | `rate_pct: 12.179` (World Bank SL.UEM.TOTL.ZS, updated 2026-12-16) | $0.01 | `0xb50cd3fca01e01fe9bdec166342d480da4c0131f108157e27a03a34d7108d3e2` |

Findings from these asks, both passed to the miners' fixes the same day:

- **Filings:** the question asked for 8-K filings only; the miner counted every form (28) and
  listed the four 8-Ks among them. The form filter in a free-text question was not applied.
- **Registry:** "Is Equinor ASA an active company in the Norwegian register…" was refused
  before payment with the miner's 400 `INVALID_INPUT` ("Norwegian" is not a recognised
  jurisdiction): the miner took a country name or ISO code but not a demonym.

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

## 22 December 2026 (epoch 251)

Fourth UTC date, new inputs again: ten asks to the active Truvian Part 2 miners, all paid. These
are the first paid asks to the weather and email-security miners (6562, 6563) and the first
VENDOR_VERIFY ask on an EU VAT number. Two of them repeat the 20 December asks that showed a
fault, to check the fixes.

| Tool | Request | Miner | Result | Cost | Receipt |
|---|---|---|---|---|---|
| `telegraph_ask_miner` | WEATHER_FORECAST_VERIFY_GENERAL, `location=Rotterdam`, `date=2026-12-20` (a shipping forecast called for heavy rain: what was recorded?) | 6562 truvian-weather | high 8.7 °C, low 4.5 °C, `precipitation_mm: 1.9`, dense drizzle (Open-Meteo historical API, ERA5) | $0.01 | `0x468ed6963a976535f584def31ca22a555019595b30445e27fd5b722fb56755b3` |
| `telegraph_ask_miner` | EMAIL_SECURITY_GENERAL, `domain=maersk.com`, `record_type=TXT` (check a supplier's mail domain before paying an emailed invoice) | 6563 truvian-emailsec | `lookup_ok: true`; SPF ends `-all`, DMARC `p=reject; pct=100`, DKIM selector1, MX on Exchange Online (Cloudflare DoH, NOERROR) | $0.01 | `0xd4e93b38b2c054b11935f6673c5f4bc3ce2052b84b016a9c34386c28b3efe702` |
| `telegraph_ask_miner` | CORPORATE_REGISTRY_LOOKUP_GENERAL, "Is Equinor ASA an active company in the Norwegian register?" (refused on 20 December) | 6389 truvian-registry-truth | `active: true`, EQUINOR ASA, organisasjonsnummer 923609016, incorporated 1972-09-18 (Brønnøysund Enhetsregisteret) | $0.01 | `0x9c822c76ced3a704510817651ae2260090455c51ff8208129f6dbdaf45901faa` |
| `telegraph_ask_miner` | VENDOR_VERIFY_GENERAL, `vendor=Anheuser-Busch InBev`, `vat_number=BE0417497106` (accounts payable) | 6389 truvian-registry-truth | `valid: true`, registered to NV Anheuser-Busch InBev, Grote Markt 1, 1000 Brussel; same name with the legal form written differently (EU VIES) | $0.01 | `0xbba8583397309b7ad0faeda3e85b405a70445cde8c196d2bf4db1921fdc47d9a` |
| `telegraph_ask_miner` | REGULATORY_FILING_MONITOR_GENERAL, "How many 8-K filings did Tesla file with the SEC between 2026-10-01 and 2026-12-15?" | 6479 truvian-filings | `filing_count: 4`, 8-K only (filed 2026-10-02, 2026-10-21, 2026-12-04, 2026-12-07), each with its EDGAR URL | $0.01 | `0xea58ef808acfe32271033d7111c4d1e9acd857e089809bca5820c970b0b3ad82` |
| `telegraph_ask_miner` | SANCTIONS_SCREENING_MATCH_GENERAL, "Before sending a payment: is the Ethereum address 0x098B716B8Aaf21512996dC57EB0615e2383E2f96 on any sanctions list?" | 6390 truvian-sanctions-truth | `matched: true` by address, OFAC SDN 27307 LAZARUS GROUP (DPRK3); lists dated 17 Dec (OFAC), 22 Dec (UN, UK) | $0.01 | `0xce4052649e7ea4d0b8ff2d1b3356ea267961490ccf2750f23b6938cefcc5dfec` |
| `telegraph_ask_miner` | SSL_VERIFICATION_CERT, "Is the TLS certificate for www.dhl.com currently valid and trusted?" | 6560 truvian-ssl | `certificate_valid: true` (Deutsche Post AG, valid to 2027-02-13, 52 days left; live TLS handshake) | $0.01 | `0x569d96313734e18e598b63eb027fd6fe6c54dc59ea6362dfc7cf7a641b68dcdc` |
| `telegraph_ask_miner` | DNS_RECORD_LOOKUP_GENERAL, "What TXT records does _dmarc.maersk.com have?" | 6561 truvian-dns | `has_record: true`, 1 TXT record (`v=DMARC1; p=reject; pct=100; …`), Cloudflare DoH, NOERROR | $0.01 | `0xc31dad33ca0dedca8c0366a389de737bc9464aa826e80b5ef680346ca50c719e` |
| `telegraph_ask_miner` | MACRO_ECONOMIC_INDICATOR_GENERAL, `indicator=unemployment rate`, `country=Poland`, `year=2024` | 6480 truvian-macro | `rate_pct: 2.807` (World Bank SL.UEM.TOTL.ZS, updated 2026-12-16) | $0.01 | `0xe688df1a04d1abc636bc595b64f61e09bb6c33b35a0ceb12219c62d310243c34` |
| `telegraph_ask_miner` | ACADEMIC_SEARCH_GENERAL, "Find randomised controlled trials of semaglutide in heart failure published since 2023." | 6478 truvian-scholar | `total_matches: 31` in PubMed, randomised controlled trials, 2023-01-01 to 2026-12-22, peer reviewed; top 8 titles and DOIs | $0.01 | `0x89169eaa9e90b3cd09f6caea94ee1a2e8238af962173d55cc973a900e37d82f5` |

Findings from these asks:

- **Both 20 December fixes hold:** the registry miner reads "Norwegian" as Norway, and the
  filings miner counts only the form a question names (four 8-Ks, where on 20 December it
  counted every form).
- **Scholar:** the first paper listed is the FLOW kidney trial, which matches through its heart
  failure outcomes; the list follows PubMed's relevance order rather than the question's main
  topic. The count and the filters (design, dates, peer review) are right.

## 23 December 2026 (epoch 253)

Fifth UTC date, new inputs again: ten asks to the nine active Truvian Part 2 miners, all paid, framed
as one freight-forwarding supplier check (a forwarder's mail domain and website, a carrier's VAT number
and mail servers, a sanctions screen before a freight payment, a weather-delay surcharge). They include
the first DKIM ask to the email-security miner and the first Danish VAT number; the filings ask
re-tests the form filter on the company whose 20 December count it got wrong.

| Tool | Request | Miner | Result | Cost | Receipt |
|---|---|---|---|---|---|
| `telegraph_ask_miner` | EMAIL_SECURITY_GENERAL, `domain=kuehne-nagel.com`, `record_type=DKIM` (can a forwarder's emailed invoices be authenticated?) | 6563 truvian-emailsec | `lookup_ok: true`; DKIM keys at selectors s1 and s2 (SendGrid, RSA 2048-bit), SPF `~all` through Proofpoint, DMARC `p=reject; pct=100`, MX on Retarus (Cloudflare DoH, NOERROR) | $0.01 | `0x85d95deb489ce89e52d11a5292a077be2316e9ccf226cc3013417670acb10476` |
| `telegraph_ask_miner` | DNS_RECORD_LOOKUP_GENERAL, "What MX records does dsv.com have?" | 6561 truvian-dns | `has_record: true`, 2 MX records (10 mx1.dsv.c3s2.iphmx.com., 20 mx2.dsv.c3s2.iphmx.com.), Cloudflare DoH, NOERROR | $0.01 | `0x555d9b68bb149d1ac531804da8b04ff6f5930224791fd59f742ec0cc7aabd4bd` |
| `telegraph_ask_miner` | SSL_VERIFICATION_CERT, "Is the TLS certificate for www.kuehne-nagel.com currently valid and trusted?" | 6560 truvian-ssl | `certificate_valid: true` (Amazon, valid to 2027-05-26, 154 days left; live TLS handshake) | $0.01 | `0x6c5719b12f3f589e84bda73aeb65cfc6234b8e2b5d8d595dd81cf9eb064b00cb` |
| `telegraph_ask_miner` | VENDOR_VERIFY_GENERAL, `vendor=DSV A/S`, `vat_number=DK58233528` (accounts payable) | 6389 truvian-registry-truth | `valid: true`, registered to DSV A/S, Hovedgaden 630, 2640 Hedehusene; name match exact (EU VIES) | $0.01 | `0xa136d2f7543ad96a9ef9cde9c0f19deebe90c403d79c94dacf2c94a4bd94ad9e` |
| `telegraph_ask_miner` | SANCTIONS_SCREENING_MATCH_GENERAL, `name=Islamic Republic of Iran Shipping Lines` (before paying a freight invoice) | 6390 truvian-sanctions-truth | `matched: true`, OFAC SDN 25396 (IRAN, NPWMD, IFSR, IFCA) and UK Sanctions List IRN0241; no UN entry; lists dated 17 Dec (OFAC), 22 Dec (UN, UK) | $0.01 | `0xb58435c4a5bbfa1b6f6246838f644b1f2f564b012438c75491ce4439b07f8e01` |
| `telegraph_ask_miner` | CORPORATE_REGISTRY_LOOKUP_GENERAL, `company=Kongsberg Gruppen ASA`, `jurisdiction=NO` (supplier onboarding) | 6389 truvian-registry-truth | `active: true`, KONGSBERG GRUPPEN ASA, organisasjonsnummer 943753709, founded 1987-06-19 (Brønnøysund Enhetsregisteret) | $0.01 | `0x23ef9655fd483732022580632e856affbc319884fe149323a286c825a7b2ff7f` |
| `telegraph_ask_miner` | REGULATORY_FILING_MONITOR_GENERAL, "How many 10-Q filings did NVIDIA file with the SEC between 2026-01-01 and 2026-12-20?" | 6479 truvian-filings | `filing_count: 3`, 10-Q only (filed 2026-05-20, 2026-08-26, 2026-12-09), each with its EDGAR URL | $0.01 | `0x5d338857044014393975452e9e8251725382e7148628dd63bbb6ce76b2149864` |
| `telegraph_ask_miner` | MACRO_ECONOMIC_INDICATOR_GENERAL, `indicator=unemployment rate`, `country=Kenya`, `year=2024` | 6480 truvian-macro | `rate_pct: 5.487` (World Bank SL.UEM.TOTL.ZS, updated 2026-12-16) | $0.01 | `0xecd40ebacaeae065cc8f3b35a5fb8f7cf8a8c09728a16a321410d70e276fea46` |
| `telegraph_ask_miner` | ACADEMIC_SEARCH_GENERAL, "Find randomised controlled trials of tirzepatide in obstructive sleep apnea published since 2023." | 6478 truvian-scholar | `total_matches: 6` in PubMed, randomised controlled trials, 2023-01-01 to 2026-12-23, peer reviewed; the SURMOUNT-OSA trial report (NEJM 2024) first | $0.01 | `0xa41ded66c0ef66b91ecba18b686288da6f42a9ba022626606dda7d49e6e15265` |
| `telegraph_ask_miner` | WEATHER_FORECAST_VERIFY_GENERAL, `location=Antwerp`, `date=2026-12-21` (a carrier's invoice adds a weather-delay surcharge for that day) | 6562 truvian-weather | high 8.3 °C, low 3.5 °C, `precipitation_mm: 0.5`, light drizzle (Open-Meteo historical API) | $0.01 | `0x71878ed423ef28159803f246f9bc22e222e5ace960ea9baae9d5a116d19af11a` |

Every answer was then checked against its primary source by reviewers who had not built the miners:
DNS at the domains' authoritative nameservers and over Cloudflare and Google DoH, a TLS handshake,
EU VIES, Brønnøysund, the OFAC, UK and UN list files, SEC EDGAR, the World Bank API, PubMed
E-utilities and Open-Meteo. All ten scored fields are right. The findings are all in answer text and
source labels, and each is fixed in the code (commits `e272b5c` to `901e98f`, with an offline test,
`src/scripts/test-answer-text.ts`):

- **Weather:** the source was labelled "Open-Meteo historical weather API (ERA5 reanalysis)", but ERA5
  had not reached 21 December (it runs about five days behind and ended at 16 December when checked),
  and the archive's default series is what Open-Meteo calls best match, ECMWF IFS and ERA5. A test
  across dates found that series answering on the IFS 9 km grid, and for dates ERA5 already covers
  still tracking IFS rather than ERA5. The answer also gave the requested point as the "grid point".
  It now names the best-match series and the grid cell the API answered from.
- **Sanctions:** the prose gave OFAC entry 25396's programs as "(IRAN, NPWMD)", where the list and the
  answer's own `programs` field have IRAN, NPWMD, IFSR and IFCA. The prose now lists every program.
  No UN match is right: the UN list restored in September 2025 carries IRISL affiliates, not IRISL.
- **VAT:** the address read "Hovedgaden 630, 2640 Hedehusene," with a trailing comma, because VIES ends
  the last address line with a newline and the line join turned it into a separator.
- **Registry:** "Incorporated or registered 1987-06-19" mixed two dates. 1987-06-19 is the founding
  date (stiftelsesdato); the company entered the Register of Business Enterprises on 1988-04-20. The
  answer now says "Incorporated" or "Registered" to match the date it has.
- **DNS:** a doubled full stop after the last MX record ("…iphmx.com.."), since MX data ends in the
  root dot.
- **Email security:** "DNS-over-HTTPS" twice in the source line, and a literal `<selector>` left in the
  DKIM sentence.

Also confirmed: the filings miner counted only the 10-Qs (NVIDIA's NT 10-Q of 4 December is rightly
left out), and the scholar's list now leads with the SURMOUNT-OSA trial report itself, so the
22 December ranking fix holds.
