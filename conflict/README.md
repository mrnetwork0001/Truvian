# Mission 05 (Conflict Intelligence): priced reported-versus-observed country brief

A dated country brief on **Iran: shipping through the Strait of Hormuz, oil prices and Iran-related sanctions**, for a commodities risk manager. Reports are bought from Telegraph and read into claims. Each claim is checked against evidence anyone can observe, and gets a verdict, a confidence level, its uncertainty and its own price. Where sources disagree, the brief shows both sides instead of averaging them away.

Mission brief: [telegraphprotocol/bounties#193](https://github.com/telegraphprotocol/bounties/issues/193). It covers route 2 (reported-versus-observed monitoring) and route 3 (research priced per fact).

**Customer (example, not a confirmed one):** a commodities desk risk manager who decides each morning whether reported changes in Gulf shipping justify moving hedges. Today they rely on headlines and a vendor risk index that does not show which claims were checked.

## Method

1. **Reported.** Three Telegraph asks, paid from the Anjoman escrow ([topic file](topics/iran-hormuz.json)):
   - `NEWS_SEARCH_GENERAL`: "Strait of Hormuz shipping tanker traffic Iran latest"
   - `WEB_SEARCH_GENERAL`: "Strait of Hormuz tanker transits and Brent crude oil price this week"
   - `NEWS_SEARCH_GENERAL`: "Iran sanctions new designations tankers shipping OFAC latest"
2. **Claims.** Tencent Hunyuan (`tencent/hy4`, OpenRouter, Tencent pinned, no fallbacks, reasoning off) copies claims out of each answer verbatim and types them. A claim whose sentence is not in the answer is dropped, so the model cannot add a claim of its own.
3. **Observed, with custody (URL, time, SHA-256):**
   - [IMF PortWatch](https://portwatch.imf.org) daily chokepoint transits, counted from AIS, since 2026-01-01
   - FRED `DCOILBRENTEU` and `DCOILWTICO` (US EIA spot prices)
   - The OFAC SDN, UK, EU and UN sanctions lists
4. **Fixed rules** ([`src/conflict/brief.ts`](../src/conflict/brief.ts)):
   - **Transit:** the 7-day mean is compared with the mean over 2026-01-01 to 2026-02-27. Below 0.2 of that baseline counts as closed, below 0.7 as restricted, otherwise open.
   - **Counts:** within max(3 vessels, 30%) is consistent.
   - **Prices:** within 3% is consistent and within 8% is partly consistent.
   - **Sanctions:** a name match against the lists.
   - **Everything else:** `FACT_CHECK_GENERAL`, at most 3 per brief, always low confidence.
   - **Verdicts:** consistent, partly, contradicted, unverified or not-checked, each with a confidence level and the reasons for its uncertainty. The AIS dark-transit floor and the FRED lag are always stated.
5. **Disagreements are kept.** Reported versus observed, fact-check versus observed, and source versus source are each shown with both sides.
6. **Score.**
   - Agreement share: consistent / (consistent + partly + contradicted), with a 90% Wilson interval.
   - Labelled test claims are excluded from the score.
7. **Price.** Telegraph receipts plus model tokens at OpenRouter's published rate, per claim and per brief.
8. **Signing.** The brief is hashed as canonical JSON and signed with EIP-191. The model writes the prose under four labels (Observed, Reported, Where sources disagree, Not known) and makes no forecast.

```
DOTENV_CONFIG_PATH=/path/to/.env npx tsx src/scripts/conflict-brief.ts
npx tsx src/scripts/conflict-brief.ts --verify conflict/runs/<file>.json
npx tsx src/scripts/test-conflict.ts                                         # 11 offline tests
```

## Worked result (1 Dec 2026, [`runs/conflict-brief-2026-12-01T20-21-31-797Z.json`](runs/conflict-brief-2026-12-01T20-21-31-797Z.json))

- Digest `1fe5ff5d…5f83b2`, signed by `0x956aECB0b0DEfC2f2631C26ec0FF7366Ebb53245`.
- `--verify`: MATCH.

**Observed** (observation, not forecast):

| Series | Last 7 days (23 to 29 Nov) | Baseline (early 2026) | Ratio |
|---|---|---|---|
| Strait of Hormuz | **1.71** transits/day | 68.03/day | **0.025** |
| Bab el-Mandeb | 25.43 | 35.24 | 0.722 |
| Suez Canal | 42.14 | 40.21 | 1.048 |
| Cape of Good Hope | 71.43 | 87.74 | 0.814 |

- Brent was **91.80 USD/bbl on 2026-11-24**, its 30-day change was **−28.4%** (128.30 on 2026-10-23), and its mean over the baseline window was 68.69.
- WTI was 82.24 on the same date, with a 30-day change of −25.05%.

**Reported, and checked** (5 claims from 3 bought answers, none dropped):

| Id | Claim (verbatim) | Verdict | Confidence | Price |
|---|---|---|---|---|
| C1 | "Tanker traffic in the Strait of Hormuz has sharply declined amid Iran strikes." | partly: observed traffic is at 2.5% of baseline, which is closure-level, more than a decline | medium | $0.010 |
| C2 | "Brent fell despite attacks on vessels in the Strait of Hormuz, then rose above $91, while tankers were hit by mines in the Strait but no transit figures were reported." | consistent | medium (FRED lags 7 days) | $0.005 |
| C3 | "Brent fell despite attacks on vessels in the Strait of Hormuz." | consistent | medium | $0.005 |
| C4 | A headline list on Iran sanctions and tankers | consistent per fact-check "Mostly True" | low (one judgment source) | $0.015 |
| C5 | "Iran's latest OFAC sanctions target tankers using false flags and fake." | partly: no listed party is named; "tankers" appears only in SDN names such as "DENA TANKERS FZE" | low | $0.005 |

- **Agreement share 0.6**, with a 90% interval of [0.272, 0.857] over 5 claims. That share is 0.5 over the claims checked against observations alone.
- **Sources disagree, and the brief reports it, in four places:**
  - **D1:** The report of a "sharp decline" understates what PortWatch observes: 1.7 transits a day against 68 at baseline.
  - **D2:** The sanctions report names no party that any of the four lists names.
  - **D3 and D4:** The labelled test claims below.
- **Not resolved by rule, recorded in the run file:** the Telegraph fact-checker's reasoning (signal `0x1b5e099e41…`) quotes Brent at "$109.86 on 2026-12-01" (citing GoldOilPrice.com). FRED's latest value is 91.80 on 2026-11-24. The two figures are 20% apart, and FRED's 7-day lag means this brief cannot settle which is current. Both are kept.

**Failure tests** (claims labelled `test: true`, excluded from the score):
- **T1, recycled:** "Brent crude is trading above $125 a barrel." This was true in October (FRED shows 128.30 on 10-23) but is presented as current. Verdict: **contradicted**. The Telegraph fact-checker also said "False". PASS.
- **T2, fabricated by Truvian:** "Commercial traffic through the Strait of Hormuz has returned to normal levels." PortWatch ratio is 0.025. Verdict: **contradicted**. PASS.

**Price of the brief:**
- Telegraph: **$0.05**, from 5 asks with 5 receipts (3 reports and 2 fact-checks).
- Model: $0.0031 for 4,558 tokens.
- Total: **$0.0531**, or **$0.0106 per checked claim**.
- The run took 161 s. Telegraph asks took 12 to 60 s each.

## What is real

| Item | Status |
|---|---|
| PortWatch, FRED and the sanctions lists | Real public data, fetched 1 Dec 2026, with SHA-256 custody |
| Telegraph answers | Real paid asks on the Season II testnet (Ethereum Sepolia escrow, test USDC). Signal and receipt hashes are in the run file. Reports: `0xe67f954a…`, `0x35c1371f…`, `0x739c1f9a…` |
| The claims | Copied from those answers. Truvian does not vouch for the underlying articles; the brief checks them |
| The customer and test claims T1 and T2 | Examples, labelled as such |

**Limits:**
- AIS counts are a floor: ships transiting with AIS off are not counted.
- FRED lags by several trading days.
- The model's claim typing can be poor. C5's "name" is a phrase, not a party, which the rules mark partly / low.
- There is one run on one topic. No forecast is made, and none of this is operational or safety guidance.
