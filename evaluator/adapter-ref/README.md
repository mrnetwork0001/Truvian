# Adapters for CORPORATE_REGISTRY_LOOKUP, VENDOR_VERIFY and SANCTIONS_SCREENING_MATCH (reference-judging foundation)

Season II Part 2 attempt at the evaluator seats of the three intent families our registry and
sanctions miners serve (6389, 6390), on the current foundation: MiniCheck-DeBERTa-v3-Large
fine-tuned to judge an answer against a reference, identity
`ec915083f2861de46875bfafee1a9c93070d81d71a91cb22689a4adb4705b726`, release
`minicheck-deberta-v3-large-512-with-ref-v1-with-training-base`, kit
`telegraphprotocol/telegraph-wasm-baseline` at `702b82c` (still the latest commit on 18 Dec 2026).

## The seats (18 Dec 2026)

All three are held by the same author, `0x8b22…7287`:

| Family | Champion | Hidden round that seated it |
|---|---|---|
| CORPORATE_REGISTRY_LOOKUP | 1434 | 25 of 30, foundation alone 21 |
| VENDOR_VERIFY | 1432 | 25 of 30, previous incumbent 1112 19 |
| SANCTIONS_SCREENING_MATCH | 1453 | 22 of 29, foundation alone 17 |

A challenger must win at least 2 more pairs than the champion on the same hidden sample, and at
least 60% of every child intent with 10 or more pairs. Hidden pairs come from the pools' testing
half, drawn evenly across contributors (12 contributors on CRL, 9 on VENDOR_VERIFY, 21 on
sanctions), and are never sent to an author's endpoint. We did not try to see them.

## Files

| File | What it does |
|---|---|
| `../../src/scripts/dump-sanctions-facts.ts` | screens 1,120 queries (listed people in natural and list order, entities, a.k.a.s, vessels, crypto addresses, near misses on a listed surname, clean people and companies) with the sanctions miner's own matcher against OFAC SDN and non-SDN, UN and UK, and writes the verdict and listed records as facts. Its own salt; every query of our pool batch is left out |
| `gen_sanctions.py` | sanctions pairs from those facts |
| `gen_crl.py` | CRL pairs: `../adapter-crl/generate_pairs_v3.py`'s LEI-register lookups, each given a reference |
| `gen_vendor.py` | VAT-number pairs from synthetic vendors for ten authorities (EU VIES states, HMRC, Brønnøysund, the Swiss UID register, ABN Lookup) |
| `score_packages.py` | pairwise accuracy of any lora-v2 package (or the foundation alone) on a pairs file, in PyTorch: merges the package's deltas into the training base's attention projections and swaps in its head, with the kit's own renderer and tokenizer |

Every generator gives the reference (`truth`) in one of six styles, because contributors write
references in many ways and older rows have none: `full` (verdict with every detail), `short`
(one line), `json`, `facts` (notes), `rubric` (what a good answer must say, without the answer)
and `none`. The worse answer is mostly the right answer written for counterfactual facts with the
same templates (a flipped verdict, another list, programme, record, authority or company, a
near-miss reported as a hit), so the two answers differ in substance rather than in wording. The
kit's dataset gate passes on all three training files:

| Training file (2,400 pairs) | surface probe | length shortcut | held-out leak | unique negatives |
|---|---:|---:|---:|---:|
| sanctions | 64.1% | 54.2% | 5.6% | 97.5% |
| CRL | 57.8% | 53.8% | 0.0% | 100% |
| VENDOR_VERIFY | 64.2% | 58.7% | 0.0% | 100% |

Test files are 400 pairs each from held-out facts (sanctions: a separate 15% of the queries by
hash; CRL and VENDOR_VERIFY: another seed, no repeated worse answer). Our evaluation-pool rows
are never trained on: they can be drawn into the hidden sample.

## Baselines

Local pairwise accuracy (`score_packages.py`, Apple M5 Pro GPU, fp32):

| Pairs | foundation alone | champion |
|---|---:|---:|
| Our 187 pool rows (CRL 95, VAT 37, sanctions 55) | 185 (98.9%) | 1453: 187, 1432: 185, 1434: 185 |
| Sanctions test, 400 | 291 (72.75%) | 1453: 307 (76.75%) |
| CRL test, 400 | 311 (77.75%) | 1434: 321 (80.25%) |
| VENDOR_VERIFY test, 400 | 305 (76.25%) | 1432: 275 (68.75%) |

Our own pool rows do not separate anything: with their references every model orders almost all
of them. The synthetic test sets do. On sanctions the foundation-to-champion gap (72.75% to
76.75%) is close to the node's (17/29 to 22/29); on VENDOR_VERIFY the champion is below the
foundation on our set, although it beat its predecessor 25 to 19 on the node, so that set is a
weaker stand-in for the hidden pairs.

## Bar for registering

An adapter is registered only if, on its 400-pair test, it beats the champion by at least
6.7 points (2 pairs in 30) and stays at or above the champion on our pool rows.

## Results

Training: kit `float_runtime.train_adapter`, rank 8, alpha 16, query/value LoRA plus the head,
lr 2e-4, batch 4 with 4-step accumulation, seed 7, 3 epochs with early stopping, on the Apple
M5 Pro GPU (fp32, MPS) in a local checkout of kit `702b82c` with `kit-v2.patch`'s MPS device
and a local copy of the training base (hashes verified against the release). The scorer VPS's
6 CPUs take about 2.7 minutes a step on this foundation, so nothing was trained there; its
`truvian-train-*` units are the failed ModernBERT runs of 20-24 Nov.

| Adapter | Training accuracy (validation, 360) | Held-out test (400) | Champion on the same test | Our 187 pool rows |
|---|---:|---:|---:|---:|
| SANCTIONS_SCREENING_MATCH | 89.7% (epoch 2) | **375 (93.75%)** | 1453: 307 (76.75%) | 55/55 (1453: 55/55) |
| VENDOR_VERIFY | 89.5% (test) | **358 (89.50%)** | 1432: 275 (68.75%) | 37/37 (1432: 37/37) |
| CORPORATE_REGISTRY_LOOKUP | 88.0% (test) | **352 (88.00%)** | 1434: 321 (80.25%) | 95/95 (1434: 95/95) |

Every package was exported by `tools/minicheck/export_adapter.py` (class `judgment`, 98
tensors, 3,162,936 or 3,162,920 bytes) and loaded by `adapterbuild lora --score` on the
released foundation (from a scratch copy of the kit whose compiled offline catalog no longer
lists VENDOR_VERIFY and SANCTIONS_SCREENING_MATCH as hybrid: the node classes both as
judgment, and the incumbents' packages declare judgment). It scored the same input twice with
identical bits: `0xbf33c6e6` (sanctions), `0xbf8ca9f7` (VENDOR_VERIFY), `0xbf93cf82` (CRL).

The test sets are our own generators' pairs; the hidden sample is real contributors' rows,
which the local numbers can only approximate. The node's own rounds put the champions at
72-83%, and on VENDOR_VERIFY the champion was below the foundation on our set, so the margins
above are not a forecast of the hidden round.

## Registration (18 Dec 2026)

All three registered from the registry wallet 0x5Eff20c89f0D7abE9A59295Be18Cdc9bA3f03a50
(bond 0.10 test USDC each) on Diamond `0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b`, after a
dry run of each call:

| Intent | Id | Tx | Block | Package URL | Runnable URL |
|---|---:|---|---:|---|---|
| SANCTIONS_SCREENING_MATCH | 1582 | `0x9573f655daa9eef7d3b1a4e5400c1bc8ca0ba8591c9553fc95f8669d00443a31` | 12363953 | https://truth.truvian.xyz/pkg/ssm-v1.safetensors | https://scorer.truvian.xyz/v3/ssm/runnable |
| VENDOR_VERIFY | 1583 | `0x6c977b189650c1c45eb75e5c026dd86110b72011e03fbc4fc9bd2344344f265a` | 12363955 | https://truth.truvian.xyz/pkg/vv-v1.safetensors | https://scorer.truvian.xyz/v3/vv/runnable |
| CORPORATE_REGISTRY_LOOKUP | 1584 | `0x9154c23a0d858e360007efe515fddcb63abc22ffd73ac9291ed9b48ba86ef981` | 12363958 | https://truth.truvian.xyz/pkg/crl-v1.safetensors | https://scorer.truvian.xyz/v3/crl/runnable |

The package files are the same bytes as `packages/` here (keccak256 of the sanctions file
`0x53a5f06111ed62c54d68f9cd4c2bfa13f55a617c48a3b18f947c7ef030c51614`). The hosted copies are
at `/var/www/truvian-adapter-pkg/` (nginx `location ^~ /pkg/` on truth.truvian.xyz, added
18 Dec after a backup) and `/opt/truvian-scorer/v3/{ssm,vv,crl}-v1.safetensors`; the
executors are `truvian-scorer-{ssm,vv,crl}-v1` (ports 8091-8093), started on demand by
`truvian-adapter-gate` through new `/v3/{ssm,vv,crl}/` routes (backup
`adapter-gate.py.bak-20261218`). Each echoes its adapter hash on an empty batch. At 18 Dec
17:40 local the node's `/api/wasm/1582-1584` did not list them yet (indexer lag); the
receipts carry registration ids 1582-1584 and the 0.10 bond transfers.
