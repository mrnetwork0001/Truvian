# Trade order monitor, 2026-12-01T20:23:53.320Z

> The orders are PAPER: each is the pick of the baseline decision run, treated as placed on that run's date. Everything re-read on this run (tariff, ECB, Drewry, requirement pages, Telegraph answers) is REAL.

Baseline decision run: 2026-12-01T20:23:13.304Z. Signed: `0x956aECB0b0DEfC2f2631C26ec0FF7366Ebb53245`, sha256 `de5a66ca31065320975c89490c2ca3fb47c51b2ac6972cf11dfac2c40fcb2fed`. Telegraph: 7 asks, 7 answered, $0.07.

## uk-tshirts: order BD (Supplier BD-1 (PAPER)), placed 2026-12-01

Baseline: duty 0%, USD rate 0.765958, ETA 2027-03-05, landed 1.96/unit. Now: duty 0%, USD rate 0.765958, ETA 2027-03-04.

| Severity | Topic | Change |
|---|---|---|
| info | tariff | duty unchanged at 0% |
| info | fx | USD/GBP 0.766 at order, 0.766 now (+0%): unpaid $36510 now costs +0 GBP |
| watch | timing | arrival moves from 2027-03-05 to 2027-03-04 with the latest port waiting times (48 h at Chittagong, 16.3 h at Felixstowe); need-by 2027-03-05 |
| info | freight | freight index unchanged (WCI 2026-11-26) |

News (Telegraph): Recent coverage of UK garment imports Bangladesh Vietnam tariff rules of origin 2026 includes: "India-UK FTA: Zero tariffs open UK market, but can Indian MSMEs beat China, Bangladesh and Vietnam?"

## uk-bicycles: order VN (Supplier VN-2 (PAPER)), placed 2026-12-01

Baseline: duty 2.8%, USD rate 0.765958, ETA 2027-03-02, landed 132.14/unit. Now: duty 2.8%, USD rate 0.765958, ETA 2027-03-01.

| Severity | Topic | Change |
|---|---|---|
| info | tariff | duty unchanged at 2.8% |
| act | tariff | Tariff preference (CPTPP All Members) at 2.8% ends 2026-12-31, before the order arrives (2027-03-01): confirm the rate that follows it |
| info | fx | USD/GBP 0.766 at order, 0.766 now (+0%): unpaid $47480 now costs +0 GBP |
| watch | timing | arrival moves from 2027-03-02 to 2027-03-01 with the latest port waiting times (48 h at Cat Lai, Ho Chi Minh City, 16.3 h at Felixstowe); need-by 2027-03-20 |
| info | freight | freight index unchanged (WCI 2026-11-26) |

News (Telegraph): No news articles covering UK anti-dumping duty bicycles China Cambodia circumvention 2026 were found.

## eu-ebikes: order VN (Supplier VN-3 (PAPER)), placed 2026-12-01

Baseline: duty 6%, USD rate 0.916842, ETA 2027-03-08, landed 775.65/unit. Now: duty 6%, USD rate 0.916842, ETA 2027-03-08.

| Severity | Topic | Change |
|---|---|---|
| info | tariff | duty unchanged at 6% |
| info | fx | USD/EUR 0.9168 at order, 0.9168 now (+0%): unpaid $85400 now costs +0 EUR |
| watch | requirement | Machinery Regulation (EU) 2023/1230 applies: the declaration of conformity must cite it (from 2027-01-20; order arrives 2027-03-08) |
| info | timing | arrival still 2027-03-08 (need-by 2027-03-15) |
| info | freight | freight index unchanged (WCI 2026-11-26) |

News (Telegraph): Recent coverage of EU anti-dumping countervailing duties e-bikes China 2026 includes: "'EU court ruling threatens future of European e-bike assembly'" (Bike Europe, 21 October 2026); "LEVA-EU Warns Court Ruling puts European e-bike Assembly at Risk" (Bike Biz, 20 October 2026); "Exclusive: Inside the EU’s struggle to police China's tariff circumvention" (Euronews.com, 8 June 2026); "EU extends Chi

## Summary (written by qwen/qwen3.7-plus, served by Alibaba)

**uk-tshirts (BD):** Arrival advanced to 2027-03-04, meeting the 2027-03-05 need-by date. No action needed.

**uk-bicycles (VN):** Arrival advanced to 2027-03-01, well before the 2027-03-20 need-by date. However, the 2.8% CPTPP tariff preference ends 2026-12-31, prior to arrival. Action needed: confirm the subsequent tariff rate.

**eu-ebikes (VN):** Machinery Regulation (EU) 2023/1230 applies as the order arrives 2027-03-08, after the 2027-01-20 effective date. Action needed: ensure the declaration of conformity cites this regulation.

## Every Telegraph answer bought

| Key | Intent | Params | Miner (rank) | Receipt | Signal | Cost | Result |
|---|---|---|---|---|---|---|---|
| port-felixstowe | LIVE_PORT_CONGESTION_GENERAL | `{"port":"Felixstowe"}` | 20260828 PREFLIGHT Infrastructure Signals (1) | `0x8000db3abed27289…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xf1c350447d67ea7e02ccfb40eada115d6b6d87c662cc385033b7bcb8317c6f5e) | 0.01 | `{"port":"Felixstowe","vessels_waiting":36,"wait_hours":16.3,"congestion_level":"high","as_of":"2026-12-01T20:23:59.857Z"}` |
| port-chittagong | LIVE_PORT_CONGESTION_GENERAL | `{"port":"Chittagong"}` | 20260828 PREFLIGHT Infrastructure Signals (1) | `0x02f7f5686f4f5bd2…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x1ad6f4b00ce34579acaf54844609902450ae166567e7e9981ea77b4583fb13f2) | 0.01 | `{"port":"Chittagong","vessels_waiting":48,"wait_hours":48,"congestion_level":"high","as_of":"2026-12-01T20:23:57.708Z"}` |
| news-uk-tshirts | NEWS_SEARCH_GENERAL | `{"query":"UK garment imports Bangladesh Vietnam tariff rules of origin 2026"}` | 4433 LiveCert — Sourced Answers for Agents (1) | `0xb4d534c68e267634…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xc68a12cf849604875e15c93a8b8232d71138ea6f1b005cf195e52a7d924ceaea) | 0.01 | `{"answer":"Recent coverage of UK garment imports Bangladesh Vietnam tariff rules of origin 2026 includes: \"India-UK FTA: Zero tariffs open UK market, but can I` |
| port-cat-lai-ho-chi-minh-city | LIVE_PORT_CONGESTION_GENERAL | `{"port":"Cat Lai, Ho Chi Minh City"}` | 20260828 PREFLIGHT Infrastructure Signals (1) | `0xeb0ee55aae9e099f…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x256de0927a129ddbea5eb04f4f9964080b68e06044846eccbd906e2b8969635c) | 0.01 | `{"port":"Cat Lai, Ho Chi Minh City","vessels_waiting":48,"wait_hours":48,"congestion_level":"high","as_of":"2026-12-01T20:25:20.276Z"}` |
| news-uk-bicycles | NEWS_SEARCH_GENERAL | `{"query":"UK anti-dumping duty bicycles China Cambodia circumvention 2026"}` | 4433 LiveCert — Sourced Answers for Agents (1) | `0xeb70096861390eba…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x82f4f8b38056b6186cbe68f3fa9c28925495ef1a4ad70a6a0a07ce7e45b94d05) | 0.01 | `{"answer":"No news articles covering UK anti-dumping duty bicycles China Cambodia circumvention 2026 were found.","result_count":0,"sources":["https://www.msn.c` |
| port-hamburg | LIVE_PORT_CONGESTION_GENERAL | `{"port":"Hamburg"}` | 20260828 PREFLIGHT Infrastructure Signals (1) | `0x97b196d138b1fd3f…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x38a2410d179bcdda334298441fb359d79a2ab81bb3a4d11d2508e6373da0a0e5) | 0.01 | `{"port":"Hamburg","vessels_waiting":36,"wait_hours":24.4,"congestion_level":"high","as_of":"2026-12-01T20:26:44.922Z"}` |
| news-eu-ebikes | NEWS_SEARCH_GENERAL | `{"query":"EU anti-dumping countervailing duties e-bikes China 2026"}` | 4433 LiveCert — Sourced Answers for Agents (1) | `0xcf1d8f4ad74c69fd…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x8cc202c5679602964a24cd1fdae0e2d436232bcb430d709cc66aac870b6c0c8d) | 0.01 | `{"answer":"Recent coverage of EU anti-dumping countervailing duties e-bikes China 2026 includes: \"'EU court ruling threatens future of European e-bike assembly` |
