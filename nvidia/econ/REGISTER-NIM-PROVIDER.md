# Register your NIM model as a Telegraph provider

NVIDIA use case #25: make it straightforward to register NIM-backed services
as Telegraph providers, contribute evaluation material, establish measured
performance and receive requests from independent applications.

This is the path we took for our own NIM miner, **registration 6234** (YAML id
7676, which the node no longer accepts for asks since 2 Dec) (`LANGUAGE_TRANSLATION_GENERAL` on NVIDIA Riva Translate 4B and
Nemotron 3.5 Bolt), written so you can repeat it with your own NIM model.
Every command below is one we ran or a read anyone can run; the values are
ours, as read back from the chain and the node. Check the
[addresses page](https://anjoman.ai/docs/protocol/addresses-and-params) before
any transaction: the Diamond address has changed twice without notice, and a
transaction to a retired Diamond succeeds and is never scored.

## 1. Pick an intent the node already lists, and read its format

A provider serves an intent from the node's list; there is no free-form
registration. Read the family's request and response fields:

```bash
NODE=https://devnode.telegraphprotocol.com
curl -s $NODE/engine/v1/intents/LANGUAGE_TRANSLATION | jq '{request, response, onchain}'
curl -s $NODE/engine/v1/intents/LANGUAGE_TRANSLATION_GENERAL | jq '{class, lifecycle, miner_count}'
```

On 30 Nov 2026 the request was `text` and `target_language` (strings, at most
256 bytes each on chain) and the response `translation`, `target_language`,
`source_language` and `brief` (the translation if at most 80 characters,
otherwise its opening cut to 80). The family is a judgment class: answers are
compared by an evaluator, not matched exactly. 25 miners served it.

## 2. Wrap the NIM endpoint in a small HTTP API

Any HTTP API works. Ours is one Fastify file,
[`src/nvidia/translateMiner.ts`](../../src/nvidia/translateMiner.ts):
`GET /translate?text=&target_language=&source_language=` calls
`https://integrate.api.nvidia.com/v1/chat/completions` (an OpenAI-compatible
NIM endpoint; a self-hosted NIM container exposes the same route) and returns
the intent's fields by name, plus a plain-language `answer` and the node's
signal fields (`signal`, `confidence`, `source`). Things we learned the hard
way, all recorded in [`nvidia/README.md`](../README.md):

- Riva Translate 4B takes the language pair as its system message, in
  lowercase (`en-zh-cn`). NVIDIA's own mixed-case codes (`en-zh-CN`) returned
  unrelated text.
- Riva translates reliably only with English on one side, so other pairs go
  through English.
- Refuse what the model cannot do (unsupported language, empty text) with the
  reason; never guess an answer.
- Measure latency where the miner runs: NVIDIA's hosted API answered our
  servers in about 13 s and our development machine in about 0.6 s.

The same file now takes `TRANSLATE_BACKEND=hunyuan|seed` to run on another
cloud with the same fields, which is how the two extra descriptors in
[`telegraph/`](../../telegraph/) were prepared.

## 3. Write the YAML descriptor

Model it on [`telegraph/truvian-nvidia-miner.yaml`](../../telegraph/truvian-nvidia-miner.yaml).
The schema is `additionalProperties: false` everywhere, so add no fields of
your own. What matters:

- `id`: the catalog id the node lists you under, and the id a pinned ask takes
  (`POST /engine/ask/{id}`). Check it is free: it must not appear in
  `curl -s $NODE/api/miners | jq '.[].id'`.
- `base_url` and one `endpoints[]` entry per route, with `intents:
  [LANGUAGE_TRANSLATION_GENERAL]` (list the intent, never the family prefix).
- `intent_mapping.<INTENT>.output`: the path of each response field in your
  answer, so the node reads it exactly instead of with a parser model.
- `semantics.signal_mapping`: which of your fields are the confidence, label
  and reason.
- A description that states only what you measured.

## 4. Pin the YAML and register

The YAML must sit at an immutable URL, and its SHA-256 goes on chain.
Our 6234 transaction, decoded from Ethereum Sepolia
(`cast calldata-decode "registerMiner(string,bytes32,address,uint256,string[])"`
on tx `0x034db79cc61748b55c51eeceeec2be520924eec443759130d806836aef973f02`):

| Argument | Value |
|---|---|
| YAML URL | `https://raw.githubusercontent.com/mrnetwork0001/Truvian/dab7314dcf13afef45b6ef62c5ad83374474a9ad/telegraph/truvian-nvidia-miner.yaml` |
| YAML SHA-256 | `0x0b93a2dd816036724f2106798fb21378d74719c320805bb4195591caae10bab6` |
| fee address | `0x72E01BA23b7403DEE97093F269fF4545C201db63` (the miner's own wallet) |
| minimum price | `10000` (micro-USDC: $0.01 per answer) |
| intents | `["LANGUAGE_TRANSLATION_GENERAL"]` |

```bash
DIAMOND=0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b      # check the addresses page first
RPC=https://ethereum-sepolia-rpc.publicnode.com
USDC=0xcc194e1a843B658526D0D5C431f670028582Ae17         # test USDC: anyone can mint
YAML_URL=https://raw.githubusercontent.com/<you>/<repo>/<commit>/<path>.yaml
YAML_SHA256=$(curl -s $YAML_URL | shasum -a 256 | cut -d' ' -f1)
cast call $DIAMOND "minerBondParams()" --rpc-url $RPC           # the bond: $1 for the first intent
cast send $USDC "mint(address,uint256)" $MINER_ADDRESS 2000000 --rpc-url $RPC --private-key $MINER_PRIVATE_KEY
cast send $USDC "approve(address,uint256)" $DIAMOND 2000000 --rpc-url $RPC --private-key $MINER_PRIVATE_KEY
ARGS=("$YAML_URL" "0x$YAML_SHA256" "$MINER_ADDRESS" 10000 '["LANGUAGE_TRANSLATION_GENERAL"]')
cast call $DIAMOND "registerMiner(string,bytes32,address,uint256,string[])(uint256)" "${ARGS[@]}" --from $MINER_ADDRESS --rpc-url $RPC   # free dry run: prints the new registration id
cast send $DIAMOND "registerMiner(string,bytes32,address,uint256,string[])" "${ARGS[@]}" --rpc-url $RPC --private-key $MINER_PRIVATE_KEY
```

Ours: block 12240770, bond 1 test USDC, registered from its own wallet so our
other miner (6194) was untouched; the Telegraph team confirmed one operator may
run several miners.

## 5. Check activation, then buy one answer from yourself

```bash
curl -s $NODE/api/miners/<registration id> | jq '.miner | {activation_status, rejection_reason}'
```

6234 was active about 15 minutes after the transaction. Then ask it through
the node, pinned by **registration id** (since 2 Dec 2026; before that the node took the YAML id and now answers it with `retired_miner_id`), from a Telegraph API
key with escrow:

```ts
import { askPinnedIntent } from './src/shield/telegraph.js';
await askPinnedIntent('7676', 'LANGUAGE_TRANSLATION_GENERAL', { text: 'Hello', target_language: 'German' });
```

Our first one read all four fields, cost $0.01 (receipt
`0xa8f7ea0b60165867c9ea2e04d801d2a0e06019a94269a62af44ed92bc59aeeb5`) and took
21.5 s end to end. The benchmark's own Telegraph purchases, routed and pinned,
are in [`results/telegraph.json`](results/telegraph.json).

## 6. Establish measured performance

A new registration spends 7 days in a grace period, and the node ranks miners
per intent each epoch (`GET $NODE/leaderboard/miners`). Ranking needs
traffic: on 30 Nov our 6234 was listed sixth of six ranked miners with score 0
in epoch 90. Do not wait for it. Measure the model yourself on a public test
set before and after registering, with the harness in this folder:

```bash
npx tsx src/econ/run-bench.ts riva-4b,<your system id>
```

Add your NIM model to `SYSTEMS` in [`src/econ/providers.ts`](../../src/econ/providers.ts)
(one line for an OpenAI-compatible NIM endpoint: `nimGeneral('<model id>')`).
The run scores it on the same 160 tasks as every other system and puts it in
`results/summary.json`.

## 7. Contribute evaluation material

The benchmark's workload is reusable evaluation material for the
`LANGUAGE_TRANSLATION` family:
[`data/flores200-devtest-40.jsonl`](data/flores200-devtest-40.jsonl), 40
English sentences from FLORES-200 devtest with their professional German,
Spanish, Simplified Chinese and Japanese references (CC BY-SA 4.0, see
[`data/LICENSE.md`](data/LICENSE.md)), every source at most 256 bytes so it
fits the intent's on-chain `text` slot. Each line is one source with four
references, i.e. four (question, ground truth) pairs.

Evaluation material is uploaded to `POST $NODE/api/evalpool/submissions`,
signed by the contributor wallet (see `telegraph/REGISTRATION.md`,
"Evaluators", and `evaluator/README.md`). **We have not submitted this set**:
the submission is a signed request the operator must approve. The set, the
metric (`src/econ/metrics.ts`, chrF checked against sacrebleu 2.6.0) and the
completeness checks are what an evaluator needs to score translation miners
against references rather than by opinion.
