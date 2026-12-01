# Trade profitability and market access, 2026-12-01T20:23:13.304Z

> REAL (read on this run, cited): tariff measures and rules of origin (HMRC Online Trade Tariff API; the EU tariff through its XI service), ECB reference rates, the Drewry World Container Index page, requirement pages, and every Telegraph answer (escrow receipt and signal recorded). PAPER (examples we wrote): the importers, supplier quotations, forwarder quotes, retail plans, margin policies, haulage, broker and insurance costs. Supplier names are generic; no quotation came from a real company.

Signed: `0x956aECB0b0DEfC2f2631C26ec0FF7366Ebb53245`, sha256 `ab6f95605a3f698f6933a7e2874377c96bb33969a9a474305e7f51ca55bb81df`. Telegraph: 20 asks, 20 answered, $0.2. ECB rates of 2026-12-01; Drewry WCI of 2026-11-26 (Shanghai-Rotterdam $3485/40ft; PSS $1000-1500 from 2026-12-01).

Routed Telegraph answers are **replayed** from run `trade/runs/2026-12-01T20-21-44-191Z` (bought there, with the receipts and signals shown; not bought again); asks that run did not make, such as pinned second opinions, were bought on this run. Public sources were all re-read on this run.

## UK apparel retailer: 20,000 cotton T-shirts for spring

Example UK apparel retailer (PAPER). Men's 100% cotton crew-neck T-shirt, 180 g/m2 single jersey, cut and sewn (tariff 6109100010). UK Global Tariff (HMRC). USD/GBP 0.765958 (ECB 2026-12-01; 90-day 0.7372-0.7664); Telegraph FX check: 0.7659576418813606 (agrees, 0%).

**Decision: order BD** at 8 GBP retail (plan), margin 70.66%. BD arrives 2027-03-05 with 0 days to spare before 2027-03-05, after 4 days of bought port waiting: book the earliest sailing and watch the ports; order on condition: quotation omits a fibre-composition label; add it to the purchase order.

**Intelligence ROI (Mission 08):** Telegraph $0.0783 (10 facts, shared asks split). Quote-only pick VN would really land at 42304.55 GBP; the desk's pick BD lands at 39119.36 GBP: 3185.19 GBP avoided, found in free public sources (tariff, origin rules, freight index, regulations). Bought facts changed no decision this run. What they added: 4 days of port waiting on the pick's lanes (arrival 2027-03-05, 0 days before the need-by date); a pinned second opinion on chittagong and felixstowe (no usable figure, 16.3 h; the larger figure is used); FX agrees with the ECB; no usable shelf price (no shelf price bought).

| Option | FOB | Pro-forma duty | Tariff duty | Preference | Freight/40ft (+PSS) | Landed/unit (PSS low-high) | Order total | Margin at plan | ETA (port wait) | Requirement gaps | Unpaid USD, worst 90-day FX |
|---|---|---|---|---|---|---|---|---|---|---|---|
| CN China | $2.05 | 12% | 12% (12% third-country) | no tariff preference open to this origin | $4,550 (+$1,250) | 2.00 (1.99-2.01) | 39,938.32 | 70.05% | 2027-02-23 (3.5 d)  | none | $33,250: +14.22 GBP at the 90-day high, -956.35 at the low |
| VN Vietnam | $2.18 | 0% | 12% (12% third-country) | not secured; costed at the third-country rate. 0% CPTPP All Members: not met (non-originating material from excluded heading 6006); 0% Vietnam: not met (the fabric (heading 6006) is not knitted in the exporting country) | $4,700 (+$1,250) | 2.12 (2.10-2.13) | 42,304.55 | 68.27% | 2027-02-25 (3.5 d)  | none | $35,220: +15.06 GBP at the 90-day high, -1,013.01 at the low |
| BD Bangladesh | $2.24 | 0% | 0% (0% preference) | secured 0% under Developing Countries Trading Scheme (DCTS) - Comprehensive Preferences (proof: Generalised Scheme of Preferences Form A or Origin declaration).  | $5,150 (+$1,250) | 1.96 (1.95-1.97) | 39,119.36 | 70.66% | 2027-03-05 (4 d)  | condition: quotation omits a fibre-composition label; add it to the purchase order | $36,510: +15.61 GBP at the 90-day high, -1,050.11 at the low |
| IN India | $2.4 | 0% | 0% (0% preference) | secured 0% under COMPREHENSIVE ECONOMIC AND TRADE AGREEMENT BETWEEN THE GOVERNMENT OF THE UNITED KINGDOM OF GREAT BRITAIN AND NORTHERN IRELAND AND THE GOVERNMENT OF THE REPUBLIC OF INDIA (proof: Origin declaration - Article 15 1 (a) (i) (ORD) must follow the a | $4,850 (+$1,250) | 2.07 (2.06-2.08) | 41,347.30 | 68.99% | 2027-02-16 (4 d)  | none | $38,450: +16.44 GBP at the 90-day high, -1,105.91 at the low |

Quote-only view (pro-forma duty, quoted freight, nothing else) picks **VN** at 1.84 GBP/unit.

What the public sources found:

- VN: the pro-forma's 0% (UK-Vietnam FTA (pro-forma states "0% under UKVFTA")) is 12% in the tariff (12% third-country; not secured; costed at the third-country rate. 0% CPTPP All Members: not met (non-originating material from excluded heading 6006); 0% Vietnam: not met (the fabric (heading 6006) is not knitted in the exporting country))
- VN: freight quoted 2026-11-14 excludes the carriers' PSS of $1000-$1500 per 40ft from 2026-12-01 (Drewry WCI 2026-11-26)

Shelf price (Telegraph): no shelf price bought.

News (Telegraph): Recent coverage of UK garment imports Bangladesh Vietnam tariff rules of origin 2026 from the last 30 days includes: "US Tariff proposal could raise Bangladesh’s garment import duties to 33.6%, threatening export demand" (textalks.com, 30 November 2026); "Vietnam’s $11.6 billion fabric imports limit CPTPP trade benefits as domestic textile supply falls short" (textalks.com, 7 November 2026); "UKVFTA, CPTPP agreements expand opportunities for Vietnamese exports to UK" (en.sggp.org.vn, 10 November

### Buyer brief (written by qwen/qwen3.7-plus, served by Alibaba via openrouter)

Order 20,000 T-shirts from Bangladesh. This option secures a 0% duty rate under the Developing Countries Trading Scheme, resulting in the lowest landed cost of 1.956 GBP per unit and a total order value of 39,119.36 GBP. It achieves the target margin of 70.66%. While the estimated arrival is 2027-03-05, this leaves zero days to spare before the deadline, especially after accounting for four days of port waiting. You must book the earliest sailing and monitor ports closely. A quote-only view would have incorrectly selected Vietnam, costing 42,304.55 GBP because it failed to account for the 12% third-country duty applied when origin rules were not met. By choosing Bangladesh, you avoid a loss of 3,185.19 GBP. The Bangladesh quote has a gap: it omits a fibre-composition label. You must add this requirement to the purchase order. Regarding currency, the worst-case FX exposure adds 15.61 GBP to the cost. You must still verify the Generalised Scheme of Preferences Form A or Origin declaration to prove preference eligibility. Additionally, continue watching port conditions in Chittagong and Felixstowe, as current data shows tight timing with no buffer for delays. Do not rely on the initial Vietnamese quote, which excluded carrier peak season surcharges and misapplied tariff preferences. Ensure the label requirement is contractually binding before production begins to meet UK compliance standards.

### Inputs, real or paper

| Input | Value | Basis | Source |
|---|---|---|---|
| Quantity, need-by date, planned retail, margin policy, payment terms | 20000 units by 2027-03-05; 8 GBP incl. VAT; min margin 60%; 30% deposit | PAPER | example importer |
| Haulage, broker fee, insurance rate, clearance days | 650 GBP/40ft; 95 GBP/entry; 0.3%; 3 days | PAPER | example |
| CN supplier quotation | Supplier CN-1 (PAPER): FOB $2.05, 45 days, claims 12% (third-country duty); making: cut-and-sewn, non-originating none at 0% | PAPER | example quotation |
| CN forwarder quote | $3300/40ft Ningbo-Felixstowe, quoted 2026-11-14, 32 days, 22000/40ft | PAPER | example quotation |
| VN supplier quotation | Supplier VN-1 (PAPER): FOB $2.18, 45 days, claims 0% (UK-Vietnam FTA (pro-forma states "0% under UKVFTA")); making: cut-and-sewn, non-originating 6006 at 41% | PAPER | example quotation |
| VN forwarder quote | $3450/40ft Cat Lai, Ho Chi Minh City-Felixstowe, quoted 2026-11-14, 34 days, 22000/40ft | PAPER | example quotation |
| BD supplier quotation | Supplier BD-1 (PAPER): FOB $2.24, 45 days, claims 0% (DCTS comprehensive preferences); making: cut-and-sewn, non-originating 6006 at 44% | PAPER | example quotation |
| BD forwarder quote | $3900/40ft Chittagong-Felixstowe, quoted 2026-11-14, 42 days, 22000/40ft | PAPER | example quotation |
| IN supplier quotation | Supplier IN-1 (PAPER): FOB $2.4, 40 days, claims 0% (UK-India CETA); making: cut-and-sewn, non-originating none at 0% | PAPER | example quotation |
| IN forwarder quote | $3600/40ft Nhava Sheva-Felixstowe, quoted 2026-11-14, 30 days, 22000/40ft | PAPER | example quotation |
| CN tariff 6109100010 | 12% (12% third-country) | REAL | [link](https://www.trade-tariff.service.gov.uk/commodities/6109100010) |
| VN tariff 6109100010 | 12% (12% third-country) | REAL | [link](https://www.trade-tariff.service.gov.uk/commodities/6109100010) |
| BD tariff 6109100010 | 0% (0% preference) | REAL | [link](https://www.trade-tariff.service.gov.uk/commodities/6109100010) |
| IN tariff 6109100010 | 0% (0% preference) | REAL | [link](https://www.trade-tariff.service.gov.uk/commodities/6109100010) |
| VN rules of origin | not secured; costed at the third-country rate. 0% CPTPP All Members: not met (non-originating material from excluded heading 6006); 0% Vietnam: not met (the fabric (heading 6006) is not knitted in the exporting country) | REAL | [link](https://www.trade-tariff.service.gov.uk/api/v2/rules_of_origin_schemes/6109100010/VN) |
| BD rules of origin | secured 0% under Developing Countries Trading Scheme (DCTS) - Comprehensive Preferences (proof: Generalised Scheme of Preferences Form A or Origin declaration).  | REAL | [link](https://www.trade-tariff.service.gov.uk/api/v2/rules_of_origin_schemes/6109100010/BD) |
| IN rules of origin | secured 0% under COMPREHENSIVE ECONOMIC AND TRADE AGREEMENT BETWEEN THE GOVERNMENT OF THE UNITED KINGDOM OF GREAT BRITAIN AND NORTHERN IRELAND AND THE GOVERNMENT OF THE REPUBLIC OF INDIA (proof: Origin declaration - Article 15 1 (a) (i) (ORD) must follow the appropriate prescribed structure as set out in Annex B (Origin Declaration Template) or Certificate of origin - Article 15 1 (a) (ii) (ORD) must follow the appropriate prescribed structure as set out in Annex C (Certificate of Origin Template) or importer’s knowledge under article 15 1 (a) (iii) ORD). 9.6% Developing Countries Trading Scheme (DCTS) - Standard Preferences: met | REAL | [link](https://www.trade-tariff.service.gov.uk/api/v2/rules_of_origin_schemes/6109100010/IN) |
| USD/GBP | 0.765958 on 2026-12-01; 90-day range 0.7372-0.7664 | REAL | [link](https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist-90d.xml) |
| Freight index and PSS | WCI 2026-11-26: Shanghai-Rotterdam $3485/40ft; PSS $1000-1500 from 2026-12-01 | REAL | [link](https://www.drewry.co.uk/supply-chain-advisors/supply-chain-expertise/world-container-index-assessed-by-drewry) |
| Textile Products (Labelling and Fibre Composition) Regulations 2012 | Enforcement in the UK of Regulation (EU) No 1007/2011 on textile fibre names and related labelling and marking of the fibre composition of textile products. | REAL | [link](https://www.legislation.gov.uk/uksi/2012/1102/made) |
| VAT rate | 20% | REAL | tariff VAT measure (standard rate) on 6109100010 |
| Telegraph: Vessels waiting and average wait at Ningbo port | {"port":"Ningbo-Zhoushan","vessels_waiting":null,"wait_hours":36,"congestion_level":"high","as_of":"2026-12-01T18:16:26.361Z"} | REAL | [link](https://devnode.telegraphprotocol.com/engine/v1/signal/0x190f8614544ce73cfc9fba8780916e74db1ba70309ef99ebbd6c27b2d9810f8d) |
| Telegraph: Vessels waiting and average wait at Cat Lai, Ho Chi Minh City port | {"port":"Cat Lai","vessels_waiting":null,"wait_hours":36,"congestion_level":"high","as_of":"2026-12-01T18:16:28.870Z"} | REAL | [link](https://devnode.telegraphprotocol.com/engine/v1/signal/0x1b9207c02aee5f4baaa6b32735a2ee3e6113545ec3b834d412f4ac05f8827181) |
| Telegraph: Vessels waiting and average wait at Chittagong port | {"port":"Chittagong","vessels_waiting":48,"wait_hours":48,"congestion_level":"high","as_of":"2026-12-01T18:16:52.601Z"} | REAL | [link](https://devnode.telegraphprotocol.com/engine/v1/signal/0x663584b771f5c222526e5291f34b78711e392858700131e5905953e31859e113) |
| Telegraph: Vessels waiting and average wait at Nhava Sheva port | {"port":"Nhava Sheva","vessels_waiting":48,"wait_hours":48,"congestion_level":"high","as_of":"2026-12-01T18:17:08.674Z"} | REAL | [link](https://devnode.telegraphprotocol.com/engine/v1/signal/0xd605cb6549a3ed1ec7b7f7b31bbbb1222d8fcc106f08d09cddf7380274a1723e) |
| Telegraph: Vessels waiting and average wait at Felixstowe port | {"port":"Felixstowe","vessels_waiting":2,"wait_hours":48,"congestion_level":"moderate","as_of":"2026-12-01T18:17:20.594Z"} | REAL | [link](https://devnode.telegraphprotocol.com/engine/v1/signal/0xf3f4b8d4972bd85d487dfaeb8dbb64eb1d6a238f0eb76567d37f6605337fc1c4) |
| Telegraph: Convert 41000 USD to GBP | {"converted_amount":31404.263317135785} | REAL | [link](https://devnode.telegraphprotocol.com/engine/v1/signal/0x01c7004fd4332d1c9a3ffbd62331af34da6a2fd2028cda06988d0a368a65437f) |
| Telegraph: Current price of men's plain white cotton crew neck t-shirt at Primark UK | {"price":null,"currency":"£","product":"\"men's plain white cotton crew neck t-shirt\" men's plain white cotton crew neck t-shirt men's plain white cotton crew neck t-shirt Primark UK","store":"Primar | REAL | [link](https://devnode.telegraphprotocol.com/engine/v1/signal/0x190f819b53e34ebce8be5c0337042b38576dde000b3fb9d1262f943f503bdc47) |
| Telegraph: News: UK garment imports Bangladesh Vietnam tariff rules of origin 2026 | {"answer":"Recent coverage of UK garment imports Bangladesh Vietnam tariff rules of origin 2026 from the last 30 days includes: \"US Tariff proposal could raise Bangladesh’s garment import duties to 3 | REAL | [link](https://devnode.telegraphprotocol.com/engine/v1/signal/0x9d96891f13cbe3d1d776b047748e16dddaba1515381ceef807ebf2e3ee59264b) |
| Telegraph: Second opinion (pinned miner 20260828, rank 1 in epoch 96): vessels waiting and average wait at Chittagong port | {"port":"Chittagong","vessels_waiting":null,"wait_hours":null,"congestion_level":null,"as_of":"2026-12-01T20:21:51.543Z"} | REAL | [link](https://devnode.telegraphprotocol.com/engine/v1/signal/0x145ebad6d7895e6991455597f17b1323c929ba72c2583368ec93248e66517257) |
| Telegraph: Second opinion (pinned miner 20260828, rank 1 in epoch 96): vessels waiting and average wait at Felixstowe port | {"port":"Felixstowe","vessels_waiting":null,"wait_hours":16.3,"congestion_level":null,"as_of":null} | REAL | [link](https://devnode.telegraphprotocol.com/engine/v1/signal/0x6a6b038163251ed6f816adb68fed0a80ec4dda7170c2b97f10dfb7f8657a1c21) |

## UK bike retailer: 400 hybrid bicycles

Example UK bicycle retailer (PAPER). Hybrid bicycle, aluminium frame, ball bearings, shipped 85% assembled (tariff 8712003090; 8712003020 when consigned from Cambodia). UK Global Tariff (HMRC). USD/GBP 0.765958 (ECB 2026-12-01; 90-day 0.7372-0.7664); Telegraph FX check: 0.7659576418813606 (agrees, 0%).

**Decision: order VN** at 449 GBP retail (plan), margin 64.69%. Tariff preference (CPTPP All Members) at 2.8% ends 2026-12-31, before the goods arrive (2027-03-02): the rate after it must be confirmed.

**Intelligence ROI (Mission 08):** Telegraph $0.0633 (9 facts, shared asks split). Quote-only pick KH would really land at 72470.54 GBP; the desk's pick VN lands at 52854.45 GBP: 19616.09 GBP avoided, found in free public sources (tariff, origin rules, freight index, regulations). Bought facts changed no decision this run. What they added: 3.5 days of port waiting on the pick's lanes (arrival 2027-03-02, 18 days before the need-by date); FX agrees with the ECB; no usable shelf price (no shelf price bought); sanctions screen of A and J (Cambodia) Co., Ltd: no match.

| Option | FOB | Pro-forma duty | Tariff duty | Preference | Freight/40ft (+PSS) | Landed/unit (PSS low-high) | Order total | Margin at plan | ETA (port wait) | Requirement gaps | Unpaid USD, worst 90-day FX |
|---|---|---|---|---|---|---|---|---|---|---|---|
| CN China | $118 | 14% | 62.5% (14% third-country + 48.5% anti-dumping) | no tariff preference open to this origin | $4,550 (+$1,250) | 179.20 (177.64-180.76) | 71,680.78 | 52.11% | 2027-02-28 (3.5 d)  | none | $42,140: +18.02 GBP at the 90-day high, -1,212.04 at the low |
| KH Cambodia | $131 | 0% | 48.5% (0% preference + 48.5% anti-dumping) | secured 0% under Developing Countries Trading Scheme (DCTS) - Comprehensive Preferences (proof: Generalised Scheme of Preferences Form A or Origin declaration).  | $4,950 (+$1,250) | 181.18 (179.75-182.60) | 72,470.54 | 51.58% | 2027-03-11 (4 d)  | none | $46,580: +19.91 GBP at the 90-day high, -1,339.75 at the low |
| VN Vietnam | $136 | 0% | 2.8% (2.8% preference) | secured 2.8% under UK-Comprehensive and Progressive Agreement for Trans-Pacific Partnership Agreement (CPTPP) (proof: Certification of origin). 0% Vietnam: not met (all materials 74% of ex-works against a 45% cap) | $4,700 (+$1,250) | 132.14 (131.15-133.12) | 52,854.45 | 64.69% | 2027-03-02 (3.5 d)  | cost: built with the right-hand lever on the rear brake; UK supply requires the right-hand lever to operate the front brake (supplier quotes $3.5 per bike to re-cable before shipment) | $47,480: +20.30 GBP at the 90-day high, -1,365.63 at the low |
| TW Taiwan | $171 | 14% | 14% (14% third-country) | no tariff preference open to this origin | $4,600 (+$1,250) | 173.39 (172.30-174.49) | 69,357.96 | 53.66% | 2027-02-24 (4 d)  | none | $57,080: +24.40 GBP at the 90-day high, -1,641.75 at the low |

Quote-only view (pro-forma duty, quoted freight, nothing else) picks **KH** at 118.34 GBP/unit.

What the public sources found:

- KH: the pro-forma's 0% (DCTS comprehensive preferences) is 48.5% in the tariff (0% preference + 48.5% anti-dumping; secured 0% under Developing Countries Trading Scheme (DCTS) - Comprehensive Preferences (proof: Generalised Scheme of Preferences Form A or Origin declaration). )
- KH: freight quoted 2026-11-14 excludes the carriers' PSS of $1000-$1500 per 40ft from 2026-12-01 (Drewry WCI 2026-11-26)

Exporters the tariff names with their own trade-remedy code (8; first 5):

- CN: B772 Zhejiang Baoguilai Vehicle Co. Ltd. (Definitive anti-dumping duty: no duty component)
- CN: B773 Oyama Technology (Jiangsu) Co., Ltd (Definitive anti-dumping duty: no duty component)
- CN: B774 Ideal (Dongguan) Bike Co., Ltd (Definitive anti-dumping duty: no duty component)
- CN: C329 Giant (China) Co. Ltd. (Definitive anti-dumping duty: no duty component)
- CN: C453 Universal Cycle Corporation (Guang Zhou) (Definitive anti-dumping duty: 48.50 %)

Shelf price (Telegraph): no shelf price bought.

Sanctions screen (Telegraph) of A and J (Cambodia) Co., Ltd: no match. Why screened: the tariff names it as a Cambodian exporter with no anti-dumping duty component (additional code C035): the alternative supplier route the desk proposes, so it is screened before it is suggested.

News (Telegraph): Recent coverage of UK anti-dumping duty bicycles China Cambodia circumvention 2026 from the last 30 days includes: "Commerce Finalizes Circumvention Finding on Cambodia-Finished Hangers" (metrotechs.io, 11 November 2026); "UK Car Industry: Balancing China and EU Markets / Trade-Offs and Tariffs (2026)" (timechemicals.com, 18 November 2026); "UK Spies: Unveiling the First Convictions for Spying for China (2026)" (setoninstitute.org, 16 November 2026); "Import duties from China" (letmeship.com, 19

### Buyer brief (written by qwen/qwen3.7-plus, served by Alibaba via openrouter)

Order 400 hybrid bicycles from Vietnam. This option yields a landed cost of 132.14 GBP per unit, totaling 52854.45 GBP, and achieves the planned 64.69% margin. While the CPTPP preference rate is currently 2.8%, this benefit ends on 2026-12-31, before the goods arrive on 2027-03-02, so the post-expiry rate must be confirmed. The Vietnamese origin fails the 0% rule because materials constitute 74% of ex-works value against a 45% cap. A critical requirement gap exists: UK supply requires the right-hand lever to operate the front brake, but these units have it on the rear; the supplier quotes $3.5 per bike to re-cable before shipment. Choosing Vietnam avoids the high duties applied to China (62.5%) and Cambodia (48.5% anti-dumping despite DCTS claims). A quote-only view would have selected Cambodia, costing 72470.54 GBP, ignoring the anti-dumping duty and freight surcharges. The worst-case FX exposure adds 20.3 GBP to the order. The importer must still pay the $3.5 per bike re-cabling fee, confirm the tariff rate applicable after the CPTPP preference expires, and verify that the arrival on 2027-03-02 meets operational needs despite being 18 days before the need-by date. Sanctions screening for A and J (Cambodia) Co., Ltd showed no match.

### Inputs, real or paper

| Input | Value | Basis | Source |
|---|---|---|---|
| Quantity, need-by date, planned retail, margin policy, payment terms | 400 units by 2027-03-20; 449 GBP incl. VAT; min margin 35%; 30% deposit | PAPER | example importer |
| Haulage, broker fee, insurance rate, clearance days | 650 GBP/40ft; 95 GBP/entry; 0.3%; 3 days | PAPER | example |
| CN supplier quotation | Supplier CN-2 (PAPER): FOB $118, 50 days, claims 14% (third-country duty (pro-forma lists 14%)); making: assembled, non-originating none at 0% | PAPER | example quotation |
| CN forwarder quote | $3300/40ft Ningbo-Felixstowe, quoted 2026-11-14, 32 days, 200/40ft | PAPER | example quotation |
| KH supplier quotation | Supplier KH-1 (PAPER, not an exporter named in the tariff): FOB $131, 55 days, claims 0% (DCTS comprehensive preferences); making: assembled, non-originating 8714 at 58% | PAPER | example quotation |
| KH forwarder quote | $3700/40ft Sihanoukville-Felixstowe, quoted 2026-11-14, 38 days, 200/40ft | PAPER | example quotation |
| VN supplier quotation | Supplier VN-2 (PAPER): FOB $136, 50 days, claims 0% (UK-Vietnam FTA); making: assembled, non-originating 8714 at 52% | PAPER | example quotation |
| VN forwarder quote | $3450/40ft Cat Lai, Ho Chi Minh City-Felixstowe, quoted 2026-11-14, 34 days, 200/40ft | PAPER | example quotation |
| TW supplier quotation | Supplier TW-1 (PAPER): FOB $171, 45 days, claims 14% (third-country duty); making: assembled, non-originating none at 0% | PAPER | example quotation |
| TW forwarder quote | $3350/40ft Kaohsiung-Felixstowe, quoted 2026-11-14, 33 days, 200/40ft | PAPER | example quotation |
| CN tariff 8712003090 | 62.5% (14% third-country + 48.5% anti-dumping) | REAL | [link](https://www.trade-tariff.service.gov.uk/commodities/8712003090) |
| KH tariff 8712003020 | 48.5% (0% preference + 48.5% anti-dumping) | REAL | [link](https://www.trade-tariff.service.gov.uk/commodities/8712003020) |
| VN tariff 8712003090 | 2.8% (2.8% preference) | REAL | [link](https://www.trade-tariff.service.gov.uk/commodities/8712003090) |
| TW tariff 8712003090 | 14% (14% third-country) | REAL | [link](https://www.trade-tariff.service.gov.uk/commodities/8712003090) |
| KH rules of origin | secured 0% under Developing Countries Trading Scheme (DCTS) - Comprehensive Preferences (proof: Generalised Scheme of Preferences Form A or Origin declaration).  | REAL | [link](https://www.trade-tariff.service.gov.uk/api/v2/rules_of_origin_schemes/8712003020/KH) |
| VN rules of origin | secured 2.8% under UK-Comprehensive and Progressive Agreement for Trans-Pacific Partnership Agreement (CPTPP) (proof: Certification of origin). 0% Vietnam: not met (all materials 74% of ex-works against a 45% cap) | REAL | [link](https://www.trade-tariff.service.gov.uk/api/v2/rules_of_origin_schemes/8712003090/VN) |
| USD/GBP | 0.765958 on 2026-12-01; 90-day range 0.7372-0.7664 | REAL | [link](https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist-90d.xml) |
| Freight index and PSS | WCI 2026-11-26: Shanghai-Rotterdam $3485/40ft; PSS $1000-1500 from 2026-12-01 | REAL | [link](https://www.drewry.co.uk/supply-chain-advisors/supply-chain-expertise/world-container-index-assessed-by-drewry) |
| Pedal Bicycles (Safety) Regulations 2010, regulation 4 | A person must not supply a bicycle unless ... (3) The bicycle must be fitted with a bell ... (4) ... the brake lever intended to be operated by the right hand m | REAL | [link](https://www.legislation.gov.uk/uksi/2010/198/regulation/4) |
| VAT rate | 20% | REAL | tariff VAT measure (standard rate) on 8712003090 |
| Telegraph: Vessels waiting and average wait at Ningbo port | {"port":"Ningbo-Zhoushan","vessels_waiting":null,"wait_hours":36,"congestion_level":"high","as_of":"2026-12-01T18:16:26.361Z"} | REAL | [link](https://devnode.telegraphprotocol.com/engine/v1/signal/0x190f8614544ce73cfc9fba8780916e74db1ba70309ef99ebbd6c27b2d9810f8d) |
| Telegraph: Vessels waiting and average wait at Sihanoukville port | {"port":"Sihanoukville","vessels_waiting":48,"wait_hours":48,"congestion_level":"high","as_of":"2026-12-01T18:18:36.944Z"} | REAL | [link](https://devnode.telegraphprotocol.com/engine/v1/signal/0x13e124c2aad49b846cda284213f936c8c58e183a667d4a4ed4bac5b07dca3ea6) |
| Telegraph: Vessels waiting and average wait at Cat Lai, Ho Chi Minh City port | {"port":"Cat Lai","vessels_waiting":null,"wait_hours":36,"congestion_level":"high","as_of":"2026-12-01T18:16:28.870Z"} | REAL | [link](https://devnode.telegraphprotocol.com/engine/v1/signal/0x1b9207c02aee5f4baaa6b32735a2ee3e6113545ec3b834d412f4ac05f8827181) |
| Telegraph: Vessels waiting and average wait at Kaohsiung port | {"port":"Kaohsiung","vessels_waiting":48,"wait_hours":48,"congestion_level":"high","as_of":"2026-12-01T18:18:52.850Z"} | REAL | [link](https://devnode.telegraphprotocol.com/engine/v1/signal/0xe575724a56a4d61552e02e64adb7c6b7f1073ed12b1bf442a4557dcfceca1146) |
| Telegraph: Vessels waiting and average wait at Felixstowe port | {"port":"Felixstowe","vessels_waiting":2,"wait_hours":48,"congestion_level":"moderate","as_of":"2026-12-01T18:17:20.594Z"} | REAL | [link](https://devnode.telegraphprotocol.com/engine/v1/signal/0xf3f4b8d4972bd85d487dfaeb8dbb64eb1d6a238f0eb76567d37f6605337fc1c4) |
| Telegraph: Convert 41000 USD to GBP | {"converted_amount":31404.263317135785} | REAL | [link](https://devnode.telegraphprotocol.com/engine/v1/signal/0x01c7004fd4332d1c9a3ffbd62331af34da6a2fd2028cda06988d0a368a65437f) |
| Telegraph: Current price of Carrera Subway 1 hybrid bike at Halfords UK | {"price":null,"currency":"£","product":"\"Carrera Subway 1 hybrid bike\" Carrera Subway 1 hybrid bike Carrera Subway 1 hybrid bike Halfords UK","store":"Halfords UK","date":null} | REAL | [link](https://devnode.telegraphprotocol.com/engine/v1/signal/0x5ca23906bbc1451cb7ba5fbaf767fd3d18570e0f2e83235d9ce6bbf06e05e7e6) |
| Telegraph: News: UK anti-dumping duty bicycles China Cambodia circumvention 2026 | {"answer":"Recent coverage of UK anti-dumping duty bicycles China Cambodia circumvention 2026 from the last 30 days includes: \"Commerce Finalizes Circumvention Finding on Cambodia-Finished Hangers\"  | REAL | [link](https://devnode.telegraphprotocol.com/engine/v1/signal/0x68f64200cfe88a4dc986f56c00efdb328f7e9d60b946dbe2780db2b62d5963bb) |
| Telegraph: Sanctions screen: A and J (Cambodia) Co., Ltd | {"name":"A and J (Cambodia) Co., Ltd","matched":false,"matches":null,"lists":["OFAC SDN","OFAC Consolidated","UN Security Council"],"match_score":0} | REAL | [link](https://devnode.telegraphprotocol.com/engine/v1/signal/0xf533e6761e6151036ddb797c53edaebbb58bf2080ea938390e8642371276ad10) |

## German e-bike importer: 150 pedal-assist e-bikes (EU tariff)

Example German e-bike importer (PAPER). Pedal-assist city e-bike, 250 W motor, 36 V 500 Wh battery (tariff 8711601000). EU tariff via HMRC XI service. USD/EUR 0.916842 (ECB 2026-12-01; 90-day 0.8582-0.9179); Telegraph FX check: 1.0907 (agrees (inverse quote), 0%).

**Decision: order VN** at 1999 EUR retail (plan), margin 53.83%. order on condition: arrives 2027-03-08, after 20 January 2027, but the supplier's declaration of conformity cites Directive 2006/42/EC; it must be reissued under Regulation (EU) 2023/1230 before the e-bikes are placed on the market; order on condition: supplier does not provide the LMT battery documentation the importer needs under Regulation (EU) 2023/1542; if origin is proved under EU-Vietnam Free Trade Agreement, duty falls to 0% (saves 43.3312 EUR a unit); not counted.

**Intelligence ROI (Mission 08):** Telegraph $0.0583 (7 facts, shared asks split). Quote-only pick CN would really land at 160793.41 EUR; the desk's pick VN lands at 116347.73 EUR: 44445.68 EUR avoided, found in free public sources (tariff, origin rules, freight index, regulations). Bought facts changed no decision this run. What they added: 3 days of port waiting on the pick's lanes (arrival 2027-03-08, 7 days before the need-by date); FX agrees (inverse quote) with the ECB; no usable shelf price (no shelf price bought).

| Option | FOB | Pro-forma duty | Tariff duty | Preference | Freight/40ft (+PSS) | Landed/unit (PSS low-high) | Order total | Margin at plan | ETA (port wait) | Requirement gaps | Unpaid USD, worst 90-day FX |
|---|---|---|---|---|---|---|---|---|---|---|---|
| CN China | $560 | 6% | 85.3% (6% third-country + 62.1% anti-dumping + 17.2% countervailing) | no tariff preference open to this origin | $4,735 (+$1,250) | 1,071.96 (1,066.28-1,077.64) | 160,793.41 | 36.19% | 2027-03-02 (3.5 d)  | condition: arrives 2027-03-02, after 20 January 2027, but the supplier's declaration of conformity cites Directive 2006/42/EC; it must be reissued under Regulation (EU) 2023/1230 before the e-bikes are placed on the market; info: the importer carries producer obligations for the LMT battery under Regulation (EU) 2023/1542 | $68,270: +74.69 EUR at the 90-day high, -4,002.03 at the low |
| VN Vietnam | $720 | 0% | 6% (6% third-country) | not secured; costed at the third-country rate. 0% Viet Nam: the tariff service publishes no product-specific rule for this code: a specialist must confirm it Upside if origin is proved: 0% (43.33/unit) | $4,900 (+$1,250) | 775.65 (772.40-778.90) | 116,347.73 | 53.83% | 2027-03-08 (3 d)  | condition: arrives 2027-03-08, after 20 January 2027, but the supplier's declaration of conformity cites Directive 2006/42/EC; it must be reissued under Regulation (EU) 2023/1230 before the e-bikes are placed on the market; condition: supplier does not provide the LMT battery documentation the importer needs under Regulation (EU) 2023/1542 | $85,400: +93.43 EUR at the 90-day high, -5,006.20 at the low |
| TW Taiwan | $790 | 6% | 6% (6% third-country) | no tariff preference open to this origin | $4,750 (+$1,250) | 841.94 (838.69-845.19) | 126,290.37 | 49.88% | 2027-02-26 (3.5 d)  | info: the importer carries producer obligations for the LMT battery under Regulation (EU) 2023/1542 | $92,450: +101.15 EUR at the 90-day high, -5,419.48 at the low |

Quote-only view (pro-forma duty, quoted freight, nothing else) picks **CN** at 601.30 EUR/unit.

What the public sources found:

- CN: the pro-forma's 6% (third-country duty (pro-forma lists 6%)) is 85.3% in the tariff (6% third-country + 62.1% anti-dumping + 17.2% countervailing; no tariff preference open to this origin)
- CN: freight quoted 2026-11-20 excludes the carriers' PSS of $1000-$1500 per 40ft from 2026-12-01 (Drewry WCI 2026-11-26)
- CN: arrives 2027-03-02, after 20 January 2027, but the supplier's declaration of conformity cites Directive 2006/42/EC; it must be reissued under Regulation (EU) 2023/1230 before the e-bikes are placed on the market

Exporters the tariff names with their own trade-remedy code (218; first 5):

- CN: 899A Zhejiang Jollo Technology Co., Ltd, Zhejiang (Definitive anti-dumping duty: no duty component)
- CN: 89AC Shenzhen Kinoway Electronic Co., Ltd (Definitive anti-dumping duty: no duty component)
- CN: 89AD Zhejiang Feishen Vehicle Industry Co., Ltd. (Definitive anti-dumping duty: no duty component)
- CN: 89AE Jinhua Otmar Technology Co., Ltd (Definitive anti-dumping duty: no duty component)
- CN: 89AF Jinhua Seno Technology Co., Ltd (Definitive anti-dumping duty: no duty component)

Other import measures on these codes (listed, not costed): Import control of fluorinated greenhouse gases (ERGA OMNES); Import control - Waste (ERGA OMNES); Union handling fee 2.00 EUR from 2026-11-01.

Shelf price (Telegraph): no shelf price bought.

News (Telegraph): Recent coverage of EU anti-dumping countervailing duties e-bikes China 2026 from the last 30 days includes: "Import duties from China" (letmeship.com, 19 November 2026); "EU's New Tariff Plan: Targeting Chinese Plug-in Hybrids (2026)" (turtlemountains.org, 22 November 2026); "EU Tariffs on Chinese PHEVs: What You Need to Know! (2026)" (boscoge.org, 20 November 2026); "EU's New Tariffs on Chinese PHEVs: What It Means for BYD, MG & Your Next Car! (2026)" (homewiseinspectionsinc.com, 9 November 202

### Buyer brief (written by qwen/qwen3.7-plus, served by Alibaba via openrouter)

Order 150 pedal-assist e-bikes from Vietnam. This choice lands at 116347.73 EUR, avoiding the 44445.68 EUR loss inherent in the China option. The China quote of 601.2979 EUR per unit ignored true duties; actual third-country duty plus anti-dumping and countervailing charges raise the China landed cost to 1071.9561 EUR per unit, totaling 160793.41 EUR. Vietnam currently costs 775.6515 EUR per unit under the 6% third-country rate. If origin is proved under the EU-Vietnam Free Trade Agreement, duty falls to 0%, saving 43.3312 EUR a unit, though a specialist must confirm the product-specific rule as none is published. Both China and Vietnam shipments arrive after 20 January 2027, but before the need-by date. However, both suppliers cite Directive 2006/42/EC in their declarations of conformity; these must be reissued under Regulation (EU) 2023/1230 before market placement. Additionally, the Vietnam supplier does not provide the LMT battery documentation required under Regulation (EU) 2023/1542, leaving the importer with producer obligations. Taiwan was rejected due to higher costs despite earlier arrival. FX exposure on the Vietnam order amounts to a worst-case extra 93.43 EUR. A quote-only view would have selected China, costing 160793.41 EUR. The importer must still secure the corrected declaration of conformity, obtain the missing LMT battery documentation, and verify the preferential origin rule with a specialist to potentially reduce duty to 0%.

### Inputs, real or paper

| Input | Value | Basis | Source |
|---|---|---|---|
| Quantity, need-by date, planned retail, margin policy, payment terms | 150 units by 2027-03-15; 1999 EUR incl. VAT; min margin 30%; 30% deposit | PAPER | example importer |
| Haulage, broker fee, insurance rate, clearance days | 700 EUR/40ft; 120 EUR/entry; 0.3%; 3 days | PAPER | example |
| CN supplier quotation | Supplier CN-3 (PAPER, not an exporter named in the tariff): FOB $560, 50 days, claims 6% (third-country duty (pro-forma lists 6%)); making: assembled, non-originating none at 0% | PAPER | example quotation |
| CN forwarder quote | $3485/40ft Shanghai-Hamburg, quoted 2026-11-20, 34 days, 90/40ft | PAPER | example quotation |
| VN supplier quotation | Supplier VN-3 (PAPER): FOB $720, 55 days, claims 0% (EU-Vietnam FTA); making: assembled, non-originating 8501, 8507, 8714 at 55% | PAPER | example quotation |
| VN forwarder quote | $3650/40ft Cat Lai, Ho Chi Minh City-Hamburg, quoted 2026-11-20, 36 days, 90/40ft | PAPER | example quotation |
| TW supplier quotation | Supplier TW-2 (PAPER): FOB $790, 45 days, claims 6% (third-country duty); making: assembled, non-originating none at 0% | PAPER | example quotation |
| TW forwarder quote | $3500/40ft Kaohsiung-Hamburg, quoted 2026-11-20, 35 days, 90/40ft | PAPER | example quotation |
| CN tariff 8711601000 | 85.3% (6% third-country + 62.1% anti-dumping + 17.2% countervailing) | REAL | [link](https://www.trade-tariff.service.gov.uk/xi/commodities/8711601000) |
| VN tariff 8711601000 | 6% (6% third-country) | REAL | [link](https://www.trade-tariff.service.gov.uk/xi/commodities/8711601000) |
| TW tariff 8711601000 | 6% (6% third-country) | REAL | [link](https://www.trade-tariff.service.gov.uk/xi/commodities/8711601000) |
| VN rules of origin | not secured; costed at the third-country rate. 0% Viet Nam: the tariff service publishes no product-specific rule for this code: a specialist must confirm it | REAL | [link](https://www.trade-tariff.service.gov.uk/xi/api/v2/rules_of_origin_schemes/8711601000/VN) |
| USD/EUR | 0.916842 on 2026-12-01; 90-day range 0.8582-0.9179 | REAL | [link](https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist-90d.xml) |
| Freight index and PSS | WCI 2026-11-26: Shanghai-Rotterdam $3485/40ft; PSS $1000-1500 from 2026-12-01 | REAL | [link](https://www.drewry.co.uk/supply-chain-advisors/supply-chain-expertise/world-container-index-assessed-by-drewry) |
| Machinery Regulation (EU) 2023/1230 replaces Directive 2006/42/EC | The new Machinery Regulation ... applies on a mandatory basis as of 20 January 2027. All machinery placed on the EU market before 20 January 2027 must comply wi | REAL | [link](https://single-market-economy.ec.europa.eu/sectors/mechanical-engineering/machinery_en) |
| Batteries Regulation (EU) 2023/1542: e-bike batteries are LMT batteries | Covering five distinct categories - portable batteries, light means of transport (LMT) batteries (e-bikes/e-scooters), ... - the regulation sets binding require | REAL | [link](https://environment.ec.europa.eu/topics/waste-and-recycling/batteries_en) |
| VAT rate | 19% | REAL | German standard rate, section 12(1) UStG (https://www.gesetze-im-internet.de/ustg_1980/__12.html, read 1 Dec 2026); the XI tariff service prints no German rate |
| Telegraph: Vessels waiting and average wait at Shanghai port | {"port":"Shanghai","vessels_waiting":48,"wait_hours":48,"congestion_level":"high","as_of":"2026-12-01T18:20:43.661Z"} | REAL | [link](https://devnode.telegraphprotocol.com/engine/v1/signal/0x3af531bb177b15105fce9cf4f5ea4d30ada6e56b2f6ea378411033ad23f81369) |
| Telegraph: Vessels waiting and average wait at Cat Lai, Ho Chi Minh City port | {"port":"Cat Lai","vessels_waiting":null,"wait_hours":36,"congestion_level":"high","as_of":"2026-12-01T18:16:28.870Z"} | REAL | [link](https://devnode.telegraphprotocol.com/engine/v1/signal/0x1b9207c02aee5f4baaa6b32735a2ee3e6113545ec3b834d412f4ac05f8827181) |
| Telegraph: Vessels waiting and average wait at Kaohsiung port | {"port":"Kaohsiung","vessels_waiting":48,"wait_hours":48,"congestion_level":"high","as_of":"2026-12-01T18:18:52.850Z"} | REAL | [link](https://devnode.telegraphprotocol.com/engine/v1/signal/0xe575724a56a4d61552e02e64adb7c6b7f1073ed12b1bf442a4557dcfceca1146) |
| Telegraph: Vessels waiting and average wait at Hamburg port | {"port":"Hamburg","vessels_waiting":36,"wait_hours":36,"congestion_level":"high","as_of":"2026-12-01T18:20:55.024Z"} | REAL | [link](https://devnode.telegraphprotocol.com/engine/v1/signal/0xb95968bb89a0bf5a09cac6edc3913a5fb9eda3a72e18e1a6b67bde0fd4f4cf39) |
| Telegraph: USD/EUR mid-market rate | {"rate":1.0907} | REAL | [link](https://devnode.telegraphprotocol.com/engine/v1/signal/0x1137f694b847ccd08ebc45a1806ddfd71d6bc5819b0cf69abb1a06f300d7ea09) |
| Telegraph: Current price of pedal assist city e-bike 500 Wh at Decathlon Germany | {"price":null,"currency":"€","product":"pedal assist city e-bike 500 Wh","store":"Decathlon Germany","date":null} | REAL | [link](https://devnode.telegraphprotocol.com/engine/v1/signal/0xc64492bcf0cc6c20fbd15a99570456db295ea8d455f872531c8d2d6340292995) |
| Telegraph: News: EU anti-dumping countervailing duties e-bikes China 2026 | {"answer":"Recent coverage of EU anti-dumping countervailing duties e-bikes China 2026 from the last 30 days includes: \"Import duties from China\" (letmeship.com, 19 November 2026); \"EU's New Tariff | REAL | [link](https://devnode.telegraphprotocol.com/engine/v1/signal/0x73fa6bbec810262ae2edb563ec23b73a1d28decf7182829dc2457c2d4cccb42e) |

## Requirement pages (re-fetched this run)

| Requirement | Quote | Read | Page |
|---|---|---|---|
| Pedal Bicycles (Safety) Regulations 2010, regulation 4 | A person must not supply a bicycle unless ... (3) The bicycle must be fitted with a bell ... (4) ... the brake lever intended to be operated by the right hand must operate the front brake; and the brake lever intended to be operated by the left hand must operate the rear brake. | 2026-12-01 | [www.legislation.gov.uk](https://www.legislation.gov.uk/uksi/2010/198/regulation/4): HTTP 200, marker found |
| Textile Products (Labelling and Fibre Composition) Regulations 2012 | Enforcement in the UK of Regulation (EU) No 1007/2011 on textile fibre names and related labelling and marking of the fibre composition of textile products. | 2026-12-01 | [www.legislation.gov.uk](https://www.legislation.gov.uk/uksi/2012/1102/made): HTTP 200, marker found |
| Machinery Regulation (EU) 2023/1230 replaces Directive 2006/42/EC | The new Machinery Regulation ... applies on a mandatory basis as of 20 January 2027. All machinery placed on the EU market before 20 January 2027 must comply with the current Machinery Directive 2006/42/EC. | 2026-12-01 | [single-market-economy.ec.europa.eu](https://single-market-economy.ec.europa.eu/sectors/mechanical-engineering/machinery_en): HTTP 200, marker found |
| Batteries Regulation (EU) 2023/1542: e-bike batteries are LMT batteries | Covering five distinct categories - portable batteries, light means of transport (LMT) batteries (e-bikes/e-scooters), ... - the regulation sets binding requirements for sustainability, safety, labelling, supply chain due diligence, and end-of-life management. | 2026-12-01 | [environment.ec.europa.eu](https://environment.ec.europa.eu/topics/waste-and-recycling/batteries_en): HTTP 200, marker found |
| UKCA and CE marking in Great Britain | the UK continues to recognise the CE marking, alongside or in place of the UKCA marking, for the Great Britain market under The Product Safety and Metrology (Amendment) Regulations 2024. | 2026-12-01 | [www.gov.uk](https://www.gov.uk/guidance/using-the-ukca-marking): HTTP 200, marker missing |

## Port waiting answers (Telegraph LIVE_PORT_CONGESTION) and how far they can be trusted

| Ask | Port | Miner | Hours waiting | Vessels waiting | Level | Weakness |
|---|---|---|---|---|---|---|
| port-ningbo | Ningbo | 9002 | 36 | n/a | high | miner 9002 gave 36 h for 3 ports |
| port-cat-lai-ho-chi-minh-city | Cat Lai, Ho Chi Minh City | 9002 | 36 | n/a | high | miner 9002 gave 36 h for 3 ports |
| port-chittagong | Chittagong | 9002 | 48 | 48 | high | vessels waiting equals hours waiting; miner 9002 gave 48 h for 6 ports |
| port-nhava-sheva | Nhava Sheva | 9002 | 48 | 48 | high | vessels waiting equals hours waiting; miner 9002 gave 48 h for 6 ports |
| port-felixstowe | Felixstowe | 9002 | 48 | 2 | moderate | miner 9002 gave 48 h for 6 ports |
| port-sihanoukville | Sihanoukville | 9002 | 48 | 48 | high | vessels waiting equals hours waiting; miner 9002 gave 48 h for 6 ports |
| port-kaohsiung | Kaohsiung | 9002 | 48 | 48 | high | vessels waiting equals hours waiting; miner 9002 gave 48 h for 6 ports |
| port-shanghai | Shanghai | 9002 | 48 | 48 | high | vessels waiting equals hours waiting; miner 9002 gave 48 h for 6 ports |
| port-hamburg | Hamburg | 9002 | 36 | 36 | high | vessels waiting equals hours waiting; miner 9002 gave 36 h for 3 ports |
| port-chittagong-second | Chittagong | 20260828 | n/a | n/a | n/a | no usable wait |
| port-felixstowe-second | Felixstowe | 20260828 | 16.3 | n/a | n/a | - |

## Every Telegraph answer bought

| Key | Intent | Params | Miner (rank) | Receipt | Signal | Cost | Result |
|---|---|---|---|---|---|---|---|
| port-ningbo | LIVE_PORT_CONGESTION_GENERAL | `{"port":"Ningbo"}` | 9002 TxLens (1) | `0x28e6bf4ebf4bd624…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x190f8614544ce73cfc9fba8780916e74db1ba70309ef99ebbd6c27b2d9810f8d) | 0.01 | `{"port":"Ningbo-Zhoushan","vessels_waiting":null,"wait_hours":36,"congestion_level":"high","as_of":"2026-12-01T18:16:26.361Z"}` |
| port-cat-lai-ho-chi-minh-city | LIVE_PORT_CONGESTION_GENERAL | `{"port":"Cat Lai, Ho Chi Minh City"}` | 9002 TxLens (1) | `0x0fe8e08d4d175537…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x1b9207c02aee5f4baaa6b32735a2ee3e6113545ec3b834d412f4ac05f8827181) | 0.01 | `{"port":"Cat Lai","vessels_waiting":null,"wait_hours":36,"congestion_level":"high","as_of":"2026-12-01T18:16:28.870Z"}` |
| port-chittagong | LIVE_PORT_CONGESTION_GENERAL | `{"port":"Chittagong"}` | 9002 TxLens (1) | `0xe2df3be7a8465dd3…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x663584b771f5c222526e5291f34b78711e392858700131e5905953e31859e113) | 0.01 | `{"port":"Chittagong","vessels_waiting":48,"wait_hours":48,"congestion_level":"high","as_of":"2026-12-01T18:16:52.601Z"}` |
| port-nhava-sheva | LIVE_PORT_CONGESTION_GENERAL | `{"port":"Nhava Sheva"}` | 9002 TxLens (1) | `0x3af818dfc5d80544…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xd605cb6549a3ed1ec7b7f7b31bbbb1222d8fcc106f08d09cddf7380274a1723e) | 0.01 | `{"port":"Nhava Sheva","vessels_waiting":48,"wait_hours":48,"congestion_level":"high","as_of":"2026-12-01T18:17:08.674Z"}` |
| port-felixstowe | LIVE_PORT_CONGESTION_GENERAL | `{"port":"Felixstowe"}` | 9002 TxLens (1) | `0x1e76a67e925d59f7…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xf3f4b8d4972bd85d487dfaeb8dbb64eb1d6a238f0eb76567d37f6605337fc1c4) | 0.01 | `{"port":"Felixstowe","vessels_waiting":2,"wait_hours":48,"congestion_level":"moderate","as_of":"2026-12-01T18:17:20.594Z"}` |
| fx-usd-gbp | CURRENCY_EXCHANGE_CONVERT | `{"from_currency":"USD","to_currency":"GBP","amount":41000}` | 8800102 FinWire Currency Exchange (alias) (1) | `0x9f6aea167973f409…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x01c7004fd4332d1c9a3ffbd62331af34da6a2fd2028cda06988d0a368a65437f) | 0.01 | `{"converted_amount":31404.263317135785}` |
| shelf-uk-tshirts | LIVE_SHELF_PRICE_GENERAL | `{"product":"men's plain white cotton crew neck t-shirt","store":"Primark UK"}` | 20260828 PREFLIGHT Infrastructure Signals (1) | `0x7dc3c4ecb2ee6bed…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x190f819b53e34ebce8be5c0337042b38576dde000b3fb9d1262f943f503bdc47) | 0.01 | `{"price":null,"currency":"£","product":"\"men's plain white cotton crew neck t-shirt\" men's plain white cotton crew neck t-shirt men's plain white cotton crew ` |
| news-uk-tshirts | NEWS_SEARCH_GENERAL | `{"query":"UK garment imports Bangladesh Vietnam tariff rules of origin 2026"}` | 302 ChainSight — Universal Intelligence & Data Oracle (1) | `0xe00dc30e96a176b8…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x9d96891f13cbe3d1d776b047748e16dddaba1515381ceef807ebf2e3ee59264b) | 0.01 | `{"answer":"Recent coverage of UK garment imports Bangladesh Vietnam tariff rules of origin 2026 from the last 30 days includes: \"US Tariff proposal could raise` |
| port-sihanoukville | LIVE_PORT_CONGESTION_GENERAL | `{"port":"Sihanoukville"}` | 9002 TxLens (1) | `0x75ebd2677cdf1f44…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x13e124c2aad49b846cda284213f936c8c58e183a667d4a4ed4bac5b07dca3ea6) | 0.01 | `{"port":"Sihanoukville","vessels_waiting":48,"wait_hours":48,"congestion_level":"high","as_of":"2026-12-01T18:18:36.944Z"}` |
| port-kaohsiung | LIVE_PORT_CONGESTION_GENERAL | `{"port":"Kaohsiung"}` | 9002 TxLens (1) | `0x135775f12d9a6d2c…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xe575724a56a4d61552e02e64adb7c6b7f1073ed12b1bf442a4557dcfceca1146) | 0.01 | `{"port":"Kaohsiung","vessels_waiting":48,"wait_hours":48,"congestion_level":"high","as_of":"2026-12-01T18:18:52.850Z"}` |
| shelf-uk-bicycles | LIVE_SHELF_PRICE_GENERAL | `{"product":"Carrera Subway 1 hybrid bike","store":"Halfords UK"}` | 20260828 PREFLIGHT Infrastructure Signals (1) | `0xc7bd4913cca77fef…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x5ca23906bbc1451cb7ba5fbaf767fd3d18570e0f2e83235d9ce6bbf06e05e7e6) | 0.01 | `{"price":null,"currency":"£","product":"\"Carrera Subway 1 hybrid bike\" Carrera Subway 1 hybrid bike Carrera Subway 1 hybrid bike Halfords UK","store":"Halford` |
| news-uk-bicycles | NEWS_SEARCH_GENERAL | `{"query":"UK anti-dumping duty bicycles China Cambodia circumvention 2026"}` | 302 ChainSight — Universal Intelligence & Data Oracle (1) | `0x86490436c2f3ce33…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x68f64200cfe88a4dc986f56c00efdb328f7e9d60b946dbe2780db2b62d5963bb) | 0.01 | `{"answer":"Recent coverage of UK anti-dumping duty bicycles China Cambodia circumvention 2026 from the last 30 days includes: \"Commerce Finalizes Circumvention` |
| screen-uk-bicycles | SANCTIONS_SCREENING_MATCH_GENERAL | `{"name":"A and J (Cambodia) Co., Ltd"}` | 20260828 PREFLIGHT Infrastructure Signals (1) | `0x878e91cb8a4dcb3a…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xf533e6761e6151036ddb797c53edaebbb58bf2080ea938390e8642371276ad10) | 0.01 | `{"name":"A and J (Cambodia) Co., Ltd","matched":false,"matches":null,"lists":["OFAC SDN","OFAC Consolidated","UN Security Council"],"match_score":0}` |
| port-shanghai | LIVE_PORT_CONGESTION_GENERAL | `{"port":"Shanghai"}` | 9002 TxLens (1) | `0xa2525621013bee8d…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x3af531bb177b15105fce9cf4f5ea4d30ada6e56b2f6ea378411033ad23f81369) | 0.01 | `{"port":"Shanghai","vessels_waiting":48,"wait_hours":48,"congestion_level":"high","as_of":"2026-12-01T18:20:43.661Z"}` |
| port-hamburg | LIVE_PORT_CONGESTION_GENERAL | `{"port":"Hamburg"}` | 9002 TxLens (1) | `0x1392ef6d3ab1442d…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xb95968bb89a0bf5a09cac6edc3913a5fb9eda3a72e18e1a6b67bde0fd4f4cf39) | 0.01 | `{"port":"Hamburg","vessels_waiting":36,"wait_hours":36,"congestion_level":"high","as_of":"2026-12-01T18:20:55.024Z"}` |
| fx-usd-eur | FX_NOW_EUR | `{"currency":"EUR"}` | 8800103 VerifyWire FX Now (alias) (1) | `0x9f5c02ec9c7e8551…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x1137f694b847ccd08ebc45a1806ddfd71d6bc5819b0cf69abb1a06f300d7ea09) | 0.01 | `{"rate":1.0907}` |
| shelf-eu-ebikes | LIVE_SHELF_PRICE_GENERAL | `{"product":"pedal assist city e-bike 500 Wh","store":"Decathlon Germany"}` | 20260828 PREFLIGHT Infrastructure Signals (1) | `0xb73cde15b947eeb7…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xc64492bcf0cc6c20fbd15a99570456db295ea8d455f872531c8d2d6340292995) | 0.01 | `{"price":null,"currency":"€","product":"pedal assist city e-bike 500 Wh","store":"Decathlon Germany","date":null}` |
| news-eu-ebikes | NEWS_SEARCH_GENERAL | `{"query":"EU anti-dumping countervailing duties e-bikes China 2026"}` | 302 ChainSight — Universal Intelligence & Data Oracle (1) | `0xabb76c29b3ac860d…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x73fa6bbec810262ae2edb563ec23b73a1d28decf7182829dc2457c2d4cccb42e) | 0.01 | `{"answer":"Recent coverage of EU anti-dumping countervailing duties e-bikes China 2026 from the last 30 days includes: \"Import duties from China\" (letmeship.c` |
| port-chittagong-second | LIVE_PORT_CONGESTION_GENERAL | `{"port":"Chittagong"}` | 20260828 PREFLIGHT Infrastructure Signals  | `0xca3f40c7e82096c0…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x145ebad6d7895e6991455597f17b1323c929ba72c2583368ec93248e66517257) | 0.01 | `{"port":"Chittagong","vessels_waiting":null,"wait_hours":null,"congestion_level":null,"as_of":"2026-12-01T20:21:51.543Z"}` |
| port-felixstowe-second | LIVE_PORT_CONGESTION_GENERAL | `{"port":"Felixstowe"}` | 20260828 PREFLIGHT Infrastructure Signals  | `0x129e9913563767bc…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x6a6b038163251ed6f816adb68fed0a80ec4dda7170c2b97f10dfb7f8657a1c21) | 0.01 | `{"port":"Felixstowe","vessels_waiting":null,"wait_hours":16.3,"congestion_level":null,"as_of":null}` |
