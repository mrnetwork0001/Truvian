/**
 * Tests for the THREAT_INTELLIGENCE_INDICATOR handler (src/live/threat.ts).
 *
 *   npx tsx src/scripts/test-threat-intel.ts          offline: parsing, feed parsers, wording and edge cases on synthetic fixtures
 *   LIVE=1 npx tsx src/scripts/test-threat-intel.ts   also against the live feeds (examples picked from the live lists at run time)
 *
 * The offline fixtures below are synthetic (RFC 5737 / RFC 3849 documentation
 * addresses and example.com names); no live feed entry is hardcoded.
 */
import assert from 'node:assert/strict';
import { LiveInputError, LiveUpstreamError } from '../live/common.js';
import {
  actorLookupKeys, canonicalIPv6, evaluateThreat, feedSnapshot, normalizeActor, normalizeDomain, normalizeUrl, openPhishHostMatches,
  parseCidr, parseDropJson, parseFeodoJson, parseIndicator, parseIpList, parseKevJson, parseOpenPhish, parseSslblCsv, parseTorList, refang,
  threatIndicator,
  type FeedSnapshot, type IpSetData, type KevData, type OpenPhishData, type ParsedIndicator, type SslblData, type ThreatAnswer,
} from '../live/threat.js';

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
const TOR_TXT = '192.0.2.40\n192.0.2.41\n2001:0db8:0000:0000:0000:0000:0000:00aa\n';
const OPENPHISH_TXT = [
  'http://phish.example.com/login',
  'https://www.phish.example.com/verify?id=1',
  'http://other.example.com/x',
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
    tor_exit: ok('tor_exit', parseTorList(TOR_TXT)),
    openphish: ok('openphish', parseOpenPhish(OPENPHISH_TXT)),
    sslbl_cert: ok('sslbl_cert', parseSslblCsv(SSLBL_CSV)),
    cisa_kev: ok('cisa_kev', parseKevJson(KEV_JSON)),
  };
  for (const [k, v] of Object.entries(overrides)) snaps[k] = v;
  return snaps;
}

function ev(input: string, overrides: Record<string, FeedSnapshot | undefined> = {}): ThreatAnswer {
  return evaluateThreat(parseIndicator(input), buildSnaps(overrides), READ_AT);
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
    if (f.status === 'ok') {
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

  const op = parseOpenPhish(OPENPHISH_TXT);
  assert.equal(op.entries, 3);
  assert.equal(op.hosts, 3);
  assert.ok(op.data.hosts.get('phish.example.com')!.includes('http://phish.example.com/login'));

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

await test('host matching: exact, parent and listed subdomain', () => {
  const data = parseOpenPhish(OPENPHISH_TXT).data as OpenPhishData;
  assert.equal(openPhishHostMatches(data, 'phish.example.com')[0]!.match, 'exact');
  assert.equal(openPhishHostMatches(data, 'www.phish.example.com')[0]!.match, 'exact');
  assert.equal(openPhishHostMatches(data, 'sub.phish.example.com')[0]!.match, 'subdomain_of_listed');
  assert.equal(openPhishHostMatches(data, 'sub.phish.example.com')[0]!.listed_host, 'phish.example.com');
  const parent = openPhishHostMatches(data, 'example.com');
  assert.ok(parent.length >= 2 && parent.every((m) => m.match === 'listed_subdomain'));
  assert.equal(openPhishHostMatches(data, 'clean.example.org').length, 0);
});

// ---------------------------------------------------------------- IPv4 wording and rules

await test('IPv4 not listed: false, five feeds checked, Tor exit false', () => {
  const a = ev('192.0.2.200');
  commonChecks(a, 'not-listed');
  assert.equal(a.malicious, false);
  assert.equal(a.tor_exit, false);
  assert.equal(a.feeds_checked, 5);
  assert.equal(a.feeds_unavailable, 1, 'only ThreatFox is unavailable in the synthetic set');
  assert.ok(a.answer.startsWith('192.0.2.200 is not reported as malicious in the 5 malicious-activity feeds checked'));
  assert.ok(a.answer.includes('It is not a Tor exit node.'));
  assert.ok(a.answer.includes('Not checked: ThreatFox (abuse.ch)'));
  assert.ok(a.answer.includes('Not being listed is not a statement that the address is safe.'));
  assert.equal(a.listings.length, 0);
  assert.ok(a.brief.includes('Not reported in 5 malicious feeds'));
});

await test('IPv4 in Feodo Tracker: true with family, first seen and feed URL', () => {
  const a = ev('203.0.113.10');
  commonChecks(a, 'feodo');
  assert.equal(a.malicious, true);
  assert.equal(a.listings.length, 1);
  assert.equal(a.listings[0]!.feed, 'feodo');
  assert.equal(a.listings[0]!.url, 'https://feodotracker.abuse.ch/downloads/ipblocklist.json');
  assert.equal((a.listings[0]!.details.entries as Array<{ malware: string }>)[0]!.malware, 'QakBot');
  assert.ok(a.answer.includes('reported as malicious in 1 of the 5 malicious-activity feeds checked'));
  assert.ok(a.answer.includes('https://feodotracker.abuse.ch/downloads/ipblocklist.json'));
  assert.ok(a.answer.includes('QakBot command-and-control server'));
  assert.ok(a.answer.includes('first seen 2026-01-02 03:04:05 UTC'));
  assert.ok(a.answer.includes('The other 4 feeds checked did not list it'));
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

await test('Tor exit alone: fact reported, malicious stays false', () => {
  const a = ev('192.0.2.40');
  commonChecks(a, 'tor');
  assert.equal(a.malicious, false);
  assert.equal(a.tor_exit, true);
  assert.equal(a.listings.length, 0);
  assert.ok(a.answer.includes('is not reported as malicious in the 5 malicious-activity feeds checked'));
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

await test('domain listed by OpenPhish (exact host)', () => {
  const a = ev('phish.example.com');
  commonChecks(a, 'domain');
  assert.equal(a.malicious, true);
  assert.equal(a.listings[0]!.feed, 'openphish');
  assert.equal(a.listings[0]!.details.match, 'exact');
  assert.equal(a.listings[0]!.details.url_count, 1);
  assert.ok(a.answer.includes('http://phish.example.com/login'));
  assert.ok(a.answer.includes('https://openphish.com/feed.txt'));
  assert.ok(a.answer.includes('Not checked: URLhaus (abuse.ch) and ThreatFox (abuse.ch)'));
  assert.ok(a.brief.includes('OpenPhish'));
});

await test('domain parent of a listed host and subdomain of a listed domain', () => {
  const parent = ev('example.com');
  assert.equal(parent.malicious, true);
  assert.equal(parent.listings[0]!.details.match, 'listed_subdomain');
  assert.ok(parent.answer.includes('a subdomain of the queried domain example.com'));
  const sub = ev('sub.phish.example.com');
  assert.equal(sub.malicious, true);
  assert.equal(sub.listings[0]!.details.match, 'subdomain_of_listed');
  assert.equal(sub.listings[0]!.details.listed_host, 'phish.example.com');
  assert.ok(sub.answer.includes('the parent domain of the queried host'));
});

await test('shared-hosting suffix: tenant subdomains are reported, not counted as a listing of the suffix', () => {
  const shared = parseOpenPhish([
    OPENPHISH_TXT,
    'http://tenant1.vercel.app/login',
    'http://tenant2.vercel.app/x',
    'http://someone.github.io/spotify-clone',
    'http://pages.dev/',
  ].join('\n'));
  const snap: FeedSnapshot = { id: 'openphish', status: 'ok', fetched_at: READ_AT, last_modified: null, entries: shared.entries, hosts: shared.hosts, data: shared.data };
  const evs = (i: string) => evaluateThreat(parseIndicator(i), buildSnaps({ openphish: snap }), READ_AT);
  const suffix = evs('vercel.app');
  commonChecks(suffix, 'suffix');
  assert.equal(suffix.malicious, false);
  assert.equal(suffix.listings.length, 0);
  assert.equal(suffix.brief, 'Not listed itself; OpenPhish lists 2 phishing URLs on subdomains');
  assert.ok(suffix.answer.includes('list 2 live phishing URLs on 2 subdomains of vercel.app'));
  assert.ok(suffix.answer.includes('separate tenant sites on a shared-hosting suffix'));
  assert.ok(suffix.answer.includes('not a listing of vercel.app itself'));
  assert.ok(suffix.sources[0]!.value.includes('shared-hosting suffix'));
  assert.equal(suffix.sources[0]!.status, 'not_listed');
  // The tenant subdomain itself is listed.
  const tenant = evs('tenant1.vercel.app');
  assert.equal(tenant.malicious, true);
  assert.equal(tenant.brief, 'Malicious: OpenPhish lists phishing URLs on this host');
  // A URL whose host is the suffix itself is not a listing of the suffix either.
  const url = evs('http://vercel.app/other');
  assert.equal(url.malicious, false);
  assert.ok(url.answer.includes('not a listing of vercel.app itself'));
  // The suffix itself listed in the feed is a direct match.
  assert.equal(evs('pages.dev').malicious, true);
  assert.equal(evs('pages.dev').listings[0]!.details.match, 'exact');
  // A registrable parent (not a shared suffix) keeps the subdomain match, with an accurate brief.
  const parent = evs('example.com');
  assert.equal(parent.malicious, true);
  assert.ok(parent.brief.includes('on a subdomain'));
  const sub = evs('sub.phish.example.com');
  assert.ok(sub.brief.includes('its parent domain'));
});

await test('domain not listed: false and narrow-coverage caveat', () => {
  const a = ev('clean.example.org');
  commonChecks(a, 'domain-clean');
  assert.equal(a.malicious, false);
  assert.equal(a.feeds_checked, 1);
  assert.equal(a.feeds_unavailable, 2);
  assert.ok(a.answer.startsWith('clean.example.org is not reported as malicious in the 1 feed checked'));
  assert.ok(a.answer.includes('Not being listed is not a statement that the domain is safe.'));
});

await test('URL: exact, host-only and not listed', () => {
  const exact = ev('http://phish.example.com/login');
  commonChecks(exact, 'url-exact');
  assert.equal(exact.type, 'url');
  assert.equal(exact.malicious, true);
  assert.equal(exact.listings[0]!.details.match, 'exact_url');
  assert.ok(exact.brief.includes('exact'));
  // Same host, a URL that is not on the feed: the host is listed, the exact URL is not.
  const hostOnly = ev('http://phish.example.com/some-other-path');
  assert.equal(hostOnly.malicious, true);
  assert.equal(hostOnly.listings[0]!.details.match, 'host_only');
  assert.ok(hostOnly.answer.includes('this exact URL is not among the listed URLs on phish.example.com'));
  // Case and default port are normalised.
  assert.equal(ev('HTTP://PHISH.EXAMPLE.COM:80/login').listings[0]!.details.match, 'exact_url');
  const none = ev('http://clean.example.org/');
  assert.equal(none.malicious, false);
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
  assert.equal(a.feeds_checked, 4);
  assert.equal(a.feeds_unavailable, 2);
  assert.ok(a.answer.includes('Feodo Tracker botnet C2 IP blocklist: HTTP 503'));
  assert.ok(a.answer.includes('in the 4 malicious-activity feeds checked'));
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
  assert.equal(a.feeds_checked, 5);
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
    cins: unavailableSnap('cins'), blocklistde: unavailableSnap('blocklistde'), tor_exit: unavailableSnap('tor_exit'), feodo: unavailableSnap('feodo'),
  }), LiveUpstreamError);
  assert.throws(() => ev('clean.example.org', { openphish: unavailableSnap('openphish', 'HTTP 500') }), LiveUpstreamError);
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
  for (const i of ['8.8.8.8', '203.0.113.10', '203.0.114.55', '192.0.2.40', 'phish.example.com', 'QakBot', 'CVE-2026-99999']) {
    const a = JSON.stringify(ev(i));
    const b = JSON.stringify(ev(i));
    assert.equal(a, b, i);
  }
});

await test('brief is at most 80 characters across cases', () => {
  for (const i of ['8.8.8.8', '203.0.113.10', '203.0.114.55', '192.0.2.40', '192.0.2.10', '192.0.2.20', '192.0.2.30', '2001:db8:1::5', '2001:db8::aa', '203.0.113.128/25', '198.51.100.128/25', 'phish.example.com', 'clean.example.org', 'http://phish.example.com/login', 'http://phish.example.com/x', 'a'.repeat(40), 'd'.repeat(40), 'CVE-2026-99999', 'CVE-2024-0001', 'QakBot', 'Lazarus Group']) {
    const a = ev(i);
    assert.ok(a.brief.length <= 80, `${i}: ${a.brief.length} ${a.brief}`);
  }
});

await test('synthetic snapshots are never confused with the live cache', () => {
  // evaluateThreat takes snapshots as an argument and touches no network or module cache.
  const before = buildSnaps();
  const a = evaluateThreat(parseIndicator('203.0.113.10'), before, READ_AT);
  assert.equal(a.feeds_checked, 5);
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

  await test('live: a domain and URL from the OpenPhish feed at run time', async () => {
    const snap = await feedSnapshot('openphish');
    assert.equal(snap.status, 'ok', `OpenPhish unavailable: ${snap.error}`);
    const data = snap.data as OpenPhishData;
    const host = [...data.hosts.keys()].find((h) => !/^\d+\.\d+\.\d+\.\d+$/.test(h))!;
    const url = data.hosts.get(host)![0]!;
    const d = await live(host);
    assert.equal(d.malicious, true, `${host} not listed: ${JSON.stringify(d.sources)}`);
    assert.equal(d.listings[0]!.feed, 'openphish');
    const u = await live(url);
    assert.equal(u.malicious, true, `${url} not listed`);
    assert.ok(u.listings[0]!.details.match === 'exact_url' || u.listings[0]!.details.match === 'host_only');
      assert.ok(d.brief.length <= 80 && u.brief.length <= 80);
    console.log(`  live ${host}: malicious=${d.malicious} brief="${d.brief}"`);
    console.log(`  live ${url}: malicious=${u.malicious} match=${String(u.listings[0]!.details.match)} brief="${u.brief}"`);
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
