# Shopper: a purchase agent that buys only on verified price and stock (Mission 15)

Telegraph Season II, Mission 15 Consumer Automation ([bounties#203](https://github.com/telegraphprotocol/bounties/issues/203)), route 2 "Verified price-and-stock purchase".

**Customer:** someone who lets an agent buy a specific item within a budget (here a Raspberry Pi 5 board). **Today's alternative:** a checkout bot or a price alert that acts on one feed, which can be stale or wrong. **Measured result:** whether the agent would act, why it held, how many bought answers were wrong, the cost and the time per decision.

## How it works

For one goal (store, product variant, budget) the agent ([`src/shopper/agent.ts`](../src/shopper/agent.ts)):

1. buys `LIVE_SHELF_PRICE_GENERAL {product, store}` and `SKU_IN_STOCK_GENERAL {sku, retailer}` through Telegraph, one routed ask each (the node picks the miner);
2. buys one second opinion on each from a different, named miner (a pinned ask: Shelf Truth 7310457 or MetricWire 1900999010 for price, Shopify Variant In Stock 29501 or Shelf Truth for stock). If a pinned ask fails, it tries the next miner, so there is at most one answered second opinion per fact;
3. reads the retailer's own public product feed itself (`https://<store>/products/<handle>.js`: each variant's id, SKU, price in pence and `available`);
4. decides with fixed rules set before any run:
   - the retailer page must be readable and list the exact variant;
   - **price**: at least one bought answer within 1% of the retailer price, in the same currency, and none outside it;
   - **stock**: at least one bought answer that agrees with the page, none that contradicts it, and the page must say available;
   - the retailer price must be within the budget;
   - the page is read again just before the checkout step, and any change in price or availability holds the purchase (stale).
   A wrong answer holds the purchase. The agent does not pick a side between a miner and the page. A null or failed answer does not count towards verification.
5. Only when every rule passes does it prepare a **dry-run checkout**: the Shopify cart link it *would* open (`https://<store>/cart/<variant>:1`). It never opens the link and never places an order. A real purchase would still need the user's explicit approval, which the agent never requests or sets (`userApproval: "not requested: dry run only"`).

Every bought answer is kept with its miner, its route (routed or pinned), the escrow receipt, the node's signal URL, its cost and its latency. Miners with public bug reports are tagged from [`src/consumerCheck/trust.ts`](../src/consumerCheck/trust.ts): 20260828 on price ([#239](https://github.com/telegraphprotocol/bounties/issues/239)) and 302 on stock ([#240](https://github.com/telegraphprotocol/bounties/issues/240)).

## Runs of 1 Dec 2026

The goals and budgets are **examples we set**. The stores, variants, prices, stock and Telegraph answers are live. Files: [`runs/2026-12-01T18-05-14-959Z.json`](runs/2026-12-01T18-05-14-959Z.json) and [`runs/2026-12-01T18-08-20-204Z.json`](runs/2026-12-01T18-08-20-204Z.json), each signed like every Truvian memo.

| Goal (example budget) | Retailer page | Bought answers | Decision | Cost | Time |
|---|---|---|---|---|---|
| Pi 5 4GB at The Pi Hut, GBP 110 | GBP 105.60, available | price 105.6 (20260828, routed) ✓; in stock (9002, routed) ✓; both second opinions failed (502) | **DRY_RUN_CHECKOUT** (cart link prepared, not opened) | $0.02 | 61 s |
| Pi 5 8GB at The Pi Hut, GBP 150 | GBP 168.00, available | price 168 ✓; **in_stock false from 302, wrong** | **HOLD**: over budget, and the stock answer was wrong | $0.02 | 58 s |
| Pi 5 8GB at The Pi Hut, GBP 180 | GBP 168.00, available | price 168 ✓; **in_stock false from 302, wrong**; the three second opinions failed (two 502s, one unreadable answer from 1900999010, billed) | **HOLD caused by the wrong answer alone**: stock unverified | $0.03 | 80 s |
| Pi 5 4GB at Pimoroni, GBP 100 | GBP 88.00, **sold out** | price 88 ✓; in_stock false from 302 ✓ and from 29501 ✓ | **HOLD**: out of stock | $0.03 | 35 s |

The third row is the failure case the mission asks for. The routed stock answer came from miner 302. It said the 8GB board was out of stock while The Pi Hut's own feed said `available: true`, at 18:05 and again at 18:08 UTC. This is the inconsistency reported in [#240](https://github.com/telegraphprotocol/bounties/issues/240). Within budget, the agent still held, because no stock answer agreed with the page. A bot that trusted the routed answer would have wrongly given up on an available item. With the answer the other way round (the #240 sold-out case), it would have tried to buy something it could not get.

Evidence for that hold: signal [`0x69468cc6…1211`](https://devnode.telegraphprotocol.com/engine/v1/signal/0x69468cc6eb9ca5cdba192b9d8559878f61dafc92546f8b8dd3c497c69ebd1211), receipt `0x11e236fac3e20cfa312fe170ca00656345ccf14ccd083088184e66724a5934b1`. The act in the first row rests on signals [`0x9c80fd96…af97e`](https://devnode.telegraphprotocol.com/engine/v1/signal/0x9c80fd96a278a4ad38b9a7e658aab54391746943b3f9ee469fa62481d09af97e) (price) and [`0x987b63b7…c378`](https://devnode.telegraphprotocol.com/engine/v1/signal/0x987b63b7d7e8813eecf23aa5ddaa976c056e95a0de7268ab75d91b7c91c4c378) (stock).

**Measures.** 4 decisions; 1 dry-run checkout; 3 holds (1 over budget plus a wrong answer, 1 wrong answer alone, 1 sold out). False stock signals: 2 of 5 answered stock asks (both from 302). Price answers: 4 of 4 answered asks matched the retailer to the penny, including the variant-specific 8GB price that [#239](https://github.com/telegraphprotocol/bounties/issues/239) reported wrong on 26 Nov. **Cost:** $0.10 on receipts for 18 asks; $0.18 if every failed ask was billed too (bounties#241 reports failures billed after payment). That is $0.025 to $0.045 per decision, and 35 to 80 s per decision, most of it waiting on failing second opinions.

**What did not work.** The second-opinion miners were down during the runs: Shelf Truth 7310457 returned Cloudflare 502s and then "circuit opened", and 29501 answered "variant not found in first pages" for The Pi Hut. As a result, verification rested on the routed answer plus the retailer page.

## Run it

```bash
DOTENV_CONFIG_PATH=/path/to/.env npx tsx src/scripts/shopper-run.ts            # all goals, Telegraph budget $0.16
SHOPPER_GOALS=pihut-pi5-8gb-b180 SHOPPER_BUDGET_USD=0.06 npx tsx src/scripts/shopper-run.ts
npx tsx src/scripts/test-shopper.ts                                             # no network
```

## What is real

- **Real:** the stores and their public product feeds, the variants, prices and stock at run time, and the Telegraph answers. These were paid from Truvian's Anjoman escrow in **test USDC on Ethereum Sepolia**, with receipts and signals in the run files.
- **Example:** the shopping goals and budgets.
- **Simulated:** the checkout. Nothing was bought, no cart link was opened, and no payment or approval was requested.
- Not done: a real purchase with explicit user approval, and `COMMERCE_PURCHASE_VERIFY_GENERAL` after a purchase, because there was no purchase.
