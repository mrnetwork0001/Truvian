/**
 * Host checks shared by THREAT_INTELLIGENCE_INDICATOR (threat.ts, for domain
 * and URL indicators) and URL_SCAN_VERDICT (urlscan.ts):
 *
 *   protective DNS  Quad9's threat-blocking resolver (9.9.9.9, NXDOMAIN for a
 *                   blocked domain) and Cloudflare's 1.1.1.1 for Families
 *                   malware-blocking resolver (1.1.1.2, 0.0.0.0 for a blocked
 *                   domain), each compared with its unfiltered twin (9.9.9.10,
 *                   1.1.1.1). A block counts only when the twin resolves the
 *                   name, so a domain that does not exist is never mistaken
 *                   for a block. Queried over DNS over HTTPS (RFC 8484 wire
 *                   format); Quad9 over HTTP/2, which its DoH servers require.
 *   phishing lists  the Phishing.Database project's ACTIVE phishing-domains
 *                   and ACTIVE phishing-links lists (MIT License), read from
 *                   the project's GitHub repository or its phish.co.za mirror
 *                   and cached in memory.
 *
 * Also the host-name helpers both miners use (IPv4 parsing, domain and URL
 * normalisation, shared-hosting suffixes). This module imports neither
 * threat.ts nor urlscan.ts, so both can import it without an ESM cycle.
 */
import { connect as h2connect } from 'node:http2';
import { TtlCache } from './common.js';
import { FeedCache, fetchText, plural, INTEL_UA, type FeedSnapshot, type Loaded } from './feeds.js';

const MIN = 60_000;

// ---------------------------------------------------------------------------
// Host names
// ---------------------------------------------------------------------------

/** Four decimal octets, no leading zeros; null otherwise. */
export function ipv4ToBytes(ip: string): number[] | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  const out: number[] = [];
  for (const p of parts) {
    if (!/^(?:0|[1-9]\d{0,2})$/.test(p)) return null;
    const n = Number(p);
    if (n > 255) return null;
    out.push(n);
  }
  return out;
}

export function ipv4ToBig(ip: string): bigint | null {
  const b = ipv4ToBytes(ip);
  if (!b) return null;
  return (BigInt(b[0]!) << 24n) | (BigInt(b[1]!) << 16n) | (BigInt(b[2]!) << 8n) | BigInt(b[3]!);
}

/** Lowercase host name without a trailing dot, or null when it is not a syntactically valid domain. */
export function normalizeDomain(input: string): string | null {
  const d = input.trim().toLowerCase().replace(/^\*\./, '').replace(/\.$/, '');
  if (!d || d.length > 253 || d.includes('..')) return null;
  const labels = d.split('.');
  if (labels.length < 2) return null;
  for (const l of labels) {
    if (l.length > 63 || !/^[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9])?$/.test(l)) return null;
  }
  const tld = labels[labels.length - 1]!;
  if (!/^(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/.test(tld)) return null;
  return d;
}

export interface NormalizedUrl { key: string; host: string; url: string }

/** Normalise a URL for comparison: lowercase scheme and host, default port dropped, fragment dropped. */
export function normalizeUrl(input: string): NormalizedUrl | null {
  try {
    const raw = input.trim();
    const u = new URL(raw);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    const host = u.hostname.toLowerCase().replace(/\.$/, '');
    if (!host) return null;
    const port = u.port && !((u.protocol === 'http:' && u.port === '80') || (u.protocol === 'https:' && u.port === '443')) ? `:${u.port}` : '';
    const path = u.pathname || '/';
    return { key: `${u.protocol}//${host}${port}${path}${u.search}`, host, url: raw };
  } catch {
    return null;
  }
}

/**
 * Multi-label public suffixes and shared-hosting domains where each subdomain
 * is a separate tenant. A phishing URL on a tenant subdomain (for example
 * someone.vercel.app) is not a listing of the suffix itself (vercel.app), so
 * matches on subdomains of these are reported as an observation and do not
 * make the queried suffix malicious. Partial list: shared-hosting platforms
 * seen in the OpenPhish feed on 2026-12-23 plus common country-code
 * second-level suffixes (where the registrable domain is one label further left).
 */
const SHARED_HOSTING_SUFFIXES = new Set<string>([
  'vercel.app', 'now.sh', 'netlify.app', 'netlify.com', 'github.io', 'githubusercontent.com', 'gitlab.io', 'bitbucket.io',
  'pages.dev', 'workers.dev', 'web.app', 'firebaseapp.com', 'appspot.com', 'azurewebsites.net', 'azurestaticapps.net',
  'cloudfront.net', 'amazonaws.com', 'weebly.com', 'weeblysite.com', 'wixsite.com', 'squarespace.com', 'wordpress.com',
  'blogspot.com', 'blogspot.com.au', 'myshopify.com', 'gitbook.io', 'herokuapp.com', 'onrender.com', 'glitch.me',
  'r2.dev', 'trycloudflare.com', 'duckdns.org', 'ngrok.io', 'ngrok-free.app', 'ngrok.app', 'serveo.net', 'loca.lt',
  '000webhostapp.com', 'infinityfreeapp.com', 'epizy.com', 'rf.gd', 'free.nf', 'hopto.org', 'zapto.org', 'myftp.org',
  'byethost.com', 'hostinger.site', 'webflow.io', 'framer.app', 'framer.website', 'carrd.co', 'notion.site',
  'strikingly.com', 'jimdofree.com', 'yolasite.com', 'webnode.page', 'godaddysites.com', 'mystrikingly.com', 'canva.site',
  'sites.google.com', 'telegra.ph', 'wasmer.app', 'cpanel.site', 'craftum.io', 'freehosting.dev', 'sharemyhtml.com',
  'co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'me.uk', 'com.au', 'net.au', 'org.au', 'edu.au', 'gov.au', 'asn.au', 'id.au',
  'co.nz', 'net.nz', 'org.nz', 'com.br', 'com.cn', 'com.hk', 'com.sg', 'com.my', 'co.in', 'co.za', 'co.jp', 'or.jp', 'ne.jp',
  'com.mx', 'com.tr', 'com.tw', 'co.kr', 'com.ar', 'com.co', 'com.pe', 'com.ph', 'com.vn', 'co.id', 'co.th', 'com.pk',
  'com.ng', 'com.eg', 'com.sa', 'com.ua', 'com.et', 'com.ss', 'com.gr', 'com.pt',
]);

/** True when the host is a shared-hosting suffix or a public suffix whose subdomains are separate registrants. */
export function isSharedHostingSuffix(host: string): boolean {
  return SHARED_HOSTING_SUFFIXES.has(host.toLowerCase().replace(/\.$/, ''));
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
export const RESOLVER_IDS = Object.keys(RESOLVERS) as ResolverId[];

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

export function sortIps(ips: Iterable<string>): string[] {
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

export const PD_TERMS = 'Phishing.Database (github.com/Phishing-Database/Phishing.Database), MIT License';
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
// Protective-resolver judgement
// ---------------------------------------------------------------------------

export const isDnsAnswer = (r: DnsResult | undefined): r is DnsAnswer => !!r && !('error' in r);
export const dnsError = (r: DnsResult | undefined) => (r && 'error' in r ? r.error : 'not queried');

function describeAnswer(r: DnsAnswer): string {
  if (r.rcode !== 0) return rcodeName(r.rcode);
  if (!r.addresses.length) return `NOERROR with no A record${r.cname.length ? ` (CNAME ${r.cname.join(' -> ')})` : ''}`;
  return `NOERROR, ${plural(r.addresses.length, 'address', 'addresses')}`;
}

export type ProtectiveKind = 'quad9' | 'cloudflare';
/** The protective resolver of each pair and its unfiltered twin. */
export const PROTECTIVE: Record<ProtectiveKind, { filtered: ResolverId; baseline: ResolverId }> = {
  quad9: { filtered: 'quad9', baseline: 'quad9_unfiltered' },
  cloudflare: { filtered: 'cloudflare_security', baseline: 'cloudflare' },
};

export interface DnsBlock {
  /** The protective resolver's id (quad9 or cloudflare_security). */
  source: ResolverId;
  name: string;
  /** One sentence for an answer text. */
  summary: string;
  details: Record<string, unknown>;
}

export interface DnsJudgement {
  status: 'blocked' | 'not_blocked' | 'inconclusive' | 'unavailable';
  value: string;
  block?: DnsBlock;
}

/** Quad9 blocks with NXDOMAIN; Cloudflare's 1.1.1.2 with 0.0.0.0. A block counts only where the unfiltered twin resolves. */
export function judgeResolver(kind: ProtectiveKind, filtered: DnsResult | undefined, baseline: DnsResult | undefined, host: string): DnsJudgement {
  const fid = PROTECTIVE[kind].filtered;
  const bid = PROTECTIVE[kind].baseline;
  const fm = RESOLVERS[fid];
  const bm = RESOLVERS[bid];
  const fHost = new URL(fm.url).hostname;
  if (!isDnsAnswer(filtered)) return { status: 'unavailable', value: `unavailable: ${dnsError(filtered)}` };
  if (filtered.rcode !== 0 && filtered.rcode !== 3) return { status: 'unavailable', value: `unavailable: answered ${rcodeName(filtered.rcode)}` };
  const sinkhole = filtered.rcode === 0 && filtered.addresses.includes('0.0.0.0');
  const nx = filtered.rcode === 3;
  if (!sinkhole && !nx) return { status: 'not_blocked', value: `not blocked: resolves normally (${describeAnswer(filtered)})` };
  const how = sinkhole ? 'answered 0.0.0.0, its documented block answer,' : 'answered NXDOMAIN';
  if (!isDnsAnswer(baseline) || (baseline.rcode !== 0 && baseline.rcode !== 3)) {
    return { status: 'inconclusive', value: `inconclusive: ${fHost} ${how.replace(/,$/, '')}, but ${bm.name} could not be read for comparison (${isDnsAnswer(baseline) ? rcodeName(baseline.rcode) : dnsError(baseline)})` };
  }
  if (baseline.rcode === 3) {
    return { status: 'not_blocked', value: `not blocked: NXDOMAIN from both ${fHost} and ${new URL(bm.url).hostname} (the domain does not exist)` };
  }
  if (sinkhole && baseline.addresses.includes('0.0.0.0')) {
    return { status: 'not_blocked', value: 'not blocked: the domain\'s own A record is 0.0.0.0 at the unfiltered resolver too' };
  }
  const value = `blocked: ${fHost} ${how} while ${bm.name} resolves it (${describeAnswer(baseline)})`;
  const summary = `${fm.name}: a protective resolver blocks this domain (${fHost} ${how} for ${host}, while ${bm.name} resolves it)`;
  return {
    status: 'blocked', value,
    block: {
      source: fid, name: fm.name, summary,
      details: { resolver: fm.url, answer: sinkhole ? '0.0.0.0' : 'NXDOMAIN', unfiltered_resolver: bm.url, unfiltered_addresses: baseline.addresses, unfiltered_cname: baseline.cname },
    },
  };
}

/** A queries for one host at all four resolvers, in parallel (each answer cached 5 minutes). */
export async function queryAllResolvers(host: string): Promise<Partial<Record<ResolverId, DnsResult>>> {
  const pairs = await Promise.all(RESOLVER_IDS.map(async (id) => [id, await dohQuery(id, host)] as const));
  const out: Partial<Record<ResolverId, DnsResult>> = {};
  for (const [id, r] of pairs) out[id] = r;
  return out;
}
