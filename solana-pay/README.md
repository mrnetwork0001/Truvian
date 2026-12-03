# Truvian on Solana: agents pay per answer for Telegraph intelligence

Any agent with a Solana wallet can buy a Telegraph answer from Truvian and pay for it per call, in a dollar token on **Solana devnet**, over the **x402** protocol. It gets back the answer, the Telegraph escrow receipt and signal for it, and the Solana transaction signature that paid for it, read back from the chain before the answer is returned.

Two things are sold:

| Route | Price | What the agent gets |
|---|---|---|
| `POST /solana/v1/ask` `{intent, params, question?, miner?}` | $0.02 | One answer to any Telegraph V2 intent, from its top-ranked miner, or from the miner node you pin with `miner` |
| `POST /solana/v1/pretrade` `{pool, mint, tradeUsd, symbol?}` | $0.05 | **GO / REVIEW / BLOCK** before a swap on a Solana mainnet pool: the pool's depth from **Steady's** miner (registration 6203; cited as node 7420317 until the node retired YAML ids on 2 Dec) turned into a price-impact estimate, the token's supply from **Truvian's** miner (registration 6194; node 8453 until 2 Dec) checked against the mint, and what the issuer can still do to the tokens, read from the mint itself |

Free: `GET /solana/v1` (catalog), `GET /solana/v1/ledger` (the public books), `GET /solana/v1/allowance/<payer>` (a wallet's spend cap).

Code: [`src/solana-pay/`](../src/solana-pay/). Tests: [`src/scripts/test-solana-pay.ts`](../src/scripts/test-solana-pay.ts) (30 checks, no network). Proof of the live runs: [`runs/`](runs/).

## How a sale works

```
agent  -> POST /solana/v1/ask                     (no payment)
Truvian-> 402 + PAYMENT-REQUIRED                  amount, token mint, payTo, network, extra.feePayer
agent  -> signs a USDC/tUSD TransferChecked to the treasury; the facilitator is the fee payer,
          its signature left empty (x402 "exact" scheme for Solana)
agent  -> POST /solana/v1/ask + PAYMENT-SIGNATURE
Truvian-> reads the transaction itself: who pays, which mint, which account, how much, signed?
          checks the payer's 24-hour cap and that this payment was never presented before
Truvian-> facilitator /verify
Truvian-> buys the answer from Telegraph (deadline 40 s)
Truvian-> facilitator /settle                     the facilitator co-signs and sends it; it pays the SOL fee
Truvian-> getTransaction at confirmed             the treasury's token account gained exactly the price
Truvian-> 200 + PAYMENT-RESPONSE                  answer + Telegraph receipt + Solana signature + slot
```

The rules every paid route keeps:

- **Settlement only after an answer.** No answer, an answer after the deadline, or a buyer who hung up: nothing is settled and the response says `"charged": false`. The same signed payment may then be sent again.
- **Held answers.** An answer Truvian bought but could not sell (deadline passed, settlement failed, buyer gone) is held 10 minutes; the same request with a new payment gets it without a second Telegraph ask. A Solana payment lives only until its blockhash expires (about 60 to 90 s), so this is what keeps a slow answer from being lost.
- **Spend cap per caller.** Each payer wallet may spend at most $1.00 in any 24 hours (what it settled plus what it has in flight). Past it the gateway answers `429 SPEND_CAP_REACHED` before the facilitator or Telegraph is asked. The buyer client adds its own caps (per call, per session budget, payee pinning) before it signs anything.
- **One payment, one answer.** A signed payment presented a second time is refused (`409 PAYMENT_ALREADY_USED`), and a settlement signature already in the books cannot pay for another answer (the duplicate-settlement attack the x402 SVM spec warns about).
- **The chain has the last word.** If the facilitator reports success but the transaction read back from Solana did not pay the treasury exactly the price, no answer is returned.
- **The do-not-ask list holds.** Intents and miners Truvian never asks are refused before any payment (`src/shield/telegraph.ts`, `blockedAsk`).

## Buying

### With the client (an agent in a few lines)

```ts
import { createTelegraphSolanaClient } from './src/solana-pay/client.js';

const tg = createTelegraphSolanaClient({
  keypair,                       // a @solana/web3.js Keypair holding devnet USDC or tUSD
  client: 'my-agent',            // shows in the gateway's books
  maxUsdPerCall: 0.10,           // never sign a payment above this
  maxUsdTotal: 1.00,             // this client's whole budget
  payTo: '5NYYHHEMmMZ6a5oskwckEi7gdz9WQ923Ae7PznDNCuQX', // optional: pay only Truvian's treasury
});

const price = await tg.ask('CRYPTO_PRICE_USD', { symbol: 'SOL' });
price.answer.price_usd;           // from Telegraph's ranked miner
price.telegraph.receipt.hash;     // the escrow receipt for it
price.payment.signature;          // the Solana devnet transaction that paid for it

const check = await tg.pretrade({ pool: 'Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE', mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', tradeUsd: 1800, symbol: 'USDC' });
check.report.decision;            // GO | REVIEW | BLOCK, with findings
```

The 402 handshake is the official `@x402/fetch` wrapper (x402 version 2). The Solana `exact` scheme is [`svm.ts`](../src/solana-pay/svm.ts): the same wire format as Coinbase's `@x402/svm`, built on the `@solana/web3.js` Truvian already ships. The client picks a token the wallet actually holds enough of, and the agent needs no SOL: the facilitator pays the fee.

### The example agent

[`src/solana-pay/agent.ts`](../src/solana-pay/agent.ts) is a treasury bot that wants to swap SOL into USDC on the Orca SOL/USDC Whirlpool. It buys the SOL price to size the trade, buys a pre-trade check for that size, and acts on the decision (GO: it would swap; REVIEW: it asks a person; BLOCK: it stops). It never sends a mainnet swap; it prints the plan.

```
DOTENV_CONFIG_PATH=.env npx tsx src/solana-pay/agent.ts 25 --gateway https://truvian.xyz --record
```

### By hand

```
curl -i -X POST https://truvian.xyz/solana/v1/ask -H 'content-type: application/json' \
  -d '{"intent":"CRYPTO_PRICE_USD","params":{"symbol":"SOL"}}'
# 402; base64-decode PAYMENT-REQUIRED, build and sign the transfer, resend with PAYMENT-SIGNATURE
```

[`live-checks.ts`](../src/solana-pay/live-checks.ts) does it step by step.

## The pre-trade check

An agent about to swap `tradeUsd` into `mint` through `pool` gets three readings in parallel:

1. **Pool depth**: `LIQUIDITY_DEPTH_VERIFY_GENERAL`, pinned to Steady's miner (registration 6203; cited as node 7420317 until the node retired YAML ids on 2 Dec), which reads Orca Whirlpool, Raydium AMM v4/CLMM/CPMM and Meteora DLMM pools on Solana. Turned into an estimated price impact: the trade against half the pool's USD liquidity (constant product). GO up to 1%, REVIEW to 3%, BLOCK above. A concentrated-liquidity pool can be deeper or shallower at the current price; the report says it is an estimate.
2. **Supply**: `TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL`, pinned to Truvian's miner (registration 6194; node 8453 until 2 Dec), compared with the mint read below (tolerance 0.1%).
3. **Issuer powers**: the mint account read from two Solana mainnet RPC providers at finalized, which must agree: freeze and mint authorities and Token-2022 extensions (permanent delegate, transfer hook, transfer fee, pause, default-frozen accounts, non-transferable). A live freeze authority on a token that is not a regulated stablecoin is a REVIEW: the issuer can freeze what the agent buys.

The buyer is charged only if at least one of the two miners answered.

## The books

`GET /solana/v1/ledger` lists every sale: product, the intent or pool, the paying wallet, the token, the price, each Telegraph answer's cost, escrow receipt and signal, the margin, and the Solana signature with the slot it was read back at. A snapshot of the books after the runs below: [`runs/ledger-2026-12-01.json`](runs/ledger-2026-12-01.json).

## Live runs, 1 Dec 2026

All on Solana devnet, paid from Truvian's devnet wallet `A4X5JKBCLobAY5MeDXkwiRV5Hr7Uu4vUhzHQczwXMBnz` to the gateway's treasury `5NYYHHEMmMZ6a5oskwckEi7gdz9WQ923Ae7PznDNCuQX`, in tUSD, through the x402.org facilitator (fee payer `CKPKJWNdJEqa81x7CkZ14BVPiY6y16Sxs7owznqtWYp5`). The gateway ran locally ([`serve.ts`](../src/solana-pay/serve.ts), the same `mountSolanaPay` the Shield server uses) and bought real Telegraph answers from Truvian's escrow.

| Sale | Paid | Solana devnet transaction | Slot | Telegraph answers (escrow receipt) |
|---|---|---|---|---|
| Agent run 1: SOL price | $0.02 | [`3R5uQDtU…pecrQyDo`](https://explorer.solana.com/tx/3R5uQDtUHSnx3iAp4fuMTXKukA5TBBWXoeNhxX4tzbfhoyTnMiAc3whoXmgMW55XE9NkfLiHgKhti2PYpecrQyDo?cluster=devnet) | 528390407 | `CRYPTO_PRICE_USD` $72.99, miner 190209 ([`0x951c8dac…a5bb6ef2`](https://devnode.telegraphprotocol.com/engine/v1/signal/0x1d41d9a571454dfecdacfa2df6f5d473ab8c95547304e46ff97b54659c33d1b6)) |
| Agent run 1: pre-trade, 25 SOL ($1,824.75) into USDC on Orca, **GO** (impact 0.02%) | $0.05 | [`5UNPxCdH…NCrBByhC`](https://explorer.solana.com/tx/5UNPxCdH5Tf7brCdWy4b74TPcdeYeDwATNMcSUDrq7nKST5tNvhSsUaNXdXWksbQiZq1rgrVSCg5MxuXNCrBByhC?cluster=devnet) | 528390506 | Steady 7420317: liquidity $18,270,686.05 ([`0xe5f1ab0f…b2675a87`](https://devnode.telegraphprotocol.com/engine/v1/signal/0xc5f24f6c18bb9beb3be58b570b8b8341b46e87dde196e2b0a64940a0cb3ac4ce)); Truvian 8453: USDC supply 8,312,512,773.417, 0.000003% from the mint ([`0x20751e34…463dc28b`](https://devnode.telegraphprotocol.com/engine/v1/signal/0x70d2df2cb7ffd4ddcf4967d0693ba78e47bacca24c302d1de856bf19e10f5627)) |
| Live check: Base gas price | $0.02 | [`5pqAaPnp…2vUu1dma`](https://explorer.solana.com/tx/5pqAaPnpS8x3FmgQ9bHzE4iTkXT5gmuK4bfUZsPvmGmS5M8XjfVcdBRxVsV9s3F2Ed7oXS6MSdnUW27X2vUu1dma?cluster=devnet) | 528390770 | `GAS_PRICE_GENERAL` 0.006 gwei, miner 20260828 ([`0x4cefc0e0…b0b2dd57`](https://devnode.telegraphprotocol.com/engine/v1/signal/0x4e5ef3ff61678586c887633817fac466653308964c131855aba2a06767537239)) |
| Agent run 2: SOL price | $0.02 | [`nuyTBooh…ijYHjBfR`](https://explorer.solana.com/tx/nuyTBoohRo1L3CbEWXGqcN3KN91mb7cYP7iDzdYDPpbaujKZNWBSd4PwnhCSsQjzGdyf5CHTwVzawNoijYHjBfR?cluster=devnet) | 528390874 | `CRYPTO_PRICE_USD` $72.94, miner 190209 ([`0xb65482e7…03b9966a`](https://devnode.telegraphprotocol.com/engine/v1/signal/0x3f7f1a969fc95686a644c9e95ccabba52aae864517a7f24ccf2290bf1749a311)) |
| Agent run 2: pre-trade, 50,000 SOL ($3,647,000), **BLOCK** (impact 28.53%) | $0.05 | [`5QsW7kdc…pftoVP4Z`](https://explorer.solana.com/tx/5QsW7kdciB5mKzhvG6PC2TyyMeBQ4M4VnT4PpBfai8kSqUbe23nQ2vZ9TJ57ehFJiwpgNby22y5urzgdpftoVP4Z?cluster=devnet) | 528390914 | Steady 7420317: liquidity $18,269,945.73 ([`0x77f8aa6f…404ce59a`](https://devnode.telegraphprotocol.com/engine/v1/signal/0x9cd8d753092c019c07735b486998eb2a433ddc6f6ec68028ce57667d0069826a)); Truvian 8453: USDC supply, agrees ([`0xd61f8947…18c4377e`](https://devnode.telegraphprotocol.com/engine/v1/signal/0xc269fbaf2ae42699af7bafe8ffcc0dd75917567186fe772d83c1d8197db80159)) |

Totals: 5 sales, $0.16 received in tUSD, $0.07 of Telegraph answers bought, $0.09 margin. Each payment was read back at confirmed commitment: the treasury's token account gained exactly the price, and the fee payer was the facilitator's key, not the agent's. Full runs: [`runs/agent-2026-12-01T18-08-41-886Z.json`](runs/agent-2026-12-01T18-08-41-886Z.json) (GO) and [`runs/agent-2026-12-01T18-10-46-982Z.json`](runs/agent-2026-12-01T18-10-46-982Z.json) (BLOCK).

Refusals checked live the same day, with real signed devnet payments:

- The settled gas-price payment sent again: **409 PAYMENT_ALREADY_USED**, nothing settled.
- A freshly signed payment one unit short (19,999 for 20,000): **402**, "it moves 19999 units, not 20000", refused before the facilitator.
- The gateway restarted with a $0.17 cap after the wallet had spent $0.16: a valid signed payment for $0.02 got **429 SPEND_CAP_REACHED** ("$0.01 of its $0.17 24-hour cap left"); neither the facilitator nor Telegraph was asked.

Setup and facilitator checks (devnet):

| What | Transaction |
|---|---|
| Treasury's USDC (Circle devnet) token account opened, paid by the devnet wallet | [`26i49iz7…KWJSe1bW`](https://explorer.solana.com/tx/26i49iz7dQy6y5uSDswkhvT1pN6FxQG8ShojeNSTD9ZZEHaLnne3rWNdfw26DwUdnPkRUs3bqcWENZu7KWJSe1bW?cluster=devnet) |
| Treasury's tUSD token account opened | [`673nc8fV…M1g1cSS2`](https://explorer.solana.com/tx/673nc8fVHSQN6mRytUYxxsbDaEgBdFEiQtSv2bFpHa5eRKCz69wHu88ztUSSpE7dLAx4i8hXDjzcqfDVM1g1cSS2?cluster=devnet) |
| 0.001 tUSD settled through PayAI's facilitator | [`4XjTf9rv…dqfjKWSY`](https://explorer.solana.com/tx/4XjTf9rvofrMEjtnBreHL4zXTUvozkuzSNopsacZsJzvwHWyxsiSPi4tJYXucjkxigpt9hRFRVLFcYjodqfjKWSY?cluster=devnet) |
| 0.001 tUSD settled through the x402.org facilitator | [`2XsP688b…xcm6qbWb`](https://explorer.solana.com/tx/2XsP688b8qDugMkTpwDt1CbpJnJiayUg4rqzvnaaBRRZt8bYXqF72LzVdGmTTQeJp4BRkE1cwAgkx9XAxcm6qbWb?cluster=devnet) |

## Live gateway, 2 Dec 2026

The same agent against the live gateway at `https://truvian.xyz/solana/v1`, paying in tUSD from `A4X5JKBCLobAY5MeDXkwiRV5Hr7Uu4vUhzHQczwXMBnz`. These three are on the live books at [`/solana/v1/ledger`](https://truvian.xyz/solana/v1/ledger); the five above ran on a local gateway and are not.

| Sale | Paid | Solana devnet transaction | Slot | Telegraph answers (signal) |
|---|---|---|---|---|
| 08:17 UTC, Telegraph answer: a crypto price | $0.02 | [`o3BaHzfq…UQzVTHPS`](https://explorer.solana.com/tx/o3BaHzfqgoCwaabv6YGn7pLCXbDxGmrqmHGAb5Y3cfAiuctvEWBQxUEj1z17fdib7Rhz6bZyHqY8KTeUQzVTHPS?cluster=devnet) | 528602043 | `CRYPTO_PRICE_USD` by miner 2864 ([`0x4a644241…`](https://devnode.telegraphprotocol.com/engine/v1/signal/0x4a644241307b5a97b6aa2b09a5943c1bd164052f0b077ce24382fb6b56e8e9a2)) |
| 08:23 UTC, Telegraph answer: a crypto price | $0.02 | [`5VVeJq8p…JsL5z9Dk`](https://explorer.solana.com/tx/5VVeJq8pA3zw1d5FCmJ7EvyxAHypXEnJTM6frhX24jZVKkzL1gRqyoG1KbLr52khDozHJLK7yYNoLxBuJsL5z9Dk?cluster=devnet) | 528603549 | `CRYPTO_PRICE_USD` by miner 2864 ([`0xb1399e6b…`](https://devnode.telegraphprotocol.com/engine/v1/signal/0xb1399e6be7b88c1cc2aff180e81547f00458f3371dd3d8cb0045c292d7bebeb2)) |
| 08:24 UTC, Pre-trade check on pool `Czfq3xZZ…u44zE` | $0.05 | [`5SK8K7H7…1TEPAZ1V`](https://explorer.solana.com/tx/5SK8K7H79puRTu8VhN8NYZJAFdcTqe1jJR7gTW31xYaF64g8g24ZFnP58MxKbVz8p3fqS3ZF3F5RqqqM1TEPAZ1V?cluster=devnet) | 528603622 | `LIQUIDITY_DEPTH_VERIFY_GENERAL` by miner 6203 ([`0x1aae70a9…`](https://devnode.telegraphprotocol.com/engine/v1/signal/0x1aae70a95372f9e88ff891fc115a9cc051a797e0a23bc17e6d82e4d09712b897)), `TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL` by miner 6194 ([`0x3fc91d8f…`](https://devnode.telegraphprotocol.com/engine/v1/signal/0x3fc91d8fabeb564fc75373d5fb5ea68917b6f92ce7000ec423df1bd550c04059)) |

Totals: 3 sales, $0.09 received in tUSD, $0.04 of Telegraph answers bought, $0.05 margin. With the five local sales, the gateway has sold 8 times, every sale to Truvian's own agents.

## x402 on Solana: what was checked

- **Spec**: the `exact` scheme for SVM, [coinbase/x402 `specs/schemes/exact/scheme_exact_svm.md`](https://github.com/coinbase/x402/blob/main/specs/schemes/exact/scheme_exact_svm.md) (read 1 Dec 2026): the client signs a versioned transaction of compute-unit limit, compute-unit price, one `TransferChecked` to the payee's associated token account, and a memo; the facilitator is the fee payer, verifies, co-signs and sends it. It warns that a signed payment expires with its blockhash and that a facilitator may report success twice for one transaction; the gateway handles both (deadline and held answers; one use per payment).
- **Facilitators**, from their `GET /supported` on 1 Dec 2026, then one real verify and settle each:
  - `https://x402.org/facilitator`: x402 v2 `exact` on `solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1` (devnet), fee payer `CKPKJWNdJEqa81x7CkZ14BVPiY6y16Sxs7owznqtWYp5`. **The gateway's default.**
  - `https://facilitator.payai.network` (PayAI): the same network and scheme, fee payer `2wKupLR9q6wXYppw8Gr2NvWxKBUqm4PPJKkQfoxHDBg4`. Set `SOLANA_PAY_FACILITATOR_URL` to use it.
- Both took a payment in tUSD, a mint of our own: neither limits the token to USDC.
- `@x402/svm` (Coinbase's SVM implementation) is not installed in Truvian and builds on `@solana/kit`; [`svm.ts`](../src/solana-pay/svm.ts) produces the same transaction with `@solana/web3.js`, and the facilitators accepted it as is. The 402 messages, headers and the facilitator client are the official `@x402/core` and `@x402/fetch` packages.

## What is real

- **Real**: the x402 handshake; every Solana devnet transaction above; the facilitators' verification and settlement; the read-back of each payment from Solana; every Telegraph answer, bought from Truvian's escrow with the receipts and signals listed; Steady's miner reading Solana mainnet pools; Truvian's miner reading the USDC mint; the mint reads from two Solana mainnet RPC providers; the caps, refusals and books.
- **Devnet, not money**: payments are on Solana devnet. The live runs paid in **tUSD**, Truvian's own devnet test dollar (mint `DThEeRe6uhj2eT8SLrjiLexUiuxrggysA4zCuHE2sUFb`, 6 decimals, created 25 Nov 2026 by `src/scripts/solana-devnet-fixtures.ts`), because Circle's devnet USDC faucet needs a browser captcha and the wallet holds none. It is not USDC and has no value. The gateway also accepts Circle's devnet USDC (`4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU`) and offers it first; a buyer holding it pays in it with no change.
- **Our own buyer**: every sale above was bought by Truvian's own devnet wallet and agents, to prove the path. None is a customer. The treasury is a second key derived from the same devnet key ([`treasury.ts`](../src/solana-pay/treasury.ts)), so buyer and seller are both Truvian.
- **Not sent**: the agent's swap. It prints the plan; no mainnet transaction is made.
- **An estimate**: the price impact is a constant-product estimate from the pool's total USD liquidity.
- The 1 Dec runs used a local gateway (`127.0.0.1:8795`) with the same mount as the Shield server. Since 2 Dec the gateway is live at `https://truvian.xyz/solana/v1`; its three sales are listed under "Live gateway, 2 Dec 2026".

## Running it

```
DOTENV_CONFIG_PATH=.env npx tsx src/solana-pay/setup.ts       # treasury address + its token accounts (once)
npx tsx src/scripts/test-solana-pay.ts                         # 30 checks, no network
DOTENV_CONFIG_PATH=.env npx tsx src/solana-pay/serve.ts        # the gateway alone on 127.0.0.1:8795
DOTENV_CONFIG_PATH=.env npx tsx src/solana-pay/agent.ts 25 --gateway http://127.0.0.1:8795
DOTENV_CONFIG_PATH=.env npx tsx src/solana-pay/live-checks.ts replay --gateway http://127.0.0.1:8795
```

In the Shield server it mounts when `SOLANA_PAY_PAYTO` is set (see [`mount.ts`](../src/solana-pay/mount.ts) for every setting): `SOLANA_PAY_FACILITATOR_URL`, `SOLANA_PAY_ASSETS`, `SOLANA_PAY_ASK_PRICE_USD`, `SOLANA_PAY_PRETRADE_PRICE_USD`, `SOLANA_PAY_PAYER_DAILY_CAP_USD`, `SOLANA_PAY_DEADLINE_SECONDS`, `SHIELD_SOLANA_LEDGER_FILE`. The gateway holds no Solana key: buyers sign, the facilitator pays the fee, and the treasury only receives.
