# Truvian

**Truvian decides before money moves: Telegraph's specialist miners supply the evidence, the chain checks it, and a signed memo records the decision.**

**▶ [Watch the 3-minute demo film on YouTube](https://youtu.be/oXroUA0iw6g)** · **[Try it live at truvian.xyz](https://truvian.xyz)** · [Submission post on X](https://x.com/encrypt_wizard/status/2128531995902783991)

Truvian enters all three tracks of Telegraph Protocol's Season II hackathon from one codebase. **Truvian Shield** is twelve decision desks that buy each fact from Telegraph's ranked miners, check it against the chain where the fact lives on a chain, apply fixed public rules and sign the result. Five **miner registrations** answer the network's questions (six onchain intents on 6194; translation on NVIDIA, Tencent Hunyuan and ByteDance Seed models on 6234, 6266 and 6267; Queensland gold mine research on 6349), and thirty-one more for Season II Part 2, all active (company registry and VAT, sanctions, vulnerability triage, academic search, regulatory filings, macroeconomic indicators, SSL certificates, DNS, past weather and email security, then fifteen live-data miners: FX, crypto prices, temperature, forecasts, IP location, beacon validators, on-chain balances, US stock prices, gas, token holders, market caps, currency conversion and CVE scores, then ASX share prices, threat indicators, news, grid power prices and URL verdicts, six miners for Telegraph Cascade); two **evaluator adapters**, 312 and 316, judged other teams' miners as champions from 29 Nov to 2 Dec, and Part 2 adapters 1582, 1982 (sanctions) and 1672 (company registry) each won a champion seat (1672 held it until 30 Dec). Everything is measured by one rule: **nothing is cleared on an answer nobody checked**.

Built for Telegraph Protocol Season II (from Nov 1, 2026; development stays open until submissions close in December) · **2nd place, Season I Applications track** ([results](https://x.com/Telegraphprotoc/status/2104484144684098021)) · **Independent entry, not affiliated with Telegraph Protocol or Anjoman** · App: [truvian.xyz](https://truvian.xyz) · Docs: [truvian.xyz/docs](https://truvian.xyz/docs) · Miners: [miner.truvian.xyz](https://miner.truvian.xyz) · Truth source: [truth.truvian.xyz](https://truth.truvian.xyz) · Demo: [youtu.be/oXroUA0iw6g](https://youtu.be/oXroUA0iw6g) · Code: [github.com/mrnetwork0001/Truvian](https://github.com/mrnetwork0001/Truvian)

**Network:** Telegraph's devnode. Answers are paid in test USD Coin (USDC), which has no value, from an escrow on Ethereum Sepolia. Shield's own charges are test USDC on Base Sepolia and Monad testnet and test dollars on Solana devnet, and settlements are sent on Solana devnet in test tokens. Token, pool, registry and sanctions facts are real and read from mainnets. The one exception to "test money" is the Virtuals Agent Commerce Protocol (ACP) agent, which is paid in real USDC on Base: $0.01 a job while testing, $0.02 for a Telegraph answer.

![truvian.xyz: the landing page, with a signed decision memo](docs/media/site-landing.jpg)

*[truvian.xyz](https://truvian.xyz): every decision is a signed memo. This one rejected a payment to a sanctioned, dissolved exchange.*

**Judges, start here:** open [truvian.xyz](https://truvian.xyz), pick a desk, and press **Verify signature** on any memo: the hash is recomputed and the signer recovered in your browser. No wallet or login. Each track is below in the rules' five steps. Each figure gives the date it was read (Nov 30 to Dec 28, 2026); live counters are at [`/api/stats`](https://truvian.xyz/api/stats).

| Track | Run it | Check it | Inspect the request and payment | Break it | Reproduce it |
| --- | --- | --- | --- | --- | --- |
| **Apps · Mission 14**, token preflight | [`/preflight`](https://truvian.xyz/preflight) → **Try one:** a fixture → **Run preflight** | **Verify signature** under the memo | [`B4k2AxbY`](https://truvian.xyz/preflight?m=B4k2AxbY): four answers, each with its node signal and escrow receipt; the payer's [ledger](https://devnode.telegraphprotocol.com/v1/ledger/account/0x29476125898638c8634a97fdca8994530e8c9055) | **Try one:** *Not a token (vitalik.eth)*: REJECT, nothing bought ([`HnCGMGFK`](https://truvian.xyz/preflight?m=HnCGMGFK)) | `npm run test:preflight` |
| **Apps · Mission 01**, listing review | `/preflight` → **Listing review** → a fixture | **Verify signature** | [`WOYbyG3x`](https://truvian.xyz/preflight?m=WOYbyG3x): the sanctions match that rejected the listing | **Try one:** *Sanctioned issuer (Garantex)*: REJECT | `npm run test:preflight` |
| **Apps · Mission 13**, holdings proof | `/preflight` → **Holdings proof** → a fixture | **Verify signature** | [`JYjvJrmy`](https://truvian.xyz/preflight?m=JYjvJrmy): six answers with receipts, $0.06 | **Try one:** *Overstated claim (300M UNI)*: REJECT with the exact shortfall | `npm run test:preflight` |
| **Apps**, settlement on Solana | [`/preflight?desk=settlement`](https://truvian.xyz/preflight?desk=settlement) | **Verify signature**; the devnet payment in the explorer | [`sEDw0qBk`](https://truvian.xyz/preflight?m=sEDw0qBk): RELEASE, 1 test token sent and read back at finalized | [`Py5ehwTL`](https://truvian.xyz/preflight?m=Py5ehwTL): a sanctioned counterparty, payment not sent | `npm run test:preflight` |
| **Apps**, market resolution | [`/resolve`](https://truvian.xyz/resolve) | each memo's digest is anchored on Solana devnet | [`UnLKfa5v`](https://truvian.xyz/resolve?r=UnLKfa5v) and the [latest resolutions](https://truvian.xyz/api/resolutions) | [`f0rHop0u`](https://truvian.xyz/resolve?r=f0rHop0u): miners disagreed, DISPUTED | `npm run test:resolve` |
| **Apps**, sold to another agent (Acceptor job 10) | Truvian as the seller in an ERC-8183 job on Base Sepolia: [`acceptor-job/`](acceptor-job/README.md) | `getJob(10)` on [`0x9D42…2b92`](https://sepolia.basescan.org/address/0x9D4277CEB09DcFE557dDd1c06a593aA740D22b92#readContract) reads `Completed`; the delivery's keccak256 matches [`delivery.json`](acceptor-job/delivery.json) | [completion](https://sepolia.basescan.org/tx/0x686539051f101d6b60b729a57a7561961df8324d2b453096c4a2063e57ba5455): 9.90 test USDC to Truvian, approved by Acceptor's judge after checking our claims against Telegraph answers it bought itself | change one byte of `delivery.json` and its hash no longer matches the deliverable submitted on chain | `node -e "console.log(require('viem').keccak256(require('fs').readFileSync('acceptor-job/delivery.json')))"` |
| **Apps**, commerce desks | `POST /api/investigate`, `/api/verify-work`, `/api/diligence` ([`docs/COMMERCE.md`](docs/COMMERCE.md)) | `POST /api/memo/verify` on any work memo | [`wBBu-3JD`](https://truvian.xyz/api/work/wBBu-3JD) (investigation), [`4SpzhW8i`](https://truvian.xyz/api/work/4SpzhW8i) (verification), [the books](https://truvian.xyz/api/business) | a deliverable with a false claim is REJECTED ([`4SpzhW8i`](https://truvian.xyz/api/work/4SpzhW8i)) | `npm run test:commerce` |
| **Apps**, Monad gateway | [`/monad/v1`](https://truvian.xyz/monad/v1) | [`/monad/v1/ledger`](https://truvian.xyz/monad/v1/ledger): every sale with both receipts | [`rxbIw6al`](https://truvian.xyz/api/work/rxbIw6al): $0.10 paid on Monad, $0.03 of Telegraph answers | `POST /monad/v1/ask` with no payment: HTTP 402 and the price, nothing bought | `npm run test:monad` |
| **Apps**, Case Desk (Tencent #31 insurance, #33 security, #30 disputes) | [`/case`](https://truvian.xyz/case) → **Try one** → **Investigate** | **Verify signature** under the memo | [`dTLRmqXq`](https://truvian.xyz/case?c=dTLRmqXq): four Telegraph facts with miner, cost and signal | *Wallet theft cover: the 'theft' went to the insured's own address*: DENY, the exclusion applies | [`src/scripts/case-investigator.ts`](src/scripts/case-investigator.ts) over [`cases/files`](cases/files): 9/12 right with Telegraph, 4/12 alone |
| **Apps**, inside agent platforms (ByteDance #34, Tencent #29, Animoca #57) | the public Tencent Cloud ADP agents, [procurement](https://adp.tencentcloud.com/webim_exp/#/chat/QTjOCK) (screen a supplier) and [security triage](https://adp.tencentcloud.com/webim_exp/#/chat/sWwWES) (triage an alert); the [Minds skill on the Ethoswarm Bazaar](https://amind.ai/bazaar/skills/5864B342-F36B-1410-8467-00039CE7DF11); the Coze plugin and the Fact Desk agent ([store page](https://www.coze.com/store/agent/7714722954739597317), live once Coze's review passes) | each answer's signal link opens the node's public record | [`/api/platform/v1/receipts`](https://truvian.xyz/api/platform/v1/receipts): every answer bought through the platform keys, with miner, cost and receipt | ask the ADP agent to screen Rosoboronexport: DECLINE on a sanctions match; give the Minds skill an address that is not a token: NOT_A_TOKEN, nothing bought | import [`/api/platform/v1/openapi/coze`](https://truvian.xyz/api/platform/v1/openapi/coze), [`adp`](https://truvian.xyz/api/platform/v1/openapi/adp) or [`minds`](https://truvian.xyz/api/platform/v1/openapi/minds) into the platform ([`integrations/platforms/`](integrations/platforms/README.md)) |
| **Apps**, creative watch (ByteDance #06) | `npm run creative-watch`: one cycle, about $0.04 of Telegraph answers and two Seed calls | `POST /api/memo/verify` with a report's `report` and `signature` from [`creative/runs/`](creative/runs) | each fact with its miner, receipt, node signal and chain check, and each draft with the check's verdict | copy with a number that was not bought, or a promise like "guaranteed", is refused (`npm run test:creative`) | `npm run test:creative` |
| **Miner**, registration 6194 | [`/transfer?tx_hash=0xfb4c…`](https://miner.truvian.xyz/transfer?tx_hash=0xfb4c59910686f76d80708cc4830a2b54cbc4ae722c8898306494b9cee0568382&chain=sepolia), a direct request | [`/api/miners/6194`](https://devnode.telegraphprotocol.com/api/miners/6194): `active`, six intents | registration [`0xa4924481…`](https://sepolia.etherscan.io/tx/0xa49244818b8d2dbd8a495909af93bf6f5af985cfd58571f581b6298e984d01f8) | an unknown hash is `not_found`, never guessed | `npm run test:miner` |
| **Miner**, registration 6234 (NVIDIA) | [`/nvidia/translate?text=Good morning&target_language=Italian`](https://miner.truvian.xyz/nvidia/translate?text=Good%20morning&target_language=Italian) | [`/api/miners/6234`](https://devnode.telegraphprotocol.com/api/miners/6234): `active` | registration [`0x034db79c…`](https://sepolia.etherscan.io/tx/0x034db79cc61748b55c51eeceeec2be520924eec443759130d806836aef973f02) | `target_language=Klingon`: refused with the reason | `npm run test:nvidia` |
| **Miners** 6266 (Tencent Hunyuan) and 6267 (ByteDance Seed) | [`/hunyuan/translate`](https://miner.truvian.xyz/hunyuan/translate?text=Good%20morning&target_language=Italian), [`/seed/translate`](https://miner.truvian.xyz/seed/translate?text=Good%20morning&target_language=Italian) | [`/api/miners/6266`](https://devnode.telegraphprotocol.com/api/miners/6266), [`/api/miners/6267`](https://devnode.telegraphprotocol.com/api/miners/6267): `active` | [`0x513438ee…`](https://sepolia.etherscan.io/tx/0x513438ee43084509967c93004c81e16ae41d4f2ba5cf5080a847baf75d2a0469), [`0x7e02f5d1…`](https://sepolia.etherscan.io/tx/0x7e02f5d10cca12755f828b83e78c311b46e7b2027447876395e0ec49d02ca4b9) | first paid asks through the node, pinned, $0.01 each: signals [`0xde06f5c0…`](https://devnode.telegraphprotocol.com/engine/v1/signal/0xde06f5c0ae2d671200bef01b8ff64c4edd9c1203644da36313139f8c7cd9e4f6), [`0xaadffcef…`](https://devnode.telegraphprotocol.com/engine/v1/signal/0xaadffcefeb06d1af702472c3e8cd85b67e2a750521635183338cf7bcd5655e9c) | `npx tsx src/econ/test-econ.ts` |
| **Miner**, registration 6349 (Queensland gold research) | [`/qld-geo/research?question=When was GSQ site 482259 last worked?`](https://miner.truvian.xyz/qld-geo/research?question=When%20was%20GSQ%20site%20482259%20last%20worked%3F) | [`/api/miners/6349`](https://devnode.telegraphprotocol.com/api/miners/6349): `active` since 5 Dec; listed in [Gold Rush's specialists](https://oathcastcourt.duckdns.org/gold-rush/api/specialists) | update [`0xd1df0a9c…`](https://sepolia.etherscan.io/tx/0xd1df0a9c94508daac22a6631edde2a790cfda67a7d228c03f418bce45088595d) | asked a year the record does not hold: says so, guesses no price | `npm run test:qld-geo` |
| **Evaluator**, adapters (champions 29 Nov to 2 Dec) | the node calls them at `scorer.truvian.xyz/v2/sca/runnable` and `/v2/crl/runnable` | [312](https://anjoman.ai/dashboard/explore/wasm/312) and [316](https://anjoman.ai/dashboard/explore/wasm/316) on the explorer: `first_canonical` on 29 Nov, superseded on 2 Dec | registrations [`0x170b9247…`](https://sepolia.etherscan.io/tx/0x170b92476d422970ee1d42f1407ccfa177dc68251d7ee9b7e3be05c2a1f5a775) and [`0x4ab6e435…`](https://sepolia.etherscan.io/tx/0x4ab6e435c3ba7258b3f62edae3b2b33339169f794368b8aae26c6c9dbb71ef9d) | the node's hidden pairs decide: floor 70%, 2-point margin over a champion | [`evaluator/adapter/`](evaluator/adapter), [`evaluator/adapter-crl/`](evaluator/adapter-crl) |
| **Miners, Season II Part 2** (39 registrations, 17 Dec to 1 Jan, own wallet `0x5Eff…3a50`: 31 active on 28 Dec, and 7997-8004 for the eight wallet-safety intents, active 1 Jan) | see [Part 2 miners](#season-ii-part-2-miners) below | each on the node's `/api/miners/<id>` | the paid MCP asks in [`telegraph/mcp-evidence/`](telegraph/mcp-evidence/README.md), each with its receipt | an unknown company, CVE, country or entity is a 404, never a guess | `npx tsx src/<miner>/miner.ts` |
| **Evaluator**, truth sources | [`truth.truvian.xyz/balance?…`](https://truth.truvian.xyz/balance?chain=polygon&address=0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045&block=81555727) | `agreed_by` names the two archive endpoints that agreed | our pool rows on the node ([`evaluator/README.md`](evaluator/README.md)) | two archives that disagree give an error, never a guess | `npm run verify:truth` |

### Season II Part 2 miners

Thirty-nine registrations (thirty-one to 23 Dec, then eight on 1 Jan for the wallet-safety intents Telegraph opened that day), each serving one family from official or public sources, read live, with the source URL in every answer. They are registered separately because one rejected intent rejects a whole registration.

| Registration | Intent | Source | Try it | Node status (checked 28 Dec) |
| --- | --- | --- | --- | --- |
| [6389](https://devnode.telegraphprotocol.com/api/miners/6389) | `CORPORATE_REGISTRY_LOOKUP_GENERAL`, `VENDOR_VERIFY_GENERAL` | official company registries (Companies House, Zefix, Brønnøysund, ARES, Sirene, PRH, GLEIF) and EU VIES | [`/registry/company?company=Thomas Cook Group plc&jurisdiction=GB`](https://truth.truvian.xyz/registry/company?company=Thomas%20Cook%20Group%20plc&jurisdiction=GB) | active since 18 Dec |
| [6390](https://devnode.telegraphprotocol.com/api/miners/6390) | `SANCTIONS_SCREENING_MATCH_GENERAL` | OFAC SDN, UN consolidated and UK sanctions lists, with vessels and crypto addresses | [`/sanctions/screen?name=Mahan Air`](https://truth.truvian.xyz/sanctions/screen?name=Mahan%20Air) | active since 17 Dec |
| [6477](https://devnode.telegraphprotocol.com/api/miners/6477) | `VULNERABILITY_TRIAGE_GENERAL` (since 22 Dec; was `CVE_LOOKUP_CVSS`) | NVD's primary CVSS score, CISA KEV and FIRST EPSS on the CVE lookup | [`/vuln/triage?cve_id=CVE-2021-44228`](https://truth.truvian.xyz/vuln/triage?cve_id=CVE-2021-44228) | active; validated 2/3 (23 Dec) |
| [6478](https://devnode.telegraphprotocol.com/api/miners/6478) | `ACADEMIC_SEARCH_GENERAL` | PubMed E-utilities and OpenAlex; keeps study type, date window and peer review | [`/academic/search?query=…`](https://truth.truvian.xyz/academic/search?query=randomized%20controlled%20trials%20of%20semaglutide%20since%202022) | active, validated 5/5 |
| [6479](https://devnode.telegraphprotocol.com/api/miners/6479) | `REGULATORY_FILING_MONITOR_GENERAL` | SEC EDGAR, UK Companies House and (since 23 Dec) ASX announcements, counted exactly for a period | [`/filings/monitor?entity=Tesla&period=2024`](https://truth.truvian.xyz/filings/monitor?entity=Tesla&period=2024) | active; a form named in the question (8-K, 10-Q, ...) filters the count since the 20 Dec update |
| [6480](https://devnode.telegraphprotocol.com/api/miners/6480) | `MACRO_ECONOMIC_INDICATOR_GENERAL` | World Bank: unemployment, inflation, GDP growth, exports and government debt by country and year; FRED and the US Treasury for the US federal funds rate and total public debt | [`/macro/indicator?indicator=unemployment&country=Germany&year=2023`](https://truth.truvian.xyz/macro/indicator?indicator=unemployment&country=Germany&year=2023) | active |
| [6560](https://devnode.telegraphprotocol.com/api/miners/6560) | `SSL_VERIFICATION_CERT` | live TLS handshake with the host, verified against the public trust store; issuer, expiry and the category (valid, expired, self_signed, hostname_mismatch, untrusted, unreachable) in the answer | [`/ssl/verify?host=example.com`](https://truth.truvian.xyz/ssl/verify?host=example.com) | active; validated 1/1 after the `certificate_valid` update |
| [6561](https://devnode.telegraphprotocol.com/api/miners/6561) | `DNS_RECORD_LOOKUP_GENERAL` | DNS-over-HTTPS (Cloudflare 1.1.1.1, Google 8.8.8.8 fallback) for A, AAAA, CNAME, MX, NS, TXT, SOA, CAA, SRV and PTR; `has_record` is NOERROR with a record of that type | [`/dns/lookup?name=example.com&record_type=MX`](https://truth.truvian.xyz/dns/lookup?name=example.com&record_type=MX) | active; validated 4/4 |
| [6562](https://devnode.telegraphprotocol.com/api/miners/6562) | `WEATHER_FORECAST_VERIFY_GENERAL` | Open-Meteo historical weather (its best-match series, ECMWF IFS and ERA5): daily high, low, precipitation and condition for a place on a past date, geocoded from the place name, with the grid cell the figures come from | [`/weather/verify?location=Lisbon&date=2026-12-15`](https://truth.truvian.xyz/weather/verify?location=Lisbon&date=2026-12-15) | active (validated 20 Dec, 4 of 4) |
| [6563](https://devnode.telegraphprotocol.com/api/miners/6563) | `EMAIL_SECURITY_GENERAL` | DNS-over-HTTPS lookup of the requested record type (SPF, DMARC, DKIM selectors, MX, TXT and the rest) with the SPF record, DMARC policy, MX hosts and DKIM selectors in the answer | [`/emailsec/check?domain=example.com&record_type=TXT`](https://truth.truvian.xyz/emailsec/check?domain=example.com&record_type=TXT) | active (validated 20 Dec, 3 of 4); since 22 Dec a DKIM question is answered from the TXT lookups at 40 common selectors, keys without `v=DKIM1` included |
| [7014](https://devnode.telegraphprotocol.com/api/miners/7014), [7015](https://devnode.telegraphprotocol.com/api/miners/7015), [7016](https://devnode.telegraphprotocol.com/api/miners/7016) | `FX_NOW_EUR`, `FX_NOW_SEK`, `FX_NOW_CAD` | median of six FX sources (ExchangeRate-API, ECB, currency-api, Coinbase, FloatRates, Kraken); a source more than 1% off is dropped | [`/fx/rate?currency=EUR`](https://truth.truvian.xyz/fx/rate?currency=EUR) | active; each validated 1/1 (23-24 Dec) |
| [7017](https://devnode.telegraphprotocol.com/api/miners/7017) | `CRYPTO_PRICE_USD` | median of US-dollar markets (Coinbase, Kraken, Bitstamp, Gemini, Binance.US) and CoinGecko | [`/crypto/price?symbol=BTC`](https://truth.truvian.xyz/crypto/price?symbol=BTC) | active; validated 3/3 (23 Dec) |
| [7018](https://devnode.telegraphprotocol.com/api/miners/7018) | `WEATHER_CHECK_TEMPERATURE` | median of Open-Meteo, MET Norway and wttr.in current conditions | [`/temperature/now?location=London`](https://truth.truvian.xyz/temperature/now?location=London) | active; validated 1/1 (24 Dec) |
| [7019](https://devnode.telegraphprotocol.com/api/miners/7019) | `WEATHER_FORECAST_GENERAL` | Open-Meteo's hourly forecast over the next N hours | [`/forecast/window?location=Lisbon&window_hours=24`](https://truth.truvian.xyz/forecast/window?location=Lisbon&window_hours=24) | active; validated 5/5 (23 Dec) |
| [7020](https://devnode.telegraphprotocol.com/api/miners/7020) | `IP_GEOLOCATION_GENERAL` | six geolocation services; the medoid of those that agree | [`/ipgeo/locate?ip=81.2.69.142`](https://truth.truvian.xyz/ipgeo/locate?ip=81.2.69.142) | active; validation inconclusive (23 Dec, no graded question) |
| [7021](https://devnode.telegraphprotocol.com/api/miners/7021) | `VALIDATOR_PERFORMANCE_VERIFY_GENERAL` | the beacon-node API, head and finalized states | [`/beacon/validator?validator_index=1`](https://truth.truvian.xyz/beacon/validator?validator_index=1) | active; validation inconclusive (24 Dec, no graded question) |
| [7022](https://devnode.telegraphprotocol.com/api/miners/7022) | `ONCHAIN_METRIC_VERIFY_GENERAL` | balance and nonce at a block from two archive nodes of different providers that must agree exactly | [`/onchain/metric?chain=ethereum&address=0xd8dA…6045&block=20000000`](https://truth.truvian.xyz/onchain/metric?chain=ethereum&address=0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045&block=20000000) | active; validated 2/3 (23 Dec) |
| [7026](https://devnode.telegraphprotocol.com/api/miners/7026) | `STOCK_PRICE_US_EQUITY` | median last regular-session trade from Nasdaq, CNBC, Robinhood, Webull and TradingView | [`/stock/price?ticker=AAPL`](https://truth.truvian.xyz/stock/price?ticker=AAPL) | active; validated 2/2 (23 Dec) |
| [7027](https://devnode.telegraphprotocol.com/api/miners/7027) | `GAS_PRICE_GENERAL` | median `eth_gasPrice` of up to seven public RPC endpoints per chain, 16 EVM chains, with the transfer fee in dollars | [`/gas/price?chain=base`](https://truth.truvian.xyz/gas/price?chain=base) | active; validation inconclusive (23 Dec, no graded question) |
| [7028](https://devnode.telegraphprotocol.com/api/miners/7028) | `TOKEN_HOLDER_COUNT_GENERAL` | GeckoTerminal with Ethplorer or Binplorer; GoPlus as a cross-check | [`/holders/count?token=PEPE&chain=ethereum`](https://truth.truvian.xyz/holders/count?token=PEPE&chain=ethereum) | active; validated 4/4 (23 Dec) |
| [7029](https://devnode.telegraphprotocol.com/api/miners/7029) | `FINANCIAL_DATA_GENERAL` | market cap of a crypto asset (CoinGecko, CoinPaprika, CoinLore), a US company (Robinhood, Webull, TradingView, checked by Nasdaq and CNBC) or the whole crypto market | [`/financial/data?asset=Bitcoin`](https://truth.truvian.xyz/financial/data?asset=Bitcoin) | active; validation inconclusive (23 Dec, no graded question) |
| [7032](https://devnode.telegraphprotocol.com/api/miners/7032) | `CURRENCY_EXCHANGE_CONVERT` | the amount times the FX miners' median rate; two other currencies through the cross rate | [`/convert/currency?from_currency=USD&to_currency=EUR&amount=100`](https://truth.truvian.xyz/convert/currency?from_currency=USD&to_currency=EUR&amount=100) | active; validated 2/2 (23 Dec) |
| [7033](https://devnode.telegraphprotocol.com/api/miners/7033) | `CVE_LOOKUP_CVSS` | NVD's primary CVSS v3.1 score (then v3.0, the CNA's, v4.0 and v2), CVE.org as the fallback record | [`/cve/lookup?cve_id=CVE-2021-44228`](https://truth.truvian.xyz/cve/lookup?cve_id=CVE-2021-44228) | active; validated 3/3 (23 Dec) |
| [7052](https://devnode.telegraphprotocol.com/api/miners/7052) | `STOCK_PRICE_ASX_EQUITY` (Telegraph Cascade) | median of the ASX's own API, CNBC, TradingView and Yahoo Finance, market status from the ASX trading calendar; `/intel/asx/reaction` gives event share-price reactions with trading halts detected | [`/intel/asx/price?ticker=BHP`](https://truth.truvian.xyz/intel/asx/price?ticker=BHP) | active; validated 5/5 (24 Dec); updateMiner 25 Dec (tx `0xcc3d9dc1…`) declares `/reaction` for past closes, asked for by Osuwon's Rewind; re-approved 5/5 at 06:53 UTC; updateMiner 27 Dec (tx `0x76c51fd7…`) declares `/announcements`, `/io/*` and `/soci/*` for Telegraph Cascade; revalidated and approved 28 Dec; updateMiners 28 Dec (txs `0x5642a61f…09d6`, `0xf77219a1…9dae`) add `/io/situation`, `/io/chain`, `/io/paths` and `/io/spillover` |
| [7056](https://devnode.telegraphprotocol.com/api/miners/7056) | `THREAT_INTELLIGENCE_INDICATOR` (Telegraph Cascade) | Feodo Tracker, Spamhaus DROP, CINS, blocklist.de, Emerging Threats, IPsum (since 25 Dec), the Tor exit list and CISA KEV; for domains and URLs, Quad9 and Cloudflare protective DNS and the Phishing.Database lists (OpenPhish dropped 23 Dec for its commercial-use terms); each feed's result listed | [`/intel/threat/indicator?indicator=QakBot`](https://truth.truvian.xyz/intel/threat/indicator?indicator=QakBot) | active, 24 Dec (approved 4 of 4); updateMiner 25 Dec (tx `0xa26286bb…`) adds IPsum, re-approved by 26 Dec as a sixth IPv4 feed |
| [7064](https://devnode.telegraphprotocol.com/api/miners/7064) | `NEWS_SEARCH_GENERAL` (Telegraph Cascade) | Google News and Bing News RSS, items ranked by how many query words a headline covers | [`/intel/news/search?query=Woolworths cyber attack`](https://truth.truvian.xyz/intel/news/search?query=Woolworths%20cyber%20attack) | active, 24 Dec (approved 4 of 5 graded) |
| [7065](https://devnode.telegraphprotocol.com/api/miners/7065) | `NEWS_HEADLINES_GENERAL` (Telegraph Cascade) | Google News and Bing News top headlines for nine English-language regions or a topic | [`/intel/headlines/list?topic=Australia`](https://truth.truvian.xyz/intel/headlines/list?topic=Australia) | active; validated 3/5 (24 Dec) |
| [7067](https://devnode.telegraphprotocol.com/api/miners/7067) | `GRID_POWER_PRICE_GENERAL` | California ISO OASIS day-ahead LMP for a node and hour, with its components; hubs and DLAPs by everyday name | [`/intel/grid/price?node_or_zone=TH_NP15_GEN-APND&interval_start=2026-12-22T19:00:00Z`](https://truth.truvian.xyz/intel/grid/price?node_or_zone=TH_NP15_GEN-APND&interval_start=2026-12-22T19:00:00Z) | active, 25 Dec (inconclusive: the node could not validate it within 24 h, cause "adapter"; routable) |
| [7068](https://devnode.telegraphprotocol.com/api/miners/7068) | `URL_SCAN_VERDICT` | Quad9 and Cloudflare protective DNS, Phishing.Database domains and links, Feodo Tracker and Spamhaus DROP; every source listed, "safe" only as "no listed threat found" | [`/intel/url/verdict?url=http://malware.wicar.org/data/eicar.com`](https://truth.truvian.xyz/intel/url/verdict?url=http://malware.wicar.org/data/eicar.com) | active, 24 Dec: approved 1 of 1 graded at 19:38 UTC after the resubmission (tx `0x66845df7…`); first submission rejected 0 of 1 that morning, before the answer text was cut to the verdict; updateMiner 27 Dec (tx `0x0cba0776…`) declares `/deps/*` for Telegraph Cascade; revalidated and approved 28 Dec |
| [7997](https://devnode.telegraphprotocol.com/api/miners/7997) | `STABLECOIN_PEG_VERIFY_GENERAL` | median of live US-dollar markets against the peg, in bps | [`/peg/verify`](https://truth.truvian.xyz/intel/peg/verify?stablecoin=USDC) | active 1 Jan 2027, first paid MCP ask answered |
| [7998](https://devnode.telegraphprotocol.com/api/miners/7998) | `TOKEN_SECURITY_VERIFY_GENERAL` | GoPlus token security and the chain (code, EIP-1967 slot) | [`/token/security`](https://truth.truvian.xyz/intel/token/security?token=USDC&chain=base) | active 1 Jan 2027, first paid MCP ask answered |
| [7999](https://devnode.telegraphprotocol.com/api/miners/7999) | `BLOCKCHAIN_ADDRESS_RISK_GENERAL` | GoPlus address security, OFAC-named addresses, the chain | [`/address/risk`](https://truth.truvian.xyz/intel/address/risk?address=0x8589427373D6D84E98730D7795D8f6f8731FDA16&chain=ethereum) | active 1 Jan 2027, first paid MCP ask answered |
| [8000](https://devnode.telegraphprotocol.com/api/miners/8000) | `ADDRESS_POISONING_DETECTION_GENERAL` | exact comparison with the intended address; Ethereum wallet history (Routescan) | [`/poison/check`](https://truth.truvian.xyz/intel/poison/check?address=0xd8da00000000000000000000000000000aa96045&intended_address=0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045&chain=ethereum) | active 1 Jan 2027, first paid MCP ask answered |
| [8001](https://devnode.telegraphprotocol.com/api/miners/8001) | `PAYMENT_DESTINATION_VERIFY_GENERAL` | ENS on Ethereum, the chain, GoPlus | [`/destination/verify`](https://truth.truvian.xyz/intel/destination/verify?address=0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045&recipient=vitalik.eth&chain=base) | active 1 Jan 2027, first paid MCP ask answered |
| [8002](https://devnode.telegraphprotocol.com/api/miners/8002) | `TRANSACTION_SIMULATION_GENERAL` | eth_call and eth_estimateGas on public RPCs, calldata decoded | [`/simulate/tx`](https://truth.truvian.xyz/intel/simulate/tx?chain=ethereum&transaction=from%200xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045%20to%200xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48%20value%200) | active 1 Jan 2027, first paid MCP ask answered |
| [8003](https://devnode.telegraphprotocol.com/api/miners/8003) | `TRANSACTION_SIGNING_RISK_GENERAL` | payload rules (permits, approvals, eth_sign), GoPlus spenders and sites | [`/signing/risk`](https://truth.truvian.xyz/intel/signing/risk?chain=ethereum&payload=0xabababababababababababababababababababababababababababababababab) | active 1 Jan 2027, first paid MCP ask answered |
| [8004](https://devnode.telegraphprotocol.com/api/miners/8004) | `SOURCE_OF_FUNDS_TRACE_GENERAL` | largest incoming ETH per hop (Routescan), labelled origins | [`/funds/trace`](https://truth.truvian.xyz/intel/funds/trace?subject=0x1Db3439a222C519ab44bb1144fC28167b4Fa6EE6&chain=ethereum) | active 1 Jan 2027, first paid MCP ask answered |

The live-data miners (7014 to 7033, 7052, 7056, 7064, 7065, 7067, 7068, and 6477 since 22 Dec) are one pm2 app, [`src/live/`](src/live), one intent per registration. At 22:00 UTC on 22 Dec the node's validation queue, one queue for every miner on the network, held them at positions 431 to 457. By 11:45 UTC on 24 Dec, 27 of the 31 Part 2 miners were active (21 of them validated by graded questions), 7056 was approved, 7064 and 7067 were queued, and 7068 had been resubmitted. By 21:00 UTC, 30 of the 31 were active: 7056, 7064 (4 of 5 graded) and 7068 (1 of 1 graded, after the resubmission) went live during the day, and only 7067 was still waiting. 7067 went active at 23:18 UTC (inconclusive, routable), so all 31 are active on 25 Dec. On 27 Dec two updateMiner transactions declared extra Telegraph Cascade endpoints, with the scored answers unchanged: on 7068 `/deps/lookup`, `/deps/shared`, `/deps/vendor` and `/deps/changes` (tx `0x0cba0776…acb85`), and on 7052 `/announcements`, `/io/industry`, `/io/impact`, `/io/scenarios`, `/soci/sectors` and `/soci/classify` (tx `0x76c51fd7…f8b2`). Both miners passed revalidation and were approved on 28 Dec. On 28 Dec two updateMiners on 7052 (txs `0x5642a61f…09d6` and `0xf77219a1…9dae`, the second making `/io/situation` a POST so a person's words never sit in a URL) declared `/io/situation` (a person's own words, such as "I sell apples and use FedEx", read into the industries they rely on and who relies on them, with follow-up questions instead of guesses), `/io/chain` (every order of the supply chain both ways), `/io/paths` (how a disruption in one industry reaches another, chain by chain) and `/io/spillover` (when one provider stops, the extra load and backlog on the others), all from the ABS input-output tables and the ANZSIC primary activities ([docs](docs/cascade/industry-consequences.md#11-supply-chains-situation-reading-and-spillover-added-28-dec-2026)). All 31 were active when checked on 28 Dec.

Code: [`src/registry/`](src/registry), [`src/sanctions/`](src/sanctions), [`src/cve/`](src/cve), [`src/academic/`](src/academic), [`src/filings/`](src/filings), [`src/macro/`](src/macro), [`src/ssl/`](src/ssl), [`src/dns/`](src/dns), [`src/weather/`](src/weather), [`src/emailsec/`](src/emailsec), [`src/live/`](src/live); descriptors in [`telegraph/`](telegraph). Full inventory with every transaction and hash: [`docs/SUBMISSION-PART2.md`](docs/SUBMISSION-PART2.md). Evaluation-pool material for these intents: [`evaluator/pool-registry/`](evaluator/pool-registry/README.md). MCP usage evidence (Claude Code with the Telegraph MCP): 103 paid asks with receipts on eleven UTC dates, 18 to 29 Dec, in [`telegraph/mcp-evidence/`](telegraph/mcp-evidence/README.md).

**Evaluator adapters on the current MiniCheck foundation** (registered from the same wallet, hosted at `scorer.truvian.xyz/v3/<name>/runnable`, packages at `truth.truvian.xyz/pkg/`): **1582** `SANCTIONS_SCREENING_MATCH` won the seat (26 of 30 pairs against the incumbent's 22) and held it until rival 1659 won it on 19 Dec; 1584 `CORPORATE_REGISTRY_LOOKUP` tied the incumbent 1434 at 0.90 and lost the tie-break 27 to 28; the `VENDOR_VERIFY` adapters (1583, 1629, 1630, 1704) lost to 1432 or fell below the public-pair floor. The retrained CRL v2 (1672, 1756) and sanctions v2 (1780, held-out 98.25% against the champion's 61.75%) were at first not judged: the node rejected them for its own faults (adapter RAM budget full; a missing database column). They were re-registered with identical weights on 22 Dec as **1982** and **1984**. **1982 won the sanctions seat** from 1659 (28 of 30 pairs against 25; champion since 25 Dec), and **1672** won the `CORPORATE_REGISTRY_LOOKUP` seat (27 of 30 against 2077's 24), holding it until another team's 2519 won it on 30 Dec. 1984, the same CRL weights, tied 1672 at 28 of 30 and was rejected on 28 Dec, so the incumbent, also ours, stays. On 29 Dec at 13:27 UTC another team's registration 2100 won the sanctions seat from 1982, 28 of 30 pairs against 26. Two more were registered on 29 Dec for seats with no champion. 2576 (`FINANCIAL_DATA`) ordered 9 of 15 public pairs, below the 70% floor. 2635 (`THREAT_IP_REPUTATION`) passed the public pairs (14 of 15 on our replay) but lost the hidden round to the foundation's 27 of 30. A weather adapter and a sanctions v3 were trained and not registered: neither cleared our bar on the only checks that have tracked the node. Node state read 30 Dec (`/api/wasm/<id>`). See [`evaluator/adapter-ref/`](evaluator/adapter-ref/README.md).

**Evaluation-pool material:** 1,275 attested rows in 27 batches across fifteen intents (registry, VAT and vendor onboarding, sanctions, CVE, macro, filings, academic search, DNS, on-chain balances, email authentication, beacon-chain validators, gas fees, forecast verification, vulnerability triage and company financials) and thirteen truth sources, ten for the deterministic intents (`CVE_LOOKUP_CVSS`, `SSL_VERIFICATION_CERT`, `STOCK_PRICE_US_EQUITY`, `STOCK_PRICE_ASX_EQUITY`, `CURRENCY_EXCHANGE_CONVERT`, `FX_NOW_EUR`, `FX_NOW_SEK`, `FX_NOW_CAD`, `CRYPTO_PRICE_USD`, `WEATHER_CHECK_TEMPERATURE`) and three for Telegraph Cascade intents (`URL_SCAN_VERDICT` and `GRID_POWER_PRICE_GENERAL` on 25 Dec, `THREAT_INTELLIGENCE_INDICATOR` on 26 Dec). Batch tables: [`evaluator/pool-registry/`](evaluator/pool-registry/README.md).

**Telegraph Cascade.** Seven Part 2 miners serve the shared Cascade app: 6479 (ASX announcements), 7052 (ASX share prices and `/reaction`, a share-price reaction after a dated event against the S&P/ASX 200), 7056, 7064, 7065, 7067 and 7068. Our pull request [#2](https://github.com/ace-coderr/telegraph-cascade/pull/2) on `ace-coderr/telegraph-cascade` was merged by the app's owner on 27 Dec at 17:51 UTC: the app now reads market reactions through 7052 `/reaction` on Telegraph, with Yahoo as the fallback. A second pull request, [#42](https://github.com/ace-coderr/telegraph-cascade/pull/42) (opened 29 Dec, awaiting review), adds "What the official tables say" to the app's My situation page from 7052 `/io/situation`: the ABS input-output chains for the industries a person's words name. A second Cascade app, Countersign's, calls 7052 over Telegraph for prices, `/reaction`, `/io/scenarios` and `/soci/classify`, and 7068 for `/deps/shared` (added 30 Dec, their commit 7c5c952) (see [Built on Truvian](#more-to-explore-no-wallet-needed)). Our audit of these contributions, with Telegraph tests of each miner and the gaps found: [`docs/cascade/AUDIT.md`](docs/cascade/AUDIT.md); one doc per capability in [`docs/cascade/`](docs/cascade).

---

## Eleven verbs, no wallet needed

![A desk decision: findings, cost and sources](docs/media/site-desk.jpg)

*A desk run ([`Py5ehwTL`](https://truvian.xyz/preflight?m=Py5ehwTL)): two Telegraph findings block the payment, each with its miner, and the memo shows the cost, time and budget.*

| Verb | What it is | Try it without a wallet |
| --- | --- | --- |
| **Decide** · four chain desks | One endpoint, four desks. **Token preflight** answers a trading agent's "may I buy $1,000 of this token through this pool?" with HOLD, REVIEW or REJECT after buying a security review, total supply, a wash-trading check and pool depth at $0.01 each. **Listing review** gives an exchange LIST, REVIEW or REJECT for a token, its issuer (screened against sanctions lists) and its treasury (matched to the chain within 5 basis points). **Holdings proof** checks what a fund says a custody wallet holds, on EVM chains and Solana: an overstated claim is rejected with the exact shortfall. **Settlement assurance** screens a counterparty, checks its registry record and the payer's funds, reads what a Solana token's issuer can still do (freeze, claw back, tax), and on RELEASE pays on devnet and confirms the amount arrived. *A miner once called the SQUID rug pull "Secure"; Shield's own chain read caught a supply 514 basis points off, and the token was not cleared.* | [`/preflight`](https://truvian.xyz/preflight) → **Try one**, or `POST /api/preflight` with `mode` `trade`, `listing`, `holdings` or `settlement` |
| **Resolve** · prediction markets | Before a market settles, several ranked miners from different operators are asked for the event's outcome. An answer counts only with a source that names the event, and answers are compared with each other and with the market's own result: RESOLVED, DISPUTED, TOO_EARLY or REVIEW. Every memo's digest is written to Solana devnet. Reads Polymarket and Kalshi markets. | [`/resolve`](https://truvian.xyz/resolve), [`/resolve?r=UnLKfa5v`](https://truvian.xyz/resolve?r=UnLKfa5v) |
| **Investigate and verify** · businesses and agents | **Decision investigation:** a business asks in plain words whether it may pay, sign or onboard a company; an agent reads the brief, Shield buys the sanctions screening and registry record, follows up when the record is missing or from another country, and fixed rules decide PROCEED, REVIEW or DECLINE. **Agent work verification:** any agent's deliverable is read into claims and each claim is checked against fresh Telegraph answers and the chain: ACCEPTED, INCOMPLETE, REVIEW or REJECTED. *A frontier model put USDC's supply 11.6 billion short; the chain read rejected it.* **Due diligence:** a report on a counterparty and up to three wallets, in checkable claims. | [`/api/work/wBBu-3JD`](https://truvian.xyz/api/work/wBBu-3JD), [`/api/work/4SpzhW8i`](https://truvian.xyz/api/work/4SpzhW8i), [`/api/works`](https://truvian.xyz/api/works) |
| **Sell** · four payment rails | The same checks are sold to other agents. **x402 on Base Sepolia:** $0.05 per desk run after five free runs a day. **x402 version 2 on Monad testnet:** `POST /monad/v1/ask` sells one answer to any Telegraph intent for $0.02, and `/monad/v1/diligence` sells a report for $0.10; the buyer is charged only if an answer came back. **x402 on Solana devnet:** `POST /solana/v1/ask` sells one answer for $0.02 and `/solana/v1/pretrade` a pre-trade check for $0.05, settled only after an answer came back. **Virtuals ACP on Base mainnet:** Truvian's agent sells due diligence, sells one answer to any Telegraph intent (offering `telegraphIntelligence`: the buyer sends `{intent, params}` and gets the ranked miner's answer with its receipt and node signal, no Telegraph integration of its own; books at [`/api/intelligence/ledger`](https://truvian.xyz/api/intelligence/ledger)), and evaluates other agents' deliveries, completing or rejecting the job on chain. Every sale is booked with its Telegraph cost and margin. | [`/monad/v1`](https://truvian.xyz/monad/v1), [`/monad/v1/ledger`](https://truvian.xyz/monad/v1/ledger), [`/api/business`](https://truvian.xyz/api/business) |
| **Watch** · DeFi watch agent | Every two hours an agent buys lending yields, protocol total value locked (TVL), a price, a pool's depth and a stablecoin's supply through the Monad gateway, paying for each answer in USDC on Monad, then checks each answer against the chain before using it. Its first cycles rejected a TVL answered for the wrong protocol and an "Ethereum" USDC supply that was the all-chain total, and flagged Spark paying 1.41 points more than Compound on USDC. | [`monad/runs/`](monad/runs), [`src/monad/defiWatch.ts`](src/monad/defiWatch.ts) |
| **Monitor** · enterprise watch | Continuous enterprise intelligence for the companies a business depends on. Every six hours a watch buys each company's sanctions screen, registry record, regulatory filings and news from Telegraph, compares them with the last cycle, and sends a company that became sanctioned or inactive to the decision-investigation desk, which signs a recommendation. Its first cycle (Nov 30) cleared Coinbase, Circle and Kraken and declined Garantex Europe OU, on the OFAC list and inactive in its registry. | [`/api/work/YWdtjjnQ`](https://truvian.xyz/api/work/YWdtjjnQ), [`enterprise/runs/`](enterprise/runs), [`src/shield/commerce/enterpriseWatch.ts`](src/shield/commerce/enterpriseWatch.ts) |
| **Rewrite** · creative watch | Keeps an advertiser's live ads true (ByteDance use case #06). Every six hours it buys the facts behind each ad's claims from Telegraph (lending yields, the ETH price, Base fees), checks the price against a Uniswap pool and the gas against Base's RPC, and finds the ads whose claims no longer hold. ByteDance's Seed 2.0 Lite (BytePlus ModelArk) writes new copy from the fresh facts only; it is accepted only if every number in it is one of those facts and it promises nothing forbidden. Its first cycle (Nov 30) caught a "4.5%" savings ad (Aave pays 3.04%) and a "Compound pays more than Aave" ad (2.97% against 3.04%). The campaigns are examples written for the watch, not a real advertiser's. | [`creative/runs/`](creative/runs), [`src/shield/commerce/creativeWatch.ts`](src/shield/commerce/creativeWatch.ts) |
| **Campaign** · ad campaign agent | ByteDance use case #04. Takes a real product and an objective (Aave's USDC deposits, against Compound and Spark), researches its price, competitors and market through Telegraph, plans the ads with Seed 2.0 Lite and renders each visual with Seedream 5.0 flash. Then it checks both: every number in the copy and in the text the image shows (read back by Seed) must be a researched fact, a comparison must hold against every competitor, the brief's disclosure ("Rates are variable") must be there and no forbidden promise may be. The first campaign (Nov 30) found Spark paying 4.52% against Aave's 3.04%; an earlier run that let a true but selective "higher than Compound" through is kept as superseded, and the rule now refuses it. One image that showed an invented 200.0 USDC balance was refused. | [`campaigns/`](campaigns), [`src/shield/commerce/adCampaign.ts`](src/shield/commerce/adCampaign.ts), `npm run ad-campaign` |
| **Install** · OpenClaw and Hermes | Use case #21 (with #19 and #20). An MCP server, `truvian-telegraph`, gives any MCP agent five tools: the intent list, `telegraph_ask` for any intent with the user's own key and a spend cap, the escrow balance, Truvian's preflight and memo verification. Two skills in the portable SKILL.md format tell an agent when to buy a fact and how to cite it, and run a budgeted watch that checks facts against the chain and notifies only on change. Hermes Agent 0.19 ran a real task through it on Nov 30 (gas on Base and a sanctions screen, two receipts, "do not proceed"). OpenClaw 2026.12.2 ran it for the first time on 4 Dec, in the with-and-without-Telegraph runs for #20; its watch automation was not run. | [`integrations/agents/`](integrations/agents) |
| **Answer** · five miners | **Registration 6194** serves six intents (transaction lookup, gas price, wallet balance, total supply, transfer verification, pool liquidity) from 14 EVM chains and Solana, read live over public JSON-RPC and never guessed. **Registration 6234** serves `LANGUAGE_TRANSLATION_GENERAL` on two NVIDIA-hosted models: Nemotron 3.5 Bolt names the source language and Nemotron 3.5 Super 120B translates (since 1 Dec; Riva Translate 4B, its first model, stopped answering our server on 30 Nov and scored lower in [`nvidia/econ`](nvidia/econ/README.md)). **Registrations 6266 and 6267** serve the same intent from the same code on Tencent Hunyuan HY-MT2 7B and ByteDance Seed 2.0 Lite (`TRANSLATE_BACKEND`), active since 1 Dec. 6194 has its own wallet and the three translation registrations share another, so updating a translation miner never restarts 6194's grace period. On the node's leaderboard on 5 Dec (epochs 119 to 123), Seed 6267 ranked first or second of 9 miners on `LANGUAGE_TRANSLATION_GENERAL` every epoch (first in epochs 120 and 123, score 0.997) and Hunyuan 6266 third every epoch; 6234 is not ranked yet. In the same epochs 6194 ranked first to third on transaction lookup (first in epoch 119, of 10). **Registration 6349** serves `RESEARCH_QUERY_GENERAL` for Queensland gold workings from the Geological Survey of Queensland's site record and open company reports ([`src/qldgeo/`](src/qldgeo/README.md)); it passed the node's validation on its third try on 5 Dec and Gold Rush, another team's app, asks it on every new investigation (first paid call 5 Dec, 18:15 UTC, on Day Dawn Lode: [ledger](https://oathcastcourt.duckdns.org/gold-rush/api/ledger)). | [`miner.truvian.xyz/gas?chain=base`](https://miner.truvian.xyz/gas?chain=base), [`/nvidia/health`](https://miner.truvian.xyz/nvidia/health) |
| **Referee** · evaluator track | Two **adapters** (champions from 29 Nov to 2 Dec), low-rank adaptation (LoRA) layers on Telegraph's MiniCheck foundation model that decide which of two miners' answers is better: **312** for `SMART_CONTRACT_AUDIT` (79.31% of 29 hidden pairs) and **316** for `CORPORATE_REGISTRY_LOOKUP` (76.67% of 30). Telegraph retired every adapter when it changed the foundation model on Nov 27, the earlier champions 187 and 242 included; both were retrained and won their seats back on Nov 29. On Dec 2 both seats went to challengers from one team: 668 at 100% on SMART_CONTRACT_AUDIT and 665 at 83.33% on CORPORATE_REGISTRY_LOOKUP. Plus six **truth-source descriptors** and 42 preference pairs submitted to the node's evaluation pool. | [312](https://anjoman.ai/dashboard/explore/wasm/312), [316](https://anjoman.ai/dashboard/explore/wasm/316), [`truth.truvian.xyz`](https://truth.truvian.xyz) |

### More to explore (no wallet needed)

| Feature | What it is | Where |
| --- | --- | --- |
| **Memo check** | Each memo is hashed with SHA-256 over its canonical JSON and signed under EIP-191 (the Ethereum standard for signed messages) by [`0x956a…3245`](https://etherscan.io/address/0x956aECB0b0DEfC2f2631C26ec0FF7366Ebb53245), a key that holds no funds. Change one field and verification fails. | **Verify signature** on any memo, or `POST /api/memo/verify` |
| **Signal lookup** | Every bought answer carries a signal hash the Telegraph node keeps: the miner, the intent, the answer, its $0.01 cost. | `/api/signal/<hash>`, or the node's `/engine/v1/signal/<hash>` |
| **Decision feed** | The latest decisions across the desks, the latest work memos, and the latest resolutions. | [`/api/memos`](https://truvian.xyz/api/memos), [`/api/works`](https://truvian.xyz/api/works), [`/api/resolutions`](https://truvian.xyz/api/resolutions) |
| **Live stats** | Counters and the node's own ledger for Shield's escrow. On 3 Dec, 20:24 UTC: 736 Telegraph requests and $24.60 spent of 42.00 test USDC deposited ($17.40 left), 73 preflights and 20 pre-sign checks (live figures at the link). Nearly all are our own test runs. | [`/api/stats`](https://truvian.xyz/api/stats) |
| **The books** | Revenue, Telegraph cost and margin per job, by channel (free, x402, ACP, Monad). By 5 Dec, 18:53 UTC the Monad gateway had sold 564 answers for $11.28 against $5.64 of Telegraph answers: 494 to our own DeFi watch, 68 to Steady, another Season II entry, from its own wallet, 1 to our CLI and 1 to our ERC-8004 agent. | [`/api/business`](https://truvian.xyz/api/business), [`/monad/v1/ledger`](https://truvian.xyz/monad/v1/ledger) |
| **Reusable Monad buyer** | A client any agent can import: it pays a Truvian gateway in USDC on Monad through the official x402 packages and refuses any price above a per-call cap before signing. | [`src/monad/client.ts`](src/monad/client.ts), `npx tsx src/scripts/monad-buy.ts` |
| **Specialist against general model** | Riva Translate 4B against Nemotron 3 Ultra 550B on 160 WMT23 sentences with professional references: the 550B model translates better on every pair (chrF 49.3 against 46.3); the specialist reaches about 94% of it with 6 times fewer tokens. | [`nvidia/README.md`](nvidia/README.md) |
| **Model comparison** | Four frontier models with no tools against our chain reads on the facts the desks buy. No model gave a correct live figure. A small sample: an illustration, not a rate. | [`docs/FRONTIER-COMPARISON.md`](docs/FRONTIER-COMPARISON.md) |
| **Answer reuse** | A fact bought in the last 10 minutes is reused at $0 (`SHIELD_REUSE_TTL_MS`). A failed answer is never reused. | run the same input twice on `/preflight` |
| **Agent guard** | `guard()` wraps a viem wallet so `sendTransaction` throws on a BLOCK from the pre-sign check, and when Shield cannot be reached (it fails closed). | [`src/agent/guard.ts`](src/agent/guard.ts), `npm run demo:guard` |
| **Built on Truvian** | **Acceptor** by Sireadell (another team's Season II entry, integrating with us) judges paid agent jobs under ERC-8183 with four Truvian checks; two Base Sepolia jobs settled on chain with our transfer check, one paid and one refunded. It also works the other way: in job 10 Truvian was the seller, delivering a due diligence check on Circle Internet Group, Inc., and Acceptor's judge checked it against Telegraph answers it bought itself, approved it 13 minutes later and released 9.90 test USDC to Truvian (30 Nov). **Steady** by JDollar, a Solana wallet-rescue app, confirms its rescues with Truvian's transfer verification through Telegraph: its first live rescue on Solana mainnet (30 Nov, 08:20 UTC) was checked by our miner at 08:25 UTC. | [Acceptor's proof](https://github.com/Sireadell/acceptor/tree/main/proof/truvian), [job 10](acceptor-job/README.md), [Steady's rescue](https://solscan.io/tx/2Nkmhw9Hsn3yvEtJnKC4uPKg9UGh42XhgVdmSA3UCZ6W9PpARTYHjFx1ZoXq2CQjvfMWiTJEUeZNHtWLqbg3yhH3) **Takar** by @BangdropID, a second-opinion engine for Telegraph answers, pins miner 6194 as one of two operators for token supply and pool depth on its stablecoin treasury and cross-chain settlement desks (#51, #54); at its request, since 5 Dec a supply question across all chains is answered chain by chain ([example signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x9a22e8c35c3a437f75b5d50508ef95e9b0ff760f817dd2589ec82b4dfb86afb0)). In return, Truvian Resolve asks Takar's Outcome miner (registration 6114) first on every market decision. **Osuwon** by Ace ([@_ace_won](https://x.com/_ace_won)), small Telegraph miners whose answers show their sources, limits and a hash: its Rewind reads ASX filings from our 6479 and share prices from our 7052 (24 Dec close, credited; past closes since 25 Dec), and Truvian bought supplier links from its Footing miner (registration 7039) through Telegraph on 24 Dec ([osuwon](https://github.com/ace-coderr/osuwon)). **Countersign** (Anthony), a second Telegraph Cascade app ([Countersign Cascade, Supply-Chain & Logistics Propagation Desk](https://countersign.ink/cascade.html)), calls our 7052 over Telegraph: a live four-feed median price in its Live and Detonate modes, and 7052 `/reaction` (no lookahead, close against the S&P/ASX 200) in Replay. The node's [signal record](https://devnode.telegraphprotocol.com/engine/v1/signal/0x1dea7f60e9ed724c788e2baebf2d13937933548536a1650d7cf692a133d6c631) shows 7052 answering ASX:WOW at A$36.60 for its wallet `0x56c9…2574` on 27 Dec at 16:46 UTC; its page credits "MrNetwork / Truvian (#7052 ASX Share Price)". |
| **Docs** | 20 pages: each desk, the API, how a decision is made, the sponsor use cases, payments, agent platforms, results, limits, the miners, the evaluators, self-hosting, the roadmap, and a page for investors and partners ([`/investors`](https://truvian.xyz/investors)). | [`/docs`](https://truvian.xyz/docs) |
| **Pre-sign check** | The Season I checkpoint, kept online. It is looser than the desks and keeps its Season I wording and badge. | [`/app`](https://truvian.xyz/app) |

The landing page shows the live counters, the latest signed decisions, the twelve desks in a switcher, the three tracks and the limits. `/preflight` carries the four chain desks: **Try one** fills the form with a fixture, nothing runs until **Run** is pressed, and answers stream in as they land, each with its miner, rank, cost, latency, receipt and node signal. There is no login anywhere. The three commerce desks and the Monad and Solana gateways are API-only; the Case Desk has its own page at [`/case`](https://truvian.xyz/case).

## Sponsor use cases

The commercial use cases Telegraph's team set for Season II, numbered as in their list. Only what has actually run is listed; examples and our own test runs are labelled.

![The Case Desk deciding an insurance claim](docs/media/site-case.jpg)

*The Case Desk ([truvian.xyz/case](https://truvian.xyz/case), Tencent #30, #31, #33): Hunyuan plans the facts, Telegraph miners supply them, and a claim for a hack that never happened is denied, with every answer's miner, cost and signal.*

| # | Sponsor | What runs | Record |
|---|---|---|---|
| #23 | NVIDIA | NeMo Agent Toolkit workflow (Nemotron 3 Ultra on NVIDIA-hosted NIM) buying from Telegraph through the toolkit's own `mcp_client` and our MCP server, no plugin code. Four real tasks (paying on Base, vetting a counterparty, yield research, port weather) for $0.08 test USDC, every fact with a receipt and signal. Without Telegraph the same model guessed ETH at about $3,500 (it was $1,659) or returned a template with blanks. AI Blueprints are not wired up yet. | [`integrations/nemo`](integrations/nemo/README.md) |
| #22, #25, #32, #38 | NVIDIA, Tencent, ByteDance | One translation task on three AI clouds: 160 FLORES-200 translations through Riva 4B, Nemotron 3.5 Lightning 30B and Super 120B, Nemotron 3 Ultra 550B, Hunyuan hy4 and HY-MT2 7B, and Seed 2.0 Lite, scored by chrF (matching sacrebleu), completeness, latency and cost per fulfilled task, plus routed Telegraph asks scored the same way. Seed 52.08, Ultra 550B 51.55, Super 120B 51.25 at about a quarter of the 550B's list price, HY-MT2 7B 50.41 for $0.016 per 1,000, Riva 47.89. The miner runs on any of the three clouds (`TRANSLATE_BACKEND`): miner 6234 moved to the 120B on 1 Dec, and Hunyuan HY-MT2 7B and Seed 2.0 Lite became Telegraph providers the same day (registrations 6266 and 6267, active, first paid asks answered). | [`nvidia/econ`](nvidia/econ/README.md), [NIM provider guide](nvidia/econ/REGISTER-NIM-PROVIDER.md) |
| #24, Mission 12 | NVIDIA | GPU fleet watch on DCGM fields (simulated 48 GPUs, 10 incidents + 3 benign with ground truth): rules 8/10 detected, Nemotron 3.5 Super 120B 10/10 (caught the no-mixed-precision fine-tune and PCIe replays), GPU-hours lost 529 vs 477, priced at cited RunPod/Lambda rates. Mission 12: hourly allocation on real CAISO NP15 day-ahead prices, hash-chained and re-derivable. Telegraph answers changed no diagnosis. 12 asks, $0.12. | [`gpu/`](gpu/README.md) |
| #26 | NVIDIA | Predictive maintenance on AI4I 2020 (UCI, generated by its authors, CC BY 4.0), 2,000 held-out runs: learned risk model 62/85 failures caught with 94 false alarms (tool-life rule 36/85 with 121). Nemotron 3.5 Super VL triage of a 72-alarm sample kept every alarm and named the mode right in 5/16; four Telegraph research briefs ($0.04) were off-topic and changed nothing. | [`industrial/`](industrial/README.md) |
| #27 | NVIDIA | Visual inspection of 162 DeepPCB tiles (MIT) with Nemotron 3.5 Super VL 120B and Nano Omni 30B: Super alone misses 5/84 defects and wrongly rejects 26/66 clean tiles; needing both to agree keeps 5 misses, 20 wrong rejects, holds 23 tiles; $0.0006 per tile. Telegraph has no defect-inspection intent; 8 image-integrity checks ($0.08) returned Inconclusive. | [`industrial/`](industrial/README.md) |
| #28, Mission 11 | NVIDIA | Simulated fleet (14 missions, 11 real cities) buying storm windows and route times from Telegraph mid-task under a safety and spend policy, judged against Open-Meteo and OSRM: 13/14 decisions right (baseline 12), 0 unsafe moves (baseline 2), $0.0127 per operating hour, $0.0163 per completed job, 6.5 s mean recovery; lost-sensor and revoked-spend cases tested. | [`industrial/`](industrial/README.md) |
| #17 | NVIDIA | Performance-based buying on Telegraph: the providers and node ranking for `LANGUAGE_TRANSLATION_GENERAL` read live, the same 8 FLORES-200 tasks bought by pinned ask from three other teams' providers and our three, scored by chrF. NVIDIA Nemotron (6234, not yet ranked by the node) 62.65, Hunyuan (6266) 59.59, Seed (6267) 58.51, PREFLIGHT 58.17; the node's #1 billed 8 answers with no translation and #2 failed every ask. The buyer picked 6234 by measurement. Three of the four providers that answered are ours, and 8 tasks is a small sample. 4 Dec, $0.42. | [`nvidia/market`](nvidia/market/README.md) |
| #16, #18 | NVIDIA | Specialist miner 6234 serves `LANGUAGE_TRANSLATION_GENERAL` on NVIDIA-hosted Nemotron 3.5 Super (Riva Translate 4B until 1 Dec). The specialist-against-general benchmark: Riva Translate 4B reached about 94% of Nemotron 3 Ultra 550B's chrF on 160 WMT23 sentences (46.3 against 49.3) with 6 times fewer tokens; the 550B model won every language pair. | [`nvidia/`](nvidia/README.md) |
| #52 | Ethereum | Institutional tokenised assets (also Mission 03): nine real funds on Ethereum read at finalized block 26,537,545, one signed, rebuildable memo each (mark, decision, numbered inputs, cost). 1 Dec ($0.39): bIB01/bCSPX redeem-or-exit (terminate 31 Dec); OUSG's token uses a different KYC registry than its docs; WTGXX's token name is stale; BUIDL and USTB minimums conflict across issuer pages; one miner gave ~68.9B supply for three assets (rejected). | [`tokenised/`](tokenised/README.md) |
| #50 | Ethereum | Agent intelligence marketplace: ERC-8004 registries read (Ethereum up to agent 56,829; Sepolia up to 11,509), agent capabilities mapped to Telegraph intents, x402 quotes checked against a spending policy (dry run, nothing signed), 3/3 gateway receipts verified on Monad testnet and at the node; Truvian registered as ERC-8004 agent 11510 on Ethereum Sepolia ([tx](https://sepolia.etherscan.io/tx/0x988c89cefd0d1a6bc01a2f9bb813e1b606f57c81951d90e37f1a3c6cc2cf795c), registration file at [`/agent-registration.json`](https://truvian.xyz/agent-registration.json)) and one live $0.02 x402 purchase on Monad closed the loop. | [`agent-market/`](agent-market/README.md) |
| #51 | Ethereum | Stablecoin treasury: USDC, USDT, DAI, USDS and PYUSD on Ethereum and Base. Telegraph answers (price, supply, yield, reserves, liquidity, news) checked against the chain; issuer reserve and redemption pages quoted with their dates; three example portfolios. Run of 30 Nov (31 asks, $0.28): prices and Aave yields agreed with the chain; one miner gave about 69.29B as the supply of four different coins on both chains, so all 8 answers were rejected; reserve answers citing a supply aggregator were refused; Base USDT and DAI are bridged copies; a $50k USDT holding on Base is below Tether's $100k redemption minimum. | [`treasury/`](treasury/README.md) |
| #54 | Ethereum | Cross-chain settlement: one USDC transfer costs $0.0075 on Ethereum, $0.00063 on Base, $0.00011 on OP Mainnet and $0.0021 on Arbitrum, all final in 18-19 minutes; seven real USDC transfers judged against example agreements (delivered, short-paid, reverted, wrong payee, wrong chain, not yet final, and a CCTP Base-to-Arbitrum transfer confirmed by Circle's attestation and the used nonce on Arbitrum, where a cross-chain miner said "not consistent" and was overruled by the chain). | [`settlement/`](settlement/README.md) |
| #53 | Ethereum | Evaluated agentic commerce on ERC-8183: Truvian as seller (Acceptor job 10, accepted and paid on Base Sepolia) and as evaluator of Virtuals ACP v2 jobs on Base mainnet, which emit the same ERC-8183 events: 83057 accepted, 83058 incorrect and rejected with a refund, 83059 incomplete and rejected with a refund (buyer and provider were our own demo agents). Outcomes read back from receipts into a signed file; rejections on Acceptor's contract are prepared and dry-run on a fork, not sent. | [`agentic-commerce/`](agentic-commerce/README.md) |
| #45 | P2P.org | Reward and performance assurance for P2P.org's 686 Lido validators (operator 2 in Lido's registry), over 225 epochs (30 Nov-1 Dec): 0 missed of 154,350 attestations, 99.847% of ideal against 98.234% for a 600-validator random sample, 685/685 balances reconciled to the gwei, Lido's exited count (12,233) matches the beacon chain. Telegraph effective-balance checks: 5 of 6 exact ($0.06). | [`staking/`](staking/README.md) |
| #46 | P2P.org | Allocation across ETH (native, stETH, rETH), SOL (native, mSOL), ATOM and POL with P2P.org, every input cited: real yield, exit days, concentration, P2P.org's measured performance. Telegraph yield specialists agreed with the protocols' rates; news changed no score (a claim of 12.7% Cosmos inflation was contradicted by the chain's 10.0%). $0.25. | [`staking/`](staking/README.md) |
| #47 | P2P.org | Seven real incidents reproduced from beacon data (May 2023 finality loss, Launchnodes slashing and outage, Develp, Staking Facilities, two controls): slashings, affected counts and missed proposals match the write-ups; measured loss 92-96% of what was reimbursed. Diagnosis: Hunyuan 14/17, rules 13/17, Hunyuan with Telegraph news 12/17; no false alarms. $0.14. | [`staking/`](staking/README.md) |
| #48, #49 | P2P.org | RPC assurance: 26 keyless RPC endpoints on Ethereum, Base and Arbitrum (10, 8, 8), each cycle measured for head freshness, finalized block, block/receipt/log agreement at the majority's finalized block, state reads, `eth_getLogs` limits and latency, judged against the provider majority and `src/truth`'s two-archive agreement, with pinned Telegraph miners (not ours) as a third opinion. 7 signed cycles on 30 Nov: no wrong value from any provider (84 of 84 archive checks agreed); 1RPC answered nothing after its limit; PublicNode and drpc refused state older than a minute on Arbitrum; log limits ran from 10 to 10,000 blocks; Base providers disagreed by up to 66 minutes on the finalized block. 12 of 12 answered Telegraph checks confirmed the majority ($0.18); Circle's supply miner returned the all-chain USDC total for single chains. #48: miner 6194 as an institutional data provider, ranked 6 of 15 on transaction lookup on 30 Nov (0.973 of the leader), 181 requests served by then, who asked is not known; 16 ground-truth cases prepared as evaluation material, not uploaded. | [`rpc-assurance/`](rpc-assurance/README.md), [`PROVIDER.md`](rpc-assurance/PROVIDER.md) |
| #21, #19 | OpenClaw, Hermes | MCP server `truvian-telegraph` and two SKILL.md skills, installed in Hermes Agent 0.19 and OpenClaw 2026.12.2; a real Hermes run on 30 Nov and OpenClaw's first run on 4 Dec. Not contributed upstream. | [`integrations/agents`](integrations/agents) |
| #20 | OpenClaw, Hermes | The same agent and model (gpt-4o-mini) with and without Telegraph on five real tasks, graded against the chain and OFAC's list, in Hermes 0.19 and OpenClaw 2026.12.2: 0 of 7 right without Telegraph (one invented supply figure), 3 of 7 with it (Base gas, Grinex's OFAC listing twice). One wrong supply figure came from a single Telegraph answer that the agent repeated unchecked; the failures led to fixes in the MCP server. 4 Dec, $0.07. | [`integrations/agents`](integrations/agents/README.md#verification-runs-with-and-without-telegraph-4-dec-2026-use-case-20) |
| #07 | Virtuals | `telegraphIntelligence` on ACP: any agent buys one Telegraph answer. Job 83096 on Base mainnet, $0.02, bought by our own test agent. | [`acp/runs`](acp/runs), [`/api/intelligence/ledger`](https://truvian.xyz/api/intelligence/ledger) |
| #08 | Virtuals | Independent ACP evaluation: Truvian evaluated three ACP jobs on Base mainnet before the provider was paid: 83057 correct and accepted, 83058 incorrect and rejected with a refund, 83059 incomplete and rejected with a refund (our own demo agents on both sides; the same record as #53). | [`acp/`](acp/README.md), [`agentic-commerce/`](agentic-commerce/README.md) |
| #09 | Virtuals | An intelligence business on ACP: Truvian sells `counterpartyDueDiligence` (sanctions screen and registry record bought from Telegraph, wallet balances read from the chain, signed memo) and books each sale's revenue, Telegraph cost and margin. First job 83055 on 26 Nov, $0.01, bought by our own demo buyer. | [`acp/`](acp/README.md), [`/api/business`](https://truvian.xyz/api/business) |
| #56 | Virtuals | Counterparty monitoring sold as recurring ACP jobs: each period Truvian buys fresh Telegraph sanctions and registry facts, delivers only what materially changed and opens a signed investigation when action is needed; a fact bought in the last 30 minutes is shared at no cost. On Base mainnet, $0.02 a job, 9 jobs over three periods (4-5 Dec): 8 completed, 1 delivered but refunded when our test buyer ran out of gas. Periods 2 and 3 on 5 Dec: 6 of 6 completed, margin +$0.037 (34%); a period-3 job bought nothing (facts reused), and at a daily cadence a one-company job keeps about $0.008 of $0.018. Customer and desk were our own test agents; Truvian's live agent has listed `counterpartyMonitoring` since 5 Dec. | [`acp/USE-CASES-55-56.md`](acp/USE-CASES-55-56.md), [`/api/acp/books`](https://truvian.xyz/api/acp/books) |
| #55 | Virtuals | Investigation supply chain: Truvian searches the Virtuals ACP registry (767 offerings), hires other builders' specialists, checks their work before paying and fills gaps with its own Telegraph facts. 5 Dec, job 83175 (Coinbase, Inc., $0.16): it hired CyberWareX Token Check, another builder's agent, for a $0.01 web search (job 83176), checked it and paid; the wallet specialists it tried were not hired, so Truvian screened the address on Telegraph and read the chain itself; PROCEED, memo `zID_nwws`. Margin +$0.094, most of it a $0.10 specialist budget that was kept, not returned. Four earlier outside jobs (83163-83166) were never quoted in time. Our own test agent was the customer. | [`acp/USE-CASES-55-56.md`](acp/USE-CASES-55-56.md), [`/api/acp/books`](https://truvian.xyz/api/acp/books) |
| #04, #06 | ByteDance | Ad campaign agent (Seed 2.0 Lite + Seedream, every number researched through Telegraph) and the creative watch (rewrites outdated ads; example campaigns). | [`campaigns/`](campaigns), [`creative/runs`](creative/runs) |
| #05 | ByteDance | Creative quality assurance: every Seedream image checked against its brief by fixed rules on Seed vision's reading (claims against facts bought from Telegraph, exact text, brand spelling, colours and disclosure, product, continuity), refused images regenerated with the problems named (at most twice). Measured on 15 assets for three example brands on 4 Dec: 11 refused on first pass, 7 usable after correction, review cut from 12 images to 8; caught a false "under $0.01" fee claim and an invented 8.50% rate. It did not lower cost: $0.112 per usable asset against $0.043 without QA, and 3 bad images got through. Video not checked (Seedance not activated). $0.05 of Telegraph, about $0.87 of ModelArk. | [`creative/qa`](creative/qa/README.md) |
| #35, #36, #37 | ByteDance | Localisation: the checked Aave ads and a listing into es-ES, ja-JP and pt-BR through Telegraph `LANGUAGE_TRANSLATION_GENERAL` (receipts recorded); numbers, names and the local-language disclosure must survive, Seed back-translates blind, Seedream renders the local visual and Seed vision reads it back. Run 30 Nov: 8 of 9 accepted, 3 corrections (timeouts), about $0.037 per usable asset. A catalogue monitor re-buys the facts and flags stale listings (first cycle: all current). #37 is a write-up only. | [`campaigns/localised`](campaigns/localised/README.md), [#37](docs/commerce/advertising-optimisation.md) |
| #39, #40, #41, #42, #44 | Statseeker | Network intelligence on one shared layer: a simulated retail and pharmacy estate emitting telemetry in Statseeker's REST API v2.1 shapes (cited in the README), 12 incidents with known root cause, affected services and priority (six dated to real public outages: CrowdStrike, Change Healthcare, Hurricane Milton, Square, AWS us-east-1, with Cloudflare as a confounder), a six-month history for prediction, and 9 carrier service-credit claims. Root cause: Nemotron 91.7%, rules 83.3%; impact within 25%: 100% against 58.3%. Prediction (Sep-Nov 2024, 6 failures): precursor model 4/6 warned with 0 false alarms, static threshold 3/6 with 42. Claims: Truvian's own SLA and credit engine 9/9, $711 owed of $2,851 claimed (an uptime report would have paid $1,691). Ten Telegraph fact-checks were bought ($0.10) and changed no decision. | [`statseeker/`](statseeker/README.md) |
| #43 | Statseeker | Capacity and capital allocation on the simulated estate (Statseeker cdt_port shapes): forecasts backtested on Jun-Nov 2026 (driver-aware 6.76% MAPE, 2/2 breaches; naive 16.12%), a capex-budget optimiser, plans realised on a hidden simulated future. Telegraph: the router lifecycle fact moved two stores to router refreshes (+$13,236, within $800 of the oracle); a cross-check caught an inverted exchange-rate answer. 4 asks, $0.04. | [`statseeker/capacity`](statseeker/capacity/README.md) |
| #30, #31, #33 | Tencent | Case investigator: Hunyuan (hy4) plans which facts a customer dispute, insurance claim or security alert needs, buys them from Telegraph (transaction lookup, CVE, malware and threat intelligence, fact-check, news), fixed rules flag discrepancies, Hunyuan resolves. 12 example cases on real facts (Ethereum transactions of 30 Nov, the Cetus exploit, real CVEs, the WannaCry hash): 9/12 right with Telegraph against 4/12 alone, $0.0285 per resolved case, about 74 s per case. Three runs kept; run 3 is not held out (the same cases shaped the prompts). **Live since 3 Dec as the Case Desk:** [truvian.xyz/case](https://truvian.xyz/case) and `POST /api/case`, anyone pastes a claim or alert and gets a signed memo; first live run [`dTLRmqXq`](https://truvian.xyz/case?c=dTLRmqXq): an exchange-custody claim for a hack that never happened, DENY, 69 s, $0.04 of Telegraph answers. A public [security-triage agent in Tencent Cloud ADP](https://adp.tencentcloud.com/webim_exp/#/chat/sWwWES) uses the plugin's tools: on an xz-backdoor alert it set P1 (CVE-2024-3094, CVSS 10.0, from a miner with its signal) and listed the hash no miner could rate as a gap, for $0.05. | [`cases/`](cases/README.md), [`caseDesk.ts`](src/shield/commerce/caseDesk.ts) |
| #01, #02 | Tencent | Hunyuan (hy4, through OpenRouter pinned to Tencent) is the model in decision investigation and the enterprise watch. | [memo `xgQkIGoh`](https://truvian.xyz/api/work/xgQkIGoh) (the watch declining Garantex on Hunyuan, 30 Nov), [memo `cez-LgYY`](https://truvian.xyz/api/work/cez-LgYY) |
| #03 | Tencent | Independent verification of Hunyuan agents' work on six enterprise tasks: hy4 writes each deliverable with no tools, Truvian's work verifier checks every claim against fresh Telegraph answers and the chain, recovers missing items and signs the memo. With a best-effort prompt: 2 accepted (Siemens, Wise), 3 rejected (a balance of 0 against 21.86M USDC on chain, a USDC supply 45% short, a pool 32 times too deep), 1 incomplete (Garantex, its OFAC listing recovered). With the standard prompt Hunyuan declined 5 of 6 and all 10 missing facts were recovered. No faults injected. 4 Dec, 29 answers, $0.29. | [`tencent-adp/verify`](integrations/platforms/tencent-adp/verify/README.md) |
| #13–15 | Monad | x402 gateway selling Telegraph answers and due diligence for USDC on Monad testnet; 564 asks by 5 Dec (18:53 UTC): 494 by our own DeFi watch, 68 by Steady (another Season II entry), 1 by our CLI and 1 by our ERC-8004 agent. | [`/monad/v1/ledger`](https://truvian.xyz/monad/v1/ledger) |
| Solana | Solana | x402 gateway on Solana devnet: agents pay per Telegraph answer ($0.02) or per pre-trade check ($0.05: Steady's pool liquidity, our supply miner, the mint's issuer powers). Settles only after an answer, read back on chain, capped per wallet. Eight sales so far, all our own agents paying in tUSD, a devnet test dollar: five on 1 Dec through a local run of the gateway, three on 2 Dec on the live one. | [`/solana/v1`](https://truvian.xyz/solana/v1), [`solana-pay/`](solana-pay/README.md) |
| #34 | ByteDance | Coze plugin (OpenAPI 3.0.1, seven spend-capped tools on one core, live at [`/api/platform/v1`](https://truvian.xyz/api/platform/v1)) and three workflows: supplier due diligence, ad-claim fact check, USDC payment verification. Run 1 Dec over the plugin's HTTP route: ad BLOCKED on a false USDC claim, a real Base payment released, a wrong-payee one rejected, Sovcomflot blocked; 9 answers, $0.09. Published in Coze on 2 Dec: the plugin (seven tools passing live paid asks) and the Truvian Fact Desk agent, submitted to the Coze Agent Store on 2 Dec and still in Coze's review on 3 Dec; its store page, [www.coze.com/store/agent/7714722954739597317](https://www.coze.com/store/agent/7714722954739597317), opens once Coze approves it (bot id 7714722954739597317). | [`integrations/platforms/coze`](integrations/platforms/coze/README.md) |
| #29 | Tencent | ADP plugin and three Hunyuan (hy4, served by Tencent through OpenRouter) agents: research, procurement, security, with spend caps, receipts, evidence checks and second opinions. Procurement: Siemens PROCEED, Rosoboronexport DECLINE; security: P1, three missing answers recovered; the research brief carried a wrong TVL from one miner (the check confirms a figure is cited, not that it is true). 22 answers, $0.20. Published in Tencent Cloud ADP on 2 Dec: the plugin (seven tools) and two public agents: [procurement](https://adp.tencentcloud.com/webim_exp/#/chat/QTjOCK), which screened Siemens (PROCEED) and Rosoboronexport (DECLINE) inside ADP, and [security triage](https://adp.tencentcloud.com/webim_exp/#/chat/sWwWES). | [`integrations/platforms/tencent-adp`](integrations/platforms/tencent-adp/README.md) |
| #57 | Animoca | Minds Skill "Game-Token Intelligence" (Skill parts, playbook, OpenAPI for outside apps) with a labelled set: 11/11 claim verdicts right on 8 addresses, Telegraph supply within 50 bps on 7/7, $0.03 per profile; a holder answer about the wrong token caught and now refused. Liquidity and news not yet shown end to end. [Published on the Ethoswarm Bazaar](https://amind.ai/bazaar/skills/5864B342-F36B-1410-8467-00039CE7DF11) on 2 Dec: built by a Mind from the playbook; first run inside Minds rated SAND CLEAR, supply claim TRUE, $0.03. | [`integrations/platforms/animoca-minds`](integrations/platforms/animoca-minds/README.md) |
| #58 | Alibaba | Global trade desk (also Mission 08): example supplier quotes for T-shirts, bicycles and e-bikes priced landed against the real UK and EU tariffs (HMRC API), rules of origin, ECB FX, Drewry WCI and product rules; Qwen writes the brief. The quote-only pick would have cost £3,185, £19,616 and €44,446 more (missed anti-dumping duties, failed origin rules). 27 Telegraph answers, $0.27, changed no pick; shelf prices came back null. A monitor flags a tariff preference that ends before arrival. | [`trade/`](trade/README.md) |
| M04 | Telegraph mission | Five-jurisdiction diligence pack: Payward (Kraken) entities in US-DE, GB, IE, SG and AE; Telegraph registry, sanctions, filings and news checked against GLEIF, Companies House, EDGAR, ESMA and four sanctions lists; every source hashed, versioned, signed and rebuildable with `--verify`. Pack v2: REVIEW (lapsed UAE LEI, five US filings missed by the miners); 4 failure tests pass; $0.24. | [`legal/`](legal/README.md) |
| M05 | Telegraph mission | Iran/Hormuz reported-versus-observed brief: claims from bought news checked against IMF PortWatch transits, FRED oil prices and sanctions lists, with verdict, confidence and price per claim; disagreements shown both sides. Hormuz 1.71 transits/day vs 68 earlier in 2026; agreement share 0.6; $0.053 per brief. | [`conflict/`](conflict/README.md) |
| M06 | Telegraph mission | Site days-to-impact: four example sites (Moree grain, Newman mine, Longreach cattle, Dodge City feedlot) at real towns; ECMWF and GFS plus Telegraph forecast, storm and recorded-weather answers, checked against BOM and NWS stations. 1 Dec ($0.14): 1 ACT (Longreach heat ≥ 40 °C in 5 days), 5 WATCH, 2 CLEAR; recorded weather 4/4 matched; one miner answered Newman, WA for Newman, California (not used). | [`sites/`](sites/README.md) |
| M07 | Telegraph mission | Consumer check: claim, link or listing, with a verdict, every Telegraph answer and its price ($0.02), as an embeddable widget. 1 Dec: a live OpenPhish URL came out Dangerous (one miner said safe); a PolitiFact-rated hoax and a true control both came out Unknown (no sourced, self-consistent answer); a listing price confirmed. | [`consumer-check/`](consumer-check/README.md) |
| M15 | Telegraph mission | Purchase agent: buys price and stock from Telegraph with a second opinion, reads the retailer's own feed, and dry-runs a checkout only when both are verified within budget. 1 Dec ($0.10): 1 dry-run checkout, 3 holds, one caused by a wrong stock answer (bounties #240); never purchases. | [`shopper/`](shopper/README.md) |

Not built: Visa #10, #11 and #12. Visa CLI accepts only US-issued cards, and Truvian's operator is not in the US, so no Visa payment could be made.

## Why Telegraph is essential

Without Telegraph there is no evidence to weigh, no record of who gave it, nothing to sell and no score for the miners or the adapters.

- **No Telegraph, no evidence.** Shield's own reads cover only what a chain says about itself ([`src/shield/tokenFacts.ts`](src/shield/tokenFacts.ts)). Whether code is safe, volume real, an issuer sanctioned or a company registered are Telegraph intents, bought in `runPreflight()` ([`src/shield/preflight.ts`](src/shield/preflight.ts)) and the commerce desks ([`src/shield/commerce/`](src/shield/commerce)). With no Telegraph key every purchase fails closed and every decision goes to REVIEW.
- **No Telegraph, no trail.** Each answer comes back with a signal hash the node keeps and an escrow receipt: receipt hash, payer, the paid miner's registration and the settlement epoch. The memo stores both for every answer, so a decision traces to the miner and the payment it rests on.
- **No Telegraph, no market.** Shield never picks the miner on a routed ask. The node routes each ask to its ranked miner for that intent and reports the rank it served (`served_rank`, read in [`src/shield/telegraph.ts`](src/shield/telegraph.ts)), so a bad answer is pinned on the provider that gave it.
- **No Telegraph, nothing to sell.** The Monad gateway resells Telegraph answers one at a time and returns the node's receipt with the Monad transaction ([`src/monad/routes.ts`](src/monad/routes.ts)). Its margin is the buyer's price minus what the node billed.
- **One network scores everything.** The miners exist to answer the node's questions in the fields their descriptors map ([`telegraph/truvian-miner.yaml`](telegraph/truvian-miner.yaml), [`telegraph/truvian-nvidia-miner.yaml`](telegraph/truvian-nvidia-miner.yaml), [`telegraph/truvian-hunyuan-miner.yaml`](telegraph/truvian-hunyuan-miner.yaml), [`telegraph/truvian-seed-miner.yaml`](telegraph/truvian-seed-miner.yaml)), and the adapters win or lose their seats on the node's hidden pairs ([`evaluator/`](evaluator)).

## Architecture

Since 21 Dec 2026 Truvian runs on one virtual private server (VPS), the main server, and leans on three outside layers. Until then the truth API, the Part 2 miners, the adapter executors and the ACP agent ran on a second VPS, the scorer server, which expired that day; they moved to the main server unchanged.

- **Shield** ([`src/shield`](src/shield), with [`src/monad`](src/monad)) is one Fastify app at truvian.xyz serving the pages, the desks' API and the Monad gateway.
- **The miners** run beside it under pm2 at miner.truvian.xyz: registration 6194 ([`src/miner`](src/miner)) and registrations 6234, 6266 and 6267 under `/nvidia/`, `/hunyuan/` and `/seed/`: one translation miner ([`src/nvidia`](src/nvidia)) on NVIDIA, Tencent and ByteDance models (`TRANSLATE_BACKEND`).
- **The Part 2 miners** answer at truth.truvian.xyz: the ten official-source miners as systemd units (`truvian-<name>`), and the live-data and Telegraph Cascade miners as one pm2 app, `truvian-live` ([`src/live`](src/live), port 8815).
- **The scorer services** are the truth API ([`src/truth`](src/truth)), the adapters' executors behind an on-demand gate at scorer.truvian.xyz, and the ACP agent ([`acp/`](acp)), under systemd on the main server since 21 Dec.
- **Telegraph** is the devnode, which routes, ranks, keeps signals and scores, plus Anjoman's API, which bills the escrow.
- **The chains:** 14 EVM networks and Solana read over public endpoints, Ethereum Sepolia for registrations and the escrow, Base Sepolia and Monad testnet for Shield's charges, Solana devnet for settlements and anchors, and Base mainnet for ACP jobs.

The diagrams below render on GitHub. The deeper write-ups are [`telegraph/PREFLIGHT.md`](telegraph/PREFLIGHT.md), [`telegraph/REGISTRATION.md`](telegraph/REGISTRATION.md), [`docs/COMMERCE.md`](docs/COMMERCE.md), [`evaluator/README.md`](evaluator/README.md) and [`nvidia/README.md`](nvidia/README.md).

### System overview

```mermaid
flowchart TB
  subgraph People["Judges, agents, operator"]
    direction LR
    JUDGE["Judges<br/>browser, no wallet"]
    AGENT["Agents<br/>API, x402, ACP"]
    OPER["Operator<br/>cast, by hand"]
    JUDGE ~~~ AGENT ~~~ OPER
  end

  subgraph Shield["Shield, truvian.xyz, main VPS"]
    direction LR
    API["server.ts, limits.ts<br/>pages, API<br/>5 free runs a day"]
    DESKS["preflight.ts, holdings.ts<br/>settlement.ts, resolve.ts<br/>chain desks"]
    COMM["commerce/<br/>investigate, verify<br/>diligence, books"]
    GATE["monad/<br/>x402 v2 gateway<br/>$0.02 an answer"]
    TG["telegraph.ts<br/>one routed ask per fact"]
    MEMO[("memo.ts<br/>EIP-191 memos")]
    API --> DESKS & COMM & GATE
    DESKS --> TG & MEMO
    COMM --> TG & MEMO
    GATE --> TG
  end

  subgraph Telegraph["Telegraph and Anjoman"]
    direction LR
    ANJ["Anjoman API<br/>engine ask, escrow"]
    NODE["Telegraph devnode<br/>routing, signals, scores"]
    RANKED["Ranked miners<br/>picked by the node"]
    ANJ --> NODE --> RANKED
  end

  subgraph Miners["Miners, miner.truvian.xyz, main VPS"]
    direction LR
    M1["Registration 6194<br/>six onchain intents<br/>14 EVM chains, Solana"]
    M2["Registrations 6234, 6266, 6267<br/>translation<br/>/nvidia/ /hunyuan/ /seed/"]
    WATCH["DeFi watch agent<br/>every 2 hours"]
  end

  subgraph Scorer["Scorer services, main VPS since 21 Dec"]
    direction LR
    TRUTH["Truth API<br/>two archives must agree"]
    ADAPT["Adapter executors<br/>on-demand gate"]
    ACP["ACP agent<br/>seller and evaluator"]
    TRUTH ~~~ ADAPT ~~~ ACP
  end

  subgraph Outside["Outside services"]
    direction LR
    NV["Model APIs<br/>NVIDIA Nemotron, Hunyuan via OpenRouter,<br/>Seed on ModelArk"]
    FAC["x402 facilitators<br/>payai, Monad"]
    VIRT["Virtuals ACP<br/>Base mainnet"]
    NV ~~~ FAC ~~~ VIRT
  end

  subgraph Chains["Chains"]
    direction LR
    MAIN["14 EVM networks, Solana<br/>public endpoints"]
    SEP["Ethereum Sepolia<br/>Diamond, bonds, escrow"]
    PAY["Base Sepolia, Monad testnet<br/>Shield's x402 charges"]
    DEV["Solana devnet<br/>settlements, anchors"]
    MAIN ~~~ SEP ~~~ PAY ~~~ DEV
  end

  People -- "pages and API,<br/>payment headers" --> Shield
  Shield -- "Bearer TELEGRAPH_API_KEY" --> Telegraph
  Telegraph -- "GET by intent_mapping" --> Miners
  Telegraph -- "hidden pairs,<br/>runnable batches" --> Scorer
  WATCH -- "paid asks,<br/>USDC on Monad" --> Shield
  M2 -- "model API keys" --> Outside
  Shield -- "verify and settle" --> Outside
  Scorer -- "ACP jobs" --> Outside
  Miners -. "read only" .-> Chains
  Shield -. "reads, and devnet<br/>settlements" .-> Chains
  Telegraph -- "test USDC escrow" --> Chains
  People -- "operator: register,<br/>bond, escrow deposit" --> Chains
```

**One repository, several long-running apps.** Shield, the miners, the truth API and the watch agents are TypeScript that tsx runs directly, with no build step; the ACP agent is its own package under [`acp/`](acp). The arrows join groups, and their labels name what crosses. **State.** Shield keeps the latest memos, work memos, resolutions, its counters and its books in gitignored `.shield-*.json` files; the miners and the truth API write nothing to disk; the watch writes one report per cycle to `monad/runs/`. **Keys.** The next diagram shows who holds which.

### Who holds which key

```mermaid
flowchart LR
  APIKEY["TELEGRAPH_API_KEY<br/>Shield server"] -- "routed asks,<br/>$0.01 an answer" --> ESCROW["Anjoman escrow"]
  MEMOKEY["SHIELD_MEMO_KEY<br/>Shield server"] -- "EIP-191 memo<br/>signatures only" --> MEMOS["Signed memos"]
  SOLKEY["SOLANA_DEVNET_KEY<br/>Shield server"] -- "test-token payments,<br/>memo anchors" --> DEVNET["Solana devnet"]
  BUYER["MONAD_TESTNET_KEY<br/>watch agent, test USDC"] -- "signs one payment<br/>per answer, capped" --> GATEWAY["Monad gateway"]
  GATEWAY -- "address only" --> PAYEE["MONAD_PAYTO_ADDRESS<br/>key kept off the server"]
  NVKEY["NVIDIA_API_KEY<br/>main VPS"] -- "model calls only" --> NVAPI["NVIDIA API"]
  OPS["Operator wallets<br/>by hand"] -- "bonds, registrations,<br/>escrow deposit" --> DIAMOND["Telegraph Diamond"]
  ACPKEY["ACP agent keys<br/>agent's own clone"] -- "Virtuals-only<br/>signer policy" --> VIRTUALS["ACP jobs on Base"]
  VISITOR["Visitor's own wallet<br/>browser: desks, /resolve, /case, /app"] -- "one $0.05 authorization,<br/>key never leaves" --> CHARGE["Shield's x402 charge"]
```

| Key | Lives in | Can | Can never |
| --- | --- | --- | --- |
| `TELEGRAPH_API_KEY` (Anjoman bearer key) | `/opt/truvian/.env` on the main VPS | Ask routed and pinned questions paid from the Anjoman escrow, read the escrow balance. The node bills $0.01 per answer. | Be used for a preflight whose plan is priced above $0.10, or for a new run once the day's recorded spend is within $0.04 of $5. Shield makes no deposit, withdrawal or transfer call with it. |
| `SHIELD_MEMO_KEY` | `/opt/truvian/.env` | Sign `Truvian Shield memo sha256:<hex>` under EIP-191, once per memo | Sign a transaction (the code only calls `signMessage`) or move funds: its address holds none. |
| `SOLANA_DEVNET_KEY` | `/opt/truvian/.env` | On a RELEASE, send at most 1 test token per payment on Solana devnet, and write a resolution memo's digest as a devnet memo | Touch Solana mainnet: the settlement desk and the anchor are wired to devnet only. |
| `TELEGRAPH_PAYER_KEY` (the 6194 miner wallet, [`0xCd0a…3c02`](https://sepolia.etherscan.io/address/0xcd0a2370f2dc12c1802707b7d9ab3fec891e3c02)) | `/opt/truvian/.env`, and the operator's machine | In Shield: give its address as the payee of Base Sepolia x402 charges, and sign payments to the node of at most $0.10 each, used only when a pre-sign check's API-key route fails. By hand: bonds, `updateMiner`, `registerWasm`, escrow deposits, evaluation-pool uploads. | Be used by any code in `src/` to send a transaction. |
| Translation miner wallet ([`0x72E0…db63`](https://sepolia.etherscan.io/address/0x72E01BA23b7403DEE97093F269fF4545C201db63)) | The operator's machine only | Register and bond miners 6234, 6266 and 6267, by hand | Reach any server: the miner itself holds no wallet key. |
| `MONAD_PAYTO_ADDRESS` ([`0x04b1…091A`](https://testnet.monadscan.com/address/0x04b10904205acE6A944065E972E8D6f5f8F4091A)) | The address is in `/opt/truvian/.env`; its key is not on any server | Receive the gateway's sales | Be drained through the server: there is no key there to sign with. |
| `MONAD_TESTNET_KEY` (the watch agent's buyer) | `/opt/truvian/.env` | Sign one EIP-3009 payment per answer, each refused above $0.10 before signing | Hold anything but test USDC: it is a testnet-only wallet. |
| `NVIDIA_API_KEY` | `/opt/truvian/.env` | Call the two NVIDIA models the translation miner uses | Move money or sign anything. |
| ACP agent keys | The agent's own clone, on the main server since 21 Dec (on the scorer VPS before) | Accept, deliver, complete or reject ACP jobs on Base through Virtuals' SDK, under a Virtuals-only signer policy | Sign outside that policy; it calls Shield's desks over HTTP with an internal bearer key. |
| No user key | The visitor's own browser wallet, only on `/app` | Sign one $0.05 test USDC authorization when the free runs are used | Reach Shield: no private key is ever sent, and `/preflight` loads no wallet code. |

The 6194 miner, the truth API and the adapter executors hold no key at all. On EVM chains no Truvian server broadcasts a transaction: trades are simulated, x402 payments are submitted by a facilitator, and registrations are sent by hand. The two exceptions are disclosed above: Shield's Solana devnet payments and anchors, and the ACP agent's jobs on Base.

### Preflight and Review: token to signed memo

```mermaid
flowchart TB
  IN["POST /api/preflight<br/>token + pool or issuer"] --> READ["tokenFacts.ts<br/>chain read, one block<br/>free"]
  READ --> PLAN["Plan<br/>up to 6 asks x $0.01<br/>budget $0.10"]
  PLAN --> BUY["POST /engine/ask<br/>3 at a time<br/>reused for 10 min"]
  BUY --> EVAL["evaluate(), pure<br/>no token cleared on<br/>an answer nobody checked"]
  READ -- "not a contract,<br/>nothing bought" --> EVAL
  EVAL --> MEMO["Memo<br/>sha256 + EIP-191"]
  MEMO --> PAGE["/preflight?m=id"]
  MEMO --> FEED["/api/memos"]
  MEMO --> REPLY["Agent reply<br/>or NDJSON stream"]
```

`evaluate()` is pure: the same chain read and answers always give the same findings and decision, and the thresholds (`POLICY`) are written into every memo so anyone can re-derive it. A trade plans up to four asks and a listing up to six; the treasury check is bought only on Ethereum, Polygon and Arbitrum, the chains `ONCHAIN_METRIC_VERIFY_GENERAL` accepts. Every chain fact in a memo carries the label *Truvian chain registry, not Telegraph*, so a reader can tell Shield's own reads from bought answers.

### Preflight: one paid decision, end to end

```mermaid
sequenceDiagram
  autonumber
  participant A as Agent or judge
  participant S as Shield
  participant C as Ethereum RPC
  participant T as Anjoman API<br/>and Telegraph node
  participant M as Ranked miner
  participant F as x402 facilitator

  A->>S: POST /api/preflight<br/>WETH, USDC/WETH pool<br/>$1,000
  alt a free run is left for this IP
    Note right of S: count 1 of 5 runs today
  else free runs used
    S-->>A: HTTP 402, $0.05<br/>test USDC<br/>on Base Sepolia
    A->>S: the same request<br/>with X-PAYMENT
    S->>F: verify the EIP-3009 authorization
  end
  S->>C: code, totalSupply,<br/>owner(), proxy slots<br/>at one block
  S->>T: GET /engine/escrow/balance
  Note over S,T: 4 asks x $0.01 = $0.04<br/>under the $0.10 budget<br/>the node holds $0.26<br/>per ask while it runs
  loop one ask per fact, 3 at a time
    S->>T: POST /engine/ask<br/>intent, typed params
    T->>M: routed to the<br/>ranked miner
    M-->>T: typed answer
    T-->>S: answer, signal hash<br/>$0.01 receipt from escrow
  end
  Note right of S: evaluate(), then sign the memo
  opt paid run
    S->>F: settle, only after the memo exists
  end
  S-->>A: signed memo<br/>decision<br/>/preflight?m=id
```

This is the route since Nov 21 at 08:20 UTC (pull request #22): one billed miner call per fact, each with a receipt. Admission comes before any money moves: invalid input gets HTTP 400 and uses no allowance, and a paying caller is charged only after the memo exists. An address with no contract code stops after the chain read: REJECT at $0, nothing bought.

### Sell: one paid answer on Monad, end to end

```mermaid
sequenceDiagram
  autonumber
  participant B as Buyer agent
  participant G as Monad gateway<br/>in Shield
  participant F as Monad facilitator
  participant T as Anjoman API<br/>and Telegraph node
  participant M as Ranked miner
  participant C as Monad testnet

  B->>G: POST /monad/v1/ask<br/>intent and params
  G-->>B: HTTP 402, PAYMENT-REQUIRED<br/>0.02 USDC, eip155:10143
  Note left of B: price above the cap?<br/>refuse, sign nothing
  B->>G: the same request with<br/>PAYMENT-SIGNATURE (EIP-3009)
  G->>F: verify the authorization
  F-->>G: valid, payer named
  G->>T: one routed ask<br/>from Truvian's escrow
  T->>M: routed to the ranked miner
  M-->>T: typed answer
  T-->>G: answer, signal hash<br/>escrow receipt, $0.01
  alt no answer in 100 s, or the buyer hung up
    G-->>B: error, charged false
  else an answer came back
    G->>F: settle
    F->>C: transferWithAuthorization<br/>facilitator pays the gas
    G-->>B: answer, Telegraph receipt<br/>Monad transaction
  end
  Note over G,C: every sale is booked with its<br/>Telegraph cost and the margin
```

The gateway is built on the official `@x402/core` and `@x402/evm` packages ([`src/monad/paywall.ts`](src/monad/paywall.ts)); Monad's own facilitator verifies and settles, so a buyer needs USDC only. Settlement comes last: an ask that Telegraph does not answer within 100 seconds, or whose buyer has disconnected, is never charged ([`src/monad/routes.ts`](src/monad/routes.ts)). The first paid ask settled in transaction `0x8dc5e0c4…458c` (Monad testnet block 83963040, Nov 30): 0.02 USDC for an ETH price that cost $0.01 on Telegraph.

### Watch: buy, check against the chain, then act

```mermaid
flowchart LR
  LIST["Watchlist<br/>8 facts"] --> BUY["Buy each answer<br/>POST /monad/v1/ask<br/>USDC on Monad"]
  BUY --> CHECK["chainCheck.ts<br/>read the same fact<br/>on Ethereum"]
  CHECK -- "agrees" --> USE["Reading accepted"]
  CHECK -- "disagrees, or about<br/>another subject" --> REJ["Reading rejected<br/>kept, never used"]
  USE --> RULES["findings(), pure<br/>compare with the<br/>last cycle"]
  RULES --> REPORT["Cycle report<br/>monad/runs/"]
  REJ --> REPORT
```

A miner's answer is a claim. Where the fact lives on a chain, the watch reads it there too: an ETH price against a Uniswap V3 pool's price, a pool's depth against its token balances, a token supply against `totalSupply()`, and a TVL answer against the protocol it was asked about ([`src/monad/chainCheck.ts`](src/monad/chainCheck.ts)). A chain that cannot be read leaves an answer unchecked, not rejected. `findings()` is pure, so the same readings always give the same findings ([`src/monad/defiWatch.ts`](src/monad/defiWatch.ts)).

### Answer: the node asks, the miner answers

```mermaid
sequenceDiagram
  autonumber
  participant N as Telegraph node
  participant R as Truvian miner
  participant P as Public RPC endpoints
  participant T as Truth sources
  participant L as Leaderboard

  Note right of N: pick key 0x5c50…2060<br/>on Ethereum
  N->>R: GET /tx, tx_hash and<br/>chain=ethereum<br/>from intent_mapping
  R->>P: transaction and receipt<br/>full-history endpoints<br/>in order, 3 s each
  P-->>R: receipt in<br/>block 46,147
  R-->>N: block_number 46147<br/>status, from, to, value_eth<br/>answer, receipt, provenance
  N->>T: the same question to up<br/>to three truth sources
  T-->>N: median reference value
  Note right of N: comparator: block_number only, 1 bps<br/>(seat empty on Nov 21:<br/>GENERIC judgment scores)
  N->>L: epoch score and rank for<br/>ONCHAIN_TX_LOOKUP_GENERAL
  Note over N,L: template: In which block was transaction {key} included?<br/>other tolerances: gas_price_gwei 2,500 bps,<br/>balance 100 bps, total_supply 50 bps
```

The intent's format names a comparator on `block_number`, but no comparator holds the seat: on Nov 21 at 10:13 UTC the node resolved `ONCHAIN_TX_LOOKUP_GENERAL`, `WALLET_BALANCE_CHECK_GENERAL` and `TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL` to its GENERIC judgment model (`GET /api/wasm?resolve=<INTENT>`: `served_by` GENERIC, `generic_fallback` true), which reads the stored reply as JSON with its keys sorted and only its first 512 tokens; gas price is scored by its comparator. So the default `/tx` reply is concise: the intent's fields, one answer, the receipt's outcome, gas and total fee (L1 fee included), and a provenance block naming the public endpoints and methods it was read from, the block hash, the read time and the terms those endpoints are used on (no licence held or claimed, terms of use not reviewed). `&detail=full` adds the calldata, decoded ERC-20 transfers and every fee part; an unknown hash answers `status: not_found` with the endpoints that proved it absent. The template, the question key and the comparator settings are the node's own (`GET /engine/v1/intents/<INTENT>` → `evaluation.comparator`, read Nov 21). A pruned endpoint answers null instead of an error, so the miner treats null as no evidence and keeps searching, and "not found" needs a full-history endpoint to say so, confirmed by a second ([`src/miner/txLookup.ts`](src/miner/txLookup.ts)). For supply, a symbol in parentheses after a name, as in `Bancor (BNT)`, finds the contract in a verified table or CoinGecko's token list for that chain; the name must agree, and the contract's `symbol()` must match at the block before any figure is given ([`src/miner/tokenList.ts`](src/miner/tokenList.ts), [`src/miner/holdings.ts`](src/miner/holdings.ts)).

### Preflight: what cannot clear a token

```mermaid
sequenceDiagram
  autonumber
  participant S as Shield
  participant M as Ranked miners
  participant E as evaluate()
  participant A as Agent

  S->>M: SECURITY_REVIEW_GENERAL<br/>SQUID on BNB Smart Chain
  M-->>S: verdict Secure<br/>No code, configuration, or<br/>system description was provided
  S->>E: notExamined()<br/>matches the summary
  E-->>S: security.not_examined, review
  S->>M: WASH_TRADING_DETECTION_GENERAL
  M-->>S: 0 percent, organic<br/>Insufficient data
  E-->>S: wash.not_examined, review
  S->>M: TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL
  M-->>S: 758,870,612.065 tokens
  Note right of S: chain read 800,000,000<br/>at block 134,759,947<br/>514 bps apart
  E-->>S: supply.conflict, review
  alt an ask fails, for example<br/>Payment was rejected by the facilitator
    S->>M: retry after 1 s, then after 2 s
    E-->>S: unavailable finding<br/>review, never cached
  end
  Note over S,E: an unanswered check, or an answer<br/>that examined nothing, can neither<br/>clear nor reject a token
  S-->>A: REVIEW, no blocking finding<br/>but a person must look
```

These are the answers memo `FKLfi2qT` bought on Nov 20 between 20:33:53 and 20:34:31 UTC, replayed through today's rules. The memo was decided minutes before the not-examined rules landed (commits `5f7337c` at 20:36 UTC and `4100f8a` at 20:41 UTC), so its page shows both empty answers as passes and rests its REVIEW on the supply conflict alone.

**Break it yourself.** Each case takes one click or one request. All nine documented cases are in [`telegraph/PREFLIGHT.md`](telegraph/PREFLIGHT.md#failure-cases-a-reviewer-can-reproduce); six you can trigger yourself, and the rest depend on the network failing.

| Case | How | Result |
| --- | --- | --- |
| Not a contract | **Try one:** *Not a token (vitalik.eth)*, or memo [`HnCGMGFK`](https://truvian.xyz/preflight?m=HnCGMGFK) | REJECT, nothing bought, $0 |
| Every answer failed | memos [`9AicKdEB`](https://truvian.xyz/preflight?m=9AicKdEB) (WETH) and [`OSVFy9p0`](https://truvian.xyz/preflight?m=OSVFy9p0) (SQUID), Nov 20 | REVIEW, $0: "Payment was rejected by the facilitator" on all four asks |
| Supply conflict | memo [`FKLfi2qT`](https://truvian.xyz/preflight?m=FKLfi2qT) (SQUID) | REVIEW: the supply answer is 514 bps from the chain read |
| Sanctioned issuer | **Listing review** → **Try one:** *Sanctioned issuer (Garantex)*, or memo [`WOYbyG3x`](https://truvian.xyz/preflight?m=WOYbyG3x) | REJECT on the sanctions match |
| Price impact | **Try one:** *Whale-size trade* | REVIEW: the trade is too large a share of the pool |
| Tampered memo | **Download memo (JSON)**, change any field, then send it to `POST /api/memo/verify` | `signedByThisShield: false` |

### Onboarding: read, run, pay

```mermaid
flowchart TB
  subgraph S1["Read, free, not counted"]
    direction LR
    A["Open a memo<br/>/preflight?m=id"] --> B["Verify signature<br/>POST /api/memo/verify"]
    B --> C["Resolve each answer<br/>node signal by hash"]
  end
  subgraph S2["Run, 5 free per IP per UTC day"]
    direction LR
    D["Pick a desk<br/>Token preflight<br/>or Listing review"] --> E["Try one<br/>a fixture,<br/>or any token"]
    E --> F["Run<br/>answers stream in"]
    F --> G["Signed memo<br/>with a permalink"]
  end
  subgraph S3["Pay, after the free runs"]
    direction LR
    H["HTTP 402<br/>$0.05 test USDC<br/>on Base Sepolia"] --> I["Sign EIP-3009<br/>agent key, or browser<br/>wallet on /app"]
    I --> J["Settled after the work<br/>X-PAYMENT-RESPONSE<br/>header"]
  end
  S1 -- "then" --> S2
  S2 -- "after 5 runs" --> S3
```

There is no login, so the only part of Shield's state that tracks a visitor is the per-IP counter, which lives in memory and resets at 00:00 UTC ([`src/shield/limits.ts`](src/shield/limits.ts)). On `/preflight` a used-up allowance shows the 402 message as an error: paying for a preflight is an API step, and the browser-wallet flow exists only on `/app`, for the pre-sign check.

### One decision, end to end: memo `B4k2AxbY`

On Nov 21, starting at 08:19:41 UTC, Shield decided whether a trading agent could buy $1,000 of WETH through the Uniswap V3 USDC/WETH pool [`0x88e6…5640`](https://etherscan.io/address/0x88e6A0c2dDD26FEEb64F039a2c41296FcB3f5640). It read the WETH contract [`0xC02a…6Cc2`](https://etherscan.io/address/0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2) at Ethereum block 26,462,238 (total supply 2,150,131.754), found $0.73 in the escrow, then bought four answers at $0.01 each through `POST /engine/ask`. Each signal resolves on the node with its keccak256 commitment verified, and each receipt is paid by the escrow account [`0x2947…9055`](https://devnode.telegraphprotocol.com/v1/ledger/account/0x29476125898638c8634a97fdca8994530e8c9055) and settles in epoch 30:

| Fact | Miner (served rank) | Answer | Signal | Escrow receipt |
| --- | --- | --- | --- | --- |
| Security review | NVD Keyword Review (1) | `Secure`, 0 vulnerabilities, yet three issues listed: Common Weakness Enumeration (CWE) entries 668 and 252, and a "phantom function" integration hazard | [`0x46e2f154…`](https://devnode.telegraphprotocol.com/engine/v1/signal/0x46e2f154f2856fd7bc3436d169feff5a73b79706dff24a0d42b436ab910732aa) | `0xf8e43ef6…` |
| Total supply | LiveCert (1) | 2,150,135.626, 0.0 bps from the chain read | [`0x57bb4f2b…`](https://devnode.telegraphprotocol.com/engine/v1/signal/0x57bb4f2b73514959a9baa0e61dbf9f7399054e2f78891005910986621334e190) | `0x84cf18d0…` |
| Wash trading | TxLens (3) | 0%, "inconclusive", after "Insufficient data" | [`0x12a3d4a9…`](https://devnode.telegraphprotocol.com/engine/v1/signal/0x12a3d4a9461b0d4e687dcdfe30a1e51ef2756591a28a59eb6d2e4b5e322217be) | `0x1ad16bfe…` |
| Pool depth | VerifyWire Liquidity Depth (1) | $67,634,825 | [`0xa6602489…`](https://devnode.telegraphprotocol.com/engine/v1/signal/0xa660248967ec8cf8ff536ca6895e07c3f848699eda201cda7beba4439cfdf5ef) | `0xa16fd7b3…` |

The memo says **REVIEW** after 37.4 s for $0.04, and its simulated buy was not placed. Each listed security issue is a review finding, and the wash answer examined nothing, so no token is cleared on it. Its sha256 is `ccb0f775…`, and `POST /api/memo/verify` recovers the signer `0x956a…3245` (checked Nov 21). The same request on Nov 20, memo [`63zSY25V`](https://truvian.xyz/preflight?m=63zSY25V), said HOLD under the rules before commit `5f7337c`; replayed through today's `evaluate()` it is REVIEW.

## Safety

**`evaluate()`** ([`src/shield/preflight.ts`](src/shield/preflight.ts)) is the only path from Telegraph answers to a decision. It clears a token only when every planned check answered and none raised a review or blocking finding (findings that only inform, such as an upgradeable proxy, are disclosed): a miner's verdict alone never clears anything.

- **On EVM chains Shield never sends a transaction.** The trade is simulated, and every preflight memo says `simulated: true, executed: false`. The signing in Shield is EIP-191 memo messages (`memo.ts`) and EIP-3009 payment data; facilitators submit payments. The two places a Truvian process does broadcast are disclosed: the settlement desk pays at most 1 test token on Solana devnet on a RELEASE and anchors resolution memos there, and the ACP agent completes or rejects its jobs on Base.
- **Spending limits, checked before anything is bought:** a preflight plan above $0.10 (`SHIELD_PREFLIGHT_BUDGET_USD`) is *Over budget*, and an escrow below $0.26 is *Escrow too low to buy*; both mean REVIEW with nothing bought. At most 3 asks run at once, fewer when the escrow is low. Pre-sign checks have no plan budget: they ask four intents, within the daily brakes. Shield refuses to sign an x402 payment above $0.10 (`SHIELD_MAX_PAYMENT_USDC`).
- **Free-tier brakes** ([`src/shield/limits.ts`](src/shield/limits.ts)): 3 runs per minute and 5 per UTC day per IP, 300 a day across everyone, and no new run once the day's recorded spend is within $0.04 of $5. They are checked cheapest first and reset at 00:00 UTC, and the daily totals survive a restart.
- **Input protection:** the body is validated before any allowance is used (HTTP 400 `INVALID_INPUT`). Addresses are checksummed, a trade must be above $0 and at most $1,000,000,000, and an issuer name is at most 120 characters. An address with no contract code is REJECTed at $0; an EIP-7702 delegation (an account pointing at contract code) does not count as code. A chain that does not answer gives HTTP 503 `CHAIN_UNAVAILABLE`: nothing bought, no decision.
- **Evidence protection:** the supply must agree with the chain read within 50 bps and a treasury balance within 5 bps. An answer that says it examined nothing counts as no evidence (`notExamined()`), and a failed answer is never reused. A Telegraph reply that starts `unavailable:` is never parsed as an answer, since a "$0.01" inside a payment error was once read as an ETH price ([`src/shield/server.ts`](src/shield/server.ts)).
- **Fails closed.** A check that does not answer is REVIEW, never a pass. The agent guard refuses to sign when Shield cannot be reached, unless `allowOnShieldFailure` is set ([`src/agent/guard.ts`](src/agent/guard.ts)).
- **Kill switches:** `SHIELD_PAYMENTS=off` stops charging. Removing `TELEGRAPH_API_KEY` stops every preflight purchase, and every contract then goes to REVIEW. `SHIELD_DAILY_SPEND_USD` caps a day's spend, and `pm2 stop truvian-shield` stops Shield without touching the miner.
- **Only the operator touches the chain.** The bond and `updateMiner` are sent by hand with `cast`, after a free dry run (`cast call`) and after checking the Diamond address on the [addresses page](https://anjoman.ai/docs/protocol/addresses-and-params), because a transaction to a retired Diamond succeeds and is never scored ([`telegraph/REGISTRATION.md`](telegraph/REGISTRATION.md)).
- **One known gap, in the older check.** The pre-sign check ([`src/shield/verdict.ts`](src/shield/verdict.ts)) subtracts only 10 points for an unanswered check, so two unanswered checks out of four still score 80, SAFE (report `4908ef569c`). The preflight desks do not have this gap.
- **The Monad gateway charges last.** A payment is verified before anything is bought and settled only after an answer came back; an ask Telegraph does not answer within 100 seconds (`MONAD_ASK_DEADLINE_SECONDS`), or whose buyer has disconnected, is never charged. The buyer client refuses any price above its per-call cap before signing ([`src/monad/client.ts`](src/monad/client.ts)).
- **A bought answer is a claim, not a fact.** The DeFi watch accepts an answer only if the chain agrees within a stated tolerance, and keeps a rejected answer on the record without using it ([`src/monad/chainCheck.ts`](src/monad/chainCheck.ts)).
- **A bug we shipped, and what it cost.** On Nov 30 from 01:32 to 02:30 UTC a wrong disconnect check made every paid ask on the Monad gateway hang without settling. Nobody was charged. The fix was tested both ways: a normal ask settles, and a buyer who hangs up is not charged.
- **Tests on main, Nov 30:** `npm run typecheck` and all eight suites pass: 282 live miner checks over 14 chains, 49 resolution checks, 15 commerce checks, 8 Monad checks, 6 NVIDIA checks, and the Shield, preflight and truth API suites in full. See [Run it locally](#run-it-locally).

## Mainnet readiness

- **Already on mainnet data.** Shield reads token facts from the 12 mainnets in its registry (2 testnets as well), and the miner answers from the same 14 chains.
- **One setting moves Shield's charges.** `X402_CHAIN_ID=8453` with `X402_USDC_ADDRESS` set to Base's USDC charges on Base mainnet; `/api/stats` still labels the network `base-sepolia` (hard-coded in [`src/shield/server.ts`](src/shield/server.ts)), so that label needs a code change.
- **Waits on Telegraph.** Answers are paid from an Anjoman escrow on Ethereum Sepolia; paying in real USDC needs Telegraph's mainnet escrow. `SMART_CONTRACT_AUDIT_GENERAL`, the first family both missions name, must open before it can be bought ([bounties#224](https://github.com/telegraphprotocol/bounties/issues/224)).
- **Work left before production.** Give Shield a payer and payTo key of its own: today `TELEGRAPH_PAYER_KEY` is the miner's registration wallet, which also funded the escrow. Move memos from a 100-entry JSON file to a database.
- **Monad.** `MONAD_NETWORK=eip155:143` moves the gateway to Monad mainnet, where the x402 packages already know Monad's USDC; the payee key stays off the server either way.
- **Latency.** 37 s for the one decision on the receipt route; 39 to 110 s on Nov 20's older route. Each answer takes as long as the ranked miner that serves it.

## What's real and what's simulated

| Real and live | Simulated, testnet money or self-measured |
| --- | --- |
| Telegraph answers bought through routed asks, each with a signal hash on the node and an escrow receipt | Answers are paid in **test USDC** from an Anjoman escrow on Ethereum Sepolia, and every memo says so |
| Chain reads at one block or slot on mainnets, labelled *Truvian chain registry, not Telegraph* | The trade a token preflight allows is never placed: `simulated: true, executed: false` |
| Signed memos: EIP-191 by `0x956aECB0b0DEfC2f2631C26ec0FF7366Ebb53245`, verifiable offline | Shield's x402 charges are test USDC on Base Sepolia and Monad testnet |
| Sanctions and registry answers and market outcomes, from the miners' own sources | Settlements and memo anchors are on Solana devnet, in Shield's own test tokens, at most 1 token a payment |
| Five miner registrations, 6194, 6234, 6266, 6267 and 6349, active on the Diamond [`0x72a7…a08b`](https://sepolia.etherscan.io/address/0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b) on Ethereum Sepolia | Bonds are test USDC. 6266 and 6267 are ranked since 5 Dec (Seed first or second of 9 on translation, Hunyuan third); 6234 has no rank yet; 6234 was down for some hours on 30 Nov when NVIDIA's Riva stopped answering our server |
| Thirty-one Season II Part 2 miner registrations from `0x5Eff…3a50`, all active when checked on 28 Dec, each answering from official or public sources read live | Bonds are test USDC. Most asks so far are our own: 103 paid MCP asks with receipts (18 to 29 Dec). Osuwon's Rewind, the shared Cascade app and Countersign's Cascade app are other Season II teams' apps, not outside customers |
| Adapter 1672 (`CORPORATE_REGISTRY_LOOKUP`) held a champion seat until 30 Dec; 1982 (`SANCTIONS_SCREENING_MATCH`) held one from 25 to 29 Dec | Judged on the node's own hidden pairs (27 of 30; 1982 28 of 30); seats change hands whenever a challenger wins, as 1982's did to registration 2100 on 29 Dec and 1672's to 2519 on 30 Dec |
| Two adapters, 312 and 316, champions from 29 Nov to 2 Dec, scored by the node on its own hidden pairs | Our held-out scores (92.08% and 86.67%) are on pairs we generated; the node's 79.31% and 76.67% are the ones that count. On 2 Dec another team's 668 (100%) and 665 (83.33%) replaced them; both are `superseded`. Nothing calls `SMART_CONTRACT_AUDIT_GENERAL` yet |
| The Monad gateway's sales, each a confirmed transaction on Monad testnet | Of 564 asks by 5 Dec, 18:53 UTC, 496 were bought by our own DeFi watch, CLI and ERC-8004 agent, and 68 by Steady, another Season II entry. None is an outside customer |
| The Solana gateway's sales, each a confirmed x402 payment on Solana devnet, read back before the answer is returned ([transactions](solana-pay/README.md)) | Its 8 sales (5 Telegraph answers, 3 pre-trade checks; 5 on 1 Dec through a local run of the gateway, 3 on 2 Dec on the live gateway) were bought by our own treasury agent and a live check, in a devnet test token |
| Four ACP jobs on Base mainnet in real USDC, completed or rejected on chain | All four were with Truvian's own labelled test buyer and seller, at $0.01. Its four offerings are public since 5 Dec, but Virtuals' agent search did not return it when we checked on 5 Dec |
| Acceptor's two Base Sepolia jobs judged with our transfer check, and job 10, where Acceptor's judge approved Truvian's delivery and paid it | Test USDC on Base Sepolia, one job; an integration between two Season II entries, not counted as outside adoption or revenue |
| 73 desk decisions, 20 pre-sign checks and 736 paid Telegraph requests on the live service by 3 Dec, 20:24 UTC ([`/api/stats`](https://truvian.xyz/api/stats)) | Nearly all are our own test runs; no outside wallet has paid Shield |
| The translation benchmark: 160 WMT23 sentences scored against professional references | Timings were taken from a development machine; quality and token counts do not depend on where the call is made |
| The ad campaign agent's research, ads and images (Seed and Seedream, real API calls) | Aave did not commission the campaign; it is a demonstration on a real product, and the ads are not placed anywhere |
| Telegraph answers sold on ACP through the `telegraphIntelligence` offering: job 83096 on Base mainnet, $0.02 in real USDC, ETH price from the rank-1 miner, accepted after the buyer found the answer's signal on the node ([record](acp/runs/2026-11-30T14-11-08-081Z.json)) | The buyer was Truvian's own labelled test buyer; no outside agent has bought one yet |
| NeMo Agent Toolkit agent buying from Telegraph (Nemotron on NVIDIA NIM) | Four tasks we wrote and ran ourselves, not a customer's; the preflight tool was not exercised from the toolkit and NVIDIA AI Blueprints are not wired up |
| Hermes Agent and OpenClaw running Telegraph through our MCP server | Hermes ran one task on 30 Nov with a small OpenRouter model; on 4 Dec both ran five tasks with gpt-4o-mini (3 of 7 right with Telegraph, 0 of 7 without). OpenClaw's watch automation was not run |
| Statseeker network intelligence (`statseeker/`) | The estate, devices, telemetry, carriers, agreements and claims are simulated and labelled so; real are the API shapes, the public events six incidents are dated to, and the Nemotron and Telegraph calls. The fact-check miner called real events "Unverified" and caught none of Nemotron's two wrong claims |
| Ethereum treasury and settlement (`treasury/`, `settlement/`) | The portfolios and the agreements around the real transfers are examples we wrote; the last treasury run predates a fix that groups Sky's coins for news; many news asks timed out |
| RPC assurance (`rpc-assurance/`) | 43 minutes, 7 cycles, from one IP shared with other work, so rate limits may look worse than for a dedicated client; the loop was restarted to apply fixes, so early cycles differ slightly in method |
| The case investigator's 12 cases (`cases/`) | The case documents are examples we wrote; the transactions, CVEs and events they rest on are real. The same 12 cases were used to tune the prompts, so 9/12 is not a held-out score; the fact-check miner called a real exploit and an invented hack both "Unverified" |
| The translation benchmark (`nvidia/econ`) | Miners 6266 and 6267 were registered on 1 Dec and have had one paid ask each, ours; NVIDIA's hosted endpoints are free, so NVIDIA cost figures are OpenRouter list prices for the same models; Riva has no published price and ModelArk's actual charge for Seed is unknown; latency is one call at a time on 10 tasks; four routed Telegraph asks are a sample, not a ranking; one run, not repeated |
| Localised ads and listings (`campaigns/localised`) | An example campaign Aave did not commission, placed nowhere; the Japanese listing was refused by a rule since widened and not re-run; the monitor has not yet seen a fact change; Seedream drew logo-like marks that are not Aave's logo; reports carry a SHA-256, not a wallet signature |
| The creative watch's facts, bought from Telegraph, with the ETH price and Base gas checked against the chain | Its four campaigns are examples written for the watch, not a real advertiser's ads, and the new copy is not placed anywhere |
| Telegraph tools published inside Coze (plugin, 7 tools), Tencent Cloud ADP (plugin and two public agents) and the Animoca Minds Bazaar (a skill), all on the live `/api/platform/v1` route with a daily cap per platform key | The runs so far are our own tests and our own agents; no outside user yet. The Coze Fact Desk agent's store listing is still in Coze's review. A Mind that equips the Minds skill needs its own Truvian key |
| The Case Desk at [`/case`](https://truvian.xyz/case): insurance claims, security alerts and customer disputes resolved with Telegraph facts and a signed memo | Its example cases are written by us on real, checkable facts; the first live runs (3 Dec) were ours |
| Tencent Hunyuan (hy4) as the agent model since 30 Nov: memo [`cez-LgYY`](https://truvian.xyz/api/work/cez-LgYY) | Reached through OpenRouter, pinned to Tencent as the provider, not through a Tencent Cloud account; earlier memos ran on a fallback model and say so. The model never decides |

## Tech stack

Node.js 22.23.1 on the main VPS and 26 in development; TypeScript 7.0.2 for typechecking, with tsx 4.23.5 running the sources directly (no build step); Fastify 5.11.2 (Shield, the miners, the truth API), viem 2.55.10 (JSON-RPC reads, EIP-191 and EIP-3009 signing), `@solana/web3.js` 1.99 and `@solana/spl-token` 0.4 (Solana reads, devnet settlements and anchors), `@x402/core`, `@x402/evm` and `@x402/fetch` 2.32 (the Monad gateway and its buyer), dotenv 17.4.2; the Telegraph devnode (routing, ranking, signals, scoring, evaluation pool) and Anjoman's API at backend.telegraphprotocol.com; the payai x402 facilitator (Base Sepolia) and Monad's facilitator at x402-facilitator.molandak.org; BytePlus ModelArk with ByteDance's `seed-2-0-lite-260428` (the creative watch, the ad agents and translation miner 6267); Tencent's `tencent/hy-mt2-7b` through OpenRouter, pinned to Tencent (translation miner 6266); NVIDIA's hosted API with `nvidia/nemotron-3.5-super-vl-120b-a12b` and `nvidia/nemotron-3.5-bolt-e4b` (translation miner 6234; `nvidia/riva-translate-4b-instruct-v2` until 1 Dec) and `nvidia/nemotron-3-ultra-550b-a55b` (the benchmark); Telegraph's `telegraph-wasm-baseline` kit at commit `a2f02cd` with MiniCheck-DeBERTa-v3-Large and PyTorch 2.15 (the adapters, trained on an Apple GPU); sacrebleu 2.6 (the benchmark); Virtuals' ACP SDK (the agent); public JSON-RPC endpoints listed in [`src/config/chains.ts`](src/config/chains.ts), CoinGecko's public token lists, Routescan and MetaMask's gas API (truth sources), Polymarket's and Kalshi's public APIs (resolution); Rust compiled to WebAssembly (the Season I scorer), Remotion 4 (demo video); pm2 and systemd on the main VPS (the scorer VPS's services moved there on 21 Dec), behind nginx with certbot certificates.

## Run it locally

You need Node.js 22.12 or later (the floor comes from puppeteer-core, a development dependency; production runs 22.23.1) and npm. Optional: `jq` and Foundry's `cast` (the registration runbook and evaluation-pool uploads), Python 3 (the adapter data), Go (Telegraph's go-tester for the Season I scorer, and the adapter kit's `adapterbuild`), and Rust with the `wasm32-unknown-unknown` target (the Season I scorer).

```bash
git clone https://github.com/mrnetwork0001/Truvian && cd Truvian
npm install
cp .env.example .env     # every value is optional; the table below says what each one enables
npm run shield           # Shield: http://127.0.0.1:8788/preflight and /app
npm run dev              # the miner: http://localhost:8787 (reads PORT and HOST from the shell, not .env)
npm run truth            # the truth API: http://127.0.0.1:8790
npm run nvidia-miner     # the NVIDIA translation miner: http://127.0.0.1:8796/translate (needs NVIDIA_API_KEY)
npm run defi-watch       # one DeFi watch cycle through the Monad gateway (needs MONAD_TESTNET_KEY with test USDC)
```

With no keys at all, the miner, the truth API and every free test work, and Shield serves its pages and stored memos. A preflight still runs its chain read and rejects a non-contract at $0, but every Telegraph purchase fails with *TELEGRAPH_API_KEY is not set*, so every decision is REVIEW: the fail-closed rule, working. `.env.example` ships `SHIELD_TRANSPORT=apikey`; without a key, set `SHIELD_TRANSPORT=direct` and the pre-sign check asks live miners' public endpoints for free. State goes to `.shield-stats.json`, `.shield-receipts.json` and `.shield-memos.json` in the working directory.

| Variable | What it does |
| --- | --- |
| `TELEGRAPH_API_KEY` | The Anjoman API key that pays routed asks from the account's escrow. Create one under [API keys](https://anjoman.ai/dashboard/api-keys) on the anjoman.ai dashboard; its [faucet](https://anjoman.ai/dashboard/faucet) gives test USDC on Sepolia, one claim per account every 24 hours. Required for preflights: unset, every purchase fails and every decision is REVIEW, with nothing bought. |
| `SHIELD_TRANSPORT` (`apikey`, `x402` or `direct`) | How the pre-sign check asks Telegraph. Unset: `apikey` when the key is set, else `x402` when `TELEGRAPH_PAYER_KEY` is set, else `direct` (free, real miners, labelled). x402 payments to the node have failed at settlement since Nov 17 ([bounties#214](https://github.com/telegraphprotocol/bounties/issues/214)). |
| `SHIELD_API_ROUTE`, `SHIELD_X402_ROUTE` | `SHIELD_API_ROUTE=agent` forces the older `/agent/chat` route; unset, Shield uses `/engine/ask`, one billed call per answer with a receipt. `SHIELD_X402_ROUTE=dispatcher` sends x402 asks to the node's dispatcher instead of `/engine/v1/ask`. |
| `TELEGRAPH_API_URL` (default `https://backend.telegraphprotocol.com`), `TELEGRAPH_NODE_URL` (default `https://devnode.telegraphprotocol.com`) | The Anjoman API and the Telegraph node. |
| `SHIELD_MEMO_KEY` | Signs memos under EIP-191. Use a key that holds nothing. Unset, memos are hashed but unsigned (`signature: null`). |
| `SHIELD_PREFLIGHT_BUDGET_USD` (default 0.10), `SHIELD_REUSE_TTL_MS` (default 600000) | The most one preflight may spend (above it: *Over budget*, REVIEW, nothing bought), and how long an answer is reused at $0. |
| `SHIELD_FREE_CHECKS_PER_IP` (5), `SHIELD_BURST_PER_MIN` (3), `SHIELD_DAILY_CHECK_CAP` (300), `SHIELD_DAILY_SPEND_USD` (5) | The free-tier brakes shared by checks, preflights and `/api/verify`, reset at 00:00 UTC. |
| `TELEGRAPH_PAYER_KEY` | The wallet for x402: Shield pays the node with EIP-3009 authorizations of at most `SHIELD_MAX_PAYMENT_USDC` (default 0.10), and its address is the default payTo. Unset: no x402 route, and no charging unless `SHIELD_PAYTO` is set. |
| `SHIELD_PRICE_USD` (0.05), `SHIELD_PAYTO`, `SHIELD_PAYMENTS` | Charging past the free tier with HTTP 402. `SHIELD_PAYMENTS=off` turns charging off, and a used-up allowance then answers 429. |
| `X402_CHAIN_ID` (84532), `X402_USDC_ADDRESS` (Base Sepolia USDC), `X402_FACILITATOR_URL` (payai), `X402_CHAIN` | The x402 network, token and facilitator. Charging on Base mainnet needs both `X402_CHAIN_ID=8453` and `X402_USDC_ADDRESS` set to Base's USDC. `X402_CHAIN` names the chain where the payer's balance is read when `X402_CHAIN_ID` is not 1, 8453 or 84532. |
| `SHIELD_PORT` (8788), `SHIELD_HOST` (127.0.0.1), `SHIELD_TRUST_PROXY`, `SHIELD_PUBLIC_URL` | Shield's bind address; trusting `X-Forwarded-For` unless set to `0`; the public origin used in the x402 `resource` field. |
| `SHIELD_STATS_FILE`, `SHIELD_RECEIPTS_FILE`, `SHIELD_MEMOS_FILE` | Where counters, reports and memos persist (defaults `.shield-*.json`, gitignored). |
| `SHIELD_API_KEY_CONCURRENCY` (3), `SHIELD_API_KEY_MAX_SPEND_USD` (0.3) | Anjoman jobs at once (a fourth waits for a slot; Anjoman would answer it 429), and the most the agent route may reserve per ask. |
| `PORT` (8787), `HOST` (0.0.0.0), `TRUVIAN_MINER_ID` | The miner's bind address and its `/health` id, read from the process environment only. |
| `MONAD_PAYTO_ADDRESS`, `MONAD_NETWORK` (`eip155:10143`), `MONAD_ASK_PRICE_USD` (0.02), `MONAD_DILIGENCE_PRICE_USD` (0.10), `MONAD_ASK_DEADLINE_SECONDS` (100) | The Monad gateway. Unset `MONAD_PAYTO_ADDRESS` and the `/monad/v1` routes are not registered at all. |
| `MONAD_TESTNET_KEY`, `MONAD_GATEWAY`, `MONAD_WATCH_CYCLES` (1), `MONAD_WATCH_MINUTES` (30) | A buyer key holding test USDC, for `monad-buy.ts` and the DeFi watch, and the gateway they call (default `https://truvian.xyz`). |
| `NVIDIA_API_KEY`, `NVIDIA_MINER_PORT` (8796) | The translation miner and the benchmark. Without the key the miner answers HTTP 502 `MODEL_UNAVAILABLE`. |
| `TRANSLATE_BACKEND` (`nim`, `hunyuan` or `seed`; unset is `nim`), `NIM_TRANSLATE_MODEL`, `HUNYUAN_API_KEY`, `HUNYUAN_BASE_URL`, `ARK_API_KEY` | Which cloud the translation miner runs on (6234 NVIDIA, 6266 Hunyuan, 6267 Seed) and its keys. |
| `TRUTH_PORT` (8790), `TRUTH_HOST` (127.0.0.1) | The truth API's bind address. |

The commented template is [`.env.example`](.env.example). It leaves out `SHIELD_API_ROUTE`, `SHIELD_X402_ROUTE`, `SHIELD_API_KEY_*`, `SHIELD_MAX_PAYMENT_USDC`, `SHIELD_STATS_FILE`, `SHIELD_RECEIPTS_FILE`, `TELEGRAPH_API_URL`, `X402_CHAIN` and `TRUTH_*`, which the code reads with the defaults above. Test and demo scripts also read `SHIELD_E2E`, `PREFLIGHT_LIVE`, `READINESS_SKIP_PAID`, `SHIELD_URL` and `PROBE_SETTLE`.

**Tests:**

```bash
npm run typecheck        # tsc --noEmit
npm run test:shield      # verdict engine, limiter, guard; free (SHIELD_E2E=1 adds a live run, paid when a key is set)
npm run test:preflight   # rules over answers recorded live on Nov 20, memo signing; free (PREFLIGHT_LIVE=1 is paid, about $0.08)
npm run test:truth       # truth API rules with stand-in endpoints, live archive reads, HTTP
npm run verify:truth     # each truth-source descriptor built and compared with the chain
npm run test:miner       # live public-RPC checks on all 14 chains; free
npm run test:resolve     # market resolution rules; free
npm run test:commerce    # work verification, due diligence, the ledger; free (COMMERCE_LIVE=1 is paid)
npm run test:monad       # Monad paywall price conversion and the DeFi watch rules; free
npm run test:nvidia      # NVIDIA miner language table and call plan; free
```

**On 30 Nov 2026 (`d5048ef`) all eight suites and `npm run typecheck` passed:** `test:miner` 282 checks, `test:resolve` 49, `test:commerce` 15, `test:monad` 8, `test:nvidia` 6, and `test:shield`, `test:preflight`, `test:truth` in full. The older record below is kept for its detail.

**Test status on main (`cf7de92`), Nov 21, between 09:56 and 09:58 UTC:**
- **typecheck:** exit 0, no errors.
- **test:shield:** 106 checks pass, 0 fail (`ALL CHECKS PASSED`); the live section was skipped, as it is without `SHIELD_E2E=1`.
- **test:preflight:** 39 checks pass (`all preflight tests passed`).
- **test:truth:** 25 checks pass (`ALL CHECKS PASSED`).
- **verify:truth:** 51 checks pass (`ALL CHECKS PASSED`).
- **test:miner:** `ALL CHECKS PASSED (200 passed, 0 failed, 0 skipped)`. The suite reads public endpoints and CoinGecko's lists live, so an endpoint's bad minute can show up as a failure.

`npm run readiness` boots Shield against live miners and spends test USDC whenever a Telegraph key is set; `READINESS_SKIP_PAID=1` skips only the step that pays Shield over x402. It still asserts that every check was paid over x402, which fails under `SHIELD_TRANSPORT=apikey`. It was not run for this status.

## Deploying

1. **Main server, pm2.** Since Dec 21 the main server is a new one. The repository lives at `/opt/truvian`, owned by its own Linux user, `truvian`, whose pm2 starts at boot (`pm2 startup systemd -u truvian`). Run `git pull --ff-only && npm ci` with npm 11, which wrote the lock file (npm 10's `npm ci` rejects it, and `npm install` rewrites it). Then start `deploy/ecosystem.config.cjs` (`truvian-miner`, port 8787), `deploy/ecosystem.shield.config.cjs` (`truvian-shield`, port 8788) and `deploy/ecosystem.extras.config.cjs` (`truvian-nvidia-miner` on 8798, `truvian-hunyuan-miner` on 8803, `truvian-seed-miner` on 8804, `truvian-qld-geo-miner` on 8805, `truvian-live` on 8815 (the Part 2 live-data and Telegraph Cascade miners), `truvian-defi-watch`, `truvian-enterprise-watch` and `truvian-creative-watch`), then `pm2 save`. Secrets go in `/opt/truvian/.env`, mode 600. Restart only the app whose files changed; pages and docs are static files read per request and need no restart. A move to another server also copies what git does not hold: Shield's state (`.shield-*.json`), new watch reports in `monad/runs`, `enterprise/runs` and `creative/runs`, the films in `/opt/truvian-media/films` and the media kit in `src/shield/public/media-kit`. Run one copy of Shield and of each watch at a time: Shield is the only writer of its state, and the watches pay for every cycle.
2. **nginx and TLS.** The live site files are in the repository: [`deploy/nginx-shield.conf`](deploy/nginx-shield.conf) (truvian.xyz), [`deploy/nginx-miner.conf`](deploy/nginx-miner.conf) (miner.truvian.xyz, with `/nvidia/`, `/hunyuan/`, `/seed/` and `/qld-geo/` proxied to their miners, and the Season I scorer `.wasm` files) and [`deploy/nginx-catch-all.conf`](deploy/nginx-catch-all.conf), which gives no answer for any other hostname. `/api/`, `/monad/` and `/solana/` get 300-second timeouts and no buffering, because a decision waits on the miners that serve it; `/media/` serves the films from disk, at most 6 connections per visitor. Transport Layer Security (TLS) certificates come from certbot's webroot method, which renews them without editing the site files; each file's header has the install steps.
3. **Scorer services and Part 2 miners, systemd** (on the main server since 21 Dec; units and nginx sites in [`deploy/scorer/`](deploy/scorer)). The ten official-source Part 2 miners (`truvian-<name>`), the truth API (`truvian-truth`, port 8790), the adapter gate ([`deploy/scorer/adapter-gate.py`](deploy/scorer/adapter-gate.py)), which starts an adapter's executor only when the node calls it, and the ACP agent (`truvian-acp`). The executors serve 312 and 316 at `scorer.truvian.xyz/v2/sca/runnable` and `/v2/crl/runnable`.
4. **Miner registrations** are a manual runbook ([`telegraph/REGISTRATION.md`](telegraph/REGISTRATION.md)): check the Diamond address on the [addresses page](https://anjoman.ai/docs/protocol/addresses-and-params), deploy the miner first, pin its descriptor at a commit and take its SHA-256, mint and approve test USDC for the bond, dry-run with `cast call`, then send. A new registration spends 7 days in a grace period, which is why the NVIDIA miner was registered as a second miner from its own wallet (transaction [`0x034db79c…`](https://sepolia.etherscan.io/tx/0x034db79cc61748b55c51eeceeec2be520924eec443759130d806836aef973f02)) and 6194 was left alone.
5. **Adapters.** Train with Telegraph's kit, package, check the package loads on the released foundation, serve it from an executor, then `registerWasm` with the package pinned at a commit. The node scores it on hidden pairs at its next hourly epoch. Each version's data, training log, package and result are in [`evaluator/adapter/`](evaluator/adapter) and [`evaluator/adapter-crl/`](evaluator/adapter-crl).
6. **The Monad gateway** turns on when `MONAD_PAYTO_ADDRESS` is set; only the address goes on the server. `MONAD_NETWORK=eip155:143` moves it to Monad mainnet.
7. **Production** is live at [truvian.xyz](https://truvian.xyz), [miner.truvian.xyz](https://miner.truvian.xyz), [truth.truvian.xyz](https://truth.truvian.xyz) and scorer.truvian.xyz. Nothing live depends on a development machine.
8. **First live runs.** Token preflight on the receipt route: memo [`B4k2AxbY`](https://truvian.xyz/preflight?m=B4k2AxbY), Nov 21, REVIEW in 37.4 s for $0.04. Solana settlement: memo [`sEDw0qBk`](https://truvian.xyz/preflight?m=sEDw0qBk), Nov 25, 1 test token sent and read back. First ACP job: 83055 on Base, Nov 26. First sale on Monad: `0x8dc5e0c4…458c`, Nov 30. First paid call to the NVIDIA miner through the node: receipt `0xa8f7ea0b…eeb5`, Nov 30, all four fields read.

## Repository map

```
src/shield/            Shield: server.ts (routes, admit), preflight.ts (desks, evaluate), tokenFacts.ts (chain reads),
                       telegraph.ts (routed asks, transports), memo.ts (canonical JSON, EIP-191), limits.ts,
                       receipts.ts, verdict.ts (pre-sign check), x402server.ts and x402pay.ts (charging), payer.ts,
                       types.ts, X402-NOTES.md (x402 payments to the node, measured Sep 5)
src/shield/public/     /preflight (preflight.html, preflight.js), /app (app.html, app.js, wallet.js),
                       the landing page (index.html), brand/truvian-header.png
src/shield/commerce/   the commerce desks: diligence.ts, investigate.ts, verifyWork.ts, claims.ts, service.ts, store.ts (books)
src/monad/             the Monad gateway: paywall.ts (x402 v2 on Monad), routes.ts, client.ts (reusable buyer), ledger.ts,
                       defiWatch.ts and chainCheck.ts (the DeFi watch and its checks against the chain)
src/nvidia/            the translation miner (registrations 6234, 6266, 6267): translateMiner.ts, backends.ts (NVIDIA, Hunyuan, Seed), languages.ts
nvidia/                the translation benchmark (bench/mt_bench.py, results) and its write-up
monad/runs/            the DeFi watch's cycle reports
acp/                   Truvian's Virtuals ACP agent (seller and evaluator), its runs and README
src/miner/             the miner: server.ts (routes), txLookup.ts, gasPrice.ts, holdings.ts (balance, total supply),
                       tokenList.ts (CoinGecko's token lists, cached), tokenNames.ts (does a question's name fit the token)
src/config/chains.ts   14-chain registry: endpoints in order, full-history flags, failover
src/config/tokens.ts   verified token contract addresses and names per chain
src/truth/             the truth API: server.ts, balance.ts (two archives must agree)
src/registry/ ...      the Part 2 official-source miners: registry, sanctions, cve, academic, filings, macro, ssl, dns, weather, emailsec
src/live/              the Part 2 live-data and Telegraph Cascade miners, one pm2 app (miner.ts), one module per intent
src/agent/guard.ts     viem wallet wrapper that refuses to sign on BLOCK or when Shield is unreachable
src/types/index.ts     intent payload types and IntentError (answer text on every error)
src/scripts/           test-*.ts, verify-truth-sources.ts, readiness.ts (spends test USDC), demo-guard.ts,
                       pay-check.ts (a reference x402 client), frontier-compare.ts, capture, narration and probe tools
evaluator/             truth-sources/ (6 descriptors), upload-truth-source.sh, upload-pairs.sh, adapter/ (312), adapter-crl/ (316), adapter-oer/, adapter-coa/, adapter-llm-eval/ and sla-pairs/ (pair generators, packages, runbooks)
telegraph/             PREFLIGHT.md, REGISTRATION.md, TRACK3.md (Season I), truvian-miner.yaml (registration 6194), truvian-nvidia-miner.yaml (registration 6234), truvian-hunyuan-miner.yaml (6266), truvian-seed-miner.yaml (6267),
                       truvian-miner.registered.yaml (Season I), 13 Season I scorer .wasm builds; the Part 2 miner YAMLs
                       (truvian-*-miner.yaml, served copies in served/), truth-sources/ (13 Part 2 descriptors),
                       mcp-evidence/ (the paid MCP asks with receipts)
deploy/                pm2 apps (truvian-miner, truvian-shield, and in ecosystem.extras: truvian-nvidia-miner, truvian-hunyuan-miner, truvian-seed-miner, truvian-qld-geo-miner, truvian-live, truvian-defi-watch, truvian-enterprise-watch, truvian-creative-watch), nginx sites, scorer/ (the adapter gate, systemd units, nginx sites for truth and scorer)
scorer/                the Season I Rust scorer (rank_answer), fixtures and harnesses
docs/                  INTEGRATE.md (outside-developer guide), COMMERCE.md, SUBMISSION.md, SUBMISSION-PART2.md (Part 2 inventory), cascade/ (Telegraph Cascade docs and audit), FRONTIER-COMPARISON.md, media/ (README screenshots), SEASON-II.md (network study, Sep 30), shield-build-plan.md, X drafts, social/ fliers
video/                 the Remotion projects: the Season I demo video, and the Season II demo film in video/s2/
.env.example           the environment template
```

The top level also holds `TRUVIAN_PROJECT_SPEC.md` (the Season I blueprint, first written Aug 4 and retargeted to Base on Aug 23) and `CLAUDE.md` (notes for the coding agent). The preflight's output format is the `PreflightMemo` type in [`src/shield/preflight.ts`](src/shield/preflight.ts), and [`/api/stats`](https://truvian.xyz/api/stats) shows live usage.

## Data and content policy

- **Other teams' answers are shown as they were given.** Every memo keeps each bought answer with the miner's name and id. The page inserts miner text as plain text, never as markup ([`src/shield/public/preflight.js`](src/shield/public/preflight.js)).
- **What is stored.** Memos keep the request's public fields (chain, token, pool, trade size, issuer, treasury) and the evidence. Pre-sign reports keep the chain, address, value, transaction hash and protocol. Neither stores the caller's IP address, wallet or payment details (`PreflightMemo` in [`src/shield/preflight.ts`](src/shield/preflight.ts), [`src/shield/receipts.ts`](src/shield/receipts.ts)). The per-IP counters stay in memory and reset daily; the servers' request logs (Fastify, nginx) do record client addresses, as web servers do.
- **A sanctions result is a provider's screening, not a legal finding.** It covers the lists the provider names; for Garantex, those of the United States' Office of Foreign Assets Control (OFAC), the United Nations, the European Union and the United Kingdom. A near match, a score of 0.85 or more, goes to a person.
- **A security review is an automated scan, not an audit.** The WETH answer of Nov 20 says so in its own words: "This is an automated scan of the deployed contract, not a manual audit."

## Pre-existing work and credits

- **Season I code (Aug 4 to Sep 7, 2026).** The miner's transaction and gas routes, the chain registry, the pre-sign check with its x402 client and server, the agent guard, the Rust scorer and the video project were written for Season I by the same author. Everything else was written for Season II (from Nov 1, 2026): the desks, memo signing, the Solana work, the commerce desks, the ACP agent, the Monad gateway and watch agent, the translation miners, the truth API, the truth sources and the adapters.
- **Telegraph Protocol and Anjoman** are used as deployed: the devnode, the Diamond on Ethereum Sepolia, the Anjoman API and escrow, and the test USDC token. Truvian deploys no contracts.
- **Telegraph's `telegraph-wasm-baseline` kit** (commit `a2f02cd`) and the **MiniCheck-DeBERTa-v3-Large** foundation train and package the adapters. Neither is vendored here; our patches to the kit are in [`evaluator/adapter/kit-v2.patch`](evaluator/adapter/kit-v2.patch).
- **x402** by its authors, through the official `@x402` npm packages; **Monad's** hosted facilitator and testnet USDC; the **payai** facilitator on Base Sepolia.
- **NVIDIA's** hosted models (Riva Translate 4B, Nemotron 3.5 Bolt, Lightning and Super, Nemotron 3 Ultra) through its API; the **WMT23** test set through sacrebleu, whose source and reference text is not redistributed here; 40 **FLORES-200** devtest sentences (CC BY-SA 4.0, Meta) with their references in [`nvidia/econ/data`](nvidia/econ/data).
- **Virtuals' Agent Commerce Protocol** and its SDK, used as published.
- **Data and APIs:** public JSON-RPC endpoints ([`src/config/chains.ts`](src/config/chains.ts)), CoinGecko's public token lists, Routescan's balance history, MetaMask's gas API, Polymarket's and Kalshi's public market APIs, and seven vendors' public status pages (the SLA evaluation pairs). The answers Shield buys come from other teams' miners, named in every memo.
- **Logos** in the "Runs on" row of truvian.xyz's landing page belong to their owners and are used to name the networks and services Truvian runs on.
- **Open-source npm packages** are listed in [`package.json`](package.json).

## Season I (Aug to Sep 2026)

**Truvian Shield placed 2nd in the Season I Applications track, $600**, with a judged score of 0.59 out of 1 (the winner scored 0.69). Telegraph [announced the results on X](https://x.com/Telegraphprotoc/status/2104484144684098021) on Sep 28 and described the entry as "an execution-safety checkpoint for autonomous onchain agents": before an agent signs a transaction, Shield buys four pieces of intelligence from live Telegraph miners (gas conditions, whether the counterparty's referenced transaction succeeded, the dollar value at risk, protocol liquidity) and combines them into SAFE, CAUTION or BLOCK with the evidence attached. Season II's desks grew out of that check. Season I ran on a Base Sepolia deployment whose contract is now retired. What it left behind:

- the miner `truvian-onchain-truth`, Season I registration 172, carried through every network change since and now registration 6194;
- a Rust WebAssembly scorer ([`scorer/`](scorer)) that held the `ONCHAIN_TX_LOOKUP` champion seat twice before it was beaten; its builds are in [`telegraph/`](telegraph);
- the prize-winning Shield pre-sign check, still online at [truvian.xyz/app](https://truvian.xyz/app), with its [Season I demo video](https://x.com/encrypt_wizard/status/2096818596051575158).

The Season I runbook is kept at the bottom of [`telegraph/REGISTRATION.md`](telegraph/REGISTRATION.md) for history.

## License

[Apache License 2.0](LICENSE): use, modify and distribute the code, commercially included, with an explicit patent grant; see [NOTICE](NOTICE). The Truvian name and logo are not covered by it; they belong to the author.

---

Truvian is an independent Telegraph Protocol Season II entry and is **not affiliated with Telegraph Protocol, Anjoman, Monad, NVIDIA, Virtuals or any other project named here**. Settlement runs on testnets, and test USDC has no value. Trades are simulated, and a decision is evidence for a person or an agent to act on, not financial, legal or security advice.
