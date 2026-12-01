# Ethereum agent intelligence marketplace (Ethereum use case #50)

Reusable infrastructure so an Ethereum agent can find, price and buy
Telegraph intelligence, and check what it bought. An agent that is listed
in the ERC-8004 identity registry describes what it does in its registration
file. The library maps that description to live Telegraph intents. It then
gets Truvian's x402 price for an answer, applies the agent's spending policy,
pays through Truvian's existing x402 client, and verifies the receipt on chain
and at the Telegraph node.

```bash
npx tsx src/scripts/agent-market-demo.ts          # live: registries, quotes, 2 escrow asks (<= $0.05), receipt checks
npx tsx src/scripts/test-agent-market.ts          # no network
```

Output: `agent-market/runs/<time>/run.json` is signed with Truvian's memo key
(EIP-191 over the sha256 of the canonical JSON; check it with
`POST https://truvian.xyz/api/memo/verify`). `run.md` is the same run for people.

## The library (`src/agentMarket/`)

| Module | What it does |
|---|---|
| [`registry.ts`](../src/agentMarket/registry.ts) | Reads ERC-8004 identity registries (read only): `name/symbol/getVersion`, the highest agent id (found by doubling and then halving on `ownerOf`), and each agent's `ownerOf`, `tokenURI` and `getAgentWallet`. Loads the registration file from a `data:`, `https://` or `ipfs://` URI and parses it as JSON only. |
| [`capabilities.ts`](../src/agentMarket/capabilities.ts) | Maps an agent's name, description, service names and OASF skills to Telegraph V2 intents using keyword rules. An intent is kept only if the live catalogue lists it as active and it is not on Truvian's do-not-ask list. The mapping is pure and deterministic. |
| [`client.ts`](../src/agentMarket/client.ts) | `offer()` reads `GET /monad/v1`. `quote()` POSTs with no payment and decodes the real `PAYMENT-REQUIRED` challenge (x402 v2). `checkQuote()` is the spending policy: right network, right asset, right payee, under the cap. It returns the EIP-3009 authorization it *would* sign, with no signature. `verifyReceipt()` checks a paid ask in two places: the USDC `Transfer` on Monad testnet (payer, payee, amount, status) and the answer's signal at the node (intent, miner). Paying is left to the existing `createTelegraphMonadClient` ([`src/monad/client.ts`](../src/monad/client.ts)), which has a per-call cap. |
| [`registration.ts`](../src/agentMarket/registration.ts) | Truvian's own registration file (spec `registration-v1`, x402 offer, intents) as a `data:` URI, plus the unsigned `register(string)` calldata. |

**Registry addresses.** These are the official deployments listed in the
[erc-8004-contracts README at commit b9e466c](https://github.com/erc-8004/erc-8004-contracts/blob/b9e466c250744a7e06b13dff9d3c2844ed64f825/README.md)
(2026-08-15). The IdentityRegistry is `0x8004A169FB4a3325136EB29fA0ceB6D2e539a432`
on Ethereum, Base and the other mainnets, and `0x8004A818BFB912233c491871b3d84c89A494BD9e`
on Sepolia, Base Sepolia, Monad testnet and the other testnets. On 1 Dec 2026
each one read back `AgentIdentity` / `AGENT` / version `2.0.0` (Ethereum,
Sepolia, Base, Base Sepolia).

## Results, run of 1 Dec 2026 20:27 UTC

Record: [`runs/2026-12-01T20-27-55-329Z/run.md`](runs/2026-12-01T20-27-55-329Z/run.md)
(signed `run.json`, sha256 `06a57e1d…17f5`). It cost **$0.02** of Telegraph
escrow (2 asks). x402 paid: **$0** (dry run).

- **Registries.** Ethereum mainnet held agents up to id **56,829** (block
  26,537,651). Sepolia held agents up to id **11,509**.
- **Sample.** The run read the latest 10 agents on each network (20 in all).
  - 8 registration files parsed. 6 `ipfs://` URIs did not load through the
    ipfs.io gateway, and 4 Sepolia agents have an empty URI.
  - 7 agents map to at least one intent: web search 4, security review 3,
    transaction lookup 2, and price, yield, gas, supply and wallet balance 1 each.
  - None of the 20 declares `x402Support: true`.
- **Example agent flow.** The example agent is Sepolia agent 11506, "Paydate
  treasury intelligence". Its file maps to 7 intents, and the flow asked two
  of them.
  - The gateway answered **402** both times, asking for 20000 units ($0.02) of
    USDC `0x534b…43A3` on `eip155:10143`, paid to `0x04b1…091A`.
  - The policy (cap $0.05, the offer's network, asset and payee) said it
    *would pay*. Nothing was signed.
  - The same two answers were bought through Truvian's Telegraph escrow, the
    route the gateway itself uses to buy them:

    | Intent | Answer | Miner | Receipt | Signal |
    |---|---|---|---|---|
    | `CRYPTO_PRICE_USD` | ETH **$1,685.785** | 9107 | `0xd706f2a6…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x1eae2af75cefc4f13b0872f19d75ed8900c71853f5d246da6521a985755a10d5) |
    | `GAS_PRICE_GENERAL` (Ethereum) | 0.076361 gwei, $0.0027 per transfer | 20260828 | `0x664363cd…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x14441e8601bdee04f528362fc2f87d73fb658948375b29be9e6de217ea362e3b) |
- **Receipts, verified independently: 3 of 3.** These are the gateway's
  three latest paid x402 asks, made by Truvian's own DeFi watch agent. For
  each one the run checked the USDC transfer of 20000 units from the payer
  `0x3010…C1CD` to the gateway on Monad testnet, and checked that the node's
  signal names the same intent and miner:
  - TOKEN_TOTAL_SUPPLY, tx `0x9d5a6be0…` (block 84,465,253)
  - LIQUIDITY_DEPTH, tx `0x6297d206…` (block 84,465,225)
  - CRYPTO_PRICE, tx `0x4fbf0b40…` (block 84,465,159)
- **Truvian's registration is PREPARED, NOT SENT.** It would call
  `register(data:application/json;base64,…)` on the Sepolia IdentityRegistry,
  with a 1,197-byte agent URI. An `eth_call` dry run from `0x…dEaD` returned
  agent id **11510** and an estimated **4,679,120 gas**. Storing the whole file
  on chain is that costly; an `https://` URI would be far cheaper.

The earlier run, [`2026-12-01T20-25-01-157Z`](runs/2026-12-01T20-25-01-157Z/run.md)
($0.01), picked mainnet agent 56823 ("Normie #2414 - Lena") as the example, and
only a web-search ask was possible. Since then the example is the agent that
maps to the most intents the flow can ask.

## What the user must approve (nothing here was sent)

1. **The ERC-8004 registration.** It is a transaction from a wallet the user
   chooses (not the Telegraph payer `0xcd0a…3c02`). The prepared transaction
   (`to`, `data`, chain id) is in `run.json` under `registration.tx`. Once
   it is mined, `registrations[]` gets the new `agentId`, and `setAgentURI`
   is a second transaction, also for the user to approve.
2. **A paid x402 purchase.** It would spend $0.02 of test USDC from the
   Monad buyer wallet (`MONAD_TESTNET_KEY`) through
   `npx tsx src/scripts/monad-buy.ts ask <INTENT> '<params>'`, the existing
   purchase script. The demo stops at the quote and the policy check.

## What is real, and what is an example

- **Real, from each run:** the registry reads, the registration files, the
  402 challenges, the two escrow answers (receipts and signals in
  `run.json`), and the on-chain and node checks of the gateway's receipts.
- **Prepared, not sent:** Truvian's registration and any x402 payment.
- **An example:** the "example agent". Agent 11506 is a real registered
  agent, and its description chose which intents to ask. It took no part:
  Truvian ran the flow and bought the answers.
- **Limits:**
  - The receipts verified were paid by Truvian's own agent, not by an
    outside buyer.
  - The capability mapping is keyword rules, not a model. It reads what an
    agent says about itself, and nothing proves the agent can do it
    (ERC-8004 leaves that to its reputation and validation registries).
  - Only the latest 10 agents per network were sampled. The reader takes
    `AGENT_MARKET_SAMPLE` to read more.

## Registered (1 Dec 2026)

Truvian is ERC-8004 agent **11510** on Ethereum Sepolia: `register("https://truvian.xyz/agent-registration.json")` on the identity registry `0x8004A818BFB912233c491871b3d84c89A494BD9e`, sent from `0x72E01BA23b7403DEE97093F269fF4545C201db63`, transaction [`0x988c89ce…795c`](https://sepolia.etherscan.io/tx/0x988c89cefd0d1a6bc01a2f9bb813e1b606f57c81951d90e37f1a3c6cc2cf795c) (block 12,252,540, 20:45:48 UTC, 707,352 gas). The registration file is hosted at [`truvian.xyz/agent-registration.json`](https://truvian.xyz/agent-registration.json) rather than stored on chain (about a sixth of the gas of the data-URI version), and its `registrations[]` now names agent 11510. Script: `src/scripts/erc8004-register.ts` (simulates by default; `SEND=1` sends).

## A live x402 purchase (1 Dec 2026)

The loop closed with real payment: client `erc8004-agent-11510` paid Truvian's Monad gateway $0.02 in test USDC over x402 for `GAS_PRICE_GENERAL` (Ethereum): 0.073939 gwei, answered by PREFLIGHT Infrastructure Signals (rank 1), Telegraph escrow receipt `0x46c040e3…e6d1d4`, signal [`0x82132822…`](https://devnode.telegraphprotocol.com/engine/v1/signal/0x821328226bf5a4d2e84cdd106202b4da3220592e84139d1da33828e76665f904), Monad payment `0xeb423527d96984884655b2617db6fc743c213ac3076ddc35e93b3b8f97111a59`. Record: [`runs/x402-purchase-2026-12-01.json`](runs/x402-purchase-2026-12-01.json). The buyer wallet is Truvian's own (`0x3010…C1CD`): this proves the loop, not outside demand.
