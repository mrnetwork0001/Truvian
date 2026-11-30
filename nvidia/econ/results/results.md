# Results (run 2026-11-30T23:00:59.781Z)

| System | Cloud | Size | chrF de | chrF es | chrF zh | chrF ja | **mean chrF** | vs best | fulfilled | failed | p50 s | p95 s | out tokens/task | cost per 1,000 fulfilled | price basis |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| seed-2.0-lite | ByteDance | general (size not published) | 71.67 | 58.12 | 40.15 | 38.36 | **52.08** | 100% | 154/160 | 0 | 5.64 | 7.09 | 38.6 | $0.0994 | OpenRouter list price (stand-in for ModelArk) |
| nemotron-550b | NVIDIA | 550B (55B active) | 68.4 | 56.62 | 41.32 | 39.86 | **51.55** | 99% | 156/160 | 0 | 29.34 | 62.87 | 36.2 | $0.1105 | OpenRouter list price (our NIM calls were free) |
| nemotron-120b | NVIDIA | 120B (12B active) | 70.96 | 56.65 | 39.45 | 37.95 | **51.25** | 98% | 155/160 | 0 | 28.77 | 59.72 | 36.5 | $0.0262 | OpenRouter list price (our NIM calls were free) |
| hy-mt2-7b | Tencent | 7B, translation specialist | 69.64 | 57.36 | 37.55 | 37.07 | **50.41** | 97% | 154/160 | 0 | 11.20 | 18.68 | 40 | $0.0158 | billed per call (OpenRouter usage.cost) |
| hy4 | Tencent | general (size not published) | 69.14 | 57.35 | 33.29 | 35.32 | **48.78** | 94% | 154/160 | 0 | 11.00 | 14.05 | 36 | $0.0760 | billed per call (OpenRouter usage.cost) |
| riva-4b | NVIDIA | 4B, translation specialist | 65.13 | 55.42 | 33.08 | 37.93 | **47.89** | 92% | 154/160 | 0 | 31.08 | 62.48 | 36.6 | unknown | no published price |
| nemotron-30b | NVIDIA | 30B (3B active) | 62.77 | 54.3 | 33.03 | 36.21 | **46.58** | 89% | 154/160 | 0 | 31.39 | 62.41 | 35.5 | $0.0117 | OpenRouter list price (our NIM calls were free) |

- NVIDIA: build.nvidia.com hosts these NIM endpoints as "Free inference with leading models" for prototyping, with no per-token price (read 2026-11-30); our NVIDIA calls cost nothing. For the cost columns, NVIDIA models use the OpenRouter list price for the same model id where OpenRouter lists one; Riva Translate 4B is not listed anywhere we found, so its price is unknown (self-hosted NIM cost is GPU time, not tokens).
- Tencent: OpenRouter reports the billed cost of every call (usage.cost); those are the figures used, pinned to the Tencent provider.
- ByteDance: the BytePlus ModelArk pricing page did not render a price table for seed-2-0-lite when read on 2026-11-30, so the OpenRouter list price for bytedance-seed/seed-2.0-lite is used as a stand-in; our calls went to ModelArk, whose bill is not reported per call.
