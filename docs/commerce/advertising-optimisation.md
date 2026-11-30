# Advertising performance and optimisation (ByteDance use case #37): what Truvian covers, and what it does not

ByteDance's brief for #37 asks for an agent that "investigates advertising performance and recommends commercially meaningful improvements", uses ByteDance models "to produce improved creative material", and evaluates its recommendations "against historical campaign outcomes or controlled experiments".

Truvian covers one part of this: **whether an ad's claims are still true, and a corrected creative when they are not**. It does not measure performance. This page says which is which.

## What is built and has run

| Piece | What it does | Run on record |
|---|---|---|
| Campaign agent (#04) `src/scripts/ad-campaign.ts` | Buys a product's facts from Telegraph (Aave v3, Compound v3 and Spark USDC rates), has Seed 2.0 Lite plan the ads from those facts only, renders each visual with Seedream and reads the image's text back with Seed vision. A fixed check refuses any number that is not a researched fact, any comparison the facts do not support (including a true comparison that hides a better-paying competitor), a missing disclosure or a forbidden promise. | `campaigns/2026-11-30T13-57-49-938Z/`: 2 of 3 ads accepted. Ad 1 was refused because its image showed "200.0", a number no fact supports. |
| Creative watch (#06) `src/scripts/creative-watch.ts` | Holds live campaigns and the claims they make (a rate, a price, "pays more than X"). Each cycle it re-buys the facts, finds ads whose claims no longer hold, and has Seed rewrite them from the fresh facts, under the same number check. | `creative/runs/cre-2026-11-30T13-34-21-902Z.json`: of 4 example campaigns, 2 were outdated ("Earn 4.5%" while Aave paid 3.04%; "Compound pays more than Aave" while it paid 2.97% against 3.04%) and both were rewritten; 2 still held. 4 Telegraph answers, $0.04. |
| Localisation and catalogue monitor (#36, #35) `src/scripts/localise.ts`, `src/scripts/catalogue-monitor.ts` | Carries the accepted ads into Spanish, Japanese and Portuguese and flags any localised asset whose figure has drifted. | See `campaigns/localised/README.md`. |

Together these address the **creative-quality** half of optimisation: an ad that states a wrong rate, or a comparison that stopped being true, is both a compliance problem and wasted spend, and the watch finds and fixes it from bought, checkable facts rather than from a model's guess.

## What is NOT done

- **No performance data.** No ad was placed on any platform, so there are no impressions, clicks, conversions, CPA or ROAS. Nothing here reads an ad account (TikTok Ads Manager, Meta, Google). The word "optimisation" in this repository means "the claims are true again", never "performs better".
- **No controlled experiment.** No A/B or holdout test was run. There is no evidence that a rewritten ad performs better than the outdated one, only that it is accurate.
- **No historical campaign outcomes.** No past campaign's results were used to evaluate a recommendation.
- **The campaigns are examples.** The creative watch's four campaigns are written for the watch and labelled examples. The Aave campaign is Truvian's own: **Aave did not commission it**, and it ran nowhere.

## What closing the gap would take

1. An ad account's reporting API as an input (spend, impressions, clicks, conversions per creative), read-only.
2. A pre-registered test: the watch's rewritten creative against the outdated one, split traffic, a fixed conversion metric and stopping rule, so the claim "a true ad converts at least as well" can be tested rather than asserted.
3. Telegraph facts and the check log attached to each variant, so any lift (or loss) can be traced to a specific factual change.

None of these exist yet; they are described here so the boundary is clear.
