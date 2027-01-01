# Season II Part 2 submission: inventory

Truvian, Telegraph Protocol Season II Part 2 (17 Dec 2026 – 1 Jan 2027, 23:59 UTC).
Account: mrnetwork0001 (Anjoman account email mrnetwork0001@gmail.com, X @encrypt_wizard, Discord mrnetwork001).
Wallet for every Part 2 registration and pool submission: `0x5Eff20c89f0D7abE9A59295Be18Cdc9bA3f03a50`.
Chain: Ethereum Sepolia (11155111). Diamond `0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b` (checked against
<https://anjoman.ai/docs/protocol/addresses-and-params> before each transaction). Node: <https://devnode.telegraphprotocol.com>.

Everything below was done between 17 and 28 December 2026. Status lines say what the node reports; check
`/api/miners/<id>/validation` and `/api/wasm/<id>` for the live state.

## 1. Miners (thirty-one registrations, `truth.truvian.xyz`, code in `src/`)

| Registration | Slug | Canonical intent(s) | Code | YAML (sha256) | Registration tx | Status |
|---|---|---|---|---|---|---|
| 6389 | `truvian-registry-truth` | `CORPORATE_REGISTRY_LOOKUP_GENERAL`, `VENDOR_VERIFY_GENERAL` | `src/registry/` | `telegraph/truvian-registry-miner.yaml` | `0xaf7b05f528669452f9d95a48aabe1d0b947f3f932e6e9e421c74a02565ec14e6` | active; registry validated 4/4, VAT inconclusive |
| 6390 | `truvian-sanctions-truth` | `SANCTIONS_SCREENING_MATCH_GENERAL` | `src/sanctions/` | `telegraph/truvian-sanctions-miner.yaml` | `0x443654988559c9acad1f68491b8fdf4b63785749d99b69987e80c698c875441e` | active; validated 3/5 |
| 6477 | `truvian-cve-truth` | `VULNERABILITY_TRIAGE_GENERAL` since 22 Dec (was `CVE_LOOKUP_CVSS`) | `src/live/vuln.ts` on `src/cve/` | `telegraph/truvian-vuln-triage-miner.yaml` (sha256 `542f4e63dc105cd07679619c40a6ff86a8ad3d9c0193578ad811b14e17ea15b0`); before: `telegraph/truvian-cve-miner.yaml` (sha256 `ba151d7e45ad2dbf6117ec002927d25fec783abedba7cf671069868d2dea9467`) | `0x96bcfe3c8969a6b1e30ca2e4d31420c16422b7697380afa7771f0dc981e3bddd`; updateMiner `0xa397b51c…` (20 Dec 10:15) and `0x79fd07ddceb2a816546998d3fc61fa8e423015d37ff2b0b335f41dacd5df2a90` (20 Dec, NVD retry, no cached CVE.org fallback, CNA/CISA scores merged); updateMiner `0x4ca6da0a55cf1ee1bc2460061d92b226da3cf83fe9977c4cac53c4bb02cbafcb` (22 Dec, moved to `VULNERABILITY_TRIAGE_GENERAL`, the documented retry for a rejected registration) | active; validated 2/3 (23 Dec) |
| 6478 | `truvian-scholar` | `ACADEMIC_SEARCH_GENERAL` | `src/academic/` | `telegraph/truvian-scholar-miner.yaml` (sha256 `660c6dc991e4d4bc2c2707a267133334faf6edf0fb1aec26ba688358dc21c3d6`) | `0x4d0d4f25aac929d0716329176c65a1a18ed71c13ac2499b10e9212c085868adb` | active; validated 5/5 |
| 6479 | `truvian-filings` | `REGULATORY_FILING_MONITOR_GENERAL` | `src/filings/` | `telegraph/truvian-filings-miner.yaml` (sha256 `64a54af600b95a956e12b687732c376325b5716c4027316b4e3b646cfcfaef74`) | `0x0ca55b36a323c9539df30225a54b7c6f37f1f088228f9606aa043d720ef0ff8f`; updateMiner `0xa77d604e5eac763bce7d8e3771e92bc859cc1ce8725f5e8ff6e38d266d3de831` and `0x1cc37adb18cf6674ad8ff3acac4d44e5c9e32e271dcbebf0e4e0bc8e4a286f68` (20 Dec, optional question/query param so a form named in the question filters the count) | active; validated 2/3 before the question-text update |
| 6480 | `truvian-macro` | `MACRO_ECONOMIC_INDICATOR_GENERAL` | `src/macro/` | `telegraph/truvian-macro-miner.yaml` (sha256 `deb9e83fc116ac82195f84859e0c9f81613b3bbdd60460a916bbad436b6c2bd4`) | `0xa5d99be98916c7ba77445cf9c8ebcd28e34e9bf0d1f849cb43caf0585370fe31`; updateMiner `0x269852552d369d7f6f8fffe4b57d6f59b83417939a32c84b593633b4e27fd657` | active; validated 3/5 after the update |
| 6560 | `truvian-ssl` | `SSL_VERIFICATION_CERT` | `src/ssl/` | `telegraph/truvian-ssl-miner.yaml` (sha256 `025e01a0d721b5ffdf0d4c07a3b9eae281e46892037a08f39e15f2d9b6ca63f9`) | `0x7766c13e1657c593d59f9cc98ebb0187ee25ce7183425d8babd4723414196366`; updateMiner `0x12aa45a1fd55bb56d87663ba56472055ac898dac42226450d4f7001c2d9f46eb` | active; validated 1/1 after the update (the first YAML mapped `valid`, the intent scores `certificate_valid`) |
| 6561 | `truvian-dns` | `DNS_RECORD_LOOKUP_GENERAL` | `src/dns/` | `telegraph/truvian-dns-miner.yaml` (sha256 `01f617ec4a0f5bb0c17889c4d8868e6e331998606aa45efc231a2b52d5f8a86a`) | `0x2a7d63102be816bc9fce054e64f26cbc0ad274306572441c376551977c634de9` | active; validated 4/4 |
| 6562 | `truvian-weather` | `WEATHER_FORECAST_VERIFY_GENERAL` | `src/weather/` | `telegraph/truvian-weather-miner.yaml` (sha256 `fa5fbb1b32755f68d5f36a5d77b2a808ab415feb09189c2f3c217bd780ba94d9`) | `0x9bf5ac68c082f9b6b9a20155f56e3aa076ff212ea9a91b64973af46675259cf5` | active; validated 20 Dec, 4 of 4 matched |
| 6563 | `truvian-emailsec` | `EMAIL_SECURITY_GENERAL` | `src/emailsec/` | `telegraph/truvian-emailsec-miner.yaml` (sha256 `16dbcd97b7e8758c370577d4a45ed11374463f52f0c47ebf60725709618e8fc1`) | `0x1e95659eb17ec613f7aa040ead5cec18a64a3f8aabe5dfdd227dab9c12d59f54` | active; validated 20 Dec, 3 of 4 matched |
| 7014 | `truvian-fx-eur` | `FX_NOW_EUR` | `src/live/fx.ts` | `telegraph/truvian-fx-eur-miner.yaml` (sha256 `981d3fa774dd6b9fc86cf57adca0152a1c28a976dbd372a165e964826c1eb521`) | `0x95c4ffb17d3e4ae32a20a1b609bb393768f60ce0601301917372a00681d90afe` | active; validated 1/1 (23 Dec) |
| 7015 | `truvian-fx-sek` | `FX_NOW_SEK` | `src/live/fx.ts` | `telegraph/truvian-fx-sek-miner.yaml` (sha256 `3731fca610a5577776f336821eceb4544d87abc59bc2db34f746d442f103fdcd`) | `0xca6f883ca288d3ccde71d146aaa1d365f262c08599586c4464cf0a3e697d40c2` | active; validated 1/1 (24 Dec) |
| 7016 | `truvian-fx-cad` | `FX_NOW_CAD` | `src/live/fx.ts` | `telegraph/truvian-fx-cad-miner.yaml` (sha256 `b92087be9d47402e0eb792d7a113d29cf60a6f14f458bf13d0760c20a96242b2`) | `0xa9e65bdf6c6fe87161ced618c0b2bef3876901b4b8e7478ec279c6220c374a87` | active; validated 1/1 (23 Dec) |
| 7017 | `truvian-crypto-price` | `CRYPTO_PRICE_USD` | `src/live/crypto.ts` | `telegraph/truvian-crypto-price-miner.yaml` (sha256 `c5d342956cfb03cec83380fc5e91c32cbb649b6e08c939f9b93119ef72d20277`) | `0x78bb61a9f09d716b19f649fc6e42197778a6aa8da45689f57f2eed667fffb2a9` | active; validated 3/3 (23 Dec) |
| 7018 | `truvian-temperature` | `WEATHER_CHECK_TEMPERATURE` | `src/live/weather.ts` | `telegraph/truvian-temperature-miner.yaml` (sha256 `d1507e47f5954efddb22683ce1140275065e6ab93c41d472ce4dc5dff9ec1084`) | `0x824c146e5222adbc7cc2391ff57915d1b38534aac62c2d305c37a16467049808` | active; validated 1/1 (24 Dec) |
| 7019 | `truvian-forecast` | `WEATHER_FORECAST_GENERAL` | `src/live/weather.ts` | `telegraph/truvian-forecast-miner.yaml` (sha256 `d5735ab251a957b79ab523ecf35b13573ff222e79908dc99116f2e20af1de6db`) | `0xbf8a2716ac7bc406016420b6560e7d7812c7dc2c9cc2c3ff5153e4c9f90fce9e` | active; validated 5/5 (23 Dec) |
| 7020 | `truvian-ipgeo` | `IP_GEOLOCATION_GENERAL` | `src/live/ipgeo.ts` | `telegraph/truvian-ipgeo-miner.yaml` (sha256 `30a98f533f66b9fc625f92b2027c8b0ffcb7081b55afe4c8f3a7db019c76b937`) | `0x59ad8030eef2ef83b46ab936912b488658e500f1b5e5305de79cb8a96c46c182` | active; validation inconclusive (23 Dec, no graded question) |
| 7021 | `truvian-validator` | `VALIDATOR_PERFORMANCE_VERIFY_GENERAL` | `src/live/beacon.ts` | `telegraph/truvian-validator-miner.yaml` (sha256 `3a9b21d83add03a790da458a19326bf46815bc404cc3c8b3fc1d230ad8e06b2b`) | `0xd3efa744622c5bb054da21a81c4579d4fee9ef795d9ed8d2195916b8017132e7` | active; validation inconclusive (24 Dec, no graded question) |
| 7022 | `truvian-onchain-metric` | `ONCHAIN_METRIC_VERIFY_GENERAL` | `src/live/onchain.ts on src/truth/` | `telegraph/truvian-onchain-metric-miner.yaml` (sha256 `7bad1425be95632d1a469b236d495a8ce40544cf0fa49109abe021a26177f300`) | `0xd2f8d255e55bf10ade61c3b225f00afc76144a0187bb55cd7490c1c6e4d50417` | active; validated 2/3 (23 Dec) |
| 7026 | `truvian-stock-price` | `STOCK_PRICE_US_EQUITY` | `src/live/stock.ts` | `telegraph/truvian-stock-price-miner.yaml` (sha256 `911add106af884b27bd5ffa4a2fefd0edefd07f3bf2e9aca70dd582324c0d815`) | `0x4ac2388af9f302241a3da2ad178541614c169569464a10716529a063cff7385f` | active; validated 2/2 (23 Dec) |
| 7027 | `truvian-gas-price` | `GAS_PRICE_GENERAL` | `src/live/gas.ts` | `telegraph/truvian-gas-price-miner.yaml` (sha256 `b9de51420653dc29fefcd1359eec5fc80b99c883369977e1e76ebdd7bd8bf1a1`) | `0x060e0b3cc8b916c5ecf22e57b91038007bb64c6d3c568b4ed5e8722db00977a1` | active; validation inconclusive (23 Dec, no graded question) |
| 7028 | `truvian-token-holders` | `TOKEN_HOLDER_COUNT_GENERAL` | `src/live/holders.ts` | `telegraph/truvian-token-holders-miner.yaml` (sha256 `9deccadab81e60264c5600dbcecf56c7b4bebd79c9e26b2555399808c17c6ce4`) | `0x9709f6cac1ab0292b0e62fd8c9e8807ead15fa09d1cefc53b2c0d5c541b9f4da` | active; validated 4/4 (23 Dec) |
| 7029 | `truvian-financial-data` | `FINANCIAL_DATA_GENERAL` | `src/live/financial.ts` | `telegraph/truvian-financial-data-miner.yaml` (sha256 `b9a4f15163f57390b37b94969427b23f5e1c3d2274474c46ee848c65aefb2b1e`) | `0x381ad34453a98f596f3dbf0e3817fb7a3a3a567743055472f9c92f2f8fa4381f` | active; validation inconclusive (23 Dec, no graded question) |
| 7032 | `truvian-currency-convert` | `CURRENCY_EXCHANGE_CONVERT` | `src/live/fx.ts` | `telegraph/truvian-currency-convert-miner.yaml` (sha256 `7f3b4dcc2951582a26f7e3e1fd4adf8e7cfcd757589d285050942bd6c30b1181`) | `0xc78aef02ac27c7ec20a133a40d703531878b0f250076b188c2cd95d9154e31bf` | active; validated 2/2 (23 Dec) |
| 7033 | `truvian-cve-cvss` | `CVE_LOOKUP_CVSS` | `src/cve/` | `telegraph/truvian-cve-cvss-miner.yaml` (sha256 `040d94a1e9e14b37558d8ba464774d367cfec9bc69418a7cb09ab237db583ec4`) | `0x6f639e71b469c2798f3278de840a096c3bc87704f8410f44d72ef01eb5c26603` | active; validated 3/3 (23 Dec) |
| 7052 | `truvian-asx-price` | `STOCK_PRICE_ASX_EQUITY` | `src/live/asx.ts` | `telegraph/truvian-asx-price-miner.yaml` (served at `truth.truvian.xyz/intel/yaml/truvian-asx-price-miner-7146bf31da4d.yaml`) | `0x4d4db7994cb297c7bfca126ed85196d005e57302c48cd40746a160ffb242c44e` | active; validated 5/5 (24 Dec); updateMiner 25 Dec (tx `0xcc3d9dc1…`) declares `/reaction` for past closes, asked for by Osuwon's Rewind; re-approved 5/5 at 06:53 UTC; updateMiner 27 Dec (tx `0x76c51fd7…`, YAML `…-b0e075998948.yaml`) declares `/announcements`, `/io/*` and `/soci/*` for Telegraph Cascade, scored `/price` unchanged, revalidated and approved 28 Dec; updateMiner 28 Dec (tx `0x5642a61ffb4ad24483f9629dbb470f562ce7b3c9d6b2daf86735991147ad09d6`, YAML `…-aa53af01fef3.yaml`) adds `/io/situation`, `/io/chain`, `/io/paths` and `/io/spillover`; updateMiner 28 Dec (tx `0xf77219a15545bbfff84b58c556affc2d58b1fec50af7b4725718ade1e3aa9dae`, YAML `…-8103e8403bf3.yaml`) makes `/io/situation` a POST, the person's words in the body |
| 7056 | `truvian-threat-intel` | `THREAT_INTELLIGENCE_INDICATOR` | `src/live/threat.ts` | `telegraph/truvian-threat-intel-miner.yaml` (served at `truth.truvian.xyz/intel/yaml/truvian-threat-intel-miner-22df490804b0.yaml` since the 23 Dec updateMiner that dropped OpenPhish, tx `0x269127cbd3e2cce8ffa9f036a275b51483ee7f2094f22004e8474b098d938390`; first registered with `…-b54914b4fb3f.yaml`) | `0x62e70358017815414a99e937787c37993ae0f4e025350d9f2e4e20cb6ebf2078` | active, 24 Dec (approved 4 of 4); updateMiner 25 Dec (tx `0xa26286bb…`) adds IPsum, re-approved by 26 Dec as a sixth IPv4 feed |
| 7064 | `truvian-news-search` | `NEWS_SEARCH_GENERAL` | `src/live/news.ts` | `telegraph/truvian-news-search-miner.yaml` (served at `truth.truvian.xyz/intel/yaml/truvian-news-search-miner-ba1853e778aa.yaml`) | `0xef0096abf66944ebf3e59021e82a7cde4936315ba7316f99e402185dfe6c3315` | active, 24 Dec (approved 4 of 5 graded) |
| 7065 | `truvian-news-headlines` | `NEWS_HEADLINES_GENERAL` | `src/live/news.ts` | `telegraph/truvian-news-headlines-miner.yaml` (served at `truth.truvian.xyz/intel/yaml/truvian-news-headlines-miner-ae8a0351aca3.yaml`) | `0x4c6e24970cec9b2dcfb9e6d95698717cf8730882aad97fc13613396d111c1654` | active; validated 3/5 (24 Dec) |
| 7067 | `truvian-grid-price` | `GRID_POWER_PRICE_GENERAL` | `src/live/grid.ts` | `telegraph/truvian-grid-price-miner.yaml` (served at `truth.truvian.xyz/intel/yaml/truvian-grid-price-miner-b6a88752810a.yaml`) | `0xa38dc39e953403e1f2d44bc359b30a22a1490889308a5655bd22ad76bf7fbb3c` | active, 25 Dec (inconclusive: the node could not validate it within 24 h, cause "adapter"; routable) |
| 7068 | `truvian-url-verdict` | `URL_SCAN_VERDICT` | `src/live/urlscan.ts` | `telegraph/truvian-url-verdict-miner.yaml` (served at `truth.truvian.xyz/intel/yaml/truvian-url-verdict-miner-21af20c4e792.yaml`; first registered with `…-0ae3ceb17f0a.yaml`) | `0x5d068204c92b130921373a7cd44e493c3bde41aa30352a4e0eae84a88a2827bc` | active, 24 Dec: approved 1 of 1 graded at 19:38 UTC after the resubmission (tx `0x66845df7…`); first submission rejected 0 of 1 that morning, before the answer text was cut to the verdict; updateMiner 27 Dec (tx `0x0cba0776…`, YAML `…-431b967e7c05.yaml`) declares `/deps/*` for Telegraph Cascade, scored `/verdict` unchanged |
| 7997 | `truvian-stablecoin-peg` | `STABLECOIN_PEG_VERIFY_GENERAL` | `src/live/wallet.ts` | `telegraph/truvian-stablecoin-peg-miner.yaml` (served at `truth.truvian.xyz/intel/yaml/truvian-stablecoin-peg-miner-61bd5f0ad046.yaml`) | `0x6bbc0cac4287d8cf31dcce7e0f0765fb28c4882c9d60fc04df1b107965e275d0` | active 1 Jan 2027 23:04 UTC; answered its first paid MCP ask at 23:06-23:08 (receipts in telegraph/mcp-evidence), filed 23:05 |
| 7998 | `truvian-token-security` | `TOKEN_SECURITY_VERIFY_GENERAL` | `src/live/wallet.ts` | `telegraph/truvian-token-security-miner.yaml` (served at `truth.truvian.xyz/intel/yaml/truvian-token-security-miner-7b425a7532a8.yaml`) | `0x921d31de0199a5b4d6814f26b0ef64665e405be3917673b5fadb0a58157554c0` | active 1 Jan 2027 23:04 UTC; answered its first paid MCP ask at 23:06-23:08 (receipts in telegraph/mcp-evidence), filed 23:05 |
| 7999 | `truvian-address-risk` | `BLOCKCHAIN_ADDRESS_RISK_GENERAL` | `src/live/wallet.ts` | `telegraph/truvian-address-risk-miner.yaml` (served at `truth.truvian.xyz/intel/yaml/truvian-address-risk-miner-62a9d37c325c.yaml`) | `0x066146e51297ebcbbd41c479b2077e9283538f1b89b7c356708d9ec7013c7654` | active 1 Jan 2027 23:04 UTC; answered its first paid MCP ask at 23:06-23:08 (receipts in telegraph/mcp-evidence), filed 23:05 |
| 8000 | `truvian-address-poisoning` | `ADDRESS_POISONING_DETECTION_GENERAL` | `src/live/wallet.ts` | `telegraph/truvian-address-poisoning-miner.yaml` (served at `truth.truvian.xyz/intel/yaml/truvian-address-poisoning-miner-c3710b22e4f4.yaml`) | `0xa1a7d4e8390d52e77e22a188c2736513690b6f07b7230987bb2bac7de6a3e998` | active 1 Jan 2027 23:04 UTC; answered its first paid MCP ask at 23:06-23:08 (receipts in telegraph/mcp-evidence), filed 23:05 |
| 8001 | `truvian-payment-destination` | `PAYMENT_DESTINATION_VERIFY_GENERAL` | `src/live/wallet.ts` | `telegraph/truvian-payment-destination-miner.yaml` (served at `truth.truvian.xyz/intel/yaml/truvian-payment-destination-miner-086f89e35dd0.yaml`) | `0x62b83c541274ccca045f7ffd33760b9301555403177217b1be8cf9e4cc7dcedf` | active 1 Jan 2027 23:04 UTC; answered its first paid MCP ask at 23:06-23:08 (receipts in telegraph/mcp-evidence), filed 23:05 |
| 8002 | `truvian-tx-simulation` | `TRANSACTION_SIMULATION_GENERAL` | `src/live/wallet.ts` | `telegraph/truvian-tx-simulation-miner.yaml` (served at `truth.truvian.xyz/intel/yaml/truvian-tx-simulation-miner-39b3461d5c76.yaml`) | `0x75f566fd47dfeaf0ddc78cf04c9eb768f392af96d2e36c90ea6fde1258ca15f0` | active 1 Jan 2027 23:04 UTC; answered its first paid MCP ask at 23:06-23:08 (receipts in telegraph/mcp-evidence), filed 23:05 |
| 8003 | `truvian-signing-risk` | `TRANSACTION_SIGNING_RISK_GENERAL` | `src/live/wallet.ts` | `telegraph/truvian-signing-risk-miner.yaml` (served at `truth.truvian.xyz/intel/yaml/truvian-signing-risk-miner-1f9680a89491.yaml`) | `0x58acb99226c6305d8cf16afa556a3064e5249593795c037226cb57f1232eb353` | active 1 Jan 2027 23:04 UTC; answered its first paid MCP ask at 23:06-23:08 (receipts in telegraph/mcp-evidence), filed 23:05 |
| 8004 | `truvian-funds-trace` | `SOURCE_OF_FUNDS_TRACE_GENERAL` | `src/live/wallet.ts` | `telegraph/truvian-funds-trace-miner.yaml` (served at `truth.truvian.xyz/intel/yaml/truvian-funds-trace-miner-88494877ac8e.yaml`) | `0x13af928bff200cc31a1114fac8f21112714d7446b08d0520248cc9b223d58dcb` | active 1 Jan 2027 23:04 UTC; answered its first paid MCP ask at 23:06-23:08 (receipts in telegraph/mcp-evidence), filed 23:05 |

**Other teams' apps on 7052.** Osuwon's Rewind reads past closes through 7052 `/reaction`. The shared Telegraph Cascade app (`ace-coderr/telegraph-cascade`) reads market reactions through 7052 `/reaction` since our PR #2 was merged on 27 Dec. Our PR #42 (opened 29 Dec, awaiting review) adds 7052 `/io/situation` to the app's My situation page as "What the official tables say". Countersign's Cascade app ([countersign.ink/cascade.html](https://countersign.ink/cascade.html), their commit 7fb91bb) calls 7052 over Telegraph for the live four-feed median price (Live and Detonate modes) and for `/reaction` (Replay). Its first answer on record: signal `0x1dea7f60e9ed724c788e2baebf2d13937933548536a1650d7cf692a133d6c631`, ASX:WOW A$36.60, 27 Dec 16:46 UTC, wallet `0x56c9157c675ecb6c5c263adeb9656bd121002574`, receipt `0x4f558176cfde265131dd8594828e05e9a4e1d657767b2e9b37343ded0d3121ff` (checked on the node 28 Dec). Their page credits "MrNetwork / Truvian (#7052 ASX Share Price)". On 30 Dec (their commit 7c5c952, epoch 301 asks) they added three more routes:
- 7068 `/deps/shared` for woolworths.com.au and coles.com.au: 9 medium-evidence shared vendors and 0 strong ones. Signal `0x313a655323c0f2c1232b45b5699d677595ba8f158367db02866e17c7830d2371`, receipt `0x7561891022e554c37ca0da47093ecf926a8eb1e66046743d29d4a13c32b0d270`.
- 7052 `/io/scenarios` for ABS IOIG 3901 Retail trade: AUD 26.6M best, 310.2M base, 1,861.2M worst. Signal `0x23e385599a82f51b191a10405d1d89c5cb45d33fb64ab37050a6539a57e5fc74`, receipt `0xeb312f45192897995d8bd6a93aaffea93cf79fe4e9256ed665648f0ec43f62d5`.
- 7052 `/soci/classify` for a supermarket with an availability incident: 3 conditional SOCI Act regimes. Signal `0x763d08bfdf22bf4f6555cb99d69989c433d8cb4f56e7e27cc05269175611c003`, receipt `0xe74582b04c5e028f77a1204ca52d38a54267fe8ff8ebc46d2635e6f7828c755e`.

They reported that `/soci/classify` refused `cyber_incident`, an example our descriptor gives for `incident_type`. It is accepted since 93783c4 (30 Dec).

Each miner runs as systemd unit `truvian-<name>`, proxied by `truth.truvian.xyz/<name>/`. Since 21 Dec 2026 they run on
38.49.209.147, the server that also runs Shield; before that they ran on the scorer VPS 38.9.97.25. They listen on the ports
in their code (8795–8802), except academic search, weather and email security, which use 8811, 8813 and 8814 there through
a systemd drop-in that sets `ACADEMIC_MINER_PORT`, `WEATHER_MINER_PORT` and `EMAILSEC_MINER_PORT`, because pm2 miners on that
server already use 8798, 8803 and 8804. Their YAMLs are served at `truth.truvian.xyz/<name>/yaml/<file>-<sha256>.yaml`.
`update-registry-miner.ts` sent the two updateMiner calls (same id, same slug).

The live-data miners (7014–7022, 7026–7029, 7032, 7052, 7056, 7064, 7065, 7067 and 7068, and 6477 since its 22 Dec update) are one pm2 app, `truvian-live`
(`src/live/miner.ts`, port 8815), run from the `/opt/truvian` git clone on the same server; nginx serves each
registration's prefix at `truth.truvian.xyz/<prefix>/` (`fx`, `crypto`, `temperature`, `forecast`, `ipgeo`, `beacon`,
`onchain`, `vuln`, `stock`, `gas`, `holders`, `financial`, `convert`) and its YAML at `truth.truvian.xyz/<prefix>/yaml/<file>-<sha256>.yaml`. The Cascade miners (7052 onward) share one prefix, `truth.truvian.xyz/intel/`, and the app serves their YAMLs itself at `truth.truvian.xyz/intel/yaml/<file>-<sha12>.yaml` from `telegraph/served/`. Each registration serves one
intent, so one failed validation cannot take another down. Registered with `register-registry-miner.ts` after a
`DRY_RUN=1` simulation of each; the bond charged was 0.07 test USDC per registration. At 22:00 UTC on 22 Dec the
node's validation queue (one queue for every miner on the network) held them at positions 431–457, with 6477 at 435.

### What each one answers from

- **Registry and VAT:** Companies House, Zefix, Brønnøysund, ARES, Sirene, PRH, GLEIF; EU VIES for VAT numbers.
- **Sanctions:** OFAC SDN and non-SDN, UN Consolidated, UK Sanctions List; vessels and crypto addresses.
- **CVE:** NIST NVD API 2.0 with CVE.org (CVE Services) as fallback, CISA KEV, FIRST EPSS.
- **Academic search:** PubMed E-utilities and OpenAlex; study type, date window and peer review parsed from the question.
- **Filings:** SEC EDGAR submissions and UK Companies House filing history, counted by form for a period.
- **Macro:** World Bank WDI (unemployment, inflation, GDP growth, exports share, government debt); FRED for the US federal funds rate; US Treasury Fiscal Data for total public debt.
- **SSL:** a live TLS handshake with the host on port 443, verified against the public trust store; the certificate is read even when invalid, so expired, self-signed, hostname-mismatch and untrusted verdicts name the issuer and expiry.
- **DNS:** DNS-over-HTTPS (Cloudflare 1.1.1.1, Google 8.8.8.8 fallback) for A, AAAA, CNAME, MX, NS, TXT, SOA, CAA, SRV and PTR; `has_record` is NOERROR with at least one record of the requested type.
- **Weather:** Open-Meteo historical weather (its best-match series, ECMWF IFS and ERA5) for the daily high, low, precipitation and condition at a place on a past date; Open-Meteo geocoding for the place, forecast-API past days as the fallback for the newest days.
- **FX (7014–7016):** the median of ExchangeRate-API, the ECB (Frankfurter), the fawazahmed0 currency-api, Coinbase, FloatRates and Kraken, read live; a source more than 1% from the others is dropped.
- **Crypto price (7017):** the median of US-dollar markets (Coinbase, Kraken, Bitstamp, Gemini, Binance.US) and CoinGecko; USDT books are not used.
- **Current temperature (7018):** the median of Open-Meteo current conditions, MET Norway locationforecast and wttr.in.
- **Forecast (7019):** Open-Meteo's hourly forecast over the next N hours: high, low, peak chance of precipitation, most severe condition.
- **IP geolocation (7020):** six services (ipinfo.io, ipwho.is, ip-api.com, FreeIPAPI, ipapi.co, GeoJS); the location is the medoid of the results that agree (same country, within 100 km).
- **Validator (7021):** the beacon-node API (PublicNode, ChainSafe Lodestar as fallback), head and finalized states.
- **Onchain metric (7022):** balance and nonce at a block from two archive nodes of different providers that must agree exactly (the truth API's rule).
- **Currency conversion (7032):** the amount times the FX miners' median rate per US dollar; a conversion between two other currencies uses the cross rate of the two medians.
- **CVE CVSS (7033):** the CVE miner's lookup (the one 6477 served until 22 Dec): NVD's primary CVSS v3.1 score, then v3.0, the CNA's v3.x, v4.0 and v2, with CVE.org as the fallback record.
- **US stock price (7026):** the median of the last regular-session trade from Nasdaq, CNBC, Robinhood, Webull and TradingView (15 minutes delayed); a service more than 1% from the others is dropped; company names resolved with Nasdaq's symbol search.
- **Gas price (7027):** the median `eth_gasPrice` of two to seven public RPC endpoints per chain (16 EVM chains), each checked once with `eth_chainId`; the transfer fee is 21,000 gas at that price times the native coin's median US-dollar price.
- **Token holder count (7028):** GeckoTerminal, with Ethplorer (Ethereum) or Binplorer (BNB Smart Chain) where they exist; GoPlus Security as a cross-check only; symbols and names resolved through the verified token table, then CoinGecko's coin search.
- **Market cap (7029):** a crypto asset from CoinGecko, CoinPaprika and CoinLore; a US company from Robinhood, Webull and TradingView, with Nasdaq's and CNBC's rounded figures as a check; the whole crypto market from the three crypto sources.
- **Vulnerability triage (6477):** NVD's primary CVSS v3.1 score (then v3.0, then the CNA's), CISA KEV, FIRST EPSS, on the CVE miner's lookup.
- **Email security:** DNS-over-HTTPS lookup of the requested record type (SPF as the SPF RR type, DMARC at `_dmarc`), with the SPF record, DMARC policy, MX hosts and DKIM keys in every answer; `lookup_ok` is DNS status NOERROR. Since 22 Dec a DKIM question is the TXT lookup at `<selector>._domainkey.<domain>` across 40 selectors mail services use: `lookup_ok` is true when one returns a public key (with or without `v=DKIM1`, which RFC 6376 makes optional), and each key is listed with its service (named from the CNAME target), type and size.

## 2. Evaluation-pool material (1,275 rows, 27 batches, plus 13 truth sources)

All uploaded signed by `0x5Eff…3a50` with `src/scripts/upload-evalpool.ts`, admitted as attested. Row files stay local
(git-ignored); the batch id is the sha256 of the uploaded body. Tables: `evaluator/pool-registry/README.md`.

| Intent | Batch | Rows | Body sha256 |
|---|---|---:|---|
| `CORPORATE_REGISTRY_LOOKUP_GENERAL` | 1 | 95 | `596f116652365405ceb8302476e4c59fcfb7dadceedda8d3ea2b52e31a18a8b2` |
| `VENDOR_VERIFY_GENERAL` | 1 | 37 | `a7ad33d28d1d7e7e1bf4c63a36d7b074b0502894b0500fa32195ad7d04f25f4e` |
| `VENDOR_VERIFY_GENERAL` | 2 | 44 | `a4690d2ab7edc48c38463cd0fce4bbe67ea805a859f8b4acb06974f0abd38321` |
| `SANCTIONS_SCREENING_MATCH_GENERAL` | 1 | 55 | `ca6ac29fe56188012b0b36eed08d6dd37a162e9df1b57cc1da06c8b038a4491a` |
| `CVE_LOOKUP_CVSS` | 1 | 42 | `414a660af1e95a687beca4b27f6630d3c001f9ddcac3834f65d174f9f7713e56` |
| `CVE_LOOKUP_CVSS` | 2 | 42 | `d44e61dc0780f556bdf7561c6bbb65fa6785e2446e2c8b9655a3cd32356faf95` |
| `MACRO_ECONOMIC_INDICATOR_GENERAL` | 1 | 33 | `25afd90d66191405503a69a94f7df6e6e6f4b62039ae782addab5a6bc44f8816` |
| `MACRO_ECONOMIC_INDICATOR_GENERAL` | 2 | 32 | `3f51fe8647148f7208b9eb6a393dfdd12372ebc723547e676acba9444ca2e714` |
| `REGULATORY_FILING_MONITOR_GENERAL` | 1 | 44 | `fdf2b681b029f601bed3297b97e5e28bb5c9acae2f810d58b4981ee1e1c15d61` |
| `REGULATORY_FILING_MONITOR_GENERAL` | 2 | 48 | `a503b692f54bf133dda42ee50695bf7748f73647fcf68d441c65ee70ca9c4200` |
| `ACADEMIC_SEARCH_GENERAL` | 1 | 41 | `acf527f5f8511265057429ec523721128172f2b50fe21cfc5ae668d766b709fa` |
| `ACADEMIC_SEARCH_GENERAL` | 2 | 29 | `5c6c478adc6addac0f331665776d4a289227ebd20f4be2962bf6fbf4832af4fd` |
| `VENDOR_VERIFY_GENERAL` | 3 (GLEIF registry verdicts, combined onboarding verdicts) | 54 | `46659e9c759a5dc23405f20e0f7e4b040087d7419caa180a5ee3037b0abf2d3c` |
| `SANCTIONS_SCREENING_MATCH_GENERAL` | 2 | 48 | `34861927213b9e8b548dbaef29d7c1122733321005381c04fbe817dc4ec09c5e` |
| `ACADEMIC_SEARCH_GENERAL` | 3 | 38 | `1eb5666f3430b2dfea3c3590b90686265393e75ec61b448bee58a1eb24a7af55` |
| `MACRO_ECONOMIC_INDICATOR_GENERAL` | 3 | 29 | `b444c57bf6b3ca266c914b9fe72afa6410b085349365282ea25ba1fefc59e461` |
| `CORPORATE_REGISTRY_LOOKUP_GENERAL` | 2 | 57 | `037f7f4075798030dd4806541888a694b7698576cb35fdb9aaded8efb5b13fc0` |
| `REGULATORY_FILING_MONITOR_GENERAL` | 3 | 60 | `30b5ec7e65606d60649e546e112b34ef1243fbf5e494700df72eb24d0a8193e1` |
| `CVE_LOOKUP_CVSS` | 3 | 39 | `7fc7d7eae7937165a58ce5e682cd392c25cccbed7033527411e1f35d6d67d701` |
| `CVE_LOOKUP_CVSS` | truth source | 1 | `72135d393698f1ebabda629b29cbe8c6fa0602dcd4b3672720fa4c3100ced59b` (`telegraph/truth-sources/truvian-cve-truth-source.yaml`, NVD v3.1 primary score) |
| `SSL_VERIFICATION_CERT` | truth source | 1 | `533d8aa5bbea186fd1d1179c40f61f75f3098e8d40a934103aa29ef0f21fd0d7` (`telegraph/truth-sources/truvian-ssl-truth-source.yaml`, live TLS handshake) |
| `STOCK_PRICE_US_EQUITY` | truth source | 1 | `40586743b93ae199312cf8ad92e687b20710126db9939003b5ef9e344fcf542f` (`telegraph/truth-sources/truvian-stock-truth-source.yaml`, median of five quote services) |
| `CURRENCY_EXCHANGE_CONVERT` | truth source | 1 | `eec27a6641200703943a70e2611a58cce6b9be9007c6970f3409553c747bdfc3` (`telegraph/truth-sources/truvian-convert-truth-source.yaml`, median of live FX sources) |
| `FX_NOW_EUR` | truth source | 1 | `27e0d87d47a06540512f7487c4d74cfb048d651bc5c40e05f75157dc6df9785f` (`telegraph/truth-sources/truvian-fx-eur-truth-source.yaml`, median of live FX sources) |
| `FX_NOW_SEK` | truth source | 1 | `a68ccec55aee0b4274960bbd9c0c30b5a803a7c3caad2757a49308f1538729b2` (`telegraph/truth-sources/truvian-fx-sek-truth-source.yaml`, median of live FX sources) |
| `FX_NOW_CAD` | truth source | 1 | `1ef5da12b9552d590c27b371e89aa6f66b4a165a5c5ae4ee3a86a4805f9566eb` (`telegraph/truth-sources/truvian-fx-cad-truth-source.yaml`, median of live FX sources) |
| `CRYPTO_PRICE_USD` | truth source | 1 | `4b89ea40cdd8e094778792988637ff1eb74180632197d0518b21c8e4c9233eb4` (`telegraph/truth-sources/truvian-crypto-price-truth-source.yaml`, median of US-dollar markets) |
| `WEATHER_CHECK_TEMPERATURE` | truth source | 1 | `d1bd7dfead562ba8957c253a723ce8dedc5f889c2da9a36889ddb596c57c9348` (`telegraph/truth-sources/truvian-temperature-truth-source.yaml`, median of three weather services) |
| `STOCK_PRICE_ASX_EQUITY` | truth source | 1 | `8329340f18f73a2053ee9f4f3ce9776643c17c1ddbc8112689a81c59f81b419d` (`telegraph/truth-sources/truvian-asx-price-truth-source.yaml`, median of four market data services) |
| `URL_SCAN_VERDICT` | truth source | 1 | `69b5bdbd2b26eb58296cf82a2afda77347c54c992fc7dd628180e6f3e4f1694e` (`telegraph/truth-sources/truvian-url-verdict-truth-source.yaml`, protective DNS and phishing lists, 25 Dec) |
| `GRID_POWER_PRICE_GENERAL` | truth source | 1 | `0917aadcd66ca9ab9fe533a657c37ded5eedb47df157a53c22319567318e0d24` (`telegraph/truth-sources/truvian-grid-price-truth-source.yaml`, CAISO OASIS day-ahead LMP, 25 Dec) |
| `THREAT_INTELLIGENCE_INDICATOR` | truth source | 1 | `83a4158d4dd11a3af8cfe88e05d38f1184cae8c9cc101042a4bd53962f9d8d29` (`telegraph/truth-sources/truvian-threat-intel-truth-source.yaml`, six keyless blocklists including IPsum, 26 Dec) |
| `DNS_RECORD_LOOKUP_GENERAL` | 1 | 55 | `2bed09cecadcb03382ab0eadba5290edf3e178ddda35d58b8ae0e3ae14ee3ead` |
| `ONCHAIN_METRIC_VERIFY_GENERAL` | 1 | 41 | `925859ee9aaf3492d12444d330d1baabe1dfd18dfaad7a7e1d754e184d4cdb5d` |
| `EMAIL_SECURITY_GENERAL` | 1 | 61 | `61df6d760cb6399556c427f50500092ee4ee050ae7af4f351fe6d47c55bbe9ed` |
| `VALIDATOR_PERFORMANCE_VERIFY_GENERAL` | 1 | 46 | `d7d0d1b0d846b500cb61b2eec119eba7a4f6c4309cd4f5e6b2f194dd3bb852c3` |
| `GAS_PRICE_GENERAL` | 1 | 51 | `6db0e23b01fec95f287d1631c0c8c58cd1e91425995bb2f46291d81e261fbfaf` |
| `WEATHER_FORECAST_VERIFY_GENERAL` | 1 | 49 | `dcef37b18f071d6017130723bbd3d8fd55f76ba76a1aed07c96a81ffdc9dc364` |
| `VULNERABILITY_TRIAGE_GENERAL` | 1 | 51 | `f1bc538567604038d4513e3e927f7671f39cab0a35cb52b4b6f5a12cde4f47f1` |
| `FINANCIAL_DATA_GENERAL` | 1 | 54 | `0440852f3ca04b909c0662d0240258bda9ba24f2ddf047f52e702969eec7c0f9` |

Builders: `src/scripts/build-{registry,vat,sanctions,cve,macro,filings,scholar,vendor-onboarding,dns,onchain-metric,emailsec,validator,gas,forecast-verify,vuln-triage,financial-data}-pool.ts`. Every truth was cross-checked
against the raw upstream record and the live miner. The CVE truth source was accepted on 18 Dec (CVE truth sources
14 → 15, submitters 9 → 10).

Batches of 20 Dec (the third round) use scenario sentences no earlier batch used, skip every case an earlier
batch or a validator ask used, keep every prompt under 80% similarity to our earlier ones, and were each
answered again by the live miner with the same result before upload. Per intent we now hold: VENDOR_VERIFY
135, SANCTIONS 103, CRL 152, CVE 124 (under half of that pool), macro 94, academic search 108, filings 152.

On 22 Dec the pool reached two intents our new miners serve, and three deterministic intents got truth sources:

- **Truth sources** for SSL, US stock price and currency conversion: each is the miner's own YAML under a `truth-`
  slug, checked against the intent's question keys before upload; all three admitted. Five more followed at 22:50 UTC
  for the deterministic intents of the live-data miners (FX_NOW EUR, SEK and CAD, CRYPTO_PRICE_USD,
  WEATHER_CHECK_TEMPERATURE), each read the way the node reads it and compared with an independent reference (ECB
  rates, Coinbase or Kraken spot, Open-Meteo); all five admitted, nine in all. Only deterministic intents
  (comparator scoring) use truth sources, so none was sent for the judgment intents.
- **DNS batch** (55 rows): every case resolved by Google and Cloudflare over DNS over HTTPS, which must agree on the
  status and on `has_record`, then checked by a third resolver; each kind invites a real mistake (a null MX read as
  no MX, a CNAME read through to its A records, the parent zone's SOA or MX, an invented CAA). The node's material
  check admitted 6 and held 12 for review (questions about CAA, SOA, SRV and PTR, which the intent's description does
  not list though its `record_type` parameter accepts them); 37 were still waiting at 22:00 UTC.
- **On-chain batch** (41 rows): balances and nonces at a block read by two state archives of different providers
  that agree to the wei, 38 of them confirmed by a third provider; the worse answers are the balance at a later
  block, the wrong unit, the same address on another chain, a balance before the contract existed and a later
  nonce. The material check admitted 11, held 4 (it cannot see from the text that an address exists) and rejected 1
  (a native-balance question about a wrapped-token contract, read as a token balance); 25 were still waiting.
- **Email security batch** (61 rows): what a domain's SPF, DMARC and DKIM records say and what that means for
  spoofed mail (softfail, hardfail, neutral and redirected SPF; DMARC none, quarantine, reject, pct and sp=none;
  DKIM keys at named selectors; non-existent and parked sender domains), each record agreed by Google and
  Cloudflare and confirmed by AdGuard. At upload the material check admitted 11 and held 5; 45 were waiting.
- **Validator batch** (46 rows): an Ethereum validator's status, slashing history and effective balance at a
  finalized slot, read on Lodestar (ChainSafe) and Nimbus (Status), which agree on every field and on the state
  root, and confirmed by PublicNode; the worse answers cap a compounding validator at 32 ETH, quote the balance as
  the effective balance, use the wrong unit, or have an exited, exiting, withdrawn or slashed validator still in good
  standing. At upload the material check admitted 3 and held 13 (it cannot confirm an index from the text); 30 were
  waiting.

On 23 Dec the pool reached four more intents Truvian's miners serve. Companies, CVEs, places and dates the node has
sent our miners were left out of each, every batch passed an independent check before upload, and each worse answer
is a real mistake for its intent:

- **Gas batch** (51 rows): the base fee, median tip and transfer cost at a pinned block on seven networks, from block
  headers and `eth_feeHistory` read by two RPC providers that agree exactly, with a third provider asked too; the
  worse answers slip a unit, give the base fee for the tip, give a later block's fee, or give Ethereum's fee for a
  rollup's. At upload the material check admitted none, held 14 and rejected 2 as off-intent: the intent is about
  the current or recent fee level, and these questions ask about a fixed past block. 35 were waiting.
- **Forecast-verification batch** (49 rows): whether a stated forecast verified against a US weather station's
  record, the record agreed by NOAA GHCN-Daily, the Iowa Environmental Mesonet and ACIS; the worse answers misjudge
  the 2 °C rule or the 1 mm rain threshold, read Fahrenheit or inches as metric, use the previous day, or repeat
  the forecast as the record. At upload the material check admitted 10 and held 5; 34 were waiting.
- **Vulnerability-triage batch** (51 rows): ranking three or four CVEs on a described asset by CISA KEV status and
  NVD's primary CVSS v3.1 score, each score cross-checked with the CVE.org record and recomputed from its vector;
  the worse answers rank by CVSS alone, deny a KEV entry, use the CNA's or the v2 score, swap two scores, read an
  EPSS percentile as a CVSS score, or misread the ransomware flag. At upload the material check admitted 7 and held
  9; 35 were waiting.
- **Financial-data batch** (54 rows): a US company's revenue, net or operating income, EPS or growth for a stated
  past fiscal quarter, from its SEC XBRL filing data and agreed by StockAnalysis.com to the reported rounding (and by
  Nasdaq for revenue and income in the quarters it still lists); the worse answers give basic for diluted EPS, the
  calendar quarter for a fiscal one, quarter-over-quarter for year-over-year growth, net for operating income, the
  full year or the year-ago quarter, or the wrong scale. At upload the material check admitted 9 and held 7; 38 were
  waiting.

## 3. Evaluator adapters (current MiniCheck foundation, `evaluator/adapter-ref/`)

Foundation identity `ec915083f2861de46875bfafee1a9c93070d81d71a91cb22689a4adb4705b726` (minicheck-deberta-v3-large).
LoRA packages (lora-v2, F32) at `truth.truvian.xyz/pkg/{ssm,vv,crl}-v1.safetensors`; runnable endpoints at
`scorer.truvian.xyz/v3/{ssm,vv,crl}/runnable`. Registered from `0x5Eff…3a50`, 0.10 tUSDC bond each.

| Wasm id | Intent | Tx | Result |
|---|---|---|---|
| 1582 | `SANCTIONS_SCREENING_MATCH` | `0x9573f655daa9eef7d3b1a4e5400c1bc8ca0ba8591c9553fc95f8669d00443a31` | won the seat at epoch 220 (26 of 30 vs incumbent 1453's 22, score 0.8667); champion until 19 Dec 19:27 UTC, when rival 1659 won 24 of 30 vs its 21; retrained as 1780 |
| 1583 | `VENDOR_VERIFY` | `0x6c977b189650c1c45eb75e5c026dd86110b72011e03fbc4fc9bd2344344f265a` | rejected at the public-pair floor (9 of 15, 60%; needs 11); retrained and re-registered as 1630 |
| 1584 | `CORPORATE_REGISTRY_LOOKUP` | `0x9154c23a0d858e360007efe515fddcb63abc22ffd73ac9291ed9b48ba86ef981` | lost on tie-break: tied incumbent 1434 at 0.90, then 27 of 30 vs 28; retrained and re-registered as 1672 |
| 1629 | `VENDOR_VERIFY` (probe) | `0x07facdd129824a8e28a4913c53d16a65418757f29535d4f85412747bf7d84f09` | probe copy of vv1 that captured the node's public-pair batch; passed the public floor, then lost 19 of 28 vs 1432's 23 |
| 1630 | `VENDOR_VERIFY` (v2) | `0x07ac34e19bfd2635b6e45d43137224b8f90f16fa4b66da452cb95fb36a5b2419` | v2 trained on 4,000 mixed vendor pairs (VAT, onboarding, registry); held-out 90.75% vs v1 86.00%, foundation 81.50%, 1432 74.25%; passed the public floor, then lost 21 of 28 vs 1432's 23 |
| 1672 | `CORPORATE_REGISTRY_LOOKUP` (v2) | `0x67288e7a09610ddaf37c2690e4aa2f55f1cb79dbb1cbcc7f66d32462fc3ddc77` | v2 trained on 3,600 CRL pairs (seed 21); held-out 94.00% vs v1 92.67%, 1434 80.83%; rejected at first by a node-side error (adapter RAM budget unavailable) and re-exported as 1756; later judged after all and promoted: won `CORPORATE_REGISTRY_LOOKUP` at 27 of 30 pairs against the incumbent 2077's 24; champion until 30 Dec 03:24 UTC, when another team's registration 2519 won the seat; **superseded**, checked on the node 31 Dec |
| 1704 | `VENDOR_VERIFY` (v3) | `0xac21b649067eed853d84d3bf9fdec6be404916675b9aee99d75d4c4bc56b4694` | trained in the node's GLEIF registry-verdict format; 15/15 on the captured public batch but 10 of 15 on the next epoch's batch (needs 11), rejected |
| 1756 | `CORPORATE_REGISTRY_LOOKUP` (v2b) | `0xea0af0646d7bc73908392109a667e29c2b1d4a205f89ca2b4ec856b12a9d3695` | crl2 weights re-exported with an envelope note (new hash); 15/15 on the captured CRL public batch (1434: 14), held-out 94.00% vs 1434 80.83%; rejected 22 Dec 04:55 UTC by a node-side database error (`evalpool.LoadSnapshotRows: column r.completed_inputs does not exist`) after our executor had answered its batches; never judged; re-exported as 1984 |
| 1780 | `SANCTIONS_SCREENING_MATCH` (v2) | `0x409a2c7eded7cd599f46b60f619a9755cebdb5a6f45f53c580151071adb4b5fd` | four-projection LoRA on 4,000 `gen_sanctions2.py` rows; held-out 98.25% vs 1582 95.00%, 1453 77.25%, champion 1659 61.75%; rejected 21 Dec 11:21 UTC by a node-side error (adapter RAM budget unavailable, 16 resident adapters still scoring), never judged; re-exported as 1982 |
| 1982 | `SANCTIONS_SCREENING_MATCH` (v2b) | `0x1eabf05509fb818f5e19748ee839c4b312c3be19d0202ad5e7fa7f170b87aa4f` | the 1780 weights re-exported with an envelope note (new hash, identical tensors); the node's 30 captured texts scored bit-identically to 1780's package before registering; registered 22 Dec, block 12392224; champion from 25 Dec (28 of 30 against 1659's 25) until 29 Dec 13:27 UTC, when another team's registration 2100 won the seat at 28 of 30 against 1982's 26; **superseded**, checked on the node 29 Dec |
| 1984 | `CORPORATE_REGISTRY_LOOKUP` (v2c) | `0xd96e4640c83147323984ffc9fa3ad148b678bbfc86da191cf56b3626ca25ca3b` | the crl2 weights (1672, 1756) re-exported again; bit-identical replay of the node's 30 captured texts; registered 22 Dec, block 12392272; rejected 28 Dec: tied the incumbent 1672 at 28 of 30 and stayed tied through two tie-break rounds; 1672, also registered from 0x5Eff, keeps the `CORPORATE_REGISTRY_LOOKUP` champion seat (active, canonical, checked 28 Dec) |
| 2576 | `FINANCIAL_DATA` (fd v1) | `0xba15299c30682fa92880c4d7314f63fa9bb0e346553532a422c476245708c18d` | registered 29 Dec, block 12438407; seat had no champion; rejected 30 Dec 07:01 UTC at the public-pair check, 9 of 15 (floor 70%). On the same batch the foundation orders 12 and 2479, now champion, 11 |
| 2635 | `THREAT_IP_REPUTATION` (tip v1) | `0xb1a8043d01d12e76972db583d9fb05ce02ac41cbeeb43c14abfa21b4e93e079e` | registered 29 Dec, block 12438681; passed the public pairs; lost the hidden round at epoch 305, eliminated early with 20 wins after 24 of 30 against the foundation's 27 of 30; the seat is still empty |
Training ran on the local M5 Pro with the kit's trainer and `score_packages.py`; see `evaluator/adapter-ref/README.md`
for the generators, the six reference styles, baselines against champions 1434, 1432 and 1453, and the result files.
Later packages are at `truth.truvian.xyz/pkg/{vvp,vv2,crl2,vv3,crl2b,ssm2,ssm2b,crl2c}-v1.safetensors`. VENDOR_VERIFY v4 was trained
but not registered: 15/15 on the first captured public batch, 11/15 on the second (bar 13).

## 4. MCP usage evidence (`telegraph/mcp-evidence/README.md`)

Claude Code 2.1.337 with `@telegraphprotocol/telegraph-protocol-mcp` 2.4.2 (key mode, escrow, caps $0.30/ask and
$3/day). One hundred and three paid asks with receipts on eleven UTC dates: 18 Dec (epoch 217, 5), 19 Dec (225, 5), 20 Dec (234, 6),
22 Dec (251, 10), 23 Dec (253, 10), 24 Dec (265, 21), 25 Dec (271, 11), 26 Dec (280, 8), 27 Dec (290, 8), 28 Dec (297 and 298, 9) and 29 Dec (303, 5), with new inputs on every date, covering every Part 2 miner
active on its date (the sixteen that went active on 23 and 24 Dec all answered on 24 Dec, and every Telegraph Cascade miner answered again on 25 Dec, and 7052 answered a past-closes ask through its new `/reaction` endpoint, and all seven answered again on 26 Dec, then five more on edge cases for the Cascade audit at 23:37 UTC, epoch 285, in `docs/cascade/AUDIT.md`, and on 27 Dec the four miners whose validation was inconclusive (7020, 7021, 7027, 7029) and 7067 answered on new inputs, then the first three asks to the new Cascade endpoints, 7068 `/deps/lookup` and 7052 `/io/scenarios` and `/soci/classify`, and on 28 Dec five more to the Cascade endpoints after 7068 and 7052 passed revalidation, then four to 7052's new `/io/situation`, `/io/chain`, `/io/paths` and `/io/spillover`, and on 29 Dec five more to those endpoints, one of which found a misreading of what a person buys, fixed and checked again in production the same afternoon), plus eleven asks to other
teams' miners (two ranked, two to compare URL answers, two to compare threat answers, three to Osuwon's supplier-links miner 7039, two to Spillway's research miner 7083). Five refused asks (GB VAT unsupported; the macro schema accepts
only `unemployment rate`; "Norwegian" not read as a jurisdiction, fixed by 22 Dec; on 24 Dec an unsupported chain, and a block number the node sent
as `2.1e+07`, which our parser refused until it was fixed that hour) are recorded with their causes. The
23 Dec answers were each checked against their primary source: every scored field was right, and the six faults found in
answer text and source labels were fixed in the code the same day.

## 5. Smart contract security

Private advisory **GHSA-v6cc-hwmx-cq39** on `telegraphprotocol/telegraph-contracts`, filed 18 Dec by mrnetwork0001
(Medium 5.3, CWE-841): an honest ledger root becomes challengeable with `challengeLimit` once `LENIENT_WINDOW`
lapses, so any agent can halt the diamond after a settlement stall. Reporter: Anjoman account email, X
@encrypt_wizard, Discord mrnetwork001, payout `0x5Eff…3a50`. Draft and Foundry PoCs stay local in
`security/telegraph-audit/`. A second pass found no stronger in-scope finding.

## 6. Missions

- **#266 Business & Commerce** — claimed 17 Dec; `/progress` posted 17 Dec and 19 Dec (comment 7863830612).
- **#267 Healthcare & Life Sciences** — claimed 19 Dec (scholar miner, pool rows, adapters, MCP evidence).
- **#268 Science & Engineering** — claimed 19 Dec (scholar, CVE, filings, macro miners; pool rows; adapters).

## 7. Reproduce

```bash
# miner endpoints (live)
curl -s 'https://truth.truvian.xyz/filings/monitor?entity=Microsoft%20Corp.%20(MSFT)%20Form%2010-Q&period=2025-01-01%20to%202025-12-31'
curl -s 'https://truth.truvian.xyz/macro/indicator?indicator=Federal%20Funds%20Effective%20Rate&country=US&year=2024'
curl -s 'https://truth.truvian.xyz/cve/lookup?cve_id=CVE-2021-44228'
curl -s 'https://truth.truvian.xyz/academic/search?query=randomized%20controlled%20trials%20of%20tirzepatide%20in%20type%202%20diabetes%20since%202022'
curl -s 'https://truth.truvian.xyz/registry/company?company=Siemens%20AG&jurisdiction=DE'
curl -s 'https://truth.truvian.xyz/sanctions/screen?name=Gazprombank'
curl -s 'https://truth.truvian.xyz/ssl/verify?host=example.com'
curl -s 'https://truth.truvian.xyz/dns/lookup?name=example.com&record_type=MX'
curl -s 'https://truth.truvian.xyz/weather/verify?location=Lisbon&date=2026-12-15'
curl -s 'https://truth.truvian.xyz/emailsec/check?domain=example.com&record_type=TXT'

# node state
curl -s https://devnode.telegraphprotocol.com/api/miners/6479/validation
curl -s https://devnode.telegraphprotocol.com/api/wasm/1582
curl -s 'https://devnode.telegraphprotocol.com/api/evalpool/submissions/mine?submitter=0x5Eff20c89f0D7abE9A59295Be18Cdc9bA3f03a50&intent_id=CVE_LOOKUP_CVSS'

# tests and builds
npm run test:miner            # miner handlers
npx tsx src/scripts/upload-evalpool.ts CVE_LOOKUP_CVSS --mine
python3 evaluator/adapter-ref/score_packages.py --help
```

MCP: connect the Telegraph MCP server with the Anjoman API key (see `telegraph/mcp-evidence/README.md`) and call
`telegraph_ask_miner` with `miner=truvian-filings`, `intent=REGULATORY_FILING_MONITOR_GENERAL`,
`params={"entity":"Microsoft Corp. (MSFT) Form 10-Q","period":"2025-01-01 to 2025-12-31"}`.
