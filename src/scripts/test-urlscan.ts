/**
 * Tests for the URL_SCAN_VERDICT handler (src/live/urlscan.ts).
 *
 *   npx tsx src/scripts/test-urlscan.ts          offline: input pattern, DNS wire parsing on captured responses, verdict rules and wording
 *   LIVE=1 npx tsx src/scripts/test-urlscan.ts   also against the live resolvers and lists, on the intent's public question keys and public test sites
 *
 * src/scripts/fixtures/urlscan-dns.json holds raw DoH responses Truvian
 * captured on 2026-12-23 for its own test names (the intent's public question
 * keys, a Cloudflare category test domain and a name that does not exist).
 * List fixtures are synthetic (example.* names, RFC 5737 addresses) in the
 * lists' own line formats.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parse as parseYaml } from 'yaml';
import { LiveInputError, LiveUpstreamError } from '../live/common.js';
import type { FeedSnapshot } from '../live/feeds.js';
import { buildLiveMiner } from '../live/miner.js';
import { parseDropJson, parseFeodoJson } from '../live/threat.js';
import {
  URL_PATTERN, domainListMatches, encodeDnsQuery, evaluateUrlScan, listSnapshot, parseDnsResponse, parseDomainList, parseLinkList, parseManifest, parseScanUrl,
  urlScanVerdict, type DnsResult, type ResolverId, type ScanObservations, type UrlScanAnswer,
} from '../live/urlscan.js';

let passed = 0;
const failures: string[] = [];
async function test(name: string, fn: () => unknown | Promise<unknown>) {
  try {
    await fn();
    passed++;
  } catch (err) {
    failures.push(`${name}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

const READ_AT = '2026-12-23T00:00:00.000Z';
const DNS_FIXTURE = JSON.parse(readFileSync(new URL('./fixtures/urlscan-dns.json', import.meta.url), 'utf8')) as { responses: Record<string, Record<ResolverId, string>> };

function capturedDns(name: string): Partial<Record<ResolverId, DnsResult>> {
  const r = DNS_FIXTURE.responses[name];
  if (!r) throw new Error(`no captured DNS for ${name}`);
  const out: Partial<Record<ResolverId, DnsResult>> = {};
  for (const [id, hex] of Object.entries(r)) out[id as ResolverId] = parseDnsResponse(Buffer.from(hex, 'hex'));
  return out;
}

const PD_DOMAINS_TXT = ['phish-domain.example', 'login.bad-parent.example', 'bad-parent.example', 'sites.google.com', 'dweb.link', 'Tenant.Example.org', ''].join('\n');
const PD_LINKS_TXT = [
  'http://listed-host.example.net/verify/account.php',
  'http://listed-host.example.net/other',
  'https://sites.google.com/view/some-tenant-page',
  'http://203.0.113.50/login',
  'not a url',
].join('\n');
const FEODO_JSON = JSON.stringify([{ ip_address: '203.0.113.10', port: 443, status: 'online', hostname: null, as_number: 64500, as_name: 'EXAMPLE-AS', country: 'AU', first_seen: '2026-01-02 03:04:05', last_online: '2026-01-09', malware: 'Emotet' }]);
const DROP_JSON = ['{"cidr":"198.51.100.0/24","sblid":"SBL000002","rir":"arin"}', '{"type":"metadata","timestamp":1797953204,"copyright":"(c) 2026 The Spamhaus Project SLU","terms":"https://www.spamhaus.org/drop/terms/"}'].join('\n');

function ok(id: string, p: { data: unknown; entries: number; hosts?: number }): FeedSnapshot {
  return { id, status: 'ok', fetched_at: READ_AT, last_modified: null, entries: p.entries, ...(p.hosts !== undefined ? { hosts: p.hosts } : {}), data: p.data };
}
function feeds(overrides: Record<string, FeedSnapshot | undefined> = {}): Record<string, FeedSnapshot | undefined> {
  return {
    pd_domains: ok('pd_domains', parseDomainList(PD_DOMAINS_TXT)),
    pd_links: ok('pd_links', parseLinkList(PD_LINKS_TXT)),
    feodo: ok('feodo', parseFeodoJson(FEODO_JSON)),
    spamhaus_drop_v4: ok('spamhaus_drop_v4', parseDropJson(DROP_JSON)),
    ...overrides,
  };
}
const down = (id: string, error = 'HTTP 503'): FeedSnapshot => ({ id, status: 'unavailable', fetched_at: READ_AT, error });

/** DNS where every resolver resolves the name normally to one address. */
function plainDns(ip = '192.0.2.80'): Partial<Record<ResolverId, DnsResult>> {
  const a = { rcode: 0, addresses: [ip], cname: [] };
  return { quad9: a, quad9_unfiltered: a, cloudflare_security: a, cloudflare: a };
}

function ev(url: string, obs: Partial<ScanObservations> = {}): UrlScanAnswer {
  const t = parseScanUrl(url);
  return evaluateUrlScan(t, { dns: obs.dns ?? (t.host_type === 'domain' ? plainDns() : {}), feeds: obs.feeds ?? feeds() }, READ_AT);
}

/** The answer with the fields that carry what it leaves out (observations, limits). */
const full = (a: UrlScanAnswer) => [a.answer, ...a.observations, ...a.limits].join(' ');

function commonChecks(a: UrlScanAnswer, label: string) {
  assert.ok(a.answer.length > 60, `${label}: answer too short`);
  assert.ok(a.brief.length > 0 && a.brief.length <= 80, `${label}: brief length ${a.brief.length}`);
  assert.equal(typeof a.safe, 'boolean');
  assert.equal(a.read_at, READ_AT);
  assert.ok(a.method.length > 100);
  assert.ok(a.answer.startsWith(a.safe ? 'Yes, safe to visit' : 'No, not safe to visit'), `${label}: verdict not first`);
  assert.ok(!/verified safe/i.test(a.answer), `${label}: says verified safe`);
  if (a.safe) assert.ok(a.answer.includes('has no phishing or malware listing in the'), `${label}: safe wording`);
  // The answer is the verdict: caveats live in limits, never in the answer text.
  assert.ok(!/not a guarantee|Not checked:|Could not be used/.test(a.answer), `${label}: caveat in the answer`);
  assert.equal(a.safe, a.flags.length === 0);
  assert.equal(a.sources_flagged, a.flags.length);
  assert.equal(a.sources_checked, a.sources.filter((s) => s.status === 'flagged' || s.status === 'not_flagged').length);
  for (const s of a.sources) assert.ok(s.id && s.name && s.value && /^https:\/\//.test(s.url), `${label}: source ${s.id} incomplete`);
  // URLhaus, OpenPhish and Google Safe Browsing are always listed as not checked.
  assert.deepEqual(a.sources.filter((s) => s.status === 'not_checked').map((s) => s.id), ['urlhaus', 'openphish', 'google_safe_browsing']);
  assert.ok(a.limits.some((l) => l.startsWith('Not checked: URLhaus')));
}

// ---------------------------------------------------------------- input

await test('input: the intent question keys and common forms parse', () => {
  const g = parseScanUrl('https://www.google.com/');
  assert.deepEqual([g.url, g.host, g.host_type, g.key, g.userinfo, g.scheme_assumed], ['https://www.google.com/', 'www.google.com', 'domain', 'www.google.com/', false, false]);
  assert.equal(parseScanUrl('https://example.com/').url, 'https://example.com/');
  const w = parseScanUrl('http://malware.wicar.org/data/eicar.com');
  assert.deepEqual([w.host, w.key], ['malware.wicar.org', 'malware.wicar.org/data/eicar.com']);
  assert.equal(parseScanUrl('example.com').url, 'http://example.com/');
  assert.equal(parseScanUrl('example.com').scheme_assumed, true);
  assert.equal(parseScanUrl('HTTPS://WWW.Example.COM:443/A?b=1#frag').url, 'https://www.example.com/A?b=1');
  assert.equal(parseScanUrl('hxxp://bad[.]example/x').url, 'http://bad.example/x');
  assert.equal(parseScanUrl('<https://example.com/>').url, 'https://example.com/');
  const ui = parseScanUrl('https://www.example.com@evil.example/login');
  assert.deepEqual([ui.host, ui.userinfo, ui.url], ['evil.example', true, 'https://evil.example/login']);
  const ip = parseScanUrl('http://203.0.113.50:8080/x');
  assert.deepEqual([ip.host, ip.host_type, ip.url], ['203.0.113.50', 'ipv4', 'http://203.0.113.50:8080/x']);
  assert.equal(parseScanUrl('https://bücher.example/').host, 'xn--bcher-kva.example');
});

await test('input: unusable values are LiveInputError (HTTP 400)', () => {
  for (const bad of ['', '   ', 'not a url', 'localhost', 'http://localhost/', 'ftp://example.com/', 'http://[2001:db8::1]/', 'http://999.1.1.1/', 'http://exa mple.com/', 'http://example.com/\u0000', 'x'.repeat(2049) + '.com', 'http://-bad-.example/']) {
    assert.throws(() => parseScanUrl(bad), LiveInputError, JSON.stringify(bad.slice(0, 30)));
  }
});

await test('input: URL_PATTERN is the intent pattern, anchored', () => {
  const intent = new RegExp('^(?:' + '(?:[hH][tT][tT][pP][sS]?://)?(?:[^\\s/?#@]+@)?[^\\s/?#:@]+\\.[^\\s/?#:@.]+(?::\\d+)?(?:[/?#]\\S*)?' + ')$');
  for (const s of ['https://www.google.com/', 'http://malware.wicar.org/data/eicar.com', 'example.com', 'Http://a.b:81/x?y#z', 'user@host.example/p', 'a.b', 'nodot', 'http://x', 'a b.com', 'http://a.b./']) {
    assert.equal(URL_PATTERN.test(s), intent.test(s), s);
  }
});

// ---------------------------------------------------------------- DNS wire format

await test('dns: query encoding', () => {
  const b = Buffer.from(encodeDnsQuery('example.com'), 'base64url');
  assert.equal(b.toString('hex'), '000001000001000000000000076578616d706c6503636f6d0000010001');
  assert.throws(() => encodeDnsQuery('bad label.example'));
});

await test('dns: captured responses parse to the answers seen on the wire', () => {
  const w = capturedDns('malware.wicar.org');
  assert.deepEqual(w.quad9, { rcode: 3, addresses: [], cname: [] });
  assert.deepEqual(w.quad9_unfiltered, { rcode: 0, addresses: ['208.94.116.246'], cname: ['wicarmalware.nfshost.com'] });
  assert.deepEqual(w.cloudflare_security, { rcode: 0, addresses: ['0.0.0.0'], cname: [] });
  assert.equal((w.cloudflare as { rcode: number }).rcode, 0);
  const nx = capturedDns('nonexistent-zz-truvian-test.com');
  for (const id of ['quad9', 'quad9_unfiltered', 'cloudflare_security', 'cloudflare'] as const) assert.equal((nx[id] as { rcode: number }).rcode, 3, id);
  const g = capturedDns('www.google.com').cloudflare as { addresses: string[] };
  assert.ok(g.addresses.length >= 1);
  assert.deepEqual(g.addresses, [...g.addresses].sort((a, b) => a.localeCompare(b, 'en', { numeric: true })));
});

await test('dns: malformed messages throw', () => {
  assert.throws(() => parseDnsResponse(Buffer.alloc(5)));
  const query = Buffer.from(encodeDnsQuery('example.com'), 'base64url');
  assert.throws(() => parseDnsResponse(query), /not a response/);
  const hex = DNS_FIXTURE.responses['example.com']!.cloudflare;
  assert.throws(() => parseDnsResponse(Buffer.from(hex, 'hex').subarray(0, 40)));
});

// ---------------------------------------------------------------- verdicts on captured DNS

await test('verdict: the test-malware question key is not safe (both protective resolvers block it)', () => {
  const a = ev('http://malware.wicar.org/data/eicar.com', { dns: capturedDns('malware.wicar.org') });
  commonChecks(a, 'wicar');
  assert.equal(a.safe, false);
  assert.deepEqual(a.flags.map((f) => f.source), ['quad9', 'cloudflare_security']);
  assert.ok(a.flags.every((f) => f.kind === 'protective_dns_block' && f.summary.includes('a protective resolver blocks this domain')));
  assert.equal(a.flags[0]!.details.answer, 'NXDOMAIN');
  assert.equal(a.flags[1]!.details.answer, '0.0.0.0');
  assert.equal(a.brief, 'Not safe: Quad9 and Cloudflare protective DNS block this domain');
  assert.ok(a.answer.startsWith('No, not safe to visit: http://malware.wicar.org/data/eicar.com is flagged by 2 of the 6 sources checked.'));
  assert.deepEqual(a.dns, { resolves: true, addresses: ['208.94.116.246'], cname: ['wicarmalware.nfshost.com'] });
});

await test('verdict: www.google.com and example.com question keys are safe with no listed threat', () => {
  for (const [url, name] of [['https://www.google.com/', 'www.google.com'], ['https://example.com/', 'example.com']] as const) {
    const a = ev(url, { dns: capturedDns(name) });
    commonChecks(a, name);
    assert.equal(a.safe, true);
    assert.equal(a.sources_checked, 6);
    assert.equal(a.brief, 'Safe: no listed threat found in 6 sources checked');
    assert.equal(a.answer, `Yes, safe to visit: ${url} has no phishing or malware listing in the 6 sources checked (Quad9 threat-blocking resolver (9.9.9.9), Cloudflare 1.1.1.1 for Families malware-blocking resolver (1.1.1.2), Phishing.Database ACTIVE phishing domains, Phishing.Database ACTIVE phishing links, Feodo Tracker botnet C2 IP blocklist and Spamhaus DROP IPv4).`);
    assert.ok(a.limits.some((l) => l.includes(`judge the host ${name}; a bad page or file at another path on a legitimate host`)));
  }
});

await test('verdict: a domain only Cloudflare blocks is flagged by Cloudflare alone', () => {
  const a = ev('https://malware.testcategory.com/', { dns: capturedDns('malware.testcategory.com') });
  commonChecks(a, 'testcategory');
  assert.equal(a.safe, false);
  assert.deepEqual(a.flags.map((f) => f.source), ['cloudflare_security']);
  assert.equal(a.brief, 'Not safe: Cloudflare protective DNS blocks this domain');
  assert.ok(a.answer.includes('Not flagged by: Quad9 threat-blocking resolver (9.9.9.9), '));
});

await test('verdict: a domain that does not exist is not a block, and says so', () => {
  const a = ev('http://nonexistent-zz-truvian-test.com/', { dns: capturedDns('nonexistent-zz-truvian-test.com') });
  commonChecks(a, 'nxdomain');
  assert.equal(a.safe, true);
  assert.equal(a.dns.resolves, false);
  assert.match(a.sources[0]!.value, /NXDOMAIN from both dns\.quad9\.net and dns10\.quad9\.net \(the domain does not exist\)/);
  assert.equal(a.sources.find((s) => s.id === 'feodo')!.status, 'not_applicable');
  assert.ok(a.answer.includes('does not resolve (NXDOMAIN at the unfiltered resolvers), so there is no site there to visit right now'));
  assert.equal(a.sources_checked, 4);
});

await test('verdict: a block whose unfiltered twin is unreadable is inconclusive, not a flag', () => {
  const dns = { ...capturedDns('malware.wicar.org'), quad9_unfiltered: { error: 'TimeoutError: timed out' }, cloudflare: { error: 'HTTP 503' } };
  const a = ev('http://malware.wicar.org/', { dns });
  commonChecks(a, 'inconclusive');
  assert.equal(a.safe, true);
  assert.deepEqual(a.sources.slice(0, 2).map((s) => s.status), ['inconclusive', 'inconclusive']);
  assert.ok(full(a).includes('Could not be used this time: Quad9 threat-blocking resolver (9.9.9.9) (inconclusive: dns.quad9.net answered NXDOMAIN, but'));
  assert.equal(a.dns.resolves, null);
});

await test('verdict: a resolver error or SERVFAIL is unavailable and named', () => {
  const a = ev('https://clean.example.com/', { dns: { ...plainDns(), quad9: { error: 'HTTP 502' }, cloudflare_security: { rcode: 2, addresses: [], cname: [] } } });
  commonChecks(a, 'servfail');
  assert.equal(a.safe, true);
  assert.deepEqual(a.sources.slice(0, 2).map((s) => s.value), ['unavailable: HTTP 502', 'unavailable: answered SERVFAIL']);
  assert.equal(a.sources_checked, 4);
  assert.ok(full(a).includes('Could not be used this time: Quad9'));
});

// ---------------------------------------------------------------- lists

await test('list manifest: the repository manifest format (repeated first part name) gives each part once', () => {
  assert.deepEqual(parseManifest('phishing-domains-ACTIVE1.txt\nphishing-domains-ACTIVE1.txt\nphishing-domains-ACTIVE2.txt\n'), ['phishing-domains-ACTIVE1.txt', 'phishing-domains-ACTIVE2.txt']);
  assert.deepEqual(parseManifest('phishing-links-ACTIVE1.txt\nphishing-links-ACTIVE1.txt\n'), ['phishing-links-ACTIVE1.txt']);
  assert.throws(() => parseManifest('../../etc/passwd\nhttp://x/y.txt\n'));
  assert.throws(() => parseManifest(''));
});

await test('domain list: exact and parent matches flag, subdomains of the host and shared hosts do not', () => {
  const data = parseDomainList(PD_DOMAINS_TXT).data;
  assert.deepEqual(domainListMatches(data, 'phish-domain.example', 'domain'), [{ listed: 'phish-domain.example', match: 'exact', shared: false }]);
  assert.deepEqual(domainListMatches(data, 'a.login.bad-parent.example', 'domain').map((m) => m.listed), ['login.bad-parent.example', 'bad-parent.example']);
  assert.deepEqual(domainListMatches(data, 'example.org', 'domain'), []); // tenant.example.org is listed, example.org is not
  assert.equal(domainListMatches(data, 'x.dweb.link', 'domain')[0]!.shared, true);

  const exact = ev('https://phish-domain.example/');
  commonChecks(exact, 'pd-exact');
  assert.equal(exact.safe, false);
  assert.equal(exact.brief, 'Not safe: listed as an active phishing domain');
  assert.ok(exact.answer.includes('lists phish-domain.example as an active phishing domain'));
  const parent = ev('http://deep.bad-parent.example/x');
  assert.equal(parent.flags[0]!.details.match, 'parent');
  assert.ok(parent.answer.includes('lists bad-parent.example, the parent domain of deep.bad-parent.example'));
  const shared = ev('https://sites.google.com/view/a-clean-page');
  commonChecks(shared, 'pd-shared');
  assert.equal(shared.safe, true);
  assert.ok(shared.observations.some((o) => o.includes('sites.google.com, a shared host')));
  const ipfs = ev('https://bafyexample.ipfs.dweb.link/');
  assert.equal(ipfs.safe, true);
  assert.ok(ipfs.observations[0]!.includes('dweb.link'));
});

await test('links list: exact URL (any scheme) and host matches; on a shared host only the exact URL counts', () => {
  const exact = ev('https://listed-host.example.net/verify/account.php#x');
  commonChecks(exact, 'link-exact');
  assert.equal(exact.safe, false);
  assert.equal(exact.flags[0]!.kind, 'phishing_url');
  assert.equal(exact.brief, 'Not safe: listed as an active phishing URL');
  const host = ev('http://listed-host.example.net/not-listed');
  assert.equal(host.flags[0]!.kind, 'phishing_host');
  assert.ok(host.answer.includes('lists 2 active phishing URLs on listed-host.example.net; this exact URL is not among them'));
  const sharedExact = ev('https://sites.google.com/view/some-tenant-page');
  assert.equal(sharedExact.safe, false);
  assert.equal(sharedExact.flags.map((f) => f.kind).join(), 'phishing_url');
  const sharedOther = ev('https://sites.google.com/view/another-page');
  assert.equal(sharedOther.safe, true);
  assert.ok(sharedOther.observations.some((o) => o.includes('1 phishing URL on sites.google.com, a shared host')));
});

await test('IP hosts: DNS not applicable; Feodo, DROP and the links list judge the address', () => {
  const c2 = ev('http://203.0.113.10/gate.php');
  commonChecks(c2, 'ip-c2');
  assert.equal(c2.safe, false);
  assert.deepEqual(c2.sources.slice(0, 2).map((s) => s.status), ['not_applicable', 'not_applicable']);
  assert.ok(c2.answer.includes('lists 203.0.113.10, the host address, as an Emotet command-and-control server'));
  assert.deepEqual(c2.dns, { resolves: null, addresses: [], cname: [] });
  const drop = ev('http://198.51.100.9/');
  assert.equal(drop.flags[0]!.kind, 'drop_netblock');
  assert.ok(drop.answer.includes('inside the netblock 198.51.100.0/24 (SBL000002)'));
  const phishIp = ev('http://203.0.113.50/other');
  assert.equal(phishIp.flags[0]!.kind, 'phishing_host');
  const clean = ev('http://192.0.2.1/');
  commonChecks(clean, 'ip-clean');
  assert.equal(clean.safe, true);
  assert.equal(clean.sources_checked, 4);
});

await test('resolved addresses are checked against Feodo and DROP', () => {
  const a = ev('https://c2-host.example/', { dns: plainDns('203.0.113.10') });
  assert.equal(a.safe, false);
  assert.ok(a.answer.includes('lists 203.0.113.10, the addresses the host resolves to, as an Emotet command-and-control server'));
  const b = ev('https://drop-host.example/', { dns: plainDns('198.51.100.20') });
  assert.ok(b.answer.includes('lists 198.51.100.20, an address the host resolves to, inside the netblock 198.51.100.0/24'));
});

// ---------------------------------------------------------------- failures and determinism

await test('failures: a failed list is named; every source failing is LiveUpstreamError (HTTP 502)', () => {
  const part = ev('https://example.com/', { feeds: feeds({ pd_domains: down('pd_domains', 'HTTP 500'), feodo: undefined }) });
  commonChecks(part, 'partial');
  assert.equal(part.sources_checked, 4);
  assert.ok(full(part).includes('Phishing.Database ACTIVE phishing domains (unavailable: HTTP 500)'));
  assert.ok(full(part).includes('Feodo Tracker botnet C2 IP blocklist (unavailable: feed was not read)'));
  const allDown = { pd_domains: down('pd_domains'), pd_links: down('pd_links'), feodo: down('feodo'), spamhaus_drop_v4: down('spamhaus_drop_v4') };
  const err = { error: 'fetch failed' };
  assert.throws(() => ev('https://example.com/', { dns: { quad9: err, quad9_unfiltered: err, cloudflare_security: err, cloudflare: err }, feeds: allDown }), LiveUpstreamError);
  assert.throws(() => ev('http://192.0.2.1/', { feeds: allDown }), /none of the sources could be read/);
});

await test('determinism: identical inputs give byte-identical answers', () => {
  const a = JSON.stringify(ev('http://malware.wicar.org/data/eicar.com', { dns: capturedDns('malware.wicar.org') }));
  const b = JSON.stringify(ev('http://malware.wicar.org/data/eicar.com', { dns: capturedDns('malware.wicar.org') }));
  assert.equal(a, b);
  // Address order from the resolvers does not change the answer.
  const x = ev('https://example.com/', { dns: { ...plainDns(), cloudflare: { rcode: 0, addresses: ['192.0.2.9', '192.0.2.10'], cname: [] } } });
  const y = ev('https://example.com/', { dns: { ...plainDns(), cloudflare: { rcode: 0, addresses: ['192.0.2.10', '192.0.2.9'], cname: [] } } });
  assert.equal(JSON.stringify(x), JSON.stringify(y));
  assert.deepEqual(x.dns.addresses, ['192.0.2.9', '192.0.2.10', '192.0.2.80']);
});

// ---------------------------------------------------------------- the app and the YAML

const app = buildLiveMiner({ logger: false });

await test('route: health and 400 with an answer for a bad url', async () => {
  const h = (await app.inject({ method: 'GET', url: '/intel/url/health' })).json();
  assert.equal(h.ok, true);
  assert.equal(h.endpoint, '/intel/url/verdict');
  assert.deepEqual(h.intents, ['URL_SCAN_VERDICT']);
  for (const req of [{ method: 'GET' as const, url: '/intel/url/verdict?url=nodot' }, { method: 'POST' as const, url: '/intel/url/verdict', payload: { url: 'ftp://example.com/' } }, { method: 'GET' as const, url: '/intel/url/verdict' }]) {
    const res = await app.inject(req);
    assert.equal(res.statusCode, 400, req.url);
    const d = res.json();
    assert.equal(d.error, 'INVALID_INPUT');
    assert.ok(d.answer.startsWith('Not answered:'));
  }
  const all = (await app.inject({ method: 'GET', url: '/health' })).json();
  assert.deepEqual(all.miners.find((m: { endpoint: string }) => m.endpoint === '/intel/url/verdict').intents, ['URL_SCAN_VERDICT']);
});

await test('YAML: maps URL_SCAN_VERDICT to safe, and the served copy is byte for byte', async () => {
  const local = readFileSync(new URL('../../telegraph/truvian-url-verdict-miner.yaml', import.meta.url));
  const y = parseYaml(local.toString('utf8'));
  assert.equal(y.slug, 'truvian-url-verdict');
  assert.equal(y.base_url, 'https://truth.truvian.xyz/intel/url');
  assert.equal(y.endpoints[0].path, '/verdict');
  assert.deepEqual(y.intent_mapping.URL_SCAN_VERDICT.output, { safe: { path: 'safe' } });
  const sha12 = createHash('sha256').update(local).digest('hex').slice(0, 12);
  const res = await app.inject({ method: 'GET', url: `/intel/yaml/truvian-url-verdict-miner-${sha12}.yaml` });
  assert.equal(res.statusCode, 200, `served copy for sha ${sha12} missing: copy the YAML to telegraph/served/`);
  assert.equal(createHash('sha256').update(res.rawPayload).digest('hex').slice(0, 12), sha12);
});

// ---------------------------------------------------------------- live

if (process.env.LIVE === '1') {
  const show = (label: string, a: UrlScanAnswer) => {
    const flagged = a.flags.map((f) => f.source).join(', ') || 'none';
    console.log(`  live ${label}: safe=${a.safe} flagged_by=[${flagged}] checked=${a.sources_checked} brief="${a.brief}"`);
  };
  await test('live: the intent question keys', async () => {
    const g = await urlScanVerdict({ url: 'https://www.google.com/' });
    const e = await urlScanVerdict({ url: 'https://example.com/' });
    const w = await urlScanVerdict({ url: 'http://malware.wicar.org/data/eicar.com' });
    for (const [l, a] of [['www.google.com', g], ['example.com', e], ['malware.wicar.org/data/eicar.com', w]] as const) {
      show(l, a);
      assert.ok(a.brief.length <= 80);
      assert.ok(a.sources_checked >= 4, `${l}: only ${a.sources_checked} sources read`);
    }
    assert.equal(g.safe, true);
    assert.equal(e.safe, true);
    assert.equal(w.safe, false);
    assert.ok(w.flags.some((f) => f.kind === 'protective_dns_block'));
  });
  await test('live: public test sites (reported; only the DNS-blocked ones must be unsafe)', async () => {
    const cases: Array<[string, boolean | null]> = [
      ['https://malware.testcategory.com/', false],
      ['https://phishing.testcategory.com/', false],
      ['http://malware.wicar.org/', false],
      ['https://wicar.org/', null],
      ['https://testsafebrowsing.appspot.com/s/malware.html', null],
      ['https://testsafebrowsing.appspot.com/s/phishing.html', null],
      ['https://www.amtso.org/feature-settings-check-phishing-page/', null],
      ['http://nonexistent-zz-truvian-test.com/', true],
    ];
    for (const [url, expect] of cases) {
      const a = await urlScanVerdict({ url });
      show(url, a);
      if (expect !== null) assert.equal(a.safe, expect, url);
    }
  });
  await test('live: a domain picked from the live Phishing.Database list is flagged', async () => {
    const snap = await listSnapshot('pd_domains');
    assert.equal(snap.status, 'ok', snap.error ?? 'list unavailable');
    const set = (snap.data as { set: Set<string> }).set;
    let pick = '';
    for (const d of set) { if (/^[a-z0-9-]+\.(?:com|net|org)$/.test(d)) { pick = d; break; } }
    assert.ok(pick, 'no plain .com/.net/.org domain in the list');
    const a = await urlScanVerdict({ url: `http://${pick}/` });
    show(`Phishing.Database domain ${pick}`, a);
    assert.equal(a.safe, false);
    assert.ok(a.flags.some((f) => f.source === 'pd_domains'));
  });
}

await app.close();
if (failures.length) {
  console.error(`${failures.length} failed:\n  ${failures.join('\n  ')}`);
  process.exit(1);
}
console.log(`${passed} passed${process.env.LIVE === '1' ? ' (including live)' : ''}`);
