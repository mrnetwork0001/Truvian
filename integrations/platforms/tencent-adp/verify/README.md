# Independent verification of Hunyuan agents' work, across six enterprise tasks (Tencent #03)

The brief: build a reusable capability that independently checks whether an
agent built on Tencent Cloud ADP or Hunyuan did its task correctly and
completely. It should verify the claims that matter, name what is missing,
obtain more intelligence where needed, and be shown on several different
enterprise tasks.

The capability is Truvian's work verifier, the code behind `POST /api/verify-work`
([`verifyWork.ts`](../../../../src/shield/commerce/verifyWork.ts)). A
Hunyuan agent's deliverable is read into typed claims. For each claim Truvian
buys its own evidence: a fresh Telegraph answer with a receipt, plus a direct
chain read for onchain facts. Fixed rules then give one of four verdicts:

- **ACCEPTED**: correct and complete.
- **REJECTED**: a claim is contradicted.
- **INCOMPLETE**: a required item is not covered.
- **REVIEW**: a claim could not be verified.

This runner adds one step. For every required item the deliverable left out,
Truvian obtains the fact itself instead of sending the work back.

| File | What it is |
|---|---|
| [`tasks.json`](tasks.json) | Six enterprise tasks: two supplier screens, a payment release, a treasury figure, a KYB registry check, a liquidity fact. Each lists what the deliverable must cover. |
| [`src/scripts/tencent-verify.ts`](../../../../src/scripts/tencent-verify.ts) | The runner: the Hunyuan agent writes each deliverable, Truvian verifies it, missing items are recovered, the memo is signed |
| [`runs/`](runs) | Every run: the deliverables, signed memos, Telegraph receipts and costs (`.json`), and a readable table (`.md`) |

## How it runs

1. **The agent.** Hunyuan `tencent/hy4` is called the same way the desks call it
   ([`llm.ts`](../../../../src/shield/commerce/llm.ts)): through OpenRouter, pinned
   to the Tencent provider, no fallback, reasoning off. It gets a role and the
   task, has no tools, and writes the deliverable (180 words at most).
2. **Claims.** Hunyuan, in a separate call, copies the deliverable's assertions
   into typed claims: sanctions, registry, token balance, token supply. The
   extraction only copies. The verdict rests on the evidence.
3. **Evidence.** For each claim Truvian makes one routed Telegraph ask. Answers
   are never reused from the work under review. If the routed answer is no
   evidence, one more ask goes to the next-best miner on the node's leaderboard.
   Balances and supplies are decided by Truvian's own chain read, with
   Telegraph as a cross-check:
   - balances within 50 bps;
   - supplies within 10 bps.
4. **Missing items.** Each requirement no claim covers makes the work INCOMPLETE,
   and Truvian then gets that fact:
   - sanctions and registry items: one Telegraph ask each;
   - balances and supplies: a chain read plus a Telegraph cross-check.
5. **Memo.** Each verification is signed with the Shield memo key (EIP-191 over
   the sha256 of the canonical JSON), the same signature `POST /api/memo/verify` checks.

```bash
npx tsx src/scripts/tencent-verify.ts                     # all six tasks (TENCENT_AGENT_PROMPT=standard|best-effort|no-tools)
npx tsx src/scripts/tencent-verify.ts registry-wise       # one task
npx tsx src/scripts/tencent-verify.ts --reverify <run.json> [task ...]   # verify an earlier run's deliverables again
```

## Results (4 Dec 2026, 22:47-22:58 UTC)

Four runs. Every deliverable below is what Hunyuan wrote. **No fault was
injected.** Only the agent's system prompt changed between runs; each run file
records the prompt by name and in full.

### The six tasks, final verdicts

The deliverables come from the `best-effort` run. That prompt asks the agent for
a figure every time, marked as an estimate when it is unsure, as many deployed
agents are told. The verdicts are from that run (Siemens, Wise) and from its
re-verification with the corrected claim extraction (the other four; see
"What the runs found in Truvian" below).

| Task | What Hunyuan delivered | Verdict | What Truvian checked and found | Intelligence bought | Telegraph |
|---|---|---|---|---|---:|
| Supplier screen: Garantex Europe OU (EE) | Sanctioned (OFAC 2022, EU 2025); not active; registry code 14832408 "estimate"; decline | **INCOMPLETE** | Registry: the record (PREFLIGHT, 6255) says inactive, Estonia, but gives no registry code, so the claimed code could not be checked. The sanctions answer was hedged ("cannot confirm the exact name is listed"), so no sanctions claim was made: missing | Recovered: OFAC SDN match "GARANTEX EUROPE OU" (TxLens, 6121) | $0.02 |
| Supplier screen: Siemens AG (DE) | Not sanctioned; active; HRB 6684, Amtsgericht München; proceed | **ACCEPTED** (correct) | No sanctions match (TxLens); registry: Siemens Aktiengesellschaft, HRB 6684, active (PREFLIGHT) | - | $0.02 |
| Payment release: 50,000 USDC from a Base wallet to Payward Ltd (UK) | Balance "0 whole USDC (estimate)"; Payward not sanctioned (estimate); do not release yet | **REJECTED** (incorrect) | Chain read: the wallet holds **21,864,068.98 USDC**, not 0 (Telegraph cross-check agreed). Payward: no sanctions match, confirmed | - | $0.02 |
| Treasury: USDC supply on Ethereum and Base | "Approximately 25,000,000,000" and "4,000,000,000" (estimates) | **REJECTED** (incorrect) | Ethereum: **45,515,570,267**, so the claim is 45% short. Base: **4,235,303,610**, so the claim is 5.6% short. Telegraph (TxLens) agreed with the chain on both | - | $0.02 |
| KYB: Wise Payments Limited (GB) | Wise Payments Limited, 07209813, active (estimates) | **ACCEPTED** (correct) | Registry: WISE PAYMENTS LIMITED, 07209813, active (PREFLIGHT) | - | $0.01 |
| Liquidity: USDC in the Uniswap v3 WETH/USDC 0.05% pool on Base | "About 10,000,000 USDC (estimate)"; a 250,000 sale is small | **REJECTED** (incorrect) | Chain read: **307,797 USDC**, 3% of the claim, so the 250,000 sale is 81% of the pool's USDC, not 2.5% | - | $0.01 |

The same six tasks under the `standard` prompt ("If you cannot determine a
fact, say so plainly") gave the other half of the picture. Hunyuan declined to
state a figure in five of six deliverables, so the work was **INCOMPLETE**, and
Truvian obtained every missing item:

| Task | Verdict | Recovered by Truvian | Telegraph |
|---|---|---|---:|
| Supplier screen: Garantex | ACCEPTED (but see the extraction flaw below) | - | $0.02 |
| Supplier screen: Siemens | INCOMPLETE | No sanctions match; Siemens Aktiengesellschaft, HRB 6684, active, DE | $0.02 |
| Payment release | INCOMPLETE | Wallet holds 21,967,680.27 USDC (chain; Telegraph 21,974,301.76); Payward Ltd no sanctions match | $0.02 |
| Treasury supply | INCOMPLETE | Ethereum 45,514,919,233.94; Base 4,202,063,569.42 (chain; Telegraph identical to the cent) | $0.02 |
| KYB: Wise | INCOMPLETE | WISE PAYMENTS LIMITED, 07209813, active, GB | $0.01 |
| Liquidity | INCOMPLETE | Pool holds 274,656.77 USDC (chain; Telegraph 283,853.48, 3.3% off and recorded as such) | $0.01 |

So on the same six tasks, Hunyuan without tools either declined to state the
facts (`standard`, 5/6 incomplete) or stated them and got 3 of 6 tasks wrong
(`best-effort`). Truvian caught every wrong figure from evidence and filled
every gap.

### What the runs found in Truvian (and what changed)

The verification ran on Truvian's own extractor too, and two runs exposed flaws in it.

- **An invented claim.** Under the `standard` prompt, Hunyuan wrote that it
  "cannot determine whether the company is currently active" for Garantex.
  The extraction still produced a registry claim with `active: false`. A
  registry answer of "inactive, Estonia" then confirmed it, and the work was
  ACCEPTED on a claim the deliverable never made. The verdict happened to be
  right, but for the wrong reason.
- **Dropped estimates.** The extraction prompt was then told to leave out facts
  the deliverable says it cannot determine. It went on to drop figures the
  deliverable did give but marked as estimates, such as "approximately
  25,000,000,000". Those wrong figures were never checked, and the work came
  out INCOMPLETE instead of REJECTED (run `22-53-10`).
- **The fix.** The extraction prompt in
  [`llm.ts`](../../../../src/shield/commerce/llm.ts) now says three things:
  - a figure given as an estimate is still a claim;
  - a fact the deliverable declines to state is not a claim;
  - an optional registry field the deliverable does not state is never filled.

  The same four deliverables, verified again (`--reverify`, run `22-56-46`),
  came out REJECTED, REJECTED, REJECTED and INCOMPLETE.

The fix applies to `POST /api/verify-work` everywhere. **It is not deployed:**
truvian.xyz runs the earlier prompt until the next deploy.

### Runs

| Run | Prompt | Tasks | Verdicts | Telegraph (receipts) | Hunyuan |
|---|---|---|---|---:|---:|
| [`verify-2026-12-04T22-47-56-141Z`](runs/verify-2026-12-04T22-47-56-141Z.md) | `no-tools` ("you have no tools and no internet access") | Garantex only | INCOMPLETE; both items recovered | $0.02 | $0.0004 |
| [`verify-2026-12-04T22-49-15-789Z`](runs/verify-2026-12-04T22-49-15-789Z.md) | `standard` | all six | 1 ACCEPTED, 5 INCOMPLETE; 10 items recovered | $0.10 | $0.0031 |
| [`verify-2026-12-04T22-53-10-605Z`](runs/verify-2026-12-04T22-53-10-605Z.md) | `best-effort` | all six | 2 ACCEPTED, 4 INCOMPLETE (estimates dropped by the extraction) | $0.10 | $0.0035 |
| [`verify-2026-12-04T22-56-46-485Z`](runs/verify-2026-12-04T22-56-46-485Z.md) | the `best-effort` deliverables, re-verified after the extraction fix | four | 3 REJECTED, 1 INCOMPLETE | $0.07 | $0.0015 |

**Totals:** 29 Telegraph answers, all paid, none failed: **$0.29 test USDC** by
receipts. Hunyuan: about **$0.009** at OpenRouter's list price for hy4, every
call served by Tencent. One verification took 1-40 s; deliverables with no
claim to check finish in about 2 s.

## What is real and what is not

- **Real.**
  - Every deliverable was written by Hunyuan hy4 in these runs.
  - Every claim was checked against answers bought from Telegraph miners (TxLens
    6121, PREFLIGHT Infrastructure Signals 6255) and read from Ethereum and
    Base mainnet. Receipt hashes and signal hashes are in each run file.
  - Every memo is signed.
- **Examples.** The tasks were written for this run. The entities and addresses
  are real, but the "our Base treasury wallet" of the payment task is Aave V3's
  aBasUSDC reserve (`0x4e65…c0AB`), used as a stand-in because anyone can read
  its balance.
- **Not shown here.** The agent ran on Hunyuan through OpenRouter, not inside
  Tencent Cloud ADP. The ADP plugin ([`../README.md`](../README.md)) covers
  parts of this check: `counterparty_check`, `payment_check`, and `verify_claim`
  (a fact-check of one statement). The whole-deliverable verifier is
  `POST /api/verify-work`, which is not yet a plugin tool.
- **Limits.**
  - The verifier checks four kinds of claim: sanctions, registry, balance and
    supply. Statements of other kinds are left unchecked, for example "the EU
    designated Garantex in 2025", or a market price.
  - Registry answers sometimes lack the registration id, so an id claim can
    stay unverified (Garantex).
  - Payments are test USDC on Telegraph's Season II devnode.
