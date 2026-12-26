# URL verdict: `URL_SCAN_VERDICT`

One module, `src/live/urlscan.ts`, serves one Telegraph miner: it answers **"Is the URL {key} safe to visit, with no phishing or malware?"** (the intent's question template) from keyless public sources, and lists every source's own result.

| Miner slug | Telegraph intent | Base URL | Endpoint | Handler |
|---|---|---|---|---|
| `truvian-url-verdict` | `URL_SCAN_VERDICT` (family `URL_SCAN`) | `https://truth.truvian.xyz/intel/url` | `GET\|POST /intel/url/verdict?url=...` | `urlScanVerdict(input)` |

Files:

- `src/live/urlscan.ts` — the handler, the URL parser, a DNS-over-HTTPS client (RFC 8484 wire format), the Phishing.Database list loaders and the verdict rules.
- `src/live/hostintel.ts` — the DoH client, the protective-resolver judgement and the Phishing.Database lists, shared with `src/live/threat.ts` (miner 7056) for its domain and URL indicators.
- `src/live/feeds.ts` — fetch, feed cache and text helpers shared with `src/live/threat.ts` (THREAT_INTELLIGENCE_INDICATOR, miner 7056), whose cached Feodo Tracker and Spamhaus DROP feeds this miner reuses.
- `src/live/miner.ts` — mounts `/intel/url/verdict` and `/intel/url/health` in the `truvian-live` app (port 8815) and keeps the lists warm.
- `telegraph/truvian-url-verdict-miner.yaml` — the miner descriptor (input `url`, scored output `safe`); its served copy is `telegraph/served/truvian-url-verdict-miner-<sha12>.yaml`, at `/intel/yaml/<that name>`.
- `src/scripts/test-urlscan.ts` and `src/scripts/fixtures/urlscan-dns.json` — offline tests on DoH responses captured on 2026-12-23, and live checks with `LIVE=1`.

**Status (2026-12-27):** deployed and registered as miner 7068, active on Telegraph since 24 Dec (graded 1/1). Audit ask on 27 Dec: WICAR's EICAR test URL gives `safe: false` (Quad9 and Cloudflare protective DNS block it), receipt `0xeab78ca8…74bf`.

## The intent

`GET https://devnode.telegraphprotocol.com/engine/v1/intents/URL_SCAN_VERDICT` (read 2026-12-23):

- Request: one string `url`, pattern `(?i:https?://)?(?:[^\s/?#@]+@)?[^\s/?#:@]+\.[^\s/?#:@.]+(?::\d+)?(?:[/?#]\S*)?`.
- Response: one scored field, `safe` (bool), "Whether the URL {key} is safe to visit"; `true_when` is `true`, `yes`, `safe`, `clean`. No off-chain fields are listed.
- Evaluation: `hybrid`, via an evaluator adapter, with a comparator (code 3, tolerance 0) whose public `question_keys` are `https://www.google.com/`, `https://example.com/` and `http://malware.wicar.org/data/eicar.com` (WICAR's EICAR test-malware download).

So the miner must say `safe: true` for the first two and `safe: false` for the WICAR URL, and its `answer` must read well to a judge: it leads with "Yes, safe to visit" or "No, not safe to visit".

## What it does

### 1. Reads the URL

`parseScanUrl` (exported) undoes defanged spellings (`hxxp://`, `[.]`), strips wrapping quotes or angle brackets, and requires the whole input to match the intent's pattern (written out without the inline `(?i:)` group). A URL without a scheme is read as `http://`. It is then normalised like `threat.ts` does (lowercase scheme and host, IDN to punycode, default port and fragment dropped, empty path `/`). A user-name part (`https://www.example.com@evil.example/`) is dropped and the answer says the browser goes to the host after the `@`, which is what is checked. The host must be a valid domain or IPv4 address.

HTTP 400 (`LiveInputError`): empty, over 2048 characters, control characters, no dot in the host (`localhost`), a scheme other than http/https, an IPv6 literal (the intent pattern excludes `:` in hosts), an invalid IPv4 (`999.1.1.1`), or an invalid host name.

### 2. Checks the sources

| # | Source | What is checked | Flag rule |
|---|---|---|---|
| 1 | Quad9 threat-blocking resolver, `https://dns.quad9.net/dns-query` (9.9.9.9) | A query for the host; compared with Quad9's unfiltered resolver `https://dns10.quad9.net/dns-query` (9.9.9.10) | Quad9 blocks by answering NXDOMAIN ("Users will experience an NXDOMAIN response if a website/domain is blocked", Quad9 FAQ). Flagged only when the protective resolver says NXDOMAIN **and** 9.9.9.10 answers NOERROR. NXDOMAIN from both means the domain does not exist: not a block. Both Quad9 endpoints are asked over **HTTP/2**: they answer HTTP 505 to HTTP/1.1 (checked 23 Dec 2026 with `curl --http1.1` and `--http2`), and Node's `fetch` speaks only HTTP/1.1. |
| 2 | Cloudflare 1.1.1.1 for Families malware blocking, `https://security.cloudflare-dns.com/dns-query` (1.1.1.2) | A query; compared with the unfiltered `https://cloudflare-dns.com/dns-query` (1.1.1.1) | "When a queried domain is classified as malicious, Cloudflare returns the address 0.0.0.0" (Cloudflare docs). Flagged when 1.1.1.2 answers 0.0.0.0 (or NXDOMAIN) **and** 1.1.1.1 resolves the name to something else. |
| 3 | Phishing.Database ACTIVE phishing domains (393,298 domains on 2026-12-23) | The host, then each parent domain (`a.b.evil.example` → `b.evil.example` → `evil.example`); never subdomains of the host | Flagged on an exact or parent match, unless the listed entry is a shared host (see 4). |
| 4 | Phishing.Database ACTIVE phishing links (60,569 URLs on 39,296 hosts) | The exact normalised URL with its scheme ignored; then the host | Flagged on an exact URL; also on a host with listed URLs, **except** on shared hosts (the shared-hosting suffixes in `src/live/hostintel.ts` plus IPFS gateways such as `dweb.link`, `cf-ipfs.com`, page/file hosts such as `sites.google.com`, `telegra.ph`, `graph.org`, `plesk.page`, `filesusr.com`, `docs.google.com`, `storage.googleapis.com`, DigitalOcean Spaces regions), where only the exact URL counts and other listings are reported as `observations`. |
| 5 | Feodo Tracker botnet C2 IP blocklist (abuse.ch) | The literal IPv4 host, or the IPv4 addresses the two unfiltered resolvers return | Flagged when an address is listed. |
| 6 | Spamhaus DROP IPv4 | Same addresses | Flagged when an address is inside a DROP netblock. |
| – | URLhaus (abuse.ch), OpenPhish, Google Safe Browsing | Not checked; always listed as `not_checked` with the reason | URLhaus needs an abuse.ch Auth-Key since 21 Oct 2026; OpenPhish's terms forbid commercial use without written consent; Safe Browsing needs an API key and its Lookup API is for non-commercial use. |

Sources 1, 2 are skipped (`not_applicable`) for an IP host; 5, 6 are `not_applicable` when the domain does not resolve.

### 3. Decides `safe`

`safe` is **false only on positive evidence**: at least one source flags the URL. Otherwise it is **true**, worded "no listed threat found in" followed by the sources that were actually read, never as a verification of safety. A source that fails (timeout, HTTP error, SERVFAIL) is `unavailable`; a protective block whose unfiltered twin could not be read is `inconclusive`; neither counts as "not flagged" and both are named in the answer. When no source could be read at all, the call is HTTP 502 (`LiveUpstreamError`), not a verdict.

### 4. Wording

- Unsafe: `No, not safe to visit: <url> is flagged by N of the M sources checked. <one sentence per flag>.` Then `Not flagged by: …`, sources that could not be used, the not-checked sources, and "A flag is that source's own block or listing of the host or URL, made from its threat data." A protective-DNS flag always contains the words **"a protective resolver blocks this domain"**.
- Safe: `Yes, safe to visit as far as these sources show: no listed threat found in <sources> for <url>.` If the domain does not resolve, the answer says so as a fact, not a threat finding. It always ends with the path-level caveat: "The DNS and domain checks judge the host <host>; a malicious page or file at another path on a legitimate host (a compromised site, or a test page on a site that also serves safe content) is caught only if that exact URL is on the Phishing.Database links list, so this is the absence of a listing, not a guarantee."
- `brief` (at most 80 characters): `Not safe: Quad9 and Cloudflare protective DNS block this domain`, `Not safe: Cloudflare protective DNS blocks this domain`, `Not safe: listed as an active phishing URL`, `Not safe: listed as an active phishing domain`, `Not safe: flagged by N sources of M checked`, or `Safe: no listed threat found in N sources checked`.

### 5. Determinism and caching

The verdict is a pure function (`evaluateUrlScan`, exported) of the parsed URL, the DNS answers and the list snapshots; addresses are sorted and de-duplicated, so the same upstream data gives byte-identical output (the offline tests check this). `read_at` is the time of the answer and is not scored. DNS answers (NOERROR and NXDOMAIN) are cached 5 minutes per resolver and name; failures are not cached. The Phishing.Database lists are cached 60 minutes and reloaded in the background every 40 minutes (copies older than 45 minutes), so requests do not wait for the 11 MB domain list; Feodo and DROP share `threat.ts`'s cache (30 and 60 minutes).

The lists are read from the project's repository on GitHub, whose folders split each list into 10 MiB parts named by a `*.manifest.txt` (the domains list is `phishing-domains-ACTIVE1.txt` + `phishing-domains-ACTIVE2.txt`). The project's own server `phish.co.za/latest/` is the fallback; it answered **HTTP 403 "Request forbidden by administrative rules"** to this build host after three full downloads within about an hour on 2026-12-23, which is why GitHub is primary. The response says which origin was read (`read from GitHub`).

## Calling it

```
GET  https://truth.truvian.xyz/intel/url/verdict?url=https%3A%2F%2Fexample.com%2F
POST https://truth.truvian.xyz/intel/url/verdict   {"url": "https://example.com/"}
GET  https://truth.truvian.xyz/intel/url/health
```

Locally: `npx tsx src/live/miner.ts` then `curl 'http://127.0.0.1:8815/intel/url/verdict?url=https://example.com/'`.

Input keys accepted: `url` (also `link`, `uri`, `query`, `value`).

## Outputs

| Field | Meaning |
|---|---|
| `answer` | The verdict first, then what each source said, what could not be read and what was not checked. |
| `brief` | At most 80 characters. |
| `safe` | The scored field. |
| `url`, `input`, `host` | The normalised URL, the input as given, the host checked. |
| `sources_checked`, `sources_flagged` | Sources read and applicable; sources that flag the URL. |
| `flags[]` | Per flag: `source`, `name`, `kind` (`protective_dns_block`, `phishing_domain`, `phishing_url`, `phishing_host`, `botnet_c2_ip`, `drop_netblock`), `summary`, `details`. |
| `observations[]` | Facts reported but not counted (listings of other tenants on a shared host). |
| `dns` | `resolves` (true, false, or null when unknown or the host is an IP), `addresses` and `cname` from the unfiltered resolvers. |
| `sources[]` | Every source with `status` (`flagged`, `not_flagged`, `inconclusive`, `not_applicable`, `unavailable`, `not_checked`), `value` and `url`. |
| `method`, `read_at` | How the answer was made; when. |

HTTP 400 `{"answer":"Not answered: …","error":"INVALID_INPUT"}` for an unusable URL; 502 `UPSTREAM_UNAVAILABLE` when no source could be read.

## Live examples

Captured 2026-12-23 through the Fastify route (`app.inject`, `GET /intel/url/verdict?url=…`) on the build host.

### The test-malware question key: `http://malware.wicar.org/data/eicar.com`

Flagged by **Quad9** (NXDOMAIN at 9.9.9.9 while 9.9.9.10 resolves it through the CNAME `wicarmalware.nfshost.com` to 208.94.116.246) and **Cloudflare 1.1.1.2** (0.0.0.0 while 1.1.1.1 resolves it). Neither Phishing.Database list carries it (it is a malware test host, not phishing). HTTP 200:

```json
{
  "answer": "No, not safe to visit: http://malware.wicar.org/data/eicar.com is flagged by 2 of the 6 sources checked. Quad9 threat-blocking resolver (9.9.9.9): a protective resolver blocks this domain (dns.quad9.net answered NXDOMAIN for malware.wicar.org, while Quad9 unfiltered resolver (9.9.9.10) resolves it); Cloudflare 1.1.1.1 for Families malware-blocking resolver (1.1.1.2): a protective resolver blocks this domain (security.cloudflare-dns.com answered 0.0.0.0, its documented block answer, for malware.wicar.org, while Cloudflare unfiltered resolver (1.1.1.1) resolves it). Not flagged by: Phishing.Database ACTIVE phishing domains, Phishing.Database ACTIVE phishing links, Feodo Tracker botnet C2 IP blocklist and Spamhaus DROP IPv4. Not checked: URLhaus (needs an abuse.ch Auth-Key), OpenPhish (its terms require consent for commercial use) and Google Safe Browsing (API key, non-commercial use only). A flag is that source's own block or listing of the host or URL, made from its threat data.",
  "brief": "Not safe: Quad9 and Cloudflare protective DNS block this domain",
  "safe": false,
  "url": "http://malware.wicar.org/data/eicar.com",
  "input": "http://malware.wicar.org/data/eicar.com",
  "host": "malware.wicar.org",
  "sources_checked": 6,
  "sources_flagged": 2,
  "flags": [
    {
      "source": "quad9",
      "name": "Quad9 threat-blocking resolver (9.9.9.9)",
      "kind": "protective_dns_block",
      "summary": "Quad9 threat-blocking resolver (9.9.9.9): a protective resolver blocks this domain (dns.quad9.net answered NXDOMAIN for malware.wicar.org, while Quad9 unfiltered resolver (9.9.9.10) resolves it)",
      "details": {
        "resolver": "https://dns.quad9.net/dns-query",
        "answer": "NXDOMAIN",
        "unfiltered_resolver": "https://dns10.quad9.net/dns-query",
        "unfiltered_addresses": [
          "208.94.116.246"
        ],
        "unfiltered_cname": [
          "wicarmalware.nfshost.com"
        ]
      }
    },
    {
      "source": "cloudflare_security",
      "name": "Cloudflare 1.1.1.1 for Families malware-blocking resolver (1.1.1.2)",
      "kind": "protective_dns_block",
      "summary": "Cloudflare 1.1.1.1 for Families malware-blocking resolver (1.1.1.2): a protective resolver blocks this domain (security.cloudflare-dns.com answered 0.0.0.0, its documented block answer, for malware.wicar.org, while Cloudflare unfiltered resolver (1.1.1.1) resolves it)",
      "details": {
        "resolver": "https://security.cloudflare-dns.com/dns-query",
        "answer": "0.0.0.0",
        "unfiltered_resolver": "https://cloudflare-dns.com/dns-query",
        "unfiltered_addresses": [
          "208.94.116.246"
        ],
        "unfiltered_cname": [
          "wicarmalware.nfshost.com"
        ]
      }
    }
  ],
  "observations": [],
  "dns": {
    "resolves": true,
    "addresses": [
      "208.94.116.246"
    ],
    "cname": [
      "wicarmalware.nfshost.com"
    ]
  },
  "sources": [
    {
      "id": "quad9",
      "name": "Quad9 threat-blocking resolver (9.9.9.9)",
      "status": "flagged",
      "value": "blocked: dns.quad9.net answered NXDOMAIN while Quad9 unfiltered resolver (9.9.9.10) resolves it (NOERROR, 1 address)",
      "url": "https://dns.quad9.net/dns-query"
    },
    {
      "id": "cloudflare_security",
      "name": "Cloudflare 1.1.1.1 for Families malware-blocking resolver (1.1.1.2)",
      "status": "flagged",
      "value": "blocked: security.cloudflare-dns.com answered 0.0.0.0, its documented block answer, while Cloudflare unfiltered resolver (1.1.1.1) resolves it (NOERROR, 1 address)",
      "url": "https://security.cloudflare-dns.com/dns-query"
    },
    {
      "id": "pd_domains",
      "name": "Phishing.Database ACTIVE phishing domains",
      "status": "not_flagged",
      "value": "not listed (393298 domains, read from GitHub)",
      "url": "https://github.com/Phishing-Database/Phishing.Database/tree/master/phishing-domains-ACTIVE"
    },
    {
      "id": "pd_links",
      "name": "Phishing.Database ACTIVE phishing links",
      "status": "not_flagged",
      "value": "not listed (60569 URLs on 39296 hosts, read from GitHub)",
      "url": "https://github.com/Phishing-Database/Phishing.Database/tree/master/phishing-links-ACTIVE"
    },
    {
      "id": "feodo",
      "name": "Feodo Tracker botnet C2 IP blocklist",
      "status": "not_flagged",
      "value": "not listed (1 address checked against 5 C2 IPs)",
      "url": "https://feodotracker.abuse.ch/downloads/ipblocklist.json"
    },
    {
      "id": "spamhaus_drop_v4",
      "name": "Spamhaus DROP IPv4",
      "status": "not_flagged",
      "value": "not listed (1 address checked against 1769 netblocks)",
      "url": "https://www.spamhaus.org/drop/drop_v4.json"
    },
    {
      "id": "urlhaus",
      "name": "URLhaus (abuse.ch)",
      "status": "not_checked",
      "value": "not checked: requires an Auth-Key since 21 Oct 2026",
      "url": "https://urlhaus.abuse.ch/api/"
    },
    {
      "id": "openphish",
      "name": "OpenPhish public phishing feed",
      "status": "not_checked",
      "value": "not used: OpenPhish's terms require written consent for commercial use of the public feed",
      "url": "https://openphish.com/terms.html"
    },
    {
      "id": "google_safe_browsing",
      "name": "Google Safe Browsing",
      "status": "not_checked",
      "value": "not checked: needs an API key, and the Safe Browsing Lookup API is for non-commercial use",
      "url": "https://developers.google.com/safe-browsing"
    }
  ],
  "method": "Protective DNS: an A query over DNS over HTTPS (RFC 8484 wire format) to Quad9's threat-blocking resolver (dns.quad9.net, blocks with NXDOMAIN) and its unfiltered twin (dns10.quad9.net), and to Cloudflare's malware-blocking resolver (security.cloudflare-dns.com, blocks with 0.0.0.0) and its unfiltered twin (cloudflare-dns.com); a block counts only when the protective answer differs from the unfiltered one, so a domain that does not exist is not a block. Answers are cached 5 min. Lists: the host and each parent domain against the Phishing.Database ACTIVE phishing-domains list; the exact URL (scheme ignored), then the host, against its ACTIVE phishing-links list (Phishing.Database (github.com/Phishing-Database/Phishing.Database), MIT License; read from the repository on GitHub, or the project's phish.co.za server when GitHub fails; cached 60 min); the host's IPv4 addresses against Feodo Tracker and Spamhaus DROP (cached 30-60 min). On shared hosts (IPFS gateways, page builders, user-file hosts) only the exact URL counts. safe is false only when at least one source flags the URL; a source that fails is reported as unavailable, never as not flagged. Requests carry User-Agent \"Truvian intelligence (+https://truvian.xyz)\".",
  "read_at": "2026-12-23T21:04:30.117Z"
}
```

### The safe question keys: `https://www.google.com/` and `https://example.com/`

Both `safe: true`, `brief` `Safe: no listed threat found in 6 sources checked`. The answer for `https://example.com/`:

> Yes, safe to visit as far as these sources show: no listed threat found in Quad9 threat-blocking resolver (9.9.9.9), Cloudflare 1.1.1.1 for Families malware-blocking resolver (1.1.1.2), Phishing.Database ACTIVE phishing domains, Phishing.Database ACTIVE phishing links, Feodo Tracker botnet C2 IP blocklist and Spamhaus DROP IPv4 for https://example.com/. Not checked: URLhaus (needs an abuse.ch Auth-Key), OpenPhish (its terms require consent for commercial use) and Google Safe Browsing (API key, non-commercial use only). The DNS and domain checks judge the host example.com; a malicious page or file at another path on a legitimate host (a compromised site, or a test page on a site that also serves safe content) is caught only if that exact URL is on the Phishing.Database links list, so this is the absence of a listing, not a guarantee.

Its `sources[]` values: Quad9 and Cloudflare `not blocked: resolves normally (NOERROR, 2 addresses)`; `not listed (393298 domains, read from GitHub)`; `not listed (60569 URLs on 39296 hosts, read from GitHub)`; Feodo `not listed (2 addresses checked against 5 C2 IPs)`; DROP `not listed (2 addresses checked against 1769 netblocks)`; then the three `not_checked` entries. `www.google.com` is the same with 8 addresses.

### Public test sites (`LIVE=1` run, 2026-12-23)

| URL | `safe` | Flagged by |
|---|---|---|
| `https://www.google.com/` | true | none (6 checked) |
| `https://example.com/` | true | none (6 checked) |
| `http://malware.wicar.org/data/eicar.com` | **false** | Quad9, Cloudflare 1.1.1.2 |
| `http://malware.wicar.org/` | **false** | Quad9, Cloudflare 1.1.1.2 |
| `https://malware.testcategory.com/` (Cloudflare's category test domain) | **false** | Cloudflare 1.1.1.2 only |
| `https://phishing.testcategory.com/` | **false** | Cloudflare 1.1.1.2 only |
| `https://wicar.org/` (the WICAR home page) | true | none |
| `https://testsafebrowsing.appspot.com/s/malware.html` | true | none: path-level test page on a legitimate host |
| `https://testsafebrowsing.appspot.com/s/phishing.html` | true | none: same |
| `https://www.amtso.org/feature-settings-check-phishing-page/` | true | none: AMTSO's feature-check pages are path-level on `amtso.org` |
| `http://nonexistent-zz-truvian-test.com/` | true | none; `dns.resolves: false`, 4 sources applicable |
| a domain picked at run time from the live Phishing.Database list | **false** | Phishing.Database ACTIVE phishing domains |

The answer for `https://malware.testcategory.com/`:

> No, not safe to visit: https://malware.testcategory.com/ is flagged by 1 of the 6 sources checked. Cloudflare 1.1.1.1 for Families malware-blocking resolver (1.1.1.2): a protective resolver blocks this domain (security.cloudflare-dns.com answered 0.0.0.0, its documented block answer, for malware.testcategory.com, while Cloudflare unfiltered resolver (1.1.1.1) resolves it). Not flagged by: Quad9 threat-blocking resolver (9.9.9.9), Phishing.Database ACTIVE phishing domains, Phishing.Database ACTIVE phishing links, Feodo Tracker botnet C2 IP blocklist and Spamhaus DROP IPv4. Not checked: URLhaus (needs an abuse.ch Auth-Key), OpenPhish (its terms require consent for commercial use) and Google Safe Browsing (API key, non-commercial use only). A flag is that source's own block or listing of the host or URL, made from its threat data.

The Google Safe Browsing and AMTSO test pages show the main limitation directly: their hosts are legitimate, the test content is at a path, and no keyless source here judges paths except the Phishing.Database links list.

## How answers are verified

- **Every source reports its own result** in `sources[]`, with the resolver or list URL, so a reader can repeat it: for DNS, `dig @9.9.9.9 malware.wicar.org` against `dig @9.9.9.10 malware.wicar.org`, and `dig @1.1.1.2` against `dig @1.1.1.1`; for the lists, the GitHub folders named in `url`.
- **Blocks are differential.** A protective resolver's NXDOMAIN or 0.0.0.0 counts only when its unfiltered twin resolves the same name, so dead domains, typos and DNS outages are not reported as malicious.
- **Offline tests** (`npx tsx src/scripts/test-urlscan.ts`, 21 tests): the intent's URL pattern (compared with the pattern from the intent JSON on sample strings), parsing and 400s, DNS wire encoding and parsing on the captured responses in `src/scripts/fixtures/urlscan-dns.json` (Truvian's own queries on 2026-12-23 for the three question keys, `malware.testcategory.com` and a name that does not exist), every verdict rule (both resolvers, NXDOMAIN-everywhere, inconclusive, SERVFAIL, domain list exact/parent/shared, links exact/host/shared, IP hosts, resolved addresses against Feodo and DROP), failure handling and the 502, determinism, the route's health and 400s, and the YAML mapping and its served copy. List fixtures are synthetic (`example` names, RFC 5737 addresses) in the lists' line formats.
- **Live tests** (`LIVE=1`, 24 tests in all): the three question keys must come out true, true, false; the public test sites are reported, with the DNS-blocked ones required to be unsafe; a domain picked from the live Phishing.Database list must be flagged by it.

## Known limitations

- **Path-level threats on legitimate hosts are mostly invisible.** Protective DNS and the domain list judge only the host. A malicious file on a compromised site, a phishing page on a large platform, or a test page such as `testsafebrowsing.appspot.com/s/malware.html` is `safe: true` unless that exact URL is on the Phishing.Database ACTIVE links list. The answer says this every time it says safe.
- **Two keyless DNS opinions, not a scan.** Quad9 and Cloudflare decide what they block from their own threat feeds; a newly registered malicious domain may not be blocked yet, and a domain may be blocked on category grounds (Cloudflare's 1.1.1.2 blocks malware and phishing; this miner does not use 1.1.1.3, which also blocks adult content). The page is never fetched.
- **Resolvers are anycast and answer per location.** Results can differ between the build host and the server, and between nodes over time; caching is 5 minutes. Quad9's DoH port 5053 timed out from the build host, so the standard 443 endpoint is used.
- **Phishing.Database covers phishing only** and is community-run; its README does not name its upstream sources. Whole-host entries for shared platforms (`sites.google.com`, `telegra.ph`, `dweb.link`, `cf-ipfs.com`, `plesk.page`, `filesusr.com` were seen on 2026-12-23) are reported as observations rather than flags; a shared platform not on the shared-host lists falls back to the normal rule, so a new platform listed as a whole host would flag every page on it until it is added. A host-level links match on an ordinary (non-shared) host does flag every URL on that host, which can catch a compromised legitimate site.
- **Memory.** The domain list is about 11 MB and 393,000 entries held in a `Set` per process (roughly 30-40 MB); caps are 32 MiB / 16 MiB per list and 1.5 million entries, past which the list is reported unavailable rather than truncated.
- **Feodo Tracker is nearly empty** (5 C2 IPs on 2026-12-23, see `docs/cascade/threat-intel.md`); Spamhaus DROP lists hijacked netblocks, not individual sites. Both rarely flag a URL; they are cheap extra evidence for IP-hosted payloads.
- **IPv4 only for addresses.** Only A records are resolved; AAAA records and IPv6 literals (refused by the intent's pattern) are not checked against the address feeds.
- **A non-resolving domain is `safe: true`.** That is "no listed threat", with the answer stating the domain does not resolve; a taken-down malicious domain therefore comes out safe unless a list still carries it.
- **Not done:** not deployed to `truth.truvian.xyz` and not registered; the lists' and resolvers' reachability from the production server has not been tested.

## Licensing and terms notes on the sources

Checked on 2026-12-23. A summary of what the sources publish, not legal advice.

| Source | Terms as published |
|---|---|
| Quad9 | FAQ: "Is Quad9 free to use? Yes! Quad9 is completely free for everyone! ISPs, service providers, and other large organizations are encouraged to contact us with details about their infrastructure and DNS traffic volume before sending large-scale DNS traffic to Quad9." The FAQ documents 9.9.9.10 as "DNS resolution without security blocking". Quad9's site content is CC BY-NC-SA 4.0; that licence covers the website, not DNS answers. If volume grows, contact Quad9 as the FAQ asks. |
| Cloudflare 1.1.1.1 / 1.1.1.1 for Families | A free public resolver service; the 1.1.1.1 docs describe 1.1.1.2 as "Block malware" and state the 0.0.0.0 block answer. Use is under Cloudflare's general terms; no key or registration. |
| Phishing.Database | MIT License (Copyright 2018-2026 Mitchell Krog, Nissar Chababy and Phishing.Database Contributors), which permits commercial use with the copyright and permission notice kept. The README asks users to tell the project how they use it; attribution is given in every response (`sources[].name` and `url`, and `method`). |
| Feodo Tracker (abuse.ch) | abuse.ch Terms of Use: free of charge subject to fair use (see `docs/cascade/threat-intel.md`). |
| Spamhaus DROP | DROP terms (`https://www.spamhaus.org/drop/terms/`): "The DROP Lists are provided to you free of charge subject to these Terms"; the content is protected by copyright and database right, and Spamhaus asks for credit when used in a product. The response names Spamhaus as the source. |
| OpenPhish | **Not used.** Its Terms of Use forbid using the Services "for any commercial purposes, including, but not limited to, security operations, threat intelligence, detection, enrichment, product development, automation, customer protection, or other business functions" without OpenPhish's prior written consent. It is listed as `not_checked` with that reason. (`threat.ts`, miner 7056, stopped reading OpenPhish on 23 Dec 2026 and now checks domains and URLs with the same protective DNS and Phishing.Database code, `src/live/hostintel.ts`.) |
| URLhaus (abuse.ch) | Needs a free Auth-Key from `auth.abuse.ch` since 21 Oct 2026; not used here (not keyless). It is the most direct keyed upgrade for path-level malware URLs. |
| Google Safe Browsing | Needs an API key; Google states the Safe Browsing APIs are for non-commercial use and points commercial users to the Web Risk API. Not used. |
