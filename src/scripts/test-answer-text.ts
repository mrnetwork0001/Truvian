/**
 * Offline checks on the answer text of five Part 2 miners, with every upstream (DNS over HTTPS,
 * Open-Meteo) replaced by fixed responses: the sentences a reader or judge sees, not only the
 * scored fields. Written after the 23 Dec 2026 MCP asks, whose answers were checked against
 * their primary sources (telegraph/mcp-evidence/README.md); every name here is made up.
 *
 *   npx tsx src/scripts/test-answer-text.ts
 */
import assert from 'node:assert/strict';
import { lookupRecord } from '../dns/lookup.js';
import { checkEmailSecurity } from '../emailsec/auth.js';
import { blank } from '../registry/vat.js';
import { corporateAnswer } from '../registry/lookup.js';
import { parseOfac } from '../sanctions/lists.js';
import { SanctionsIndex } from '../sanctions/match.js';
import { screenAnswer } from '../sanctions/miner.js';
import { verifyWeather } from '../weather/verify.js';

let passed = 0;
const ok = (name: string) => { passed++; console.log(`ok  ${name}`); };

// A 1024-bit RSA public key (the same test key as test-emailsec.ts).
const KEY = 'MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQCswi8VP8rPPVuJMaP7pzp5gaoxpyiEwRbrxD1Px0qClqFCXndD57+0SxF7bfBJpjZT80JMztsav7YuSMbnJGVmT4yXFNZjHaF71TZnJoX9hIBe3lCzGPhD7v/d6K0S1PipE1XW7zqqLLvJ+4FXve9s5Q3EiQ+iQkqYTW51CmeOlwIDAQAB';
const A = 1, CNAME = 5, MX = 15, TXT = 16;
const ZONE: Record<string, Array<{ type: number; data: string }>> = {
  'example.net|MX': [{ type: MX, data: '10 mx1.example.net.' }, { type: MX, data: '20 mx2.example.net.' }],
  'example.net|TXT': [{ type: TXT, data: '"v=spf1 -all"' }],
  'example.net|A': Array.from({ length: 8 }, (_, i) => ({ type: A, data: `192.0.2.${i + 1}` })),
  'example.org|TXT': [{ type: TXT, data: '"v=spf1 include:_spf.example.org -all"' }],
  '_dmarc.example.org|TXT': [{ type: TXT, data: '"v=DMARC1; p=reject; pct=100"' }],
  'example.org|MX': [{ type: MX, data: '10 mx.example.org.' }],
  's1._domainkey.example.org|TXT': [{ type: CNAME, data: 's1.domainkey.u1.wl1.sendgrid.net.' }, { type: TXT, data: `"k=rsa; p=${KEY}"` }],
  's2._domainkey.example.org|TXT': [{ type: CNAME, data: 's2.domainkey.u1.wl1.sendgrid.net.' }, { type: TXT, data: `"k=rsa; p=${KEY}"` }],
};

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
globalThis.fetch = (async (input: string | URL | Request) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  if (url.hostname === 'cloudflare-dns.com' || url.hostname === 'dns.google') {
    const name = (url.searchParams.get('name') ?? '').replace(/\.$/, '');
    const answers = ZONE[`${name}|${url.searchParams.get('type')}`];
    return json(answers ? { Status: 0, Answer: answers.map((a) => ({ name: `${name}.`, TTL: 300, ...a })) } : { Status: 3 });
  }
  if (url.hostname === 'geocoding-api.open-meteo.com') {
    return json({ results: [{ name: 'Exampleton', latitude: 50.5, longitude: 4.5, country: 'Belgium', country_code: 'BE', timezone: 'Europe/Brussels', population: 1000 }] });
  }
  if (url.hostname === 'archive-api.open-meteo.com') {
    // The API answers from its grid cell, whose centre is not the requested point.
    const date = url.searchParams.get('start_date');
    return json({ latitude: 50.47, longitude: 4.53, timezone: 'Europe/Brussels', daily: { time: [date], temperature_2m_max: [8.3], temperature_2m_min: [3.5], precipitation_sum: [0.5], weather_code: [51] } });
  }
  throw new Error(`unexpected fetch in an offline test: ${url}`);
}) as typeof fetch;

// DNS: a record that ends in the root dot closes the sentence; no doubled full stop.
{
  const mx = await lookupRecord('example.net', 'MX');
  assert.equal(mx.answer, 'Yes. example.net has 2 MX records: 10 mx1.example.net.; 20 mx2.example.net. Source: Cloudflare DNS-over-HTTPS (1.1.1.1), DNS status NOERROR.');
  const txt = await lookupRecord('example.net', 'TXT');
  assert.match(txt.answer, /"v=spf1 -all"\. Source: /);
  const a = await lookupRecord('example.net', 'A');
  assert.match(a.answer, /; and 2 more\. Source: /);
  ok('dns: one full stop after a dotted name, a TXT string and a shortened list');
}

// Email security: DKIM found at two selectors, named in the prose; the protocol is not said twice.
{
  const r = await checkEmailSecurity('example.org', 'DKIM');
  assert.equal(r.lookup_ok, true);
  assert.deepEqual(r.dkim_selectors, ['s1', 's2']);
  assert.match(r.answer, /The TXT lookups at s1\._domainkey\.example\.org and s2\._domainkey\.example\.org each returned NOERROR with a public key\./);
  assert.doesNotMatch(r.answer, /<selector>/);
  assert.ok(r.answer.endsWith('Source: Cloudflare DNS-over-HTTPS (1.1.1.1).'), r.answer);
  ok('emailsec: DKIM selectors named, source label once');
}

// VAT (VIES): address lines end in a newline, the last one included; no stray separator.
{
  assert.equal(blank('Example Street 1\n1234 Exampleton\n'), 'Example Street 1, 1234 Exampleton');
  assert.equal(blank('  Example Street 1,\n 1234 Exampleton \n'), 'Example Street 1, 1234 Exampleton');
  assert.equal(blank('EXAMPLE A/S'), 'EXAMPLE A/S');
  assert.equal(blank('---'), null);
  assert.equal(blank('  \n '), null);
  assert.equal(blank(undefined), null);
  ok('vat: VIES address lines joined without a trailing comma');
}

// Registry: a founding date reads "Incorporated", a register-entry date reads "Registered".
{
  const lookup: Parameters<typeof corporateAnswer>[0] = {
    record: {
      legal_name: 'EXAMPLE AS', registration_id: '999999999', id_kind: 'organisasjonsnummer', active: true,
      status: 'registered in the Register of Business Enterprises', jurisdiction: 'NO',
      registered_address: 'Example Street 1, 0001 EXAMPLETON, Norge', incorporated: '1990-01-01',
      source: 'Brønnøysund Register Centre (Enhetsregisteret)', source_url: 'https://data.brreg.no/enhetsregisteret/oppslag/enheter/999999999',
    },
    matched_by: 'exact_name', name_given: 'Example AS', name_match: 'exact', other_matches: [],
  };
  const founded = corporateAnswer(lookup, '2026-12-23');
  assert.match(founded.answer, /Incorporated 1990-01-01\./);
  const entered = corporateAnswer({ ...lookup, record: { ...lookup.record, incorporated_kind: 'registered' } }, '2026-12-23');
  assert.match(entered.answer, /Registered 1990-01-01\./);
  assert.equal(entered.incorporated, '1990-01-01');
  assert.doesNotMatch(founded.answer + entered.answer, /Incorporated or registered/);
  ok('registry: incorporation and registration dates told apart');
}

// Sanctions: the prose names every program the entry is designated under.
{
  const prim = '1,"EXAMPLE SHIPPING LINES",-0- ,"IRAN] [NPWMD] [IFSR] [IFCA",-0- ,-0- ,-0- ,-0- ,-0- ,-0- ,-0- ,-0- \n';
  const entries = parseOfac('OFAC_SDN', prim, '');
  const state: Parameters<typeof screenAnswer>[1] = {
    index: new SanctionsIndex(entries),
    lists: [{ list: 'OFAC_SDN', title: 'OFAC Specially Designated Nationals (SDN) List', publisher: 'US Treasury', source_url: 'https://sanctionslistservice.ofac.treas.gov/', published: '2026-12-17', fetched_at: '2026-12-17T06:00:00Z', entries: entries.length }],
    version: 1,
    loadedAt: '2026-12-17T06:00:00Z',
  };
  const r = screenAnswer('Example Shipping Lines', state);
  assert.equal(r.matched, true);
  assert.match(r.answer, /EXAMPLE SHIPPING LINES \(IRAN, NPWMD, IFSR, IFCA\)/);
  ok('sanctions: all four programs in the prose');
}

// Weather: the source is the archive's best-match series, and the grid cell is the API's own.
{
  const r = await verifyWeather('Exampleton, Belgium', '2026-12-20', new Date('2026-12-23T00:00:00Z'));
  assert.equal(r.temp_max_c, 8.3);
  assert.equal(r.temp_min_c, 3.5);
  assert.equal(r.precipitation_mm, 0.5);
  assert.equal(r.condition, 'light drizzle');
  assert.equal(r.latitude, 50.5); // the geocoded place, as before
  assert.equal(r.source, 'Open-Meteo historical weather API (best-match series: ECMWF IFS and ERA5)');
  assert.match(r.answer, /^Weather for Exampleton, Belgium on 2026-12-20: high 8\.3°C, low 3\.5°C, precipitation 0\.5 mm, light drizzle\./);
  assert.match(r.answer, /grid cell 50\.47, 4\.53 \(Europe\/Brussels\)\.$/);
  assert.doesNotMatch(r.answer, /ERA5 reanalysis|Recorded weather|observed range/);
  ok('weather: best-match source label and the API grid cell');
}

console.log(`${passed} passed`);
