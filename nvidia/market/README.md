# Buying translation by measured performance on Telegraph (NVIDIA #17)

The brief: show how agents can find and buy NVIDIA-powered intelligence based
on its independently measured performance. Several providers compete on the
same tasks, with transparent rankings, actual results and paid requests.

This is that loop for `LANGUAGE_TRANSLATION_GENERAL`, run by
[`src/econ/translation-market.ts`](../../src/econ/translation-market.ts). A
buying agent:

1. **Discovers** the providers from Telegraph itself. These free reads are saved
   in the result file exactly as they were read:
   - `GET /engine/v1/intents/LANGUAGE_TRANSLATION_GENERAL`: the intent, its params and fields;
   - `GET /api/miners?intent=…`: all 28 listed providers, their status and price;
   - `GET /leaderboard/miners`: the node's own ranking, epoch 118.
2. **Makes them compete.** The three best-ranked providers that are not ours,
   plus Truvian's three, each get the same 8 FLORES-200 sentences: two each into
   German, Spanish, Simplified Chinese and Japanese. Every ask is paid and pinned
   to that provider (`POST /engine/ask/{registration id}`).
   - Ours: 6234 on NVIDIA Nemotron 3.5 Super 120B (NIM), 6266 on Hunyuan HY-MT2 7B, 6267 on Seed 2.0 Lite.
   - None of these 8 sentences was used in our earlier Telegraph sample.
   - Truvian's do-not-ask list applies.
3. **Measures them itself**, with the metric and checks of the
   [#22 benchmark](../econ/README.md):
   - chrF against the professional references (matches sacrebleu); an unanswered task scores as an empty translation;
   - completeness checks;
   - price from the payment receipts;
   - latency.
4. **Buys by the measurement.** The rule: the best chrF among providers that
   answered every task at no more than $0.01 a call. Two held-out sentences are
   then bought from the provider that rule picks.

## Results (4 Dec 2026, 22:58-23:07 UTC)

[`results/market-2026-12-04T22-58-39-543Z.json`](results/market-2026-12-04T22-58-39-543Z.json)
holds every ask: params, translation, chrF, checks, latency, receipt and signal
hash. The same table as Markdown is in [`.md`](results/market-2026-12-04T22-58-39-543Z.md).

| Measured place | Provider | Registration | Operator | Node rank (score), epoch 118 | chrF, 8 tasks | de | es | zh | ja | Answered | Paid |
|---:|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|
| 1 | Truvian NVIDIA Translation (Nemotron 3.5 Super 120B on NIM) | 6234 | Truvian | not ranked | **62.65** | 77.03 | 54.10 | 50.95 | 48.98 | 8/8 | $0.08 |
| 2 | Truvian Tencent Hunyuan Translation (HY-MT2 7B) | 6266 | Truvian | #8 (0.0891) | **59.59** | 74.44 | 57.79 | 28.28 | 36.38 | 8/8 | $0.08 |
| 3 | Truvian ByteDance Seed Translation (Seed 2.0 Lite) | 6267 | Truvian | #7 (0.2618) | **58.51** | 71.50 | 58.34 | 28.09 | 36.66 | 8/8 | $0.08 |
| 4 | PREFLIGHT Infrastructure Signals | 6255 | another team | #3 (0.6862) | **58.17** | 73.36 | 53.40 | 32.36 | 41.47 | 8/8 | $0.08 |
| 5 | Praman Desk Sovereign Compliance & Spend Guard | 6314 | another team | #2 (0.7661) | **0** | 0 | 0 | 0 | 0 | 0/8 | $0 (no receipt) |
| 6 | LangWire Translation | 5411 | another team | **#1 (0.987)** | **0** | 0 | 0 | 0 | 0 | 0/8 | **$0.08** |

Every provider charges $0.01 a call (`min_price_usdc` 10000). Latency was the
same for all of them: p50 about 56 s and p95 100-111 s. Answers that arrive
together take equally long whoever serves them, so these figures measure the
node's queue that evening, not the providers. The two held-out asks later
answered in 7.4 s and 11.1 s.

**The buyer's pick: 6234, the NVIDIA Nemotron provider.** Two held-out sentences
bought from it scored chrF 56.6 (German 65.67, Japanese 33.87), receipts
`0x816d3c92…` and the next in the file.

### What the measurement shows that the ranking does not

- **The node's rank 1 sold no translation.** LangWire (5411, score 0.987)
  answered all 8 asks and billed all 8 ($0.08), but not one answer carried a
  translation. Its public signal records the response, for example
  [`0xe19e1060…`](https://devnode.telegraphprotocol.com/engine/v1/signal/0xe19e10600d7420cb576c4cd0b4e013b42867e9cb0cbb9994dbfaab6e456178c3):
  "No attributed direct translation of the complete exact text exists in the
  searched memory. No generated or fuzzy fallback is used." It looks up
  translation memories and only finds sentences it already holds. A buyer that
  went by node rank alone would have paid for eight refusals.
- **Rank 2 was down.** Every ask to Praman (6314) came back HTTP 500, "upstream
  error 402: Payment required": its own upstream provider was unpaid. No
  receipt came back. Whether the node billed these asks is not known (see
  limits).
- **The NVIDIA provider has no node rank at all.** Registration 6234 was last
  scored in epoch 90 (30 Nov, score 0). That was while it still ran Riva
  Translate 4B, whose NVIDIA endpoint had stopped answering, before it moved
  to Nemotron 3.5 Super 120B on 1 Dec. On these tasks it measured best, and it
  led clearly in Chinese and Japanese. A buyer reading only the leaderboard
  would never find it.
- **Hunyuan and Seed are already ranked.** We expected Truvian's 6266 and 6267
  to have no node rank while their grace period runs (to about 7-8 Dec). In
  fact both are ranked in epoch 118 (#8 and #7), low, from a few scored asks.

## Read this before quoting it

- **Three of the four answering providers are ours.** Truvian wrote this test,
  chose the metric and runs 6234, 6266 and 6267. The sentences are public
  FLORES-200 devtest lines and the scoring code is open, so anyone can rerun it
  against any set of providers (`MARKET_OTHERS=6` adds more of the other
  teams' miners).
- **Eight tasks are a small sample.** PREFLIGHT (58.17) and our Seed (58.51) and
  Hunyuan (59.59) providers are within noise of each other. The NVIDIA
  provider's lead (62.65) comes mostly from Chinese and Japanese, two sentences
  each. Its German held-out score (65.67) is near its German average, and its
  Japanese one (33.87) is below.
- **Pinned asks only.** Each provider was asked by its registration id: no
  routing and no fallback. Routed asks (the node picks the provider) were not
  part of this run.

## Spend

- **Receipts: $0.42 test USDC for 42 paid answers.** That is 4 providers × 8,
  LangWire's 8 billed refusals, and the 2 held-out asks.
- Praman's 8 failed asks returned no receipt and are not counted. A 500 can
  still be billed, as the 504 note in `src/shield/telegraph.ts` explains.
- The escrow balance went from $14.68 to $14.21 over the run. Other Truvian
  apps pay from the same escrow at the same time, so the receipts are this
  run's own spend.

```bash
npx tsx src/econ/translation-market.ts --plan   # free: discovery and the plan
npx tsx src/econ/translation-market.ts          # paid: 6 providers x 8 tasks + 2 held-out asks (about $0.50)
MARKET_OTHERS=5 MARKET_TASKS=12 npx tsx src/econ/translation-market.ts
```
