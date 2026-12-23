# News: `NEWS_SEARCH_GENERAL` and `NEWS_HEADLINES_GENERAL`

One module, `src/live/news.ts`, runs two Telegraph miners from one set of keyless news feeds:

| Miner slug | Telegraph intent | Base URL | Endpoint | Handler |
|---|---|---|---|---|
| `truvian-news-search` | `NEWS_SEARCH_GENERAL` | `https://truth.truvian.xyz/intel/news` | `GET\|POST /intel/news/search?query=...` | `newsSearch(input)` |
| `truvian-news-headlines` | `NEWS_HEADLINES_GENERAL` | `https://truth.truvian.xyz/intel/headlines` | `GET\|POST /intel/headlines/list?topic=...` | `newsHeadlines(input)` |

For Cascade, these give continuous discovery of Australian cyber incidents and their developments: `newsSearch` answers "what is the latest coverage of X", and `newsHeadlines` gives the current headline list for a topic or a region.

## What it does

Both handlers read several feeds at once, merge the items, de-duplicate them by normalised title, keep only items inside a stated time window, and order the rest newest first.

Feeds read:

- **Google News RSS search** (`https://news.google.com/rss/search?q=<query> when:<N>d&hl=..&gl=..&ceid=..`). Locale is `hl=en-AU&gl=AU&ceid=AU:en` when the query names Australia, an Australian place or an Australian organisation (a word list in `AU_WORDS` in the module), otherwise `hl=en-US&gl=US&ceid=US:en`. `when:1d`, `when:7d` and `when:30d` are used to restrict the feed.
- **Google News RSS top stories** (`https://news.google.com/rss?hl=..&gl=..&ceid=..`) for region headlines.
- **Bing News RSS** (`https://www.bing.com/news/search?q=<query>&format=rss&setmkt=<en-AU|en-US>&setlang=...`). Bing's `<link>` is a `bing.com/news/apiclick.aspx?...&url=<article>` redirect; the handler takes the article URL from the `url` parameter. Bing gives the outlet in `<News:Source>`; where that is missing the outlet is derived from the article's domain.
- **ABC News (Australia) RSS**: Top Stories (`https://www.abc.net.au/news/feed/45910/rss.xml`) and Just In (`https://www.abc.net.au/news/feed/51120/rss.xml`), and **Guardian Australia RSS** (`https://www.theguardian.com/au/rss`). These are general news feeds with no search endpoint, so for topic searches an item is kept only when every significant query word appears in its headline or summary. For the Australia region headline list the ABC feeds are used unfiltered.
- **Hacker News (Algolia)** (`https://hn.algolia.com/api/v1/search_by_date?...`) for queries that mention technology, cyber or security terms (a regex, `TECH_RE`, in the module). The URL is the linked article, or the HN discussion item for text posts.

A query is treated as Australian when it contains one of the words in `AU_WORDS` (for example `australia`, `nsw`, `sydney`, `woolworths`, `australia post`, `qantas`, `telstra`, `medibank`, `wesfarmers`, `home affairs`, `asic`, `asx`, `nab`, `bunnings`, `kmart`). A headlines `topic` is treated as a **region** only when the whole topic (optionally followed by "news" or "headlines") is a region name: Australia, New Zealand, United States, United Kingdom, Canada, India, Ireland, Singapore or South Africa. Anything else is a topic.

### Windows and widening

| Handler | Default window | Widened to | When |
|---|---|---|---|
| `newsSearch` | `past 7 days` | `past 30 days` | fewer than 3 items after de-duplication |
| `newsHeadlines` | `past 24 hours` | `past 7 days` | fewer than 3 items after de-duplication |

The response says which window was used (`window`), whether it was widened (`window_widened`), the exact bounds (`window_start`, `window_end`) and, when widened, the answer says so ("Only 0 items fell in the past 7 days, so the window was widened to the past 30 days."). Google News is re-queried with the wider `when:` operator; the other feeds are filtered locally.

### Ordering, de-duplication and publishers

- Items are ordered **newest first** by publication time (UTC), then by headline, then URL, so the order is stable for identical upstream data.
- Duplicates are detected by a normalised title (lower-case, accents removed, `&` read as `and`, punctuation and spacing removed). When two feeds carry the same story, the item with a **direct article URL** is kept over a Google redirect; then the newer item; then the feed earlier in the list above.
- Google News titles carry a ` - Publisher` suffix, which is removed for display. Google News `<source>` is the publisher name; known variants are mapped to one display name (for example `ABC News & Headlines – Australian Broadcasting Corporation` and `ABC (Australian Broadcasting Corporation) on MSN` both become `ABC News`; `SBS` becomes `SBS News`; `X on MSN` becomes `X`). Unknown names are kept as given.
- **Google News article links are Google redirect URLs** (`https://news.google.com/rss/articles/...`). They are kept as given and marked `link_type: "google_news_redirect"`. They are not resolved, because resolving them means following Google's consent and redirect pages. All other links are the article URL the feed gave (`link_type: "direct"`).
- Every item keeps its publisher, its publication time in UTC and the feed it came from.

### Relevance and the answer

`newsSearch` cites up to five items, chosen from **every item in the window** (not only the 25 newest shown in `items`). It scores each item lexically against the query words, with coverage first so that a story about the queried entity is not pushed out by a generic story that merely shares two query words:

- +50 for each distinct query word that appears in the headline; +50 more when every query word appears in the headline;
- +40 when the first query word (the subject, e.g. `medibank` or `qantas`) appears in the headline;
- +100 if the whole query appears as a phrase in the headline (+40 when only in the summary);
- +40 if the first pair of adjacent query words appears in the headline, +25 for any other pair (+15 / +10 when only in the summary);
- +10 for each query word in the headline, +4 when only in the summary.

Query words match whole words in the normalised headline: a word of four or more letters also matches its common inflections (`breach` matches `breaches`, `hack` matches `hacked`), a word of five or more letters also matches a longer word starting with it (`australia` matches `australian`, `cyber` matches `cyberattack`, `qantas` matches `qantaslink`), and shorter words match only themselves (`post` does not match `postal`, `data` does not match `databases`, `us` does not match `business`). The cited items are the highest-scoring ones, newest first on ties, taking one per outlet before a second from the same outlet; items sharing no word with the query are not cited unless no item shares one. The chosen items are listed most relevant first.

The answer then attributes each cited headline to its outlet with the UTC date, for example `ABC News reported on 22 Dec 2026 that Coles trumpets sales boost as losses mount for Woolworths`, and states that these are headlines as published by each outlet, not claims verified by this service. Question and exclamation headlines are written as `Publisher published on 22 Dec 2026 the headline "..."`.

`newsHeadlines` lists the newest 10 items after de-duplication in order; `headlines` and `urls` are aligned, `top_headline` is `headlines[0]` as written. Its answer leads with the top headline and the next four with outlet and date.

### Empty results, failures and status codes

- `400` (`LiveInputError`): missing, empty, punctuation-only, control-character or over-long input (`query` at most 200 characters, `topic` at most 120).
- `200` with an empty result: a valid query for which the feeds answered but returned no items in the window. `answer` says no coverage was found in the window and that this is an empty result from those feeds, not a finding that the event did not happen. `result_count` is 0 and `sources` is `[]` for search; `headlines` and `urls` are `[]` and `top_headline` is `null` for headlines.
- `502` (`LiveUpstreamError`): **no** feed could be read (every request failed, timed out or was refused). A source that fails while others answer does not fail the request: it is listed in the source status array with its error (for example `rate limited (HTTP 429)` or `blocked (HTTP 403)`) and the answer says which feeds could not be read.
- `404` is never returned by these handlers: there is no entity lookup that can be "not found"; no items is an empty 200 and no source answering is a 502.
- Google News rate-limits bursts with HTTP 429. Google News requests are spaced at least 1.5 s apart across concurrent calls and retried after 2 s and then 4 s before being reported as rate limited. Results are cached for 5 minutes per query.
- Determinism: for identical upstream data the response fields are identical except `read_at`, `window_end` (which equals `read_at`) and `window_start` (which is 7, 30, 1 or 7 days before `read_at` as the window applies). There is no randomness; ordering is fully specified above. The 5-minute cache returns the exact earlier response, including its `read_at`.

## Calling it

`GET` or `POST`; query-string parameters, or JSON body fields for `POST`. For `newsSearch` the primary parameter is `query` (aliases accepted: `q`, `topic`, `question`, `search`). For `newsHeadlines` it is `topic` (aliases: `query`, `q`, `region`, `subject`).

```
GET https://truth.truvian.xyz/intel/news/search?query=Woolworths%20cyber%20attack
GET https://truth.truvian.xyz/intel/headlines/list?topic=Australia%20cyber%20security
POST https://truth.truvian.xyz/intel/news/search   {"query": "Australia Post data breach"}
POST https://truth.truvian.xyz/intel/headlines/list  {"topic": "Australia"}
```

The module exports `newsSearch(input)` and `newsHeadlines(input)`, each taking a plain input object and returning the response object, throwing `LiveInputError` (400) or `LiveUpstreamError` (502) from `src/live/common.ts`.

## Inputs

| Handler | Field | Type | Required | Limits | Notes |
|---|---|---|---|---|---|
| `newsSearch` | `query` | string | yes | 1–200 chars, letters or digits somewhere | Topic, entity or event. Whitespace collapsed. |
| `newsHeadlines` | `topic` | string | yes | 1–120 chars, letters or digits somewhere | A region name or a topic. |

## Outputs: `newsSearch` (`NEWS_SEARCH_GENERAL`)

Telegraph answer fields are marked ★ (these are the fields in `intent_mapping`).

| Field | Type | Meaning |
|---|---|---|
| ★ `answer` | string | Latest coverage as attributed headline facts with outlet and date, then the caveat, item/outlet counts, feeds read, widening note and any failed feeds. |
| ★ `brief` | string | One plain sentence, at most 80 characters, e.g. `"Woolworths cyber attack": 102 items, 48 outlets (past 7 days)`. |
| ★ `result_count` | integer | Number of distinct outlets the answer cites (equals the number of distinct publishers in `cited`). |
| ★ `sources` | string[] | URLs of the cited items, in citation order. Google News redirect URLs where the feed gave one. |
| `query` | string | The cleaned query. |
| `cited` | object[] | The cited items, most relevant first: `title`, `publisher`, `published_at` (ISO UTC), `url`. Drawn from every item in the window, so a cited item can be older than the 25 newest shown in `items`. |
| `items` | object[] | Up to 25 newest merged items, newest first: `title`, `url`, `publisher`, `published_at` (ISO UTC), `link_type` (`direct` or `google_news_redirect`), `feed`, `snippet` (plain-text summary from the feed, at most 280 chars, or `null`). |
| `item_count` | integer | Items in the window after de-duplication. |
| `outlet_count` | integer | Distinct publishers among all items in the window. |
| `window` | string | `past 7 days` or `past 30 days`. |
| `window_widened` | boolean | True when the 7-day pass found fewer than 3 items and the window was widened to 30 days. |
| `window_start`, `window_end` | string | ISO UTC bounds actually applied; `window_end` equals `read_at`. Items later than one hour after `read_at` are excluded. |
| `locale` | string | Google News locale used: `en-AU` or `en-US`. |
| `method` | string | Which feeds were queried, with locale, market and window, and how items were merged. |
| `source_checks` | object[] | One entry per feed request: `name`, `feed`, `url` (the exact request URL), `status` (`ok`, `rate limited (HTTP 429)`, `blocked (HTTP 403)`, `HTTP <n>`, `timeout`, `network error: ...`, `unreadable response: ...`), `items_returned`, `items_in_window`. When the window is widened there are two Google News entries (the 7-day and 30-day requests). |
| `read_at` | string | ISO UTC time the feeds were read. |

## Outputs: `newsHeadlines` (`NEWS_HEADLINES_GENERAL`)

Telegraph answer fields are marked ★.

| Field | Type | Meaning |
|---|---|---|
| ★ `topic` | string | The cleaned topic as given. |
| ★ `headlines` | string[] | Up to 10 headline titles, newest first, publisher suffix removed. |
| ★ `urls` | string[] | Source URLs in the same order as `headlines`. |
| ★ `window` | string | `past 24 hours` or `past 7 days`. |
| ★ `top_headline` | string \| null | `headlines[0]` as written; `null` when no headline was found. |
| `answer` | string | Top headline and the next four with outlet and date, then counts, feeds, caveat, widening note and any failed feeds. |
| `brief` | string | One plain sentence, at most 80 characters: `Top: <top_headline>` (or `No headlines for "<topic>" in past 7 days`). |
| `window_widened` | boolean | True when the 24-hour pass found fewer than 3 items and the window was widened to 7 days. |
| `window_start`, `window_end` | string | ISO UTC bounds actually applied. |
| `kind` | string | `region` or `topic`. |
| `region` | string \| null | Region code (`AU`, `NZ`, `US`, `GB`, `CA`, `IN`, `IE`, `SG`, `ZA`) when `kind` is `region`, else `null`. |
| `locale` | string | Google News locale used, e.g. `en-AU`. |
| `items` | object[] | The listed headlines with `title`, `url`, `publisher`, `published_at`, `link_type`, `feed`, `snippet` (same shape as `newsSearch.items`). |
| `item_count` | integer | Items in the window after de-duplication. |
| `outlet_count` | integer | Distinct publishers among all items in the window. |
| `method` | string | Which feeds were queried and how the list was formed. |
| `sources` | object[] | One entry per feed request (same shape as `source_checks`). For `newsHeadlines` this array holds the per-feed status; for `newsSearch` the `sources` field is the cited-URL list required by the intent and per-feed status is in `source_checks`. |
| `read_at` | string | ISO UTC time the feeds were read. |

## Example requests and captured responses

All five examples below were captured live on 2026-12-23 between 08:06 and 08:07 UTC (re-captured after the citation ranking was changed to put coverage of the query words first; the earlier capture at 07:41–07:42 UTC was checked against the same feeds and matched). The `items` array in each response is trimmed to the first 2 or 3 entries to keep this document readable (the count is stated in each heading); every other field is exactly as returned. Google News redirect URLs are long by nature and are shown whole.

### 1. `GET /intel/news/search?query=Woolworths cyber attack`

`items` trimmed from 25 to 2.

```json
{
  "answer": "Latest coverage on \"Woolworths cyber attack\" (past 7 days): Adelaide Now reported on 23 Dec 2026 that $360m sales bonanza for Coles after Woolworths cyber attack; https://thepoint.com.au/ reported on 21 Dec 2026 that The Woolworths cyber attack proves a supermarket duopoly is not a national security plan; ABC News reported on 21 Dec 2026 that Remote SA residents travel hours to buy food after Woolworths cyber attack; eia.media published on 21 Dec 2026 the headline \"What’s the latest on the Woolworths cyber-attack and how is Coles coping with pre-Christmas demand?\"; Ticker News reported on 20 Dec 2026 that Woolworths cyber attack leaves shelves empty before Christmas. These are headlines as published by each outlet, not claims verified by this service. 100 items from 6 feeds (Google News RSS, Bing News RSS, ABC News RSS (Top Stories), ABC News RSS (Just In), Guardian Australia RSS, Hacker News (Algolia)) after de-duplication by normalised title, from 48 distinct outlets, newest first. Google News article links are Google redirect URLs; other links are the article URLs the feeds gave.",
  "brief": "\"Woolworths cyber attack\": 100 items, 48 outlets (past 7 days)",
  "query": "Woolworths cyber attack",
  "result_count": 5,
  "sources": [
    "https://news.google.com/rss/articles/CBMi4AFBVV95cUxPbDdnWWEtY3dycHM4MmdEN290MUNlR1hDVlZhb0dCVGNlYmRJcGVjNF9ZSGJxbWN0LUpkT002WlBpZDZydG5VaHMyQnNaUTBVSVd1cjBWaXdaZ1NFMmlPTjNTYnNIRGRHQi1nRnY5dHQwMDVUR2lTUTQyS1cxTG9nLTItQkJVOEdrRUNhTV85bHRUUUlHV2FIZXh1R01hSjNVMGhKMkJ5U2pGVHdwdHB2aVRYM05CSGpmeUpRcVZJeGtLeW0yeXNpXzNWWE1JODlFTndmaWtVQU51aFlRUkRxcQ?oc=5",
    "https://news.google.com/rss/articles/CBMixwFBVV95cUxONVRFQmtrNlZWZ1J0ZmtLcm15SDBoTWM3M25LanJoYVp2NUdFZ2lHeWRIUXVHQUNjbG0wTXM2emhMNEJDbDVnVUVKWk44X2o4VzY5Rm1BVE5admRXVFFBUXlfUVZkQWdoOWpuaHBZaWVTQnVrai1lZ1dnaldnSUNqY3lWUW5UOHB3VVh6Z0pjVnc1dlctOFhINWZZQ1dwNWxLSWRNZERHVnF6OFBmTDdaRC1GeUk2SkZ6Vnp4U2Q2VVlBLXI5bWRV?oc=5",
    "https://news.google.com/rss/articles/CBMipwFBVV95cUxPY3hWeHB4ZWdsdXF5a3pCaV9aLXkwUEhJRm15eUFnS3psUHJlMEFDdjd6WHVDTDFKcmx2cUxnQ2V6WTAteXdyXzZ0RXdGSEdWYXFfYTRVNDdNWTU1dlVyd2dVTm5aU0lqTW96alU3MWxNSUQzSGNXNVAzWFF2Wi1TdFd2cTN5NGswUVFmYnl0Q3E1THlHWDhucTI2cWVpRHBselB3N2UzMA?oc=5",
    "https://news.google.com/rss/articles/CBMiuAFBVV95cUxPOHh0MGs4Szd5UFBfSDgxbHUxSnh2RjNzaE82UHN0NEpNX1c0Y0ZIZnA4eFFUM3BfeHhnTHRiUzZxYjRZdGRkMVgyOXlhbWF0NTZmTW1hQmxFclpNc2RmRVphelJiRUhrTWNTaUltcXNmd044dE8xVjB3Wmh2SFd3VUNmUl8zRWJ0cUZZTVBpYW9rTDg1UGYtMG9UMEpkODlWXzRSc1c1TEdSVEpCd29qZElnbkQ2eEll?oc=5",
    "https://news.google.com/rss/articles/CBMikwFBVV95cUxPMV9ySHh2Q0hOX2ptMFp2aU1kRTVicmwyaDZ6dVowTXdTSG9jQ2MyZkVGd2NQeGpJRnRqYVZwNjRVMFdGcy1xVDJic3dkbkdHdjR6UUtlYUh2WGx0WnNCUmtHNV84Q19ZTzNLelZwMjhIVUhhY3VGX0ctSUhmNWUyNGhPRDhEOVVFYWZtSmx4aEVjMDA?oc=5"
  ],
  "cited": [
    {
      "title": "$360m sales bonanza for Coles after Woolworths cyber attack",
      "publisher": "Adelaide Now",
      "published_at": "2026-12-23T04:30:00.000Z",
      "url": "https://news.google.com/rss/articles/CBMi4AFBVV95cUxPbDdnWWEtY3dycHM4MmdEN290MUNlR1hDVlZhb0dCVGNlYmRJcGVjNF9ZSGJxbWN0LUpkT002WlBpZDZydG5VaHMyQnNaUTBVSVd1cjBWaXdaZ1NFMmlPTjNTYnNIRGRHQi1nRnY5dHQwMDVUR2lTUTQyS1cxTG9nLTItQkJVOEdrRUNhTV85bHRUUUlHV2FIZXh1R01hSjNVMGhKMkJ5U2pGVHdwdHB2aVRYM05CSGpmeUpRcVZJeGtLeW0yeXNpXzNWWE1JODlFTndmaWtVQU51aFlRUkRxcQ?oc=5"
    },
    {
      "title": "The Woolworths cyber attack proves a supermarket duopoly is not a national security plan",
      "publisher": "https://thepoint.com.au/",
      "published_at": "2026-12-21T23:32:09.000Z",
      "url": "https://news.google.com/rss/articles/CBMixwFBVV95cUxONVRFQmtrNlZWZ1J0ZmtLcm15SDBoTWM3M25LanJoYVp2NUdFZ2lHeWRIUXVHQUNjbG0wTXM2emhMNEJDbDVnVUVKWk44X2o4VzY5Rm1BVE5admRXVFFBUXlfUVZkQWdoOWpuaHBZaWVTQnVrai1lZ1dnaldnSUNqY3lWUW5UOHB3VVh6Z0pjVnc1dlctOFhINWZZQ1dwNWxLSWRNZERHVnF6OFBmTDdaRC1GeUk2SkZ6Vnp4U2Q2VVlBLXI5bWRV?oc=5"
    },
    {
      "title": "Remote SA residents travel hours to buy food after Woolworths cyber attack",
      "publisher": "ABC News",
      "published_at": "2026-12-21T07:30:25.000Z",
      "url": "https://news.google.com/rss/articles/CBMipwFBVV95cUxPY3hWeHB4ZWdsdXF5a3pCaV9aLXkwUEhJRm15eUFnS3psUHJlMEFDdjd6WHVDTDFKcmx2cUxnQ2V6WTAteXdyXzZ0RXdGSEdWYXFfYTRVNDdNWTU1dlVyd2dVTm5aU0lqTW96alU3MWxNSUQzSGNXNVAzWFF2Wi1TdFd2cTN5NGswUVFmYnl0Q3E1THlHWDhucTI2cWVpRHBselB3N2UzMA?oc=5"
    },
    {
      "title": "What’s the latest on the Woolworths cyber-attack and how is Coles coping with pre-Christmas demand?",
      "publisher": "eia.media",
      "published_at": "2026-12-21T05:45:55.000Z",
      "url": "https://news.google.com/rss/articles/CBMiuAFBVV95cUxPOHh0MGs4Szd5UFBfSDgxbHUxSnh2RjNzaE82UHN0NEpNX1c0Y0ZIZnA4eFFUM3BfeHhnTHRiUzZxYjRZdGRkMVgyOXlhbWF0NTZmTW1hQmxFclpNc2RmRVphelJiRUhrTWNTaUltcXNmd044dE8xVjB3Wmh2SFd3VUNmUl8zRWJ0cUZZTVBpYW9rTDg1UGYtMG9UMEpkODlWXzRSc1c1TEdSVEpCd29qZElnbkQ2eEll?oc=5"
    },
    {
      "title": "Woolworths cyber attack leaves shelves empty before Christmas",
      "publisher": "Ticker News",
      "published_at": "2026-12-20T23:22:10.000Z",
      "url": "https://news.google.com/rss/articles/CBMikwFBVV95cUxPMV9ySHh2Q0hOX2ptMFp2aU1kRTVicmwyaDZ6dVowTXdTSG9jQ2MyZkVGd2NQeGpJRnRqYVZwNjRVMFdGcy1xVDJic3dkbkdHdjR6UUtlYUh2WGx0WnNCUmtHNV84Q19ZTzNLelZwMjhIVUhhY3VGX0ctSUhmNWUyNGhPRDhEOVVFYWZtSmx4aEVjMDA?oc=5"
    }
  ],
  "items": [
    {
      "title": "Woolworths offers rewards boost after cyber attack",
      "url": "https://news.google.com/rss/articles/CBMioAFBVV95cUxObTZ4YlZ3TlQtanB2em1lMV9VTmdFS193a295UGlFdlFnT1hDUTZrdlJlZXZnc0RKMmx1bnRodS1feVphaklkQ0d2ckIxQ3NIc2UydEZoVVdjZi1iWnNiYzVMWWNSVVEtQ3dSVExLYy01Rm5pb2tFT2ZVd01OenRMdjFldUw3UmxoRm1NSXpMMzk1MWx2cUFBbzZVeGVjVUxD?oc=5",
      "publisher": "7NEWS",
      "published_at": "2026-12-23T06:56:21.000Z",
      "link_type": "google_news_redirect",
      "feed": "Google News RSS",
      "snippet": null
    },
    {
      "title": "Australia cyberattack a boon for Woolworths supermarket rival Coles",
      "url": "https://news.google.com/rss/articles/CBMiS0FVX3lxTE1peEhwOFROc29acjV1YlJSb3QzNHF2ZndLd1RUX2p6XzBuMHBzb01tWmxOQktlQ2s4Y2tHMHljYkk5WWcxMV9ub2JSbw?oc=5",
      "publisher": "AFP.com",
      "published_at": "2026-12-23T06:32:26.000Z",
      "link_type": "google_news_redirect",
      "feed": "Google News RSS",
      "snippet": null
    }
  ],
  "item_count": 100,
  "outlet_count": 48,
  "window": "past 7 days",
  "window_widened": false,
  "window_start": "2026-12-16T08:06:38.371Z",
  "window_end": "2026-12-23T08:06:38.371Z",
  "locale": "en-AU",
  "method": "Google News RSS search (en-AU, when:7d) because the query concerns Australia; Bing News RSS (market en-AU); ABC News RSS (Top Stories, Just In) and Guardian Australia RSS, filtered to items containing every significant query word; Hacker News Algolia search; merged, de-duplicated by normalised title, ordered newest first, restricted to the past 7 days (widened from past 7 days when fewer than 3 items were found: no).",
  "source_checks": [
    {
      "name": "Google News RSS",
      "feed": "Google News RSS",
      "url": "https://news.google.com/rss/search?q=Woolworths%20cyber%20attack%20when%3A7d&hl=en-AU&gl=AU&ceid=AU%3Aen",
      "status": "ok",
      "items_returned": 100,
      "items_in_window": 100
    },
    {
      "name": "Bing News RSS",
      "feed": "Bing News RSS",
      "url": "https://www.bing.com/news/search?q=Woolworths%20cyber%20attack&format=rss&setmkt=en-AU&setlang=en-AU",
      "status": "ok",
      "items_returned": 2,
      "items_in_window": 2
    },
    {
      "name": "ABC News RSS (Top Stories)",
      "feed": "ABC News RSS (Top Stories)",
      "url": "https://www.abc.net.au/news/feed/45910/rss.xml",
      "status": "ok",
      "items_returned": 1,
      "items_in_window": 1
    },
    {
      "name": "ABC News RSS (Just In)",
      "feed": "ABC News RSS (Just In)",
      "url": "https://www.abc.net.au/news/feed/51120/rss.xml",
      "status": "ok",
      "items_returned": 1,
      "items_in_window": 1
    },
    {
      "name": "Guardian Australia RSS",
      "feed": "Guardian Australia RSS",
      "url": "https://www.theguardian.com/au/rss",
      "status": "ok",
      "items_returned": 2,
      "items_in_window": 2
    },
    {
      "name": "Hacker News (Algolia)",
      "feed": "Hacker News (Algolia)",
      "url": "https://hn.algolia.com/api/v1/search_by_date?query=Woolworths%20cyber%20attack&tags=story&hitsPerPage=30&numericFilters=created_at_i%3E1795421198",
      "status": "ok",
      "items_returned": 7,
      "items_in_window": 3
    }
  ],
  "read_at": "2026-12-23T08:06:38.371Z"
}
```

### 2. `GET /intel/news/search?query=Australia Post data breach`

`items` trimmed from 25 to 2. Note that most Australia Post coverage was published 8–14 December 2026, before the 7-day window, so few in-window items are specifically about Australia Post; the other cited items are Australia data-breach stories the feeds returned for the query. The two items that name Australia Post and "data breach" (Man of Many, Sydney Times) are cited first, in that order: Man of Many has the whole phrase in its headline, Sydney Times names the subject and more of the query words.

```json
{
  "answer": "Latest coverage on \"Australia Post data breach\" (past 7 days): Man of Many published on 16 Dec 2026 the headline \"Australia Post Data Breach: How Much Is Our Personal Data Really Worth?\"; Sydney Times reported on 22 Dec 2026 that Australia Post Details Major Cyber Breach Impacting 5.3 Million Customers and Staff; 7NEWS reported on 23 Dec 2026 that Australian Petbarn customers sent warning after data breach involving PayPal and IP addresses; eSecurity Planet reported on 22 Dec 2026 that Rolex Australia Warns Customers After Data Breach Exposes Personal Information; Tech Business News reported on 21 Dec 2026 that Australia’s Growing Data Breach Risks Raise Questions About Personal Information Exposure. These are headlines as published by each outlet, not claims verified by this service. 61 items from 6 feeds (Google News RSS, Bing News RSS, ABC News RSS (Top Stories), ABC News RSS (Just In), Guardian Australia RSS, Hacker News (Algolia)) after de-duplication by normalised title, from 50 distinct outlets, newest first. Google News article links are Google redirect URLs; other links are the article URLs the feeds gave.",
  "brief": "\"Australia Post data breach\": 61 items, 50 outlets (past 7 days)",
  "query": "Australia Post data breach",
  "result_count": 5,
  "sources": [
    "https://www.msn.com/en-au/technology/general/australia-post-data-breach-how-much-is-our-personal-data-really-worth/ss-AA2jHrcB",
    "https://news.google.com/rss/articles/CBMiywFBVV95cUxQZ29mRzdyYWFtcGhnTzh3ZkxYckpUeUZhTHBkMmoyOU5LUlphTmZfdElGMTVkc2hXekRnU3Y4clBYWW5NT25Jb2pVNFhzRG9MMlU4U25SbUUxZmJMajd1VEFmRHB6aDZLd0hOQ2RHb0xWc1FUOVBqQjJxbzNhSENLbGo4LUNCZUhnelNLa2hoYUlzS3ZWdmtYeU9wTVFuUDl5UVRNc1pyYVVKZ01jYmxEYUdiNlVEVXRjUUx0ekdNWjBuMjdSVGNxeUtqTQ?oc=5",
    "https://news.google.com/rss/articles/CBMi2wFBVV95cUxNWl9RV01vcGwybzh3UHcwZkpDVmU2NjUwbVpVRFVidFg4UWJzXzhFOFVmVHNPMlhEOU9wVlhwVlk4YTZEQVZVeEhxTEd5a3Budkh6azlSSThHV2hfWFhhVDdGTnhTalB2dE1EWExHSmlCbmY3aG9CN3FGc2V2RUQxWG5WVnp1U1plTEg5Q3NUTUcxRXM0YUlHck5uVFpnaTFmaTltRWFpLVdidTZTWGlJTjI1bHBPVUVJYkhWN1V5YU5SU2s5ZktQRzdsc3FWdU8wczVzTTV5YTRUWGvSAeABQVVfeXFMTm45ajYxX3BGZkpJSXNhc0E1LUc0bmZXZmoyUjdlY1JIUnBvZzEtbkFUcTdTWlczLW5Sd0ttZ3BiaEtiaUtoTG1RLVNJVHlBV1FNMEd1ZUkxUndFSU9BVkU3aU1JODBDcWwwSnlzQXpBWENzT1d4OC1sUEVfblU4SXF1UjRkWVp6RDVWTVBNbXFTbmQxQkRlSmE1ckV6S2lnbDl3Zm5Oa1RpY2xEZ2l5bVZodmVad1hoRl9iR1JVTFg5Q2tEX2E4LVZyY2hqcGpJX2w5UWZ2Uzltajh5djhiT0Q?oc=5",
    "https://news.google.com/rss/articles/CBMikAFBVV95cUxOSGowSWpuN2hPdUZ2TDM5ek5BTUxPcFRRQVlYcmtpaHhldUp5SlJBS3hFZi02LVhCeVFMTUoxY3FmTkVpVUZSU3oxNmhxYWh6Sm1fVE11YldQQW1aa1U3VFRwLUdZSWwyUWM4Z1NsYWxtLWlOR05HbjR5WkdYaHpQLU9TYU9Cem1vVTFGVl9sM0g?oc=5",
    "https://news.google.com/rss/articles/CBMiwwFBVV95cUxORXNlYWgybXRCczU5Q3JSSHprM2k4WnA3cEJ3bUdCZk5sbk9UdkpZSmVGNTM4Z2xWVFNQdzhfc05wQTh3MUc4RF9DNzdZRWpiQkQ2S1FoZkFQZDBfZ29KLVdoVkk0dUdPdXNCbjdxTTRCN3h4ZUJsWExjd2ZIY1dPT3ByNnM2THNUZGN5Y1ZsUllQTkNZN0N2WVNhZjVKdEU3VkVrR3NpWjByU19VRjZHSjVWTXNFaXpGQzlKb2JaWkhCRHc?oc=5"
  ],
  "cited": [
    {
      "title": "Australia Post Data Breach: How Much Is Our Personal Data Really Worth?",
      "publisher": "Man of Many",
      "published_at": "2026-12-16T09:20:03.000Z",
      "url": "https://www.msn.com/en-au/technology/general/australia-post-data-breach-how-much-is-our-personal-data-really-worth/ss-AA2jHrcB"
    },
    {
      "title": "Australia Post Details Major Cyber Breach Impacting 5.3 Million Customers and Staff",
      "publisher": "Sydney Times",
      "published_at": "2026-12-22T11:31:08.000Z",
      "url": "https://news.google.com/rss/articles/CBMiywFBVV95cUxQZ29mRzdyYWFtcGhnTzh3ZkxYckpUeUZhTHBkMmoyOU5LUlphTmZfdElGMTVkc2hXekRnU3Y4clBYWW5NT25Jb2pVNFhzRG9MMlU4U25SbUUxZmJMajd1VEFmRHB6aDZLd0hOQ2RHb0xWc1FUOVBqQjJxbzNhSENLbGo4LUNCZUhnelNLa2hoYUlzS3ZWdmtYeU9wTVFuUDl5UVRNc1pyYVVKZ01jYmxEYUdiNlVEVXRjUUx0ekdNWjBuMjdSVGNxeUtqTQ?oc=5"
    },
    {
      "title": "Australian Petbarn customers sent warning after data breach involving PayPal and IP addresses",
      "publisher": "7NEWS",
      "published_at": "2026-12-23T04:51:00.000Z",
      "url": "https://news.google.com/rss/articles/CBMi2wFBVV95cUxNWl9RV01vcGwybzh3UHcwZkpDVmU2NjUwbVpVRFVidFg4UWJzXzhFOFVmVHNPMlhEOU9wVlhwVlk4YTZEQVZVeEhxTEd5a3Budkh6azlSSThHV2hfWFhhVDdGTnhTalB2dE1EWExHSmlCbmY3aG9CN3FGc2V2RUQxWG5WVnp1U1plTEg5Q3NUTUcxRXM0YUlHck5uVFpnaTFmaTltRWFpLVdidTZTWGlJTjI1bHBPVUVJYkhWN1V5YU5SU2s5ZktQRzdsc3FWdU8wczVzTTV5YTRUWGvSAeABQVVfeXFMTm45ajYxX3BGZkpJSXNhc0E1LUc0bmZXZmoyUjdlY1JIUnBvZzEtbkFUcTdTWlczLW5Sd0ttZ3BiaEtiaUtoTG1RLVNJVHlBV1FNMEd1ZUkxUndFSU9BVkU3aU1JODBDcWwwSnlzQXpBWENzT1d4OC1sUEVfblU4SXF1UjRkWVp6RDVWTVBNbXFTbmQxQkRlSmE1ckV6S2lnbDl3Zm5Oa1RpY2xEZ2l5bVZodmVad1hoRl9iR1JVTFg5Q2tEX2E4LVZyY2hqcGpJX2w5UWZ2Uzltajh5djhiT0Q?oc=5"
    },
    {
      "title": "Rolex Australia Warns Customers After Data Breach Exposes Personal Information",
      "publisher": "eSecurity Planet",
      "published_at": "2026-12-22T23:03:45.000Z",
      "url": "https://news.google.com/rss/articles/CBMikAFBVV95cUxOSGowSWpuN2hPdUZ2TDM5ek5BTUxPcFRRQVlYcmtpaHhldUp5SlJBS3hFZi02LVhCeVFMTUoxY3FmTkVpVUZSU3oxNmhxYWh6Sm1fVE11YldQQW1aa1U3VFRwLUdZSWwyUWM4Z1NsYWxtLWlOR05HbjR5WkdYaHpQLU9TYU9Cem1vVTFGVl9sM0g?oc=5"
    },
    {
      "title": "Australia’s Growing Data Breach Risks Raise Questions About Personal Information Exposure",
      "publisher": "Tech Business News",
      "published_at": "2026-12-21T11:51:47.000Z",
      "url": "https://news.google.com/rss/articles/CBMiwwFBVV95cUxORXNlYWgybXRCczU5Q3JSSHprM2k4WnA3cEJ3bUdCZk5sbk9UdkpZSmVGNTM4Z2xWVFNQdzhfc05wQTh3MUc4RF9DNzdZRWpiQkQ2S1FoZkFQZDBfZ29KLVdoVkk0dUdPdXNCbjdxTTRCN3h4ZUJsWExjd2ZIY1dPT3ByNnM2THNUZGN5Y1ZsUllQTkNZN0N2WVNhZjVKdEU3VkVrR3NpWjByU19VRjZHSjVWTXNFaXpGQzlKb2JaWkhCRHc?oc=5"
    }
  ],
  "items": [
    {
      "title": "Australian Petbarn customers sent warning after data breach involving PayPal and IP addresses",
      "url": "https://news.google.com/rss/articles/CBMi2wFBVV95cUxNWl9RV01vcGwybzh3UHcwZkpDVmU2NjUwbVpVRFVidFg4UWJzXzhFOFVmVHNPMlhEOU9wVlhwVlk4YTZEQVZVeEhxTEd5a3Budkh6azlSSThHV2hfWFhhVDdGTnhTalB2dE1EWExHSmlCbmY3aG9CN3FGc2V2RUQxWG5WVnp1U1plTEg5Q3NUTUcxRXM0YUlHck5uVFpnaTFmaTltRWFpLVdidTZTWGlJTjI1bHBPVUVJYkhWN1V5YU5SU2s5ZktQRzdsc3FWdU8wczVzTTV5YTRUWGvSAeABQVVfeXFMTm45ajYxX3BGZkpJSXNhc0E1LUc0bmZXZmoyUjdlY1JIUnBvZzEtbkFUcTdTWlczLW5Sd0ttZ3BiaEtiaUtoTG1RLVNJVHlBV1FNMEd1ZUkxUndFSU9BVkU3aU1JODBDcWwwSnlzQXpBWENzT1d4OC1sUEVfblU4SXF1UjRkWVp6RDVWTVBNbXFTbmQxQkRlSmE1ckV6S2lnbDl3Zm5Oa1RpY2xEZ2l5bVZodmVad1hoRl9iR1JVTFg5Q2tEX2E4LVZyY2hqcGpJX2w5UWZ2Uzltajh5djhiT0Q?oc=5",
      "publisher": "7NEWS",
      "published_at": "2026-12-23T04:51:00.000Z",
      "link_type": "google_news_redirect",
      "feed": "Google News RSS",
      "snippet": null
    },
    {
      "title": "Criminals, not countries, behind surge in cyber attacks, says signals directorate",
      "url": "https://news.google.com/rss/articles/CBMirAFBVV95cUxPc2RwR1Y1WkYyQmt0Z0o4d0RxMTBqNkJVN1ZDdXJpaWJKbEZpR09mSFRpcEQwTWtCM0lzUnVHSVdPaWZ3M0thX2syYmhqcUZHTlFTeHFqVkhiODZqeVZQcmFYZXNWRXFBdkhZQTdCNXlfc1phR1ZQLTJ2VEdyQTlaZ1RIdmpEMVFISVZnNExTaWVRSFpuX3VwenNtTnZpN2ttdUdQSHhUcDV0ZnVj?oc=5",
      "publisher": "PS News",
      "published_at": "2026-12-22T23:05:03.000Z",
      "link_type": "google_news_redirect",
      "feed": "Google News RSS",
      "snippet": null
    }
  ],
  "item_count": 61,
  "outlet_count": 50,
  "window": "past 7 days",
  "window_widened": false,
  "window_start": "2026-12-16T08:06:43.995Z",
  "window_end": "2026-12-23T08:06:43.995Z",
  "locale": "en-AU",
  "method": "Google News RSS search (en-AU, when:7d) because the query concerns Australia; Bing News RSS (market en-AU); ABC News RSS (Top Stories, Just In) and Guardian Australia RSS, filtered to items containing every significant query word; Hacker News Algolia search; merged, de-duplicated by normalised title, ordered newest first, restricted to the past 7 days (widened from past 7 days when fewer than 3 items were found: no).",
  "source_checks": [
    {
      "name": "Google News RSS",
      "feed": "Google News RSS",
      "url": "https://news.google.com/rss/search?q=Australia%20Post%20data%20breach%20when%3A7d&hl=en-AU&gl=AU&ceid=AU%3Aen",
      "status": "ok",
      "items_returned": 57,
      "items_in_window": 57
    },
    {
      "name": "Bing News RSS",
      "feed": "Bing News RSS",
      "url": "https://www.bing.com/news/search?q=Australia%20Post%20data%20breach&format=rss&setmkt=en-AU&setlang=en-AU",
      "status": "ok",
      "items_returned": 12,
      "items_in_window": 5
    },
    {
      "name": "ABC News RSS (Top Stories)",
      "feed": "ABC News RSS (Top Stories)",
      "url": "https://www.abc.net.au/news/feed/45910/rss.xml",
      "status": "ok",
      "items_returned": 0,
      "items_in_window": 0
    },
    {
      "name": "ABC News RSS (Just In)",
      "feed": "ABC News RSS (Just In)",
      "url": "https://www.abc.net.au/news/feed/51120/rss.xml",
      "status": "ok",
      "items_returned": 0,
      "items_in_window": 0
    },
    {
      "name": "Guardian Australia RSS",
      "feed": "Guardian Australia RSS",
      "url": "https://www.theguardian.com/au/rss",
      "status": "ok",
      "items_returned": 0,
      "items_in_window": 0
    },
    {
      "name": "Hacker News (Algolia)",
      "feed": "Hacker News (Algolia)",
      "url": "https://hn.algolia.com/api/v1/search_by_date?query=Australia%20Post%20data%20breach&tags=story&hitsPerPage=30&numericFilters=created_at_i%3E1795421203",
      "status": "ok",
      "items_returned": 0,
      "items_in_window": 0
    }
  ],
  "read_at": "2026-12-23T08:06:43.995Z"
}
```

### 3. `GET /intel/news/search?query=UK inflation` (non-Australian topic)

`items` trimmed from 25 to 2. The query names no Australian entity, so the locale is `en-US` and the ABC and Guardian Australia feeds are not consulted; HN is not consulted because the query has no technology term.

```json
{
  "answer": "Latest coverage on \"UK inflation\" (past 7 days): Yahoo Finance published on 18 Dec 2026 the headline \"UK inflation forecast: where are prices heading next?\"; kalkine.co.uk reported on 17 Dec 2026 that UK Inflation Stays at 3.6%: Why the Cost-of-Living Squeeze Is Not Over; Digg reported on 17 Dec 2026 that UK inflation holds at 3.6%, but a rate hike is still the favourite; kalkine.ca reported on 17 Dec 2026 that Why UK Inflation Cooled More Than Expected on Wednesday; Big Furniture Group reported on 17 Dec 2026 that UK inflation unchanged in November; furnishing prices up. These are headlines as published by each outlet, not claims verified by this service. 98 items from 2 feeds (Google News RSS, Bing News RSS) after de-duplication by normalised title, from 73 distinct outlets, newest first. Google News article links are Google redirect URLs; other links are the article URLs the feeds gave.",
  "brief": "\"UK inflation\": 98 items, 73 outlets (past 7 days)",
  "query": "UK inflation",
  "result_count": 5,
  "sources": [
    "https://finance.yahoo.com/economy/policy/articles/uk-inflation-forecast-where-prices-160050594.html",
    "https://news.google.com/rss/articles/CBMirAFBVV95cUxNeUNyVzJhbmlVb1NPNWg1ck9rTUREMUdDeHJwbldvMk44VnJUSFNxNm9LaFRiSVAzWW15enVnbVRhZHdULW9HalhCTVg1QzZWSW1UM0xXTnJBYXMyQlhfRzdmbzBVM2YxamtmbkM3dlFZenp4VWpLTVJ1dmFlZmVOQjBoTFlXMzVZQUEwdHpZdHpoUXRfS0RRUnB5NGdWLVZScnNkTDNQQXJfVnJX?oc=5",
    "https://news.google.com/rss/articles/CBMiUkFVX3lxTFBHS1BYY19GenZQdUNzczZsMXBkVDUtaXNkZERydmhpc0pPLVM1SEhlRkRZeE51WVhhZ3hBcnBTUXZCS21obG1Hc25uQ2dwTTZBQWc?oc=5",
    "https://news.google.com/rss/articles/CBMilwFBVV95cUxOWTZWZTUyVzJxcElDajN2UTRrNXI1RExvb3haQTh1b0s0NVhxVmEzS1FWZHdNVEZRY3dNNU8teWVkUUd3eHRZVkZyZDd0WGZTVU1Kd2ZuNnlZdGlDelhyTUM2RlppX3ZTUjhCY0RGclI4NWFKX25vTzEzeHFhTTh4WmVwU3AzT1dPdkE4andhWlh5bWNkRFNB?oc=5",
    "https://news.google.com/rss/articles/CBMilAFBVV95cUxPSFp1cklfbVpnejUtNmE3TXh0MmtsQlVUVTdPTlJnVGQ4UTdHOWZhV3JFU21wV3M4aUUwbGR4cFNxc3hKcmY4YnlkUkh2RzZtNWJ5a1NyaGZZelotaGRXTkJ1VGtYT1hoUkVyR1huTkZmWVhSWmZ0ZHozSXppc1ZpU19DaGlUaVJHY3FTc3B0VkRXOXg3?oc=5"
  ],
  "cited": [
    {
      "title": "UK inflation forecast: where are prices heading next?",
      "publisher": "Yahoo Finance",
      "published_at": "2026-12-18T07:05:00.000Z",
      "url": "https://finance.yahoo.com/economy/policy/articles/uk-inflation-forecast-where-prices-160050594.html"
    },
    {
      "title": "UK Inflation Stays at 3.6%: Why the Cost-of-Living Squeeze Is Not Over",
      "publisher": "kalkine.co.uk",
      "published_at": "2026-12-17T14:39:00.000Z",
      "url": "https://news.google.com/rss/articles/CBMirAFBVV95cUxNeUNyVzJhbmlVb1NPNWg1ck9rTUREMUdDeHJwbldvMk44VnJUSFNxNm9LaFRiSVAzWW15enVnbVRhZHdULW9HalhCTVg1QzZWSW1UM0xXTnJBYXMyQlhfRzdmbzBVM2YxamtmbkM3dlFZenp4VWpLTVJ1dmFlZmVOQjBoTFlXMzVZQUEwdHpZdHpoUXRfS0RRUnB5NGdWLVZScnNkTDNQQXJfVnJX?oc=5"
    },
    {
      "title": "UK inflation holds at 3.6%, but a rate hike is still the favourite",
      "publisher": "Digg",
      "published_at": "2026-12-17T12:29:41.000Z",
      "url": "https://news.google.com/rss/articles/CBMiUkFVX3lxTFBHS1BYY19GenZQdUNzczZsMXBkVDUtaXNkZERydmhpc0pPLVM1SEhlRkRZeE51WVhhZ3hBcnBTUXZCS21obG1Hc25uQ2dwTTZBQWc?oc=5"
    },
    {
      "title": "Why UK Inflation Cooled More Than Expected on Wednesday",
      "publisher": "kalkine.ca",
      "published_at": "2026-12-17T11:12:00.000Z",
      "url": "https://news.google.com/rss/articles/CBMilwFBVV95cUxOWTZWZTUyVzJxcElDajN2UTRrNXI1RExvb3haQTh1b0s0NVhxVmEzS1FWZHdNVEZRY3dNNU8teWVkUUd3eHRZVkZyZDd0WGZTVU1Kd2ZuNnlZdGlDelhyTUM2RlppX3ZTUjhCY0RGclI4NWFKX25vTzEzeHFhTTh4WmVwU3AzT1dPdkE4andhWlh5bWNkRFNB?oc=5"
    },
    {
      "title": "UK inflation unchanged in November; furnishing prices up",
      "publisher": "Big Furniture Group",
      "published_at": "2026-12-17T05:49:04.000Z",
      "url": "https://news.google.com/rss/articles/CBMilAFBVV95cUxPSFp1cklfbVpnejUtNmE3TXh0MmtsQlVUVTdPTlJnVGQ4UTdHOWZhV3JFU21wV3M4aUUwbGR4cFNxc3hKcmY4YnlkUkh2RzZtNWJ5a1NyaGZZelotaGRXTkJ1VGtYT1hoUkVyR1huTkZmWVhSWmZ0ZHozSXppc1ZpU19DaGlUaVJHY3FTc3B0VkRXOXg3?oc=5"
    }
  ],
  "items": [
    {
      "title": "British Pound declines as US Dollar advances ahead of PCE inflation data",
      "url": "https://news.google.com/rss/articles/CBMitgFBVV95cUxPQXVMa3VtNEx3WGlDeWVBYWZHMm1LOEswUmRHdTIxakVpR0lYZXQySmNqdU5hZDI1cElVSm5xMzhGd1NiR1hmUW5wTHVOYXc0VGlkSUotVURubk55VG5mMHBMYjFZYURMbWlwTndIM1pvUklOdi11QmRVdUJWX1RCUV9Tcmg5a05CcUxpdFdQNC0tdjNKWVA3UjlqcktJSlJPTmM3U20zM205QmtIVzlzU05FWTlydw?oc=5",
      "publisher": "FXStreet",
      "published_at": "2026-12-23T05:40:00.000Z",
      "link_type": "google_news_redirect",
      "feed": "Google News RSS",
      "snippet": null
    },
    {
      "title": "Higher energy bills and slowing growth raise UK stagflation risk",
      "url": "https://news.google.com/rss/articles/CBMihAFBVV95cUxOemFfam8xaG1PNENFQ05QX2E1eEpoSzBZUFhJYjR3Q09rZ245VTgtd3JGT0h1Sk93TGJmWm9FVmswZnRxNUJfZnphNUdDT1h3QnU3enFMS1NKMVhxeERqeWpGRklGUVJVNEJfcktnbTNTTmJobXNjdUdoM2JsTi13SU5udXY?oc=5",
      "publisher": "CEO Magazyn",
      "published_at": "2026-12-22T18:30:08.000Z",
      "link_type": "google_news_redirect",
      "feed": "Google News RSS",
      "snippet": null
    }
  ],
  "item_count": 98,
  "outlet_count": 73,
  "window": "past 7 days",
  "window_widened": false,
  "window_start": "2026-12-16T08:06:49.515Z",
  "window_end": "2026-12-23T08:06:49.515Z",
  "locale": "en-US",
  "method": "Google News RSS search (en-US, when:7d); Bing News RSS (market en-US); merged, de-duplicated by normalised title, ordered newest first, restricted to the past 7 days (widened from past 7 days when fewer than 3 items were found: no).",
  "source_checks": [
    {
      "name": "Google News RSS",
      "feed": "Google News RSS",
      "url": "https://news.google.com/rss/search?q=UK%20inflation%20when%3A7d&hl=en-US&gl=US&ceid=US%3Aen",
      "status": "ok",
      "items_returned": 100,
      "items_in_window": 100
    },
    {
      "name": "Bing News RSS",
      "feed": "Bing News RSS",
      "url": "https://www.bing.com/news/search?q=UK%20inflation&format=rss&setmkt=en-US&setlang=en-US",
      "status": "ok",
      "items_returned": 12,
      "items_in_window": 1
    }
  ],
  "read_at": "2026-12-23T08:06:49.515Z"
}
```

### 4. `GET /intel/headlines/list?topic=Australia cyber security`

`items` trimmed from 10 to 3. This is a topic, not a region, so it uses the search feeds in the `en-AU` locale with a 24-hour window.

```json
{
  "answer": "Top headline for \"Australia cyber security\" in the past 24 hours: \"Agencies Limit Online Services Over Holiday Cyber Risk\" (The Defiant, 23 Dec 2026). Next, newest first: \"Australia cyberattack a boon for Woolworths supermarket rival Coles\" (eNCA, 23 Dec 2026); \"GA CONNECT: cyber incident updates\" (GOLF.com.au, 23 Dec 2026); \"Cyberattack Fears Grip Australia, Multiple Online Portals Suspended\" (NDTV, 23 Dec 2026); \"Global Cyber Attacks Paralyze Banks and Supermarkets\" (조선일보, 23 Dec 2026). 10 headlines listed from 95 items after de-duplication by normalised title (67 distinct outlets), drawn from 6 feeds (Google News RSS, Bing News RSS, ABC News RSS (Top Stories), ABC News RSS (Just In), Guardian Australia RSS, Hacker News (Algolia)), newest first. These are headlines as published by each outlet, not claims verified by this service. Google News article links are Google redirect URLs; other links are the article URLs the feeds gave.",
  "brief": "Top: Agencies Limit Online Services Over Holiday Cyber Risk",
  "topic": "Australia cyber security",
  "top_headline": "Agencies Limit Online Services Over Holiday Cyber Risk",
  "headlines": [
    "Agencies Limit Online Services Over Holiday Cyber Risk",
    "Australia cyberattack a boon for Woolworths supermarket rival Coles",
    "GA CONNECT: cyber incident updates",
    "Cyberattack Fears Grip Australia, Multiple Online Portals Suspended",
    "Global Cyber Attacks Paralyze Banks and Supermarkets",
    "AI now runs cyberattacks itself, SCX.ai boss warns",
    "ASIC goes offline for 13 days amid rising cyber attacks",
    "Australian government agencies suspend online services amid spate of cyber attacks",
    "Corporate Australia needs to stress-test its cybersecurity promises",
    "Watchdog’s unprecedented cyber crisis move"
  ],
  "urls": [
    "https://news.google.com/rss/articles/CBMimgFBVV95cUxNOTRVV1c4cmYwWnc1SnEyby1aaTYydTg3NTUyc21GTmNHUE1mU2VkN19aSGdieDZLRHp2VUlDa1RMeHAxMnZZV1RSdVp6ZTBnUWY4WWxSbjV0RGZLRGw5OHF0Q3kzQXRlcXUtUlB6M2cxWTAyMzZaUVJTQnl6MEpmTUgzano2elN3bGNDdFdTeXhfZk0yS3RLQnZB?oc=5",
    "https://news.google.com/rss/articles/CBMilgFBVV95cUxPdHdTTFl6MzZQZzIxRE1taXBSYkwtZjdiUXktUnR0VGYxSWQ2Rnc4NC1GcWp5bTdUM1BTdmNnRGJZdkRaSUZkLWpZWE9hc2pRcWZ5ZG9LX1diTzJpVkZabUtYcVlWcE5DWkp4bTFhZHFUdUVmaEhJY01hWldJLUM5SWJpZnRpdlFDX20yZ3h4dnVMV0lVZUE?oc=5",
    "https://news.google.com/rss/articles/CBMibkFVX3lxTE5IaUhreGZuWGQzbnVNSWZ5NkZLbDR0WlpMUFYydlB0Qmp5eVl3RENxLXpEcUFiQTFkU2thTzRzYUFtQ1A0VW9qU3IxczhLVDVTUkszRnMtUGR6b2lSZ2VIY3V2MDlfZHF4MlZLYTZn?oc=5",
    "https://news.google.com/rss/articles/CBMirwFBVV95cUxObUdxMVh4UDFiVXpCYUZKWE84N0FRNENsMGNMelNkdGpJY3owUmtLc2xudFlnRU5vU21kempMd2xsQU52MmRCdkNqbkg4X3VHSXRoT2JwcW1ZM2t4Y1Etd0dERDRfMl9uUVlrTEloRUNfZXB2SDIwZ2RvUGMxaEJtMXZqZmxCeXRzVmEyeVVxY0pOMXhBaWp6UHhFa1hTS0ZfRi1udG00U1VXVlA1Z2ZB0gG3AUFVX3lxTE5zbFRGTktic2FqeGlFdm5pVlNWVERha2MxaVpaRV9rOVllbTI0YmlycjhaTVlIUUJWNHNXX0hpOV9nUC1fV1Z2Mzd5eE1MUnZaa3ZTb3l0STR1Q2RMQjFoUlNweHF0ZGdoSEtmOVprZUJYNzRHMjRZNDZDQW9QMi03emNyOVZYdTZMNmZmQjBHbFdfNko0Zl9LdmI4SUxfQVFmOE9tdXQ5Y3dsek5sdk15eC14YW15Zw?oc=5",
    "https://news.google.com/rss/articles/CBMihAFBVV95cUxOTzdRTW8yYnpHYmhscU41RTl1R1VTSXlxNjc0TTJhWUJoS1hZeWZHNFNGY3VBVklZT19KWUt4ejE5ZjBBamVySzQ3VUxldERWUVgzdG96VWxwWUFaQTFXQ253bE5XX1EzUkVfNFdqQk9iSWdmeDFQaUQtY215TVJrcGlIMU0?oc=5",
    "https://news.google.com/rss/articles/CBMikwFBVV95cUxNeW1sWl93NzhlQ3BnUnU4OTd5NGVjME8xc2JVc1ZoN0l6Z3J0NmFybkJyMm1DMkdfc1hkemR1ZlRwMGJIdVA0YjZyU2RhWVhKN0hZYnJWTWZJcFBDU3R1TnFjLTJQQndiSGdWeC1TSmdpcmJKc285TlZITW9fVlpDeDBZYU02V2wyaFRfSlZIS21RMEk?oc=5",
    "https://news.google.com/rss/articles/CBMijAJBVV95cUxNRk53anZWQ2Z5TmZONGpuMElRTEhaNEFZbHVvU055dGVjS0ozYjF1RS1zUGJ6aTdfM3ZtLWsxbm5nczJDdkhfd0lYVG9IMXB5N2U0UUU4WFZZbHQwcWVIWk41d3ZwWFNteklZbWJaR1hoYlJ3TldmblR2UXJuVG0yWERuUWFYcTNEUEZPT0Q5emRibElHZEl6MzVOMDRUY0FwUHZvTUdKTDNlRDdqd0t2aGYwSGd3ODFtYjhnUWNmaElnOGVDdVN1dHZucExQZVNkQ0U3Y18zb29kMnA3dS1TOUxjNllpWXBHXzBPTGRjZk1ZSF9rWEhXemRSejdVNFFmMzloSi1DbnVOWlZp?oc=5",
    "https://news.google.com/rss/articles/CBMiuwFBVV95cUxQeW1OYndxNTl2cGhJQ1JvYUxoZ1ROcS1jUi1RUlEwdk02UUsxRnR5QkhVZG1OZG9xSFVTSVRrR3V4aHdrRUFVZEg4NUFVbDJWOGRpalNBWU9pWGV6STdLY0NldFJyRHoxclRWR3Q4Zl95Nk5tTWdXTTlubXBpbWM0bUVFQlFpbG5xaUstM1UyLWhBclpDNE9IeUZzbElvUFpFcVBER1dtZ3p2ZE15NDI0UzZicjhJRmpld3pz?oc=5",
    "https://news.google.com/rss/articles/CBMipAFBVV95cUxPVEktbGpVX1NBQ3JtcHFTNXRlVkNSMU9ZclZ4VW1wU0VheEIxREpWWWJsdE03NzV4eDZKOW9ycDdKSEU4VlFZRy1RNDdFd1ViUTFsWUJZOG5Pb1MtQUJ6dDVIS013Qy1wVUp3QzUwZF9SeHRXZHF1TG42XzJlYThXVTNWXzh1SmZwTWNWTDVBMDlxZGRPNGJKQlJMN25uZ2Q2REx5Sg?oc=5",
    "https://news.google.com/rss/articles/CBMikAJBVV95cUxOaGRiQS11RXZiQUd5elA3MVltT0tDRGxCNXZpZHhHdWRyTnAzTDF6TmVRRDdGeXVnTzd4VENaTk9xdWs0OXB3ejN0TlU4VnNUWUtNWHdLV01WSVAwNFJscG84ZzNUWDVsaU9PZnIwNW9ISHhTWDRkQWEwdTBKeXpEMmlpLVdRTVFsbjVmU1kwRW5naU53RFhkc3EzUEVHRTdfTHM5d3dOSGU2Sk1hT0RCM1dfOU9QaGk4V1RtaTRHd3M5MGZZQ1RMZUwwRmRNRDZrN0lMQmVuYjMzXzNBR1F4ZWF5Z3VMOU1TaHQyVlhTaUdrODVXZFVDY281OC10dmcxME82WTk4bUFBVmRFb3RvT9IBlgJBVV95cUxPV1BGZVdHLXAtM1p4RXdTOXA0T0drUXctM3VnV19ZZmNmeTQydnlNQnVBZUJHS2pyMWRKWjdIeDk2VlNHMWFyMTRFc2s1THFyUkNnVjZzRjAyaDV6T1p0aWJ3ZzgxZUw1ZjUySllPNkU3ZWI0WGxBVWFnMWE1UUgtT3RRUjk0eGN4d00xc0V5MEJyNlRZeXprMkpQVjFHYmxnZ1BHWnVUbk1jeDFWLVhGelhGUE9rU0hfQkNfWmJOSXloZDRWR0lGei1HODBhN3FLR1NraENIa1JOQmZKZjRQdjF6bmhDYUJZM3kxMkdTa25DWUYyWWJYamM1ckhEVEY0TzdrbFlmNThpXy03YkNNRXhTb3NaQQ?oc=5"
  ],
  "window": "past 24 hours",
  "window_widened": false,
  "window_start": "2026-12-22T08:06:55.114Z",
  "window_end": "2026-12-23T08:06:55.114Z",
  "kind": "topic",
  "region": null,
  "locale": "en-AU",
  "items": [
    {
      "title": "Agencies Limit Online Services Over Holiday Cyber Risk",
      "url": "https://news.google.com/rss/articles/CBMimgFBVV95cUxNOTRVV1c4cmYwWnc1SnEyby1aaTYydTg3NTUyc21GTmNHUE1mU2VkN19aSGdieDZLRHp2VUlDa1RMeHAxMnZZV1RSdVp6ZTBnUWY4WWxSbjV0RGZLRGw5OHF0Q3kzQXRlcXUtUlB6M2cxWTAyMzZaUVJTQnl6MEpmTUgzano2elN3bGNDdFdTeXhfZk0yS3RLQnZB?oc=5",
      "publisher": "The Defiant",
      "published_at": "2026-12-23T07:55:30.000Z",
      "link_type": "google_news_redirect",
      "feed": "Google News RSS",
      "snippet": null
    },
    {
      "title": "Australia cyberattack a boon for Woolworths supermarket rival Coles",
      "url": "https://news.google.com/rss/articles/CBMilgFBVV95cUxPdHdTTFl6MzZQZzIxRE1taXBSYkwtZjdiUXktUnR0VGYxSWQ2Rnc4NC1GcWp5bTdUM1BTdmNnRGJZdkRaSUZkLWpZWE9hc2pRcWZ5ZG9LX1diTzJpVkZabUtYcVlWcE5DWkp4bTFhZHFUdUVmaEhJY01hWldJLUM5SWJpZnRpdlFDX20yZ3h4dnVMV0lVZUE?oc=5",
      "publisher": "eNCA",
      "published_at": "2026-12-23T07:10:01.000Z",
      "link_type": "google_news_redirect",
      "feed": "Google News RSS",
      "snippet": null
    },
    {
      "title": "GA CONNECT: cyber incident updates",
      "url": "https://news.google.com/rss/articles/CBMibkFVX3lxTE5IaUhreGZuWGQzbnVNSWZ5NkZLbDR0WlpMUFYydlB0Qmp5eVl3RENxLXpEcUFiQTFkU2thTzRzYUFtQ1A0VW9qU3IxczhLVDVTUkszRnMtUGR6b2lSZ2VIY3V2MDlfZHF4MlZLYTZn?oc=5",
      "publisher": "GOLF.com.au",
      "published_at": "2026-12-23T07:03:57.000Z",
      "link_type": "google_news_redirect",
      "feed": "Google News RSS",
      "snippet": null
    }
  ],
  "item_count": 95,
  "outlet_count": 67,
  "method": "Google News RSS search (en-AU, when:1d) because the topic concerns Australia; Bing News RSS (market en-AU); ABC News RSS (Top Stories, Just In) and Guardian Australia RSS, filtered to items containing every significant query word; Hacker News Algolia search; merged, de-duplicated by normalised title, ordered newest first, restricted to the past 24 hours (widened from past 24 hours when fewer than 3 items were found: no).",
  "sources": [
    {
      "name": "Google News RSS",
      "feed": "Google News RSS",
      "url": "https://news.google.com/rss/search?q=Australia%20cyber%20security%20when%3A1d&hl=en-AU&gl=AU&ceid=AU%3Aen",
      "status": "ok",
      "items_returned": 100,
      "items_in_window": 100
    },
    {
      "name": "Bing News RSS",
      "feed": "Bing News RSS",
      "url": "https://www.bing.com/news/search?q=Australia%20cyber%20security&format=rss&setmkt=en-AU&setlang=en-AU",
      "status": "ok",
      "items_returned": 12,
      "items_in_window": 5
    },
    {
      "name": "ABC News RSS (Top Stories)",
      "feed": "ABC News RSS (Top Stories)",
      "url": "https://www.abc.net.au/news/feed/45910/rss.xml",
      "status": "ok",
      "items_returned": 1,
      "items_in_window": 1
    },
    {
      "name": "ABC News RSS (Just In)",
      "feed": "ABC News RSS (Just In)",
      "url": "https://www.abc.net.au/news/feed/51120/rss.xml",
      "status": "ok",
      "items_returned": 1,
      "items_in_window": 1
    },
    {
      "name": "Guardian Australia RSS",
      "feed": "Guardian Australia RSS",
      "url": "https://www.theguardian.com/au/rss",
      "status": "ok",
      "items_returned": 0,
      "items_in_window": 0
    },
    {
      "name": "Hacker News (Algolia)",
      "feed": "Hacker News (Algolia)",
      "url": "https://hn.algolia.com/api/v1/search_by_date?query=Australia%20cyber%20security&tags=story&hitsPerPage=30&numericFilters=created_at_i%3E1795421215",
      "status": "ok",
      "items_returned": 2,
      "items_in_window": 0
    }
  ],
  "read_at": "2026-12-23T08:06:55.114Z"
}
```

### 5. `GET /intel/headlines/list?topic=Australia`

`items` trimmed from 10 to 2. This is a region: Google News top stories for `en-AU` plus ABC News Top Stories and Just In, unfiltered, 24-hour window.

```json
{
  "answer": "Top headline for \"Australia\" in the past 24 hours: \"13yo accused of carjacking bailed to facility in another town\" (ABC News, 23 Dec 2026). Next, newest first: \"Airbnb, Sportsbet donated to Victorian Labor ahead of disastrous election\" (ABC News, 23 Dec 2026); \"The wildest red carpet photos of 2026\" (news.com.au, 23 Dec 2026); \"Passenger rail for Mount Barker 'pie in the sky', says transport minister\" (ABC News, 23 Dec 2026); \"Theft of endangered parrots devastates daughter of sanctuary founder\" (ABC News, 23 Dec 2026). 10 headlines listed from 59 items after de-duplication by normalised title (15 distinct outlets), drawn from 3 feeds (Google News RSS, ABC News RSS (Top Stories), ABC News RSS (Just In)), newest first. These are headlines as published by each outlet, not claims verified by this service. Google News article links are Google redirect URLs; other links are the article URLs the feeds gave.",
  "brief": "Top: 13yo accused of carjacking bailed to facility in another town",
  "topic": "Australia",
  "top_headline": "13yo accused of carjacking bailed to facility in another town",
  "headlines": [
    "13yo accused of carjacking bailed to facility in another town",
    "Airbnb, Sportsbet donated to Victorian Labor ahead of disastrous election",
    "The wildest red carpet photos of 2026",
    "Passenger rail for Mount Barker 'pie in the sky', says transport minister",
    "Theft of endangered parrots devastates daughter of sanctuary founder",
    "Theft of rare birds devastates daughter of sanctuary founder",
    "Helicopter, boats called in to evacuate Three Capes bushwalkers",
    "Renshaw in doubt for Boxing Day after battling through running session",
    "Police investigating after suspected human remains found on Qld riverbank",
    "Sydney to shiver through coldest Christmas Day in years"
  ],
  "urls": [
    "https://www.abc.net.au/news/2026-12-23/nt-youth-court-13yo-bailed-attack-on-grandma/107532558",
    "https://www.abc.net.au/news/2026-12-23/billionaires-unions-business-donate-victoria-political-parties/107530984",
    "https://news.google.com/rss/articles/CBMi5wFBVV95cUxOaVJZV2lMR3R2bW96eklqVDlmOUxaek8zVUxKU2tpZ1l2YnBYSXlDX3pjR2RRSEtEaklGalh5WERfbjVGZExVckNOSUVhZGdEby1YUF9DeXpuX25rSFB2MS13djZaeHBCWndzTVNMeGZDa0hpUU9tX3YxVUk5dF9Od0hseFRZcVRzZ0pzM0liOXR4SG9raVd1VUVRVXFRNjBwdllrUWlremRKYTNnQUppSjJvNXRfRHZYVW1BRlI5TDc5LTNaRWVqdmFRcjE2cTZkbFFGRFJJSVpDYllKMmhjNENtSHZ1d0k?oc=5",
    "https://www.abc.net.au/news/2026-12-23/no-passenger-rail-for-mount-barker-says-transport-minister/107532034",
    "https://www.abc.net.au/news/2026-12-23/critically-endangered-swift-parrots-stolen-tasmania/107532668",
    "https://www.abc.net.au/news/2026-12-23/critically-endangered-swift-parrots-stolen-tasmania/107532668",
    "https://www.abc.net.au/news/2026-12-23/three-caps-track-evacuation-over-bushfire/107532562",
    "https://www.abc.net.au/news/2026-12-23/cricket-matt-renshaw-in-doubt-boxing-day-test-running-struggles/107532902",
    "https://www.abc.net.au/news/2026-12-23/qld-human-remains-found-moore-park-beach/107532906",
    "https://news.google.com/rss/articles/CBMisgFBVV95cUxQdWt1Q3dZMnVxNkROU0gxNFc5THJkSmxoTS1TX0syeGh3U05rS0RaYVktRVdSN0U1TWZkZWJhOEE3a2pCbC1EUWdkZzRGb0ZNelZ5ZVdSYklvLTRaRmpOUFpJSzZwVlVxZ2ZLVHpicFkwbWw2c2pkZUpGcDQwNTF4c0hFNEZzTEZWMkVJLTQ2V1JBSGExY29yejRoMDkxeW1UNjBZQnZhWmRuX1dzR3NKbUhn?oc=5"
  ],
  "window": "past 24 hours",
  "window_widened": false,
  "window_start": "2026-12-22T08:07:00.715Z",
  "window_end": "2026-12-23T08:07:00.715Z",
  "kind": "region",
  "region": "AU",
  "locale": "en-AU",
  "items": [
    {
      "title": "13yo accused of carjacking bailed to facility in another town",
      "url": "https://www.abc.net.au/news/2026-12-23/nt-youth-court-13yo-bailed-attack-on-grandma/107532558",
      "publisher": "ABC News",
      "published_at": "2026-12-23T07:54:03.000Z",
      "link_type": "direct",
      "feed": "ABC News RSS (Top Stories)",
      "snippet": "A judge has today granted bail to a 13-year-old boy accused of carjacking an elderly pensioner in an NT town. At a mention of the case last week, about a dozen people attended the court in what they described as a \"protest\"."
    },
    {
      "title": "Airbnb, Sportsbet donated to Victorian Labor ahead of disastrous election",
      "url": "https://www.abc.net.au/news/2026-12-23/billionaires-unions-business-donate-victoria-political-parties/107530984",
      "publisher": "ABC News",
      "published_at": "2026-12-23T07:34:20.000Z",
      "link_type": "direct",
      "feed": "ABC News RSS (Top Stories)",
      "snippet": "Billionaires, unions and big business have all been revealed as donors to Victoria's major political parties in a fresh disclosure of political donation annual returns."
    }
  ],
  "item_count": 59,
  "outlet_count": 15,
  "method": "Google News RSS top stories (en-AU); ABC News RSS (Top Stories, Just In); merged, de-duplicated by normalised title, ordered newest first, restricted to the past 24 hours (widened from past 24 hours when fewer than 3 items were found: no).",
  "sources": [
    {
      "name": "Google News RSS (top stories)",
      "feed": "Google News RSS",
      "url": "https://news.google.com/rss?hl=en-AU&gl=AU&ceid=AU%3Aen",
      "status": "ok",
      "items_returned": 38,
      "items_in_window": 28
    },
    {
      "name": "ABC News RSS (Top Stories)",
      "feed": "ABC News RSS (Top Stories)",
      "url": "https://www.abc.net.au/news/feed/45910/rss.xml",
      "status": "ok",
      "items_returned": 25,
      "items_in_window": 25
    },
    {
      "name": "ABC News RSS (Just In)",
      "feed": "ABC News RSS (Just In)",
      "url": "https://www.abc.net.au/news/feed/51120/rss.xml",
      "status": "ok",
      "items_returned": 25,
      "items_in_window": 25
    }
  ],
  "read_at": "2026-12-23T08:07:00.715Z"
}
```

## How answers are verified

- Every claim in the answer is a headline from the merged window, attributed to its publisher with the UTC date of `published_at`. `cited` holds the exact items the answer cites (each also present in the merged window, though a cited item can be older than the 25 newest listed in `items`), and `sources` holds their URLs in the same order. For `newsHeadlines`, every answer headline is `items[i].title`.
- `result_count` equals the number of distinct publishers in `cited`; `headlines[i]` corresponds to `urls[i]` and to `items[i]`; `top_headline` equals `headlines[0]`.
- A reader can open any `direct` URL to check the headline, outlet and date. For `google_news_redirect` URLs, the reader can paste the link in a browser; the URL is what Google News returned and is not altered.
- `source_checks` (or `sources` for headlines) lists every feed request with its exact URL and status, and `method` names the feeds, locale and window, so the derivation can be reproduced. A failed or rate-limited feed is visible there and in the answer text.
- `items` is sorted newest first and contains no two items with the same normalised title, and every `published_at` lies between `window_start` and `window_end`.
- `src/scripts/test-news.ts` checks all of the above offline with a stubbed `fetch` and small fixtures (parsing, publisher mapping, domain-form outlet names, suffix stripping, de-duplication preferring direct URLs, entity-first relevance ranking, citation from beyond the newest 25, widening, empty results, 502 when every feed fails, 400 on bad input, and that a repeated call is byte-identical). With `LIVE=1` it also runs the five example queries above against the real feeds.
- Live answers were also checked against the raw feeds fetched independently: every item in the sample responses matched the feed's title, publisher, `pubDate` and link (or Bing's `url` parameter) exactly.

## Known limitations and unresolved issues

- **Headlines only, no article bodies.** The service reads feeds; it does not fetch or summarise article text. The answer reports what outlets published as headlines, and says so. It does not establish that a claim is true.
- **Google News RSS is a redirect feed.** Article URLs for Google News items are `news.google.com/rss/articles/...` redirect URLs. Resolving them would mean following Google's consent and redirect pages; this service does not do that. Bing items are resolved to the publisher URL because Bing's redirect puts the target in its `url` parameter.
- **Rate limiting.** Google News answers bursts with HTTP 429 (observed when several requests arrive close together, including from other processes on the same host). The handler spaces Google News requests 1.5 s apart, retries after 2 s and 4 s and caches for 5 minutes, but a query can still be answered without Google News when it stays rate limited; the response then lists `rate limited (HTTP 429)` in `source_checks` and has fewer items. Other feeds (Bing, ABC, Guardian, HN) are not retried.
- **Lexical relevance.** Citation ranking is word matching, not understanding. It now ranks by how many query words a headline covers (and gives the first query word, the subject, extra weight on ties), so a story naming the entity is cited before a generic "data breach" story. It still cannot tell that a headline is only loosely related: for a query such as "Qantas cyber attack", where only one in-window item mentions both Qantas and a cyber attack, the remaining citations fall back to other "cyber attack" stories and to Qantas items about a different subject (for example a pilot strike). A story with different wording from the query can be missed. The cited items are headlines from the feeds, in the stated window, not a curated ranking.
- **Strict windows.** Coverage older than the window is excluded even when it is the main coverage (see the Australia Post example). Widening happens only when fewer than 3 items are found, as specified, not when the relevant items are few.
- **De-duplication is by exact normalised title only.** Two feeds carrying the same story under slightly different headlines are kept as two items (for example ABC's Top Stories and Just In feeds carried "Theft of endangered parrots…" and "Theft of rare birds…" for the same article URL at the same minute, so both appear in the Australia region example with the same URL). A reader can see the URL repeats.
- **`items` shows the newest 25; citation uses the whole window.** A cited item can therefore be older than anything listed in `items`; `cited` and `sources` carry the full details of what the answer cites.
- **ABC and Guardian Australia feeds are general, not searchable.** They carry the latest 25 (ABC) and 125 (Guardian) items, so a topic search sees only recent items, filtered to those containing every significant query word. They contribute only for Australian queries.
- **Google News publisher names vary.** Google's `<source>` text is sometimes verbose ("ABC News & Headlines – Australian Broadcasting Corporation") or domain-form ("SMH.com.au", "Bloomberg.com"); a small alias table maps known variants and known domains to one name (`SMH.com.au` → `The Sydney Morning Herald`, `Bloomberg.com` → `Bloomberg`). Unlisted variants stay as given (for example `Nine.com.au` is kept apart from `9News`, which are different brands) and would count as separate outlets in `result_count` / `outlet_count`.
- **Locale is chosen from a word list.** Australian English is used when the query contains a word from `AU_WORDS` (Australia, states and cities, `qld`/`vic`/`tas`, and Australian organisations and agencies). A query that names Australia only in another language (for example Chinese) or through an unlisted brand uses the en-US locale, although Google News still returns Australian coverage for it.
- **Bing News is a small result set** (about 10–12 items per query) and is influenced by the `setmkt` market; it is filtered locally by `pubDate` because Bing's RSS has no reliable date filter.
- **Some Google News timestamps look rounded** (for example `08:00:00 GMT` on several items from one outlet). They are shown as the feed gives them; dates in the answer are UTC dates.
- **Hacker News is included only for technology and cyber queries**, on the module's regex. It returns community-submitted links; the publisher shown is the linked article's domain.
- **Region list is fixed** to nine English-language Google News locales that were probed live on 2026-12-23 (Australia, New Zealand, United States, United Kingdom, Canada, India, Ireland, Singapore, South Africa). Other countries are searched as topics. A region name is recognised only when the whole topic is the region name (optionally followed by "news"/"headlines"); dotted forms such as `U.S.` and `U.K.` are accepted.
- **`source_checks` for a widened search has two Google News entries** (7-day and 30-day requests); `items_in_window` counts items from both requests against the final window.
- **No `404`.** A query that matches nothing is an empty 200; only a total feed outage is a 502.

## Source terms and licensing

All sources are public and keyless; no API key, account or paid tool is used. The request User-Agent is `Truvian intelligence (+https://truvian.xyz)`. No bot protection is bypassed: a source that refuses a request is reported as blocked.

- **Google News RSS** — the feed's `<copyright>` states: "This XML feed is made available solely for the purpose of rendering Google News results within a personal feed reader for personal, non-commercial use. Any other use of the feed is expressly prohibited. By accessing this feed or using these results in any manner whatsoever, you agree to be bound by the foregoing restrictions." Running this handler as a commercial or public mining service is in tension with that restriction; this is unresolved and should be reviewed before relying on the miner commercially. The feed returns Google redirect links; headlines and links belong to the publishers.
- **Bing News RSS** — the feed's `<copyright>` states the results "may not be used, reproduced or transmitted in any manner or for any purpose other than rendering Bing results within an RSS aggregator for your personal, non-commercial use. Any other use of these results requires express written permission from Microsoft Corporation. By accessing this web page or using these results in any manner whatsoever, you agree to be bound by the foregoing restrictions." The same commercial-use question applies.
- **ABC News RSS** — "Copyright 2026, Australian Broadcasting Corporation. All Rights Reserved." The feeds carry headlines, summaries and links to abc.net.au articles; ABC's website terms of use apply to its content.
- **Guardian Australia RSS** — "Guardian News and Media Limited or its affiliated companies. All rights reserved. 2026". The Guardian's open API (which needs a key) is not used; only the public RSS feed is read.
- **Hacker News (Algolia)** — the Algolia HN Search API is a free public endpoint for Hacker News data; HN content and linked articles belong to their authors and publishers.

This service republishes headlines, publisher names, publication times and links from these feeds; it does not copy article bodies.

## Files

- `src/live/news.ts` — module; exports `newsSearch`, `newsHeadlines`, and helpers (`isAustralianQuery`, `isTechQuery`, `parseRegion`, `decodeEntities`, `stripHtml`, `collapse`, `parseRssItems`, `stripPublisherSuffix`, `normalizeTitle`, `hostToPublisher`, `canonicalOutlet`, `queryTerms`, `relevanceScore`, `pickCited`, `mergeItems`, `formatDay`, `clampBrief`, `attribution`, `resetNewsCache`).
- `telegraph/truvian-news-search-miner.yaml` — miner descriptor, slug `truvian-news-search`, intent `NEWS_SEARCH_GENERAL`.
- `telegraph/truvian-news-headlines-miner.yaml` — miner descriptor, slug `truvian-news-headlines`, intent `NEWS_HEADLINES_GENERAL`.
- `src/scripts/test-news.ts` — offline tests and `LIVE=1` smoke tests.
- `docs/cascade/news.md` — this document.

Run the tests:

```
npx tsx src/scripts/test-news.ts          # offline
LIVE=1 npx tsx src/scripts/test-news.ts   # also live examples
```
