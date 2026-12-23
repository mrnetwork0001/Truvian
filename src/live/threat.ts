/**
 * THREAT_INTELLIGENCE_INDICATOR: is an IP address, domain, URL, file hash,
 * CVE id or actor/malware family name reported as malicious in public
 * threat-intelligence feeds?
 *
 * Every answer is a membership test against keyless public blocklists that
 * are downloaded on demand and cached in memory:
 *
 *   IP addresses   Feodo Tracker botnet C2 IP blocklist (abuse.ch JSON),
 *                  Spamhaus DROP IPv4 and IPv6 (CIDR ranges), Emerging Threats
 *                  compromised IPs, CINS Army ci-badguys, blocklist.de all,
 *                  and the Tor exit list (dan.me.uk mirror of the Tor Project
 *                  exit list), which is reported as a separate fact and is
 *                  NOT counted as a malicious listing: Tor is anonymity
 *                  infrastructure, not evidence of malice.
 *   domains, URLs  OpenPhish public phishing feed (URLs; matched by host). On a
 *                  shared-hosting suffix (vercel.app, github.io, pages.dev,
 *                  ...) a listed tenant subdomain is reported as an observation
 *                  and does not make the suffix itself malicious.
 *   SHA1           abuse.ch SSLBL certificate SHA1 blacklist (TLS certificate
 *                  fingerprints seen in botnet C2 traffic, not file hashes).
 *   CVE ids        CISA Known Exploited Vulnerabilities catalog.
 *   actors         malware family names carried by Feodo Tracker (its
 *                  `malware` field) and SSLBL listing reasons.
 *
 * malicious is true only when at least one malicious-activity feed lists the
 * indicator (for a CVE: CISA KEV, exploited in the wild; for an actor: the
 * feeds carry IOCs attributed to that name). It is false only as "not
 * reported in the N feeds checked", never as "safe". A feed that fails is
 * reported as unavailable and is never treated as "not listed"; when no feed
 * that indexes the indicator type could be read, the call throws
 * LiveUpstreamError (HTTP 502).
 *
 * abuse.ch's URLhaus, ThreatFox and MalwareBazaar exports stopped being
 * keyless on 21 October 2026 (legacy URLs return HTTP 410, the APIs return
 * HTTP 401 without an Auth-Key; probed 2026-12-23). They are listed as
 * unavailable sources, not silently dropped; MD5 and SHA256 hashes therefore
 * have no keyless feed here and return LiveUpstreamError.
 */
import { isIP } from 'node:net';
import { LiveInputError, LiveUpstreamError } from './common.js';

const UA = 'Truvian intelligence (+https://truvian.xyz)';
const MAX_BYTES = 8 * 1024 * 1024;
const MAX_ENTRIES = 400_000;
const FETCH_TIMEOUT_MS = 25_000;
const FAIL_TTL_MS = 30_000;
const MIN = 60_000;

// ---------------------------------------------------------------------------
// Indicator parsing
// ---------------------------------------------------------------------------

export type IndicatorType = 'ipv4' | 'ipv6' | 'cidr' | 'domain' | 'url' | 'md5' | 'sha1' | 'sha256' | 'cve' | 'actor';

export interface ParsedIndicator {
  type: IndicatorType;
  /** Normalised value: canonical IP, lowercase domain, normalised URL, lowercase hash, upper-case CVE id, or the name as given. */
  value: string;
  /** The input as given, trimmed. */
  raw: string;
  /** Host name for URLs and domains. */
  host?: string;
  /** Address family for ipv4, ipv6 and cidr. */
  family?: 4 | 6;
  /** Prefix length for cidr. */
  prefix?: number;
}

/** Undo the usual defanged spellings: hxxp://, [.], (.), {.}, [dot], [:]. */
export function refang(s: string): string {
  return s
    .replace(/hxxps(?=:\/\/)/gi, 'https')
    .replace(/hxxp(?=:\/\/)/gi, 'http')
    .replace(/\[\.\]|\(\.\)|\{\.\}|\[dot\]|\(dot\)/gi, '.')
    .replace(/\[:\]|\(:\)/g, ':');
}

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

function bigToIPv4(v: bigint): string {
  return [24n, 16n, 8n, 0n].map((sh) => String((v >> sh) & 255n)).join('.');
}

function parseIPv6Words(s: string): number[] | null {
  s = s.toLowerCase();
  if (!s || s.includes('%')) return null;
  const side = (part: string, allowV4Tail: boolean): number[] | null => {
    if (part === '') return [];
    const segs = part.split(':');
    const words: number[] = [];
    for (let i = 0; i < segs.length; i++) {
      const seg = segs[i]!;
      if (seg.includes('.')) {
        if (!allowV4Tail || i !== segs.length - 1) return null;
        const v4 = ipv4ToBytes(seg);
        if (!v4) return null;
        words.push((v4[0]! << 8) | v4[1]!, (v4[2]! << 8) | v4[3]!);
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(seg)) return null;
        words.push(parseInt(seg, 16));
      }
    }
    return words;
  };
  const dbl = s.split('::');
  if (dbl.length > 2) return null;
  if (dbl.length === 2) {
    const left = side(dbl[0]!, false);
    const right = side(dbl[1]!, true);
    if (!left || !right) return null;
    const zeros = 8 - left.length - right.length;
    if (zeros < 1) return null;
    return [...left, ...Array<number>(zeros).fill(0), ...right];
  }
  const all = side(s, true);
  return all && all.length === 8 ? all : null;
}

function formatIPv6(words: number[]): string {
  let bestStart = -1;
  let bestLen = 0;
  for (let i = 0; i < 8; ) {
    if (words[i] === 0) {
      let j = i;
      while (j < 8 && words[j] === 0) j++;
      if (j - i > bestLen) { bestLen = j - i; bestStart = i; }
      i = j;
    } else i++;
  }
  const hex = words.map((w) => w.toString(16));
  if (bestLen < 2) return hex.join(':');
  return `${hex.slice(0, bestStart).join(':')}::${hex.slice(bestStart + bestLen).join(':')}`;
}

/** RFC 5952 canonical text form of an IPv6 address (lowercase, longest zero run compressed); null if not IPv6. */
export function canonicalIPv6(input: string): string | null {
  let s = input.trim();
  if (s.startsWith('[') && s.endsWith(']')) s = s.slice(1, -1);
  const words = parseIPv6Words(s);
  return words ? formatIPv6(words) : null;
}

export function ipv6ToBig(ip: string): bigint | null {
  const words = parseIPv6Words(ip);
  if (!words) return null;
  let v = 0n;
  for (const w of words) v = (v << 16n) | BigInt(w);
  return v;
}

export interface CidrRange { family: 4 | 6; start: bigint; end: bigint; network: string; prefix: number }

/** Parse "a.b.c.d/n" or "x::y/n" to its first and last address. */
export function parseCidr(input: string): CidrRange | null {
  const m = /^([^/\s]+)\/(\d{1,3})$/.exec(input.trim());
  if (!m) return null;
  const addr = m[1]!;
  const prefix = Number(m[2]);
  if (isIP(addr) === 4) {
    if (prefix > 32) return null;
    const v = ipv4ToBig(addr);
    if (v === null) return null;
    const hostBits = BigInt(32 - prefix);
    const start = (v >> hostBits) << hostBits;
    return { family: 4, start, end: start + (1n << hostBits) - 1n, network: bigToIPv4(start), prefix };
  }
  const words = parseIPv6Words(addr);
  if (!words || prefix > 128) return null;
  let v = 0n;
  for (const w of words) v = (v << 16n) | BigInt(w);
  const hostBits = BigInt(128 - prefix);
  const start = (v >> hostBits) << hostBits;
  const netWords: number[] = [];
  let t = start;
  for (let i = 0; i < 8; i++) { netWords.unshift(Number(t & 0xffffn)); t >>= 16n; }
  return { family: 6, start, end: start + (1n << hostBits) - 1n, network: formatIPv6(netWords), prefix };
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
 * Work out what kind of indicator was given: IPv4 or IPv6 address (also
 * "ip:port" and bracketed IPv6), CIDR block, URL, domain, MD5/SHA1/SHA256
 * hash, CVE id, or actor/malware family name. Defanged forms are refanged
 * first ("185[.]220[.]101[.]4", "hxxp://bad[.]example").
 */
export function parseIndicator(raw: unknown): ParsedIndicator {
  let s = String(raw ?? '').trim();
  if (!s) throw new LiveInputError('indicator is required: an IP address, domain, URL, file hash, CVE id or actor/malware family name');
  if (s.length > 2048) throw new LiveInputError('the indicator may be at most 2048 characters');
  s = refang(s).trim();
  // Strip one pair of wrapping quotes or angle brackets.
  s = s.replace(/^["'<]+/, '').replace(/["'>]+$/, '').trim();
  if (/[\u0000-\u001f\u007f]/.test(s)) throw new LiveInputError('the indicator contains control characters');
  const shown = String(raw).trim().slice(0, 60);

  // CVE id.
  const cve = /^cve[-_\s]?(\d{4})[-_\s]?(\d{4,})$/i.exec(s);
  if (cve) return { type: 'cve', value: `CVE-${cve[1]}-${cve[2]}`, raw: String(raw).trim() };
  if (/^cve[-_\s]/i.test(s)) throw new LiveInputError(`"${shown}" is not a CVE id (they look like CVE-2024-12345)`);

  // Hashes.
  const hex = s.toLowerCase();
  if (/^[a-f0-9]{32}$/.test(hex)) return { type: 'md5', value: hex, raw: String(raw).trim() };
  if (/^[a-f0-9]{40}$/.test(hex)) return { type: 'sha1', value: hex, raw: String(raw).trim() };
  if (/^[a-f0-9]{64}$/.test(hex)) return { type: 'sha256', value: hex, raw: String(raw).trim() };

  // URL.
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) {
    const u = normalizeUrl(s);
    if (!u) throw new LiveInputError(`"${shown}" is not a valid http or https URL`);
    return { type: 'url', value: u.key, raw: String(raw).trim(), host: u.host };
  }

  // IPv4, including "1.2.3.4:443".
  let addr = s;
  const v4port = /^(\d{1,3}(?:\.\d{1,3}){3}):\d{1,5}$/.exec(s);
  if (v4port) addr = v4port[1]!;
  const v4 = ipv4ToBytes(addr);
  if (v4) return { type: 'ipv4', value: v4.join('.'), raw: String(raw).trim(), family: 4 };

  // IPv6, including "[2001:db8::1]" and "[2001:db8::1]:443".
  const v6 = canonicalIPv6(s.replace(/^\[([^\]]+)\]:\d{1,5}$/, '$1'));
  if (v6) return { type: 'ipv6', value: v6, raw: String(raw).trim(), family: 6 };

  // CIDR block.
  if (s.includes('/')) {
    const c = parseCidr(s);
    if (c) return { type: 'cidr', value: `${c.network}/${c.prefix}`, raw: String(raw).trim(), family: c.family, prefix: c.prefix };
    // An address-like value with a prefix ("1.2.3.4/33") is a bad CIDR, not a URL without its scheme.
    if (/^[0-9a-fA-F:.]+\/\d{1,3}$/.test(s) || /^[A-Za-z0-9._-]+\/\d{1,3}$/.test(s)) {
      throw new LiveInputError(`"${shown}" is not a valid CIDR block (they look like 192.0.2.0/24 or 2001:db8::/32)`);
    }
    // A URL written without its scheme ("evil.example/login"): say so instead of treating it as an actor name.
    if (/^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)+(?::\d{1,5})?\/\S*$/.test(s)) {
      throw new LiveInputError(`"${shown}" looks like a URL without a scheme; write it as http:// or https:// followed by the host and path`);
    }
    throw new LiveInputError(`"${shown}" is not an IP address, domain, URL, MD5/SHA1/SHA256 hash, CVE id or actor name`);
  }

  // Domain (optionally with :port).
  const hostPort = /^([A-Za-z0-9_.-]+\.[A-Za-z0-9-]+):\d{1,5}$/.exec(s);
  const dom = normalizeDomain(hostPort ? hostPort[1]! : s);
  if (dom) return { type: 'domain', value: dom, raw: String(raw).trim(), host: dom };

  // Actor or malware family name.
  if (s.length >= 2 && s.length <= 80 && /[A-Za-z]/.test(s) && /^[A-Za-z0-9][A-Za-z0-9 ._+&'/-]*$/.test(s)) {
    return { type: 'actor', value: s.replace(/\s+/g, ' '), raw: String(raw).trim() };
  }
  throw new LiveInputError(`"${shown}" is not an IP address, domain, URL, MD5/SHA1/SHA256 hash, CVE id or actor name`);
}

// ---------------------------------------------------------------------------
// Feed definitions
// ---------------------------------------------------------------------------

export type FeedId = 'feodo' | 'spamhaus_drop_v4' | 'spamhaus_drop_v6' | 'et_compromised' | 'cins' | 'blocklistde' | 'tor_exit' | 'openphish' | 'sslbl_cert' | 'cisa_kev';
export type UnavailableFeedId = 'threatfox' | 'urlhaus' | 'malwarebazaar';

interface FeedMeta {
  id: FeedId;
  name: string;
  url: string;
  kind: 'ip' | 'cidr' | 'domain_url' | 'cert_sha1' | 'cve';
  role: 'malicious' | 'anonymity';
  ttlMs: number;
  /** How long a failed fetch is remembered before the feed is tried again. */
  failTtlMs: number;
  /** How the feed describes what it lists (from the feed's own page). */
  lists: string;
}

const FEED_META: Record<FeedId, FeedMeta> = {
  feodo: {
    id: 'feodo', name: 'Feodo Tracker botnet C2 IP blocklist', url: 'https://feodotracker.abuse.ch/downloads/ipblocklist.json', kind: 'ip', role: 'malicious', ttlMs: 30 * MIN, failTtlMs: FAIL_TTL_MS,
    lists: 'IP addresses of botnet command-and-control servers tracked by abuse.ch (Dridex, Emotet/Heodo, TrickBot, QakBot and BazarLoader families)',
  },
  spamhaus_drop_v4: {
    id: 'spamhaus_drop_v4', name: 'Spamhaus DROP IPv4', url: 'https://www.spamhaus.org/drop/drop_v4.json', kind: 'cidr', role: 'malicious', ttlMs: 60 * MIN, failTtlMs: FAIL_TTL_MS,
    lists: 'IPv4 netblocks that Spamhaus says are leased or stolen by spam or cybercrime operations (DROP: Don\'t Route Or Peer)',
  },
  spamhaus_drop_v6: {
    id: 'spamhaus_drop_v6', name: 'Spamhaus DROP IPv6', url: 'https://www.spamhaus.org/drop/drop_v6.json', kind: 'cidr', role: 'malicious', ttlMs: 60 * MIN, failTtlMs: FAIL_TTL_MS,
    lists: 'IPv6 netblocks that Spamhaus says are leased or stolen by spam or cybercrime operations',
  },
  et_compromised: {
    id: 'et_compromised', name: 'Emerging Threats compromised IPs', url: 'https://rules.emergingthreats.net/blockrules/compromised-ips.txt', kind: 'ip', role: 'malicious', ttlMs: 60 * MIN, failTtlMs: FAIL_TTL_MS,
    lists: 'IPv4 addresses of hosts known to be compromised (Proofpoint Emerging Threats)',
  },
  cins: {
    id: 'cins', name: 'CINS Army ci-badguys', url: 'https://cinsscore.com/list/ci-badguys.txt', kind: 'ip', role: 'malicious', ttlMs: 30 * MIN, failTtlMs: FAIL_TTL_MS,
    lists: 'IPv4 addresses with recent attack activity seen by CINS\'s network of Sentinel IPS sensors',
  },
  blocklistde: {
    id: 'blocklistde', name: 'blocklist.de all', url: 'https://lists.blocklist.de/lists/all.txt', kind: 'ip', role: 'malicious', ttlMs: 30 * MIN, failTtlMs: FAIL_TTL_MS,
    lists: 'IPv4 addresses reported for attacks on SSH, mail, FTP, web and other services',
  },
  tor_exit: {
    id: 'tor_exit', name: 'Tor exit list (dan.me.uk mirror)', url: 'https://www.dan.me.uk/torlist/?exit', kind: 'ip', role: 'anonymity', ttlMs: 40 * MIN, failTtlMs: 15 * MIN,
    lists: 'Tor exit relay addresses (anonymity infrastructure; membership is not by itself a malicious listing)',
  },
  openphish: {
    id: 'openphish', name: 'OpenPhish public phishing feed', url: 'https://openphish.com/feed.txt', kind: 'domain_url', role: 'malicious', ttlMs: 30 * MIN, failTtlMs: FAIL_TTL_MS,
    lists: 'URLs of live phishing sites (OpenPhish community feed; the endpoint redirects to OpenPhish\'s public_feed repository on GitHub)',
  },
  sslbl_cert: {
    id: 'sslbl_cert', name: 'SSLBL certificate SHA1 blacklist', url: 'https://sslbl.abuse.ch/blacklist/sslblacklist.csv', kind: 'cert_sha1', role: 'malicious', ttlMs: 30 * MIN, failTtlMs: FAIL_TTL_MS,
    lists: 'SHA1 fingerprints of TLS certificates seen on botnet command-and-control servers, with a listing reason (abuse.ch SSLBL)',
  },
  cisa_kev: {
    id: 'cisa_kev', name: 'CISA Known Exploited Vulnerabilities catalog', url: 'https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json', kind: 'cve', role: 'malicious', ttlMs: 60 * MIN, failTtlMs: FAIL_TTL_MS,
    lists: 'CVEs that CISA has evidence of being exploited in the wild',
  },
};

interface UnavailableFeed {
  id: UnavailableFeedId;
  name: string;
  url: string;
  types: IndicatorType[];
  error: string;
  short: string;
}

const AUTH_KEY_NOTE = 'not keyless: abuse.ch file exports require an Auth-Key since 21 Oct 2026';
const UNAVAILABLE: Record<UnavailableFeedId, UnavailableFeed> = {
  threatfox: {
    id: 'threatfox', name: 'ThreatFox (abuse.ch)', url: 'https://threatfox.abuse.ch/export/', types: ['ipv4', 'ipv6', 'domain', 'url', 'sha1', 'md5', 'sha256', 'actor'],
    error: `${AUTH_KEY_NOTE} (legacy /export/json/recent/ returned HTTP 410; API returned HTTP 401 without a key; probed 2026-12-23)`,
    short: 'requires an Auth-Key since 21 Oct 2026',
  },
  urlhaus: {
    id: 'urlhaus', name: 'URLhaus (abuse.ch)', url: 'https://urlhaus.abuse.ch/api/', types: ['domain', 'url'],
    error: `${AUTH_KEY_NOTE} (legacy /downloads/csv_online/ returned HTTP 410; API returned HTTP 401 without a key; probed 2026-12-23)`,
    short: 'requires an Auth-Key since 21 Oct 2026',
  },
  malwarebazaar: {
    id: 'malwarebazaar', name: 'MalwareBazaar (abuse.ch)', url: 'https://bazaar.abuse.ch/export/', types: ['md5', 'sha1', 'sha256'],
    error: `${AUTH_KEY_NOTE} (legacy /export/txt/sha256/recent/ returned HTTP 410; API returned HTTP 401 without a key; probed 2026-12-23)`,
    short: 'requires an Auth-Key since 21 Oct 2026',
  },
};

// ---------------------------------------------------------------------------
// Parsed feed data
// ---------------------------------------------------------------------------

export interface FeodoEntry {
  port: number | null;
  status: string | null;
  hostname: string | null;
  as_number: number | null;
  as_name: string | null;
  country: string | null;
  first_seen: string | null;
  last_online: string | null;
  malware: string | null;
}
export interface FeodoActorGroup { malware: string; entries: Array<FeodoEntry & { ip: string }> }
export interface FeodoData { byIp: Map<string, FeodoEntry[]>; byActor: Map<string, FeodoActorGroup[]> }

export interface DropRange { start: bigint; end: bigint; cidr: string; sblid: string; rir: string }
export interface DropData { ranges: DropRange[]; copyright: string | null; terms: string | null; timestamp: number | null }

export interface IpSetData { set: Set<string> }

export interface OpenPhishData { urls: Map<string, string>; hosts: Map<string, string[]> }

export interface SslblEntry { listed_at: string; reason: string }
export interface SslblData { bySha1: Map<string, SslblEntry>; byActor: Map<string, Array<{ sha1: string; listed_at: string; reason: string }>> }

export interface KevEntry {
  cveID: string; vendorProject: string; product: string; vulnerabilityName: string; dateAdded: string;
  shortDescription: string; requiredAction: string | null; knownRansomwareCampaignUse: string | null; notes: string | null;
}
export interface KevData { byCve: Map<string, KevEntry>; catalogVersion: string | null; dateReleased: string | null; count: number | null }

export interface FeedDataMap {
  feodo: FeodoData; spamhaus_drop_v4: DropData; spamhaus_drop_v6: DropData; et_compromised: IpSetData; cins: IpSetData;
  blocklistde: IpSetData; tor_exit: IpSetData; openphish: OpenPhishData; sslbl_cert: SslblData; cisa_kev: KevData;
}

export interface FeedSnapshot {
  id: string;
  status: 'ok' | 'unavailable';
  fetched_at: string | null;
  last_modified?: string | null;
  entries?: number;
  hosts?: number;
  data?: unknown;
  error?: string;
}

// ---------------------------------------------------------------------------
// Feed parsers (pure: text in, indexed data out; exported for the offline tests)
// ---------------------------------------------------------------------------

function strOrNull(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s ? s : null;
}
function intOrNull(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isInteger(n) ? n : null;
}
function capEntries(n: number, what: string): number {
  if (n === 0) throw new Error(`${what} returned 0 entries`);
  if (n > MAX_ENTRIES) throw new Error(`${what} has ${n} entries, over the ${MAX_ENTRIES}-entry memory cap`);
  return n;
}

/** Normalised key for matching an actor or malware family name: lowercase, "C&C"/"C2" suffix dropped, punctuation dropped. */
export function normalizeActor(s: string): string {
  return s.toLowerCase().replace(/\s+(?:c&c|c2|command and control|command & control)\s*$/, '').replace(/[^a-z0-9]/g, '');
}
/** Documented aliases from Feodo Tracker's own page: Heodo (aka Emotet), QakBot (aka QuakBot / Qbot), BazarLoader (aka BazarBackdoor). */
const ACTOR_ALIAS_GROUPS: string[][] = [['qakbot', 'quakbot', 'qbot'], ['emotet', 'heodo'], ['bazarloader', 'bazarbackdoor'], ['trickbot'], ['dridex']];
const GENERIC_REASONS = new Set(['malware', 'unknown', 'generic', 'botnet', 'c2', 'commandandcontrol', 'c&c']);

export function actorLookupKeys(name: string): string[] {
  const n = normalizeActor(name);
  if (!n) return [];
  const group = ACTOR_ALIAS_GROUPS.find((g) => g.includes(n));
  return group ? [...group] : [n];
}

export function parseFeodoJson(text: string): { data: FeodoData; entries: number } {
  const arr: unknown = JSON.parse(text);
  if (!Array.isArray(arr)) throw new Error('Feodo JSON is not an array');
  const byIp = new Map<string, FeodoEntry[]>();
  const groups = new Map<string, Map<string, Array<FeodoEntry & { ip: string }>>>();
  let entries = 0;
  for (const r of arr) {
    if (!r || typeof r !== 'object') continue;
    const o = r as Record<string, unknown>;
    const ip = String(o.ip_address ?? '').trim();
    if (!ipv4ToBytes(ip)) continue;
    const e: FeodoEntry = {
      port: intOrNull(o.port), status: strOrNull(o.status), hostname: strOrNull(o.hostname), as_number: intOrNull(o.as_number),
      as_name: strOrNull(o.as_name), country: strOrNull(o.country), first_seen: strOrNull(o.first_seen), last_online: strOrNull(o.last_online), malware: strOrNull(o.malware),
    };
    entries++;
    const list = byIp.get(ip) ?? [];
    list.push(e);
    byIp.set(ip, list);
    if (e.malware) {
      const key = normalizeActor(e.malware);
      if (key) {
        const byMal = groups.get(key) ?? new Map<string, Array<FeodoEntry & { ip: string }>>();
        const g = byMal.get(e.malware) ?? [];
        g.push({ ...e, ip });
        byMal.set(e.malware, g);
        groups.set(key, byMal);
      }
    }
  }
  for (const [ip, list] of byIp) {
    list.sort((a, b) => (a.first_seen ?? '').localeCompare(b.first_seen ?? '') || (a.port ?? 0) - (b.port ?? 0) || (a.malware ?? '').localeCompare(b.malware ?? ''));
    byIp.set(ip, list);
  }
  const byActor = new Map<string, FeodoActorGroup[]>();
  for (const [key, byMal] of groups) {
    const out: FeodoActorGroup[] = [];
    for (const [malware, list] of byMal) {
      list.sort((a, b) => a.ip.localeCompare(b.ip, 'en', { numeric: true }) || (a.port ?? 0) - (b.port ?? 0));
      out.push({ malware, entries: list });
    }
    out.sort((a, b) => a.malware.localeCompare(b.malware));
    byActor.set(key, out);
  }
  return { data: { byIp, byActor }, entries: capEntries(entries, 'Feodo Tracker') };
}

export function parseSslblCsv(text: string): { data: SslblData; entries: number } {
  const bySha1 = new Map<string, SslblEntry>();
  const byActor = new Map<string, Array<{ sha1: string; listed_at: string; reason: string }>>();
  let entries = 0;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const i1 = line.indexOf(',');
    if (i1 < 0) continue;
    const i2 = line.indexOf(',', i1 + 1);
    const listed_at = line.slice(0, i1).trim();
    const sha1 = (i2 < 0 ? line.slice(i1 + 1) : line.slice(i1 + 1, i2)).trim().toLowerCase();
    const reason = (i2 < 0 ? '' : line.slice(i2 + 1)).trim();
    if (!/^[a-f0-9]{40}$/.test(sha1)) continue;
    entries++;
    bySha1.set(sha1, { listed_at, reason });
    const key = normalizeActor(reason);
    if (key && !GENERIC_REASONS.has(key)) {
      const list = byActor.get(key) ?? [];
      list.push({ sha1, listed_at, reason });
      byActor.set(key, list);
    }
  }
  for (const [key, list] of byActor) {
    list.sort((a, b) => b.listed_at.localeCompare(a.listed_at) || a.sha1.localeCompare(b.sha1));
    byActor.set(key, list);
  }
  return { data: { bySha1, byActor }, entries: capEntries(entries, 'SSLBL certificate blacklist') };
}

export function parseDropJson(text: string): { data: DropData; entries: number } {
  const ranges: DropRange[] = [];
  let copyright: string | null = null;
  let terms: string | null = null;
  let timestamp: number | null = null;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    let r: Record<string, unknown>;
    try { r = JSON.parse(line) as Record<string, unknown>; } catch { continue; }
    if (!r || typeof r !== 'object') continue;
    if (r.type === 'metadata') {
      copyright = strOrNull(r.copyright);
      terms = strOrNull(r.terms);
      timestamp = intOrNull(r.timestamp);
      continue;
    }
    if (typeof r.cidr !== 'string') continue;
    const c = parseCidr(r.cidr);
    if (!c) continue;
    ranges.push({ start: c.start, end: c.end, cidr: `${c.network}/${c.prefix}`, sblid: String(r.sblid ?? ''), rir: String(r.rir ?? '') });
  }
  ranges.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
  return { data: { ranges, copyright, terms, timestamp }, entries: capEntries(ranges.length, 'Spamhaus DROP') };
}

export function parseIpList(text: string): { data: IpSetData; entries: number } {
  const set = new Set<string>();
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const tok = line.split(/\s+/)[0]!;
    const b = ipv4ToBytes(tok);
    if (b) set.add(b.join('.'));
  }
  return { data: { set }, entries: capEntries(set.size, 'IP list') };
}

export function parseTorList(text: string): { data: IpSetData; entries: number } {
  const set = new Set<string>();
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    for (const tok of line.split(/\s+/)) {
      if (isIP(tok) === 4) { const b = ipv4ToBytes(tok); if (b) set.add(b.join('.')); }
      else if (isIP(tok) === 6) { const c = canonicalIPv6(tok); if (c) set.add(c); }
    }
  }
  return { data: { set }, entries: capEntries(set.size, 'Tor exit list') };
}

export function parseOpenPhish(text: string): { data: OpenPhishData; entries: number; hosts: number } {
  const urls = new Map<string, string>();
  const hosts = new Map<string, string[]>();
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const u = normalizeUrl(line);
    if (!u) continue;
    urls.set(u.key, u.url);
    const list = hosts.get(u.host) ?? [];
    list.push(u.url);
    hosts.set(u.host, list);
  }
  for (const [h, list] of hosts) hosts.set(h, [...new Set(list)].sort());
  const entries = capEntries(urls.size, 'OpenPhish');
  return { data: { urls, hosts }, entries, hosts: hosts.size };
}

export function parseKevJson(text: string): { data: KevData; entries: number } {
  const d = JSON.parse(text) as Record<string, unknown>;
  const arr = Array.isArray(d.vulnerabilities) ? (d.vulnerabilities as Array<Record<string, unknown>>) : null;
  if (!arr) throw new Error('CISA KEV JSON has no vulnerabilities array');
  const byCve = new Map<string, KevEntry>();
  for (const r of arr) {
    const id = String(r.cveID ?? '').trim().toUpperCase();
    if (!/^CVE-\d{4}-\d{4,}$/.test(id)) continue;
    byCve.set(id, {
      cveID: id, vendorProject: String(r.vendorProject ?? ''), product: String(r.product ?? ''), vulnerabilityName: String(r.vulnerabilityName ?? ''),
      dateAdded: String(r.dateAdded ?? ''), shortDescription: String(r.shortDescription ?? ''), requiredAction: strOrNull(r.requiredAction),
      knownRansomwareCampaignUse: strOrNull(r.knownRansomwareCampaignUse), notes: strOrNull(r.notes),
    });
  }
  return {
    data: { byCve, catalogVersion: strOrNull(d.catalogVersion), dateReleased: strOrNull(d.dateReleased), count: intOrNull(d.count) },
    entries: capEntries(byCve.size, 'CISA KEV'),
  };
}

// ---------------------------------------------------------------------------
// Fetching and the in-memory snapshot cache
// ---------------------------------------------------------------------------

async function fetchText(url: string, timeoutMs = FETCH_TIMEOUT_MS): Promise<{ text: string; lastModified: string | null }> {
  let res: Response;
  try {
    res = await fetch(url, { headers: { 'User-Agent': UA, Accept: '*/*' }, signal: AbortSignal.timeout(timeoutMs), redirect: 'follow' });
  } catch (err) {
    const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    throw new Error(`fetch failed (${msg.slice(0, 100)})`);
  }
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status}`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  const len = Number(res.headers.get('content-length') ?? '');
  if (Number.isFinite(len) && len > MAX_BYTES) throw new Error(`response too large (${len} bytes, cap ${MAX_BYTES})`);
  const text = await res.text();
  if (Buffer.byteLength(text, 'utf8') > MAX_BYTES) throw new Error(`response too large (over the ${MAX_BYTES}-byte cap)`);
  return { text, lastModified: res.headers.get('last-modified') };
}

type Loaded = { data: unknown; entries: number; hosts?: number; lastModified: string | null };

const LOADERS: { [K in FeedId]: () => Promise<Loaded> } = {
  feodo: async () => { const { text, lastModified } = await fetchText(FEED_META.feodo.url); const p = parseFeodoJson(text); return { ...p, lastModified }; },
  spamhaus_drop_v4: async () => { const { text, lastModified } = await fetchText(FEED_META.spamhaus_drop_v4.url); const p = parseDropJson(text); return { ...p, lastModified }; },
  spamhaus_drop_v6: async () => { const { text, lastModified } = await fetchText(FEED_META.spamhaus_drop_v6.url); const p = parseDropJson(text); return { ...p, lastModified }; },
  et_compromised: async () => { const { text, lastModified } = await fetchText(FEED_META.et_compromised.url); const p = parseIpList(text); return { ...p, lastModified }; },
  cins: async () => { const { text, lastModified } = await fetchText(FEED_META.cins.url); const p = parseIpList(text); return { ...p, lastModified }; },
  blocklistde: async () => { const { text, lastModified } = await fetchText(FEED_META.blocklistde.url); const p = parseIpList(text); return { ...p, lastModified }; },
  tor_exit: async () => { const { text, lastModified } = await fetchText(FEED_META.tor_exit.url); const p = parseTorList(text); return { ...p, lastModified }; },
  openphish: async () => { const { text, lastModified } = await fetchText(FEED_META.openphish.url); const p = parseOpenPhish(text); return { ...p, lastModified }; },
  sslbl_cert: async () => { const { text, lastModified } = await fetchText(FEED_META.sslbl_cert.url); const p = parseSslblCsv(text); return { ...p, lastModified }; },
  cisa_kev: async () => { const { text, lastModified } = await fetchText(FEED_META.cisa_kev.url); const p = parseKevJson(text); return { ...p, lastModified }; },
};

const snapshots = new Map<string, { at: number; snap: FeedSnapshot }>();
const inflight = new Map<string, Promise<FeedSnapshot>>();

/** The cached snapshot of one feed; refreshes after the feed's TTL (or 30 s after a failure). */
async function snapshot(id: FeedId): Promise<FeedSnapshot> {
  const meta = FEED_META[id];
  const hit = snapshots.get(id);
  if (hit && Date.now() - hit.at < (hit.snap.status === 'ok' ? meta.ttlMs : meta.failTtlMs)) return hit.snap;
  const running = inflight.get(id);
  if (running) return running;
  const p = (async (): Promise<FeedSnapshot> => {
    const at = new Date().toISOString();
    try {
      const loaded = await LOADERS[id]();
      const snap: FeedSnapshot = {
        id, status: 'ok', fetched_at: at, last_modified: loaded.lastModified, entries: loaded.entries,
        ...(loaded.hosts !== undefined ? { hosts: loaded.hosts } : {}), data: loaded.data,
      };
      snapshots.set(id, { at: Date.now(), snap });
      return snap;
    } catch (err) {
      let message = err instanceof Error ? err.message : String(err);
      if (id === 'tor_exit' && /HTTP 403/.test(message)) message = 'HTTP 403 (the source allows one fetch every 30 minutes)';
      const snap: FeedSnapshot = { id, status: 'unavailable', fetched_at: at, error: message.slice(0, 220) };
      snapshots.set(id, { at: Date.now(), snap });
      return snap;
    } finally {
      inflight.delete(id);
    }
  })();
  inflight.set(id, p);
  return p;
}

/** Diagnostic accessor: the cached snapshot of one feed (loads it on first use, same cache as the handler). */
export async function feedSnapshot(id: FeedId): Promise<FeedSnapshot> {
  return snapshot(id);
}

// ---------------------------------------------------------------------------
// Answer shape
// ---------------------------------------------------------------------------

export interface Listing {
  feed: string;
  name: string;
  url: string;
  kind: string;
  /** One sentence for the answer text, naming the feed, its URL and the entry details. */
  summary: string;
  details: Record<string, unknown>;
}

export interface SourceReport {
  name: string;
  status: 'listed' | 'not_listed' | 'unavailable';
  value: string;
  url: string;
}

export interface FeedReport {
  id: string;
  name: string;
  url: string;
  kind: string;
  role: 'malicious' | 'anonymity';
  status: 'ok' | 'unavailable';
  entries: number | null;
  hosts?: number;
  fetched_at: string | null;
  last_modified?: string | null;
  error?: string;
}

export interface ThreatAnswer {
  answer: string;
  brief: string;
  indicator: string;
  input: string;
  type: IndicatorType;
  malicious: boolean;
  tor_exit: boolean | null;
  feeds_checked: number;
  feeds_unavailable: number;
  listings: Listing[];
  sources: SourceReport[];
  feeds: FeedReport[];
  method: string;
  read_at: string;
}

// ---------------------------------------------------------------------------
// Small text helpers
// ---------------------------------------------------------------------------

function joinAnd(xs: string[]): string {
  if (xs.length === 0) return '';
  if (xs.length === 1) return xs[0]!;
  return `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
}
function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}
/** "a" or "an" before a word, for the answer text ("an Emotet command-and-control server"). */
function article(word: string): string {
  return /^[aeiou]/i.test(word) ? 'an' : 'a';
}
function capBrief(s: string): string {
  return s.length <= 80 ? s : `${s.slice(0, 77).trimEnd()}...`;
}
function feedReport(id: FeedId, snap: FeedSnapshot | undefined): FeedReport {
  const m = FEED_META[id];
  if (snap && snap.status === 'ok') {
    return {
      id, name: m.name, url: m.url, kind: m.kind, role: m.role, status: 'ok', entries: snap.entries ?? null,
      ...(snap.hosts !== undefined ? { hosts: snap.hosts } : {}), fetched_at: snap.fetched_at, last_modified: snap.last_modified ?? null,
    };
  }
  return {
    id, name: m.name, url: m.url, kind: m.kind, role: m.role, status: 'unavailable', entries: null,
    fetched_at: snap?.fetched_at ?? null, error: snap?.error ?? 'feed was not read',
  };
}
function unavailableFeedReport(id: UnavailableFeedId): FeedReport {
  const u = UNAVAILABLE[id];
  return { id: u.id, name: u.name, url: u.url, kind: 'feed', role: 'malicious', status: 'unavailable', entries: null, fetched_at: null, error: u.error };
}

/** The feeds whose membership indexes an indicator type; `unavailable` lists the keyless-blocked sources that also cover it. */
export function planFor(parsed: ParsedIndicator): { ids: FeedId[]; unavailable: UnavailableFeedId[]; tor: boolean } {
  switch (parsed.type) {
    case 'ipv4': return { ids: ['feodo', 'spamhaus_drop_v4', 'et_compromised', 'cins', 'blocklistde', 'tor_exit'], unavailable: ['threatfox'], tor: true };
    case 'ipv6': return { ids: ['spamhaus_drop_v6', 'tor_exit'], unavailable: ['threatfox'], tor: true };
    case 'cidr': return { ids: [parsed.family === 6 ? 'spamhaus_drop_v6' : 'spamhaus_drop_v4'], unavailable: [], tor: false };
    case 'domain': return { ids: ['openphish'], unavailable: ['urlhaus', 'threatfox'], tor: false };
    case 'url': return { ids: ['openphish'], unavailable: ['urlhaus', 'threatfox'], tor: false };
    case 'sha1': return { ids: ['sslbl_cert'], unavailable: ['malwarebazaar'], tor: false };
    case 'md5':
    case 'sha256': return { ids: [], unavailable: ['malwarebazaar'], tor: false };
    case 'cve': return { ids: ['cisa_kev'], unavailable: [], tor: false };
    case 'actor': return { ids: ['feodo', 'sslbl_cert'], unavailable: ['threatfox'], tor: false };
  }
}

// ---------------------------------------------------------------------------
// Matching helpers
// ---------------------------------------------------------------------------

function findDropRange(ranges: DropRange[], ipBig: bigint): DropRange | null {
  // Ranges are sorted by start: binary search for the last range starting at or before the address.
  let lo = 0;
  let hi = ranges.length - 1;
  let idx = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (ranges[mid]!.start <= ipBig) { idx = mid; lo = mid + 1; } else hi = mid - 1;
  }
  if (idx >= 0 && ranges[idx]!.end >= ipBig) return ranges[idx]!;
  return null;
}

interface HostMatch { listed_host: string; match: 'exact' | 'subdomain_of_listed' | 'listed_subdomain'; urls: string[] }

/** OpenPhish hosts that cover `host`: the host itself first, then parent domains it sits under, then its listed subdomains. */
export function openPhishHostMatches(data: OpenPhishData, host: string): HostMatch[] {
  const exact = data.hosts.get(host);
  if (exact) return [{ listed_host: host, match: 'exact', urls: exact }];
  const out: HostMatch[] = [];
  const labels = host.split('.');
  for (let i = 1; i < labels.length - 1; i++) {
    const parent = labels.slice(i).join('.');
    const urls = data.hosts.get(parent);
    if (urls) out.push({ listed_host: parent, match: 'subdomain_of_listed', urls });
  }
  const sub: HostMatch[] = [];
  for (const [h, urls] of data.hosts) {
    if (h.endsWith(`.${host}`)) sub.push({ listed_host: h, match: 'listed_subdomain', urls });
  }
  sub.sort((a, b) => a.listed_host.localeCompare(b.listed_host));
  return [...out, ...sub];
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

function sampleUrls(urls: string[], max = 3): string {
  const shown = urls.slice(0, max).join(', ');
  return urls.length > max ? `${shown} and ${urls.length - max} more` : shown;
}

function describeFeodoEntry(e: FeodoEntry): string {
  const bits: string[] = [];
  if (e.port !== null) bits.push(`port ${e.port}`);
  if (e.status) bits.push(`status ${e.status}`);
  if (e.first_seen) bits.push(`first seen ${e.first_seen} UTC`);
  if (e.last_online) bits.push(`last online ${e.last_online}`);
  if (e.as_number !== null || e.as_name) bits.push(`AS${e.as_number ?? '?'} ${e.as_name ?? ''}`.trim() + (e.country ? `, ${e.country}` : ''));
  return bits.join(', ');
}

// ---------------------------------------------------------------------------
// The evaluation (pure: parsed indicator + feed snapshots + read time -> answer)
// ---------------------------------------------------------------------------

/**
 * Build the answer from already-loaded feed snapshots. `snaps` maps feed ids
 * to snapshots (a missing id counts as unavailable). Throws LiveUpstreamError
 * when no feed that indexes this indicator type could be read.
 */
export function evaluateThreat(parsed: ParsedIndicator, snaps: Record<string, FeedSnapshot | undefined>, readAt: string): ThreatAnswer {
  const plan = planFor(parsed);
  const feeds: FeedReport[] = [];
  const sources: SourceReport[] = [];
  const listings: Listing[] = [];
  const checkedNames: string[] = [];
  const notListedNames: string[] = [];
  const failures: string[] = [];
  let checked = 0;

  const okSnap = <K extends FeedId>(id: K): FeedSnapshot & { data: FeedDataMap[K] } | null => {
    const s = snaps[id];
    return s && s.status === 'ok' && s.data ? (s as FeedSnapshot & { data: FeedDataMap[K] }) : null;
  };
  const record = (id: FeedId, listed: boolean, sourceValue: string, listing?: Listing) => {
    const m = FEED_META[id];
    const snap = snaps[id];
    feeds.push(feedReport(id, snap));
    if (snap && snap.status === 'ok') {
      checked++;
      checkedNames.push(m.name);
      if (listed) { sources.push({ name: m.name, status: 'listed', value: sourceValue, url: m.url }); if (listing) listings.push(listing); }
      else { notListedNames.push(m.name); sources.push({ name: m.name, status: 'not_listed', value: sourceValue, url: m.url }); }
    } else {
      const err = snap?.error ?? 'feed was not read';
      failures.push(`${m.name}: ${err}`);
      sources.push({ name: m.name, status: 'unavailable', value: `unavailable: ${err}`, url: m.url });
    }
  };
  const recordUnavailable = (id: UnavailableFeedId) => {
    const u = UNAVAILABLE[id];
    feeds.push(unavailableFeedReport(id));
    sources.push({ name: u.name, status: 'unavailable', value: `unavailable: ${u.error}`, url: u.url });
  };

  let torExit: boolean | null = null;
  let torSentence = '';
  const type = parsed.type;
  const value = parsed.value;

  if (type === 'ipv4' || type === 'ipv6') {
    const ip = value;
    const ipBig = type === 'ipv4' ? ipv4ToBig(ip)! : ipv6ToBig(ip)!;

    // Feodo Tracker (IPv4 only).
    if (type === 'ipv4') {
      const s = okSnap('feodo');
      const hits = s ? s.data.byIp.get(ip) : undefined;
      if (hits && hits.length) {
        const first = hits[0]!;
        const rest = hits.slice(1).map((e) => `${e.malware ?? 'unknown malware'} on port ${e.port ?? '?'} (${e.status ?? 'status unknown'})`);
        const summary = `Feodo Tracker's botnet C2 IP blocklist (${FEED_META.feodo.url}) lists it as ${article(first.malware ?? 'botnet')} ${first.malware ?? 'botnet'} command-and-control server (${describeFeodoEntry(first)})`
          + (rest.length ? `; it also appears with: ${rest.join('; ')}` : '');
        record('feodo', true, `listed: ${first.malware ?? 'botnet C2'} C2, ${describeFeodoEntry(first)}`, {
          feed: 'feodo', name: FEED_META.feodo.name, url: FEED_META.feodo.url, kind: 'botnet_c2_ip', summary,
          details: { entries: hits.map((e) => ({ ...e })) },
        });
      } else record('feodo', false, s ? `not listed (${s.entries} C2 IPs)` : 'unavailable');
    }

    // Spamhaus DROP (CIDR containment).
    const dropId: FeedId = type === 'ipv4' ? 'spamhaus_drop_v4' : 'spamhaus_drop_v6';
    const drop = okSnap(dropId);
    const range = drop ? findDropRange(drop.data.ranges, ipBig) : null;
    if (range) {
      const summary = `Spamhaus DROP IPv${type === 'ipv4' ? 4 : 6} (${FEED_META[dropId].url}) lists it inside the netblock ${range.cidr} (${range.sblid}${range.rir ? `, ${range.rir}` : ''}), which Spamhaus lists as leased or stolen by spam or cybercrime operations`;
      record(dropId, true, `listed: inside ${range.cidr} (${range.sblid}${range.rir ? `, ${range.rir}` : ''})`, {
        feed: dropId, name: FEED_META[dropId].name, url: FEED_META[dropId].url, kind: 'cidr_block', summary,
        details: { cidr: range.cidr, sblid: range.sblid, rir: range.rir, copyright: drop?.data.copyright ?? null },
      });
    } else record(dropId, false, drop ? `not listed (${drop.entries} netblocks)` : 'unavailable');

    // Plain IPv4 lists.
    if (type === 'ipv4') {
      const plain: Array<{ id: FeedId; kind: string; summary: (url: string) => string }> = [
        { id: 'et_compromised', kind: 'compromised_ip', summary: (u) => `Emerging Threats' compromised-ips list (${u}) lists it as a compromised host` },
        { id: 'cins', kind: 'attack_source_ip', summary: (u) => `CINS Army's ci-badguys list (${u}) lists it among IPs with recent attack activity seen by CINS's Sentinel IPS network` },
        { id: 'blocklistde', kind: 'attack_source_ip', summary: (u) => `blocklist.de's all list (${u}) lists it among IPs reported for attacks on SSH, mail, FTP, web and other services` },
      ];
      for (const p of plain) {
        const s = snaps[p.id] && snaps[p.id]!.status === 'ok' ? (snaps[p.id]!.data as IpSetData) : null;
        const hit = s ? s.set.has(ip) : false;
        if (hit) {
          record(p.id, true, 'listed', { feed: p.id, name: FEED_META[p.id].name, url: FEED_META[p.id].url, kind: p.kind, summary: p.summary(FEED_META[p.id].url), details: { ip } });
        } else record(p.id, false, s ? `not listed (${s.set.size} IPs)` : 'unavailable');
      }
    }

    // Tor exit list: a fact, not a malicious listing.
    const tor = okSnap('tor_exit');
    if (tor) {
      torExit = tor.data.set.has(ip);
      feeds.push(feedReport('tor_exit', tor));
      sources.push({ name: FEED_META.tor_exit.name, status: torExit ? 'listed' : 'not_listed', value: torExit ? `Tor exit node (of ${tor.entries} listed)` : `not a Tor exit node (${tor.entries} listed)`, url: FEED_META.tor_exit.url });
      torSentence = torExit
        ? ` It is also a Tor exit node (listed by the Tor exit list at ${FEED_META.tor_exit.url}; Tor exit membership is anonymity infrastructure and is reported as a fact, not counted as a malicious listing).`
        : ' It is not a Tor exit node.';
    } else {
      const err = snaps['tor_exit']?.error ?? 'feed was not read';
      feeds.push(feedReport('tor_exit', snaps['tor_exit']));
      sources.push({ name: FEED_META.tor_exit.name, status: 'unavailable', value: `unavailable: ${err}`, url: FEED_META.tor_exit.url });
      torSentence = ` The Tor exit list could not be read (${err}), so Tor exit membership was not checked.`;
    }
    for (const id of plan.unavailable) recordUnavailable(id);

    if (checked === 0) throw new LiveUpstreamError(`none of the feeds that index ${type} addresses could be read: ${failures.join('; ')}`);

    const malicious = listings.length > 0;
    const unavailSentence = unavailableSentence(plan.unavailable);
    const failSentence = failedSentence(feeds, plan.unavailable);
    const others = notListedNames;
    let answer: string;
    let brief: string;
    if (malicious) {
      answer = `${ip} is reported as malicious in ${listings.length} of the ${plural(checked, 'malicious-activity feed')} checked: ${listings.map((l) => l.summary).join('; ')}.${torSentence}`
        + (others.length ? ` The other ${plural(others.length, 'feed')} checked did not list it: ${joinAnd(others)}.` : '')
        + `${unavailSentence}${failSentence} Not being listed in a feed is not evidence that an address is safe.`;
      const first = listings[0]!;
      if (listings.length === 1 && first.feed === 'feodo') {
        const e = (first.details.entries as FeodoEntry[])[0]!;
        brief = `Malicious: Feodo lists it as ${e.malware ?? 'botnet'} C2 (${e.status ?? 'status unknown'})`;
      } else if (listings.length === 1 && first.kind === 'cidr_block') {
        brief = `Malicious: inside Spamhaus DROP ${String(first.details.cidr)}`;
      } else if (listings.length === 1 && first.feed === 'et_compromised') {
        brief = 'Malicious: Emerging Threats compromised host';
      } else if (listings.length === 1 && first.feed === 'cins') {
        brief = 'Malicious: listed by CINS Army';
      } else if (listings.length === 1 && first.feed === 'blocklistde') {
        brief = 'Malicious: listed by blocklist.de';
      } else {
        brief = `Malicious: listed by ${plural(listings.length, 'feed')} (${listings.map((l) => l.name.split(' ')[0]).join(', ')})`;
      }
    } else {
      answer = `${ip} is not reported as malicious in the ${plural(checked, 'malicious-activity feed')} checked (${joinAnd(checkedNames)}).${torSentence}${unavailSentence}${failSentence} Not being listed is not a statement that the address is safe.`;
      brief = torExit === true ? `Tor exit; not reported in ${plural(checked, 'malicious feed')}` : torExit === null ? `Not reported in ${plural(checked, 'malicious feed')}; Tor list unavailable` : `Not reported in ${plural(checked, 'malicious feed')}; not a Tor exit`;
    }
    const method = `Type: ${type}. Lookup: exact address match in the IP blocklists and CIDR-range containment in Spamhaus DROP; the Tor exit list is a separate membership test reported as a fact and not counted as a malicious listing. Bulk feeds are fetched on demand with User-Agent "${UA}" and cached in memory (30-60 min; Tor exit list 40 min because the source allows one fetch per 30 min); a feed that fails is listed as unavailable and never as not listed.`
      + ` Malicious-activity feeds read: ${checked}; Tor exit list: ${torExit === null ? 'unavailable' : 'read'}; unavailable sources: ${feeds.filter((f) => f.status === 'unavailable').length}.`;
    return {
      answer, brief: capBrief(brief), indicator: ip, input: parsed.raw, type, malicious, tor_exit: torExit,
      feeds_checked: checked, feeds_unavailable: feeds.filter((f) => f.status === 'unavailable').length,
      listings, sources, feeds, method, read_at: readAt,
    };
  }

  if (type === 'cidr') {
    const id: FeedId = parsed.family === 6 ? 'spamhaus_drop_v6' : 'spamhaus_drop_v4';
    const s = okSnap(id);
    const q = parseCidr(value)!;
    if (s) {
      const overlaps = s.data.ranges.filter((r) => r.start <= q.end && r.end >= q.start);
      if (overlaps.length) {
        const shown = overlaps.slice(0, 5).map((r) => `${r.cidr} (${r.sblid}${r.rir ? `, ${r.rir}` : ''})`);
        const summary = `Spamhaus DROP IPv${parsed.family} (${FEED_META[id].url}) lists ${plural(overlaps.length, 'netblock')} that overlap${overlaps.length === 1 ? 's' : ''} ${value}: ${shown.join(', ')}${overlaps.length > 5 ? ` and ${overlaps.length - 5} more` : ''}; Spamhaus lists DROP netblocks as leased or stolen by spam or cybercrime operations`;
        record(id, true, `overlaps ${plural(overlaps.length, 'listed netblock')}`, {
          feed: id, name: FEED_META[id].name, url: FEED_META[id].url, kind: 'cidr_block', summary,
          details: { overlap_count: overlaps.length, overlaps: overlaps.slice(0, 20).map((r) => ({ cidr: r.cidr, sblid: r.sblid, rir: r.rir })), copyright: s.data.copyright },
        });
      } else record(id, false, `no overlap (${s.entries} netblocks)`);
    } else record(id, false, 'unavailable');
    if (checked === 0) throw new LiveUpstreamError(`none of the feeds that index CIDR blocks could be read: ${failures.join('; ')}`);
    const malicious = listings.length > 0;
    const failSentence = failedSentence(feeds, plan.unavailable);
    const answer = malicious
      ? `${value} overlaps malicious-activity netblocks in the ${plural(checked, 'feed')} checked: ${listings[0]!.summary}.${failSentence} Overlap means part of the queried block is listed, not necessarily all of it.`
      : `${value} does not overlap any of the ${plural(s!.entries ?? 0, 'netblock')} in the ${plural(checked, 'feed')} checked (${joinAnd(checkedNames)}).${failSentence} Not being listed is not a statement that the block is safe.`;
    const brief = malicious ? `Malicious: overlaps Spamhaus DROP ${String((listings[0]!.details.overlaps as Array<{ cidr: string }>)[0]?.cidr ?? '')}` : `No overlap with ${checkedNames[0] ?? 'Spamhaus DROP'}`;
    return {
      answer, brief: capBrief(brief), indicator: value, input: parsed.raw, type, malicious, tor_exit: null,
      feeds_checked: checked, feeds_unavailable: feeds.filter((f) => f.status === 'unavailable').length,
      listings, sources, feeds,
      method: `Type: cidr. Lookup: range-overlap test against the Spamhaus DROP IPv${String(parsed.family ?? 4)} netblock list, fetched on demand and cached 60 min with User-Agent "${UA}". A feed that fails is listed as unavailable and never as not listed.`,
      read_at: readAt,
    };
  }

  if (type === 'domain' || type === 'url') {
    const s = okSnap('openphish');
    const host = parsed.host!;
    // On a shared-hosting suffix (vercel.app, github.io, pages.dev, ...) each subdomain is a separate
    // tenant: a listed subdomain is reported as an observation but does not list the suffix itself.
    const sharedSuffix = isSharedHostingSuffix(host);
    let tenantMatches: HostMatch[] = [];
    if (s) {
      const allMatches = openPhishHostMatches(s.data, host);
      tenantMatches = sharedSuffix ? allMatches.filter((m) => m.match === 'listed_subdomain') : [];
      const hostMatches = sharedSuffix ? allMatches.filter((m) => m.match !== 'listed_subdomain') : allMatches;
      const tenantUrls = tenantMatches.reduce((n, m) => n + m.urls.length, 0);
      const notListedValue = `not listed (${s.entries ?? 0} URLs on ${s.hosts ?? '?'} hosts)`
        + (tenantMatches.length ? `; OpenPhish lists ${plural(tenantUrls, 'live phishing URL')} on ${plural(tenantMatches.length, 'subdomain')} of this shared-hosting suffix (separate tenants, not a listing of the suffix itself)` : '');
      if (type === 'url') {
        const exact = s.data.urls.get(value);
        if (exact) {
          const summary = `OpenPhish's public phishing feed (${FEED_META.openphish.url}) lists this exact URL as a live phishing URL (host ${host})`;
          record('openphish', true, `listed: exact URL (host ${host})`, {
            feed: 'openphish', name: FEED_META.openphish.name, url: FEED_META.openphish.url, kind: 'phishing_url', summary,
            details: { match: 'exact_url', host, listed_url: exact, urls: [exact], url_count: 1 },
          });
        } else if (hostMatches.length) {
          const m = hostMatches[0]!;
          const summary = describeHostMatch(m, host, 'OpenPhish\'s public phishing feed') + `; this exact URL is not among the listed URLs on ${m.listed_host}`;
          record('openphish', true, `listed: ${plural(m.urls.length, 'phishing URL')} on host ${m.listed_host} (this exact URL not listed)`, {
            feed: 'openphish', name: FEED_META.openphish.name, url: FEED_META.openphish.url, kind: 'phishing_url', summary,
            details: { match: 'host_only', host, listed_host: m.listed_host, urls: m.urls.slice(0, 3), url_count: m.urls.length },
          });
        } else record('openphish', false, notListedValue);
      } else {
        if (hostMatches.length) {
          const m = hostMatches[0]!;
          const summary = describeHostMatch(m, host, 'OpenPhish\'s public phishing feed');
          record('openphish', true, `listed: ${plural(m.urls.length, 'phishing URL')} on ${m.listed_host} (${m.match})`, {
            feed: 'openphish', name: FEED_META.openphish.name, url: FEED_META.openphish.url, kind: 'phishing_url', summary,
            details: { match: m.match, host, listed_host: m.listed_host, urls: m.urls.slice(0, 3), url_count: m.urls.length },
          });
        } else record('openphish', false, notListedValue);
      }
    } else record('openphish', false, 'unavailable');
    for (const id of plan.unavailable) recordUnavailable(id);
    if (checked === 0) throw new LiveUpstreamError(`none of the feeds that index ${type === 'domain' ? 'domains' : 'URLs'} could be read: ${failures.join('; ')}`);
    const malicious = listings.length > 0;
    const unavailSentence = unavailableSentence(plan.unavailable);
    const failSentence = failedSentence(feeds, plan.unavailable);
    const what = type === 'url' ? 'URL' : 'domain';
    const tenantUrls = tenantMatches.reduce((n, m) => n + m.urls.length, 0);
    const tenantSentence = tenantMatches.length
      ? ` OpenPhish does list ${plural(tenantUrls, 'live phishing URL')} on ${plural(tenantMatches.length, 'subdomain')} of ${host} (${sampleUrls(tenantMatches.map((m) => m.listed_host), 3)}); those subdomains are separate tenant sites on a shared-hosting suffix, so they are not a listing of ${host} itself.`
      : '';
    const answer = malicious
      ? `${value} is reported as malicious in the ${plural(checked, 'feed')} checked: ${listings.map((l) => l.summary).join('; ')}.${unavailSentence}${failSentence} A listing is the feed's claim about the ${what}; it is not an independent confirmation that the site is malicious today.`
      : `${value} is not reported as malicious in the ${plural(checked, 'feed')} checked (${joinAnd(checkedNames)}${s ? `: ${plural(s.entries ?? 0, 'URL')} on ${s.hosts ?? '?'} hosts` : ''}).${tenantSentence}${unavailSentence}${failSentence} Not being listed is not a statement that the ${what} is safe.`;
    const kind = malicious ? String(listings[0]!.details.match) : '';
    const brief = malicious
      ? (kind === 'exact_url' ? 'Malicious: OpenPhish lists this exact phishing URL'
        : kind === 'subdomain_of_listed' ? 'Malicious: OpenPhish lists phishing URLs on its parent domain'
        : kind === 'listed_subdomain' ? 'Malicious: OpenPhish lists phishing URLs on a subdomain'
        : 'Malicious: OpenPhish lists phishing URLs on this host')
      : tenantMatches.length
        ? `Not listed itself; OpenPhish lists ${plural(tenantUrls, 'phishing URL')} on subdomains`
        : `Not reported in OpenPhish (${plural(checked, 'feed')} checked)`;
    return {
      answer, brief: capBrief(brief), indicator: value, input: parsed.raw, type, malicious, tor_exit: null,
      feeds_checked: checked, feeds_unavailable: feeds.filter((f) => f.status === 'unavailable').length,
      listings, sources, feeds,
      method: `Type: ${type}. Lookup: ${type === 'url' ? 'exact normalised URL match, then host match' : 'host match (the host itself, parent domains, and listed subdomains)'} against the OpenPhish public phishing feed (${FEED_META.openphish.url}), fetched on demand and cached 30 min with User-Agent "${UA}"; a feed that fails is listed as unavailable and never as not listed. Subdomains of a shared-hosting suffix (e.g. vercel.app, github.io, pages.dev) are separate tenant sites: a listed subdomain is reported but does not make the suffix itself malicious. OpenPhish's Terms of Use restrict the public feed to personal, academic or independent research use and require written consent for commercial use.`,
      read_at: readAt,
    };
  }

  if (type === 'sha1') {
    const s = okSnap('sslbl_cert');
    const hit = s ? s.data.bySha1.get(value) : undefined;
    if (hit) {
      const summary = `abuse.ch's SSLBL certificate blacklist (${FEED_META.sslbl_cert.url}) lists this SHA1 fingerprint, added ${hit.listed_at} UTC, listing reason "${hit.reason || 'not given'}"; SSLBL lists SHA1 fingerprints of TLS certificates seen on botnet command-and-control servers, so a hit identifies a certificate fingerprint, not a file hash`;
      record('sslbl_cert', true, `listed: added ${hit.listed_at} UTC, reason ${hit.reason || 'not given'}`, {
        feed: 'sslbl_cert', name: FEED_META.sslbl_cert.name, url: FEED_META.sslbl_cert.url, kind: 'certificate_sha1', summary,
        details: { sha1: value, listed_at: hit.listed_at, reason: hit.reason },
      });
    } else record('sslbl_cert', false, s ? `not listed (${s.entries} certificate SHA1 fingerprints)` : 'unavailable');
    for (const id of plan.unavailable) recordUnavailable(id);
    if (checked === 0) throw new LiveUpstreamError(`none of the feeds that index SHA1 fingerprints could be read: ${failures.join('; ')}`);
    const malicious = listings.length > 0;
    const answer = malicious
      ? `SHA1 ${value} is reported as malicious in the ${plural(checked, 'feed')} checked: ${listings[0]!.summary}.${unavailableSentence(plan.unavailable)}${failedSentence(feeds, plan.unavailable)}`
      : `SHA1 ${value} is not reported as malicious in the ${plural(checked, 'feed')} checked (${joinAnd(checkedNames)}: ${plural(s!.entries ?? 0, 'certificate SHA1 fingerprint')}).${unavailableSentence(plan.unavailable)}${failedSentence(feeds, plan.unavailable)} SSLBL lists only TLS certificate fingerprints seen in botnet C2 traffic, not file hashes, so this is not a statement that the hash is safe.`;
    const brief = malicious ? `Malicious: SSLBL certificate SHA1 (${listings[0]!.details.reason || 'listed'})` : 'Not among SSLBL certificate SHA1 fingerprints';
    return {
      answer, brief: capBrief(brief), indicator: value, input: parsed.raw, type, malicious, tor_exit: null,
      feeds_checked: checked, feeds_unavailable: feeds.filter((f) => f.status === 'unavailable').length,
      listings, sources, feeds,
      method: `Type: sha1. Lookup: exact SHA1 match in the abuse.ch SSLBL certificate blacklist (${FEED_META.sslbl_cert.url}), fetched on demand and cached 30 min with User-Agent "${UA}"; a feed that fails is listed as unavailable and never as not listed.`,
      read_at: readAt,
    };
  }

  if (type === 'cve') {
    const s = okSnap('cisa_kev');
    const hit = s ? s.data.byCve.get(value) : undefined;
    const catalog = s ? `catalog version ${s.data.catalogVersion ?? 'unknown'}, ${plural(s.entries ?? 0, 'entry', 'entries')}${s.data.dateReleased ? `, released ${s.data.dateReleased}` : ''}` : '';
    if (hit) {
      const summary = `the catalog (${FEED_META.cisa_kev.url}; ${catalog}) lists ${hit.cveID}: added ${hit.dateAdded}, ${hit.vendorProject} ${hit.product} ("${hit.vulnerabilityName}")${hit.knownRansomwareCampaignUse === 'Known' ? ', known ransomware campaign use' : ''}; a KEV listing means CISA has evidence the vulnerability has been exploited in the wild, not that any particular organisation was affected`;
      record('cisa_kev', true, `listed: added ${hit.dateAdded}, ${hit.vendorProject} ${hit.product}`, {
        feed: 'cisa_kev', name: FEED_META.cisa_kev.name, url: FEED_META.cisa_kev.url, kind: 'known_exploited_vulnerability', summary,
        details: { ...hit, catalogVersion: s!.data.catalogVersion, dateReleased: s!.data.dateReleased },
      });
    } else record('cisa_kev', false, s ? `not listed (${catalog})` : 'unavailable');
    if (checked === 0) throw new LiveUpstreamError(`the CISA KEV catalog could not be read: ${failures.join('; ')}`);
    const malicious = listings.length > 0;
    const answer = malicious
      ? `${value} is listed in CISA's Known Exploited Vulnerabilities catalog as exploited in the wild: ${listings[0]!.summary}.`
      : `${value} is not listed in CISA's Known Exploited Vulnerabilities catalog (${catalog}) that was checked: CISA does not list it as known to be exploited in the wild. Not being in KEV does not mean the vulnerability has not been exploited.`;
    const brief = malicious ? `In CISA KEV: exploited in the wild (added ${listings[0]!.details.dateAdded})` : `Not in CISA KEV (catalog ${s?.data.catalogVersion ?? 'unknown'})`;
    return {
      answer, brief: capBrief(brief), indicator: value, input: parsed.raw, type, malicious, tor_exit: null,
      feeds_checked: checked, feeds_unavailable: feeds.filter((f) => f.status === 'unavailable').length,
      listings, sources, feeds,
      method: `Type: cve. Lookup: exact CVE id in the CISA Known Exploited Vulnerabilities catalog JSON (${FEED_META.cisa_kev.url}), fetched on demand and cached 60 min with User-Agent "${UA}". For a CVE, malicious means listed in KEV as exploited in the wild.`,
      read_at: readAt,
    };
  }

  if (type === 'actor') {
    const keys = actorLookupKeys(value);
    const feodo = okSnap('feodo');
    const sslbl = okSnap('sslbl_cert');
    if (feodo) {
      const found: FeodoActorGroup[] = [];
      for (const k of keys) for (const g of feodo.data.byActor.get(k) ?? []) if (!found.includes(g)) found.push(g);
      found.sort((a, b) => a.malware.localeCompare(b.malware));
      if (found.length) {
        const total = found.reduce((n, g) => n + g.entries.length, 0);
        const ips = found.flatMap((g) => g.entries.map((e) => e.ip));
        const firsts = found.flatMap((g) => g.entries.map((e) => e.first_seen ?? '')).filter(Boolean).sort();
        const names = found.map((g) => g.malware).join(', ');
        const summary = `Feodo Tracker's botnet C2 IP blocklist (${FEED_META.feodo.url}) carries ${plural(total, 'botnet C2 IP address', 'botnet C2 IP addresses')} attributed to ${names}: ${sampleUrls(ips, 5)}${firsts.length ? ` (first seen ${firsts[0]} to ${firsts[firsts.length - 1]} UTC)` : ''}`;
        record('feodo', true, `attributed IOCs: ${plural(total, 'C2 IP address', 'C2 IP addresses')} labelled ${names}`, {
          feed: 'feodo', name: FEED_META.feodo.name, url: FEED_META.feodo.url, kind: 'attributed_iocs', summary,
          details: { malware: found.map((g) => ({ name: g.malware, entries: g.entries.length, ips: g.entries.slice(0, 20).map((e) => e.ip), first_seen: g.entries.map((e) => e.first_seen).filter(Boolean).sort()[0] ?? null, last_online: g.entries.map((e) => e.last_online).filter(Boolean).sort().slice(-1)[0] ?? null })) },
        });
      } else record('feodo', false, feodo ? `no IOCs attributed to this name (${feodo.entries} C2 IPs labelled by malware family)` : 'unavailable');
    }
    if (sslbl) {
      const hits: Array<{ sha1: string; listed_at: string; reason: string }> = [];
      for (const k of keys) for (const e of sslbl.data.byActor.get(k) ?? []) if (!hits.some((h) => h.sha1 === e.sha1)) hits.push(e);
      hits.sort((a, b) => b.listed_at.localeCompare(a.listed_at) || a.sha1.localeCompare(b.sha1));
      if (hits.length) {
        const reasons = [...new Set(hits.map((h) => h.reason))].sort();
        const summary = `SSLBL's certificate blacklist (${FEED_META.sslbl_cert.url}) carries ${plural(hits.length, 'certificate SHA1 fingerprint')} with listing reason ${reasons.map((r) => `"${r}"`).join(', ')}: ${sampleUrls(hits.map((h) => h.sha1), 3)}`;
        record('sslbl_cert', true, `attributed IOCs: ${plural(hits.length, 'certificate SHA1 fingerprint')} (${reasons.join(', ')})`, {
          feed: 'sslbl_cert', name: FEED_META.sslbl_cert.name, url: FEED_META.sslbl_cert.url, kind: 'attributed_iocs', summary,
          details: { reasons, count: hits.length, sample: hits.slice(0, 5) },
        });
      } else record('sslbl_cert', false, sslbl ? `no IOCs attributed to this name (${sslbl.entries} certificate SHA1 fingerprints labelled by listing reason)` : 'unavailable');
    }
    for (const id of plan.unavailable) recordUnavailable(id);
    if (checked === 0) throw new LiveUpstreamError(`none of the feeds that carry malware-family attributions could be read: ${failures.join('; ')}`);
    const malicious = listings.length > 0;
    const unavailSentence = unavailableSentence(plan.unavailable);
    const failSentence = failedSentence(feeds, plan.unavailable);
    const answer = malicious
      ? `The feeds checked carry IOCs attributed to "${value}": ${listings.map((l) => l.summary).join('; ')}.${unavailSentence}${failSentence} For an actor or malware family name, malicious: true means feeds attribute malicious infrastructure to this name; it is not a claim about any particular campaign, victim or current activity.`
      : `No IOCs attributed to "${value}" appear in the ${plural(checked, 'feed')} checked (${joinAnd(checkedNames)}).${unavailSentence}${failSentence} Not finding attributed IOCs is not a statement that the actor or family is inactive or harmless.`;
    const brief = malicious
      ? `Feeds carry IOCs attributed to this name (${plural(listings.length, 'feed')})`
      : `No attributed IOCs in ${plural(checked, 'feed')} checked`;
    return {
      answer, brief: capBrief(brief), indicator: value, input: parsed.raw, type, malicious, tor_exit: null,
      feeds_checked: checked, feeds_unavailable: feeds.filter((f) => f.status === 'unavailable').length,
      listings, sources, feeds,
      method: `Type: actor. Lookup: malware family name matched case- and punctuation-insensitively (with Feodo Tracker's documented aliases: Emotet/Heodo, QakBot/QuakBot/Qbot, BazarLoader/BazarBackdoor) against Feodo Tracker's malware labels and SSLBL's listing reasons; feeds fetched on demand and cached 30 min with User-Agent "${UA}". For an actor name, malicious is true when the feeds carry IOCs attributed to it. ThreatFox, which carries malware-family attributions, requires an Auth-Key and was not checked.`,
      read_at: readAt,
    };
  }

  // md5 / sha256: the only hash feeds here are MalwareBazaar (needs an Auth-Key) and SSLBL (SHA1 only).
  for (const id of plan.unavailable) recordUnavailable(id);
  throw new LiveUpstreamError(
    `no keyless public feed available here indexes ${type.toUpperCase()} hashes: MalwareBazaar, the abuse.ch hash feed, requires an Auth-Key since 21 Oct 2026 (legacy export HTTP 410, API HTTP 401), and SSLBL lists only SHA1 certificate fingerprints`,
  );
}

/** Failed malicious-activity feeds (the Tor list is reported separately): " Unavailable and not checked: Feodo Tracker botnet C2 IP blocklist: HTTP 503." */
function failedSentence(feeds: FeedReport[], staticIds: UnavailableFeedId[]): string {
  const failed = feeds.filter((f) => f.status === 'unavailable' && f.role === 'malicious' && !staticIds.includes(f.id as UnavailableFeedId));
  if (!failed.length) return '';
  return ` Unavailable and not checked: ${failed.map((f) => `${f.name}: ${f.error}`).join('; ')}.`;
}

/** " Not checked: ThreatFox (abuse.ch): abuse.ch file exports require an Auth-Key since 21 Oct 2026." */
function unavailableSentence(ids: UnavailableFeedId[]): string {
  if (!ids.length) return '';
  return ` Not checked: ${joinAnd(ids.map((id) => UNAVAILABLE[id].name))}: abuse.ch file exports require an Auth-Key since 21 Oct 2026.`;
}

function describeHostMatch(m: HostMatch, host: string, feedLabel: string): string {
  const urls = sampleUrls(m.urls, 3);
  const count = plural(m.urls.length, 'live phishing URL');
  if (m.match === 'exact') return `${feedLabel} (${FEED_META.openphish.url}) lists ${count} on this host: ${urls}`;
  if (m.match === 'subdomain_of_listed') return `${feedLabel} (${FEED_META.openphish.url}) lists ${count} on ${m.listed_host}, the parent domain of the queried host ${host}: ${urls}`;
  return `${feedLabel} (${FEED_META.openphish.url}) lists ${count} on ${m.listed_host}, a subdomain of the queried domain ${host}: ${urls}`;
}

// ---------------------------------------------------------------------------
// The handler
// ---------------------------------------------------------------------------

export interface ThreatInput { indicator?: unknown; query?: unknown; ioc?: unknown; value?: unknown }

/**
 * THREAT_INTELLIGENCE_INDICATOR handler. `input.indicator` is an IP address,
 * domain, URL, MD5/SHA1/SHA256 hash, CVE id or actor/malware family name.
 * Throws LiveInputError (HTTP 400) for an unusable indicator, and
 * LiveUpstreamError (HTTP 502) when no feed that indexes the indicator type
 * could be read.
 */
export async function threatIndicator(input: ThreatInput | string | null | undefined): Promise<ThreatAnswer> {
  let raw: unknown;
  if (typeof input === 'string') raw = input;
  else if (input && typeof input === 'object') raw = input.indicator ?? input.ioc ?? input.query ?? input.value;
  else raw = undefined;
  const parsed = parseIndicator(raw);
  const plan = planFor(parsed);
  const loaded = await Promise.all(plan.ids.map((id) => snapshot(id)));
  const snaps: Record<string, FeedSnapshot> = {};
  plan.ids.forEach((id, i) => { snaps[id] = loaded[i]!; });
  const readAt = new Date().toISOString();
  return evaluateThreat(parsed, snaps, readAt);
}
