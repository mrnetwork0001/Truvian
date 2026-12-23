# ASX share prices and share-price reactions: `STOCK_PRICE_ASX_EQUITY`

One module, `src/live/asx.ts`, served by the live-data app (`src/live/miner.ts`, pm2 `truvian-live`, port 8815) under `https://truth.truvian.xyz/intel/asx/`. It answers three questions Cascade's "Follow the Money" needs:

1. What is an ASX-listed company's share price now? (`/price`, the Telegraph intent `STOCK_PRICE_ASX_EQUITY`)
2. Where is the S&P/ASX 200 now? (`/index`, the market benchmark)
3. How far did a company's shares move after a dated event, against the market? (`/reaction`, historical share-price reactions)

| Miner slug | Telegraph intent | Base URL | Endpoint | Handler |
|---|---|---|---|---|
| `truvian-asx-price` | `STOCK_PRICE_ASX_EQUITY` | `https://truth.truvian.xyz/intel/asx` | `GET /price?ticker=BHP` | `asxPrice(input)` |
| (direct call) | none | same | `GET /index` | `asxIndex(input)` |
| (direct call) | none | same | `GET /reaction?ticker=WOW&date=2026-12-14&windows=1,5,20` | `asxReaction(input)` |

Files:

- `src/live/asx.ts`: code parsing, name resolution, the trading calendar, the quote readers, the median, the daily histories and the reaction.
- `telegraph/truvian-asx-price-miner.yaml`: the miner descriptor (input `ticker`, scored output `price_aud`). The app serves a byte-identical copy at `/intel/yaml/truvian-asx-price-miner-<sha12>.yaml` from `telegraph/served/`.
- `src/scripts/test-live.ts`: offline tests (codes, names, the Sydney clock and the calendar, the served YAML) and, with `LIVE=1`, live prices, a name lookup, the index, the Woolworths reaction and the Medibank trading halt.

## `/price`: the current share price

**Input.** `ticker`: an ASX code written `BHP`, `ASX:BHP`, `BHP.AX`, `BHP AU`, `$BHP` or `BHP Group Limited (ASX:BHP)`, or a company name (`Woolworths`, `qantas`). Three capitals, or any marked form, are taken as a code. Anything else is tried both ways: as a code on the ASX's own company listing first, then as a name with TradingView's Australian screener (largest listing first) and then Yahoo Finance's search. `XJO`, `^AXJO` and `S&P/ASX 200` are the index, which `/price` refuses with HTTP 400 and `/index` serves.

**Method.** Four market data services, each with its own feed, are read in parallel:

| Service | What is read |
|---|---|
| ASX | `asx.api.cmfyapp.com/asx-research/1.0/companies/{CODE}/header`, the API asx.com.au company pages call (`priceLast`, `priceChange`) |
| CNBC | `quote.cnbc.com` restQuote, symbol `{CODE}-AU` (`last`, `previous_day_closing`, `currencyCode` must be AUD) |
| Yahoo Finance | `query1.finance.yahoo.com/v8/finance/chart/{CODE}.AX` (`regularMarketPrice`, `chartPreviousClose`) |
| TradingView | `scanner.tradingview.com/australia/scan`, symbol `ASX:{CODE}` (`close`, currency must be AUD) |

`price_aud` is the median. A service more than 1% from the first-pass median is dropped and the median taken again. The previous close is reported only where at least two services agree on it within 0.2%. All four carry quotes delayed about 20 minutes during trading and the closing price after the close.

**Market status.** The answer says whether the price is a live (delayed) trade, a pre-open price, a closing-auction price or the close. It works this out from the clock in Sydney and the ASX trading calendar: normal trading 09:59:45 to 16:00, closing auction to about 16:11, early close at 14:10 on 24 and 31 December, and the 2026-27 public holidays. Holidays are loaded through 31 December 2027, and the note says so for later dates.

**Output.** `price_aud` (scored), `last_price` (the same), `company`, `previous_close_aud`, `day_change_pct`, `market_status`, `market_status_note`, `as_of`, `sources` (each service's own price), `dropped`, `missed` (with the reason), `resolved_from` (how a name became a code), `method`, `answer` and `brief`.

**Errors.** HTTP 400 for input that is neither a code nor a name, and for the index. HTTP 404 for a code no service quotes (`ZZZ`). HTTP 502 when no service answered.

Real response, read 23 Dec 2026 at 18:56 AEDT (after the close), in 637 ms:

```json
{
  "answer": "ASX:BHP (BHP GROUP LIMITED) last traded at A$57.81 a share, its latest closing price: the median of 4 market data services read live (ASX 57.81, CNBC 57.81, Yahoo Finance 57.81, TradingView 57.81). Previous close A$57.55, so up 0.45% on the day. Market: the ASX has closed for the day, so prices are closing prices (Wed 23/12/2026 18:56 AEDT).",
  "brief": "ASX:BHP A$57.81",
  "asx_code": "BHP",
  "price_aud": 57.81,
  "previous_close_aud": 57.55,
  "day_change_pct": 0.45,
  "market_status": "closed",
  "sources": [{ "name": "ASX", "value": 57.81 }, { "name": "CNBC", "value": 57.81 }, { "name": "Yahoo Finance", "value": 57.81 }, { "name": "TradingView", "value": 57.81 }],
  "dropped": [],
  "missed": []
}
```

By name, `?ticker=Woolworths` gave `"asx_code": "WOW"`, `"price_aud": 36.49` and `"resolved_from": "\"Woolworths\" resolved to ASX:WOW, Woolworths Group Ltd (TradingView's search)"` in 351 ms.

## `/index`: the S&P/ASX 200

Returns `level_points`: the median of the ASX (`XJO`), CNBC (`.AXJO`) and Yahoo Finance (`^AXJO`), with the previous close and the day's change. On 23 Dec 2026 it read 8968.50 points on all three services, up 0.88% from 8890.60.

## `/reaction`: how a share moved after a dated event

**Input.** `ticker` (as for `/price`), `date` (`YYYY-MM-DD`, the day the news became public, 2017 or later and not in the future), `windows` (trading days after the event, default `1,5,20`, each 0 to 60) and an optional `note`.

**Method.**

- The base is the last close before `date`. Day 0 is the first trading day on or after `date`.
- Each window gives the close and the return from the base (`return_pct`), the S&P/ASX 200's return over the same days (`index_return_pct`) and the difference between them (`market_adjusted_pct`).
- `market_value_change_aud_m` is the price change times the shares on issue today. The share count is estimated as the ASX's market capitalisation divided by its last price.
- Daily closes come from two histories, CNBC's chart service and Yahoo Finance's chart API. Where both hold a date they must agree within 0.5%, or the reaction is refused rather than averaged. Dates held by only one history are flagged.

**Trading halts.** Companies hit by a cyber incident often ask for a trading halt. On a halted day the histories carry the last trade forward with zero volume, which looks like a 0% move. The reaction reads volume from both histories. A day with no shares traded is marked `traded: false` and listed in `no_trade_days`. When day 0 had no trades, the answer leads with `first_trade`, the first day the shares traded again.

Real results, read 23 Dec 2026:

| Event | Result |
|---|---|
| Woolworths (WOW), second intrusion on 8 Dec 2026; `date=2026-12-14` | 14 Dec close A$37.32, −4.72% from A$39.17 on 11 Dec. Index −0.10%, so −4.62% market-adjusted, about A$2,236m of market value. After 5 trading days (21 Dec): −7.84% (−7.85% market-adjusted). CNBC and Yahoo agree. |
| Medibank (MPL), cyber incident disclosed 13 Oct 2022 | No trades on 13 and 14 Oct (trading halt). First trade 17 Oct at A$3.40, −3.41% from A$3.52 (−3.66% market-adjusted). Halted again 20 to 25 Oct. After 20 trading days (10 Nov): −20.74% (−25.50% market-adjusted). |
| Latitude Financial (LFS), cyber incident disclosed 16 Mar 2023 | No trades 16 to 21 Mar (trading halt). First trade 22 Mar at A$1.12, −7.05% from A$1.205 (−6.30% market-adjusted). |

Every answer ends with this caveat: "A price move around a date shows what the market did, not why: other news on the same days can move it too."

## Limitations

- **Delayed quotes.** Prices are about 20 minutes delayed during trading. There is no real-time ASX feed here.
- **Not every security.** Equities and ETFs are covered. Options, warrants and bonds are not.
- **Holiday calendar.** It runs through 31 December 2027 and must be extended after that. The note flags later dates.
- **Share count is today's.** Market-value changes use the number of shares on issue now, which differs from the count on the event date after raisings or buy-backs. The answer says "at today's share count".
- **Short histories.** CNBC's daily history reaches back about three years, so older events rest on Yahoo Finance alone and are flagged "some dates held by one history only".
- **Zero-volume days.** For a very illiquid stock, a day with no trades can be a quiet day rather than a halt. The answer says "no shares traded" and does not claim a halt was announced.
- **Market-adjusted is a simple difference.** It is the share's return minus the index's, not a fitted event-study model.
- **Terms of use.** The services are public web endpoints. Their terms govern commercial use. A paid licence would be needed for redistribution at scale.

## Calling it through Telegraph

```text
telegraph_ask  intent=STOCK_PRICE_ASX_EQUITY  params={"ticker":"BHP"}
telegraph_ask_miner  miner=truvian-asx-price  intent=STOCK_PRICE_ASX_EQUITY  params={"ticker":"WOW"}
```

Direct HTTP (no key):

```bash
curl 'https://truth.truvian.xyz/intel/asx/price?ticker=BHP'
curl 'https://truth.truvian.xyz/intel/asx/index'
curl 'https://truth.truvian.xyz/intel/asx/reaction?ticker=MPL&date=2022-10-13&windows=1,5,20'
```
