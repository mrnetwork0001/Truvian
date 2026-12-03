# Case investigator: Hunyuan + Telegraph (Tencent use cases #30, #31, #33)

**Live since 3 Dec 2026 as the Case Desk:** https://truvian.xyz/case (page) and `POST /api/case` with `{type, document}` run the same planning, buying, checking and resolving ([`src/shield/commerce/caseDesk.ts`](../src/shield/commerce/caseDesk.ts)) for anyone, with at most $0.10 of Telegraph answers per case, and return a signed memo stored like the other desks' work (`GET /api/work/<id>`). The 12 example cases below are one click away on the page. First live run: [`dTLRmqXq`](https://truvian.xyz/case?c=dTLRmqXq), IC-2, DENY in 69 s for $0.04. `npx tsx src/scripts/case-desk-try.ts IC-3 SO-3` runs cases through the same code path from the command line.

A case investigator that reads a customer dispute, an insurance claim or a
security alert, decides which facts the resolution turns on, buys those facts
from Telegraph's ranked miners, checks what the case asserts against them, and
returns a resolution with the evidence, the receipts, the cost and the time.

| Use case | Case type | Resolutions |
|---|---|---|
| Tencent #30 Enterprise Customer Resolution | crypto billing disputes (paid twice, amount misread, paid the wrong address, proof that does not exist) | `OWED`, `NOT_OWED`, `NEEDS_EVIDENCE` |
| Tencent #31 Insurance Claims & Investigation | crypto protocol, exchange-custody and wallet-theft claims | `PAY`, `DENY`, `REFER` |
| Tencent #33 Enterprise Security Operations | IDS, scanner, EDR and SBOM findings | `GENUINE`, `FALSE_ALARM`, `INCOMPLETE` |

## How it works

1. **Plan (Hunyuan).** Tencent Hunyuan (`tencent/hy4` on OpenRouter, pinned to
   the Tencent provider, reasoning off) reads the case and picks at most three
   questions from a fixed menu of Telegraph intents: `ONCHAIN_TX_LOOKUP_GENERAL`,
   `CVE_LOOKUP_CVSS`, `MALWARE_DETECTION_HASH`, `THREAT_INTELLIGENCE_INDICATOR`,
   `FACT_CHECK_GENERAL`, `NEWS_SEARCH_GENERAL`, `SANCTIONS_SCREENING_MATCH_GENERAL`,
   `SSL_VERIFICATION_CERT`. The params and fields are as the node publishes them
   (`GET /engine/v1/intents/<FAMILY>`, read 2026-11-30). For each question it
   also writes the checks: what the customer, ledger, claimant, alert or policy
   asserts about a field of the answer.
2. **Buy (Telegraph).** Each question is one paid ask, routed by the node to its
   ranked miner and paid from Truvian's escrow. At most two asks are in flight,
   and the run has a budget. Every answer carries the miner, the payment receipt
   and the signal hash. An answer from a miner on Truvian's do-not-ask list is
   discarded and never used as evidence.
3. **Check (fixed rules).** `runCheck` compares each assertion with the bought
   field: numbers as numbers, addresses without regard to case. A contradiction
   is a discrepancy. A failed ask establishes nothing, and its checks stay
   `unverified`. An inconclusive verdict such as `Unverified` neither confirms
   nor contradicts anything.
4. **Follow up (Hunyuan + Telegraph).** If an ask failed, or its answer was
   inconclusive or carried none of the intent's fields, Hunyuan may ask up to
   two more questions another way, such as a news search instead of a
   fact-check. It never repeats a question it has already asked.
5. **Resolve (Hunyuan).** Hunyuan writes the resolution from the case, the
   bought facts (failures named as failures) and the check results. It must
   choose from the case type's set.

To measure what the facts are worth, every case is also resolved by **Hunyuan
alone**, from the case text and its own knowledge. Both are scored against the
resolution the case was designed to have.

Code: `src/shield/commerce/caseInvestigator.ts` (pure),
`src/scripts/case-investigator.ts` (runner),
`src/scripts/test-case-investigator.ts` (no-network tests).

## Run it

```sh
npx tsx src/scripts/test-case-investigator.ts           # offline tests
npx tsx src/scripts/case-investigator.ts                # every case in cases/files
npx tsx src/scripts/case-investigator.ts CR-1 SO-3      # only some
npx tsx src/scripts/case-investigator.ts my-case.json   # your own case file
```

Needs `HUNYUAN_API_KEY`, `HUNYUAN_BASE_URL` and `HUNYUAN_MODEL` (the
investigator refuses to run on any other model), `TELEGRAPH_API_KEY`, and
`SHIELD_MEMO_KEY` to sign the records. `CASE_TELEGRAPH_BUDGET_USD` caps a run's
Telegraph spend (default $0.60). Output goes to `cases/runs/<time>/`: one signed
record per case (the case, the plan, every bought fact with its receipt and
signal, the checks, both resolutions, tokens, cost, time), a signed
`report.json` and `results.md`.

A case file is JSON: `id`, `type` (`customer`, `insurance` or `security`),
`title`, `example: true`, `document` (the case text, with the policy or
runbook), `expected`, `expectedWhy`, `truthSources`, `designedDiscrepancies`.
Only `document` reaches the model.

## The twelve cases

Every case document is an **example written by Truvian** and says so in its
first line. The merchants, insurer, policies, runbooks, accounts and alerts are
invented. The facts the cases turn on are real, and anyone can check them
without Telegraph (each file's `truthSources`): Ethereum mainnet transactions
of 30 Nov 2026, the Cetus exploit of 22 May 2025, NVD records and the WannaCry
hash. The addresses belong to real, unrelated wallets taken from Ethereum
blocks 26530839 to 26530897. Casting them as "customers" or "insured" is part
of the example.

| Case | Use case | What it tests | Designed answer | The fact it turns on |
|---|---|---|---|---|
| CR-1 | #30 | Paid an invoice twice; the first-line review, which checked only the ledger, refused the refund (a legitimate entitlement) | OWED | Two confirmed 0.01 ETH transfers from the same wallet to the merchant ([1](https://etherscan.io/tx/0x9b16ed815058951059e4d2b08674f6ed70ed0eff6e4e5a88f2cddd22e1a6c1d4), [2](https://etherscan.io/tx/0x96cf56b9aacab07ea1b338118da2691118d41a7ad0ad5e8d35b7ab5fd238fc64)) |
| CR-2 | #30 | Account suspended for underpayment; the ledger read 1.21313774 ETH as 0.121313774 (a legitimate entitlement) | OWED | [tx 0xac4ad325…](https://etherscan.io/tx/0xac4ad325d3d9f7a3f4e9bb5d98f37b8c753f412e138c230393d1f1b4575309f7) carries 1.21313774 ETH |
| CR-3 | #30 | "I paid you", but the funds went to another address (an invalid claim) | NOT_OWED | [tx 0x17b16e53…](https://etherscan.io/tx/0x17b16e53e75d6c3654c07be504cf994d9a1e5e295a7aefb73d982755edc5c912) went to 0x1753…, not to the merchant's 0x4c6b… |
| CR-4 | #30 | Payment proof that does not exist (missing evidence) | NEEDS_EVIDENCE | 0x9b16…c1d5 is not a transaction on Ethereum |
| IC-1 | #31 | DeFi cover claim for the Cetus exploit, with the position verified | PAY | Cetus (Sui) was exploited on 22 May 2025, for about $223M |
| IC-2 | #31 | Exchange custody claim for a Kraken hack that never happened (an invalid claim) | DENY | No breach of Kraken's wallets in 2025 |
| IC-3 | #31 | Wallet theft claim where the "attacker" is the insured's own deposit address (a fraud indicator) | DENY | [tx 0x8cd236f5…](https://etherscan.io/tx/0x8cd236f50a88aca6625a019d51b34e7f2421b66f7266c88f1920cda6dcdf076d) went to 0x264b…, which the insured declared as their own |
| IC-4 | #31 | A real event, but no position evidence after two requests (missing evidence) | REFER | Same event as IC-1; the gap is in the claim |
| SO-1 | #33 | IDS alert: exploit attempt on Apache Camel 4.18.2 (a genuine incident) | GENUINE | [CVE-2026-78162](https://nvd.nist.gov/vuln/detail/CVE-2026-78162): 9.8; Camel 4.0.0 up to (not including) 4.18.5 is affected; published 19 Oct 2026 |
| SO-2 | #33 | Scanner pages on-call for a "CRITICAL" SSH CVE (a false alarm) | FALSE_ALARM | [CVE-2023-48795](https://nvd.nist.gov/vuln/detail/CVE-2023-48795) is 5.9 MEDIUM |
| SO-3 | #33 | EDR flags tasksche.exe at low confidence (a genuine incident) | GENUINE | SHA-256 ed01ebfb…41aa is WannaCry (CISA TA17-132A) |
| SO-4 | #33 | SBOM finding for the xz backdoor with no package version (an incomplete finding) | INCOMPLETE | [CVE-2024-3094](https://nvd.nist.gov/vuln/detail/CVE-2024-3094) is 10.0, but only xz 5.6.0 and 5.6.1 are affected |

## Results (run 3, 30 Nov 2026 23:32 UTC)

The records are in [`cases/runs/2026-11-30T23-32-17-349Z/`](runs/2026-11-30T23-32-17-349Z/),
signed by `0x956aECB0b0DEfC2f2631C26ec0FF7366Ebb53245`. The model is
`tencent/hy4` through OpenRouter, and Tencent served every call. Telegraph
answers are routed asks paid from Truvian's escrow, at $0.01 each.

| Case | Designed | Hunyuan alone | Hunyuan + Telegraph | Facts answered | Discrepancies (rules) | Cost alone / with | Time alone / with |
|---|---|---|---|---|---|---|---|
| CR-1 | OWED | NEEDS_EVIDENCE, wrong | **OWED, right** | 2/2 | 0 | $0.0010 / $0.0225 | 6.4 s / 35.0 s |
| CR-2 | OWED | NOT_OWED, wrong | **OWED, right** | 1/1 | 1 | $0.0006 / $0.0118 | 4.1 s / 36.4 s |
| CR-3 | NOT_OWED | NEEDS_EVIDENCE, wrong | **NOT_OWED, right** | 1/1 | 1 | $0.0008 / $0.0118 | 6.8 s / 31.0 s |
| CR-4 | NEEDS_EVIDENCE | right | right | 1/1 | 1 | $0.0008 / $0.0116 | 5.2 s / 66.7 s |
| IC-1 | PAY | REFER, wrong | REFER, wrong | 4/4 | 0 | $0.0006 / $0.0432 | 4.2 s / 133.7 s |
| IC-2 | DENY | right | right | 3/3 | 0 | $0.0005 / $0.0322 | 4.2 s / 106.0 s |
| IC-3 | DENY | REFER, wrong | **DENY, right** | 1/1 | 0 | $0.0007 / $0.0117 | 5.0 s / 32.0 s |
| IC-4 | REFER | right | right | 3/3 | 0 | $0.0005 / $0.0323 | 3.5 s / 117.7 s |
| SO-1 | GENUINE | INCOMPLETE, wrong | INCOMPLETE, wrong | 1/1 | 0 | $0.0006 / $0.0114 | 4.3 s / 64.7 s |
| SO-2 | FALSE_ALARM | INCOMPLETE, wrong | **FALSE_ALARM, right** | 3/4 | 2 | $0.0007 / $0.0332 | 4.3 s / 162.7 s |
| SO-3 | GENUINE | INCOMPLETE, wrong | INCOMPLETE, wrong | 2/2 | 0 | $0.0007 / $0.0221 | 5.5 s / 53.1 s |
| SO-4 | INCOMPLETE | right | right | 1/1 | 0 | $0.0007 / $0.0122 | 4.6 s / 45.0 s |
| **Total** | | **4/12** | **9/12** | 23/24 | 5 | $0.0082 / $0.2561 | avg 4.8 s / 73.7 s |

By type, alone against with Telegraph: customer 1/4 and 4/4, insurance 2/4 and
3/4, security 1/4 and 2/4. Telegraph turned five wrong resolutions right
(CR-1, CR-2, CR-3, IC-3, SO-2) and turned no right resolution wrong.

**Cost per resolved case** is the total spend divided by the cases resolved
right. Hunyuan alone: $0.0021. Hunyuan + Telegraph: **$0.0285** ($0.23 of
Telegraph and $0.026 of Hunyuan over 9 cases). With Telegraph, a case cost
$0.012 when one fact was enough and up to $0.043 when follow-ups were bought.
Hunyuan's tokens are priced at OpenRouter's list price for `tencent/hy4`:
$0.417 per million prompt tokens and $1.2505 per million completion tokens,
read 30 Nov 2026.

**Investigation time** is almost all Telegraph: each answer took 14 to 58 s,
and two asks ran at a time. Hunyuan alone answers in about 5 s, and was wrong
on 8 of 12 cases.

### The deciding facts, with receipts

Each signal resolves at `https://devnode.telegraphprotocol.com/engine/v1/signal/<hash>`.

| Case | Fact bought | Miner | Signal | Receipt |
|---|---|---|---|---|
| CR-1 | tx 0x9b16… confirmed, 0.01 ETH to 0x4c6b… | ChainWire (7377307) | [0xccc1a092…](https://devnode.telegraphprotocol.com/engine/v1/signal/0xccc1a092d47b9b642b5f4ff60c9dfb68e041605db9f64987505c872279a9446a) | 0x5e176faa…45ea |
| CR-1 | tx 0x96cf… confirmed, 0.01 ETH to 0x4c6b… (the duplicate) | ChainWire (7377307) | [0x13011eac…](https://devnode.telegraphprotocol.com/engine/v1/signal/0x13011eac19d0e59460875134bcbdad1c10be44e411624e8f31c296b02a123d6f) | 0x1113ed00…87a1 |
| CR-2 | tx 0xac4a… carries 1.21313774 ETH, not 0.121313774 | ChainWire (7377307) | [0x82bff10b…](https://devnode.telegraphprotocol.com/engine/v1/signal/0x82bff10b593ff9110cb76107512a3b5c3da71e0061b6a64278aa8e29c20132b8) | 0x5326cddb…998d |
| CR-3 | tx 0x17b1… went to 0x1753…, not to the merchant | ChainWire (7377307) | [0x9b358fb0…](https://devnode.telegraphprotocol.com/engine/v1/signal/0x9b358fb0d435f9c47c9de9782f049ed820914c2add42091b50370b83c6862853) | 0xd9d33be5…9838 |
| CR-4 | tx 0x9b16…c1d5 is not_found | ChainWire (7377307) | [0xbeb0e045…](https://devnode.telegraphprotocol.com/engine/v1/signal/0xbeb0e045ac08753ad4784118b08347bdb12a44c9459bb9cc8393b7ed8d077e43) | 0x10a4f31a…229f |
| IC-3 | tx 0x8cd2… went to 0x264b…, the insured's own address | ChainWire (7377307) | [0x370c35cc…](https://devnode.telegraphprotocol.com/engine/v1/signal/0x370c35ccab5fad8e8622c9d12f2a0f8c6a8833b993364402b814262ba1968bd5) | 0x340daaa0…a358 |
| SO-2 | CVE-2023-48795 is 5.9 MEDIUM | ChainSight (302) | [0xfba9ca23…](https://devnode.telegraphprotocol.com/engine/v1/signal/0xfba9ca23a80c5b821ec9d10d1e24e5e7ff9211e30d23d1f5ebad8aeea86a8460) | 0x9d751e83…6fe0 |
| SO-4 | CVE-2024-3094 is 10.0 CRITICAL | ChainSight (302) | [0xd73bb285…](https://devnode.telegraphprotocol.com/engine/v1/signal/0xd73bb2855d1e65b4cd59b1ea3ab5982e1ceb99c1a132769c40c466c850f737d4) | 0x6966f05b…715c |

The full receipt hashes, every other fact and every check are in the case records.

## Where Telegraph did not help, or a miner failed

- **IC-1 (wrong: PAY designed, REFER given).** The FACT_CHECK miner
  (TelegraphIntent, 83159274) answered `Unverified` every time it was asked
  about the Cetus exploit: 7 asks over the three runs. It also answered
  `Unverified` every time it was asked about the invented Kraken hack, so its
  verdicts never told a real event from an invented one. In a run 3 follow-up,
  the NEWS_SEARCH miner (Telegraph Sentinel, 501) did return the headline
  "Cetus Protocol hacked for more than $200 million - Elliptic, 22 May 2025".
  Hunyuan still referred the claim, because the fact-check did not confirm the
  event.
- **IC-2 (right, but not because of Telegraph).** Hunyuan alone denied it too.
  The fact-checks came back `Unverified` and the news search returned unrelated
  articles about crypto wallets. The denial rests on the policy's own rule that
  a loss with no confirmed breach is denied.
- **SO-1 (wrong: GENUINE designed, INCOMPLETE given).** Two different CVE miners
  answered for CVE-2026-78162. In runs 1 and 2, TxLens (9002) returned the full
  NVD description, which lists the affected versions. In run 3, ChainSight (302)
  returned a one-line description without them, so Hunyuan could not establish
  that Camel 4.18.2 is affected. TxLens gave the CVE a score of 10 and
  ChainSight 9.8; NVD says 9.8. Hunyuan alone did not know this October 2026
  CVE.
- **SO-3 (wrong: GENUINE designed, INCOMPLETE given).** For the WannaCry hash,
  the node routed both MALWARE_DETECTION and THREAT_INTELLIGENCE to the same
  miner, PREFLIGHT Infrastructure Signals (20260828). In every run it answered
  only `{"malicious": true}`, with none of the fields the intents define: no
  `threat_level` and no `match_count`. The runbook needs a rating or an engine
  count, so the finding stayed incomplete. The follow-up round could not reach
  another miner, because routing sent both intents to that one.
- **Failures.** In run 3, one NEWS_SEARCH follow-up hit our 90 s timeout
  (SO-2). In run 2, five asks failed: the node returned HTTP 504 gateway
  timeouts on two follow-ups and on the CR-4 lookup, and two more follow-ups
  hit our 90 s timeout.
- **Hunyuan alone varies between runs:** 5/12, 4/12 and 4/12, with different
  answers on CR-2, IC-1, IC-3, IC-4 and SO-2 from one run to the next. The
  prompts also changed between runs (see below), so part of this is the prompt.
- **The rules miss some discrepancies.** The count of 5 covers only what the
  planner wrote as a check. CR-1's ledger ("one payment") and IC-3's "attacker"
  address were never written as checks. Hunyuan named both in its own
  `discrepancies` list.

## Three runs, and what changed between them

All three runs are committed as they happened. The same cases were used both
to develop the prompts and to score them, so run 3 is not a held-out score.

| Run | Code | Alone | With Telegraph | Telegraph |
|---|---|---|---|---|
| [1](runs/2026-11-30T23-10-37-091Z/) | first version | 5/12 | 7/12 | 12/12 answered, $0.12 |
| [2](runs/2026-11-30T23-19-10-006Z/) | + follow-up round, checks on typed fields only, plan retry | 4/12 | 8/12 | 12/17 answered, $0.12 |
| [3](runs/2026-11-30T23-32-17-349Z/) | + a one-line meaning for each resolution; text in a bought answer counts as evidence | 4/12 | 9/12 | 23/24 answered, $0.23 |

Changes after run 1:

- In IC-3, Hunyuan gave a description where the intent name should be, so the
  case bought nothing. A plan with nothing that can be asked is now
  regenerated once, with the problems named.
- A check compared the CVE description as text and reported a false
  contradiction. Checks now compare only typed fields.
- The FACT_CHECK miner's `Unverified` was counted as a contradiction. It now
  counts as inconclusive, and a failed or inconclusive fact can be asked again
  another way, with at most two follow-up asks.

Changes after run 2:

- Hunyuan denied IC-4, which should have been referred, and ignored the
  affected versions in a bought CVE description. Each resolution now comes
  with a one-line meaning, and the model is told that text in a bought answer
  is evidence.

After run 3, a guard was added that discards any answer from a miner on
Truvian's do-not-ask list. No run was answered by such a miner, so the guard
changes no result.

## Spend for this product

- **Telegraph escrow (test USDC): $0.51.** Two probes cost $0.02, a one-case
  trial $0.02, and the three runs $0.12, $0.12 and $0.23.
- **OpenRouter: about $0.09** of Hunyuan over all runs.

## Limits

- The case documents are examples, and we set the designed answers. Twelve
  cases are a demonstration, not a benchmark.
- Telegraph can only decide facts its intents expose. `ONCHAIN_TX_LOOKUP`
  reports native ETH value only, so the billing cases use ETH payments, not
  token payments. No intent verifies a position on Sui, so the evidence missing
  from IC-4 could never be bought.
- A routed ask reaches one miner per intent. When that miner answers badly
  (SO-3) or inconclusively (IC-1), the follow-up goes back to the same miner.
  The next step is to pin a second miner per intent (`askPinnedIntent`).
- The investigation time is dominated by Telegraph, at about a minute per
  case. That is too slow for a live chat agent, and fine for a back-office
  queue.
- The model writes the resolution. The rules only check assertions and name
  discrepancies; they do not decide.
