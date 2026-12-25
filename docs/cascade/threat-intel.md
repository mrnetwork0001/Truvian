# Threat intelligence: `THREAT_INTELLIGENCE_INDICATOR`

One module, `src/live/threat.ts`, serves one Telegraph miner: it answers whether an IP address, domain, URL, file hash, CVE id or actor/malware family name is **reported as malicious in public threat-intelligence feeds**, and lists every feed's own result.

| Miner slug | Telegraph intent | Base URL | Endpoint | Handler |
|---|---|---|---|---|
| `truvian-threat-intel` | `THREAT_INTELLIGENCE_INDICATOR` | `https://truth.truvian.xyz/intel/threat` | `GET\|POST /intel/threat/indicator?indicator=...` | `threatIndicator(input)` |

Files:

- `src/live/threat.ts` — the handler, the indicator parser, the feed parsers and the in-memory feed cache.
- `src/live/hostintel.ts` — the domain and URL checks shared with `URL_SCAN_VERDICT` (protective DNS over DoH and the Phishing.Database lists), with their own cache.
- `telegraph/truvian-threat-intel-miner.yaml` — the miner descriptor (input `indicator`, scored output `malicious`).
- `src/scripts/test-threat-intel.ts` — offline tests on synthetic fixtures, and a live smoke suite with `LIVE=1`.
- `docs/cascade/threat-intel.md` — this document.

For Cascade, this is the "is this indicator known-bad" check an analyst or agent can run before touching an email sender, a login domain, an IP in a log or a CVE in a vendor advisory. It is a **membership test against published blocklists**, not a scan, not a reputation score and not a judgement of whether a particular organisation was affected.

**Status (2026-12-24):** deployed. The route `https://truth.truvian.xyz/intel/threat/indicator` is served by `truvian-live` on the main server (HTTP 200 on 24 Dec), and miner 7056 serves it on Telegraph: registered 23 Dec, then updated the same day (block 12398973) to drop OpenPhish.

## What it does

### 1. Detects the indicator type

`parseIndicator` (exported) classifies the input, after undoing common defanged spellings (`hxxp://` → `http://`, `[.]` / `(.)` / `{.}` / `[dot]` → `.`, `[:]` → `:`):

| Type | Examples | Normalised `indicator` |
|---|---|---|
| `ipv4` | `8.8.8.8`, `8.8.8.8:443`, `185[.]220[.]101[.]4` | `8.8.8.8` |
| `ipv6` | `2001:0db8::1`, `[2001:db8::1]:443`, `::ffff:192.0.2.1` | RFC 5952 text form (`2001:db8::1`, `::ffff:c000:201`) |
| `cidr` | `203.0.113.0/24`, `2001:db8::/32` | network address + prefix (`203.0.113.0/24`) |
| `domain` | `Example.COM.`, `*.example.com`, `example.com:8080` | lowercase, no trailing dot (`example.com`) |
| `url` | `hxxps://bad[.]example.com/login` | lowercase scheme and host, default port and fragment dropped (`https://bad.example.com/login`; an empty path becomes `/`) |
| `md5` / `sha1` / `sha256` | 32 / 40 / 64 hex characters, any case | lowercase hex |
| `cve` | `CVE-2026-138442`, `cve-2024-0001` | `CVE-YYYY-NNNN…` upper-case |
| `actor` | `QakBot`, `Lazarus Group`, `APT29`, `PureRAT` | the name as given, spaces collapsed |

Anything else throws `LiveInputError` (HTTP 400): empty input, more than 2048 characters, control characters, a malformed CVE id, a CIDR with a bad prefix, a non-http(s) URL, a URL written without its scheme (`evil.example/login` is refused with a message asking for `http://` or `https://`, rather than being read as an actor name), or text that is not one of the forms above (for example `not valid!`).

### 2. Checks the feeds that index that type

Each feed is downloaded on demand from its public URL with User-Agent `Truvian intelligence (+https://truvian.xyz)`, parsed into an in-memory index and cached; the cache TTL is 30–60 minutes (Tor exit list 40 minutes; see below). Feeds are fetched in parallel on the first request for a type. Entry counts and file dates below are from the build probes on 2026-12-23 (they change as the feeds change).

| Feed id | Source name (as in responses) | URL | Indexes | What the feed lists (its own description) | TTL |
|---|---|---|---|---|---|
| `feodo` | Feodo Tracker botnet C2 IP blocklist | `https://feodotracker.abuse.ch/downloads/ipblocklist.json` | IPv4, actor | IP addresses of botnet command-and-control servers tracked by abuse.ch (Dridex, Emotet/Heodo, TrickBot, QakBot, BazarLoader families), with port, status, ASN, country, first seen, last online, malware family | 30 min |
| `spamhaus_drop_v4` | Spamhaus DROP IPv4 | `https://www.spamhaus.org/drop/drop_v4.json` | IPv4 (CIDR), CIDR | IPv4 netblocks Spamhaus says are leased or stolen by spam or cybercrime operations (NDJSON; the last line is metadata with copyright and terms URL) | 60 min |
| `spamhaus_drop_v6` | Spamhaus DROP IPv6 | `https://www.spamhaus.org/drop/drop_v6.json` | IPv6 (CIDR), CIDR | the same for IPv6 | 60 min |
| `et_compromised` | Emerging Threats compromised IPs | `https://rules.emergingthreats.net/blockrules/compromised-ips.txt` | IPv4 | IPv4 addresses of hosts known to be compromised (Proofpoint Emerging Threats) | 60 min |
| `cins` | CINS Army ci-badguys | `https://cinsscore.com/list/ci-badguys.txt` | IPv4 | IPv4 addresses with recent attack activity seen by CINS's network of Sentinel IPS sensors | 30 min |
| `blocklistde` | blocklist.de all | `https://lists.blocklist.de/lists/all.txt` | IPv4 | IPv4 addresses reported for attacks on SSH, mail, FTP, web and other services; the export page titles `all.txt` "Export all Attacker-IPs from the last 48 Hours" | 30 min |
| `ipsum` | IPsum (on 2 or more of its blocklists) | `https://raw.githubusercontent.com/stamparm/ipsum/master/ipsum.txt` | IPv4 | IPv4 addresses on two or more of the 30+ public blocklists IPsum aggregates, with the count ("IP<tab>number of blacklists", updated daily); The Unlicense for IPsum's own work, each source list keeps its own terms. Added 25 Dec 2026, after another team's miner and ours split on the public key 185.220.101.4 (IPsum lists it on 2 lists; none of our other feeds do) |
| `tor_exit` | Tor exit list (dan.me.uk mirror) | `https://www.dan.me.uk/torlist/?exit` | IPv4, IPv6 (reported separately) | Tor exit relay addresses. **Anonymity infrastructure: reported as a fact, never counted as a malicious listing** | 40 min |
| `quad9` | Quad9 threat-blocking resolver (9.9.9.9) | `https://dns.quad9.net/dns-query` | domain, URL (host) | Not a list: an A query for the host over DNS over HTTPS (RFC 8484), compared with Quad9's unfiltered resolver `https://dns10.quad9.net/dns-query` (9.9.9.10). Quad9 blocks by answering NXDOMAIN; a block counts only when 9.9.9.10 resolves the name. Asked over HTTP/2 (Quad9's DoH servers answer HTTP 505 to HTTP/1.1) | 5 min per answer |
| `cloudflare_security` | Cloudflare 1.1.1.1 for Families malware-blocking resolver (1.1.1.2) | `https://security.cloudflare-dns.com/dns-query` | domain, URL (host) | Not a list: the same query, compared with Cloudflare's unfiltered `https://cloudflare-dns.com/dns-query` (1.1.1.1). 1.1.1.2 blocks by answering 0.0.0.0; a block counts only when 1.1.1.1 resolves the name | 5 min per answer |
| `pd_domains` | Phishing.Database ACTIVE phishing domains | `https://github.com/Phishing-Database/Phishing.Database/tree/master/phishing-domains-ACTIVE` | domain, URL (host) | domains of phishing sites that the project's automated tests found active (393,298 entries at 22:13 UTC on 2026-12-23); read from the repository's part files on GitHub, or the project's `phish.co.za` mirror when GitHub fails | 60 min |
| `pd_links` | Phishing.Database ACTIVE phishing links | `https://github.com/Phishing-Database/Phishing.Database/tree/master/phishing-links-ACTIVE` | URL, domain (URLs on the host) | URLs of phishing pages that the project's automated tests found active (60,569 URLs on 39,296 hosts at the same time) | 60 min |
| `sslbl_cert` | SSLBL certificate SHA1 blacklist | `https://sslbl.abuse.ch/blacklist/sslblacklist.csv` | SHA1, actor | SHA1 fingerprints of TLS certificates seen on botnet command-and-control servers, with listing date and listing reason (e.g. `PureRAT C&C`) | 30 min |
| `cisa_kev` | CISA Known Exploited Vulnerabilities catalog | `https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json` | CVE | CVEs that CISA has evidence of being exploited in the wild, with vendor, product, date added and ransomware-use flag | 60 min |

The Tor list is fetched from `dan.me.uk` because the Tor Project's own endpoints (`https://check.torproject.org/torbulkexitlist`, `https://check.torproject.org/exit-addresses`, `https://metrics.torproject.org/exit-addresses`, `onionoo.torproject.org`) all timed out from the build host on 2026-12-23. `dan.me.uk` states it updates the list every 30 minutes and permits at most one fetch per 30 minutes; the handler caches it for 40 minutes and, after a failure, waits 15 minutes before trying again (other feeds retry after 30 seconds). `https://www.dan.me.uk/torlist/?exit` returned 2,311 addresses (1,312 IPv4 and 999 IPv6) on 2026-12-23 08:32 UTC, and 2,309 addresses (1,311 IPv4 and 998 IPv6) at 07:38 UTC the same day.

#### Sources that are NOT keyless (listed as unavailable, never as "not listed")

On 21 October 2026 abuse.ch moved its file exports behind a free Auth-Key. Probed 2026-12-23 with no key:

| Source | Legacy export | Response | API |
|---|---|---|---|
| ThreatFox | `https://threatfox.abuse.ch/export/json/recent/` (and `csv/recent/`) | HTTP 410 "legacy ThreatFox file exports are no longer available at this URL. Since 21 October 2026, abuse.ch file exports need an Auth-Key." | `https://threatfox-api.abuse.ch/api/v1/` → HTTP 401 `{"error": "Unauthorized"}` |
| URLhaus | `https://urlhaus.abuse.ch/downloads/csv_online/` (and `text_online/`, `json_online/`) | HTTP 410, same message | `https://urlhaus-api.abuse.ch/v1/` → HTTP 401 |
| MalwareBazaar | `https://bazaar.abuse.ch/export/txt/sha256/recent/` (and `sha1/`, `md5/`) | HTTP 410, same message | `https://mb-api.abuse.ch/api/v1/` → HTTP 401 |

These three are therefore listed in every applicable response under `feeds` and `sources` with `status: "unavailable"` and the reason. Third-party mirrors of URLhaus data were **not** used, so as not to route around abuse.ch's access control. The consequences are stated plainly in the answers:

- **MD5 and SHA256 hashes**: no keyless feed available here indexes them (MalwareBazaar needs a key; SSLBL is SHA1-only), so the handler throws `LiveUpstreamError` (HTTP 502) with a message saying exactly that. It does not answer `malicious: false`.
- **Domains and URLs**: protective DNS (Quad9, Cloudflare 1.1.1.2) and the Phishing.Database lists are read; URLhaus and ThreatFox are named as not checked.
- **Actors**: Feodo Tracker's malware labels and SSLBL listing reasons are the attributions read; ThreatFox (the main malware-family attribution feed) is named as not checked.

Also checked and not used: abuse.ch SSLBL "Botnet C2 IP Blacklist" CSV (`https://sslbl.abuse.ch/blacklist/sslipblacklist.csv`) still answers HTTP 200 but contains only a header saying the list was deprecated on 2025-01-03; `https://sslbl.abuse.ch/blacklist/sslipblacklist.json` is 404. `https://www.spamhaus.org/drop/edrop.txt` and `drop_v4.json` have merged EDROP into DROP (the EDROP file says so). `https://rules.emergingthreats.net/block/compromised-ips.txt` is 404; the working path is `/blockrules/compromised-ips.txt`.

### 3. Decides `malicious` per indicator type

`malicious` is `true` **only** when at least one malicious-activity feed lists the indicator:

| Type | Feeds that count as malicious-activity listings | `malicious: true` means | `malicious: false` means |
|---|---|---|---|
| `ipv4` | Feodo (exact IP), Spamhaus DROP IPv4 (IP inside a listed CIDR), Emerging Threats compromised IPs, CINS Army, blocklist.de, IPsum at 2+ lists (exact IP) | at least one of those six lists the address | not listed in the N of those five feeds that were read |
| `ipv6` | Spamhaus DROP IPv6 (IP inside a listed CIDR) | inside a listed DROP netblock | not inside any of the DROP IPv6 netblocks read (the other IP feeds are IPv4-only) |
| `cidr` | Spamhaus DROP (IPv4 or IPv6 by family) | the queried block overlaps at least one listed netblock (overlap, not full containment) | no overlap with the DROP netblocks read |
| `domain` | Quad9 and Cloudflare 1.1.1.2 (a block of the domain that the unfiltered twin does not share); Phishing.Database ACTIVE domains (the domain itself or a parent domain of it); Phishing.Database ACTIVE links (phishing URLs listed on the domain) | at least one of those four blocks or lists it; the answer names each one and how it matched. **Exception:** an entry for a shared host (hosting suffixes such as vercel.app, github.io, pages.dev, public suffixes such as co.uk, and shared hosts such as IPFS gateways, sites.google.com or user-file hosts), or other tenants' URLs on it, is reported in the answer but not counted | not blocked or listed by the sources read; a domain that does not resolve is said to not resolve |
| `url` | the same four, on the URL's host, with the links list matched on the exact normalised URL (scheme ignored) first, then on the host | a protective resolver blocks the host, the host or a parent is on the domains list, or the exact URL or other URLs on the host are on the links list (the answer says when only the host matched). On a shared host only the exact URL counts. For an IP-address host the DNS checks do not apply and only the two lists are read | none of the sources read blocks or lists the URL or its host |
| `sha1` | SSLBL certificate blacklist (exact SHA1) | the SHA1 is a TLS certificate fingerprint on SSLBL's botnet C2 list | not among the SSLBL certificate fingerprints read |
| `md5`, `sha256` | none available | — (throws `LiveUpstreamError`) | — |
| `cve` | CISA KEV (exact CVE id) | listed in KEV as **exploited in the wild**; the answer gives the date added, vendor and product | not listed in the KEV catalog that was read; not being in KEV does not mean not exploited |
| `actor` | Feodo Tracker (`malware` field) and SSLBL (`listing reason`, minus a trailing `C&C`/`C2`) | the feeds carry IOCs attributed to that name (C2 IP addresses and/or certificate fingerprints); this is an attribution claim, not a claim about a campaign, victim or current activity | no IOCs attributed to the name in the feeds read (not a statement that the actor is inactive or harmless) |

Rules that hold for every type:

- **Shared hosts are not marked malicious because of their tenants.** On a shared-hosting suffix, public suffix or other shared host (`vercel.app`, `github.io`, `pages.dev`, `blogspot.com`, `co.uk`, `dweb.link`, `sites.google.com`, …) every subdomain or path is a separate tenant. A Phishing.Database entry for the shared host itself, or listed URLs of other tenants on it, is reported in the answer ("… a shared host where many unrelated people publish; … not counted as a listing of …") and `malicious` stays `false` unless another source flags the indicator. A listed tenant (`someone.vercel.app`) and the exact listed URL on a shared host are still flagged. A listed subdomain never flags its parent: `example.com` is not flagged because `phish.example.com` is listed. The lists are `SHARED_HOSTING_SUFFIXES` and `EXTRA_SHARED_HOSTS` in `src/live/hostintel.ts` and are partial (see limitations).
- **A protective-DNS block counts only against a resolving twin.** NXDOMAIN from Quad9 (or 0.0.0.0 from 1.1.1.2) is a block only when the unfiltered resolver of the same operator resolves the name; NXDOMAIN from both means the domain does not exist and is reported as not blocked. A protective answer whose twin could not be read is reported as unavailable with an `inconclusive:` value, never as a block.
- **Tor exit membership is never a malicious listing.** For IPv4 and IPv6 the Tor exit list is tested separately and reported in `tor_exit` and in the answer ("It is also a Tor exit node … reported as a fact, not counted as a malicious listing" or "It is not a Tor exit node"). An address that is a Tor exit and is also on blocklist.de or another malicious-activity feed gets `malicious: true` from that feed, and both facts are stated.
- **`false` is worded as "not reported in the N feeds checked"**, with the feed names, and the answer says "Not being listed is not a statement that the address is safe" (or domain/URL/hash equivalent). The word "safe" never appears as a verdict.
- **A feed that fails is listed as unavailable, never as "not listed".** Its error (e.g. `HTTP 503`, `HTTP 403 (the source allows one fetch every 30 minutes)`, `fetch failed (TimeoutError: …)`, `response too large`) goes into `feeds[].error`, `sources[].value`, and the answer ("Unavailable and not checked: …"), and it is excluded from `feeds_checked`.
- **When no feed that indexes the indicator type could be read**, the handler throws `LiveUpstreamError` (HTTP 502). This includes MD5 and SHA256, whose only applicable feed is the key-required MalwareBazaar.
- **An empty or oversized feed is a failure, not "not listed".** A 200 response with 0 parsed entries throws in the parser and is reported as unavailable; a feed with more than 400,000 entries or a body over 8 MiB is refused (`response too large`).
- **Actor matching** is case- and punctuation-insensitive (`Lumma Stealer` matches `LummaStealer`), with the aliases Feodo Tracker documents on its page: Emotet/Heodo, QakBot/QuakBot/Qbot, BazarLoader/BazarBackdoor, plus TrickBot and Dridex. SSLBL's generic reason `Malware C&C` is not treated as an attribution to anyone.

### 4. Wording

The `answer` leads with the result and the count, then the evidence with the feed's URL and entry details, then the feeds that did not list it, then what was not checked, then the caveat. Examples of the shape:

- Listed IP: `50.16.16.211 is reported as malicious in 1 of the 5 malicious-activity feeds checked: Feodo Tracker's botnet C2 IP blocklist (https://feodotracker.abuse.ch/downloads/ipblocklist.json) lists it as a QakBot command-and-control server (port 443, status online, first seen 2025-12-30 13:56:31 UTC, last online 2026-03-12, AS14618 AMAZON-AES, US). It is not a Tor exit node. The other 4 feeds checked did not list it: …`
- Since 25 Dec 2026 IPv4 answers read six malicious-activity feeds (IPsum added), so the sample answers below, recorded before then, say five. On the public key `185.220.101.4` the answer is now `malicious: true` (IPsum lists it on 2 blocklists); the recorded sample shows the earlier `false`.
- Not listed IP: `8.8.8.8 is not reported as malicious in the 5 malicious-activity feeds checked (Feodo Tracker botnet C2 IP blocklist, Spamhaus DROP IPv4, Emerging Threats compromised IPs, CINS Army ci-badguys and blocklist.de all). It is not a Tor exit node. Not checked: ThreatFox (abuse.ch): abuse.ch file exports require an Auth-Key since 21 Oct 2026. Not being listed is not a statement that the address is safe.`
- Blocked domain: `malware.wicar.org is reported as malicious in 2 of the 4 sources checked: Quad9 threat-blocking resolver (9.9.9.9): a protective resolver blocks this domain (dns.quad9.net answered NXDOMAIN for malware.wicar.org, while Quad9 unfiltered resolver (9.9.9.10) resolves it); Cloudflare 1.1.1.1 for Families malware-blocking resolver (1.1.1.2): … The other 2 sources checked did not list it: Phishing.Database ACTIVE phishing domains and Phishing.Database ACTIVE phishing links. Not checked: URLhaus (abuse.ch) and ThreatFox (abuse.ch): abuse.ch file exports require an Auth-Key since 21 Oct 2026. A protective-DNS block or a list entry is that source's own membership test for the domain, made from its threat data; it is not an independent confirmation that the site is malicious today, nor a verdict on whoever owns the domain.`
- CVE in KEV: `CVE-2026-138442 is listed in CISA's Known Exploited Vulnerabilities catalog as exploited in the wild: the catalog (…; catalog version 2026.12.22, 1863 entries, released 2026-12-22T17:44:22.387Z) lists CVE-2026-138442: added 2026-12-22, ServiceNow ServiceNow AI Platform ("ServiceNow AI Platform Unsafe Reflection Vulnerability"); a KEV listing means CISA has evidence the vulnerability has been exploited in the wild, not that any particular organisation was affected.`
- Actor with attributed IOCs: `The feeds checked carry IOCs attributed to "QakBot": Feodo Tracker's … carries 4 botnet C2 IP addresses attributed to QakBot: …; SSLBL's certificate blacklist (…) carries 292 certificate SHA1 fingerprints with listing reason "Quakbot C&C": … For an actor or malware family name, malicious: true means feeds attribute malicious infrastructure to this name; it is not a claim about any particular campaign, victim or current activity.`

`brief` is one plain sentence of at most 80 characters (e.g. `Malicious: Feodo lists it as QakBot C2 (online)`, `Not reported in 5 malicious feeds; not a Tor exit`, `In CISA KEV: exploited in the wild (added 2026-12-22)`). For domains and URLs: `Malicious: Quad9 and Cloudflare protective DNS block this domain`, `Malicious: Quad9 protective DNS blocks this domain` (or Cloudflare), `Malicious: Phishing.Database lists this exact phishing URL`, `Malicious: Phishing.Database lists it as an active phishing domain`, `Malicious: Phishing.Database lists its parent domain as phishing`, `Malicious: Phishing.Database lists phishing URLs on this host`, `Malicious: flagged by 2 of 4 sources checked` when several sources flag it, and `Not reported in 4 sources checked` when none does.

### 5. Determinism and caching

- Feed snapshots are cached per process (`snaps` map) with the TTLs above; failed fetches are cached for 30 seconds (Tor list: 15 minutes; Phishing.Database lists: 2 minutes). Concurrent first requests share one in-flight fetch per feed. DNS answers (including NXDOMAIN) are cached 5 minutes per resolver and name; DNS failures are not cached. The Phishing.Database lists share one cache with `URL_SCAN_VERDICT`, which `src/live/miner.ts` refreshes every 40 minutes, so a domain request does not normally wait for the 11 MB domains download.
- Entries, listings, sources and feeds are emitted in a fixed feed order (Feodo, Spamhaus DROP, Emerging Threats, CINS, blocklist.de, IPsum, Tor exit list, SSLBL, CISA KEV; for domains and URLs Quad9, Cloudflare 1.1.1.2, Phishing.Database domains, Phishing.Database links; then the key-required abuse.ch sources); multi-entry details are sorted (Feodo entries by first seen then port then family; DNS addresses numerically; Phishing.Database URLs on a host alphabetically; SSLBL actor samples newest first then SHA1; actor names alphabetically).
- For identical upstream data the response is byte-identical apart from `read_at` (and `fetched_at`/`last_modified` in `feeds`, which change only when a snapshot is refreshed). There is no randomness and no timestamp-of-now in any scored or evidence field.

## Calling it

`GET|POST https://truth.truvian.xyz/intel/threat/indicator?indicator=<value>` (JSON body `{"indicator": "<value>"}` also accepted). The handler is `threatIndicator(input)` in `src/live/threat.ts`; it also accepts a bare string. The first parameter checked is `indicator`; `ioc`, `query` and `value` are accepted as fallbacks. The Telegraph descriptor declares `GET /indicator` with input `indicator` mapped from `indicator` and output `malicious` from `malicious`.

Status codes (mapped by the server from the `Live*Error` classes in `src/live/common.ts`):

| Code | When |
|---|---|
| 200 | A verdict was formed (including `malicious: false`). |
| 400 `LiveInputError` | Missing, empty, too long (over 2048 characters), control characters, or not a recognisable indicator. |
| 502 `LiveUpstreamError` | No feed that indexes the indicator type could be read, including MD5/SHA256 (no keyless hash feed). |
| 404 | Never returned: there is no "not found" outcome; an unlisted indicator is `malicious: false`. |

## Inputs

| Field | Type | Notes |
|---|---|---|
| `indicator` | string, required, 1–2048 characters | IPv4/IPv6 address (optionally `ip:port` or `[v6]:port`), CIDR block, domain (optionally `:port` or `*.`), http(s) URL, MD5/SHA1/SHA256 hex, CVE id, or actor/malware family name. Defanged forms are refanged. |

## Outputs

Every field of the response object:

| Field | Type | Meaning |
|---|---|---|
| `answer` | string | The verdict first, then the listings with feed URLs and entry details, the feeds that did not list it, what was unavailable or not checked, and the caveat. |
| `brief` | string | One plain sentence, at most 80 characters. |
| `indicator` | string | The normalised indicator (see the type table). |
| `input` | string | The indicator as given (trimmed). |
| `type` | string | `ipv4`, `ipv6`, `cidr`, `domain`, `url`, `md5`, `sha1`, `sha256`, `cve` or `actor`. |
| `malicious` | boolean | **The scored field.** True when at least one malicious-activity feed lists the indicator (CVE: listed in CISA KEV; actor: feeds carry IOCs attributed to the name). |
| `tor_exit` | boolean or null | For IPv4/IPv6: whether the Tor exit list lists the address; `null` when the Tor list was unavailable or the type is not an IP. |
| `feeds_checked` | integer | Malicious-activity feeds read successfully and applicable to this type (the N in "not reported in the N feeds checked"). The Tor exit list is not counted here. |
| `feeds_unavailable` | integer | Entries in `feeds` with `status: "unavailable"` (failed fetches, the Tor list when unreadable, and the key-required abuse.ch sources). |
| `listings` | array | One object per feed that lists the indicator, in feed order: `feed` (feed id), `name`, `url` (the feed's own URL), `kind` (`botnet_c2_ip`, `cidr_block`, `compromised_ip`, `attack_source_ip`, `protective_dns_block`, `phishing_domain`, `phishing_url`, `phishing_host`, `certificate_sha1`, `known_exploited_vulnerability`, `attributed_iocs`), `summary` (the sentence used in `answer`), `details`. |
| `sources` | array | One object per source read or named as unavailable: `name`, `status` (`listed`, `not_listed`, `unavailable`), `value` (the source's own result, e.g. `listed: QakBot C2, port 443, status online, …`, `not listed (1769 netblocks)`, `unavailable: HTTP 410 …`), `url`. Includes the Tor exit list for IPs. |
| `feeds` | array | One object per feed: `id`, `name`, `url`, `kind`, `role` (`malicious` or `anonymity`), `status` (`ok` or `unavailable`), `entries` (entry count parsed, or null; always null for the two resolvers, which are live queries, not lists), `hosts` (Phishing.Database links only: distinct hosts), `fetched_at` (ISO UTC of the fetch or the failed attempt, for a resolver the answer time; null for the key-required static sources), `last_modified` (the HTTP `Last-Modified` header of the feed response, or null), `error` (when unavailable). |
| `method` | string | How the lookup was formed: indicator type, which indexes were tested, cache TTLs, User-Agent, and counts. |
| `read_at` | string | ISO UTC time the answer was formed. |

### `listings[].details` by kind

| kind | details |
|---|---|
| `botnet_c2_ip` (Feodo) | `entries`: array of `{ port, status, hostname, as_number, as_name, country, first_seen, last_online, malware }` (all entries for the IP, sorted by first seen) |
| `cidr_block` (Spamhaus DROP) | `cidr`, `sblid`, `rir`, `copyright` (for a CIDR query: `overlap_count` and `overlaps` — up to 20 `{ cidr, sblid, rir }` — instead of `cidr`) |
| `compromised_ip` (Emerging Threats) / `attack_source_ip` (CINS, blocklist.de) | `ip` |
| `protective_dns_block` (Quad9, Cloudflare 1.1.1.2) | `match` (`dns_block`), `host`, `resolver` (the protective DoH URL), `answer` (`NXDOMAIN` or `0.0.0.0`), `unfiltered_resolver`, `unfiltered_addresses`, `unfiltered_cname` |
| `phishing_domain` (Phishing.Database domains) | `match` (`exact` or `parent`), `host`, `listed` (the listed domain) |
| `phishing_url` (Phishing.Database links) | `match` (`exact_url`), `host`, `listed_url` (as listed), `urls_on_host` |
| `phishing_host` (Phishing.Database links) | `match` (`host`), `host`, `urls_on_host`, `sample` (up to 3 listed URLs on the host) |
| `certificate_sha1` (SSLBL) | `sha1`, `listed_at`, `reason` |
| `known_exploited_vulnerability` (CISA KEV) | `cveID`, `vendorProject`, `product`, `vulnerabilityName`, `dateAdded`, `shortDescription`, `requiredAction`, `knownRansomwareCampaignUse`, `notes`, `catalogVersion`, `dateReleased` |
| `attributed_iocs` (actor) | Feodo: `malware`: array of `{ name, entries, ips (up to 20), first_seen, last_online }`; SSLBL: `reasons`, `count`, `sample` (up to 5 `{ sha1, listed_at, reason }`) |

## Live examples

Captured on 2026-12-23 between 08:02 and 08:32 UTC by calling `threatIndicator({ indicator })` from `src/live/threat.ts` directly in one Node process against the live feeds. The domain and URL examples (5, 6, 6b and 11) were captured at 22:13 UTC the same day, after OpenPhish was replaced by protective DNS and the Phishing.Database lists; the IP, CVE, SHA1 and actor examples were unaffected by that change. The public route `https://truth.truvian.xyz/intel/threat/indicator` returned HTTP 404 when probed that day (not mounted on the production server yet), so the examples show the handler's output, which is what the route will return.

Feed entry counts, dates and the picked indicators are those of that run and change as the feeds change; nothing below is hardcoded in the module or the tests (the live tests pick their own examples at run time). To keep the document readable: Example 1 shows the complete response including the whole `feeds` array; in the other examples `feeds[]` is trimmed to `id`, `status`, `entries`, `url`, `fetched_at` and any `error` (the full entries also carry `name`, `kind`, `role`, `last_modified` and, for the Phishing.Database links list, `hosts`), and strings longer than 300 characters inside `listings[].details` are cut with `…`. Nothing else is altered. Handler times are in-process times; the first IPv4 request of a fresh process also downloads the feeds (about 1.1 s for the five IPv4 feeds on the build host, measured in the last example below).

### Example 1: `8.8.8.8` (a public resolver, not listed)

Shown with the complete `feeds` array; this is the full response shape.

Request:

```
GET /intel/threat/indicator?indicator=8.8.8.8
```

Response (malicious = `false`; handler time under 1 ms, feeds already in the in-process cache):

```json
{
  "answer": "8.8.8.8 is not reported as malicious in the 5 malicious-activity feeds checked (Feodo Tracker botnet C2 IP blocklist, Spamhaus DROP IPv4, Emerging Threats compromised IPs, CINS Army ci-badguys and blocklist.de all). It is not a Tor exit node. Not checked: ThreatFox (abuse.ch): abuse.ch file exports require an Auth-Key since 21 Oct 2026. Not being listed is not a statement that the address is safe.",
  "brief": "Not reported in 5 malicious feeds; not a Tor exit",
  "indicator": "8.8.8.8",
  "input": "8.8.8.8",
  "type": "ipv4",
  "malicious": false,
  "tor_exit": false,
  "feeds_checked": 5,
  "feeds_unavailable": 1,
  "listings": [],
  "sources": [
    {
      "name": "Feodo Tracker botnet C2 IP blocklist",
      "status": "not_listed",
      "value": "not listed (5 C2 IPs)",
      "url": "https://feodotracker.abuse.ch/downloads/ipblocklist.json"
    },
    {
      "name": "Spamhaus DROP IPv4",
      "status": "not_listed",
      "value": "not listed (1769 netblocks)",
      "url": "https://www.spamhaus.org/drop/drop_v4.json"
    },
    {
      "name": "Emerging Threats compromised IPs",
      "status": "not_listed",
      "value": "not listed (1845 IPs)",
      "url": "https://rules.emergingthreats.net/blockrules/compromised-ips.txt"
    },
    {
      "name": "CINS Army ci-badguys",
      "status": "not_listed",
      "value": "not listed (15000 IPs)",
      "url": "https://cinsscore.com/list/ci-badguys.txt"
    },
    {
      "name": "blocklist.de all",
      "status": "not_listed",
      "value": "not listed (29589 IPs)",
      "url": "https://lists.blocklist.de/lists/all.txt"
    },
    {
      "name": "Tor exit list (dan.me.uk mirror)",
      "status": "not_listed",
      "value": "not a Tor exit node (2311 listed)",
      "url": "https://www.dan.me.uk/torlist/?exit"
    },
    {
      "name": "ThreatFox (abuse.ch)",
      "status": "unavailable",
      "value": "unavailable: not keyless: abuse.ch file exports require an Auth-Key since 21 Oct 2026 (legacy /export/json/recent/ returned HTTP 410; API returned HTTP 401 without a key; probed 2026-12-23)",
      "url": "https://threatfox.abuse.ch/export/"
    }
  ],
  "feeds": [
    {
      "id": "feodo",
      "name": "Feodo Tracker botnet C2 IP blocklist",
      "url": "https://feodotracker.abuse.ch/downloads/ipblocklist.json",
      "kind": "ip",
      "role": "malicious",
      "status": "ok",
      "entries": 5,
      "fetched_at": "2026-12-23T08:32:02.037Z",
      "last_modified": "Tue, 30 Jun 2026 04:53:05 GMT"
    },
    {
      "id": "spamhaus_drop_v4",
      "name": "Spamhaus DROP IPv4",
      "url": "https://www.spamhaus.org/drop/drop_v4.json",
      "kind": "cidr",
      "role": "malicious",
      "status": "ok",
      "entries": 1769,
      "fetched_at": "2026-12-23T08:32:02.355Z",
      "last_modified": "Tue, 22 Dec 2026 15:10:44 GMT"
    },
    {
      "id": "et_compromised",
      "name": "Emerging Threats compromised IPs",
      "url": "https://rules.emergingthreats.net/blockrules/compromised-ips.txt",
      "kind": "ip",
      "role": "malicious",
      "status": "ok",
      "entries": 1845,
      "fetched_at": "2026-12-23T08:32:02.357Z",
      "last_modified": "Tue, 22 Dec 2026 21:51:03 GMT"
    },
    {
      "id": "cins",
      "name": "CINS Army ci-badguys",
      "url": "https://cinsscore.com/list/ci-badguys.txt",
      "kind": "ip",
      "role": "malicious",
      "status": "ok",
      "entries": 15000,
      "fetched_at": "2026-12-23T08:32:02.357Z",
      "last_modified": "Wed, 23 Dec 2026 08:04:01 GMT"
    },
    {
      "id": "blocklistde",
      "name": "blocklist.de all",
      "url": "https://lists.blocklist.de/lists/all.txt",
      "kind": "ip",
      "role": "malicious",
      "status": "ok",
      "entries": 29589,
      "fetched_at": "2026-12-23T08:32:02.358Z",
      "last_modified": "Wed, 23 Dec 2026 08:18:02 GMT"
    },
    {
      "id": "tor_exit",
      "name": "Tor exit list (dan.me.uk mirror)",
      "url": "https://www.dan.me.uk/torlist/?exit",
      "kind": "ip",
      "role": "anonymity",
      "status": "ok",
      "entries": 2311,
      "fetched_at": "2026-12-23T08:32:02.181Z",
      "last_modified": "Wed, 23 Dec 2026 08:31:23 GMT"
    },
    {
      "id": "threatfox",
      "name": "ThreatFox (abuse.ch)",
      "url": "https://threatfox.abuse.ch/export/",
      "kind": "feed",
      "role": "malicious",
      "status": "unavailable",
      "entries": null,
      "fetched_at": null,
      "error": "not keyless: abuse.ch file exports require an Auth-Key since 21 Oct 2026 (legacy /export/json/recent/ returned HTTP 410; API returned HTTP 401 without a key; probed 2026-12-23)"
    }
  ],
  "method": "Type: ipv4. Lookup: exact address match in the IP blocklists and CIDR-range containment in Spamhaus DROP; the Tor exit list is a separate membership test reported as a fact and not counted as a malicious listing. Bulk feeds are fetched on demand with User-Agent \"Truvian intelligence (+https://truvian.xyz)\" and cached in memory (30-60 min; Tor exit list 40 min because the source allows one fetch per 30 min); a feed that fails is listed as unavailable and never as not listed. Malicious-activity feeds read: 5; Tor exit list: read; unavailable sources: 1.",
  "read_at": "2026-12-23T08:32:04.164Z"
}
```

### Example 2: `1.1.1.1` (a public resolver, not listed)

`feeds` trimmed as described above.

Request:

```
GET /intel/threat/indicator?indicator=1.1.1.1
```

Response (malicious = `false`; handler time under 1 ms, feeds already in the in-process cache):

```json
{
  "answer": "1.1.1.1 is not reported as malicious in the 5 malicious-activity feeds checked (Feodo Tracker botnet C2 IP blocklist, Spamhaus DROP IPv4, Emerging Threats compromised IPs, CINS Army ci-badguys and blocklist.de all). It is not a Tor exit node. Not checked: ThreatFox (abuse.ch): abuse.ch file exports require an Auth-Key since 21 Oct 2026. Not being listed is not a statement that the address is safe.",
  "brief": "Not reported in 5 malicious feeds; not a Tor exit",
  "indicator": "1.1.1.1",
  "input": "1.1.1.1",
  "type": "ipv4",
  "malicious": false,
  "tor_exit": false,
  "feeds_checked": 5,
  "feeds_unavailable": 1,
  "listings": [],
  "sources": [
    {
      "name": "Feodo Tracker botnet C2 IP blocklist",
      "status": "not_listed",
      "value": "not listed (5 C2 IPs)",
      "url": "https://feodotracker.abuse.ch/downloads/ipblocklist.json"
    },
    {
      "name": "Spamhaus DROP IPv4",
      "status": "not_listed",
      "value": "not listed (1769 netblocks)",
      "url": "https://www.spamhaus.org/drop/drop_v4.json"
    },
    {
      "name": "Emerging Threats compromised IPs",
      "status": "not_listed",
      "value": "not listed (1845 IPs)",
      "url": "https://rules.emergingthreats.net/blockrules/compromised-ips.txt"
    },
    {
      "name": "CINS Army ci-badguys",
      "status": "not_listed",
      "value": "not listed (15000 IPs)",
      "url": "https://cinsscore.com/list/ci-badguys.txt"
    },
    {
      "name": "blocklist.de all",
      "status": "not_listed",
      "value": "not listed (29589 IPs)",
      "url": "https://lists.blocklist.de/lists/all.txt"
    },
    {
      "name": "Tor exit list (dan.me.uk mirror)",
      "status": "not_listed",
      "value": "not a Tor exit node (2311 listed)",
      "url": "https://www.dan.me.uk/torlist/?exit"
    },
    {
      "name": "ThreatFox (abuse.ch)",
      "status": "unavailable",
      "value": "unavailable: not keyless: abuse.ch file exports require an Auth-Key since 21 Oct 2026 (legacy /export/json/recent/ returned HTTP 410; API returned HTTP 401 without a key; probed 2026-12-23)",
      "url": "https://threatfox.abuse.ch/export/"
    }
  ],
  "feeds": [
    {
      "id": "feodo",
      "status": "ok",
      "entries": 5,
      "url": "https://feodotracker.abuse.ch/downloads/ipblocklist.json",
      "fetched_at": "2026-12-23T08:32:02.037Z"
    },
    {
      "id": "spamhaus_drop_v4",
      "status": "ok",
      "entries": 1769,
      "url": "https://www.spamhaus.org/drop/drop_v4.json",
      "fetched_at": "2026-12-23T08:32:02.355Z"
    },
    {
      "id": "et_compromised",
      "status": "ok",
      "entries": 1845,
      "url": "https://rules.emergingthreats.net/blockrules/compromised-ips.txt",
      "fetched_at": "2026-12-23T08:32:02.357Z"
    },
    {
      "id": "cins",
      "status": "ok",
      "entries": 15000,
      "url": "https://cinsscore.com/list/ci-badguys.txt",
      "fetched_at": "2026-12-23T08:32:02.357Z"
    },
    {
      "id": "blocklistde",
      "status": "ok",
      "entries": 29589,
      "url": "https://lists.blocklist.de/lists/all.txt",
      "fetched_at": "2026-12-23T08:32:02.358Z"
    },
    {
      "id": "tor_exit",
      "status": "ok",
      "entries": 2311,
      "url": "https://www.dan.me.uk/torlist/?exit",
      "fetched_at": "2026-12-23T08:32:02.181Z"
    },
    {
      "id": "threatfox",
      "status": "unavailable",
      "entries": null,
      "url": "https://threatfox.abuse.ch/export/",
      "error": "not keyless: abuse.ch file exports require an Auth-Key since 21 Oct 2026 (legacy /export/json/recent/ returned HTTP 410; API returned HTTP 401 without a key; p…"
    }
  ],
  "method": "Type: ipv4. Lookup: exact address match in the IP blocklists and CIDR-range containment in Spamhaus DROP; the Tor exit list is a separate membership test reported as a fact and not counted as a malicious listing. Bulk feeds are fetched on demand with User-Agent \"Truvian intelligence (+https://truvian.xyz)\" and cached in memory (30-60 min; Tor exit list 40 min because the source allows one fetch per 30 min); a feed that fails is listed as unavailable and never as not listed. Malicious-activity feeds read: 5; Tor exit list: read; unavailable sources: 1.",
  "read_at": "2026-12-23T08:32:04.165Z"
}
```

### Example 3: `162.243.103.246` (an IP on the live Feodo Tracker list at run time)

Picked at run time as the first IP in the Feodo Tracker JSON. Note `status: "offline"` and the old dates: the entry is historical C2 attribution (see the Feodo Tracker note under Known limitations). `feeds` trimmed.

Request:

```
GET /intel/threat/indicator?indicator=162.243.103.246
```

Response (malicious = `true`; handler time under 1 ms, feeds already in the in-process cache):

```json
{
  "answer": "162.243.103.246 is reported as malicious in 1 of the 5 malicious-activity feeds checked: Feodo Tracker's botnet C2 IP blocklist (https://feodotracker.abuse.ch/downloads/ipblocklist.json) lists it as an Emotet command-and-control server (port 8080, status offline, first seen 2022-06-04 21:24:53 UTC, last online 2026-03-07, AS14061 DIGITALOCEAN-ASN, US). It is not a Tor exit node. The other 4 feeds checked did not list it: Spamhaus DROP IPv4, Emerging Threats compromised IPs, CINS Army ci-badguys and blocklist.de all. Not checked: ThreatFox (abuse.ch): abuse.ch file exports require an Auth-Key since 21 Oct 2026. Not being listed in a feed is not evidence that an address is safe.",
  "brief": "Malicious: Feodo lists it as Emotet C2 (offline)",
  "indicator": "162.243.103.246",
  "input": "162.243.103.246",
  "type": "ipv4",
  "malicious": true,
  "tor_exit": false,
  "feeds_checked": 5,
  "feeds_unavailable": 1,
  "listings": [
    {
      "feed": "feodo",
      "name": "Feodo Tracker botnet C2 IP blocklist",
      "url": "https://feodotracker.abuse.ch/downloads/ipblocklist.json",
      "kind": "botnet_c2_ip",
      "summary": "Feodo Tracker's botnet C2 IP blocklist (https://feodotracker.abuse.ch/downloads/ipblocklist.json) lists it as an Emotet command-and-control server (port 8080, status offline, first seen 2022-06-04 21:24:53 UTC, last online 2026-03-07, AS14061 DIGITALOCEAN-ASN, US)",
      "details": {
        "entries": [
          {
            "port": 8080,
            "status": "offline",
            "hostname": null,
            "as_number": 14061,
            "as_name": "DIGITALOCEAN-ASN",
            "country": "US",
            "first_seen": "2022-06-04 21:24:53",
            "last_online": "2026-03-07",
            "malware": "Emotet"
          }
        ]
      }
    }
  ],
  "sources": [
    {
      "name": "Feodo Tracker botnet C2 IP blocklist",
      "status": "listed",
      "value": "listed: Emotet C2, port 8080, status offline, first seen 2022-06-04 21:24:53 UTC, last online 2026-03-07, AS14061 DIGITALOCEAN-ASN, US",
      "url": "https://feodotracker.abuse.ch/downloads/ipblocklist.json"
    },
    {
      "name": "Spamhaus DROP IPv4",
      "status": "not_listed",
      "value": "not listed (1769 netblocks)",
      "url": "https://www.spamhaus.org/drop/drop_v4.json"
    },
    {
      "name": "Emerging Threats compromised IPs",
      "status": "not_listed",
      "value": "not listed (1845 IPs)",
      "url": "https://rules.emergingthreats.net/blockrules/compromised-ips.txt"
    },
    {
      "name": "CINS Army ci-badguys",
      "status": "not_listed",
      "value": "not listed (15000 IPs)",
      "url": "https://cinsscore.com/list/ci-badguys.txt"
    },
    {
      "name": "blocklist.de all",
      "status": "not_listed",
      "value": "not listed (29589 IPs)",
      "url": "https://lists.blocklist.de/lists/all.txt"
    },
    {
      "name": "Tor exit list (dan.me.uk mirror)",
      "status": "not_listed",
      "value": "not a Tor exit node (2311 listed)",
      "url": "https://www.dan.me.uk/torlist/?exit"
    },
    {
      "name": "ThreatFox (abuse.ch)",
      "status": "unavailable",
      "value": "unavailable: not keyless: abuse.ch file exports require an Auth-Key since 21 Oct 2026 (legacy /export/json/recent/ returned HTTP 410; API returned HTTP 401 without a key; probed 2026-12-23)",
      "url": "https://threatfox.abuse.ch/export/"
    }
  ],
  "feeds": [
    {
      "id": "feodo",
      "status": "ok",
      "entries": 5,
      "url": "https://feodotracker.abuse.ch/downloads/ipblocklist.json",
      "fetched_at": "2026-12-23T08:32:02.037Z"
    },
    {
      "id": "spamhaus_drop_v4",
      "status": "ok",
      "entries": 1769,
      "url": "https://www.spamhaus.org/drop/drop_v4.json",
      "fetched_at": "2026-12-23T08:32:02.355Z"
    },
    {
      "id": "et_compromised",
      "status": "ok",
      "entries": 1845,
      "url": "https://rules.emergingthreats.net/blockrules/compromised-ips.txt",
      "fetched_at": "2026-12-23T08:32:02.357Z"
    },
    {
      "id": "cins",
      "status": "ok",
      "entries": 15000,
      "url": "https://cinsscore.com/list/ci-badguys.txt",
      "fetched_at": "2026-12-23T08:32:02.357Z"
    },
    {
      "id": "blocklistde",
      "status": "ok",
      "entries": 29589,
      "url": "https://lists.blocklist.de/lists/all.txt",
      "fetched_at": "2026-12-23T08:32:02.358Z"
    },
    {
      "id": "tor_exit",
      "status": "ok",
      "entries": 2311,
      "url": "https://www.dan.me.uk/torlist/?exit",
      "fetched_at": "2026-12-23T08:32:02.181Z"
    },
    {
      "id": "threatfox",
      "status": "unavailable",
      "entries": null,
      "url": "https://threatfox.abuse.ch/export/",
      "error": "not keyless: abuse.ch file exports require an Auth-Key since 21 Oct 2026 (legacy /export/json/recent/ returned HTTP 410; API returned HTTP 401 without a key; p…"
    }
  ],
  "method": "Type: ipv4. Lookup: exact address match in the IP blocklists and CIDR-range containment in Spamhaus DROP; the Tor exit list is a separate membership test reported as a fact and not counted as a malicious listing. Bulk feeds are fetched on demand with User-Agent \"Truvian intelligence (+https://truvian.xyz)\" and cached in memory (30-60 min; Tor exit list 40 min because the source allows one fetch per 30 min); a feed that fails is listed as unavailable and never as not listed. Malicious-activity feeds read: 5; Tor exit list: read; unavailable sources: 1.",
  "read_at": "2026-12-23T08:32:04.165Z"
}
```

### Example 4: `100.42.29.161` (a Tor exit node from the live Tor exit list)

Picked at run time from the 2311 addresses in the Tor exit list: the first IPv4 exit that no malicious-activity feed lists. `tor_exit: true` is reported as a fact; `malicious: false` because no malicious-activity feed lists it. `feeds` trimmed.

Request:

```
GET /intel/threat/indicator?indicator=100.42.29.161
```

Response (malicious = `false`; handler time under 1 ms, feeds already in the in-process cache):

```json
{
  "answer": "100.42.29.161 is not reported as malicious in the 5 malicious-activity feeds checked (Feodo Tracker botnet C2 IP blocklist, Spamhaus DROP IPv4, Emerging Threats compromised IPs, CINS Army ci-badguys and blocklist.de all). It is also a Tor exit node (listed by the Tor exit list at https://www.dan.me.uk/torlist/?exit; Tor exit membership is anonymity infrastructure and is reported as a fact, not counted as a malicious listing). Not checked: ThreatFox (abuse.ch): abuse.ch file exports require an Auth-Key since 21 Oct 2026. Not being listed is not a statement that the address is safe.",
  "brief": "Tor exit; not reported in 5 malicious feeds",
  "indicator": "100.42.29.161",
  "input": "100.42.29.161",
  "type": "ipv4",
  "malicious": false,
  "tor_exit": true,
  "feeds_checked": 5,
  "feeds_unavailable": 1,
  "listings": [],
  "sources": [
    {
      "name": "Feodo Tracker botnet C2 IP blocklist",
      "status": "not_listed",
      "value": "not listed (5 C2 IPs)",
      "url": "https://feodotracker.abuse.ch/downloads/ipblocklist.json"
    },
    {
      "name": "Spamhaus DROP IPv4",
      "status": "not_listed",
      "value": "not listed (1769 netblocks)",
      "url": "https://www.spamhaus.org/drop/drop_v4.json"
    },
    {
      "name": "Emerging Threats compromised IPs",
      "status": "not_listed",
      "value": "not listed (1845 IPs)",
      "url": "https://rules.emergingthreats.net/blockrules/compromised-ips.txt"
    },
    {
      "name": "CINS Army ci-badguys",
      "status": "not_listed",
      "value": "not listed (15000 IPs)",
      "url": "https://cinsscore.com/list/ci-badguys.txt"
    },
    {
      "name": "blocklist.de all",
      "status": "not_listed",
      "value": "not listed (29589 IPs)",
      "url": "https://lists.blocklist.de/lists/all.txt"
    },
    {
      "name": "Tor exit list (dan.me.uk mirror)",
      "status": "listed",
      "value": "Tor exit node (of 2311 listed)",
      "url": "https://www.dan.me.uk/torlist/?exit"
    },
    {
      "name": "ThreatFox (abuse.ch)",
      "status": "unavailable",
      "value": "unavailable: not keyless: abuse.ch file exports require an Auth-Key since 21 Oct 2026 (legacy /export/json/recent/ returned HTTP 410; API returned HTTP 401 without a key; probed 2026-12-23)",
      "url": "https://threatfox.abuse.ch/export/"
    }
  ],
  "feeds": [
    {
      "id": "feodo",
      "status": "ok",
      "entries": 5,
      "url": "https://feodotracker.abuse.ch/downloads/ipblocklist.json",
      "fetched_at": "2026-12-23T08:32:02.037Z"
    },
    {
      "id": "spamhaus_drop_v4",
      "status": "ok",
      "entries": 1769,
      "url": "https://www.spamhaus.org/drop/drop_v4.json",
      "fetched_at": "2026-12-23T08:32:02.355Z"
    },
    {
      "id": "et_compromised",
      "status": "ok",
      "entries": 1845,
      "url": "https://rules.emergingthreats.net/blockrules/compromised-ips.txt",
      "fetched_at": "2026-12-23T08:32:02.357Z"
    },
    {
      "id": "cins",
      "status": "ok",
      "entries": 15000,
      "url": "https://cinsscore.com/list/ci-badguys.txt",
      "fetched_at": "2026-12-23T08:32:02.357Z"
    },
    {
      "id": "blocklistde",
      "status": "ok",
      "entries": 29589,
      "url": "https://lists.blocklist.de/lists/all.txt",
      "fetched_at": "2026-12-23T08:32:02.358Z"
    },
    {
      "id": "tor_exit",
      "status": "ok",
      "entries": 2311,
      "url": "https://www.dan.me.uk/torlist/?exit",
      "fetched_at": "2026-12-23T08:32:02.181Z"
    },
    {
      "id": "threatfox",
      "status": "unavailable",
      "entries": null,
      "url": "https://threatfox.abuse.ch/export/",
      "error": "not keyless: abuse.ch file exports require an Auth-Key since 21 Oct 2026 (legacy /export/json/recent/ returned HTTP 410; API returned HTTP 401 without a key; p…"
    }
  ],
  "method": "Type: ipv4. Lookup: exact address match in the IP blocklists and CIDR-range containment in Spamhaus DROP; the Tor exit list is a separate membership test reported as a fact and not counted as a malicious listing. Bulk feeds are fetched on demand with User-Agent \"Truvian intelligence (+https://truvian.xyz)\" and cached in memory (30-60 min; Tor exit list 40 min because the source allows one fetch per 30 min); a feed that fails is listed as unavailable and never as not listed. Malicious-activity feeds read: 5; Tor exit list: read; unavailable sources: 1.",
  "read_at": "2026-12-23T08:32:03.454Z"
}
```

### Example 4b: `185.220.101.4` (the IP in the intent's own example question)

Queried in the same process as Example 4. It is a Tor exit node (so `tor_exit: true`) and no malicious-activity feed lists it (`malicious: false`). The `answer` is the whole verdict; the other fields follow the same shape as Example 4.

```json
{
  "answer": "185.220.101.4 is not reported as malicious in the 5 malicious-activity feeds checked (Feodo Tracker botnet C2 IP blocklist, Spamhaus DROP IPv4, Emerging Threats compromised IPs, CINS Army ci-badguys and blocklist.de all). It is also a Tor exit node (listed by the Tor exit list at https://www.dan.me.uk/torlist/?exit; Tor exit membership is anonymity infrastructure and is reported as a fact, not counted as a malicious listing). Not checked: ThreatFox (abuse.ch): abuse.ch file exports require an Auth-Key since 21 Oct 2026. Not being listed is not a statement that the address is safe.",
  "brief": "Tor exit; not reported in 5 malicious feeds",
  "indicator": "185.220.101.4",
  "type": "ipv4",
  "malicious": false,
  "tor_exit": true,
  "feeds_checked": 5,
  "feeds_unavailable": 1
}
```

### Example 5: `malware.wicar.org` (the intent's public test domain, blocked by both protective resolvers)

The WICAR malware test host from the intent's public question keys. Quad9 answers NXDOMAIN while its unfiltered twin resolves the name, and Cloudflare 1.1.1.2 answers 0.0.0.0 while 1.1.1.1 resolves it; neither Phishing.Database list carries it (it is a malware test host, not phishing). `feeds` trimmed. Captured at 22:13 UTC on 2026-12-23 (handler time 1276 ms, cold cache: the first domain request of the process downloads both Phishing.Database lists).

```json
{
  "answer": "malware.wicar.org is reported as malicious in 2 of the 4 sources checked: Quad9 threat-blocking resolver (9.9.9.9): a protective resolver blocks this domain (dns.quad9.net answered NXDOMAIN for malware.wicar.org, while Quad9 unfiltered resolver (9.9.9.10) resolves it); Cloudflare 1.1.1.1 for Families malware-blocking resolver (1.1.1.2): a protective resolver blocks this domain (security.cloudflare-dns.com answered 0.0.0.0, its documented block answer, for malware.wicar.org, while Cloudflare unfiltered resolver (1.1.1.1) resolves it). The other 2 sources checked did not list it: Phishing.Database ACTIVE phishing domains and Phishing.Database ACTIVE phishing links. Not checked: URLhaus (abuse.ch) and ThreatFox (abuse.ch): abuse.ch file exports require an Auth-Key since 21 Oct 2026. A protective-DNS block or a list entry is that source's own membership test for the domain, made from its threat data; it is not an independent confirmation that the site is malicious today, nor a verdict on whoever owns the domain.",
  "brief": "Malicious: Quad9 and Cloudflare protective DNS block this domain",
  "indicator": "malware.wicar.org",
  "input": "malware.wicar.org",
  "type": "domain",
  "malicious": true,
  "tor_exit": null,
  "feeds_checked": 4,
  "feeds_unavailable": 2,
  "listings": [
    {
      "feed": "quad9",
      "name": "Quad9 threat-blocking resolver (9.9.9.9)",
      "url": "https://dns.quad9.net/dns-query",
      "kind": "protective_dns_block",
      "summary": "Quad9 threat-blocking resolver (9.9.9.9): a protective resolver blocks this domain (dns.quad9.net answered NXDOMAIN for malware.wicar.org, while Quad9 unfiltered resolver (9.9.9.10) resolves it)",
      "details": {
        "match": "dns_block",
        "host": "malware.wicar.org",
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
      "feed": "cloudflare_security",
      "name": "Cloudflare 1.1.1.1 for Families malware-blocking resolver (1.1.1.2)",
      "url": "https://security.cloudflare-dns.com/dns-query",
      "kind": "protective_dns_block",
      "summary": "Cloudflare 1.1.1.1 for Families malware-blocking resolver (1.1.1.2): a protective resolver blocks this domain (security.cloudflare-dns.com answered 0.0.0.0, its documented block answer, for malware.wicar.org, while Cloudflare unfiltered resolver (1.1.1.1) resolves it)",
      "details": {
        "match": "dns_block",
        "host": "malware.wicar.org",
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
  "sources": [
    {
      "name": "Quad9 threat-blocking resolver (9.9.9.9)",
      "status": "listed",
      "value": "blocked: dns.quad9.net answered NXDOMAIN while Quad9 unfiltered resolver (9.9.9.10) resolves it (NOERROR, 1 address)",
      "url": "https://dns.quad9.net/dns-query"
    },
    {
      "name": "Cloudflare 1.1.1.1 for Families malware-blocking resolver (1.1.1.2)",
      "status": "listed",
      "value": "blocked: security.cloudflare-dns.com answered 0.0.0.0, its documented block answer, while Cloudflare unfiltered resolver (1.1.1.1) resolves it (NOERROR, 1 address)",
      "url": "https://security.cloudflare-dns.com/dns-query"
    },
    {
      "name": "Phishing.Database ACTIVE phishing domains",
      "status": "not_listed",
      "value": "not listed (393298 domains, read from GitHub)",
      "url": "https://github.com/Phishing-Database/Phishing.Database/tree/master/phishing-domains-ACTIVE"
    },
    {
      "name": "Phishing.Database ACTIVE phishing links",
      "status": "not_listed",
      "value": "not listed (60569 URLs on 39296 hosts, read from GitHub)",
      "url": "https://github.com/Phishing-Database/Phishing.Database/tree/master/phishing-links-ACTIVE"
    },
    {
      "name": "URLhaus (abuse.ch)",
      "status": "unavailable",
      "value": "unavailable: not keyless: abuse.ch file exports require an Auth-Key since 21 Oct 2026 (legacy /downloads/csv_online/ returned HTTP 410; API returned HTTP 401 without a key; probed 2026-12-23)",
      "url": "https://urlhaus.abuse.ch/api/"
    },
    {
      "name": "ThreatFox (abuse.ch)",
      "status": "unavailable",
      "value": "unavailable: not keyless: abuse.ch file exports require an Auth-Key since 21 Oct 2026 (legacy /export/json/recent/ returned HTTP 410; API returned HTTP 401 without a key; probed 2026-12-23)",
      "url": "https://threatfox.abuse.ch/export/"
    }
  ],
  "feeds": [
    {
      "id": "quad9",
      "status": "ok",
      "entries": null,
      "url": "https://dns.quad9.net/dns-query",
      "fetched_at": "2026-12-23T22:13:06.724Z"
    },
    {
      "id": "cloudflare_security",
      "status": "ok",
      "entries": null,
      "url": "https://security.cloudflare-dns.com/dns-query",
      "fetched_at": "2026-12-23T22:13:06.724Z"
    },
    {
      "id": "pd_domains",
      "status": "ok",
      "entries": 393298,
      "url": "https://github.com/Phishing-Database/Phishing.Database/tree/master/phishing-domains-ACTIVE",
      "fetched_at": "2026-12-23T22:13:05.464Z"
    },
    {
      "id": "pd_links",
      "status": "ok",
      "entries": 60569,
      "url": "https://github.com/Phishing-Database/Phishing.Database/tree/master/phishing-links-ACTIVE",
      "fetched_at": "2026-12-23T22:13:05.464Z"
    },
    {
      "id": "urlhaus",
      "status": "unavailable",
      "entries": null,
      "url": "https://urlhaus.abuse.ch/api/",
      "fetched_at": null,
      "error": "not keyless: abuse.ch file exports require an Auth-Key since 21 Oct 2026 (legacy /downloads/csv_online/ returned HTTP 410; API returned HTTP 401 without a key; probed 2026-12-23)"
    },
    {
      "id": "threatfox",
      "status": "unavailable",
      "entries": null,
      "url": "https://threatfox.abuse.ch/export/",
      "fetched_at": null,
      "error": "not keyless: abuse.ch file exports require an Auth-Key since 21 Oct 2026 (legacy /export/json/recent/ returned HTTP 410; API returned HTTP 401 without a key; probed 2026-12-23)"
    }
  ],
  "method": "Type: domain. Lookup: protective DNS, an A query for the host over DNS over HTTPS (RFC 8484 wire format) to Quad9's threat-blocking resolver (dns.quad9.net, blocks with NXDOMAIN, asked over HTTP/2) and its unfiltered twin (dns10.quad9.net), and to Cloudflare's malware-blocking resolver (security.cloudflare-dns.com, blocks with 0.0.0.0) and its unfiltered twin (cloudflare-dns.com); a block counts only when the unfiltered twin resolves the name, so a domain that does not exist is not a block; answers cached 5 min; not queried for an IP-address host. Lists: the host and each parent domain against the Phishing.Database ACTIVE phishing-domains list; URLs listed on the host against its ACTIVE phishing-links list (Phishing.Database (github.com/Phishing-Database/Phishing.Database), MIT License; read from the repository on GitHub, or the project's phish.co.za server when GitHub fails; cached 60 min). On shared hosts (hosting suffixes such as vercel.app or github.io, IPFS gateways, user-file hosts) an entry for the shared host itself, or other tenants' URLs on it, is reported in the answer and not counted. A source that fails is listed as unavailable and never as not listed. Requests carry User-Agent \"Truvian intelligence (+https://truvian.xyz)\".",
  "read_at": "2026-12-23T22:13:06.724Z"
}
```

### Example 6: `00000000000000000000000000000000000000000.xyz` (a domain taken from the Phishing.Database ACTIVE domains list at run time)

Picked at run time as the first entry of the ACTIVE phishing-domains list that is a valid domain and not a shared host. The list carries it, but both resolver pairs answer NXDOMAIN, so protective DNS has nothing to block and is reported as not blocked; the answer says the name does not resolve. `feeds` trimmed. Captured at 22:13 UTC on 2026-12-23 (handler time 46 ms).

```json
{
  "answer": "00000000000000000000000000000000000000000.xyz is reported as malicious in 1 of the 4 sources checked: the Phishing.Database ACTIVE phishing domains list (https://github.com/Phishing-Database/Phishing.Database/tree/master/phishing-domains-ACTIVE) lists 00000000000000000000000000000000000000000.xyz as an active phishing domain. The other 3 sources checked did not list it: Quad9 threat-blocking resolver (9.9.9.9), Cloudflare 1.1.1.1 for Families malware-blocking resolver (1.1.1.2) and Phishing.Database ACTIVE phishing links. 00000000000000000000000000000000000000000.xyz does not resolve (NXDOMAIN at both unfiltered resolvers), so protective DNS has nothing to block; that is a fact about the name, not a threat finding. Not checked: URLhaus (abuse.ch) and ThreatFox (abuse.ch): abuse.ch file exports require an Auth-Key since 21 Oct 2026. A protective-DNS block or a list entry is that source's own membership test for the domain, made from its threat data; it is not an independent confirmation that the site is malicious today, nor a verdict on whoever owns the domain.",
  "brief": "Malicious: Phishing.Database lists it as an active phishing domain",
  "indicator": "00000000000000000000000000000000000000000.xyz",
  "input": "00000000000000000000000000000000000000000.xyz",
  "type": "domain",
  "malicious": true,
  "tor_exit": null,
  "feeds_checked": 4,
  "feeds_unavailable": 2,
  "listings": [
    {
      "feed": "pd_domains",
      "name": "Phishing.Database ACTIVE phishing domains",
      "url": "https://github.com/Phishing-Database/Phishing.Database/tree/master/phishing-domains-ACTIVE",
      "kind": "phishing_domain",
      "summary": "the Phishing.Database ACTIVE phishing domains list (https://github.com/Phishing-Database/Phishing.Database/tree/master/phishing-domains-ACTIVE) lists 00000000000000000000000000000000000000000.xyz as an active phishing domain",
      "details": {
        "match": "exact",
        "host": "00000000000000000000000000000000000000000.xyz",
        "listed": "00000000000000000000000000000000000000000.xyz"
      }
    }
  ],
  "sources": [
    {
      "name": "Quad9 threat-blocking resolver (9.9.9.9)",
      "status": "not_listed",
      "value": "not blocked: NXDOMAIN from both dns.quad9.net and dns10.quad9.net (the domain does not exist)",
      "url": "https://dns.quad9.net/dns-query"
    },
    {
      "name": "Cloudflare 1.1.1.1 for Families malware-blocking resolver (1.1.1.2)",
      "status": "not_listed",
      "value": "not blocked: NXDOMAIN from both security.cloudflare-dns.com and cloudflare-dns.com (the domain does not exist)",
      "url": "https://security.cloudflare-dns.com/dns-query"
    },
    {
      "name": "Phishing.Database ACTIVE phishing domains",
      "status": "listed",
      "value": "listed: 00000000000000000000000000000000000000000.xyz",
      "url": "https://github.com/Phishing-Database/Phishing.Database/tree/master/phishing-domains-ACTIVE"
    },
    {
      "name": "Phishing.Database ACTIVE phishing links",
      "status": "not_listed",
      "value": "not listed (60569 URLs on 39296 hosts, read from GitHub)",
      "url": "https://github.com/Phishing-Database/Phishing.Database/tree/master/phishing-links-ACTIVE"
    },
    {
      "name": "URLhaus (abuse.ch)",
      "status": "unavailable",
      "value": "unavailable: not keyless: abuse.ch file exports require an Auth-Key since 21 Oct 2026 (legacy /downloads/csv_online/ returned HTTP 410; API returned HTTP 401 without a key; probed 2026-12-23)",
      "url": "https://urlhaus.abuse.ch/api/"
    },
    {
      "name": "ThreatFox (abuse.ch)",
      "status": "unavailable",
      "value": "unavailable: not keyless: abuse.ch file exports require an Auth-Key since 21 Oct 2026 (legacy /export/json/recent/ returned HTTP 410; API returned HTTP 401 without a key; probed 2026-12-23)",
      "url": "https://threatfox.abuse.ch/export/"
    }
  ],
  "feeds": [
    {
      "id": "quad9",
      "status": "ok",
      "entries": null,
      "url": "https://dns.quad9.net/dns-query",
      "fetched_at": "2026-12-23T22:13:06.824Z"
    },
    {
      "id": "cloudflare_security",
      "status": "ok",
      "entries": null,
      "url": "https://security.cloudflare-dns.com/dns-query",
      "fetched_at": "2026-12-23T22:13:06.824Z"
    },
    {
      "id": "pd_domains",
      "status": "ok",
      "entries": 393298,
      "url": "https://github.com/Phishing-Database/Phishing.Database/tree/master/phishing-domains-ACTIVE",
      "fetched_at": "2026-12-23T22:13:05.464Z"
    },
    {
      "id": "pd_links",
      "status": "ok",
      "entries": 60569,
      "url": "https://github.com/Phishing-Database/Phishing.Database/tree/master/phishing-links-ACTIVE",
      "fetched_at": "2026-12-23T22:13:05.464Z"
    },
    {
      "id": "urlhaus",
      "status": "unavailable",
      "entries": null,
      "url": "https://urlhaus.abuse.ch/api/",
      "fetched_at": null,
      "error": "not keyless: abuse.ch file exports require an Auth-Key since 21 Oct 2026 (legacy /downloads/csv_online/ returned HTTP 410; API returned HTTP 401 without a key; probed 2026-12-23)"
    },
    {
      "id": "threatfox",
      "status": "unavailable",
      "entries": null,
      "url": "https://threatfox.abuse.ch/export/",
      "fetched_at": null,
      "error": "not keyless: abuse.ch file exports require an Auth-Key since 21 Oct 2026 (legacy /export/json/recent/ returned HTTP 410; API returned HTTP 401 without a key; probed 2026-12-23)"
    }
  ],
  "method": "Type: domain. Lookup: protective DNS, an A query for the host over DNS over HTTPS (RFC 8484 wire format) to Quad9's threat-blocking resolver (dns.quad9.net, blocks with NXDOMAIN, asked over HTTP/2) and its unfiltered twin (dns10.quad9.net), and to Cloudflare's malware-blocking resolver (security.cloudflare-dns.com, blocks with 0.0.0.0) and its unfiltered twin (cloudflare-dns.com); a block counts only when the unfiltered twin resolves the name, so a domain that does not exist is not a block; answers cached 5 min; not queried for an IP-address host. Lists: the host and each parent domain against the Phishing.Database ACTIVE phishing-domains list; URLs listed on the host against its ACTIVE phishing-links list (Phishing.Database (github.com/Phishing-Database/Phishing.Database), MIT License; read from the repository on GitHub, or the project's phish.co.za server when GitHub fails; cached 60 min). On shared hosts (hosting suffixes such as vercel.app or github.io, IPFS gateways, user-file hosts) an entry for the shared host itself, or other tenants' URLs on it, is reported in the answer and not counted. A source that fails is listed as unavailable and never as not listed. Requests carry User-Agent \"Truvian intelligence (+https://truvian.xyz)\".",
  "read_at": "2026-12-23T22:13:06.824Z"
}
```

### Example 6b: `http://00000000000000000update.emy.ba` (a URL taken from the Phishing.Database ACTIVE links list at run time)

Picked at run time as the first entry of the ACTIVE phishing-links list whose normalised form matches its own list key and whose host is not a shared host. The exact URL is on the links list and its host is on the domains list; both resolvers resolve it normally. `feeds` trimmed. Captured at 22:13 UTC on 2026-12-23 (handler time 55 ms).

```json
{
  "answer": "http://00000000000000000update.emy.ba/ is reported as malicious in 2 of the 4 sources checked: the Phishing.Database ACTIVE phishing domains list (https://github.com/Phishing-Database/Phishing.Database/tree/master/phishing-domains-ACTIVE) lists 00000000000000000update.emy.ba as an active phishing domain; the Phishing.Database ACTIVE phishing links list (https://github.com/Phishing-Database/Phishing.Database/tree/master/phishing-links-ACTIVE) lists this exact URL as an active phishing page. The other 2 sources checked did not list it: Quad9 threat-blocking resolver (9.9.9.9) and Cloudflare 1.1.1.1 for Families malware-blocking resolver (1.1.1.2). Not checked: URLhaus (abuse.ch) and ThreatFox (abuse.ch): abuse.ch file exports require an Auth-Key since 21 Oct 2026. A protective-DNS block or a list entry is that source's own membership test for the URL, made from its threat data; it is not an independent confirmation that the site is malicious today, nor a verdict on whoever owns the host.",
  "brief": "Malicious: flagged by 2 of 4 sources checked",
  "indicator": "http://00000000000000000update.emy.ba/",
  "input": "http://00000000000000000update.emy.ba",
  "type": "url",
  "malicious": true,
  "tor_exit": null,
  "feeds_checked": 4,
  "feeds_unavailable": 2,
  "listings": [
    {
      "feed": "pd_domains",
      "name": "Phishing.Database ACTIVE phishing domains",
      "url": "https://github.com/Phishing-Database/Phishing.Database/tree/master/phishing-domains-ACTIVE",
      "kind": "phishing_domain",
      "summary": "the Phishing.Database ACTIVE phishing domains list (https://github.com/Phishing-Database/Phishing.Database/tree/master/phishing-domains-ACTIVE) lists 00000000000000000update.emy.ba as an active phishing domain",
      "details": {
        "match": "exact",
        "host": "00000000000000000update.emy.ba",
        "listed": "00000000000000000update.emy.ba"
      }
    },
    {
      "feed": "pd_links",
      "name": "Phishing.Database ACTIVE phishing links",
      "url": "https://github.com/Phishing-Database/Phishing.Database/tree/master/phishing-links-ACTIVE",
      "kind": "phishing_url",
      "summary": "the Phishing.Database ACTIVE phishing links list (https://github.com/Phishing-Database/Phishing.Database/tree/master/phishing-links-ACTIVE) lists this exact URL as an active phishing page",
      "details": {
        "match": "exact_url",
        "host": "00000000000000000update.emy.ba",
        "listed_url": "http://00000000000000000update.emy.ba",
        "urls_on_host": 1
      }
    }
  ],
  "sources": [
    {
      "name": "Quad9 threat-blocking resolver (9.9.9.9)",
      "status": "not_listed",
      "value": "not blocked: resolves normally (NOERROR, 1 address)",
      "url": "https://dns.quad9.net/dns-query"
    },
    {
      "name": "Cloudflare 1.1.1.1 for Families malware-blocking resolver (1.1.1.2)",
      "status": "not_listed",
      "value": "not blocked: resolves normally (NOERROR, 1 address)",
      "url": "https://security.cloudflare-dns.com/dns-query"
    },
    {
      "name": "Phishing.Database ACTIVE phishing domains",
      "status": "listed",
      "value": "listed: 00000000000000000update.emy.ba",
      "url": "https://github.com/Phishing-Database/Phishing.Database/tree/master/phishing-domains-ACTIVE"
    },
    {
      "name": "Phishing.Database ACTIVE phishing links",
      "status": "listed",
      "value": "listed: this exact URL",
      "url": "https://github.com/Phishing-Database/Phishing.Database/tree/master/phishing-links-ACTIVE"
    },
    {
      "name": "URLhaus (abuse.ch)",
      "status": "unavailable",
      "value": "unavailable: not keyless: abuse.ch file exports require an Auth-Key since 21 Oct 2026 (legacy /downloads/csv_online/ returned HTTP 410; API returned HTTP 401 without a key; probed 2026-12-23)",
      "url": "https://urlhaus.abuse.ch/api/"
    },
    {
      "name": "ThreatFox (abuse.ch)",
      "status": "unavailable",
      "value": "unavailable: not keyless: abuse.ch file exports require an Auth-Key since 21 Oct 2026 (legacy /export/json/recent/ returned HTTP 410; API returned HTTP 401 without a key; probed 2026-12-23)",
      "url": "https://threatfox.abuse.ch/export/"
    }
  ],
  "feeds": [
    {
      "id": "quad9",
      "status": "ok",
      "entries": null,
      "url": "https://dns.quad9.net/dns-query",
      "fetched_at": "2026-12-23T22:13:06.878Z"
    },
    {
      "id": "cloudflare_security",
      "status": "ok",
      "entries": null,
      "url": "https://security.cloudflare-dns.com/dns-query",
      "fetched_at": "2026-12-23T22:13:06.878Z"
    },
    {
      "id": "pd_domains",
      "status": "ok",
      "entries": 393298,
      "url": "https://github.com/Phishing-Database/Phishing.Database/tree/master/phishing-domains-ACTIVE",
      "fetched_at": "2026-12-23T22:13:05.464Z"
    },
    {
      "id": "pd_links",
      "status": "ok",
      "entries": 60569,
      "url": "https://github.com/Phishing-Database/Phishing.Database/tree/master/phishing-links-ACTIVE",
      "fetched_at": "2026-12-23T22:13:05.464Z"
    },
    {
      "id": "urlhaus",
      "status": "unavailable",
      "entries": null,
      "url": "https://urlhaus.abuse.ch/api/",
      "fetched_at": null,
      "error": "not keyless: abuse.ch file exports require an Auth-Key since 21 Oct 2026 (legacy /downloads/csv_online/ returned HTTP 410; API returned HTTP 401 without a key; probed 2026-12-23)"
    },
    {
      "id": "threatfox",
      "status": "unavailable",
      "entries": null,
      "url": "https://threatfox.abuse.ch/export/",
      "fetched_at": null,
      "error": "not keyless: abuse.ch file exports require an Auth-Key since 21 Oct 2026 (legacy /export/json/recent/ returned HTTP 410; API returned HTTP 401 without a key; probed 2026-12-23)"
    }
  ],
  "method": "Type: url. Lookup: protective DNS, an A query for the host over DNS over HTTPS (RFC 8484 wire format) to Quad9's threat-blocking resolver (dns.quad9.net, blocks with NXDOMAIN, asked over HTTP/2) and its unfiltered twin (dns10.quad9.net), and to Cloudflare's malware-blocking resolver (security.cloudflare-dns.com, blocks with 0.0.0.0) and its unfiltered twin (cloudflare-dns.com); a block counts only when the unfiltered twin resolves the name, so a domain that does not exist is not a block; answers cached 5 min; not queried for an IP-address host. Lists: the host and each parent domain against the Phishing.Database ACTIVE phishing-domains list; the exact normalised URL (scheme ignored), then the host against its ACTIVE phishing-links list (Phishing.Database (github.com/Phishing-Database/Phishing.Database), MIT License; read from the repository on GitHub, or the project's phish.co.za server when GitHub fails; cached 60 min). On shared hosts (hosting suffixes such as vercel.app or github.io, IPFS gateways, user-file hosts) an entry for the shared host itself, or other tenants' URLs on it, is reported in the answer and not counted. A source that fails is listed as unavailable and never as not listed. Requests carry User-Agent \"Truvian intelligence (+https://truvian.xyz)\".",
  "read_at": "2026-12-23T22:13:06.878Z"
}
```

### Example 7: `CVE-2026-138442` (a CVE in CISA KEV at run time)

Picked at run time as the KEV entry with the latest `dateAdded` (ties broken by CVE id). `details` strings longer than 300 characters are cut with `…`; `feeds` trimmed.

Request:

```
GET /intel/threat/indicator?indicator=CVE-2026-138442
```

Response (malicious = `true`; handler time under 1 ms, feeds already in the in-process cache):

```json
{
  "answer": "CVE-2026-138442 is listed in CISA's Known Exploited Vulnerabilities catalog as exploited in the wild: the catalog (https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json; catalog version 2026.12.22, 1863 entries, released 2026-12-22T17:44:22.387Z) lists CVE-2026-138442: added 2026-12-22, ServiceNow ServiceNow AI Platform (\"ServiceNow AI Platform Unsafe Reflection Vulnerability\"); a KEV listing means CISA has evidence the vulnerability has been exploited in the wild, not that any particular organisation was affected.",
  "brief": "In CISA KEV: exploited in the wild (added 2026-12-22)",
  "indicator": "CVE-2026-138442",
  "input": "CVE-2026-138442",
  "type": "cve",
  "malicious": true,
  "tor_exit": null,
  "feeds_checked": 1,
  "feeds_unavailable": 0,
  "listings": [
    {
      "feed": "cisa_kev",
      "name": "CISA Known Exploited Vulnerabilities catalog",
      "url": "https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json",
      "kind": "known_exploited_vulnerability",
      "summary": "the catalog (https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json; catalog version 2026.12.22, 1863 entries, released 2026-12-22T17:44:22.387Z) lists CVE-2026-138442: added 2026-12-22, ServiceNow ServiceNow AI Platform (\"ServiceNow AI Platform Unsafe Reflection Vulner…",
      "details": {
        "cveID": "CVE-2026-138442",
        "vendorProject": "ServiceNow",
        "product": "ServiceNow AI Platform",
        "vulnerabilityName": "ServiceNow AI Platform Unsafe Reflection Vulnerability",
        "dateAdded": "2026-12-22",
        "shortDescription": "ServiceNow AI Platform contains a use of externally-controlled input to select classes or code (“unsafe reflection”) vulnerability that allows an unauthenticated remote attacker to bypass script sandbox restrictions and execute arbitrary code on an affected instance.",
        "requiredAction": "Apply mitigations in accordance with vendor instructions, ensuring compliance with CISA’s BOD 26-04 Prioritizing Security Updates Based on Risk (see URL in Notes) guidance and CISA’s “Forensics Triage Requirements” (see URL in Notes). Follow applicable BOD 26-04 guidance for cloud services or disco…",
        "knownRansomwareCampaignUse": "Unknown",
        "notes": "https://support.servicenow.com/kb?id=kb_article_view&sysparm_article=KB3241765 ; BOD 26-04: https://www.cisa.gov/news-events/directives/bod-26-04-prioritizing-security-updates-based-risk ; Forensics Triage Requirements: https://www.cisa.gov/news-events/directives/bod-26-04-implementation-guidance-p…",
        "catalogVersion": "2026.12.22",
        "dateReleased": "2026-12-22T17:44:22.387Z"
      }
    }
  ],
  "sources": [
    {
      "name": "CISA Known Exploited Vulnerabilities catalog",
      "status": "listed",
      "value": "listed: added 2026-12-22, ServiceNow ServiceNow AI Platform",
      "url": "https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json"
    }
  ],
  "feeds": [
    {
      "id": "cisa_kev",
      "status": "ok",
      "entries": 1863,
      "url": "https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json",
      "fetched_at": "2026-12-23T08:32:03.764Z"
    }
  ],
  "method": "Type: cve. Lookup: exact CVE id in the CISA Known Exploited Vulnerabilities catalog JSON (https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json), fetched on demand and cached 60 min with User-Agent \"Truvian intelligence (+https://truvian.xyz)\". For a CVE, malicious means listed in KEV as exploited in the wild.",
  "read_at": "2026-12-23T08:32:04.165Z"
}
```

### Example 8: `CVE-2024-0001` (a syntactically valid CVE id not in KEV)

`malicious: false` here means only "not listed in the KEV catalog that was read". `feeds` trimmed.

Request:

```
GET /intel/threat/indicator?indicator=CVE-2024-0001
```

Response (malicious = `false`; handler time under 1 ms, feeds already in the in-process cache):

```json
{
  "answer": "CVE-2024-0001 is not listed in CISA's Known Exploited Vulnerabilities catalog (catalog version 2026.12.22, 1863 entries, released 2026-12-22T17:44:22.387Z) that was checked: CISA does not list it as known to be exploited in the wild. Not being in KEV does not mean the vulnerability has not been exploited.",
  "brief": "Not in CISA KEV (catalog 2026.12.22)",
  "indicator": "CVE-2024-0001",
  "input": "CVE-2024-0001",
  "type": "cve",
  "malicious": false,
  "tor_exit": null,
  "feeds_checked": 1,
  "feeds_unavailable": 0,
  "listings": [],
  "sources": [
    {
      "name": "CISA Known Exploited Vulnerabilities catalog",
      "status": "not_listed",
      "value": "not listed (catalog version 2026.12.22, 1863 entries, released 2026-12-22T17:44:22.387Z)",
      "url": "https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json"
    }
  ],
  "feeds": [
    {
      "id": "cisa_kev",
      "status": "ok",
      "entries": 1863,
      "url": "https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json",
      "fetched_at": "2026-12-23T08:32:03.764Z"
    }
  ],
  "method": "Type: cve. Lookup: exact CVE id in the CISA Known Exploited Vulnerabilities catalog JSON (https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json), fetched on demand and cached 60 min with User-Agent \"Truvian intelligence (+https://truvian.xyz)\". For a CVE, malicious means listed in KEV as exploited in the wild.",
  "read_at": "2026-12-23T08:32:04.165Z"
}
```

### Example 9: `QakBot` (a malware family name carried by the feeds)

Matched case-insensitively with Feodo Tracker's documented aliases; IOCs attributed to the name in Feodo Tracker (its `malware` labels) and SSLBL (its listing reasons) are reported. `details.sample` is the first 5 of 292 SSLBL entries; `feeds` trimmed.

Request:

```
GET /intel/threat/indicator?indicator=QakBot
```

Response (malicious = `true`; handler time 1 ms, feeds already in the in-process cache):

```json
{
  "answer": "The feeds checked carry IOCs attributed to \"QakBot\": Feodo Tracker's botnet C2 IP blocklist (https://feodotracker.abuse.ch/downloads/ipblocklist.json) carries 4 botnet C2 IP addresses attributed to QakBot: 27.133.154.218, 34.204.119.63, 50.16.16.211, 178.62.3.223 (first seen 2025-12-30 13:56:31 to 2026-03-04 14:28:39 UTC); SSLBL's certificate blacklist (https://sslbl.abuse.ch/blacklist/sslblacklist.csv) carries 292 certificate SHA1 fingerprints with listing reason \"Quakbot C&C\": 6cfebb47098abd1b3e1ecdcc14e294a3368488fa, e0d903bbddc642e5f7820b22d86eae9e15a7b2f8, a079a1694467fe94e6eee95b0ead9b652b69f774 and 289 more. Not checked: ThreatFox (abuse.ch): abuse.ch file exports require an Auth-Key since 21 Oct 2026. For an actor or malware family name, malicious: true means feeds attribute malicious infrastructure to this name; it is not a claim about any particular campaign, victim or current activity.",
  "brief": "Feeds carry IOCs attributed to this name (2 feeds)",
  "indicator": "QakBot",
  "input": "QakBot",
  "type": "actor",
  "malicious": true,
  "tor_exit": null,
  "feeds_checked": 2,
  "feeds_unavailable": 1,
  "listings": [
    {
      "feed": "feodo",
      "name": "Feodo Tracker botnet C2 IP blocklist",
      "url": "https://feodotracker.abuse.ch/downloads/ipblocklist.json",
      "kind": "attributed_iocs",
      "summary": "Feodo Tracker's botnet C2 IP blocklist (https://feodotracker.abuse.ch/downloads/ipblocklist.json) carries 4 botnet C2 IP addresses attributed to QakBot: 27.133.154.218, 34.204.119.63, 50.16.16.211, 178.62.3.223 (first seen 2025-12-30 13:56:31 to 2026-03-04 14:28:39 UTC)",
      "details": {
        "malware": [
          {
            "name": "QakBot",
            "entries": 4,
            "ips": [
              "27.133.154.218",
              "34.204.119.63",
              "50.16.16.211",
              "178.62.3.223"
            ],
            "first_seen": "2025-12-30 13:56:31",
            "last_online": "2026-03-12"
          }
        ]
      }
    },
    {
      "feed": "sslbl_cert",
      "name": "SSLBL certificate SHA1 blacklist",
      "url": "https://sslbl.abuse.ch/blacklist/sslblacklist.csv",
      "kind": "attributed_iocs",
      "summary": "SSLBL's certificate blacklist (https://sslbl.abuse.ch/blacklist/sslblacklist.csv) carries 292 certificate SHA1 fingerprints with listing reason \"Quakbot C&C\": 6cfebb47098abd1b3e1ecdcc14e294a3368488fa, e0d903bbddc642e5f7820b22d86eae9e15a7b2f8, a079a1694467fe94e6eee95b0ead9b652b69f774 and 289 more",
      "details": {
        "reasons": [
          "Quakbot C&C"
        ],
        "count": 292,
        "sample": [
          {
            "sha1": "6cfebb47098abd1b3e1ecdcc14e294a3368488fa",
            "listed_at": "2018-07-16 13:30:28",
            "reason": "Quakbot C&C"
          },
          {
            "sha1": "e0d903bbddc642e5f7820b22d86eae9e15a7b2f8",
            "listed_at": "2018-07-16 13:30:00",
            "reason": "Quakbot C&C"
          },
          {
            "sha1": "a079a1694467fe94e6eee95b0ead9b652b69f774",
            "listed_at": "2018-07-16 13:22:35",
            "reason": "Quakbot C&C"
          },
          {
            "sha1": "260035eb9720d879951be4105915df6329c9c0e3",
            "listed_at": "2018-07-16 13:18:50",
            "reason": "Quakbot C&C"
          },
          {
            "sha1": "4a0557913a4b6e5a8e69745b41149e5b16f8964f",
            "listed_at": "2018-07-16 13:17:43",
            "reason": "Quakbot C&C"
          }
        ]
      }
    }
  ],
  "sources": [
    {
      "name": "Feodo Tracker botnet C2 IP blocklist",
      "status": "listed",
      "value": "attributed IOCs: 4 C2 IP addresses labelled QakBot",
      "url": "https://feodotracker.abuse.ch/downloads/ipblocklist.json"
    },
    {
      "name": "SSLBL certificate SHA1 blacklist",
      "status": "listed",
      "value": "attributed IOCs: 292 certificate SHA1 fingerprints (Quakbot C&C)",
      "url": "https://sslbl.abuse.ch/blacklist/sslblacklist.csv"
    },
    {
      "name": "ThreatFox (abuse.ch)",
      "status": "unavailable",
      "value": "unavailable: not keyless: abuse.ch file exports require an Auth-Key since 21 Oct 2026 (legacy /export/json/recent/ returned HTTP 410; API returned HTTP 401 without a key; probed 2026-12-23)",
      "url": "https://threatfox.abuse.ch/export/"
    }
  ],
  "feeds": [
    {
      "id": "feodo",
      "status": "ok",
      "entries": 5,
      "url": "https://feodotracker.abuse.ch/downloads/ipblocklist.json",
      "fetched_at": "2026-12-23T08:32:02.037Z"
    },
    {
      "id": "sslbl_cert",
      "status": "ok",
      "entries": 11413,
      "url": "https://sslbl.abuse.ch/blacklist/sslblacklist.csv",
      "fetched_at": "2026-12-23T08:32:03.965Z"
    },
    {
      "id": "threatfox",
      "status": "unavailable",
      "entries": null,
      "url": "https://threatfox.abuse.ch/export/",
      "error": "not keyless: abuse.ch file exports require an Auth-Key since 21 Oct 2026 (legacy /export/json/recent/ returned HTTP 410; API returned HTTP 401 without a key; p…"
    }
  ],
  "method": "Type: actor. Lookup: malware family name matched case- and punctuation-insensitively (with Feodo Tracker's documented aliases: Emotet/Heodo, QakBot/QuakBot/Qbot, BazarLoader/BazarBackdoor) against Feodo Tracker's malware labels and SSLBL's listing reasons; feeds fetched on demand and cached 30 min with User-Agent \"Truvian intelligence (+https://truvian.xyz)\". For an actor name, malicious is true when the feeds carry IOCs attributed to it. ThreatFox, which carries malware-family attributions, requires an Auth-Key and was not checked.",
  "read_at": "2026-12-23T08:32:04.166Z"
}
```

### Example 10: `50651a66977ae38a8f2c99440d2d80d11f691eb4` (a SHA1 fingerprint on the live SSLBL certificate list)

Picked at run time as the first SHA1 in SSLBL's certificate blacklist. It is a TLS certificate fingerprint, not a file hash. `feeds` trimmed.

Request:

```
GET /intel/threat/indicator?indicator=50651a66977ae38a8f2c99440d2d80d11f691eb4
```

Response (malicious = `true`; handler time under 1 ms, feeds already in the in-process cache):

```json
{
  "answer": "SHA1 50651a66977ae38a8f2c99440d2d80d11f691eb4 is reported as malicious in the 1 feed checked: abuse.ch's SSLBL certificate blacklist (https://sslbl.abuse.ch/blacklist/sslblacklist.csv) lists this SHA1 fingerprint, added 2026-12-02 10:33:06 UTC, listing reason \"PureRAT C&C\"; SSLBL lists SHA1 fingerprints of TLS certificates seen on botnet command-and-control servers, so a hit identifies a certificate fingerprint, not a file hash. Not checked: MalwareBazaar (abuse.ch): abuse.ch file exports require an Auth-Key since 21 Oct 2026.",
  "brief": "Malicious: SSLBL certificate SHA1 (PureRAT C&C)",
  "indicator": "50651a66977ae38a8f2c99440d2d80d11f691eb4",
  "input": "50651a66977ae38a8f2c99440d2d80d11f691eb4",
  "type": "sha1",
  "malicious": true,
  "tor_exit": null,
  "feeds_checked": 1,
  "feeds_unavailable": 1,
  "listings": [
    {
      "feed": "sslbl_cert",
      "name": "SSLBL certificate SHA1 blacklist",
      "url": "https://sslbl.abuse.ch/blacklist/sslblacklist.csv",
      "kind": "certificate_sha1",
      "summary": "abuse.ch's SSLBL certificate blacklist (https://sslbl.abuse.ch/blacklist/sslblacklist.csv) lists this SHA1 fingerprint, added 2026-12-02 10:33:06 UTC, listing reason \"PureRAT C&C\"; SSLBL lists SHA1 fingerprints of TLS certificates seen on botnet command-and-control servers, so a hit identifies a ce…",
      "details": {
        "sha1": "50651a66977ae38a8f2c99440d2d80d11f691eb4",
        "listed_at": "2026-12-02 10:33:06",
        "reason": "PureRAT C&C"
      }
    }
  ],
  "sources": [
    {
      "name": "SSLBL certificate SHA1 blacklist",
      "status": "listed",
      "value": "listed: added 2026-12-02 10:33:06 UTC, reason PureRAT C&C",
      "url": "https://sslbl.abuse.ch/blacklist/sslblacklist.csv"
    },
    {
      "name": "MalwareBazaar (abuse.ch)",
      "status": "unavailable",
      "value": "unavailable: not keyless: abuse.ch file exports require an Auth-Key since 21 Oct 2026 (legacy /export/txt/sha256/recent/ returned HTTP 410; API returned HTTP 401 without a key; probed 2026-12-23)",
      "url": "https://bazaar.abuse.ch/export/"
    }
  ],
  "feeds": [
    {
      "id": "sslbl_cert",
      "status": "ok",
      "entries": 11413,
      "url": "https://sslbl.abuse.ch/blacklist/sslblacklist.csv",
      "fetched_at": "2026-12-23T08:32:03.965Z"
    },
    {
      "id": "malwarebazaar",
      "status": "unavailable",
      "entries": null,
      "url": "https://bazaar.abuse.ch/export/",
      "error": "not keyless: abuse.ch file exports require an Auth-Key since 21 Oct 2026 (legacy /export/txt/sha256/recent/ returned HTTP 410; API returned HTTP 401 without a …"
    }
  ],
  "method": "Type: sha1. Lookup: exact SHA1 match in the abuse.ch SSLBL certificate blacklist (https://sslbl.abuse.ch/blacklist/sslblacklist.csv), fetched on demand and cached 30 min with User-Agent \"Truvian intelligence (+https://truvian.xyz)\"; a feed that fails is listed as unavailable and never as not listed.",
  "read_at": "2026-12-23T08:32:04.166Z"
}
```

### Example 11: `example.com` (a domain not listed or blocked anywhere)

All four domain sources read and none lists or blocks it; URLhaus and ThreatFox are named as not checked. `feeds` trimmed. Captured at 22:13 UTC on 2026-12-23 (handler time 53 ms).

```json
{
  "answer": "example.com is not reported as malicious in the 4 sources checked (Quad9 threat-blocking resolver (9.9.9.9), Cloudflare 1.1.1.1 for Families malware-blocking resolver (1.1.1.2), Phishing.Database ACTIVE phishing domains and Phishing.Database ACTIVE phishing links). Not checked: URLhaus (abuse.ch) and ThreatFox (abuse.ch): abuse.ch file exports require an Auth-Key since 21 Oct 2026. Not being listed is not a statement that the domain is safe.",
  "brief": "Not reported in 4 sources checked",
  "indicator": "example.com",
  "input": "example.com",
  "type": "domain",
  "malicious": false,
  "tor_exit": null,
  "feeds_checked": 4,
  "feeds_unavailable": 2,
  "listings": [],
  "sources": [
    {
      "name": "Quad9 threat-blocking resolver (9.9.9.9)",
      "status": "not_listed",
      "value": "not blocked: resolves normally (NOERROR, 2 addresses)",
      "url": "https://dns.quad9.net/dns-query"
    },
    {
      "name": "Cloudflare 1.1.1.1 for Families malware-blocking resolver (1.1.1.2)",
      "status": "not_listed",
      "value": "not blocked: resolves normally (NOERROR, 2 addresses)",
      "url": "https://security.cloudflare-dns.com/dns-query"
    },
    {
      "name": "Phishing.Database ACTIVE phishing domains",
      "status": "not_listed",
      "value": "not listed (393298 domains, read from GitHub)",
      "url": "https://github.com/Phishing-Database/Phishing.Database/tree/master/phishing-domains-ACTIVE"
    },
    {
      "name": "Phishing.Database ACTIVE phishing links",
      "status": "not_listed",
      "value": "not listed (60569 URLs on 39296 hosts, read from GitHub)",
      "url": "https://github.com/Phishing-Database/Phishing.Database/tree/master/phishing-links-ACTIVE"
    },
    {
      "name": "URLhaus (abuse.ch)",
      "status": "unavailable",
      "value": "unavailable: not keyless: abuse.ch file exports require an Auth-Key since 21 Oct 2026 (legacy /downloads/csv_online/ returned HTTP 410; API returned HTTP 401 without a key; probed 2026-12-23)",
      "url": "https://urlhaus.abuse.ch/api/"
    },
    {
      "name": "ThreatFox (abuse.ch)",
      "status": "unavailable",
      "value": "unavailable: not keyless: abuse.ch file exports require an Auth-Key since 21 Oct 2026 (legacy /export/json/recent/ returned HTTP 410; API returned HTTP 401 without a key; probed 2026-12-23)",
      "url": "https://threatfox.abuse.ch/export/"
    }
  ],
  "feeds": [
    {
      "id": "quad9",
      "status": "ok",
      "entries": null,
      "url": "https://dns.quad9.net/dns-query",
      "fetched_at": "2026-12-23T22:13:06.777Z"
    },
    {
      "id": "cloudflare_security",
      "status": "ok",
      "entries": null,
      "url": "https://security.cloudflare-dns.com/dns-query",
      "fetched_at": "2026-12-23T22:13:06.777Z"
    },
    {
      "id": "pd_domains",
      "status": "ok",
      "entries": 393298,
      "url": "https://github.com/Phishing-Database/Phishing.Database/tree/master/phishing-domains-ACTIVE",
      "fetched_at": "2026-12-23T22:13:05.464Z"
    },
    {
      "id": "pd_links",
      "status": "ok",
      "entries": 60569,
      "url": "https://github.com/Phishing-Database/Phishing.Database/tree/master/phishing-links-ACTIVE",
      "fetched_at": "2026-12-23T22:13:05.464Z"
    },
    {
      "id": "urlhaus",
      "status": "unavailable",
      "entries": null,
      "url": "https://urlhaus.abuse.ch/api/",
      "fetched_at": null,
      "error": "not keyless: abuse.ch file exports require an Auth-Key since 21 Oct 2026 (legacy /downloads/csv_online/ returned HTTP 410; API returned HTTP 401 without a key; probed 2026-12-23)"
    },
    {
      "id": "threatfox",
      "status": "unavailable",
      "entries": null,
      "url": "https://threatfox.abuse.ch/export/",
      "fetched_at": null,
      "error": "not keyless: abuse.ch file exports require an Auth-Key since 21 Oct 2026 (legacy /export/json/recent/ returned HTTP 410; API returned HTTP 401 without a key; probed 2026-12-23)"
    }
  ],
  "method": "Type: domain. Lookup: protective DNS, an A query for the host over DNS over HTTPS (RFC 8484 wire format) to Quad9's threat-blocking resolver (dns.quad9.net, blocks with NXDOMAIN, asked over HTTP/2) and its unfiltered twin (dns10.quad9.net), and to Cloudflare's malware-blocking resolver (security.cloudflare-dns.com, blocks with 0.0.0.0) and its unfiltered twin (cloudflare-dns.com); a block counts only when the unfiltered twin resolves the name, so a domain that does not exist is not a block; answers cached 5 min; not queried for an IP-address host. Lists: the host and each parent domain against the Phishing.Database ACTIVE phishing-domains list; URLs listed on the host against its ACTIVE phishing-links list (Phishing.Database (github.com/Phishing-Database/Phishing.Database), MIT License; read from the repository on GitHub, or the project's phish.co.za server when GitHub fails; cached 60 min). On shared hosts (hosting suffixes such as vercel.app or github.io, IPFS gateways, user-file hosts) an entry for the shared host itself, or other tenants' URLs on it, is reported in the answer and not counted. A source that fails is listed as unavailable and never as not listed. Requests carry User-Agent \"Truvian intelligence (+https://truvian.xyz)\".",
  "read_at": "2026-12-23T22:13:06.777Z"
}
```

### When a feed fails: `8.8.8.8` while the Tor list is rate-limited

Captured at 08:02:30 UTC in a separate process shortly after another process had fetched the Tor list (at about 08:00 UTC): `dan.me.uk` answered HTTP 403, the Tor list is reported as `unavailable` in `feeds` and `sources`, `tor_exit` is `null`, and the answer says Tor exit membership was not checked. The five malicious-activity feeds were still read, so the answer is a verdict, not an error. `feeds` trimmed.

Request:

```
GET /intel/threat/indicator?indicator=8.8.8.8
```

Response (malicious = `false`; handler time 1061 ms, including the first downloads of the five IPv4 feeds):

```json
{
  "answer": "8.8.8.8 is not reported as malicious in the 5 malicious-activity feeds checked (Feodo Tracker botnet C2 IP blocklist, Spamhaus DROP IPv4, Emerging Threats compromised IPs, CINS Army ci-badguys and blocklist.de all). The Tor exit list could not be read (HTTP 403 (the source allows one fetch every 30 minutes)), so Tor exit membership was not checked. Not checked: ThreatFox (abuse.ch): abuse.ch file exports require an Auth-Key since 21 Oct 2026. Not being listed is not a statement that the address is safe.",
  "brief": "Not reported in 5 malicious feeds; Tor list unavailable",
  "indicator": "8.8.8.8",
  "input": "8.8.8.8",
  "type": "ipv4",
  "malicious": false,
  "tor_exit": null,
  "feeds_checked": 5,
  "feeds_unavailable": 2,
  "listings": [],
  "sources": [
    {
      "name": "Feodo Tracker botnet C2 IP blocklist",
      "status": "not_listed",
      "value": "not listed (5 C2 IPs)",
      "url": "https://feodotracker.abuse.ch/downloads/ipblocklist.json"
    },
    {
      "name": "Spamhaus DROP IPv4",
      "status": "not_listed",
      "value": "not listed (1769 netblocks)",
      "url": "https://www.spamhaus.org/drop/drop_v4.json"
    },
    {
      "name": "Emerging Threats compromised IPs",
      "status": "not_listed",
      "value": "not listed (1845 IPs)",
      "url": "https://rules.emergingthreats.net/blockrules/compromised-ips.txt"
    },
    {
      "name": "CINS Army ci-badguys",
      "status": "not_listed",
      "value": "not listed (15000 IPs)",
      "url": "https://cinsscore.com/list/ci-badguys.txt"
    },
    {
      "name": "blocklist.de all",
      "status": "not_listed",
      "value": "not listed (29650 IPs)",
      "url": "https://lists.blocklist.de/lists/all.txt"
    },
    {
      "name": "Tor exit list (dan.me.uk mirror)",
      "status": "unavailable",
      "value": "unavailable: HTTP 403 (the source allows one fetch every 30 minutes)",
      "url": "https://www.dan.me.uk/torlist/?exit"
    },
    {
      "name": "ThreatFox (abuse.ch)",
      "status": "unavailable",
      "value": "unavailable: not keyless: abuse.ch file exports require an Auth-Key since 21 Oct 2026 (legacy /export/json/recent/ returned HTTP 410; API returned HTTP 401 without a key; probed 2026-12-23)",
      "url": "https://threatfox.abuse.ch/export/"
    }
  ],
  "feeds": [
    {
      "id": "feodo",
      "status": "ok",
      "entries": 5,
      "url": "https://feodotracker.abuse.ch/downloads/ipblocklist.json",
      "fetched_at": "2026-12-23T08:02:30.101Z"
    },
    {
      "id": "spamhaus_drop_v4",
      "status": "ok",
      "entries": 1769,
      "url": "https://www.spamhaus.org/drop/drop_v4.json",
      "fetched_at": "2026-12-23T08:02:31.078Z"
    },
    {
      "id": "et_compromised",
      "status": "ok",
      "entries": 1845,
      "url": "https://rules.emergingthreats.net/blockrules/compromised-ips.txt",
      "fetched_at": "2026-12-23T08:02:31.078Z"
    },
    {
      "id": "cins",
      "status": "ok",
      "entries": 15000,
      "url": "https://cinsscore.com/list/ci-badguys.txt",
      "fetched_at": "2026-12-23T08:02:31.079Z"
    },
    {
      "id": "blocklistde",
      "status": "ok",
      "entries": 29650,
      "url": "https://lists.blocklist.de/lists/all.txt",
      "fetched_at": "2026-12-23T08:02:31.079Z"
    },
    {
      "id": "tor_exit",
      "status": "unavailable",
      "entries": null,
      "url": "https://www.dan.me.uk/torlist/?exit",
      "error": "HTTP 403 (the source allows one fetch every 30 minutes)"
    },
    {
      "id": "threatfox",
      "status": "unavailable",
      "entries": null,
      "url": "https://threatfox.abuse.ch/export/",
      "error": "not keyless: abuse.ch file exports require an Auth-Key since 21 Oct 2026 (legacy /export/json/recent/ returned HTTP 410; API returned HTTP 401 without a key; p…"
    }
  ],
  "method": "Type: ipv4. Lookup: exact address match in the IP blocklists and CIDR-range containment in Spamhaus DROP; the Tor exit list is a separate membership test reported as a fact and not counted as a malicious listing. Bulk feeds are fetched on demand with User-Agent \"Truvian intelligence (+https://truvian.xyz)\" and cached in memory (30-60 min; Tor exit list 40 min because the source allows one fetch per 30 min); a feed that fails is listed as unavailable and never as not listed. Malicious-activity feeds read: 5; Tor exit list: unavailable; unavailable sources: 2.",
  "read_at": "2026-12-23T08:02:32.136Z"
}
```

## How answers are verified

- **Direct membership tests.** Each feed is parsed from its own published format (Feodo JSON, Spamhaus NDJSON with CIDR arithmetic on 32-bit/128-bit integers, plain-text IP lists, the Phishing.Database domain and URL lists, SSLBL CSV, CISA KEV JSON) and the indicator is looked up in the resulting index; for domains the protective resolvers' own DNS answers are compared with their unfiltered twins'. Nothing is inferred from WHOIS, ASN, hosting provider or shared infrastructure: an address is listed only if a feed itself lists it (or, for Spamhaus DROP, if it lies inside a netblock Spamhaus itself lists).
- **Every source reports its own result.** `sources[]` gives `listed` / `not_listed` / `unavailable` per feed with the entry details; `feeds[]` gives each feed's URL, entry count parsed, fetch time and HTTP `Last-Modified`. A reader can re-fetch the same URL and repeat the lookup by hand; for example `curl -s https://feodotracker.abuse.ch/downloads/ipblocklist.json | grep 50.16.16.211`, `dig @9.9.9.9 malware.wicar.org` against `dig @9.9.9.10 malware.wicar.org`, `curl -s https://urlhaus.abuse.ch/…` (needs a key), or the CISA KEV JSON search.
- **Failures are visible.** A feed that times out, is rate-limited or returns nothing appears as `unavailable` with its error and is excluded from the count; when nothing applicable could be read the call is a 502, not a `false`.
- **Offline tests** (`npx tsx src/scripts/test-threat-intel.ts`) exercise the parsers, type detection, every verdict path, the wording rules, failure handling and determinism on synthetic fixtures (documentation addresses and `example.*` names) and, for domains and URLs, on raw DoH responses Truvian captured on 2026-12-23 for its own test names (`src/scripts/fixtures/urlscan-dns.json`: malware.wicar.org, example.com and a name that does not exist); they hardcode no live feed entry. **Live tests** (`LIVE=1`) pick the Feodo IP, Tor exit, Phishing.Database domain and URL, KEV CVE, SSLBL SHA1 and malware family from the live lists at run time and check the verdicts; 8.8.8.8 and 1.1.1.1 are checked as not listed, the intent's public question keys are run, `malware.wicar.org` must come out malicious from protective DNS, and `example.com` must not. If `dan.me.uk` answers 403 (rate limit) the Tor live check prints a visible `SKIPPED` line rather than failing silently.

## Known limitations and unresolved issues

- **Coverage is uneven by type.** IPv4 has five malicious-activity feeds plus the Tor list; IPv6 has only Spamhaus DROP IPv6 (the other IP lists are IPv4-only); domains and URLs have two protective resolvers and two Phishing.Database lists (URLhaus and ThreatFox now require an Auth-Key); SHA1 has only SSLBL (certificate fingerprints, not file hashes); MD5 and SHA256 have no keyless feed and return 502. The answers state the count and the feeds not checked.
- **Not listed is not a verdict of good.** These are blocklists of specific observed things (C2 IPs, DROP netblocks, compromised hosts, attack sources, phishing URLs, C2 certificate fingerprints, KEV entries). A newly malicious host, a private or internal address, a domain not yet blocked by Quad9 or Cloudflare or listed by Phishing.Database, or a malware file hash will be `malicious: false` or 502. The wording says so; consumers should treat `false` as "no listing found in these feeds".
- **Feodo Tracker looks stale.** Its page states "Our Feodo Tracker datasets are currently empty", yet `ipblocklist.json` still served 5 entries on 2026-12-23 (1 Emotet, 4 QakBot; 1 `online`, 4 `offline`; `last_online` dates from 2026-02-18 to 2026-03-12), with HTTP `Last-Modified: Tue, 30 Jun 2026 04:53:05 GMT`. The response reports the file's own `last_modified` and each entry's `status` and `last_online`; treat a Feodo hit as historical C2 attribution unless the entry says `online`.
- **Tor list is a third-party mirror.** `check.torproject.org` and the other Tor Project hosts were unreachable from the build host (connection timeouts) on 2026-12-23, so the handler reads `dan.me.uk/torlist/?exit`. The list is cached 40 minutes and backed off 15 minutes after a failure because the source permits one fetch per 30 minutes; a fresh process started within 30 minutes of another fetch from the same IP will get HTTP 403 and report the Tor list as unavailable (`tor_exit: null`). This has not been tested from the production server; verify reachability of both `dan.me.uk` and, if it is reachable there, consider the Tor Project's own endpoints.
- **Domain matching is host-based.** A domain query is checked by the two protective resolvers and matched against the Phishing.Database domains list by the host and its parent domains, and against the links list by URLs on the host; listed subdomains of the queried domain are not counted. The domain is not tested against the IP feeds. A URL query adds the exact normalised URL (scheme ignored) on the links list; a malicious page at another path on a legitimate host is caught only if that exact URL is listed. A URL whose host is an IP gets no DNS check and is not checked against the IP feeds.
- **Two DNS opinions, per location.** Quad9 and Cloudflare decide what they block from their own threat data, and 1.1.1.2 blocks malware and phishing categories; a newly registered malicious domain may not be blocked yet. The resolvers are anycast, so answers can differ between the build host and the server and over time. Answers are cached 5 minutes.
- **The ACTIVE lists include names that no longer resolve.** Phishing.Database's ACTIVE lists are refreshed by the project's own tests, and an entry can be NXDOMAIN at both unfiltered resolvers by the time it is queried (Example 6). The listing still counts, and the answer says the name does not resolve.
- **Shared-host lists are partial.** `SHARED_HOSTING_SUFFIXES` (111 hosting platforms and public suffixes) and `EXTRA_SHARED_HOSTS` (IPFS gateways, user-file hosts) in `src/live/hostintel.ts` are embedded lists, not the full Public Suffix List. A shared host missing from them is treated as an ordinary host, so a whole-host entry for it would flag it. Add the host if a new platform shows up.
- **IPv4-mapped IPv6 addresses are treated as IPv6.** `::ffff:164.79.0.7` (canonical `::ffff:a44f:7`) is classified `ipv6` and checked only against Spamhaus DROP IPv6 and the Tor list, so it is not matched to the IPv4 netblock `164.79.0.0/16` that contains `164.79.0.7`. Pass the plain IPv4 address instead.
- **blocklist.de carries some IPv6 lines that are ignored.** On 2026-12-23 `all.txt` had 30,498 lines: 29,589 unique IPv4 addresses (the `entries` count reported) and 909 IPv6 addresses. `parseIpList` keeps IPv4 only and IPv6 queries do not consult blocklist.de, so an IPv6 address listed there returns `malicious: false` against Spamhaus DROP IPv6 alone.
- **Single-label names are read as actor names.** `localhost`, `intranet` or any other single word is not a domain (a domain needs a dot and an alphabetic TLD here), so it is checked as an actor/malware family name and returns `malicious: false` ("No IOCs attributed to …") rather than an IP lookup or a 400.
- **Actor matching is name matching.** Only Feodo's `malware` labels and SSLBL's listing reasons carry attributions here; ThreatFox is key-required and not read. A name that appears in neither returns `malicious: false` with the explanation. The documented aliases are a small fixed list (Emotet/Heodo, QakBot/QuakBot/Qbot, BazarLoader/BazarBackdoor, TrickBot, Dridex); other vendor-specific aliases (e.g. different naming for the same family) are not mapped.
- **CIDR queries test overlap, not containment.** A CIDR input returns `malicious: true` if any listed Spamhaus DROP netblock overlaps the queried block, which may be only part of it; `details.overlaps` shows which netblocks.
- **Cache and freshness.** A feed refreshed within its TTL (30–60 minutes) is not re-read per query, so a very recent addition to a list appears only after the TTL. `read_at` is the time of the answer, `fetched_at` the time of the underlying fetch. The cache is per process; a restart re-downloads.
- **Sizes.** The in-memory cap is 400,000 entries and 8 MiB per feed response. No current feed is near it (the largest is SSLBL at about 11,400 entries and 860 KB; CISA KEV at about 1,860 entries and 2 MB), but a feed that grows past the cap is reported unavailable rather than truncated.
- **URLhaus and ThreatFox would widen domain and URL coverage** (malware URLs as well as phishing); both need an abuse.ch Auth-Key and are not read. An Auth-Key export would also restore MD5/SHA256 and actor coverage.
- **Not done / open:** the handler is not mounted on the production server yet (`https://truth.truvian.xyz/intel/threat/indicator` answered HTTP 404 on 2026-12-23; `src/live/miner.ts`, which owns the route table, was outside this package), and reachability of the ten feed hosts from the production host has not been tested; no per-IP rate limiting beyond the miner's generic settings; no feed-health endpoint. `telegraph/served/` has no hash-named copy of the descriptor yet (the server's `/intel/yaml/` route serves copies from that directory).

## Licensing and terms notes on the sources

Checked on 2026-12-23. This is a summary of what the source pages say, not legal advice; confirm before commercial redistribution.

| Source | Terms as published |
|---|---|
| OpenPhish (`openphish.com/feed.txt`) | **Removed on 23 Dec 2026.** Its Terms of Use (`https://openphish.com/terms.html`) forbid using the Services "for any commercial purposes, including, but not limited to, security operations, threat intelligence, detection, enrichment, product development, automation, customer protection, or other business functions" without OpenPhish's prior written consent. This miner read the public feed for domains and URLs until that day; it was removed because its terms require consent for commercial use, and protective DNS and the Phishing.Database lists replaced it. |
| Quad9 | FAQ: "Is Quad9 free to use? Yes! Quad9 is completely free for everyone! ISPs, service providers, and other large organizations are encouraged to contact us with details about their infrastructure and DNS traffic volume before sending large-scale DNS traffic to Quad9." The FAQ documents 9.9.9.10 as "DNS resolution without security blocking". If volume grows, contact Quad9 as the FAQ asks. |
| Cloudflare 1.1.1.1 / 1.1.1.1 for Families | A free public resolver service; the 1.1.1.1 docs describe 1.1.1.2 as "Block malware" and state the 0.0.0.0 block answer. Use is under Cloudflare's general terms; no key or registration. |
| Phishing.Database | MIT License (Copyright 2018-2026 Mitchell Krog, Nissar Chababy and Phishing.Database Contributors), which permits commercial use with the copyright and permission notice kept. Attribution is given in every domain and URL response (`sources[].name` and `url`, and `method`). |
| Feodo Tracker, SSLBL (abuse.ch) | abuse.ch Terms of Use (effective 4 Nov 2025, updated 21 Oct 2026): the platforms are provided free of charge "subject to the fair use principles"; abuse.ch may restrict access where fair use is not respected; operated in collaboration with Spamhaus Technology as primary licensee. SSLBL's page asks that the certificate blacklist not be fetched more often than every 5 minutes (this miner caches 30 minutes). Feodo Tracker's page links "Terms Of Use: https://feodotracker.abuse.ch/blocklist/". |
| ThreatFox, URLhaus, MalwareBazaar (abuse.ch) | Same abuse.ch Terms of Use; exports now require a free Auth-Key from `https://auth.abuse.ch/`. Not used here (not keyless). |
| Spamhaus DROP | Spamhaus says DROP is provided free of charge to anyone; "We do ask, when used in a product, credit must be given to Spamhaus Project, and the date and © text should remain with the file and data." The JSON metadata line carries `copyright: "(c) 2026 The Spamhaus Project SLU"` and the terms URL; the response keeps it in `listings[].details.copyright` and names Spamhaus as the source. |
| Emerging Threats compromised IPs | Published by Proofpoint at `rules.emergingthreats.net/blockrules/` alongside the ET Open ruleset; the file itself carries no licence header and no licence page was found at the URL checked (404). Confirm Proofpoint's ET Open terms before redistribution. |
| CINS Army (`cinsscore.com`) | Published by Sentinel IPS (CINS) as a free community list; the page describes it as a way "to give back to the community". No explicit licence text was found on `cinsscore.com` (accessed 2026-12-23). |
| blocklist.de | Described as "a free and voluntary service"; the `all.txt` list carries no licence header; no explicit licence text found on the lists page (accessed 2026-12-23). |
| Tor exit list (`dan.me.uk`) | `dan.me.uk` states the list is updated every 30 minutes and permits at most one fetch per 30 minutes; no licence text was found on the list page (which itself answered 403 after a fetch during probing). The Tor Project publishes Tor network data under its own terms; this list is a third-party mirror. |
| CISA KEV | A publication of the U.S. Cybersecurity and Infrastructure Security Agency (U.S. government work; public domain in the United States). No registration or key. |
