/**
 * URL_SCAN_VERDICT: is a URL safe to visit, with no phishing or malware?
 *
 * The verdict comes from keyless public sources that are checked on demand:
 *
 *   protective DNS  Quad9's threat-blocking resolver (9.9.9.9, which answers
 *                   NXDOMAIN for a domain it blocks) compared with Quad9's
 *                   unfiltered resolver (9.9.9.10); Cloudflare's 1.1.1.1 for
 *                   Families malware-blocking resolver (1.1.1.2, which answers
 *                   0.0.0.0 for a blocked domain) compared with the unfiltered
 *                   1.1.1.1. A block is reported only when the protective
 *                   resolver's answer differs from its unfiltered twin, so a
 *                   domain that does not exist is never mistaken for a block.
 *                   Both are queried over DNS over HTTPS (RFC 8484 wire format).
 *   phishing lists  the Phishing.Database project's ACTIVE phishing-domains
 *                   list (host and parent-domain match) and ACTIVE
 *                   phishing-links list (exact URL match, then host match),
 *                   MIT-licensed, refreshed hourly by the project.
 *   address lists   the host's IPv4 addresses (the literal IP, or the
 *                   addresses the unfiltered resolvers return) against Feodo
 *                   Tracker's botnet C2 IP blocklist and Spamhaus DROP, the
 *                   same cached feeds as THREAT_INTELLIGENCE_INDICATOR.
 *
 * `safe` is false only on positive evidence from at least one source. With no
 * evidence it is true, worded as "no listed threat found in <sources
 * checked>", never as a verification. DNS and domain lists judge the host:
 * a malicious path on an otherwise legitimate host is caught only when the
 * exact URL is on the links list, and the answer says so.
 *
 * Not used: URLhaus (abuse.ch Auth-Key since 21 Oct 2026), OpenPhish (its
 * terms require written consent for commercial use of the public feed) and
 * Google Safe Browsing (API key; the Lookup API is for non-commercial use).
 * They are listed as not checked in every answer.
 *
 * A source that fails is reported as unavailable, never as "not flagged";
 * when no source at all could be read the call throws LiveUpstreamError (502).
 */
import { LiveInputError, LiveUpstreamError } from './common.js';
import { capBrief, joinAnd, plural, INTEL_UA, type FeedSnapshot } from './feeds.js';
import {
  LISTS, PD_TERMS, RESOLVERS, RESOLVER_IDS, dohQuery, domainListMatches, isDnsAnswer, isSharedHost, ipv4ToBig, ipv4ToBytes, judgeResolver,
  listSnapshot, normalizeDomain, normalizeUrl, sortIps, type DnsResult, type DomainListData, type LinkListData, type ResolverId,
} from './hostintel.js';
import {
  feedSnapshot, findDropRange, refang, threatFeedInfo, unavailableFeedInfo, type DropData, type FeodoData, type FeodoEntry,
} from './threat.js';

// The DNS and Phishing.Database pieces moved to hostintel.ts (shared with threat.ts); re-exported for existing importers.
export {
  LISTS, RESOLVERS, dohQuery, domainListMatches, encodeDnsQuery, isSharedHost, listSnapshot, parseDnsResponse, parseDomainList, parseLinkList,
  parseManifest, rcodeName, type DnsAnswer, type DnsResult, type DomainListData, type DomainMatch, type LinkListData, type ListId, type ResolverId,
} from './hostintel.js';

const MIN = 60_000;
const MAX_URL = 2048;

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------

/**
 * The intent's request pattern for `url` (GET /engine/v1/intents/URL_SCAN_VERDICT),
 * anchored, with its case-insensitive scheme group written out:
 * (?i:https?://)?(?:[^\s/?#@]+@)?[^\s/?#:@]+\.[^\s/?#:@.]+(?::\d+)?(?:[/?#]\S*)?
 */
export const URL_PATTERN = /^(?:[hH][tT][tT][pP][sS]?:\/\/)?(?:[^\s/?#@]+@)?[^\s/?#:@]+\.[^\s/?#:@.]+(?::\d+)?(?:[/?#]\S*)?$/;

export interface ScanTarget {
  /** The input as given, trimmed. */
  input: string;
  /** Normalised URL: lowercase scheme and host, default port and fragment dropped. */
  url: string;
  /** The same URL without its scheme, for matching listed URLs whatever their scheme. */
  key: string;
  host: string;
  host_type: 'domain' | 'ipv4';
  /** True when the URL carries a user-name part before "@" (the browser goes to the host after it). */
  userinfo: boolean;
  /** True when the input had no scheme and http:// was assumed. */
  scheme_assumed: boolean;
}

export function parseScanUrl(raw: unknown): ScanTarget {
  const given = String(raw ?? '').trim();
  if (!given) throw new LiveInputError('url is required: a web address such as https://example.com/');
  if (given.length > MAX_URL) throw new LiveInputError(`the url may be at most ${MAX_URL} characters`);
  if (/[\u0000-\u001f\u007f]/.test(given)) throw new LiveInputError('the url contains control characters');
  const shown = given.slice(0, 80);
  let s = refang(given).replace(/^["'<]+/, '').replace(/["'>]+$/, '').trim();
  if (!URL_PATTERN.test(s)) throw new LiveInputError(`"${shown}" is not a URL (expected a host name with a dot, such as https://example.com/path)`);
  const schemeAssumed = !/^https?:\/\//i.test(s);
  if (schemeAssumed) s = `http://${s}`;
  let u: URL;
  try { u = new URL(s); } catch { throw new LiveInputError(`"${shown}" is not a valid http or https URL`); }
  const norm = normalizeUrl(s);
  if (!norm) throw new LiveInputError(`"${shown}" is not a valid http or https URL`);
  const host = norm.host;
  let hostType: 'domain' | 'ipv4';
  if (ipv4ToBytes(host)) hostType = 'ipv4';
  else if (/^\d+(?:\.\d+)*$/.test(host)) throw new LiveInputError(`"${shown}" has an IP-like host that is not a valid IPv4 address`);
  else if (normalizeDomain(host) === host) hostType = 'domain';
  else throw new LiveInputError(`"${shown}" does not have a valid host name`);
  const userinfo = u.username !== '' || u.password !== '';
  // The normalised key without credentials, so "https://user@host/" matches listings of "https://host/".
  const url = norm.key;
  return { input: given, url, key: url.replace(/^https?:\/\//, ''), host, host_type: hostType, userinfo, scheme_assumed: schemeAssumed };
}

/**
 * Load the Phishing.Database lists (reloading any copy older than 45 min) and
 * the two address feeds, so a request does not wait for the 11 MB domain-list
 * download. miner.ts calls it at start and every 40 min, inside the lists'
 * 60-min TTL.
 */
export async function warmUrlScanFeeds(): Promise<void> {
  const maxAgeMs = 45 * MIN;
  await Promise.all([listSnapshot('pd_domains', { maxAgeMs }), listSnapshot('pd_links', { maxAgeMs }), feedSnapshot('feodo'), feedSnapshot('spamhaus_drop_v4')]);
}

// ---------------------------------------------------------------------------
// Answer shape
// ---------------------------------------------------------------------------

export type SourceStatus = 'flagged' | 'not_flagged' | 'inconclusive' | 'not_applicable' | 'unavailable' | 'not_checked';

export interface ScanSource { id: string; name: string; status: SourceStatus; value: string; url: string }

export interface ScanFlag {
  source: string;
  name: string;
  kind: 'protective_dns_block' | 'phishing_domain' | 'phishing_url' | 'phishing_host' | 'botnet_c2_ip' | 'drop_netblock';
  /** One sentence for the answer text. */
  summary: string;
  details: Record<string, unknown>;
}

export interface UrlScanAnswer {
  answer: string;
  brief: string;
  safe: boolean;
  url: string;
  input: string;
  host: string;
  sources_checked: number;
  sources_flagged: number;
  flags: ScanFlag[];
  observations: string[];
  /** What the answer cannot show (sources not used or unreadable, what a host check misses); kept out of the answer so the answer is the verdict. */
  limits: string[];
  dns: { resolves: boolean | null; addresses: string[]; cname: string[] };
  sources: ScanSource[];
  method: string;
  read_at: string;
}

export interface ScanObservations {
  dns: Partial<Record<ResolverId, DnsResult>>;
  /** pd_domains, pd_links, feodo, spamhaus_drop_v4 snapshots; a missing one counts as unavailable. */
  feeds: Record<string, FeedSnapshot | undefined>;
}

/** Sources that cover URLs but are not used, with the reason, listed in every answer. */
export function notCheckedSources(): ScanSource[] {
  const urlhaus = unavailableFeedInfo('urlhaus');
  return [
    { id: 'urlhaus', name: urlhaus.name, status: 'not_checked', value: `not checked: ${urlhaus.short}`, url: urlhaus.url },
    { id: 'openphish', name: 'OpenPhish public phishing feed', status: 'not_checked', value: "not used: OpenPhish's terms require written consent for commercial use of the public feed", url: 'https://openphish.com/terms.html' },
    { id: 'google_safe_browsing', name: 'Google Safe Browsing', status: 'not_checked', value: 'not checked: needs an API key, and the Safe Browsing Lookup API is for non-commercial use', url: 'https://developers.google.com/safe-browsing' },
  ];
}

function describeFeodo(e: FeodoEntry): string {
  const bits: string[] = [];
  if (e.port !== null) bits.push(`port ${e.port}`);
  if (e.status) bits.push(`status ${e.status}`);
  if (e.first_seen) bits.push(`first seen ${e.first_seen} UTC`);
  return bits.join(', ');
}

// ---------------------------------------------------------------------------
// The evaluation (pure: target + observations + read time -> answer)
// ---------------------------------------------------------------------------

export function evaluateUrlScan(t: ScanTarget, obs: ScanObservations, readAt: string): UrlScanAnswer {
  const sources: ScanSource[] = [];
  const flags: ScanFlag[] = [];
  const observations: string[] = [];
  const isDomain = t.host_type === 'domain';
  const feedOk = <T>(id: string): (FeedSnapshot & { data: T }) | null => {
    const s = obs.feeds[id];
    return s && s.status === 'ok' && s.data ? (s as FeedSnapshot & { data: T }) : null;
  };
  const feedErr = (id: string) => obs.feeds[id]?.error ?? 'feed was not read';

  // DNS facts from the unfiltered resolvers.
  const baselines = [obs.dns.quad9_unfiltered, obs.dns.cloudflare].filter(isDnsAnswer);
  const addresses = isDomain ? sortIps(baselines.filter((b) => b.rcode === 0).flatMap((b) => b.addresses).filter((a) => a !== '0.0.0.0')) : [t.host];
  const cname = isDomain ? [...new Set(baselines.flatMap((b) => b.cname))] : [];
  let resolves: boolean | null = null;
  if (!isDomain) resolves = null;
  else if (baselines.some((b) => b.rcode === 0 && (b.addresses.length > 0 || b.cname.length > 0))) resolves = true;
  else if (baselines.length > 0 && baselines.every((b) => b.rcode === 3)) resolves = false;

  // 1-2. Protective resolvers.
  for (const kind of ['quad9', 'cloudflare'] as const) {
    const id = kind === 'quad9' ? 'quad9' : 'cloudflare_security';
    const m = RESOLVERS[id];
    if (!isDomain) { sources.push({ id, name: m.name, status: 'not_applicable', value: 'not applicable: the host is an IP address, so there is no domain to resolve', url: m.url }); continue; }
    const j = judgeResolver(kind, obs.dns[id], obs.dns[kind === 'quad9' ? 'quad9_unfiltered' : 'cloudflare'], t.host);
    sources.push({ id, name: m.name, status: j.status === 'blocked' ? 'flagged' : j.status === 'not_blocked' ? 'not_flagged' : j.status, value: j.value, url: m.url });
    if (j.block) flags.push({ source: j.block.source, name: j.block.name, kind: 'protective_dns_block', summary: j.block.summary, details: j.block.details });
  }

  // 3. Phishing.Database domains.
  {
    const m = LISTS.pd_domains;
    const s = feedOk<DomainListData>('pd_domains');
    if (!s) sources.push({ id: m.id, name: m.name, status: 'unavailable', value: `unavailable: ${feedErr('pd_domains')}`, url: m.url });
    else {
      const matches = domainListMatches(s.data, t.host, t.host_type);
      const real = matches.find((x) => !x.shared);
      for (const x of matches.filter((x) => x.shared)) {
        observations.push(`The ${m.name} list includes ${x.listed}, a shared host where many unrelated people publish; that entry is about some tenant's content there and is not counted against every page on ${x.listed}.`);
      }
      if (real) {
        const where = real.match === 'exact' ? `lists ${t.host}` : `lists ${real.listed}, the parent domain of ${t.host}`;
        sources.push({ id: m.id, name: m.name, status: 'flagged', value: `listed: ${real.match === 'exact' ? t.host : `parent domain ${real.listed}`}`, url: m.url });
        flags.push({
          source: m.id, name: m.name, kind: 'phishing_domain',
          summary: `the ${m.name} list (${m.url}) ${where} as an active phishing domain`,
          details: { match: real.match, listed: real.listed },
        });
      } else {
        sources.push({ id: m.id, name: m.name, status: 'not_flagged', value: `not listed (${s.entries} domains${s.data.origin ? `, read from ${s.data.origin}` : ''}${matches.length ? '; only a shared-host entry matched, see observations' : ''})`, url: m.url });
      }
    }
  }

  // 4. Phishing.Database links.
  {
    const m = LISTS.pd_links;
    const s = feedOk<LinkListData>('pd_links');
    if (!s) sources.push({ id: m.id, name: m.name, status: 'unavailable', value: `unavailable: ${feedErr('pd_links')}`, url: m.url });
    else {
      const exact = s.data.byKey.get(t.key);
      const onHost = s.data.hosts.get(t.host) ?? [];
      const shared = isSharedHost(t.host);
      if (exact) {
        sources.push({ id: m.id, name: m.name, status: 'flagged', value: 'listed: this exact URL', url: m.url });
        flags.push({
          source: m.id, name: m.name, kind: 'phishing_url',
          summary: `the ${m.name} list (${m.url}) lists this exact URL as an active phishing page`,
          details: { match: 'exact_url', listed_url: exact, urls_on_host: onHost.length },
        });
      } else if (onHost.length && !shared) {
        sources.push({ id: m.id, name: m.name, status: 'flagged', value: `listed: ${plural(onHost.length, 'phishing URL')} on this host (this exact URL not listed)`, url: m.url });
        flags.push({
          source: m.id, name: m.name, kind: 'phishing_host',
          summary: `the ${m.name} list (${m.url}) lists ${plural(onHost.length, 'active phishing URL')} on ${t.host}; this exact URL is not among them`,
          details: { match: 'host', urls_on_host: onHost.length, sample: onHost.slice(0, 3) },
        });
      } else {
        if (onHost.length) {
          observations.push(`The ${m.name} list has ${plural(onHost.length, 'phishing URL')} on ${t.host}, a shared host where many unrelated people publish; this exact URL is not among them, so they are not counted against it.`);
        }
        sources.push({ id: m.id, name: m.name, status: 'not_flagged', value: `not listed (${s.entries} URLs on ${s.hosts ?? '?'} hosts${s.data.origin ? `, read from ${s.data.origin}` : ''})${onHost.length ? `; ${plural(onHost.length, 'other URL')} on this shared host, see observations` : ''}`, url: m.url });
      }
    }
  }

  // 5-6. The host's IPv4 addresses against Feodo Tracker and Spamhaus DROP.
  const ipNote = isDomain ? 'the addresses the host resolves to' : 'the host address';
  for (const id of ['feodo', 'spamhaus_drop_v4'] as const) {
    const info = threatFeedInfo(id);
    if (!addresses.length) {
      const why = resolves === false ? 'the domain does not resolve, so there is no address to check' : 'no IPv4 address was resolved for the host';
      sources.push({ id, name: info.name, status: resolves === false ? 'not_applicable' : 'inconclusive', value: `${resolves === false ? 'not applicable' : 'inconclusive'}: ${why}`, url: info.url });
      continue;
    }
    if (id === 'feodo') {
      const s = feedOk<FeodoData>('feodo');
      if (!s) { sources.push({ id, name: info.name, status: 'unavailable', value: `unavailable: ${feedErr('feodo')}`, url: info.url }); continue; }
      const hits = addresses.filter((ip) => s.data.byIp.has(ip));
      if (hits.length) {
        const e = s.data.byIp.get(hits[0]!)![0]!;
        sources.push({ id, name: info.name, status: 'flagged', value: `listed: ${hits.join(', ')}`, url: info.url });
        flags.push({
          source: id, name: info.name, kind: 'botnet_c2_ip',
          summary: `Feodo Tracker's botnet C2 IP blocklist (${info.url}) lists ${hits.join(', ')}, ${ipNote}, as ${e.malware ? `${/^[aeiou]/i.test(e.malware) ? 'an' : 'a'} ${e.malware}` : 'a botnet'} command-and-control server (${describeFeodo(e)})`,
          details: { ips: hits, entries: hits.map((ip) => ({ ip, entries: s.data.byIp.get(ip) })) },
        });
      } else sources.push({ id, name: info.name, status: 'not_flagged', value: `not listed (${plural(addresses.length, 'address', 'addresses')} checked against ${s.entries} C2 IPs)`, url: info.url });
    } else {
      const s = feedOk<DropData>('spamhaus_drop_v4');
      if (!s) { sources.push({ id, name: info.name, status: 'unavailable', value: `unavailable: ${feedErr('spamhaus_drop_v4')}`, url: info.url }); continue; }
      const hits = addresses.map((ip) => ({ ip, range: findDropRange(s.data.ranges, ipv4ToBig(ip)!) })).filter((h) => h.range);
      if (hits.length) {
        const h = hits[0]!;
        sources.push({ id, name: info.name, status: 'flagged', value: `listed: ${hits.map((x) => `${x.ip} in ${x.range!.cidr}`).join(', ')}`, url: info.url });
        flags.push({
          source: id, name: info.name, kind: 'drop_netblock',
          summary: `Spamhaus DROP (${info.url}) lists ${h.ip}, ${ipNote === 'the host address' ? 'the host address' : 'an address the host resolves to'}, inside the netblock ${h.range!.cidr} (${h.range!.sblid}), which Spamhaus lists as leased or stolen by spam or cybercrime operations`,
          details: { hits: hits.map((x) => ({ ip: x.ip, cidr: x.range!.cidr, sblid: x.range!.sblid, rir: x.range!.rir })) },
        });
      } else sources.push({ id, name: info.name, status: 'not_flagged', value: `not listed (${plural(addresses.length, 'address', 'addresses')} checked against ${s.entries} netblocks)`, url: info.url });
    }
  }

  const checkedSources = sources.filter((s) => s.status === 'flagged' || s.status === 'not_flagged');
  const notChecked = notCheckedSources();
  if (checkedSources.length === 0) {
    const failed = sources.filter((s) => s.status === 'unavailable' || s.status === 'inconclusive').map((s) => `${s.name}: ${s.value}`);
    throw new LiveUpstreamError(`none of the sources could be read for ${t.url}: ${failed.join('; ')}`);
  }
  sources.push(...notChecked);

  const safe = flags.length === 0;
  const checkedNames = checkedSources.map((s) => s.name);
  const unread = sources.filter((s) => s.status === 'unavailable' || s.status === 'inconclusive');
  const limits: string[] = [];
  if (unread.length) limits.push(`Could not be used this time: ${unread.map((s) => `${s.name} (${s.value})`).join('; ')}.`);
  limits.push('Not checked: URLhaus (needs an abuse.ch Auth-Key), OpenPhish (its terms require consent for commercial use) and Google Safe Browsing (API key, non-commercial use only).');
  const userinfoSentence = t.userinfo ? ` The URL has a user-name part before "@"; a browser goes to ${t.host}, the host after it, which is what was checked.` : '';
  const resolveSentence = isDomain
    ? resolves === false ? ` ${t.host} does not resolve (NXDOMAIN at the unfiltered resolvers), so there is no site there to visit right now; that is a fact about the domain, not a threat finding.`
      : resolves === null ? ' The unfiltered resolvers did not give a usable answer for the host, so its addresses were not checked.' : ''
    : '';

  let answer: string;
  let brief: string;
  if (!safe) {
    const notFlagged = checkedSources.filter((s) => s.status === 'not_flagged').map((s) => s.name);
    answer = `No, not safe to visit: ${t.url} is flagged by ${flags.length} of the ${plural(checkedSources.length, 'source')} checked. ${flags.map((f) => f.summary).join('; ')}.`
      + (notFlagged.length ? ` Not flagged by: ${joinAnd(notFlagged)}.` : '')
      + userinfoSentence;
    limits.push('A flag is that source\'s own block or listing of the host or URL, made from its threat data.');
    const dnsFlags = flags.filter((f) => f.kind === 'protective_dns_block');
    if (dnsFlags.length === 2 && flags.length === 2) brief = 'Not safe: Quad9 and Cloudflare protective DNS block this domain';
    else if (dnsFlags.length === flags.length) brief = `Not safe: ${dnsFlags[0]!.source === 'quad9' ? 'Quad9' : 'Cloudflare'} protective DNS blocks this domain`;
    else if (flags.length === 1 && flags[0]!.kind === 'phishing_url') brief = 'Not safe: listed as an active phishing URL';
    else if (flags.length === 1 && flags[0]!.kind === 'phishing_domain') brief = 'Not safe: listed as an active phishing domain';
    else brief = `Not safe: flagged by ${plural(flags.length, 'source')} of ${checkedSources.length} checked`;
  } else {
    answer = `Yes, safe to visit: ${t.url} has no phishing or malware listing in the ${plural(checkedSources.length, 'source')} checked (${joinAnd(checkedNames)}).`
      + `${resolveSentence}${userinfoSentence}`;
    limits.push(`The DNS and domain checks judge the host ${t.host}; a bad page or file at another path on a legitimate host (a compromised site, or a test page on a site that also serves safe content) is caught only if that exact URL is on the Phishing.Database links list, so this is the absence of a listing, not a guarantee.`);
    brief = `Safe: no listed threat found in ${plural(checkedSources.length, 'source')} checked`;
  }

  const method = 'Protective DNS: an A query over DNS over HTTPS (RFC 8484 wire format) to Quad9\'s threat-blocking resolver (dns.quad9.net, blocks with NXDOMAIN) and its unfiltered twin (dns10.quad9.net), and to Cloudflare\'s malware-blocking resolver (security.cloudflare-dns.com, blocks with 0.0.0.0) and its unfiltered twin (cloudflare-dns.com); a block counts only when the protective answer differs from the unfiltered one, so a domain that does not exist is not a block. Answers are cached 5 min.'
    + ` Lists: the host and each parent domain against the Phishing.Database ACTIVE phishing-domains list; the exact URL (scheme ignored), then the host, against its ACTIVE phishing-links list (${PD_TERMS}; read from the repository on GitHub, or the project's phish.co.za server when GitHub fails; cached 60 min); the host's IPv4 addresses against Feodo Tracker and Spamhaus DROP (cached 30-60 min). On shared hosts (IPFS gateways, page builders, user-file hosts) only the exact URL counts.`
    + ` safe is false only when at least one source flags the URL; a source that fails is reported as unavailable, never as not flagged. Requests carry User-Agent "${INTEL_UA}".`;

  return {
    answer, brief: capBrief(brief), safe, url: t.url, input: t.input, host: t.host,
    sources_checked: checkedSources.length, sources_flagged: flags.length, flags, observations, limits,
    dns: { resolves, addresses: isDomain ? addresses : [], cname }, sources, method, read_at: readAt,
  };
}

// ---------------------------------------------------------------------------
// The handler
// ---------------------------------------------------------------------------

export interface UrlScanInput { url?: unknown; link?: unknown; uri?: unknown; query?: unknown; value?: unknown }

/**
 * URL_SCAN_VERDICT handler. Throws LiveInputError (HTTP 400) for an input
 * that is not a URL per the intent's pattern, and LiveUpstreamError (HTTP 502)
 * when no source at all could be read.
 */
export async function urlScanVerdict(input: UrlScanInput | string | null | undefined): Promise<UrlScanAnswer> {
  const raw = typeof input === 'string' ? input : input && typeof input === 'object' ? (input.url ?? input.link ?? input.uri ?? input.query ?? input.value) : undefined;
  const t = parseScanUrl(raw);
  const dnsP = t.host_type === 'domain'
    ? Promise.all(RESOLVER_IDS.map(async (id) => [id, await dohQuery(id, t.host)] as const))
    : Promise.resolve([] as Array<readonly [ResolverId, DnsResult]>);
  const [dnsPairs, pdDomains, pdLinks, feodo, drop] = await Promise.all([
    dnsP, listSnapshot('pd_domains'), listSnapshot('pd_links'), feedSnapshot('feodo'), feedSnapshot('spamhaus_drop_v4'),
  ]);
  const dns: Partial<Record<ResolverId, DnsResult>> = {};
  for (const [id, r] of dnsPairs) dns[id] = r;
  return evaluateUrlScan(t, { dns, feeds: { pd_domains: pdDomains, pd_links: pdLinks, feodo, spamhaus_drop_v4: drop } }, new Date().toISOString());
}
