# Dependency map — observed third-party dependencies and shared infrastructure

Package: `dependency-map`. Module `src/live/deps.ts`, watchlist `data/deps/au-watchlist.json`,
sweep CLI `src/scripts/sweep-deps.ts`, tests `src/scripts/test-deps.ts`.

This is Cascade's "shared infrastructure and dependencies" capability. It answers three
questions for Australian organisations from public, keyless sources:

1. Which third-party services does a domain's homepage depend on right now? (`depsLookup`)
2. Which watched domains show a given vendor, according to the latest full sweep? (`depsVendor`)
3. Which vendors and infrastructure do two or more given domains share? (`depsShared`)

It also keeps dated snapshots so changes between sweeps can be reported (`runSweep`,
`depsChanges`).

**What it is not.** A shared vendor or shared infrastructure is exposure, not evidence of a
shared attack or of compromise. Every answer says so, and the response carries the same
sentence in `caveat`. The capability never says a domain was "affected": that needs
independent evidence (a vendor naming the customer, the site returning vendor errors, a
regulator or ASX notice) which this module does not produce. A conditional statement —
"would be exposed if X is unavailable or compromised" — is kept in a separate
`conditional_exposure` array from the evidence. Shared CDN, shared DNS, shared IP or a common
script are never treated as a shared incident.

No Telegraph intent fits this capability yet. Since 27 Dec 2026 the four routes are declared as
endpoints of miner 7068 (`/deps/lookup`, `/deps/shared`, `/deps/vendor`, `/deps/changes`, served at
`/intel/url/deps/*`; updateMiner tx `0x0cba0776a5dbc0c7a60c70a760d8d71da7987226d0a9b537f2441fde403acb85`), so an agent can call them through Telegraph as direct
endpoint calls (`telegraph_ask_miner` with `endpoint`). 7068's scored answer stays `/verdict`. If a future
intent asks for third-party dependency or shared-infrastructure evidence, `depsLookup` /
`depsShared` are the handler functions to wire to it.

## Routes

The public route is `https://truth.truvian.xyz/intel/deps/...` (wired by the intel server;
the handlers are plain async functions that take the query/body object).

| Route | Handler | Method | Input |
|---|---|---|---|
| `/intel/deps/lookup` | `depsLookup(input)` | GET or POST | `domain=<domain>` (aliases: `host`, `q`, `query`, `url`) |
| `/intel/deps/vendor` | `depsVendor(input)` | GET | `vendor=<name>` (aliases: `name`, `provider`, `q`) |
| `/intel/deps/shared` | `depsShared(input)` | GET | `domains=a,b,c` (2 to 10 comma-separated domains; array also accepted) |
| `/intel/deps/changes` | `depsChanges(input)` | GET | `since=<iso>` (optional; aliases `from`, `after`) |

Errors use the shared live classes: `LiveInputError` → HTTP 400, `LiveNotFoundError` → 404
(no snapshot, or no snapshot at/before `since`), `LiveUpstreamError` → 502 (both DNS resolvers
unreachable for a lookup; no snapshot could be scanned for `shared`). A domain that does not
resolve (NXDOMAIN) is **not** a 404: it is a valid "not observable" observation.

Every response has the common envelope: `answer` (plain sentences, result first, then how it
was formed and from which sources), `brief` (one sentence, at most 80 characters), structured
fields, `sources` (each with its own `status` and `url`), `method`, `caveat`, and `read_at`
(ISO UTC). Responses are deterministic for identical upstream data: stable ordering, no
randomness, no timestamps of "now" inside evidence (only `observed_at` / `read_at`).

## What one lookup does

`depsLookup` performs one live scan of one domain (the same scan `depsShared` and the sweep
use; results are cached in-process for 10 minutes):

1. **DNS over HTTPS.** Cloudflare DoH (`https://cloudflare-dns.com/dns-query?name=..&type=..`,
   `accept: application/dns-json`) is the primary resolver; Google Public DNS
   (`https://dns.google/resolve`) is queried only when Cloudflare returns an error, a non-zero
   DNS status or no answer. Records: `NS`, `MX`, `TXT` (SPF includes and verification keys),
   the `CNAME` chain for `www.<domain>` and for the apex (up to 10 hops), and `A` records of
   the final `www` host (apex when `www` has none). If the `NS` query for `<domain>` returns
   NXDOMAIN (DoH status 3, or 2 from some resolvers) and the second resolver confirms it, the
   scan stops and reports "not observable: DNS NXDOMAIN" without fetching the homepage, TLS or
   ASN.
2. **Homepage.** `https://www.<domain>/` is fetched once with a 25 s timeout, an 8 MB cap on
   the decompressed body, redirects followed manually (up to 6) so every hop's response
   headers and `Set-Cookie` headers are captured. If the `www` host fails or does not return
   2xx — including when only `www.<domain>` is NXDOMAIN while `<domain>` resolves, as for
   `lounge.com.au` — `https://<domain>/` is fetched as a fallback. The request is an ordinary
   GET with the User-Agent `Truvian intelligence (+https://truvian.xyz)`; no browser UA, no
   attempt to pass a bot challenge. A non-2xx response, a known block/challenge page, a
   redirect to a bot-challenge host (`validate.perfdrive.com`, Radware), a body under 8,000
   bytes, a timeout, a TLS error or a DNS failure is recorded as **not observable** with its
   block type — never as "no dependency". Response headers and cookies from a bot-challenge
   host are not fingerprinted as the site's dependencies, and the challenge URL's query string
   is dropped from `final_url`.
3. **TLS certificate** on `www.<domain>:443` (apex fallback), verified; issuer and subject are
   recorded as an **observation only**.
4. **ASN** of the `A` records via RIPEstat (`network-info`, then `as-overview`), cached by IP
   for 24 hours; concurrent lookups of one ASN share a single `as-overview` request, and a
   failed or empty holder answer is not cached (the ASN is still reported, with holder
   `unknown holder`). Recorded as an **observation only**.
5. **Fingerprinting** against the validated rule table (below) and assembly of dependencies,
   providers, observations, conditional exposure and sources.

Typical cost is 0.4–1.2 s per domain; the worst case is 25 s when the `www` host fails
quickly and the apex host times out (as `qantas.com` does from some networks). A 94-domain
sweep with 8 workers takes about 25 s.

## Evidence tiers and wording

The tiers are the ones the 2026-12-23 scout validated over 101 Australian domains, applied
exactly as written here:

| Tier | Signals | Wording | `uses` |
|---|---|---|---|
| **strong** | response headers (`server`, `powered-by`, `x-dw-request-base-id`, `cf-ray`, `x-amz-cf-id`, `akamai-grn`, `x-vercel-id`, `x-iinfo`, `x-datadome`, …), `Set-Cookie` names, CNAME targets (`shops.myshopify.com`, `*.cloudfront.net`, `*.edgekey.net`, `vercel-dns-*.com`, `*.incapdns.net`, …), `<script src>` / `<link href>` / `<img src>` / `<iframe src>` / `<meta content>` tag hosts on the homepage HTML (`cdn-widgetsrepository.yotpo.com`, `staticw2.yotpo.com`, …) | `uses X` | `true` |
| **medium** | inline-script or config token hosts, HTML config tokens (`yotpo_app_key`), TXT verification records (`klaviyo-site-verification=`, `MS=`, `google-site-verification=`, …), SPF `include:` targets, NS records, MX records | `observed on the homepage config (X)`; `holds a X verification record` / `holds an X verification record` (a/an follows the provider name: "an Apple", "an Anthropic", "an OpenAI", "a OneTrust"); `authorises X to send its mail`; `delegates its DNS to X`; `routes its mail through X` | `false` |
| **observation** | TLS certificate issuer; ASN announcing the edge IP | `observation only: X` (in `observations`, not in `dependencies`) | — |

Medium evidence never produces "uses X". NS and MX are DNS records and are worded as
delegation and mail routing; the scout's original table marked some NS/SPF rows "strong", but
this implementation follows the Cascade tier definitions, in which only headers, cookies,
CNAME targets and tag hosts are strong. Observations are never used to attribute a provider:
Let's Encrypt issues certificates for Shopify, Vercel and Cloudflare alike, and edge IPs are
often announced by a different network than the hosting provider (for example Vercel IPs
announced by AS16509 Amazon).

Each dependency entry carries the exact evidence string (the header, record, cookie name or
URL observed), the signal kind, the tier, `observed_at` (UTC), the tier-appropriate `wording`
and `uses`. Cookie values are elided (`Set-Cookie: _shopify_essential=...`); header values and
URLs are kept up to 220 characters.

**Yotpo-specific handling.** A Yotpo script tag host is strong. An inline script reference
(`staticw2.yotpo.com` in a script body) is medium. A bare `yotpo` token in config/HTML
(`yotpo_app_key`, `YOTPO_REVIEWS_APP_ID`, `yotpo-widget-instance`, `yotpo_pixel`, …) is
medium (`html_text`). A flag that explicitly disables Yotpo — e.g.
`"yotpoStarRatingEnabled":false,"yotpoStarRatingWidgetCode":""` on `sheridan.com.au` — is
**not** counted.

## The watchlist

`data/deps/au-watchlist.json` (`schema: truvian.cascade.dependency-map.watchlist/1`) holds 94
domains, each `{domain, name, sector}` with an optional `note`:

- the 17 named large organisations: Woolworths (`woolworths.com.au`), Woolworths Group
  (`woolworthsgroup.com.au`), Bunnings, NAB, Australia Post, Department of Home Affairs,
  Coles, Qantas, Optus, Medibank, JB Hi-Fi, Kmart, BIG W, Myer, David Jones, Chemist Warehouse
  and Officeworks;
- the retailers from the scout's 2026-12-23 sweep.

Seed problems the scout reported were fixed as follows:

| Removed | Why | Replacement |
|---|---|---|
| `hismile.com`, `hismile.com.au` | no resolution (`ENOTFOUND`; TLS hostname mismatch) | none (no working domain found) |
| `penation.com`, `penation.com.au` | NXDOMAIN | `pe-nation.com` (P.E Nation; homepage returns 200) |
| `zanui.com.au` | NXDOMAIN | none |
| `mydeal.com.au` | returns HTTP 410 | none |
| `zeroco.com.au` | Shopify "store unavailable" (HTTP 404) | none |
| `rebel.com.au` | unrelated software site | `rebelsport.com.au` (Rebel Sport) was already in the list |

`lounge.com.au` is kept with a note: the apex answers, `www.lounge.com.au` does not (the scan
falls back to the apex). `anaconda.com.au` and `qantas.com` are kept with a note: their
homepages timed out from the build network on 2026-12-23, so only their DNS and CNAME records
(not response headers) are observable, and they are named organisations.

## Sweeps, snapshots and changes

`runSweep(opts?)` scans the watchlist with bounded concurrency (default **8**; `opts.concurrency`
may change it) and writes a dated snapshot to the cache directory given by env `DEPS_CACHE_DIR`
(default `<repo>/.cache/deps/`). Earlier snapshots are kept; nothing is overwritten. The file
name is `snapshot-<captured_at with ':' and '.' replaced by '-'>.json`. The snapshot schema is
`truvian.cascade.dependency-map.snapshot/1` and holds `captured_at`, `duration_ms`,
`watchlist_size`, `failed_domains`, and `domains` keyed by domain with `name`, `sector`,
`observed_at`, `homepage`, `not_observable`, `dependencies`, `observations` and
`conditional_exposure`.

CLI:

```
npx tsx src/scripts/sweep-deps.ts                    # all watched domains, concurrency 8
npx tsx src/scripts/sweep-deps.ts --domains=bonds.com.au,billabong.com.au,boody.com
npx tsx src/scripts/sweep-deps.ts --concurrency=4 --cache-dir=/path --quiet
```

The latest full sweep in the build cache is `snapshot-2026-12-23T07-47-53-911Z.json`: 94 domains
in 26.6 s, 59 homepages observable, 35 not observable, 93 domains with at least one strong
signal (1006 strong signals, 1728 medium signals, 187 observations), no failed domains.

`depsChanges({since})` compares the latest snapshot with the last snapshot captured at or
before `since` (or with the previous snapshot when `since` is omitted). It lists per domain
the providers that **appeared** and **disappeared**, and any **tier change** (for example
strong → medium). Two honesty rules apply:

- If the domain's homepage HTML was not observable in either sweep (blocked or failed in
  either), page-derived signals (`html_resource`, `html_text`, `http_header`, `set_cookie`)
  are excluded from the comparison and the domain is listed in `html_not_comparable` with
  `reason: "blocked"`. A challenge page's headers and cookies are not the site's, and a page
  that was hidden behind a block in one sweep is not evidence that a dependency appeared or
  disappeared; such domains are instead listed in `newly_not_observable` / `newly_observable`.
- If the homepage response size changed by more than 2× between the two sweeps (for example a
  1.0 MB page in one sweep and a 15 KB degraded or bot-challenge page in the next), the same
  page-derived signals are excluded with `reason: "response_size_changed"`, and the byte
  counts are shown. DNS records and CNAME targets are independent of the page and are still
  compared in both cases.

## Inputs and outputs

### `depsLookup({domain})`

Input: `domain` (required; a hostname or URL; `www.` is stripped, lower-cased). Throws
`LiveInputError` for an empty or malformed domain, `LiveUpstreamError` if both DNS resolvers
fail.

Output fields:

| Field | Meaning |
|---|---|
| `answer`, `brief` | result sentence(s) and ≤80-character brief |
| `domain` | normalised domain |
| `organisation`, `sector`, `in_watchlist` | watchlist metadata when the domain is watched |
| `observed_at` | UTC time of the scan |
| `homepage` | `{url, final_url, http_status, bytes, blocked, block_type, detail}` |
| `not_observable` | `null`, or `{scope: "homepage HTML", block_type, detail, note}` when blocked or failed |
| `dependencies[]` | every signal: `{provider, category, tier, signal, evidence, observed_at, wording, uses}`; strong first, then by provider |
| `providers[]` | one summary per provider: `{provider, category, tier, uses, signals, wording, evidence}` |
| `observations[]` | `{kind: "tls_issuer"\|"ip_asn", subject, evidence, observed_at, note}` — never used to attribute a provider |
| `conditional_exposure[]` | `{provider, tier, statement}`: "would be exposed if X is unavailable or compromised …" |
| `caveat` | the exposure-not-attack sentence |
| `sources[]` | `{name, url, status, detail}` for each resolver, homepage attempt, TLS check and RIPEstat call |
| `method`, `read_at` | how it was formed; ISO UTC time the response was assembled |

Block types: `cloudflare_challenge`, `imperva_challenge`, `aws_waf_challenge`,
`cloudfront_403`, `datadome_block`, `shopify_unavailable`, `radware_challenge`, `http_error`,
`small_body`, `timeout`, `dns_nxdomain`, `tls_error`, `network_error`. `radware_challenge` is
a redirect to `validate.perfdrive.com` or a page headed "Radware Captcha Page" (served with
HTTP 200); `dns_nxdomain` is reported for a domain that does not resolve at all.

### `depsVendor({vendor})`

Reads the latest snapshot (never a live scan). A provider matches when its normalised name
equals the query, or starts with the query followed by a space or `(` (so `shopify` matches
`Shopify`, `Shopify (Shop Pay)`, `Shopify (store email)`); `matched_providers` lists what
matched. Output: `vendor`, `matched_providers`, `sweep` (`captured_at`, `snapshot_file`,
`domains_scanned`, `observable_domains`, `not_observable_domains`), `strong_domains[]` and
`medium_only_domains[]` (each `{domain, name, sector, homepage_blocked, block_type, signals[]}`),
`counts`, `not_observable_without_match[]`, `caveat`, `sources`, `method`, `read_at`. A domain
counts as "uses the vendor" only when a **strong** signal matched; medium-only matches are
listed separately. Blocked domains with no match are listed because a dependency cannot be
ruled out for HTML that could not be read. `sources[0]` names the snapshot file
(`url: "snapshot:<file name>"`), not a local path. Throws `LiveNotFoundError` if no snapshot
exists.

### `depsShared({domains})`

Live scan of 2–10 domains (in-process cache 10 minutes). Signals are grouped by provider;
a provider is shared when it was observed on two or more of the given domains. Output:
`domains[]`, `observed_at`, `shared[]` sorted by `domain_count` desc, then strong before
medium, then provider name: `{provider, category, tier, uses, domain_count, domains[],
strong_domains[], wording, evidence[]}` where each evidence entry is
`{domain, tier, signal, evidence, observed_at, wording}` (up to three signals per domain).
Also `shared_strong`, `shared_medium_only`, `shared_observations[]` (same TLS issuer or ASN,
explicitly not attribution), `not_observable[]` (domains whose HTML could not be read),
`scan_errors[]`, `caveat`, `sources[]` (one per scanned domain), `method`, `read_at`.
Throws `LiveInputError` for fewer than two or more than ten domains, `LiveUpstreamError` if no
domain could be scanned.

### `depsChanges({since})`

Output: `baseline_captured_at`, `latest_captured_at`, `baseline_snapshot`, `latest_snapshot`,
`since`, `appeared[]` and `disappeared[]` (each `{domain, provider, category, tier, signal,
evidence, observed_at, wording}`), `tier_changed[]`, `added_domains[]`, `removed_domains[]`,
`html_not_comparable[]` (`{domain, reason, baseline_block_type, latest_block_type,
baseline_bytes, latest_bytes}`), `newly_not_observable[]`, `newly_observable[]`, `counts`,
`caveat`, `sources` (the baseline and latest snapshot names as `snapshot:<file name>`),
`method`, `read_at`. Throws `LiveInputError` for an unparseable `since`; `LiveNotFoundError`
when no snapshot exists, when no snapshot is at or before `since`, when `since` is after the
latest snapshot, or when only one snapshot exists and `since` is omitted. `html_not_comparable`
covers domains blocked in either sweep (`reason: "blocked"`) and domains whose response size
changed by more than 2× (`reason: "response_size_changed"`); for those domains
`html_resource`, `html_text`, `http_header` and `set_cookie` signals are excluded from
`appeared`, `disappeared` and `tier_changed`.

## Example requests and actual responses (captured 2026-12-23)

All examples below are real responses from this working tree after the fixes described under
"Known limitations and unresolved issues" (latest full sweep `snapshot-2026-12-23T07-47-53-911Z.json`).
Long arrays are trimmed and the trimming is marked with `// ...`; every `answer` and `brief` is verbatim.

### 1. `GET /intel/deps/lookup?domain=bonds.com.au`

```json
{
  "answer": "bonds.com.au (Bonds): uses Google Tag Manager, Optimizely, Vercel, Yotpo and Zendesk on strong evidence; 6 more providers are supported by medium evidence only (DomainNetwork, Google, Meta, Microsoft 365, Microsoft 365 (Exchange Online) and New Relic). The homepage at https://www.bonds.com.au/ returned HTTP 200 (470718 bytes) and was parsed. Observed on 2026-12-23T07:48:29.421Z (UTC) from the homepage, DNS-over-HTTPS records (Cloudflare primary, Google Public DNS fallback), the TLS certificate on port 443 and RIPEstat ASN data; 8 source checks, 16 dependency signals and 2 observations in total. Shared infrastructure or a shared vendor is exposure, not evidence of a shared attack or of compromise.",
  "brief": "bonds.com.au: 5 strong, 6 medium",
  "domain": "bonds.com.au",
  "organisation": "Bonds",
  "sector": "fashion/apparel",
  "in_watchlist": true,
  "observed_at": "2026-12-23T07:48:29.421Z",
  "homepage": {"url": "https://www.bonds.com.au/", "final_url": "https://www.bonds.com.au/", "http_status": 200, "bytes": 470718, "blocked": false, "block_type": null, "detail": null},
  "not_observable": null,
  "providers": [
    {"provider": "Google Tag Manager", "category": "tag manager", "tier": "strong", "uses": true, "signals": 1, "wording": "uses Google Tag Manager", "evidence": "www.googletagmanager.com x2 (tag-attribute) e.g. https://www.googletagmanager.com/ns.html?id=GTM-WMW3QT"},
    {"provider": "Optimizely", "category": "experimentation", "tier": "strong", "uses": true, "signals": 1, "wording": "uses Optimizely", "evidence": "cdn.optimizely.com x1 (tag-attribute) e.g. https://cdn.optimizely.com/js/4952133399740416.js"},
    {"provider": "Vercel", "category": "hosting/CDN", "tier": "strong", "uses": true, "signals": 3, "wording": "uses Vercel", "evidence": "www.bonds.com.au CNAME e2dfb834aa1e5a9c.vercel-dns-013.com"},
    {"provider": "Yotpo", "category": "reviews/UGC/loyalty", "tier": "strong", "uses": true, "signals": 1, "wording": "uses Yotpo", "evidence": "cdn-widgetsrepository.yotpo.com x1 (tag-attribute) e.g. https://cdn-widgetsrepository.yotpo.com/v1/loader/7IrUCEf8x3EGx9gZFte73MEpZChnr83M9kYvkNKc"},
    {"provider": "Zendesk", "category": "customer support", "tier": "strong", "uses": true, "signals": 1, "wording": "uses Zendesk", "evidence": "static.zdassets.com x1 (tag-attribute) e.g. https://static.zdassets.com/ekr/snippet.js?key=30eec56e-d4bd-460e-9e5a-f6b87d652ebc"},
    {"provider": "DomainNetwork", "category": "DNS", "tier": "medium", "uses": false, "signals": 3, "wording": "delegates its DNS to DomainNetwork", "evidence": "NS ns.domainnetwork.se"},
    {"provider": "Google", "category": "corporate SaaS", "tier": "medium", "uses": false, "signals": 2, "wording": "holds a Google verification record", "evidence": "TXT google-site-verification=prHIZJcj6DuvU8_Ze4eXPwQKJYkCY3-KX_5S2RiMGqk"},
    {"provider": "Meta", "category": "advertising", "tier": "medium", "uses": false, "signals": 1, "wording": "holds a Meta verification record", "evidence": "TXT facebook-domain-verification=patgkm86v1s6rlhu6l7i9w1y3ia8ht"},
    {"provider": "Microsoft 365", "category": "corporate SaaS", "tier": "medium", "uses": false, "signals": 1, "wording": "holds a Microsoft 365 verification record", "evidence": "TXT MS=ms38352099"},
    {"provider": "Microsoft 365 (Exchange Online)", "category": "email", "tier": "medium", "uses": false, "signals": 1, "wording": "routes its mail through Microsoft 365 (Exchange Online)", "evidence": "MX 10 bonds-com-au.mail.protection.outlook.com."},
    {"provider": "New Relic", "category": "observability/RUM", "tier": "medium", "uses": false, "signals": 1, "wording": "observed on the homepage config (New Relic)", "evidence": "js-agent.newrelic.com x1 (inline-script/config) e.g. e\"}),Object.defineProperty(e,\"__esModule\",{value:!0})},r.p=\"https://js-agent.newrelic.com/\",(()=>{const e={85:0,959:0};r.f.j=(t,n)=>{let i=r.o(e,t)?e"}
  ],
  "dependencies": [
    {"provider": "Google Tag Manager", "category": "tag manager", "tier": "strong", "signal": "html_resource", "evidence": "www.googletagmanager.com x2 (tag-attribute) e.g. https://www.googletagmanager.com/ns.html?id=GTM-WMW3QT", "observed_at": "2026-12-23T07:48:29.421Z", "wording": "uses Google Tag Manager", "uses": true},
    {"provider": "Optimizely", "category": "experimentation", "tier": "strong", "signal": "html_resource", "evidence": "cdn.optimizely.com x1 (tag-attribute) e.g. https://cdn.optimizely.com/js/4952133399740416.js", "observed_at": "2026-12-23T07:48:29.421Z", "wording": "uses Optimizely", "uses": true},
    {"provider": "Vercel", "category": "hosting/CDN", "tier": "strong", "signal": "dns_cname", "evidence": "www.bonds.com.au CNAME e2dfb834aa1e5a9c.vercel-dns-013.com", "observed_at": "2026-12-23T07:48:29.421Z", "wording": "uses Vercel", "uses": true},
    {"provider": "Vercel", "category": "hosting/CDN", "tier": "strong", "signal": "http_header", "evidence": "server: Vercel", "observed_at": "2026-12-23T07:48:29.421Z", "wording": "uses Vercel", "uses": true},
    {"provider": "Vercel", "category": "hosting/CDN", "tier": "strong", "signal": "http_header", "evidence": "x-vercel-id: fra1::jznt2-1798012109686-644ddc14fc06", "observed_at": "2026-12-23T07:48:29.421Z", "wording": "uses Vercel", "uses": true},
    // ... 11 more dependency signals trimmed
  ],
  "observations": [
    {"kind": "tls_issuer", "subject": "Let's Encrypt", "evidence": "TLS certificate for www.bonds.com.au:443 issued by O=Let's Encrypt CN=YE2; subject O=none CN=www.bonds.com.au", "observed_at": "2026-12-23T07:48:29.421Z", "note": "Observation only: a certificate issuer (for example Let's Encrypt) does not identify the hosting or edge provider and is not used to attribute one."},
    {"kind": "ip_asn", "subject": "AS16509 AMAZON-02 - Amazon.com, Inc.", "evidence": "64.239.109.1 announced by AS16509 AMAZON-02 - Amazon.com, Inc. (prefix 64.239.109.0/24)", "observed_at": "2026-12-23T07:48:29.421Z", "note": "Observation only: the network announcing an edge IP does not identify the hosting provider or origin and is not used to attribute one."}
  ],
  "conditional_exposure": [
    {"provider": "Google Tag Manager", "tier": "strong", "statement": "bonds.com.au would be exposed if Google Tag Manager is unavailable or compromised: its homepage at https://www.bonds.com.au/ loaded a resource from www.googletagmanager.com (www.googletagmanager.com x2 (tag-attribute) e.g. https://www.googletagmanager.com/ns.html?id=GTM-WMW3QT) on 2026-12-23T07:48:29.421Z."},
    {"provider": "Yotpo", "tier": "strong", "statement": "bonds.com.au would be exposed if Yotpo is unavailable or compromised: its homepage at https://www.bonds.com.au/ loaded a resource from cdn-widgetsrepository.yotpo.com (cdn-widgetsrepository.yotpo.com x1 (tag-attribute) e.g. https://cdn-widgetsrepository.yotpo.com/v1/loader/7IrUCEf8x3EGx9gZFte73MEpZChnr83M9kYvkNKc) on 2026-12-23T07:48:29.421Z."},
    // ... 9 more conditional statements trimmed (one per provider)
  ],
  "caveat": "Shared infrastructure or a shared vendor is exposure, not evidence of a shared attack or of compromise.",
  "sources": [
    {"name": "Cloudflare DNS-over-HTTPS", "url": "https://cloudflare-dns.com/dns-query?name=bonds.com.au&type=NS", "status": "ok (7 of 7 queries)", "detail": "primary resolver for NS, MX, TXT, CNAME and A records"},
    {"name": "Google Public DNS (DoH)", "url": "https://dns.google/resolve?name=bonds.com.au&type=NS", "status": "ok (2 of 2 fallback queries)", "detail": "second resolver, used only when Cloudflare returned no answer"},
    {"name": "Homepage", "url": "https://www.bonds.com.au/", "status": "HTTP 200", "detail": "HTML parsed, 470718 bytes"},
    {"name": "TLS certificate", "url": "tls://www.bonds.com.au:443", "status": "ok", "detail": "issuer O=Let's Encrypt CN=YE2 (observation only)"},
    {"name": "RIPEstat network-info", "url": "https://stat.ripe.net/data/network-info/data.json?resource=64.239.109.1", "status": "ok", "detail": "64.239.109.1 -> AS16509, prefix 64.239.109.0/24"},
    {"name": "RIPEstat as-overview", "url": "https://stat.ripe.net/data/as-overview/data.json?resource=AS16509", "status": "ok", "detail": "AMAZON-02 - Amazon.com, Inc."},
    {"name": "RIPEstat network-info", "url": "https://stat.ripe.net/data/network-info/data.json?resource=64.239.123.1", "status": "ok", "detail": "64.239.123.1 -> AS16509, prefix 64.239.123.0/24"},
    {"name": "RIPEstat as-overview", "url": "https://stat.ripe.net/data/as-overview/data.json?resource=AS16509", "status": "ok", "detail": "AMAZON-02 - Amazon.com, Inc."}
  ],
  "method": "one live scan: DNS-over-HTTPS (Cloudflare primary, Google fallback) for NS, MX, TXT, CNAME and A records; one homepage fetch (25 s timeout, 8 MB cap, redirects followed, no attempt to pass a bot block); TLS certificate issuer and RIPEstat ASN as observations only. Strong = response header, Set-Cookie, CNAME target or <script src>/<link href> tag host -> \"uses X\"; medium = inline script/config token, TXT verification record, SPF include, NS or MX record -> never \"uses X\". Conditional exposure is kept separate from evidence, and no finding of impact is produced: that would need independent evidence this capability does not have.",
  "read_at": "2026-12-23T07:48:30.224Z"
}
```

The TLS issuer is Let's Encrypt and the ASN is Amazon, yet neither is attributed as a provider;
Vercel is identified only from its CNAME, `server` and `x-vercel-id` signals, and Yotpo from the
`<script src>` tag host `cdn-widgetsrepository.yotpo.com`.

### 2. `GET /intel/deps/lookup?domain=woolworths.com.au`

```json
{
  "answer": "woolworths.com.au (Woolworths Supermarkets): uses Akamai on strong evidence; 27 more providers are supported by medium evidence only (Airtable, Akamai DNS (akam.net), Anthropic, Apple, Atlassian, Canva and 21 more). The homepage HTML was not observable (HTTP 403 (no challenge signature)); HTML-based dependencies could not be checked, and this is not a finding of no dependency. Observed on 2026-12-23T07:48:30.225Z (UTC) from the homepage, DNS-over-HTTPS records (Cloudflare primary, Google Public DNS fallback), the TLS certificate on port 443 and RIPEstat ASN data; 7 source checks, 70 dependency signals and 2 observations in total. Shared infrastructure or a shared vendor is exposure, not evidence of a shared attack or of compromise.",
  "brief": "woolworths.com.au: 1 strong, 27 medium, HTML not observable",
  "domain": "woolworths.com.au",
  "organisation": "Woolworths Supermarkets",
  "sector": "retail/grocery",
  "in_watchlist": true,
  "observed_at": "2026-12-23T07:48:30.225Z",
  "homepage": {"url": "https://woolworths.com.au/", "final_url": "https://woolworths.com.au/", "http_status": 403, "bytes": 371, "blocked": true, "block_type": "http_error", "detail": "HTTP 403 (no challenge signature)"},
  "not_observable": {"scope": "homepage HTML", "block_type": "http_error", "detail": "HTTP 403 (no challenge signature)", "note": "Homepage HTML was not observable (HTTP 403 (no challenge signature)); HTML-based signals (script/link tags, inline config) were not checked. This is not a finding of no dependency."},
  "providers": [
    {"provider": "Akamai", "category": "CDN", "tier": "strong", "uses": true, "signals": 4, "wording": "uses Akamai", "evidence": "woolworths.com.au.edgekey.net CNAME e10088.a.akamaiedge.net"},
    // ... 27 medium-only providers trimmed: Airtable (medium), Akamai DNS (akam.net) (medium), Anthropic (medium), Apple (medium), Atlassian (medium), Canva (medium), Cisco (medium), Docker (medium), DocuSign (medium), Google (medium), Google Workspace (medium), HPE (medium), Meta (medium), Microsoft 365 (medium), Miro (medium), Mixpanel (medium), MongoDB (medium), Notion (medium), OneTrust (medium), Pendo (medium), Postman (medium), SafetyCulture (medium), Salesforce Marketing Cloud (medium), SAP SuccessFactors (medium), self-hosted (medium), Smartsheet (medium), Twilio (medium)
  ],
  "dependencies": [
    {"provider": "Akamai", "category": "CDN", "tier": "strong", "signal": "dns_cname", "evidence": "woolworths.com.au.edgekey.net CNAME e10088.a.akamaiedge.net", "observed_at": "2026-12-23T07:48:30.225Z", "wording": "uses Akamai", "uses": true},
    {"provider": "Akamai", "category": "CDN", "tier": "strong", "signal": "dns_cname", "evidence": "www.woolworths.com.au CNAME woolworths.com.au.edgekey.net", "observed_at": "2026-12-23T07:48:30.225Z", "wording": "uses Akamai", "uses": true},
    {"provider": "Akamai", "category": "CDN/WAF", "tier": "strong", "signal": "http_header", "evidence": "akamai-grn: 0.f4b51002.1798012110.f840b5f9", "observed_at": "2026-12-23T07:48:30.225Z", "wording": "uses Akamai", "uses": true},
    {"provider": "Akamai", "category": "CDN/WAF", "tier": "strong", "signal": "http_header", "evidence": "server: AkamaiGHost", "observed_at": "2026-12-23T07:48:30.225Z", "wording": "uses Akamai", "uses": true},
    // ... 66 medium signals trimmed (TXT verification records, SPF includes, NS, MX)
  ],
  "observations": [
    {"kind": "tls_issuer", "subject": "DigiCert Inc", "evidence": "TLS certificate for www.woolworths.com.au:443 issued by O=DigiCert Inc CN=DigiCert Global G2 TLS RSA SHA256 2020 CA1; subject O=Woolworths Group Limited CN=woolworths.com.au", "observed_at": "2026-12-23T07:48:30.225Z", "note": "Observation only: a certificate issuer (for example Let's Encrypt) does not identify the hosting or edge provider and is not used to attribute one."},
    {"kind": "ip_asn", "subject": "AS16625 AKAMAI-AS - Akamai Technologies, Inc.", "evidence": "23.60.189.204 announced by AS16625 AKAMAI-AS - Akamai Technologies, Inc. (prefix 23.60.188.0/22)", "observed_at": "2026-12-23T07:48:30.225Z", "note": "Observation only: the network announcing an edge IP does not identify the hosting provider or origin and is not used to attribute one."}
  ],
  "conditional_exposure": [ /* trimmed: 28 statements, one per provider; first is the Akamai CNAME statement */ ],
  "caveat": "Shared infrastructure or a shared vendor is exposure, not evidence of a shared attack or of compromise.",
  "sources": [
    {"name": "Cloudflare DNS-over-HTTPS", "url": "https://cloudflare-dns.com/dns-query?name=woolworths.com.au&type=NS", "status": "ok (8 of 8 queries)", "detail": "primary resolver for NS, MX, TXT, CNAME and A records"},
    {"name": "Google Public DNS (DoH)", "url": "https://dns.google/resolve?name=woolworths.com.au&type=NS", "status": "ok (2 of 2 fallback queries)", "detail": "second resolver, used only when Cloudflare returned no answer"},
    {"name": "Homepage", "url": "https://www.woolworths.com.au/", "status": "HTTP 403", "detail": "fallback fetch after the www host did not return 2xx"},
    {"name": "Homepage", "url": "https://woolworths.com.au/", "status": "HTTP 403", "detail": "not observable: HTTP 403 (no challenge signature)"},
    {"name": "TLS certificate", "url": "tls://www.woolworths.com.au:443", "status": "ok", "detail": "issuer O=DigiCert Inc CN=DigiCert Global G2 TLS RSA SHA256 2020 CA1 (observation only)"},
    {"name": "RIPEstat network-info", "url": "https://stat.ripe.net/data/network-info/data.json?resource=23.60.189.204", "status": "ok", "detail": "23.60.189.204 -> AS16625, prefix 23.60.188.0/22"},
    {"name": "RIPEstat as-overview", "url": "https://stat.ripe.net/data/as-overview/data.json?resource=AS16625", "status": "ok", "detail": "AKAMAI-AS - Akamai Technologies, Inc."}
  ],
  "read_at": "2026-12-23T07:48:30.610Z"
}
```

The homepage returned HTTP 403 to an ordinary GET on both `www.woolworths.com.au` and the apex;
no attempt was made to pass it. Akamai is still reported as strong from the CNAME and response
headers; 27 providers (corporate SaaS verification TXT records, SPF includes, NS and MX) are medium
only, and the answer says plainly that HTML could not be checked.

### 3. `GET /intel/deps/lookup?domain=portmans.com.au` (Radware bot-challenge redirect)

```json
{
  "answer": "portmans.com.au (Portmans): uses Akamai on strong evidence; 4 more providers are supported by medium evidence only (Amazon SES, CSC Corporate Domains, Proofpoint and Zendesk). The homepage HTML was not observable (Radware Bot Manager challenge page (redirected to validate.perfdrive.com)); HTML-based dependencies could not be checked, and this is not a finding of no dependency. Observed on 2026-12-23T07:48:30.611Z (UTC) from the homepage, DNS-over-HTTPS records (Cloudflare primary, Google Public DNS fallback), the TLS certificate on port 443 and RIPEstat ASN data; 8 source checks, 9 dependency signals and 2 observations in total. Shared infrastructure or a shared vendor is exposure, not evidence of a shared attack or of compromise.",
  "brief": "portmans.com.au: 1 strong, 4 medium, HTML not observable",
  "domain": "portmans.com.au",
  "observed_at": "2026-12-23T07:48:30.611Z",
  "homepage": {"url": "https://www.portmans.com.au/", "final_url": "https://validate.perfdrive.com/f1b8e95d0b966f796941a04a8d47a477", "http_status": 200, "bytes": 15040, "blocked": true, "block_type": "radware_challenge", "detail": "Radware Bot Manager challenge page (redirected to validate.perfdrive.com)"},
  "not_observable": {"scope": "homepage HTML", "block_type": "radware_challenge", "detail": "Radware Bot Manager challenge page (redirected to validate.perfdrive.com)", "note": "Homepage HTML was not observable (Radware Bot Manager challenge page (redirected to validate.perfdrive.com)); HTML-based signals (script/link tags, inline config) were not checked. This is not a finding of no dependency."},
  "providers": [
    {"provider": "Akamai", "category": "CDN", "tier": "strong", "uses": true, "signals": 3, "wording": "uses Akamai", "evidence": "www.portmans.com.au CNAME www.portmans.com.au.edgekey.net"},
    {"provider": "Amazon SES", "category": "email sending", "tier": "medium", "uses": false, "signals": 1, "wording": "authorises Amazon SES to send its mail", "evidence": "SPF include:amazonses.com"},
    {"provider": "CSC Corporate Domains", "category": "DNS", "tier": "medium", "uses": false, "signals": 2, "wording": "delegates its DNS to CSC Corporate Domains", "evidence": "NS dns1.cscdns.net"},
    {"provider": "Proofpoint", "category": "email security gateway", "tier": "medium", "uses": false, "signals": 2, "wording": "routes its mail through Proofpoint", "evidence": "MX 10 mxa-00347101.gslb.pphosted.com."},
    {"provider": "Zendesk", "category": "customer support", "tier": "medium", "uses": false, "signals": 1, "wording": "authorises Zendesk to send its mail", "evidence": "SPF include:mail.zendesk.com"}
  ],
  "observations": [
    {"kind": "tls_issuer", "subject": "DigiCert Inc", "evidence": "TLS certificate for www.portmans.com.au:443 issued by O=DigiCert Inc CN=DigiCert Global G3 TLS ECC SHA384 2020 CA1; subject O=JUST GROUP LIMITED CN=peteralexander.com.au", "observed_at": "2026-12-23T07:48:30.611Z", "note": "Observation only: a certificate issuer (for example Let's Encrypt) does not identify the hosting or edge provider and is not used to attribute one."},
    {"kind": "ip_asn", "subject": "AS20940 AKAMAI-ASN1 Akamai International B.V.", "evidence": "173.222.106.32 announced by AS20940 AKAMAI-ASN1 Akamai International B.V. (prefix 173.222.106.0/24)", "observed_at": "2026-12-23T07:48:30.611Z", "note": "Observation only: the network announcing an edge IP does not identify the hosting provider or origin and is not used to attribute one."}
  ],
  "caveat": "Shared infrastructure or a shared vendor is exposure, not evidence of a shared attack or of compromise.",
  "sources": [
    {"name": "Cloudflare DNS-over-HTTPS", "url": "https://cloudflare-dns.com/dns-query?name=portmans.com.au&type=NS", "status": "ok (8 of 8 queries)", "detail": "primary resolver for NS, MX, TXT, CNAME and A records"},
    {"name": "Google Public DNS (DoH)", "url": "https://dns.google/resolve?name=portmans.com.au&type=NS", "status": "ok (2 of 2 fallback queries)", "detail": "second resolver, used only when Cloudflare returned no answer"},
    {"name": "Homepage", "url": "https://www.portmans.com.au/", "status": "HTTP 200", "detail": "not observable: Radware Bot Manager challenge page (redirected to validate.perfdrive.com)"},
    {"name": "TLS certificate", "url": "tls://www.portmans.com.au:443", "status": "ok", "detail": "issuer O=DigiCert Inc CN=DigiCert Global G3 TLS ECC SHA384 2020 CA1 (observation only)"},
    {"name": "RIPEstat network-info", "url": "https://stat.ripe.net/data/network-info/data.json?resource=173.222.106.32", "status": "ok", "detail": "173.222.106.32 -> AS20940, prefix 173.222.106.0/24"},
    {"name": "RIPEstat as-overview", "url": "https://stat.ripe.net/data/as-overview/data.json?resource=AS20940", "status": "ok", "detail": "AKAMAI-ASN1 Akamai International B.V."},
    {"name": "RIPEstat network-info", "url": "https://stat.ripe.net/data/network-info/data.json?resource=173.222.106.67", "status": "ok", "detail": "173.222.106.67 -> AS20940, prefix 173.222.106.0/24"},
    {"name": "RIPEstat as-overview", "url": "https://stat.ripe.net/data/as-overview/data.json?resource=AS20940", "status": "ok", "detail": "AKAMAI-ASN1 Akamai International B.V."}
  ],
  "read_at": "2026-12-23T07:48:31.689Z"
}
```

`www.portmans.com.au` answered with a 302 to `https://validate.perfdrive.com/...`, a "Radware Captcha
Page" served with HTTP 200 and about 15 KB. That page is a bot challenge, so it is reported as not
observable (`block_type: radware_challenge`) and its own response headers (`server: Apache`, which
belongs to the challenge service) are excluded from fingerprinting. The challenge redirect URL's
query string is dropped from `final_url`. Akamai is still strong from the site's own CNAME and
`server: AkamaiGHost` header. When the same site answers with its real page instead (it alternates),
the scan parses it and reports Akamai and Java servlet (`x-powered-by: Servlet/3.0`) as strong.

### 4. `GET /intel/deps/vendor?vendor=yotpo` (from the latest full sweep)

Sweep: 94 domains, captured `2026-12-23T07:47:53.911Z` (snapshot
`snapshot-2026-12-23T07-47-53-911Z.json`; 59 homepages observable, 35 not observable, 93 domains
with at least one strong signal: 1006 strong signals, 1728 medium signals, 187 observations; 26.6 s).

```json
{
  "answer": "In the sweep captured at 2026-12-23T07:47:53.911Z, 11 of 94 watched domains showed strong evidence that they use Yotpo: beginningboutique.com.au, billabong.com.au, bonds.com.au, boody.com, frankbody.com, generalpants.com.au, lornajane.com.au, princesspolly.com.au and 3 more. 8 more showed only medium evidence (ajeworld.com.au, bondisands.com, culturekings.com.au, gotoskincare.com, kathmandu.com.au, ripcurl.com.au, showpo.com and whogivesacrap.org), such as an inline script/config token or a DNS verification record; that is recorded with medium wording such as \"observed on the homepage config\", never as \"uses Yotpo\". 35 of 94 domains were not observable for homepage HTML (blocked or failed); 35 of those had no other Yotpo signal, so a dependency cannot be ruled out for them. Strong evidence is a response header, cookie, CNAME target or <script src>/<link href> tag host observed on the domain's homepage at the sweep time; the evidence string for each domain is listed. Shared infrastructure or a shared vendor is exposure, not evidence of a shared attack or of compromise.",
  "brief": "Yotpo: 11 strong, 8 medium of 94 (2026-12-23)",
  "vendor": "yotpo",
  "matched_providers": ["Yotpo"],
  "sweep": {"captured_at": "2026-12-23T07:47:53.911Z", "snapshot_file": "snapshot-2026-12-23T07-47-53-911Z.json", "domains_scanned": 94, "observable_domains": 59, "not_observable_domains": 35},
  "strong_domains": [
    {
      "domain": "beginningboutique.com.au", "name": "Beginning Boutique", "sector": "fashion/apparel", "homepage_blocked": false, "block_type": null,
      "signals": [
        {"provider": "Yotpo", "tier": "strong", "signal": "html_resource", "evidence": "cdn-widgetsrepository.yotpo.com x5 (tag-attribute) e.g. https://cdn-widgetsrepository.yotpo.com/v1/loader/oEka88s6SkA1NJJr6fwGAGkxDJMdEeW3dPSLgpYs", "observed_at": "2026-12-23T07:48:00.328Z", "wording": "uses Yotpo"},
        {"provider": "Yotpo", "tier": "strong", "signal": "html_resource", "evidence": "staticw2.yotpo.com x2 (tag-attribute) e.g. https://staticw2.yotpo.com/Nfxudg774eh2ksazMVuAppvizXq8PACEOY9JcaHT/widget.css?widget_version=2023-03-09_07-47-32", "observed_at": "2026-12-23T07:48:00.328Z", "wording": "uses Yotpo"}
      ] },
    {
      "domain": "billabong.com.au", "name": "Billabong", "sector": "fashion/apparel", "homepage_blocked": false, "block_type": null,
      "signals": [
        {"provider": "Yotpo", "tier": "strong", "signal": "html_resource", "evidence": "cdn-widgetsrepository.yotpo.com x1 (tag-attribute) e.g. https://cdn-widgetsrepository.yotpo.com/v1/loader/VNsJngt9Dbo1IJ9AIjrdgtHgc4jrn4Ma21n0N2XX?languageCode=en", "observed_at": "2026-12-23T07:48:00.942Z", "wording": "uses Yotpo"}
      ] },
    // ... 9 more strong domains trimmed: bonds.com.au, boody.com, frankbody.com, generalpants.com.au, lornajane.com.au, princesspolly.com.au, seatosummit.com, ultraviolette.com.au, whitefoxboutique.com.au
  ],
  "medium_only_domains": [
    {
      "domain": "ajeworld.com.au", "name": "Aje", "sector": "fashion/apparel", "homepage_blocked": false, "block_type": null,
      "signals": [
        {"provider": "Yotpo", "tier": "medium", "signal": "html_text", "evidence": "token 'yotpo' in homepage HTML: }, klaviyo: { publicKey:\"MFrVmj\"}, yotpo: { appkey:\"lN65fLNtLe6Yf1LSax8lipHOHQuSATyu1GgBMWSW\"}, googl", "observed_at": "2026-12-23T07:47:59.670Z", "wording": "observed on the homepage config (Yotpo)"}
      ] },
    // ... 7 more medium-only domains trimmed: bondisands.com, culturekings.com.au, gotoskincare.com, kathmandu.com.au, ripcurl.com.au, showpo.com, whogivesacrap.org
  ],
  "counts": {"strong_domains": 11, "medium_only_domains": 8, "not_observable_domains": 35, "not_observable_without_match": 35},
  "not_observable_without_match": [ /* 35 blocked/failed domains trimmed */ ],
  "caveat": "Shared infrastructure or a shared vendor is exposure, not evidence of a shared attack or of compromise.",
  "sources": [{"name": "Latest dependency sweep snapshot", "url": "snapshot:snapshot-2026-12-23T07-47-53-911Z.json", "status": "ok", "detail": "local snapshot file in the cache directory (DEPS_CACHE_DIR, default <repo>/.cache/deps/), captured at 2026-12-23T07:47:53.911Z; 94 domains scanned with Cloudflare/Google DNS-over-HTTPS, homepage fetch, TLS and RIPEstat"}],
  "read_at": "2026-12-23T07:48:31.713Z"
}
```

How this compares with the scout's 2026-12-23 note: the scout counted 13 domains loading Yotpo
scripts, which included two inline-script-only hits (`bondisands.com`, `culturekings.com.au`).
Under the Cascade tier definitions those two are medium, not strong, so the strong count here is 11
and the medium-only count is 8 (those two plus the six config-token domains). The scout's negative
example `sheridan.com.au` (Yotpo explicitly disabled via `yotpoStarRatingEnabled:false`) is not counted.
The count of not-observable domains rose from 30 to 35 in the corrected sweep because five sites
(`dotti.com.au`, `justjeans.com.au`, `peteralexander.com.au`, `portmans.com.au`, `smiggle.com.au`)
redirect to the Radware captcha page, which is now classified as a block instead of being parsed.

### 5. `GET /intel/deps/shared?domains=beginningboutique.com.au,bonds.com.au,billabong.com.au`

```json
{
  "answer": "3 domains (beginningboutique.com.au, bonds.com.au and billabong.com.au) share 13 third-party dependencies across 3 scanned domains: 7 with strong evidence (Yotpo in 3, Cloudflare in 2, Google Tag Manager in 2, Gorgias in 2, Shopify in 2, Shopify (Shop Pay) in 2 and Zendesk in 2) and 6 with medium evidence only (Google in 3, Microsoft 365 in 3, Amazon SES in 2, Meta in 2, Microsoft 365 (Exchange Online) in 2 and Microsoft Clarity in 2; not counted as \"uses\"). 2 network/TLS observations are shared but are not attribution (Let's Encrypt and AS13335 CLOUDFLARENET - Cloudflare, Inc.). Observed live on 2026-12-23T07:48:32.272Z (UTC) by scanning each domain's homepage, DNS-over-HTTPS records, TLS certificate and ASN; shared means the same third party was observed on two or more of the given domains. Shared infrastructure or a shared vendor is exposure, not evidence of a shared attack or of compromise.",
  "brief": "3 domains share 13 vendors: Yotpo, Cloudflare, Google Tag Manager",
  "domains": ["beginningboutique.com.au", "bonds.com.au", "billabong.com.au"],
  "shared": [
    {
      "provider": "Yotpo", "category": "reviews/UGC/loyalty", "tier": "strong", "uses": true, "domain_count": 3,
      "domains": ["beginningboutique.com.au", "bonds.com.au", "billabong.com.au"],
      "strong_domains": ["beginningboutique.com.au", "bonds.com.au", "billabong.com.au"],
      "wording": "uses Yotpo",
      "evidence": [
        {"domain": "beginningboutique.com.au", "tier": "strong", "signal": "html_resource", "evidence": "cdn-widgetsrepository.yotpo.com x5 (tag-attribute) e.g. https://cdn-widgetsrepository.yotpo.com/v1/loader/oEka88s6SkA1NJJr6fwGAGkxDJMdEeW3dPSLgpYs", "observed_at": "2026-12-23T07:48:31.714Z", "wording": "uses Yotpo"},
        {"domain": "beginningboutique.com.au", "tier": "strong", "signal": "html_resource", "evidence": "staticw2.yotpo.com x2 (tag-attribute) e.g. https://staticw2.yotpo.com/Nfxudg774eh2ksazMVuAppvizXq8PACEOY9JcaHT/widget.css?widget_version=2023-03-09_07-47-32", "observed_at": "2026-12-23T07:48:31.714Z", "wording": "uses Yotpo"},
        {"domain": "bonds.com.au", "tier": "strong", "signal": "html_resource", "evidence": "cdn-widgetsrepository.yotpo.com x1 (tag-attribute) e.g. https://cdn-widgetsrepository.yotpo.com/v1/loader/7IrUCEf8x3EGx9gZFte73MEpZChnr83M9kYvkNKc", "observed_at": "2026-12-23T07:48:29.421Z", "wording": "uses Yotpo"},
        {"domain": "billabong.com.au", "tier": "strong", "signal": "html_resource", "evidence": "cdn-widgetsrepository.yotpo.com x1 (tag-attribute) e.g. https://cdn-widgetsrepository.yotpo.com/v1/loader/VNsJngt9Dbo1IJ9AIjrdgtHgc4jrn4Ma21n0N2XX?languageCode=en", "observed_at": "2026-12-23T07:48:31.715Z", "wording": "uses Yotpo"},
        {"domain": "billabong.com.au", "tier": "medium", "signal": "html_resource", "evidence": "api-cdn.yotpo.com x1 (inline-script/config) e.g. \"\"; const product_id = 9407463293179; const url = `https://api-cdn.yotpo.com/v3/storefront/store/${yotpo_app_key}/product/${product_id}/", "observed_at": "2026-12-23T07:48:31.715Z", "wording": "observed on the homepage config (Yotpo)"}
        // up to 3 signals per domain; the remaining evidence entries are trimmed
      ] },
    // ... 12 more shared providers trimmed: Google (medium, 3), Microsoft 365 (medium, 3), Cloudflare (strong, 2), Google Tag Manager (strong, 2), Gorgias (strong, 2), Shopify (strong, 2), Shopify (Shop Pay) (strong, 2), Zendesk (strong, 2), Amazon SES (medium, 2), Meta (medium, 2), Microsoft 365 (Exchange Online) (medium, 2), Microsoft Clarity (medium, 2)
  ],
  "shared_strong": 7,
  "shared_medium_only": 6,
  "shared_observations": [
    {"kind": "tls_issuer", "subject": "Let's Encrypt", "domains": ["beginningboutique.com.au", "bonds.com.au", "billabong.com.au"], "note": "Observation only: never used to attribute a provider or to infer shared compromise."},
    {"kind": "ip_asn", "subject": "AS13335 CLOUDFLARENET - Cloudflare, Inc.", "domains": ["beginningboutique.com.au", "billabong.com.au"], "note": "Observation only: never used to attribute a provider or to infer shared compromise."}
  ],
  "not_observable": [],
  "scan_errors": [],
  "caveat": "Shared infrastructure or a shared vendor is exposure, not evidence of a shared attack or of compromise.",
  "sources": [
    {"name": "Live scan of beginningboutique.com.au", "url": "https://www.beginningboutique.com.au/", "status": "HTTP 200, 843170 bytes", "detail": "54 dependency signals, 2 observations; DNS-over-HTTPS (Cloudflare, Google fallback), TLS and RIPEstat ASN"},
    {"name": "Live scan of bonds.com.au", "url": "https://www.bonds.com.au/", "status": "HTTP 200, 470718 bytes", "detail": "16 dependency signals, 2 observations; DNS-over-HTTPS (Cloudflare, Google fallback), TLS and RIPEstat ASN"},
    {"name": "Live scan of billabong.com.au", "url": "https://www.billabong.com.au/", "status": "HTTP 200, 873201 bytes", "detail": "45 dependency signals, 2 observations; DNS-over-HTTPS (Cloudflare, Google fallback), TLS and RIPEstat ASN"}
  ],
  "read_at": "2026-12-23T07:48:32.272Z"
}
```

Three unrelated fashion retailers all load Yotpo scripts on their homepages. That is shared
exposure to Yotpo; it is not evidence that any of them was attacked or compromised. Shared TLS
issuer (Let's Encrypt) and shared ASN are reported separately as observations only. Google Tag
Manager is listed with `strong_domains: ["bonds.com.au"]` and `domain_count: 2`: bonds.com.au
loads it by a script tag (strong) while billabong.com.au references it only in inline config (medium).

### 6. `GET /intel/deps/changes?since=2026-12-23T07:42:00Z`

With five snapshots in `.cache/deps/` (07:39:09, 07:40:28, 07:41:01, and 07:47:53 UTC; plus the
temporary test runs' own directories), `since=07:42:00Z` selects 07:41:01 as the baseline and
compares it with the latest, 07:47:53:

```json
{
  "answer": "Between the sweep captured at 2026-12-23T07:41:01.012Z and the sweep captured at 2026-12-23T07:47:53.911Z, 0 dependencies appeared and 0 disappeared across 94 watched domains. Homepage HTML was not comparable between the two sweeps for 36 domains (blocked in at least one sweep, or the homepage response size changed by more than 2x, which usually means a degraded or bot-challenge page), so page-derived dependencies (script/link tags, inline config, response headers and cookies) were not compared for them; DNS records and CNAME targets were still compared. A dependency counts as appeared or disappeared only when its provider was present in one snapshot and absent in the other; strong and medium evidence are both compared. Shared infrastructure or a shared vendor is exposure, not evidence of a shared attack or of compromise.",
  "brief": "0 appeared, 0 disappeared (2026-12-23)",
  "baseline_captured_at": "2026-12-23T07:41:01.012Z",
  "latest_captured_at": "2026-12-23T07:47:53.911Z",
  "baseline_snapshot": "snapshot-2026-12-23T07-41-01-012Z.json",
  "latest_snapshot": "snapshot-2026-12-23T07-47-53-911Z.json",
  "since": "2026-12-23T07:42:00Z",
  "appeared": [],
  "disappeared": [],
  "tier_changed": [],
  "added_domains": [],
  "removed_domains": [],
  "html_not_comparable": [
    {"domain": "aesop.com", "reason": "blocked", "baseline_block_type": "cloudflare_challenge", "latest_block_type": "cloudflare_challenge", "baseline_bytes": 5289, "latest_bytes": 5291},
    {"domain": "anaconda.com.au", "reason": "blocked", "baseline_block_type": "timeout", "latest_block_type": "timeout", "baseline_bytes": 0, "latest_bytes": 0},
    // ... 34 more trimmed
  ],
  "newly_not_observable": [{"domain": "chemistwarehouse.com.au", "block_type": "cloudflare_challenge"}, {"domain": "dotti.com.au", "block_type": "radware_challenge"}, {"domain": "justjeans.com.au", "block_type": "radware_challenge"}, {"domain": "peteralexander.com.au", "block_type": "radware_challenge"}, {"domain": "portmans.com.au", "block_type": "radware_challenge"}, {"domain": "smiggle.com.au", "block_type": "radware_challenge"}],
  "newly_observable": [{"domain": "lounge.com.au", "baseline_block_type": "dns_nxdomain"}],
  "counts": {"appeared": 0, "disappeared": 0, "tier_changed": 0, "html_not_comparable_domains": 36},
  "caveat": "Shared infrastructure or a shared vendor is exposure, not evidence of a shared attack or of compromise.",
  "sources": [
    {"name": "Baseline sweep snapshot", "url": "snapshot:snapshot-2026-12-23T07-41-01-012Z.json", "status": "ok", "detail": "local snapshot file in the cache directory (DEPS_CACHE_DIR, default <repo>/.cache/deps/), captured at 2026-12-23T07:41:01.012Z"},
    {"name": "Latest sweep snapshot", "url": "snapshot:snapshot-2026-12-23T07-47-53-911Z.json", "status": "ok", "detail": "local snapshot file in the cache directory (DEPS_CACHE_DIR, default <repo>/.cache/deps/), captured at 2026-12-23T07:47:53.911Z"}
  ],
  "read_at": "2026-12-23T07:48:32.304Z"
}
```

This is the honest version of the same comparison the first build reported as "Apache httpd appeared
on justjeans.com.au; Java servlet disappeared". Both sites now redirect ordinary requests to the
Radware captcha page, so they are `newly_not_observable` (`radware_challenge`); `lounge.com.au` is
`newly_observable` because the scan now falls back to its apex. Because page-derived signals
(headers, cookies, script tags, inline config) are excluded for any domain blocked in either sweep,
the captcha page's `server: Apache` is not reported as an appeared dependency and the real page's
`x-powered-by: Servlet/3.0` is not reported as disappeared. The 36 `html_not_comparable` domains are
those blocked in at least one sweep: 35 were blocked in the latest sweep, 30 in the baseline, 29 in
both, plus `lounge.com.au`, which was not observable in the baseline; no domain had a >2x response
size change in this pair. Their DNS and CNAME signals were still compared and did not change.

## How answers are verified

- **Evidence is quoted, not summarised.** Every dependency entry carries the exact header,
  DNS record, cookie name or URL that matched, with the time it was observed. A reader can
  re-fetch the same URL or run the same DNS query and compare.
- **Tier rules are deterministic regex tables** ported from the scout's validated fingerprint
  table; the first matching rule wins for a host, and a signal is deduplicated by
  `(signal, provider, evidence)`. Ordering is stable: strong → medium → observation, then
  provider, signal and evidence.
- **Observations cannot become attributions.** TLS issuer and ASN are stored only in
  `observations`; tests assert that neither appears in `dependencies`.
- **Failures are visible.** A blocked or failed homepage yields `not_observable` with the
  block type and the sentence "This is not a finding of no dependency". A domain that does not
  resolve is reported as NXDOMAIN, not as empty. Sweep failures are kept in `failed_domains`.
- **Changes are guarded against noise.** Page-derived signals (headers, cookies, script/link
  tags, inline config) are excluded from a comparison when a domain was blocked in either
  sweep or when its homepage response size changed by more than 2×; DNS records and CNAME
  targets are still compared. A captcha page's headers are therefore never reported as an
  appeared dependency.
- **Tests.** `npx tsx src/scripts/test-deps.ts` runs 73 offline checks on fixtures written in
  the test (domain parsing, HTML extraction, tiers and wording including a/an, the Yotpo
  disabled-flag negative case, block classification including the Radware captcha page at
  HTTP 200, `depsVendor` and `depsChanges` against fixture snapshots including the
  captcha-header exclusion, the watchlist). `LIVE=1 npx tsx src/scripts/test-deps.ts` adds a
  live smoke: two small sweeps into a temporary cache directory (bonds.com.au,
  billabong.com.au, boody.com), `depsVendor` for Yotpo, `depsChanges`, `depsLookup` for
  bonds.com.au, woolworths.com.au and lounge.com.au (www NXDOMAIN, apex resolves), and
  `depsShared` for the three retailers. Both modes pass as of 2026-12-23.
- **Cross-check with the scout.** The 2026-12-23 scout's independent Python sweep
  (`dependency-signals/`) found the same Yotpo cohort modulo the tier change described above;
  differences between the scout's run and ours (for example a header that appears on one
  network and not another, or a transient block) are recorded as observed, not reconciled by
  hand.

## Known limitations and unresolved issues

- **Homepage only.** Subpages, checkout flows and mobile apps are not sampled. A vendor used
  only on product or checkout pages is undercounted unless it is referenced in the homepage
  HTML or config. Yotpo counts are a lower bound.
- **Bot-blocked and failed homepages.** In the corrected full sweep of 2026-12-23
  (`07:47:53Z`), 35 of 94 watched domains were not observable for HTML (12 HTTP 403/405/410/429
  without a challenge signature, 6 Cloudflare challenge, 5 Radware captcha redirect, 3
  CloudFront/WAF 403, 3 small 2xx bodies, 2 timeouts, 2 Imperva "Pardon Our Interruption",
  1 DataDome block, 1 AWS WAF "Human Verification"). For those only DNS, CNAME and the
  response headers of the site's own hops are available; a bot-challenge host's headers
  (`validate.perfdrive.com`) are excluded. No evasion is attempted; the block type is
  reported. `qantas.com` and `anaconda.com.au` time out from this network; `lounge.com.au`
  resolves only at the apex. Five sites of one retail group (`dotti.com.au`,
  `justjeans.com.au`, `peteralexander.com.au`, `portmans.com.au`, `smiggle.com.au`) alternate
  between their real page and a redirect to the Radware captcha page depending on the network
  and request, so a given scan of them may be observable or not; both outcomes are recorded as
  observed.
- **Transient variation between sweeps.** Some sites return a lightweight or bot-challenge page
  intermittently (for example `justjeans.com.au`, 1.0 MB vs 15 KB). The size guard and the
  blocked-in-either-sweep rule in `depsChanges` prevent false "appeared"/"disappeared" entries
  but also mean page-derived changes on such domains are not reported; the reason is listed in
  `html_not_comparable`.
- **Inline-script matches are leads.** A URL host inside inline script text can be a comment,
  debug string or embedded JSON (the scout noted `dpm.demdex.net` ×5486 inside embedded JSON on
  one site). They are kept at medium tier and never produce "uses X". Generic hosts that
  appear only in debug messages (a developer code-hosting domain, for example) were excluded
  from the rule table for this reason.
- **Corporate SaaS verification records** (TXT keys such as `MS=`, `google-site-verification=`,
  `atlassian-domain-verification=`) show the organisation holds a record with that provider,
  not that the website depends on it. They are medium tier, worded "holds an X verification
  record", and can be stale or scoped to a sub-brand.
- **NS and MX** identify the DNS host and mail gateway; they do not prove who proxies the
  website (Cloudflare NS does not imply Cloudflare proxy; `akam.net` NS is Akamai DNS). They
  are medium tier with delegation/routing wording.
- **ASN reflects the edge network** announcing the IP, not the origin, and was looked up only
  for the `A` records of the `www` final host (up to four IPs). SPF `include:` targets are not
  resolved recursively. TXT chunk boundaries are not preserved by DoH JSON.
- **Vendor matching is name-based.** `depsVendor` matches normalised provider names by exact
  value or prefix; `matched_providers` shows exactly what matched. It does not merge providers
  that are different rules for the same company (for example `Shopify` and
  `Shopify (Shop Pay)` are separate providers, both matched by `vendor=shopify`).
- **Snapshot storage is local disk.** Snapshots live in `DEPS_CACHE_DIR` (default
  `<repo>/.cache/deps/`); they are not pruned automatically and there is no compaction. The
  latest full sweep is required for `depsVendor` and two sweeps for `depsChanges`. `sources`
  in `depsVendor` / `depsChanges` give the snapshot file name (`snapshot:<name>`), not the
  local filesystem path. The two earliest snapshots in the build cache (`07:39:09Z`,
  `07:40:28Z`) were written by the first build, before the Radware and NXDOMAIN fixes, and
  have no `failed_domains` key; `07:41:01Z` and `07:47:53Z` were written by the current code.
  `depsChanges` compares only what is in the files it reads, so a comparison that includes an
  early snapshot inherits its block classification.
- **Timing.** A scan is normally under 1.2 s; a domain whose `www` host errors quickly and
  whose apex times out can take up to 25 s. `depsShared` scans up to 10 domains with
  concurrency 8.
- **No Telegraph intent yet.** Nothing in the module is registered as a miner or as an intent
  answer; it is a direct capability for Cascade.

## Source terms and licensing notes

All sources are public and keyless; no account, API key or paid tier is used. The User-Agent
is `Truvian intelligence (+https://truvian.xyz)` and contains no email address.

- **Cloudflare DNS-over-HTTPS** (`https://cloudflare-dns.com/dns-query`) and **Google Public
  DNS** (`https://dns.google/resolve`): public resolvers offered for programmatic DoH use;
  no SLA or licence is claimed here. Queries are bounded (concurrency 14) and cached briefly
  in-process.
- **Homepages**: fetched once per domain per scan as an ordinary visitor with the site's own
  public HTML. No login, no scraping of private data, no attempt to bypass bot protection.
  HTML is parsed in memory and not stored in snapshots; only the matched evidence strings
  (header, record, URL) are kept. Cookie values are elided.
- **RIPEstat** (`https://stat.ripe.net/data/network-info/data.json`,
  `https://stat.ripe.net/data/as-overview/data.json`): public RIPEstat data API, used for
  ASN/prefix/holder lookups, cached by IP for 24 hours, at most three concurrent requests.
  RIPEstat data is published by the RIPE NCC; consult its terms for redistribution.
- **Watchlist**: `data/deps/au-watchlist.json` is original to this project, derived from the
  2026-12-23 scout sweep plus P.E Nation.
- **Rule table**: ported from the scout's validated fingerprint table (2026-12-23) in
  `dependency-signals/scripts/build.py`, which in turn was built from observed responses.

## Files and exports

| File | Purpose |
|---|---|
| `src/live/deps.ts` | handlers `depsLookup`, `depsVendor`, `depsShared`, `depsChanges`, `runSweep`, plus `scanDomain`, `fingerprint`, `extractResources`, `classifyBlock`, `isChallengeRedirect`, `wordingFor`, `normalizeDomain`, `loadWatchlist`, `listSnapshots`, constants `CAVEAT`, `DEPS_UA`, `SNAPSHOT_SCHEMA`, `WATCHLIST_SCHEMA`, types `HomepageFetch`, `DependencySignal`, `FingerprintInput`, `Snapshot`, `SnapshotDomain` |
| `data/deps/au-watchlist.json` | 94 monitored Australian domains with name and sector |
| `src/scripts/sweep-deps.ts` | CLI wrapper around `runSweep` |
| `src/scripts/test-deps.ts` | offline checks and `LIVE=1` smoke |
| `docs/cascade/dependency-map.md` | this document |
