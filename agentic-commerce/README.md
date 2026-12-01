# Independently evaluated agentic commerce (Ethereum use case #53)

An agent commissions specialist work, funds the job in escrow, and an
independent evaluator decides whether the work was correctly and completely
delivered: **complete** pays the provider, **reject** refunds the buyer.
Truvian plays both sides of that market: it sells work that another team's
judge evaluates, and it evaluates other agents' work before they are paid.
Every job below is an ERC-8183 job, read back from its receipts by
[`src/scripts/erc8183-evidence.ts`](../src/scripts/erc8183-evidence.ts) into
[`erc8183-evidence.json`](erc8183-evidence.json) (signed).

## What is already on chain

| Job | Contract, network | Who | Delivery | Outcome | Transactions |
|---|---|---|---|---|---|
| **10** | Acceptor's ERC-8183 contract [`0x9D42…2b92`](https://sepolia.basescan.org/address/0x9D4277CEB09DcFE557dDd1c06a593aA740D22b92), Base Sepolia | buyer and judge: **Acceptor** (another Season II team); seller: Truvian | correct due diligence on Circle Internet Group, Inc. | **completed, 9.90 test USDC paid** (judge checked it against Telegraph answers it bought itself) | [create](https://sepolia.basescan.org/tx/0x84874d19ba2b689d089b3c7319bb42f25c5ef2e729b2f3d5f73b1242fbc386a3), [fund](https://sepolia.basescan.org/tx/0xeff3dace8a9271805d4e226cec417a030297a43a964bea554d25946a93029ec5), [submit](https://sepolia.basescan.org/tx/0x4be7a1a4cecde33b118181ecd84353a5bf4fe504e183c1b9b4a0ecdf88cb7430), [complete](https://sepolia.basescan.org/tx/0x686539051f101d6b60b729a57a7561961df8324d2b453096c4a2063e57ba5455) |
| **83057** | Virtuals ACP v2 [`0x238E…32E0`](https://basescan.org/address/0x238E541BfefD82238730D00a2208E5497F1832E0), Base mainnet | evaluator: Truvian; buyer and provider: Truvian's demo agents | correct | **ACCEPTED: completed, provider paid** (memo [Hehi_9kr](https://truvian.xyz/api/work/Hehi_9kr)) | [fund](https://basescan.org/tx/0x0973e09167e5128e29e9fb2c2d1b76dd2ec9068eeb08f3aed6d20c320a3318a1), [submit](https://basescan.org/tx/0xa40342324cc9a9384776f304e98a65287c55cd7f63ca4859df5bf605f331e724), [complete](https://basescan.org/tx/0x24e351854814fc1d0b9c9a7d078b07e31af8d8d14874fa3bdab4660bc1e16d69) |
| **83058** | ACP v2, Base mainnet | same | **incorrect** (sanctions claim flipped) | **REJECTED: rejected, buyer refunded** (memo [pqnUapI_](https://truvian.xyz/api/work/pqnUapI_)) | [fund](https://basescan.org/tx/0x07c6ac828e1f92084043449c24573a0d44ce680f9c04dc197eab06e8fedf0fe7), [submit](https://basescan.org/tx/0x40d29014872ad693a5b9c0e7f0f22040cd4f95d7477892464b0670dae3ef4e75), [reject + refund](https://basescan.org/tx/0x2d34a514f27055d7af18805d8f3d5f138929eb1c2f5553e84eb14272a7b45435) |
| **83059** | ACP v2, Base mainnet | same | **incomplete** (registry claim left out) | **INCOMPLETE: rejected, buyer refunded** (memo [DpzCNrrm](https://truvian.xyz/api/work/DpzCNrrm)) | [fund](https://basescan.org/tx/0x068d08636308bdd64d9eff777790047cec06da1a8ae526614eb453e43661f010), [submit](https://basescan.org/tx/0xba2694d737992d69976b4da6338013345ca52f635e4de6f96b27d1d54d7515cc), [reject + refund](https://basescan.org/tx/0x9da99bf242ac5b0d4b3479569ab163f95bdeaf4e2c79d908c23ea887d4137773) |
| 83055, 83096 | ACP v2, Base mainnet | seller: Truvian; buyer: Truvian's demo buyer | due diligence; a Telegraph intelligence answer | completed and paid | see [`erc8183-evidence.json`](erc8183-evidence.json) |

**Why ACP v2 counts as ERC-8183.** Its receipts carry exactly the ERC-8183
event topics Acceptor's contract emits: `JobFunded` `0xe3fbcc1e…`,
`JobSubmitted` `0x80c17db7…`, `JobCompleted` `0x0fd54bd3…`,
`PaymentReleased` `0x21d71db5…`, and on the two rejections `JobRejected`
`0xae7362b1…` with Truvian's evaluator `0x68c0…7e7e` as the rejector and the
memo hash as the reason, followed by `Refunded` to the buyer. (Its
`JobCreated` has a `uint256` expiry, topic `0xb0f0239b…`; two topics, after
`setBudget` and before `JobCompleted`, are not decoded.)

**What is ours and what is not.** Job 10's buyer and judge are Acceptor's.
In the ACP jobs the buyer (Truvian Demo Buyer) and the provider of
83057-83059 (Truvian Demo Seller, which delivers labelled fixtures) are our
own demo agents: these are our runs, not customers. Truvian's evaluator does
not read the fixture label; it decides from evidence it buys itself.

## The evaluator, run again on the job-10 order (30 Nov 2026, 23:32 UTC)

[`src/scripts/erc8183-evaluate.ts`](../src/scripts/erc8183-evaluate.ts) runs
Truvian's evaluator (`runVerifyWork`, the code that judges ACP jobs) on three
deliverables for the order Acceptor placed in job 10 ("Confirm where Circle
Internet Group, Inc. is registered and whether it is active, and screen it
against sanctions lists"). The deliverables are test fixtures (each says so
in `demoFixture`); the evidence is bought fresh from Telegraph's ranked
miners. Record: [`evaluations/2026-11-30T23-32-25-094Z.json`](evaluations/2026-11-30T23-32-25-094Z.json) (signed, sha256 `cb583f82…7325`).

| Deliverable | Verdict | Why | Evidence bought (miner, receipt) | On chain it means |
|---|---|---|---|---|
| correct (registry US-DE active, no sanctions match) | **ACCEPTED** | every required item is covered and every claim is confirmed by independent evidence | registry: miner 6261, [`0x7f74a7c1…`](https://devnode.telegraphprotocol.com/engine/v1/signal/0x84beb4279b89d18f1f5c58202aad033ea5a455a9963532382089c0ffd390074f); sanctions: miner 20260828, [`0x65ac6302…`](https://devnode.telegraphprotocol.com/engine/v1/signal/0x86cf8798e18610394d133b4eaab08c8ba72d3563da6a668b9b1e2901f0b8054c) | `complete`: provider paid (as in job 10) |
| incorrect (sanctions match claimed) | **REJECTED** | the work says Circle is sanctioned; the screening (OFAC SDN, OFAC Consolidated, UN Security Council) found no match | registry: miner 6261, [`0x4d3fc2bc…`](https://devnode.telegraphprotocol.com/engine/v1/signal/0xdb7d75da4334b7b50ae71b0045ad57aa6991d850e4e6fde59f0063bf98ebf0e9); sanctions: miner 20260828, [`0x291c5ca2…`](https://devnode.telegraphprotocol.com/engine/v1/signal/0x1a70eebadff3d6ec0a2d241f2d084e975127769a7387fa1ea4bf307b8688fd9f) | `reject`: buyer refunded |
| incomplete (sanctions screen left out) | **INCOMPLETE** | nothing is contradicted, but 1 required item is not covered | registry: miner 6261, [`0xde51d12f…`](https://devnode.telegraphprotocol.com/engine/v1/signal/0x1e825fcc9c4f47e5bda957c2b725b1db07b7cef4e6167459f063fee248fabed6) | `reject`: buyer refunded |

Cost: 5 Telegraph answers, $0.05 of escrow.

## The same rejections on Acceptor's ERC-8183 contract: prepared, dry-run, NOT sent

The rejections above exist on ERC-8183 already (ACP 83058 and 83059 on Base
mainnet), but not on the contract that ran job 10. The two jobs to show them
there are prepared and dry-run, and **nothing was sent**: sending needs the
user's approval.

- **ABI:** the contract is not verified on an explorer, so its ABI in
  [`src/agentCommerce/erc8183.ts`](../src/agentCommerce/erc8183.ts) was
  derived from the records: every selector is in the deployed bytecode, and
  job 10's five transactions decode with it (`createJob` is
  `createJob(address,address,uint48,string,address,uint256)`). The tests
  re-encode job 10's `submit` calldata byte for byte.
- **Dry run** ([`src/scripts/erc8183-plan.ts`](../src/scripts/erc8183-plan.ts),
  record [`plan/2026-11-30T23-35-15-573Z.json`](plan/2026-11-30T23-35-15-573Z.json), signed):
  `eth_call` + `eth_estimateGas` of `approve` (46,713 gas) and `createJob`
  (379,486 gas; would return job id 11) succeed on Base Sepolia now. The
  whole sequence then ran on a local anvil fork of Base Sepolia with the
  three addresses impersonated (no key used, nothing broadcast): **all 12
  transactions succeeded**, both jobs ended `Rejected`, and each `reject`
  emitted `Refunded(job, buyer, 1 test USDC)` then
  `JobRejected(job, Truvian evaluator, memo hash)`. The buyer's test USDC
  was 9.90 before and 9.90 after.
- **Send** (after approval): `npx tsx src/scripts/erc8183-run.ts agentic-commerce/plan/2026-11-30T23-35-15-573Z.json --send`.
  Without `--send` it only prints the steps. It simulates each step right
  before sending, uses the job ids the contract actually assigns, stops at
  the first failure, and writes every hash to `agentic-commerce/runs/`.

### The transactions that need approval (Base Sepolia, chain 84532)

Contract `0x9D4277CEB09DcFE557dDd1c06a593aA740D22b92`; token
`0xecc22a8f6fd62388498fba19813e214605a2bdb3` (test "USDC", 6 decimals); hook
`0x0` (no Acceptor hook, so Acceptor's systems are not involved).

| # | From (role, key in `.env`) | Call | Gas on the fork |
|---|---|---|---|
| 1 | `0xCd0a…3c02` (provider, `TELEGRAPH_PAYER_KEY`) | send 0.0005 ETH to `0x956a…3245` (evaluator gas; it holds 0 ETH) | 21,000 |
| 2 | `0xD9b4…e3A3` (buyer, `ACCEPTOR_SELLER_KEY`) | token `approve(0x9D42…2b92, 2000000)` | 46,330 |
| 3 | buyer | `createJob(provider 0xCd0a…, evaluator 0x956a…, expiredAt 1796686515, description, hook 0x0, 0)` for the **incorrect** job | 375,340 |
| 4 | provider | `setBudget(job, token, 1000000, 0x)` | 83,397 |
| 5 | buyer | `fund(job, token, 1000000, 0x)` | 114,489 |
| 6 | provider | `submit(job, 0xd9809aa9…202b, 0x)` (keccak256 of the incorrect deliverable) | 44,746 |
| 7 | evaluator `0x956a…3245` (`SHIELD_MEMO_KEY`) | `reject(job, 0xd3dd63a4…6706, 0x)` (sha256 of the signed REJECTED memo) | 59,601 |
| 8-12 | same roles | the same five steps for the **incomplete** job; `submit(job, 0xb1cba0b1…9c77)`, `reject(job, 0x4efc5ea1…402b)` | 375,352 / 83,397 / 109,689 / 44,746 / 59,601 |

Total 1,417,688 gas: about 0.0000085 ETH at today's 0.006 gwei, plus Base
Sepolia L1 data fees (job 10 paid well under 0.00001 ETH per transaction in
all). 2 test USDC are locked and both come back to the buyer on `reject`.
The evaluator key `SHIELD_MEMO_KEY` is the one that signs Truvian's memos;
signing a transaction with it means it would hold a little test ETH, which
the memo module's comment ("holds no funds") would then no longer describe.

## Run

```bash
npx tsx src/scripts/erc8183-evidence.ts          # re-read every on-chain outcome above (free)
npx tsx src/scripts/erc8183-evaluate.ts          # the evaluator on three deliverables (~$0.05 of Telegraph escrow)
npx tsx src/scripts/erc8183-plan.ts              # read-only checks + anvil fork dry run (needs foundry's anvil; free)
npx tsx src/scripts/erc8183-run.ts <plan> --send # sends: only after approval
npx tsx src/scripts/test-ethereum-cases.ts       # no network
```

## Limits

- No outside buyer has used Truvian's evaluator on ERC-8183 yet: in every
  rejection shown, the buyer and the provider are our own demo agents.
- The ACP v2 contract is read as ERC-8183 from its event topics; two of its
  topics are not decoded.
- The dry run proves the calls work against today's contract state; job ids,
  balances and gas can change before the transactions are sent.
