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

The job id, transactions and verdict are added below once they exist,
whatever the verdict is.
