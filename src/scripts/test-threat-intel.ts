/**
 * Tests for the THREAT_INTELLIGENCE_INDICATOR handler (src/live/threat.ts).
 *
 *   npx tsx src/scripts/test-threat-intel.ts          offline: parsing, feed parsers, wording and edge cases on synthetic fixtures
 *   LIVE=1 npx tsx src/scripts/test-threat-intel.ts   also against the live feeds (examples picked from the live lists at run time)
 *
 * The offline feed fixtures below are synthetic (RFC 5737 / RFC 3849
 * documentation addresses and example.* names); no live feed entry is
 * hardcoded. Domain and URL tests reuse src/scripts/fixtures/urlscan-dns.json,
 * raw DoH responses Truvian captured on 2026-12-23 for its own test names
 * (malware.wicar.org, example.com and a name that does not exist).
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LiveInputError, LiveUpstreamError } from '../live/common.js';
import {
  actorLookupKeys, canonicalIPv6, evaluateThreat, feedSnapshot, normalizeActor, normalizeDomain, normalizeUrl,
  parseCidr, parseDropJson, parseFeodoJson, parseIndicator, parseIpList, parseIpsum, parseKevJson, parseSslblCsv, parseTorList, planFor, refang,
  threatIndicator,
  type FeedSnapshot, type IpSetData, type KevData, type ParsedIndicator, type SslblData, type ThreatAnswer,
} from '../live/threat.js';
import {
  isSharedHost, listSnapshot, parseDnsResponse, parseDomainList, parseLinkList,
  type DnsResult, type DomainListData, type LinkListData, type ResolverId,
} from '../live/hostintel.js';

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

// ---------------------------------------------------------------- synthetic fixtures

const FEODO_JSON = JSON.stringify([
  { ip_address: '203.0.113.10', port: 443, status: 'online', hostname: null, as_number: 64500, as_name: 'EXAMPLE-AS', country: 'AU', first_seen: '2026-01-02 03:04:05', last_online: '2026-01-09', malware: 'QakBot' },
  { ip_address: '198.51.100.7', port: 8080, status: 'offline', hostname: 'c2.example.net', as_number: 64501, as_name: 'OTHER-AS', country: 'DE', first_seen: '2025-11-01 00:00:00', last_online: '2025-12-01', malware: 'Emotet' },
  { ip_address: '198.51.100.8', port: 443, status: 'offline', hostname: null, as_number: 64501, as_name: 'OTHER-AS', country: 'DE', first_seen: '2025-12-01 00:00:00', last_online: '2026-01-01', malware: 'Emotet' },
]);
const DROP_V4_JSON = [
  '{"cidr":"203.0.114.0/24","sblid":"SBL000001","rir":"apnic"}',
  '{"cidr":"198.51.100.0/25","sblid":"SBL000002","rir":"arin"}',
  '{"type":"metadata","timestamp":1797953204,"size":100,"records":2,"copyright":"(c) 2026 The Spamhaus Project SLU","terms":"https://www.spamhaus.org/drop/terms/"}',
].join('\n');
const DROP_V6_JSON = [
  '{"cidr":"2001:db9::/32","sblid":"SBL000003","rir":"ripencc"}',
  '{"type":"metadata","timestamp":1797944204,"size":80,"records":1,"copyright":"(c) 2026 The Spamhaus Project SLU"}',
].join('\n');
const ET_TXT = '# compromised\n192.0.2.10\n192.0.2.11\n';
const CINS_TXT = '192.0.2.20\n192.0.2.21\n';
const BLDE_TXT = '# blocklist.de\n192.0.2.30\n192.0.2.31\n';
const IPSUM_TXT = '# IPsum Threat Intelligence Feed\n#\n# Last update: Fri, 25 Dec 2026 03:00:05 +0100\n#\n# IP\tnumber of blacklists\n#\n192.0.2.50\t3\n192.0.2.51\t1\nnot-an-ip\t4\n';
const TOR_TXT = '192.0.2.40\n192.0.2.41\n2001:0db8:0000:0000:0000:0000:0000:00aa\n';
const PD_DOMAINS_TXT = ['phish.example.com', 'bad-parent.example', 'tenant1.vercel.app', 'dweb.link', 'sites.google.com', ''].join('\n');
const PD_LINKS_TXT = [
  'http://phish.example.com/login',
  'http://listed-host.example.net/verify/account.php',
  'http://listed-host.example.net/other',
  'https://sites.google.com/view/some-tenant-page',
  'http://203.0.113.50/login',
  'not a url',
].join('\n');
const SSLBL_CSV = [
  '################################################################',
  '# abuse.ch SSLBL SSL Certificate Blacklist (SHA1 Fingerprints) #',
  '################################################################',
  '2026-12-01 10:00:00,aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa,PureRAT C&C',
  '2026-11-01 09:00:00,bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb,Malware C&C',
  '2026-10-01 08:00:00,cccccccccccccccccccccccccccccccccccccccc,Quakbot C&C',
].join('\n');
const KEV_JSON = JSON.stringify({
  title: 'CISA Catalog of Known Exploited Vulnerabilities', catalogVersion: '2026.12.22', dateReleased: '2026-12-22T17:44:22.000Z', count: 2,
  vulnerabilities: [
    { cveID: 'CVE-2026-99999', vendorProject: 'Example Vendor', product: 'Example Product', vulnerabilityName: 'Example Vulnerability', dateAdded: '2026-12-20', shortDescription: 'Synthetic test entry.', requiredAction: 'Apply updates.', knownRansomwareCampaignUse: 'Known', notes: null },
    { cveID: 'CVE-2025-12345', vendorProject: 'Other Vendor', product: 'Other Product', vulnerabilityName: 'Other Vulnerability', dateAdded: '2025-06-01', shortDescription: 'Synthetic test entry.', knownRansomwareCampaignUse: 'Unknown' },
  ],
});

const READ_AT = '2026-12-23T00:00:00.000Z';
const DNS_FIXTURE = JSON.parse(readFileSync(new URL('./fixtures/urlscan-dns.json', import.meta.url), 'utf8')) as { responses: Record<string, Record<ResolverId, string>> };

/** The four resolvers' captured DoH answers for one of Truvian's test names. */
function capturedDns(name: string): Partial<Record<ResolverId, DnsResult>> {
  const r = DNS_FIXTURE.responses[name];
  if (!r) throw new Error(`no captured DNS for ${name}`);
  const out: Partial<Record<ResolverId, DnsResult>> = {};
  for (const [id, hex] of Object.entries(r)) out[id as ResolverId] = parseDnsResponse(Buffer.from(hex, 'hex'));
  return out;
}

/** DNS where every resolver resolves the name normally to one address. */
function plainDns(ip = '192.0.2.80'): Partial<Record<ResolverId, DnsResult>> {
  const a = { rcode: 0, addresses: [ip], cname: [] };
  return { quad9: a, quad9_unfiltered: a, cloudflare_security: a, cloudflare: a };
}

function buildSnaps(overrides: Record<string, FeedSnapshot | undefined> = {}): Record<string, FeedSnapshot | undefined> {
  const ok = (id: string, parsed: { data: unknown; entries: number; hosts?: number }): FeedSnapshot => ({
    id, status: 'ok', fetched_at: READ_AT, last_modified: null, entries: parsed.entries, ...(parsed.hosts !== undefined ? { hosts: parsed.hosts } : {}), data: parsed.data,
  });
  const snaps: Record<string, FeedSnapshot | undefined> = {
    feodo: ok('feodo', parseFeodoJson(FEODO_JSON)),
    spamhaus_drop_v4: ok('spamhaus_drop_v4', parseDropJson(DROP_V4_JSON)),
    spamhaus_drop_v6: ok('spamhaus_drop_v6', parseDropJson(DROP_V6_JSON)),
    et_compromised: ok('et_compromised', parseIpList(ET_TXT)),
    cins: ok('cins', parseIpList(CINS_TXT)),
    blocklistde: ok('blocklistde', parseIpList(BLDE_TXT)),
    ipsum: ok('ipsum', parseIpsum(IPSUM_TXT)),
    tor_exit: ok('tor_exit', parseTorList(TOR_TXT)),
    pd_domains: ok('pd_domains', parseDomainList(PD_DOMAINS_TXT)),
    pd_links: ok('pd_links', parseLinkList(PD_LINKS_TXT)),
    sslbl_cert: ok('sslbl_cert', parseSslblCsv(SSLBL_CSV)),
    cisa_kev: ok('cisa_kev', parseKevJson(KEV_JSON)),
  };
  for (const [k, v] of Object.entries(overrides)) snaps[k] = v;
  return snaps;
}

/** Domains and URLs get DNS where every resolver answers normally unless `dns` is given. */
function ev(input: string, overrides: Record<string, FeedSnapshot | undefined> = {}, dns?: Partial<Record<ResolverId, DnsResult>>): ThreatAnswer {
  const parsed = parseIndicator(input);
  const domainHost = (parsed.type === 'domain' || parsed.type === 'url') && normalizeDomain(parsed.host!) === parsed.host;
  return evaluateThreat(parsed, buildSnaps(overrides), READ_AT, dns ?? (domainHost ? plainDns() : {}));
}

function unavailableSnap(id: string, error = 'HTTP 503'): FeedSnapshot {
  return { id, status: 'unavailable', fetched_at: READ_AT, error };
}

function commonChecks(a: ThreatAnswer, label: string) {
  assert.ok(a.answer.length > 40, `${label}: answer too short`);
  assert.ok(a.brief.length > 0 && a.brief.length <= 80, `${label}: brief length ${a.brief.length}: ${a.brief}`);
  assert.equal(a.read_at, READ_AT);
  assert.equal(typeof a.malicious, 'boolean');
  assert.ok(a.method.length > 30, `${label}: method missing`);
  assert.ok(a.sources.length >= 1, `${label}: no sources`);
  for (const s of a.sources) {
    assert.ok(s.name && s.url && s.value, `${label}: source missing fields`);
    assert.ok(['listed', 'not_listed', 'unavailable'].includes(s.status));
  }
  for (const f of a.feeds) {
    assert.ok(f.name && f.url && f.id, `${label}: feed missing fields`);
    if (f.status === 'ok' && f.kind === 'protective_dns') {
      // A resolver is a live query, not a list: no entry count.
      assert.equal(f.entries, null);
      assert.equal(typeof f.fetched_at, 'string');
    } else if (f.status === 'ok') {
      assert.equal(typeof f.entries, 'number');
      assert.equal(typeof f.fetched_at, 'string');
      assert.ok((f.entries ?? 0) > 0);
    } else {
      assert.ok(f.error, `${label}: unavailable feed without an error`);
      assert.equal(f.entries, null);
    }
  }
  // Determinism: the same inputs give byte-identical output.
  assert.ok(!/random|Math\.random/.test(a.answer));
  // OpenPhish was removed on 23 Dec 2026 (its terms require consent for commercial use).
  assert.ok(!/openphish/i.test(JSON.stringify(a)), `${label}: mentions OpenPhish`);
  assert.ok(!/verified (clean|safe)/i.test(a.answer), `${label}: says verified`);
}

// ---------------------------------------------------------------- parsing

await test('parse: IPv4 forms', () => {
  assert.deepEqual(parseIndicator('8.8.8.8'), { type: 'ipv4', value: '8.8.8.8', raw: '8.8.8.8', family: 4 });
  assert.equal(parseIndicator(' 8.8.8.8:443 ').value, '8.8.8.8');
  assert.equal(parseIndicator('185[.]220[.]101[.]4').value, '185.220.101.4');
  assert.equal(parseIndicator('(185.220.101.4)'.replace(/[()]/g, '')).value, '185.220.101.4');
  assert.equal(parseIndicator('"1.1.1.1"').value, '1.1.1.1');
  assert.throws(() => parseIndicator('008.008.008.008'), LiveInputError);
  assert.throws(() => parseIndicator('999.1.1.1'), LiveInputError);
  assert.throws(() => parseIndicator('1.2.3'), LiveInputError);
});

await test('parse: IPv6 forms and canonical text', () => {
  assert.equal(parseIndicator('2001:0db8:0000:0000:0000:0000:0000:0001').value, '2001:db8::1');
  assert.equal(parseIndicator('2001:DB8::1').value, '2001:db8::1');
  assert.equal(parseIndicator('[2001:db8::1]:443').value, '2001:db8::1');
  assert.equal(canonicalIPv6('::ffff:192.0.2.1'), '::ffff:c000:201');
  assert.equal(canonicalIPv6('2001:db8:0:0:1:0:0:1'), '2001:db8::1:0:0:1');
  assert.equal(canonicalIPv6('::'), '::');
  assert.equal(canonicalIPv6('2001:db8::1%eth0'), null);
  assert.equal(canonicalIPv6('1:2:3:4:5:6:7:8:9'), null);
});

await test('parse: CIDR', () => {
  const v4 = parseCidr('203.0.113.77/24')!;
  assert.equal(v4.network, '203.0.113.0');
  assert.equal(v4.prefix, 24);
  assert.equal(parseIndicator('203.0.113.77/24').value, '203.0.113.0/24');
  const v6 = parseCidr('2001:db8::1/32')!;
  assert.equal(v6.family, 6);
  assert.equal(v6.network, '2001:db8::');
  assert.equal(parseIndicator('2001:db8::/32').type, 'cidr');
  assert.throws(() => parseIndicator('203.0.113.0/33'), (err: unknown) => err instanceof LiveInputError && /not a valid CIDR block/.test((err as Error).message));
  assert.throws(() => parseIndicator('not-an-ip/24'), (err: unknown) => err instanceof LiveInputError && /not a valid CIDR block/.test((err as Error).message));
  // Not a CIDR and not a URL without a scheme: the generic message, not a misleading one.
  assert.throws(() => parseIndicator('/etc/passwd'), (err: unknown) => err instanceof LiveInputError && /not an IP address, domain, URL/.test((err as Error).message));
  assert.throws(() => parseIndicator('evil.example/login'), (err: unknown) => err instanceof LiveInputError && /without a scheme/.test((err as Error).message));
});

await test('parse: domains and URLs', () => {
  assert.equal(parseIndicator('Example.COM.').value, 'example.com');
  assert.equal(parseIndicator('*.example.com').value, 'example.com');
  assert.equal(parseIndicator('example.com:8080').value, 'example.com');
  assert.equal(normalizeDomain('bad..example.com'), null);
  assert.equal(normalizeDomain('1.2.3.4'), null);
  assert.equal(normalizeDomain('localhost'), null);
  assert.equal(parseIndicator('hxxps://bad[.]example.com/login').value, 'https://bad.example.com/login');
  assert.equal(parseIndicator('http://Example.com:80/a?b=1#frag').value, 'http://example.com/a?b=1');
  assert.equal(parseIndicator('https://example.com:8443/x').value, 'https://example.com:8443/x');
  const u = normalizeUrl('https://Example.COM/Path')!;
  assert.equal(u.host, 'example.com');
  assert.equal(u.key, 'https://example.com/Path');
  assert.throws(() => parseIndicator('ftp://example.com/file'), LiveInputError);
  assert.throws(() => parseIndicator('evil.example/login'), (err: unknown) => err instanceof LiveInputError && /without a scheme/.test((err as Error).message));
  assert.throws(() => parseIndicator('evil.example:8443/a?b=1'), LiveInputError);
  // A dotted actor-style name with a space is still an actor, not a URL.
  assert.equal(parseIndicator('Team X').type, 'actor');
});

await test('parse: hashes, CVEs and actors', () => {
  assert.equal(parseIndicator('D41D8CD98F00B204E9800998ECF8427E').type, 'md5');
  assert.equal(parseIndicator('a'.repeat(40)).type, 'sha1');
  assert.equal(parseIndicator('A'.repeat(64)).type, 'sha256');
  assert.equal(parseIndicator('cve-2026-138442').value, 'CVE-2026-138442');
  assert.equal(parseIndicator('CVE-2024-12345').type, 'cve');
  assert.throws(() => parseIndicator('CVE-2024-1'), LiveInputError);
  assert.equal(parseIndicator('QakBot').type, 'actor');
  assert.equal(parseIndicator('Lazarus Group').value, 'Lazarus Group');
  assert.equal(parseIndicator('APT29').type, 'actor');
  assert.throws(() => parseIndicator(''), LiveInputError);
  assert.throws(() => parseIndicator('   '), LiveInputError);
  assert.throws(() => parseIndicator('hello world!'), LiveInputError);
  assert.throws(() => parseIndicator('x'.repeat(2049)), LiveInputError);
  assert.throws(() => parseIndicator('bad\u0007indicator'), LiveInputError);
  assert.equal(refang('hxxp://a[.]b[:]80'), 'http://a.b:80');
});

await test('parsers: synthetic feeds', () => {
  const feodo = parseFeodoJson(FEODO_JSON);
  assert.equal(feodo.entries, 3);
  assert.equal(feodo.data.byIp.get('203.0.113.10')![0]!.malware, 'QakBot');
  assert.deepEqual(feodo.data.byActor.get('qakbot')!.map((g) => g.malware), ['QakBot']);
  assert.equal(feodo.data.byActor.get('emotet')![0]!.entries.length, 2);
  assert.throws(() => parseFeodoJson('[]'), /0 entries/);
  assert.throws(() => parseFeodoJson('{}'), /not an array/);

  const drop = parseDropJson(DROP_V4_JSON);
  assert.equal(drop.entries, 2);
  assert.equal(drop.data.copyright, '(c) 2026 The Spamhaus Project SLU');
  assert.equal(drop.data.ranges[0]!.cidr, '198.51.100.0/25');

  assert.equal(parseIpList(ET_TXT).entries, 2);
  assert.throws(() => parseIpList('# nothing\n'), /0 entries/);
  const tor = parseTorList(TOR_TXT);
  assert.ok(tor.data.set.has('192.0.2.40'));
  assert.ok(tor.data.set.has('2001:db8::aa'));

  const pdd = parseDomainList(PD_DOMAINS_TXT);
  assert.equal(pdd.entries, 5);
  assert.ok(pdd.data.set.has('bad-parent.example'));
  const pdl = parseLinkList(PD_LINKS_TXT);
  assert.equal(pdl.entries, 5);
  assert.equal(pdl.hosts, 4);
  assert.deepEqual(pdl.data.hosts.get('listed-host.example.net'), ['http://listed-host.example.net/other', 'http://listed-host.example.net/verify/account.php']);

  const ssl = parseSslblCsv(SSLBL_CSV);
  assert.equal(ssl.entries, 3);
  assert.equal(ssl.data.bySha1.get('a'.repeat(40))!.reason, 'PureRAT C&C');
  assert.equal(ssl.data.byActor.get('purerat')!.length, 1);
  assert.equal(ssl.data.byActor.get('malware'), undefined, 'generic "Malware C&C" reason is not an attribution');
  assert.ok(ssl.data.byActor.get('quakbot'));

  const kev = parseKevJson(KEV_JSON);
  assert.equal(kev.entries, 2);
  assert.equal(kev.data.catalogVersion, '2026.12.22');
  assert.equal(kev.data.byCve.get('CVE-2026-99999')!.dateAdded, '2026-12-20');
  assert.throws(() => parseKevJson('{"vulnerabilities":[]}'), /0 entries/);

  assert.deepEqual(actorLookupKeys('Qbot'), ['qakbot', 'quakbot', 'qbot']);
  assert.deepEqual(actorLookupKeys('Heodo'), ['emotet', 'heodo']);
  assert.equal(normalizeActor('PureRAT C&C'), 'purerat');
});

await test('plan: domains and URLs use the host checks, with URLhaus and ThreatFox not checked', () => {
  for (const i of ['example.com', 'https://example.com/x']) {
    const plan = planFor(parseIndicator(i));
    assert.deepEqual(plan.ids, []);
    assert.equal(plan.host, true);
    assert.deepEqual(plan.unavailable, ['urlhaus', 'threatfox']);
  }
  assert.equal(planFor(parseIndicator('8.8.8.8')).host, undefined);
  assert.ok(isSharedHost('vercel.app') && isSharedHost('dweb.link') && !isSharedHost('tenant1.vercel.app'));
});

// ---------------------------------------------------------------- IPv4 wording and rules

await test('IPv4 not listed: false, six feeds checked, Tor exit false', () => {
  const a = ev('192.0.2.200');
  commonChecks(a, 'not-listed');
  assert.equal(a.malicious, false);
  assert.equal(a.tor_exit, false);
  assert.equal(a.feeds_checked, 6);
  assert.equal(a.feeds_unavailable, 1, 'only ThreatFox is unavailable in the synthetic set');
  assert.ok(a.answer.startsWith('192.0.2.200 is not reported as malicious in the 6 malicious-activity feeds checked'));
  assert.ok(a.answer.includes('It is not a Tor exit node.'));
  assert.ok(a.answer.includes('Not checked: ThreatFox (abuse.ch)'));
  assert.ok(a.answer.includes('Not being listed is not a statement that the address is safe.'));
  assert.equal(a.listings.length, 0);
  assert.ok(a.brief.includes('Not reported in 6 malicious feeds'));
});

await test('IPv4 in Feodo Tracker: true with family, first seen and feed URL', () => {
  const a = ev('203.0.113.10');
  commonChecks(a, 'feodo');
  assert.equal(a.malicious, true);
  assert.equal(a.listings.length, 1);
  assert.equal(a.listings[0]!.feed, 'feodo');
  assert.equal(a.listings[0]!.url, 'https://feodotracker.abuse.ch/downloads/ipblocklist.json');
  assert.equal((a.listings[0]!.details.entries as Array<{ malware: string }>)[0]!.malware, 'QakBot');
  assert.ok(a.answer.includes('reported as malicious in 1 of the 6 malicious-activity feeds checked'));
  assert.ok(a.answer.includes('https://feodotracker.abuse.ch/downloads/ipblocklist.json'));
  assert.ok(a.answer.includes('QakBot command-and-control server'));
  assert.ok(a.answer.includes('first seen 2026-01-02 03:04:05 UTC'));
  assert.ok(a.answer.includes('The other 5 feeds checked did not list it'));
  assert.ok(a.brief.startsWith('Malicious: Feodo lists it as QakBot C2'));
  const src = a.sources.find((s) => s.name.startsWith('Feodo'))!;
  assert.equal(src.status, 'listed');
  assert.ok(src.value.includes('QakBot'));
  // "a QakBot ... server" but "an Emotet ... server".
  assert.ok(a.answer.includes('as a QakBot command-and-control server'));
  // 198.51.100.7 is also inside the synthetic DROP netblock 198.51.100.0/25, so two feeds list it.
  const em = ev('198.51.100.7');
  assert.equal(em.malicious, true);
  assert.ok(em.answer.includes('as an Emotet command-and-control server'));
  assert.ok(em.answer.includes('inside the netblock 198.51.100.0/25'));
  assert.equal(em.listings.length, 2);
  assert.ok(em.brief.length <= 80);
});

await test('IPv4 in Spamhaus DROP by CIDR range', () => {
  const a = ev('203.0.114.55');
  commonChecks(a, 'drop');
  assert.equal(a.malicious, true);
  assert.equal(a.listings[0]!.kind, 'cidr_block');
  assert.equal(a.listings[0]!.details.cidr, '203.0.114.0/24');
  assert.equal(a.listings[0]!.details.sblid, 'SBL000001');
  assert.ok(a.answer.includes('inside the netblock 203.0.114.0/24 (SBL000001, apnic)'));
  assert.ok(a.brief.includes('Spamhaus DROP 203.0.114.0/24'));
  // The /25 block 198.51.100.0/25 covers .0 to .127 only.
  assert.equal(ev('198.51.100.127').malicious, true);
  assert.equal(ev('198.51.100.128').malicious, false);
  // Boundary: the last address of a /24 is inside it.
  assert.equal(ev('203.0.114.255').malicious, true);
});

await test('IPv4 in Emerging Threats, CINS and blocklist.de', () => {
  const et = ev('192.0.2.10');
  assert.equal(et.malicious, true);
  assert.equal(et.listings[0]!.feed, 'et_compromised');
  assert.ok(et.answer.includes('compromised host'));
  const cins = ev('192.0.2.20');
  assert.equal(cins.malicious, true);
  assert.equal(cins.listings[0]!.feed, 'cins');
  assert.ok(cins.answer.includes('CINS Army'));
  const bl = ev('192.0.2.30');
  assert.equal(bl.malicious, true);
  assert.equal(bl.listings[0]!.feed, 'blocklistde');
  assert.ok(bl.brief.includes('blocklist.de'));
});

await test('IPsum: kept at 2 or more lists, with the update line', () => {
  const p = parseIpsum(IPSUM_TXT);
  assert.equal(p.entries, 1, 'only 192.0.2.50 is on 2 or more lists');
  assert.equal(p.data.all, 2, 'two valid address lines, the bad token skipped');
  assert.equal(p.data.counts.get('192.0.2.50'), 3);
  assert.equal(p.data.counts.has('192.0.2.51'), false);
  assert.equal(p.data.updated, 'Fri, 25 Dec 2026 03:00:05 +0100');
  assert.throws(() => parseIpsum('# header only\n'), /0 entries/);
  const a = ev('192.0.2.50');
  assert.equal(a.malicious, true);
  assert.equal(a.listings[0]!.feed, 'ipsum');
  assert.equal(a.listings[0]!.details.blocklists, 3);
  assert.ok(a.answer.includes('on 3 of the public blocklists it aggregates'));
  const one = ev('192.0.2.51');
  assert.equal(one.malicious, false, 'one list only is below the IPsum level used');
  assert.ok(one.sources.some((x) => x.name.startsWith('IPsum') && x.status === 'not_listed'));
});

await test('Tor exit alone: fact reported, malicious stays false', () => {
  const a = ev('192.0.2.40');
  commonChecks(a, 'tor');
  assert.equal(a.malicious, false);
  assert.equal(a.tor_exit, true);
  assert.equal(a.listings.length, 0);
  assert.ok(a.answer.includes('is not reported as malicious in the 6 malicious-activity feeds checked'));
  assert.ok(a.answer.includes('It is also a Tor exit node'));
  assert.ok(a.answer.includes('anonymity infrastructure'));
  assert.ok(a.brief.includes('Tor exit'));
  const torSrc = a.sources.find((s) => s.name.startsWith('Tor exit'))!;
  assert.equal(torSrc.status, 'listed');
});

await test('IPv6: Spamhaus DROP v6 range and Tor exit list', () => {
  const a = ev('2001:db9:1::5');
  commonChecks(a, 'v6');
  assert.equal(a.malicious, true);
  assert.equal(a.listings[0]!.feed, 'spamhaus_drop_v6');
  assert.equal(a.listings[0]!.details.cidr, '2001:db9::/32');
  assert.equal(a.feeds_checked, 1);
  assert.ok(a.answer.includes('in 1 of the 1 malicious-activity feed checked'));
  const t = ev('2001:db8::aa');
  assert.equal(t.malicious, false);
  assert.equal(t.tor_exit, true);
  const t2 = ev('2001:0db8:0000:0000:0000:0000:0000:00AA');
  assert.equal(t2.tor_exit, true, 'IPv6 is canonicalised before the Tor list lookup');
});

await test('IPv4 Tor exit that is also on a malicious feed: both facts shown', () => {
  const snaps = buildSnaps();
  // Same synthetic fixture, but add 192.0.2.40 to blocklist.de's set.
  (snaps.blocklistde!.data as IpSetData).set.add('192.0.2.40');
  const a = evaluateThreat(parseIndicator('192.0.2.40'), snaps, READ_AT);
  assert.equal(a.malicious, true);
  assert.equal(a.tor_exit, true);
  assert.equal(a.listings[0]!.feed, 'blocklistde');
  assert.ok(a.answer.includes('It is also a Tor exit node'));
});

await test('CIDR input: overlap with DROP', () => {
  const hit = ev('203.0.114.128/25');
  commonChecks(hit, 'cidr-hit');
  assert.equal(hit.type, 'cidr');
  assert.equal(hit.malicious, true);
  assert.equal(hit.listings[0]!.details.overlap_count, 1);
  assert.ok(hit.answer.includes('overlaps malicious-activity netblocks'));
  const miss = ev('198.51.100.128/25');
  assert.equal(miss.malicious, false);
  assert.ok(miss.answer.includes('does not overlap any of the 2 netblocks'));
  const v6 = ev('2001:db9:2::/48');
  assert.equal(v6.malicious, true);
});

// ---------------------------------------------------------------- domain / URL

await test('domain: Quad9 and Cloudflare protective DNS block malware.wicar.org (captured DoH)', () => {
  const a = ev('malware.wicar.org', {}, capturedDns('malware.wicar.org'));
  commonChecks(a, 'wicar');
  assert.equal(a.type, 'domain');
  assert.equal(a.malicious, true);
  assert.equal(a.tor_exit, null);
  assert.deepEqual(a.listings.map((l) => l.feed), ['quad9', 'cloudflare_security']);
  assert.ok(a.listings.every((l) => l.kind === 'protective_dns_block' && l.details.match === 'dns_block'));
  assert.equal(a.listings[0]!.details.answer, 'NXDOMAIN');
  assert.equal(a.listings[1]!.details.answer, '0.0.0.0');
  assert.equal(a.brief, 'Malicious: Quad9 and Cloudflare protective DNS block this domain');
  assert.equal(a.feeds_checked, 4);
  assert.equal(a.feeds_unavailable, 2);
  assert.deepEqual(a.feeds.map((f) => f.id), ['quad9', 'cloudflare_security', 'pd_domains', 'pd_links', 'urlhaus', 'threatfox']);
  assert.deepEqual(a.sources.map((s) => s.status), ['listed', 'listed', 'not_listed', 'not_listed', 'unavailable', 'unavailable']);
  assert.ok(a.sources[0]!.value.startsWith('blocked: dns.quad9.net answered NXDOMAIN while Quad9 unfiltered resolver (9.9.9.10) resolves it'));
  assert.equal(a.sources[0]!.url, 'https://dns.quad9.net/dns-query');
  assert.ok(a.answer.startsWith('malware.wicar.org is reported as malicious in 2 of the 4 sources checked: Quad9 threat-blocking resolver (9.9.9.9): a protective resolver blocks this domain'));
  assert.ok(a.answer.includes('The other 2 sources checked did not list it: Phishing.Database ACTIVE phishing domains and Phishing.Database ACTIVE phishing links.'));
  assert.ok(a.answer.includes('Not checked: URLhaus (abuse.ch) and ThreatFox (abuse.ch)'));
  assert.ok(a.answer.includes("membership test for the domain"));
  assert.ok(a.answer.includes('nor a verdict on whoever owns the domain'));
  assert.ok(a.method.includes('a block counts only when the unfiltered twin resolves the name'));
  assert.ok(a.method.includes('MIT License'));
});

await test('domain: example.com and a name that does not exist (captured DoH) are not reported', () => {
  const a = ev('example.com', {}, capturedDns('example.com'));
  commonChecks(a, 'example.com');
  assert.equal(a.malicious, false);
  assert.equal(a.brief, 'Not reported in 4 sources checked');
  assert.ok(a.answer.startsWith('example.com is not reported as malicious in the 4 sources checked (Quad9 threat-blocking resolver (9.9.9.9), '));
  assert.ok(a.answer.endsWith('Not being listed is not a statement that the domain is safe.'));
  assert.ok(a.sources[0]!.value.startsWith('not blocked: resolves normally'));
  const nx = ev('nonexistent-zz-truvian-test.com', {}, capturedDns('nonexistent-zz-truvian-test.com'));
  commonChecks(nx, 'nxdomain');
  assert.equal(nx.malicious, false, 'NXDOMAIN at the protective resolver is not a block when the unfiltered twin agrees');
  assert.equal(nx.sources[0]!.status, 'not_listed');
  assert.ok(nx.sources[0]!.value.includes('the domain does not exist'));
  assert.ok(nx.answer.includes('does not resolve (NXDOMAIN at both unfiltered resolvers), so protective DNS has nothing to block'));
});

await test('domain: Phishing.Database domain list (exact and parent) and links on the host', () => {
  const a = ev('phish.example.com');
  commonChecks(a, 'pd-exact');
  assert.equal(a.malicious, true);
  assert.deepEqual(a.listings.map((l) => l.kind), ['phishing_domain', 'phishing_host']);
  assert.equal(a.listings[0]!.details.match, 'exact');
  assert.ok(a.answer.includes('the Phishing.Database ACTIVE phishing domains list (https://github.com/Phishing-Database/Phishing.Database/tree/master/phishing-domains-ACTIVE) lists phish.example.com as an active phishing domain'));
  assert.ok(a.answer.includes('lists 1 active phishing URL on phish.example.com: http://phish.example.com/login'));
  assert.equal(a.brief, 'Malicious: flagged by 2 of 4 sources checked');
  const parent = ev('sub.bad-parent.example');
  assert.equal(parent.malicious, true);
  assert.equal(parent.listings[0]!.details.match, 'parent');
  assert.equal(parent.listings[0]!.details.listed, 'bad-parent.example');
  assert.ok(parent.answer.includes('lists bad-parent.example, the parent domain of sub.bad-parent.example, as an active phishing domain'));
  assert.equal(parent.brief, 'Malicious: Phishing.Database lists its parent domain as phishing');
  assert.equal(ev('bad-parent.example').brief, 'Malicious: Phishing.Database lists it as an active phishing domain');
  // A listed domain that no longer resolves stays listed, and the answer says it does not resolve.
  const gone = ev('bad-parent.example', {}, capturedDns('nonexistent-zz-truvian-test.com'));
  assert.equal(gone.malicious, true);
  assert.ok(gone.answer.includes('bad-parent.example does not resolve (NXDOMAIN at both unfiltered resolvers)'));
  const host = ev('listed-host.example.net');
  assert.equal(host.malicious, true);
  assert.equal(host.brief, 'Malicious: Phishing.Database lists phishing URLs on this host');
  assert.equal(host.listings[0]!.details.urls_on_host, 2);
  // A listed subdomain does not list its parent: example.com is not flagged by phish.example.com.
  const up = ev('example.com');
  assert.equal(up.malicious, false);
  const clean = ev('clean.example.org');
  assert.equal(clean.malicious, false);
  assert.equal(clean.feeds_checked, 4);
  assert.equal(clean.feeds_unavailable, 2);
});

await test('URL: exact listed URL, other path on a listed host, DNS block of the host, IP host', () => {
  const exact = ev('http://listed-host.example.net/verify/account.php');
  commonChecks(exact, 'url-exact');
  assert.equal(exact.type, 'url');
  assert.equal(exact.malicious, true);
  assert.equal(exact.listings.length, 1);
  assert.equal(exact.listings[0]!.details.match, 'exact_url');
  assert.equal(exact.brief, 'Malicious: Phishing.Database lists this exact phishing URL');
  // Scheme, case and default port are normalised before the exact match.
  assert.equal(ev('HTTPS://LISTED-HOST.EXAMPLE.NET:443/other').listings[0]!.details.match, 'exact_url');
  const other = ev('http://listed-host.example.net/new');
  assert.equal(other.malicious, true);
  assert.equal(other.listings[0]!.kind, 'phishing_host');
  assert.ok(other.answer.includes('this exact URL is not among them'));
  assert.ok(other.sources.find((s) => s.name.endsWith('links'))!.value.includes('(this exact URL not listed)'));
  const dns = ev('https://malware.wicar.org/data/eicar.com', {}, capturedDns('malware.wicar.org'));
  assert.equal(dns.malicious, true);
  assert.equal(dns.brief, 'Malicious: Quad9 and Cloudflare protective DNS block this domain');
  assert.ok(dns.answer.includes('membership test for the URL'));
  assert.ok(dns.answer.includes('nor a verdict on whoever owns the host'));
  const none = ev('http://clean.example.org/');
  commonChecks(none, 'url-clean');
  assert.equal(none.malicious, false);
  assert.ok(none.answer.includes('The DNS and domain checks judge the host clean.example.org'));
  assert.ok(none.answer.includes('Not being listed is not a statement that the URL is safe.'));
  // An IP-address host: no DNS query, the two lists only.
  const ip = ev('http://203.0.113.50/login');
  commonChecks(ip, 'url-ip');
  assert.equal(ip.malicious, true);
  assert.equal(ip.listings[0]!.details.match, 'exact_url');
  assert.ok(!ip.feeds.some((f) => f.kind === 'protective_dns'));
  const ipClean = ev('http://203.0.113.99/');
  assert.equal(ipClean.malicious, false);
  assert.equal(ipClean.feeds_checked, 2);
  assert.ok(ipClean.answer.includes('Protective DNS was not queried because the host is an IP address'));
});

await test('shared hosts: entries for the shared host or other tenants are reported, not counted', () => {
  const ipfs = ev('dweb.link');
  commonChecks(ipfs, 'dweb');
  assert.equal(ipfs.malicious, false);
  assert.ok(ipfs.answer.includes('includes dweb.link, a shared host where many unrelated people publish'));
  assert.ok(ipfs.sources.find((s) => s.name.endsWith('domains'))!.value.includes('only a shared-host entry matched'));
  const google = ev('sites.google.com');
  assert.equal(google.malicious, false);
  assert.ok(google.answer.includes("those are other tenants' pages"));
  const tenantPage = ev('https://sites.google.com/view/some-tenant-page');
  assert.equal(tenantPage.malicious, true);
  assert.equal(tenantPage.listings[0]!.details.match, 'exact_url');
  const otherPage = ev('https://sites.google.com/view/another-page');
  assert.equal(otherPage.malicious, false);
  assert.ok(otherPage.answer.includes('this exact URL is not among them, so they are not counted as a listing of this URL'));
  // A listed tenant of a hosting suffix is flagged; the suffix itself is not.
  assert.equal(ev('tenant1.vercel.app').malicious, true);
  assert.equal(ev('login.tenant1.vercel.app').listings[0]!.details.listed, 'tenant1.vercel.app');
  assert.equal(ev('vercel.app').malicious, false);
});

await test('domain sources failing: unavailable, inconclusive, and still answered from the rest', () => {
  const wicar = capturedDns('malware.wicar.org');
  // Quad9 down; Cloudflare's block still counts.
  const q9down = ev('malware.wicar.org', {}, { ...wicar, quad9: { error: 'TimeoutError: no answer in 6000 ms' } });
  commonChecks(q9down, 'quad9-down');
  assert.equal(q9down.malicious, true);
  assert.equal(q9down.brief, 'Malicious: Cloudflare protective DNS blocks this domain');
  assert.equal(q9down.feeds_checked, 3);
  assert.equal(q9down.feeds_unavailable, 3);
  assert.ok(q9down.answer.includes('Unavailable and not checked: Quad9 threat-blocking resolver (9.9.9.9): TimeoutError: no answer in 6000 ms.'));
  assert.equal(q9down.sources[0]!.status, 'unavailable');
  // Quad9 blocks but its unfiltered twin cannot be read: inconclusive, never a block.
  const incon = ev('malware.wicar.org', {}, { ...wicar, quad9_unfiltered: { error: 'HTTP 502' } });
  assert.equal(incon.listings.filter((l) => l.feed === 'quad9').length, 0);
  assert.equal(incon.sources[0]!.status, 'unavailable');
  assert.ok(incon.sources[0]!.value.startsWith('inconclusive: dns.quad9.net answered NXDOMAIN, but Quad9 unfiltered resolver (9.9.9.10) could not be read'));
  // Lists down: DNS alone answers, and the lists are named as unavailable.
  const listsDown = ev('example.com', { pd_domains: unavailableSnap('pd_domains', 'GitHub: HTTP 403; phish.co.za: HTTP 503'), pd_links: unavailableSnap('pd_links', 'HTTP 503') }, capturedDns('example.com'));
  commonChecks(listsDown, 'lists-down');
  assert.equal(listsDown.malicious, false);
  assert.equal(listsDown.feeds_checked, 2);
  assert.ok(listsDown.answer.includes('Phishing.Database ACTIVE phishing domains: GitHub: HTTP 403; phish.co.za: HTTP 503'));
  assert.equal(listsDown.sources[2]!.status, 'unavailable');
});

// ---------------------------------------------------------------- SHA1, CVE, actor

await test('SHA1 on SSLBL: true with listing reason; generic reason is not an attribution', () => {
  const a = ev('a'.repeat(40));
  commonChecks(a, 'sha1');
  assert.equal(a.malicious, true);
  assert.equal(a.listings[0]!.feed, 'sslbl_cert');
  assert.equal(a.listings[0]!.details.reason, 'PureRAT C&C');
  assert.ok(a.answer.includes('added 2026-12-01 10:00:00 UTC'));
  assert.ok(a.answer.includes('not a file hash'));
  assert.ok(a.answer.includes('Not checked: MalwareBazaar (abuse.ch)'));
  const generic = ev('b'.repeat(40));
  assert.equal(generic.malicious, true, 'the hash is listed even though the reason is generic');
  assert.equal(ev('d'.repeat(40)).malicious, false);
  assert.equal(ev('d'.repeat(40)).feeds_checked, 1);
});

await test('CVE in CISA KEV: true, says exploited in the wild', () => {
  const a = ev('CVE-2026-99999');
  commonChecks(a, 'kev');
  assert.equal(a.malicious, true);
  assert.equal(a.listings[0]!.feed, 'cisa_kev');
  assert.equal(a.listings[0]!.details.dateAdded, '2026-12-20');
  assert.ok(a.answer.includes('as exploited in the wild'));
  assert.ok(a.answer.includes('added 2026-12-20, Example Vendor Example Product'));
  assert.ok(a.answer.includes('catalog version 2026.12.22, 2 entries'));
  assert.ok(a.answer.includes('known ransomware campaign use'));
  assert.ok(a.brief.includes('In CISA KEV'));
  assert.equal(a.feeds_checked, 1);
  assert.equal(a.feeds_unavailable, 0);
});

await test('CVE not in KEV: false with the not-exploited caveat', () => {
  const a = ev('cve-2024-0001');
  commonChecks(a, 'kev-miss');
  assert.equal(a.malicious, false);
  assert.equal(a.indicator, 'CVE-2024-0001');
  assert.ok(a.answer.includes('is not listed in CISA\'s Known Exploited Vulnerabilities catalog'));
  assert.ok(a.answer.includes('Not being in KEV does not mean the vulnerability has not been exploited.'));
  assert.ok(a.brief.includes('Not in CISA KEV'));
});

await test('actor: Feodo and SSLBL attributions, aliases, and a name with none', () => {
  const q = ev('QakBot');
  commonChecks(q, 'actor-qakbot');
  assert.equal(q.malicious, true);
  assert.equal(q.listings.length, 2);
  assert.equal(q.listings[0]!.feed, 'feodo');
  assert.equal(q.listings[0]!.details.malware !== undefined, true);
  assert.ok(q.answer.includes('carries 1 botnet C2 IP address attributed to QakBot: 203.0.113.10'));
  assert.ok(q.answer.includes('with listing reason "Quakbot C&C"'));
  assert.ok(q.answer.includes('malicious: true means feeds attribute malicious infrastructure to this name'));
  assert.ok(q.answer.includes('Not checked: ThreatFox (abuse.ch)'));
  // Aliases from Feodo Tracker's own page.
  assert.equal(ev('Qbot').malicious, true);
  assert.equal(ev('Heodo').malicious, true, 'Heodo is Emotet in Feodo Tracker');
  assert.equal(ev('Emotet').listings[0]!.details.malware !== undefined, true);
  assert.equal(ev('PureRAT').listings.length, 1);
  assert.equal(ev('PureRAT').listings[0]!.feed, 'sslbl_cert');
  const none = ev('Lazarus Group');
  commonChecks(none, 'actor-none');
  assert.equal(none.malicious, false);
  assert.ok(none.answer.startsWith('No IOCs attributed to "Lazarus Group" appear in the 2 feeds checked'));
  assert.ok(none.answer.includes('not a statement that the actor or family is inactive or harmless'));
  // "Malware" must not match SSLBL's generic "Malware C&C" reason.
  assert.equal(ev('Malware').malicious, false);
});

// ---------------------------------------------------------------- failure handling

await test('one feed failing: listed as unavailable, counted down, never as not listed', () => {
  const a = ev('203.0.113.10', { feodo: unavailableSnap('feodo', 'HTTP 503') });
  commonChecks(a, 'feodo-down');
  assert.equal(a.malicious, false);
  assert.equal(a.feeds_checked, 5);
  assert.equal(a.feeds_unavailable, 2);
  assert.ok(a.answer.includes('Feodo Tracker botnet C2 IP blocklist: HTTP 503'));
  assert.ok(a.answer.includes('in the 5 malicious-activity feeds checked'));
  const f = a.feeds.find((x) => x.id === 'feodo')!;
  assert.equal(f.status, 'unavailable');
  assert.equal(f.error, 'HTTP 503');
  const s = a.sources.find((x) => x.name.startsWith('Feodo'))!;
  assert.equal(s.status, 'unavailable');
  assert.ok(s.value.includes('HTTP 503'));
  // The same feed still lists a different address that the remaining feeds do not cover.
  assert.equal(ev('192.0.2.10', { tor_exit: unavailableSnap('tor_exit', 'HTTP 403') }).tor_exit, null);
});

await test('Tor list unavailable: tor_exit is null and the answer says so', () => {
  const a = ev('192.0.2.200', { tor_exit: unavailableSnap('tor_exit', 'HTTP 403 (the source allows one fetch every 30 minutes)') });
  commonChecks(a, 'tor-down');
  assert.equal(a.malicious, false);
  assert.equal(a.tor_exit, null);
  assert.equal(a.feeds_checked, 6);
  assert.ok(a.answer.includes('The Tor exit list could not be read (HTTP 403 (the source allows one fetch every 30 minutes)), so Tor exit membership was not checked.'));
  assert.ok(a.brief.includes('Tor list unavailable'));
  const t = a.sources.find((x) => x.name.startsWith('Tor exit'))!;
  assert.equal(t.status, 'unavailable');
  assert.ok(t.value.includes('HTTP 403'));
  // The Tor list is never counted among the malicious-activity feeds.
  assert.ok(!a.answer.includes('malicious-activity feeds checked (') || !a.answer.includes('Tor exit list (dan.me.uk mirror),'));
});

await test('all applicable feeds failing: LiveUpstreamError', () => {
  assert.throws(() => ev('192.0.2.200', {
    spamhaus_drop_v4: unavailableSnap('spamhaus_drop_v4'), et_compromised: unavailableSnap('et_compromised'),
    cins: unavailableSnap('cins'), blocklistde: unavailableSnap('blocklistde'), ipsum: unavailableSnap('ipsum'), tor_exit: unavailableSnap('tor_exit'), feodo: unavailableSnap('feodo'),
  }), LiveUpstreamError);
  const dnsDown: Partial<Record<ResolverId, DnsResult>> = { quad9: { error: 'TimeoutError' }, quad9_unfiltered: { error: 'TimeoutError' }, cloudflare_security: { error: 'HTTP 500' }, cloudflare: { error: 'HTTP 500' } };
  assert.throws(() => ev('clean.example.org', { pd_domains: unavailableSnap('pd_domains', 'HTTP 500'), pd_links: unavailableSnap('pd_links', 'HTTP 500') }, dnsDown), LiveUpstreamError);
  assert.throws(() => ev('http://203.0.113.99/', { pd_domains: unavailableSnap('pd_domains'), pd_links: unavailableSnap('pd_links') }), LiveUpstreamError);
  assert.throws(() => ev('CVE-2024-0001', { cisa_kev: unavailableSnap('cisa_kev') }), LiveUpstreamError);
  assert.throws(() => ev('a'.repeat(40), { sslbl_cert: unavailableSnap('sslbl_cert') }), LiveUpstreamError);
  assert.throws(() => ev('QakBot', { feodo: unavailableSnap('feodo'), sslbl_cert: unavailableSnap('sslbl_cert') }), LiveUpstreamError);
});

await test('MD5 and SHA256: no keyless feed, LiveUpstreamError that says why', () => {
  assert.throws(() => ev('d41d8cd98f00b204e9800998ecf8427e'), (err: unknown) => err instanceof LiveUpstreamError && /MalwareBazaar/.test((err as Error).message) && /Auth-Key/.test((err as Error).message));
  assert.throws(() => ev('e'.repeat(64)), LiveUpstreamError);
  // SHA1 still works with only SSLBL available.
  assert.equal(ev('a'.repeat(40)).feeds_checked, 1);
});

await test('determinism: identical inputs give identical JSON', () => {
  for (const i of ['8.8.8.8', '203.0.113.10', '203.0.114.55', '192.0.2.40', 'phish.example.com', 'http://listed-host.example.net/other', 'QakBot', 'CVE-2026-99999']) {
    const a = JSON.stringify(ev(i));
    const b = JSON.stringify(ev(i));
    assert.equal(a, b, i);
  }
  assert.equal(JSON.stringify(ev('malware.wicar.org', {}, capturedDns('malware.wicar.org'))), JSON.stringify(ev('malware.wicar.org', {}, capturedDns('malware.wicar.org'))));
});

await test('brief is at most 80 characters across cases', () => {
  for (const i of ['8.8.8.8', '203.0.113.10', '203.0.114.55', '192.0.2.40', '192.0.2.10', '192.0.2.20', '192.0.2.30', '2001:db8:1::5', '2001:db8::aa', '203.0.113.128/25', '198.51.100.128/25', 'phish.example.com', 'clean.example.org', 'bad-parent.example', 'sub.bad-parent.example', 'listed-host.example.net', 'dweb.link', 'http://phish.example.com/login', 'http://phish.example.com/x', 'http://listed-host.example.net/new', 'http://203.0.113.50/login', 'a'.repeat(40), 'd'.repeat(40), 'CVE-2026-99999', 'CVE-2024-0001', 'QakBot', 'Lazarus Group']) {
    const a = ev(i);
    assert.ok(a.brief.length <= 80, `${i}: ${a.brief.length} ${a.brief}`);
  }
});

await test('synthetic snapshots are never confused with the live cache', () => {
  // evaluateThreat takes snapshots as an argument and touches no network or module cache.
  const before = buildSnaps();
  const a = evaluateThreat(parseIndicator('203.0.113.10'), before, READ_AT);
  assert.equal(a.feeds_checked, 6);
  assert.equal(a.feeds.find((f) => f.id === 'feodo')!.fetched_at, READ_AT);
});

// ---------------------------------------------------------------- live smoke

if (process.env.LIVE === '1') {
  const live = async (indicator: string) => threatIndicator({ indicator });

  await test('live: 8.8.8.8 and 1.1.1.1 are not reported as malicious', async () => {
    for (const ip of ['8.8.8.8', '1.1.1.1']) {
      const a = await live(ip);
      assert.equal(a.type, 'ipv4');
      assert.equal(a.malicious, false, `${ip}: ${JSON.stringify(a.listings)}`);
      assert.ok(a.feeds_checked >= 4, `${ip}: only ${a.feeds_checked} feeds read: ${JSON.stringify(a.feeds.filter((f) => f.status !== 'ok'))}`);
      assert.ok(a.answer.includes('not reported as malicious'));
      assert.ok(a.brief.length <= 80);
      console.log(`  live ${ip}: malicious=${a.malicious} checked=${a.feeds_checked} tor_exit=${a.tor_exit} brief="${a.brief}"`);
    }
  });

  await test('live: an IP on Feodo Tracker at run time', async () => {
    const snap = await feedSnapshot('feodo');
    assert.equal(snap.status, 'ok', `Feodo Tracker unavailable: ${snap.error}`);
    const ip = [...(snap.data as { byIp: Map<string, unknown> }).byIp.keys()][0]!;
    const a = await live(ip);
    assert.equal(a.malicious, true);
    assert.equal(a.listings[0]!.feed, 'feodo');
    assert.ok(a.answer.includes('Feodo Tracker'));
    assert.ok(a.brief.length <= 80);
    console.log(`  live ${ip} (Feodo): malicious=${a.malicious} brief="${a.brief}"`);
  });

  await test('live: a Tor exit address from the live Tor exit list', async () => {
    const snap = await feedSnapshot('tor_exit');
    if (snap.status !== 'ok') {
      console.log(`  live tor: SKIPPED, Tor exit list unavailable (${snap.error}); rate-limited source, one fetch per 30 min`);
      return;
    }
    const set = (snap.data as IpSetData).set;
    const ip = [...set].find((x) => /^\d+\.\d+\.\d+\.\d+$/.test(x))!;
    const a = await live(ip);
    assert.equal(a.tor_exit, true, `${ip} should be a Tor exit: ${JSON.stringify(a.feeds)}`);
    assert.equal(typeof a.malicious, 'boolean');
    assert.ok(a.brief.length <= 80);
    if (a.malicious) assert.ok(a.listings.every((l) => l.feed !== 'tor_exit'), 'Tor is never counted as a malicious listing');
    console.log(`  live ${ip} (Tor exit): malicious=${a.malicious} listings=${a.listings.map((l) => l.feed).join(',') || 'none'} brief="${a.brief}"`);
  });

  await test("live: the intent's public question keys", async () => {
    const out: Record<string, ThreatAnswer> = {};
    for (const key of ['8.8.8.8', '1.1.1.1', '185.220.101.4', 'malware.wicar.org']) {
      const a = await live(key);
      out[key] = a;
      assert.ok(a.brief.length <= 80);
      console.log(`  live ${key}: malicious=${a.malicious} listings=[${a.listings.map((l) => l.feed).join(', ') || 'none'}] tor_exit=${a.tor_exit} brief="${a.brief}"`);
    }
    const w = out['malware.wicar.org']!;
    assert.equal(w.malicious, true, `malware.wicar.org: ${JSON.stringify(w.sources)}`);
    assert.ok(w.listings.some((l) => l.feed === 'quad9' || l.feed === 'cloudflare_security'), 'malware.wicar.org should be blocked by protective DNS');
    assert.ok(!/openphish/i.test(JSON.stringify(w)));
  });

  await test('live: example.com, and a domain and URL from the Phishing.Database lists at run time', async () => {
    const ex = await live('example.com');
    assert.equal(ex.malicious, false, `example.com: ${JSON.stringify(ex.listings)}`);
    assert.ok(ex.feeds_checked >= 3, `example.com: only ${ex.feeds_checked} sources read: ${JSON.stringify(ex.feeds.filter((f) => f.status !== 'ok'))}`);
    console.log(`  live example.com: malicious=${ex.malicious} checked=${ex.feeds_checked} brief="${ex.brief}"`);
    const dom = await listSnapshot('pd_domains');
    assert.equal(dom.status, 'ok', `Phishing.Database domains unavailable: ${dom.error}`);
    const domain = [...(dom.data as DomainListData).set].find((d) => normalizeDomain(d) === d && !isSharedHost(d))!;
    const d = await live(domain);
    assert.equal(d.malicious, true, `${domain}: ${JSON.stringify(d.sources)}`);
    assert.ok(d.listings.some((l) => l.feed === 'pd_domains'));
    console.log(`  live ${domain} (Phishing.Database domain): malicious=${d.malicious} listings=[${d.listings.map((l) => l.feed).join(', ')}] brief="${d.brief}"`);
    const links = await listSnapshot('pd_links');
    assert.equal(links.status, 'ok', `Phishing.Database links unavailable: ${links.error}`);
    let url: string | undefined;
    for (const [key, listed] of (links.data as LinkListData).byKey) {
      try {
        const p = parseIndicator(listed);
        if (p.type === 'url' && p.value.replace(/^https?:\/\//, '') === key && !isSharedHost(p.host!)) { url = listed; break; }
      } catch { /* a listed line that is not a usable indicator: try the next */ }
    }
    assert.ok(url, 'no usable URL in the links list');
    const u = await live(url!);
    assert.equal(u.malicious, true, `${url}: ${JSON.stringify(u.sources)}`);
    assert.ok(u.listings.some((l) => l.details.match === 'exact_url'));
    assert.ok(d.brief.length <= 80 && u.brief.length <= 80);
    console.log(`  live ${url} (Phishing.Database link): malicious=${u.malicious} listings=[${u.listings.map((l) => l.feed).join(', ')}] brief="${u.brief}"`);
  });

  await test('live: a KEV CVE at run time and a non-KEV CVE', async () => {
    const snap = await feedSnapshot('cisa_kev');
    assert.equal(snap.status, 'ok', `CISA KEV unavailable: ${snap.error}`);
    const kev = snap.data as KevData;
    const newest = [...kev.byCve.values()].sort((a, b) => b.dateAdded.localeCompare(a.dateAdded) || a.cveID.localeCompare(b.cveID))[0]!;
    const hit = await live(newest.cveID);
    assert.equal(hit.malicious, true);
    assert.equal(hit.listings[0]!.feed, 'cisa_kev');
    assert.ok(hit.answer.includes('exploited in the wild'));
    // A syntactically valid CVE id that is not in KEV (picked so it is not one of the catalog's own entries).
    let missId = 'CVE-2024-0001';
    for (let n = 1; n < 50 && kev.byCve.has(missId); n++) missId = `CVE-2024-${String(n).padStart(4, '0')}`;
    assert.ok(!kev.byCve.has(missId));
    const miss = await live(missId);
    assert.equal(miss.malicious, false);
    assert.ok(miss.answer.includes('not listed in CISA'));
    console.log(`  live ${newest.cveID} (KEV): malicious=${hit.malicious} brief="${hit.brief}"`);
    console.log(`  live ${missId} (not KEV): malicious=${miss.malicious} brief="${miss.brief}"`);
  });

  await test('live: a SHA1 from SSLBL and a malware family name at run time', async () => {
    const ssl = await feedSnapshot('sslbl_cert');
    assert.equal(ssl.status, 'ok', `SSLBL unavailable: ${ssl.error}`);
    const sha1 = [...(ssl.data as SslblData).bySha1.keys()][0]!;
    const h = await live(sha1);
    assert.equal(h.malicious, true);
    assert.equal(h.listings[0]!.feed, 'sslbl_cert');
    const feodo = await feedSnapshot('feodo');
    assert.equal(feodo.status, 'ok', `Feodo unavailable: ${feodo.error}`);
    const family = [...(feodo.data as { byActor: Map<string, Array<{ malware: string }>> }).byActor.values()].map((g) => g[0]!.malware)[0]!;
    const f = await live(family);
    assert.equal(f.malicious, true, `${family}: ${JSON.stringify(f.sources)}`);
    assert.ok(f.brief.length <= 80 && h.brief.length <= 80);
    console.log(`  live sha1 ${sha1}: malicious=${h.malicious} brief="${h.brief}"`);
    console.log(`  live actor ${family}: malicious=${f.malicious} brief="${f.brief}"`);
  });

  await test('live: input errors are LiveInputError, MD5 is LiveUpstreamError', async () => {
    await assert.rejects(() => live(''), LiveInputError);
    await assert.rejects(() => live('not a valid indicator!'), LiveInputError);
    await assert.rejects(() => live('d41d8cd98f00b204e9800998ecf8427e'), LiveUpstreamError);
  });
}

if (failures.length) {
  console.error(`${passed} passed, ${failures.length} failed:\n  ${failures.join('\n  ')}`);
  process.exit(1);
}
console.log(`${passed} passed${process.env.LIVE === '1' ? ' (including live)' : ''}`);
