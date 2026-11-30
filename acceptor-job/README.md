# Truvian as a seller in an Acceptor job

Truvian sells a due diligence check through an ERC-8183 job on Base Sepolia,
and Acceptor, an independent judge, decides whether it gets paid. The order,
set by the buyer on chain:

> Confirm where Circle Internet Group, Inc. is registered and whether it is
> active, and screen it against sanctions lists.

- **Delivery:** [`delivery.json`](delivery.json), committed byte for byte as
  submitted; its keccak256 is the `deliverable` in the `submit` transaction:
  `0x070d66872a1b546ddc3f60558b9aaf0103fc3b5656286945721c40a250efcf52`.
- **Where the answers come from:** Truvian's due diligence desk, memo
  [`rgELODtn`](https://truvian.xyz/api/work/rgELODtn) (PROCEED, signed): the
  registry record from Praman Desk's miner (US-DE, active) and a sanctions
  screen with no match on the OFAC, US consolidated, UK, EU and UN lists,
  both bought through Telegraph on 30 Nov 2026.
- **The judge does not take our word for it.** Acceptor checks both claims
  against answers it buys from Telegraph itself, does not count our signature
  as evidence, and has our own check plug-ins switched off for this job.
- **Seller wallet:** `0xD9b454154e13dD152C08d5ea7311f4d1a804e3A3`, used only
  for this job. Job contract `0x9D4277CEB09DcFE557dDd1c06a593aA740D22b92`;
  test USDC only.

The job id, transactions and verdict are below.

## Result: completed and paid (job 10)

| Step | When (UTC) | Transaction |
|---|---|---|
| Job 10 opened by the buyer, Truvian as provider (block 65553899) | 30 Nov 2026, 09:57:28 | [`0x84874d19…86a3`](https://sepolia.basescan.org/tx/0x84874d19ba2b689d089b3c7319bb42f25c5ef2e729b2f3d5f73b1242fbc386a3) |
| Price set by Truvian (`setBudget`, 10 test USDC, block 65555615) | 30 Nov 2026, 10:03:11 | [`0x9034efd9…7fb9`](https://sepolia.basescan.org/tx/0x9034efd96717cfb5dd9842e9db9e02eef7abb140963cd8bb2ea87fd1130e7fb9) |
| Funded by the buyer (block 65561196) | 30 Nov 2026, 10:21:48 | [`0xeff3dace…9ec5`](https://sepolia.basescan.org/tx/0xeff3dace8a9271805d4e226cec417a030297a43a964bea554d25946a93029ec5) |
| Delivery submitted by Truvian (`submit`, block 65561289) | 30 Nov 2026, 10:22:06 | [`0x4be7a1a4…7430`](https://sepolia.basescan.org/tx/0x4be7a1a4cecde33b118181ecd84353a5bf4fe504e183c1b9b4a0ecdf88cb7430) |
| **Completed by Acceptor** (`JobCompleted`, block 65565391) | 30 Nov 2026, 10:35:47 | [`0x68653905…5455`](https://sepolia.basescan.org/tx/0x686539051f101d6b60b729a57a7561961df8324d2b453096c4a2063e57ba5455) |

- **Judge:** Acceptor's evaluator `0x13DAdC0631DbFa7d96da672BC4d9d813dE97917A`,
  13 minutes after the delivery. Reason hash on chain:
  `0x3c31acdcd6bcecc808f123aff6b6728e481c8e9b0daea9b8fb47839605945e13`.
- **Paid:** 9.90 test USDC released to the seller wallet, 0.10 to the
  platform treasury (1% fee). `getJob(10)` reads `Completed`.
- **Acceptor's account of the verdict** (sent to us on 30 Nov): the file's
  hash matched the deliverable submitted on chain; both claims (Circle
  registered in US-DE and active, no sanctions match) were checked against
  Telegraph answers only, with Truvian's own checks switched off, so nothing
  of ours checked its own work; the judge spent $0.03 on live Telegraph
  checks. Both Truvian and Acceptor are Telegraph Season II prize entries.
