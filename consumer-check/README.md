# Consumer check: claim, link and product verdicts with Telegraph evidence and a price (Mission 07)

Telegraph Season II, Mission 07 Consumer Platform ([bounties#195](https://github.com/telegraphprotocol/bounties/issues/195)), route 2 "Public claim receipt agent", with link and product checks added.

**Customer:** a messaging app, marketplace or browser extension that wants an in-product "is this true / safe / the real price?" check. **Today's alternative:** a single blocklist, or a model's unsourced guess. **What it shows:** a verdict, how confident it is, every Telegraph answer behind it (miner, whether it counted and why, receipt, signal, cost), what Truvian checked independently, and the total price of the check. When the evidence is missing, unsourced, self-contradicting or from a miner with a known problem, it says **Unknown** rather than force a verdict.

## Pieces

- **API module:** [`src/consumerCheck/check.ts`](../src/consumerCheck/check.ts), with `runCheck(input, buyer)` for `{kind:"claim"|"url"|"product"}`.
  - **Claim:** `FACT_CHECK_GENERAL {claim}`, routed, plus one pinned second opinion (FactWire 7420, then LiveCert 4433).
  - **Link:** `URL_SCAN_VERDICT {url}` and `URL_SAFE_GENERAL {url}`, routed, plus Truvian's own link lookup: the code behind URL miner 7068, run locally and not bought. It checks Quad9 and Cloudflare protective DNS, the [Phishing.Database](https://github.com/Phishing-Database/Phishing.Database) ACTIVE domain and link lists (MIT), Feodo Tracker and Spamhaus DROP ([`docs/cascade/url-verdict.md`](../docs/cascade/url-verdict.md)). Until 24 Dec 2026 this was the OpenPhish community feed, which was dropped because its terms require consent for commercial use; the 1 Dec runs below used OpenPhish.
  - **Product:** `PRODUCT_AUTHENTICITY_GENERAL {product}` and, for a Shopify listing with a price, `LIVE_SHELF_PRICE_GENERAL {product, store}` plus Truvian's own read of the store's product feed.
  - Intent names and params are the exact live ones (`GET /engine/v1/intents/<name>`, 1 Dec 2026). `MEDIA_AUTHENTICITY_CHECK_GENERAL` is live, but this version has no media input yet.
- **Rules:** these are fixed rules, not a model.
  - A fact-check answer counts only if it takes a side, cites at least one source URL, does not say in its own reasoning that it could not decide, and comes from a miner with no known issue on that intent.
  - One counted answer gives **tentative**, two agreeing give **confident**, two opposing give **disputed**, and none gives **unknown**.
  - A link listed in the phishing feed is **dangerous** (confident) whatever a miner says. A link with no warning is reported as "No warning found (not a guarantee of safety)" and is never called "safe".
  - A price is **confident** only when the store page and a counted bought answer agree.
- **Known miner problems:** [`src/consumerCheck/trust.ts`](../src/consumerCheck/trust.ts) lists public reports (#239, #240, #241) and our own finding below.
- **Widget:** [`widget/index.html`](widget/index.html) is one static page with no dependencies. It reads [`widget/latest.js`](widget/latest.js), which holds the newest result per input across all run files, each traced to its signed run file. Open it from disk, or embed one card with `index.html?id=claim-blackout&compact=1` in an iframe. Links under test are shown as text, and dangerous ones are defanged (`hxxps://roblox[.]com[.]sy/...`).
- **Live API (local):** `src/scripts/consumer-check-serve.ts` serves the widget on 127.0.0.1 with `POST /api/check`. Each check is paid from a per-process budget (default $0.05) and recorded in `runs/live-*.json`. The form only appears when the API is live. Nothing is deployed.

## Runs of 1 Dec 2026

Files: [`runs/2026-12-01T18-11-19-850Z.json`](runs/2026-12-01T18-11-19-850Z.json) (all six inputs) and [`runs/2026-12-01T18-14-55-934Z.json`](runs/2026-12-01T18-14-55-934Z.json) (the three claims again, after a rule change, below).

| Input | What it is | Verdict | Evidence | Price |
|---|---|---|---|---|
| `hxxps://roblox[.]com[.]sy/users/…/profile` | **Real phishing URL**, live in the OpenPhish feed when read (18:11 UTC) | **Dangerous: a known phishing link** (confident) | feed listing; URL_SAFE (20260828): Malicious, 1 detection; **URL_SCAN_VERDICT (5001): safe: true, wrong** | $0.02 |
| `https://www.wikipedia.org/` | Benign control | No warning found, not a guarantee (tentative) | both miners: no warning; not in the feed | $0.02 |
| "A nationwide 90-day blackout will happen Nov. 17, 2026." | **Real misinformation**: TikTok posts of 14 Nov, rated **False** by [PolitiFact](https://politifact.com/factchecks/2026/nov/16/tiktok-posts/blackout-nov-17-trump-us-emergency/) (Maria Briceño, 16 Nov 2026) | **Unknown** (both runs) | 9002: "False" but cited only TV station names (WTAE, KCRA, WPBF) and dated the PolitiFact check "November 2025"; 4433: "False" with no reasoning or sources; 7420: "Unverified" | $0.02 |
| "FEMA scheduled a nationwide Emergency Alert System test for November 17, 2026." | True control, from the same PolitiFact article | run 1: Leans true (tentative); **run 2: Unknown** | 9002: "True" with three source URLs, but its reasoning says it "cannot determine whether … is supported because the evidence contract was not satisfied"; 4433 and 7420: "Unverified" | $0.02 |
| "My neighbour's apple pie won first prize at our village fair in 1962." | **Example** uncheckable claim, written by us | **Unknown** (both runs) | 9002 and 7420: "Unverified" | $0.02 |
| "Raspberry Pi 5 8GB (SKU SC1432) sold by The Pi Hut for GBP 168.00" | Real listing and price | **Price confirmed: GBP 168.00** (tentative) | store feed: 168.00, available; bought price 168 from 20260828, not counted because of #239, so one source only; authenticity "Authentic" from 302, shown as context only | $0.02 |

**The rule change.** After run 1, we added one rule: a verdict is not counted when its own reasoning says it could not decide. Run 1 had counted 9002's "True" on the EAS-test claim, although its reasoning said it could not determine the answer. Run 2 re-asked the three claims under the new rule (FactWire 7420 as the second opinion), and all three came out Unknown. Both runs are kept, and the widget shows the newest. In both runs, Telegraph's fact-check supply did not give a sourced, self-consistent verdict on either real claim. The right outcome for a consumer product is to say so, which is what the check did.

**Our finding.** URL Sentinel (5001) answered `safe: true` for a URL listed as phishing at that moment, and `safe: true` for the control. It is now on the known-issues list, so it no longer counts towards a verdict. Signal: [`0xb16ed39b…0e40`](https://devnode.telegraphprotocol.com/engine/v1/signal/0xb16ed39b80a2319bd42acdd62dfe54dc02041fd31a0cf40a3dda37fbd7470e40).

**Measures.** 9 checks, all at $0.02 (two Telegraph answers each), 13 to 45 s each. Confident verdicts: 1, the phishing link, from the feed. Tentative: 2 in the final state (3 in run 1). Unknown: 3 claims. False positives (a confident verdict that was wrong): 0. Wrong miner answers seen: 1 (5001 on the phishing URL). Answers not counted: 11 of the 12 fact-check answers across both runs, for having no source URL, taking no side, or contradicting their own reasoning (run 1 counted the twelfth, which run 2's rule would refuse). **Cost:** $0.18 on receipts for 18 asks. Every ask was answered, so the worst case equals the receipts.

## Run it

```bash
DOTENV_CONFIG_PATH=/path/to/.env npx tsx src/scripts/consumer-check-run.ts       # six inputs, budget $0.16
CHECK_ONLY=claim-blackout npx tsx src/scripts/consumer-check-run.ts
CHECK_WIDGET_ONLY=1 npx tsx src/scripts/consumer-check-run.ts                    # rebuild widget data, buys nothing
DOTENV_CONFIG_PATH=/path/to/.env CHECK_SERVE_BUDGET_USD=0.05 npx tsx src/scripts/consumer-check-serve.ts   # http://127.0.0.1:8787/
open consumer-check/widget/index.html                                             # recorded cards, no server needed
npx tsx src/scripts/test-consumer-check.ts                                        # no network
```

## What is real

- **Real:** the phishing URL and the feed listing, the PolitiFact claim and rating, the control claim's source, the Pi Hut listing and price, and every Telegraph answer. These were paid from Truvian's Anjoman escrow in **test USDC on Ethereum Sepolia**, with receipts and signals in the run files.
- **Example:** the apple-pie claim, which we wrote as an uncheckable test.
- **Not done:** media checks (no media input), social-bot checks, and any deployment. The widget is a static file, and the live API runs only on localhost.
