# NVIDIA: specialist vs general model, and a specialist miner

## Translation benchmark (30 Nov 2026)

Same 160 sentences for both models: WMT23 general test set, 40 per pair
(en-de, en-zh, en-ja, en-ru), picked deterministically, scored with sacrebleu
against the professional references. Both models were called on NVIDIA's
hosted API (`integrate.api.nvidia.com`) from the same machine at temperature 0.

| | Riva Translate 4B (`nvidia/riva-translate-4b-instruct-v2`) | Nemotron 3 Ultra 550B (`nvidia/nemotron-3-ultra-550b-a55b`) |
|---|---:|---:|
| chrF, en-de | 64.86 | 68.21 |
| chrF, en-zh | 37.29 | 39.43 |
| chrF, en-ja | 27.76 | 33.02 |
| chrF, en-ru (39 sentences both answered) | 55.40 | 56.46 |
| **mean chrF** | **46.33** | **49.28** |
| median seconds per answer | **0.97** | 4.30 |
| completion tokens per answer | **40** | 242 (incl. hidden reasoning) |

**Result:** the general 550B model translates better on every pair, narrowly
except for Japanese. The 4B specialist reaches about 94% of its chrF, answers
about 4.4 times faster and spends about 6 times fewer tokens. In Japanese it
keeps brand names in Latin script (Balenciaga, Kering) where the references and
the large model use katakana, which explains most of that gap.

So the specialist does not win on quality; it wins on speed and cost per
answer, at a small quality price. That is the trade-off a buyer chooses on.

**Prompt format matters.** Riva Translate takes the language pair as its system
message, in lowercase (`en-zh-cn`). With the casing NVIDIA's language list
uses (`en-zh-CN`, `en-es-US`) it returned unrelated Lithuanian and Czech text in
our test.

Reproduce: `sacrebleu -t wmt23 -l <pair> --echo src > src.<pair>` (and `ref`),
then `python nvidia/bench/mt_bench.py <that dir> 40`. Per-request outputs,
latency and token counts are in [`bench/results/`](bench/results/).

## Where latency is measured

The benchmark's timings were taken from our development machine. From our
servers the same API answers Riva Translate in about 13 seconds instead of
about 0.6 (30 Nov 2026, same key, same request, both servers), so the miner,
which runs on a server, answers in about 14 to 16 seconds. The quality and
token figures do not depend on where the call is made.

## The miner on Telegraph (registration 6234)

Registered on 30 Nov 2026 as a second miner, from its own wallet
(`0x72E01BA23b7403DEE97093F269fF4545C201db63`), so registration 6194 and its
grace period are untouched; the Telegraph team confirmed one operator may run
several miners.

- Transaction: `0x034db79cc61748b55c51eeceeec2be520924eec443759130d806836aef973f02`
  (Ethereum Sepolia, block 12240770), bond 1 test USDC, floor price $0.01.
- YAML: [`telegraph/truvian-nvidia-miner.yaml`](../telegraph/truvian-nvidia-miner.yaml),
  pinned at commit `dab7314` (sha256 `0b93a2dd…bab6`); node id 7676.
- Active at 02:48 UTC, `LANGUAGE_TRANSLATION_GENERAL` routable.
- First paid call through the node, pinned to node 7676: all four fields read
  (`translation`, `target_language`, `source_language`, `brief`), $0.01,
  escrow receipt `0xa8f7ea0b60165867c9ea2e04d801d2a0e06019a94269a62af44ed92bc59aeeb5`,
  21.5 s end to end.
- Code: [`src/nvidia/`](../src/nvidia/), tests `npx tsx src/scripts/test-nvidia.ts`.
