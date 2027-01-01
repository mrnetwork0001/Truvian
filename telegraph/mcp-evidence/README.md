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

## 24 December 2026 (epoch 265)

Sixth UTC date: one ask to each of the sixteen Part 2 miners that went active
on 23 and 24 December, with inputs not used before, plus two asks to other
teams' URL miners to compare answer wording after 7068 was rejected.

| Tool | Request | Miner | Result | Cost | Receipt |
|---|---|---|---|---|---|
| `telegraph_ask_miner` | FX_NOW_SEK, `currency=SEK` | 7015 truvian-fx-sek | `rate: 10.5133` SEK per USD, median of 5 live sources | $0.01 | `0x292deb8621a7edb963b6317542645607a657258b299c7d0ae0f2eb7709184af2` |
| `telegraph_ask_miner` | FX_NOW_CAD, `currency=CAD` | 7016 truvian-fx-cad | `rate: 1.43653` CAD per USD, median of 6 live sources | $0.01 | `0x8971f262bfdf6c4b03ff1a2f0beba0e872cd2650b1664a19a5049cf45dcd6e36` |
| `telegraph_ask_miner` | CRYPTO_PRICE_USD, `symbol=SOL` | 7017 truvian-crypto-price | `price_usd: 60.36`, median of 6 US-dollar markets | $0.01 | `0xc47db777b7d995b136515efd9c935b7a962ce37d6bc78232095642b31d511d3a` |
| `telegraph_ask_miner` | WEATHER_CHECK_TEMPERATURE, `location=Sydney` | 7018 truvian-temperature | `temperature_c: 16`, median of Open-Meteo, MET Norway and wttr.in | $0.01 | `0x825849aab49d5d99be5da54a54449874547f00b6c95aab6676d22d31b367c783` |
| `telegraph_ask_miner` | WEATHER_FORECAST_GENERAL, `location=Melbourne`, `window_hours=24` | 7019 truvian-forecast | `temp_max_c: 20.5`, low 14, 75% precipitation, light drizzle (Open-Meteo) | $0.01 | `0x56ce09622d14d28883950a16bc71abfc0675404b858d1c03e0ac9b79f6aa1cf9` |
| `telegraph_ask_miner` | IP_GEOLOCATION_GENERAL, `ip=1.1.1.1` | 7020 truvian-ipgeo | Brisbane, AU, `latitude: -27.467937`, Cloudflare AS13335; 3 of 5 services agree within 100 km | $0.01 | `0x0ba4b798816767d30f24d28747a45eb3be3a43f18c1afe363190416d206a701f` |
| `telegraph_ask_miner` | VALIDATOR_PERFORMANCE_VERIFY_GENERAL, `validator_index=1000` | 7021 truvian-validator | `effective_balance: 0`, status withdrawal_done (beacon-node API) | $0.01 | `0x6b2e1a7802d100305f1fc7ef5cbf5c05086d273e99065ea94617357a03e5a0c3` |
| `telegraph_ask_miner` | ONCHAIN_METRIC_VERIFY_GENERAL, WETH `0xC02a…6Cc2`, `block=21000000`, `chain=ethereum` (after the fix below) | 7022 truvian-onchain-metric | `balance_gwei: 2958184688344113`, nonce 1; dRPC and Tenderly archives agree exactly | $0.01 | `0xb477615785b802cae4cf754790f5357eb67df4cd1f6e20b6cf12c86cfc19ac52` |
| `telegraph_ask_miner` | STOCK_PRICE_US_EQUITY, `ticker=NVDA` | 7026 truvian-stock-price | `price_usd: 140.81`, median of 5 quote services | $0.01 | `0x8fbdce35a0c3a41d3b0a3b81f683491e5669c29f4155b4a22bdcfaaa75bda57b` |
| `telegraph_ask_miner` | GAS_PRICE_GENERAL, `chain=base` | 7027 truvian-gas-price | `gas_price_gwei: 0.006`, median eth_gasPrice of 7 public RPCs | $0.01 | `0xb73ef6a89b715466e4b0c0cea69b8e124b2cb2c008c077bede5add68a74c1c40` |
| `telegraph_ask_miner` | TOKEN_HOLDER_COUNT_GENERAL, UNI `0x1f98…F984`, `chain=ethereum` | 7028 truvian-token-holders | `holders_count: 407535` (GeckoTerminal 407,529, Ethplorer 407,541) | $0.01 | `0x2a554b955ab557f4207d55ced9734ffacfc27d25e4360398da09cf2ea42c6536` |
| `telegraph_ask_miner` | FINANCIAL_DATA_GENERAL, `asset=ETH` | 7029 truvian-financial-data | `market_cap_usd: 191088152013`, median of CoinGecko, CoinPaprika, CoinLore | $0.01 | `0x116f708fcba2f4fbe87acd147f6701bf8072609a5913f3878eb97394b7a5b9ef` |
| `telegraph_ask_miner` | CURRENCY_EXCHANGE_CONVERT, `250 AUD to USD` | 7032 truvian-currency-convert | `converted_amount: 162.6640467` at 0.650656 USD per AUD | $0.01 | `0x94ce5a3756e8e5b9a005a820bd01e32181b2dcb26a6422f55e1a9c89f19ebeaf` |
| `telegraph_ask_miner` | CVE_LOOKUP_CVSS, "What is the CVSS base score of CVE-2023-4863?" | 7033 truvian-cve-cvss | `cvss_score: 8.8` (NVD, v3.1), in CISA KEV | $0.01 | `0x2d16b6df4b29eaf87b8abd56345492af2dce3d89b65b79caa8c1ad8230cb22a1` |
| `telegraph_ask_miner` | STOCK_PRICE_ASX_EQUITY, `ticker=WES` | 7052 truvian-asx-price | `price_aud: 75.38`, closing price (early close), 4 services agree | $0.01 | `0xef05c7ce7dedc8e78f7fb6e51d4a2755f66c029115b3258924a7ee0557c32f5b` |
| `telegraph_ask_miner` | NEWS_HEADLINES_GENERAL, `topic=Australian cyber security` | 7065 truvian-news-headlines | 10 headlines from the past 24 hours (52 items, 43 outlets, 6 feeds), newest first | $0.01 | `0x487720b4100f8ea0ea6424b142a8e3a200a9d7338cf52740f91645002a0181c5` |
| `telegraph_ask_miner` | URL_SCAN_VERDICT, `url=https://www.google.com/` (how a passing miner words its answer, after 7068's rejection) | 6927 asuraproof-url-verdict (another team) | `safe: true`, "is SAFE to visit with 0 phishing or malware feed detections" | $0.01 | `0x6e3185b956bf32f0f0389f08124694bcf9da5b14c71843e04538d697b6232b9e` |
| `telegraph_ask_miner` | URL_SCAN_VERDICT, `url=https://www.google.com/` (same comparison) | 6720 osuwon-url (another team) | `safe: true`, caveats kept in a separate `limits` field | $0.01 | `0x0f3e85fe589c7f88c0f3f1f2890a5ad4cb9da31eb0cc2f7f77268bc35400e97f` |

Two asks to 7022 were refused before any payment:

- `chain=base`: refused by the node, as the intent takes ethereum, polygon or arbitrum (our input).
- `block=21000000` on Ethereum: refused by our miner with INVALID_BLOCK. The node forwards large numbers in
  float form (`2.1e+07`) and the parser took digits only, so every real block number failed, a node ask
  on Arbitrum earlier that day included. Fixed the same hour (commit `37efb0b`, `src/config/intParam.ts`:
  scientific notation accepted only when it is a whole number exactly); the same ask then answered, above.
  The validator index of 7021 had the same fault for indexes of a million or more and is fixed too.

Three more paid asks on 24 December, at about 12:00 UTC, as direct endpoint calls to another team's
miner (Osuwon's 7039, its `/footing` endpoint; the node refuses `organisation` and `depth` as params
of DNS_RECORD_LOOKUP_GENERAL, so these went as direct calls):

| Tool | Request | Miner | Result | Cost | Receipt |
|---|---|---|---|---|---|
| `telegraph_ask_miner` | `/footing`, `organisation=Optus` | 7039 osuwon-footing (another team) | not in its dataset of 40 Australian organisations | $0.01 | `0x7fc1f6cc74a23b4a779fc5db9016a9dd008444300dba9ee432259d434e6d8313` |
| `telegraph_ask_miner` | `/footing`, `organisation=Yotpo` | 7039 osuwon-footing (another team) | not in its dataset | $0.01 | `0x5319db8630839e6e6b14cf28c8981d8d1e2cd12d57df8c979b9879901b91fee3` |
| `telegraph_ask_miner` | `/footing`, `organisation=Woolworths Group`, `depth=2` (12:02 UTC) | 7039 osuwon-footing (another team) | recognised (LEI QNWEWQBS7HP85QHXQL92); Endeavour Group relies on it; RELEX Solutions, Pine Labs, KNAPP, Inghams and Google Cloud sell to it; effect "unknown" throughout | $0.01 | `0xab4df53305f67110af55b5482be5f15f4ca68880c2e3aff46f3f52bd877abe3d` |

## 25 December 2026 (epoch 271)

Seventh UTC date: one ask to each Telegraph Cascade miner, the three that went active late on 24 December
(7056, 7064, 7068) and 7067, active since 23:18 UTC, included, all on the Woolworths incident or ASX names around it. ASX was closed for
Christmas, and 7052 said so.

| Tool | Request | Miner | Result | Cost | Receipt |
|---|---|---|---|---|---|
| `telegraph_ask_miner` | THREAT_INTELLIGENCE_INDICATOR, `indicator=CVE-2024-3400` | 7056 truvian-threat-intel | `malicious: true`: in CISA KEV (catalog 2026.12.23), added 2024-04-12, PAN-OS, known ransomware use | $0.01 | `0x1894e3a1c4817c5c4952bf45ebae6ec32ff9f6e6ec61a87d54c69cdf323ddd34` |
| `telegraph_ask_miner` | URL_SCAN_VERDICT, `url=https://www.woolworths.com.au/` | 7068 truvian-url-verdict | `safe: true`, 6 sources checked, none flagged; caveats in `limits`, not in the answer | $0.01 | `0xd4d3a5224f7e9232d7d4c32a0b052e032fde1f15cfce1e400dfbe04dd98e3a04` |
| `telegraph_ask_miner` | NEWS_SEARCH_GENERAL, `query=Woolworths data breach` | 7064 truvian-news-search | `result_count: 5` of 43 items from 38 outlets in the past 7 days, 6 feeds | $0.01 | `0xedc12f9bb284c59b392a98c92f8eaf7e73675a70c49cfdb87112e4a2895c2e13` |
| `telegraph_ask_miner` | STOCK_PRICE_ASX_EQUITY, `ticker=EDV` | 7052 truvian-asx-price | `price_aud: 3.18` (24 Dec close), 4 services agree; "the ASX is closed for a public holiday" | $0.01 | `0x9f746eee2fe1399328a8ac4c9fb7cd11391c2a1fe3b0454379002ad124e0ce53` |
| `telegraph_ask_miner` | REGULATORY_FILING_MONITOR_GENERAL, `entity=Woolworths Group (ASX:WOW) ASX announcements`, `period=2026-12-01 to 2026-12-24` | 6479 truvian-filings | `filing_count: 10`, 3 price-sensitive (cyber incident updates of 8, 14 and 16 Dec), each with its ASX PDF link | $0.01 | `0xfde2ea0f8b18e40ace06ce613709e7447418f94d112fd81884092ca50c8defa1` |
| `telegraph_ask_miner` | NEWS_HEADLINES_GENERAL, `topic=ASX retail shares` | 7065 truvian-news-headlines | 10 headlines from the past 24 hours (71 items, 8 outlets) | $0.01 | `0x86210d519b1a3f9f6f06c5b0ce9b22311f966f311860bfb7df0acd6ce1118dfc` |
| `telegraph_ask_miner` | GRID_POWER_PRICE_GENERAL, `node_or_zone=TH_SP15_GEN-APND`, `interval_start=2026-12-22T03:00:00Z` | 7067 truvian-grid-price | `lmp_usd_per_mwh: 40.1053` (energy 49.2474, congestion −5.89669, losses −3.2454), CAISO OASIS day-ahead | $0.01 | `0xa717a06cbd66828fa66817576d3279922fc321f8244dbf11a4ed925425c7398d` |
| `telegraph_ask_miner` | THREAT_INTELLIGENCE_INDICATOR, `indicator=185.220.101.4` (a public question key; how other teams answer it) | 6719 osuwon-threat (another team) | `malicious: true`: on 2 or more of IPsum's source blocklists, and a Tor exit | $0.01 | `0x6a814be05cd3dfe52a6fb63fa27828496883e5d39a3c621a7c7187027e5c04c1` |
| `telegraph_ask_miner` | THREAT_INTELLIGENCE_INDICATOR, `indicator=185.220.101.4` (same comparison) | 6790 praman-threat-intel (another team) | `malicious: false`, not flagged in its 4 feeds | $0.01 | `0x641b287fdfb7b579e3ba5cec128c018dac005acf28ac3518fc6d2730ce2527ed` |
| `telegraph_ask_miner` | `/research` (GET), `question=Where did customer spending go after the December 2026 Woolworths cyber attack?` (the question its author suggested in the Telegraph Cascade thread) | 7083 Spillway (another team) | A sourced answer: lost Woolworths sales put at about $180m, a Coles gain estimated, an Inghams EBIT estimate, and its unknowns listed. A POST with a JSON body was refused ("question is required"), not billed | $0.01 | `0x1f0f434f7263e01f88958460ca9fc26d8578e37a41e12ad09c57d82406ae912f` |
| `telegraph_ask_miner` | `/reaction` (GET, the past-closes endpoint declared on 25 Dec), `ticker=WOW`, `date=2026-12-08`, `windows=1,5` | 7052 truvian-asx-price | A$40.68 on 8 Dec, −2.49% from A$41.72 on 7 Dec; −5.99% after 1 trading day, −9.92% after 5 (market-adjusted −2.42%, −5.36%, −6.60%); CNBC and Yahoo Finance agree | $0.01 | `0x987eacaddae0493078c81f1861af8888a07523c5e19e8490c7cfc75022e3fff0` |

Our 7056 answers `false` for this key (a Tor exit, listed by none of its malicious-activity feeds), so the
network splits on it. IPsum is the difference; we have not added it yet.

Later on 25 December, updateMiner (tx `0xa26286bb…`) added IPsum to 7056 as a sixth IPv4 feed, so 7056 now answers `true`
for this key. The same day 7052 declared `/reaction`. It was re-approved 5 of 5 at 06:53 UTC, and the WOW call above was made through it.

## 26 December 2026 (epoch 280)

Eighth UTC date: one ask to each Telegraph Cascade miner, all on new inputs around Coles, Woolworths' main rival during
the incident. The first ask repeats yesterday's contested threat key to show the IPsum update in use.

| Tool | Request | Miner | Result | Cost | Receipt |
|---|---|---|---|---|---|
| `telegraph_ask_miner` | THREAT_INTELLIGENCE_INDICATOR, `indicator=185.220.101.4` (the key the network split on, 25 Dec) | 7056 truvian-threat-intel | `malicious: true`: IPsum lists it on 2 of its source blocklists (updated 26 Dec 03:00 +0100); the other 5 feeds do not; Tor exit reported as a fact | $0.01 | `0xe53ff50ff9306f4e00c71c492ead1e47b68c3519d58a316fa189c1a523bad48d` |
| `telegraph_ask_miner` | `/reaction` (GET), `ticker=COL`, `date=2026-12-08`, `windows=1,5` | 7052 truvian-asx-price | A$22.17 on 8 Dec, +0.36%; +1.77% after 1 trading day, +5.61% after 5 (market-adjusted +0.43%, +2.40%, +8.93%); CNBC and Yahoo Finance agree | $0.01 | `0x218ab376d3b6f8bac4a189150df6396e9144fcd15749ae6cd744262662bd6b44` |
| `telegraph_ask_miner` | REGULATORY_FILING_MONITOR_GENERAL, `entity=Coles Group (ASX:COL) ASX announcements`, `period=2026-12-01 to 2026-12-24` | 6479 truvian-filings | `filing_count: 4`, 1 price-sensitive (1H27 Supermarkets Trading and Guidance Update, 23 Dec 8:32 am Sydney), each with its ASX PDF link | $0.01 | `0xe421cdf89ac0f460ea615dc95ef239e130507b76fa4dcf8f4fe93016d339c6de` |
| `telegraph_ask_miner` | NEWS_SEARCH_GENERAL, `query=Coles shoppers Woolworths outage` | 7064 truvian-news-search | `result_count: 5` of 13 items from 12 outlets in the past 7 days (Coles' A$360m sales estimate, 22-23 Dec) | $0.01 | `0x7cd4cb89e527f381675c7fd5b761dc24273f63a28b352a2a0ccbc4fc3b01594b` |
| `telegraph_ask_miner` | NEWS_HEADLINES_GENERAL, `topic=Boxing Day sales Australia` | 7065 truvian-news-headlines | 10 headlines from the past 24 hours (49 items, 25 outlets) | $0.01 | `0xde09883e55b65f23dd062e95807d807529c8f5d3892c4461eb57ecd974519d0a` |
| `telegraph_ask_miner` | URL_SCAN_VERDICT, `url=https://www.coles.com.au/` | 7068 truvian-url-verdict | `safe: true`, 6 sources checked, none flagged | $0.01 | `0x781fd616685df2d9bd3e3ab9cf0672cadf3d76cba0aa442f90d42a6b8d8e5468` |
| `telegraph_ask_miner` | GRID_POWER_PRICE_GENERAL, `node_or_zone=TH_NP15_GEN-APND`, `interval_start=2026-12-23T18:00:00Z` | 7067 truvian-grid-price | `lmp_usd_per_mwh: 40.81374` (energy 32.96431, congestion 7.70769, losses 0.14175), CAISO OASIS day-ahead | $0.01 | `0x352d23c58d8c3a1974477c679b2841261617b22486ee38bf3af965a96168e5cd` |
| `telegraph_ask_miner` | `/research` (POST, JSON body), `question=How did Coles' sales change during the December 2026 Woolworths cyber attack?` (a retest its author asked for after fixing JSON bodies) | 7083 Spillway (another team) | POST now accepted. The answer gives "1 confirmed, 3 estimated" and labels each figure with who made it (Coles' A$360m estimate, Woolworths' A$180m from its 14 Dec notice), and lists its unknowns | $0.01 | `0xdbd46e66eb85796c72f457621e2596b79ceafd25a706fd2c41c97759350cb554` |

### 26 December 2026, 23:37 UTC (epoch 285): Cascade audit asks

Edge cases for the Cascade audit ([docs/cascade/AUDIT.md](../../docs/cascade/AUDIT.md)). Five were paid. Three were refused by the miner and not billed: `/price QQZ` (not a listing), 6479 "Australia Post" (unlisted), and 7067 SP15 2027-02-01 (not published yet).

| Tool | Request | Miner | Result | Cost | Receipt |
|---|---|---|---|---|---|
| `telegraph_ask_miner` | `/reaction` (GET), `ticker=MTS`, `date=2026-12-04`, `windows=1,5,20` | 7052 truvian-asx-price | Metcash −1.22% on the day, −10.40% after 1 session, −11.93% after 5 (market-adjusted −9.22%); 20-session window "not yet available" | $0.01 | `0x36bd01d4423890ca03653914a8e64022bd6efb5c2af29718664ef4ac3408996a` |
| `telegraph_ask_miner` | REGULATORY_FILING_MONITOR_GENERAL, `entity=Praemium Limited (ASX:PPS)`, `period=2026-12-15 to 2026-12-26` | 6479 truvian-filings | 1 filing: "Important update regarding security incident for Powerwrap", 24 Dec, not price-sensitive | $0.01 | `0xd924fd4e93dce3bd8552012111437b1ab71483e1ea599400485c7d0073cb5070` |
| `telegraph_ask_miner` | THREAT_INTELLIGENCE_INDICATOR, `indicator=CVE-2024-3400` | 7056 truvian-threat-intel | `malicious: true`, in CISA KEV since 2024-04-12, known ransomware use | $0.01 | `0x81429475f7375c23122c196f2fcfce8dbf15d16bb1f0f9753b18b127829fe6fd` |
| `telegraph_ask_miner` | URL_SCAN_VERDICT, `url=http://malware.wicar.org/data/eicar.com` | 7068 truvian-url-verdict | `safe: false`, Quad9 and Cloudflare protective DNS block it | $0.01 | `0xeab78ca88ce0390e3bc8bd632e044a3e26947fd227c74133d2835c113b0774bf` |
| `telegraph_ask_miner` | NEWS_SEARCH_GENERAL, `query=Praemium cyber incident` | 7064 truvian-news-search | 8 items from 8 outlets in 7 days | $0.01 | `0x9eba2b54580b7e9e84316a56d94889934cd9ac24ecd0ed2fa06c56229aa2b464` |

## 27 December 2026 (epoch 290)

Five paid asks at 16:37-16:38 UTC with new inputs: the four miners whose validation was inconclusive (no graded question reached them) and 7067. All came back complete, with every field `ok`.

| Tool | Request | Miner | Result | Cost | Receipt |
|---|---|---|---|---|---|
| `telegraph_ask_miner` | IP_GEOLOCATION_GENERAL, `ip=8.8.8.8` | 7020 truvian-ipgeo | Mountain View, US, Google LLC AS15169; 4 of 6 services agree within 100 km | $0.01 | `0x1ec18d9532daa32aaa5b4e8703c6233eee37c93dc3a9f9bc86c1de98f969ea50` |
| `telegraph_ask_miner` | VALIDATOR_PERFORMANCE_VERIFY_GENERAL, `validator_index=500000` | 7021 truvian-validator | `effective_balance: 0`, status withdrawal_done, exit epoch 428813 (beacon-node API) | $0.01 | `0x7fab9039d9b25675a35c49d0867b55fb79114a6282b3c537ba83d34627c95fd3` |
| `telegraph_ask_miner` | GAS_PRICE_GENERAL, `chain=ethereum` | 7027 truvian-gas-price | `gas_price_gwei: 0.049464`, median eth_gasPrice of 7 public RPCs (6 identical) | $0.01 | `0x168d903ee5d846c1fa06c69645dba9760715f5fe0481c1b3d39e261aa02e4954` |
| `telegraph_ask_miner` | FINANCIAL_DATA_GENERAL, `asset=BTC` | 7029 truvian-financial-data | `market_cap_usd: 1003087636180`, median of CoinGecko, CoinPaprika, CoinLore | $0.01 | `0xce5ca52205943014b43c9abb75b07f6890e4bc810e1e25265c17d13350c2acd4` |
| `telegraph_ask_miner` | GRID_POWER_PRICE_GENERAL, `node_or_zone=TH_SP15_GEN-APND`, `interval_start=2026-12-26T20:00:00Z` | 7067 truvian-grid-price | `lmp_usd_per_mwh: 0.29955` (energy 23.23858, congestion −21.8352, losses −1.10383), CAISO OASIS day-ahead | $0.01 | `0x2522c32a0b326a48b88dcd9706456ef239ae9b6c5ada554fdd452b54739010c7` |

### 27 December 2026, 17:00 UTC (epoch 290): first asks to the new Cascade endpoints

The first direct endpoint calls through Telegraph after the 27 Dec updateMiner transactions (7068 `0x0cba0776…`, 7052 `0x76c51fd7…`). Before these, the three capabilities answered only at direct URLs.

| Tool | Request | Miner | Result | Cost | Receipt |
|---|---|---|---|---|---|
| `telegraph_ask_miner` | `/deps/lookup` (GET), `domain=coles.com.au` | 7068 truvian-url-verdict | Coles uses Imperva (Incapsula) on strong evidence (CNAME, header, cookies); 12 more providers on medium evidence only; homepage HTML not observable (timeout), stated as not a finding of no dependency | $0.01 | `0x8b9350c778eca02e2b121095a32ddad7640f12236043f3f485d8d414f2bb86e7` |
| `telegraph_ask_miner` | `/io/scenarios` (GET), `industry=3901`, `loss_aud_m=180` | 7052 truvian-asx-price | Retail trade: best A$26.59m, baseline A$310.19m, worst A$1,861.16m total output effect; Type I multiplier 1.685 (Truvian derivation from ABS 2023-24 tables) | $0.01 | `0xa46a11f2f117387946c53a1187545b566cfb819143f3ffa7753c4028613819a3` |
| `telegraph_ask_miner` | `/soci/classify` (GET), `sector=supermarket`, `entity_type=company`, `annual_turnover_aud=50000000`, `incident_type=ransomware_payment` | 7052 truvian-asx-price | Ransomware payment report applies (72 h, Cyber Security Act s 27(1)); may be a critical food and grocery asset (SOCI s 12K), so the register and CIRMP may apply | $0.01 | `0x34dbbbc8dc96f65d3a90bd22f76a5ad66b3931f9c4281076a5199e88b4029059` |


## 28 December 2026 (epoch 297)

Five paid asks at 21:42 UTC, all to the Cascade endpoints declared on 27 Dec, after both miners passed revalidation (7068 and 7052 `approved`). All came back complete.

| Tool | Request | Miner | Result | Cost | Receipt |
|---|---|---|---|---|---|
| `telegraph_ask_miner` | `/deps/vendor` (GET), `vendor=cloudflare` | 7068 truvian-url-verdict | 51 of 94 watched domains use Cloudflare on strong evidence, 3 medium only; 31 not observable, 24 of them with no other signal, so a dependency is not ruled out | $0.01 | `0x481404dcc10c7bdacc98b4641395efdf5385d1fe460043c5cbee9ba5fa89b52a` |
| `telegraph_ask_miner` | `/deps/shared` (GET), `domains=woolworths.com.au,coles.com.au` | 7068 truvian-url-verdict | 9 shared vendors, all medium evidence (Akamai DNS, Microsoft 365, OneTrust, SAP SuccessFactors and 5 more); none strong; both homepages not observable (403, timeout); shared TLS issuer listed as observation only | $0.01 | `0x3ae0eb12e23bdf288d992df5a1dfddc6c9e2dee28eff4f418f1243897fdd8611` |
| `telegraph_ask_miner` | `/soci/sectors` (GET), `sector=energy` | 7052 truvian-asx-price | SOCI s 8D(e) energy sector, 4 asset classes (electricity, gas, energy market operator, liquid fuel) with statutory tests and rule thresholds | $0.01 | `0x553f313b426d3871fe0a46fc8b1906f5a1c9e131e8b63e1ced19a2f0000d354d` |
| `telegraph_ask_miner` | `/io/industry` (GET), `q=telecommunications` | 7052 truvian-asx-price | IOIG 5801 Telecommunication services: A$61,701m output, 51.6k FTE, Type I output multiplier 2.084 (Truvian derivation from ABS 2023-24 tables) | $0.01 | `0x60477e92646eee56b7265285c11c896cf463189c6e230d1672d98f6362a5b7c7` |
| `telegraph_ask_miner` | STOCK_PRICE_ASX_EQUITY, Telstra (TLS) | 7052 truvian-asx-price | `price_aud: 5.3`, median of ASX, CNBC, Yahoo Finance, TradingView (all 5.30), market in pre-open | $0.01 | `0xdbbb3d57a623dc161009375dc3662ddfe73f40725ad3ecb0334116dc3bf5edda` |

## 28 December 2026 (epoch 298)

Four paid asks at 22:35 UTC to the endpoints 7052 declared that evening (updateMiner `0x5642a61f…09d6`, then `0xf77219a1…9dae` making `/io/situation` a POST), after the node indexed YAML `…-8103e8403bf3.yaml`. All came back complete. An ask a few minutes earlier, before the node had indexed the update, was refused with "endpoint not declared" and not billed.

| Tool | Request | Miner | Result | Cost | Receipt |
|---|---|---|---|---|---|
| `telegraph_ask_miner` | `/io/situation` (POST), a person's own words: selling apples at a market in Tasmania, shipping with FedEx | 7052 truvian-asx-price | Read as Other agriculture ("apples", ANZSIC 134 Apple and Pear Growing) using Postal and courier ("fedex"), in Tasmania; 83.54 cents of other industries' output per dollar across 8 orders; 6.8 cents imported directly; asks "Do you grow what you sell, or buy it in to sell?" instead of guessing | $0.01 | `0xad7e0488ed89bc1b23f3bdbb0e3019bec370c181a6aca5f7a8a957414183a2c9` |
| `telegraph_ask_miner` | `/io/chain` (GET), `industry=road transport` | 7052 truvian-asx-price | IOIG 4601: A$0.799 of upstream output per A$1 across 7 orders (55.9%, 24%, 20.1% from order 3 on), 13.02 cents imported; 4 of the top 10 dependencies mostly indirect; downstream, Textile manufacturing relies on it most (20.26 cents per dollar) | $0.01 | `0x531b234163758635e9555463b1ce129afc1cf8b25ee8e7fc5060456ff235368e` |
| `telegraph_ask_miner` | `/io/paths` (GET), `from=telecommunications&to=retail&loss_aud_m=10` | 7052 truvian-asx-price | 2.5 cents of telecommunications per A$1 of retail, 40.6% indirect; by chain length 59.4%, 24.5%, 9.2%, 3.8%; 8 strongest chains listed (71.3% of the link); A$10m of lost retail sales cuts telecommunications output by about A$0.25m | $0.01 | `0x3d0cba9b0e7cbf4cef1ef0bf4a559a0a773d912142d882b5b68c17600635fd51` |
| `telegraph_ask_miner` | `/io/spillover` (GET), `industry=postal` | 7052 truvian-asx-price | Baseline: other providers' work +30% against 10% spare capacity, 1 day of backlog, about 10 days to clear; work not moved A$30.65m, A$61.44m upstream; best +8.9% within capacity; worst +60%, 7.7 days of backlog; assumptions labelled illustrative | $0.01 | `0xcbb6184fcc628c19d26f98cb6e72f14c06e61cc7ef018bee954c6912e06533c3` |


## 29 December 2026 (epoch 303)

Five paid asks to 7052's `/io` endpoints at 15:04 and 15:25 UTC, all complete, $0.01 each. 7052 had passed revalidation with YAML `…-8103e8403bf3.yaml` (5 of 5, 28 Dec 22:33 UTC). The first ask, on an unseen description, misread what the person buys. That was fixed in the reader the same afternoon (commits `0ecd021`, `082bc7f`, `4eaaf41`; the set 3 evaluation went from 0/15 to 8/15 on first sight), deployed, and the fifth ask checked the fix in production.

| Tool | Request | Miner | Result | Cost | Receipt |
|---|---|---|---|---|---|
| `telegraph_ask_miner` | `/io/situation` (POST), a small plumbing business in Brisbane buying pipes and fittings from a hardware wholesaler | 7052 truvian-asx-price | Work read as Construction services ("plumbing"), in Queensland. **Fault:** the pipes and fittings were read as things the plumber sells (tobacco pipes, electrical fittings). It asked which kind of business deals in "pipes" rather than settling on it | $0.01 | `0xa0d93ef10db272f6f8eb14e64b08cb5fab603ac1cc8bd63cacd9c8b22e14c832` |
| `telegraph_ask_miner` | `/io/spillover` (GET), `industry=Rail transport`, `share=0.4`, `days=3` | 7052 truvian-asx-price | Baseline (caller's share and days, default recapture 0.7 and spare 0.1): other providers +46.7% work, 1.1 days of backlog, about 11 days to clear; work not moved A$20.21m, A$36.66m upstream; Coal mining relies on rail most (1.81 cents per dollar); best and worst cases on the default assumptions | $0.01 | `0x768a6f2d94edc23a62fd340ea297527034ce4f7824dce34caf393f3a5c6e5d33` |
| `telegraph_ask_miner` | `/io/paths` (GET), electricity transmission and distribution to dairy product manufacturing, `loss_aud_m=50` | 7052 truvian-asx-price | 2.07 cents per A$1 of dairy output, 82% of it through other industries (mostly via dairy cattle farming); orders to 9 before the 0.5% stopping rule; A$50m of lost dairy sales cuts electricity network output by about A$1.03m | $0.01 | `0x57ec78978c732a2eef0e7ae537babdd34bc96b96784fcfe5592f87969dec9fcc` |
| `telegraph_ask_miner` | `/io/chain` (GET), `industry=Wine, spirits and tobacco` | 7052 truvian-asx-price | IOIG 1205: A$1.144 of upstream output per A$1 across 7 orders; Other agriculture the largest dependence (29.5 cents); 4 of the top 10 mostly indirect; downstream, Food and beverage services relies on it most; 36.2% of output exported | $0.01 | `0x602bed9580f612e45baa8e1c2537b946e9a8146517937c7a4b9061773fc4f94e` |
| `telegraph_ask_miner` | `/io/situation` (POST), after the fix: a plumber in Townsville buying copper pipe and fittings from a plumbing supply store | 7052 truvian-asx-price | Work read as Construction services ("plumber", ANZSIC 3231 Plumbing Services), in Queensland. Pipe and fittings now read as bought in (Polymer product manufacturing; Other fabricated metal product manufacturing), with no question needed. Two faults remained: "copper" was read on its own as Non-ferrous metal ore mining, and "plumbing" in the supplier's name was listed as an input. The second is fixed in `4eaaf41` | $0.01 | `0x515329c53c5d5bff8bfc953c93fcc2294ae4d0c90fc680271d80345e9f53a119` |

## 1 January 2027 (epoch 330)

Asks to the eight wallet-safety miners registered this evening (the intents opened on 1 Jan), and the two registrations whose asks on 31 Dec were refused with 503.

| Tool | Request | Miner | Result | Cost | Receipt |
|---|---|---|---|---|---|
| `telegraph_ask_miner` | `STABLECOIN_PEG_VERIFY_GENERAL`, `stablecoin=USDC` | 7997 truvian-stablecoin-peg | USDC 0.9997955 USD, -2 bps, on_peg: median of 6 US-dollar markets | $0.01 | `0x6ec660478b313abf42b7e0273658183036ea4ba0ba65c94aee419e631ab2c084` |
| `telegraph_ask_miner` | `TOKEN_SECURITY_VERIFY_GENERAL`, USDC `0x8335…2913` on base | 7998 truvian-token-security | LOW: not a honeypot, not mintable, not freezable; upgradeable proxy noted (GoPlus and the chain) | $0.01 | `0x4cd5191ab149a2d252012b42ecd43172691897815cf5baeee52ffc05c77d2c21` |
| `telegraph_ask_miner` | `BLOCKCHAIN_ADDRESS_RISK_GENERAL`, Tornado Cash router `0x8589…DA16` on ethereum | 7999 truvian-address-risk | CRITICAL (0.9): named in a US Treasury OFAC sanctions action | $0.01 | `0x14ff56fb98514f1993c38e18fccb29362c94b144c8b3e4398b9c94a6536b2cf3` |
| `telegraph_ask_miner` | `ADDRESS_POISONING_DETECTION_GENERAL`, a look-alike of `0xd8dA…6045` | 8000 truvian-address-poisoning | poisoned: shares the first 4 and last 7 hex characters but is a different address | $0.01 | `0xe3af4469ed8611ba4a3adbd57d2a8b2302f4a4f377ffe5333a2062db88b4acfa` |
| `telegraph_ask_miner` | `PAYMENT_DESTINATION_VERIFY_GENERAL`, `0xd8dA…6045` for vitalik.eth, USDC on base | 8001 truvian-payment-destination | verified: vitalik.eth resolves to it in ENS; an account on Base with no GoPlus flag | $0.01 | `0xe6d37efbff755da97f2d61126f8f7bca3d53418cc2fe1be47f08f551a5e868c0` |
| `telegraph_ask_miner` | `TRANSACTION_SIMULATION_GENERAL`, a 1 USDC transfer on base | 8002 truvian-tx-simulation | success: 1000000 base units of USDC leave the sender; gas 45223 | $0.01 | `0x7b2927a811ec960c661066136608fd2ccf4cb26ff371fec2b48772a2e4532282` |
| `telegraph_ask_miner` | `TRANSACTION_SIGNING_RISK_GENERAL`, an unlimited USDC approval from app.uniswap.org | 8003 truvian-signing-risk | caution, HIGH: unlimited approval; the site is not on GoPlus's phishing list | $0.01 | `0xfe3384f2919972d90a0bd0fa9d66869ba5916dde2031aab61d975e8c03271dfe` |
| `telegraph_ask_miner` | `SOURCE_OF_FUNDS_TRACE_GENERAL`, `0x1Db3…6EE6` on ethereum | 8004 truvian-funds-trace | 3 hops back to an unlabelled wallet (confirmed false), each hop's transaction listed | $0.01 | `0x2eaea92679b442a323df393aba90d432ac7950ad32fa9f0df73af86501498e81` |
| `telegraph_ask_miner` | `VULNERABILITY_TRIAGE_GENERAL`, `cve_id=CVE-2023-34362` | 6477 truvian-cve-truth | CVSS 9.8 CRITICAL (NVD), in CISA KEV, EPSS 99.9%: urgent | $0.01 | `0xd5bd3afbbd38c7c82312829a822334ceda14e2bb12d493af9d7c374fcfafbd78` |
| `telegraph_ask_miner` | `FX_NOW_EUR`, `currency=EUR` | 7014 truvian-fx-eur | 0.947078 EUR per USD, median of 6 live sources | $0.01 | `0xc201ad4b205cf0f83328d5d79d0cdabd42d57b56b28b70cb1724a67e6aee55a7` |
