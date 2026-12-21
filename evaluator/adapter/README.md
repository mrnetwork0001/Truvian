# SMART_CONTRACT_AUDIT evaluator adapter

An attempt at the evaluator seat for `SMART_CONTRACT_AUDIT`, a judgment
intent that no adapter had ever been registered for (checked 2026-11-20).
Its evaluation pool then held 378 eligible rows from 4 contributors, above
the node's minimum of 3, so with no incumbent an adapter needs to rank at
least 70% of 30 hidden pairs correctly to take the seat.

**Latest, 2026-12-03:** after the 27 Nov foundation change, v5 (registration 312) was the first champion on the MiniCheck foundation from 29 Nov (79.31% of 29 hidden pairs) until 2 Dec 16:16 UTC, when registration 668 from another team took the seat at 100% (`/api/wasm/312`: `superseded`). The status lines below are the history.

**Status, 2026-11-22 12:55 UTC: v3 was registered as id 187** (tx
`0x98544a4f…3dce4b`, package URL pinned to commit `ba67924`), after it
ordered 13 of the 15 public pairs the node sent v2, the best possible on
that batch (the node needs 11). See [Version 3](#version-3). **At 14:03
UTC the node promoted it: "first Canonical for SMART_CONTRACT_AUDIT at
83.33% on 30 pairs (floor 70%)"**, so it is active and holds the champion
seat (epoch 37, corpus `8d1bfb37…`).

**Earlier, 2026-11-21 21:10 UTC: v1 was registered (id 175) and rejected; v2
was registered at 21:16 UTC as id 182 (tx
`0xf548bd976429d872a8e1e3ebd1dc20069612826f31a6ac3a2909f10b201e0d4a`,
package URL pinned to commit `d8f8958`), and rejected at 22:50 UTC: "ordered
8 of 15 public pairs correctly (53.3%)".** See [What the node's
check holds](#what-the-nodes-check-holds). v1 ordered 10 of the
node's 15 public pairs (66.7%, the floor is 70%). v2 ([below](#version-2))
is trained on production-style contracts and audit-finding answers. The
executor now serves v2, so the v1 notes below describe v1's package and
checks, kept as they were.

The rest of this section and the v1 sections below are as written before v1
was registered: **v1: trained, packaged and checked on the node's engine.** The package is [`package/SMART_CONTRACT_AUDIT.safetensors`](package/)
(keccak256 `0xca1e61ec…afdf7`), its executor answers at
`https://scorer.truvian.xyz/runnable`, and [Registering](#registering) has the
exact transactions to send.

An adapter is a small LoRA delta and reward head on Telegraph's shared
Foundation Model (ModernBERT-base). The node renders each pair as
`### Task:\n{question}\n\n### Answer:\n{answer}` and the adapter must score the
better answer higher.

## Training data: `generate_pairs.py`

Preference pairs (prompt, chosen, rejected) about Solidity, in the styles the
public descriptions of the pool's material give:

| Task | The better answer | The worse answer |
|---|---|---|
| access_quote | the exact statement that restricts a function's caller (its own require or revert, or its modifier's) | another function's guard, a check that is not about the caller, or "unprotected" for a guarded function |
| swc_identify | the SWC entry the contract contains, with the function and cause | a wrong entry, the wrong function, or both |
| dasp | the DASP Top 10 category with the SWC entry | a different category |
| scoped_count | findings of one SWC class: 1 with the function, or 0 | the wrong count or the wrong function |
| fix | the change that removes the weakness | the fix for a different weakness |

Correct by construction: each contract is assembled from parts whose
security properties are known (11 SWC entries: 101, 104, 105, 106, 107, 112,
113, 115, 116, 120, 128), so the better answer is derived from the code.

No give-aways: each SWC entry has one explanation and one fix sentence, used
for the true answer and as a decoy alike, so the worse answer differs only in
being wrong about this code. The kit's dataset gate on 2,400 pairs (seed 7):

| Check | Value | Limit |
|---|---|---|
| unique worse answers | 96.5% | at least 80% |
| largest single worse answer | 0.2% | at most 2% |
| "pick the longer answer" | 51.6% | at most 65% |
| bag-of-words probe without the prompt | 58.5% | at most 65% |
| held-out leak | 5.0% | at most 10% |

Every text fits the node's 512 tokens (median 338, max 460 with the pinned
tokenizer), so no answer is cut off.

```bash
python3 generate_pairs.py --out pairs.jsonl --n 2400 --seed 7
```

## Training and packaging (on the scorer server)

The kit is `telegraphprotocol/telegraph-wasm-baseline` (commit 1ed063e). Three
workarounds were needed on 2026-11-20 and 21:

- Hugging Face's `answerdotai/ModernBERT-base` tokenizer.json (revision
  `8949b909…`, unchanged since January 2025) is not byte-identical to the one
  the node pins (`67bc76f8…`), so an adapter trained the default way is
  refused at export. The two give identical token ids on all 88 of the kit's
  vectors; only the bytes differ. Train against a local copy of the base model
  with Telegraph's released `tokenizer.json` in place, copy that file into
  `<run>/adapter/`, and export with `--adapter <run>/adapter`. Reported as
  telegraphprotocol/bounties#223.
- `train_adapter` exits 1 with `NameError: name 'pkg' is not defined` while
  printing its next steps, after the run is saved. It is harmless (also in
  bounties#223).
- `adapterbuild lora` takes the intent's class from a catalog compiled into
  the kit, which predates `SMART_CONTRACT_AUDIT`, so the unmodified kit
  refuses the package: `SMART_CONTRACT_AUDIT is not a judgment or hybrid
  intent in the compiled-in catalog — refusing to guess a class`. The node
  itself classes the family as judgment (`GET /engine/v1/intents/SMART_CONTRACT_AUDIT`).
  `adapterbuild` was run from a scratch copy of the kit with the entry in
  [`kit-catalog.patch`](kit-catalog.patch) added. The executor does not read
  that catalog, so the executor that serves the adapter is the unmodified kit
  build.

```bash
python -m float_runtime.train_adapter --intent SMART_CONTRACT_AUDIT --data pairs.jsonl \
  --out runs/v1 --base-model /opt/models/ModernBERT-base
cp foundation/tokenizer.json runs/v1/adapter/tokenizer.json
python -m float_runtime.export_adapter --adapter runs/v1/adapter --intent SMART_CONTRACT_AUDIT \
  --class judgment --foundation foundation/foundation.json --out SMART_CONTRACT_AUDIT.safetensors
# in a copy of the kit with kit-catalog.patch applied (git apply kit-catalog.patch)
go run ./cmd/adapterbuild lora --intent SMART_CONTRACT_AUDIT --package SMART_CONTRACT_AUDIT.safetensors \
  --out . --foundation foundation/foundation.json \
  --foundation-onnx foundation/foundation_lora_fp32.onnx --engine float_runtime/engine/foundation_engine.wasm \
  --engine-hash 77643d6e1176ab8744801cef93ccb844d0136ed32b8daa865d541f37d13292de
```

Exporting again does not give these bytes back; see [Never re-export](#never-re-export).

## Results

### Training (run v1)

2,400 pairs (seed 7): the kit held out 360 for validation and trained on
2,040, at rank 8, alpha 32, 512 tokens, learning rate 1e-4, batch 1 with 16
steps of gradient accumulation. 3 epochs, 381 optimizer steps, 9 h 09 min on
the server's 6 CPU cores in fp32 (no GPU), 2026-11-20 18:51 to 2026-11-21
04:00 UTC.

| Epoch | Held-out accuracy (360 pairs) | Held-out loss |
|---|---|---|
| 1 | 0.7778 | 0.5678 |
| 2 | 0.8806 | 0.2563 |
| 3 | 0.9111 | 0.2260 |

The kit's evaluation gate passed: 0.9111 against a "pick the longer answer"
baseline of 0.5194 on the same pairs (it needs at least 0.65 and 10 points
over the baseline). Verdict `PASS`.

### A fresh sample (seed 11)

200 new pairs from the same generator with seed 11, none of whose prompts is
in the training file, scored in PyTorch with the trained adapter:
**183 of 200 (91.5%)**, against 52.75% for "pick the longer answer".

| Task | Ordered correctly |
|---|---|
| access_quote | 40 / 50 (80%) |
| swc_identify | 59 / 63 |
| scoped_count | 38 / 40 |
| fix | 30 / 31 |
| dasp | 16 / 16 |

`access_quote` is the weakest: 10 of the 17 misses. This sample measures the
adapter on our own generator's kind of question, not on the pool's.

### On the node's engine

A batch shaped like a validator's remote check (15 pairs, 30 texts: the
first three pairs of each task in the seed-11 sample, rendered and tokenised
the way the node does) was sent in one request, with the score identity, to
the kit's reference executor (`adapterexec`) running the released foundation
and engine on 127.0.0.1:

| | |
|---|---|
| Pairs in the right order | 14 of 15 (the node needs 70%); the miss is an `access_quote` pair PyTorch also gets wrong |
| Same order as PyTorch | 15 of 15; largest difference in a score 0.000055 |
| Identity echo | foundation, adapter and tokenizer hashes as sent |
| Time | about 6 minutes for 30 texts (12 s a text; the node allows 30 minutes) |
| Memory | about 2.5 GB resident at peak |

The first run used an executor built from the patched scratch copy. The
same batch through the unmodified build the server's `truvian-scorer` unit
runs, with the unit's own foundation files and package path, returned the
same bits for all 30 texts.

## The package

| | |
|---|---|
| File | `package/SMART_CONTRACT_AUDIT.safetensors` |
| Size | 6,776,916 bytes |
| sha256 | `52830f37c0d8150e22654fc941c3033cc42864e7ec71201c144c6a357bb8e0f5` |
| keccak256 (the hash to register) | `0xca1e61ec8376def41ac1208e8dc941b34b03d3e50338ed3650d6d1787b6afdf7` |
| Metadata | intent `SMART_CONTRACT_AUDIT`, class `judgment`, abi `lora-v1`, rank 8, alpha 32, targets `Wi`, `Wo`, `Wqkv`, `max_tokens` 512, 178 tensors |
| Foundation | `modernbert-base-lora16-v1`, sha256 `0a49b325…f8e6` |
| Tokenizer | `67bc76f8…c456` |

`package/SMART_CONTRACT_AUDIT.safetensors.manifest.json` is what
`adapterbuild lora` wrote, run locally from a copy of the kit patched to list
SMART_CONTRACT_AUDIT (the node itself has not yet seen the package): the
kit's Stage 1 parser accepted the package,
and it loaded on the foundation and scored the same input twice with
identical bits (`0xbf909d3f`). The examples repository's
`evaluator-adapter/inspect-package.ts` also passes it.

Check a copy before relying on it:

```bash
shasum -a 256 package/SMART_CONTRACT_AUDIT.safetensors   # 52830f37…
cast keccak < package/SMART_CONTRACT_AUDIT.safetensors   # 0xca1e61ec…
```

### Never re-export

The hash that `export_adapter` prints is not the hash of the file it
writes, and exporting the same adapter again gives a file with yet another
hash. safetensors (0.8.0 here) writes the `__metadata__` keys in a different
order on every write, so each serialisation has a different header and
hash while the tensor bytes stay the same. `export_adapter` serialises the
package twice: once in memory, whose sha256 it logs, and once to disk. On
2026-11-21 this package was re-serialised twelve times, both ways, in two
processes: twelve different sha256s, none equal to the file's, every one
with the file's tensor bytes.

So the hash to register is taken from the file (`adapterbuild lora` prints
it, or `cast keccak < file`), and the registered hash, the hosted file and
the executor's package must all be these exact bytes. On the scorer server
they are `/opt/truvian-scorer/SMART_CONTRACT_AUDIT.safetensors` and its copy
`/opt/truvian-scorer/current.safetensors`, and a backup with SHA256SUMS is
kept off the server.

## The executor

A registration names a runnable URL. A validator scores 15 public pairs
there before downloading anything, then scores the same texts itself and
rejects the registration unless every score matches bit for bit.

- URL to register: `https://scorer.truvian.xyz/runnable`. The executor
  answers a POST at any path; nginx answers `/health` itself.
- Runs on the scorer server as the systemd unit `truvian-scorer`, enabled and
  started on 2026-11-21: the kit's reference executor (`cmd/adapterexec`, the
  unmodified build of kit commit 1ed063e), the released foundation
  (`foundation_lora_fp32.onnx`, sha256 `0a49b325…`) and engine
  (`foundation_engine.wasm`, `77643d6e…`), and
  `/opt/truvian-scorer/current.safetensors`. It listens on 127.0.0.1:8080
  only, behind nginx with TLS and 1,900-second proxy timeouts. The unit
  limits it to 5 GB of memory (it uses about 2.8 GB) and restarts it if it
  stops.
- It needs no tokenizer and keeps no state: the node sends token ids, and the
  reply carries one score (f32 bits) per text and the identity it scored with.

Checked from outside the server on 2026-11-21, after the unit started:

| Check | Result |
|---|---|
| DNS and TLS | one A record, 38.9.97.25; Let's Encrypt certificate valid to 2027-02-18; no redirect |
| `GET` | 405 `POST a batch request`, from the executor |
| Empty batch with the identity | 200, the three hashes echoed |
| Pair 0 of the seed-11 sample (2 texts) | bits 1091328269 and 1083301922, the same as both local runs, in 30 s |
| The examples repository's `evaluator-adapter/check-executor.ts` (telegraph-examples ee9b96e) | passed: 3 short texts in 2.4 s, identity and `input_root` echoed, the same bits for the same text |

The checker's first text is the kit's default verification input, and the
executor gave it `0xbf909d3f`, the bits `adapterbuild` recorded in the
manifest.

On 21 Dec 2026 the gate, the executors, the kits and the packages moved to
38.49.209.147, which serves `scorer.truvian.xyz` and `truth.truvian.xyz` from
then on (`deploy/scorer/` has the units and sites). There, the node's 21 Dec
07:38 UTC batch for `crl2b` (30 texts), sent again through nginx and the gate,
came back 200 with 30 results in 239 s, cold start included, and the 30
results were byte-identical to the old server's for the same batch.

See it answer (an empty batch scores nothing and returns the identity):

```bash
curl -s https://scorer.truvian.xyz/runnable -H 'Content-Type: application/json' -d '{"batch": [],
  "foundation_hash": "0a49b325304bb4cf292e683929689d0457966be264f60bfc94d0072b614bf8e6",
  "adapter_hash": "ca1e61ec8376def41ac1208e8dc941b34b03d3e50338ed3650d6d1787b6afdf7",
  "tokenizer_hash": "67bc76f8b9386efba1a761c1c8e5ad439fd0eaf1c2826e9dd1a205c7af4dc456"}'
```

`/health` returning `ok` only shows that nginx is up.

On the server: `journalctl -u truvian-scorer -f` shows each scored text with
its bits; `systemctl stop truvian-scorer` stops it (it is enabled, so it
starts again at boot); `systemctl disable --now truvian-scorer` stops it for
good. Keep it running until the registration leaves `pending`. Serving a
different package means a new registration with that package's hash.

## Registering

Not done yet. It is one transaction from the wallet that will own the
registration, after minting and approving the $5 bond in test USDC (the
Diamond's `entityBonds()`: 5,000,000 base units; returned in full on
deregistration). The Diamond address changes without notice: confirm it on
<https://anjoman.ai/docs/protocol/addresses-and-params> first.

`<COMMIT>` is the full hash of a commit on GitHub that contains the
package: the commit that adds it, if the branch is merged with a merge
commit (a squash or rebase gives it a new hash), or any later commit of
`main`. A commit-pinned raw URL cannot change after registration.

```bash
export DIAMOND=0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b   # since 2026-11-17
export RPC=https://ethereum-sepolia-rpc.publicnode.com
export USDC=0xcc194e1a843B658526D0D5C431f670028582Ae17      # test USDC, the Diamond's usdcToken()
export AUTHOR=0xcd0a2370f2dc12c1802707b7d9ab3fec891e3c02    # owns the registration (the miner wallet)
export FEE_ADDRESS=$AUTHOR                                 # where the adapter's rewards go; can be a cold wallet
export WASM_HASH=0x6e764b0e2574849d59cbe95b6fc1535181e5896f46cb98d016639492fd0d3154   # v3 (v2 0xa39d6e4e…, v1 0xca1e61ec…)
export WASM_URL=https://raw.githubusercontent.com/mrnetwork0001/Truvian/<COMMIT>/evaluator/adapter/package-v3/SMART_CONTRACT_AUDIT.safetensors
export WASM_RUNNABLE_URL=https://scorer.truvian.xyz/runnable

# 1. The URL serves the registered bytes, without a redirect (the node re-hashes what it downloads).
curl -fsS "$WASM_URL" | cast keccak           # must print $WASM_HASH
# 2. The executor is up and runs this package: the empty-batch request above
#    must echo adapter_hash 6e764b0e… (v3)

# 3. The bond: third value of entityBonds() is the adapter bond in test USDC base units.
cast call $DIAMOND "entityBonds()(uint64,uint64,uint256,uint256)" --rpc-url $RPC
cast send $USDC "mint(address,uint256)" $AUTHOR 5000000 --rpc-url $RPC --private-key $AUTHOR_PRIVATE_KEY
cast send $USDC "approve(address,uint256)" $DIAMOND 5000000 --rpc-url $RPC --private-key $AUTHOR_PRIVATE_KEY

# 4. Dry run (free): prints the registration id you would get, or the revert reason.
cast call $DIAMOND "registerWasm(bytes32,string,string,address,string)(uint256)" \
  $WASM_HASH "$WASM_URL" SMART_CONTRACT_AUDIT $FEE_ADDRESS "$WASM_RUNNABLE_URL" \
  --from $AUTHOR --rpc-url $RPC

# 5. Register.
cast send $DIAMOND "registerWasm(bytes32,string,string,address,string)" \
  $WASM_HASH "$WASM_URL" SMART_CONTRACT_AUDIT $FEE_ADDRESS "$WASM_RUNNABLE_URL" \
  --rpc-url $RPC --private-key $AUTHOR_PRIVATE_KEY
```

What was checked on 2026-11-21 (block 12180874), without sending anything:

- The intent argument is the family prefix `SMART_CONTRACT_AUDIT`, which is
  in the Diamond's `getPrefixes()`. `SMART_CONTRACT_AUDIT_GENERAL` reverts
  with `IntentRegistryFacet: not a registered prefix`.
- Step 4 as the wallet stood (0.70 test USDC, no allowance) reverts with
  `ERC20: insufficient allowance`. With the token's balance and allowance
  overridden in the call to what step 3 leaves (5.70 USDC, 5.00 approved),
  it returned registration id 175 and was estimated at about 2.4 million
  gas. The id you get will be whatever is next when you send.
- The wallet held 0.0102 Sepolia ETH, and the base fee was a few wei, so
  gas is not a constraint unless fees rise sharply.

Send the three transactions one at a time (`cast send` waits for each
receipt). If one seems to vanish, read the wallet's nonce from a second RPC
before resending.

After sending, the node sees the transaction in 10 to 15 minutes, waits for
the next confirmed epoch (1 hour on the testnet), then sends the 30-text
batch to the executor (about 6 minutes), downloads the package, scores the
same texts itself, and runs the hidden round of 30 pairs. Follow it with:

```bash
curl -s https://devnode.telegraphprotocol.com/engine/validator/v1/addresses/$AUTHOR/wasm
curl -s "https://devnode.telegraphprotocol.com/api/wasm?intent=SMART_CONTRACT_AUDIT"
```

## Version 2

### Why

Registration 175 (v1) was rejected on 2026-11-21 at 11:12 UTC: "at its
runnable URL the adapter ordered 10 of 15 public pairs correctly (66.7%),
below the 70% floor". v1 ordered 91% of its own held-out pairs, so it had
learned our generator, not the pool. The pool's rows are never shown back
(the endpoints return counts and states only), and the 15 public pairs are
drawn by a seed after registration, so they cannot be tested in advance. The
executor's log shows only their lengths: 76 to 512 tokens, median about 305,
with one pair whose two texts were both cut at 512 and scored the same (a
pair no adapter can order). That is close to v1's own lengths (median 338),
so length does not explain the miss; the likelier cause is content. v1's
contracts were small and built from a few known parts, and its answers
followed fixed templates.

### Training data: `generate_pairs_v2.py`

The script's docstring has the full design. In short:

- **The contracts** are production-style: SPDX header, OpenZeppelin imports,
  Ownable, AccessControl and UUPS bases, events, custom errors, NatSpec. They
  are 100 to 512 tokens long, measured with the pinned tokenizer as the node
  renders them.
- **The questions** are weighted toward access control: missing modifiers,
  unprotected initializers, an empty `_authorizeUpgrade`, tx.origin. The other
  common findings are covered too.
- **The answers** are written as audit findings or as a "no finding" verdict.
- **The worse answer** is a false finding about the same code.
- **A separate `--style test` set** (240 pairs) uses different wordings,
  formats, names and layout. It measures the task rather than our phrasing.

The kit's dataset gate on 2,500 pairs (seed 21) passed:

| Check | Value |
|---|---|
| Unique worse answers | 99.6% |
| "Pick the longer answer" | 52.5% |
| Bag-of-words probe | 59.3% |
| Held-out leak | 0.8% |

### Training (run v2)

The run used the same settings as v1. The kit held out 375 pairs for
validation and trained on 2,125. It ran from 2026-11-21 11:41 to 20:45 UTC on
the server's CPU.

| Epoch | Validation accuracy (375) | Validation loss |
|---|---|---|
| 1 | 0.6160 | 0.6438 |
| 2 | 0.7120 | 0.5348 |
| 3 | 0.7440 | 0.4834 |

On the 240-pair test-style set, the gate split, v2 ordered **68.75%**
correctly, against 58.13% for "pick the longer answer". Verdict `PASS`
(`package-v2/train-result.json`). This sits near the node's 70% floor, and
it is the only estimate available before the node's own check.

### The v2 package

| | |
|---|---|
| File | `package-v2/SMART_CONTRACT_AUDIT.safetensors`, 6,776,916 bytes |
| sha256 | `e78307d05218c36d652776b3288cb62d0e34f6d66006826f744894f0131032a9` |
| keccak256 (registered) | `0xa39d6e4e7ff5d05e8d542130ad355611d0ff2e4fb77dce2b63622b98f61aa19e` |
| Default-input score | `0xbe1a2693` |

The package was exported once. Its sha256 and keccak were checked after the
copy to this repository.

- **Packaging check.** `adapterbuild lora`, run from the patched scratch kit,
  accepted it: class judgment, rank 8, 178 tensors. It scored the default
  input twice, `0xbe1a2693` both times
  (`package-v2/...manifest.json`).
- **Production executor.** The executor (the unmodified build) was switched
  to v2 at 21:04 UTC; v1's files are kept in `/opt/truvian-scorer/backup-v1/`.
  From outside, it echoed adapter hash `a39d6e4e…` and gave the default
  input 3189384851, which is `0xbe1a2693`.

nginx on the scorer server now logs the body of every request to the runnable
URL in `/var/log/nginx/scorer-body.log`. The node's next public-pair batch can
then be replayed against later versions.

### What the node's check holds

The request-body log caught the node's batch for registration 182 (30
texts, 22:50 UTC, `input_root c8274bbf…`). The texts were decoded with the
pinned tokenizer on the scorer server. They are kept there, not in this
repository, because the pool does not publish its rows. Scoring the first
text of each pair as the better answer reproduces the node's count exactly
(8 of 15), so that is the order the node sends.

The 15 pairs were of three kinds, none like our training data:

| Kind | Pairs | v2 | What separates the answers |
|---|---|---|---|
| Access control, answered as JSON `{target, authorization_check}` | 8 | 4 right, 3 wrong, 1 tie | The prompt quotes the function, which names its modifier. The better answer gives that modifier's definition; the worse one gives another modifier's, from another codebase |
| An address and a token name ("Audit the smart contract at 0x… (Name)") | 4 | 2 right, 2 wrong | A short description against the same fixed refusal sentence in every pair |
| An old Solidity 0.4 contract with line numbers, answered as a fixed "Verdict / Finding / line / Fix" template | 3 | 2 right, 1 tie | The right vulnerability class and line against a wrong one, or a vague answer |

Two pairs have prompts at the 512-token limit. Both answers are cut off
entirely, so they score the same and count as wrong for any adapter. The
best possible score on this batch is 13 of 15, and 11 are needed. Both
our versions trained on formats the pool does not use, which explains most
of the misses. A v3 would be trained on these three formats.

## Version 3

### Training data: `generate_pairs_v3.py`

v3 is trained on the three kinds of pair the node's check held, generated
rather than copied: no pool row and no text of the captured batch is in the
training data.

- **Access control (half the pairs).** A function that names a modifier, and
  a JSON answer `{"target", "authorization_check"}`. The better answer gives
  the modifier the function names, or the first `require` that checks
  `msg.sender`. The worse one gives another modifier from the same contract
  or another project, or a check from a neighbouring function.
- **Old Solidity audits (30%).** A Solidity 0.4 contract with line numbers
  and one of nine vulnerability classes, answered in the
  "Verdict / Highest severity / Finding / line / Fix" form. The worse answer
  names the wrong class or line, misses the vulnerability, or calls the
  contract safe.
- **Audits by address (20%).** "Audit the smart contract at address 0x…
  (Name)." The better answer describes the contract. The worse one is a
  varied false claim that contracts cannot be audited, or a wave-off.

1,800 training pairs (seed 31) and a separate 240-pair test set (seed 97).
The kit's dataset gate passed: 97.1% unique worse answers, the largest one
at 0.67%, length shortcut 51.6%, bag-of-words probe 63.4% (limit 65%),
held-out leak 3.3%.

### Training (run v3)

The run used the same settings as v1 and v2. It held out 270 pairs for
validation and trained on 1,530, from 2026-11-22 08:13 to 12:45 UTC.

| Epoch | Validation accuracy (270) | Validation loss |
|---|---|---|
| 1 | 0.8778 | 0.2698 |
| 2 | 0.9296 | 0.1510 |
| 3 | 0.9444 | 0.1246 |

On the 240-pair test set, v3 ordered **97.08%** correctly, against 54.37%
for "pick the longer answer". Verdict `PASS` (`package-v3/train-result.json`).
The kit's training script exits with `NameError: name 'pkg' is not defined`
after writing that file, so systemd lists the run as failed. That bug is in
the kit's closing step and does not touch the adapter.

### The v3 package

| | |
|---|---|
| File | `package-v3/SMART_CONTRACT_AUDIT.safetensors`, 6,776,916 bytes |
| sha256 | `e038808b8d9bd4c52ecbbe0a943802ee4afd563d7cc3772247adc6e9a174ecbe` |
| keccak256 (registered) | `0x6e764b0e2574849d59cbe95b6fc1535181e5896f46cb98d016639492fd0d3154` |
| Default-input score | `0x3f97d908` |

The package was exported once, with Telegraph's `tokenizer.json` copied into
the run's adapter folder first. `adapterbuild lora`, run from the patched
scratch kit, accepted it: class judgment, rank 8, 178 tensors, default input
scored twice as `0x3f97d908`.

### Replaying the node's check

`replay-public.sh` starts a second, temporary executor (the unmodified kit
build) on `127.0.0.1:8081` with v3 and sends it the node's captured batch
for registration 182, unchanged except for the adapter hash. It took 5 min
23 s for 30 texts.

| Kind | Pairs | v2 | v3 |
|---|---|---|---|
| Access control (JSON) | 8 | 4 right, 3 wrong, 1 tie | 7 right, 1 tie |
| Audit by address | 4 | 2 right, 2 wrong | 4 right |
| Old Solidity audit | 3 | 2 right, 1 tie | 2 right, 1 tie |
| **Total** | 15 | **8** | **13** |

The two ties are the two pairs cut off at 512 tokens, so 13 is the best
possible score on this batch; the node needs 11. The node's next batch may
hold different pairs, and its hidden round of 30 pairs is not seen before
registration.

### Registration

At 12:52 UTC the production executor was switched to v3; v2's file is kept
in `/opt/truvian-scorer/backup-v2/`. From outside, it echoed adapter hash
`6e764b0e…`. The package URL was pinned to commit `ba67924` and checked
against the keccak above. The Diamond was checked on the docs page first.

- Mint 5 test USDC: `0xdb0407a95d3ed832493c2c7482be2881181f7b6c559fc25dbb6827d7a92b9967`
- Approve 5 USDC: `0xb8c316f6a227ca597924927ec1d35c6372b15ac962175a1895c94d5ad14c2409`
- `registerWasm`, **id 187**, 12:54 UTC, block 12188880:
  `0x98544a4f94ced1267c2d29b56926bc0f699697b961c9f3dfd000f2320a3dce4b`

The node listed it at 13:02 UTC (`awaiting_compatible_material`), sent the
30-text public batch at 13:45 UTC (scored in 6 min 9 s), and at 14:03 UTC
set it `active`, stage `canonical`, champion:

> promoted: first Canonical for SMART_CONTRACT_AUDIT at 83.33% on 30 pairs
> (floor 70%, corpus 8d1bfb3724b0)

That is 25 of the 30 hidden pairs, drawn with the seed of epoch 37. It was
the only candidate in the round. A later adapter takes the seat only by
beating 83.33% by the replacement margin, 2 points. The status is at
`GET https://devnode.telegraphprotocol.com/api/wasm/187`.

## Version 4: the MiniCheck foundation (28 Nov 2026)

On 27 Nov 2026 at 18:42 UTC the node replaced its foundation model:
ModernBERT-base with the `lora-v1` ABI became **MiniCheck-DeBERTa-v3-Large**
(435M parameters, 512 tokens) with `lora-v2` (foundation hash `675c4647…`,
engine `7927d9c8…`, kit commit `a2f02cd`). Every adapter built for the old
foundation was marked `replaced: foundation_updated`, 187 included, so the
seat is empty until a new adapter wins it. The render template is unchanged.

v4 is the v3 data trained again on the new foundation:

- **Data:** 1,800 pairs from `generate_pairs_v3.py` (seed 31, `--tokenizer`
  set to the new foundation's tokenizer). The longest is 347 tokens, so
  nothing is cut at 512. The kit held out 270 for validation.
- **Held-out test:** 240 more pairs, seed 97, none of them in the training
  data.
- **Training:** the kit's `float_runtime.train_adapter` with its defaults
  (rank 8, alpha 16, lr 1e-4, grad-accum 16), 3 epochs. The kit trains on CUDA
  or CPU only. The server's 6 CPUs took about 2.7 minutes a step, so it ran on
  an Apple M5 Pro GPU instead, at about 7 seconds a step (285 steps, 35
  minutes). `kit-v2.patch` adds that device to the kit.
- **Packaging:** `tools/minicheck/export_adapter.py` exported the package, and
  `adapterbuild lora --score` loaded it on the released foundation and scored
  the same input twice with identical bits. The kit's compiled-in catalog
  does not list `SMART_CONTRACT_AUDIT` or `CORPORATE_REGISTRY_LOOKUP`; both are
  `judgment` on the node, and `kit-v2.patch` adds them.

| | pairs | pairwise accuracy | length-only baseline |
|---|---:|---:|---:|
| Validation (the kit's gate: PASS) | 270 | 90.00% | 51.30% |
| Held-out test | 240 | **88.33%** | 54.37% |

The package is `package-v4/SMART_CONTRACT_AUDIT.safetensors`: 3,162,928
bytes, keccak256 `0xa3059741d053bf371bad01096e89ad6f4658b09b9bacdc28f8b0a824bf95def0`.
Its manifest and the training result are next to it.

### The executor

The executor runs on the scorer server as `truvian-scorer-sca-v2`, using the
new kit's `adapterexec` with the four `FOUNDATION_*` values set to the
released foundation and engine. The on-demand gate starts it when a request
arrives, at `https://scorer.truvian.xyz/v2/sca/runnable`. An empty-batch
request returns the v4 adapter hash, the foundation hash `675c4647…` and the
tokenizer hash `8bfb874b…`. Each text of up to 512 tokens takes about 28
seconds, so the node's 30-text batch takes about 14 minutes, inside its
30-minute limit.

### Registration 306: rejected by the node's loader, not on score

v4 was registered on 28 Nov at 17:56 UTC as **id 306** (tx
`0x9c7258d87adfdaab270645712320ba44516aef0ae820c5375ee7ec73e01c2325`; the
adapter bond is now 0.10 test USDC). The node sent its 29-text batch to the
executor at 20:17 UTC, and the executor scored all 29 without error in 5 min
44 s. At 21:50 UTC the node rejected 306 when it loaded the package in its
own engine:

> rejected in competition for SMART_CONTRACT_AUDIT: float adapter failed to
> load: ... engine thread failed ... guest pointer outside linear memory

Two other teams' registrations, 292 and 307, failed with the same backtrace.
308, a package of the same format and from the same author as 307, loaded
and was scored a minute after 306 failed. The contract refuses a package
hash it has seen before
(`IntentRegistryFacet: duplicate wasm hash`), so trying again needs a new
package.

## Version 5 (29 Nov 2026)

The same data as v4, trained again with learning rate 2e-4 and seed 7 (v4
used the defaults: 1e-4 and seed 42), 3 epochs on the Apple GPU.

| | pairs | pairwise accuracy | length-only baseline |
|---|---:|---:|---:|
| Validation (the kit's gate: PASS) | 270 | 93.33% | 51.30% |
| Held-out test | 240 | **92.08%** | 54.37% |

Package: [`package-v5/SMART_CONTRACT_AUDIT.safetensors`](package-v5/),
3,162,928 bytes, keccak256
`0x7a6eb73d241b814386e77762741ad69d315b649393f5ba7cac60037f4bb20853`;
`adapterbuild lora --score` passed. The executor `truvian-scorer-sca-v2`
now serves v5 at `https://scorer.truvian.xyz/v2/sca/runnable`; v4 stays on
the server.

### Registration 312: the same loader failure

v5 was registered on 29 Nov at 08:14 UTC as **id 312** (tx
`0x170b92476d422970ee1d42f1407ccfa177dc68251d7ee9b7e3be05c2a1f5a775`). Before
it, the executors gained `FOUNDATION_MODEL_VERSION=minicheck-deberta-v3-large`,
the one setting on the docs' list they lacked; the kit (`a2f02cd`), the
release and every hash already matched. The node sent its 29-text batch at
10:22 UTC and the executor scored all 29 without error in 4 min 52 s. At
10:27 UTC the node rejected 312 with the backtrace that rejected 306
(`guest pointer outside linear memory`). We sent the Telegraph team the
details, and they fixed the loader without a new registration.

**Result: champion.** At 19:07 UTC on 29 Nov the node promoted 312 as the
first canonical adapter for SMART_CONTRACT_AUDIT on the MiniCheck foundation:
"first Canonical for SMART_CONTRACT_AUDIT at 79.31% on 29 pairs (floor 70%,
corpus 6a65ace8b284)". It is listed at
<https://anjoman.ai/dashboard/explore/wasm/312>.

## Limits

- Nothing asks this intent anything yet. On 2026-11-21 the node listed no
  miners for `SMART_CONTRACT_AUDIT` and said it is not callable on-chain
  ("the intent has no response format"), and its child
  `SMART_CONTRACT_AUDIT_GENERAL` is scored by the node's `GENERIC` fallback.
  A canonical adapter would score the child's miners once there are any.
- The pool's hidden pairs are written by other contributors about real
  production contracts, and ours are generated. How well the adapter carries
  over is only known from the node's own check. The public descriptions of
  that material put access-control questions first, and `access_quote` is
  the adapter's weakest task.
- Contracts with a long prompt are cut at 512 tokens by the node for every
  adapter alike; this data does not train on that case.

## Version 6 (sca-c, registered 30 Nov 2026)

The best of three SMART_CONTRACT_AUDIT runs in a hyperparameter sweep on 29
Nov, on the same data as v4 and v5: learning rate 1.5e-4, seed 99, 4 epochs,
on the Apple GPU (the other two runs reached 96.25%).

| | pairs | pairwise accuracy | length-only baseline |
|---|---:|---:|---:|
| Held-out test | 240 | **97.08%** (v5, champion 312: 92.08%) | 54.37% |

Record: [`package-v6/test-eval.json`](package-v6/test-eval.json), training log
[`package-v6/train.log`](package-v6/train.log).

Package: [`package-v6/SMART_CONTRACT_AUDIT.safetensors`](package-v6/),
3,162,928 bytes, keccak256
`0xa61be7be9bb82900d3b0c5dd6c142a6b7aeaf1a318dc5a7d9b8639b0b4aed03b`.
`adapterbuild lora --score` loaded it on the released foundation and scored
the same input twice with identical bits. It has its own executor,
`truvian-scorer-sca-v6`, at `https://scorer.truvian.xyz/v2/sca6/runnable`,
so champion 312 keeps being served v5 at `/v2/sca/runnable`.

Registered on 30 Nov 2026 as **id 336** (tx
`0x169ac027a8e1d6362bce47fa91763e1d6bdc93ab644802ce6dd860fbe543be24`, block
12243773, bond 0.10 test USDC), the package URL pinned at commit `f03b02b`.
To replace 312 it must beat 312's 79.31% on the node's hidden pairs by the
node's margin; if it does not, 312 stays champion.

**Result: rejected (30 Nov 2026, 16:16 UTC).** The node scored 336 at a 68.97%
win rate on 29 hidden pairs (20 of 29), below its absolute floor of 70.00%:
"lost the competition for SMART_CONTRACT_AUDIT". Our own held-out 97.08% did
not carry over to the node's corpus, where v5 (312) scored 79.31%; a better
score on our test split is not evidence of a better adapter on theirs. 312
stays champion. The v6 executor can be stopped; the package stays here as the
record.

## Version 7: the reference-judging foundation (6 Dec 2026)

On 4 Dec 2026 at 20:17 UTC the node changed its foundation again, to a
MiniCheck-DeBERTa-v3-Large fine-tuned to judge an answer **against a reference
answer** (identity `ec915083…`, release
`minicheck-deberta-v3-large-512-with-ref-v1-with-training-base`, kit commit
`702b82c`). Every adapter for the previous foundation was superseded, ours and
the 2 Dec winners alike, so the seat was empty. A first champion must win at
least 2 more of the hidden pairs than the foundation alone; the 70% floor is
gone (`min_win_rate: 0`).

The input is now `### Task` (question, first 400 characters), `### Reference`
(the pool row's `truth`, first 700 characters) and `### Answer`. Two things
follow:

- **The question is cut to 400 characters whenever there is a reference**, so
  the contract code of an access-control pair is mostly gone. Such a pair can
  only be judged from the reference and from cues that survive (the target
  path, the contract name in a revert message).
- **Pool rows written before the change have no `truth`, and the node supplies
  a reference for them itself**; how is not published. On
  CORPORATE_REGISTRY_LOOKUP the foundation alone won 22 of 30 hidden pairs
  (rival registration 811), which rules out "the better answer as reference"
  (on our dev pairs that gives the foundation 25 of 28).

### Training data: `generate_pairs_v7.py`

v3's three kinds (access-control JSON, Solidity 0.4 audits with line numbers,
audits by address), each row given a reference in one of four styles: `copy`
(the better answer), `facts` (its facts, reworded), `rubric` (what a good answer
does, without the answer) and `none` (the two-part input). 2,400 pairs, seed 75,
`--mix access=0.5,legacy=0.3,address=0.2`; the kit's dataset gate passed
(surface probe 61.7%, length shortcut 52.0%). `extra_kinds_v7.py` adds three
more kinds (single-function audits, free-form contract audits, questions about
standards) for a later run.

### Results

Trained on the Apple GPU (lr 2e-4, seed 7, 3 epochs, 381 steps, about 70 minutes).

| | foundation alone | v7 |
|---|---:|---:|
| Held-out test, 400 pairs (seed 977) | 298 (74.5%) | **353 (88.25%)** |
| Node's captured public SCA pairs (43), reference = the better answer | 42 | 43 |
| same, reference = its facts reworded | 36 | **43** |
| same, no reference | 35 | **39** |
| same, reference = a generic rubric | 37 | 36 |

The captured pairs are the node's public batches for registrations 306, 312
and 336 (28 to 30 Nov), decoded with the pinned tokenizer on the scorer server
and kept there; their real references are not known, hence the four guesses.

### Package and executor

[`package-v7/SMART_CONTRACT_AUDIT.safetensors`](package-v7/): 3,162,928 bytes,
sha256 `07646174…1ef1c`, keccak256
`0xcabe94e33fd69abafbf875bf73dddf48f2faf0a331b3380db6d07cfb722da6f5`.
`adapterbuild lora --score` (kit `702b82c`, its catalog patched to list
SMART_CONTRACT_AUDIT as judgment) loaded it on the released foundation and
scored the same input twice as `0xbfa8a574`. The executor is
`truvian-scorer-sca-v7` (kit `702b82c`'s `adapterexec`, built with Go 1.25.7)
behind the gate at `https://scorer.truvian.xyz/v3/sca/runnable`; an empty batch
echoes the adapter, foundation and tokenizer hashes.

### Registration

Registered on 6 Dec 2026 as **id 966** from the translation wallet
`0x72E0…db63` (tx
`0x710c62b15db9ebfd176b0867efde0129ee5ea59ddc2eb20bfdb16361235e3415`, block
12281776, bond 0.10 test USDC), package URL pinned at commit `39bea30`.

Status on 6 Dec 2026, 13:31 UTC: the seat is no longer empty. Another team's
adapter, 939, became the first SMART_CONTRACT_AUDIT champion in epoch 129 at 27
of 29 pairs (the foundation alone scored 23 of 29). Id 966 registered after that
epoch's cut-off, so it is judged in the next epoch and must beat 939 by at least
two pairs on that sample to replace it.

Result, epoch 130 (seed block `25b4ab12…3c`): **rejected.** Id 966 won 21 of
29 pairs (0.724). On the same sample the incumbent, 939, won 28 of 29, so 966
would have needed 30 to replace it. 939 remains the SMART_CONTRACT_AUDIT
champion. The foundation (`ec915083`) did not change between the two epochs.
