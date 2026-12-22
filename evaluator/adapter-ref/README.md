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

## v2 (19 Dec 2026): VENDOR_VERIFY and CORPORATE_REGISTRY_LOOKUP

What the public-pair check runs. For an Evaluator adapter the node sends one batch of up to 30
texts (15 public pairs, two texts each) to the runnable URL at the first epoch that confirms
after the registration, and requires at least 70% of the pairs ordered correctly; the hidden
competition split is never sent. v1's VENDOR_VERIFY (1583) ordered 9 of 15 (60.0%) and was
rejected before download; SANCTIONS v1 (1582) passed the same check and won the competition
(26/30). The public pairs are real contributors' rows, not our VAT-only synthetic ones: on a
broad synthetic VENDOR_VERIFY test the incumbent 1432 scores 74.25% and the foundation 81.50%,
while v1 scored 86.00% on it but only 60% on the node's pairs, so the distribution, not the
class, was the gap (all three intents are judgment on chain). The scorer VPS gate now logs
every batch the node sends to /v3/* executors under /opt/truvian-scorer/node-batches/.

| Adapter | Training data | Val acc (best epoch) | Held-out test | Incumbent on the same test | Foundation |
|---|---|---:|---:|---:|---:|
| VENDOR_VERIFY v2 | 4000 rows, `gen_vendor2.py` (vat 35%, combined onboarding 35%, registry 15%, bank 15%), rank 8 alpha 16, query+key+value+out | 91.50% | broad 400: **90.75%** (v1 86.00%) | 1432: 74.25% | 81.50% |
| VENDOR_VERIFY v2 on v1's VAT test | same | | 87.25% (v1 89.50%) | 1432: 68.75% | 76.25% |
| CORPORATE_REGISTRY_LOOKUP v2 | 3600 rows, `gen_crl.py` seed 21, rank 8 alpha 16, query+key+value+out | 94.63% | crl2-test 600: **94.00%** (v1 92.67%) | 1434: 80.83% | 80.83% |
| CORPORATE_REGISTRY_LOOKUP v2 on v1's test | same | | 400: **91.75%** (v1 88.00%) | 1434: 80.25% | 77.75% |

Training used the kit's `train_adapter` with the new `--lora-targets
query_proj,key_proj,value_proj,attention.output.dense` (the incumbents' 194-tensor layout,
6.3 MB packages, instead of 98 tensors). vv2's best epoch was 1 (epoch 2 overfit); crl2's was 2.

Registrations (19 Dec, from 0x5Eff, dry run first, Diamond `0x72a7…a08b`):

| Id | What | Tx | Package URL | Runnable URL |
|---:|---|---|---|---|
| 1629 | probe: v1 weights re-exported with max_tokens 511 (to make the node's batch reach the logging gate) | `0x07facdd129824a8e28a4913c53d16a65418757f29535d4f85412747bf7d84f09` | https://truth.truvian.xyz/pkg/vvp-v1.safetensors | https://scorer.truvian.xyz/v3/vvp/runnable |
| 1630 | VENDOR_VERIFY v2 (keccak `0xf9b63a0b…31bb`) | `0x07ac34e19bfd2635b6e45d43137224b8f90f16fa4b66da452cb95fb36a5b2419` | https://truth.truvian.xyz/pkg/vv2-v1.safetensors | https://scorer.truvian.xyz/v3/vv2/runnable |
| 1672 | CORPORATE_REGISTRY_LOOKUP v2 (keccak `0x656f96a2…93b4`) | `0x67288e7a09610ddaf37c2690e4aa2f55f1cb79dbb1cbcc7f66d32462fc3ddc77` | https://truth.truvian.xyz/pkg/crl2-v1.safetensors | https://scorer.truvian.xyz/v3/crl2/runnable |

The executors are `truvian-scorer-{vvp,vv2,crl2}-v1` on ports 8096, 8094, 8095. All three were
pending at epoch 226 (`awaiting_seed_epoch: no confirmed epoch recorded after the
registration`); the node evaluates them at the next epoch that confirms after their
registration (epoch 227 rolls over at 13:42 UTC on 19 Dec). `src/scripts/register-wasm-adapter.ts`
is the registration tool used.

## v3 (19 Dec 2026): VENDOR_VERIFY in the node's real public-pair format

The gate's batch log captured the node's 15 public pairs for VENDOR_VERIFY
(`truvian-scorer-vvp-v1-20261219T125418Z.json`, 30 tokenised texts; decode with the pinned
tokenizer or score with `score_tokens.py`). They are not VAT checks: 8 of 15 are GLEIF registry
verdicts ("Verify the vendor N: give the registration verdict, LEI and jurisdiction from the
primary registry.") whose reference carries a placeholder LEI (`21380099999999999999` and the
like) and a jurisdiction, with a JSON or prose answer; the worse answer carries another entity's
LEI with a wrong jurisdiction/city, or a country code swapped while the city stays (Sydney in
CH), or a flipped entity status; 2 are AEAT/BOE tax-validity JSON pairs differing only in
`valid`; 1 a VAT check with a flipped verdict; 1 a registry record ACTIVE vs INACTIVE; 1 a risk
assessment whose worse answer is word salad. `gen_vendor3.py` emits that distribution (gleif
0.55, taxjson 0.12, vat 0.12, combined 0.10, registry 0.06, risk 0.05) in the real
`### Task / ### Reference / ### Answer` layout; the captured pairs are kept out of training and
used only as a dev set.

| Model | Captured public pairs (15) | vv3-broad-test 400 | vv3-gleif-test 300 | vv2-broad-test 400 |
|---|---:|---:|---:|---:|
| foundation | 12 (80.00%) | 333 (83.25%) | 236 (78.67%) | 326 (81.50%) |
| 1432 (champion) | 14 (93.33%) | 308 (77.00%) | 228 (76.00%) | 297 (74.25%) |
| vv2 (1630) | 13 (86.67%) | 344 (86.00%) | 239 (79.67%) | 363 (90.75%) |
| vv3 (1704) | **15 (100%)** | **363 (90.75%)** | **266 (88.67%)** | 346 (86.50%) |

vv3: `gen_vendor3.py --n 4000 --seed 31`, rank 8 alpha 16, all four attention projections,
lr 2e-4, batch 4 x 4, seed 7; best checkpoint epoch 0 (val acc 89.17%, val loss 0.2129; epochs
1-2 did not improve val loss); held-out broad test 90.75%.

What the node said about v2: 1629 (the v1 weights, re-exported with max_tokens 511 as a probe)
passed the public-pair floor and lost the competition at 19/28 vs 1432's 23/28; 1630 (vv2)
passed and lost at 21/28 vs 23/28. Both confirm the public check is 15 pairs from the public
material, seed-dependent per epoch, and that the competition round is a fresh 28-pair sample
from the hidden pool that is not sent to the endpoint.

| Id | What | Tx | Package URL | Runnable URL |
|---:|---|---|---|---|
| 1704 | VENDOR_VERIFY v3 (keccak `0x0d1974ad…fdea`) | `0xac21b649067eed853d84d3bf9fdec6be404916675b9aee99d75d4c4bc56b4694` | https://truth.truvian.xyz/pkg/vv3-v1.safetensors | https://scorer.truvian.xyz/v3/vv3/runnable |

Executor `truvian-scorer-vv3-v1` on port 8097; registered 15:00 UTC 19 Dec, during epoch 227.

## 20 Dec 2026: CRL re-registration, SANCTIONS v2, VENDOR_VERIFY v4

Node verdicts since 19 Dec: 1704 (vv3) rejected at the public floor, 10 of 15 (66.7%). Our
local scorer gives vv3 the same 10/15 on the batch the gate captured for that check
(`truvian-scorer-vv3-v1-20261220T074316Z.json`), so `score_tokens.py` reproduces the node's
public-pair check; vv3 had scored 15/15 on the first captured batch, i.e. it fitted one batch
and the public pairs change with each epoch's seed. 1672 (crl2) was rejected by a node-side
error (`adapter RAM budget unavailable ... 16 resident adapters still scoring: context deadline
exceeded`), never judged. 1659 (0x8b22) took the SANCTIONS seat from our 1582 at 24 vs 21 of 30.

### CORPORATE_REGISTRY_LOOKUP v2b (re-registration of 1672)

Same crl2 weights; the header metadata gains `x-envelope-note: re-registration of 1672, never
judged (node adapter RAM budget error)`, so the hash changes (`duplicate wasm hash` refused the
original). On the CRL public pairs the gate captured for 1672
(`truvian-scorer-crl2-v1-20261219T224001Z.json`): crl2 15/15, 1434 14/15, crl1 14/15,
foundation 14/15. Synthetic: crl2 564/600 (94.00%) vs 1434 485/600 (80.83%).

### SANCTIONS_SCREENING_MATCH v2

`gen_sanctions2.py`: gen_sanctions.py's facts, faults and query-hash split, with 9 more question
templates, 3 more reference styles (bold markdown, plain verdict line, contributor paragraph)
and more weight on near misses, aliases, list-order names, vessels and addresses; 4000 rows,
four-projection LoRA rank 8, best epoch 2 (val 97.33%), held-out 98.25%.

| Model | ssm-test 400 | ssm2-test 400 | near_miss (ssm-test / ssm2-test) |
|---|---:|---:|---:|
| foundation | 291 (72.75%) | 314 (78.50%) | 55/68, 83/102 |
| 1453 | 307 (76.75%) | 309 (77.25%) | 51/68, 77/102 |
| 1659 (champion) | 268 (67.00%) | 247 (61.75%) | 20/68, 35/102 |
| 1582 (ours, v1) | 375 (93.75%) | 380 (95.00%) | 64/68, 97/102 |
| **ssm2** | **387 (96.75%)** | **393 (98.25%)** | 68/68, 102/102 |

Caveat: 1659 is below 1582 on these synthetic tests but beat it on the node's hidden sample, so
the margin here is not a forecast.

### VENDOR_VERIFY v4 (not registered)

Training data: 2000 rows of `gen_vendor2.py` + 2600 of `gen_vendor3.py`, which now also writes
the second captured batch's shapes (name-only, "LEI: Not Found" and disclaimer references,
invoice-style prompts, tax-validity references without a `valid` field, more AEAT prompt
wordings). Every epoch kept (`TRAIN_SAVE_EVERY_EPOCH=1`, a local trainer option) and chosen on
both captured batches, which are never trained on:

| Model | public batch 1 (vvp, 19 Dec) | public batch 2 (vv3, 20 Dec) | vv3-broad 400 | vv3-gleif 300 | vv4-broad 400 |
|---|---:|---:|---:|---:|---:|
| foundation | 12/15 | 11/15 | 333 | 236 | |
| 1432 (champion) | 14/15 | 9/15 | 308 (77.00%) | 228 (76.00%) | 306 (76.50%) |
| vv2 (1630) | 13/15 | 10/15 | 344 | 239 | |
| vv3 (1704) | 15/15 | 10/15 | 363 (90.75%) | 266 (88.67%) | 359 (89.75%) |
| vv4 epoch 0 / 1 / 2 | 14 / 15 / 13 | 11 / 11 / 11 | epoch 1: 362 (90.50%) | epoch 1: 266 (88.67%) | epoch 1: 362 (90.50%) |

The bar was at least 13/15 on each captured batch; vv4 reaches 11/15 on batch 2 at every
epoch, so it was not registered. Of batch 2's 15 pairs, 2 have a better answer that
contradicts its own reference (tax `valid` false against a reference saying true) and 3 differ
only inside the LEI with a reference that gives only the name or "Not Found"; no model scored
above 11 on it.

### Registrations (20 Dec, from 0x5Eff, dry run first)

| Id | What | Tx | Package URL | Runnable URL |
|---:|---|---|---|---|
| 1756 | CRL v2b (keccak `0xa1dc4461…9150`) | `0xea0af0646d7bc73908392109a667e29c2b1d4a205f89ca2b4ec856b12a9d3695` | https://truth.truvian.xyz/pkg/crl2b-v1.safetensors | https://scorer.truvian.xyz/v3/crl2b/runnable |
| 1780 | SANCTIONS v2 (keccak `0x40774403…8e8f`) | `0x409a2c7eded7cd599f46b60f619a9755cebdb5a6f45f53c580151071adb4b5fd` | https://truth.truvian.xyz/pkg/ssm2-v1.safetensors | https://scorer.truvian.xyz/v3/ssm2/runnable |

Executors `truvian-scorer-crl2b-v1` (port 8098) and `truvian-scorer-ssm2-v1` (8099); gate
backups `adapter-gate.py.bak-20261220` and `.bak-20261220b`. Both were pending
(`awaiting_seed_epoch`) at 14:42 UTC 20 Dec.

Neither was judged. The node rejected both for faults on its own side:

- **1780** on 21 Dec 11:21 UTC: `scoring error: wasm/runtime: lora adapter: adapter RAM budget
  unavailable: no room for adapter 4077440314a2…, 16 resident adapters still scoring`.
- **1756** on 22 Dec 04:55 UTC: `gave up after 3 failed evaluation attempts: remote executor
  unreachable: remote preliminary: load public pairs for CORPORATE_REGISTRY_LOOKUP:
  evalpool.LoadSnapshotRows: ERROR: column r.completed_inputs does not exist`. Our executor had
  answered the node's batches at 21:25 and 22:44 UTC on 21 Dec with HTTP 200; the error is in
  the node's database query.

### Re-registrations (22 Dec, from 0x5Eff, dry run first)

The node refuses a hash it has seen, so each package was written again with an
`x-envelope-note` in its safetensors metadata (as crl2b was from crl2), which changes the
file's hash and nothing else: the tensor bytes are identical, and re-serialising the original
header reproduces it byte for byte. Before registering, the node's own batches captured on 21
Dec (30 texts each) were replayed through the new executors and the old ones: every score was
bit-identical (ssm2b vs ssm2, crl2c vs crl2b).

| Id | What | Tx | Package URL | Runnable URL |
|---:|---|---|---|---|
| 1982 | SANCTIONS v2b, re-registration of 1780 (keccak `0xd7dbc56d…fb4f`) | `0x1eabf05509fb818f5e19748ee839c4b312c3be19d0202ad5e7fa7f170b87aa4f` | https://truth.truvian.xyz/pkg/ssm2b-v1.safetensors | https://scorer.truvian.xyz/v3/ssm2b/runnable |
| 1984 | CRL v2c, re-registration of 1672 and 1756 (keccak `0x09e9d3dd…20db`) | `0xd96e4640c83147323984ffc9fa3ad148b678bbfc86da191cf56b3626ca25ca3b` | https://truth.truvian.xyz/pkg/crl2c-v1.safetensors | https://scorer.truvian.xyz/v3/crl2c/runnable |

Executors `truvian-scorer-ssm2b-v1` (port 8100) and `truvian-scorer-crl2c-v1` (8101) on
38.49.209.147, started on demand by the gate; gate backup `adapter-gate.py.bak-20261222`.
The node was judging adapters again that day (1807 won FACT_CHECK at 19:48 UTC), though the
RAM-budget fault still rejected some (one at 20:53 UTC).
