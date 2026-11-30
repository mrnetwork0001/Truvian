# Localised campaigns and listings (ByteDance use cases #36 and #35)

Truvian carries an accepted ad campaign and a product listing into other markets, buys every translation and every product fact through Telegraph, and checks each localised asset before accepting it. A catalogue monitor re-buys the facts later and flags any asset that has become wrong.

**What this is, and is not.** The product is real (USDC deposits on Aave v3, Ethereum) and its facts are real Telegraph answers, but the campaign is Truvian's own example: **Aave did not commission it**, and no ad or listing was placed anywhere. The "Rates are variable" disclosure is Truvian's own rule, applied in each language; it is not a sourced legal requirement (see Limits).

## The use cases

| # | ByteDance brief | What runs here |
|---|---|---|
| 36 | Commercial media localisation: acquire translation through Telegraph, verify that localised content represents the original and meets market requirements, produce localised assets with ByteDance models, measure accuracy, translation quality, corrections, accepted deliverables and cost per usable asset | `src/scripts/localise.ts`: Telegraph `LANGUAGE_TRANSLATION_GENERAL` translates the two accepted Aave ads (from `campaigns/2026-11-30T13-57-49-938Z/`) and a listing into Spanish (Spain), Japanese and Portuguese (Brazil); fixed checks plus Seed 2.0 Lite back-translation and a second translation; Seedream renders each localised asset and Seed vision reads it back |
| 35 | International merchant and product intelligence: competitor pricing, local market facts and translations through Telegraph; ByteDance models keep listings accurate; monitor changes to the catalogue | The same runner buys the product's price (Aave's USDC rate), its competitors' (Compound v3, Spark) and 1,000 USD in EUR, JPY and BRL from Telegraph; Seed writes the listing from those facts only; `src/scripts/catalogue-monitor.ts` re-buys them and flags listings and ads whose figures drifted |
| 37 | Advertising performance and optimisation | Written up, not built: `docs/commerce/advertising-optimisation.md` (no performance data, no controlled experiment) |

## How it works

1. **Research (#35).** Six Telegraph answers at $0.01 each from Truvian's escrow: `CRYPTO_YIELD_RATE_GENERAL` for Aave v3, Compound v3 and Spark USDC on Ethereum, and `CURRENCY_EXCHANGE_CONVERT` for 1,000 USD into EUR, JPY and BRL. An FX answer is read at a plausible scale or refused.
2. **Listing master.** Seed 2.0 Lite writes an English listing from those facts only. The campaign agent's copy check (`checkCopy` in `adCampaign.ts`) refuses a number that is not a fact, a comparison the facts do not support, a missing "Rates are variable" or a forbidden promise; the text must fit Telegraph's 256-byte translation request.
3. **Translate.** Each source (2 ads, 1 listing) goes to `LANGUAGE_TRANSLATION_GENERAL` for each market, routed by the node to its ranked miner; the receipt, signal and answering miner are recorded. At most two asks are in flight.
4. **Verify the text** (`checkLocalised`): every number survives in the market's format (3,04 in Spain and Brazil) and none is added; product names survive (katakana accepted in Japan); the disclosure is there in the local language (variables / 変動 / variáveis); no forbidden promise in that language (garantizado, 保証, garantido...). Seed back-translates the result **without seeing the source**, and the back-translation must keep the source's numbers; a Seed judge scores the meaning 1-5 (below 4 fails) and compares Telegraph's translation with Seed's own, listing disagreements.
5. **Correct once.** A failed text is re-asked once, pinned to a different miner (TxLens, 9002; or Truvian's own NVIDIA miner, 7676, if TxLens gave the failing answer). It is recorded as a correction.
6. **Recover the fields.** The translation miners return one line. Seed splits it into headline, body and call to action, and the split is kept only if it is the translation character for character.
7. **Images.** Seedream renders each accepted asset with its localised headline and the rate; Seed vision transcribes the image's text, which must show "Aave" and the rate as the ads state it, no other number, no forbidden promise and no misspelt product name. A failed image is regenerated once with only the brand and the rate.
8. **Monitor (#35).** `catalogue-monitor.ts` reads a run, re-buys each fact an accepted asset states, and flags the asset when a figure is beyond the creative watch's tolerance (0.25 points for a rate, 2% for an exchange rate). It flags; it does not rewrite.

## Run it

```
npx tsx src/scripts/test-localise.ts                      # 14 no-network tests
npx tsx src/scripts/localise.ts [campaigns/<accepted run>] # ~20 Telegraph asks, ~10 images
npx tsx src/scripts/catalogue-monitor.ts [campaigns/localised/<run>]
```

Needs `TELEGRAPH_API_KEY` (escrow) and `ARK_API_KEY` (BytePlus ModelArk). Output: `campaigns/localised/<time>/report.json` (with its sha256; not wallet-signed) and one JPEG per image; monitor cycles in `campaigns/localised/monitor/`.

## Results

### Run 2 (accepted): `2026-11-30T23-16-45-664Z/`, 30 Nov 23:16 UTC

| Asset | Spanish (Spain) | Japanese | Portuguese (Brazil) |
|---|---|---|---|
| Ad 2 (story, "Your idle USDC could be earning 3.04% APY") | accepted | accepted after correction (routed ask timed out; pinned TxLens answered) | accepted |
| Ad 3 (banner, "Aave v3: Earn 3.04% APY on Ethereum USDC") | accepted | accepted | accepted |
| Listing (Seed, from Telegraph facts, plus the local FX line) | accepted after correction (timeout), "1.000 USDC ≈ 917,94 €" | **refused** (see below) | accepted, "1.000 USDC ≈ R$ 5.559,30" |

| Measure | Result |
|---|---|
| Accepted deliverables (localised text + checked image) | **8 of 9** |
| Corrections | 3 of 9 (33%): all three were routed asks that timed out at 90 s; the pinned re-ask passed twice |
| Factual accuracy | 8 of 8 source numbers kept on the first answer, in the market's format; no number added |
| Translation quality | Seed back-translation (made without the source) scored 5/5 for meaning on every answered text; Seed's own translation agreed with Telegraph's on all 9, 0 disagreements |
| Images | 8 rendered, 8 accepted on the first render (each shows "Aave" and the rate; read back by Seed vision) |
| Telegraph | 18 asks, $0.15 from escrow: 6 research answers and 12 translations at $0.01 (TxLens, 9002, answered every translation that came back); 3 asks timed out with no answer or receipt |
| ByteDance models | 8 Seedream images (~$0.144), 44 Seed 2.0 Lite calls, 22,472 tokens (not priced) |
| **Cost per usable asset** | **about $0.037** (Telegraph $0.15 + images $0.144, over 8 assets; Seed text tokens excluded) |

Every translation's receipt hash, signal link, answering miner and latency is in `report.json` under `assets[].attempts[].evidence`; the research answers are under `research`. The report's sha256 is `6061ea0b1fd8fb99ec8bbc460aa6d576bafa515ef825f3cf76461f2ad3e70d61`.

**The refusal was the check's mistake.** The Japanese listing's disclosure came back as "金利は可変です" ("rates are variable"), which is correct; the rule only accepted 変動. The refusal stays in the record as it happened; the rule now accepts both, with this case as a test, and the listing was not re-run.

**What Telegraph supplied for #35, and what it did not.** It supplied the product's own rate (Aave v3 USDC, 3.02%, TxLens), two competitors' rates (Compound v3 2.95%, TxLens; Spark 4.35%, Telegraph Sentinel Risk Intelligence) and the local-currency conversions (PREFLIGHT Infrastructure Signals). It did not supply any market requirement (no regulatory or advertising-rule intent answered for these markets), shipping or stock facts (none apply to a deposit product), or a check of the localised text by a native speaker. The `LIVE_SHELF_PRICE_GENERAL` miners price groceries and crypto spot, so a physical product's prices across markets were not attempted.

### Catalogue monitor: `monitor/2026-11-30T23-28-06-177Z.json`, 30 Nov 23:28 UTC

Re-bought the five facts the eight accepted assets state ($0.05): all **8 current**, 0 outdated. Aave's rate came back as 3.00% against the ads' 3.04% (inside the 0.25-point tolerance); the others were unchanged. Nothing was flagged in this cycle, so the flagging path is shown by the tests (`judgeStated`, `assetVerdict`), not by a real drift.

### Run 1 (superseded): `superseded/2026-11-30T23-01-12-061Z/`, 30 Nov 23:01 UTC

2 of 9 accepted. All Spanish and Portuguese texts passed, but every Japanese ask failed: the routed ask timed out three times, and the pinned correction to tr-mm-en-ja (55006) was refused by the node ("no request built for a miner ... carries the resolved input"). Six ad images were refused by **a bug in the runner**, not by the images: it wanted the raw answer 3.03948 where the ads state 3.04 (each image read back "Aave / 3,04%"). One listing image read back "Etheroum", which passed then; the image check now refuses misspelt product names. Telegraph $0.12 over 18 asks, 10 images (~$0.18). Run 2 fixed the bug, pinned corrections to TxLens, and recovered headline, body and call to action from the one-line translations.

### Total spent on this work

Telegraph escrow: $0.12 (run 1) + $0.15 (run 2) + $0.05 (monitor) + $0.01 (one pinned probe of TxLens in Japanese) = **$0.33** in recorded receipts; two further probes (Truvian's own 7676, 504 after 60 s; langwire 7337, HTTP 500) returned no receipt. ModelArk: 18 Seedream images (~$0.32) plus Seed text calls.

## Limits

- **Market requirements.** The only market rule applied is Truvian's own: the variable-rate disclosure must survive in the local language. A sourced rule was looked for in Spain: the CNMV's crypto advertising circular 1/2022 required a fixed risk warning, but the BOE lists it as repealed by Circular 1/2024 (BOE of 27 Dec 2024), so its wording was not applied as a requirement. Nothing was sourced for Japan or Brazil. Whether any of these ads would be lawful in those markets is for counsel, not this check.
- **What the checks cannot see.** They verify numbers, names, the disclosure, forbidden words and meaning as judged by Seed. They do not judge tone, cultural fit or idiom; Seed's agreement with the translation miner is a second model's opinion, not a native reviewer's.
- **One translation miner did nearly all the work.** The node routed almost every translation to TxLens; the per-language miners (tr-mm-en-ja and siblings) refuse pinned asks, and Truvian's own NVIDIA translation miner (7676) did not answer during these runs (its `/translate` hung for 60 s on 1 Dec while `/health` answered).
- **Images.** Seedream's text rendering is checked by reading it back, not by pixels; a correct read-back of a garbled glyph would pass. Seedream also drew logo-like marks next to "Aave" on some images; they are not Aave's logo, and these images must not be used as Aave brand material.
- **The judge is lenient.** Seed scored every answered translation 5/5 and agreed with every one; a second model's agreement is weak evidence, and a native reviewer would be the real test.
- **Costs.** Seed 2.0 Lite text tokens are counted in each report but not priced, since their per-token price was not verified here; cost per usable asset covers Telegraph and Seedream.
- **No performance.** Nothing was published, so nothing here says whether a localised ad sells. See `docs/commerce/advertising-optimisation.md`.
