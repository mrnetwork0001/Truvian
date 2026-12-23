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
import { connect as h2connect } from 'node:http2';
import { LiveInputError, LiveUpstreamError, TtlCache } from './common.js';
import { FeedCache, capBrief, fetchText, joinAnd, plural, INTEL_UA, type FeedSnapshot, type Loaded } from './feeds.js';
import {
  feedSnapshot, findDropRange, ipv4ToBig, ipv4ToBytes, isSharedHostingSuffix, normalizeDomain, normalizeUrl, refang,
  threatFeedInfo, unavailableFeedInfo, type DropData, type FeodoData, type FeodoEntry,
} from './threat.js';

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

// ---------------------------------------------------------------------------
// DNS over HTTPS (RFC 8484, wire format)
// ---------------------------------------------------------------------------

export type ResolverId = 'quad9' | 'quad9_unfiltered' | 'cloudflare_security' | 'cloudflare';

interface ResolverMeta { id: ResolverId; name: string; url: string }

export const RESOLVERS: Record<ResolverId, ResolverMeta> = {
  quad9: { id: 'quad9', name: "Quad9 threat-blocking resolver (9.9.9.9)", url: 'https://dns.quad9.net/dns-query' },
  quad9_unfiltered: { id: 'quad9_unfiltered', name: 'Quad9 unfiltered resolver (9.9.9.10)', url: 'https://dns10.quad9.net/dns-query' },
  cloudflare_security: { id: 'cloudflare_security', name: "Cloudflare 1.1.1.1 for Families malware-blocking resolver (1.1.1.2)", url: 'https://security.cloudflare-dns.com/dns-query' },
  cloudflare: { id: 'cloudflare', name: 'Cloudflare unfiltered resolver (1.1.1.1)', url: 'https://cloudflare-dns.com/dns-query' },
};
const RESOLVER_IDS = Object.keys(RESOLVERS) as ResolverId[];

export interface DnsAnswer {
  /** 0 NOERROR, 2 SERVFAIL, 3 NXDOMAIN, 5 REFUSED. */
  rcode: number;
  /** A records, sorted numerically, de-duplicated. */
  addresses: string[];
  /** CNAME targets in answer order. */
  cname: string[];
}
export type DnsResult = DnsAnswer | { error: string };

const RCODE_NAMES: Record<number, string> = { 0: 'NOERROR', 1: 'FORMERR', 2: 'SERVFAIL', 3: 'NXDOMAIN', 4: 'NOTIMP', 5: 'REFUSED' };
export const rcodeName = (r: number) => RCODE_NAMES[r] ?? `RCODE ${r}`;

/** A DNS query message for an A record (ID 0, recursion desired), base64url for a DoH GET. */
export function encodeDnsQuery(name: string): string {
  const parts: Buffer[] = [Buffer.from([0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0])];
  for (const label of name.split('.').filter(Boolean)) {
    if (label.length > 63 || !/^[a-z0-9_-]+$/i.test(label)) throw new Error(`bad DNS label "${label.slice(0, 20)}"`);
    parts.push(Buffer.from([label.length]), Buffer.from(label, 'ascii'));
  }
  parts.push(Buffer.from([0, 0, 1, 0, 1]));
  return Buffer.concat(parts).toString('base64url');
}

function readName(buf: Buffer, start: number): { name: string; end: number } {
  const labels: string[] = [];
  let off = start;
  let end = -1;
  for (let hops = 0; hops < 64; hops++) {
    if (off >= buf.length) throw new Error('DNS name runs past the message');
    const len = buf[off]!;
    if (len === 0) { if (end < 0) end = off + 1; return { name: labels.join('.'), end }; }
    if ((len & 0xc0) === 0xc0) {
      if (off + 1 >= buf.length) throw new Error('DNS pointer runs past the message');
      if (end < 0) end = off + 2;
      off = ((len & 0x3f) << 8) | buf[off + 1]!;
      continue;
    }
    if (off + 1 + len > buf.length) throw new Error('DNS label runs past the message');
    labels.push(buf.subarray(off + 1, off + 1 + len).toString('ascii').toLowerCase());
    off += 1 + len;
  }
  throw new Error('DNS name has too many labels or pointers');
}

function sortIps(ips: Iterable<string>): string[] {
  return [...new Set(ips)].sort((a, b) => {
    const x = ipv4ToBig(a) ?? 0n;
    const y = ipv4ToBig(b) ?? 0n;
    return x < y ? -1 : x > y ? 1 : 0;
  });
}

/** Parse a DNS response message: rcode, A records and CNAME targets. Throws on a malformed message. */
export function parseDnsResponse(buf: Buffer): DnsAnswer {
  if (buf.length < 12) throw new Error('DNS response shorter than its header');
  if ((buf[2]! & 0x80) === 0) throw new Error('DNS message is not a response');
  const rcode = buf[3]! & 0x0f;
  const qd = buf.readUInt16BE(4);
  const an = buf.readUInt16BE(6);
  let off = 12;
  for (let i = 0; i < qd; i++) off = readName(buf, off).end + 4;
  const addresses: string[] = [];
  const cname: string[] = [];
  for (let i = 0; i < an; i++) {
    off = readName(buf, off).end;
    if (off + 10 > buf.length) throw new Error('DNS record header runs past the message');
    const type = buf.readUInt16BE(off);
    const rdlen = buf.readUInt16BE(off + 8);
    const rd = off + 10;
    if (rd + rdlen > buf.length) throw new Error('DNS record data runs past the message');
    if (type === 1 && rdlen === 4) addresses.push([buf[rd]!, buf[rd + 1]!, buf[rd + 2]!, buf[rd + 3]!].join('.'));
    else if (type === 5) cname.push(readName(buf, rd).name);
    off = rd + rdlen;
  }
  return { rcode, addresses: sortIps(addresses), cname };
}

const DNS_TIMEOUT_MS = 6_000;
const dnsCache = new TtlCache<DnsAnswer>(5 * MIN, 5000);

/**
 * GET over HTTP/2. Quad9's DoH endpoints answer HTTP 505 to HTTP/1.1 (checked 23 Dec 2026 with
 * curl --http1.1 vs --http2), and Node's fetch speaks only HTTP/1.1, so Quad9 is asked this way.
 */
function h2Get(url: string, headers: Record<string, string>, timeoutMs: number): Promise<{ status: number; body: Buffer }> {
  return new Promise((resolvePromise, reject) => {
    const u = new URL(url);
    const session = h2connect(u.origin);
    const timer = setTimeout(() => { session.destroy(); reject(new Error(`TimeoutError: no answer in ${timeoutMs} ms`)); }, timeoutMs);
    const done = (err: Error | null, out?: { status: number; body: Buffer }): void => {
      clearTimeout(timer);
      session.close();
      if (err) reject(err); else resolvePromise(out!);
    };
    session.on('error', (err) => done(err));
    const req = session.request({ ':method': 'GET', ':path': `${u.pathname}${u.search}`, ...headers });
    let status = 0;
    const chunks: Buffer[] = [];
    req.on('response', (h) => { status = Number(h[':status'] ?? 0); });
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => done(null, { status, body: Buffer.concat(chunks) }));
    req.on('error', (err) => done(err));
    req.end();
  });
}

/** One A query over DoH; answers (including NXDOMAIN) are cached 5 minutes, failures are not cached. */
export async function dohQuery(resolver: ResolverId, name: string): Promise<DnsResult> {
  const key = `${resolver}|${name}`;
  const hit = dnsCache.get(key);
  if (hit) return hit;
  try {
    const url = `${RESOLVERS[resolver].url}?dns=${encodeDnsQuery(name)}`;
    const headers = { accept: 'application/dns-message', 'user-agent': INTEL_UA };
    let status: number;
    let body: Buffer;
    if (resolver === 'quad9' || resolver === 'quad9_unfiltered') {
      ({ status, body } = await h2Get(url, headers, DNS_TIMEOUT_MS));
    } else {
      const res = await fetch(url, { headers, signal: AbortSignal.timeout(DNS_TIMEOUT_MS) });
      status = res.status;
      body = Buffer.from(await res.arrayBuffer());
    }
    if (status < 200 || status > 299) return { error: `HTTP ${status}` };
    const answer = parseDnsResponse(body);
    if (answer.rcode === 0 || answer.rcode === 3) dnsCache.set(key, answer);
    return answer;
  } catch (err) {
    const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    return { error: msg.slice(0, 120) };
  }
}

// ---------------------------------------------------------------------------
// Phishing.Database lists
// ---------------------------------------------------------------------------

export type ListId = 'pd_domains' | 'pd_links';

interface ListMeta {
  id: ListId; name: string;
  /** The list's folder in the project's repository (shown as the source URL). */
  url: string;
  /** The folder's manifest on raw.githubusercontent.com: one part file name per line (the repository splits files at 10 MiB). */
  manifest: string;
  /** The project's own download server, used when GitHub cannot be read (it answers HTTP 403 to repeated downloads). */
  mirror: string;
  ttlMs: number; failTtlMs: number; maxBytes: number; lists: string;
}

const PD_TERMS = 'Phishing.Database (github.com/Phishing-Database/Phishing.Database), MIT License';
const PD_RAW = 'https://raw.githubusercontent.com/Phishing-Database/Phishing.Database/master';
const PD_TREE = 'https://github.com/Phishing-Database/Phishing.Database/tree/master';
export const LISTS: Record<ListId, ListMeta> = {
  pd_domains: {
    id: 'pd_domains', name: 'Phishing.Database ACTIVE phishing domains', url: `${PD_TREE}/phishing-domains-ACTIVE`,
    manifest: `${PD_RAW}/phishing-domains-ACTIVE/phishing-domains-ACTIVE.manifest.txt`, mirror: 'https://phish.co.za/latest/phishing-domains-ACTIVE.txt',
    ttlMs: 60 * MIN, failTtlMs: 2 * MIN, maxBytes: 32 * 1024 * 1024,
    lists: 'domains of phishing sites that the project\'s automated tests (PyFunceble) found active',
  },
  pd_links: {
    id: 'pd_links', name: 'Phishing.Database ACTIVE phishing links', url: `${PD_TREE}/phishing-links-ACTIVE`,
    manifest: `${PD_RAW}/phishing-links-ACTIVE/phishing-links-ACTIVE.manifest.txt`, mirror: 'https://phish.co.za/latest/phishing-links-ACTIVE.txt',
    ttlMs: 60 * MIN, failTtlMs: 2 * MIN, maxBytes: 16 * 1024 * 1024,
    lists: 'URLs of phishing pages that the project\'s automated tests found active',
  },
};

/** Part file names from a manifest: unique, in order, plain *.txt names only. */
export function parseManifest(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const name = raw.trim();
    if (/^[A-Za-z0-9._-]+\.txt$/.test(name) && !out.includes(name)) out.push(name);
  }
  if (!out.length || out.length > 20) throw new Error(`manifest lists ${out.length} part files`);
  return out;
}

/** The whole list text: the GitHub parts named by the manifest, or the project's mirror when GitHub fails. */
async function fetchList(m: ListMeta): Promise<{ text: string; lastModified: string | null; origin: string }> {
  try {
    const manifest = await fetchText(m.manifest, { timeoutMs: 15_000, maxBytes: 64 * 1024 });
    const dir = m.manifest.slice(0, m.manifest.lastIndexOf('/') + 1);
    const parts: string[] = [];
    let total = 0;
    for (const name of parseManifest(manifest.text)) {
      const part = await fetchText(dir + name, { timeoutMs: 45_000, maxBytes: m.maxBytes });
      total += part.text.length;
      if (total > m.maxBytes) throw new Error(`parts exceed the ${m.maxBytes}-byte cap`);
      parts.push(part.text.endsWith('\n') ? part.text : `${part.text}\n`);
    }
    return { text: parts.join(''), lastModified: null, origin: 'GitHub' };
  } catch (gitErr) {
    try {
      const r = await fetchText(m.mirror, { timeoutMs: 45_000, maxBytes: m.maxBytes });
      return { ...r, origin: 'phish.co.za' };
    } catch (mirrorErr) {
      const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
      throw new Error(`GitHub: ${msg(gitErr)}; phish.co.za: ${msg(mirrorErr)}`);
    }
  }
}
const MAX_LIST_ENTRIES = 1_500_000;

export interface DomainListData { set: Set<string>; origin?: string }
export interface LinkListData {
  origin?: string;
  /** Scheme-less normalised URL -> the URL as listed. */
  byKey: Map<string, string>;
  /** Host -> listed URLs on it, sorted. */
  hosts: Map<string, string[]>;
}

export function parseDomainList(text: string): { data: DomainListData; entries: number } {
  const set = new Set<string>();
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim().toLowerCase();
    if (!line || line.startsWith('#')) continue;
    const d = ipv4ToBytes(line) ? line : normalizeDomain(line);
    if (d) set.add(d);
  }
  if (set.size === 0) throw new Error('Phishing.Database domain list returned 0 entries');
  if (set.size > MAX_LIST_ENTRIES) throw new Error(`Phishing.Database domain list has ${set.size} entries, over the ${MAX_LIST_ENTRIES}-entry memory cap`);
  return { data: { set }, entries: set.size };
}

export function parseLinkList(text: string): { data: LinkListData; entries: number; hosts: number } {
  const byKey = new Map<string, string>();
  const hosts = new Map<string, string[]>();
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const u = normalizeUrl(line);
    if (!u) continue;
    const key = u.key.replace(/^https?:\/\//, '');
    if (byKey.has(key)) continue;
    byKey.set(key, line);
    const list = hosts.get(u.host) ?? [];
    list.push(line);
    hosts.set(u.host, list);
  }
  for (const [h, list] of hosts) hosts.set(h, list.sort());
  if (byKey.size === 0) throw new Error('Phishing.Database links list returned 0 entries');
  if (byKey.size > MAX_LIST_ENTRIES) throw new Error(`Phishing.Database links list has ${byKey.size} entries, over the ${MAX_LIST_ENTRIES}-entry memory cap`);
  return { data: { byKey, hosts }, entries: byKey.size, hosts: hosts.size };
}

const listCache = new FeedCache<ListId>(
  {
    pd_domains: async (): Promise<Loaded> => {
      const { text, lastModified, origin } = await fetchList(LISTS.pd_domains);
      const p = parseDomainList(text);
      return { ...p, data: { ...p.data, origin }, lastModified };
    },
    pd_links: async (): Promise<Loaded> => {
      const { text, lastModified, origin } = await fetchList(LISTS.pd_links);
      const p = parseLinkList(text);
      return { ...p, data: { ...p.data, origin }, lastModified };
    },
  },
  (id) => LISTS[id],
);

/** The cached snapshot of one Phishing.Database list (same cache as the handler). */
export function listSnapshot(id: ListId, opts: { maxAgeMs?: number } = {}): Promise<FeedSnapshot> {
  return listCache.snapshot(id, opts);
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

/**
 * Hosts where many unrelated people publish under one name (IPFS gateways,
 * user-file hosts, publishing platforms), seen as whole-host entries in the
 * Phishing.Database lists on 2026-12-23, in addition to threat.ts's
 * shared-hosting suffixes. A listing of one of these hosts, or of phishing
 * URLs on it, is about one tenant's content: it is reported as an
 * observation and does not flag every page on the host.
 */
const EXTRA_SHARED_HOSTS = new Set<string>([
  'dweb.link', 'ipfs.dweb.link', 'cf-ipfs.com', 'ipfs.io', 'w3s.link', 'nftstorage.link', 'plesk.page', 'filesusr.com',
  'graph.org', 'imagizer.imageshack.com', 'storage.googleapis.com', 'docs.google.com', 'drive.google.com', 'forms.gle',
  'digitaloceanspaces.com', 'ams3.digitaloceanspaces.com', 'nyc3.digitaloceanspaces.com', 'sfo3.digitaloceanspaces.com',
  'fra1.digitaloceanspaces.com', 'sgp1.digitaloceanspaces.com',
]);

export function isSharedHost(host: string): boolean {
  return isSharedHostingSuffix(host) || EXTRA_SHARED_HOSTS.has(host);
}

export interface DomainMatch { listed: string; match: 'exact' | 'parent'; shared: boolean }

/** Domain-list entries covering `host`: the host itself, then each parent domain (never a subdomain of the host). */
export function domainListMatches(data: DomainListData, host: string, hostType: 'domain' | 'ipv4'): DomainMatch[] {
  if (hostType === 'ipv4') return data.set.has(host) ? [{ listed: host, match: 'exact', shared: false }] : [];
  const out: DomainMatch[] = [];
  const labels = host.split('.');
  for (let i = 0; i < labels.length - 1; i++) {
    const cand = labels.slice(i).join('.');
    if (data.set.has(cand)) out.push({ listed: cand, match: i === 0 ? 'exact' : 'parent', shared: isSharedHost(cand) });
  }
  return out;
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

const isAnswer = (r: DnsResult | undefined): r is DnsAnswer => !!r && !('error' in r);
const dnsError = (r: DnsResult | undefined) => (r && 'error' in r ? r.error : 'not queried');

function describeAnswer(r: DnsAnswer): string {
  if (r.rcode !== 0) return rcodeName(r.rcode);
  if (!r.addresses.length) return `NOERROR with no A record${r.cname.length ? ` (CNAME ${r.cname.join(' -> ')})` : ''}`;
  return `NOERROR, ${plural(r.addresses.length, 'address', 'addresses')}`;
}

interface DnsJudgement { status: SourceStatus; value: string; flag?: ScanFlag }

/** Quad9 blocks with NXDOMAIN; Cloudflare's 1.1.1.2 with 0.0.0.0. A block counts only where the unfiltered twin resolves. */
function judgeResolver(kind: 'quad9' | 'cloudflare', filtered: DnsResult | undefined, baseline: DnsResult | undefined, host: string): DnsJudgement {
  const fid: ResolverId = kind === 'quad9' ? 'quad9' : 'cloudflare_security';
  const bid: ResolverId = kind === 'quad9' ? 'quad9_unfiltered' : 'cloudflare';
  const fm = RESOLVERS[fid];
  const bm = RESOLVERS[bid];
  const fHost = new URL(fm.url).hostname;
  if (!isAnswer(filtered)) return { status: 'unavailable', value: `unavailable: ${dnsError(filtered)}` };
  if (filtered.rcode !== 0 && filtered.rcode !== 3) return { status: 'unavailable', value: `unavailable: answered ${rcodeName(filtered.rcode)}` };
  const sinkhole = filtered.rcode === 0 && filtered.addresses.includes('0.0.0.0');
  const nx = filtered.rcode === 3;
  if (!sinkhole && !nx) return { status: 'not_flagged', value: `not blocked: resolves normally (${describeAnswer(filtered)})` };
  const how = sinkhole ? 'answered 0.0.0.0, its documented block answer,' : 'answered NXDOMAIN';
  if (!isAnswer(baseline) || (baseline.rcode !== 0 && baseline.rcode !== 3)) {
    return { status: 'inconclusive', value: `inconclusive: ${fHost} ${how.replace(/,$/, '')}, but ${bm.name} could not be read for comparison (${isAnswer(baseline) ? rcodeName(baseline.rcode) : dnsError(baseline)})` };
  }
  if (baseline.rcode === 3) {
    return { status: 'not_flagged', value: `not blocked: NXDOMAIN from both ${fHost} and ${new URL(bm.url).hostname} (the domain does not exist)` };
  }
  if (sinkhole && baseline.addresses.includes('0.0.0.0')) {
    return { status: 'not_flagged', value: 'not blocked: the domain\'s own A record is 0.0.0.0 at the unfiltered resolver too' };
  }
  const value = `blocked: ${fHost} ${how} while ${bm.name} resolves it (${describeAnswer(baseline)})`;
  const summary = `${fm.name}: a protective resolver blocks this domain (${fHost} ${how} for ${host}, while ${bm.name} resolves it)`;
  return {
    status: 'flagged', value,
    flag: {
      source: kind === 'quad9' ? 'quad9' : 'cloudflare_security', name: fm.name, kind: 'protective_dns_block', summary,
      details: { resolver: fm.url, answer: sinkhole ? '0.0.0.0' : 'NXDOMAIN', unfiltered_resolver: bm.url, unfiltered_addresses: baseline.addresses, unfiltered_cname: baseline.cname },
    },
  };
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
  const baselines = [obs.dns.quad9_unfiltered, obs.dns.cloudflare].filter(isAnswer);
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
    sources.push({ id, name: m.name, status: j.status, value: j.value, url: m.url });
    if (j.flag) flags.push(j.flag);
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
  const unreadSentence = unread.length ? ` Could not be used this time: ${unread.map((s) => `${s.name} (${s.value})`).join('; ')}.` : '';
  const notCheckedSentence = ` Not checked: URLhaus (needs an abuse.ch Auth-Key), OpenPhish (its terms require consent for commercial use) and Google Safe Browsing (API key, non-commercial use only).`;
  const userinfoSentence = t.userinfo ? ` The URL has a user-name part before "@"; a browser goes to ${t.host}, the host after it, which is what was checked.` : '';
  const resolveSentence = isDomain
    ? resolves === false ? ` ${t.host} does not resolve (NXDOMAIN at the unfiltered resolvers), so there is no site there to visit right now; that is a fact about the domain, not a threat finding.`
      : resolves === null ? ' The unfiltered resolvers did not give a usable answer for the host, so its addresses were not checked.' : ''
    : '';
  const obsSentence = observations.length ? ` ${observations.join(' ')}` : '';

  let answer: string;
  let brief: string;
  if (!safe) {
    const notFlagged = checkedSources.filter((s) => s.status === 'not_flagged').map((s) => s.name);
    answer = `No, not safe to visit: ${t.url} is flagged by ${flags.length} of the ${plural(checkedSources.length, 'source')} checked. ${flags.map((f) => f.summary).join('; ')}.`
      + (notFlagged.length ? ` Not flagged by: ${joinAnd(notFlagged)}.` : '')
      + `${userinfoSentence}${obsSentence}${unreadSentence}${notCheckedSentence}`
      + ' A flag is that source\'s own block or listing of the host or URL, made from its threat data.';
    const dnsFlags = flags.filter((f) => f.kind === 'protective_dns_block');
    if (dnsFlags.length === 2 && flags.length === 2) brief = 'Not safe: Quad9 and Cloudflare protective DNS block this domain';
    else if (dnsFlags.length === flags.length) brief = `Not safe: ${dnsFlags[0]!.source === 'quad9' ? 'Quad9' : 'Cloudflare'} protective DNS blocks this domain`;
    else if (flags.length === 1 && flags[0]!.kind === 'phishing_url') brief = 'Not safe: listed as an active phishing URL';
    else if (flags.length === 1 && flags[0]!.kind === 'phishing_domain') brief = 'Not safe: listed as an active phishing domain';
    else brief = `Not safe: flagged by ${plural(flags.length, 'source')} of ${checkedSources.length} checked`;
  } else {
    answer = `Yes, safe to visit as far as these sources show: no listed threat found in ${joinAnd(checkedNames)} for ${t.url}.`
      + `${resolveSentence}${userinfoSentence}${obsSentence}${unreadSentence}${notCheckedSentence}`
      + ` The DNS and domain checks judge the host ${t.host}; a malicious page or file at another path on a legitimate host (a compromised site, or a test page on a site that also serves safe content) is caught only if that exact URL is on the Phishing.Database links list, so this is the absence of a listing, not a guarantee.`;
    brief = `Safe: no listed threat found in ${plural(checkedSources.length, 'source')} checked`;
  }

  const method = 'Protective DNS: an A query over DNS over HTTPS (RFC 8484 wire format) to Quad9\'s threat-blocking resolver (dns.quad9.net, blocks with NXDOMAIN) and its unfiltered twin (dns10.quad9.net), and to Cloudflare\'s malware-blocking resolver (security.cloudflare-dns.com, blocks with 0.0.0.0) and its unfiltered twin (cloudflare-dns.com); a block counts only when the protective answer differs from the unfiltered one, so a domain that does not exist is not a block. Answers are cached 5 min.'
    + ` Lists: the host and each parent domain against the Phishing.Database ACTIVE phishing-domains list; the exact URL (scheme ignored), then the host, against its ACTIVE phishing-links list (${PD_TERMS}; read from the repository on GitHub, or the project's phish.co.za server when GitHub fails; cached 60 min); the host's IPv4 addresses against Feodo Tracker and Spamhaus DROP (cached 30-60 min). On shared hosts (IPFS gateways, page builders, user-file hosts) only the exact URL counts.`
    + ` safe is false only when at least one source flags the URL; a source that fails is reported as unavailable, never as not flagged. Requests carry User-Agent "${INTEL_UA}".`;

  return {
    answer, brief: capBrief(brief), safe, url: t.url, input: t.input, host: t.host,
    sources_checked: checkedSources.length, sources_flagged: flags.length, flags, observations,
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
