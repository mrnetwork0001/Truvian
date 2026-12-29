# Truvian's Cascade contributions: audit, 27 December 2026 (updated 28 December)

This is Truvian's audit of its own Telegraph Cascade contributions, and of how they fit the shared app, against the
product requirements in the Cascade thread. Every result below comes from a real call made on 26-27 Dec 2026
(epoch 285). Miner results came through Telegraph (`telegraph_ask_miner`, paid, receipt given). Direct capabilities
were called at their public routes. Nothing was mocked.

## 1. What Truvian contributes

| Capability | How to reach it | Telegraph | Requirement it serves |
|---|---|---|---|
| ASX announcements: incident notices, halts, guidance, price-sensitive flag, PDF link | miner **6479** `truvian-filings`, intent `REGULATORY_FILING_MONITOR_GENERAL` | active, routable | 4.1, 4.6, 4.7, 4.8 (Replay: every notice has its Sydney and UTC time) |
| ASX share price now, median of 4 services | miner **7052** `truvian-asx-price`, `/price`, `STOCK_PRICE_ASX_EQUITY` | active, approved 5/5 | 4.5 |
| Share-price reaction after a dated event, against the S&P/ASX 200 | miner **7052**, `/reaction` (ticker, date, windows 0-60) | active (endpoint declared 25 Dec) | 4.5, 4.8 Replay, 4.9 (measurable outcome) |
| Is an IP, domain, URL, hash or CVE listed as malicious | miner **7056** `truvian-threat-intel`, `THREAT_INTELLIGENCE_INDICATOR` | active, re-approved 26 Dec | 4.3, 4.7 |
| Is a URL safe to visit | miner **7068** `truvian-url-verdict`, `URL_SCAN_VERDICT` | active, graded 1/1 | 4.3 |
| News coverage of an incident (outlet, date, link) | miner **7064** `truvian-news-search`, `NEWS_SEARCH_GENERAL` | active, graded 4/5 | 4.6 discovery |
| Current headlines for a topic or region | miner **7065** `truvian-news-headlines`, `NEWS_HEADLINES_GENERAL` | active | 4.6 discovery |
| Observed third-party dependencies of a domain, and what two or more domains share | miner **7068**, `/deps/{lookup,shared,vendor,changes}` | declared 27 Dec, approved 28 Dec | 4.3 |
| Industry consequences: ABS input-output supplier effects, Leontief totals, jobs, and best/baseline/worst cases | miner **7052**, `/io/{industry,impact,scenarios}` | declared 27 Dec, approved 28 Dec | 4.2, 4.4, 4.5 |
| A person's own words read into what they rely on and who relies on them; every order of the supply chain both ways; how one industry reaches another chain by chain; substitution load when one provider stops | miner **7052**, `/io/{situation,chain,paths,spillover}` | declared 28 Dec (txs `0x5642a61f…09d6`, `0xf77219a1…9dae`; situation is a POST) | 4.2, 4.4, 4.5 |
| SOCI Act sector and asset classes, and which reporting duties may apply | miner **7052**, `/soci/{sectors,classify}` | declared 27 Dec, approved 28 Dec | 4.10 |
| Evaluation: 13 truth sources (three for Cascade intents: URL_SCAN_VERDICT, GRID_POWER_PRICE_GENERAL, THREAT_INTELLIGENCE_INDICATOR) and 1,275 pool rows on 15 intents | Telegraph eval pool | admitted | 4.9 |

Docs for each one, with inputs, outputs, examples and limits: [docs/cascade/](./).

## 2. Individual audit (through Telegraph, 26-27 Dec)

| # | Miner | Request | What it tests | Result | Pass | Receipt |
|---|---|---|---|---|---|---|
| 1 | 7052 `/reaction` | MTS, 2026-12-04, windows 1,5,20 | follow the money on a second-order company; a window still in the future | Metcash −1.22% on the day, −10.40% after 1 session, −11.93% after 5 (market-adjusted −9.22%); CNBC and Yahoo agree; 20-session window marked "not yet available" instead of guessed | yes | `0x36bd01d4…996a` |
| 2 | 7052 `/price` | `QQZ` (not a listing) | unknown input | refused, HTTP 404: "not a listing that the ASX, CNBC, TradingView or Yahoo Finance quote"; not billed | yes | none (error) |
| 3 | 6479 | Praemium (ASX:PPS), 15-26 Dec | a new incident not in the prototype | 1 filing: "Important update regarding security incident for Powerwrap", 24 Dec 9:25 am Sydney, not price-sensitive, ASX PDF link | yes | `0xd924fd4e…5070` |
| 4 | 6479 | "Australia Post", 1-26 Dec | an unlisted organisation | refused, HTTP 404, naming the identifiers it accepts; no answer invented | yes (limit: unlisted bodies are not covered) | none (error) |
| 5 | 7056 | CVE-2024-3400 | a CVE from a vendor advisory | `malicious: true`: in CISA KEV since 2024-04-12, known ransomware use; says KEV does not mean any given organisation was hit | yes | `0x81429475…6fd` |
| 6 | 7068 | WICAR EICAR test URL | a known-bad URL | `safe: false`: Quad9 and Cloudflare protective DNS block it; 4 other sources clean; sources not checked are named | yes | `0xeab78ca8…74bf` |
| 7 | 7064 | "Praemium cyber incident" | discovery of a new incident | 8 items from 8 outlets in 7 days (Reuters, Firstpost, Private Banker International…); says headlines are not verified claims | yes (see gap G4) | `0x9eba2b54…464` |
| 8 | 7067 | SP15, 2027-02-01T10Z | data that does not exist yet | refused: "not published yet", says when CAISO publishes | yes | none (error) |

Earlier evidence, 76 paid asks on 8 UTC dates, is in [telegraph/mcp-evidence/README.md](../../telegraph/mcp-evidence/README.md).
It includes the 26 Dec Coles run: 6479 found the 23 Dec "1H27 Supermarkets Trading and Guidance Update", and
7052 `/reaction` gave COL +5.61% after 5 sessions from 8 Dec.

Direct capabilities, called at their public routes on 27 Dec:

| Route | Result | Time |
|---|---|---|
| `deps/lookup?domain=woolworths.com.au` | 28 third-party dependencies observed (1 strong, 27 medium) | 1.1 s |
| `deps/shared?domains=woolworths.com.au,coles.com.au` | 9 shared vendors, none strong; caveat says shared ≠ shared incident | 11.1 s (slow) |
| `io/industry?q=supermarkets` | IOIG 3901 Retail trade, A$191,956m output, Type I multiplier 1.685 | 0.5 s |
| `io/scenarios?industry=supermarkets&loss_aud_m=180` | best A$26.6m, baseline A$310.2m, worst A$1,861.2m total output effect, each case's parameters returned | 0.5 s |
| `asx/announcements?ticker=WOW&from=2026-12-01&to=2026-12-26` | 10 ASX announcements | 1.0 s |
| `soci/classify` | input checking works: an unrecognised `entity_type` gets a 400 listing the accepted values | 0.4 s |

**How the quality rules hold:**
- Every answer names its sources and read time.
- Confirmed and estimated figures are kept apart (for example, the io scenarios label every figure as a Truvian derivation from ABS tables).
- Price moves are labelled correlation, not cause.
- Shared vendors are labelled exposure, not compromise.
- Missing data comes back as an error or as "not yet available", never as an invented value.
- Identical input gives identical output, apart from the `read_at` time.

## 3. Integration audit (the shared app, `ace-coderr/telegraph-cascade`, commit be64f9e)

| # | Finding | Effect | Severity |
|---|---|---|---|
| I1 | `https://telegraph-cascade.vercel.app/` returned **HTTP 402** from Vercel at 23:37 UTC on 26 Dec | The live app is not reachable, which fails "the live application is accessible and operational" | critical, app owner |
| I2 | Investor reaction (`api/_lib/markets.js`) reads Yahoo Finance directly and labels itself `routedThroughTelegraph: false`. The comment says "no Telegraph miner serves ASX price history yet". 7052 `/reaction` has served this through Telegraph since 25 Dec, which answers the request in `docs/PLAN.md` | Follow the Money and Replay are not using Telegraph for share prices | high; a fix is drafted (section 5) |
| I3 | The app uses 2 of Truvian's 7 miners (7052 `/price`, 7065). It does not use 6479 (the ASX's own record of each incident), 7064, 7056 or 7068 | The app misses primary-source disclosure dates for Replay, and indicator checks | medium |
| I4 | Dependencies (4.3), industry consequences (4.2, 4.4) and SOCI classification (4.10) are direct HTTP routes, not Telegraph endpoints | The app could only call them directly, which the brief asks us to avoid | resolved 27 Dec (G1) |
| I5 | The app's licence is now Apache-2.0, as is Truvian's repo | The licence point in the thread is resolved for both repos | resolved |

### Recheck, 27 Dec 17:40 UTC (app commit 29ba035, 39 commits after be64f9e)

- I1 is resolved: the live app returns HTTP 200 again.
- I2 still stands. `markets.js` still reads Yahoo directly, and the app's own `GAPS` list still names "ASX price history around a disclosure (event study)" as missing. 7052 `/reaction` already serves that through Telegraph. The section 5 patch applies cleanly to 29ba035. It now also removes that gap and updates the two README and DATA-SOURCES lines that describe it.
- Disclosures now come from AdversarialEval's 7054. 6479 is still not used (I3).
- All of Truvian's 32 registrations are active on the node.
- Pull request on the app: <https://github.com/ace-coderr/telegraph-cascade/pull/2> (the section 5 patch), merged by the owner 27 Dec 17:51 UTC: the app now reads market reactions through 7052 `/reaction` on Telegraph, with Yahoo as fallback.
- Second pull request: <https://github.com/ace-coderr/telegraph-cascade/pull/42>, opened 29 Dec and awaiting review. It adds "What the official tables say" to My situation from 7052 `/io/situation` (ABS input-output chains, national averages with sources). It is rebased onto the app's `ccd9ab8`. It is untested: the app's code was not run here and was only parse-checked.
- A second Cascade app calls 7052 over Telegraph: Countersign's [Countersign Cascade, Supply-Chain & Logistics Propagation Desk](https://countersign.ink/cascade.html) (their commit 7fb91bb). It uses the live four-feed median price in its Live and Detonate modes, and 7052 `/reaction` (no lookahead, close against the S&P/ASX 200) in Replay. Checked 28 Dec: the node's [signal record](https://devnode.telegraphprotocol.com/engine/v1/signal/0x1dea7f60e9ed724c788e2baebf2d13937933548536a1650d7cf692a133d6c631) shows `truvian-asx-price` answering ASX:WOW at A$36.60 on 27 Dec at 16:46 UTC for their wallet `0x56c9157c675ecb6c5c263adeb9656bd121002574` (receipt `0x4f558176…21ff`). Their page credits "MrNetwork / Truvian (#7052 ASX Share Price)".

## 4. Gaps in Truvian's own work, and fixes

| # | Gap | Fix | Status |
|---|---|---|---|
| G1 | deps, io and soci cannot be reached through Telegraph | Declare them as extra endpoints on existing miners, as 7052 `/reaction` was. Example: `/deps/*` on 7068, `/io/*` and `/announcements` on 7052, `/soci/*` on 6479. Each needs a YAML change and an `updateMiner` transaction | done 27 Dec, on 7052 and 7068 instead (SOCI moved from 6479 to 7052, which runs in the same process as the routes): updateMiner `0x76c51fd7f3aed63320bf0191f2b071b9cf8ff8245deb84610911cd41094bf8b2` and `0x0cba0776a5dbc0c7a60c70a760d8d71da7987226d0a9b537f2441fde403acb85` |
| G2 | 6479 covers ASX-listed companies only; Australia Post, Home Affairs and other unlisted bodies get a 404 | Stated as a limit. Other builders' miners cover agency and registry sources | open |
| G3 | `deps/shared` takes about 11 s for 2 domains | Cache per domain (each domain's sweep is already stored) | open |
| G4 | News search picks the Australian locale from a word list, so "Praemium" got US feeds (results were still correct) | Also treat any ASX-listed company name as Australian | open |
| G5 | Status lines in two docs were out of date (asx-announcements, url-verdict) | Corrected in this commit | done |
| G6 | Cascade's 28 Dec asks: plain-words situations, dependencies past the third order in both directions, substitution between providers, quantified cases with changeable assumptions | `/io/situation`, `/io/chain`, `/io/paths`, `/io/spillover` on 7052, deterministic from the ABS tables and ANZSIC activities; measured on 50 unseen descriptions (43 read correctly) | done 28 Dec (txs `0x5642a61f…09d6`, `0xf77219a1…9dae`) |

## 5. Fix drafted for the shared app (I2)

A small change for `ace-coderr/telegraph-cascade`, to be offered as a pull request:

- `api/_lib/capabilities.js` gains `reaction`: miner 7052, endpoint `/reaction`.
- `api/_lib/markets.js` asks 7052 `/reaction` through the app's existing `ask()`, so it is routed through Telegraph with a receipt.
  - It passes windows 1-60, so the miner returns only sessions that have happened.
  - `asOf` cuts the series, so Replay never sees a close after the selected date.
  - The result has the same shape as before (`base`, `latest`, `series`, `indexSeries`, `stockPct`, `marketPct`, `abnormalPct`, `sessions`).
  - Yahoo stays only as a labelled fallback, used when the Telegraph call fails.

It passes `node --check` but has **not been run**, because running the app's code locally was not allowed here. It
needs one run by the app owner (`npm run dev`) before merging.

## 6. Remaining limits, stated plainly

- Share prices come from public quote services (CNBC, Yahoo, ASX, TradingView). The services agree within 0.5% on every close used, but these are not licensed exchange feeds.
- The SOCI rule table is general information, not legal advice. The Register of Critical Infrastructure Assets is not public.
- The input-output effects are Truvian's derivations from ABS 2023-24 tables. The ABS stopped publishing multipliers after 1998-99, and the scenario parameters are stated assumptions, not predictions.
- News miners return headlines as published, not verified claims. Google and Bing News RSS terms limit non-personal use.
- Dependency observations come from public homepages and DNS. They show exposure only, never that an organisation was affected.
