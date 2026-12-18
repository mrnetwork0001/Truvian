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
lr 2e-4, batch 4 with 4-step accumulation, seed 7, 3 epochs with early stopping.
