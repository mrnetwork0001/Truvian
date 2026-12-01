# Global trade profitability and market access (Alibaba use case #58)

Before an importer signs a purchase order, the desk works out what the order
will really cost landed, what it will earn, how exposed it is to the dollar,
and what must still be done before the goods can be sold. It compares the
sourcing options side by side, and after the order is placed it keeps
checking what can move under it.

It is built for buyers who source the way Alibaba.com and Accio buyers do:
several supplier quotations in US dollars, different origins, one destination
market. It also answers **Telegraph Season II Mission 08 (Commodities,
[bounties#196](https://github.com/telegraphprotocol/bounties/issues/196))**: each
decision carries a priced intelligence-ROI line (what the bought facts cost
against the margin they changed or the loss they avoided), every fact bought
has its escrow receipt and signal, and every input is marked **REAL**
(read from a cited source on the run) or **PAPER** (an example we wrote).

```bash
npx tsx src/scripts/trade-intel.ts             # decide: three example sourcing cases (Telegraph budget $0.25)
npx tsx src/scripts/trade-intel.ts --monitor   # re-check the orders the latest decision placed ($0.12)
npx tsx src/scripts/trade-intel.ts --dry       # no Telegraph asks
npx tsx src/scripts/test-trade.ts              # no network: 18 tests
```

Output: `trade/runs/<time>/report.json` (signed with Truvian's memo key,
EIP-191 over the sha256 of the canonical JSON; check it with
`POST https://truvian.xyz/api/memo/verify`) and `report.md` for people;
`--monitor` writes `trade/runs/<time>-monitor/`; `--replay <run dir>` re-runs a decision on the answers an earlier run bought (receipts kept) and buys only what that run did not.

## Method

For each sourcing option (a supplier quotation in USD, FOB its port):

| Step | How | Source (REAL unless marked) |
|---|---|---|
| Duty | third-country rate, or the lowest tariff preference whose own scheme's rule of origin is met, plus trade remedies for an exporter the tariff does not name (its residual additional code, e.g. C999) | HMRC Online Trade Tariff API: `/api/v2/commodities/<code>` for Great Britain; `/xi/api/v2/commodities/<code>` for the EU (HMRC republishes the EU's TARIC measures for Northern Ireland) |
| Rule of origin | the product-specific rule of each scheme open to the origin, read from its wording and checked against how the goods are made (non-originating headings, their share of ex-works, construction); a wording the desk cannot read counts as not met | `/api/v2/rules_of_origin_schemes/<code>/<country>` |
| Freight | the forwarder's quote (PAPER), plus the carriers' Asia-Europe peak season surcharge when the quote predates it (midpoint, with the range carried to a low-high landed cost) | Drewry World Container Index page, re-read each run |
| FX | USD to GBP or EUR at the ECB reference rate; exposure of the balance paid at shipment over the ECB's last 90 days | ECB `eurofxref-daily.xml`, `eurofxref-hist-90d.xml`; Telegraph `CURRENCY_EXCHANGE_CONVERT` / `FX_NOW_EUR` as a check |
| Landed cost | customs value (FOB + freight + insurance) + duty + haulage + broker + any rework a requirement needs; import VAT shown as cash, not cost | haulage, broker, insurance and rework are PAPER |
| Timing | order date + production + transit + **port waiting at origin and destination** + 3 days clearance, against the need-by date | waiting hours bought from Telegraph `LIVE_PORT_CONGESTION_GENERAL`; production, transit and need-by are PAPER |
| Margin | on the planned retail price ex VAT, or on a **comparable's live shelf price** when it is more than 10% below the plan | Telegraph `LIVE_SHELF_PRICE_GENERAL`; plan and policy PAPER |
| Requirements | UK brake rule for bicycles, fibre-composition labelling, the EU Machinery Regulation from 20 Jan 2027, the Batteries Regulation for e-bike (LMT) batteries | pages below, re-fetched each run |
| Counterparty and news | a sanctions screen of the exporter the tariff names as the duty-free alternative; news on the trade lane | Telegraph `SANCTIONS_SCREENING_MATCH_GENERAL`, `NEWS_SEARCH_GENERAL` |

The **decision** is the cheapest landed option that arrives by the need-by
date; it is "order" when its margin meets the importer's policy and
"renegotiate" otherwise, with every unmet requirement listed as a condition.
The **quote-only view** is what a buyer sees from the quotations alone: the
duty each pro-forma claims and the quoted freight. The **intelligence ROI**
line compares the two (loss avoided), names which facts moved the pick, and
re-runs the decision without the Telegraph facts to show what the bought
facts changed and what they cost (shared asks split across the cases that
used them). The model (Alibaba **Qwen** `qwen/qwen3.7-plus` through
OpenRouter, pinned to Alibaba, reasoning off; Tencent Hunyuan hy4 as the
fallback) only writes the buyer brief from the computed facts; every number
in the brief is checked against them and any it added is listed.

## Results, decision run of 1 Dec 2026 (the current record)

[`runs/2026-12-01T20-23-13-303Z/report.md`](runs/2026-12-01T20-23-13-303Z/report.md)
(signed `report.json`, sha256 `ab6f9560…`). Telegraph: 20 answers, **$0.20**
(18 routed asks bought in run `2026-12-01T18-16-20-997Z` and 2 pinned second
opinions bought in run `2026-12-01T20-21-44-191Z`, replayed here with their
receipts after two desk fixes; see "Runs" below). Public sources read on the
run: ECB rates of 1 Dec 2026 (USD/GBP 0.765958, USD/EUR 0.916843; 64 days
of history), Drewry WCI of 26 Nov 2026 (Shanghai-Rotterdam $3,485 per 40ft;
carriers' Asia-Europe PSS $1,000-$1,500 per 40ft from 1 Dec), the HMRC tariff
and origin rules, and four requirement pages (all HTTP 200 with their marker).

Every importer, quotation, forwarder quote, need-by date, retail plan and
margin policy below is **PAPER**. The duties, origin rules, rates, index and
requirements they are run against are **REAL**.

### Case 1: UK retailer, 20,000 cotton T-shirts (tariff 6109100010)

| Option (PAPER quote) | FOB | Pro-forma says | Tariff says (REAL) | Landed/unit | Order landed | Arrives |
|---|---|---|---|---|---|---|
| China | $2.05 | 12% | 12% third-country | £2.00 | £39,938 | 23 Feb 2027 |
| Vietnam (fabric knitted in China) | $2.18 | **0% UKVFTA** | **12%**: UKVFTA needs "knitting and making-up" in Vietnam, CPTPP excludes fabric of 6001-6006 | £2.12 | £42,305 | 25 Feb |
| Bangladesh (fabric from China) | $2.24 | 0% DCTS | 0%: DCTS comprehensive rule is "manufacture from fabric" | **£1.96** | **£39,119** | 5 Mar |
| India | $2.40 | 0% CETA | 0% under the UK-India CETA (in the tariff from 15 Jul 2026; rule CTH) | £2.07 | £41,347 | 16 Feb |

Decision: **order Bangladesh**, margin 70.66% at the £8 plan, on condition
that a fibre-composition label is added (the PAPER quote omits it; Textile
Products (Labelling and Fibre Composition) Regulations 2012). The quote-only
view picks Vietnam at £1.84 a unit; it really lands at £2.12. **ROI:
£3,185.19 avoided**, found in free public sources (the origin rule and the
PSS on a 14 Nov freight quote); Telegraph cost $0.078 for this case. The
bought port waits (48 h at Chittagong and 48 h at Felixstowe) leave
Bangladesh **0 days to spare** before the 5 Mar need-by date, which put a
"book the earliest sailing" condition on the order and triggered a pinned
second opinion (Chittagong: no figure; Felixstowe: 16.3 h); the larger
figures were kept and the pick held.

### Case 2: UK retailer, 400 hybrid bicycles (8712003090; 8712003020 consigned from Cambodia)

| Option (PAPER quote) | FOB | Pro-forma says | Tariff says (REAL) | Landed/unit | Order landed |
|---|---|---|---|---|---|
| China (exporter not named in the tariff) | $118 | 14% | **62.5%**: 14% + 48.5% anti-dumping (residual B999, to 30 Aug 2029) | £179.20 | £71,681 |
| Cambodia (exporter not named) | $131 | **0% DCTS** | **48.5%**: DCTS 0% is met (CTH), but goods consigned from Cambodia carry the 48.5% anti-dumping duty unless the exporter is one of the three the tariff names (C035-C037) | £181.18 | £72,471 |
| Vietnam (non-originating 52%, all materials 74%) | $136 | 0% UKVFTA | **2.8% CPTPP**: UKVFTA's 45% materials cap fails; CPTPP's 45% build-down value content is met (48%) | **£132.14** (incl. $3.50 re-cabling) | **£52,854** |
| Taiwan | $171 | 14% | 14% | £173.39 | £69,358 |

Decision: **order Vietnam**, margin 64.69% at the £449 plan. The PAPER
quote builds the bikes with the right-hand lever on the rear brake; the
Pedal Bicycles (Safety) Regulations 2010, reg. 4(4), require the right-hand
lever to work the front brake, so the supplier's $3.50 re-cabling is in the
landed cost. The CPTPP 2.8% measure **ends 31 Dec 2026**, before the bikes
arrive (2 Mar 2027): the rate after it must be confirmed (the monitor
watches it). The quote-only view picks Cambodia at £118.34; it really lands
at £181.18. **ROI: £19,616.09 avoided** (public tariff data); Telegraph
$0.063 for this case, which included a sanctions screen of A and J
(Cambodia) Co., Ltd, the named exporter the tariff exempts (no match on
OFAC SDN, OFAC Consolidated, UN Security Council).

### Case 3: German importer, 150 pedal-assist e-bikes (EU tariff 8711601000)

| Option (PAPER quote) | FOB | Pro-forma says | EU tariff says (REAL, via XI) | Landed/unit | Order landed |
|---|---|---|---|---|---|
| China (exporter not named) | $560 | 6% | **85.3%**: 6% + 62.1% anti-dumping + 17.2% countervailing (residual C999) | €1,071.96 | €160,793 |
| Vietnam | $720 | 0% EVFTA | 6% until origin is proved: the XI service publishes no product-specific rule for this code; 0% would save €43.33 a unit | **€775.65** | **€116,348** |
| Taiwan | $790 | 6% | 6% | €841.94 | €126,290 |

Decision: **order Vietnam**, margin 53.83% at the €1,999 plan, on two
conditions: the bikes arrive 8 Mar 2027, after the Machinery Regulation (EU)
2023/1230 applies (20 Jan 2027), and the PAPER supplier's declaration cites
Directive 2006/42/EC, so it must be reissued; and the supplier does not
provide the LMT battery documentation the importer needs as producer under
the Batteries Regulation (EU) 2023/1542. The tariff also lists a €2.00
"Union handling fee" from 1 Nov 2026 on this code (listed, not costed). The
quote-only view picks China at €601.30; it really lands at €1,071.96. **ROI:
€44,445.68 avoided** (public tariff data); Telegraph $0.058 for this case.

### What the Telegraph answers did, and did not do

- **They changed no pick in this run.** The value in all three cases came
  from free public sources: the tariff's trade remedies and origin rules,
  the freight index, the regulations. The bought facts set the timing and
  checked the FX; in case 1 they turned a comfortable order into one with no
  slack. This is reported per case in each ROI line.
- **Port waiting** (`LIVE_PORT_CONGESTION_GENERAL`, rank-1 miner 9002) is
  weak evidence: it gave 48 h for six ports and 36 h for three, and for six
  of them "vessels waiting" equalled "hours waiting". The report flags each.
  The pinned second opinion (miner 20260828) gave no figure for Chittagong
  and 16.3 h for Felixstowe against 48 h.
- **FX**: the GBP conversion (miner 8800102) matched the ECB cross to six
  decimals; `FX_NOW_EUR` (miner 8800103) answered 1.0907, which is USD per
  EUR, the inverse of the intent's unit (EUR per USD); the desk recognises
  the inverse quote.
- **Shelf prices** (`LIVE_SHELF_PRICE_GENERAL`, miner 20260828) came back
  with `price: null` for all three products (billed); the plan price was used.
- **News** (miner 302): of 12 headlines, one bears on a case ("Vietnam's
  $11.6 billion fabric imports limit CPTPP trade benefits as domestic textile
  supply falls short", textalks.com, 7 Nov 2026, which is the origin problem
  in case 1); the rest were off topic (car tariffs, PHEVs, a US hanger case).

## Monitor run of 1 Dec 2026

[`runs/2026-12-01T20-23-53-318Z-monitor/report.md`](runs/2026-12-01T20-23-53-318Z-monitor/report.md)
(signed, sha256 `de5a66ca…`), 7 asks, **$0.07**. The three picks above are
treated as PAPER orders placed on 1 Dec and re-checked: tariff (re-read),
ECB rate, freight index, requirement pages, and from Telegraph the waiting
times at each order's two ports and news on its lane.

| Order | Act / watch |
|---|---|
| T-shirts, Bangladesh | watch: with this cycle's port answers (Chittagong 48 h, Felixstowe 16.3 h, now routed to miner 20260828) arrival is 4 Mar, one day before the need-by date |
| Bicycles, Vietnam | **act**: the CPTPP 2.8% preference ends 31 Dec 2026, before arrival (1 Mar 2027); confirm the rate that follows |
| E-bikes, Vietnam | watch: the Machinery Regulation applies from 20 Jan 2027 and the order arrives 8 Mar; the declaration of conformity must cite it |

Duty, FX and the freight index were unchanged within the hour. The e-bike
news answer (miner 4433) led with "EU court ruling threatens future of
European e-bike assembly" (Bike Europe, 21 Oct 2026); the desk shows it
for a person to read and does not act on it. The summary was written by Qwen
(served by Alibaba) and added no number.

## Runs

| Run | What | Telegraph |
|---|---|---|
| [`2026-12-01T18-16-20-997Z`](runs/2026-12-01T18-16-20-997Z/report.md) | first live run: 18 routed asks, all answered. Read the GBP conversion as unanswered (it carried only `converted_amount`) and the inverse EUR quote as a 19% disagreement; no second opinion yet | $0.18 |
| [`2026-12-01T20-21-44-191Z`](runs/2026-12-01T20-21-44-191Z/report.md) | replays the 18 answers with the FX fixes; bought the two pinned second opinions live | $0.02 live |
| [`2026-12-01T20-23-13-303Z`](runs/2026-12-01T20-23-13-303Z/report.md) | the record: replays all 20 with the ROI line saying what the bought facts added | none new |

The escrow ledger's spent figure moved more than these amounts during the
runs (for example $14.54 to $15.62 during the first) because other Truvian
jobs share the escrow; the receipts in each `report.json` are this desk's.

## What is real, and what is an example

| Real (read on the run, cited in the report) | Paper (examples we wrote) |
|---|---|
| UK Global Tariff and EU tariff measures (HMRC API; EU via the XI service), named exporters, trade-remedy end dates | the three importers, their quantities, need-by dates, planned retail prices and margin policies |
| Product-specific rules of origin and proofs (HMRC API) | the supplier quotations (FOB, production days, the duty each pro-forma claims, the bill of materials), supplier names are generic (`Supplier VN-2`) |
| ECB reference rates, 90-day history | the forwarder quotes (rate, quote date, transit days, units per container) |
| Drewry WCI figures and the PSS announcement | haulage, broker fee, insurance rate, 3 days clearance, the $3.50 re-cabling quote |
| Requirement pages: Pedal Bicycles (Safety) Regulations 2010 reg. 4; Textile Products Regulations 2012; Commission machinery page; Commission batteries page; German VAT, s.12(1) UStG | the product specs the requirements are checked against (brake layout, label, declaration of conformity, battery documents) |
| Every Telegraph answer, with miner, rank, escrow receipt and signal | the orders the monitor watches (each is the pick of the decision run, treated as placed that day) |
| The buyer briefs: Qwen `qwen/qwen3.7-plus`, served by Alibaba through OpenRouter (provider pinned, reasoning off); every number in them was found in the facts (none added) | |

## Limits

- Customs value uses the ECB cross rate; HMRC and EU customs use their own
  published monthly rates, which differ slightly.
- Trade remedies are costed at the **residual** rate because the example
  suppliers are not exporters the tariff names; a named exporter's own rate
  is listed, not used.
- The origin check reads the rule wordings the tariff publishes today
  (knitting and making-up, manufacture from fabric, CTH, CC, MaxNOM, the
  "all materials" cap, change-with-exceptions, build-down value content). A
  wording it cannot read counts as not met, and an option is then costed at
  the third-country rate with the preference shown as upside. Tolerance
  rules, cumulation and the mixed-textile notes are not applied.
- The US is not covered: on 1 Dec 2026 HTSUS Chapter 99 (hts.usitc.gov)
  lists layered country-specific additional duties (9903.01.xx, 9903.02.xx,
  9903.88.xx) whose applicability depends on origin and entry date; the desk
  does not compute them.
- The freight index covers Shanghai lanes only; for Vietnam, Bangladesh,
  India, Cambodia and Taiwan the PAPER forwarder quote is used, with the
  Asia-Europe PSS added when the quote predates it.
- The UKCA/CE page (gov.uk) is read for reference only (no case uses it);
  its marker phrase is split by markup in the raw HTML, so the re-fetch
  reports it missing.
- One routed answer per fact, plus a pinned second opinion only for the
  pick's ports when it has 3 days or less to spare.
