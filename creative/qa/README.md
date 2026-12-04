# Independent creative QA (ByteDance use case #05)

> Build a system that independently evaluates AI-generated videos and images against the customer's original requirements. Check product appearance, factual claims, text accuracy, brand consistency and visual continuity. Identify specific problems and demonstrate how they can be corrected. Measure whether this reduces rejected generations, manual review and the cost of producing commercially usable content.

`npm run creative-qa` generates ads from customer briefs, checks each image against its brief, regenerates the ones it refuses with the problems named, and writes a signed report. `npm run creative-qa score <run>` measures a run against hand labels. The rules are in [`src/shield/commerce/creativeQa.ts`](../../src/shield/commerce/creativeQa.ts), the runner in [`src/scripts/creative-qa.ts`](../../src/scripts/creative-qa.ts) and the tests in `npm run test:creative-qa`.

**What is real and what is not.** The three briefs are **EXAMPLES**: Nimbrel (a hardware wallet), Corvalo (a USDC savings app that deposits into Aave v3) and Tessaly (a crypto debit card) are invented brands written for this run. No advertiser commissioned them and no ad was placed. Real: every image (Seedream, BytePlus ModelArk), every reading (Seed 2.0 Lite vision), every fact (paid Telegraph answers with receipts), the chain checks, and the costs. The hand labels are one labeller's judgement (see "How accurate is the QA").

**Video.** Not checked. One task request to `seedance-1-0-pro-fast-251015` on 4 Dec 2026 got back HTTP 404 `ModelNotOpen` ("has not activated the model"). No Seedance model is turned on for this ModelArk key, so no video was made and nothing here claims a video check.

## Method

A brief sets out the product (a description plus multiple-choice attributes, e.g. "How many orange buttons? none / one / two or more: one") and the parts a continuity comparison may name. It also sets out the brand: its name and approved spellings, colours with each one's minimum share of the pixels, the disclosure, and banned words. Each asset gets an approved headline, which may quote a fact (`Earn {aave-usdc-apy} on USDC`) and may make a claim (`under $0.01` is `below base-transfer-usd 0.01`; `Pays more than Compound` is `greater aave-usdc-apy compound-usdc-apy`).

1. **Facts.** The runner buys each fact from Telegraph and checks the Base gas price against `eth_gasPrice` on Base (within a factor of 3) and the ETH price against the Uniswap v3 USDC/WETH pool (within 1%). A fact that disagrees with the chain is not used.
2. **Generate.** Seedream (`dola-seedream-5-0-flash-260915`, the model the ad campaign agent uses) renders each asset from the brief alone, and the prompt names the exact words allowed on the image.
3. **Read.** Seed 2.0 Lite (`seed-2-0-lite-260428`) only reads and describes. It transcribes the text, answers the brief's product questions from fixed options, and says which listed parts differ from the set's reference image. ffmpeg decodes the pixels (128 x 128) and the colour shares are counted in integer basis points.
4. **Judge.** Pure rules, with no floats (decimals compared as scaled integers):
   - **factual claims**: every claim in the approved copy holds against the facts; every number the image shows is a quoted fact or a stated bound; no banned or forbidden promise appears;
   - **text accuracy**: the headline is on the image exactly (spelling, case, punctuation), and no word outside the approved copy appears;
   - **brand consistency**: the name appears in an approved spelling, and a near miss within two edits counts as a misspelling; the disclosure appears word for word; each brand colour reaches its share;
   - **product appearance**: one product, and every attribute as the brief sets it;
   - **visual continuity**: the same product design as the set's reference. The reference is the first image in the set that passes text, brand and product.
5. **Correct.** A refused image is regenerated from the original prompt plus one instruction per problem (for example "Render the headline exactly as …", "Show no number except 3.35.", "Keep the smartphone identical to the reference image, especially its screen layout."). For product or continuity problems the reference image goes in as Seedream's input. Each asset gets at most two corrections. A problem regeneration cannot fix goes straight to a person: a claim the facts do not support, or a model answer that could not be read.

## Results (run of 4 Dec 2026, 23:04 UTC)

[`2026-12-04T23-04-19-426Z/`](2026-12-04T23-04-19-426Z): every image, `report.json` (signed like a memo: sha256 `fed269ba…610dfe`, signer `0x956a…3245`), `labels.json` and `scored.json`.

| Measure | Value |
|---|---|
| Assets (3 EXAMPLE briefs x 5) | 15; 12 generated (the 3 that quote the ETH price were not, because that fact failed its chain check) |
| Rejected on the first pass | 11 of 15 (73.3%) |
| Problems found, first pass | factual 4 (claim false 3, number not a fact 1), text 2 (headline wrong 1, unapproved word 1), brand 1 (colour short), product 0, continuity 5 |
| Regenerations (at most 2 per asset) | 9 |
| Accepted after correction | 7 (3 of them after a correction) |
| Rejected after correction | 8 of 15 (53.3%) |
| Needing a person | 8 (3 ETH-price assets with no usable fact, 3 Nimbrel assets whose "under $0.01" claim is false, 2 still refused after two corrections) |
| QA agrees with the hand label | 13 of 21 images (61.9%) |
| accepted: label usable / unusable | 4 / 3 |
| refused: label unusable / usable | 9 / 5 |
| agreement by check | factual 21/21, brand 20/21, text 18/21, product 15/21, continuity 12/21 |

| | Without QA (a person reviews every first-pass image) | With QA |
|---|---|---|
| Images generated | 12 | 21 |
| Usable assets (hand label) | 5 | 4 delivered, plus 3 delivered that the label rejects |
| Images a person reviews | 12 | 8 |
| Generation and model cost | $0.2160 | $0.4478 |
| Cost per usable asset | $0.0432 | $0.1120 |

**Answer to the use case, on this run.** The QA cut manual review from 12 images to 8. It did not cut the cost of a usable asset: that rose from $0.043 to $0.112, because corrections cost images and 5 usable images were refused. Rejected generations were not cut either: 3 images the label rejects got through. Where the QA is exact is the facts. All 21 factual verdicts agree with the label, and it caught problems a person reviewing pictures would likely miss:
- the Nimbrel headline "Send USDC on Base for under $0.01" was false at the time, because the bought Base transfer fee was **$0.013**;
- Seedream put an invented **8.50%** on a Corvalo phone, where Aave pays 3.35%;
- the ETH price TxLens answered was **3.8% off** the Uniswap pool, so no ad quoted it;
- in a trial run before the measured ones, a Base gas answer of 2.427 gwei was **8x** Base's own `eth_gasPrice` (0.286 gwei) and was refused.

**Where it is weak, and why.** Continuity is the weak check (12/21). Seed's comparison names "shape" or "screen layout" when the same device is shown from another angle (b2-try1, b4-try1, a4-try1 were refused for this), and it missed a squarer device (a2-try1 accepted). The product check missed what its questions did not ask. The Corvalo brief requires one rate figure on the screen, but its attributes only ask the phone and screen colours, so screens carrying the headline instead were accepted (b3-try3, b5-try1). The vision model also counted one orange button on a device with two (a5-try1). Seed read Nimbrel's square logo mark as the letter "O", which made an unapproved-text refusal (a4-try2). Looked at after the fact (so not a tuned result): with continuity left out of both the rule and the label, agreement is 14/21 on this run and 18/20 on the superseded one.

What would plausibly help: a question for every product requirement (the questions are the spec), continuity judged by a person or by the attribute answers rather than a free comparison, and logo marks declared in the brief.

## The superseded run (4 Dec 2026, 22:54 UTC)

[`superseded/2026-12-04T22-54-37-662Z/`](superseded/2026-12-04T22-54-37-662Z) (report sha256 `89e083aa…79e282`, labels and scores included). This run picked the set's reference as the first image that passed the product check alone. On Tessaly that image was c2-try1, whose card carried a second, truncated wordmark "TESSAL". Every other card was then refused for a different "printed name", and the correction fed the defective reference to Seedream, which copied it (c2-try3 is near identical to c2-try1). It also refused Corvalo phones shown upright against a reference lying sideways. Its numbers: first-pass rejects 13/15, after correction 11/15, 11 to a person, agreement 15/20 (factual 20/20, continuity 12/20), cost per usable asset $0.136 with QA against $0.043 without. Both fixes (the reference must pass text, brand and product; the comparison ignores orientation) are in the code, and the measured run above used them. Two of its facts (the Compound rate and the ETH price) were refused by the node, so b3/b5 went to a person as unverified and c1/c3/c5 were not generated.

Calibration, before either measured run: a 4-image trial on Nimbrel showed a visibly correct orange button covering 9 bp of the image. The accent-colour minimums were lowered from 20 to 5 bp (orange) and from 100 to 30 bp (Tessaly purple). The trial is not part of either measured run, and its images were not kept.

## How accurate is the QA: the hand labels

The agent that built the QA labelled every image in both runs (41 images) by looking at each one against its brief. It recorded "usable" and the checks that fail; the run's facts decide whether a claim holds. Labels were made before reading the verdicts, but the labeller could see which assets had been regenerated. The standard is in each `labels.json`: a careful brand reviewer would ship it as is. Incidental scene glyphs (laptop keycaps) and letterless logo marks do not count as text. This is one labeller with a known interest in the result, so treat the agreement figures as indicative rather than a benchmark.

## Costs

| | Trial (4 images) | Superseded run | Measured run | Total |
|---|---|---|---|---|
| Telegraph answers (escrow, $0.01 each) | 1, $0.01 | 2, $0.02 (2 more refused, not billed) | 2, $0.02 (2 reused from the superseded run) | **$0.05** |
| Seedream images (about $0.018 each, the ad agent's figure) | 4, $0.072 | 20, $0.360 | 21, $0.378 | 45, $0.810 |
| Seed 2.0 Lite reads (OpenRouter list price $0.25 / $2.00 per M tokens, stand-in for ModelArk's bill) | 11 calls, $0.0054 | 57 calls, $0.0282 | 60 calls, $0.0298 | $0.063 |
| Seedance probe | refused | | | $0 |

ModelArk in all: about **$0.87**. Per-call ModelArk billing is not reported, so image and token costs are estimates at the prices above.

## Receipts (Telegraph signals)

| Fact | Answer | Miner (registration) | Receipt | Signal |
|---|---|---|---|---|
| Base transfer fee (trial) | $0.071 at 2.427 gwei, **refused** (Base's eth_gasPrice 0.286 gwei) | ChainSight (6204) | `0x01c6ac90…14fdcb` | [`0xb9340227…991c16`](https://devnode.telegraphprotocol.com/engine/v1/signal/0xb93402275d1a83a5bc74f1c78fe50625e8f947c88ed50188c0a6c226cf991c16) |
| Aave v3 USDC supply APY | 3.35% | TxLens (6121) | `0x2f865f9f…fdbdba` | [`0x273f3b82…3ef0e`](https://devnode.telegraphprotocol.com/engine/v1/signal/0x273f3b8246bcbd131457d7943a82b48fec8354899b2d8cd70c0cc199a433ef0e) |
| Base transfer fee | $0.013 at 0.4533 gwei (Base's eth_gasPrice 0.4505 gwei) | ChainSight (6204) | `0x04a58a1c…a827d` | [`0xed4b5a69…de4399`](https://devnode.telegraphprotocol.com/engine/v1/signal/0xed4b5a69e7687f564fca5ea41270ceb8a9e069e2907b6a12edac217aecde4399) |
| Compound v3 USDC supply APY (pinned) | 2.61% | TxLens (6121) | `0x38f85c98…2b1bc5` | [`0x5bdfb313…48cca7`](https://devnode.telegraphprotocol.com/engine/v1/signal/0x5bdfb313c7ed2039c18341deee04e902c4ddc78c93e607f1cbac57061d48cca7) |
| ETH price (pinned) | **refused**: 3.8% off the Uniswap v3 pool | TxLens (6121) | `0x828ef915…bfd4a` | [`0xa487872b…ba19af`](https://devnode.telegraphprotocol.com/engine/v1/signal/0xa487872b403d20fb10eac109c69f42fa0278e1aca6bc2f1d68c44974f3ba19af) |

In the superseded run, the routed asks for the Compound rate and the ETH price were refused by the node before delivery ("insufficient escrow for delivery: … price=15000000 μUSDC"). Neither was billed. The measured run therefore asked those two of TxLens by name, whose listed minimum price is $0.01.

## Running it

```
npm run test:creative-qa
npm run creative-qa                                    # ARK_API_KEY, TELEGRAPH_API_KEY, ffmpeg on PATH
CREATIVE_QA_FACTS_FROM=creative/qa/<run>/report.json CREATIVE_QA_PIN=compound-usdc-apy=6121 npm run creative-qa
npm run creative-qa score creative/qa/<run>            # needs <run>/labels.json
```

`CREATIVE_QA_MAX_IMAGES` caps the images (default 36). `CREATIVE_QA_ONLY` and `CREATIVE_QA_ASSETS` narrow a trial.
