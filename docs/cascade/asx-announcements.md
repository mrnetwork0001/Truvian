# ASX company announcements (`asx-announcements`)

Australian listed companies must tell the ASX about anything that could move their share price
(continuous disclosure). Those filings are the ASX's own record of an incident, a trading halt, a
capital raise or a results release: who announced it, when, whether it was price-sensitive, and
where the document is. This package reads that record live from ASX's public lists and returns it
either as the answer to Telegraph's `REGULATORY_FILING_MONITOR_GENERAL` intent or as a structured
list for Cascade's incident timelines.

Status: the code is in the working tree (`src/filings/asx.ts`, `src/filings/monitor.ts`) and has
**not been deployed**. The live filings miner (registration 6479) still answers "WOW" from UK
Companies House. The examples below were captured on 2026-12-23 by calling the exported handlers
directly; the public route `https://truth.truvian.xyz/intel/asx/announcements` returned HTTP 404
when probed that day because it is not mounted yet.

## What it serves

| Route | Handler | Intent |
| --- | --- | --- |
| `GET\|POST /intel/asx/announcements` (to be mounted; `https://truth.truvian.xyz/intel/asx/announcements`) | `asxAnnouncements(input)` in `src/filings/asx.ts` | none (Cascade's direct route) |
| `GET\|POST https://truth.truvian.xyz/filings/monitor` (`entity`, `period`, optional `question`) | `monitorFilings()` in `src/filings/monitor.ts`, ASX branch `monitorAsxFilings()` | `REGULATORY_FILING_MONITOR_GENERAL` |

`telegraph/truvian-filings-miner.yaml` is deliberately unchanged: this ships as a code-only
improvement to the live, ranked filings miner, so its descriptor (base URL, endpoint, parameter
names, `intent_mapping`) must not change. The scored fields stay `entity`, `filing_count`,
`filings` (titles, newest first) and `urls` (same order).

## Sources (all keyless, re-probed 2026-12-23)

| Source | URL | What it gives | Notes |
| --- | --- | --- | --- |
| ASX historical announcements list | `https://www.asx.com.au/asx/v2/statistics/announcements.do?by=asxCode&asxCode=WOW&timeframe=Y&year=2026` | Every announcement for one calendar year: Sydney date and time, price-sensitive marker, headline, page count, `idsId` link | HTML table, one page per year, no pagination. Years 1998 to today. Covers **3-character company codes only**. The page itself says "ASX Announcement searches use the first 3 characters of the ticker code only." |
| ASX latest-announcements JSON (primary host) | `https://asx.api.cmfyapp.com/asx-research/1.0/companies/WOW/announcements` | The 5 most recent items with `documentKey`, `announcementType`, `isPriceSensitive`, UTC `date` | `asx.api.cmfyapp.com` is the host named in asx.com.au's company page (`data-f2ApiDomain`). Query parameters such as `count` or `from` are ignored. |
| ASX latest-announcements JSON (second host) | `https://asx.api.markitdigital.com/asx-research/1.0/companies/WOW/announcements` | Same JSON | Both hosts answered identically on 2026-12-23 (1222 bytes for WOW). The code reads both, prefers the first, and reports each host's status. One recon note recorded this host returning 404s earlier, so it is treated as a fallback. |
| Announcement PDF | `https://asx.api.cmfyapp.com/asx-research/1.0/file/<documentKey>` (JSON items) or the `displayAnnouncement.do?display=pdf&idsId=<idsId>` link (historical rows) | The document | The `displayAnnouncement.do` link is an HTML page with ASX's terms gate that embeds the PDF URL; the `file/` link returns `application/pdf` directly. |
| TradingView Australia scanner | `POST https://scanner.tradingview.com/australia/scan` | Name → ASX code (`description match`, `exchange = ASX`, sorted by market cap) | Used only to resolve a company name to a code. |
| Yahoo Finance search | `https://query2.finance.yahoo.com/v1/finance/search?q=<name>&quotesCount=6&newsCount=0` | Name → `CODE.AX` (quotes with `exchange: "ASX"`) | Fallback for name resolution when TradingView returns no match. Needs a User-Agent; the research User-Agent worked, a browser User-Agent got HTTP 429 on 2026-12-23. |

The module sends `User-Agent: Truvian intelligence (+https://truvian.xyz)`. It never tries to get
past a block: an HTTP 403 or 429 from the historical list is reported as an upstream error (HTTP
502 from the miner) and the answer says the list could not be read, which is not a finding that no
announcements were made.

## How a period is covered

A period is covered by fetching **every calendar year it touches** from the historical list
(sequentially, one request per year) and merging it with the latest-announcements JSON.

- `from` and `to` are ISO dates read as **Sydney calendar dates**. An announcement's date is the
  Sydney date ASX prints.
- `to` is clamped to today (Sydney) and `from` to 1998-01-01 (the start of ASX's online list); the
  answer states the clamp. `period.from`/`period.to` are the dates asked for;
  `period.read_from`/`period.read_to` are the window actually read.
- A period spanning more than 10 calendar years is refused (HTTP 400), because each year is a
  separate request to ASX.
- A period that starts after today returns no announcements and says so on the monitor route
  (`monitorFilings('WOW', '2027')`); the direct route answers HTTP 400 for a `from` after today.

**Merging.** The historical rows are the base (they carry the page count and the `idsId` link). A
JSON item is matched to a historical row by **UTC minute and headline** (ASX truncates the
historical time to the minute); a match adds `document_key` and `announcement_type` to the row. A
JSON item with no historical match (for example an announcement published after the year page was
last generated) is added with `pages: null`, `document_id` = the `documentKey`, and
`document_url` = the `file/` URL. Duplicate JSON items from the two hosts are dropped by
`documentKey`. Everything is sorted newest first, ties by headline then document id.

**Time.** Times are reported twice: `sydney_time` with the offset ASX's clock was on
(`+11:00` AEDT in summer, `+10:00` AEST in winter; DST changes on the first Sunday of October and
the first Sunday of April) and `utc_time` in UTC. The offset is computed with
`Intl.DateTimeFormat(..., { timeZone: 'Australia/Sydney' })`, not hard-coded.

## Routing in the filings miner

`monitorFilings(entity, period, question)` sends a request to ASX when:

1. **A code is written with an ASX marker**: `ASX:WOW`, `ASX-WOW`, `ASX WOW`, `WOW.AX`, or a
   bracketed symbol such as `Woolworths (WOW)` when it is not marked as a US exchange symbol
   (`(NASDAQ: TEAM)`). An invalid marked code is a 404 ("not an ASX code"). A marked code also
   reaches ASX when a SEC-only form is named with it (`ASX:WOW 10-K`); the answer then says the
   form filter was not applied.
2. **A bare token is a valid ASX code**: `WOW`, `wow`, `csl`. One request to the JSON feed confirms
   it (HTTP 400 "Symbol not found" means it is not an ASX code, and the request goes on to EDGAR).
   A SEC-only form named with the entity (`WOW 8-K`) skips this, so US tickers keep their meaning.
   The JSON feed lists current securities only, so a **delisted** code (`NCM`, delisted in 2023) is
   not recognised from a bare token in the monitor: ask `ASX:NCM`. The direct route accepts a
   delisted code through `code` or `company`, because it also reads the historical list.
3. **The request mentions ASX or Australia** (`ASX`, `Australia`, `Australian`) and the remaining
   name resolves to an ASX listing.
4. **No SEC filer matches** (or EDGAR could not be read) and the name resolves to an ASX listing.
   Names with a UK hint (`PLC`, `Ltd`, `Limited`, `UK`, ...) still try Companies House first, as
   before. For names without a UK hint the order is SEC EDGAR, then ASX, then Companies House:
   Companies House holds namesake UK companies for several ASX groups (`MEDIBANK LIMITED`
   08327261, `QANTAS LTD` 15953714, `WOOLWORTHS GROUP LIMITED` 12811756, `BUNNINGS LTD`
   14060028), and the ASX listing is the issuer a Cascade question about Woolworths, Medibank or
   Qantas means. An ASX name is accepted only when its listing description shares a meaningful
   word with the name asked for, so a UK-only company ("Greggs") still reaches Companies House.

What does not change: entities with a CIK, SEC-only forms (`10-K`, `10-Q`, `8-K`, `20-F`, `6-K`,
`40-F`, `S-1`, `DEF 14A`, Form 4, 13F, 13D/G), UK-only forms (`accounts`, `confirmation
statements`, officer changes) and names that match an SEC filer (`Amcor`, `News Corp`,
`Atlassian`, `Rio Tinto`). `Telstra`, `Wesfarmers`, `Woolworths`, `Amcor`, `News Corp` and
`Atlassian` are real EDGAR filers (CIK 1046126, 1436381, 1559127, 1748790, 1564708, 1650372), so
without an ASX/Australia mention or a code they still go to EDGAR; ask `Telstra ASX announcements`,
`Wesfarmers (ASX:WES)`, `Amcor ASX announcements` or `WOW` to reach ASX.

**Name resolution.** A name is resolved with TradingView's Australia scanner first and Yahoo
Finance search second. Candidate queries are tried from most to least specific ("Woolworths Group
Limited" → "Woolworths Group" → "Woolworths"), stripping legal suffixes, the words ASX /
announcements, topic words, and leading question words (`news`, `price`, `media`, `for`, `by`,
...), so "ASX news for Woolworths" resolves to ASX:WOW and not to News Corp, and "ASX price
sensitive announcements by Woolworths" resolves to ASX:WOW and not to a company with "price" in
its name. A result is accepted only when its description shares a meaningful word with the name
asked for, so "Australia Post" is not resolved to "Commonwealth Bank of Australia". The answer
says how the name was resolved, e.g. `The name "Medibank" was resolved to ASX:MPL (MEDIBANK
PRIVATE LIMITED) by the TradingView ASX scanner (query "Medibank").` If either resolver fails
and the other finds no match, the request fails with HTTP 502 saying which resolver failed, so an
outage is never reported as "no such company".

## Topic filter

With no topic, every announcement in the period is listed. When the question, the entity or the
`topic` input names a topic, headlines are filtered by the keyword list below and the answer says
so: `4 of 10 announcements in the period from 2026-12-01 to 2026-12-31 mention cyber security
(headline keywords: ...)`.

| id | label | Recognised in the request (`detect`) | Headline keywords (`headline`) |
| --- | --- | --- | --- |
| `cyber` | cyber security | cyber, cybersecurity, cyber attack/incident/crime/event/breach/threat, data breach, breach/breached/breaches, hack/hacked/hacking/hacker, ransomware, malware, phishing, security incident, unauthorised/unauthorized access, data leak, data theft, incident(s) | cyber, cybercrime, cybersecurity, cyber security, cyber attack, cyber incident, cyber event, data breach, breach, breached, breaches, hacked, hacking, hacker, ransomware, malware, phishing, unauthorised access, unauthorized access, security incident, data leak, data theft |
| `ransomware` | ransomware | ransomware, ransom | ransomware, ransom, extortion, cybercrime, cyber attack, cyber incident, data breach, hacked, hacking |
| `data-breach` | data breach | data breach, data leak, data theft, breach/breached/breaches, exfiltrat*, unauthorised/unauthorized access | data breach, breach, breached, breaches, data leak, data theft, unauthorised access, unauthorized access, exposed, exfiltration, cybercrime, cyber attack, cyber incident, hacked, hacking, ransomware |
| `privacy` | privacy | privacy, OAIC, information commissioner | privacy, OAIC, Office of the Australian Information Commissioner, Privacy Act, privacy complaint, privacy breach, data breach, cybercrime |
| `outage` | outage | outage(s), disruption(s), service interruption, system(s) down/failure, service down/unavailable | outage, outages, disruption, disruptions, interruption, service unavailable, systems down, system down, network failure, IT failure, systems failure, offline |
| `incident-update` | incident update | incident update(s), further update(s), update on (the) (cyber/security) incident, cyber (security) update(s), update(s) on/about (the) (cyber/security) incident | incident, incidents, cyber, cybercrime, breach, ransomware, outage, security update, cyber update |
| `trading-halt` | trading halt | trading halt(s), halt, halted, suspended, suspension, reinstatement | trading halt, halt, halted, suspension, suspended, reinstatement |
| `dividend` | dividend or distribution | dividend(s), distribution(s) | dividend, dividends, distribution, distributions |
| `capital-raising` | capital raising | capital raising(s), placement(s), entitlement offer(s), share purchase plan(s), SPP, buy-back(s), capital return(s) | capital raising, placement, entitlement, entitlement offer, share purchase plan, buy-back, buyback, capital return, institutional offer, retail offer, rights issue |
| `results` | results or guidance | results, earnings, guidance, half-year(s), full-year(s), trading update(s), profit, revenue | results, guidance, earnings, half year, half-year, full year, full-year, trading update, profit, revenue, EBIT, EBITDA, Appendix 4D, Appendix 4E, annual report, financial report |
| `agm` | annual general meeting | AGM(s), annual general meeting(s), general meeting(s), notice of meeting | AGM, annual general meeting, general meeting, notice of meeting, proxy, voting |
| `board` | board or director changes | board, director(s), CEO(s), chief executive(s), chair/chairman/chairperson/chairwoman, appointment(s), resignation(s) | director, directors, board, CEO, chief executive, chair, chairman, chairperson, appointment, appointed, resignation, resigned, retirement, Appendix 3X, Appendix 3Y, Appendix 3Z |

Matching is case-insensitive on whole words (hyphen or space inside a phrase). Several topics named
at once are combined (union of keywords). An explicit `topic` text that matches none of the
documented topics is matched **literally**: every word must appear in the headline, and the answer
says `matched literally; not one of the documented topics`. The keyword lists live in `TOPICS` in
`src/filings/asx.ts`; that table is the source of truth and this table reproduces it (the
offline tests exercise every topic's detection and headline match).

What the filter is not: a keyword match on a headline is **not** evidence that an announcement is
about a cyber incident. It is a documented, reproducible first cut; a headline that says "cyber"
may be about anything, and an incident can be announced under a headline without any keyword. The
`announcements` list and document links are there so a reader can check the document itself.

## Calling the direct route

`asxAnnouncements(input)` takes a plain object (query string or JSON body):

| Input | Type | Required | Meaning |
| --- | --- | --- | --- |
| `code` | string | one of `code`/`company` | ASX code: `WOW`, `wow`, `ASX:WOW`, `WOW.AX`, `ASX-WOW`. Aliases: `ticker`, `symbol`. |
| `company` | string | one of `code`/`company` | Company name (`Woolworths Group`, `Medibank`) or a name with the code (`Woolworths Group (ASX:WOW)`). Aliases: `entity`, `issuer`, `q`. |
| `from` | ISO date | no | Start of the period, Sydney calendar date (`YYYY-MM-DD`; a time suffix is ignored). Default: one year before `to`. Aliases: `start`, `date_from`, `since`. |
| `to` | ISO date | no | End of the period. Default: today (Sydney). Clamped to today. Aliases: `end`, `date_to`, `until`. |
| `topic` | string | no | Topic text (`cyber incident`, `data breach`, `trading halt`, ...). Default: detected in `company`. Aliases: `about`, `subject`. |
| `limit` | integer | no | How many matched announcements the `announcements` array carries, 1–500. Default 500. `filing_count` is never limited. Aliases: `limit`, `max`. |

Errors: `LiveInputError` → HTTP 400 (missing code/company, unreadable date, `from` after `to`,
`from` in the future, period over 10 years, bad limit); `LiveNotFoundError` → 404 (not an ASX
code, no ASX listing matches the name when every resolver answered); `LiveUpstreamError` → 502
(ASX could not be read, a year page was blocked or failed, or TradingView or Yahoo failed and the
other found no match — a resolver outage is never reported as "no such company").

## Response fields (direct route and monitor)

Every response leads with `answer`, then `brief` (≤ 80 characters), then the structured fields.

| Field | Type | Meaning |
| --- | --- | --- |
| `answer` | string | Plain sentences: what was found, the counts, the latest match with its Sydney time, UTC time and link, coverage, any note (clamped period, unreadable feed, security code), and how a name was resolved. |
| `brief` | string | One plain sentence, at most 80 characters, e.g. `WOW 4 of 10 ASX announcements mention cyber security`. |
| `entity` | string | ASX display name, e.g. `WOOLWORTHS GROUP LIMITED` (scored field). |
| `identifier` | string | `ASX:<code>`. |
| `code` | string | ASX code, e.g. `WOW`. |
| `company` | string | Same as `entity`. |
| `filing_count` | number | Matching announcements after the topic filter (scored field). Equals the total in the period when no topic is named. |
| `filing_count_in_period` | number | Every announcement in the period before the topic filter. |
| `price_sensitive_count` | number | Matching announcements marked price-sensitive by ASX. |
| `price_sensitive_count_in_period` | number | Price-sensitive announcements in the whole period. |
| `filings` | string[] | Titles, newest first, at most 25 (scored field). A price-sensitive announcement is marked `[price-sensitive]`, e.g. `Further update on criminal cyber incidents [price-sensitive] (2026-12-16, ASX:WOW)`. |
| `urls` | string[] | Document URLs in the same order as `filings` (scored field). |
| `announcements` | object[] | Matching announcements, newest first, up to `limit` (500 for the monitor route). See below. |
| `announcements_truncated` | boolean | True when `announcements` carries fewer than `filing_count`. |
| `topic` | object \| null | `{ requested, label, ids, keywords, literal }` when a topic filter was applied, else `null`. |
| `period` | object | `{ from, to, read_from, read_to, label, assumed }`: the dates asked for, the window actually read (clamped to 1998..today), the label and whether the period was assumed (monitor: no period given → last 12 months). |
| `latest` | object \| null | `{ date, form, url, headline }` of the newest match (Sydney date; `form` is always `ASX announcement`), or `null`. |
| `forms` | string[] | Always `[]`: ASX announcements carry no SEC/UK form types. When the request named a form, the answer says the filter was not applied. |
| `resolved_from` | string \| null | Sentence saying how a name was resolved, or how a code was given with a name; `null` when a code was given alone. |
| `source` | string | `ASX announcements (asx.com.au historical list and ASX latest-announcements feed)`. |
| `source_url` | string | `https://www.asx.com.au/markets/company/<code>`. |
| `sources` | object[] | Each source with `name`, `url`, `status` and `value`: the resolver attempt(s), one entry per historical year page (`value` = rows read), and one per JSON host (`value` = items). A failed host is listed with its error; it is never silently dropped. |
| `method` | string | One sentence on how the answer was formed. |
| `read_at` | string | ISO UTC time the answer was produced. |

Each `announcements` item:

| Field | Type | Meaning |
| --- | --- | --- |
| `headline` | string | Headline exactly as ASX publishes it (HTML entities decoded). |
| `sydney_time` | string | ISO 8601 with offset, e.g. `2026-12-16T17:10:00+11:00` (second precision when the item came only from the JSON feed). |
| `utc_time` | string | Same instant in UTC, e.g. `2026-12-16T06:10:00Z`. |
| `price_sensitive` | boolean | ASX's price-sensitive marker (`isPriceSensitive` in the JSON feed; the marker cell in the historical table). |
| `pages` | number \| null | Page count from the historical table; `null` when only the JSON feed listed it. |
| `document_url` | string | Link to the announcement: the ASX `displayAnnouncement.do?display=pdf&idsId=...` page for historical rows, or the `file/<documentKey>` PDF for JSON-only rows. |
| `document_id` | string | `idsId` (8 digits, historical rows) or `documentKey` (JSON-only rows). |
| `document_key` | string \| null | ASX `documentKey` when the latest-announcements feed gave it (matched rows and JSON-only rows). |
| `announcement_type` | string \| null | ASX announcement type from the JSON feed (e.g. `PROGRESS REPORT`, `ISSUED CAPITAL`); `null` when unknown. |
| `source` | string | `asx.com.au historical announcements` or `ASX latest announcements JSON`. |

On the filings monitor the same object is returned through the `REGULATORY_FILING_MONITOR_GENERAL`
endpoint; the SEC and Companies House branches keep their exact previous fields and wording.

## Example 1: Woolworths Group cyber announcements, December 2026

Request (direct route):

```
GET https://truth.truvian.xyz/intel/asx/announcements?company=Woolworths%20Group&from=2026-12-01&to=2026-12-31&topic=cyber%20incident
```

Actual response, captured 2026-12-23 by calling `asxAnnouncements({ company: 'Woolworths Group',
from: '2026-12-01', to: '2026-12-31', topic: 'cyber incident' })` (2820 ms on the first,
uncached call; `announcements` trimmed from 4 items to the first and last, everything else as
returned):

```json
{
  "answer": "WOOLWORTHS GROUP LIMITED (ASX:WOW): 4 of 10 announcements in the period from 2026-12-01 to 2026-12-31 mention cyber security (headline keywords: cyber, cybercrime, cybersecurity, cyber security, cyber attack, cyber incident, cyber event, data breach, breach, breached, breaches, hacked, hacking, hacker, ransomware, malware, phishing, unauthorised access, unauthorized access, security incident, data leak, data theft). Latest: 16 Dec 2026, 5:10 pm Sydney (06:10 UTC): Further update on criminal cyber incidents [price-sensitive], https://www.asx.com.au/asx/v2/statistics/displayAnnouncement.do?display=pdf&idsId=03179588. 3 of the 4 are price-sensitive. Announcements come from ASX's historical announcements list (asx.com.au, calendar year 2026) merged with ASX's latest-announcements feed; times are Sydney local (AEST/AEDT) with the UTC equivalent. The period ended after today (2026-12-23), so it was read to 2026-12-23. The name \"Woolworths Group\" was resolved to ASX:WOW (WOOLWORTHS GROUP LIMITED) by the TradingView ASX scanner (query \"Woolworths Group\").",
  "brief": "WOW 4 of 10 ASX announcements mention cyber security",
  "entity": "WOOLWORTHS GROUP LIMITED",
  "identifier": "ASX:WOW",
  "code": "WOW",
  "company": "WOOLWORTHS GROUP LIMITED",
  "filing_count": 4,
  "filing_count_in_period": 10,
  "price_sensitive_count": 3,
  "price_sensitive_count_in_period": 3,
  "filings": [
    "Further update on criminal cyber incidents [price-sensitive] (2026-12-16, ASX:WOW)",
    "Further update on criminal cyber incidents [price-sensitive] (2026-12-14, ASX:WOW)",
    "Woolworths investigating further cyber security incident [price-sensitive] (2026-12-08, ASX:WOW)",
    "Woolworths Group investigating cyber security incident (2026-12-04, ASX:WOW)"
  ],
  "urls": [
    "https://www.asx.com.au/asx/v2/statistics/displayAnnouncement.do?display=pdf&idsId=03179588",
    "https://www.asx.com.au/asx/v2/statistics/displayAnnouncement.do?display=pdf&idsId=03178295",
    "https://www.asx.com.au/asx/v2/statistics/displayAnnouncement.do?display=pdf&idsId=03176388",
    "https://www.asx.com.au/asx/v2/statistics/displayAnnouncement.do?display=pdf&idsId=03175164"
  ],
  "announcements": [
    {
      "headline": "Further update on criminal cyber incidents",
      "sydney_time": "2026-12-16T17:10:00+11:00",
      "utc_time": "2026-12-16T06:10:00Z",
      "price_sensitive": true,
      "pages": 3,
      "document_url": "https://www.asx.com.au/asx/v2/statistics/displayAnnouncement.do?display=pdf&idsId=03179588",
      "document_id": "03179588",
      "document_key": "2924-03175492-2A1717344",
      "announcement_type": "PROGRESS REPORT",
      "source": "asx.com.au historical announcements"
    },
    {
      "headline": "Woolworths Group investigating cyber security incident",
      "sydney_time": "2026-12-04T14:06:00+11:00",
      "utc_time": "2026-12-04T03:06:00Z",
      "price_sensitive": false,
      "pages": 2,
      "document_url": "https://www.asx.com.au/asx/v2/statistics/displayAnnouncement.do?display=pdf&idsId=03175164",
      "document_id": "03175164",
      "document_key": null,
      "announcement_type": null,
      "source": "asx.com.au historical announcements"
    }
  ],
  "announcements_truncated": false,
  "topic": {
    "requested": "cyber incident",
    "label": "cyber security",
    "ids": ["cyber"],
    "keywords": ["cyber", "cybercrime", "cybersecurity", "cyber security", "cyber attack", "cyber incident", "cyber event", "data breach", "breach", "breached", "breaches", "hacked", "hacking", "hacker", "ransomware", "malware", "phishing", "unauthorised access", "unauthorized access", "security incident", "data leak", "data theft"],
    "literal": false
  },
  "period": { "from": "2026-12-01", "to": "2026-12-31", "read_from": "2026-12-01", "read_to": "2026-12-23", "label": "2026-12-01 to 2026-12-31", "assumed": false },
  "latest": {
    "date": "2026-12-16",
    "form": "ASX announcement",
    "url": "https://www.asx.com.au/asx/v2/statistics/displayAnnouncement.do?display=pdf&idsId=03179588",
    "headline": "Further update on criminal cyber incidents"
  },
  "forms": [],
  "resolved_from": "The name \"Woolworths Group\" was resolved to ASX:WOW (WOOLWORTHS GROUP LIMITED) by the TradingView ASX scanner (query \"Woolworths Group\").",
  "source": "ASX announcements (asx.com.au historical list and ASX latest-announcements feed)",
  "source_url": "https://www.asx.com.au/markets/company/WOW",
  "sources": [
    { "name": "TradingView ASX scanner", "url": "https://scanner.tradingview.com/australia/scan", "status": "ok", "value": "ASX:WOW (query \"Woolworths Group\")" },
    { "name": "ASX historical announcements 2026", "url": "https://www.asx.com.au/asx/v2/statistics/announcements.do?by=asxCode&asxCode=WOW&timeframe=Y&year=2026", "status": "ok", "value": 55 },
    { "name": "ASX latest announcements JSON (asx.api.cmfyapp.com)", "url": "https://asx.api.cmfyapp.com/asx-research/1.0/companies/WOW/announcements", "status": "ok", "value": 5 },
    { "name": "ASX latest announcements JSON (asx.api.markitdigital.com)", "url": "https://asx.api.markitdigital.com/asx-research/1.0/companies/WOW/announcements", "status": "ok", "value": 5 }
  ],
  "method": "ASX announcements: the historical announcements list (asx.com.au, one page per calendar year touched by the period) merged by UTC minute and headline with ASX's latest-announcements JSON feed (two hosts); dates and times converted to Australia/Sydney with the UTC offset; topic filter by the documented headline keywords; newest first",
  "read_at": "2026-12-23T07:44:21.895Z"
}
```

Notes on this response: 4 of the 10 Woolworths announcements released 1–23 December 2026 mention
cyber keywords; the other 6 are ordinary administrative filings (Appendix 3Y, unquoted securities
notices, a Federal Court decision on ACCC proceedings). Among the 4 matches, the 16 December row
took its `document_key` from the JSON feed; the 14 December (9:17 am), 8 December and 4 December
matches are older than the JSON feed's 5 most recent items, so `document_key` is `null` there
(in the unfiltered December list the two 21 December rows also carry a `document_key`).

The same question through the filings miner (`monitorFilings('Woolworths Group', 'December 2026',
'Woolworths Group cyber announcements in December 2026')`, 576 ms) returns the same `answer`,
`brief`, `filings`, `urls`, `filing_count` (4) and `entity`; only `period.label` (`December 2026`)
and the `read_at` differ.

## Example 2: Medibank cyber incident announcements, October–December 2022

Request:

```
GET https://truth.truvian.xyz/intel/asx/announcements?company=Medibank&from=2022-10-01&to=2022-12-31&topic=cyber%20incident
```

Actual response, captured 2026-12-23 with `asxAnnouncements({ company: 'Medibank', from:
'2022-10-01', to: '2022-12-31', topic: 'cyber incident' })` (1391 ms; `announcements` trimmed
from 11 items to the first and last; `filings` shown in full):

```json
{
  "answer": "MEDIBANK PRIVATE LIMITED (ASX:MPL): 11 of 27 announcements in the period from 2022-10-01 to 2022-12-31 mention cyber security (headline keywords: cyber, cybercrime, cybersecurity, cyber security, cyber attack, cyber incident, cyber event, data breach, breach, breached, breaches, hacked, hacking, hacker, ransomware, malware, phishing, unauthorised access, unauthorized access, security incident, data leak, data theft). Latest: 19 Dec 2022, 4:31 pm Sydney (05:31 UTC): Cybercrime - Bannister Law OAIC representative complaint, https://www.asx.com.au/asx/v2/statistics/displayAnnouncement.do?display=pdf&idsId=02614352. 7 of the 11 are price-sensitive. Announcements come from ASX's historical announcements list (asx.com.au, calendar year 2022) merged with ASX's latest-announcements feed; times are Sydney local (AEST/AEDT) with the UTC equivalent. The name \"Medibank\" was resolved to ASX:MPL (MEDIBANK PRIVATE LIMITED) by the TradingView ASX scanner (query \"Medibank\").",
  "brief": "MPL 11 of 27 ASX announcements mention cyber security",
  "entity": "MEDIBANK PRIVATE LIMITED",
  "identifier": "ASX:MPL",
  "code": "MPL",
  "company": "MEDIBANK PRIVATE LIMITED",
  "filing_count": 11,
  "filing_count_in_period": 27,
  "price_sensitive_count": 7,
  "price_sensitive_count_in_period": 13,
  "filings": [
    "Cybercrime - Bannister Law OAIC representative complaint (2022-12-19, ASX:MPL)",
    "Cybercrime - OAIC representative complaint (2022-12-14, ASX:MPL)",
    "Medibank cybercrime update (2022-12-01, ASX:MPL)",
    "Medibank cybercrime update (2022-11-09, ASX:MPL)",
    "Medibank cybercrime update [price-sensitive] (2022-11-07, ASX:MPL)",
    "Medibank cybercrime, business and FY23 outlook update [price-sensitive] (2022-10-26, ASX:MPL)",
    "Medibank cybercrime update [price-sensitive] (2022-10-25, ASX:MPL)",
    "Medibank cyber incident update response [price-sensitive] (2022-10-20, ASX:MPL)",
    "Medibank cyber incident update [price-sensitive] (2022-10-19, ASX:MPL)",
    "Medibank cyber incident and trading update [price-sensitive] (2022-10-17, ASX:MPL)",
    "Medibank cyber incident [price-sensitive] (2022-10-13, ASX:MPL)"
  ],
  "urls": [
    "https://www.asx.com.au/asx/v2/statistics/displayAnnouncement.do?display=pdf&idsId=02614352",
    "https://www.asx.com.au/asx/v2/statistics/displayAnnouncement.do?display=pdf&idsId=02612189",
    "https://www.asx.com.au/asx/v2/statistics/displayAnnouncement.do?display=pdf&idsId=02607274",
    "https://www.asx.com.au/asx/v2/statistics/displayAnnouncement.do?display=pdf&idsId=02595839",
    "https://www.asx.com.au/asx/v2/statistics/displayAnnouncement.do?display=pdf&idsId=02594458",
    "https://www.asx.com.au/asx/v2/statistics/displayAnnouncement.do?display=pdf&idsId=02588105",
    "https://www.asx.com.au/asx/v2/statistics/displayAnnouncement.do?display=pdf&idsId=02587199",
    "https://www.asx.com.au/asx/v2/statistics/displayAnnouncement.do?display=pdf&idsId=02585188",
    "https://www.asx.com.au/asx/v2/statistics/displayAnnouncement.do?display=pdf&idsId=02584682",
    "https://www.asx.com.au/asx/v2/statistics/displayAnnouncement.do?display=pdf&idsId=02583044",
    "https://www.asx.com.au/asx/v2/statistics/displayAnnouncement.do?display=pdf&idsId=02581779"
  ],
  "announcements": [
    {
      "headline": "Cybercrime - Bannister Law OAIC representative complaint",
      "sydney_time": "2022-12-19T16:31:00+11:00",
      "utc_time": "2022-12-19T05:31:00Z",
      "price_sensitive": false,
      "pages": 1,
      "document_url": "https://www.asx.com.au/asx/v2/statistics/displayAnnouncement.do?display=pdf&idsId=02614352",
      "document_id": "02614352",
      "document_key": null,
      "announcement_type": null,
      "source": "asx.com.au historical announcements"
    },
    {
      "headline": "Medibank cyber incident",
      "sydney_time": "2022-10-13T11:27:00+11:00",
      "utc_time": "2022-10-13T00:27:00Z",
      "price_sensitive": true,
      "pages": 2,
      "document_url": "https://www.asx.com.au/asx/v2/statistics/displayAnnouncement.do?display=pdf&idsId=02581779",
      "document_id": "02581779",
      "document_key": null,
      "announcement_type": null,
      "source": "asx.com.au historical announcements"
    }
  ],
  "announcements_truncated": false,
  "topic": { "requested": "cyber incident", "label": "cyber security", "ids": ["cyber"], "keywords": ["cyber", "cybercrime", "cybersecurity", "cyber security", "cyber attack", "cyber incident", "cyber event", "data breach", "breach", "breached", "breaches", "hacked", "hacking", "hacker", "ransomware", "malware", "phishing", "unauthorised access", "unauthorized access", "security incident", "data leak", "data theft"], "literal": false },
  "period": { "from": "2022-10-01", "to": "2022-12-31", "read_from": "2022-10-01", "read_to": "2022-12-31", "label": "2022-10-01 to 2022-12-31", "assumed": false },
  "latest": { "date": "2022-12-19", "form": "ASX announcement", "url": "https://www.asx.com.au/asx/v2/statistics/displayAnnouncement.do?display=pdf&idsId=02614352", "headline": "Cybercrime - Bannister Law OAIC representative complaint" },
  "forms": [],
  "resolved_from": "The name \"Medibank\" was resolved to ASX:MPL (MEDIBANK PRIVATE LIMITED) by the TradingView ASX scanner (query \"Medibank\").",
  "source": "ASX announcements (asx.com.au historical list and ASX latest-announcements feed)",
  "source_url": "https://www.asx.com.au/markets/company/MPL",
  "sources": [
    { "name": "TradingView ASX scanner", "url": "https://scanner.tradingview.com/australia/scan", "status": "ok", "value": "ASX:MPL (query \"Medibank\")" },
    { "name": "ASX historical announcements 2022", "url": "https://www.asx.com.au/asx/v2/statistics/announcements.do?by=asxCode&asxCode=MPL&timeframe=Y&year=2022", "status": "ok", "value": 55 },
    { "name": "ASX latest announcements JSON (asx.api.cmfyapp.com)", "url": "https://asx.api.cmfyapp.com/asx-research/1.0/companies/MPL/announcements", "status": "ok", "value": 5 },
    { "name": "ASX latest announcements JSON (asx.api.markitdigital.com)", "url": "https://asx.api.markitdigital.com/asx-research/1.0/companies/MPL/announcements", "status": "ok", "value": 5 }
  ],
  "method": "ASX announcements: the historical announcements list (asx.com.au, one page per calendar year touched by the period) merged by UTC minute and headline with ASX's latest-announcements JSON feed (two hosts); dates and times converted to Australia/Sydney with the UTC offset; topic filter by the documented headline keywords; newest first",
  "read_at": "2026-12-23T07:44:23.286Z"
}
```

The same question through the filings miner (`monitorFilings('Medibank', 'October-December 2022',
'Medibank announcements about its cyber incident in October-December 2022')`, 2281 ms in an
earlier uncached run) returns the same counts and list (`identifier` `ASX:MPL`, `filing_count`
11). Note the period form: the
filings miner reads `October-December 2022` as 2022-10-01 to 2022-12-31 (a month-range pattern
was added to `parsePeriod` for this; single months and all existing forms parse as before).

## Example 3: Qantas announcements, July 2025 (no topic)

Request:

```
GET https://truth.truvian.xyz/intel/asx/announcements?code=QAN&from=2025-07-01&to=2025-07-31
```

Actual response, captured 2026-12-23 (1151 ms; `announcements` shown in full — there are two):

```json
{
  "answer": "QANTAS AIRWAYS LIMITED (ASX:QAN) released 2 ASX announcements from 2025-07-01 to 2025-07-31, 0 of them price-sensitive. Latest: 11 Jul 2025, 4:27 pm Sydney (06:27 UTC): Notification of cessation of securities - QAN, https://www.asx.com.au/asx/v2/statistics/displayAnnouncement.do?display=pdf&idsId=02968712. Announcements come from ASX's historical announcements list (asx.com.au, calendar year 2025) merged with ASX's latest-announcements feed; times are Sydney local (AEST/AEDT) with the UTC equivalent.",
  "brief": "QAN 2 ASX announcements, 2025-07-01 to 2025-07-31",
  "entity": "QANTAS AIRWAYS LIMITED",
  "identifier": "ASX:QAN",
  "code": "QAN",
  "company": "QANTAS AIRWAYS LIMITED",
  "filing_count": 2,
  "filing_count_in_period": 2,
  "price_sensitive_count": 0,
  "price_sensitive_count_in_period": 0,
  "filings": [
    "Notification of cessation of securities - QAN (2025-07-11, ASX:QAN)",
    "Qantas Cyber Incident (2025-07-02, ASX:QAN)"
  ],
  "urls": [
    "https://www.asx.com.au/asx/v2/statistics/displayAnnouncement.do?display=pdf&idsId=02968712",
    "https://www.asx.com.au/asx/v2/statistics/displayAnnouncement.do?display=pdf&idsId=02964869"
  ],
  "announcements": [
    {
      "headline": "Notification of cessation of securities - QAN",
      "sydney_time": "2025-07-11T16:27:00+10:00",
      "utc_time": "2025-07-11T06:27:00Z",
      "price_sensitive": false,
      "pages": 4,
      "document_url": "https://www.asx.com.au/asx/v2/statistics/displayAnnouncement.do?display=pdf&idsId=02968712",
      "document_id": "02968712",
      "document_key": null,
      "announcement_type": null,
      "source": "asx.com.au historical announcements"
    },
    {
      "headline": "Qantas Cyber Incident",
      "sydney_time": "2025-07-02T09:02:00+10:00",
      "utc_time": "2025-07-01T23:02:00Z",
      "price_sensitive": false,
      "pages": 2,
      "document_url": "https://www.asx.com.au/asx/v2/statistics/displayAnnouncement.do?display=pdf&idsId=02964869",
      "document_id": "02964869",
      "document_key": null,
      "announcement_type": null,
      "source": "asx.com.au historical announcements"
    }
  ],
  "announcements_truncated": false,
  "topic": null,
  "period": { "from": "2025-07-01", "to": "2025-07-31", "read_from": "2025-07-01", "read_to": "2025-07-31", "label": "2025-07-01 to 2025-07-31", "assumed": false },
  "latest": { "date": "2025-07-11", "form": "ASX announcement", "url": "https://www.asx.com.au/asx/v2/statistics/displayAnnouncement.do?display=pdf&idsId=02968712", "headline": "Notification of cessation of securities - QAN" },
  "forms": [],
  "resolved_from": null,
  "source": "ASX announcements (asx.com.au historical list and ASX latest-announcements feed)",
  "source_url": "https://www.asx.com.au/markets/company/QAN",
  "sources": [
    { "name": "ASX historical announcements 2025", "url": "https://www.asx.com.au/asx/v2/statistics/announcements.do?by=asxCode&asxCode=QAN&timeframe=Y&year=2025", "status": "ok", "value": 49 },
    { "name": "ASX latest announcements JSON (asx.api.cmfyapp.com)", "url": "https://asx.api.cmfyapp.com/asx-research/1.0/companies/QAN/announcements", "status": "ok", "value": 5 },
    { "name": "ASX latest announcements JSON (asx.api.markitdigital.com)", "url": "https://asx.api.markitdigital.com/asx-research/1.0/companies/QAN/announcements", "status": "ok", "value": 5 }
  ],
  "method": "ASX announcements: the historical announcements list (asx.com.au, one page per calendar year touched by the period) merged by UTC minute and headline with ASX's latest-announcements JSON feed (two hosts); dates and times converted to Australia/Sydney with the UTC offset; topic filter by the documented headline keywords; newest first",
  "read_at": "2026-12-23T07:44:24.437Z"
}
```

Qantas filed two announcements in July 2025: "Qantas Cyber Incident" on 2 July 2025, 9:02 am
Sydney (not price-sensitive, 2 pages), and a securities notice on 11 July. Adding
`topic=cyber` (or asking "Qantas cyber incident announcements in July 2025" in the filings miner)
returns 1 of 2: `Qantas Cyber Incident` (2 July 2025, 9:02 am Sydney / 2025-07-01T23:02:00Z, not
price-sensitive, 2 pages, `idsId` 02964869).

## Example 4: the filings miner, `REGULATORY_FILING_MONITOR_GENERAL` (no topic)

`monitorFilings('ASX:WOW', 'December 2026')` (captured 2026-12-23; `filings` trimmed to 3 of 10):

```
answer: WOOLWORTHS GROUP LIMITED (ASX:WOW) released 10 ASX announcements from 2026-12-01 to 2026-12-31, 3 of them price-sensitive. Latest: 21 Dec 2026, 4:55 pm Sydney (05:55 UTC): Appendix 3Y - Jon Alferness, https://www.asx.com.au/asx/v2/statistics/displayAnnouncement.do?display=pdf&idsId=03181348. Announcements come from ASX's historical announcements list (asx.com.au, calendar year 2026) merged with ASX's latest-announcements feed; times are Sydney local (AEST/AEDT) with the UTC equivalent. The period ended after today (2026-12-23), so it was read to 2026-12-23.
brief: WOW 10 ASX announcements, December 2026
entity: WOOLWORTHS GROUP LIMITED
identifier: ASX:WOW
filing_count: 10
filings: ["Appendix 3Y - Jon Alferness (2026-12-21, ASX:WOW)", "Notification regarding unquoted securities - WOW (2026-12-21, ASX:WOW)", "Further update on criminal cyber incidents [price-sensitive] (2026-12-16, ASX:WOW)"]
urls: ["https://www.asx.com.au/asx/v2/statistics/displayAnnouncement.do?display=pdf&idsId=03181348", "https://www.asx.com.au/asx/v2/statistics/displayAnnouncement.do?display=pdf&idsId=03181343", "https://www.asx.com.au/asx/v2/statistics/displayAnnouncement.do?display=pdf&idsId=03179588"]
period: {"from":"2026-12-01","to":"2026-12-31","read_from":"2026-12-01","read_to":"2026-12-23","label":"December 2026","assumed":false}
latest: {"date":"2026-12-21","form":"ASX announcement","url":"https://www.asx.com.au/asx/v2/statistics/displayAnnouncement.do?display=pdf&idsId=03181348","headline":"Appendix 3Y - Jon Alferness"}
```

Through the Fastify miner (`buildFilingsMiner()` with `app.inject`), `GET /monitor?entity=WOW&period=December%202026`
returned HTTP 200 with that body, `GET /monitor?entity=ASX:ZZZZ&period=2026` returned HTTP 404
(`NOT_FOUND`: `"ZZZZ" is not an ASX code: ASX lists no company or security with that code`), and
`GET /monitor?entity=WOW&period=not-a-period` returned HTTP 400 (`INVALID_INPUT`).

## Example 5: a security code and the error paths

- `asxAnnouncements({ code: 'NABPH', from: '2026-11-01', to: '2026-12-23' })` → `ASX:NABPH`,
  `entity` `NATIONAL AUSTRALIA BANK LIMITED`, 5 announcements from the JSON feed only. `NABPH` is a NAB capital note, not a 3-character
  company code, so the historical list answers "does not match any companies code" and the answer
  says: "ASX's historical announcements list covers company codes only and does not hold NABPH,
  so this answer comes from ASX's latest-announcements feed alone, which carries only the most
  recent announcements and may be incomplete." `pages` is `null`, `document_url` is the
  `file/<documentKey>` PDF. The `sources` list shows the historical page with status
  `code not found on the historical list`.
- `asxAnnouncements({ code: 'ZZZZ' })` → `LiveNotFoundError`: `ASX lists no company or security
  with the code "ZZZZ"` (HTTP 404).
- `asxAnnouncements({ company: 'Australia Post', from: '2026-01-01', to: '2026-12-31' })` →
  `LiveNotFoundError`: `no ASX-listed company matches "Australia Post" (TradingView ASX scanner
  and Yahoo Finance search)` (HTTP 404). Australia Post is government-owned, not ASX-listed.
- `monitorFilings('Bunnings', '2025')` → EDGAR answered HTTP 500 for the name lookup and no ASX
  listing matches "Bunnings", so the EDGAR upstream error is re-raised (HTTP 502), as before.
  Bunnings is a Wesfarmers brand, not a listed company; ask `Wesfarmers` (or `WES`).

## How answers are verified

- `src/scripts/test-asx-announcements.ts` offline (22 tests): HTML row parsing (price-sensitive
  marker, page count, `idsId` and old `documentNumber` links, `&amp;` decoding, midnight/noon,
  invalid-code and empty-year pages), JSON parsing, merging and deduplication, Sydney time
  conversion including both daylight-saving boundaries, every topic's detection and headline
  match, name variants and the plausibility check (including question phrasing such as "news for
  Woolworths"), mention/code parsing, the exact answer and title wording for topic, no-topic,
  empty, single-announcement, literal-topic, limited and 25-row-capped responses, period
  clamping, input validation, and SEC EDGAR / Companies House parse regressions (`splitEntity`,
  `formsIn`, `parsePeriod`).
- `LIVE=1` (28 tests in total): reads the live lists for the three Cascade examples and asserts
  the identifiers, counts, headlines, `idsId`s, `documentKey`, page counts, price-sensitive
  flags, Sydney offsets and UTC instants; checks that the monitor routes `WOW`, `ASX:WOW`,
  `WOW.AX`, `Woolworths Group (ASX:WOW)` and `Woolworths Group` to `ASX:WOW`, `Medibank` to
  `ASX:MPL`, `Qantas` to `ASX:QAN`; checks "ASX news for Woolworths" → `ASX:WOW`, the delisted
  code `NCM` (111 announcements in 2022) via `code` and `company`, the `ASX:WOW 10-K` form note
  and the single-announcement wording; and checks that the SEC EDGAR and Companies House routes
  are unchanged: `Amcor 10-Q` (CIK 1748790, 3 filings), `News Corp` (CIK 1564708, SEC EDGAR),
  `Rio Tinto` (SEC EDGAR) and `Greggs PLC accounts` (Companies House 00502851, 1 filing).
- Cross-checks made while building: the historical table and the JSON feed agreed on every one of
  the latest 5 items for WOW, TLS, WES, NAB, QAN and CBA (headline, minute, price-sensitive
  flag); Medibank's 11 cyber-keyword announcements in Q4 2022 match the dates and the two `idsId`s
  named in the recon notes (02581779 for 13 Oct, 02584682 for 19 Oct); the Qantas 2 July 2025
  row was confirmed in the raw HTML.
- Independent re-check on 2026-12-23 (verifier): the year pages were downloaded again and parsed
  with a separate parser, and the counts agreed with the module — WOW 2026: 55 rows (10 in
  1–23 December, 3 price-sensitive, 4 cyber headlines); MPL 2022: 55 rows (27 in Q4, 13
  price-sensitive, 11 cyber headlines, 7 of them price-sensitive); QAN 2025: 49 rows (2 in
  July); TLS 2025: 160 rows (10 price-sensitive); WES 2024: 45 rows (7 price-sensitive); NCM
  2022: 111 rows (27 price-sensitive); WOW 1999: 191 rows (18 price-sensitive, no page counts).
  The two JSON hosts returned identical bytes for WOW; the `file/<documentKey>` link returned a
  2-page PDF (`application/pdf`, 129,837 bytes for `2924-03177252-2A1718177`).
- Determinism: for the same upstream data the announcements, titles, URLs and counts are
  identical (sorted newest first with headline and document id as tie-breakers; no randomness).
  `read_at` is the only field that changes between calls, and caches (5–10 minutes for ASX
  pages and the JSON feed, 24 hours for name resolutions) return the same stored data within
  their window.

## Known limitations

- **ASX's terms restrict commercial use.** See the licensing section below. This module reads
  ASX's public lists; before using it in a commercial product or forwarding announcement
  content beyond private/personal use, ASX's express written authority is required.
- **Historical list covers 3-character company codes only.** Security codes (NABPH, NABHA, ...)
  and any longer code are answered from the latest-announcements feed alone: at most the 5 most
  recent announcements, and the answer says the list may be incomplete. A period entirely in the
  past for such a code returns 0 with that note.
- **The JSON feed carries the 5 most recent items and no history.** It is used to fill recent
  announcements that the year page may not yet list and to add `documentKey` /
  `announcementType` to the newest rows; everything older comes from the year page.
- **One HTTP request per calendar year** to `www.asx.com.au`, sequentially (polite to ASX, but a
  10-year period is 10 requests, each up to a few seconds; a large year such as MQG 2026 is
  ~950 KB). Periods over 10 years are refused.
- **`pages` is `null`** for announcements listed only in the JSON feed (the feed has file size,
  not page count).
- **The search by code uses ASX's first-3-characters rule.** For 1–3 character codes this is the
  code itself. Longer codes do not work on the historical list (see above), so the prefix rule
  cannot pull in another company's rows in practice.
- **Topic filter is headline-only.** It never reads the PDFs. A headline without a keyword is
  not evidence of absence, and a keyword match is not evidence that the announcement is about an
  incident. The counts are "announcements whose headline contains one of these keywords".
- **Name resolution** depends on TradingView's scanner (unofficial, may change or rate-limit) and
  Yahoo search (rate-limited on 2026-12-23 with a browser User-Agent; the research User-Agent
  worked). An ambiguous name resolves to the largest ASX listing whose description shares a
  meaningful word ("Bank" → CBA); a generic plural can match a fund or ETF ("Banks" → ASX:BNKS, a
  BetaShares ETF), so ask with the code when the company is ambiguous. A name that matches an SEC
  filer (Telstra, Wesfarmers, Woolworths, Amcor, News Corp, Atlassian, Rio Tinto) stays on EDGAR
  unless the request mentions ASX/Australia or gives the code, per the routing rule. A name with
  a UK hint ("... Limited", "PLC") tries Companies House first ("Woolworths Group Limited" → UK
  company 12811756). A delisted code is not recognised from a bare token in the monitor (`NCM`
  falls through to a UK company named NCM); ask `ASX:NCM`. The direct route accepts a delisted
  code as `code` or `company`.
- **No PDF content, no announcement bodies.** The module returns headlines, times, flags, page
  counts and links; reading what an announcement contains means fetching the linked document.
- **Forms named with an ASX entity.** A form named with a *marked* ASX code (`ASX:WOW 10-K`,
  `ASX:WOW annual report`, `Woolworths Group (ASX:WOW) 10-K`) is answered from all ASX
  announcements in the period, and the answer notes that ASX has no SEC/UK form types so the
  filter was not applied. A bare ASX code with an SEC-only form (`WOW 10-K`, `WOW 8-K`) stays on
  EDGAR by design (so US tickers keep their meaning) and currently returns 404 because EDGAR has
  no filer with ticker `WOW`. `WOW annual report` does reach ASX, because "annual reports" is not
  an SEC-only form.
- **The filings miner's `/health`** still lists only SEC EDGAR and UK Companies House as sources
  (`src/filings/miner.ts` was deliberately not edited).
- **Not deployed.** The direct route is not mounted and the live filings miner does not yet run
  this code; the live `/filings/monitor` answered `WOW` from Companies House (06750619) when
  probed on 2026-12-23.

## Unresolved issues

- The public route `https://truth.truvian.xyz/intel/asx/announcements` needs mounting in the
  live server (the live miner's route table and nginx prefix), and the filings miner needs a
  restart to pick up the ASX branch. Neither was done here.
- `telegraph/truvian-filings-miner.yaml` does not mention ASX in its description or examples.
  That is intentional for this change (the descriptor must not change), but a future descriptor
  revision should add ASX announcements to the description and a sample query.
- ASX has not been asked for commercial-use authority; the terms gate says it is required for
  commercial use. This is a legal question for Truvian, not something the code can settle.
- Whether ASX's historical year page is regenerated continuously or cached for a few minutes was
  not measured; the JSON feed covers the gap for the newest items, but an announcement published
  in the last few minutes could in principle be missing from both lists.
- The second JSON host (`asx.api.markitdigital.com`) was live again on 2026-12-23 after a recon
  note recorded 404s; which host ASX intends as canonical is not documented anywhere found.

## Licensing and terms

**ASX.** Every `displayAnnouncement.do?display=pdf&idsId=...` link serves a terms gate (an HTML
page of about 4.7 KB for `idsId=03181348` on 2026-12-23) before the PDF. It says, verbatim:

> Real time company announcements are freely available on our site for investors' private and
> personal use. A distinction is drawn however where use is for a 'commercial' as opposed to
> 'private or personal' purpose. Should you wish to access and use this information for a
> commercial purpose, the express written authority of ASX is required.

and lists the categories it treats as professional or commercial use, including "You are seeking
to access and use the information other than for private or personal investment purposes", "You
are seeking to access and use the information in connection with any trade or business", and "You
are engaged in the business of accessing or aggregating information and redistributing or
otherwise furnishing that information to third parties". The gate ends with a confirmation:

> I confirm that any content I access will not be used for any commercial purpose in the context
> as explained above, without the express written authority of ASX.

The page points to ASX's General Conditions (`http://www.asx.com.au/legal/general_conditions.htm`,
which redirected to `https://www.asx.com.au/` when fetched on 2026-12-23; the current terms page
is `https://www.asx.com.au/legals/terms-of-use.html`) and mentions ASX ComNews and ASX ComNews
Direct as the commercial products. The historical list page itself is
`https://www.asx.com.au/markets/trade-our-cash-market/historical-announcements`. Source URL for
the quoted gate: `https://www.asx.com.au/asx/v2/statistics/displayAnnouncement.do?display=pdf&idsId=03181348`.

**TradingView.** The Australia scanner (`https://scanner.tradingview.com/australia/scan`) is a
public endpoint of tradingview.com; it is used only to resolve a company name to an ASX code.
No prices or other TradingView data are returned. TradingView's own terms govern its use.

**Yahoo Finance.** `https://query2.finance.yahoo.com/v1/finance/search` is a public endpoint of
Yahoo Finance, used only as a fallback name lookup; Yahoo's terms govern its use.

**Filings documents.** The module links to ASX's documents and does not copy them. Copyright in
each announcement belongs to the company that filed it.
