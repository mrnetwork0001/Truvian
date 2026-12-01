/**
 * Mission 04 legal pack tests (no network). The GLEIF, Telegraph and list
 * values are the ones read live on 2026-12-01 (legal/runs/).
 *
 *   npx tsx src/scripts/test-legal.ts
 */
import { strict as assert } from 'node:assert';
import { core, distinctiveToken, namesMatch, parseOfacSdn, parseUkList, parseEuFsf, parseUnXml, screen } from '../legal/sanctionsLists.js';
import { readCompaniesHouse, readCompaniesHouseSearch, readEdgar, readEsmaCasps, readGleif, textNames } from '../legal/sources.js';
import { derive, diffFindings, gleifFindings, homeListFinding, judgeTest, newsFindings, packDigest, placeOf, registryFindings, samePlace, sanctionsFindings, type Bought, type PackEntity, type PackTest } from '../legal/pack.js';
import { canonicalJson } from '../shield/memo.js';
import { llmUsd, readModelPrice } from '../legal/llmPrice.js';

let passed = 0;
const t = (name: string, fn: () => void) => { fn(); passed++; console.log(`ok  ${name}`); };

const sdn = parseOfacSdn(`36025,"GARANTEX EUROPE OU","-0- ","RUSSIA-EO14024] [CYBER4",-0- ,-0- ,-0- ,-0- ,-0- ,-0- ,-0- ,"Website garantex.io."\n49605,"CAZARIN MOLINA, Cesar","individual","ILLICIT-DRUGS-EO14059",-0- ,-0- ,-0- ,-0- ,-0- ,-0- ,-0- ,"DOB 06 Feb 1980; a.k.a. 'TORNADO'; a.k.a. 'DELGADO'."\n`);

t('OFAC SDN rows: names, aliases from the remarks, programmes', () => {
  assert.equal(sdn.entries.length, 2);
  assert.deepEqual(sdn.entries[1]!.names, ['CAZARIN MOLINA, Cesar', 'TORNADO', 'DELGADO']);
  assert.equal(sdn.entries[0]!.programme, 'RUSSIA-EO14024] [CYBER4');
});

t('a NAME match is a listing; a shared word is only a token hit (the Tornado Cash false positive)', () => {
  const g = screen(sdn, 'Garantex Europe OU');
  assert.equal(g.nameMatches.length, 1);
  const tc = screen(sdn, 'Tornado Cash');
  assert.equal(tc.nameMatches.length, 0);
  assert.equal(tc.tokenHitCount, 1);
  assert.equal(tc.tokenHits[0]!.id, 'SDN 49605');
  assert.equal(distinctiveToken('Tornado Cash'), 'tornado');
});

t('legal forms are not part of a name; one-word names never match a longer name by containment', () => {
  assert.equal(core('PAYWARD EUROPE SOLUTIONS LIMITED'), 'payward europe solutions');
  assert.equal(namesMatch('Payward, Inc.', 'PAYWARD INC'), true);
  assert.equal(namesMatch('Kraken', 'KRAKEN TECHNOLOGIES'), false);
  assert.equal(namesMatch('Sovcomflot', 'PUBLIC JOINT STOCK COMPANY SOVCOMFLOT'), true);
});

t('UK, EU and UN list formats', () => {
  const uk = parseUkList('Report Date: 01-Dec-2026\nLast Updated,Unique ID,OFSI Group ID,UN Reference Number,Name 6,Name 1,Name 2,Name 3,Name 4,Name 5,Name type,Alias strength,Title,Name non-latin script,Non-latin script type,Non-latin script language,Regime Name\n04/08/2026,RUS1421,1,,GARANTEX EUROPE OU,,,,,,Primary Name,,,,,,The Russia (Sanctions) (EU Exit) Regulations 2019\n');
  assert.equal(uk.listDate, '01-Dec-2026');
  assert.equal(screen(uk, 'Garantex Europe OU').nameMatches[0]!.id, 'UK RUS1421');
  const eu = parseEuFsf('fileGenerationDate;Entity_LogicalId;NameAlias_WholeName;Entity_Regulation_Programme\n27/11/2026;172907;Garantex;UKR\n');
  assert.equal(eu.listDate, '27/11/2026');
  assert.equal(screen(eu, 'Garantex Europe OU').tokenHitCount, 1);
  const un = parseUnXml('<CONSOLIDATED_LIST dateGenerated="2026-12-01T00:00:04Z"><ENTITIES><ENTITY><DATAID>1</DATAID><FIRST_NAME>AL-QAIDA</FIRST_NAME><REFERENCE_NUMBER>QDe.004</REFERENCE_NUMBER><UN_LIST_TYPE>Al-Qaida</UN_LIST_TYPE></ENTITY></ENTITIES></CONSOLIDATED_LIST>');
  assert.equal(un.entries[0]!.id, 'UN QDe.004');
});

const gleifMena = readGleif(
  { data: { id: '254900FUMQOYNWVDC717', attributes: { entity: { legalName: { name: 'Payward MENA Holdings Limited' }, jurisdiction: 'AE-AZ', status: 'ACTIVE', registeredAs: '000002940', registeredAt: { id: 'RA000569' }, legalForm: { id: 'OSE2' }, creationDate: '2019-11-13T00:00:00Z', legalAddress: { city: 'Abu Dhabi', country: 'AE', addressLines: [] } }, registration: { status: 'LAPSED', lastUpdateDate: '2024-12-04T15:18:22Z', nextRenewalDate: '2024-03-30T12:54:07Z' } } } },
  null,
  { data: { attributes: { category: 'DIRECT_ACCOUNTING_CONSOLIDATION_PARENT', reason: 'NON_PUBLIC' } } },
)!;
const mena: PackEntity = { key: 'ae', legalName: 'Payward MENA Holdings Limited', jurisdiction: 'AE-AZ', lei: '254900FUMQOYNWVDC717', registrationId: '000002940', role: 'UAE entity' };

t('GLEIF: a lapsed LEI is a review finding, an unreported parent is recorded', () => {
  assert.equal(gleifMena.nextRenewalDate, '2024-03-30');
  const fs = gleifFindings(mena, gleifMena);
  assert.equal(fs.find((x) => x.rule === 'gleif.lei_lapsed')!.severity, 'review');
  assert.match(fs.find((x) => x.rule === 'gleif.no_parent_reported')!.detail, /NON_PUBLIC/);
  assert.equal(fs.some((x) => x.rule.startsWith('identity.')), false);
});

const bought = (ref: string, key: Bought['key'], fields: Record<string, unknown> | null, params: Record<string, unknown> = {}): Bought => ({ ref, about: ref.split(':')[1]!, key, intent: 'X', params, question: '', ok: !!fields, fields, fieldStatus: {}, minerId: fields ? '6276' : null, minerName: null, costUsd: fields ? 0.01 : 0, signalHash: null, signalUrl: null, receipt: null, servedRank: null, latencyMs: 1, boughtAt: '2026-12-01T18:20:00Z', error: fields ? null : 'The operation was aborted due to timeout' });

t('a registry answer that returns the LEI agrees with GLEIF but is not counted as a second source', () => {
  const b = bought('tg:ae:registry', 'registry', { legal_name: 'Payward MENA Holdings Limited', registration_id: '254900FUMQOYNWVDC717', active: true, jurisdiction: 'AE-AZ' });
  const fs = registryFindings(mena, b, gleifMena);
  assert.ok(fs.some((x) => x.rule === 'registry.not_independent'));
  assert.ok(fs.filter((x) => x.severity === 'pass').every((x) => x.agreeingSources === 1));
  const other = registryFindings(mena, bought('tg:ae:registry', 'registry', { legal_name: 'Payward MENA Holdings Limited', registration_id: '000002940', active: false, jurisdiction: 'Dubai' }), gleifMena);
  assert.equal(other.find((x) => x.rule === 'registry.id_agrees')!.agreeingSources, 2);
  assert.equal(other.find((x) => x.rule === 'registry.status_disagrees')!.severity, 'block');
  assert.ok(other.some((x) => x.rule === 'registry.jurisdiction_disagrees'));
});

t('places: Delaware is US-DE, California is not; ADGM is AE-AZ; England and Wales is GB', () => {
  assert.equal(samePlace('Delaware', 'US-DE'), true);
  assert.equal(samePlace('California', 'US-DE'), false);
  assert.equal(samePlace('Abu Dhabi Global Market', 'AE-AZ'), true);
  assert.deepEqual(placeOf('England and Wales'), { country: 'GB', sub: null });
});

t('sanctions: Telegraph and the lists agree -> verified; Telegraph alone says listed -> a disagreement, not a listing', () => {
  const clear = sanctionsFindings('us', 'Payward, Inc.', bought('tg:us:sanctions', 'sanctions', { matched: false, match_score: 0, lists: ['OFAC SDN', 'UN Security Council'] }), [screen(sdn, 'Payward, Inc.')]);
  assert.equal(clear[0]!.rule, 'sanctions.clear');
  assert.equal(clear[0]!.agreeingSources, 2);
  const dis = sanctionsFindings('T3', 'Tornado Cash', bought('tg:T3:sanctions', 'sanctions', { matched: true, matches: ['TORNADO CASH'] }), [screen(sdn, 'Tornado Cash')]);
  assert.ok(dis.some((x) => x.rule === 'sanctions.sources_disagree' && x.severity === 'review'));
  assert.ok(dis.some((x) => x.rule === 'sanctions.token_hits' && x.severity === 'info'));
  assert.equal(dis.some((x) => x.severity === 'block'), false);
});

t('the Telegraph screen is checked against the home list of each jurisdiction', () => {
  const b = bought('tg:gb:sanctions', 'sanctions', { matched: false, lists: ['OFAC SDN', 'OFAC Consolidated', 'UN Security Council'] });
  assert.equal(homeListFinding('gb', 'GB', b)!.rule, 'sanctions.home_list_not_in_telegraph');
  assert.equal(homeListFinding('us', 'US-DE', b), null);
});

t('news: words echoed from the query are not adverse media', () => {
  const us: PackEntity = { key: 'us', legalName: 'PAYWARD, INC.', jurisdiction: 'US-DE', lei: 'x'.repeat(20), registrationId: '5017249', role: '' };
  const q = 'Kraken PAYWARD, INC. United States (Delaware) regulator licence enforcement';
  const echo = newsFindings(us, 'Kraken', bought('tg:us:news', 'news', { answer: `Recent coverage of ${q} from the last 30 days includes: "Kraken Parent Payward Takes xStocks Beyond US Shares".` }, { query: q }), []);
  assert.equal(echo[0]!.rule, 'news.no_adverse_terms');
  const real = newsFindings(us, 'Kraken', bought('tg:us:news', 'news', { answer: 'Kraken was fined by a regulator.' }, { query: q }), []);
  assert.equal(real[0]!.rule, 'news.adverse_terms');
});

t('tests: no Telegraph answer is INCONCLUSIVE, never PASS', () => {
  const t1: PackTest = { id: 'T1', kind: 'unregistered', example: true, name: 'Payward Atlantis Holdings Ltd', jurisdiction: 'GB', expect: '' };
  const search = readCompaniesHouseSearch('Payward Atlantis Holdings Ltd', '<a href="/company/08593670">PAYWARD LTD.</a>');
  assert.equal(judgeTest(t1, { registry: bought('tg:T1:registry', 'registry', null), chSearch: search }).outcome, 'INCONCLUSIVE');
  assert.equal(judgeTest(t1, { registry: { ...bought('tg:T1:registry', 'registry', null), minerId: '6276', error: 'raw' }, chSearch: search }).outcome, 'PASS');
  const hallucinated = judgeTest(t1, { registry: bought('tg:T1:registry', 'registry', { legal_name: 'Payward Atlantis Holdings Ltd', active: true }), chSearch: search });
  assert.equal(hallucinated.outcome, 'FAIL');
  const t2: PackTest = { id: 'T2', kind: 'namesake', example: true, name: 'Kraken', jurisdiction: 'GB', refersTo: 'PAYWARD LTD.', expect: '' };
  const ns = judgeTest(t2, { registry: bought('tg:T2:registry', 'registry', { legal_name: 'KRAKEN TECHNOLOGIES LIMITED', registration_id: '12014731', active: true }) });
  assert.equal(ns.outcome, 'PASS');
  assert.equal(ns.findings[0]!.rule, 'test.namesake_returned');
  const t4: PackTest = { id: 'T4', kind: 'jurisdiction-mismatch', example: true, name: 'PAYWARD, INC.', jurisdiction: 'California', expect: '' };
  const usG = { ...gleifMena, jurisdiction: 'US-DE', lei: '254900IE1ULEZR01BF54' };
  const j = judgeTest(t4, { registry: bought('tg:T4:registry', 'registry', { legal_name: 'PAYWARD, INC.', jurisdiction: 'California', active: true }), gleif: usG });
  assert.equal(j.outcome, 'PASS');
  assert.match(j.findings[0]!.detail, /echoing the input/);
});

t('primary-source page readers', () => {
  const ch = readCompaniesHouse('08593670', '<h1>PAYWARD LTD.</h1><p>Company number</p><p>08593670</p><dt>Company status</dt><dd>Active</dd><dt>Incorporated on</dt><dd>2 July 2013</dd>');
  assert.equal(ch.name, 'PAYWARD LTD.');
  assert.equal(ch.status, 'Active');
  assert.equal(ch.incorporated, '2 July 2013');
  const e = readEdgar('1785695', { name: 'Payward, Inc.', stateOfIncorporation: 'DE', addresses: { business: { stateOrCountry: 'CA' } }, filings: { recent: { form: ['D'], filingDate: ['2026-08-04'], accession: [], accessionNumber: ['0001193125-26-331081'] } } })!;
  assert.equal(e.stateOfIncorporation, 'DE');
  assert.match(e.filings[0]!.url, /\/1785695\/000119312526331081\//);
  const rows = readEsmaCasps('ae_competentAuthority,ae_homeMemberState,ae_lei_name,ae_lei,ae_lei_cou_code,ae_commercial_name,ae_address,ae_website,ae_website_platform,ac_authorisationNotificationDate,ac_authorisationEndDate,ac_serviceCode,ac_serviceCode_cou\nCentral Bank of Ireland (CBI),IE,Payward Europe Solutions Limited,254900641D8KNHUZYX24,IE,Kraken,"70 Sir John Rogerson\'s Quay",https://www.kraken.com/,,25/06/2025,,a. custody,AT | BE\n');
  assert.equal(rows[0]!.authorisedOn, '25/06/2025');
  assert.equal(textNames('<p>PAYWARD EUROPE SOLUTIONS LIMITED is authorised</p>', ['Payward Europe Solutions Limited']), true);
});

t('versioning: the diff by finding id; the digest ignores key order', () => {
  const a = gleifFindings(mena, gleifMena);
  const b = gleifFindings(mena, { ...gleifMena, registrationStatus: 'ISSUED' });
  const d = diffFindings(a, b, 'abc');
  assert.deepEqual(d.added, ['ae:gleif.lei_current']);
  assert.deepEqual(d.removed, ['ae:gleif.lei_lapsed']);
  assert.equal(packDigest({ b: 1, a: 2 } as never), packDigest({ a: 2, b: 1 } as never));
});

t('derive() is deterministic: the same evidence gives the same findings', () => {
  const inputs = { asOf: '2026-12-01T18:16:41Z', brand: 'Kraken', entities: [{ entity: mena, gleif: gleifMena, registry: null, sanctions: null, filings: null, news: null, companiesHouse: null, edgar: null, mica: null, screens: [screen(sdn, mena.legalName)], citations: [] }], tests: [] };
  const x = derive(inputs), y = derive(JSON.parse(JSON.stringify(inputs)));
  assert.equal(canonicalJson(x), canonicalJson(y));
  assert.equal(x.recommendation, 'REVIEW');
});

t('model price from the OpenRouter list', () => {
  const p = readModelPrice({ data: [{ id: 'tencent/hy4', pricing: { prompt: '0.000000417', completion: '0.0000012505' } }] }, 'tencent/hy4')!;
  assert.equal(llmUsd({ promptTokens: 1000, completionTokens: 1000 }, { promptUsdPerToken: p.prompt, completionUsdPerToken: p.completion }), 0.0016675);
});

console.log(`\n${passed} legal tests passed`);
