/**
 * Cascade dependency map: observed third-party dependencies and shared
 * infrastructure for Australian organisations.
 *
 *   depsLookup(input)   GET|POST /intel/deps/lookup?domain=<domain>     live scan of one domain
 *   depsVendor(input)   GET      /intel/deps/vendor?vendor=<name>       which watched domains show a vendor (latest sweep)
 *   depsShared(input)   GET      /intel/deps/shared?domains=a,b,c       vendors/infrastructure two or more domains share (live)
 *   depsChanges(input)  GET      /intel/deps/changes?since=<iso>        dependencies that appeared or disappeared between sweeps
 *   runSweep(opts)      scans data/deps/au-watchlist.json (bounded concurrency 8) and writes a dated snapshot
 *
 * Evidence tiers and wording (from the 2026-12-23 scout's fingerprint table):
 *   strong  - response header, Set-Cookie, CNAME target, or a <script src>/<link href> tag host
 *             on the homepage HTML -> "uses X"
 *   medium  - inline-script/config token, TXT verification record, SPF include, NS or MX record
 *             -> "observed on the homepage config", "holds an X verification record",
 *                "authorises X to send its mail", "delegates its DNS to X", "routes its mail through X"
 *             (never "uses X")
 *   observation - TLS certificate issuer and the ASN announcing an edge IP: reported as
 *             observations only, never used to attribute a provider.
 *
 * A conditional exposure statement is kept separate from the evidence: "would be
 * exposed if X is unavailable or compromised". Shared infrastructure or a shared
 * vendor is exposure, not evidence of a shared attack or of compromise; this module
 * never claims a domain is impacted - that needs independent evidence it does not have.
 *
 * Sources are keyless and public: Cloudflare DNS-over-HTTPS (Google Public DNS as
 * fallback), the homepage fetched once with a 25 s timeout and an 8 MB cap, the TLS
 * certificate on port 443, and RIPEstat for ASN data (cached by IP). Bot-blocked or
 * failed homepages are reported as "not observable" with the block type, never as
 * "no dependency".
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import tls from 'node:tls';
import { fileURLToPath } from 'node:url';
import { LiveInputError, LiveNotFoundError, LiveUpstreamError, TtlCache } from './common.js';

export const DEPS_UA = 'Truvian intelligence (+https://truvian.xyz)';
export const SNAPSHOT_SCHEMA = 'truvian.cascade.dependency-map.snapshot/1';
export const WATCHLIST_SCHEMA = 'truvian.cascade.dependency-map.watchlist/1';
export const CAVEAT = 'Shared infrastructure or a shared vendor is exposure, not evidence of a shared attack or of compromise.';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '..', '..');
export const DEFAULT_CACHE_DIR = path.join(REPO_ROOT, '.cache', 'deps');
export const DEFAULT_WATCHLIST_PATH = path.join(REPO_ROOT, 'data', 'deps', 'au-watchlist.json');

const HOMEPAGE_TIMEOUT_MS = 25_000;
const MAX_HOMEPAGE_BYTES = 8_000_000;
const MAX_REDIRECTS = 6;
const SWEEP_CONCURRENCY = 8;
const MAX_SHARED_DOMAINS = 10;

export type Tier = 'strong' | 'medium' | 'observation';
export type SignalKind = 'http_header' | 'set_cookie' | 'dns_cname' | 'html_resource' | 'html_text' | 'dns_txt' | 'dns_spf' | 'dns_ns' | 'dns_mx';

export interface DependencySignal {
  provider: string;
  category: string;
  tier: Tier;
  signal: SignalKind;
  /** The exact header, DNS record, cookie name or URL that was observed. */
  evidence: string;
  observed_at: string;
  /** Tier-appropriate wording; "uses X" only for strong signals. */
  wording: string;
  /** True only when the evidence is strong (the wording is then "uses X"). */
  uses: boolean;
}

export interface NetworkObservation {
  kind: 'tls_issuer' | 'ip_asn';
  subject: string;
  evidence: string;
  observed_at: string;
  note: string;
}

export interface HomepageInfo {
  url: string;
  final_url: string | null;
  http_status: number | null;
  bytes: number;
  blocked: boolean;
  block_type: string | null;
  detail: string | null;
}

export interface NotObservable {
  scope: 'homepage HTML';
  block_type: string;
  detail: string;
  note: string;
}

export interface ConditionalExposure {
  provider: string;
  tier: 'strong' | 'medium';
  statement: string;
}

export interface ProviderSummary {
  provider: string;
  category: string;
  tier: 'strong' | 'medium';
  uses: boolean;
  signals: number;
  wording: string;
  evidence: string;
}

export interface SourceEntry {
  name: string;
  url: string;
  status: string;
  detail: string;
}

export interface DomainScan {
  domain: string;
  observed_at: string;
  homepage: HomepageInfo;
  not_observable: NotObservable | null;
  dependencies: DependencySignal[];
  providers: ProviderSummary[];
  observations: NetworkObservation[];
  conditional_exposure: ConditionalExposure[];
  sources: SourceEntry[];
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

// Small counting semaphores: DNS queries, RIPEstat lookups.
const dohSlot = (() => {
  let active = 0;
  const queue: Array<() => void> = [];
  return async function run<T>(fn: () => Promise<T>): Promise<T> {
    if (active >= 14) await new Promise<void>((resolve) => queue.push(resolve));
    active++;
    try {
      return await fn();
    } finally {
      active--;
      const next = queue.shift();
      if (next) next();
    }
  };
})();
const ripestatSlot = (() => {
  let active = 0;
  const queue: Array<() => void> = [];
  return async function run<T>(fn: () => Promise<T>): Promise<T> {
    if (active >= 3) await new Promise<void>((resolve) => queue.push(resolve));
    active++;
    try {
      return await fn();
    } finally {
      active--;
      const next = queue.shift();
      if (next) next();
    }
  };
})();

const HOSTNAME_RE = /^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/;

/** Lower-case hostname from a domain, URL or bare host; throws LiveInputError when unusable. */
export function normalizeDomain(raw: unknown): string {
  let s = String(raw ?? '').trim().toLowerCase();
  if (!s) throw new LiveInputError('domain is required, e.g. bonds.com.au');
  if (s.length > 300) throw new LiveInputError('the domain may be at most 300 characters');
  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
  s = s.split(/[/?#]/, 1)[0] ?? s;
  s = s.replace(/^[^@]*@/, '');
  s = s.replace(/:\d+$/, '');
  s = s.replace(/\.$/, '');
  if (s.startsWith('www.')) s = s.slice(4);
  if (!HOSTNAME_RE.test(s)) throw new LiveInputError(`"${String(raw).slice(0, 60)}" is not a domain name`);
  return s;
}

function joinNames(names: string[], max = 6): string {
  if (!names.length) return 'none';
  if (names.length <= max) return names.length === 1 ? names[0]! : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  return `${names.slice(0, max).join(', ')} and ${names.length - max} more`;
}

function utcStamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toISOString().replace('.000Z', 'Z');
}

function clip(s: string, n: number): string {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
}

const TIER_ORDER: Record<Tier, number> = { strong: 0, medium: 1, observation: 2 };

// ---------------------------------------------------------------------------
// DNS-over-HTTPS
// ---------------------------------------------------------------------------

interface DohAnswer { name?: string; type?: number; TTL?: number; data?: string }
interface DohResult { provider: 'cloudflare' | 'google'; httpStatus: number | null; dnsStatus: number | null; answers: DohAnswer[]; error: string | null }

interface ScanContext {
  cfQueries: number; cfOk: number; cfError: string | null;
  googleQueries: number; googleOk: number; googleError: string | null;
}

const dohCache = new TtlCache<DohResult>(120_000, 6000);

async function dohQuery(ctx: ScanContext | null, name: string, type: string, provider: 'cloudflare' | 'google'): Promise<DohResult> {
  const key = `${provider}|${name}|${type}`;
  const hit = dohCache.get(key);
  if (hit) return hit;
  const url = provider === 'cloudflare'
    ? `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=${encodeURIComponent(type)}`
    : `https://dns.google/resolve?name=${encodeURIComponent(name)}&type=${encodeURIComponent(type)}`;
  if (ctx) { if (provider === 'cloudflare') ctx.cfQueries++; else ctx.googleQueries++; }
  let out: DohResult;
  try {
    out = await dohSlot(async () => {
      const res = await fetch(url, {
        headers: provider === 'cloudflare'
          ? { 'User-Agent': DEPS_UA, accept: 'application/dns-json' }
          : { 'User-Agent': DEPS_UA, accept: 'application/dns-json' },
        signal: AbortSignal.timeout(8_000),
      });
      if (!res.ok) return { provider, httpStatus: res.status, dnsStatus: null, answers: [], error: `HTTP ${res.status}` } as DohResult;
      const j = (await res.json()) as { Status?: number; Answer?: DohAnswer[] };
      const answers = Array.isArray(j.Answer) ? j.Answer.filter((a) => typeof a?.data === 'string') : [];
      return { provider, httpStatus: res.status, dnsStatus: typeof j.Status === 'number' ? j.Status : null, answers, error: null } as DohResult;
    });
  } catch (err) {
    const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    out = { provider, httpStatus: null, dnsStatus: null, answers: [], error: msg.slice(0, 120) };
  }
  if (ctx) {
    if (provider === 'cloudflare') { if (out.error) ctx.cfError = out.error; else ctx.cfOk++; }
    else { if (out.error) ctx.googleError = out.error; else ctx.googleOk++; }
  }
  if (!out.error) dohCache.set(key, out);
  return out;
}

/** Cloudflare first; Google Public DNS when Cloudflare gives no answer (error, non-zero DNS status or empty answer). */
async function dohBoth(ctx: ScanContext, name: string, type: string): Promise<DohAnswer[]> {
  const cf = await dohQuery(ctx, name, type, 'cloudflare');
  if (!cf.error && cf.dnsStatus === 0 && cf.answers.length) return cf.answers;
  const gg = await dohQuery(ctx, name, type, 'google');
  if (!gg.error && gg.dnsStatus === 0 && gg.answers.length) return gg.answers;
  return cf.answers.length ? cf.answers : gg.answers;
}

function unquoteTxt(data: string): string {
  const parts = data.match(/"(?:[^"\\]|\\.)*"/g);
  if (!parts || !data.includes('"')) return data;
  return parts.map((p) => p.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\')).join('');
}

async function cnameChain(ctx: ScanContext, host: string): Promise<{ chain: Array<{ from: string; to: string }>; final: string }> {
  const chain: Array<{ from: string; to: string }> = [];
  let cur = host;
  const seen = new Set<string>([cur]);
  for (let i = 0; i < 10; i++) {
    const ans = await dohBoth(ctx, cur, 'CNAME');
    const c = ans.find((a) => a.type === 5 && a.data);
    if (!c?.data) break;
    const to = c.data.trim().replace(/\.$/, '').toLowerCase();
    if (!to) break;
    chain.push({ from: cur, to });
    if (seen.has(to) || to === cur) break;
    seen.add(to);
    cur = to;
  }
  return { chain, final: cur };
}

const IPV4_RE = /^(?:\d{1,3}\.){3}\d{1,3}$/;

// ---------------------------------------------------------------------------
// Homepage fetch (25 s timeout, 8 MB cap, redirects followed manually so every
// hop's response headers are captured; no attempt is made to get past a block)
// ---------------------------------------------------------------------------

interface Hop { url: string; status: number; headers: Record<string, string[]> }
export interface HomepageFetch {
  requested_url: string;
  final_url: string | null;
  status: number | null;
  hops: Hop[];
  body: string | null;
  bytes: number;
  error_type: string | null;
  error_detail: string | null;
  fetched_at: string;
}

function headersToObject(res: Response): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  res.headers.forEach((v, k) => { (out[k.toLowerCase()] ??= []).push(v); });
  const withCookies = res.headers as Headers & { getSetCookie?: () => string[] };
  if (typeof withCookies.getSetCookie === 'function') {
    const list = withCookies.getSetCookie();
    if (list.length) out['set-cookie'] = list;
  }
  return out;
}

function classifyFetchError(err: unknown): { type: string; detail: string } {
  const e = err as { name?: string; message?: string; cause?: { code?: string; message?: string } };
  const code = String(e?.cause?.code ?? '');
  const msg = String(e?.cause?.message ?? e?.message ?? err);
  if (e?.name === 'TimeoutError' || e?.name === 'AbortError' || /TIMEOUT|ETIMEDOUT/.test(code)) return { type: 'timeout', detail: 'timeout (no HTTP response within 25 s)' };
  if (code === 'ENOTFOUND' || /NXDOMAIN/.test(msg)) return { type: 'dns_nxdomain', detail: 'DNS NXDOMAIN' };
  if (/ERR_TLS|CERT|SELF_SIGNED|UNABLE_TO_VERIFY|ALTNAME/.test(code) || /certificate|altnames/i.test(msg)) return { type: 'tls_error', detail: `TLS certificate or handshake error (${code || msg})`.slice(0, 160) };
  if (/ERR_HTTP2|NGHTTP2/.test(code) || /HTTP2/.test(msg)) return { type: 'network_error', detail: `HTTP/2 protocol error (${code || 'stream reset'})`.slice(0, 160) };
  if (/ECONNREFUSED/.test(code)) return { type: 'network_error', detail: 'connection refused' };
  return { type: 'network_error', detail: `network error (${code || msg})`.slice(0, 160) };
}

async function fetchOnce(requestedUrl: string): Promise<HomepageFetch> {
  const hops: Hop[] = [];
  let cur = requestedUrl;
  const started = new Date().toISOString();
  for (let i = 0; i <= MAX_REDIRECTS; i++) {
    let res: Response;
    try {
      res = await fetch(cur, {
        redirect: 'manual',
        headers: {
          'User-Agent': DEPS_UA,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-AU,en;q=0.9',
        },
        signal: AbortSignal.timeout(HOMEPAGE_TIMEOUT_MS),
      });
    } catch (err) {
      const c = classifyFetchError(err);
      return { requested_url: requestedUrl, final_url: hops.length ? cur : null, status: null, hops, body: null, bytes: 0, error_type: c.type, error_detail: c.detail, fetched_at: started };
    }
    const hdrs = headersToObject(res);
    hops.push({ url: cur, status: res.status, headers: hdrs });
    const loc = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && loc && i < MAX_REDIRECTS) {
      await res.body?.cancel().catch(() => undefined);
      try { cur = new URL(loc, cur).toString(); } catch { break; }
      continue;
    }
    // Read the body with a hard cap; the timeout signal still applies while reading.
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      const reader = res.body?.getReader();
      if (reader) {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!value) continue;
          const room = MAX_HOMEPAGE_BYTES - total;
          if (value.byteLength > room) {
            if (room > 0) { chunks.push(value.subarray(0, room)); total += room; }
            await reader.cancel().catch(() => undefined);
            break;
          }
          chunks.push(value);
          total += value.byteLength;
        }
      }
    } catch (err) {
      const c = classifyFetchError(err);
      return { requested_url: requestedUrl, final_url: cur, status: res.status, hops, body: null, bytes: 0, error_type: c.type, error_detail: c.detail, fetched_at: started };
    }
    const body = chunks.length ? Buffer.concat(chunks).toString('utf8') : '';
    return { requested_url: requestedUrl, final_url: cur, status: res.status, hops, body, bytes: total, error_type: null, error_detail: null, fetched_at: started };
  }
  return { requested_url: requestedUrl, final_url: cur, status: null, hops, body: null, bytes: 0, error_type: 'network_error', error_detail: 'too many redirects', fetched_at: started };
}

const BLOCK_SIGS: Array<{ sig: string; label: string; type: string }> = [
  { sig: 'Just a moment', label: 'Cloudflare challenge page', type: 'cloudflare_challenge' },
  { sig: 'Pardon Our Interruption', label: 'Imperva/Distil "Pardon Our Interruption" challenge page', type: 'imperva_challenge' },
  { sig: 'Human Verification', label: 'CloudFront/AWS WAF "Human Verification" page', type: 'aws_waf_challenge' },
  { sig: 'The request could not be satisfied', label: 'CloudFront 403 error page (WAF/block)', type: 'cloudfront_403' },
  { sig: 'Please enable JS and disable any ad blocker', label: 'DataDome block page', type: 'datadome_block' },
  { sig: 'This store is unavailable', label: 'Shopify store unavailable (404)', type: 'shopify_unavailable' },
  { sig: 'Radware Captcha Page', label: 'Radware Bot Manager challenge page (redirected to validate.perfdrive.com)', type: 'radware_challenge' },
];

// Bot-management hosts that serve a challenge page on a different domain after a redirect.
// Their response headers and cookies belong to the challenge service, not to the site.
const CHALLENGE_REDIRECT_HOSTS: ReadonlyArray<{ re: RegExp; type: string; label: string }> = [
  { re: /(^|\.)perfdrive\.com$/, type: 'radware_challenge', label: 'Radware Bot Manager challenge page (redirected to validate.perfdrive.com)' },
];

function hostnameOf(url: string | null): string | null {
  if (!url) return null;
  try { return new URL(url).hostname.toLowerCase(); } catch { return null; }
}

/** True when the final URL of a fetch is a known bot-challenge host (e.g. validate.perfdrive.com). */
export function isChallengeRedirect(finalUrl: string | null): boolean {
  const h = hostnameOf(finalUrl);
  return h !== null && CHALLENGE_REDIRECT_HOSTS.some((c) => c.re.test(h));
}

interface HomepageOutcome {
  info: HomepageInfo;
  html: string | null;
  hops: Hop[];
  attempts: Array<{ url: string; status: string }>;
}

export function classifyBlock(f: HomepageFetch): { type: string; label: string } | null {
  if (f.body === null) {
    if (f.error_type === 'timeout') return { type: 'timeout', label: 'timeout (no HTTP response)' };
    if (f.error_type === 'dns_nxdomain') return { type: 'dns_nxdomain', label: 'DNS NXDOMAIN' };
    if (f.error_type === 'tls_error') return { type: 'tls_error', label: f.error_detail ?? 'TLS certificate or handshake error' };
    return { type: 'network_error', label: f.error_detail ?? 'network error (no HTTP response)' };
  }
  const finalHost = hostnameOf(f.final_url);
  if (finalHost) {
    const cr = CHALLENGE_REDIRECT_HOSTS.find((c) => c.re.test(finalHost));
    if (cr) return { type: cr.type, label: cr.label };
  }
  const head = f.body.slice(0, 40_000);
  for (const b of BLOCK_SIGS) if (head.includes(b.sig)) return { type: b.type, label: b.label };
  if (f.status !== null && (f.status < 200 || f.status >= 300)) return { type: 'http_error', label: `HTTP ${f.status} (no challenge signature)` };
  if (f.bytes < 8000) return { type: 'small_body', label: `small 2xx body (${f.bytes} bytes) - possibly JS-only or block page` };
  return null;
}

async function fetchHomepage(domain: string): Promise<HomepageOutcome> {
  const attempts: Array<{ url: string; status: string }> = [];
  const wwwUrl = `https://www.${domain}/`;
  const apexUrl = `https://${domain}/`;
  const www = await fetchOnce(wwwUrl);
  attempts.push({ url: wwwUrl, status: www.error_type ? `${www.error_type}: ${www.error_detail}` : `HTTP ${www.status}` });
  const wwwOk = www.error_type === null && www.status !== null && www.status >= 200 && www.status < 300;
  let apex: HomepageFetch | null = null;
  // Fall back to the apex host whenever www did not return 2xx, including when only
  // www.<domain> is NXDOMAIN while <domain> resolves (e.g. lounge.com.au).
  if (!wwwOk) {
    apex = await fetchOnce(apexUrl);
    attempts.push({ url: apexUrl, status: apex.error_type ? `${apex.error_type}: ${apex.error_detail}` : `HTTP ${apex.status}` });
  }
  const primary = wwwOk ? www : (apex ?? www);
  const block = classifyBlock(primary);
  const allHops = [...www.hops, ...(apex ? apex.hops : [])];
  // Headers and cookies from a bot-challenge host (validate.perfdrive.com etc.) are the
  // challenge service's, not the site's: never fingerprint them as the domain's dependencies.
  const hops = allHops.filter((h) => !isChallengeRedirect(h.url));
  // HTML is parsed only for a 2xx response that is not a block/challenge page.
  const html = block === null && primary.body !== null && primary.body.length >= 1500 ? primary.body : null;
  // A challenge redirect URL carries per-visit session tokens (and sometimes a support
  // email) in its query string; keep only origin and path as evidence of the redirect.
  let finalUrl = primary.final_url;
  if (finalUrl && isChallengeRedirect(finalUrl)) {
    try { const u = new URL(finalUrl); finalUrl = `${u.origin}${u.pathname}`; } catch { /* keep as is */ }
  }
  const info: HomepageInfo = {
    url: primary.requested_url,
    final_url: finalUrl,
    http_status: primary.status,
    bytes: primary.bytes,
    blocked: block !== null,
    block_type: block?.type ?? null,
    detail: block?.label ?? null,
  };
  return { info, html, hops, attempts };
}

// ---------------------------------------------------------------------------
// HTML resource extraction (script/link/img/iframe/source/form/meta tag
// attributes, and URL hosts inside inline <script> text)
// ---------------------------------------------------------------------------

const RES_ATTRS: Record<string, string[]> = {
  script: ['src'], link: ['href'], img: ['src', 'srcset', 'data-src', 'data-srcset'], iframe: ['src', 'data-src'],
  source: ['src', 'srcset'], video: ['src', 'poster'], audio: ['src'], embed: ['src'], object: ['data'],
  form: ['action'], input: ['src'], use: ['href', 'xlink:href'], meta: ['content'],
};
const HOST_IN_URL = /(?:https?:)?\/\/([a-zA-Z0-9][a-zA-Z0-9.-]*\.[a-zA-Z]{2,})/g;
const ATTR_RE = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;

export interface ResourceHit {
  count: number;
  example: { tag: string; attr: string; where: 'tag' | 'inline-script'; snippet: string };
}

function parseAttrs(attrText: string): Record<string, string> {
  const out: Record<string, string> = {};
  ATTR_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = ATTR_RE.exec(attrText))) {
    const k = m[1]!.toLowerCase();
    const v = m[2] ?? m[3] ?? m[4] ?? '';
    if (!(k in out)) out[k] = v;
  }
  return out;
}

function hostFromValue(value: string): string | null {
  const v = value.trim();
  if (!v || /^(?:data:|javascript:|mailto:|tel:|#)/i.test(v)) return null;
  HOST_IN_URL.lastIndex = 0;
  const m = HOST_IN_URL.exec(v);
  return m ? m[1]!.toLowerCase().replace(/\.$/, '') : null;
}

export function extractResources(html: string, domain: string): Map<string, ResourceHit> {
  const hosts = new Map<string, ResourceHit>();
  const own = (h: string) => h === domain || h.endsWith(`.${domain}`);
  const add = (host: string | null, tag: string, attr: string, where: 'tag' | 'inline-script', snippet: string) => {
    if (!host || own(host)) return;
    const hit = hosts.get(host);
    if (hit) { hit.count++; return; }
    hosts.set(host, { count: 1, example: { tag, attr, where, snippet: clip(snippet, 180) } });
  };
  // 1. <script> blocks: src attribute is a tag resource; the body is inline script text.
  const scriptRe = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
  const inlineBlocks: string[] = [];
  let sm: RegExpExecArray | null;
  while ((sm = scriptRe.exec(html))) {
    const attrs = parseAttrs(sm[1] ?? '');
    if (attrs.src) add(hostFromValue(attrs.src), 'script', 'src', 'tag', attrs.src);
    if (sm[2]) inlineBlocks.push(sm[2]);
  }
  // 2. Other resource tags, with script bodies removed so JS strings are not read as tags.
  const withoutScripts = html.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, ' ');
  const tagRe = /<(link|img|iframe|source|video|audio|embed|object|form|input|use|meta)\b([^>]*)>/gi;
  let tm: RegExpExecArray | null;
  while ((tm = tagRe.exec(withoutScripts))) {
    const tag = tm[1]!.toLowerCase();
    const attrs = parseAttrs(tm[2] ?? '');
    for (const attr of RES_ATTRS[tag] ?? []) {
      const val = attrs[attr];
      if (!val) continue;
      if (attr === 'srcset' || attr === 'data-srcset') {
        for (const part of val.split(',')) {
          const u = part.trim().split(/\s+/)[0] ?? '';
          add(hostFromValue(u), tag, attr, 'tag', u);
        }
      } else {
        add(hostFromValue(val), tag, attr, 'tag', val);
      }
    }
  }
  // 3. URL hosts inside inline script text.
  for (const text of inlineBlocks) {
    if (!text) continue;
    const re = new RegExp(HOST_IN_URL.source, 'g');
    let im: RegExpExecArray | null;
    while ((im = re.exec(text))) {
      const host = im[1]!.toLowerCase().replace(/\.$/, '');
      if (own(host)) continue;
      const snippet = text.slice(Math.max(0, im.index - 60), im.index + im[0].length + 60).replace(/\s+/g, ' ').trim();
      add(host, 'inline-script', '-', 'inline-script', snippet);
    }
  }
  return hosts;
}

// ---------------------------------------------------------------------------
// TLS certificate and ASN (observations only)
// ---------------------------------------------------------------------------

interface TlsOutcome { ok: boolean; host: string; issuerO: string | null; issuerCN: string | null; subjectO: string | null; subjectCN: string | null; error: string | null }

function tlsLookup(host: string): Promise<TlsOutcome> {
  return new Promise((resolve) => {
    let settled = false;
    const done = (o: TlsOutcome) => { if (!settled) { settled = true; resolve(o); } };
    let sock: tls.TLSSocket;
    try {
      sock = tls.connect({ host, port: 443, servername: host, rejectUnauthorized: true, timeout: 6_000 }, () => {
        const c = sock.getPeerCertificate();
        sock.end();
        if (!c || !c.issuer) return done({ ok: false, host, issuerO: null, issuerCN: null, subjectO: null, subjectCN: null, error: 'empty certificate' });
        const iss = c.issuer as unknown as Record<string, string>;
        const sub = (c.subject ?? {}) as unknown as Record<string, string>;
        done({ ok: true, host, issuerO: iss.O ?? null, issuerCN: iss.CN ?? null, subjectO: sub.O ?? null, subjectCN: sub.CN ?? null, error: null });
      });
      sock.on('timeout', () => { sock.destroy(); done({ ok: false, host, issuerO: null, issuerCN: null, subjectO: null, subjectCN: null, error: 'timeout' }); });
      sock.on('error', (e: Error & { code?: string }) => done({ ok: false, host, issuerO: null, issuerCN: null, subjectO: null, subjectCN: null, error: `${e.code ?? e.name}: ${e.message}`.slice(0, 160) }));
    } catch (err) {
      done({ ok: false, host, issuerO: null, issuerCN: null, subjectO: null, subjectCN: null, error: String(err).slice(0, 160) });
    }
  });
}

interface AsnInfo { ip: string; asn: string; holder: string; prefix: string }

const asnByIp = new TtlCache<AsnInfo | null>(24 * 3600_000, 5000);
const asnHolderByAsn = new TtlCache<string | null>(24 * 3600_000, 1000);
const asnInflight = new Map<string, Promise<AsnInfo | null>>();
const asnHolderInflight = new Map<string, Promise<string | null>>();

/** AS-overview holder for an ASN, shared across concurrent lookups. A failed or empty
 * answer is not cached, so a transient RIPEstat error is retried rather than kept for 24 h. */
async function asnHolderOf(asn: string): Promise<string | null> {
  const cached = asnHolderByAsn.get(asn);
  if (cached !== undefined) return cached;
  const pending = asnHolderInflight.get(asn);
  if (pending) return pending;
  const job = (async (): Promise<string | null> => {
    try {
      const ao = await ripestatJson(`https://stat.ripe.net/data/as-overview/data.json?resource=AS${encodeURIComponent(asn)}`);
      const rawHolder: unknown = ao?.data?.holder;
      const holder = typeof rawHolder === 'string' && rawHolder.trim() ? rawHolder.trim() : null;
      if (holder) asnHolderByAsn.set(asn, holder);
      return holder;
    } catch {
      return null;
    } finally {
      asnHolderInflight.delete(asn);
    }
  })();
  asnHolderInflight.set(asn, job);
  return job;
}

async function ripestatJson(url: string): Promise<any | null> {
  try {
    return await ripestatSlot(async () => {
      const res = await fetch(url, { headers: { 'User-Agent': DEPS_UA, accept: 'application/json' }, signal: AbortSignal.timeout(8_000) });
      if (!res.ok) return null;
      return await res.json();
    });
  } catch {
    return null;
  }
}

async function asnLookup(ip: string): Promise<AsnInfo | null> {
  const cached = asnByIp.get(ip);
  if (cached !== undefined) return cached;
  const pending = asnInflight.get(ip);
  if (pending) return pending;
  const job = (async (): Promise<AsnInfo | null> => {
    try {
      const ni = await ripestatJson(`https://stat.ripe.net/data/network-info/data.json?resource=${encodeURIComponent(ip)}`);
      const asns: unknown = ni?.data?.asns;
      const prefix = String(ni?.data?.prefix ?? '');
      if (!Array.isArray(asns) || !asns.length) { asnByIp.set(ip, null); return null; }
      const asn = String(asns[0]);
      const holder = await asnHolderOf(asn);
      const info: AsnInfo = { ip, asn, holder: holder ?? 'unknown holder', prefix };
      // Only cache a complete answer: if the holder lookup failed, a later call retries it.
      if (holder) asnByIp.set(ip, info);
      return info;
    } catch {
      return null;
    } finally {
      asnInflight.delete(ip);
    }
  })();
  asnInflight.set(ip, job);
  return job;
}

// ---------------------------------------------------------------------------
// Fingerprint rules (ported from the 2026-12-23 scout's validated table)
// ---------------------------------------------------------------------------

type Rule3 = readonly [RegExp, string, string]; // pattern, provider, category
type Rule4 = readonly [RegExp, string, string, Tier];

const HEADER_RULES: ReadonlyArray<readonly [string, RegExp, string, string]> = [
  ['powered-by', /^Shopify$/i, 'Shopify', 'ecommerce platform'],
  ['powered-by', /Oxygen|Hydrogen/i, 'Shopify Hydrogen/Oxygen (headless)', 'ecommerce platform'],
  ['server', /^cloudflare$/i, 'Cloudflare', 'CDN/WAF'],
  ['cf-ray', /.+/, 'Cloudflare', 'CDN/WAF'],
  ['server', /^CloudFront$/i, 'Amazon CloudFront', 'CDN'],
  ['x-amz-cf-id', /.+/, 'Amazon CloudFront', 'CDN'],
  ['via', /cloudfront\.net \(CloudFront\)/i, 'Amazon CloudFront', 'CDN'],
  ['server', /^AkamaiGHost$/i, 'Akamai', 'CDN/WAF'],
  ['akamai-grn', /.+/, 'Akamai', 'CDN/WAF'],
  ['x-akamai-transformed', /.+/, 'Akamai', 'CDN/WAF'],
  ['x-iinfo', /.+/, 'Imperva (Incapsula)', 'WAF/bot defence'],
  ['x-datadome', /protected/i, 'DataDome', 'bot defence'],
  ['server', /^DataDome$/i, 'DataDome', 'bot defence'],
  ['server', /^Vercel$/i, 'Vercel', 'hosting/CDN'],
  ['x-vercel-id', /.+/, 'Vercel', 'hosting/CDN'],
  ['server', /^Netlify$/i, 'Netlify', 'hosting/CDN'],
  ['x-nf-request-id', /.+/, 'Netlify', 'hosting/CDN'],
  ['server', /^AmazonS3$/i, 'Amazon S3 (origin)', 'hosting'],
  ['server', /Microsoft-Azure-Application-Gateway/i, 'Microsoft Azure Application Gateway', 'hosting'],
  ['x-dw-request-base-id', /.+/, 'Salesforce Commerce Cloud (Demandware)', 'ecommerce platform'],
  ['x-powered-by', /^Next\.js$/i, 'Next.js', 'web framework'],
  ['x-powered-by', /Servlet/i, 'Java servlet', 'app server'],
  ['server', /^Webscale$/i, 'Webscale', 'hosting'],
  ['server', /^Microsoft-IIS/i, 'Microsoft IIS', 'web server'],
  ['server', /^Apache/i, 'Apache httpd', 'web server'],
  ['server', /^Varnish$/i, 'Varnish', 'caching server'],
  ['x-served-by', /^cache-/i, 'Fastly', 'CDN'],
  ['x-cache-hits', /.+/, 'Fastly (Varnish)', 'CDN'],
  ['x-nextjs-cache', /.+/, 'Next.js', 'web framework'],
  ['x-amzn-requestid', /.+/, 'AWS API Gateway', 'hosting'],
  ['x-amz-apigw-id', /.+/, 'AWS API Gateway', 'hosting'],
];

const COOKIE_RULES: ReadonlyArray<Rule3> = [
  [/^_shopify_/, 'Shopify', 'ecommerce platform'],
  [/^dwsid$|^dwanonymous_|^dwac_|^dw_dnt$/, 'Salesforce Commerce Cloud (Demandware)', 'ecommerce platform'],
  [/^EPiServer_|^EPiStartUrlKey$|^EPiStateMarker$/, 'Optimizely (Episerver) Commerce', 'ecommerce platform'],
  [/^ARRAffinity/, 'Microsoft Azure App Service', 'hosting'],
  [/^__cf_bm$/, 'Cloudflare Bot Management', 'bot defence'],
  [/^incap_ses_|^visid_incap_/, 'Imperva (Incapsula)', 'WAF/bot defence'],
  [/^datadome$/, 'DataDome', 'bot defence'],
  [/^_pxhd$/, 'PerimeterX (HUMAN)', 'bot defence'],
  [/^_abck$|^bm_sz$/, 'Akamai Bot Manager', 'bot defence'],
  [/^__cq_dnt$|^cqcid$|^cquid$/, 'Cquotient (CQ)', 'personalisation'],
  [/^ConstructorioID_/, 'Constructor.io', 'search/recommendations'],
];

const CNAME_RULES: ReadonlyArray<Rule3> = [
  [/(^|\.)shops\.myshopify\.com$|(^|\.)myshopify\.com$/, 'Shopify', 'ecommerce platform'],
  [/magentocloud\.map\.fastly\.net$/, 'Adobe Commerce Cloud on Fastly', 'ecommerce platform'],
  [/cc-ecdn\.net$/, 'Salesforce Commerce Cloud eCDN', 'ecommerce platform'],
  [/\.cloudfront\.net$/, 'Amazon CloudFront', 'CDN'],
  [/vercel-dns(?:-\d+)?\.com$/, 'Vercel', 'hosting/CDN'],
  [/netlifyglobalcdn\.com$/, 'Netlify', 'hosting/CDN'],
  [/cloudmaestro\.com$/, 'CloudMaestro', 'hosting'],
  [/\.section\.io$|sectionedge\.com$/, 'section.io', 'edge platform'],
  [/incapdns\.net$|impervadns\.net$/, 'Imperva (Incapsula)', 'WAF/bot defence'],
  [/\.cdn\.cloudflare\.net$/, 'Cloudflare', 'CDN'],
  [/edgekey\.net$|akamaiedge\.net$/, 'Akamai', 'CDN'],
  [/map\.fastly\.net$/, 'Fastly', 'CDN'],
  [/neto\.com\.au$/, 'Neto (Maropost Commerce)', 'ecommerce platform'],
  [/dxcloud\.episerver\.net$/, 'Optimizely (Episerver) DXP', 'ecommerce platform'],
];

// NS and MX are DNS records: medium evidence, worded as delegation/routing, never "uses".
const NS_RULES: ReadonlyArray<Rule3> = [
  [/\.akam\.net$/, 'Akamai DNS (akam.net)', 'DNS'],
  [/\.awsdns-\d+\.(com|net|org|co\.uk)$/, 'Amazon Route 53', 'DNS'],
  [/azure-dns\.(com|net|org|info)$/, 'Microsoft Azure DNS', 'DNS'],
  [/\.ns\.cloudflare\.com$/, 'Cloudflare DNS', 'DNS'],
  [/nsone\.net$/, 'NS1 (IBM NS1 Connect)', 'DNS'],
  [/cscdns\.(net|uk)$/, 'CSC Corporate Domains', 'DNS'],
  [/domaincontrol\.com$/, 'GoDaddy DNS', 'DNS'],
  [/markmonitor\.com$/, 'MarkMonitor', 'DNS'],
  [/googledomains\.com$/, 'Google Cloud DNS', 'DNS'],
  [/microsoftonline\.com$/, 'Microsoft 365 DNS', 'DNS'],
  [/cloudns\.net$/, 'ClouDNS', 'DNS'],
  [/domainnetwork\.(com|se)$/, 'DomainNetwork', 'DNS'],
  [/idp365\.net$/, 'idp365.net', 'DNS'],
  [/nameserver\.net\.au$/, 'Nameserver.net.au', 'DNS'],
];

const MX_RULES: ReadonlyArray<Rule3> = [
  [/mail\.protection\.outlook\.com$|^[\w-]+\.outlook\.com$/, 'Microsoft 365 (Exchange Online)', 'email'],
  [/aspmx\.l\.google\.com$|aspmx\d?\.googlemail\.com$|aspmx\d?\.google\.com$/, 'Google Workspace', 'email'],
  [/pphosted\.com$/, 'Proofpoint', 'email security gateway'],
  [/mimecast\.com$/, 'Mimecast', 'email security gateway'],
  [/trendmicro\.com$/, 'Trend Micro Email Security', 'email security gateway'],
  [/mailgun\.org$/, 'Mailgun', 'email sending'],
  [/zoho/i, 'Zoho Mail', 'email'],
  [/cloudflare\.net$|mxrecord\.mx$/, 'Cloudflare Email Routing', 'email routing'],
  [/messagelabs\.com$/, 'Symantec MessageLabs', 'email security gateway'],
];

const SPF_RULES: ReadonlyArray<Rule3> = [
  [/^_spf\.google\.com$|^_spf\.google\.com\.au$/, 'Google Workspace', 'email'],
  [/^shops\.shopify\.com$/, 'Shopify (store email)', 'ecommerce platform'],
  [/^mail\.zendesk\.com$/, 'Zendesk', 'customer support'],
  [/^spf\.mandrillapp\.com$|^servers\.mcsv\.net$|^_spf\.mailersend\.net$/, 'Mailchimp (Mandrill/Mailchimp)', 'email marketing'],
  [/^sendgrid\.net$|^[\w.-]+\.sendgrid\.net$/, 'Twilio SendGrid', 'email sending'],
  [/^amazonses\.com$/, 'Amazon SES', 'email sending'],
  [/^mailgun\.org$|^_spf\.mailgun\.org$|^_spf\.eu\.mailgun\.org$/, 'Mailgun', 'email sending'],
  [/^spf\.gorgias\.com$/, 'Gorgias', 'helpdesk'],
  [/klaviyo\.com$/, 'Klaviyo', 'email/SMS marketing'],
  [/^emarsys\.us$/, 'Emarsys (SAP)', 'email marketing'],
  [/^mktomail\.com$/, 'Adobe Marketo Engage', 'marketing automation'],
  [/^_spf\.salesforce\.com$/, 'Salesforce Marketing Cloud', 'marketing automation'],
  [/^_spf-dc10\.sapsf\.com$/, 'SAP SuccessFactors', 'HR'],
  [/^spf\.protection\.outlook\.com$/, 'Microsoft 365', 'email'],
  [/^spf\.givex\.com$/, 'GiveX', 'gift cards/loyalty'],
  [/exclaimer\.net$/, 'Exclaimer', 'email signatures'],
  [/^spf\.messagelabs\.com$/, 'Symantec MessageLabs', 'email security gateway'],
  [/^_spf\.bigcommerce\.com$/, 'BigCommerce (store email)', 'ecommerce platform'],
  [/^email\.rechargeapps\.com$/, 'Recharge', 'subscriptions'],
  [/hubspotemail\.net$/, 'HubSpot', 'marketing automation'],
  [/trendmicro\.com$/, 'Trend Micro Email Security', 'email security gateway'],
  [/^mail\.zohoanalytics\.com$/, 'Zoho', 'email'],
  [/^spf\.v6send\.net$/, 'V6send', 'email sending'],
  [/^customer\.mailguard\.com\.au$/, 'MailGuard', 'email security gateway'],
  [/^spf\.redpoints\.com$/, 'Red Points', 'brand protection'],
  [/^_spf\.neto\.com\.au$/, 'Neto (Maropost Commerce)', 'ecommerce platform'],
  [/^perception-point\.io$/, 'Perception Point', 'email security gateway'],
  [/^_spf\.powerfront\.com$/, 'Powerfront (Inside)', 'chat'],
  [/^_spf\.atlassian\.net$/, 'Atlassian', 'corporate SaaS'],
  [/^mail1\.nab\.com\.au$|^spf\.homeaffairs\.gov\.au$|^spf\.auspost\.com\.au$|^_spf\.woolworths\.com\.au$|^spf\.woolworths/, 'self-hosted', 'email'],
  [/^mail\.whitefoxboutique|^em\d+\./, 'self-hosted / ESP subdomain (per-brand)', 'email'],
  [/^_spf\.createsend\.com$/, 'Campaign Monitor', 'email marketing'],
  [/^spf\.mailjet\.com$/, 'Mailjet', 'email sending'],
  [/^_spf03\.mykronos\.com$/, 'UKG (Kronos)', 'workforce'],
  [/^_spf\.psm\.knowbe4\.com$/, 'KnowBe4', 'security awareness'],
  [/^icloud\.com$/, 'Apple iCloud', 'email'],
];

// TXT verification keys: medium evidence, worded "holds an X verification record".
const TXT_KEY_RULES: ReadonlyArray<Rule3> = [
  [/^klaviyo-site-verification=/i, 'Klaviyo', 'email/SMS marketing'],
  [/^shopify-verification-code=/i, 'Shopify', 'ecommerce platform'],
  [/^stripe-verification=/i, 'Stripe', 'payments'],
  [/^segment-site-verification=/i, 'Twilio Segment', 'CDP'],
  [/^datadome-domain-verify=/i, 'DataDome', 'bot defence'],
  [/^status-page-domain-verification=/i, 'Atlassian Statuspage', 'corporate SaaS'],
  [/^onetrust-domain-verification=/i, 'OneTrust', 'consent'],
  [/^mixpanel-domain-verify=/i, 'Mixpanel', 'analytics'],
  [/^pendo-domain-verification=/i, 'Pendo', 'analytics'],
  [/^launchdarkly-domain-verification=/i, 'LaunchDarkly', 'feature flags'],
  [/^braze-?/i, 'Braze', 'marketing'],
  [/^knowbe4-site-verification=/i, 'KnowBe4', 'corporate SaaS'],
  [/^successfactors-site-verification=/i, 'SAP SuccessFactors', 'corporate SaaS'],
  [/^sitecore-domain-verification=/i, 'Sitecore', 'corporate SaaS'],
  [/^tiktok-verification=/i, 'TikTok', 'advertising'],
  [/^pinterest-site-verification=/i, 'Pinterest', 'advertising'],
  [/^facebook-domain-verification=/i, 'Meta', 'advertising'],
  [/^atlassian-domain-verification=|^atlassian-sending-domain-verification=/i, 'Atlassian', 'corporate SaaS'],
  [/^MS=|^ms-domain-verification=/i, 'Microsoft 365', 'corporate SaaS'],
  [/^google-site-verification=/i, 'Google', 'corporate SaaS'],
  [/^apple-domain-verification=/i, 'Apple', 'corporate SaaS'],
  [/^anthropic-domain-verification/i, 'Anthropic', 'corporate SaaS'],
  [/^openai-domain-verification/i, 'OpenAI', 'corporate SaaS'],
  [/^cursor-domain-verification/i, 'Cursor', 'corporate SaaS'],
  [/^miro-verification=/i, 'Miro', 'corporate SaaS'],
  [/^figma-domain-verification=/i, 'Figma', 'corporate SaaS'],
  [/^canva-site-verification=/i, 'Canva', 'corporate SaaS'],
  [/^docusign=/i, 'DocuSign', 'corporate SaaS'],
  [/^zoom_verify_/i, 'Zoom', 'corporate SaaS'],
  [/^slack-domain-verification=/i, 'Slack', 'corporate SaaS'],
  [/^zoho-verification=/i, 'Zoho', 'corporate SaaS'],
  [/^twilio-domain-verification=/i, 'Twilio', 'corporate SaaS'],
  [/^smartsheet-site-validation=/i, 'Smartsheet', 'corporate SaaS'],
  [/^cisco-ci-domain-verification=/i, 'Cisco', 'corporate SaaS'],
  [/^paloaltonetworks-site-verification=/i, 'Palo Alto Networks', 'corporate SaaS'],
  [/^teamviewer-sso-verification=/i, 'TeamViewer', 'corporate SaaS'],
  [/^dropbox-domain-verification=/i, 'Dropbox', 'corporate SaaS'],
  [/^notion-domain-verification=/i, 'Notion', 'corporate SaaS'],
  [/^airtable-verification=/i, 'Airtable', 'corporate SaaS'],
  [/^postman-domain-verification=/i, 'Postman', 'corporate SaaS'],
  [/^docker-verification=/i, 'Docker', 'corporate SaaS'],
  [/^mongodb-site-verification=/i, 'MongoDB', 'corporate SaaS'],
  [/^safetyculture-domain-verification=/i, 'SafetyCulture', 'corporate SaaS'],
  [/^hpe-greenlake-domain-verification=/i, 'HPE', 'corporate SaaS'],
  [/^have-i-been-pwned-verification=/i, 'Have I Been Pwned', 'corporate SaaS'],
  [/^jamf-site-verification=/i, 'Jamf', 'corporate SaaS'],
  [/^liveramp-site-verification=/i, 'LiveRamp', 'corporate SaaS'],
  [/^sophos-domain-verification=/i, 'Sophos', 'corporate SaaS'],
  [/^yotpo/i, 'Yotpo', 'reviews/UGC/loyalty'],
];

// Homepage HTML resource hosts. Order matters: first matching rule wins.
const HOST_RULES: ReadonlyArray<Rule3> = [
  [/(^|\.)yotpo\.com$/, 'Yotpo', 'reviews/UGC/loyalty'],
  [/(^|\.)klaviyo\.com$/, 'Klaviyo', 'email/SMS marketing'],
  [/(^|\.)klaviyoforneto\.com$/, 'Klaviyo (Neto integration)', 'email/SMS marketing'],
  [/(^|\.)shopify\.com$|(^|\.)shopifycdn\.com$|(^|\.)shopifysvc\.com$|(^|\.)shopifypreview\.com$|(^|\.)myshopify\.com$/, 'Shopify', 'ecommerce platform/CDN'],
  [/^shop\.app$/, 'Shopify (Shop Pay)', 'wallet/checkout'],
  [/(^|\.)gorgias\.(chat|help|com)$/, 'Gorgias', 'customer support helpdesk'],
  [/(^|\.)gotolstoy\.com$/, 'Tolstoy', 'shoppable video widget'],
  [/(^|\.)searchspring\.(io|net)$/, 'Searchspring', 'site search/merchandising'],
  [/(^|\.)bazaarvoice\.com$/, 'Bazaarvoice', 'ratings & reviews'],
  [/(^|\.)okendo\.(io|reviews)$/, 'Okendo', 'ratings & reviews'],
  [/(^|\.)trustpilot\.(com|net)$/, 'Trustpilot', 'reviews'],
  [/(^|\.)reviews\.(io|co\.uk)$/, 'Reviews.io', 'reviews'],
  [/(^|\.)afterpay\.com(\.au)?$|(^|\.)secure-afterpay\.com\.au$/, 'Afterpay (Block)', 'BNPL payments'],
  [/(^|\.)zipmoney\.com\.au$|(^|\.)zip\.co$/, 'Zip', 'BNPL payments'],
  [/(^|\.)zdassets\.com$|(^|\.)zendesk\.(com|net)$/, 'Zendesk', 'customer support'],
  [/(^|\.)nosto\.com$/, 'Nosto', 'personalisation/search'],
  [/(^|\.)rebuyengine\.com$/, 'Rebuy', 'cart upsell/recommendations'],
  [/(^|\.)shoplift\.ai$/, 'Shoplift', 'A/B testing'],
  [/(^|\.)curalate\.com$/, 'Curalate', 'UGC/shoppable images'],
  [/(^|\.)cquotient\.com$/, 'Cquotient (CQ)', 'personalisation'],
  [/(^|\.)impactcdn\.com$|(^|\.)impact\.com$/, 'impact.com', 'affiliate tracking'],
  [/(^|\.)googletagmanager\.com$/, 'Google Tag Manager', 'tag manager'],
  [/(^|\.)google-analytics\.com$|(^|\.)analytics\.google\.com$/, 'Google Analytics', 'analytics'],
  [/(^|\.)clarity\.ms$/, 'Microsoft Clarity', 'analytics/session replay'],
  [/^bat\.bing\.(com|net)$/, 'Microsoft Advertising (Bing UET)', 'advertising pixel'],
  [/(^|\.)hotjar\.(com|io)$/, 'Hotjar', 'analytics/session replay'],
  [/(^|\.)contentsquare\.net$/, 'Contentsquare', 'analytics'],
  [/(^|\.)newrelic\.com$|(^|\.)nr-data\.net$/, 'New Relic', 'observability/RUM'],
  [/(^|\.)optimizely\.com$/, 'Optimizely', 'experimentation'],
  [/(^|\.)adobedtm\.com$/, 'Adobe Experience Platform Launch (adobedtm)', 'tag manager'],
  [/(^|\.)demdex\.net$/, 'Adobe Audience Manager (demdex)', 'analytics'],
  [/(^|\.)omtrdc\.net$/, 'Adobe Analytics (omtrdc)', 'analytics'],
  [/(^|\.)onetrust\.com$|(^|\.)cookiepro\.com$|(^|\.)cookielaw\.org$/, 'OneTrust (incl. CookiePro)', 'consent management'],
  [/(^|\.)cookiebot\.com$/, 'Cookiebot', 'consent management'],
  [/(^|\.)cookiefirst\.com$/, 'CookieFirst', 'consent management'],
  [/(^|\.)iubenda\.com$/, 'Iubenda', 'consent management'],
  [/(^|\.)userway\.org$/, 'UserWay', 'accessibility'],
  [/(^|\.)typekit\.net$/, 'Adobe Fonts (Typekit)', 'fonts'],
  [/(^|\.)fonts\.googleapis\.com$|(^|\.)fonts\.gstatic\.com$|(^|\.)fonts\.google\.com$/, 'Google Fonts', 'fonts'],
  [/(^|\.)jsdelivr\.net$/, 'jsDelivr', 'public CDN'],
  [/(^|\.)cdnjs\.cloudflare\.com$/, 'cdnjs (Cloudflare)', 'public CDN'],
  [/(^|\.)unpkg\.com$/, 'Unpkg', 'public CDN'],
  [/(^|\.)code\.jquery\.com$/, 'jQuery CDN', 'public CDN'],
  [/(^|\.)ajax\.googleapis\.com$/, 'Google Hosted Libraries', 'public CDN'],
  [/(^|\.)paypal\.com$|(^|\.)paypalobjects\.com$/, 'PayPal', 'payments'],
  [/^pay\.google\.com$/, 'Google Pay', 'wallet/checkout'],
  [/(^|\.)js\.stripe\.com$|(^|\.)stripe\.com$/, 'Stripe', 'payments'],
  [/(^|\.)connect\.facebook\.net$|(^|\.)facebook\.net$/, 'Meta Pixel', 'advertising pixel'],
  [/(^|\.)ct\.pinterest\.com$|(^|\.)s\.pinimg\.com$/, 'Pinterest tag', 'advertising pixel'],
  [/(^|\.)tr\.snapchat\.com$|(^|\.)sc-static\.net$/, 'Snap Pixel', 'advertising pixel'],
  [/(^|\.)analytics\.tiktok\.com$/, 'TikTok Pixel', 'advertising pixel'],
  [/(^|\.)c\.amazon-adsystem\.com$/, 'Amazon Ads', 'advertising'],
  [/(^|\.)googleadservices\.com$|(^|\.)doubleclick\.net$/, 'Google Ads', 'advertising'],
  [/(^|\.)applicationinsights\.azure\.com$|^js\.monitor\.azure\.com$|(^|\.)livediagnostics\.monitor\.azure\.com$/, 'Azure Application Insights', 'observability/RUM'],
  [/(^|\.)ctfassets\.net$/, 'Contentful', 'headless CMS'],
  [/(^|\.)prismic\.io$/, 'Prismic', 'headless CMS'],
  [/(^|\.)sanity\.io$/, 'Sanity', 'headless CMS'],
  [/(^|\.)cloudinary\.com$/, 'Cloudinary', 'image CDN'],
  [/(^|\.)imgix\.net$/, 'Imgix', 'image CDN'],
  [/(^|\.)bambuser\.com$/, 'Bambuser', 'live shopping'],
  [/(^|\.)exponea\.com$/, 'Bloomreach Engagement (Exponea)', 'CDP/marketing'],
  [/(^|\.)cnstrc\.com$/, 'Constructor.io', 'search/recommendations'],
  [/(^|\.)athoscommerce\.(io|net|com)$/, 'Athos Commerce', 'search/recommendations'],
  [/(^|\.)rmp\.rakuten\.com$|(^|\.)rakutenadvertising\.io$/, 'Rakuten Advertising', 'affiliate'],
  [/(^|\.)unbxdapi\.com$/, 'Unbxd', 'site search'],
  [/(^|\.)idio\.episerver\.net$/, 'Optimizely (Episerver) Personalization', 'personalisation'],
  [/(^|\.)tapcart\.com$/, 'Tapcart', 'mobile app builder'],
  [/(^|\.)useamp\.com$/, 'AMP (Back in Stock)', 'back-in-stock notifications'],
  [/(^|\.)shopmy\.us$/, 'ShopMy', 'creator/affiliate'],
  [/(^|\.)refundid\.com$/, 'Refundid', 'instant refunds'],
  [/(^|\.)dashsocial\.com$/, 'Dash Social', 'social media'],
  [/(^|\.)intelligems\.io$/, 'Intelligems', 'A/B testing'],
  [/(^|\.)wknd\.ai$/, 'WKND', 'widget'],
  [/(^|\.)alia-prod\.com$/, 'Alia', 'popup/attribution widget'],
  [/(^|\.)scarabresearch\.com$/, 'Scarab Research', 'recommendations'],
  [/(^|\.)abtasty\.com$/, 'AB Tasty', 'experimentation'],
  [/(^|\.)visualwebsiteoptimizer\.com$/, 'VWO', 'experimentation'],
  [/(^|\.)convertexperiments\.com$/, 'Convert', 'experimentation'],
  [/(^|\.)dynamicyield\.com$/, 'Dynamic Yield', 'personalisation'],
  [/(^|\.)liveperson\.net$/, 'LivePerson', 'chat'],
  [/(^|\.)channel\.io$/, 'Channel.io', 'chat'],
  [/(^|\.)getredo\.com$/, 'Redo', 'returns'],
  [/(^|\.)loopreturns\.com$/, 'Loop Returns', 'returns'],
  [/(^|\.)returngo\.ai$/, 'ReturnGo', 'returns'],
  [/(^|\.)typeform\.com$/, 'Typeform', 'forms'],
  [/(^|\.)hsforms\.net$|(^|\.)hubspot\.com$/, 'HubSpot', 'forms/CRM'],
  [/(^|\.)klarna\.com$/, 'Klarna', 'BNPL payments'],
  [/(^|\.)riskified\.com$/, 'Riskified', 'fraud/chargeback'],
  [/(^|\.)global-e\.com$/, 'Global-e', 'cross-border ecommerce'],
  [/(^|\.)addressfinder\.io$/, 'AddressFinder', 'address autocomplete'],
  [/(^|\.)experianaperture\.io$|(^|\.)edq\.com$|(^|\.)pcapredict\.com$/, 'Experian (EDQ/Address Validation)', 'address validation'],
  [/(^|\.)addtoany\.com$/, 'AddToAny', 'share buttons'],
  [/(^|\.)fontawesome\.com$/, 'Font Awesome', 'icons'],
  [/(^|\.)shgcdn\d*\.com$/, 'Searchanise', 'site search'],
  [/(^|\.)searchanise\.com$/, 'Searchanise', 'site search'],
  [/(^|\.)coveo\.com$/, 'Coveo', 'site search'],
  [/(^|\.)swiftype\.com$/, 'Elastic Site Search (Swiftype)', 'site search'],
  [/(^|\.)kustomer\.com$/, 'Kustomer', 'helpdesk'],
  [/(^|\.)freshdesk\.com$/, 'Freshdesk', 'helpdesk'],
  [/(^|\.)useinsider\.com$/, 'Insider', 'personalisation'],
  [/(^|\.)yougreencolumn\.com$/, 'YouGreenColumn', 'widget'],
  [/(^|\.)inside-graph\.com$/, 'Inside Graph', 'widget'],
  [/(^|\.)bigcommerce\.com$|(^|\.)bc-solutions\.net$/, 'BigCommerce', 'ecommerce platform'],
  [/(^|\.)neto\.com\.au$|(^|\.)netostatic\.com$/, 'Neto (Maropost Commerce)', 'ecommerce platform'],
  [/(^|\.)criteo\.(com|net)$|(^|\.)criteo-partners\.com$/, 'Criteo', 'advertising'],
  [/(^|\.)go-mpulse\.net$/, 'Akamai mPulse', 'RUM'],
  [/(^|\.)akamaized\.net$/, 'Akamai', 'CDN'],
  [/(^|\.)cloudfront\.net$/, 'Amazon CloudFront', 'CDN'],
  [/(^|\.)amazonaws\.com$/, 'Amazon Web Services (S3/API Gateway)', 'hosting'],
  [/(^|\.)azureedge\.net$|(^|\.)azurefd\.net$/, 'Microsoft Azure CDN/Front Door', 'CDN'],
];

function matchRule(rules: ReadonlyArray<Rule3>, value: string): { provider: string; category: string } | null {
  for (const [re, provider, category] of rules) if (re.test(value)) return { provider, category };
  return null;
}

// ---------------------------------------------------------------------------
// Wording
// ---------------------------------------------------------------------------

/** "a X" / "an X" for provider names, e.g. "an Apple verification record". */
function withArticle(name: string): string {
  if (/^one/i.test(name)) return `a ${name}`; // "a OneTrust verification record"
  if (/^(?:[aeiou]|hpe\b)/i.test(name)) return `an ${name}`;
  return `a ${name}`;
}

/** Tier-appropriate wording. "uses X" is produced only for strong signals. */
export function wordingFor(signal: SignalKind, tier: Tier, provider: string): string {
  if (tier === 'observation') return `observation only: ${provider}`;
  if (tier === 'strong') return `uses ${provider}`;
  switch (signal) {
    case 'html_resource':
    case 'html_text': return `observed on the homepage config (${provider})`;
    case 'dns_txt': return `holds ${withArticle(provider)} verification record`;
    case 'dns_spf': return `authorises ${provider} to send its mail`;
    case 'dns_ns': return `delegates its DNS to ${provider}`;
    case 'dns_mx': return `routes its mail through ${provider}`;
    default: return `observed (${provider})`;
  }
}

function sortSignals(sigs: DependencySignal[]): DependencySignal[] {
  return [...sigs].sort((a, b) => TIER_ORDER[a.tier] - TIER_ORDER[b.tier] || a.provider.localeCompare(b.provider) || a.signal.localeCompare(b.signal) || a.evidence.localeCompare(b.evidence));
}

function summarizeProviders(sigs: DependencySignal[]): ProviderSummary[] {
  const by = new Map<string, DependencySignal[]>();
  for (const s of sigs) { if (s.tier === 'observation') continue; (by.get(s.provider) ?? by.set(s.provider, []).get(s.provider)!).push(s); }
  return [...by.entries()].map(([provider, list]) => {
    const sorted = sortSignals(list);
    const top = sorted[0]!;
    const tier: 'strong' | 'medium' = list.some((s) => s.tier === 'strong') ? 'strong' : 'medium';
    return { provider, category: top.category, tier, uses: tier === 'strong', signals: list.length, wording: wordingFor(top.signal, top.tier, provider), evidence: top.evidence };
  }).sort((a, b) => TIER_ORDER[a.tier] - TIER_ORDER[b.tier] || a.provider.localeCompare(b.provider));
}

function buildConditionalExposure(domain: string, homepage: HomepageInfo, sigs: DependencySignal[]): ConditionalExposure[] {
  const providers = summarizeProviders(sigs);
  const out: ConditionalExposure[] = [];
  for (const p of providers) {
    const list = sortSignals(sigs.filter((s) => s.provider === p.provider && s.tier !== 'observation'));
    const top = list[0]!;
    const when = utcStamp(top.observed_at);
    if (p.tier === 'strong') {
      const basis = top.signal === 'html_resource'
        ? `its homepage at ${homepage.url} loaded a resource from ${top.evidence.split(' ')[0]} (${top.evidence}) on ${when}`
        : top.signal === 'dns_cname'
          ? `its DNS record shows ${top.evidence}, pointing the site at ${p.provider} (observed ${when})`
          : top.signal === 'set_cookie'
            ? `its homepage set a ${p.provider} cookie (${top.evidence}) on ${when}`
            : `its homepage response carried ${top.evidence} (observed ${when})`;
      out.push({ provider: p.provider, tier: 'strong', statement: `${domain} would be exposed if ${p.provider} is unavailable or compromised: ${basis}.` });
    } else {
      out.push({ provider: p.provider, tier: 'medium', statement: `${domain} would be exposed if ${p.provider} is unavailable or compromised, to the extent it relies on ${p.provider}; the evidence is medium only (${top.wording}: ${top.evidence}, observed ${when}), not a confirmed runtime dependency.` });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Pure fingerprinting: collected observations -> dependency signals and
// network observations. Exported so tests can feed fixtures without network.
// ---------------------------------------------------------------------------

export interface FingerprintTls { ok: boolean; host: string; issuerO: string | null; issuerCN: string | null; subjectO: string | null; subjectCN: string | null; error: string | null }
export interface FingerprintAsn { ip: string; asn: string; holder: string; prefix: string }
export interface FingerprintInput {
  domain: string;
  observedAt: string;
  /** Response headers from every redirect hop, as [lower-case name, value] pairs (Set-Cookie excluded). */
  headers: Array<[string, string]>;
  cookieNames: string[];
  cnames: Array<{ from: string; to: string }>;
  /** NS host names without the trailing dot. */
  ns: string[];
  /** MX records as returned by DoH ("10 host.example."). */
  mx: string[];
  /** TXT record strings, already unquoted. */
  txt: string[];
  /** Homepage HTML when it was observable and parsed; null when blocked or failed. */
  html: string | null;
  tls: FingerprintTls | null;
  asn: FingerprintAsn[];
}

export function fingerprint(input: FingerprintInput): { dependencies: DependencySignal[]; observations: NetworkObservation[] } {
  const { domain, observedAt } = input;
  const sigs: DependencySignal[] = [];
  const seen = new Set<string>();
  const add = (signal: SignalKind, provider: string, category: string, evidence: string, tier: Tier) => {
    const ev = clip(evidence, 220);
    const key = `${signal}|${provider}|${ev}`;
    if (seen.has(key)) return;
    seen.add(key);
    sigs.push({ provider, category, tier, signal, evidence: ev, observed_at: observedAt, wording: wordingFor(signal, tier, provider), uses: tier === 'strong' });
  };

  // 1. Response headers (every redirect hop) and Set-Cookie names.
  for (const [hk, rx, provider, category] of HEADER_RULES) {
    for (const [k, v] of input.headers) {
      if (k === hk && rx.test(v)) { add('http_header', provider, category, `${k}: ${v}`, 'strong'); break; }
    }
  }
  for (const name of input.cookieNames) {
    const rule = COOKIE_RULES.find(([rx]) => rx.test(name));
    if (rule) add('set_cookie', rule[1], rule[2], `Set-Cookie: ${name}=...`, 'strong');
  }

  // 2. CNAME targets (strong).
  for (const hop of input.cnames) {
    const rule = matchRule(CNAME_RULES, hop.to);
    if (rule) add('dns_cname', rule.provider, rule.category, `${hop.from} CNAME ${hop.to}`, 'strong');
  }

  // 3. NS records (medium: delegation, not "uses").
  for (const raw of input.ns) {
    const host = raw.trim().replace(/\.$/, '').toLowerCase();
    const rule = matchRule(NS_RULES, host);
    if (rule) add('dns_ns', rule.provider, rule.category, `NS ${host}`, 'medium');
  }

  // 4. MX records (medium: mail routing).
  for (const raw of input.mx) {
    const rec = raw.trim();
    const parts = rec.split(/\s+/);
    const host = (parts[parts.length - 1] ?? '').replace(/\.$/, '').toLowerCase();
    const rule = matchRule(MX_RULES, host);
    if (rule) add('dns_mx', rule.provider, rule.category, `MX ${rec}`, 'medium');
  }

  // 5. TXT records: SPF includes (medium: authorises mail) and verification keys (medium: holds a record).
  for (const t of input.txt) {
    if (/^v=spf1/i.test(t)) {
      for (const m of t.matchAll(/include:([^\s]+)/gi)) {
        const inc = m[1]!.toLowerCase();
        const rule = matchRule(SPF_RULES, inc);
        if (rule) add('dns_spf', rule.provider, rule.category, `SPF include:${inc}`, 'medium');
      }
    } else {
      for (const [rx, provider, category] of TXT_KEY_RULES) {
        if (rx.test(t)) { add('dns_txt', provider, category, `TXT ${t}`, 'medium'); break; }
      }
    }
  }

  // 6. Homepage HTML resources: tag attributes (strong) and inline script hosts (medium).
  if (input.html) {
    const hosts = extractResources(input.html, domain);
    for (const [host, hit] of hosts) {
      const rule = matchRule(HOST_RULES, host);
      if (!rule) continue;
      const where = hit.example.where === 'tag' ? 'tag-attribute' : 'inline-script/config';
      const tier: Tier = hit.example.where === 'tag' ? 'strong' : 'medium';
      add('html_resource', rule.provider, rule.category, `${host} x${hit.count} (${where}) e.g. ${hit.example.snippet}`, tier);
    }
    // Yotpo token in homepage HTML/config when no Yotpo script host was seen. A flag
    // that explicitly disables Yotpo (e.g. yotpoStarRatingEnabled:false) is not counted.
    if (!sigs.some((s) => s.provider === 'Yotpo')) {
      const m = /yotpo/i.exec(input.html);
      if (m) {
        const disabled = /["']?yotpo\w*Enabled["']?\s*:\s*false/i.test(input.html);
        const liveToken = /yotpo_app_key|YOTPO_REVIEWS_APP_ID|yotpo-widget-instance|yotpo_pixel|yotpo-bottomLine|yotpo_star_rating/i.test(input.html);
        if (!disabled || liveToken) {
          const snippet = input.html.slice(Math.max(0, m.index - 60), m.index + 80).replace(/\s+/g, ' ').trim();
          add('html_text', 'Yotpo', 'reviews/UGC/loyalty', `token 'yotpo' in homepage HTML: ${snippet}`, 'medium');
        }
      }
    }
  }

  // 7. Observations: TLS issuer and ASN of the edge IP. Never used to attribute a provider.
  const observations: NetworkObservation[] = [];
  const t = input.tls;
  if (t?.ok) {
    observations.push({
      kind: 'tls_issuer',
      subject: t.issuerO ?? t.issuerCN ?? 'unknown issuer',
      evidence: `TLS certificate for ${t.host}:443 issued by O=${t.issuerO ?? 'none'} CN=${t.issuerCN ?? 'none'}; subject O=${t.subjectO ?? 'none'} CN=${t.subjectCN ?? 'none'}`,
      observed_at: observedAt,
      note: 'Observation only: a certificate issuer (for example Let\'s Encrypt) does not identify the hosting or edge provider and is not used to attribute one.',
    });
  }
  const seenAsn = new Set<string>();
  for (const a of input.asn) {
    const subject = `AS${a.asn} ${a.holder}`;
    if (seenAsn.has(subject)) continue;
    seenAsn.add(subject);
    observations.push({
      kind: 'ip_asn',
      subject,
      evidence: `${a.ip} announced by AS${a.asn} ${a.holder}${a.prefix ? ` (prefix ${a.prefix})` : ''}`,
      observed_at: observedAt,
      note: 'Observation only: the network announcing an edge IP does not identify the hosting provider or origin and is not used to attribute one.',
    });
  }
  return { dependencies: sortSignals(sigs), observations };
}

// ---------------------------------------------------------------------------
// One domain scan
// ---------------------------------------------------------------------------

const scanCache = new TtlCache<DomainScan>(10 * 60_000, 500);

export async function scanDomain(rawDomain: string, opts: { cache?: boolean } = {}): Promise<DomainScan> {
  const domain = normalizeDomain(rawDomain);
  if (opts.cache !== false) {
    const hit = scanCache.get(domain);
    if (hit) return hit;
  }
  const observedAt = new Date().toISOString();
  const ctx: ScanContext = { cfQueries: 0, cfOk: 0, cfError: null, googleQueries: 0, googleOk: 0, googleError: null };
  const sources: SourceEntry[] = [];

  // DoH JSON reports NXDOMAIN as RCODE 3 (some resolvers use 2); confirm with the second resolver.
  const isNx = (s: number | null) => s === 2 || s === 3;
  const nsCf = await dohQuery(ctx, domain, 'NS', 'cloudflare');
  let nsStatus: number | null = nsCf.error ? null : nsCf.dnsStatus;
  let nxConfirmed = false;
  if (isNx(nsStatus)) {
    const nsGg = await dohQuery(ctx, domain, 'NS', 'google');
    const ggStatus = nsGg.error ? null : nsGg.dnsStatus;
    if (isNx(ggStatus)) nxConfirmed = true;
    else if (ggStatus === 0 && nsGg.answers.length) nsStatus = 0; // Cloudflare said NXDOMAIN, Google resolved it
  }
  if (nsStatus === null && ctx.cfError && ctx.googleError) {
    throw new LiveUpstreamError(`DNS-over-HTTPS could not be read for ${domain}: Cloudflare ${ctx.cfError}; Google ${ctx.googleError}`);
  }
  if (nxConfirmed) {
    // NXDOMAIN: report as not observable, not as "no dependency".
    const detail = 'DNS NXDOMAIN (the domain does not resolve)';
    sources.push(
      { name: 'Cloudflare DNS-over-HTTPS', url: `https://cloudflare-dns.com/dns-query?name=${domain}&type=NS`, status: `ok (${ctx.cfQueries} ${ctx.cfQueries === 1 ? 'query' : 'queries'})`, detail: 'NS query returned NXDOMAIN' },
      { name: 'Google Public DNS (DoH)', url: `https://dns.google/resolve?name=${domain}&type=NS`, status: `ok (${ctx.googleQueries} ${ctx.googleQueries === 1 ? 'query' : 'queries'})`, detail: 'NS query confirmed NXDOMAIN' },
      { name: 'Homepage', url: `https://www.${domain}/`, status: 'not observable', detail },
    );
    const out: DomainScan = {
      domain,
      observed_at: observedAt,
      homepage: { url: `https://www.${domain}/`, final_url: null, http_status: null, bytes: 0, blocked: true, block_type: 'dns_nxdomain', detail },
      not_observable: { scope: 'homepage HTML', block_type: 'dns_nxdomain', detail, note: 'The domain does not resolve, so nothing could be observed: homepage, DNS records and TLS. This is not a finding of no dependency.' },
      dependencies: [],
      providers: [],
      observations: [],
      conditional_exposure: [],
      sources,
    };
    scanCache.set(domain, out);
    return out;
  }

  // DNS records, CNAME chains, TLS and the homepage are fetched together.
  const [nsAns, mxAns, txtAns, wwwChain, apexChain, homepage, tlsOutcome] = await Promise.all([
    dohBoth(ctx, domain, 'NS'),
    dohBoth(ctx, domain, 'MX'),
    dohBoth(ctx, domain, 'TXT'),
    cnameChain(ctx, `www.${domain}`),
    cnameChain(ctx, domain),
    fetchHomepage(domain),
    tlsLookupOrApex(domain),
  ]);

  // A records of the final www host (apex when www has none), then ASN of each IP.
  const wwwA = await dohBoth(ctx, wwwChain.final, 'A');
  let ips = wwwA.filter((a) => a.type === 1 && a.data && IPV4_RE.test(a.data.trim())).map((a) => a.data!.trim());
  if (!ips.length) {
    const apexA = await dohBoth(ctx, apexChain.final, 'A');
    ips = apexA.filter((a) => a.type === 1 && a.data && IPV4_RE.test(a.data.trim())).map((a) => a.data!.trim());
  }
  ips = [...new Set(ips)].sort();
  const asnInfos = (await Promise.all(ips.slice(0, 4).map((ip) => asnLookup(ip)))).filter((x): x is AsnInfo => x !== null);

  // Collect the raw observed pieces and fingerprint them.
  const headerPairs: Array<[string, string]> = [];
  for (const hop of homepage.hops) {
    for (const [k, vals] of Object.entries(hop.headers)) {
      if (k === 'set-cookie') continue;
      for (const v of vals) headerPairs.push([k, v]);
    }
  }
  const cookieNames: string[] = [];
  for (const hop of homepage.hops) {
    for (const c of hop.headers['set-cookie'] ?? []) {
      const name = c.split(';', 1)[0]!.split('=', 1)[0]!.trim();
      if (name && !cookieNames.includes(name)) cookieNames.push(name);
    }
  }
  const fp = fingerprint({
    domain,
    observedAt,
    headers: headerPairs,
    cookieNames,
    cnames: [...wwwChain.chain, ...apexChain.chain],
    ns: nsAns.filter((a) => a.type === 2 && a.data).map((a) => a.data!.trim()),
    mx: mxAns.filter((a) => a.type === 15 && a.data).map((a) => a.data!.trim()),
    txt: txtAns.filter((a) => a.type === 16 && a.data).map((a) => unquoteTxt(a.data!)),
    html: homepage.html,
    tls: tlsOutcome,
    asn: asnInfos,
  });

  // 8. Sources, each with its own status and URL.
  sources.push({
    name: 'Cloudflare DNS-over-HTTPS',
    url: `https://cloudflare-dns.com/dns-query?name=${domain}&type=NS`,
    status: ctx.cfQueries ? (ctx.cfOk ? `ok (${ctx.cfOk} of ${ctx.cfQueries} queries)` : `failed (${ctx.cfError ?? 'no answer'})`) : 'not used',
    detail: 'primary resolver for NS, MX, TXT, CNAME and A records',
  });
  sources.push({
    name: 'Google Public DNS (DoH)',
    url: `https://dns.google/resolve?name=${domain}&type=NS`,
    status: ctx.googleQueries ? (ctx.googleOk ? `ok (${ctx.googleOk} of ${ctx.googleQueries} fallback queries)` : `failed (${ctx.googleError ?? 'no answer'})`) : 'not used (Cloudflare answered)',
    detail: 'second resolver, used only when Cloudflare returned no answer',
  });
  for (const at of homepage.attempts) {
    sources.push({ name: 'Homepage', url: at.url, status: at.status, detail: at.url === homepage.info.url ? (homepage.info.blocked ? `not observable: ${homepage.info.detail}` : `HTML parsed, ${homepage.info.bytes} bytes`) : 'fallback fetch after the www host did not return 2xx' });
  }
  sources.push({
    name: 'TLS certificate',
    url: `tls://${tlsOutcome.host}:443`,
    status: tlsOutcome.ok ? 'ok' : `failed (${tlsOutcome.error ?? 'handshake failed'})`,
    detail: tlsOutcome.ok ? `issuer O=${tlsOutcome.issuerO ?? 'none'} CN=${tlsOutcome.issuerCN ?? 'none'} (observation only)` : 'observation only; no attribution made',
  });
  for (const a of asnInfos) {
    sources.push({ name: 'RIPEstat network-info', url: `https://stat.ripe.net/data/network-info/data.json?resource=${a.ip}`, status: 'ok', detail: `${a.ip} -> AS${a.asn}, prefix ${a.prefix || 'unknown'}` });
    sources.push({ name: 'RIPEstat as-overview', url: `https://stat.ripe.net/data/as-overview/data.json?resource=AS${a.asn}`, status: 'ok', detail: a.holder });
  }
  if (!asnInfos.length) {
    sources.push({ name: 'RIPEstat', url: `https://stat.ripe.net/data/network-info/data.json?resource=${ips[0] ?? domain}`, status: ips.length ? 'no ASN returned' : 'no A record to look up', detail: 'ASN is an observation only' });
  }

  const dependencies = fp.dependencies;
  const observations = fp.observations;
  const notObservable: NotObservable | null = homepage.info.blocked
    ? {
      scope: 'homepage HTML',
      block_type: homepage.info.block_type ?? 'unknown',
      detail: homepage.info.detail ?? 'homepage not observable',
      note: `Homepage HTML was not observable (${homepage.info.detail ?? 'blocked'}); HTML-based signals (script/link tags, inline config) were not checked. This is not a finding of no dependency.`,
    }
    : null;

  const out: DomainScan = {
    domain,
    observed_at: observedAt,
    homepage: homepage.info,
    not_observable: notObservable,
    dependencies,
    providers: summarizeProviders(dependencies),
    observations,
    conditional_exposure: buildConditionalExposure(domain, homepage.info, dependencies),
    sources,
  };
  scanCache.set(domain, out);
  return out;
}

/** TLS on www.<domain>, falling back to the apex host when the www handshake fails. */
async function tlsLookupOrApex(domain: string): Promise<TlsOutcome> {
  const www = await tlsLookup(`www.${domain}`);
  if (www.ok) return www;
  const apex = await tlsLookup(domain);
  return apex.ok ? apex : www;
}

// ---------------------------------------------------------------------------
// Watchlist and snapshots
// ---------------------------------------------------------------------------

export interface WatchlistEntry { domain: string; name: string; sector: string; note?: string }
export interface Watchlist { schema: string; updated: string; note?: string; domains: WatchlistEntry[] }

export async function loadWatchlist(watchlistPath: string = DEFAULT_WATCHLIST_PATH): Promise<Watchlist> {
  let raw: string;
  try {
    raw = await fs.readFile(watchlistPath, 'utf8');
  } catch (err) {
    throw new LiveUpstreamError(`watchlist could not be read at ${watchlistPath}: ${err instanceof Error ? err.message : String(err)}`);
  }
  let parsed: Watchlist;
  try {
    parsed = JSON.parse(raw) as Watchlist;
  } catch (err) {
    throw new LiveUpstreamError(`watchlist at ${watchlistPath} is not valid JSON: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!Array.isArray(parsed.domains) || !parsed.domains.length) throw new LiveUpstreamError(`watchlist at ${watchlistPath} has no domains`);
  return parsed;
}

export interface SnapshotDomain {
  domain: string;
  name: string | null;
  sector: string | null;
  observed_at: string;
  homepage: HomepageInfo;
  not_observable: NotObservable | null;
  dependencies: DependencySignal[];
  observations: NetworkObservation[];
  conditional_exposure: ConditionalExposure[];
}

export interface Snapshot {
  schema: string;
  captured_at: string;
  duration_ms: number;
  watchlist_size: number;
  failed_domains: Array<{ domain: string; error: string }>;
  domains: Record<string, SnapshotDomain>;
}

export function cacheDirOf(cacheDir?: string): string {
  return cacheDir ?? process.env.DEPS_CACHE_DIR ?? DEFAULT_CACHE_DIR;
}

async function listSnapshotFiles(cacheDir: string): Promise<Array<{ file: string; path: string }>> {
  let names: string[];
  try {
    names = await fs.readdir(cacheDir);
  } catch {
    return [];
  }
  return names
    .filter((n) => /^snapshot-.*\.json$/.test(n))
    .sort()
    .map((n) => ({ file: n, path: path.join(cacheDir, n) }));
}

export async function listSnapshots(cacheDir?: string): Promise<Array<{ path: string; captured_at: string; snapshot: Snapshot }>> {
  const dir = cacheDirOf(cacheDir);
  const files = await listSnapshotFiles(dir);
  const out: Array<{ path: string; captured_at: string; snapshot: Snapshot }> = [];
  for (const f of files) {
    try {
      const snap = JSON.parse(await fs.readFile(f.path, 'utf8')) as Snapshot;
      if (snap && typeof snap.captured_at === 'string' && snap.domains && typeof snap.domains === 'object') out.push({ path: f.path, captured_at: snap.captured_at, snapshot: snap });
    } catch {
      // A corrupt or half-written snapshot is skipped; the others still count.
    }
  }
  out.sort((a, b) => a.captured_at.localeCompare(b.captured_at) || a.path.localeCompare(b.path));
  return out;
}

// ---------------------------------------------------------------------------
// runSweep
// ---------------------------------------------------------------------------

export interface SweepOptions {
  cacheDir?: string;
  watchlistPath?: string;
  concurrency?: number;
  /** Restrict the sweep to these domains (they must be in the watchlist unless watchlistPath is omitted). */
  domains?: string[];
  log?: (line: string) => void;
}

export interface SweepSummary {
  snapshot_path: string;
  captured_at: string;
  duration_ms: number;
  domains_scanned: number;
  failed_domains: Array<{ domain: string; error: string }>;
  observable_domains: number;
  not_observable_domains: number;
  domains_with_strong_evidence: number;
  signals: { strong: number; medium: number; observations: number };
  watchlist_size: number;
  answer: string;
}

/** Scan the watchlist with bounded concurrency (default 8) and write a dated snapshot JSON, keeping earlier snapshots. */
export async function runSweep(opts: SweepOptions = {}): Promise<SweepSummary> {
  const started = Date.now();
  const capturedAt = new Date().toISOString();
  const cacheDir = cacheDirOf(opts.cacheDir);
  await fs.mkdir(cacheDir, { recursive: true });
  const watchlist = await loadWatchlist(opts.watchlistPath ?? DEFAULT_WATCHLIST_PATH);
  let entries = watchlist.domains;
  if (opts.domains?.length) {
    const wanted = new Set(opts.domains.map((d) => normalizeDomain(d)));
    entries = entries.filter((e) => wanted.has(e.domain));
    if (!entries.length) throw new LiveInputError('none of the requested domains are in the watchlist');
  }
  const concurrency = Math.max(1, Math.min(32, opts.concurrency ?? SWEEP_CONCURRENCY));
  const results: Array<{ entry: WatchlistEntry; scan: DomainScan | null; error: string | null }> = new Array(entries.length);
  let next = 0;
  const worker = async () => {
    for (;;) {
      const i = next++;
      if (i >= entries.length) return;
      const entry = entries[i]!;
      try {
        const scan = await scanDomain(entry.domain, { cache: false });
        results[i] = { entry, scan, error: null };
        opts.log?.(`[deps] ${entry.domain} ${scan.homepage.blocked ? `not observable (${scan.homepage.block_type})` : 'observable'}: ${scan.dependencies.length} signals`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        results[i] = { entry, scan: null, error: msg };
        opts.log?.(`[deps] ${entry.domain} FAILED: ${msg}`);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, entries.length) }, () => worker()));

  const domains: Record<string, SnapshotDomain> = {};
  let observable = 0, notObservable = 0, strongDomains = 0;
  let strong = 0, medium = 0, obs = 0;
  for (const r of results) {
    if (!r || !r.scan) continue;
    const s = r.scan;
    const rec: SnapshotDomain = {
      domain: r.entry.domain,
      name: r.entry.name ?? null,
      sector: r.entry.sector ?? null,
      observed_at: s.observed_at,
      homepage: s.homepage,
      not_observable: s.not_observable,
      dependencies: s.dependencies,
      observations: s.observations,
      conditional_exposure: s.conditional_exposure,
    };
    domains[r.entry.domain] = rec;
    if (s.homepage.blocked) notObservable++; else observable++;
    if (s.dependencies.some((d) => d.tier === 'strong')) strongDomains++;
    for (const d of s.dependencies) { if (d.tier === 'strong') strong++; else if (d.tier === 'medium') medium++; }
    obs += s.observations.length;
  }
  const ordered: Record<string, SnapshotDomain> = {};
  for (const k of Object.keys(domains).sort()) ordered[k] = domains[k]!;
  const failedDomains = results.filter((r) => r && !r.scan).map((r) => ({ domain: r.entry.domain, error: r.error ?? 'scan failed' })).sort((a, b) => a.domain.localeCompare(b.domain));
  const durationMs = Date.now() - started;
  const snapshot: Snapshot = { schema: SNAPSHOT_SCHEMA, captured_at: capturedAt, duration_ms: durationMs, watchlist_size: watchlist.domains.length, failed_domains: failedDomains, domains: ordered };
  const stamp = capturedAt.replace(/[:.]/g, '-');
  const file = path.join(cacheDir, `snapshot-${stamp}.json`);
  const tmp = `${file}.tmp-${process.pid}`;
  await fs.writeFile(tmp, `${JSON.stringify(snapshot)}\n`, 'utf8');
  await fs.rename(tmp, file);
  const scanned = Object.keys(ordered).length;
  const summary: SweepSummary = {
    snapshot_path: file,
    captured_at: capturedAt,
    duration_ms: durationMs,
    domains_scanned: scanned,
    failed_domains: failedDomains,
    observable_domains: observable,
    not_observable_domains: notObservable,
    domains_with_strong_evidence: strongDomains,
    signals: { strong, medium, observations: obs },
    watchlist_size: watchlist.domains.length,
    answer: `Sweep of ${scanned} watched Australian domains finished at ${utcStamp(capturedAt)} in ${(durationMs / 1000).toFixed(1)} s: ${observable} homepages were observable and ${notObservable} were not observable (blocked or failed; HTML-based signals not checked for those); ${strongDomains} domains showed at least one strong dependency signal (${strong} strong signals, ${medium} medium signals, ${obs} observations)${failedDomains.length ? `; ${failedDomains.length} domain(s) could not be scanned (${failedDomains.map((f) => f.domain).join(', ')})` : ''}. Snapshot saved to ${file}. ${CAVEAT}`,
  };
  return summary;
}

// ---------------------------------------------------------------------------
// depsLookup
// ---------------------------------------------------------------------------

function inputString(input: Record<string, unknown>, keys: string[]): string {
  for (const k of keys) {
    const v = input[k];
    if (typeof v === 'string' && v.trim()) return v.trim();
    if (Array.isArray(v) && typeof v[0] === 'string' && v[0].trim()) return v[0].trim();
  }
  return '';
}

export async function depsLookup(input: Record<string, unknown>): Promise<Record<string, unknown>> {
  const raw = inputString(input ?? {}, ['domain', 'host', 'q', 'query', 'url']);
  if (!raw) throw new LiveInputError('domain is required, e.g. domain=bonds.com.au');
  const domain = normalizeDomain(raw);
  const scan = await scanDomain(domain);
  let watch: WatchlistEntry | null = null;
  try {
    const wl = await loadWatchlist();
    watch = wl.domains.find((d) => d.domain === domain) ?? null;
  } catch { watch = null; }

  const providers = scan.providers;
  const strongP = providers.filter((p) => p.tier === 'strong');
  const mediumP = providers.filter((p) => p.tier === 'medium');
  const when = utcStamp(scan.observed_at);
  const hp = scan.homepage;
  const parts: string[] = [];
  if (strongP.length) parts.push(`uses ${joinNames(strongP.map((p) => p.provider))} on strong evidence`);
  else parts.push('no third-party dependency was observed with strong evidence');
  if (mediumP.length) parts.push(`${mediumP.length}${strongP.length ? ' more' : ''} ${mediumP.length === 1 ? 'provider is' : 'providers are'} supported by medium evidence only (${joinNames(mediumP.map((p) => p.provider))})`);
  let answer = `${domain}${watch ? ` (${watch.name})` : ''}: ${parts.join('; ')}. `;
  if (hp.block_type === 'dns_nxdomain') {
    answer += `The domain does not resolve (DNS NXDOMAIN), so no homepage, DNS-based dependencies or certificate could be observed; this is not a finding of no dependency. `;
    answer += `Checked on ${when} (UTC) with Cloudflare DNS-over-HTTPS and Google Public DNS as fallback. ${CAVEAT}`;
  } else {
    if (hp.blocked) {
      answer += `The homepage HTML was not observable (${hp.detail}); HTML-based dependencies could not be checked, and this is not a finding of no dependency. `;
    } else {
      answer += `The homepage at ${hp.final_url ?? hp.url} returned HTTP ${hp.http_status} (${hp.bytes} bytes) and was parsed. `;
    }
    answer += `Observed on ${when} (UTC) from the homepage, DNS-over-HTTPS records (Cloudflare primary, Google Public DNS fallback), the TLS certificate on port 443 and RIPEstat ASN data; ${scan.sources.length} source checks, ${scan.dependencies.length} dependency signals and ${scan.observations.length} observations in total. ${CAVEAT}`;
  }
  const brief = clip(`${domain}: ${strongP.length} strong, ${mediumP.length} medium${hp.blocked ? ', HTML not observable' : ''}`, 80);

  return {
    answer,
    brief,
    domain,
    organisation: watch?.name ?? null,
    sector: watch?.sector ?? null,
    in_watchlist: !!watch,
    observed_at: scan.observed_at,
    homepage: scan.homepage,
    not_observable: scan.not_observable,
    dependencies: scan.dependencies,
    providers,
    observations: scan.observations,
    conditional_exposure: scan.conditional_exposure,
    caveat: CAVEAT,
    sources: scan.sources,
    method: 'one live scan: DNS-over-HTTPS (Cloudflare primary, Google fallback) for NS, MX, TXT, CNAME and A records; one homepage fetch (25 s timeout, 8 MB cap, redirects followed, no attempt to pass a bot block); TLS certificate issuer and RIPEstat ASN as observations only. Strong = response header, Set-Cookie, CNAME target or <script src>/<link href> tag host -> "uses X"; medium = inline script/config token, TXT verification record, SPF include, NS or MX record -> never "uses X". Conditional exposure is kept separate from evidence, and no finding of impact is produced: that would need independent evidence this capability does not have.',
    read_at: new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------------
// depsVendor
// ---------------------------------------------------------------------------

function normName(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9.]+/g, ' ').trim();
}

function vendorMatches(provider: string, q: string): boolean {
  const p = normName(provider);
  if (p === q) return true;
  if (p.startsWith(`${q} `) || p.startsWith(`${q} (`)) return true;
  return false;
}

export async function depsVendor(input: Record<string, unknown>): Promise<Record<string, unknown>> {
  const raw = inputString(input ?? {}, ['vendor', 'name', 'provider', 'q', 'query']);
  if (!raw) throw new LiveInputError('vendor is required, e.g. vendor=yotpo');
  if (raw.length > 80) throw new LiveInputError('vendor may be at most 80 characters');
  const q = normName(raw);
  if (!q) throw new LiveInputError('vendor is required, e.g. vendor=yotpo');
  const snaps = await listSnapshots();
  if (!snaps.length) throw new LiveNotFoundError(`no sweep snapshot exists in ${cacheDirOf()}; run runSweep() (src/scripts/sweep-deps.ts) first`);
  const latest = snaps[snaps.length - 1]!;
  const snap = latest.snapshot;
  const allProviders = new Set<string>();
  for (const d of Object.values(snap.domains)) for (const dep of d.dependencies ?? []) if (dep.tier !== 'observation') allProviders.add(dep.provider);
  const matchedProviders = [...allProviders].filter((p) => vendorMatches(p, q)).sort();

  interface VendorDomain {
    domain: string; name: string | null; sector: string | null; homepage_blocked: boolean; block_type: string | null;
    signals: Array<{ provider: string; tier: 'strong' | 'medium'; signal: string; evidence: string; observed_at: string; wording: string }>;
  }
  const strongDomains: VendorDomain[] = [];
  const mediumOnlyDomains: VendorDomain[] = [];
  const notObservableWithoutMatch: Array<{ domain: string; name: string | null; block_type: string | null }> = [];
  let blockedTotal = 0;
  for (const domain of Object.keys(snap.domains).sort()) {
    const d = snap.domains[domain]!;
    const blocked = !!d.not_observable;
    if (blocked) blockedTotal++;
    const hits = (d.dependencies ?? []).filter((dep) => dep.tier !== 'observation' && vendorMatches(dep.provider, q));
    const strongHits = hits.filter((h) => h.tier === 'strong');
    const mediumHits = hits.filter((h) => h.tier === 'medium');
    const mk = (list: DependencySignal[]) => list
      .sort((a, b) => TIER_ORDER[a.tier] - TIER_ORDER[b.tier] || a.provider.localeCompare(b.provider) || a.signal.localeCompare(b.signal) || a.evidence.localeCompare(b.evidence))
      .map((h) => ({ provider: h.provider, tier: h.tier as 'strong' | 'medium', signal: h.signal, evidence: h.evidence, observed_at: h.observed_at, wording: h.wording }));
    if (strongHits.length) strongDomains.push({ domain, name: d.name ?? null, sector: d.sector ?? null, homepage_blocked: blocked, block_type: d.homepage?.block_type ?? null, signals: mk(strongHits) });
    else if (mediumHits.length) mediumOnlyDomains.push({ domain, name: d.name ?? null, sector: d.sector ?? null, homepage_blocked: blocked, block_type: d.homepage?.block_type ?? null, signals: mk(mediumHits) });
    else if (blocked) notObservableWithoutMatch.push({ domain, name: d.name ?? null, block_type: d.homepage?.block_type ?? null });
  }
  const label = matchedProviders.length === 1 ? matchedProviders[0]! : raw.trim();
  const total = Object.keys(snap.domains).length;
  const when = utcStamp(snap.captured_at);
  let answer: string;
  if (!matchedProviders.length) {
    answer = `No watched domain showed strong or medium evidence of ${raw.trim()} in the sweep captured at ${when}: none of the ${total} scanned domains matched any observed provider (${allProviders.size} providers were observed across the sweep). ${blockedTotal} domains were not observable for homepage HTML, so a dependency cannot be ruled out for them. ${CAVEAT}`;
  } else {
    const sList = strongDomains.map((d) => d.domain);
    const mList = mediumOnlyDomains.map((d) => d.domain);
    answer = `In the sweep captured at ${when}, ${strongDomains.length} of ${total} watched domains showed strong evidence that they use ${label}${matchedProviders.length > 1 ? ` (matched providers: ${matchedProviders.join(', ')})` : ''}${sList.length ? `: ${joinNames(sList, 8)}` : ''}. `;
    answer += mediumOnlyDomains.length
      ? `${mediumOnlyDomains.length}${strongDomains.length ? ' more' : ''} showed only medium evidence (${joinNames(mList, 8)}), such as an inline script/config token or a DNS verification record; that is recorded with medium wording such as "observed on the homepage config", never as "uses ${label}". `
      : `No domain showed only medium evidence of ${label}. `;
    answer += `${blockedTotal} of ${total} domains were not observable for homepage HTML (blocked or failed); ${notObservableWithoutMatch.length} of those had no other ${label} signal, so a dependency cannot be ruled out for them. `;
    answer += `Strong evidence is a response header, cookie, CNAME target or <script src>/<link href> tag host observed on the domain's homepage at the sweep time; the evidence string for each domain is listed. ${CAVEAT}`;
  }
  const brief = clip(`${label}: ${strongDomains.length} strong, ${mediumOnlyDomains.length} medium of ${total} (${when.slice(0, 10)})`, 80);
  return {
    answer,
    brief,
    vendor: raw.trim(),
    matched_providers: matchedProviders,
    sweep: { captured_at: snap.captured_at, snapshot_file: path.basename(latest.path), domains_scanned: total, observable_domains: total - blockedTotal, not_observable_domains: blockedTotal },
    strong_domains: strongDomains,
    medium_only_domains: mediumOnlyDomains,
    counts: { strong_domains: strongDomains.length, medium_only_domains: mediumOnlyDomains.length, not_observable_domains: blockedTotal, not_observable_without_match: notObservableWithoutMatch.length },
    not_observable_without_match: notObservableWithoutMatch,
    caveat: CAVEAT,
    sources: [{ name: 'Latest dependency sweep snapshot', url: `snapshot:${path.basename(latest.path)}`, status: 'ok', detail: `local snapshot file in the cache directory (DEPS_CACHE_DIR, default <repo>/.cache/deps/), captured at ${snap.captured_at}; ${total} domains scanned with Cloudflare/Google DNS-over-HTTPS, homepage fetch, TLS and RIPEstat` }],
    method: 'read from the latest dated sweep snapshot (not a live scan). A domain counts as using the vendor only on strong evidence (header, cookie, CNAME target, script/link tag host); medium-only matches are listed separately and never counted as use. The same sweep data and tiers are described in docs/cascade/dependency-map.md.',
    read_at: new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------------
// depsShared
// ---------------------------------------------------------------------------

function parseDomainList(input: Record<string, unknown>): string[] {
  const raw = input?.domains ?? input?.domain;
  let parts: string[] = [];
  if (Array.isArray(raw)) parts = raw.map((x) => String(x));
  else if (typeof raw === 'string') parts = raw.split(/[,\s]+/);
  const out: string[] = [];
  for (const p of parts) {
    if (!p.trim()) continue;
    const d = normalizeDomain(p);
    if (!out.includes(d)) out.push(d);
  }
  return out;
}

export async function depsShared(input: Record<string, unknown>): Promise<Record<string, unknown>> {
  const domains = parseDomainList(input ?? {});
  if (domains.length < 2) throw new LiveInputError('domains is required: give two or more comma-separated domains, e.g. domains=bonds.com.au,billabong.com.au,boody.com');
  if (domains.length > MAX_SHARED_DOMAINS) throw new LiveInputError(`at most ${MAX_SHARED_DOMAINS} domains may be compared at once`);
  const scans: DomainScan[] = [];
  const errors: Array<{ domain: string; error: string }> = [];
  let next = 0;
  const worker = async () => {
    for (;;) {
      const i = next++;
      if (i >= domains.length) return;
      try { scans[i] = await scanDomain(domains[i]!); } catch (err) { errors.push({ domain: domains[i]!, error: err instanceof Error ? err.message : String(err) }); }
    }
  };
  await Promise.all(Array.from({ length: Math.min(SWEEP_CONCURRENCY, domains.length) }, () => worker()));
  const okScans = scans.filter((s): s is DomainScan => !!s);
  if (!okScans.length) throw new LiveUpstreamError(`none of the domains could be scanned: ${errors.map((e) => `${e.domain}: ${e.error}`).join('; ')}`);
  okScans.sort((a, b) => domains.indexOf(a.domain) - domains.indexOf(b.domain));
  errors.sort((a, b) => domains.indexOf(a.domain) - domains.indexOf(b.domain));

  // Group strong/medium dependency signals by provider across the scanned domains.
  interface SharedEvidence { domain: string; tier: 'strong' | 'medium'; signal: string; evidence: string; observed_at: string; wording: string }
  const byProvider = new Map<string, { category: string; domains: Map<string, SharedEvidence[]> }>();
  for (const s of okScans) {
    for (const dep of s.dependencies) {
      if (dep.tier === 'observation') continue;
      const entry = byProvider.get(dep.provider) ?? { category: dep.category, domains: new Map<string, SharedEvidence[]>() };
      const list = entry.domains.get(s.domain) ?? [];
      list.push({ domain: s.domain, tier: dep.tier as 'strong' | 'medium', signal: dep.signal, evidence: dep.evidence, observed_at: dep.observed_at, wording: dep.wording });
      entry.domains.set(s.domain, list);
      byProvider.set(dep.provider, entry);
    }
  }
  const shared = [...byProvider.entries()]
    .filter(([, v]) => v.domains.size >= 2)
    .map(([provider, v]) => {
      const domainList = [...v.domains.keys()].sort((a, b) => domains.indexOf(a) - domains.indexOf(b));
      const hasStrong = [...v.domains.values()].some((list) => list.some((e) => e.tier === 'strong'));
      const strongDomains = domainList.filter((d) => v.domains.get(d)!.some((e) => e.tier === 'strong'));
      const evidence: SharedEvidence[] = [];
      for (const d of domainList) {
        const list = v.domains.get(d)!.sort((a, b) => TIER_ORDER[a.tier] - TIER_ORDER[b.tier] || a.signal.localeCompare(b.signal) || a.evidence.localeCompare(b.evidence));
        evidence.push(...list.slice(0, 3));
      }
      const top = evidence[0]!;
      return {
        provider, category: v.category, tier: hasStrong ? 'strong' : 'medium', uses: hasStrong,
        domain_count: domainList.length, domains: domainList, strong_domains: strongDomains,
        wording: hasStrong ? `uses ${provider}` : wordingFor(top.signal as SignalKind, 'medium', provider),
        evidence,
      };
    })
    .sort((a, b) => b.domain_count - a.domain_count || Number(b.uses) - Number(a.uses) || a.provider.localeCompare(b.provider));

  // Shared observations: same TLS issuer or ASN, explicitly not attribution.
  const obsByKey = new Map<string, { kind: string; subject: string; domains: string[] }>();
  for (const s of okScans) {
    for (const o of s.observations) {
      const key = `${o.kind}|${o.subject}`;
      const e = obsByKey.get(key) ?? { kind: o.kind, subject: o.subject, domains: [] };
      if (!e.domains.includes(s.domain)) e.domains.push(s.domain);
      obsByKey.set(key, e);
    }
  }
  const sharedObservations = [...obsByKey.values()].filter((o) => o.domains.length >= 2)
    .map((o) => ({ ...o, domains: o.domains.sort((a, b) => domains.indexOf(a) - domains.indexOf(b)), note: 'Observation only: never used to attribute a provider or to infer shared compromise.' }))
    .sort((a, b) => b.domains.length - a.domains.length || a.kind.localeCompare(b.kind) || a.subject.localeCompare(b.subject));

  const strongShared = shared.filter((x) => x.tier === 'strong');
  const mediumShared = shared.filter((x) => x.tier === 'medium');
  const blocked = okScans.filter((s) => s.homepage.blocked).map((s) => ({ domain: s.domain, block_type: s.homepage.block_type, detail: s.homepage.detail, note: 'Homepage HTML was not observable; HTML-based sharing with the other domains cannot be assessed for this domain.' }));
  const when = utcStamp(new Date().toISOString());
  let answer = `${domains.length} domains (${joinNames(domains, 10)}) share ${shared.length} third-party ${shared.length === 1 ? 'dependency' : 'dependencies'} across ${okScans.length} scanned ${okScans.length === 1 ? 'domain' : 'domains'}: `;
  if (shared.length) {
    const strongPart = strongShared.length
      ? `${strongShared.length} with strong evidence (${joinNames(strongShared.map((x) => `${x.provider} in ${x.domain_count}`), 8)})`
      : 'none with strong evidence';
    answer += `${strongPart}${mediumShared.length ? ` and ${mediumShared.length} with medium evidence only (${joinNames(mediumShared.map((x) => `${x.provider} in ${x.domain_count}`), 6)}; not counted as "uses")` : ''}. `;
  } else {
    answer += 'no provider was observed on two or more of them with strong or medium evidence. ';
  }
  if (sharedObservations.length) {
    const n = sharedObservations.length;
    answer += `${n} network/TLS ${n === 1 ? 'observation is' : 'observations are'} shared but ${n === 1 ? 'is' : 'are'} not attribution (${joinNames(sharedObservations.map((o) => o.subject), 4)}). `;
  }
  if (blocked.length) answer += `Homepage HTML was not observable for ${blocked.length} of them (${blocked.map((b) => `${b.domain}: ${b.block_type}`).join('; ')}), so HTML-based sharing cannot be ruled out for those. `;
  if (errors.length) answer += `${errors.length} domain(s) could not be scanned (${errors.map((e) => e.domain).join(', ')}). `;
  answer += `Observed live on ${when} (UTC) by scanning each domain's homepage, DNS-over-HTTPS records, TLS certificate and ASN; shared means the same third party was observed on two or more of the given domains. ${CAVEAT}`;
  const brief = clip(`${domains.length} domains share ${shared.length} vendors: ${strongShared.slice(0, 3).map((x) => x.provider).join(', ') || 'none strong'}`, 80);
  return {
    answer,
    brief,
    domains,
    observed_at: new Date().toISOString(),
    shared,
    shared_strong: strongShared.length,
    shared_medium_only: mediumShared.length,
    shared_observations: sharedObservations,
    not_observable: blocked,
    scan_errors: errors,
    caveat: CAVEAT,
    sources: okScans.map((s) => ({
      name: `Live scan of ${s.domain}`,
      url: s.homepage.final_url ?? s.homepage.url,
      status: s.homepage.blocked ? `not observable: ${s.homepage.detail}` : `HTTP ${s.homepage.http_status}, ${s.homepage.bytes} bytes`,
      detail: `${s.dependencies.length} dependency signals, ${s.observations.length} observations; DNS-over-HTTPS (Cloudflare, Google fallback), TLS and RIPEstat ASN`,
    })),
    method: 'live scan of each given domain (same scan as depsLookup: DNS-over-HTTPS, one homepage fetch, TLS and ASN as observations only). A vendor is shared when it was observed on two or more of the given domains; strong evidence is a header, cookie, CNAME target or script/link tag host ("uses X"), medium evidence is inline config, TXT/SPF/NS/MX record and is listed separately. Shared observations (same TLS issuer or ASN) are never attribution.',
    read_at: new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------------
// depsChanges
// ---------------------------------------------------------------------------

export async function depsChanges(input: Record<string, unknown>): Promise<Record<string, unknown>> {
  const sinceRaw = inputString(input ?? {}, ['since', 'from', 'after']);
  let sinceMs: number | null = null;
  if (sinceRaw) {
    sinceMs = Date.parse(sinceRaw);
    if (!Number.isFinite(sinceMs)) throw new LiveInputError(`since must be an ISO 8601 date or time, e.g. since=2026-12-23T08:00:00Z (got "${sinceRaw.slice(0, 40)}")`);
  }
  const snaps = await listSnapshots();
  if (!snaps.length) throw new LiveNotFoundError(`no sweep snapshot exists in ${cacheDirOf()}; run runSweep() (src/scripts/sweep-deps.ts) first`);
  const latest = snaps[snaps.length - 1]!;
  let baseline: typeof latest;
  if (sinceMs !== null) {
    const atOrBefore = snaps.filter((s) => Date.parse(s.captured_at) <= sinceMs!);
    if (!atOrBefore.length) throw new LiveNotFoundError(`no sweep snapshot was captured at or before ${sinceRaw}; earliest snapshot is ${snaps[0]!.captured_at}`);
    baseline = atOrBefore[atOrBefore.length - 1]!;
    if (Date.parse(latest.captured_at) < sinceMs) {
      throw new LiveNotFoundError(`no sweep was captured after ${sinceRaw}; the latest snapshot is ${latest.captured_at}`);
    }
  } else {
    if (snaps.length < 2) throw new LiveNotFoundError(`only one sweep snapshot exists (${latest.captured_at}); pass since=<iso> or run a second sweep to compare`);
    baseline = snaps[snaps.length - 2]!;
  }
  const bSnap = baseline.snapshot, lSnap = latest.snapshot;
  const bDomains = bSnap.domains ?? {}, lDomains = lSnap.domains ?? {};
  const allDomains = [...new Set([...Object.keys(bDomains), ...Object.keys(lDomains)])].sort();
  const addedDomains = allDomains.filter((d) => !bDomains[d]);
  const removedDomains = allDomains.filter((d) => !lDomains[d]);

  interface Change { domain: string; provider: string; category: string; tier: 'strong' | 'medium'; signal: string; evidence: string; observed_at: string; wording: string }
  const appeared: Change[] = [], disappeared: Change[] = [], tierChanged: Array<{ domain: string; provider: string; from: 'strong' | 'medium'; to: 'strong' | 'medium'; evidence: string }> = [];
  const htmlNotComparable: Array<{ domain: string; reason: 'blocked' | 'response_size_changed'; baseline_block_type: string | null; latest_block_type: string | null; baseline_bytes: number; latest_bytes: number }> = [];
  const newlyNotObservable: Array<{ domain: string; block_type: string | null }> = [];
  const newlyObservable: Array<{ domain: string; baseline_block_type: string | null }> = [];

  // Signals that come from the homepage response itself. When a domain's homepage was not
  // observable in either sweep, or its response size changed by more than 2x (usually a
  // degraded or bot-challenge page), these are excluded from the comparison: a challenge
  // page's headers, cookies and scripts are not the site's. DNS records and CNAME targets
  // are independent of the page and are still compared.
  const PAGE_SIGNALS = new Set(['html_resource', 'html_text', 'http_header', 'set_cookie']);
  const providerBest = (d: SnapshotDomain, skipHtml: boolean): Map<string, DependencySignal> => {
    const m = new Map<string, DependencySignal>();
    for (const dep of d.dependencies ?? []) {
      if (dep.tier === 'observation') continue;
      if (skipHtml && PAGE_SIGNALS.has(dep.signal)) continue;
      const cur = m.get(dep.provider);
      if (!cur || TIER_ORDER[dep.tier] < TIER_ORDER[cur.tier] || (dep.tier === cur.tier && dep.evidence.localeCompare(cur.evidence) < 0)) m.set(dep.provider, dep);
    }
    return m;
  };

  for (const domain of allDomains) {
    const b = bDomains[domain], l = lDomains[domain];
    if (!b || !l) continue;
    const bBlocked = !!b.not_observable, lBlocked = !!l.not_observable;
    if (!bBlocked && lBlocked) newlyNotObservable.push({ domain, block_type: l.homepage?.block_type ?? null });
    if (bBlocked && !lBlocked) newlyObservable.push({ domain, baseline_block_type: b.homepage?.block_type ?? null });
    const bBytes = b.homepage?.bytes ?? 0, lBytes = l.homepage?.bytes ?? 0;
    const sizeChanged = !bBlocked && !lBlocked && bBytes > 0 && lBytes > 0 && Math.max(bBytes, lBytes) / Math.min(bBytes, lBytes) > 2;
    const skipHtml = bBlocked || lBlocked || sizeChanged;
    if (skipHtml) {
      htmlNotComparable.push({
        domain,
        reason: bBlocked || lBlocked ? 'blocked' : 'response_size_changed',
        baseline_block_type: b.homepage?.block_type ?? null,
        latest_block_type: l.homepage?.block_type ?? null,
        baseline_bytes: bBytes,
        latest_bytes: lBytes,
      });
    }
    const B = providerBest(b, skipHtml), L = providerBest(l, skipHtml);
    for (const [provider, dep] of L) {
      if (!B.has(provider)) appeared.push({ domain, provider, category: dep.category, tier: dep.tier as 'strong' | 'medium', signal: dep.signal, evidence: dep.evidence, observed_at: dep.observed_at, wording: dep.wording });
    }
    for (const [provider, dep] of B) {
      if (!L.has(provider)) disappeared.push({ domain, provider, category: dep.category, tier: dep.tier as 'strong' | 'medium', signal: dep.signal, evidence: dep.evidence, observed_at: dep.observed_at, wording: dep.wording });
    }
    for (const [provider, ldep] of L) {
      const bdep = B.get(provider);
      if (bdep && bdep.tier !== ldep.tier) tierChanged.push({ domain, provider, from: bdep.tier as 'strong' | 'medium', to: ldep.tier as 'strong' | 'medium', evidence: ldep.evidence });
    }
  }
  const byProviderThenDomain = <T extends { provider: string; domain: string }>(a: T, b: T) => a.provider.localeCompare(b.provider) || a.domain.localeCompare(b.domain);
  appeared.sort(byProviderThenDomain);
  disappeared.sort(byProviderThenDomain);
  tierChanged.sort(byProviderThenDomain);

  const bAt = utcStamp(bSnap.captured_at), lAt = utcStamp(lSnap.captured_at);
  const same = baseline.path === latest.path;
  let answer: string;
  if (same) {
    answer = `No sweep has been captured after the snapshot at ${lAt} (the baseline and latest snapshot are the same file), so there are no dependency changes to report. ${CAVEAT}`;
  } else {
    answer = `Between the sweep captured at ${bAt} and the sweep captured at ${lAt}, ${appeared.length} ${appeared.length === 1 ? 'dependency' : 'dependencies'} appeared and ${disappeared.length} disappeared across ${allDomains.length} watched domains`;
    if (appeared.length) answer += `; appeared: ${joinNames([...new Set(appeared.map((a) => `${a.provider} on ${a.domain}`))], 8)}`;
    if (disappeared.length) answer += `; disappeared: ${joinNames([...new Set(disappeared.map((a) => `${a.provider} on ${a.domain}`))], 8)}`;
    answer += '. ';
    if (tierChanged.length) answer += `${tierChanged.length} provider(s) changed evidence tier (${joinNames(tierChanged.map((t) => `${t.provider} on ${t.domain}: ${t.from} to ${t.to}`), 6)}). `;
    if (htmlNotComparable.length) answer += `Homepage HTML was not comparable between the two sweeps for ${htmlNotComparable.length} domains (blocked in at least one sweep, or the homepage response size changed by more than 2x, which usually means a degraded or bot-challenge page), so page-derived dependencies (script/link tags, inline config, response headers and cookies) were not compared for them; DNS records and CNAME targets were still compared. `;
    if (addedDomains.length || removedDomains.length) answer += `${addedDomains.length} domain(s) were added to the watchlist and ${removedDomains.length} removed between the two sweeps. `;
    answer += `A dependency counts as appeared or disappeared only when its provider was present in one snapshot and absent in the other; strong and medium evidence are both compared. ${CAVEAT}`;
  }
  const brief = clip(`${appeared.length} appeared, ${disappeared.length} disappeared (${lAt.slice(0, 10)})`, 80);
  return {
    answer,
    brief,
    baseline_captured_at: bSnap.captured_at,
    latest_captured_at: lSnap.captured_at,
    baseline_snapshot: path.basename(baseline.path),
    latest_snapshot: path.basename(latest.path),
    since: sinceRaw || null,
    appeared,
    disappeared,
    tier_changed: tierChanged,
    added_domains: addedDomains,
    removed_domains: removedDomains,
    html_not_comparable: htmlNotComparable,
    newly_not_observable: newlyNotObservable,
    newly_observable: newlyObservable,
    counts: { appeared: appeared.length, disappeared: disappeared.length, tier_changed: tierChanged.length, html_not_comparable_domains: htmlNotComparable.length },
    caveat: CAVEAT,
    sources: [
      { name: 'Baseline sweep snapshot', url: `snapshot:${path.basename(baseline.path)}`, status: 'ok', detail: `local snapshot file in the cache directory (DEPS_CACHE_DIR, default <repo>/.cache/deps/), captured at ${bSnap.captured_at}` },
      { name: 'Latest sweep snapshot', url: `snapshot:${path.basename(latest.path)}`, status: 'ok', detail: `local snapshot file in the cache directory (DEPS_CACHE_DIR, default <repo>/.cache/deps/), captured at ${lSnap.captured_at}` },
    ],
    method: 'compares the latest sweep snapshot with the last snapshot captured at or before since (or the previous snapshot when since is omitted). Dependencies are compared per domain by provider, ignoring observation-only TLS/ASN records; for a domain whose homepage HTML was not observable in either sweep, or whose homepage response size changed by more than 2x between the sweeps, page-derived signals (html_resource, html_text, http_header, set_cookie) are excluded from the comparison rather than reported as appeared or disappeared; DNS records and CNAME targets are still compared.',
    read_at: new Date().toISOString(),
  };
}
