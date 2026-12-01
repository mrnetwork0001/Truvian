# One translation task, three AI clouds, measured

Use cases covered:

- **NVIDIA #22**: measure competing providers on a real workload (correctness,
  completeness, reliability, latency, cost per fulfilled task) and find where
  a smaller NVIDIA model matches the large ones at better economics.
- **NVIDIA #25**: reusable path to register a NIM-backed service as a Telegraph
  provider and contribute evaluation material:
  [REGISTER-NIM-PROVIDER.md](REGISTER-NIM-PROVIDER.md).
- **Tencent #32**: Hunyuan (general hy4 and the HY-MT2 7B translation model)
  measured against the competing providers, and a Hunyuan-backed provider
  prepared for Telegraph.
- **ByteDance #38**: Seed 2.0 Lite on BytePlus ModelArk measured the same way,
  with a Seed-backed provider prepared.

The task is the one Telegraph already routes: `LANGUAGE_TRANSLATION_GENERAL`,
served today by our NIM miner (registration 6234, node id 7676).

## Workload and metric

- **160 tasks per system**: 40 English sentences from FLORES-200 devtest, each
  translated into German, Spanish, Simplified Chinese and Japanese, scored
  against the professional references. Sentences picked deterministically
  (every 24th devtest line of 40 characters to 256 bytes, so each fits the
  intent's on-chain `text` slot). [data/](data/), licence CC BY-SA 4.0,
  attribution in [data/LICENSE.md](data/LICENSE.md).
- **Correctness**: corpus chrF (character 6-grams, beta 2), implemented in
  TypeScript ([`src/econ/metrics.ts`](../../src/econ/metrics.ts)) and checked
  against sacrebleu 2.6.0 to 1e-9 in the tests.
- **Completeness** (a task is *fulfilled* when all pass): non-empty; right
  script for the target language (and not the English handed back); numbers
  kept as digits wherever the reference keeps them; names and acronyms kept in
  German and Spanish wherever the reference keeps them; length 0.4x to 2.5x of
  the reference (catches commentary and truncation).
- **Reliability**: failure rate, after up to 3 (4 in the code now) attempts on
  429/5xx.
- **Cost per fulfilled task**: the run's total cost divided by fulfilled tasks.
  Prices below, with sources.
- Same prompt for every general model ("Translate the following English text
  into X. Reply with the translation only, nothing else."), temperature 0,
  reasoning off. Riva takes the lowercase pair as its system message, as our
  miner sends it.

## Results (run 2026-11-30, 23:00 UTC)

| System | Cloud | Size | chrF de | es | zh | ja | **mean chrF** | vs best | fulfilled | failed | p50 s alone | p95 s alone | cost per 1,000 fulfilled |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Seed 2.0 Lite (`seed-2-0-lite-260428`) | ByteDance | not published | 71.67 | 58.12 | 40.15 | 38.36 | **52.08** | 100% | 154/160 | 0 | 1.21 | 2.07 | $0.099 (list price) |
| Nemotron 3 Ultra 550B (55B active) | NVIDIA | 550B | 68.40 | 56.62 | 41.32 | 39.86 | **51.55** | 99% | 156/160 | 0 | 0.95 | 3.32 | $0.111 (list price) |
| Nemotron 3.5 Super 120B (12B active) | NVIDIA | 120B | 70.96 | 56.65 | 39.45 | 37.95 | **51.25** | 98% | 155/160 | 0 | 0.57 | 0.85 | $0.026 (list price) |
| Hunyuan HY-MT2 7B (`tencent/hy-mt2-7b`) | Tencent | 7B specialist | 69.64 | 57.36 | 37.55 | 37.07 | **50.41** | 97% | 154/160 | 0 | 1.13 | 3.42 | **$0.016 (billed)** |
| Hunyuan hy4 (`tencent/hy4`) | Tencent | not published | 69.14 | 57.35 | 33.29 | 35.32 | **48.78** | 94% | 154/160 | 0 | 1.84 | 2.43 | $0.076 (billed) |
| Riva Translate 4B (our miner's model) | NVIDIA | 4B specialist | 65.13 | 55.42 | 33.08 | 37.93 | **47.89** | 92% | 154/160 | 0 | 2.40 | 33.66 | unknown |
| Nemotron 3.5 Lightning 30B (3B active) | NVIDIA | 30B | 62.77 | 54.30 | 33.03 | 36.21 | **46.58** | 89% | 154/160 | 0 | 0.49 | 0.70 | $0.012 (list price) |

Machine-written versions: [results/results.md](results/results.md),
[results/summary.json](results/summary.json); every task's output, chrF,
checks, latency, tokens and cost in [results/raw/](results/raw/).

**Latency, two ways.** The "alone" columns are from
[results/latency.json](results/latency.json): each system called one at a
time on the same 10 German tasks, from our development machine. In the main
run (4 calls at a time per system, all seven at once) NVIDIA's free hosted
endpoints queued our own load: p50 29 to 31 s and p95 about 62 s for all four
NIM models, against 5.6 s (Seed) and 11 s (Hunyuan). Those figures are in
`summary.json`; they measure the free endpoint under our load, not the models.

**Reliability.** No task failed in the main run, but Hunyuan HY-MT2 7B needed
a retry on 16 of 160 calls (OpenRouter: "temporarily rate-limited upstream"),
and in the latency run 1 of 10 calls failed after 4 attempts. Riva's p95 of
34 s alone matches what our server sees (below).

## What the numbers say

- **A smaller NVIDIA model matches the large one.** Nemotron 3.5 Super 120B
  (12B active) reaches 99.4% of the 550B model's chrF (51.25 vs 51.55),
  beats it in German and Spanish, and costs about a quarter as much per
  fulfilled task at list price ($0.026 vs $0.111 per 1,000), answering faster
  when called alone (0.57 s vs 0.95 s p50).
- **Hunyuan's specialist beats Hunyuan's generalist at a fifth of the cost.**
  HY-MT2 7B scored 50.41 vs hy4's 48.78 at a billed $0.016 vs $0.076 per 1,000
  fulfilled translations: the cheapest billed cost per fulfilled task here,
  within 97% of the best score. Its weakness is upstream rate limits.
- **Seed 2.0 Lite was the most accurate** (52.08), at about the large NVIDIA
  model's cost (list price), with the steadiest latency outside NVIDIA
  (p95 2.07 s alone).
- **Riva Translate 4B, the model our live miner runs, is the second-weakest
  here** (47.89, 93% of the 550B) and the slowest and least steady on
  NVIDIA's hosted API. On this evidence the miner would gain quality and speed
  by translating with Nemotron 3.5 Super 120B; we have not changed it.
- Completeness separates the systems little: 154 to 156 of 160 everywhere.
  The misses are mostly numbers written as words ("vier Monate" for "4
  months", "二十多岁" for "20s") and acronyms expanded ("NSW").

## Prices, and what is unknown

| System | Input / output, USD per 1M tokens | Source (read 2026-11-30) | Billed to us |
|---|---|---|---|
| NVIDIA NIM (all four) | not published | build.nvidia.com: "Free inference with leading models" | $0 |
| Nemotron 3.5 Lightning, Super, 3 Ultra | 0.07/0.20, 0.15/0.45, 0.50/2.15 | [OpenRouter models API](https://openrouter.ai/api/v1/models), same model ids | used for the cost column only |
| Riva Translate 4B | **unknown**: not listed on OpenRouter or with a per-token price anywhere we found | | |
| Hunyuan hy4, HY-MT2 7B | 0.417/1.2505, 0.074/0.295 | OpenRouter, pinned to provider Tencent, no fallback | per call, from `usage.cost` |
| Seed 2.0 Lite | 0.25/2.00 (prompts under 128K) | OpenRouter listing for `bytedance-seed/seed-2.0-lite` | **unknown**: we called BytePlus ModelArk, whose pricing page rendered no table for us and whose API reports no per-call cost |

## Through Telegraph

Same metric, four of the same tasks bought through the node on 2026-11-30
(finished 23:15 UTC), one ask in flight at a time
([results/telegraph.json](results/telegraph.json)).

The node's ranking for `LANGUAGE_TRANSLATION_GENERAL`, epoch 90: #1 TxLens
(9002) 0.1879, #2 PREFLIGHT Infrastructure Signals (20260828) 0.1405,
#3 LiveCert (4433) 0.1145, #4 Tr Popcat (190084) 0.104, #5 ChainSight (302)
0.1017, #6 **our NIM miner (7676) 0**.

| Task | Routed: miner (rank) | chrF | time | receipt | signal | Best direct system on the task |
|---|---|---:|---:|---|---|---|
| devtest-76, de | TxLens (#1) | **85.42** | 43.8 s | `0x82b91383…79e3` | `0x88fb8628…7f18` | hy4 76.09 |
| devtest-320, zh | PREFLIGHT (#2) | 14.19 | 9.9 s | `0x8177375f…6c99` | `0x14eb52ca…0b06` | Seed 28.24 |
| devtest-566, ja | TxLens (#1) | 35.40 | 34.8 s | `0x06950452…e5b6` | `0xaa0e1d1f…6a61` | Nemotron 30B 52.74 |
| devtest-807, es | TxLens (#1) | 56.49 | 46.8 s | `0x5abb3cc0…85c1` | `0x862695cb…7148` | Nemotron 550B 74.02 |

Mean chrF over these four: routed 47.88; direct Seed 53.65, Nemotron 550B
50.80, Nemotron 120B 49.11, Riva 46.01, hy-mt2 45.41, Nemotron 30B 45.23, hy4
44.26. Four tasks are too few to rank anyone; they show the node's routed
answers sit inside the direct systems' range at $0.01 each and 10 to 47 s.
All four routed answers filled the four fields; TxLens's `brief` was the whole
translation, not cut to 80 characters as the intent defines it.

**Pinned to our miner 7676: 4 of 4 failed**, each a `504 Gateway time-out`
from the node after 60 s. Calling the miner directly
(`https://miner.truvian.xyz/nvidia/translate`) twice, the second time at
23:30 UTC, returned
`502 MODEL_UNAVAILABLE`, "The operation was aborted due to timeout": the
miner's call to NVIDIA's hosted Riva endpoint did not answer within its 60 s
limit. Our benchmark sent about 680 NIM calls between 23:00 and 23:30 UTC;
if the server uses the same NVIDIA key, that load may have contributed. It was
still failing after the benchmark ended.

Paid: $0.04 for the four routed answers (receipts above). The pinned asks
returned no receipt; whether the node billed them is not known (a 504 can
still be billed, see `askApiKeyWithRetry` in `src/shield/telegraph.ts`).

## Providers prepared (not registered)

The miner takes `TRANSLATE_BACKEND` (default unchanged: NIM):

| Backend | Model | YAML | Node id (free on 2026-11-30) |
|---|---|---|---|
| unset / `nim` | Riva Translate 4B + Nemotron 3.5 Bolt | [`telegraph/truvian-nvidia-miner.yaml`](../../telegraph/truvian-nvidia-miner.yaml) (live, 6234) | 7676 |
| `hunyuan` | `tencent/hy-mt2-7b` (`TRANSLATE_HUNYUAN_MODEL`) | [`telegraph/truvian-hunyuan-miner.yaml`](../../telegraph/truvian-hunyuan-miner.yaml) | 7677 |
| `seed` | `seed-2-0-lite-260428` (`TRANSLATE_SEED_MODEL`) | [`telegraph/truvian-seed-miner.yaml`](../../telegraph/truvian-seed-miner.yaml) | 7678 |

All three were started locally and translated the same German sentence into
French (auto-detected source); an unsupported language was refused with the
reason. Registering is a signed transaction with a bond; the steps are in
[REGISTER-NIM-PROVIDER.md](REGISTER-NIM-PROVIDER.md#4-pin-the-yaml-and-register).

## How to run

```bash
npx tsx src/econ/test-econ.ts                 # no network: metric vs sacrebleu, checks, summary, backend choice
npx tsx src/econ/run-bench.ts                 # 7 systems x 160 tasks (NVIDIA_API_KEY, HUNYUAN_API_KEY, ARK_API_KEY)
npx tsx src/econ/run-bench.ts riva-4b,hy4     # some systems; the summary keeps the others' saved results
npx tsx src/econ/run-bench.ts --latency 10    # each system alone, one call at a time
npx tsx src/econ/run-bench.ts --rescore       # re-score saved outputs, no calls
npx tsx src/econ/telegraph-buy.ts             # 8 paid asks (TELEGRAPH_API_KEY escrow)
npx tsx src/econ/build-workload.ts <flores200_dataset> 40   # rebuild the sample
TRANSLATE_BACKEND=seed npx tsx src/nvidia/translateMiner.ts # the miner on another cloud
```

NIM calls are spaced to `ECON_NIM_RPM` per minute (default 30) since the run
above, which sent them unspaced; the live miner may share the key.

## What is real and what is not

- Real: every output, score, latency and token count above came from the
  calls recorded in `results/`. The Telegraph answers were paid from our own
  test-USDC escrow; they are our test purchases, not customers.
- Spend: Hunyuan billed $0.0117 (hy4) and $0.0024 (HY-MT2) for the main run;
  Seed's 11,764 input and 6,183 output tokens are about $0.015 at the
  OpenRouter list price (ModelArk's actual charge unknown); NVIDIA $0. The
  latency run, probes and local miner checks added a few hundred more tokens.
  Telegraph: $0.04 test USDC (plus up to $0.04 if the 504s were billed).
- Not real: the "list price" cost of the NVIDIA models (our calls were free;
  the column shows what the same models cost on a paid endpoint) and of Seed
  (stand-in price). Riva's cost is unknown.
- Not done: the Hunyuan and Seed providers are not registered or deployed;
  the evaluation material is not submitted to the node's pool; four tasks
  through Telegraph are a sample, not a ranking; one run per system at
  temperature 0, no repeats.


## Registered (1 Dec 2026)

Both prepared providers are now on Telegraph, registered from the translation wallet `0x72E0…db63` (the wallet of 6234), descriptors pinned at commit `2723b2f`:

| Registration | Node id | Model | Endpoint | Transaction | First paid ask (pinned, $0.01) |
|---|---|---|---|---|---|
| 6266 | 7677 | Tencent Hunyuan HY-MT2 7B | `https://miner.truvian.xyz/hunyuan/translate` | [`0x513438ee…`](https://sepolia.etherscan.io/tx/0x513438ee43084509967c93004c81e16ae41d4f2ba5cf5080a847baf75d2a0469) | receipt `0x8502ba663df6e1fd8332e9ee44249ed1de805588336421a8184ae5c20ddfaffc`, [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xde06f5c0ae2d671200bef01b8ff64c4edd9c1203644da36313139f8c7cd9e4f6), 30.3 s |
| 6267 | 7678 | ByteDance Seed 2.0 Lite | `https://miner.truvian.xyz/seed/translate` | [`0x7e02f5d1…`](https://sepolia.etherscan.io/tx/0x7e02f5d10cca12755f828b83e78c311b46e7b2027447876395e0ec49d02ca4b9) | receipt `0x3f08b87e7d0a76e57ac829f7b0c5750228988ceda05c4d4ed1813d5f425e0dde`, [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xaadffcefeb06d1af702472c3e8cd85b67e2a750521635183338cf7bcd5655e9c), 10.0 s |

Both were active on the node within about 20 minutes. The first asks were ours ("Payment is due within 30 days of the invoice date." into German); they are in their 7-day grace period, so they have no rank yet. Also on 1 Dec, miner 6234 itself moved from Riva Translate 4B, which had stopped answering our server, to Nemotron 3.5 Super 120B (`NIM_TRANSLATE_MODEL`).
