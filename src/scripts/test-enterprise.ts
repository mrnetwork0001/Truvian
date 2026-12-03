/**
 * Continuous enterprise intelligence tests (no network): snapshots from answer
 * fields, events against the last cycle, and the investigation brief. The
 * Garantex and Coinbase fields are the answers bought live on 2026-11-30.
 */
import { strict as assert } from 'node:assert';
import { briefFor, events, nameTokens, sameEntity, snapshotFrom, type Snapshot, type WatchedCompany } from '../shield/commerce/enterpriseWatch.js';

let passed = 0;
const t = (name: string, fn: () => void) => { fn(); passed++; console.log(`ok  ${name}`); };

const garantex: WatchedCompany = { company: 'Garantex Europe OU', jurisdiction: 'Estonia', role: 'counterparty' };
const coinbase: WatchedCompany = { company: 'Coinbase Global, Inc.', jurisdiction: 'United States', role: 'counterparty' };
const g = snapshotFrom(garantex, {
  sanctions: { name: 'Garantex Europe OU', matched: true, matches: ['GARANTEX EUROPE OU | OFAC SDN entry 36025 | programme CYBER4, RUSSIA-EO14024'] },
  registry: { legal_name: null, registration_id: null, active: false, jurisdiction: 'EE' },
  filings: null,
  news: { answer: null, sources: ['Global Voices', 'NASA'] },
}, {});
const c = snapshotFrom(coinbase, {
  sanctions: { name: 'Coinbase Global, Inc.', matched: false, matches: null },
  registry: { legal_name: 'Coinbase Global, Inc.', active: true, jurisdiction: 'US-TX' },
  filings: { entity: 'Coinbase Global, Inc', filing_count: 1, filings: ['GLEIF-LEI-ISSUED'] },
  news: null,
}, {});

t('snapshots read the answer fields; a missing answer stays null', () => {
  assert.equal(g.sanctioned, true);
  assert.equal(g.registryActive, false);
  assert.equal(g.filingCount, null);
  assert.equal(g.newsMentions, null);
  assert.equal(c.sanctioned, false);
  assert.equal(c.registryActive, true);
  assert.equal(c.filingCount, 1);
});

t('first cycle: only states that need action raise events, and they go to investigation', () => {
  const e = events([g, c], null);
  assert.deepEqual(e.map((x) => `${x.company}:${x.kind}:${x.investigate}`).sort(), ['Garantex Europe OU:registry-inactive:true', 'Garantex Europe OU:sanctioned:true']);
});

t('an unchanged state raises nothing the next cycle', () => {
  assert.equal(events([g, c], [g, c]).length, 0);
});

t('a newly sanctioned company and new filings since the last cycle', () => {
  const now: Snapshot = { ...c, sanctioned: true, sanctionMatches: ['COINBASE | test'], filingCount: 3, filings: ['GLEIF-LEI-ISSUED', '8-K', '10-Q'] };
  const kinds = events([now], [c]).map((x) => x.kind).sort();
  assert.deepEqual(kinds, ['new-filings', 'sanctioned']);
  assert.match(events([now], [c]).find((x) => x.kind === 'new-filings')!.text, /2 new regulatory filing\(s\): 8-K, 10-Q/);
});

t('news counts only when the answer names the company', () => {
  const named = snapshotFrom(coinbase, { sanctions: null, registry: null, filings: null, news: { answer: 'Coinbase settles an SEC case' } }, {});
  const unrelated = snapshotFrom(coinbase, { sanctions: null, registry: null, filings: null, news: { answer: 'NASA launches a probe' } }, {});
  assert.match(named.newsMentions ?? '', /Coinbase/);
  assert.equal(unrelated.newsMentions, null);
  const empty = snapshotFrom(garantex, { sanctions: null, registry: null, filings: null, news: { answer: 'No dated matching reports for "Garantex Europe OU lawsuit OR sanctions" were found in the checked sources.' } }, {});
  assert.equal(empty.newsMentions, null);
  assert.deepEqual(nameTokens('Coinbase Global, Inc.'), ['coinbase']);
});

t('the brief names the company, its role and jurisdiction, and asks for a recommendation', () => {
  const es = events([g], null).filter((x) => x.investigate);
  assert.equal(es.length, 2);
  const b = briefFor(es, g);
  assert.match(b, /sanctions list/);
  assert.match(b, /not active/);
  assert.match(b, /Garantex Europe OU/);
  assert.match(b, /counterparty/);
  assert.match(b, /Estonia/);
  assert.ok(b.length >= 20 && b.length <= 4000);
});

t('a sanctions match on another name is a near match, not a sanction', () => {
  const k = snapshotFrom({ company: 'Kraken (Payward, Inc.)', jurisdiction: 'United States', role: 'counterparty' }, { sanctions: { matched: true, matches: ['KRAKERN LIMITED'] }, registry: { active: true, legal_name: 'Payward, Inc.' }, filings: null, news: null }, {});
  assert.equal(k.sanctioned, null);
  assert.equal(k.sanctionOtherName, 'KRAKERN LIMITED');
  const e = events([k], null);
  assert.deepEqual(e.map((x) => `${x.kind}:${x.severity}:${x.investigate}`), ['sanction-near-match:watch:false']);
});

t('a registry record for another entity is not the company (KRAKEN OIL & GAS V LLC for Kraken, 2 Dec)', () => {
  const kraken = { company: 'Kraken (Payward, Inc.)', jurisdiction: 'United States', role: 'counterparty' as const };
  assert.equal(sameEntity(kraken.company, 'KRAKEN OIL & GAS V LLC'), false);
  assert.equal(sameEntity(kraken.company, 'Payward, Inc.'), true);
  assert.equal(sameEntity('Coinbase Global, Inc.', 'COINBASE GLOBAL, INC.'), true);
  assert.equal(sameEntity('Circle Internet Financial, LLC', 'Circle Internet Financial, LLC'), true);
  const k = snapshotFrom(kraken, { sanctions: null, registry: { active: false, legal_name: 'KRAKEN OIL & GAS V LLC' }, filings: null, news: null }, {});
  assert.equal(k.registryActive, null);
  assert.equal(k.legalName, null);
  assert.equal(k.registryOtherName, 'KRAKEN OIL & GAS V LLC');
  const e = events([k], null);
  assert.deepEqual(e.map((x) => `${x.kind}:${x.severity}:${x.investigate}`), ['registry-other-name:watch:false']);
  assert.deepEqual(events([k], [k]), []);
});

console.log(`\n${passed} passed`);
